// Run against the local website with Playwright installed. No live site required.
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const base = process.argv[2] || 'http://127.0.0.1:8750/';

async function check() {
  const browser = await chromium.launch({channel:'chrome', headless:true, args:['--disable-gpu']});
  const issues = [];
  try {
    const page = await browser.newPage({viewport:{width:1440, height:900}});
    page.setDefaultTimeout(4500);
    page.on('console', msg => { if (['warning', 'error'].includes(msg.type())) issues.push(msg.text()); });
    page.on('pageerror', error => issues.push(error.message));
    page.on('response', res => { if (res.status() >= 400) issues.push(res.url()); });
    await page.goto(base, {waitUntil:'domcontentloaded'});
    await page.locator('.skip-intro').click();
    await page.waitForFunction(() => !window.sequenceOpening.active && document.querySelector('#plate').dataset.frame === '1');
    await page.mouse.move(850, 620);
    const burst = async delta => {
      for (let i = 0; i < 4; i++) {
        await page.mouse.wheel(0, delta);
        await page.waitForTimeout(45);
      }
    };
    const arrived = async (id, frame) => {
      await page.waitForFunction(([state, number]) => {
        const panel = state === 'hero' ? document.querySelector('.hero') :
          document.querySelector('article[data-state="' + state + '"]');
        const text = panel.querySelectorAll('.entry-line, .email-text, dd, .welcome');
        return +document.querySelector('#plate').dataset.frame === number &&
          panel.offsetHeight > 0 && !panel.inert && !panel.querySelector('.masked-lines') &&
          [...text].every(el => +getComputedStyle(el).opacity > .99);
      }, [id, frame]);
    };
    await burst(1550);
    await page.waitForTimeout(2200);
    assert.equal(await page.locator('.catalogue article:visible').getAttribute('data-state'), 'envelope');
    assert.equal(await page.locator('#plate').getAttribute('data-frame'), '54');
    await burst(-1950);
    await arrived('hero', 1);
    // Continue sending input while the last lines reveal. A heading alone
    // does not count as a visit to a section.
    await page.evaluate(() => {
      window.readingOrder = [];
      function record() {
        const article = document.querySelector('.catalogue article:not([hidden]):not([inert])');
        if (article && !article.querySelector('.masked-lines')) {
          const lines = article.querySelectorAll('.email-text, dd, .entry-line');
          if ([...lines].every(el => +getComputedStyle(el).opacity > .99) &&
              window.readingOrder.at(-1) !== article.dataset.state) {
            window.readingOrder.push(article.dataset.state);
          }
        }
        window.recordFrame = requestAnimationFrame(record);
      }
      record();
    });
    const deadline = Date.now() + 15500;
    while (Date.now() < deadline && !await page.evaluate(() => window.readingOrder.includes('IV'))) {
      await page.mouse.wheel(0, 480);
      await page.waitForTimeout(95);
    }
    const order = await page.evaluate(() => {
      cancelAnimationFrame(window.recordFrame);
      return window.readingOrder;
    });
    assert.deepEqual(order, ['envelope', 'I', 'II', 'III', 'IV']);
    await page.mouse.wheel(0, -1200);
    await page.waitForFunction(() => +document.querySelector('#plate').dataset.frame < 287);
    await page.mouse.wheel(0, 1200);
    await arrived('IV', 306);
    await page.locator('nav a[href="#I"]').click();
    await arrived('I', 162);
    // A reversal before the object leaves I must not back up to the envelope.
    await page.waitForTimeout(720);
    await page.keyboard.press('PageDown');
    await page.keyboard.press('PageUp');
    await page.waitForTimeout(700);
    await arrived('I', 162);
    await page.keyboard.press('PageDown');
    await page.waitForTimeout(380);
    await page.keyboard.press('PageDown');
    await arrived('II', 210);
    await arrived('III', 258);
    // A continuous slow trackpad movement can traverse successive entries.
    await page.waitForTimeout(720);
    const end = Date.now() + 7500;
    while (Date.now() < end && !await page.locator('article[data-state="I"]:visible').count()) {
      await page.mouse.wheel(0, -10);
      await page.waitForTimeout(30);
    }
    await arrived('I', 162);
    assert.deepEqual(issues, []);
    console.log('Rapid and gentle scroll, complete entries, early and mid-move reversal, links and consecutive PageDown passed.');
  } finally {
    await browser.close();
  }
}
check().catch(error => { console.error(error); process.exitCode = 1; });
