/* Turns a Style Pack object into the JSON text we commit, shared by the built-in theme generator
   (scripts/themes/build.mjs) and the sample pack generators (samples/packs/_kit/kit.mjs).
   The pack is validated exactly as DevHub's importer does, and a pack that would lose anything on
   import (any warning) is refused. */
import prettier from 'prettier';
import { validatePack } from '../../src/core/theme-schema.js';

/** Validates `pack` and returns it formatted with the repo's Prettier config for `file`. */
export async function formatPack(pack, file) {
  const label = pack?.id || 'pack';
  const r = validatePack(JSON.stringify(pack), { lenient: true });
  if (!r.ok) throw new Error(`${label}: ${r.error}`);
  if (r.warnings?.length) throw new Error(`${label} has warnings:\n  ${r.warnings.join('\n  ')}`);
  const config = (await prettier.resolveConfig(file)) || {};
  return prettier.format(JSON.stringify(pack), { ...config, parser: 'json' });
}
