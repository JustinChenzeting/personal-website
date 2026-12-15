// A real decode also checks the browser's image pipeline used by the canvas.
const avif = new Image();
avif.src = 'data:image/avif;base64,AAAAIGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZk1BMUEAAADrbWV0YQAAAAAAAAAhaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAAAAAAAOcGl0bQAAAAAAAQAAAB5pbG9jAAAAAEQAAAEAAQAAAAEAAAETAAAAIgAAAChpaW5mAAAAAAABAAAAGmluZmUCAAAAAAEAAGF2MDFDb2xvcgAAAABqaXBycAAAAEtpcGNvAAAAFGlzcGUAAAAAAAAAAQAAAAEAAAAQcGl4aQAAAAADCgoKAAAADGF2MUOBIEAAAAAAE2NvbHJuY2x4AAEADQAGgAAAABdpcG1hAAAAAAAAAAEAAQQBAoMEAAAAKm1kYXQSAAoHOAAGsBDQaTIVF4JjBMMMMMMggACQPYehgs5xIL3A';
const supportsAvif = avif.decode().then(() => avif.naturalWidth === 1, () => false);

export async function loadAssets() {
  const [manifest, record, canUseAvif] = await Promise.all([
    window.sequenceOpening.manifest,
    // The HTML already contains the complete text if the optional refresh fails.
    fetch('../../../shared/content.json').then(response => response.ok ? response.json() : null).catch(() => null),
    supportsAvif
  ]);
  return {manifest, record, canUseAvif};
}

export function framePaths(manifest, canUseAvif) {
  const directory = new URL('frames/', document.baseURI);
  const sources = new Map();
  for (const [first, last] of manifest.repeatedFrames || []) {
    for (let n = first; n <= last; n++) sources.set(n, first);
  }
  const pattern = (canUseAvif && manifest.formats?.avif) || manifest.formats?.webp || manifest.pattern;
  return (size, n) => new URL(pattern.replace('{size}', size)
    .replace('{n:04d}', String(sources.get(n) ?? n).padStart(4, '0')), directory).href;
}

export function suitableSize(sizes, width, pixelRatio) {
  const fitted = sizes.find(size => size >= width * pixelRatio) ?? sizes.at(-1);
  return matchMedia('(max-width: 600px)').matches ? Math.min(fitted, 1080) : fitted;
}

const frameTimeout = 4500;

// Removing the source cancels an outstanding decode, including the emergency
// WebP still. A stalled image must eventually release its decode slot.
async function decodeImage(image, src) {
  image.src = src;
  const timeout = setTimeout(() => image.removeAttribute('src'), frameTimeout);
  try {
    await image.decode();
  } finally {
    clearTimeout(timeout);
  }
}

// Fetch compressed AVIFs while the opening plays. Keep these separate from
// the much larger decoded images. Repeated holds share one URL and one job.
class FrameDownloads {
  constructor(path, count) {
    this.path = path;
    this.count = count;
    this.requests = new Map();
    this.next = 1;
    this.warming = false;
    this.active = new Set();
    this.ahead = [];
  }

  get(url, priority) {
    if (!this.requests.has(url)) {
      const controller = new AbortController();
      this.active.add(controller);
      // A hanging transfer must release its slot, even at a reading stop.
      const timeout = setTimeout(() => controller.abort(), frameTimeout);
      const request = fetch(url, {priority, signal:controller.signal})
        .then(response => {
          if (!response.ok) throw new Error('Frame download failed');
          return response.blob();
        })
        .catch(() => {
          this.requests.delete(url);
          return null;
        })
        .finally(() => {
          clearTimeout(timeout);
          this.active.delete(controller);
          this.pump();
        });
      this.requests.set(url, request);
    }
    return this.requests.get(url);
  }

  forget(url) {
    this.requests.delete(url);
  }

  warm(frames) {
    this.warming = true;
    this.ahead = frames.slice();
    this.pump();
  }

  pump() {
    // Keep room for a requested frame after a jump or reversal.
    while (this.warming && this.active.size < 7 &&
           (this.ahead.length || this.next <= this.count)) {
      this.get(this.path(this.ahead.shift() ?? this.next++), 'low');
    }
  }

  dispose() {
    this.warming = false;
    this.ahead = [];
    for (const controller of this.active) controller.abort();
    this.requests.clear();
  }
}

export class FrameTier {
  constructor(size, path, fallback, preloadCount = 0) {
    this.size = size;
    const urls = [];
    this.path = n => urls[n] ??= path(size, n);
    this.fallback = fallback;
    this.ready = new Map();
    this.pending = new Map();
    this.queued = [];
    this.closed = false;
    this.ahead = [];
    // At 1600px each decoded RGBA plate is nearly 10 MiB.
    this.limit = Math.min(24, Math.floor(160 * 1024 * 1024 / (4 * size * size)));
    if (preloadCount) this.downloads = new FrameDownloads(this.path, preloadCount);
  }

  has(n) {
    return this.ready.has(this.path(n));
  }

  image(n, priority = 'high') {
    const url = this.path(n);
    const ready = this.ready.get(url);
    if (ready) {
      // Keep recently painted plates available for a short reversal.
      this.ready.delete(url);
      this.ready.set(url, ready);
      return ready;
    }
    const existing = this.pending.get(url);
    if (existing) {
      if (priority === 'high') existing.image.fetchPriority = 'high';
      return existing.promise;
    }
    if (this.pending.size >= 3) {
      // Keep only the latest unstarted targets. Reduced motion needs a pair
      // of stills for a crossfade, even when jumping between distant links.
      if (this.queued.length === 2) this.queued.shift().reject(new Error('Superseded paint'));
      return new Promise((resolve, reject) => this.queued.push({n, resolve, reject}));
    }
    const image = new Image();
    image.decoding = 'async';
    image.fetchPriority = priority;
    const promise = this.decode(image, url).then(() => {
      if (!this.closed) {
        this.ready.set(url, image);
        if (this.ready.size > this.limit) this.ready.delete(this.ready.keys().next().value);
      }
      return image;
    }).catch(async error => {
      if (this.closed || !this.fallback || image.fetchPriority === 'low') throw error;
      // A fallback is temporary. Never cache it as the fitted image.
      await decodeImage(image, this.fallback(n));
      return image;
    }).finally(() => {
      this.pending.delete(url);
      this.pump();
    });
    this.pending.set(url, {image, promise});
    return promise;
  }

  async decode(image, url) {
    const file = await this.downloads?.get(url, image.fetchPriority);
    if (this.closed) throw new Error('Frame tier disposed');
    if (file === null) throw new Error('Frame download failed');
    const src = file ? URL.createObjectURL(file) : url;
    try {
      await decodeImage(image, src);
    } catch (error) {
      this.downloads?.forget(url);
      throw error;
    } finally {
      if (file) URL.revokeObjectURL(src);
    }
  }

  prefetchAhead(n, direction, end) {
    if (this.closed || !direction) return;
    const frames = [];
    let last;
    // Count different images, so a 12-position hold never consumes the buffer.
    for (let i = n; i >= 1 && i <= end && frames.length < 12; i += direction) {
      const url = this.path(i);
      if (url !== last) frames.push(i);
      last = url;
    }
    this.downloads?.warm(frames);
    this.ahead = frames;
    this.pump();
  }

  pump() {
    while (!this.closed && this.queued.length && this.pending.size < 3) {
      const job = this.queued.shift();
      job.resolve(this.image(job.n));
    }
    while (!this.closed && this.pending.size < 2 && this.ahead.length) {
      const n = this.ahead.shift();
      if (this.ready.has(this.path(n)) || this.pending.has(this.path(n))) continue;
      this.image(n, 'low').catch(() => {}); // Paint retries at high priority.
    }
  }

  nearest(n, end) {
    for (let offset = 0; offset < end; offset++) {
      for (const frame of offset ? [n - offset, n + offset] : [n]) {
        if (frame >= 1 && frame <= end && this.ready.has(this.path(frame))) return frame;
      }
    }
    return 0;
  }

  dispose() {
    this.closed = true;
    this.ahead = [];
    for (const job of this.queued) job.reject(new Error('Frame tier disposed'));
    this.queued = [];
    for (const {image} of this.pending.values()) image.removeAttribute('src');
    this.downloads?.dispose();
    this.ready.clear();
  }
}
