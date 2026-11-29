// PLOSCA_BASE_URL=https://plosca.ru node tests/experience.cjs
// PLOSCA_SITE_DIR can supply a candidate site before publication.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium, webkit } = require('playwright');
const baseURL = process.env.PLOSCA_BASE_URL;
assert.ok(baseURL, 'Set PLOSCA_BASE_URL to the site under test');

(async () => {
    const browser = await webkit.launch();
    try {
        const contextFor = async options => {
            const context = await browser.newContext(options);
            await context.route('https://analytico.plosca.ru/**', route => route.abort());
            if (process.env.PLOSCA_SITE_DIR) {
                for (const [url, file, type] of [['/about', 'about.html', 'text/html'], ['/style.css', 'style.css', 'text/css'], ['/experience.js', 'experience.js', 'text/javascript']]) {
                    await context.route(baseURL + url, async route => {
                        const body = fs.readFileSync(path.join(process.env.PLOSCA_SITE_DIR, file));
                        if (type === 'text/html') await route.fulfill({ response: await route.fetch(), body });
                        else await route.fulfill({ status: 200, contentType: type, body });
                    });
                }
            }
            return context;
        };
        for (const [width, colorScheme, reducedMotion] of [[375, 'light', 'no-preference'], [402, 'dark', 'no-preference'], [768, 'light', 'no-preference'], [1440, 'dark', 'no-preference'], [402, 'light', 'reduce']]) {
            const context = await contextFor({ viewport: { width, height: 746 }, colorScheme, reducedMotion, isMobile: width <= 700, hasTouch: width <= 700 });
            await context.addInitScript(() => {
                document.addEventListener('click', event => {
                    const summary = event.target.closest('.timeline-summary');
                    if (!summary || summary.parentElement.open) return;
                    const trace = { start: summary.getBoundingClientRect().top, frames: [], time: performance.now() };
                    window.experienceTrace = trace;
                    const sample = () => {
                        trace.frames.push({ top: summary.getBoundingClientRect().top, time: performance.now() });
                        if (performance.now() - trace.time < 800) requestAnimationFrame(sample);
                    };
                    requestAnimationFrame(sample);
                }, true);
            });
            const page = await context.newPage();
            const errors = [];
            page.on('pageerror', error => errors.push(error.message));
            await page.goto(baseURL + '/about');
            assert.equal(await page.locator('.timeline-item[open]').count(), 0, 'every period must start folded');
            const entries = page.locator('.timeline-item');
            const count = await entries.count();
            const settled = async index => {
                await page.waitForFunction(index => {
                    const period = document.querySelectorAll('.timeline-item')[index];
                    const summary = period.querySelector('summary');
                    const top = summary.getBoundingClientRect().top + scrollY;
                    const margin = parseFloat(getComputedStyle(summary).scrollMarginTop);
                    const maximum = document.scrollingElement.scrollHeight - innerHeight;
                    const expected = Math.min(Math.max(0, top - margin), maximum);
                    return period.open && Math.abs(scrollY - expected) <= 2;
                }, index, { timeout: 4000 });
                await page.waitForTimeout(100);
                assert.equal(await page.locator('.timeline-item[open]').count(), 1);
                const rect = await entries.nth(index).locator('summary').boundingBox();
                assert.ok(rect.y >= -2 && rect.y + rect.height <= 748, 'selected period header must remain fully visible');
            };
            for (const index of [...Array(count).keys(), 0]) {
                const summary = entries.nth(index).locator('summary');
                // Simulate reading the open content and choosing the next row below it.
                await summary.evaluate(element => scrollTo(0, element.getBoundingClientRect().top + scrollY - innerHeight + element.offsetHeight + 32));
                if (width <= 700) await summary.tap();
                else await summary.click();
                await settled(index);
                const trace = await page.evaluate(() => window.experienceTrace);
                assert.ok(trace.frames.length > 1, 'record the actual scroll frames');
                if (reducedMotion !== 'reduce') {
                    assert.ok(Math.abs(trace.frames[0].top - trace.start) < 120, 'switching periods must preserve the tapped header before scrolling');
                    // WebKit may scroll on the compositor while a busy test runner skips samples.
                    for (let i = 1; i < trace.frames.length; i++) {
                        const previous = trace.frames[i - 1];
                        const current = trace.frames[i];
                        const elapsedFrames = Math.max(1, (current.time - previous.time) / (1000 / 60));
                        assert.ok(Math.abs(current.top - previous.top) / elapsedFrames < 120,
                            'scrolling must not contain a large single-frame jump');
                    }
                }
            }
            // Quick keyboard changes must leave the latest period selected.
            await entries.nth(1).locator('summary').focus();
            await page.keyboard.press('Space');
            await entries.nth(2).locator('summary').focus();
            await page.keyboard.press('Space');
            await settled(2);
            assert.equal(await entries.nth(2).locator('summary').evaluate(element => element === document.activeElement), true);
            await entries.nth(2).locator('summary').click();
            assert.equal(await page.locator('.timeline-item[open]').count(), 0, 'the selected period can be folded again');
            await entries.first().locator('summary').click();
            await settled(0);
            await page.reload();
            assert.equal(await page.locator('.timeline-item[open]').count(), 0, 'reload starts folded');
            assert.deepEqual(errors, []);
            console.log(`PASS ${width}px ${colorScheme} ${reducedMotion}: folded defaults, sequential and rapid switching, stable scroll frames, keyboard, reload`);
            await context.close();
        }
        const noScript = await contextFor({ viewport: { width: 402, height: 746 }, javaScriptEnabled: false });
        const page = await noScript.newPage();
        await page.goto(baseURL + '/about');
        assert.equal(await page.locator('.timeline-item[open]').count(), 0);
        await page.locator('.timeline-summary').nth(0).click();
        await page.locator('.timeline-summary').nth(1).click();
        assert.equal(await page.locator('.timeline-item[open]').count(), 1, 'native disclosures still work without scripts');
        await noScript.close();
        console.log('PASS native accordion without JavaScript');

        // Print output must expand every period regardless of accordion state and restore on-screen selections.
        const printContext = await contextFor({ viewport: { width: 1280, height: 900 } });
        const printPage = await printContext.newPage();
        await printPage.goto(baseURL + '/about');
        await printPage.locator('.timeline-summary').nth(1).click();
        assert.deepEqual(await printPage.locator('.timeline-item').evaluateAll(els => els.map(e => e.open)), [false, true, false, false]);
        await printPage.emulateMedia({ media: 'print' });
        await printPage.waitForTimeout(50);
        assert.equal(await printPage.locator('.timeline-item[open]').count(), 4, 'print media must expand all experience periods');
        assert.equal(await printPage.locator('#insurance-broker-platform').isVisible(), true, 'broker work must be visible in print');
        assert.equal(await printPage.locator('#battery-tests').isVisible(), true, 'air-cargo production work must be visible in print');
        await printPage.emulateMedia({ media: 'screen' });
        await printPage.waitForTimeout(50);
        assert.deepEqual(await printPage.locator('.timeline-item').evaluateAll(els => els.map(e => e.open)), [false, true, false, false], 'exiting print must restore reader selection');
        assert.deepEqual(await printPage.locator('.timeline-item').evaluateAll(els => els.map(e => e.getAttribute('name'))), ['experience', 'experience', 'experience', 'experience']);
        await printContext.close();

        const chrome = await chromium.launch({ channel: 'chrome' });
        try {
            const pdfCtx = await chrome.newContext({ viewport: { width: 1440, height: 900 } });
            await pdfCtx.route('https://analytico.plosca.ru/**', route => route.abort());
            const pdfPage = await pdfCtx.newPage();
            await pdfPage.goto(baseURL + '/about', { waitUntil: 'networkidle' });
            assert.equal(await pdfPage.locator('.timeline-item[open]').count(), 0);
            const countPages = buf => (buf.toString('latin1').match(/\/Type\s*\/Page\b/g) || []).length;
            const foldedPdf = await pdfPage.pdf({ format: 'A4' });
            assert.equal(await pdfPage.locator('.timeline-item[open]').count(), 0, 'fresh folded state must be restored after PDF print');
            await pdfPage.locator('#experience-display').click();
            assert.equal(await pdfPage.locator('.timeline-item[open]').count(), 4);
            const expandedPdf = await pdfPage.pdf({ format: 'A4' });
            assert.equal(countPages(foldedPdf), countPages(expandedPdf), 'fresh print PDF must match expanded PDF page count');
            assert.ok(countPages(foldedPdf) >= 5, 'printed About must include expanded employment detail');
            await pdfCtx.close();
        } finally {
            await chrome.close();
        }
        console.log('PASS print expands all periods (emulated print + Chrome PDF) and preserves on-screen selections');
    } finally {
        await browser.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
