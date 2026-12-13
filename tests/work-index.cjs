// Run against the local or deployed website with PLOSCA_BASE_URL set.
const assert = require('node:assert/strict');
const {chromium, webkit, devices} = require('playwright');
const base = process.env.PLOSCA_BASE_URL;
assert.ok(base, 'Set PLOSCA_BASE_URL');

(async () => {
    for (const engine of [webkit, chromium]) {
        const browser = await engine.launch(engine === chromium ? {channel: 'chrome'} : {});
        try {
            for (const options of [{viewport: {width: 1440, height: 900}}, devices['iPhone 13']]) {
                const context = await browser.newContext({...options, reducedMotion: 'reduce'});
                await context.route('https://analytico.plosca.ru/**', route => route.abort());
                const page = await context.newPage();
                for (const [name, id] of [
                    ['Insurance broker portal', 'insurance-broker-platform'],
                    ['Air-cargo container sensor validation', 'battery-tests'],
                    ['Business intelligence platform', 'bi-platform'],
                ]) {
                    await page.goto(base + '/');
                    await page.getByRole('link', {name: new RegExp('^' + name)}).click();
                    const project = page.locator('#' + id);
                    await project.waitFor({state:'visible'});
                    assert.ok(await project.evaluate(el => {
                        const box = el.getBoundingClientRect();
                        const context = el.querySelector('.project-context');
                        return el.closest('details').open && box.bottom > 0 && box.top < innerHeight &&
                            context.getBoundingClientRect().height > 0 && context.innerText.includes('·');
                    }));
                }
                await page.goto(base + '/');
                // Verify both case-study and direct-tool/source sibling links on Projects
                assert.equal(await page.locator('.software-card a[href="/projects/typer"]').count(), 1);
                assert.equal(await page.locator('.software-card a[href="https://typer.plosca.ru"]').count(), 1);
                assert.equal(await page.locator('.software-card a[href="/projects/xvid"]').count(), 1);
                assert.equal(await page.locator('.software-card a[href="https://xvid.plosca.ru/"]').count(), 1);
                await page.getByRole('heading', {name:'Projects', exact:true}).getByRole('link').click();
                await page.waitForURL('**/projects', { waitUntil: 'load' });
                const projects = page.locator('main');
                await projects.waitFor({state:'visible'});
                const titleStyle = () => page.locator('main h1').evaluate(async heading => {
                    await document.fonts.ready;
                    const style = getComputedStyle(heading);
                    return [heading.getBoundingClientRect().left, style.fontFamily, style.fontSize, style.color];
                });
                const indexTitle = await titleStyle();
                assert.equal(indexTitle[0], await page.locator('.logo').evaluate(el => el.getBoundingClientRect().left), 'the gallery aligns with its navigation');
                assert.match(indexTitle[1], /Quando/, 'gallery titles use the presentation typeface');
                await projects.locator('a[href="/projects/cloudio"]').click();
                await page.waitForURL('**/projects/cloudio', { waitUntil: 'load' });
                const noteTitle = await titleStyle();
                assert.equal(noteTitle[3], indexTitle[3], 'gallery and project notes use the site title color');
                assert.equal(await page.getByRole('link', {name:'Source code on GitHub', exact:true}).getAttribute('href'), 'https://github.com/tzekid/cloudio');
                if (options.isMobile) {
                    await page.getByRole('button', {name:'Toggle navigation'}).click();
                }
                await page.getByRole('navigation', {name:'Primary'}).getByRole('link', {name:'About', exact:true}).click();
                await page.waitForURL('**/about', { waitUntil: 'load' });
                assert.deepEqual(await titleStyle(), noteTitle, 'the transition from a project note to About must preserve title type and alignment');
                for (const href of ['/projects/analytico', '/projects/typer', '/projects/xvid', '/projects/cloudio', '/projects/sparkdate', '/projects']) {
                    assert.ok(await page.locator(`#independent-work a[href="${href}"]`).count() >= 1, `About personal projects cards must link ${href}`);
                }
                assert.equal(await page.locator('#independent-work .about-project-card').count(), 5);
                await page.getByRole('button', {name:'Expand all'}).click();
                const periods = page.locator('.experience-timeline details');
                const row = page.locator('#hpc-crm-data');
                const marker = () => row.evaluate(el => {
                    const style = getComputedStyle(el, '::before');
                    const shift = style.transform === 'none' ? 0 : new DOMMatrix(style.transform).m41;
                    return {
                        center: parseFloat(style.left) + parseFloat(style.width) / 2 + shift,
                        height: parseFloat(style.height),
                        rowHeight: el.getBoundingClientRect().height,
                    };
                });
                const dot = await marker();
                await row.locator('h3').click({position: {x: 12, y: 8}});
                const line = await marker();
                assert.ok(Math.abs(line.center - dot.center) < 0.1, 'the selection stays centered on its dot');
                assert.ok(Math.abs(line.height - line.rowHeight) < 1, 'the dot becomes the full-height selection line');
                const permalink = page.getByRole('link', {name:'Link to SWIFT statement converter', exact:true});
                await permalink.click();
                await page.reload();
                const shared = page.locator('#swift-statement-converter');
                await shared.waitFor({state:'visible'});
                assert.ok((await shared.locator('.project-context').innerText()).includes('Northern Data AG'));
                await page.getByRole('button', {name:'Expand all'}).click();
                assert.equal(await page.locator('.experience-timeline details[open]').count(), await periods.count());
                await page.getByRole('button', {name:'Collapse all'}).click();
                assert.equal(await page.locator('.experience-timeline details[open]').count(), 0);
                assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
                await context.close();
                console.log('PASS', engine.name(), options.viewport.width, 'home to experience and project source');
            }
        } finally { await browser.close(); }
    }
})().catch(error => {console.error(error);process.exitCode=1});
