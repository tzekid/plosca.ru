// PLOSCA_BASE_URL=https://plosca.ru node tests/timeline.cjs
// PLOSCA_STYLESHEET can point to a candidate stylesheet before publication.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { webkit } = require('playwright');

const baseURL = process.env.PLOSCA_BASE_URL;
assert.ok(baseURL, 'Set PLOSCA_BASE_URL to the site under test');

(async () => {
    const browser = await webkit.launch();
    try {
        for (const colorScheme of ['light', 'dark']) {
            for (const width of [320, 375, 402, 700, 701, 865, 1440]) {
                const context = await browser.newContext({
                    viewport: { width, height: 844 }, colorScheme,
                    isMobile: width <= 700, hasTouch: width <= 700,
                });
                await context.route('https://analytico.plosca.ru/**', route => route.abort());
                if (process.env.PLOSCA_STYLESHEET) {
                    await context.route(`${baseURL}/style.css`, route => route.fulfill({
                        status: 200, contentType: 'text/css',
                        body: fs.readFileSync(process.env.PLOSCA_STYLESHEET),
                    }));
                }
                const page = await context.newPage();
                const errors = [];
                page.on('pageerror', error => errors.push(error.message));
                await page.goto(baseURL + '/about#experience');
                await page.evaluate(() => document.fonts.ready);
                const entries = page.locator('.timeline-item');
                const geometry = async () => page.evaluate(() => [...document.querySelectorAll('.timeline-summary')].map(summary => {
                    const node = summary.querySelector('.timeline-node').getBoundingClientRect();
                    const meta = summary.querySelector('.timeline-meta').getBoundingClientRect();
                    const title = summary.querySelector('.timeline-title').getBoundingClientRect();
                    const header = summary.getBoundingClientRect();
                    return {
                        nodeX: node.x + node.width / 2, nodeY: node.y + node.height / 2,
                        offset: node.y + node.height / 2 - header.y,
                        width: node.width, height: node.height,
                        gapY: (meta.bottom + title.top) / 2,
                        gapX: (meta.right + title.left) / 2,
                        metaBottom: meta.bottom, titleTop: title.top,
                    };
                }));
                const check = async label => {
                    const rows = await geometry();
                    for (const [i, row] of rows.entries()) {
                        const delta = width <= 700 ? row.nodeY - row.gapY : row.nodeX - row.gapX;
                        assert.ok(Math.abs(delta) < 0.6, `${colorScheme} ${width}px ${label}, entry ${i + 1}: marker misses the metadata/title gap by ${delta}px`);
                        if (width <= 700) {
                            assert.ok(row.nodeY - row.height / 2 >= row.metaBottom, 'marker must stay below metadata');
                            assert.ok(row.nodeY + row.height / 2 <= row.titleTop, 'marker must stay above the title');
                        }
                    }
                    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'timeline must fit the viewport');
                    return rows;
                };
                for (let i = 0; i < await entries.count(); i++) {
                    if (await entries.nth(i).getAttribute('open') !== null) await entries.nth(i).locator('summary').click();
                }
                await check('all folded');
                const capture = async state => {
                    if (!process.env.PLOSCA_CAPTURE_DIR || colorScheme !== 'light' || width !== 402) return;
                    fs.mkdirSync(process.env.PLOSCA_CAPTURE_DIR, { recursive: true });
                    await page.waitForTimeout(350);
                    await page.evaluate(() => scrollTo(0, document.getElementById('experience').getBoundingClientRect().top + scrollY - 24));
                    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
                    await page.screenshot({ path: path.join(process.env.PLOSCA_CAPTURE_DIR, `experience-${state}.png`) });
                };
                await capture('folded');
                for (let i = 0; i < await entries.count(); i++) {
                    const before = await check('before opening');
                    await entries.nth(i).locator('summary').click();
                    await page.waitForFunction(index => Number(getComputedStyle(document.querySelectorAll('.timeline-panel')[index]).opacity) === 1, i);
                    const opened = await check('unfolded');
                    assert.equal(await page.locator('.timeline-item[open]').count(), 1);
                    assert.ok(Math.abs(opened[i].offset - before[i].offset) < 0.6, 'opening content must not move its marker within the header');
                    assert.ok(Math.abs(opened[i].width - before[i].width) < 0.6, 'opening must not resize the marker');
                    if (i === 0) await capture('unfolded');
                    await entries.nth(i).locator('summary').click();
                    await check('refolded');
                }
                if (width === 320 || width === 402) {
                    await page.evaluate(() => { document.documentElement.style.fontSize = '20px'; });
                    await check('larger text, folded');
                    await entries.nth(3).locator('summary').click();
                    await page.waitForFunction(() => Number(getComputedStyle(document.querySelectorAll('.timeline-panel')[3]).opacity) === 1);
                    await check('larger text, unfolded');
                }
                assert.deepEqual(errors, [], 'no browser script errors');
                console.log(`PASS ${colorScheme} ${width}px: every period folded/unfolded, stable marker, no overflow${width === 320 || width === 402 ? ', larger text' : ''}`);
                await context.close();
            }
        }
    } finally {
        await browser.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
