// Builds devhub-tool-ask-llm.json from ask-llm.js. Run: node samples/tools/ask-llm/build.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import prettier from 'prettier';

const dir = path.dirname(fileURLToPath(import.meta.url));
const code = fs.readFileSync(path.join(dir, 'ask-llm.js'), 'utf8');
const tool = {
  schemaVersion: 1,
  kind: 'devhub-tool',
  id: 'ask-llm',
  name: 'Ask an LLM',
  group: 'Showcase',
  icon: 'sparkles',
  desc: 'Send text to Claude, OpenAI, OpenRouter or a local model and watch the answer stream in',
  keywords: 'llm ai chat claude anthropic openai gpt openrouter ollama lm studio explain summarize commit review',
  mode: 'script',
  permissions: {
    network: {
      hosts: ['https://api.anthropic.com', 'https://api.openai.com', 'https://openrouter.ai', 'http://localhost:11434'],
      // "Other" is a server address you type; DevHub asks before the first request to it.
      userHosts: true,
      stream: true,
    },
    secrets: [
      { id: 'anthropic-key', label: 'Anthropic API key', kind: 'api-key', hosts: ['https://api.anthropic.com'] },
      { id: 'openai-key', label: 'OpenAI API key', kind: 'api-key', hosts: ['https://api.openai.com'] },
      { id: 'openrouter-key', label: 'OpenRouter API key', kind: 'api-key', hosts: ['https://openrouter.ai'] },
    ],
  },
  params: [
    {
      key: 'provider',
      label: 'Provider',
      type: 'select',
      options: ['Anthropic', 'OpenAI', 'OpenRouter', 'Ollama', 'Other'],
      default: 'Anthropic',
    },
    {
      key: 'task',
      label: 'Task',
      type: 'select',
      options: ['Ask', 'Explain an error', 'Summarize', 'Commit message', 'Review code'],
      default: 'Ask',
    },
    { key: 'model', label: 'Model', type: 'text', placeholder: "Leave empty for the provider's default" },
    {
      key: 'instructions',
      label: 'Extra instructions',
      type: 'textarea',
      placeholder: 'Optional: tone, length, language…',
    },
    { key: 'server', label: 'Server URL (Other)', type: 'text', placeholder: 'http://localhost:1234/v1' },
  ],
  code,
  sampleInput: `TypeError: Cannot read properties of undefined (reading 'map')
    at TodoList (src/components/TodoList.jsx:12:22)
    at renderWithHooks (react-dom.development.js:16305:18)
    at mountIndeterminateComponent (react-dom.development.js:20074:13)`,
};
const out = path.join(process.argv[2] || dir, 'devhub-tool-ask-llm.json');
// formatted like the rest of the repo, so `npm run format:check` stays green
const options = (await prettier.resolveConfig(out)) || {};
fs.writeFileSync(out, await prettier.format(JSON.stringify(tool), { ...options, parser: 'json' }));
console.log(`wrote ${out} (${code.length} chars of script)`);
