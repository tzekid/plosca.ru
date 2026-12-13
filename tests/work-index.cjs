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
                    ['Battery checks for air cargo', 'battery-tests'],
                    ['Data platform at Northern Data', 'company-data-api'],
                ]) {
                    await page.goto(base + '/');
                    await page.getByRole('link', {name: new RegExp('^' + name)}).click();
                    const project = page.locator('#' + id);
                    await project.waitFor({state:'visible'});
                    assert.ok(await project.evaluate(el => {
                        const box = el.getBoundingClientRect();
                        const context = el.querySelector('.project-context');
                        return el.closest('details').open && box.top >= 12 && box.top < innerHeight &&
                            context.getBoundingClientRect().height > 0 && context.innerText.includes('·');
                    }));
                }
                await page.goto(base + '/');
                const contact = page.locator('.home-contact');
                assert.equal((await page.locator('h1').textContent()).trim(), 'Mircea Ilie Ploscaru');
                assert.ok(await contact.locator('a').evaluateAll(links => {
                    const rects = links.map(el => el.getBoundingClientRect());
                    return rects.length === 3 && rects.every(r => r.height >= 24) &&
                        Math.abs(rects[1].top - rects[2].top) < 1;
                }), 'Keep the résumé and GitHub together, with room to select each link');
                assert.equal(await contact.locator('a[href^="mailto:"]').innerText(), 'mircea@plosca.ru');
                assert.equal(await contact.locator('a[href="/resume.pdf"]').count(), 1);
                for (const [slug, dest] of [
                    ['typer', 'https://typer.plosca.ru'],
                    ['tongue', 'https://tongue.plosca.ru/'],
                ]) {
                    const card = page.locator(`.software-card:has(a[href="/projects/${slug}"])`);
                    assert.equal(await card.locator('.software-dest').getAttribute('href'), dest);
                }
                assert.equal(await page.locator('.home-interest').innerText(), 'Interested in psychology and tech.');
                // Project titles lead to the articles. The summaries are plain text.
                for (const slug of ['analytico', 'typer', 'tongue', 'sparkdate']) {
                    const path = `/projects/${slug}`;
                    await page.locator(`.software-title[href="${path}"]`).click();
                    await page.waitForURL(base + path);
                    assert.equal((await page.locator('main h1').innerText()).trim().toLowerCase(), slug);
                    await page.goto(base + '/');
                }
                // Previously shared fragment links should still land in view.
                for (const [slug, section] of [['analytico', 'orders'], ['typer', 'latency'], ['sparkdate', 'rounds']]) {
                    await page.goto(`${base}/projects/${slug}#${section}`);
                    await page.locator(`#${section} h2`).waitFor({state: 'visible'});
                    await page.waitForFunction(id => {
                        const y = document.getElementById(id).getBoundingClientRect().top;
                        return y >= -1 && y < innerHeight;
                    }, section);
                }
                await page.goto(base + '/');
                const writing = page.getByRole('region', {name: 'Writing', exact: true});
                const article = writing.getByRole('link');
                assert.equal(await article.count(), 1);
                assert.equal(await article.innerText(), 'Hello World');
                assert.equal(await article.getAttribute('href'), '/hello_world');
                assert.equal(await writing.locator('time').getAttribute('datetime'), '2019-01-01');
                await article.click();
                await page.waitForURL('**/hello_world');
                await page.goto(base + '/');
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
                for (const href of ['/projects/analytico', '/projects/typer', '/projects/xvid', '/projects/tongue', '/projects/sparkdate', '/projects']) {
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
