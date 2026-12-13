// Follow each interactive example as a reader, including the native controls without JavaScript.
const { chromium, webkit, devices } = require("playwright");
const assert = require("node:assert/strict");
const base = process.env.PLOSCA_BASE_URL;
assert(base, "Set PLOSCA_BASE_URL");

async function visit(browser, options, js) {
    const context = await browser.newContext({ ...options, javaScriptEnabled: js });
    await context.route("https://analytico.plosca.ru/**", route => route.abort());
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    page.on("response", r => { if (r.status() >= 400) errors.push(r.status() + " " + r.url()); });
    const hit = el => options.hasTouch ? el.tap() : el.click();
    async function choose(name, value) {
        const input = page.locator(`input[name="${name}"][value="${value}"]`);
        if (!await input.isChecked()) await hit(input);
        assert(await input.isChecked());
    }
    const fit = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
    const open = async slug => {
        await page.goto(base + "/projects/" + slug);
        if (js) await page.evaluate(() => document.fonts.ready);
        assert(await fit(), slug + " fits screen");
        assert.equal(await page.locator("main h1").count(), 1);
    };
    async function inspectNotes() {
        if (!js) return;
        const refs = page.locator("a[data-preview-note]");
        assert(await refs.count() >= 2);
        for (const ref of await refs.all()) {
            const id = await ref.getAttribute("data-preview-note");
            await ref.evaluate(el => el.scrollIntoView({block:"center", behavior:"instant"}));
            const note = options.hasTouch ? page.locator(".note-sheet") : page.locator("#" + id);
            if (options.hasTouch) {
                const toggle = page.locator(`[data-preview-note="${id}"] + .note-toggle`);
                await toggle.tap();
            } else await ref.hover();
            await note.waitFor({state:"visible"});
            await note.locator(".link-note__title a").waitFor();
            assert.equal(await note.locator(".link-note__title a").getAttribute("href"), await ref.getAttribute("href"));
            assert(await note.evaluate(el => {
                const b = el.getBoundingClientRect();
                return b.top >= -1 && b.bottom <= innerHeight+1 && b.left >= -1 && b.right <= innerWidth+1;
            }), id + " stays on screen");
            if (options.hasTouch) await note.getByRole("button", {name:"Close preview"}).tap();
            else {
                await note.locator(".link-note__title a").hover();
                await page.keyboard.press("Escape");
            }
            await note.waitFor({state:"hidden"});
        }
    }

    try {
        await open("tongue");
        await hit(page.locator('.project-actions a[href="#irina"]'));
        const scene = page.locator(".intercom");
        const lessonAudio = scene.locator("audio");
        if (js) await lessonAudio.evaluate(audio => { audio.muted = true; });
        for (const [choice, clips, reply] of [
            ["you", ["irina", "alex", "downstairs"], "Alex! Ești deja jos?"],
            ["five", ["irina", "five", "three"], "Eu stau la trei. Ce scrie pe bilet?"],
        ]) {
            await choose("visitor", choice);
            assert.deepEqual(await scene.locator(".line-audio:visible").evaluateAll(els => els.map(a => a.pathname)),
                clips.map(name => "/projects/media/tongue-" + name + ".mp3"));
            assert.equal(await scene.locator("strong:visible").last().innerText(), reply);
            if (!js) continue;
            assert(await lessonAudio.evaluate(audio => audio.paused));
            const spoken = scene.locator(".line-audio:visible");
            for (const [i, name] of clips.entries()) {
                if (options.hasTouch) await hit(spoken.nth(i));
                else await spoken.nth(i).press(i === 1 ? "Space" : "Enter");
                await page.waitForFunction(file => {
                    const audio = document.querySelector(".intercom audio");
                    return audio.currentSrc.endsWith(file) && audio.currentTime > 0 && !audio.paused;
                }, "tongue-" + name + ".mp3");
                assert.equal(await scene.locator('[aria-pressed="true"]').count(), 1);
            }
        }
        if (js) {
            await hit(scene.locator('[aria-pressed="true"]'));
            assert(await lessonAudio.evaluate(audio => audio.paused));
        }
        await hit(scene.getByRole("checkbox"));
        assert.equal(await scene.locator('[lang="tr"]:visible').last().innerText(), "Ben üç numarada oturuyorum. Kâğıtta ne yazıyor?");
        assert.equal(await scene.locator('[lang="en"]:visible').count(), 0);
        await hit(scene.getByRole("checkbox"));
        if (await page.locator(".screen-choice").isVisible()) {
            await choose("cafe", "3");
            assert((await page.locator(".cafe-studies .image-inspect:visible").boundingBox()).width > 235);
        }
        if (js) {
            await hit(page.locator(".cafe-studies .image-inspect").last());
            assert((await page.locator(".viewer-scroll img").getAttribute("src")).endsWith("tongue-cassette.webp"));
            await hit(page.locator(".image-close"));
        }
        const discussion = page.locator('.model-note');
        assert(!await discussion.locator('a[data-preview-note]').isVisible());
        await hit(discussion.locator('summary'));
        assert(await discussion.locator('a[data-preview-note]').isVisible());
        await inspectNotes();

        await open("origami");
        assert.equal(await page.locator(".paper-models a").count(), 4);
        const foldSlider = page.locator(".fold-control input");
        assert.equal(await foldSlider.isVisible(), js);
        const tips = () => page.locator(".front-tip").evaluateAll(dots =>
            dots.map(dot => [dot.cx.baseVal.value, dot.cy.baseVal.value].map(n => Math.round(n))));
        assert.deepEqual(await tips(), [[196, 73], [238, 85]]);
        if (await page.locator(".screen-choice").isVisible()) {
            await choose("paper", "2");
            assert((await page.locator(".paper-screens .image-inspect:visible").boundingBox()).width > 235);
        }
        if (js) {
            await foldSlider.press("Home");
            assert.deepEqual(await tips(), [[168, 22], [168, 22]]);
            await foldSlider.press("End");
            assert.deepEqual(await tips(), [[168, 168], [168, 168]]);
            assert.equal(await page.locator('.front-flap[fill="#e3eddb"]').count(), 2);
            assert.equal(await foldSlider.getAttribute("aria-valuetext"), "180 degrees down");
            await hit(page.locator(".paper-screens .image-inspect").nth(1));
            assert((await page.locator(".viewer-scroll img").getAttribute("src")).endsWith("origami-guide.webp"));
            await hit(page.locator(".image-close"));
        }
        await inspectNotes();

        await open("xvid");
        for (const [platform, source, headline, server] of [
            ["phone", "x", "X → iPhone.", "Unused"],
            ["web", "x", "X → browser.", "Finds the link"],
            ["web", "ig", "Instagram → my server → browser.", "Handles the file"],
            ["phone", "ig", "Instagram → iPhone.", "Unused"]
        ]) {
            await choose("client", platform);
            await choose("provider", source);
            assert.equal(await page.locator(".transfer .route-result p:visible strong").innerText(), headline);
            assert.equal(await page.locator(".relay small:visible").innerText(), server);
        }
        if (js) {
            for (const name of ["saved", "share"]) {
                const screen = page.locator(".capture-" + name);
                await screen.locator("img").evaluate(img => img.scrollIntoView({block: "center", behavior: "instant"}));
                assert(await screen.evaluate(frame => {
                    const image = frame.querySelector("img");
                    return frame.scrollTop === 0 && Math.abs(image.clientHeight - frame.clientHeight) <= 1;
                }), name + " crop stays fixed when the image is brought into view");
                await hit(screen);
                const image = page.locator(".viewer-scroll img");
                await image.evaluate(el => el.decode());
                assert((await image.getAttribute("src")).endsWith("xvid-" + name + (options.colorScheme === "dark" ? "-dark" : "") + ".webp"));
                await hit(page.locator(".image-close"));
            }
            await hit(page.locator(".web-form .image-inspect"));
            const form = page.locator(".viewer-scroll img");
            await form.evaluate(el => el.decode());
            assert((await form.getAttribute("src")).endsWith("xvid-web-" + options.colorScheme + ".webp"));
            await hit(page.locator(".image-close"));
            await inspectNotes();
        }
        await open("analytico");
        const sales = page.locator(".shop-stages li").last();
        assert.match(await sales.innerText(), /0\.8%/);
        await choose("denominator", "step");
        assert.match(await sales.innerText(), /31\.1%/);
        assert.equal(await sales.locator("strong").innerText(), "41");
        await choose("denominator", "start");
        assert.match(await page.locator(".order-slip dl").innerText(), /€79\.80\s*€39\.90/);
        if (js) {
            await hit(page.locator(".masked-run .image-inspect"));
            const masked = page.locator(".viewer-scroll img");
            await masked.evaluate(el => el.decode());
            assert((await masked.getAttribute("src")).endsWith("analytico-replay.webp"));
            await hit(page.locator(".image-close"));
            await inspectNotes();
        }

        await open("typer");
        const both = options.viewport.width > 800;
        assert.equal(await page.locator(".latency .switch").isVisible(), !both);
        for (const [setting, own, other] of [["normal", "10.7", "15.3"], ["slow", "10.3", "27.6"]]) {
            if (!both) await choose("cpu", setting);
            const values = await page.locator(".latency-data." + setting + ":visible .latency-row strong").allInnerTexts();
            assert.deepEqual(values, [own + " ms", other + " ms"]);
        }
        const player = page.locator(".run-player");
        const result = page.locator(".test-record .image-inspect");
        assert(await result.isVisible());
        const download = page.locator("a[data-record]");
        assert(await download.isVisible());
        if (js) {
            await hit(player.getByRole("button", {name: "Play", exact:true}));
            const slider = player.getByRole("slider");
            await page.waitForFunction(el => el.valueAsNumber > 2, await slider.elementHandle());
            await hit(player.getByRole("button", {name:"Pause"}));
            const position = await slider.inputValue();
            await page.waitForTimeout(330);
            assert.equal(await slider.inputValue(), position);
            await hit(player.getByRole("button", {name:"Play", exact:true}));
            await player.getByRole("button", {name:"Replay"}).waitFor();
            assert.equal(await slider.inputValue(), "43");
            assert.equal(await player.locator(".run-text span").last().innerText(), "");
            await hit(result);
            const screenshot = page.locator(".viewer-scroll img");
            await screenshot.evaluate(el => el.decode());
            assert((await screenshot.getAttribute("src")).endsWith("typer-run-" + options.colorScheme + ".webp"));
            await hit(page.locator(".image-close"));
            await inspectNotes();
        } else {
            assert(!await player.isVisible());
        }
        // Exercise the real controls without changing the computer’s clipboard.
        if (js) await page.addInitScript(() => {
            Object.defineProperty(navigator, "clipboard", {value: {
                writeText: async text => { window.savedCode = text; }
            }});
        });
        async function copySnippet(container) {
            const button = container.locator(".code-copy");
            if (!js) return assert(!await button.isVisible());
            await hit(button);
            await page.waitForFunction(el => el.innerText === "Copied", await button.elementHandle());
            assert.equal(await page.evaluate(() => window.savedCode), await container.locator("pre code:visible").textContent());
        }
        // Preserve existing bookmarks for the two unlisted write-ups.
        await open("turso-zig");
        assert.equal(await page.locator('meta[name="robots"]').getAttribute("content"), "noindex");
        for (const [step, current] of [["first", "Ada"], ["second", "Grace"], ["end", "None"]]) {
            await choose("row", step);
            assert.deepEqual(await page.locator(".query-output dd").allInnerTexts(), [current, step === "first" ? "Ada" : "Expired", "Ada"]);
        }
        await hit(page.locator(".sample-source summary"));
        assert.match(await page.locator(".sample-source pre").innerText(), /first\.toOwned/);
        await copySnippet(page.locator(".sample-source"));
        assert(await fit());
        await hit(page.locator(".sample-source summary"));
        await inspectNotes();

        await open("web-zig");
        assert.equal(await page.locator('meta[name="robots"]').getAttribute("content"), "noindex");
        await hit(page.locator(".response-view summary"));
        for (const [step, bytes] of [["direct", 279], ["inside", 41], ["direct", 279]]) {
            await choose("response", step);
            const html = await page.locator(".response-view pre code:visible").textContent();
            assert.equal(Buffer.byteLength(html), bytes);
            assert(html.includes("<main><h1>Dinner &amp; drinks</h1></main>"));
            assert.equal(html.includes("<nav>"), step === "direct");
            assert(await fit());
        }
        await copySnippet(page.locator(".response-view"));
        const input = page.getByLabel("Event title", {exact: true});
        if (js) {
            // Ordered pairs from the actual web.zig renderer, including multibyte text.
            for (const [title, escaped] of [
                ["Jazz at O'Brien’s", "Jazz at O&#39;Brien’s"],
                ["Table <3", "Table &lt;3"],
                ["Afterwork in Köln", "Afterwork in Köln"],
                ['The "Late" Show', "The &quot;Late&quot; Show"],
                ["Anna & Ben", "Anna &amp; Ben"],
                ["Δεύτερη μέρα", "Δεύτερη μέρα"],
                ["Comics > cartoons", "Comics &gt; cartoons"],
            ]) {
                await input.fill(title);
                assert.equal(await page.locator(".title-result [data-title]").textContent(), title);
                assert.equal(await page.locator(".title-result code").textContent(), "<h1>" + escaped + "</h1>");
                for (const step of ["direct", "inside"]) {
                    await choose("response", step);
                    const body = await page.locator(".response-view pre code:visible").textContent();
                    assert(body.includes("<h1>" + escaped + "</h1>"));
                    assert.equal(await page.locator(".response-view [data-size]:visible").innerText(), String(Buffer.byteLength(body)));
                }
            }
            await copySnippet(page.locator(".response-view"));
            await input.fill("a".repeat(60));
            assert(await fit());
            await hit(page.getByRole("button", {name: "Reset", exact: true}));
            assert.equal(await input.inputValue(), "Dinner & drinks");
        } else {
            assert(!await input.isVisible());
            assert.equal(await page.locator(".title-result code").textContent(), "<h1>Dinner &amp; drinks</h1>");
        }
        await hit(page.locator(".response-view summary"));
        await hit(page.locator(".chapter > .sample-source summary"));
        assert.match(await page.locator(".chapter > .sample-source pre").innerText(), /html\.text\(w, title\)/);
        assert(await fit());
        await inspectNotes();

        await open("sparkdate");
        assert.equal(await page.locator('a[href="/projects/turso-zig"], a[href="/projects/web-zig"]').count(), 0);
        assert.equal(await page.locator(".spark-intro [lang=de]").getAttribute("href"), "https://sparkdate.love/de/");
        const pairs = new Set();
        for (const [round, table] of [["one", 1], ["two", 3], ["three", 2]]) {
            await choose("round", round);
            const rows = page.locator(".seating li:visible");
            assert.equal(await rows.count(), 3);
            assert.equal(await rows.nth(table - 1).locator("strong").innerText(), "Ben");
            const guests = new Set();
            for (const row of await rows.all()) {
                const [, a, b] = await row.locator("span").allInnerTexts();
                guests.add(a).add(b);
                pairs.add(a + "/" + b);
            }
            assert.equal(guests.size, 6);
            assert(await fit());
        }
        assert.equal(pairs.size, 9);
        await choose("round", "after");
        assert.equal(await page.locator(".seating .after > div strong").innerText(), "Clara");
        assert.equal(await page.locator(".seating li:visible").count(), 0);
        for (const [i, file] of ["home", "de"].entries()) {
            if (await page.locator(".spark-sites .switch").isVisible()) await choose("site-view", i ? "phone" : "desktop");
            const opener = page.locator(".spark-sites .image-inspect").nth(i);
            assert(await opener.isVisible());
            assert((await opener.boundingBox()).width > 175);
            if (js) {
                await hit(opener);
                const img = page.locator(".viewer-scroll img");
                await img.evaluate(el => el.decode());
                assert((await img.getAttribute("src")).endsWith("sparkdate-" + file + ".webp"));
                await hit(page.locator(".image-close"));
            }
        }
        await inspectNotes();

        await open("cloudio");
        await inspectNotes();
        assert.deepEqual(errors, []);
        console.log("PASS", browser.browserType().name(), options.viewport.width, js ? "with scripts" : "native controls");
    } finally { await context.close(); }
}

(async () => {
    for (const engine of [chromium, webkit]) {
        const browser = await engine.launch(engine === chromium ? {channel:"chrome"} : {});
        try {
            await visit(browser, {viewport:{width:1440,height:900},colorScheme:"light"}, true);
            await visit(browser, {...devices["iPhone 13"],viewport:{width:390,height:844},colorScheme:"dark"}, true);
            await visit(browser, {...devices["iPhone 13"],viewport:{width:320,height:640},colorScheme:"light"}, false);
        } finally { await browser.close(); }
    }
})().catch(err => { console.error(err); process.exitCode = 1; });
