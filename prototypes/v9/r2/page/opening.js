(() => {
  const root = document.documentElement;
  if (!root.classList.contains('interactive')) return;
  const cover = document.querySelector('#opening');
  const film = cover.querySelector('video');
  const waitRule = document.querySelector('.opening-rule');
  const playButton = cover.querySelector('.opening-play');
  const content = [...document.querySelectorAll('.stage-content,.reader,.site-bar')];
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const phone = matchMedia('(max-width: 700px)');
  const stillsSource = new URLSearchParams(location.search).get('src') === 'stills';
  const manifestFile = stillsSource ? 'frames/manifest-stills.json' : 'frames/manifest.json';
  if (stillsSource) {
    // The archived comparison film has an unprinted flap.
    root.classList.add('original-stills');
    cover.setAttribute('aria-label', 'Justin Zeting Chen’s Website. The lamp is lit.');
    document.querySelector('#hero img').alt = 'An ivory envelope sealed with a cinnabar seal reading 陳澤霆印.';
    for (const img of document.querySelectorAll('.stills img')) {
      img.src = 'frames/800/' + img.src.split('/').pop() + '?v=20261205';
    }
  }
  const manifest = fetch(manifestFile, {cache:'no-cache'}).then(response => {
    if (!response.ok) throw new Error('Plate manifest unavailable');
    return response.json();
  });
  function signal() {
    if (Promise.withResolvers) return Promise.withResolvers();
    // Keep older browsers on the same opening path.
    let resolve;
    const promise = new Promise(done => { resolve = done; });
    return {promise, resolve};
  }
  const {promise: loadingReleased, resolve: releaseLoading} = signal();
  const {promise: plate, resolve: resolvePlate} = signal();
  const {promise: finished, resolve: release} = signal();
  const faces = [['EB Garamond', 'Justin'], ['Noto Serif TC', '陳澤霆'], ['Pinyon Script', 'Write']];
  const fontCount = document.fonts ? faces.length : 0;
  let fontsDone = 0, framesDone = 0, frameCount = 0, heroReady = false;
  let waiting, checkWait;
  function updateProgress() {
    waitRule.max = (frameCount + fontCount) || 1;
    waitRule.value = framesDone + fontsDone;
    checkWait?.();
  }
  if (document.fonts) {
    // A failed font has a usable CSS fallback and cannot make further progress.
    function settled() { fontsDone++; updateProgress(); }
    for (const [family, sample] of faces) {
      document.fonts.load('400 16px "' + family + '"', sample).then(settled, settled);
    }
  }
  function waitForCritical() {
    if (waiting) return waiting;
    waiting = new Promise(resolve => {
      let minimumElapsed = false;
      const cue = setTimeout(() => {
        waitRule.removeAttribute('aria-hidden');
        waitRule.classList.add('visible');
      }, 1200);
      const minimum = setTimeout(() => { minimumElapsed = true; checkWait(); }, 600);
      const maximum = setTimeout(done, 15000);
      function done() {
        clearTimeout(cue);
        clearTimeout(minimum);
        clearTimeout(maximum);
        waitRule.classList.remove('visible');
        waitRule.setAttribute('aria-hidden', 'true');
        checkWait = null;
        releaseLoading();
        resolve();
      }
      checkWait = () => {
        if (closing || (heroReady && frameCount && framesDone === frameCount &&
            fontsDone === fontCount && minimumElapsed)) done();
      };
    });
    return waiting;
  }
  // Leave bandwidth for the running film before requesting another background plate.
  let bufferWait;
  function hasHeadroom() {
    if (closing || !root.classList.contains('in-opening')) return true;
    const target = Math.min(film.duration, film.currentTime + 6);
    for (let i = 0; i < film.buffered.length; i++) {
      if (film.buffered.start(i) <= film.currentTime && film.buffered.end(i) >= target - .04) return true;
    }
    return false;
  }
  function backgroundSlot() {
    if (hasHeadroom()) return;
    if (!bufferWait) {
      bufferWait = new Promise(resolve => {
        const events = ['progress', 'timeupdate', 'canplaythrough'];
        const check = () => {
          if (!hasHeadroom()) return;
          for (const event of events) film.removeEventListener(event, check);
          bufferWait = null;
          resolve();
        };
        for (const event of events) film.addEventListener(event, check);
        finished.then(check);
      });
    }
    return bufferWait;
  }
  const opening = window.sequenceOpening = {
    manifest, finished, loadingReleased, backgroundSlot,
    skip: () => finish(true),
    get active() { return root.classList.contains('in-opening'); },
    plateReady() {
      heroReady = true;
      resolvePlate();
      updateProgress();
    },
    progress(done, total) {
      framesDone = done;
      frameCount = total;
      updateProgress();
    },
    preloadStills(images) {
      let done = 0;
      opening.progress(0, images.length);
      images.forEach((img, i) => {
        img.loading = 'eager';
        img.decode().catch(() => {}).then(() => {
          if (i === 0) opening.plateReady();
          opening.progress(++done, images.length);
        });
      });
    }
  };

  const top = () => { if (window.scrollY) window.scrollTo(0, 0); };
  top();
  content.forEach(el => { el.inert = true; });
  window.addEventListener('scroll', top, {passive:true});
  let closing = false;
  async function finish(skipNow = false) {
    if (!opening.active || (closing && !skipNow)) return;
    closing = true;
    film.pause();
    playButton.hidden = true;
    if (!skipNow && !waiting && !heroReady) {
      await new Promise(resolve => {
        const timeout = setTimeout(resolve, 15000);
        plate.then(() => { clearTimeout(timeout); resolve(); });
      });
      if (!opening.active) return;
    }
    // Skip can interrupt both the film's loading hold and a pending plate wait.
    checkWait?.();
    resolvePlate();
    window.removeEventListener('scroll', top);
    top();
    cover.inert = true;
    cover.setAttribute('aria-hidden','true');
    content.forEach(el => { el.inert = false; });
    root.classList.add('opening-finished');
    root.classList.remove('in-opening','preparing');
    try { localStorage.setItem('v9-r2-visited','1'); } catch {}
    releaseLoading();
    release(skipNow);
  }
  motion.addEventListener('change', () => { if (motion.matches) void finish(); });
  let holding = false, resumed = false, holdTime = 0, movieURL;
  finished.then(() => { if (movieURL) URL.revokeObjectURL(movieURL); });
  function play() {
    if (closing || document.hidden) return;
    film.play().then(() => {
      if (closing || holding) { film.pause(); return; }
      playButton.hidden = true;
      cover.dataset.beat = 'playing';
    }).catch(error => {
      if (closing || error.name === 'AbortError') return;
      if (error.name === 'NotAllowedError') playButton.hidden = false;
      else void finish();
    });
  }
  playButton.addEventListener('click', play);
  async function hold() {
    if (holding || closing) return;
    holding = true;
    film.pause();
    cover.dataset.beat = 'hold';
    // The photographed hold also covers seek latency on static file servers.
    // First visits resume the paused decoder in place. Returning visits use a
    // seekable blob because the local HTTP server does not serve byte ranges.
    if (movieURL) film.currentTime = holdTime;
    const seek = film.seeking ? new Promise(resolve => film.addEventListener('seeked',resolve,{once:true})) : Promise.resolve();
    await Promise.all([seek, waitForCritical()]);
    if (closing) return;
    holding = false;
    resumed = true;
    play();
  }
  function sample() {
    if (holding || resumed || closing) return;
    if (film.currentTime >= holdTime) { void hold(); return; }
    requestAnimationFrame(sample);
  }
  document.addEventListener('visibilitychange', () => {
    if (closing || holding || !film.currentSrc) return;
    if (document.hidden) film.pause();
    else if (film.readyState >= 2) play();
  });
  film.addEventListener('ended', () => { void finish(); });
  async function run() {
    const {film: media} = await manifest;
    // The letter is stationary at the start. Reuse the same decoded picture
    // for the short loading hold, even if playback is delayed.
    const poster = cover.querySelector('.opening-poster');
    for (const picture of cover.querySelectorAll('picture')) {
      if (motion.matches || closing) break;
      const files = media.holdUsesPoster ? poster : picture;
      const phoneSource = picture.querySelector('source');
      const desktopImage = picture.querySelector('img');
      phoneSource.srcset = new URL(files.querySelector('source').dataset.file, new URL(media.phone, document.baseURI)).href;
      desktopImage.src = new URL(files.querySelector('img').dataset.file, new URL(media.desktop, document.baseURI)).href;
    }
    if (media.surroundDesktop) root.style.setProperty('--surround-desktop', media.surroundDesktop);
    if (media.surroundPhone) root.style.setProperty('--surround-phone', media.surroundPhone);
    const grounds = [media.linenDesktop, media.linenPhone];
    const backdrop = new Image();
    backdrop.src = grounds[Number(phone.matches)];
    root.style.setProperty('--desk-desktop', 'url("' + grounds[0] + '")');
    root.style.setProperty('--desk-phone', 'url("' + grounds[1] + '")');
    await backdrop.decode().catch(() => {});
    if (motion.matches || closing) { await finish(); return; }
    const wide = innerWidth * devicePixelRatio >= 2200;
    const basename = phone.matches ? media.phone : wide && media.desktopWide ? media.desktopWide : media.desktop;
    const returning = root.hasAttribute('data-returning');
    const timing = phone.matches && media.phoneTiming ? media.phoneTiming : media;
    holdTime = (timing.holdFrame - 1) / timing.fps;
    film.defaultPlaybackRate = returning ? 2 : 1;
    const extensions = film.canPlayType('video/mp4; codecs="avc1.640028"') ? ['mp4','webm'] : ['webm','mp4'];
    if (returning) {
      cover.dataset.beat = 'hold';
      void waitForCritical();
      for (const ext of extensions) {
        if (!film.canPlayType('video/' + ext)) continue;
        try {
          const response = await fetch(basename + '.' + ext);
          if (!response.ok) continue;
          const data = await response.blob();
          if (closing) return;
          movieURL = URL.createObjectURL(data);
          film.src = movieURL;
          break;
        } catch { /* Try the other delivery format. */ }
      }
      if (!movieURL) { await finish(); return; }
    } else {
      for (const ext of extensions) {
        const source = document.createElement('source');
        source.src = basename + '.' + ext;
        source.type = 'video/' + ext;
        if (ext === extensions.at(-1)) source.addEventListener('error', () => { void finish(); });
        film.append(source);
      }
    }
    film.addEventListener('loadeddata', () => {
      if (closing) return;
      film.playbackRate = film.defaultPlaybackRate;
      if (returning) void hold();
      else { play(); sample(); }
    }, {once:true});
    film.addEventListener('error', () => { void finish(); });
    film.preload = 'auto';
    film.load();
  }
  if (location.protocol === 'file:') {
    manifest.catch(() => {});
    void finish();
  } else {
    run().catch(() => { opening.plateReady(); void finish(); });
  }
})();

// The opening is a 24 fps film. This decorative layer follows its clock and never holds playback.
(() => {
  const opening = window.sequenceOpening;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  if (!opening?.active || motion.matches || document.documentElement.classList.contains('original-stills')) return;
  const film = document.querySelector('.opening-film');
  const {sin, cos, PI, abs, min, max, hypot} = Math;

  function ease(value, from, to) {
    const f = min(1, max(0, (value - from) / (to - from)));
    return f * f * (3 - 2 * f);
  }

  // Follow the 50 mm lens, focus pull and two sensor shifts from Letter/studio/build.py.
  // The start and end quaternions are separated by .2035 radians. Distances are in mm.
  function camera(pull, width, height, phone) {
    const arc = .203500486;
    const a = sin(arc * (1 - pull)) / sin(arc), b = sin(arc * pull) / sin(arc);
    const w = .88328976*a + .93405175*b, x = .45364511*a + .35031334*b;
    const y = .08612721*a + .01129998*b, z = .08116293*a - .06855808*b;
    const distance = 110 * (585.85334 / 110) ** pull;
    const focal = 50 * width / (36 - (phone ? 12.33554 : 0) * pull);
    const cx = width * (.5 + (phone ? -.00380248 : .14020878) * pull);
    const cy = height / 2 - width * (phone ? .00524712 : .00344917) * pull;
    return (X, Y, Z) => {
      X -= 17 * (1 - pull);
      Y += 3 * (1 - pull);
      Z -= 1.86 * (1 - pull);
      const right = X*(1-2*(y*y+z*z)) + Y*2*(x*y+w*z) + Z*2*(x*z-w*y);
      const up = X*2*(x*y-w*z) + Y*(1-2*(x*x+z*z)) + Z*2*(y*z+w*x);
      const depth = X*2*(x*z+w*y) + Y*2*(y*z-w*x) + Z*(1-2*(x*x+y*y));
      const scale = focal / (distance - depth);
      const blur = 25 * abs(depth) * scale / ((19 + 61 * pull) * (distance - 50));
      return [cx + scale * right, cy - scale * up, scale, blur];
    };
  }

  // Four bowed triangles meet at the seal. Use the same rise as the folded stock in letter.py.
  const halfWidth = 90, halfHeight = 57, sealX = 17.21, sealY = -2.92;
  function paperHeight(x, y) {
    const across = (x - sealX) / ((x > sealX ? halfWidth : -halfWidth) - sealX);
    const along = (y - sealY) / ((y > sealY ? halfHeight : -halfHeight) - sealY);
    const rise = along > across ? (y > sealY ? 2 : 1.42) : (x > sealX ? 1.18 : .92);
    const fold = (1 - max(across, along)) / 1.014;
    return rise * (.24 + .76 * fold) + 1.36 * sin(PI * fold);
  }

  function makeGrains() {
    // Stable across replay, pause and skipped frames.
    let seed = 4180717516;
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const spread = () => random() + random() + random() - 1.5;
    const linen = Array.from({length: 46}, () => ({
      x: -156 + spread()*85, y: 32 + spread()*74, lift: 1.1 + random()**2*7,
      speed: 47 + random()*40, phase: random()*2*PI, delay: random()*.53,
      radius: .12 + .24*random()**2, light: random(), spin: .8 + random()*2.2
    }));

    // The main gust curls below the die. Smaller groups cross the other exposed panels.
    const paper = [];
    function wisp(count, {origin: [x, y], spread: [width, height], travel: [dx, dy], bend, delay}) {
      for (let i = 0; i < count; i++) {
        paper.push({
          x: x + spread()*width, y: y + spread()*height,
          dx: dx*(.72 + random()*.54), dy: dy + spread()*7, bend: bend + spread()*5,
          delay: delay + random()*.32, duration: 1.68 + random()*.65, radius: .087 + random()**1.6*.166,
          phase: random()*2*PI, lift: .08 + random()**2*.58, opacity: .56 + random()*.44,
          length: 1 + random()**1.6*1.03
        });
      }
    }
    wisp(27, {origin: [-21, -4], spread: [18, 14], travel: [65, -30], bend: -8, delay: .02});
    wisp(15, {origin: [-51, 18], spread: [24, 22], travel: [49, -22], bend: 3, delay: .33});
    wisp(12, {origin: [-13, 21], spread: [24, 9], travel: [58, 1], bend: 2, delay: .06});
    wisp(11, {origin: [39, 6], spread: [15, 24], travel: [36, -28], bend: 5, delay: .20});
    wisp(13, {origin: [-63, -25], spread: [28, 25], travel: [67, -8], bend: -2, delay: .54});
    return {paper, linen};
  }

  function sprite(color) {
    const stamp = document.createElement('canvas');
    stamp.width = stamp.height = 48;
    const ctx = stamp.getContext('2d');
    if (!ctx) return null;
    const fill = ctx.createRadialGradient(24, 24, 0, 24, 24, 24);
    for (const [offset, alpha] of [[0,1], [.29,.94], [.58,.49], [.78,.17], [1,0]]) {
      fill.addColorStop(offset, 'rgba(' + color + ',' + alpha + ')');
    }
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, 48, 48);
    return stamp;
  }

  function createLayer() {
    const phone = film.videoHeight > film.videoWidth;
    const canvas = document.createElement('canvas');
    canvas.width = phone ? 648 : 1600;
    canvas.height = phone ? 1152 : 900;
    canvas.className = 'opening-dust';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.pointerEvents = 'none';
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const umber = sprite('67,43,24'), cream = sprite('255,237,193'), flax = sprite('244,211,156');
    if (!umber || !cream || !flax) return null;
    const {paper, linen} = makeGrains();
    const ratio = phone ? .648 : 1;
    film.after(canvas);

    function dab(stamp, x, y, radius, alpha, stretch = 1) {
      if (alpha <= .008) return;
      ctx.globalAlpha = min(1, alpha);
      ctx.drawImage(stamp, x - radius*stretch, y - radius, 2*radius*stretch, 2*radius);
    }

    function draw(t) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const fade = ease(t, .13, .5) * (1 - ease(t, 2.17, 2.83));
      if (!fade) return;
      const f = min(1, max(0, (t * 24 - 3) / 65));
      const pull = f*f*f*(10 + f*(6*f - 15));
      const project = camera(pull, canvas.width, canvas.height, phone);
      const lampZ = 51 + 132 * pull;
      for (const p of paper) {
        const travel = ease(t - p.delay, 0, p.duration);
        const gust = sin(travel * PI), spin = p.phase + travel * 14;
        const X = p.x + p.dx * travel;
        const Y = p.y + p.dy * travel + gust * (p.bend + 1.3 * sin(spin));
        const seal = ease(max(abs(X - sealX), abs(Y - sealY)), 17.7, 21.3);
        const title = ease(max(abs(X) - 36, abs(Y - 36)), 4, 7);
        const edge = ease(min(halfWidth - abs(X), halfHeight - abs(Y)), 0, 3);
        const alpha = fade * seal * title * edge * p.opacity * ease(t - .35*p.delay, .11, .38);
        if (alpha < .01) continue;

        const base = paperHeight(X, Y);
        const lift = p.radius * .54 + p.lift * gust * sin(spin)**2;
        const [x, y, scale, blur] = project(X, Y, base + lift);
        if (x < -24 || x > canvas.width + 24 || y < -24 || y > canvas.height + 24) continue;
        const core = hypot(1.42 * ratio, p.radius * scale);
        const radius = hypot(core, blur * .44);
        const opacity = alpha * (core / radius)**1.4;

        // Trace the window light to the paper. The shadow widens and separates during a hop.
        const slope = lift / (lampZ - base - lift);
        const [sx, sy] = project(X + (91 + 19*pull + X)*slope, Y - (56 + 6*pull - Y)*slope, base);
        const shadow = hypot(radius * 1.1, scale * lift * .53);
        dab(umber, sx, sy, shadow, opacity * .56 * (radius / shadow)**2, 1.24);

        const tilt = sin(spin + p.phase);
        const angle = .36 * sin(p.phase * 7) + .32 * tilt;
        const c = cos(angle), s = sin(angle);
        ctx.setTransform(c, s, -s, c, x, y);
        dab(umber, 0, 0, radius * 1.12, opacity * .94, p.length);
        dab(cream, -radius * .36, -radius * .44, radius * .73, opacity * (.51 + .22*tilt), p.length);
        ctx.resetTransform();
      }

      // The softer part of the same breeze becomes visible over the linen as the camera rises.
      for (const p of linen) {
        const time = t - p.delay;
        const lift = ease(time, .73, 1.69);
        const sweep = p.speed * (time * .27 + .82 * lift - .5);
        const phase = p.phase + time * p.spin;
        const X = p.x + sweep + 1.7 * sin(phase);
        const Y = p.y - .28*sweep + 3*cos(phase*.83) + 4*sin(.043*X + time*2);
        const edge = ease(max(abs(X) - halfWidth, abs(Y) - halfHeight), 0, 3);
        const alpha = fade * edge * ease(time, .65, 1.21) * (.54 + .46*p.light) * (.64 + .36*sin(phase*.67)**2);
        if (alpha < .01) continue;
        const Z = .24 + p.lift * (.23 + .68*sin(PI*lift)) + .48 * (1 + sin(1.54*phase));
        const [x, y, scale, blur] = project(X, Y, Z);
        const size = p.radius * scale;
        const radius = hypot(.93 * ratio, size, min(11 * ratio, blur * .58));
        const opacity = alpha * min(1, (size + ratio * .5) / radius)**1.16;
        dab(p.light > .4 ? cream : flax, x, y, radius * 1.17, opacity * .75, 1.18);
        dab(flax, x, y, radius * 2.5, opacity * .06);
      }
    }
    return {draw, remove() { canvas.remove(); canvas.width = 0; }};
  }

  const videoFrames = !!film.requestVideoFrameCallback && !!film.cancelVideoFrameCallback;
  let layer, pending, lastFrame = -1;
  function pause() {
    if (pending == null) return;
    if (videoFrames) film.cancelVideoFrameCallback(pending);
    else cancelAnimationFrame(pending);
    pending = null;
  }
  function dispose() {
    pause();
    film.removeEventListener('playing', schedule);
    film.removeEventListener('pause', pause);
    layer?.remove();
    layer = null;
  }
  function playing() {
    return opening.active && !document.hidden && !film.paused && !motion.matches;
  }
  function schedule() {
    if (pending != null || !playing()) return;
    pending = videoFrames ? film.requestVideoFrameCallback(tick) : requestAnimationFrame(tick);
  }
  function tick(now, frame) {
    pending = null;
    if (!playing()) return;
    const number = frame ? Math.round(frame.mediaTime * 24) : Math.floor(film.currentTime * 24);
    if (number >= 68) return dispose();
    if (number > 3 && number !== lastFrame) {
      layer ??= createLayer();
      if (!layer) return dispose();
      layer.draw(number / 24);
      lastFrame = number;
    }
    schedule();
  }
  opening.loadingReleased.then(() => {
    if (!opening.active || motion.matches) return;
    film.addEventListener('playing', schedule);
    film.addEventListener('pause', pause);
    opening.finished.then(dispose);
    schedule();
  });
})();
