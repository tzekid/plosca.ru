// Run with Playwright installed: node tests/navigation.cjs
// Set PLOSCA_BASE_URL to exercise a deployed site instead of the local files.
// Set PLOSCA_SLOW_ASSETS=1 to delay styles/scripts/fonts during the journeys.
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
            if (process.env.PLOSCA_SLOW_ASSETS) {
                await context.route(/\.(css|js|woff2)$/, async route => {
                    await new Promise(resolve => setTimeout(resolve, route.request().url().endsWith('.woff2') ? 900 : 200));
                    await route.continue();
                });
            }
            return context;
        };
        for (const colorScheme of ['light', 'dark']) {
            const context = await createContext({ ...devices['iPhone 13 Pro Max'], viewport: { width: 402, height: 746 }, colorScheme });
            // Record actual painted-frame state, including the frames between taps.
            await context.addInitScript(() => {
                window.navigationArtifacts = [];
                window.loadingArtifacts = [];
                let interacted = false;
                addEventListener('pointerdown', () => { interacted = true; }, { once: true });
                addEventListener('keydown', () => { interacted = true; }, { once: true });
                window.historyRestores = [];
                window.documentToken = Math.random();
                addEventListener('pageshow', event => window.historyRestores.push(event.persisted));
                const sample = () => {
                    if (!interacted) {
                        for (const animation of document.getAnimations()) {
                            window.loadingArtifacts.push(`${animation.effect.target.tagName}: ${animation.transitionProperty}`);
                        }
                        const heading = document.querySelector('h1');
                        if (heading && !window.initialHeading) {
                            const rect = heading.getBoundingClientRect();
                            window.initialHeading = { width: rect.width, height: rect.height };
                        }
                    }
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
                await page.evaluate(() => document.fonts.ready);
                await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
                assert.equal(await page.locator('#nav').isChecked(), false, 'menu must reset after navigation');
                assert.equal(await page.locator('#primary-navigation').isVisible(), false, 'closed menu must not paint');
                assert.deepEqual(await page.evaluate(() => window.navigationArtifacts), [], 'no overlapping or faded menu frames');
                assert.deepEqual(await page.evaluate(() => window.loadingArtifacts), [], 'no startup transitions from browser defaults');
                assert.equal(await page.locator('main').evaluate(element => element.inert), false, 'content must be usable after closing');
                assert.equal(await page.locator('.nav-btn').evaluate(element => element === document.activeElement || element.matches(':focus-visible')), false, 'touch closing must not leave the menu toggle focused');
                assert.equal(await page.evaluate(() => {
                    const rect = document.querySelector('h1').getBoundingClientRect();
                    return Math.abs(rect.width - window.initialHeading.width) < 0.1 && Math.abs(rect.height - window.initialHeading.height) < 0.1;
                }), true, 'late fonts must not shift the heading');
            };
            const open = async () => {
                await page.locator('.nav-btn').tap();
                await page.locator('#primary-navigation').waitFor({ state: 'visible' });
                assert.equal(await page.locator('#primary-navigation').evaluate(element => element.contains(document.activeElement)), false, 'touch opening must not force focus onto a menu link');
                const pathname = new URL(page.url()).pathname;
                const expected = ['/', '/projects', '/about'].includes(pathname) ? [pathname] : pathname.startsWith('/projects/') ? ['/projects'] : [];
                assert.deepEqual(await page.locator('#primary-navigation [aria-current]').evaluateAll(elements => elements.map(element => element.getAttribute('href'))), expected, 'current-page marker must reflect the page, not the first link');
            };
            const assertGlyphCentered = async expectedStrokes => {
                const icon = await page.locator('.nav-btn').evaluate(async button => {
                    await Promise.all(button.getAnimations({ subtree: true }).map(animation => animation.finished));
                    const circle = button.getBoundingClientRect();
                    const bars = [...button.querySelectorAll('i')]
                        .filter(bar => Number(getComputedStyle(bar).opacity) > 0)
                        .map(bar => bar.getBoundingClientRect());
                    return {
                        strokes: bars.length,
                        dx: (Math.min(...bars.map(b => b.left)) + Math.max(...bars.map(b => b.right)) - circle.left - circle.right) / 2,
                        dy: (Math.min(...bars.map(b => b.top)) + Math.max(...bars.map(b => b.bottom)) - circle.top - circle.bottom) / 2,
                    };
                });
                assert.equal(icon.strokes, expectedStrokes);
                assert.ok(Math.abs(icon.dx) < 0.6 && Math.abs(icon.dy) < 0.6, 'mobile menu glyph must be centered in its button');
            };
            await page.goto(baseURL + '/');
            await assertClosed();
            await assertGlyphCentered(3);
            const restingBox = await page.locator('.nav-btn').boundingBox();
            await open();
            await assertGlyphCentered(2);
            assert.deepEqual(await page.locator('.nav-btn').boundingBox(), restingBox, 'the menu button must open in place at the top of the page');
            await page.locator('.nav-btn').tap();
            await assertClosed();
            for (let i = 0; i < 5; i++) {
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
            for (const pathname of ['/', '/projects', '/projects/analytico', '/about', '/hello_world', '/prose', '/navigation-test-missing']) {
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
            await assertClosed();
            assert.deepEqual(errors, [], 'no browser script errors');
            console.log(`PASS mobile ${colorScheme}: toggles, page links, back/forward, reload, history reset ${JSON.stringify(restored)}, shared documents, theme persistence`);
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

        // A modal-sized menu must not scroll or focus the covered page.
        await page.locator('.nav-btn').focus();
        await page.keyboard.press('Space');
        await page.waitForFunction(() => document.querySelector('main').inert, null, { timeout: 5000 });
        assert.equal(await page.locator('#nav').isChecked(), true);
        assert.equal(await page.locator('main').evaluate(element => element.inert), true);
        assert.equal(await page.locator('.nav-btn').getAttribute('aria-expanded'), 'true');
        assert.equal(await page.evaluate(() => document.activeElement.getAttribute('href')), '/about', 'keyboard opening should focus the current page');
        assert.equal(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle), 'solid', 'keyboard links retain a visible focus outline');
        await page.keyboard.press('Shift+Tab');
        assert.equal(await page.evaluate(() => document.activeElement.getAttribute('href')), '/projects');
        await page.keyboard.press('Shift+Tab');
        assert.equal(await page.evaluate(() => document.activeElement.getAttribute('href')), '/');
        await page.keyboard.press('Shift+Tab');
        assert.equal(await page.locator('.nav-btn').evaluate(element => element === document.activeElement), true);
        await page.keyboard.press('Shift+Tab');
        assert.equal(await page.evaluate(() => document.activeElement.getAttribute('href')), '/resume.pdf');
        await page.keyboard.press('Tab');
        assert.equal(await page.locator('.nav-btn').evaluate(element => element === document.activeElement), true);
        const scrollBefore = await page.evaluate(() => scrollY);
        await page.mouse.wheel(0, 600);
        await page.waitForTimeout(200);
        assert.equal(await page.evaluate(() => scrollY), scrollBefore, 'page must not scroll behind the open menu');
        await page.keyboard.press('Escape');
        assert.equal(await page.locator('#nav').isChecked(), false);
        assert.equal(await page.locator('main').evaluate(element => element.inert), false);
        assert.equal(await page.locator('.nav-btn').evaluate(element => element === document.activeElement), true);

        // An open menu must release the page when the desktop layout returns.
        await page.keyboard.press('Space');
        await page.setViewportSize({ width: 1440, height: 1000 });
        await page.waitForFunction(() => !document.querySelector('main').inert);
        assert.equal(await page.locator('#nav').isChecked(), false);
        for (const width of [320, 402, 768, 865, 1440]) {
            await page.setViewportSize({ width, height: 844 });
            for (const pathname of ['/', '/about', '/hello_world', '/prose', '/archive', '/archive/2000405390f6a649.html']) {
                await page.goto(baseURL + pathname);
                assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${pathname} must not scroll sideways at ${width}px`);
            }
        }
        // The menu itself must scroll to follow focus even on a short landscape screen.
        for (const height of [240, 160]) {
            await page.setViewportSize({ width: 740, height });
            await page.goto(baseURL + '/');
            await page.evaluate(() => document.fonts.ready);
            await page.locator('.nav-btn').focus();
            await page.keyboard.press('Enter');
            // Simulate the settings footer arriving after the menu has already opened.
            await page.evaluate(() => {
                window.analytico = { consent() {} };
                document.querySelector('script[data-site]').dispatchEvent(new Event('load'));
            });
            const footer = page.locator('.privacy-foot');
            assert.equal(await footer.evaluate(el => el.inert), true);
            for (const href of ['/', '/projects', '/about', '/resume.pdf']) {
                assert.equal(await page.evaluate(() => document.activeElement.getAttribute('href')), href);
                assert.ok(await page.evaluate(() => {
                    const rect = document.activeElement.getBoundingClientRect();
                    return rect.top >= -1 && rect.bottom <= innerHeight + 1;
                }), `${href} must be fully visible with ${height}px of height`);
                await page.keyboard.press('Tab');
            }
            await page.keyboard.press('Escape');
            assert.equal(await footer.evaluate(el => el.inert), false);
        }
        await desktop.close();

        const reduced = await createContext({ viewport: { width: 402, height: 746 }, reducedMotion: 'reduce' });
        const reducedPage = await reduced.newPage();
        await reducedPage.goto(baseURL + '/about');
        await reducedPage.locator('.theme-toggle').click();
        await reducedPage.locator('.nav-btn').click();
        assert.equal(await reducedPage.evaluate(() => document.getAnimations().length), 0, 'reduced motion must cover theme and menu controls');
        await reduced.close();
        const noScript = await createContext({ ...devices['iPhone 13 Pro Max'], javaScriptEnabled: false });
        const staticPage = await noScript.newPage();
        await staticPage.goto(baseURL + '/');
        await staticPage.locator('.nav-btn').tap();
        assert.equal(await staticPage.locator('#primary-navigation').isVisible(), true);
        await staticPage.locator('#primary-navigation a[href="/about"]').tap();
        await staticPage.waitForURL('**/about');
        assert.equal(await staticPage.locator('#primary-navigation').isVisible(), false);
        await noScript.close();
        console.log('PASS desktop navigation, keyboard menu, background scroll lock, resize, narrow layouts, reduced motion, and mobile navigation without JavaScript');
    } finally {
        if (browser) await browser.close();
        if (server) await new Promise(resolve => server.close(resolve));
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
