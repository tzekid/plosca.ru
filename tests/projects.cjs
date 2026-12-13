// PLOSCA_BASE_URL selects the preview or deployed site for these visitor journeys.
const assert = require('node:assert/strict');
const { chromium, webkit, devices } = require('playwright');

const base = process.env.PLOSCA_BASE_URL;
assert.ok(base, 'Set PLOSCA_BASE_URL');

const PROJECTS = [
    ['analytico', 'Analytico', 'github.com/tzekid/analytico (source code and setup)', 'https://github.com/tzekid/analytico'],
    ['tongue', 'Tongue', 'Listen to a Romanian lesson', '#irina'],
    ['origami', 'Origami', 'Open Origami', 'https://origami.plosca.ru/'],
    ['typer', 'typer', 'Try typer at typer.plosca.ru', 'https://typer.plosca.ru'],
    ['xvid', 'xvid', 'Open the web version', 'https://xvid.plosca.ru/'],
    ['cloudio', 'Cloudio', 'Source code on GitHub', 'https://github.com/tzekid/cloudio'],
    ['sparkdate', 'SparkDate', 'SparkDate website', 'https://sparkdate.love/'],
];

async function returnToTop(page, touch) {
    const link = page.getByRole('link', { name: 'Back to top', exact: true });
    assert.equal(await link.locator('[aria-hidden="true"]').innerText(), '<{ ⇡ }>');
    assert.equal(await link.getAttribute('href'), '#top');
    await link.scrollIntoViewIfNeeded();
    const box = await link.boundingBox();
    assert.ok(box.width >= 44 && box.height >= 44, 'the footer arrow needs a full tap target');
    if (touch) {
        await link.tap();
    } else {
        await link.focus();
        await page.keyboard.press('Enter');
    }
    await page.waitForFunction(() => location.hash === '#top' && window.scrollY < 2);
}

async function visitProjects(browser, options) {
    const context = await browser.newContext({ ...options, reducedMotion: 'reduce' });
    await context.route('https://analytico.plosca.ru/**', route => route.abort());
    try {
        const page = await context.newPage();
        await page.goto(base);
        const centered = await page.locator('.home-identity').evaluate(el => {
            const links = el.querySelectorAll('.home-contact a');
            const midpoint = (links[0].getBoundingClientRect().left +
                links[links.length - 1].getBoundingClientRect().right) / 2;
            const column = el.getBoundingClientRect();
            return getComputedStyle(el).textAlign === 'center' && Math.abs(midpoint - (column.left + column.width / 2)) < 2;
        });
        assert.ok(centered, 'the identity and its contact links must center within their own column');

        const isNarrow = options.viewport.width <= 760;

        // Open Projects directory and walk every project note + return via All projects.
        await page.goto(base + '/projects');
        await returnToTop(page, options.hasTouch);
        const listed = await page.locator('main .project-name').evaluateAll(links => links.map(a => a.pathname));
        assert.deepEqual(listed.sort(), PROJECTS.map(([slug]) => '/projects/' + slug).sort());
        await page.evaluate(() => document.fonts.ready);
        for (const card of await page.locator('.gallery-card:is(.tongue, .origami)').all()) {
            const image = card.locator('.card-art img');
            await image.evaluate(img => img.decode());
            const art = await image.boundingBox();
            const heading = await card.locator('h3').boundingBox();
            assert(art.height > 0 && art.y + art.height <= heading.y, 'art stays above the project title');
        }
        for (const [slug, title, linkName, expectedHref] of PROJECTS) {
            await page.locator(`main .project-name[href="/projects/${slug}"]`).click();
            await page.getByRole('heading', { name: title, exact: true, level: 1 }).waitFor();
            const primary = page.getByRole('link', { name: linkName, exact: true }).first();
            assert.equal(await primary.getAttribute('href'), expectedHref);
            // WebKit exposes the heading while render-blocking CSS is still
            // pending. Measure a painted layout, not the raw image dimensions.
            await page.waitForLoadState('load');
            await page.evaluate(() => document.fonts.ready);
            assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${slug} must not overflow horizontally`);

            if (slug === 'analytico' || slug === 'typer') {
                assert.equal(await page.locator('#measurement-notes, [href="#apple-measurements"]').count(), 0);
            }

            if (slug === 'typer') {
                const replay = page.locator('.run-player');
                const slider = replay.getByRole('slider');
                await slider.focus();
                for (let i = 0; i < 6; i++) await slider.press('ArrowRight');
                for (const [seconds, key, text, wrong] of [
                    ['1.03', 'i, incorrect', 'want h', 'i'],
                    ['1.54', 'Backspace', 'want h', ''],
                    ['1.80', 'o', 'want ho', ''],
                ]) {
                    await slider.press('ArrowRight');
                    assert.equal(await slider.getAttribute('aria-valuetext'), key + ', ' + seconds + ' seconds');
                    assert.equal(await replay.locator('.run-text span').first().textContent(), text);
                    assert.equal(await replay.locator('.run-text em').textContent(), wrong);
                }
                await slider.press('End');
                assert.equal(await replay.locator('.run-clock').innerText(), '5.88 s');
                assert.equal(await replay.locator('.run-text span').first().innerText(), 'want hold real be at they set it part man');
                // Follow the selected theme even when it differs from the browser's preference.
                await page.getByRole('button', { name: 'Switch to dark theme' }).click();
                await page.locator('.typing-hero .image-inspect').click();
                const dialog = page.getByRole('dialog');
                await dialog.waitFor();
                const fullImage = dialog.locator('img');
                const expected = isNarrow ? 'typer-phones-dark.webp' : 'typer-hero-dark.webp';
                assert.ok((await fullImage.getAttribute('src')).endsWith(expected));
                await fullImage.evaluate(img => img.decode());
                await dialog.getByRole('button', { name: 'Close' }).click();
                await page.getByRole('button', { name: 'Switch to light theme' }).click();
            }

            if (slug === 'cloudio') {
                // Focused crop opens the full original in the native lightbox dialog once deferred projects.js runs.
                await page.locator('dialog.project-viewer').waitFor({ state: 'attached' });
                const opener = page.locator('.image-inspect').first();
                await opener.focus();
                await page.keyboard.press('Enter');
                const dialog = page.getByRole('dialog');
                await dialog.waitFor({ state: 'visible' });
                assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).overflow), 'hidden', 'lightbox locks page scrolling');
                assert.ok((await dialog.locator('img').getAttribute('src')).endsWith('/projects/media/cloudio-routes-preview.webp'), 'Cloudio lightbox must open the full Routes original');
                if (!isNarrow) {
                    const box = await dialog.boundingBox();
                    await page.mouse.move(box.x + 20, box.y + 20);
                    await page.mouse.down();
                    await page.mouse.move(1, 1);
                    await page.mouse.up();
                    assert.ok(await dialog.isVisible(), 'dragging out of the lightbox must not close it');
                }
                await dialog.getByRole('button', { name: 'Actual size' }).click();
                assert.ok(await dialog.locator('img').evaluate(async img => {
                    await img.decode();
                    return img.naturalWidth > 0 && img.clientWidth === img.naturalWidth;
                }));
                await page.keyboard.press('Escape');
                await dialog.waitFor({ state: 'hidden' });
                assert.ok(await opener.evaluate(el => el === document.activeElement), 'closing lightbox must return focus to opener');
            }

            if (slug === 'analytico') {
                const source = page.locator('.atlas-hero').getByRole('link', { name: 'View on GitHub', exact: true });
                assert.equal(await source.getAttribute('href'), expectedHref);
                assert.ok(await source.evaluate(async link => {
                    await document.fonts.ready;
                    const box = link.getBoundingClientRect();
                    return box.top >= 0 && box.bottom <= innerHeight && box.height >= 44;
                }), 'the repository link is tappable in the first viewport');
                const table = page.getByRole('table', { name: 'Mac and iPhone executable sizes and demo RAM' });
                assert.ok(await table.getByRole('columnheader', { name: 'Demo RAM', exact: true }).isVisible());
                assert.equal(await table.getByRole('link').count(), 0);
                if (!isNarrow) {
                    const prose = await page.locator('#cross-platform + p').boundingBox();
                    const gallery = await page.locator('.native-gallery').boundingBox();
                    assert.equal(prose.width, 640);
                    assert.equal(gallery.width, 912);
                    assert.equal(prose.x + prose.width / 2, gallery.x + gallery.width / 2);
                }
                for (const [label, href] of [
                    ['Plausible', 'https://plausible.io/'],
                    ['order number', 'https://github.com/tzekid/analytico/blob/99b8f13755e175c95aab6011e8b4979cc30e4132/src/web/customers.zig#L29-L50'],
                    ['work on the whole group', 'https://github.com/tzekid/analytico/commit/3d129a0985b835d3803fe54ea1563e2a421e0deb'],
                    ['load test', 'https://github.com/tzekid/analytico/blob/99b8f13755e175c95aab6011e8b4979cc30e4132/tests/load.mjs#L52-L89'],
                    ['Zig', 'https://ziglang.org/'],
                    ['SQLite', 'https://www.sqlite.org/about.html'],
                    ['SwiftUI', 'https://developer.apple.com/documentation/swiftui'],
                    ['Sketch', 'https://www.sketch.com/'],
                    ['server-side rendering', 'https://developer.mozilla.org/en-US/docs/Glossary/SSR'],
                    ['AnalyticoKit', 'https://github.com/tzekid/analytico/tree/master/clients/apple/Packages/AnalyticoKit'],
                    ['passkeys', 'https://fidoalliance.org/passkeys/'],
                ]) {
                    const reference = page.locator('a.copy-accent').and(page.getByRole('link', { name: label, exact: true }));
                    assert.equal(await reference.getAttribute('href'), href);
                    const id = await reference.getAttribute('data-preview-note');
                    assert.equal(await reference.getAttribute('aria-describedby'), id + '-summary');
                    const note = page.locator('#' + id);
                    assert.equal(await note.getAttribute('role'), 'group');
                    assert.equal(await note.locator('.link-note__title a').getAttribute('href'), href);
                    if (!options.hasTouch) {
                        await reference.hover();
                        await note.waitFor({ state: 'visible' });
                        assert.ok(await note.locator(".link-note__meta").isVisible(), label + " names its source");
                        assert.ok((await note.locator(".link-note__body").innerText()).length > 30);
                        await page.keyboard.press('Escape');
                        await note.waitFor({ state: 'hidden' });
                    }
                }
                if (!options.hasTouch) {
                    const reference = page.getByRole('link', { name: 'Plausible', exact: true });
                    await page.getByRole('link', { name: 'View on GitHub', exact: true }).focus();
                    const previousKey = browser.browserType().name() === 'webkit' ? 'Shift+Alt+Tab' : 'Shift+Tab';
                    await page.keyboard.press(previousKey);
                    assert(await page.locator('a[data-preview-note="note-analytico-zig"]').evaluate(el => el === document.activeElement));
                    await page.keyboard.press(previousKey);
                    await page.waitForFunction(el => document.activeElement === el, await reference.elementHandle());
                    const note = page.locator('#note-analytico-plausible');
                    await note.waitFor({ state: 'visible' });
                    await page.keyboard.press(browser.browserType().name() === 'webkit' ? 'Alt+Tab' : 'Tab');
                    const title = note.locator('.link-note__title a');
                    assert.ok(await title.evaluate(el => el === document.activeElement));
                    await page.keyboard.press('Escape');
                    await note.waitFor({ state: 'hidden' });
                    assert.ok(await reference.evaluate(el => el === document.activeElement));
                }
                const passkey = page.locator('.security-grid a.copy-accent');
                assert.ok(await passkey.evaluate(el => {
                    const style = getComputedStyle(el);
                    return style.padding === '0px' && style.backgroundImage === 'none' &&
                        style.backgroundColor === 'rgba(0, 0, 0, 0)';
                }), 'the inline passkeys link must not have the screenshot padding or background');
                assert.ok(await page.locator('.benchmark + p.fine').isVisible(), 'the benchmark caption follows the numbers directly');
                for (const [mode, file] of [['Lite', 'lite'], ['Session', 'funnel'], ['Full', 'heatmap']]) {
                    await page.locator('.mode-list').getByRole('link', { name: new RegExp('^' + mode) }).click();
                    const report = page.getByRole('dialog');
                    await report.waitFor();
                    const capture = report.locator('img');
                    assert.ok((await capture.getAttribute('src')).endsWith('analytico-' + file + '.webp'));
                    await capture.evaluate(img => img.decode());
                    await report.getByRole('button', { name: 'Close' }).click();
                }
                const allProjects = page.locator('.project-footer').getByRole('link', { name: 'All projects', exact: true });
                const footer = await allProjects.evaluate(link => {
                    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
                    const rect = link.getBoundingClientRect();
                    return { clearance: innerHeight - rect.bottom, targetHeight: rect.height };
                });
                assert.ok(footer.clearance >= 48, 'the final project link needs visible space beneath it at scroll end');
                assert.ok(footer.targetHeight >= 44, 'keep the whole footer link tappable');
            }

            await returnToTop(page, options.hasTouch);
            await Promise.all([
                page.waitForURL('**/projects'),
                page.locator('main .project-footer a[href="/projects"]').click(),
            ]);
        }
    } finally {
        await context.close();
    }
}

async function visitSlowReport(browser) {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, colorScheme: 'dark' });
    await page.route('https://analytico.plosca.ru/**', route => route.abort());
    try {
        await page.goto(base + '/projects/analytico');
        const hero = page.locator('.atlas-hero .image-inspect');
        assert.ok((await hero.locator('img').evaluate(i => i.currentSrc)).endsWith('analytico-overview-768.webp'));
        await hero.click();
        const heroDialog = page.getByRole('dialog');
        assert.ok((await heroDialog.getByRole('link', { name: 'Open original' }).getAttribute('href')).endsWith('/analytico-overview.webp'));
        assert.equal(await heroDialog.locator('img').evaluate(async i => { await i.decode(); return i.naturalWidth; }), 1280);
        await heroDialog.getByRole('button', { name: 'Close' }).click();
        const full = page.locator('.mode-list a').last();
        const lite = page.locator('.mode-list a').first();
        const dialog = page.getByRole('dialog');
        const original = dialog.getByRole('link', { name: 'Open original' });
        const scale = dialog.getByRole('button', { name: 'Actual size' });
        const reportUrl = await full.getAttribute('href');
        // A slow success must keep the controls under the visitor’s pointer.
        const session = page.locator('.mode-list a').nth(1);
        const firstRequest = new Promise(resolve => page.route('**/analytico-funnel.webp', resolve, { times: 1 }));
        await session.click();
        const first = await firstRequest;
        const close = dialog.getByRole('button', { name: 'Close' });
        const pendingBox = await close.boundingBox();
        await first.continue();
        await dialog.locator('img').evaluate(i => i.decode());
        await page.waitForFunction(() => !document.querySelector('.image-scale').disabled);
        assert.ok(Math.abs((await close.boundingBox()).y - pendingBox.y) <= 1, 'Close moves at most one CSS pixel');
        await close.click();

        const requested = new Promise(resolve => page.route('**' + reportUrl, resolve, { times: 1 }));
        await full.focus();
        await page.keyboard.press('Enter');
        const pending = await requested;
        assert.equal(await dialog.getByRole('status').innerText(), 'Loading image…');
        assert.equal(await scale.isDisabled(), true);
        assert.equal(await original.evaluate(a => a.href), new URL(reportUrl, base).href);
        await page.keyboard.press('Escape');
        await dialog.waitFor({ state: 'hidden' });
        assert.ok(await full.evaluate(a => document.activeElement === a));

        // The slow Full request completes after a different report has opened.
        await lite.click();
        await pending.abort();
        await dialog.locator('img').evaluate(i => i.decode());
        await page.waitForFunction(() => !document.querySelector('.image-scale').disabled);
        assert.equal(await dialog.locator('[role="status"]').textContent(), '');
        await scale.click();
        assert.ok(await dialog.locator('img').evaluate(i => i.clientWidth === i.naturalWidth));
        await page.keyboard.press('Escape');
        await dialog.waitFor({ state: 'hidden' });
        assert.ok(await lite.evaluate(a => document.activeElement === a));

        await page.route('**' + reportUrl, route => route.fulfill({ status: 503, body: '' }), { times: 1 });
        await full.click();
        await dialog.getByText('The image could not be loaded.', { exact: true }).waitFor();
        assert.equal(await scale.isDisabled(), true);
        await original.focus();
        await page.keyboard.press('Enter');
        await page.waitForURL(new URL(reportUrl, base).href);
        assert.equal(await page.locator('img').evaluate(async i => {
            await i.decode();
            return i.naturalWidth;
        }), 1280);
    } finally {
        await page.context().close();
    }
}

(async () => {
    for (const engine of [webkit, chromium]) {
        const browser = await engine.launch(engine === chromium ? { channel: 'chrome' } : {});
        try {
            for (const options of [{ viewport: { width: 1440, height: 900 } }, devices['iPhone 13']]) {
                await visitProjects(browser, options);
                console.log('PASS', engine.name(), options.viewport.width, 'gallery, project links, report captures, theme and keystroke replay');
            }

            await visitSlowReport(browser);
            console.log('PASS', engine.name(), 'slow report, reopen, failed response and original-image recovery');

            // Without JavaScript, published #product-tour anchor works and image links open directly.
            const context = await browser.newContext({ javaScriptEnabled: false });
            const page = await context.newPage();
            await page.goto(base + '/projects/analytico');
            await returnToTop(page, false);
            await page.goto(base + '/projects/analytico#product-tour');
            await page.locator('#product-tour a.image-inspect').click();
            assert.ok(page.url().endsWith('/projects/media/analytico-overview.webp'));
            await context.close();

            // A short viewport gets the summary instead of a clipped or scrollable preview.
            const short = await browser.newContext({ viewport: { width: 390, height: 400 }, reducedMotion: 'reduce' });
            await short.route('https://analytico.plosca.ru/**', route => route.abort());
            const shortPage = await short.newPage();
            await shortPage.goto(base + '/projects/analytico');
            const order = shortPage.getByRole('link', { name: 'order number', exact: true });
            await order.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
            await order.hover();
            const note = shortPage.locator('#note-analytico-order');
            await note.waitFor({ state: 'visible' });
            assert.equal(await note.getAttribute('data-compact'), 'true');
            const detail = note.locator('.link-note__detail');
            assert.equal(await detail.isVisible(), false);
            await shortPage.setViewportSize({ width: 390, height: 720 });
            await detail.waitFor({ state: 'visible' });
            await short.close();

            // 320px viewport at 200% text size must not overflow horizontally on directory, About, library notes, or inside an open lightbox.
            const zoomed = await browser.newContext({ viewport: { width: 320, height: 568 }, reducedMotion: 'reduce' });
            await zoomed.route('https://analytico.plosca.ru/**', route => route.abort());
            const zoomedPage = await zoomed.newPage();
            for (const pathname of ['/projects', '/about', '/projects/analytico', '/projects/tongue', '/projects/origami', '/projects/typer', '/projects/xvid', '/projects/turso-zig', '/projects/web-zig', '/projects/cloudio']) {
                await zoomedPage.goto(base + pathname, { waitUntil: 'networkidle' });
                await zoomedPage.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
                const overflow = await zoomedPage.evaluate(() => document.documentElement.scrollWidth - innerWidth);
                assert.equal(overflow, 0, `${engine.name()} ${pathname} must not overflow at 320px/200% text`);
            }
            await zoomedPage.locator('.image-inspect').first().click();
            const zoomedDialog = zoomedPage.getByRole('dialog');
            await zoomedDialog.waitFor({ state: 'visible' });
            const dialogFit = await zoomedDialog.evaluate(dialog => {
                const box = dialog.getBoundingClientRect();
                const buttons = [...dialog.querySelectorAll('header button')].map(btn => ({
                    right: btn.getBoundingClientRect().right,
                    borderWidth: parseFloat(getComputedStyle(btn).borderTopWidth),
                }));
                return {
                    dialogOverflow: dialog.scrollWidth - dialog.clientWidth,
                    dialogRight: box.right,
                    originalRight: dialog.querySelector('.image-original').getBoundingClientRect().right,
                    dialogBorder: parseFloat(getComputedStyle(dialog).borderTopWidth),
                    buttons,
                };
            });
            assert.ok(dialogFit.originalRight <= dialogFit.dialogRight + 0.5);
            assert.equal(dialogFit.dialogOverflow, 0, `${engine.name()} open lightbox must not overflow horizontally at 320px/200% text`);
            assert.ok(dialogFit.dialogBorder >= 1, `${engine.name()} open lightbox must keep its visible border`);
            assert.ok(
                dialogFit.buttons.length === 2 && dialogFit.buttons.every(b => b.right <= dialogFit.dialogRight + 0.5 && b.borderWidth >= 1),
                `${engine.name()} lightbox buttons must fit inside dialog with visible borders: ${JSON.stringify(dialogFit)}`,
            );
            await zoomed.close();
            console.log('PASS', engine.name(), '320px at 200% text size (/projects, /about, library notes, and open Cloudio lightbox)');
        } finally {
            await browser.close();
        }
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
