// ╔══════════════════════════════════════════════════════════════════════╗
// ║  ASK AN LLM: send the input to a language model, stream the answer.  ║
// ║  A DevHub script tool that uses a saved API key it never sees.       ║
// ║                                                                      ║
// ║  Pick a provider and a task, paste text, press Run. The answer       ║
// ║  streams in as Markdown (helpers.show) while the request is open.    ║
// ╚══════════════════════════════════════════════════════════════════════╝

// What each provider needs. The key is written as {{secret:id}}: DevHub puts the saved value in when it
// sends the request, so it never enters this script. Ollama and "Other" run on your machine with no key.
const PROVIDERS = {
  Anthropic: {
    kind: 'anthropic',
    url: 'https://api.anthropic.com/v1/messages',
    key: 'anthropic-key',
    model: 'claude-opus-5-5',
  },
  OpenAI: { kind: 'openai', url: 'https://api.openai.com/v1/chat/completions', key: 'openai-key', model: 'gpt-5' },
  OpenRouter: {
    kind: 'openai',
    url: 'https://openrouter.ai/api/v1/chat/completions',
    key: 'openrouter-key',
    model: 'openrouter/auto',
  },
  Ollama: { kind: 'openai', url: 'http://localhost:11434/v1/chat/completions', model: '' },
  Other: { kind: 'openai', url: '', model: '' },
};

const TASKS = {
  Ask: 'Answer the question or request in the input.',
  'Explain an error': 'Explain the error or stack trace in the input: the likely cause first, then how to fix it.',
  Summarize: 'Summarize the input (text, a log, a thread) in a few bullet points, most important first.',
  'Commit message':
    'Write a git commit message for the diff in the input: a subject line under 72 characters, a blank line, then a short body that says why. Reply with the message only, in a code block.',
  'Review code': 'Review the code in the input. List real bugs first, then risks, then small improvements. Be brief.',
};

const text = String(input || '').trim();
if (!text) {
  return {
    markdown: [
      '### Ask an LLM',
      'Paste a question, an error, a log or a diff, pick a **task**, and press **Run**.',
      '',
      '- **Anthropic**, **OpenAI** and **OpenRouter** need an API key: the first run offers to save one in **Customize → Secrets**.',
      '- **Ollama** runs on this machine (`http://localhost:11434`), no key.',
      '- **Other** is any OpenAI-compatible server you run, such as LM Studio or llama.cpp: set its **Server URL**.',
    ].join('\n'),
  };
}

const p = PROVIDERS[params.provider] || PROVIDERS.Anthropic;
const system = [
  'You are a concise assistant inside DevHub, a developer toolbox. Reply in Markdown.',
  TASKS[params.task] || TASKS.Ask,
  String(params.instructions || '').trim(),
]
  .filter(Boolean)
  .join('\n\n');

// The script body isn't async, so the awaiting part lives in a function whose Promise is the result.
async function run() {
  let url = p.url;
  if (params.provider === 'Other') {
    const base = String(params.server || '')
      .trim()
      .replace(/\/+$/, '');
    if (!/^https?:\/\//.test(base)) return { error: 'Set the Server URL, like http://localhost:1234/v1' };
    url = base + '/chat/completions';
  }
  let model = String(params.model || '').trim() || p.model;
  if (!model && params.provider === 'Ollama') {
    // Use the first model Ollama has installed.
    const tags = await helpers.net.get('http://localhost:11434/api/tags', { responseType: 'json' });
    model = tags.body?.models?.[0]?.name || '';
    if (!model) return { error: 'Ollama has no models yet. Run `ollama pull llama3.2` first.' };
  }
  if (!model) return { error: 'Set a model name' };

  const res = await helpers.net.post(url, body(p.kind, model), {
    headers: headers(p),
    stream: true,
    timeoutMs: 120000,
  });
  if (!res.ok) {
    const detail = await res.text();
    let msg = detail;
    try {
      const j = JSON.parse(detail);
      msg = j.error?.message || j.message || detail;
    } catch (e) {}
    return { error: `${params.provider} answered ${res.status}: ${String(msg).slice(0, 400)}` };
  }

  let answer = '';
  let note = '';
  for await (const ev of res.events()) {
    if (ev.data === '[DONE]') break;
    let d;
    try {
      d = JSON.parse(ev.data);
    } catch (e) {
      continue;
    }
    if (p.kind === 'anthropic') {
      // Messages API events: text arrives in content_block_delta / text_delta.
      if (d.type === 'content_block_delta' && d.delta?.type === 'text_delta') answer += d.delta.text;
      else if (d.type === 'message_delta' && d.delta?.stop_reason === 'max_tokens')
        note = 'The answer hit the length limit.';
      else if (d.type === 'message_delta' && d.delta?.stop_reason === 'refusal') note = 'The model declined to answer.';
      else if (d.type === 'error') return { error: d.error?.message || 'The stream failed' };
    } else {
      // OpenAI-compatible chat completions: text arrives in choices[0].delta.content.
      if (d.error) return { error: d.error.message || 'The stream failed' };
      answer += d.choices?.[0]?.delta?.content || '';
      if (d.choices?.[0]?.finish_reason === 'length') note = 'The answer hit the length limit.';
    }
    helpers.show({ markdown: answer || '…' });
  }
  const footer = `\n\n---\n_${params.provider} · ${model}${note ? ' · ' + note : ''}_`;
  return { markdown: (answer || '_No answer._') + footer };
}

function headers(p) {
  if (p.kind === 'anthropic') {
    return {
      'x-api-key': `{{secret:${p.key}}}`,
      'anthropic-version': '2026-10-21',
      // Anthropic only answers a browser page that asks for it.
      'anthropic-dangerous-direct-browser-access': 'true',
      'anthropic-beta': 'server-side-fallback-2026-07-01',
    };
  }
  return p.key ? { Authorization: `Bearer {{secret:${p.key}}}` } : {};
}

function body(kind, model) {
  if (kind === 'anthropic') {
    return {
      model,
      max_tokens: 64000,
      stream: true,
      system,
      messages: [{ role: 'user', content: text }],
      // On a refusal, the API retries on a fallback model it picks.
      ...(/^claude-(opus-5-5|sonnet-5-5|fable-5-2|opus-5$)/.test(model) ? { fallbacks: 'default' } : {}),
    };
  }
  return {
    model,
    stream: true,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: text },
    ],
  };
}

return run();
