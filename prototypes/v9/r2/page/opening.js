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
  // Measure from navigation. Leave a little room for the final browser paint.
  const startupLimitMs = 10000;
  const timeLeft = () => Math.max(0, startupLimitMs - 100 - performance.now());
  const movieLeft = () => Number.isFinite(film.duration)
    ? (film.duration - film.currentTime) * 1000 / film.playbackRate : 0;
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
      // A slow first response can use up the stationary hold. Reserve the
      // camera move at its authored speed, even if a font is still pending.
      const maxHoldMs = Math.max(0, timeLeft() - movieLeft() - 150);
      const minimum = setTimeout(() => { minimumElapsed = true; checkWait(); }, Math.min(600, maxHoldMs));
      const latest = setTimeout(done, maxHoldMs);
      function done() {
        clearTimeout(cue);
        clearTimeout(minimum);
        clearTimeout(latest);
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
    skip: () => finish('skip'),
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
  // If the film cannot reach its matching final pose, expose the inert hero
  // underneath it and dissolve before the deadline. Skip remains immediate.
  const stage = document.querySelector('.stage-content');
  let fade;
  const fadeTimer = setTimeout(() => {
    const left = timeLeft();
    if (!opening.active || motion.matches || !left || !cover.animate) return;
    if (!film.paused && film.readyState >= 3 && movieLeft() < left - 50) return;
    stage.style.visibility = 'visible';
    fade = cover.animate([{opacity:1}, {opacity:0}],
      {duration:Math.max(0, left - 20), easing:'ease-in-out', fill:'forwards'});
  }, Math.max(0, timeLeft() - 300));
  const deadline = setTimeout(() => finish('timeout'), timeLeft());
  const movieRequest = new AbortController();
  async function finish(reason = 'end') {
    const forced = reason === 'skip' || reason === 'timeout';
    if (!opening.active || (closing && !forced)) return;
    closing = true;
    film.pause();
    playButton.hidden = true;
    if (!forced && !waiting && !heroReady) {
      await plate;
      if (!opening.active) return;
    }
    clearTimeout(fadeTimer);
    clearTimeout(deadline);
    if (fade) {
      fade.cancel();
      stage.style.removeProperty('visibility');
    }
    if (forced) {
      movieRequest.abort();
      film.removeAttribute('src');
      film.replaceChildren();
      film.load();
    }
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
    // Only an explicit Skip bypasses the reader's entrance animation.
    release(reason === 'skip');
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
      const [phoneSource, desktopSource] = picture.querySelectorAll('source');
      phoneSource.srcset = new URL(files.querySelector('source').dataset.file, new URL(media.phone, document.baseURI)).href;
      const desktop = new URL(files.querySelector('img').dataset.file, new URL(media.desktop, document.baseURI)).href;
      if (desktopSource) desktopSource.srcset = desktop;
      else picture.querySelector('img').src = desktop;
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
          const response = await fetch(basename + '.' + ext, {signal:movieRequest.signal});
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

  // Use the same two seeded currents on every visit and after a pause.
  function makeGrains() {
    let seed = 504203;
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const spread = () => random() + random() + random() - 1.5;
    function cloud(low, count) {
      return Array.from({length: count}, (_, i) => {
        const near = !low && i % 8 === 0;
        return {
          low, near,
          x: low ? -156 + spread()*85 : 5 + spread()*56,
          y: low ? 32 + spread()*74 : -10 + spread()*52,
          height: low ? 1.1 + random()**2*7 : near ? 25 + random()*29 : 2.5 + random()**2*18,
          flow: low ? 47 + random()*40 : 16 + random()*20,
          phase: random()*PI*2, delay: random()*.53,
          size: (low ? .12 : .048) + (low ? .24 : .116)*random()**2,
          accent: random(), spin: .8 + random()*2.2
        };
      });
    }
    return [...cloud(false, 43), ...cloud(true, 46)];
  }

  function sprite(color, soft = false) {
    const stamp = document.createElement('canvas');
    stamp.width = stamp.height = 48;
    const ctx = stamp.getContext('2d');
    if (!ctx) return null;
    const fill = ctx.createRadialGradient(24, 24, 0, 24, 24, 24);
    const stops = soft ? [[0,1], [.36,.73], [.72,.2], [1,0]] : [[0,1], [.29,.94], [.58,.49], [.78,.17], [1,0]];
    for (const [offset, alpha] of stops) {
      fill.addColorStop(offset, 'rgba(' + color + ',' + alpha + ')');
    }
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, 48, 48);
    return stamp;
  }

  function releaseCanvas(canvas) {
    canvas.remove();
    canvas.width = 0;
  }

  // Project the high left window onto the flap. Only the soft highlight needs
  // a separate blend surface. Shade and the light in the air sit beneath the dust.
  function windowLight(ctx) {
    if (!CSS.supports('mix-blend-mode', 'overlay')) return null;
    const {width, height} = ctx.canvas;
    const highlightCanvas = document.createElement('canvas');
    highlightCanvas.width = width / 4;
    highlightCanvas.height = height / 4;
    highlightCanvas.className = 'opening-light';
    highlightCanvas.setAttribute('aria-hidden', 'true');
    const highlightCtx = highlightCanvas.getContext('2d');
    if (!highlightCtx) return null;
    highlightCtx.scale(.25, .25);
    ctx.canvas.before(highlightCanvas);

    function band(surface, [x0, y0], [x1, y1], color, stops) {
      const gradient = surface.createLinearGradient(x0, y0, x1, y1);
      for (const [offset, alpha] of stops) {
        gradient.addColorStop(offset, 'rgba(' + color + ',' + alpha + ')');
      }
      surface.fillStyle = gradient;
      surface.fillRect(0, 0, width, height);
    }

    function draw(t, pull, project) {
      highlightCtx.clearRect(0, 0, width, height);
      const intensity = ease(t, .14, .86) * (1 - ease(t, 1.84, 2.79));
      if (intensity < .001) return;
      const [x, y, scale] = project(12, 2 + 5*pull, 1.8);
      const [endX, endY] = project(61, -25 + 5*pull, 1.8);
      const angle = Math.atan2(endY - y, endX - x);
      const nx = sin(angle), ny = -cos(angle);
      const radius = scale * (29 + 18*pull);
      const start = [x - nx*radius, y - ny*radius];
      const end = [x + nx*radius, y + ny*radius];

      ctx.save();
      ctx.globalAlpha = highlightCtx.globalAlpha = intensity;
      band(highlightCtx, start, end, '255,206,125',
        [[0,0], [.22,.008], [.32,.13], [.42,.375], [.54,.45], [.68,.36], [.83,.11], [1,0]]);
      band(ctx, start, end, '11,9,8',
        [[0,.33], [.11,.31], [.21,.23], [.31,.091], [.4,.01], [.47,0], [.74,0], [.92,.075], [1,.105]]);
      band(ctx, project(12, 12, 1.8), project(75, -30, 1.8), '11,9,8',
        [[0,0], [.23,.024], [.51,.141], [.8,.31], [1,.345]]);

      // A faint pool in the air emerges as the camera clears the top edge.
      const [left, top, airScale] = project(-70, 44, 12);
      ctx.translate(left, top);
      ctx.rotate(angle);
      ctx.scale(145*airScale, 28*airScale);
      const air = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      air.addColorStop(0, 'rgba(255,194,85,.084)');
      air.addColorStop(.56, 'rgba(255,194,85,.03)');
      air.addColorStop(1, 'rgba(255,194,85,0)');
      ctx.globalAlpha = intensity * ease(t, .65, 1.68);
      ctx.fillStyle = air;
      ctx.fillRect(-1, -1, 2, 2);
      ctx.restore();

      // The same band catches each grain, with a wider penumbra in the air.
      return (gx, gy) => {
        const across = abs((gx - x)*nx + (gy - y)*ny) / radius;
        return intensity * (1 - ease(across, .24, 2.25));
      };
    }
    return {draw, remove() { releaseCanvas(highlightCanvas); }};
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
    const sun = sprite('255,242,208'), flax = sprite('244,211,156'), shade = sprite('87,50,21', true);
    if (!sun || !flax || !shade) return null;
    const grains = makeGrains();
    const ratio = phone ? .648 : 1;
    film.after(canvas);
    const gold = sprite('255,186,52');
    const windowBeam = gold && windowLight(ctx);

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
      const lightAt = windowBeam?.draw(t, pull, project);

      for (const p of grains) {
        const time = t - p.delay;
        const lift = p.low ? ease(time, .73, 1.69) : ease(time, .06, .92);
        const travel = p.low ? time*.27 + .82*lift - .5 : time*.4 + .41*lift - .49;
        const sweep = p.flow * travel;
        const phase = p.phase + time*p.spin;
        const X = p.x + sweep + 1.7*sin(phase);
        const Y = p.y - .28*sweep + (p.low ? 3 : 4.6)*cos(phase*.83) + 4*sin(.043*X + time*2);
        const rise = p.low ? .23 + .68*sin(PI*lift) : .88 + .19*sin(phase);
        const Z = (p.low ? .24 : 2.1) + p.height*rise + .48*(1 + sin(1.54*phase));
        const [x, y, scale, blur] = project(X, Y, Z);
        if (scale < 0 || x < -25 || x > canvas.width + 25 || y < -25 || y > canvas.height + 25) continue;

        // The low current catches light on the linen. Leave the seal and lettering clear.
        const edge = max(abs(X) - 86, abs(Y) - 59);
        const exposure = ease(edge, -4, 4);
        const falloff = p.low ? ease(edge, 0, 3) : 1;
        const beat = p.low ? ease(time, .65, 1.21) : ease(time, -.24, .28);
        const seal = ease(hypot((X-16)/21, (Y+3)/18), .9, 1.46);
        const imprint = seal * ease(hypot(X/39, (Y-36)/7), .91, 1.23);
        const light = (.64 + .36*sin(phase*.67)**2) * (.54 + .46*p.accent);
        const alpha = fade * beat * falloff * imprint * light * (p.near ? .72 : 1);
        if (alpha < .009) continue;

        const size = p.size*scale;
        const radius = hypot(.93*ratio, size, min(11*ratio, blur*.58));
        const strength = alpha * min(1, (size + ratio*.5) / radius)**1.16;
        if (!p.low && Z < 11) {
          const [sx, sy] = project(X + (Z-1.4)*1.03, Y - (Z-1.4)*.53, 1.4);
          dab(shade, sx, sy, radius*1.3 + Z*scale*.056, alpha*.16*(1-exposure)*(1-ease(Z,4,11)));
        }
        dab(shade, x + radius*.18, y + radius*.32, radius*1.22, strength*(1-exposure)*.52);
        dab(p.accent > .4 ? sun : flax, x - radius*.15, y - radius*.14,
          radius*(p.low ? 1.17 : 1), strength*(p.low ? .84 : .97), p.low ? 1.18 : 1);
        if (p.near || p.low) dab(flax, x, y, radius*2.5, strength*(p.near ? .16 : .07));
        if (lightAt) {
          const glint = strength * lightAt(x, y);
          dab(gold, x, y, radius*3.3, glint*(.08 + .22*exposure));
          dab(gold, x, y, radius*1.34, glint*.86, p.low ? 1.17 : 1);
        }
      }
    }
    function remove() {
      windowBeam?.remove();
      releaseCanvas(canvas);
    }
    return {draw, remove};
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
