import {loadAssets, framePaths, suitableSize, FrameTier} from './sequence.js?v=20261215-1';
import {mountScroll} from './scroll.js?v=20261212-3';

const root = document.documentElement;
const canvas = document.querySelector('#plate');
const plate = document.querySelector('.plate');
const poster = document.querySelector('#poster');
const imprint = document.querySelector('#letter-imprint');
const write = document.querySelector('.write');
const motion = matchMedia('(prefers-reduced-motion: reduce)');
const opening = window.sequenceOpening;
const imprintReady = imprint.querySelector('img').decode().catch(() => { imprint.hidden = true; });
const heroReady = () => imprintReady.then(opening.plateReady);
const clamp = value => Math.max(0, Math.min(1, value));

async function start() {
  const {manifest, record, canUseAvif} = await loadAssets();
  const reader = window.stageCatalogue;
  // A late response must not take over a gallery the visitor is already reading.
  if (reader.usingStills) return;
  const {buttonFrame} = manifest;
  write.hidden = false;
  if (record) reader.hydrate(record);
  const sizes = [...new Set(manifest.sizes)].sort((a, b) => a - b);
  const fittedSize = width => {
    const selected = suitableSize(sizes, width, devicePixelRatio);
    return manifest.tierSources?.[selected] ?? selected;
  };
  const path = framePaths(manifest, canUseAvif);
  const webp = framePaths(manifest, false);
  const fallback = manifest.fallbackSize ? n => webp(manifest.fallbackSize, n) : null;
  const ctx = canvas.getContext('2d', {alpha: true});
  const states = manifest.states.map(state => {
    const figure = document.getElementById(state.id);
    const link = document.querySelector('nav a[href="#' + state.id + '"]');
    if (link) link.querySelector('.numeral').textContent = state.label === '✉' ? '✉\uFE0E' : state.label;
    return {...state, figure, link, img: figure.querySelector('img'),
      frame: state.id === 'hero' ? 1 : Math.floor((state.hold[0] + state.hold[1]) / 2)};
  });
  const [hero] = states;
  function stateAt(frame) {
    return states.findLastIndex(state => state.hold[0] <= frame);
  }
  function heroGate(tier, previews = states) {
    // The first hold is a single exposure. Only the static gallery needs
    // the other five previews before it opens.
    const total = 1 + previews.length;
    let done = 0;
    opening.progress(done, total);
    // A failed optional preview should not hold the opening until its timeout.
    const settled = () => {
      if (!tier.closed && opening.active) opening.progress(++done, total);
    };
    const jobs = previews.map(({img}) => {
      img.loading = 'eager';
      return img.decode().then(settled, settled);
    });
    jobs.push(Promise.resolve(tier.image(hero.frame)).then(settled, settled));
    return Promise.race([Promise.allSettled(jobs), opening.loadingReleased]);
  }
  let active, jump, stop = () => {};
  function showCorner(frame) {
    write.toggleAttribute('inert', opening.active || frame < buttonFrame);
    root.toggleAttribute('data-letter-sequence', frame < states[2].hold[0]);
  }
  function mark(state, inHold = true) {
    reader.show(inHold ? state.id : null);
    if (active === state) return;
    active?.link?.removeAttribute('aria-current');
    active = state;
    state.link?.setAttribute('aria-current', 'step');
    canvas.setAttribute('aria-label', state.img.alt);
  }

  function stills(initial) {
    root.classList.remove('motion', 'preparing');
    canvas.hidden = poster.hidden = true;
    let stillTier, furthest = -1;
    function upgradeImage(state) {
      const source = path(stillTier.size, state.frame);
      if (state.img.src === source) return;
      if (fallback) state.img.onerror = () => {
        state.img.onerror = null;
        state.img.src = fallback(state.frame);
      };
      state.img.src = source;
    }
    function syncImages() {
      const size = fittedSize(hero.img.getBoundingClientRect().width);
      if (size !== stillTier?.size) {
        stillTier?.dispose();
        stillTier = new FrameTier(size, path, fallback);
        furthest = -1;
        if (opening.active) {
          const gate = heroGate(stillTier);
          const tier = stillTier;
          Promise.resolve(tier.image(hero.frame)).then(async img => {
            if (tier.closed) return;
            heroReady();
            await gate;
            if (!tier.closed) hero.img.src = img.src;
          }).catch(() => hero.img.decode().then(heroReady).catch(() => {}));
        }
      }
      syncPosition();
    }
    function syncPosition() {
      const centre = window.innerHeight / 2;
      const centres = states.map(({figure}) => {
        const rect = figure.getBoundingClientRect();
        return rect.top + rect.height / 2;
      });
      const after = centres.findIndex(y => y >= centre);
      const right = after < 0 ? states.length - 1 : after;
      const left = Math.max(0, right - 1);
      const mix = clamp((centre - centres[left]) / (centres[right] - centres[left] || 1));
      const index = mix < 0.5 ? left : right;
      const end = Math.min(index + 1, states.length - 1);
      if (!opening.active && end > furthest) {
        furthest = end;
        for (const state of states.slice(0, furthest + 1)) upgradeImage(state);
      }
      mark(states[index]);
      showCorner(states[left].frame + (states[right].frame - states[left].frame) * mix);
    }
    if (initial) window.scrollTo(0, window.scrollY + initial.figure.getBoundingClientRect().top);
    syncImages();
    opening.finished.then(() => { if (!stillTier.closed) syncPosition(); });
    window.addEventListener('scroll', syncPosition, {passive: true});
    window.addEventListener('resize', syncImages);
    stop = () => {
      stillTier?.dispose();
      window.removeEventListener('scroll', syncPosition);
      window.removeEventListener('resize', syncImages);
    };
  }

  function animate(initial) {
    root.classList.add('motion');
    root.classList.remove('preparing');
    const fitted = () => fittedSize(plate.getBoundingClientRect().width);
    const reduced = motion.matches;
    const saveData = navigator.connection?.saveData;
    // The legacy lossless WebP set is much heavier. Only fetch that near a turn.
    const preloadCount = !reduced && !saveData && canUseAvif && manifest.formats?.avif
      ? manifest.count : 0;
    const makeTier = size => new FrameTier(size, path, fallback, preloadCount);
    let current = makeTier(fitted());
    let incoming, sharper, closed = false, painting = false;
    let shown = Number(canvas.dataset.frame) || 0, shownSize = 0;
    let wanted = shown || 1, previousTime = 0, request = 0, stepping = false;
    let requestedState = hero, failedFrame = 0;

    function crossfade(n) {
      const index = Math.max(0, stateAt(n));
      const left = states[index];
      if (n <= left.hold[1]) return {left, mix:0};
      const right = states[index + 1];
      return {left, right, mix:(n - left.hold[1]) / (right.hold[0] - left.hold[1])};
    }

    function syncCaption(painted) {
      if (!painted) return;
      if (reduced) {
        const {left, right, mix} = crossfade(painted);
        mark(mix > .5 ? right : left);
        return;
      }
      // Let the words arrive over the last few moving exposures. Both the
      // displayed plate and the scroll target must agree before showing them.
      const near = states.find(({hold:[first, last]}) =>
        painted >= first - 3 && painted <= last + 3 && wanted >= first - 4 && wanted <= last + 4);
      if (near && (stepping || near === requestedState)) mark(near);
      else reader.show(null);
    }

    let paintGeneration = 0;
    function streamWindow(frame, direction = 1) {
      if (closed || saveData) return;
      if (!reduced) {
        current.prefetchAhead(frame, direction, manifest.count);
      } else {
        const next = states[stateAt(frame) + 1];
        if (next) current.prefetchAhead(next.frame, 1, next.frame);
      }
    }

    function upgrade() {
      if (closed || opening.active || incoming || sharper) return;
      const size = fitted();
      if (size === current.size) return;
      const tier = makeTier(size);
      incoming = tier;
      samples(tier, wanted).then(() => {
        if (closed) return;
        incoming = null;
        sharper = tier;
        wake();
      }).catch(() => {
        tier.dispose();
        incoming = null;
      });
    }
    opening.finished.then(() => {
      if (closed) return;
      streamWindow(wanted);
      upgrade();
    });

    async function samples(tier, n) {
      if (reduced) {
        const {left, right, mix} = crossfade(n);
        if (!right) return [await tier.image(left.frame)];
        return [...await Promise.all([tier.image(left.frame), tier.image(right.frame)]), mix];
      }
      return [await tier.image(n)];
    }

    // Projection of the printed area measured on the original Blender flap.
    // Each row maps the unit plate by a 2x2 matrix and an offset in percent.
    // Frame 13 is still closed. At 23 the printed face has turned away.
    const firstLift = 14;
    const lift = [
      [1.00022, -0.00119, -0.00149, 0.99039, 0.0359, 0.4337],
      [1.00056, -0.0047, -0.0059, 0.96161, 0.1587, 1.5868],
      [1.00098, -0.01056, -0.0133, 0.91346, 0.3719, 3.4869],
      [1.00137, -0.01883, -0.02386, 0.84504, 0.6865, 6.1671],
      [1.00159, -0.02964, -0.03776, 0.75528, 1.1157, 9.6689],
      [1.0015, -0.04308, -0.05522, 0.64333, 1.6728, 14.0246],
      [1.00093, -0.05918, -0.07631, 0.50908, 2.3686, 19.2415],
      [0.99977, -0.07787, -0.101, 0.3535, 3.2086, 25.2873],
      [0.99787, -0.09895, -0.12905, 0.17888, 4.1913, 32.0804]
    ];
    function placeImprint(frame, mix = 0) {
      const pose = !reduced && lift[frame - firstLift];
      const visible = reduced ? frame < states[1].hold[0] : frame < firstLift + lift.length;
      imprint.style.opacity = visible ? 1 - mix : 0;
      if (pose) {
        const [a, b, c, d, x, y] = pose;
        imprint.style.transform = `translate(${x}%, ${y}%) matrix(${a}, ${b}, ${c}, ${d}, 0, 0)`;
      } else {
        imprint.style.transform = '';
      }
    }

    function draw([image, next, mix], size, frame) {
      if (canvas.width !== size) canvas.width = canvas.height = size;
      ctx.clearRect(0, 0, size, size);
      ctx.globalAlpha = next ? 1 - mix : 1;
      ctx.drawImage(image, 0, 0, size, size);
      if (next) {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = mix;
        ctx.drawImage(next, 0, 0, size, size);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
      }
      placeImprint(frame, mix);
    }

    function wake() {
      if (!request && !painting && !closed) request = requestAnimationFrame(paint);
    }
    function follow(time) {
      if (!stepping || !shown || reduced) return wanted;
      // The scroll map already eases the movement. Limit late decodes without
      // a second spring or a jump to the end of the shot.
      const ms = previousTime ? time - previousTime : 16.67;
      const limit = Math.max(1, Math.min(4, Math.ceil(ms * .105)));
      const next = Math.max(shown - limit, Math.min(shown + limit, wanted));
      if (current.has(next)) return next;
      // An isolated late image must not freeze a turn. Stay between the
      // current pose and the scroll target, within the same four-frame limit.
      const direction = Math.sign(wanted - shown);
      for (let step = 1; step <= Math.min(4, Math.abs(wanted - shown)); step++) {
        const frame = shown + step * direction;
        if (current.has(frame)) return frame;
      }
      return next;
    }
    async function paint(time) {
      request = 0;
      painting = true;
      const generation = ++paintGeneration;
      let n = follow(time);
      const tier = sharper || current;
      previousTime = time;
      try {
        if (n === shown && tier.size === shownSize && n === Number(canvas.dataset.frame)) return;
        // Preserve the exact hand-off even when two frames advance together.
        if (!reduced && shown) {
          if (shown < buttonFrame && n > buttonFrame) n = buttonFrame;
          if (shown >= buttonFrame && n < buttonFrame) n = buttonFrame - 1;
        }
        if (!reduced && !stepping && !tier.has(n)) {
          // Keep an actual decoded exposure visible while the desired one loads.
          // The poster covers the first draw and the previous tier covers a resize.
          const nearest = tier.nearest(n, manifest.count);
          if (nearest && (!shown || nearest !== Number(canvas.dataset.frame))) {
            draw([tier.ready.get(tier.path(nearest))], tier.size, nearest);
            canvas.dataset.frame = nearest;
            syncCaption(nearest);
            canvas.hidden = false;
            poster.hidden = true;
          }
        }
        const images = await samples(tier, n);
        if (closed || generation !== paintGeneration || tier !== (sharper || current)) return;
        if (reduced && n !== wanted) return;
        if (shown && (n - shown) * (wanted - shown) < 0) {
          return;
        }
        draw(images, tier.size, n);
        shown = n;
        failedFrame = 0;
        shownSize = tier.size;
        canvas.dataset.frame = n;
        canvas.dataset.tier = tier.size;
        canvas.hidden = false;
        poster.hidden = true;
        showCorner(n);
        syncCaption(n);
        if (n === 1) heroReady();
        if (tier === sharper) {
          current.dispose();
          current = tier;
          sharper = null;
          streamWindow(wanted);
          upgrade();
        }
      } catch {
        if (closed || generation !== paintGeneration) return;
        if (tier === sharper) {
          sharper.dispose();
          sharper = null;
        } else if (shown && failedFrame !== n) {
          // The fitted image and low-resolution fallback both failed. Allow
          // one retry, then use the static gallery at the intended section.
          failedFrame = n;
          await new Promise(resolve => setTimeout(resolve, 250));
        } else {
          stop();
          stills(requestedState);
        }
      } finally {
        if (generation === paintGeneration) {
          painting = false;
          if (shown !== wanted || shownSize !== (sharper || current).size ||
              shown !== Number(canvas.dataset.frame)) wake();
          else previousTime = 0;
        }
      }
    }

    const navigation = mountScroll(states, {opening, reduced, reader, seek(frame, state, step) {
      stepping = step;
      const previous = wanted;
      requestedState = state;
      wanted = frame;
      syncCaption(Number(canvas.dataset.frame));
      if (frame === previous && shown) return;
      if (!opening.active && frame !== previous) streamWindow(frame, Math.sign(frame - previous));
      if (painting && (!stepping || current.has(frame) || (wanted - shown) * (previous - shown) <= 0)) {
        // A slow request for the previous scroll position must not lock out
        // a fresh draw, especially when reversing into cached exposures.
        paintGeneration++;
        painting = false;
      }
      wake();
    }});
    jump = navigation.jump;
    const resize = new ResizeObserver(upgrade);
    resize.observe(plate);
    let density;
    function watchDensity() {
      density = matchMedia('(resolution: ' + devicePixelRatio + 'dppx)');
      density.addEventListener('change', densityChanged, {once: true});
    }
    function densityChanged() { watchDensity(); upgrade(); }
    watchDensity();
    stop = () => {
      closed = true;
      resize.disconnect();
      density.removeEventListener('change', densityChanged);
      navigation.destroy();
      cancelAnimationFrame(request);
      current.dispose();
      incoming?.dispose();
      sharper?.dispose();
      jump = null;
    };
    if (initial && !opening.active) jump(initial, true);
    wake();
    // The HTML still also covers a failed or stalled first fitted decode.
    poster.src = (initial || hero).img.src;
    poster.alt = (initial || states[0]).img.alt;
    if (canvas.hidden) placeImprint((initial || hero).frame);
    poster.hidden = false;
    if (opening.active && !reduced) {
      void heroGate(current, []);
      // Leave the film first use of the connection. Never gate entry on warming.
      Promise.resolve(opening.backgroundSlot()).then(() => {
        if (opening.active) streamWindow(wanted);
      });
    } else streamWindow(wanted);
  }

  for (const state of states) {
    state.link?.addEventListener('click', event => {
      if (!jump || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      jump(state);
    });
  }
  write.addEventListener('click', event => {
    if (!jump || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    jump(states.find(state => state.id === 'envelope'));
  });
  function select(initial) {
    stop();
    if (!ctx || !window.Lenis) stills(initial);
    else animate(initial);
  }
  // Both motion modes use the same geometry. Preserve the exact scroll offset
  // when the system setting changes, including a position inside a transition.
  motion.addEventListener('change', () => select());
  const linked = states.find(state => '#' + state.id === location.hash);
  select(opening.active ? undefined : linked);
  if (opening.active && linked && linked.id !== 'hero') {
    opening.finished.then(() => requestAnimationFrame(() => {
      if (jump) jump(linked);
      else window.scrollTo(0, window.scrollY + linked.figure.getBoundingClientRect().top);
    }));
  }
}

// Let the importer's stills fallback handle both load and initialization errors.
await start();
