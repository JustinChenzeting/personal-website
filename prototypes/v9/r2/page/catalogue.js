(() => {
  const opening = window.sequenceOpening;
  if (!opening || !document.documentElement.classList.contains('interactive')) return;
  const hero = document.querySelector('.hero'), catalogue = document.querySelector('.catalogue');
  const bar = document.querySelector('.site-bar'), welcome = hero.querySelector('.welcome');
  const names = [hero.querySelector('h1'), hero.querySelector('[lang="zh-Hant"]')];
  const subtitle = hero.querySelector('.disciplines'), seal = hero.querySelector('.seal-accent');
  const index = catalogue.querySelector('.pursuit-index'), picker = index.querySelector('select');
  const details = catalogue.querySelector('.details-toggle'), copy = catalogue.querySelector('.entries');
  const counter = index.querySelector('.picker-numeral'), status = document.querySelector('#state-announcement');
  const entries = new Map([...catalogue.querySelectorAll('article')].map(el => [el.dataset.state, el]));
  const links = new Map([...index.querySelectorAll('a')].map(el => [el.hash.slice(1), el]));
  const marker = document.createElement('span');
  marker.className = 'index-marker';
  marker.ariaHidden = 'true';
  index.append(marker);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const ease = 'cubic-bezier(.165,.84,.44,1)';
  const effects = new Set();
  let target = 'hero', visible = null, lastHold = null, leaving = false;
  let released = false, markerY, transition = 0;
  let fontsReady = false;
  const fonts = Promise.allSettled([
    document.fonts.load('88px "EB Garamond"', names[0].textContent),
    document.fonts.load('40px "Noto Serif TC"', '陳澤霆'),
    document.fonts.load('40px "Pinyon Script"', 'Write to Justin')
  ]).then(() => { fontsReady = true; });

  // The full HTML is also readable from disk. Under HTTP the same source as
  // the frame loader supplies the current records and email address.
  function setText(el, value) { if (value && el.textContent !== value) el.textContent = value; }
  function hydrate(record) {
    setText(names[0], record.person.name);
    setText(names[1], record.person.nameZh);
    for (const entry of entries.values()) {
      const pursuit = record.pursuits.find(p => p.slug === entry.dataset.slug);
      if (pursuit) {
        setText(entry.querySelector('h2'), pursuit.title);
        setText(entry.querySelector('.entry-line'), pursuit.line);
        const values = entry.querySelectorAll('dd');
        if (!values[0].querySelector('a')) setText(values[0], pursuit.where);
        setText(values[1], pursuit.when);
        setText(links.get(entry.dataset.state).querySelector('.list-title'), pursuit.title);
      } else {
        const email = entry.querySelector('.catalogue-email');
        email.href = 'mailto:' + record.person.email;
        email.querySelector('.email-text').textContent = record.person.email;
      }
    }
  }
  for (const row of catalogue.querySelectorAll('.entry-details > div, .catalogue-email')) {
    if (row.matches('a')) {
      const text = document.createElement('span');
      text.className = 'email-text';
      text.textContent = row.textContent;
      row.replaceChildren(text);
    }
    const rule = document.createElement('span');
    rule.className = 'detail-rule';
    rule.ariaHidden = 'true';
    row.prepend(rule);
  }

  function animate(el, frames, duration, delay = 0, finished, options = {}) {
    const current = transition;
    const a = el.animate(frames, {duration, delay, easing: ease, fill:'backwards', ...options});
    effects.add(a);
    a.oncancel = () => effects.delete(a);
    a.onfinish = () => {
      // Exit effects hold their last frame until clear() hides the outgoing copy.
      if (options.fill !== 'both') effects.delete(a);
      if (current === transition) finished?.();
    };
    return a;
  }
  function clear() {
    transition++;
    for (const effect of effects) effect.cancel();
    effects.clear();
    if (lastHold) counter.textContent = glyph(lastHold);
    window.leafType?.stop();
    subtitle.classList.remove('tracking');
    subtitle.querySelector('.tracking-ink')?.remove();
    for (const el of document.querySelectorAll('.masked-lines')) {
      el.classList.remove('masked-lines');
      el.querySelector('.line-veil')?.remove();
    }
  }

  function wrappedLines(el) {
    const nodes = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const range = new Range(), rows = [], text = el.textContent;
    let offset = 0;
    for (let node = nodes.nextNode(); node; node = nodes.nextNode()) {
      for (const match of node.data.matchAll(/\S+/g)) {
        range.setStart(node, match.index);
        range.setEnd(node, match.index + match[0].length);
        const y = range.getBoundingClientRect().y;
        const last = rows.at(-1), end = offset + range.endOffset;
        if (last && Math.abs(y-last.y) < 1) last.end = end;
        else rows.push({y, start: offset + match.index, end});
      }
      offset += node.length;
    }
    return rows.map(row => text.slice(row.start, row.end));
  }
  function lines(el, delay, duration, stagger, rows = wrappedLines(el)) {
    if (!rows.length) return;
    const veil = document.createElement('span');
    veil.className = 'line-veil';
    veil.ariaHidden = 'true';
    for (const row of rows) {
      const clip = document.createElement('span'), ink = document.createElement('span');
      clip.className = 'line-clip';
      ink.className = 'line-ink';
      ink.textContent = row;
      clip.append(ink);
      veil.append(clip);
    }
    el.append(veil);
    el.classList.add('masked-lines');
    [...veil.children].forEach((clip, i) => {
      animate(clip.firstChild, [{transform:'translateY(100%)',opacity:0},{transform:'translateY(0)',opacity:1}],
        duration, delay + i * stagger, i === rows.length - 1 ? () => {
          veil.remove();
          el.classList.remove('masked-lines');
        } : undefined);
    });
  }

  function revealHero(first, still) {
    const nameEnd = window.leafType?.play(names, {hero:true, fast:!first, still}) || 0;
    if (still) return;
    if (reduce.matches) {
      animate(hero, [{opacity:0},{opacity:1}], first ? 300 : 150);
      return;
    }
    const rows = wrappedLines(welcome);
    const subtitleStart = first ? 680 : 180;
    const press = Math.max(nameEnd + 120, subtitleStart + 100 + 700 + 70 * (rows.length - 1));
    animate(seal, [{opacity:0,scale:1.12},{opacity:1,scale:1}], 260, press);
    animate(seal.firstElementChild, [{opacity:.35},{opacity:0}], 400, press);
    // Keep the final line breaks so changing tracking cannot move the name.
    const tracking = document.createElement('span');
    tracking.className = 'tracking-ink';
    tracking.ariaHidden = 'true';
    for (const group of subtitle.children) tracking.append(group.cloneNode(true));
    subtitle.classList.add('tracking');
    subtitle.append(tracking);
    animate(tracking, [{letterSpacing:'.5em',opacity:0},{letterSpacing:'.12em',opacity:1}], first ? 650 : 350, subtitleStart, () => {
      tracking.remove();
      subtitle.classList.remove('tracking');
    });
    lines(welcome, subtitleStart + 100, 700, 70, rows);
    if (first) animate(bar, [{opacity:0},{opacity:1}], 400, press + 200);
  }

  function roll(el, from, to, backwards) {
    if (!from || from === to || reduce.matches) { el.textContent = to; return; }
    const previous = document.createElement('span'), next = document.createElement('span');
    previous.textContent = from;
    next.textContent = to;
    el.replaceChildren(previous, next);
    const step = backwards ? -100 : 100;
    animate(previous, [{transform:'translateY(0)'},{transform:`translateY(${-step}%)`}], 450);
    animate(next, [{transform:`translateY(${step}%)`},{transform:'translateY(0)'}], 450, 0, () => el.replaceChildren(to));
  }
  function placeMarker(key, glide, previousY) {
    const anchor = links.get(key);
    if (!anchor?.offsetHeight) return;
    const y = anchor.offsetTop + anchor.offsetHeight / 2;
    marker.style.top = y + 'px';
    if (glide && previousY != null && !reduce.matches) {
      animate(marker, [{transform:`translateY(${previousY - y}px)`},{transform:'translateY(0)'}], 450);
    }
    markerY = y;
  }
  const glyph = id => links.get(id)?.querySelector('.numeral').textContent || '';

  function showDetails(expanded) {
    details.setAttribute('aria-expanded', String(expanded));
    details.textContent = expanded ? 'Hide details' : 'Details';
    // Lift the plate and its caption together only when the last line would
    // meet the contact link. Allow enlarged text to scroll within that space.
    let lift = 0, limit = '';
    if (!details.hidden && details.offsetHeight) {
      const bottom = document.querySelector('.write').getBoundingClientRect().top || innerHeight;
      const available = bottom - catalogue.offsetTop - copy.offsetTop - 10;
      const overflow = Math.max(0, entries.get(visible).offsetHeight - available);
      lift = Math.min(overflow, Math.max(innerHeight / 4, 100 - available));
      if (overflow > lift) limit = Math.floor(available + lift) + 'px';
    }
    document.documentElement.style.setProperty('--entry-shift', -lift + 'px');
    copy.style.maxHeight = limit;
    copy.toggleAttribute('data-lenis-prevent', !!limit);
    if (limit) copy.tabIndex = 0;
    else copy.removeAttribute('tabindex');
    copy.scrollTop = 0;
  }
  details.addEventListener('click', () => showDetails(details.getAttribute('aria-expanded') !== 'true'));

  function enter(still = false) {
    const state = target;
    if (!state) {
      details.hidden = true;
      showDetails(false);
      return;
    }
    const previous = lastHold;
    lastHold = visible = state;
    // A slow font can replace the fallback after this entrance has finished.
    // The opening handoff and all animation cues keep their original clock.
    if (!fontsReady) {
      const entrance = transition;
      Promise.all([fonts, new Promise(resolve => setTimeout(resolve, 2200))]).then(() => {
        if (entrance === transition && !leaving) redraw();
      });
    }
    const previousY = markerY == null ? null : marker.getBoundingClientRect().top - index.getBoundingClientRect().top;
    const isHero = state === 'hero';
    hero.hidden = !isHero;
    hero.inert = !isHero;
    catalogue.hidden = isHero;
    catalogue.dataset.state = state;
    index.inert = isHero || state === 'envelope';
    for (const [id, link] of links) {
      if (id === state) link.setAttribute('aria-current', 'step');
      else link.removeAttribute('aria-current');
    }
    const current = entries.get(state);
    for (const el of entries.values()) {
      el.hidden = el !== current;
      el.inert = el !== current;
    }
    const metadata = current?.querySelector('.entry-details');
    details.hidden = !metadata;
    if (metadata) details.setAttribute('aria-controls', metadata.id);
    showDetails(still && details.getAttribute('aria-expanded') === 'true');
    if (!still) status.textContent = isHero ? names[0].textContent : glyph(state) + ' · ' + current.querySelector('h2').textContent;
    if (isHero) {
      markerY = null;
      revealHero(previous === null, still);
      return;
    }
    if (!current) return;
    picker.value = state;
    const reversed = [...entries.keys()].indexOf(previous) > [...entries.keys()].indexOf(state);
    const before = still ? '' : glyph(previous), now = glyph(state);
    roll(current.querySelector('.entry-numeral'), before, now, reversed);
    roll(counter, before, now, reversed);
    if (!index.inert) placeMarker(state, !still, previousY);
    const title = current.querySelector('h2'), script = state === 'envelope';
    window.leafType?.play([title], {script, still});
    if (still) return;
    if (reduce.matches) { animate(current, [{opacity:0},{opacity:1}], 150); return; }
    if (previous === 'hero') animate(index, [{opacity:0,translate:'0 12px'},{opacity:1,translate:'0 0'}], 450);
    if (!script) animate(title, [{opacity:0,translate:'0 12px'},{opacity:1,translate:'0 0'}], 450);
    lines(current.querySelector('.entry-line'), script ? 230 : 0, 300, 38);
    current.querySelectorAll('.detail-rule').forEach((rule, i) => {
      const delay = script ? 310 : 40 + 40 * i;
      animate(rule, [{transform:'scaleX(0)'},{transform:'scaleX(1)'}], 300, delay);
      for (const el of rule.parentElement.children) {
        if (el !== rule) animate(el, [{opacity:0,translate:'0 5px'},{opacity:1,translate:'0 0'}], 250, delay + 60);
      }
    });
  }

  function leave() {
    leaving = true;
    const isHero = visible === 'hero';
    const outgoing = isHero ? hero : entries.get(visible);
    const duration = reduce.matches ? 150 : isHero ? 240 : 220;
    outgoing.inert = true;
    // Keep a partially revealed line or seal at its current position during exit.
    for (const effect of effects) {
      if (outgoing.contains(effect.effect.target)) effect.pause();
    }
    window.leafType?.stop();
    let parts = [outgoing];
    if (isHero && !reduce.matches) {
      const receding = window.leafType?.recede(duration);
      parts = receding ? [seal, subtitle, welcome] : [hero.querySelector('.identity'), welcome];
    }
    parts.forEach((part, i) => {
      const frames = [{opacity:getComputedStyle(part).opacity}, {opacity:0}];
      if (!reduce.matches) frames[1].translate = '0 -8px';
      animate(part, frames, duration, 0, i === parts.length - 1 ? () => {
        outgoing.hidden = true;
        clear();
        visible = null;
        leaving = false;
        enter();
      } : undefined, {fill:'both'});
    });
  }

  function show(id) {
    if (target === id) return;
    target = id;
    if (!released || leaving) return;
    if (visible) leave();
    else enter();
  }
  // Account for wrapping and font changes using the animations actually
  // running, including the handwriting drawn on the title canvas.
  function ready(id) {
    return visible === id && !leaving && !effects.size && !window.leafType?.busy;
  }
  function hurryIntro() {
    if (visible !== 'hero' || leaving) return;
    for (const effect of effects) effect.updatePlaybackRate(5);
    window.leafType?.hurry();
  }
  window.stageCatalogue = {show, hydrate, ready, hurryIntro, useStills, usingStills:false};
  picker.addEventListener('change', () => links.get(picker.value)?.click());
  hero.querySelector('.reader-skip').addEventListener('click', event => {
    event.preventDefault();
    links.get('envelope').click();
  });
  bar.addEventListener('focusin', () => bar.getAnimations().forEach(animation => animation.cancel()));

  // File previews and failed stage imports share the same native scroll gallery.
  function useStills() {
    if (window.stageCatalogue.usingStills) return;
    window.stageCatalogue.usingStills = true;
    document.documentElement.classList.remove('preparing', 'motion');
    const figures = [...document.querySelectorAll('.stills figure')];
    opening.preloadStills(figures.map(figure => figure.querySelector('img')));
    function syncFigure() {
      const closest = figures.reduce((best, el) => Math.abs(el.getBoundingClientRect().top) < Math.abs(best.getBoundingClientRect().top) ? el : best);
      show(closest.id);
    }
    window.addEventListener('scroll', syncFigure, {passive:true});
    opening.finished.then(() => {
      const linked = figures.find(figure => '#' + figure.id === location.hash);
      if (linked) window.scrollTo(0, window.scrollY + linked.getBoundingClientRect().top);
      syncFigure();
    });
  }
  if (location.protocol === 'file:') useStills();
  opening.finished.then(skipped => {
    if (!document.documentElement.classList.contains('interactive')) return;
    released = true;
    enter(skipped);
  });

  let resizeTimer, width = innerWidth, height = innerHeight, dpr = devicePixelRatio;
  function redraw() {
    if (!released) return;
    clear();
    if (visible) (visible === 'hero' ? hero : entries.get(visible)).hidden = true;
    visible = null;
    leaving = false;
    enter(true);
  }
  window.addEventListener('resize', () => {
    if (width === innerWidth && height === innerHeight && dpr === devicePixelRatio) return;
    width = innerWidth; height = innerHeight; dpr = devicePixelRatio;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(redraw, 100);
  });
  reduce.addEventListener('change', redraw);
})();
