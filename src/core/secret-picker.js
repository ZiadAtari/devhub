/* =============================================================================
   SAVED KEY FIELD: lets a built-in tool take a key from the secret vault
   instead of a typed value. Adds a "Key source" select next to an input:
   "Type key" (the input), each saved secret of the given kinds, and "Save a key…".
   The value is only decrypted when the tool asks for it and never shown.
   ============================================================================= */
import { toast } from './ui.js';
import { esc } from './util.js';
import { vault } from './vault.js';
import { initSecretsSection, openQuickSecretDialog } from './secrets-ui.js';

const TYPE = '';
const ADD = '__add';

/**
 * @param {HTMLInputElement|HTMLTextAreaElement} input the field a key is typed into
 * @param {{ kinds?: string[], onChange?: () => void }} [opts]
 * @returns {{ value(opts?: { prompt?: boolean }): Promise<string>, secretId(): string, select: HTMLSelectElement }}
 */
export function savedKeyField(input, { kinds = ['signing-key', 'api-key'], onChange } = {}) {
  initSecretsSection();
  const sel = document.createElement('select');
  sel.className = 'input sec-src';
  sel.setAttribute('aria-label', 'Key source');
  input.after(sel);
  let chosen = TYPE;

  const fill = async () => {
    const items = (await vault.list()).filter(m => kinds.includes(m.kind));
    if (chosen && !items.some(m => m.id === chosen)) setChosen(TYPE);
    sel.innerHTML =
      `<option value="">Type key</option>` +
      items.map(m => `<option value="${esc(m.id)}">Saved: ${esc(m.label)}</option>`).join('') +
      `<option value="${ADD}">Save a key…</option>`;
    sel.value = chosen;
  };
  const setChosen = id => {
    chosen = id;
    input.hidden = Boolean(id);
    sel.classList.toggle('sec-src-on', Boolean(id));
    sel.value = id;
    onChange?.();
  };

  sel.addEventListener('change', async () => {
    const v = sel.value;
    if (v === ADD) {
      sel.value = chosen;
      openQuickSecretDialog({
        prefill: { kind: kinds[0] },
        allowedKinds: kinds,
        onSaved: async saved => {
          await fill();
          if (saved && kinds.includes(saved.kind)) setChosen(saved.id);
        },
      });
      return;
    }
    if (v) {
      try {
        await vault.reveal(v, { prompt: true }); // unlocks a passphrase vault once, up front
      } catch (e) {
        sel.value = chosen;
        if (vault.isLocked()) return;
        return toast(e.message, 'error');
      }
    }
    setChosen(v);
  });
  const off = vault.onChange(() => (sel.isConnected ? fill() : off()));
  fill();

  return {
    select: sel,
    secretId: () => chosen,
    async value({ prompt = true } = {}) {
      return chosen ? vault.reveal(chosen, { prompt }) : input.value;
    },
  };
}
