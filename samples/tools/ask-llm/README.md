# Ask an LLM

Send text to a language model and watch the answer stream in: explain an error, summarize a log, write a commit message for a diff, review some code, or just ask.

![Ask an LLM while the answer streams](screenshots/1-streaming.png)

## What it's for

- **Paste** a question, a stack trace, a log, a diff or some code, pick a **Task**, and press **Run** (or `Ctrl+Enter`). The answer appears as it's written, rendered as Markdown. **Cancel request** stops it.
- **Provider:**
  - **Anthropic** (Claude), **OpenAI** and **OpenRouter** need an API key. The first run without one offers **Set up**, which opens **Customize → Secrets** with the right name and host filled in. Paste the key and save.
  - **Ollama** runs on this machine at `http://localhost:11434` and needs no key. With **Model** left empty, the tool uses the first model you've pulled. Ollama only answers pages it trusts, so start it with `OLLAMA_ORIGINS=*` (or the origin DevHub is served from).
  - **Other** is any OpenAI-compatible server you run, such as LM Studio or llama.cpp. Set **Server URL** to its base, like `http://localhost:1234/v1`. DevHub asks once before the first request to a new address.
- **Model:** leave it empty for the provider's default (`claude-opus-5-5`, `gpt-5`, `openrouter/auto`), or type any model name the provider offers.
- **Extra instructions** are added to the system prompt: tone, length, language.

Each run is one question and one answer; the tool keeps no history.

![The finished answer](screenshots/2-answer.png)

## Keys and privacy

The API key is saved encrypted in this browser and never syncs, exports or goes into backups. The tool never sees it: it writes `{{secret:anthropic-key}}` in a header, and DevHub puts the value in as it sends the request, only to the host the key is bound to. The input you send goes to the provider you picked, under that provider's terms. DevHub must be **Online**, and every request shows in **Customize → Network** (host and path only).

Anthropic answers requests from a browser page only when asked to (the `anthropic-dangerous-direct-browser-access` header). That is fine here because the key stays in your own browser, but don't put a key you share with others in a page other people can open.

![Setting up the API key](screenshots/3-key-setup.png)

## DevHub features it shows

- **`permissions.network` with `stream: true`:** four fixed hosts (Anthropic, OpenAI, OpenRouter, local Ollama) plus `userHosts: true` for the server address you type.
- **`permissions.secrets` bound to hosts:** one API key per provider, each sent only to its own host.
- **Streamed responses:** `helpers.net.post(url, body, { stream: true })`, then `res.events()` to read server-sent events as they arrive.
- **`helpers.show({ markdown })`:** the answer so far is shown while the request is still open; the returned `{ markdown }` replaces it.
- **`{{secret:id}}`** in a header, filled in by DevHub.

## Files

- `ask-llm.js`: the script, readable and commented. It's the body of `function (input, params, helpers)`.
- `build.mjs`: wraps the script into the importable tool. Run `node samples/tools/ask-llm/build.mjs`.
- `devhub-tool-ask-llm.json`: import this in DevHub (**Customize → Tools → Import tool**).
