# Security policy

DevHub handles sensitive things: it decodes JWTs, generates secrets, keeps API keys and tokens in an encrypted
vault, lets tools make network requests with your permission, and can sync data to a GitHub Gist or a
WebDAV/REST server with credentials you give it. We take reports about it seriously.

## Supported versions

Only the latest release gets fixes. Please check that a problem still happens in the
[latest release](https://github.com/ZiadAtari/devhub/releases/latest) before reporting it.

## Reporting a vulnerability

Please don't open a public issue. Report it privately through GitHub instead:
**Security → Report a vulnerability** on this repository
([direct link](https://github.com/ZiadAtari/devhub/security/advisories/new)).

Include the DevHub version, the browser, and the steps or a file that shows the problem. You'll get a reply
within a week. Once a fix is released, the advisory is published and you're credited unless you'd rather not be.

## What counts

For example:

- A way for pasted or imported content (a Style Pack, custom tool, backup or synced data file) to run script
  outside its sandbox or without the consent prompt.
- A network request from an offline build, or one that gets past the runtime Offline guard.
- Tool inputs, secrets or sync credentials ending up in backups, exports, sync files or anywhere outside
  this browser's storage (`localStorage` / IndexedDB).
- A script tool reaching the network or the page's storage without going through DevHub, a tool reaching a
  host it wasn't granted, or a tool reading a saved secret's value or sending it to a host the secret isn't
  bound to. [docs/network-and-secrets.md](docs/network-and-secrets.md) describes what should hold.
- Weaknesses in generated passwords, secrets or keys.

Problems that need someone to already control your computer or browser profile are out of scope.
