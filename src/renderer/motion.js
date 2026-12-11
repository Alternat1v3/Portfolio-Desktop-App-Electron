/*
 * A small animation engine: one requestAnimationFrame loop shared by every
 * animation, transform and opacity only, and a single switch for reduced motion.
 *
 *   Motion.tween({ duration, ease, update(t), done() })  -> cancel()
 *   Motion.loop(fn(dt, now))                             -> stop()
 *   Motion.reveal(root)    staggered fade-up as elements enter the viewport
 *   Motion.reduced         true when the OS asks for less motion
 */
(function () {
  const media = matchMedia('(prefers-reduced-motion: reduce)');
  const listeners = new Set();

  const ease = {
    linear: (t) => t,
    outCubic: (t) => 1 - Math.pow(1 - t, 3),
    outQuint: (t) => 1 - Math.pow(1 - t, 5),
    outExpo: (t) => (t === 1 ? 1 : 1 - Math.pow(2, -10 * t)),
    inOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
    inOutSine: (t) => -(Math.cos(Math.PI * t) - 1) / 2,
  };

  // One shared ticker. It only runs while something is subscribed.
  const subscribers = new Set();
  let frame = 0;
  let last = 0;
  function tick(now) {
    const dt = last ? Math.min(now - last, 64) : 16.7;
    last = now;
    for (const fn of Array.from(subscribers)) fn(dt, now);
    frame = subscribers.size ? requestAnimationFrame(tick) : 0;
    if (!frame) last = 0;
  }
  function subscribe(fn) {
    subscribers.add(fn);
    if (!frame) frame = requestAnimationFrame(tick);
    return () => subscribers.delete(fn);
  }

  const Motion = {
    ease,
    get reduced() { return media.matches; },
    onReducedChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },

    /** Run fn every frame until the returned stop() is called. */
    loop(fn) { return subscribe(fn); },

    /** Animate t from 0 to 1. With reduced motion it jumps straight to the end. */
    tween({ duration = 600, delay = 0, ease: e = ease.outQuint, update, done }) {
      if (Motion.reduced || duration <= 0) {
        update && update(1);
        done && done();
        return () => {};
      }
      let elapsed = -delay;
      let finished = false;
      const stop = subscribe((dt) => {
        elapsed += dt;
        if (elapsed < 0) return;
        const p = Math.min(1, elapsed / duration);
        update && update(e(p), p);
        if (p === 1) {
          finished = true;
          stop();
          done && done();
        }
      });
      return () => { if (!finished) stop(); };
    },

    /** Linear interpolation helper. */
    mix(a, b, t) { return a + (b - a) * t; },

    /**
     * Fade elements with [data-reveal] up into place the first time they are
     * seen. Siblings that appear together are staggered.
     */
    reveal(root) {
      const items = root.querySelectorAll('[data-reveal]:not([data-revealed]):not([data-reveal-pending])');
      if (Motion.reduced) {
        items.forEach((el) => { el.dataset.revealed = ''; el.style.opacity = ''; el.style.transform = ''; });
        return;
      }
      items.forEach((el) => { el.dataset.revealPending = ''; el.style.opacity = '0'; el.style.transform = 'translate3d(0, 18px, 0)'; });
      const io = new IntersectionObserver((entries) => {
        const visible = entries.filter((en) => en.isIntersecting).map((en) => en.target);
        visible.forEach((el, i) => {
          io.unobserve(el);
          el.dataset.revealed = '';
          const step = Number(el.dataset.revealDelay || 0) + i * 70;
          Motion.tween({
            duration: 900,
            delay: step,
            ease: ease.outQuint,
            update(t) {
              el.style.opacity = String(t);
              el.style.transform = `translate3d(0, ${(1 - t) * 18}px, 0)`;
            },
            done() { el.style.opacity = ''; el.style.transform = ''; },
          });
        });
      }, { threshold: 0.08 });
      items.forEach((el) => io.observe(el));
    },
  };

  media.addEventListener('change', () => listeners.forEach((fn) => fn(media.matches)));
  window.Motion = Motion;
})();
