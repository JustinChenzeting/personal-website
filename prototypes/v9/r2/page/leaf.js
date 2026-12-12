// The glyph silhouette is rasterised once at display density. Only the small
// paper-grain mask changes between frames. The HTML remains selectable.
(() => {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const pointer = matchMedia('(min-width: 701px) and (hover: hover) and (pointer: fine)');
  let targetAngle = 0, angle = 0, raf = 0, heroWords = [];
  window.addEventListener('pointermove', event => {
    if (raf && pointer.matches) targetAngle = Math.max(-8, Math.min(8, (event.clientX / innerWidth * 2 - 1) * 8));
  }, {passive: true});

  function surface(width, height) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.ceil(width));
    canvas.height = Math.max(1, Math.ceil(height));
    return canvas;
  }

  const grain = surface(64, 64);
  const grainCtx = grain.getContext('2d');
  if (!grainCtx) return;
  const specks = grainCtx.createImageData(64, 64);
  let seed = 173;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  for (let p = 0; p < specks.data.length; p += 4) {
    const value = random() < .55 ? 33 : 255;
    specks.data.set([value, value, value, Math.round(random() * 46)], p);
  }
  grainCtx.putImageData(specks, 0, 0);

  // Deterministic, interpolated paper fibres at three scales.
  const field = Float32Array.from({length: 128 * 128}, random);
  function noise(x, y) {
    const u = Math.floor(x), v = Math.floor(y);
    const fx = x-u, fy = y-v;
    const i = (u & 127) + (v & 127) * 128;
    const j = (u & 127) + ((v + 1) & 127) * 128;
    const a = field[i] + (field[(i & ~127) + ((u+1) & 127)] - field[i]) * fx;
    const b = field[j] + (field[(j & ~127) + ((u+1) & 127)] - field[j]) * fx;
    return a + (b-a) * fy;
  }

  function split(element, script) {
    const wrapped = element.querySelectorAll('.leaf-word');
    if (wrapped.length) return [...wrapped];
    const words = script ? [element.textContent] : element.textContent.trim().split(/\s+/);
    const spans = [];
    element.replaceChildren();
    for (const text of words) {
      if (spans.length) element.append(' ');
      const span = document.createElement('span');
      span.className = 'leaf-word';
      const baseline = document.createElement('span');
      baseline.className = 'leaf-base';
      baseline.ariaHidden = 'true';
      const canvas = document.createElement('canvas');
      canvas.ariaHidden = 'true';
      span.append(text, baseline, canvas);
      element.append(span);
      spans.push(span);
    }
    return spans;
  }

  function glyph(span, script, animated) {
    const bounds = span.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return null;
    const style = getComputedStyle(span);
    const text = span.firstChild.data;
    const pad = Math.ceil(parseFloat(style.fontSize) * (script ? .28 : .13));
    const w = bounds.width + pad * 2, h = bounds.height + pad * 2;
    const dpr = devicePixelRatio || 1;
    const canvas = span.querySelector('canvas');
    canvas.width = Math.ceil(w * dpr);
    canvas.height = Math.ceil(h * dpr);
    Object.assign(canvas.style, {width: w + 'px', height: h + 'px', top: -pad + 'px', left: -pad + 'px'});
    const ink = surface(canvas.width, canvas.height), inkCtx = ink.getContext('2d');
    inkCtx.scale(dpr, dpr);
    inkCtx.font = style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily;
    inkCtx.letterSpacing = style.letterSpacing === 'normal' ? '0px' : style.letterSpacing;
    inkCtx.fillStyle = '#efe7d6';
    const baseline = span.querySelector('.leaf-base').getBoundingClientRect().top - bounds.top;
    inkCtx.fillText(text, pad, pad + baseline);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(ink, 0, 0);
    span.classList.add('inked');
    if (!animated) return null;
    if (script) return {ctx, ink, feather: .6 * parseFloat(style.fontSize) * dpr};

    const leaf = surface(ink.width, ink.height), metal = leaf.getContext('2d');
    metal.drawImage(ink, 0, 0);
    metal.globalCompositeOperation = 'source-in';
    const gradient = metal.createLinearGradient(0, 0, leaf.width * .85, leaf.height);
    gradient.addColorStop(0, '#e9d9a6');
    gradient.addColorStop(.46, '#c9a45c');
    gradient.addColorStop(1, '#8a7346');
    metal.fillStyle = gradient;
    metal.fillRect(0, 0, leaf.width, leaf.height);
    metal.globalCompositeOperation = 'source-atop';
    metal.fillStyle = metal.createPattern(grain, 'repeat');
    metal.fillRect(0, 0, leaf.width, leaf.height);

    const mask = surface(w * .65, h * .65), mc = mask.getContext('2d');
    const pixels = mc.createImageData(mask.width, mask.height);
    const thresholds = new Uint8Array(mask.width * mask.height);
    for (let y = 0, i = 0; y < mask.height; y++) {
      for (let x = 0; x < mask.width; x++, i++) {
        const nx = x / mask.width, ny = y / mask.height;
        const fibres = .6 * noise(x / 12, y / 9) + .27 * noise(x / 3, y / 4) + .13 * noise(x, y);
        const edge = .53 * nx + .1 * ny + .37 * fibres;
        thresholds[i] = edge * 238;
      }
    }
    return {ctx, ink, leaf, mask, mc, pixels, thresholds, x:bounds.left-pad, y:bounds.top-pad, w, h, dpr};
  }

  function maskLeaf(word, progress) {
    const {ctx, ink, mask, mc, pixels, thresholds} = word;
    const edge = progress * 255;
    for (let i = 0; i < thresholds.length; i++) pixels.data[i * 4 + 3] = (edge - thresholds[i]) * 15;
    mc.putImageData(pixels, 0, 0);
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(mask, 0, 0, ink.width, ink.height);
  }

  function draw(word, elapsed, duration, sweep, region) {
    const {ctx, ink, leaf} = word;
    const w = ink.width, h = ink.height;
    const t = Math.max(0, Math.min(1, elapsed / duration));
    word.progress = t;
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, w, h);
    if (sweep >= 1) { ctx.drawImage(ink, 0, 0); return; }
    if (elapsed <= 0) return;
    ctx.drawImage(leaf, 0, 0);
    if (t < 1) {
      maskLeaf(word, t);
    } else if (sweep > 0) {
      // One light crosses the entire inscription, including both scripts.
      const radians = (24 + angle) * Math.PI / 180;
      const dx = Math.cos(radians), dy = Math.sin(radians);
      const extent = region.width * dx + region.height * dy, band = extent * .18;
      const origin = (word.x - region.x) * dx + (word.y - region.y) * dy;
      const center = sweep * (extent + 2 * band) - band - origin;
      const a = (center - band) * word.dpr, b = (center + band) * word.dpr;
      const light = ctx.createLinearGradient(a * dx, a * dy, b * dx, b * dy);
      light.addColorStop(0, 'rgba(255,237,180,0)');
      light.addColorStop(.50, 'rgba(255,242,199,.73)');
      light.addColorStop(1, 'rgba(255,237,180,0)');
      ctx.globalCompositeOperation = 'source-atop';
      ctx.fillStyle = light;
      ctx.fillRect(0, 0, w, h);
      ctx.globalAlpha = sweep;
      ctx.drawImage(ink, 0, 0);
      ctx.globalAlpha = 1;
    }
  }

  function writeScript({ctx, ink, feather}, elapsed) {
    const w = ink.width, h = ink.height;
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(ink, 0, 0);
    if (elapsed >= 1500) return;

    // The nib takes 900 ms. Sample its earlier positions so each stroke
    // dries for 600 ms even as the pen accelerates and slows down.
    function position(ms) {
      const t = Math.min(1, Math.max(0, ms / 900));
      return t < .5 ? 2*t*t : 1 - 2*(1-t)*(1-t);
    }
    const travel = w + feather;
    const color = ctx.createLinearGradient(0, 0, travel, 0);
    for (let i = 0; i <= 16; i++) {
      const wet = i / 16;
      const x = position(elapsed - (1 - wet) * 600);
      color.addColorStop(x, `rgb(${239-38*wet} ${231-67*wet} ${214-122*wet})`);
    }
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, w, h);
    if (elapsed < 900) {
      const tip = position(elapsed) * travel;
      const edge = ctx.createLinearGradient(tip - feather, 0, tip, 0);
      edge.addColorStop(0, '#000');
      edge.addColorStop(1, 'transparent');
      ctx.globalCompositeOperation = 'destination-in';
      ctx.fillStyle = edge;
      ctx.fillRect(0, 0, w, h);
    }
  }

  let acceleratedAt = 0;
  function run(duration, paint) {
    acceleratedAt = 0;
    const start = performance.now();
    function tick(now) {
      const extra = acceleratedAt ? Math.max(0, now - acceleratedAt) * 4 : 0;
      const elapsed = Math.max(0, Math.min(now - start + extra, duration));
      paint(elapsed);
      raf = elapsed < duration ? requestAnimationFrame(tick) : 0;
    }
    tick(start);
  }

  function stop() { cancelAnimationFrame(raf); raf = 0; }
  window.leafType = {
    stop,
    get busy() { return !!raf; },
    hurry() { acceleratedAt ||= performance.now(); },
    recede(duration) {
      stop();
      if (!heroWords.length) return false;
      // Freeze the actual gold/ivory mix if scrolling interrupts the entrance.
      for (const {ctx, leaf} of heroWords) {
        const copy = leaf.getContext('2d');
        copy.globalCompositeOperation = 'copy';
        copy.drawImage(ctx.canvas, 0, 0);
      }
      run(duration, elapsed => {
        for (const word of heroWords) {
          word.ctx.globalCompositeOperation = 'copy';
          word.ctx.drawImage(word.leaf, 0, 0);
          maskLeaf(word, (word.progress ?? 1) * (1 - elapsed / duration));
        }
      });
      return true;
    },
    play(elements, {hero = false, fast = false, script = false, still = false} = {}) {
      stop();
      const motion = !reduce.matches && !document.hidden;
      const words = elements.flatMap(el => split(el, script))
        .map(span => glyph(span, script, motion && (hero || !still))).filter(Boolean);
      heroWords = hero ? words : [];
      if (still || !words.length) return 0;
      if (script) {
        const duration = 690;
        // Scale the original nib and drying times together.
        run(duration, elapsed => writeScript(words[0], elapsed * 1500 / duration));
        return duration;
      }
      const sheen = hero ? (fast ? 130 : 510) : 70;
      const step = hero ? (fast ? 35 : 90) : 18;
      const delayFor = index => hero && !fast && index === words.length - 1 ? 400 : index * step;
      const duration = hero ? (fast ? 270 : 740) : Math.max(180, 450 - sheen - (words.length - 1) * step);
      const x = Math.min(...words.map(w => w.x)), y = Math.min(...words.map(w => w.y));
      const region = {x, y, width:Math.max(...words.map(w => w.x + w.w)) - x,
        height:Math.max(...words.map(w => w.y + w.h)) - y};
      const sweepStart = duration + delayFor(words.length - 1);
      const complete = sweepStart + sheen;
      run(complete, elapsed => {
        angle += (targetAngle - angle) * .1;
        const sweep = Math.max(0, Math.min(1, (elapsed - sweepStart) / sheen));
        words.forEach((word, index) => draw(word, elapsed - delayFor(index), duration, sweep, region));
      });
      return complete;
    }
  };
})();
