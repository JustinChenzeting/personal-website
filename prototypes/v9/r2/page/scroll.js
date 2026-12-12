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

// Keep the original plate coordinates for links, native scroll and reduced motion.
// Lenis normalises the wheel units and touch deltas. Only one clock moves the page.
export function mountScroll(states, {opening, reduced, seek, reader}) {
  const wide = matchMedia('(min-width: 768px)');
  const listeners = new AbortController();
  const {signal} = listeners;
  let map = scrollMap(states, wide.matches);
  const size = () => document.documentElement.style.setProperty('--travel', map.distance + 'px');
  size();
  let current = 0, drive = null, clock = 0, settle = 0, pending = 0, lastWrite = -1;
  let direction = 0, lastEvent = 0, amount = 0, consumed = false, readUntil = 0;
  const lenis = reduced ? null : new Lenis({virtualScroll: gesture, anchors: false});

  function update() {
    const point = map.at(opening.active ? 0 : window.scrollY);
    const {zone} = point;
    if (zone.kind === 'hold') current = zone.index;
    else current = Math.max(zone.index, Math.min(zone.index + 1, current));
    seek(point.frame, states[drive?.direct ? drive.index : current], !!drive && !drive.direct);
  }

  function write(y) {
    y = Math.round(y);
    if (lenis) lenis.scrollTo(y, {immediate:true});
    else window.scrollTo(0, y);
    lastWrite = window.scrollY;
    update();
  }

  function cancel() {
    cancelAnimationFrame(clock);
    clearTimeout(settle);
    clearTimeout(pending);
    pending = 0;
    drive = null;
    readUntil = 0;
  }

  function move(index, direct = false, immediate = false, pace = 1) {
    cancel();
    const destination = map.holds[index];
    if (!destination) return;
    if (reduced || immediate || destination.centre === window.scrollY) {
      write(destination.centre);
      return;
    }
    const start = window.scrollY;
    const {zone} = map.at(start);
    direction = Math.sign(destination.centre - start);
    drive = {index, direct};
    // Holds contain identical images. Spend the time on the changing object.
    // The map already eases the plate sequence, so travel through it linearly.
    const from = direct || zone.kind !== 'hold' ? start : direction > 0 ? zone.end : zone.start;
    const to = direct ? destination.centre : direction > 0 ? destination.start : destination.end;
    const duration = direct ? 950 : Math.max(240, Math.abs(to - from) * (wide.matches ? 1.63 : 1.93) * pace);
    const lead = from === start ? 0 : 55;
    const tail = direct ? 0 : 65;
    let elapsed = 0, last = performance.now();
    function tick(now) {
      // A late callback may slow the shot, but cannot fast-forward it.
      elapsed += Math.min(34, Math.max(0, now - last));
      last = now;
      if (elapsed < lead) {
        write(start + (from - start) * elapsed / lead);
      } else if (elapsed < lead + duration) {
        const t = (elapsed - lead) / duration;
        write(from + (to - from) * (direct ? easeInOutSine(t) : t));
      } else if (elapsed < lead + duration + tail) {
        write(to + (destination.centre - to) * (elapsed - lead - duration) / tail);
      } else {
        write(destination.centre);
        drive = null;
        readUntil = now + (states[index].id === 'envelope' ? 885 : 650);
        return;
      }
      clock = requestAnimationFrame(tick);
    }
    clock = requestAnimationFrame(tick);
  }

  function jump(state, immediate = false) {
    const index = states.indexOf(state);
    if (index >= 0) move(index, true, immediate);
  }

  function step(dir, fresh, pace) {
    const reversing = direction && dir !== direction;
    if (!reversing && (drive || pending)) return;
    if (reversing) cancel();
    const {zone} = map.at(window.scrollY);
    const index = zone.kind === 'hold' ? zone.index + dir : zone.index + (dir > 0 ? 1 : 0);
    if (!states[index]) return;
    direction = dir;
    if (reduced || reversing || zone.kind !== 'hold') {
      move(index, false, false, pace);
      return;
    }

    // Carry at most one deliberate new gesture through a reveal. Momentum
    // cannot enqueue later sections. A change of direction clears it at once.
    const id = states[zone.index].id;
    if (id === 'hero') reader.hurryIntro();
    const expires = performance.now() + 1150;
    function advance() {
      pending = 0;
      const now = performance.now();
      if (now >= readUntil && reader.ready(id)) move(index, false, false, pace);
      else if (fresh && now < expires) pending = setTimeout(advance, 32);
    }
    advance();
  }

  let inputDirection = 0, multiTouch = false;
  function gesture({event, deltaY, deltaX}) {
    // Lenis calls this hook before handling zoom or preventing default.
    // touchend repeats the final move, so only count actual movement.
    if (event.type === 'touchstart') {
      multiTouch = event.touches.length > 1;
      consumed = false;
      amount = 0;
      return false;
    }
    const touch = event.type === 'touchmove';
    if ((!touch && event.type !== 'wheel') || opening.active || event.defaultPrevented ||
        event.ctrlKey || event.metaKey || (touch && multiTouch) || !event.cancelable ||
        !deltaY || Math.abs(deltaX) > Math.abs(deltaY) ||
        event.target.closest?.('input, select, textarea, [contenteditable="true"], [data-lenis-prevent]')) return false;
    event.preventDefault();
    const now = performance.now(), dir = Math.sign(deltaY);
    if (dir !== inputDirection || (!touch && now - lastEvent > 185)) {
      consumed = false;
      amount = 0;
    }
    inputDirection = dir;
    lastEvent = now;
    const distance = Math.abs(deltaY);
    if (consumed && (touch || distance < 14)) return false;
    amount += distance;
    if (amount >= (touch ? 32 : 46)) {
      step(dir, !consumed, 1 + .16 * Math.max(0, 1 - distance / 90));
      consumed = true;
      amount = 0;
    }
    return false;
  }

  function key(event) {
    if (opening.active || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey ||
        event.target.closest?.('input, textarea, select, button, [contenteditable]:not([contenteditable="false"])')) return;
    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      jump(event.key === 'Home' ? states[0] : states.at(-1));
      return;
    }
    let dir;
    if (event.key === 'ArrowDown' || event.key === 'PageDown') dir = 1;
    else if (event.key === 'ArrowUp' || event.key === 'PageUp') dir = -1;
    else if (event.key === ' ') dir = event.shiftKey ? -1 : 1;
    else return;
    event.preventDefault();
    step(dir, !event.repeat, 1);
  }

  window.addEventListener('scroll', () => {
    if (window.scrollY === lastWrite || opening.active) return;
    // Native scrollbar dragging and browser history still own their offsets.
    lastWrite = -1;
    cancel();
    update();
    const {zone, progress} = map.at(window.scrollY);
    if (!reduced && zone.kind === 'transition') {
      settle = setTimeout(() => move(zone.index + (progress >= .5 ? 1 : 0)), 240);
    }
  }, {signal, passive:true});
  window.addEventListener('keydown', key, {signal, capture:true});
  wide.addEventListener('change', () => {
    const {zone, progress} = map.at(window.scrollY);
    const slot = map.zones.indexOf(zone);
    const resume = drive?.index;
    cancel();
    map = scrollMap(states, wide.matches);
    size();
    lenis?.resize();
    const next = map.zones[slot];
    if (!opening.active) {
      write(next.start + (next.end - next.start) * progress);
      if (resume != null) jump(states[resume]);
    }
  }, {signal});
  opening.finished.then(() => {
    if (signal.aborted) return;
    lenis?.resize();
    update();
  });
  update();
  return {jump, destroy() {
    cancel();
    listeners.abort();
    lenis?.destroy();
  }};
}
