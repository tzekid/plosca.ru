// Run with Playwright installed: node tests/navigation.cjs
// Set PLOSCA_BASE_URL to exercise a deployed site instead of the local files.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { webkit, devices } = require('playwright');

(async () => {
    let server;
    let browser;
    try {
        let baseURL = process.env.PLOSCA_BASE_URL;
        if (!baseURL) {
            const site = process.env.PLOSCA_SITE_DIR || path.join(__dirname, '../site');
            const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.woff2': 'font/woff2', '.png': 'image/png', '.pdf': 'application/pdf' };
            server = http.createServer((request, response) => {
                const pathname = new URL(request.url, 'http://localhost').pathname;
                const relative = pathname === '/' ? 'index.html' : pathname.slice(1);
                let file = [relative, relative + '.html', relative + '/index.html']
                    .map(name => path.resolve(site, name))
                    .find(name => name.startsWith(path.resolve(site) + path.sep) && fs.existsSync(name) && fs.statSync(name).isFile());
                if (!file) {
                    response.statusCode = 404;
                    file = path.join(site, '404.html');
                }
                response.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream');
                response.end(fs.readFileSync(file));
            });
            await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
            baseURL = `http://127.0.0.1:${server.address().port}`;
        }
        browser = await webkit.launch();
        const createContext = async options => {
            const context = await browser.newContext(options);
            // Keep test journeys out of production analytics.
            await context.route('https://analytico.plosca.ru/**', route => route.abort());
            return context;
        };
        for (const colorScheme of ['light', 'dark']) {
            const context = await createContext({ ...devices['iPhone 13 Pro Max'], colorScheme });
            // Record actual painted-frame state, including the frames between taps.
            await context.addInitScript(() => {
                window.navigationArtifacts = [];
                window.historyRestores = [];
                window.documentToken = Math.random();
                addEventListener('pageshow', event => window.historyRestores.push(event.persisted));
                const sample = () => {
                    const toggle = document.getElementById('nav');
                    const menu = document.getElementById('primary-navigation');
                    if (toggle && menu) {
                        const style = getComputedStyle(menu);
                        const painted = style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity) > 0;
                        if (!toggle.checked && painted) window.navigationArtifacts.push('closed menu painted');
                        if (toggle.checked && painted && (Number(style.opacity) !== 1 || [...menu.querySelectorAll('a')].some(a => Number(getComputedStyle(a).opacity) !== 1))) {
                            window.navigationArtifacts.push('translucent menu painted');
                        }
                    }
                    requestAnimationFrame(sample);
                };
                requestAnimationFrame(sample);
            });
            const page = await context.newPage();
            const errors = [];
            page.on('pageerror', error => errors.push(error.message));
            const assertClosed = async () => {
                assert.equal(await page.locator('#nav').isChecked(), false, 'menu must reset after navigation');
                assert.equal(await page.locator('#primary-navigation').isVisible(), false, 'closed menu must not paint');
                assert.deepEqual(await page.evaluate(() => window.navigationArtifacts), [], 'no overlapping or faded menu frames');
            };
            const open = async () => {
                await page.locator('.nav-btn').tap();
                await page.locator('#primary-navigation').waitFor({ state: 'visible' });
            };
            await page.goto(baseURL + '/');
            await assertClosed();
            for (let i = 0; i < 6; i++) {
                await open();
                await page.locator('.nav-btn').tap();
                await assertClosed();
            }
            await open();
            await Promise.all([page.waitForURL('**/about'), page.locator('#primary-navigation a[href="/about"]').tap()]);
            await assertClosed();
            await page.goBack();
            await assertClosed();
            await page.goForward();
            await assertClosed();
            await open();
            await page.reload();
            await assertClosed();

            // History restoration after navigation outside the menu, with it open.
            await open();
            const token = await page.evaluate(() => window.documentToken);
            await page.goto(baseURL + '/hello_world');
            await assertClosed();
            await page.goBack();
            await assertClosed();
            const restored = await page.evaluate(previous => ({sameDocument: window.documentToken === previous, pageshow: window.historyRestores}), token);

            // Check every document that shares the navigation, including the 404.
            for (const pathname of ['/', '/about', '/hello_world', '/prose', '/navigation-test-missing']) {
                await page.goto(baseURL + pathname);
                await assertClosed();
                await open();
                await Promise.all([
                    page.waitForEvent('load'),
                    page.locator('#primary-navigation a[href="/"]').tap(),
                ]);
                assert.equal(page.url(), baseURL + '/');
                await assertClosed();
            }
            // The stored theme must survive full-document navigation.
            await page.locator('.theme-toggle').tap();
            const theme = await page.locator('html').getAttribute('data-theme');
            await page.goto(baseURL + '/about');
            assert.equal(await page.locator('html').getAttribute('data-theme'), theme);
            assert.deepEqual(errors, [], 'no browser script errors');
            console.log(`PASS mobile ${colorScheme}: toggles, page links, back/forward, reload, history reset ${JSON.stringify(restored)}, five documents, theme persistence`);
            await context.close();
        }
        const desktop = await createContext({ viewport: { width: 1440, height: 1000 } });
        const page = await desktop.newPage();
        await page.goto(baseURL + '/');
        assert.equal(await page.locator('#primary-navigation').isVisible(), true);
        assert.equal(await page.locator('.nav-btn').isVisible(), false);
        await page.locator('#primary-navigation a[href="/about"]').click();
        await page.waitForURL('**/about');
        assert.equal(await page.locator('#primary-navigation').isVisible(), true);
        await page.setViewportSize({ width: 390, height: 844 });
        assert.equal(await page.locator('#primary-navigation').isVisible(), false);
        await desktop.close();
        const noScript = await createContext({ ...devices['iPhone 13 Pro Max'], javaScriptEnabled: false });
        const staticPage = await noScript.newPage();
        await staticPage.goto(baseURL + '/');
        await staticPage.locator('.nav-btn').tap();
        assert.equal(await staticPage.locator('#primary-navigation').isVisible(), true);
        await staticPage.locator('#primary-navigation a[href="/about"]').tap();
        await staticPage.waitForURL('**/about');
        assert.equal(await staticPage.locator('#primary-navigation').isVisible(), false);
        await noScript.close();
        console.log('PASS desktop navigation, resize, and mobile navigation without JavaScript');
    } finally {
        if (browser) await browser.close();
        if (server) await new Promise(resolve => server.close(resolve));
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
