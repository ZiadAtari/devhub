/* Replace the text of a textarea so that Ctrl+Z brings the old text back.
   Assigning .value throws away the browser's undo history; typing the text with execCommand keeps it.
   Very large texts are assigned directly because inserting them this way is slow. */
const UNDO_MAX = 2e6;

export function replaceText(el, text) {
  text = String(text).replace(/\r\n?/g, '\n');
  if (el.value === text) return;
  const top = el.scrollTop;
  if (text.length <= UNDO_MAX && el.value.length <= UNDO_MAX && document.execCommand) {
    el.focus();
    el.select();
    // a hidden textarea cannot take focus, and execCommand would then type into something else
    if (document.activeElement === el) document.execCommand(text ? 'insertText' : 'delete', false, text);
  }
  if (el.value !== text) {
    el.value = text;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }
  el.setSelectionRange(0, 0);
  el.scrollTop = top;
}
