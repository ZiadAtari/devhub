/* A sync credential kept in the secret vault instead of localStorage.
   The adapter's config only remembers that a credential is saved (`secretRef`);
   the value lives encrypted in the vault (Customize > Secrets). Configs written
   by older versions kept the value in a plain field: it moves into the vault the
   first time the adapter loads with the vault unlocked. */
import { store } from '../core/storage.js';
import { vault } from '../core/vault.js';
import { parseHostPattern, originOf } from '../core/permissions.js';
import { initSecretsSection } from '../core/secrets-ui.js';

initSecretsSection();

export function credentialSlot({ cfgKey, legacyField, secretId, label, kind }) {
  const readCfg = () => store.get(cfgKey, {}) || {};
  const hostsFor = url => {
    const origin = url ? originOf(url) : '';
    return origin && parseHostPattern(origin) ? [origin] : [];
  };

  const slot = {
    secretId,
    /** Sync: is a credential saved (in the vault, or still in the old plain field)? */
    has(cfg = readCfg()) {
      return Boolean(cfg.secretRef || cfg[legacyField]);
    },
    /** The value, or '' when none is saved. prompt: ask for the passphrase when the vault is locked. */
    async value({ prompt = false } = {}) {
      const cfg = readCfg();
      if (cfg.secretRef) {
        if (!(await vault.has(cfg.secretRef))) return '';
        return vault.reveal(cfg.secretRef, { prompt });
      }
      return String(cfg[legacyField] || '');
    },
    /** Saves a new value into the vault, bound to the origin of hostUrl when it is https. */
    async save(value, { hostUrl } = {}) {
      await vault.save({ id: secretId, label, kind, hosts: hostsFor(hostUrl), value });
      const cfg = readCfg();
      delete cfg[legacyField];
      store.set(cfgKey, { ...cfg, secretRef: secretId });
    },
    /** Keeps the saved value but re-binds it to a new endpoint. */
    async rebind(hostUrl) {
      const meta = await vault.get(secretId);
      if (meta) await vault.save({ ...meta, hosts: hostsFor(hostUrl) });
    },
    async clear() {
      await vault.remove(secretId).catch(() => {});
    },
    /** Moves a value from the old plain config field into the vault (skipped while locked). */
    async migrate({ hostUrl } = {}) {
      const cfg = readCfg();
      const legacy = cfg[legacyField];
      if (!legacy) return false;
      try {
        await vault.load();
        if (vault.isLocked()) return false;
        await slot.save(String(legacy), { hostUrl });
        return true;
      } catch (e) {
        return false;
      }
    },
  };
  return slot;
}
