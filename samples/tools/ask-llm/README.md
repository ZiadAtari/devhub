# Ask an LLM

Send text to a language model and watch the answer stream in. Explain an error, summarize a log, write a commit message for a diff, review code, or ask a question.

![Ask an LLM while the answer streams](screenshots/1-streaming.png)

## What it's for

- **Paste** a question, a stack trace, a log, a diff or some code, pick a **Task**, and press **Run** (or `Ctrl+Enter`). The answer appears as it's written, rendered as Markdown. **Cancel request** stops it.
- **Provider:**
  - **Anthropic** (Claude), **OpenAI** and **OpenRouter** need an API key. The first run without one offers **Set up**, which opens **Customize → Secrets** with the right name and host filled in. Paste the key and save.
  - **Ollama** runs on this machine at `http://localhost:11434` and needs no key. With **Model** left empty, the tool uses the first model you pulled. Ollama only answers pages it trusts, so start it with `OLLAMA_ORIGINS=*` (or the origin that serves DevHub).
  - **Other** is any OpenAI-compatible server you run, such as LM Studio or llama.cpp. Set **Server URL** to its base, like `http://localhost:1234/v1`. DevHub asks once before the first request to a new address.
- **Model:** leave it empty for the provider's default (`claude-opus-5-5`, `gpt-5`, `openrouter/auto`), or type any model name the provider offers.
- **Extra instructions:** add tone, length, or language rules to the system prompt.

Each run handles one question and one answer. The tool keeps no history.

![The finished answer](screenshots/2-answer.png)

## Keys and privacy

DevHub saves the API key encrypted in this browser. It never syncs, exports, or writes the key into backups. The tool never sees the key: it writes `{{secret:anthropic-key}}` in a header, and DevHub inserts the value only for the bound host. Your input goes to the provider you select, under that provider's terms. DevHub must be **Online**, and **Customize → Network** logs every request (host and path only).

Anthropic answers browser requests only with the `anthropic-dangerous-direct-browser-access` header. That is acceptable here because the key stays in your browser. Do not put a shared key on a page that others can open.

![Setting up the API key](screenshots/3-key-setup.png)

## DevHub features it shows

- **`permissions.network` with `stream: true`:** four fixed hosts (Anthropic, OpenAI, OpenRouter, local Ollama) plus `userHosts: true` for the server address you type.
- **`permissions.secrets` bound to hosts:** one API key per provider, each sent only to its own host.
- **Streamed responses:** `helpers.net.post(url, body, { stream: true })`, then `res.events()` to read server-sent events as they arrive.
- **`helpers.show({ markdown })`:** shows the partial answer while the request stays open. The returned `{ markdown }` replaces it.
- **`{{secret:id}}`** in a header, filled in by DevHub.

## Files

- `ask-llm.js`: the script, readable and commented. It's the body of `function (input, params, helpers)`.
- `build.mjs`: wraps the script into the importable tool. Run `node samples/tools/ask-llm/build.mjs`.
- `devhub-tool-ask-llm.json`: import this in DevHub (**Customize → Tools → Import tool**).
