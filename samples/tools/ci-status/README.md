# CI Status

See whether your GitHub Actions builds are green, right on DevHub's Home page.

![CI Status in a Home slot](screenshots/home.png)

## What it's for

You want to know when a build breaks without keeping a GitHub tab open:

- **List repositories,** one per line, as `owner/repo` or `owner/repo@branch` (a full `https://github.com/owner/repo` link works too; `#` starts a comment). Press **Run**.
- Each repository gets one line, from the newest run of each of its workflows: red when one failed, yellow while one is running, green when all passed. Failures are listed first.
- **On Home:** the tool has a Home slot that shows its latest result. DevHub runs it again **every 5 minutes** while DevHub is open, the tab is visible and DevHub is Online, with the repositories you last ran it with. **Refresh** in the slot runs it now; **Open** goes to the tool.

![The tool view](screenshots/tool.png)

## Private repositories and rate limits

Without a token, GitHub allows 60 requests an hour from your address, which is enough for a few public repositories every 5 minutes. To check private repositories or more of them, save a token in **Customize → Secrets** as `github-token` (a fine-grained token with read access to **Actions** is enough). The tool uses it when it exists. It never sees the value: it writes `Bearer {{secret:github-token}}` and DevHub fills it in, only for requests to `https://api.github.com`.

## Network and privacy

The tool can only reach `https://api.github.com`. When you import it, DevHub shows that host, the optional secret and the schedule, and you can untick any of them. Scheduled runs never ask you anything: if something needs your OK (a locked secret store, for example), the slot says so and waits. You can stop the schedule at any time in **Customize → Permissions**.

## DevHub features it shows

- **`permissions.schedule`:** `{ "every": "5m" }` (from 1 minute to 1 day). The user approves it when they review the script, and can turn it off or on again in Customize → Permissions.
- **`widget`:** `{ "span": "third" }` gives the tool a Home slot with its latest result. The slot can be moved, resized or hidden in **Customize → Layout** like any other.
- **An optional secret:** `helpers.secrets.has('github-token')` checks whether the user saved one, without reading it.
- **Remembered settings:** a tool with a schedule or a Home slot remembers the input and fields of its last run, and opens with them.
- **Findings:** `{ findings: [{ level, msg }] }` with `err`, `warn`, `ok` and `info` levels.

## Files

- `ci-status.js`: the script, readable and commented. It's the body of `function (input, params, helpers)`.
- `build.mjs`: wraps the script into the importable tool. Run `node samples/tools/ci-status/build.mjs`.
- `devhub-tool-ci-status.json`: import this in DevHub (**Customize → Tools → Import tool**).
