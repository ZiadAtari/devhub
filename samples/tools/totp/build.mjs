// Builds devhub-tool-totp.json from totp.js. Run: node samples/tools/totp/build.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import prettier from 'prettier';

const dir = path.dirname(fileURLToPath(import.meta.url));
const code = fs.readFileSync(path.join(dir, 'totp.js'), 'utf8');
const tool = {
  schemaVersion: 1,
  kind: 'devhub-tool',
  id: 'totp',
  name: 'Authenticator',
  group: 'Showcase',
  icon: 'lock',
  desc: '2FA codes (TOTP) from seeds saved in Secrets. The tool never sees the seeds.',
  keywords: '2fa totp otp authenticator mfa one-time code otpauth google authenticator',
  mode: 'script',
  permissions: {
    network: 'never',
    secrets: [{ id: 'totp-*', label: '2FA seeds', kind: 'totp' }],
  },
  code,
  sampleInput: '',
};
const out = path.join(process.argv[2] || dir, 'devhub-tool-totp.json');
// formatted like the rest of the repo, so `npm run format:check` stays green
const options = (await prettier.resolveConfig(out)) || {};
fs.writeFileSync(out, await prettier.format(JSON.stringify(tool), { ...options, parser: 'json' }));
console.log(`wrote ${out} (${code.length} chars of script)`);
