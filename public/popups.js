// Gives every popup the same close control (top-right ×), Escape key and small width.
(() => {
  const boxes = () => [...document.querySelectorAll('dialog[open], .kita-modal-overlay > div')];
  const buttons = box => [...box.querySelectorAll('button:not(.popup-x)')];
  const closer = box => buttons(box).find(b => /^(×|✕|Close)$/.test(b.textContent.trim()))
    || buttons(box).find(b => b.textContent.trim() === 'Cancel');
  const decorate = () => boxes().forEach(box => {
    if (box.parentElement.classList.contains('kita-modal-overlay') && !box.classList.contains('popup-narrow') && box.offsetWidth && box.offsetWidth <= 560) box.classList.add('popup-narrow');
    const source = closer(box);
    let bar = box.querySelector(':scope > .popup-x-bar');
    if (!source) { if (bar) bar.remove(); return; }
    if (source.textContent.trim() !== 'Cancel') source.classList.add('popup-x-source');
    if (!bar) {
      bar = document.createElement('div');
      bar.className = 'popup-x-bar';
      const x = document.createElement('button');
      x.type = 'button'; x.className = 'popup-x'; x.textContent = '×';
      x.setAttribute('aria-label', 'Close popup');
      x.addEventListener('click', event => { event.stopPropagation(); closer(box)?.click(); });
      bar.appendChild(x);
      box.classList.add('popup-has-x');
      box.prepend(bar);
      setTimeout(() => { box.scrollTop = 0; }, 60); // open at the title, not at the focused button
    }
  });
  new MutationObserver(decorate).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['open'] });
  // Native dialogs already handle Escape; this covers the overlay popups.
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('dialog[open]')) return;
    const box = [...document.querySelectorAll('.kita-modal-overlay > div')].pop();
    if (box) closer(box)?.click();
  });
})();
