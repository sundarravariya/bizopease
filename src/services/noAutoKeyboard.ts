// Phones: a text box only takes focus (and opens the keyboard) when the person tapped or typed just before.
// Pages that focus a box on open (autoFocus, .focus() after a lookup) would otherwise pop the keyboard
// over the screen. Desktops and hardware scanners are untouched (fine pointer).
const TEXT = /^(text|search|email|tel|url|number|password|)$/;

export function installNoAutoKeyboard() {
  if (typeof window === 'undefined' || !window.matchMedia?.('(pointer: coarse)').matches) return;
  let lastUser = 0;
  const mark = () => { lastUser = Date.now(); };
  window.addEventListener('pointerdown', mark, true);
  window.addEventListener('touchstart', mark, true);
  window.addEventListener('keydown', mark, true);
  document.addEventListener('focusin', e => {
    const el = e.target as HTMLElement;
    const isText = el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && TEXT.test(el.type)) || el.isContentEditable;
    if (!isText || Date.now() - lastUser < 1000 || el.dataset.allowAutofocus !== undefined) return;
    el.blur();
  }, true);
}
