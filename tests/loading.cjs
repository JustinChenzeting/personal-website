// Use the same local preview and Playwright installation as scroll.cjs.
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const base = process.argv[2] || 'http://127.0.0.1:8750/';

async function check() {
  const browser = await chromium.launch({channel:'chrome', headless:true, args:['--disable-gpu']});
  const errors = [];
  async function visit({block, reducedMotion = 'reduce', hash = ''} = {}) {
    const page = await browser.newPage({reducedMotion, viewport:{width:1440, height:900}});
    page.setDefaultTimeout(4000);
    page.on('pageerror', error => errors.push(error.message));
    if (block) await page.route(block, route => route.abort());
    await Promise.all([
      block && page.waitForEvent('requestfailed', req => block.test(req.url())),
      page.goto(base + hash, {waitUntil:'domcontentloaded'})
    ]);
    return page;
  }
  try {
    // The handwriting font belongs to a later scene. Skip must not wait for it.
    const skip = await visit({block:/pinyon-script-latin\.woff2/, reducedMotion:'no-preference'});
    await skip.locator('.skip-intro').click();
    await skip.locator('#hero-name:focus').waitFor({timeout:1500});
    await skip.locator('.profile-links a').first().waitFor({timeout:1500});
    assert.equal(await skip.locator('.welcome.masked-lines').count(), 0);
    await skip.close();

    // The authored text is still available without the optional record.
    for (const block of [/\/content\.json/, /\/stage\.js/]) {
      const page = await visit({block, hash:'#IV'});
      await page.getByRole('heading', {name:'Digital Asian studies'}).waitFor();
      await page.close();
    }

    const script = await visit({block:/\/opening\.js/});
    await script.locator('.profile-links a').first().waitFor();
    for (const name of ['Nonlinear photonics', 'Micro-LEDs', 'Graphene & quantum wells', 'Digital Asian studies']) {
      await script.getByRole('heading', {name}).waitFor();
    }
    await script.close();

    // A reduced-motion visitor needs only the current and next full-size still.
    const still = await visit();
    await still.locator('#hero-name').waitFor();
    await still.waitForLoadState('networkidle');
    const resources = await still.evaluate(() => performance.getEntriesByType('resource').map(r => r.name));
    const frames = resources.filter(url => /\/frames\/(?!400\/)\d+\/\d+\.(avif|webp)/.test(url));
    assert.ok(frames.length > 0 && frames.length <= 2, 'Unexpected fitted still count: ' + frames.length);
    assert.ok(!resources.some(url => /\.(mp4|webm)(\?|$)/.test(url)), 'Reduced motion requested a movie');

    // On a short screen, End inside the details scrolls to the credit.
    await still.setViewportSize({width:320, height:414});
    await still.keyboard.press('End');
    await still.getByRole('heading', {name:'Digital Asian studies'}).waitFor();
    await still.getByRole('button', {name:'Details'}).focus();
    await still.keyboard.press('Enter');
    await still.keyboard.press('Tab');
    await still.keyboard.press('End');
    await still.waitForFunction(() => {
      const area = document.activeElement;
      return area.matches('.entries') && area.scrollTop > 0 &&
        area.scrollTop + area.clientHeight >= area.scrollHeight - 1;
    });
    await still.close();
    assert.deepEqual(errors, []);
    console.log('Skip, failure fallbacks, section links, reduced-motion loading and keyboard access passed.');
  } finally {
    await browser.close();
  }
}
check().catch(error => { console.error(error); process.exitCode = 1; });
