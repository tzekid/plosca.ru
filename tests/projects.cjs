// PLOSCA_BASE_URL selects the preview or deployed site for these visitor journeys.
const assert = require('node:assert/strict');
const { chromium, webkit, devices } = require('playwright');

const base = process.env.PLOSCA_BASE_URL;
assert.ok(base, 'Set PLOSCA_BASE_URL');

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
        await page.getByRole('link', { name: 'Analytico', exact: true }).click();
        await page.getByRole('link', { name: 'Explore the reports' }).click();
        const tour = page.locator('#product-tour');
        await tour.getByRole('tab', { name: 'Funnel', exact: true }).click();
        await page.keyboard.press('ArrowRight');
        const replay = tour.getByRole('tabpanel', { name: 'Masked replay' });
        await replay.waitFor();
        assert.equal(await tour.getByRole('tabpanel').count(), 1);
        const fullSize = replay.getByRole('link', { name: 'Full size', exact: true });
        await fullSize.click();
        const dialog = page.getByRole('dialog');
        await dialog.getByRole('button', { name: 'Actual size' }).click();
        assert.ok(await dialog.locator('img').evaluate(async img => {
            await img.decode();
            return img.naturalWidth > 0 && img.clientWidth === img.naturalWidth;
        }));
        await page.keyboard.press('Escape');
        await dialog.waitFor({ state: 'hidden' });
        assert.ok(await fullSize.evaluate(el => el === document.activeElement));
        await page.reload();
        await replay.waitFor();
        await page.goto(base + '/projects/analytico#phone');
        const phoneTab = tour.getByRole('tab', { name: 'Phone', exact: true });
        assert.ok(await phoneTab.evaluate(async tab => {
            await document.fonts.ready;
            const rail = tab.parentElement.getBoundingClientRect();
            const bounds = tab.getBoundingClientRect();
            return bounds.left >= rail.left - 1 && bounds.right <= rail.right + 1;
        }), 'a shared report must reveal its selected tab');
        await page.locator('#phone').getByRole('link', { name: 'Full size' }).click();
        await page.mouse.click(1, 1);
        await dialog.waitFor({ state: 'hidden' });
        await page.locator('#privacy-modes').getByRole('tab', { name: 'Full', exact: true }).click();
        assert.match(await page.locator('#mode-full').innerText(), /localStorage/);
        const architecture = page.getByRole('group', { name: 'Trace an event' });
        await architecture.getByRole('radio', { name: 'Confirmed order' }).check();
        await architecture.getByRole('link', { name: 'Open the revenue report' }).click();
        await tour.getByRole('tabpanel', { name: 'Revenue' }).waitFor();

        const nextProject = page.locator('.project-pager').getByRole('link', { name: /Next project/ });
        await page.keyboard.press('End');
        await nextProject.focus();
        const footer = await nextProject.evaluate(link => {
            window.scrollTo({top: document.documentElement.scrollHeight, behavior: 'instant'});
            const rect = link.getBoundingClientRect();
            return { clearance: innerHeight - rect.bottom, targetHeight: rect.height };
        });
        assert.ok(footer.clearance >= 48, 'the final project link needs visible space beneath it at scroll end');
        assert.ok(footer.targetHeight >= 44, 'keep the whole footer link tappable');
        await page.keyboard.press('Enter');
        await page.getByRole('heading', { name: 'Cloudio', exact: true, level: 1 }).waitFor();

        for (const [slug, stage, tab] of [
            ['cloudio', 'route-change', 'Apply and verify'],
            ['sparkdate', 'guest-experience', 'How it works'],
            ['turso-zig', 'code-examples', 'Owned values'],
            ['web-zig', 'primitives', 'Caching'],
        ]) {
            await page.locator('main .project-pager a[href="/projects"]').click();
            await page.locator('main .tile-link[href="/projects/' + slug + '"]').click();
            const explorer = page.locator('#' + stage);
            await explorer.getByRole('tab', { name: tab, exact: true }).click();
            const active = explorer.getByRole('tabpanel');
            assert.equal(await active.count(), 1);
            assert.equal(await active.getAttribute('id'), new URL(page.url()).hash.slice(1));
            assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        }
    } finally {
        await context.close();
    }
}

(async () => {
    for (const engine of [webkit, chromium]) {
        const browser = await engine.launch(engine === chromium ? { channel: 'chrome' } : {});
        try {
            for (const options of [{ viewport: { width: 1440, height: 900 } }, devices['iPhone 13']]) {
                await visitProjects(browser, options);
                console.log('PASS', engine.name(), options.viewport.width, 'project discovery and inspection');
            }
            const context = await browser.newContext({ javaScriptEnabled: false });
            const page = await context.newPage();
            await page.goto(base + '/projects/analytico#architecture');
            const architecture = page.getByRole('group', { name: 'Trace an event' });
            await architecture.getByRole('radio', { name: 'Masked replay' }).check();
            assert.ok(await architecture.getByRole('link', { name: 'Open the masked replay' }).isVisible());
            await page.goto(base + '/projects/analytico#heatmap');
            const link = page.locator('#heatmap').getByRole('link', { name: 'Full size' });
            await link.click();
            assert.ok(page.url().endsWith('/projects/media/analytico-heatmap.webp'));
            await context.close();
        } finally {
            await browser.close();
        }
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
