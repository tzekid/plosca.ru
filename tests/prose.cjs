// With Playwright installed: node tests/prose.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');
const { chromium, webkit } = require('playwright');

const site = path.resolve(__dirname, '../site');
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.woff2': 'font/woff2' };

async function readCollection(browser, base, viewport, touch, enlarged) {
    const context = await browser.newContext({
        viewport, hasTouch: touch, isMobile: touch, javaScriptEnabled: !enlarged && viewport.width !== 320,
        colorScheme: touch ? 'dark' : 'light', reducedMotion: 'reduce'
    });
    try {
        await context.route('https://analytico.plosca.ru/**', route => route.abort());
        const page = await context.newPage();
        page.setDefaultTimeout(5000);
        await page.goto(base + '/prose');
        if (enlarged) await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
        await page.evaluate(() => document.fonts.ready);
        const contents = page.locator('.poem-index');
        const details = contents.locator('details');
        const summary = contents.locator('summary');
        const destinations = await contents.locator('a').evaluateAll(links => links.map(link => link.hash.slice(1)));
        assert.deepEqual(destinations, await page.locator('.prose-page :is(h2,h3)[id]').evaluateAll(headings => headings.map(h => h.id)));

        const activate = async locator => {
            if (touch) await locator.tap();
            else await locator.press('Enter');
        };
        if (!await details.evaluate(el => el.open)) await activate(summary);
        const titles = contents.locator('li li a');
        const wrapping = await titles.evaluateAll(links => links.map(link => {
            const range = document.createRange();
            range.selectNodeContents(link);
            return {
                title: link.textContent,
                clipped: link.scrollWidth > link.clientWidth + 1,
                multiline: range.getBoundingClientRect().height > parseFloat(getComputedStyle(link).lineHeight) * 1.5
            };
        }));
        assert(wrapping.every(title => !title.clipped), 'titles must remain fully visible');
        if (viewport.width === 1440 || viewport.width === 390) {
            assert(wrapping.every(title => !title.multiline), 'all titles fit at these widths');
        }
        if (viewport.width === 1280) {
            assert.deepEqual(wrapping.filter(title => title.multiline).map(title => title.title),
                ['Clouds were not shaped for us to glaze at']);
        }
        if (viewport.width === 390) {
            const creditGap = await contents.locator('a[href="#war-within-by-l.-kathy-henkel"]').evaluate(link => {
                const text = link.firstChild;
                const range = document.createRange();
                range.setStart(text, 0);
                range.setEnd(text, text.textContent.trimEnd().length);
                return link.querySelector('span').getBoundingClientRect().left - range.getBoundingClientRect().right;
            });
            assert(creditGap > 1, 'a visible word space must precede the guest credit');
        }
        const link = contents.locator('a').last();
        const id = await link.getAttribute('href');
        if (touch) assert((await link.boundingBox()).height >= 44);
        assert(await contents.evaluate(nav => nav.scrollHeight <= nav.clientHeight + 1));
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

        await activate(link);
        const target = page.locator('h3:target');
        assert.equal('#' + await target.getAttribute('id'), id);
        const rect = await target.boundingBox();
        assert(rect.y >= 0 && rect.y < viewport.height);
        await page.goBack();
        assert.equal(new URL(page.url()).hash, '');
        await page.goForward();
        assert.equal(new URL(page.url()).hash, id);

        if (await contents.evaluate(nav => getComputedStyle(nav).position === 'sticky')) {
            const last = await link.boundingBox();
            assert(last.y >= 0 && last.y + last.height <= viewport.height, 'the pinned rail must fit');
            await activate(contents.locator('a').first());
        } else {
            await activate(page.locator('.contents-return').last());
            assert.equal(new URL(page.url()).hash, '#TOC');
            assert(await summary.evaluate(el => document.activeElement === el));
        }
        await page.goto(base + '/prose' + id);
        assert.equal('#' + await target.getAttribute('id'), id);
    } finally {
        await context.close();
    }
}

(async () => {
    const server = http.createServer(async (req, res) => {
        const url = new URL(req.url, 'http://localhost');
        const file = path.resolve(site, '.' + (url.pathname === '/prose' ? '/prose.html' : url.pathname));
        try {
            if (!file.startsWith(site + path.sep)) throw new Error('Outside site');
            const body = await fs.readFile(file);
            res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
            res.end(body);
        } catch {
            res.writeHead(404).end();
        }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + server.address().port;
    try {
        for (const [engine, options] of [[chromium, { channel: 'chrome' }], [webkit, {}]]) {
            const browser = await engine.launch(options);
            try {
                for (const [width, height, touch, enlarged] of [
                    [1440, 1000, false, false], [1280, 640, false, false], [1280, 420, false, false],
                    [390, 844, true, false], [320, 640, true, false], [1180, 720, false, true]
                ]) {
                    await readCollection(browser, base, { width, height }, touch, enlarged);
                }
            } finally {
                await browser.close();
            }
        }
        console.log('Prose contents reading journeys passed in Chrome and WebKit.');
    } finally {
        server.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
