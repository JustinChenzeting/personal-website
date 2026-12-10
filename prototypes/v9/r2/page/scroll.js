export const easeInOutSine = t => (1 - Math.cos(Math.PI * t)) / 2;

export function scrollMap(states, desktop) {
  const rest = desktop ? 360 : 300;
  const normal = desktop ? 540 : 460;
  const posting = desktop ? 900 : 760;
  const zones = [], holds = [];
  let end = 0;
  states.forEach((state, index) => {
    if (index) {
      const previous = states[index - 1];
      const distance = previous.id === 'envelope' && state.id === 'I' ? posting : normal;
      zones.push({kind:'transition', index:index - 1, start:end, end:end + distance,
        first:previous.hold[1] + 1, last:state.hold[0] - 1});
      end += distance;
    }
    const hold = {kind:'hold', index, start:end, end:end + rest, centre:end + rest / 2,
      frame:index ? state.frame : 1};
    holds.push(hold);
    zones.push(hold);
    end += rest;
  });

  function at(y) {
    // Both boundary pixels belong to the hold, including a settle to its far edge.
    const zone = holds.find(h => y >= h.start && y <= h.end)
      || zones.find(z => y < z.end) || holds.at(-1);
    const progress = Math.max(0, Math.min(1, (y - zone.start) / (zone.end - zone.start)));
    const frame = zone.kind === 'hold' ? zone.frame :
      Math.round(zone.first + (zone.last - zone.first) * easeInOutSine(progress));
    return {zone, progress, frame};
  }
  return {zones, holds, distance:end, at};
}

function settleEdge(point) {
  if (point.zone.kind !== 'transition') return null;
  if (point.progress < .25) return point.zone.start;
  if (point.progress > .75) return point.zone.end;
  return null;
}

// Native scroll supplies the position. Lenis retains the site's wheel response;
// only an explicit step or a short end-of-transition settle uses duration easing.
export function mountScroll(states, {opening, reduced, seek}) {
  const wide = matchMedia('(min-width: 768px)');
  let map = scrollMap(states, wide.matches);
  const root = document.documentElement;
  root.style.setProperty('--travel', map.distance + 'px');
  const listeners = new AbortController();
  const options = {signal:listeners.signal, passive:true, capture:true};
  const lenis = reduced ? null : new Lenis({lerp:.115, wheelMultiplier:1, smoothWheel:true, syncTouch:false, anchors:false});
  let drive = null, timer, clock = 0, touching = false, closed = false, currentIndex = 0;
  function update() {
    const point = map.at(opening.active ? 0 : window.scrollY);
    const {zone} = point;
    // Through a transition the copy belongs to the last hold actually visited.
    currentIndex = zone.kind === 'hold' ? zone.index :
      Math.max(zone.index, Math.min(zone.index + 1, currentIndex));
    const heroOpacity = zone.kind === 'transition' && zone.index === 0 ? 1 - easeInOutSine(point.progress) : 1;
    seek(point.frame, states[currentIndex], currentIndex === 0 ? heroOpacity : 0);
  }

  function tick(time) {
    clock = 0;
    lenis.raf(time);
    if (lenis.isScrolling === 'smooth') clock = requestAnimationFrame(tick);
  }
  function wakeClock() {
    if (clock || !lenis || opening.active) return;
    // Prime the clock before a new animation starts so idle time isn't integrated.
    lenis.raf(performance.now());
    clock = requestAnimationFrame(tick);
  }
  function cancelDrive() {
    if (!drive) return;
    drive = null;
    lenis.stop();
    lenis.start();
  }
  function travel(y, duration, easing, index = null) {
    clearTimeout(timer);
    cancelDrive();
    if (!lenis || !duration) {
      if (lenis) lenis.scrollTo(y, {immediate:true});
      else window.scrollTo(0, y);
      update();
      return;
    }
    wakeClock();
    drive = {index};
    lenis.scrollTo(y, {duration, easing, onComplete:() => { drive = null; }});
  }
  function jump(state, immediate = false, duration = 1.1) {
    const index = states.indexOf(state);
    if (index >= 0) travel(map.holds[index].centre, immediate ? 0 : duration, easeInOutSine, index);
  }
  function settle() {
    if (closed || reduced || drive || touching || opening.active) return;
    const focus = document.activeElement;
    if (focus?.matches(':focus-visible') && focus.closest('.reader, .site-bar, .write')) return;
    const y = window.scrollY;
    const edge = settleEdge(map.at(y));
    if (lenis.isScrolling === 'smooth') {
      // Never catch a passing edge when wheel damping is headed for the middle.
      const destinationEdge = settleEdge(map.at(lenis.targetScroll));
      if (destinationEdge == null) return;
      if (edge !== destinationEdge) { arm(); return; }
    }
    if (edge != null) travel(edge, .5, t => 1 - (1-t) ** 3);
  }
  function arm() {
    clearTimeout(timer);
    if (!reduced && !drive && !touching && !opening.active) timer = setTimeout(settle, 160);
  }
  function input(event) {
    if (opening.active) return;
    cancelDrive();
    clearTimeout(timer);
    if (event.type === 'wheel' || event.type === 'touchend' || event.type === 'touchcancel') arm();
  }
  function touch(event) {
    touching = event.touches.length > 0;
    input(event);
  }
  function key(event) {
    if (opening.active) return;
    const pendingIndex = drive?.index;
    input(event);
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey ||
      event.target.closest?.('input, textarea, select, button, [contenteditable]:not([contenteditable="false"])')) return;
    let direction;
    if (event.key === 'ArrowDown' || event.key === 'PageDown') direction = 1;
    else if (event.key === 'ArrowUp' || event.key === 'PageUp') direction = -1;
    else if (event.key === ' ') direction = event.shiftKey ? -1 : 1;
    else return;
    event.preventDefault();
    const {zone} = map.at(window.scrollY);
    const next = pendingIndex != null ? pendingIndex + direction : zone.kind === 'hold' ?
      zone.index + direction : zone.index + (direction > 0 ? 1 : 0);
    jump(states[Math.max(0, Math.min(states.length - 1, next))], false, .9);
  }

  lenis?.on('virtual-scroll', wakeClock);
  lenis?.on('scroll', update);
  window.addEventListener('scroll', () => {
    update();
    // For native touch/scrollbar motion, start the quiet interval again on each
    // scroll event, including the inertial events after touchend.
    if (!lenis?.isSmooth) arm();
  }, options);
  window.addEventListener('wheel', input, options);
  window.addEventListener('pointerdown', input, options);
  window.addEventListener('pointermove', () => { if (drive?.index === null) cancelDrive(); }, options);
  window.addEventListener('focusin', () => { if (drive?.index === null) cancelDrive(); }, options);
  for (const type of ['touchstart','touchmove','touchend','touchcancel']) window.addEventListener(type, touch, options);
  window.addEventListener('keydown', key, {...options, passive:false});
  wide.addEventListener('change', () => {
    const point = map.at(window.scrollY), old = map.zones.indexOf(point.zone);
    map = scrollMap(states, wide.matches);
    root.style.setProperty('--travel', map.distance + 'px');
    lenis?.resize();
    const zone = map.zones[old];
    if (!opening.active) travel(zone.start + (zone.end-zone.start) * point.progress, 0);
  }, {signal:listeners.signal});
  if (opening.active) {
    lenis?.stop();
    opening.finished.then(() => {
      if (closed) return;
      lenis?.start();
      lenis?.resize();
      update();
    });
  }
  update();
  return {jump, destroy() {
    closed = true;
    clearTimeout(timer);
    cancelAnimationFrame(clock);
    listeners.abort();
    lenis?.destroy();
  }};
}
