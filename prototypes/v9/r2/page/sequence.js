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

export class FrameTier {
  constructor(size, path, fallback) {
    this.size = size;
    this.path = n => path(size, n);
    this.fallback = fallback;
    this.ready = new Map();
    this.pending = new Map();
    this.closed = false;
    this.next = 1;
    this.end = 0;
    this.ahead = [];
    this.workers = 0;
  }

  image(n, priority = 'high') {
    const url = this.path(n);
    if (this.ready.has(url)) return this.ready.get(url);
    const existing = this.pending.get(url);
    if (existing) {
      if (priority === 'high') existing.image.fetchPriority = 'high';
      return existing.promise;
    }
    const image = new Image();
    image.decoding = 'async';
    image.fetchPriority = priority;
    image.src = url;
    const promise = image.decode().catch(async error => {
      if (this.closed || !this.fallback) throw error;
      image.src = this.fallback(n);
      await image.decode();
    }).then(() => {
      if (!this.closed) this.ready.set(url, image);
      return image;
    }).finally(() => this.pending.delete(url));
    this.pending.set(url, {image, promise});
    return promise;
  }

  stream(start, end) {
    this.next = start;
    this.end = end;
    this.pump();
  }

  prefetchAhead(n, direction, end) {
    this.ahead = [];
    for (let step = 0; step < 12; step++) {
      const frame = n + step * direction;
      if (frame < 1 || frame > end) break;
      this.ahead.push(frame);
    }
    this.pump();
  }

  pump() {
    while (!this.closed && this.workers < 2 && (this.ahead.length || this.next <= this.end)) {
      void this.worker();
    }
  }

  async worker() {
    this.workers++;
    try {
      while (!this.closed && (this.ahead.length || this.next <= this.end)) {
        const n = this.ahead.length ? this.ahead.shift() : this.next++;
        if (this.ready.has(this.path(n)) || this.pending.has(this.path(n))) continue;
        try { await this.image(n, 'low'); } catch { /* Paint retries at high priority. */ }
      }
    } finally {
      this.workers--;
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
    this.ready.clear();
  }
}
