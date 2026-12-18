# Authenticator

2FA codes (TOTP) for your accounts, made from seeds kept in DevHub's secret vault. The tool itself never sees a seed.

![Authenticator, light theme](screenshots/2-codes-light.png)

## What it's for

When a site asks for a 2FA code while you're already in DevHub, you don't need to reach for your phone. Save the setup key once and the code is a click away:

- **Add a seed:** click **+ Add a 2FA seed** (or press `N`). DevHub opens **Customize → Secrets** with a 2FA seed form filled in. Paste the setup key a site shows under "Can't scan the QR code?" (base32, like `JBSW Y3DP EHPK 3PXP`) or the whole `otpauth://totp/...` link. Links can set the digits, period and algorithm (SHA-1, SHA-256, SHA-512).
- **Copy a code:** click a card, or press `1`-`9`. The ring shows the seconds left and turns amber for the last five.
- **Filter:** type in the input box to show only matching accounts.

Each seed is saved as its own secret named `totp-…` (`totp-github`, `totp-aws-root`), so the tool shows every one you add.

## Is it safe?

Seeds are stored encrypted in this browser and never sync, export or go into backups. For anything that matters, turn on **Add a passphrase…** in Customize → Secrets so the seeds lock after you stop using them. Keeping 2FA on the same computer as your passwords is weaker than a separate device: use it for development and test accounts, and keep your phone or a hardware key for the ones that matter most.

![Dark theme](screenshots/3-codes-dark.png)

## DevHub features it shows

- **`permissions.secrets` with a family:** the tool declares `{ "id": "totp-*", "kind": "totp" }` and `network: "never"`. On import, DevHub asks whether it may use your 2FA seeds, and the header shows **Offline only**.
- **`helpers.secrets.list()` and `helpers.secrets.totp(id)`:** DevHub computes each code and hands back `{ code, remaining, period, issuer }`. The value never enters the tool's worker.
- **`helpers.secrets.setup('totp-*')`:** opens the Secrets form for a new seed, with the `totp-` name prefix filled in.
- **DevHub calls from a live frame:** codes are fetched in the background while frames keep drawing, and refreshed when they expire.
- **A sharp canvas:** the live canvas is twice the layout size and drawn with `setTransform(2, …)`, so text stays crisp when the view scales it up.
- **`info.theme`:** colours, radii and fonts follow the active theme or Style Pack.

## Files

- `totp.js`: the script, readable and commented. It's the body of `function (input, params, helpers)`.
- `build.mjs`: wraps the script into the importable tool. Run `node samples/tools/totp/build.mjs`.
- `devhub-tool-totp.json`: import this in DevHub (**Customize → Tools → Import tool**).
