/* =============================================================================
   DETECT: extensible paste-detection registry.
   Each tool registers one or more detectors via DevHub.register({ detect }) or
   registerDetector({ id, tool, priority, test(ctx) }). Pure: no DOM.
   Returns [{ tool, what, label }] sorted by ascending priority.
   ============================================================================= */

const detectors = [];

export function registerDetector(spec) {
  if (!spec || typeof spec.test !== 'function') {
    throw new Error('registerDetector requires { id, test(ctx) }');
  }
  const id = spec.id || `${spec.tool || 'detector'}-${detectors.length}`;
  const idx = detectors.findIndex(d => d.id === id);
  const entry = {
    id,
    tool: spec.tool || '',
    owner: spec.owner || spec.tool || '',
    priority: typeof spec.priority === 'number' ? spec.priority : 50,
    test: spec.test,
  };
  if (idx >= 0) detectors[idx] = entry;
  else detectors.push(entry);
  detectors.sort((a, b) => a.priority - b.priority);
  return entry;
}

export function clearDetectors() {
  detectors.length = 0;
}

export function unregisterDetectorsByTool(toolId) {
  if (!toolId) return;
  for (let i = detectors.length - 1; i >= 0; i--) {
    if (detectors[i].tool === toolId || detectors[i].owner === toolId) {
      detectors.splice(i, 1);
    }
  }
}

export function listDetectors() {
  return detectors.slice();
}

export function detect(input) {
  const raw = String(input || '').trim();
  const out = [];
  if (!raw) return out;

  const lines = raw.split(/\r?\n/);
  const one = !/\n/.test(raw);
  let json = null;
  if (/^[\[{]/.test(raw)) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') json = parsed;
    } catch (e) {}
  }

  const add = (tool, what, label) => {
    if (tool && !out.some(o => o.tool === tool)) out.push({ tool, what, label });
  };

  const ctx = {
    raw,
    one,
    lines,
    json,
    hasMatch: () => out.length > 0,
  };

  for (const d of detectors) {
    let res;
    try {
      res = d.test(ctx);
    } catch (e) {
      console.error(e);
      continue;
    }
    if (!res) continue;
    const list = Array.isArray(res) ? res : [res];
    for (const item of list) {
      if (!item || !item.what || !item.label) continue;
      add(item.tool || d.tool, item.what, item.label);
    }
  }
  return out;
}
