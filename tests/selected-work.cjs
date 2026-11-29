// PLOSCA_BASE_URL=https://plosca.ru node tests/selected-work.cjs
const assert = require('node:assert/strict');
const { chromium, webkit, devices } = require('playwright');
const baseURL = process.env.PLOSCA_BASE_URL;
assert.ok(baseURL, 'Set PLOSCA_BASE_URL to the site under test');

(async () => {
    for (const engine of [webkit, chromium]) {
        const browser = await engine.launch(engine === chromium ? {channel: 'chrome'} : {});
        try {
            for (const [name, options] of [
                ['desktop', { viewport: { width: 1440, height: 900 } }],
                ['phone', { ...devices['iPhone 13'], viewport: { width: 390, height: 844 } }],
            ]) {
                const context = await browser.newContext({ ...options, reducedMotion: 'reduce' });
                await context.route('https://analytico.plosca.ru/**', route => route.abort());
                const page = await context.newPage();
                const errors = [];
                page.on('pageerror', error => errors.push(error.message));
                await page.goto(baseURL);
                await page.getByRole('link', { name: 'Air-cargo battery tests' }).click();
                assert.equal(await page.locator('h1').innerText(), 'Air-cargo battery tests');
                await page.getByRole('link', { name: 'All selected work' }).click();
                await page.getByRole('link', { name: 'Analytico', exact: true }).click();
                await page.locator('figure img').evaluate(image => image.decode());
                assert.equal(await page.getByRole('link', {name: 'Source code'}).getAttribute('href'), 'https://github.com/tzekid/analytico');
                await page.getByRole('link', { name: 'All selected work' }).click();
                await page.getByRole('link', { name: 'Keeping a Turso row after the next read' }).click();
                assert.ok((await page.locator('pre').innerText()).includes("X'00FF'"));
                assert.match(await page.getByRole('link', { name: 'Read the complete test' }).getAttribute('href'), /tests\/ergonomics\.zig#L/);
                await page.getByRole('link', { name: 'All writing' }).click();
                await page.getByRole('link', { name: 'Counting Varroa mites' }).click();
                assert.equal(await page.locator('h1').innerText(), 'Counting Varroa mites');
                assert.ok((await page.locator('figure').innerText()).includes('12–18 seconds'));
                await page.getByRole('link', { name: 'Original experience entry and reported times' }).click();
                const entry = page.locator('#varroa-detection');
                await entry.waitFor({ state: 'visible' });
                const visible = await entry.evaluate(el => {
                    const box = el.getBoundingClientRect();
                    return el.closest('details').open && box.bottom > 0 && box.top < innerHeight;
                });
                assert.ok(visible, 'Deep link must reveal and scroll to the bee research entry');
                assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
                assert.deepEqual(errors, []);
                console.log('PASS selected work', engine.name(), name);
                await context.close();
            }
        } finally { await browser.close(); }
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
