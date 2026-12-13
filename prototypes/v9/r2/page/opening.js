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

// Paper dust in the opening camera.
(() => {
  if (!window.sequenceOpening?.active || location.protocol === "file:") return;
  const film = document.querySelector('.opening-film');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const {sin, cos, PI, abs, min, max, exp} = Math;
  const saturate = x => min(1,max(0,x));
  const smooth = x => (x=saturate(x), x*x*(3-2*x));
  const weight = (x,lo,hi) => smooth((x-lo)/(hi-lo));
  let seed = 504203;
  const rand = () => (seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296;
  const bell = () => rand()+rand()+rand()-1.5;

  // Original Blender camera • world units in mm. Lens shifts use the horizontal sensor size.
  function camera(t, width, height, phone) {
    const d = saturate((t*24-3)/65);
    const u = d*d*d*(10+d*(6*d-15));
    const arc=.203500486, a=sin(arc*(1-u))/sin(arc), b=sin(arc*u)/sin(arc);
    const w=.88328976*a+.93405175*b, x=.45364511*a+.35031334*b;
    const y=.08612721*a+.01129998*b, z=.08116293*a-.06855808*b;
    const distance = 110 * (585.85334/110)**u;
    const focus = 50*width/(36-(phone?12.33554:0)*u);
    const cx = width*(.5+(phone?-.00380248:.14020878)*u);
    const cy = height/2-width*(phone?.00524712:.00344917)*u;
    return (X,Y,Z) => {
      X-=17*(1-u); Y+=3*(1-u); Z-=1.86*(1-u);
      const rx = X*(1-2*(y*y+z*z)) + Y*2*(x*y+w*z) + Z*2*(x*z-w*y);
      const ry = X*2*(x*y-w*z) + Y*(1-2*(x*x+z*z)) + Z*2*(y*z+w*x);
      const depth = X*2*(x*z+w*y) + Y*2*(y*z-w*x) + Z*(1-2*(x*x+y*y));
      const scale=focus/(distance-depth);
      const coc = 25*abs(depth)*scale/((19+61*u)*(distance-50));
      return [cx+scale*rx,cy-scale*ry,scale,coc];
    };
  }
  // Two air currents. The slow one swirls above the folded paper. The low one lifts from the left.
  function cloud(low,count) {
    return Array.from({length:count},(_,i)=>{
      const near = !low && i%8===0;
      return {
        low, near,
        x: low ? -156+bell()*85 : 5+bell()*56,
        y: low ? 32+bell()*74 : -10+bell()*52,
        height: low ? 1.1+rand()**2*7 : near ? 25+rand()*29 : 2.5+rand()**2*18,
        flow: low ? 47+rand()*40 : 16+rand()*20,
        phase: rand()*PI*2,
        delay: rand()*.53,
        size: (low?.12:.048)+(low?.24:.116)*rand()**2,
        accent: rand(),
        spin: .8+rand()*2.2
      };
    });
  }
  const grains = [...cloud(false,43), ...cloud(true,46)];
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden','true');
  canvas.style.pointerEvents='none';
  canvas.className='opening-dust';
  let ctx, phone;
  function attach(){
    if (ctx) return;
    phone=film.videoHeight>film.videoWidth;
    canvas.width=phone?648:1600;
    canvas.height=phone?1152:900;
    ctx=canvas.getContext('2d');
    film.after(canvas);
  }
  function sprite(color,soft=false) {
    const s=document.createElement('canvas'); s.width=s.height=48;
    const g=s.getContext('2d'), grad=g.createRadialGradient(24,24,0,24,24,24);
    for (const [f,o] of (soft?[[0,1],[.36,.73],[.72,.2],[1,0]]:[[0,1],[.29,.94],[.58,.49],[.78,.17],[1,0]]))
      grad.addColorStop(f,'rgba('+color+','+o+')');
    g.fillStyle=grad; g.fillRect(0,0,48,48); return s;
  }
  let sun, flax, shade;
  function draw(t) {
    if(motion.matches) return;
    attach();
    if (!sun) { sun=sprite('255,242,208'); flax=sprite('244,211,156'); shade=sprite('87,50,21',true); }
    const W=canvas.width, H=canvas.height;
    ctx.clearRect(0,0,W,H);
    const global = weight(t,.13,.5)*(1-weight(t,2.17,2.83));
    if (!global) return;
    const project = camera(t,W,H,phone);
    const ratio=W/(phone?1000:1600);
    const dab = (stamp,x,y,r,o,stretch=1)=>{
      if(o<=.008||r<=0)return;
      ctx.globalAlpha = min(1,o);
      ctx.drawImage(stamp,x-r*stretch,y-r,2*r*stretch,2*r);
    };
    for(const p of grains) {
      const {low,phase,delay,spin,near} = p;
      const time=t-delay;
      const lift = weight(time,low?.73:.06,low?1.69:.92);
      const u = time*(low?.27:.4) + (low?.82:.41)*lift;
      const sweep = p.flow*(u-(low?.50:.49));
      const a = phase+time*spin;
      const X=p.x+sweep+1.7*sin(a);
      const Y=p.y-.28*sweep+(low?3:4.6)*cos(a*.83)+4*sin(.043*X+time*2);
      const Z=(low?.24:2.1)+p.height*(low?.23+.68*sin(PI*lift):.88+.19*sin(a))+.48*(1+sin(1.54*a));
      const [x,y,scale,blur] = project(X,Y,Z);
      if (scale<0||x<-25||x>W+25||y<-25||y>H+25) continue;
      const edge = max(abs(X)-86,abs(Y)-59);
      const exposure = weight(edge,-4,4);
      const falloff = low?weight(edge,0,3):1;
      const beat = low?weight(time,.65,1.21):weight(time,-.24,.28);
      const imprint = weight(Math.hypot((X-16)/21,(Y+3)/18),.9,1.46) * weight(Math.hypot(X/39,(Y-36)/7),.91,1.23);
      const light = (.64+.36*sin(a*.67)**2) * (.54+.46*p.accent);
      const alpha = global * beat * falloff * imprint * light * (near?.72:1);
      if (alpha<.009) continue;
      const projected = p.size*scale;
      const defocus = min(11*ratio,blur*.58);
      const r = Math.hypot(.93*ratio,projected,defocus);
      const strength = alpha * min(1,(projected+ratio*.50)/r)**1.16;
      if (!low&&Z<11) {
        const [sx,sy] = project(X+(Z-1.4)*1.03,Y-(Z-1.4)*.53,1.4);
        dab(shade,sx,sy,r*1.3+Z*scale*.056,alpha*.16*(1-exposure)*(1-weight(Z,4,11)));
      }
      dab(shade,x+r*.18,y+r*.32,r*1.22,strength*(1-exposure)*.52);
      dab(p.accent>.4?sun:flax,x-r*.15,y-r*.14,r*(low?1.17:1),strength*(low?.84:.97),low?1.18:1);
      if(near||low) dab(flax,x,y,r*2.5,strength*(near?.16:.07));
    }
  }
  const stop = () => {
    if(id!=null) useVideo?film.cancelVideoFrameCallback(id):cancelAnimationFrame(id);
    id=null;
  };
  function tick(now,frame){
    id=null;
    if(document.hidden||film.paused||motion.matches) return;
    const t=frame?.mediaTime??film.currentTime;
    draw(t);
    if (t<2.84) start(); else canvas.remove();
  }
  const useVideo=!!film.requestVideoFrameCallback;
  let id=null;
  function start(){
    if(id!=null||motion.matches||document.hidden||film.paused) return;
    id=useVideo?film.requestVideoFrameCallback(tick):requestAnimationFrame(tick);
  }
  window.sequenceOpening.loadingReleased.then(() => { if(window.sequenceOpening.active){ film.addEventListener('playing',start); start(); } });
  film.addEventListener('pause',stop);
  window.sequenceOpening?.finished.then(()=>{stop();canvas.remove();canvas.width=0;film.removeEventListener('playing',start);film.removeEventListener('pause',stop);});
})();
