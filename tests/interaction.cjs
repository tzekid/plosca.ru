// PLOSCA_BASE_URL=https://plosca.ru node tests/interaction.cjs
// Set PLOSCA_STYLESHEET to review a candidate stylesheet before deployment.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { webkit, devices } = require('playwright');
const baseURL = process.env.PLOSCA_BASE_URL;
assert.ok(baseURL, 'Set PLOSCA_BASE_URL to the site under test');

(async () => {
    const browser = await webkit.launch();
    try {
        const createContext = async (options, navigationDelay = 0) => {
            const context = await browser.newContext({ ...options, reducedMotion: 'reduce' });
            await context.route('https://analytico.plosca.ru/**', route => route.abort());
            if (process.env.PLOSCA_STYLESHEET) await context.route(`${baseURL}/style.css`, route => route.fulfill({
                status: 200, contentType: 'text/css', body: fs.readFileSync(process.env.PLOSCA_STYLESHEET),
            }));
            if (navigationDelay || process.env.PLOSCA_NAV_SCRIPT) await context.route(`${baseURL}/nav.js`, async route => {
                if (navigationDelay) await new Promise(resolve => setTimeout(resolve, navigationDelay));
                if (process.env.PLOSCA_NAV_SCRIPT) await route.fulfill({ status: 200, contentType: 'text/javascript', body: fs.readFileSync(process.env.PLOSCA_NAV_SCRIPT) });
                else await route.continue();
            });
            return context;
        };
        const styles = async locator => locator.evaluate(element => {
            const style = getComputedStyle(element);
            return { color: style.color, background: style.backgroundColor, border: style.borderTopColor, opacity: style.opacity, decoration: style.textDecorationLine };
        });
        for (const colorScheme of ['light', 'dark']) {
            const context = await createContext({ ...devices['iPhone 13 Pro Max'], viewport: { width: 402, height: 746 }, colorScheme });
            const page = await context.newPage();
            const errors = [];
            page.on('pageerror', error => errors.push(error.message));
            await page.goto(baseURL + '/about');
            const neutralTap = () => page.locator('h1').tap();
            const checkReleased = async (target, measured, label) => {
                await target.tap();
                const touched = await styles(measured);
                await neutralTap();
                assert.deepEqual(touched, await styles(measured), `${label} must not retain a different hover appearance after a tap`);
            };
            await checkReleased(page.locator('.theme-toggle'), page.locator('.theme-toggle'), 'theme toggle');
            await checkReleased(page.locator('.fact').first(), page.locator('.fact').first(), 'fact badge');
            const summary = page.locator('.timeline-summary').first();
            await checkReleased(summary, summary.locator('.timeline-title'), 'folded experience title');
            await checkReleased(summary, summary.locator('.timeline-title'), 'expanded experience title');

            // A keyboard action followed by a tap must not leave a keyboard ring.
            await page.locator('.nav-btn').focus();
            await page.keyboard.press('Space');
            assert.equal(await page.evaluate(() => document.activeElement.getAttribute('href')), '/about');
            await page.keyboard.press('Escape');
            assert.equal(await page.locator('.nav-btn').evaluate(element => element.matches(':focus-visible')), true, 'Escape must keep keyboard focus visible');
            await page.locator('.theme-toggle').tap();
            assert.equal(await page.locator('.nav-btn').evaluate(element => element.matches(':focus-visible')), false, 'switching back to touch must clear the menu keyboard ring');
            await page.locator('.nav-btn').tap();
            assert.equal(await page.locator('#primary-navigation').evaluate(element => element.contains(document.activeElement)), false);
            assert.equal(await page.locator('[aria-current="page"]').getAttribute('href'), '/about');
            await page.locator('.nav-btn').tap();
            assert.equal(await page.locator('.nav-btn').evaluate(element => element === document.activeElement || element.matches(':focus-visible')), false);

            await page.goto(baseURL + '/hello_world');
            const heading = page.locator('article h2:has(.heading-anchor)').first();
            await checkReleased(heading, heading.locator('.heading-anchor'), 'heading permalink');
            await page.goto(baseURL + '/about.html');
            assert.equal(await page.locator('[aria-current="page"]').getAttribute('href'), '/about', 'document aliases retain the correct current page');
            assert.deepEqual(errors, []);
            console.log(`PASS touch ${colorScheme}: neutral states after taps, keyboard/touch switching, menu state, heading permalinks, page aliases`);
            await context.close();
        }
        const context = await createContext({ viewport: { width: 1440, height: 1000 } });
        const page = await context.newPage();
        await page.goto(baseURL + '/');
        const job = page.locator('.work-index a').first();
        const name = job.locator('.work-name');
        const underline = async (locator, expected) => assert.equal((await styles(locator)).decoration, expected);
        // Job titles look clickable even without a mouse. Hover/focus strengthens the rule.
        const strongRule = () => name.evaluate(el => {
            const style = getComputedStyle(el);
            return style.textDecorationColor === style.color;
        });
        await underline(name, 'underline');
        assert.equal(await strongRule(), false);
        await underline(page.locator('.home-contact a').first(), 'underline');
        await job.locator('.work-employer').hover();
        await underline(name, 'underline');
        assert.equal(await strongRule(), true);
        await underline(job, 'none');
        await underline(job.locator('.work-description'), 'none');
        await underline(job.locator('.work-employer'), 'none');
        await page.mouse.move(0, 0);
        await page.keyboard.press('Tab');
        await job.focus();
        assert.equal(await strongRule(), true);
        await underline(name, 'underline');
        for (const selector of ['.directory-experience h2 a', '.directory-projects h2 a', '.software-title', '.writing-title']) {
            const link = page.locator(selector).first();
            const previewable = await link.getAttribute('data-preview-note');
            await underline(link, previewable ? 'underline' : 'none');
            if (previewable) assert.equal(await link.evaluate(el => getComputedStyle(el).textDecorationStyle), 'dotted');
            await link.hover();
            await underline(link, 'underline');
            assert.equal(await link.evaluate(el => getComputedStyle(el).textDecorationStyle), 'solid');
            await page.mouse.move(0, 0);
            if (previewable) assert.equal(await link.evaluate(el => getComputedStyle(el).textDecorationStyle), 'dotted');
        }
        await page.goto(baseURL + '/about');
        await underline(page.locator('.resume-entry a[download]'), 'underline');
        const theme = page.locator('.theme-toggle');
        const normal = await styles(theme);
        await theme.hover();
        assert.notDeepEqual(await styles(theme), normal, 'mouse hover feedback must remain available');
        await page.mouse.move(0, 0);
        assert.deepEqual(await styles(theme), normal, 'mouse hover must release');
        await page.locator('.logo a').focus();
        await page.keyboard.press('Tab');
        await theme.focus();
        assert.equal(await theme.evaluate(element => element === document.activeElement && element.matches(':focus-visible')), true, 'keyboard focus must remain visible on controls');
        await page.goto(baseURL + '/hello_world');
        const previewLink = page.locator('a[data-previewable]').first();
        const previewNoteId = await previewLink.getAttribute('aria-describedby');
        const previewNote = page.locator(`#${previewNoteId}`);
        await previewLink.hover();
        await previewNote.waitFor({ state: 'visible' });
        await page.keyboard.press('Escape');
        assert.equal(await previewNote.isVisible(), false);
        await context.close();
        console.log('PASS desktop mouse hover, keyboard focus, and link previews');
        const delayed = await createContext({ ...devices['iPhone 13 Pro Max'] }, 1600);
        const earlyPage = await delayed.newPage();
        await earlyPage.goto(baseURL + '/about', { waitUntil: 'commit' });
        await earlyPage.locator('.nav-btn').tap();
        assert.equal(await earlyPage.locator('#nav').isChecked(), true);
        await earlyPage.waitForLoadState();
        assert.equal(await earlyPage.locator('#nav').isChecked(), true, 'finishing a slow initial load must not close a menu the visitor just opened');
        assert.equal(await earlyPage.locator('main').evaluate(element => element.inert), true);
        await earlyPage.locator('.nav-btn').tap();
        assert.equal(await earlyPage.locator('#nav').isChecked(), false);
        assert.equal(await earlyPage.locator('.nav-btn').evaluate(element => element.matches(':focus-visible')), false);
        await delayed.close();
        console.log('PASS menu opened before delayed navigation script finishes');

        const locked = await createContext({ viewport: { width: 1280, height: 800 } });
        await locked.addInitScript(() => {
            const deny = () => { throw new DOMException('Storage disabled', 'SecurityError'); };
            Object.defineProperty(window, 'localStorage', { get: deny, configurable: true });
            Object.defineProperty(window, 'sessionStorage', { get: deny, configurable: true });
            Object.defineProperty(window, 'BroadcastChannel', { value: function () { deny(); }, configurable: true });
        });
        const lockedPage = await locked.newPage();
        const lockedErrors = [];
        lockedPage.on('pageerror', error => lockedErrors.push(error.message));
        await lockedPage.goto(baseURL + '/');
        assert.deepEqual(lockedErrors, [], 'denied browser storage must not throw during theme bootstrap');
        assert.equal(await lockedPage.locator('.theme-toggle').isVisible(), true, 'theme toggle must remain visible when storage is denied');
        const initialTheme = await lockedPage.locator('html').getAttribute('data-theme');
        await lockedPage.locator('.theme-toggle').click();
        const toggledTheme = await lockedPage.locator('html').getAttribute('data-theme');
        assert.notEqual(toggledTheme, initialTheme, 'theme toggle must still switch themes in memory when storage is denied');
        await locked.close();
        console.log('PASS theme toggle degrades cleanly when browser storage throws SecurityError');
    } finally {
        await browser.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
