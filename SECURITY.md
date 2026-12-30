# Security policy

DevHub handles sensitive data:

- It decodes JWTs and generates secrets.
- It keeps API keys and tokens in an encrypted vault.
- It lets tools make network requests with your permission.
- It can sync data to a GitHub Gist or a WebDAV/REST server with your credentials.

We take security reports seriously.

## Supported versions

Only the latest release receives fixes. Check that a problem still happens in the [latest release](https://github.com/ZiadAtari/devhub/releases/latest) before you report it.

## Reporting a vulnerability

Do not open a public issue. Report the problem privately through GitHub:
**Security → Report a vulnerability** on this repository ([direct link](https://github.com/ZiadAtari/devhub/security/advisories/new)).

Include the DevHub version, your browser, and the steps or a file that reproduces the problem. You will receive a reply within one week. After we release a fix, we publish the advisory and credit you unless you ask us not to.

## What counts

Report issues such as:

- Pasted or imported content (a Style Pack, custom tool, backup, or synced data file) that runs script outside its sandbox or without the consent prompt.
- A network request from an offline build, or a request that bypasses the runtime Offline guard.
- Tool inputs, secrets, or sync credentials that enter backups, exports, sync files, or anywhere outside this browser's storage (`localStorage` / IndexedDB).
- A script tool that reaches the network or page storage without using DevHub.
- A tool that reaches a host without a grant.
- A tool that reads a saved secret's value or sends a secret to a host it is not bound to. See [docs/network-and-secrets.md](docs/network-and-secrets.md) for the required guarantees.
- Weaknesses in generated passwords, secrets, or keys.

Problems that require an attacker to already control your computer or browser profile are out of scope.
