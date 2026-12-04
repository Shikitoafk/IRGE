'use strict';
(() => {
  const motion = window.gsap;
  if (!motion) return;
  const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
  const one = selector => document.querySelector(selector);
  function reveal(targets, offset = 10) {
    if (preference.matches) return;
    motion.fromTo(targets, { opacity: 0, y: offset }, {
      opacity: 1, y: 0, clearProps: 'opacity,transform',
      duration: .32, ease: 'power2.out', overwrite: true
    });
  }
  function whenShown(element, attribute, visible, target) {
    let before = false;
    const update = () => {
      const shown = visible();
      if (shown && !before) reveal(target);
      before = shown;
    };
    new MutationObserver(update).observe(element, { attributes: true, attributeFilter: [attribute] });
    update();
  }
  const welcome = one('#welcome');
  const gallery = one('#offerGallery');
  const preparation = one('#offerPreparation');
  const drawing = one('#drawing');
  whenShown(welcome, 'open', () => welcome.open, '#welcome .modal-inner');
  whenShown(gallery, 'hidden', () => !gallery.hidden, '#offerGallery .offer-gallery-tools');
  whenShown(preparation, 'hidden', () => !preparation.hidden && !one('#customerOffer').hidden, '#offerPreparation .offer-prep-head');
  whenShown(drawing, 'data-tool', () => drawing.dataset.tool === 'explore', '#workspaceDock');
  const hero = one('#frontDoor');
  whenShown(hero, 'hidden', () => !hero.hidden && !welcome.open, '#frontDoor .project-brief');
})();
