import { describe, it, expect } from 'vitest';
import {
  renderTemplate,
  runPipeline,
  sanitizeIconValue,
  sha256Hex,
  slugifyToolId,
  validateCustomTool,
  validateToolPack,
} from '../../src/core/tool-schema.js';
import { buildWorkerSource, normalizeScriptResult } from '../../src/core/tool-worker.js';

describe('tool-schema & execution engines', () => {
  it('computes standard SHA-256 hex digests synchronously', () => {
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('validates all four custom tool modes and multi-tool packs', () => {
    const reserved = new Set(['json', 'tasks']);

    const tpl = validateCustomTool(
      {
        schemaVersion: 1,
        id: 'docker-run',
        name: 'Docker Run',
        mode: 'template',
        fields: [{ key: 'img', label: 'Image', type: 'text', default: 'alpine' }],
        outputs: [{ label: 'CLI', template: 'docker run --rm {{img | lower}}' }],
        detect: { pattern: '^docker\\s+', flags: 'i', what: 'docker command', label: 'Open in Docker Run' },
      },
      { reservedIds: reserved },
    );
    expect(tpl.ok).toBe(true);
    expect(tpl.tool.group).toBe('Custom');

    const ref = validateCustomTool({
      schemaVersion: 1,
      id: 'ops-cheats',
      name: 'Ops Cheats',
      mode: 'reference',
      sections: [{ name: 'Logs', rows: [{ title: 'Tail', command: 'tail -f <file>', note: 'Live' }] }],
    });
    expect(ref.ok).toBe(true);

    const pipe = validateCustomTool({
      schemaVersion: 1,
      id: 'clean-lines',
      name: 'Clean Lines',
      mode: 'pipeline',
      steps: [
        { op: 'strip-blank', enabled: true },
        { op: 'sort', enabled: true },
        { op: 'dedupe', enabled: true },
      ],
    });
    expect(pipe.ok).toBe(true);

    const scr = validateCustomTool({
      schemaVersion: 1,
      id: 'upper-script',
      name: 'Upper Script',
      mode: 'script',
      code: 'return input.toUpperCase();',
    });
    expect(scr.ok).toBe(true);

    const pack = validateToolPack({
      schemaVersion: 1,
      kind: 'devhub-tool-pack',
      tools: [ref.tool, pipe.tool],
    });
    expect(pack.ok).toBe(true);
    expect(pack.tools).toHaveLength(2);
  });

  it('rejects reserved IDs, invalid regexes, unknown pipeline ops, and unsafe SVG icons', () => {
    const reserved = new Set(['json']);
    expect(
      validateCustomTool(
        {
          schemaVersion: 1,
          id: 'json',
          name: 'Shadow JSON',
          mode: 'pipeline',
          steps: [{ op: 'trim' }],
        },
        { reservedIds: reserved },
      ).ok,
    ).toBe(false);

    expect(
      validateCustomTool({
        schemaVersion: 1,
        id: 'home',
        name: 'Home Override',
        mode: 'pipeline',
        steps: [{ op: 'trim' }],
      }).ok,
    ).toBe(false);

    expect(
      validateCustomTool({
        schemaVersion: 1,
        id: 'bad-det',
        name: 'Bad Detector',
        mode: 'pipeline',
        steps: [{ op: 'trim' }],
        detect: { pattern: '[unclosed', what: 'bad', label: 'bad' },
      }).ok,
    ).toBe(false);

    expect(
      validateCustomTool({
        schemaVersion: 1,
        id: 'bad-op',
        name: 'Bad Op',
        mode: 'pipeline',
        steps: [{ op: 'eval-js' }],
      }).ok,
    ).toBe(false);

    expect(sanitizeIconValue('<path d="M0 0h24"/><script>alert(1)</script>').ok).toBe(false);
    expect(sanitizeIconValue('<path d="M0 0" onload="alert(1)"/>').ok).toBe(false);
    expect(sanitizeIconValue('<foreignObject></foreignObject>').ok).toBe(false);
    expect(sanitizeIconValue('<path d="M4 12h16"/>').ok).toBe(true);
    expect(slugifyToolId('  123 Hello World!  ')).toBe('t-123-hello-world');
  });

  it('renders templates with defaults and filters without eval', () => {
    const out = renderTemplate(
      'git checkout -b feat/{{ticket=T-0}}-{{title | kebab}} --msg {{msg | json}} {{missing=fallback}}',
      { ticket: 'T-42', title: 'Hello World API', msg: 'hi "there"' },
    );
    expect(out).toBe('git checkout -b feat/T-42-hello-world-api --msg "hi \\"there\\"" fallback');

    const encoded = renderTemplate('?q={{q | url}}&b={{b | base64}}', { q: 'a b&c', b: 'hi' });
    expect(encoded).toBe('?q=a%20b%26c&b=aGk=');
  });

  it('runs multi-step pipelines, skips disabled steps, and reports errors cleanly', () => {
    const res = runPipeline('  b\n\na\nb\nc  ', [
      { op: 'trim', enabled: true },
      { op: 'strip-blank', enabled: true },
      { op: 'sort', enabled: true },
      { op: 'dedupe', enabled: true },
      { op: 'upper', enabled: false },
      { op: 'prefix-suffix', enabled: true, prefix: '- ', suffix: '!' },
    ]);
    expect(res.ok).toBe(true);
    expect(res.output).toBe('- a!\n- b!\n- c!');

    const badJson = runPipeline('not json', [{ op: 'json-pretty', enabled: true }]);
    expect(badJson.ok).toBe(false);
    expect(badJson.failedStep).toBe(0);
  });

  it('builds CSP-safe worker source (no eval/new Function) and normalizes result shapes', () => {
    const src = buildWorkerSource('return input.toUpperCase();');
    expect(src).not.toMatch(/\bnew Function\b|\beval\(/);
    expect(src).toContain('XMLHttpRequest');
    expect(src).toContain('return input.toUpperCase();');

    expect(normalizeScriptResult('hello')).toEqual({ kind: 'text', output: 'hello' });
    expect(normalizeScriptResult({ kv: [['Count', 3]] })).toEqual({ kind: 'kv', kv: [['Count', '3']] });
    expect(normalizeScriptResult({ error: 'boom' })).toEqual({ kind: 'error', error: 'boom' });
    expect(normalizeScriptResult({ table: { cols: ['A'], rows: [[1]] } })).toEqual({
      kind: 'table',
      table: { cols: ['A'], rows: [['1']] },
    });
  });
});
