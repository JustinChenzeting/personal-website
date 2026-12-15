// Run against a local HTTP preview with the same Chrome setup as scroll.cjs.
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const base = process.argv[2] || 'http://127.0.0.1:8750/';
const fitted = /\/frames\/(800|1080|1600)\/\d+\.(avif|webp)/;
const movie = /\.(mp4|webm)(\?|$)/;

async function turnEnvelope(page) {
  await page.mouse.move(850, 620);
  await page.mouse.wheel(0, 1550);
}

async function firstTurn(page) {
  // A cold first range used to make the old cutoff interrupt the camera move.
  await page.route(movie, async route => {
    await new Promise(resolve => setTimeout(resolve, 1550));
    await route.continue();
  }, {times:1});
  const requests = [];
  await page.route(fitted, async route => {
    requests.push(route.request().url());
    await new Promise(resolve => setTimeout(resolve, 100));
    await route.continue();
  });
  await page.goto(base, {waitUntil:'domcontentloaded'});
  const handoff = await page.evaluate(async () => {
    const skipped = await window.sequenceOpening.finished;
    const film = document.querySelector('.opening-film');
    return {skipped, ended:film.ended, rate:film.playbackRate, ms:performance.now(),
      frame:document.querySelector('#plate').dataset.frame,
      loaded:performance.getEntriesByType('resource').map(r => r.name)};
  });
  assert.equal(handoff.skipped, false, 'A late start must not act as a click on Skip');
  assert.ok(handoff.ended, 'The camera must reach the hero pose before handoff');
  assert.equal(handoff.rate, 1);
  assert.equal(handoff.frame, '1');
  assert.ok(handoff.ms < 10000);
  const beforeScroll = handoff.loaded.filter(url => fitted.test(url));
  assert.ok(beforeScroll.some(url => url.endsWith('/0049.avif')),
    'The full-size open envelope should already be loaded at handoff');
  assert.ok(beforeScroll.every(url => url.includes('/1080/')), 'Unexpected size change');
  await turnEnvelope(page);
  await page.waitForFunction(() => document.querySelector('#plate').dataset.frame === '54',
    undefined, {timeout:3500});
  assert.equal(new Set(requests).size, requests.length, 'Repeated fitted transfer');
}

async function stalledFrame(page) {
  const missing = /\/frames\/1080\/0021\.avif/;
  await page.route(missing, () => {});
  // Also fail the first transfer of the destination once. A later full-size
  // request must recover, even when the prefetch returned an error.
  let attempts = 0;
  await page.route(/\/frames\/1080\/0049\.avif/, route =>
    ++attempts === 1 ? route.abort() : route.continue());
  const requested = page.waitForRequest(missing, {timeout:4000});
  await page.goto(base, {waitUntil:'domcontentloaded'});
  await page.locator('.skip-intro').click();
  await page.waitForFunction(() => document.querySelector('#plate').dataset.frame === '1');
  await turnEnvelope(page);
  await requested;
  await page.waitForFunction(() => {
    const plate = document.querySelector('#plate');
    return plate.dataset.frame === '54' && plate.width === 1080 &&
      window.stageCatalogue.ready('envelope');
  }, undefined, {timeout:3500});
  assert.equal(attempts, 2, 'The failed full-size image must be retried');
}

async function stalledMovie(page) {
  await page.addInitScript(() => Object.defineProperty(navigator.connection, 'saveData', {value:true}));
  const requests = [];
  page.on('request', request => {
    if (fitted.test(request.url())) requests.push(request.url());
  });
  // Keep the movie pending after the stage has loaded successfully.
  await page.route(movie, () => {});
  await Promise.all([
    page.waitForRequest(movie, {timeout:4000}),
    page.goto(base, {waitUntil:'domcontentloaded'})
  ]);
  const release = await page.evaluate(() => Promise.race([
    window.sequenceOpening.finished.then(skipped => ({ms:performance.now(), skipped})),
    new Promise(resolve => setTimeout(() => resolve({ms:Infinity}), 10100))
  ]));
  assert.ok(release.ms <= 10000, 'Opening kept the page locked past ten seconds');
  assert.equal(release.skipped, false, 'Timeout must preserve the normal hero entrance');
  assert.equal(await page.locator('.reader').evaluate(el => el.inert), false);
  await page.locator('.profile-links a').first().waitFor({timeout:1000});
  assert.equal(await page.evaluate(() => window.stageCatalogue.usingStills), false);
  assert.equal(requests.length, 1, 'Save-Data should only request the current full-size image');
}

async function check() {
  const browser = await chromium.launch({channel:'chrome', headless:true, args:['--disable-gpu']});
  try {
    for (const scenario of [firstTurn, stalledFrame, stalledMovie]) {
      const page = await browser.newPage({viewport:{width:1440, height:900}});
      try {
        await scenario(page);
      } finally {
        await page.close();
      }
    }
    console.log('Full-size preloading, reuse, stalled frame, movie deadline and Save-Data passed.');
  } finally {
    await browser.close();
  }
}
check().catch(error => { console.error(error); process.exitCode = 1; });
