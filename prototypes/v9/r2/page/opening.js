(() => {
  const root = document.documentElement;
  const cover = document.querySelector('#opening');
  const film = cover.querySelector('video');
  const waitRule = document.querySelector('.opening-rule');
  const playButton = cover.querySelector('.opening-play');
  const skip = cover.querySelector('.skip-intro');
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
  skip.addEventListener('click', event => {
    event.preventDefault();
    opening.skip();
    document.querySelector('#hero-name').focus({preventScroll:true});
  });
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
