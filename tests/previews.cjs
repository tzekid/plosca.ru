// PLOSCA_BASE_URL=https://plosca.ru node tests/previews.cjs
const assert = require("node:assert/strict");
const { chromium, webkit, devices } = require("playwright");

const baseURL = process.env.PLOSCA_BASE_URL;
assert.ok(baseURL, "Set PLOSCA_BASE_URL to the site under test");

async function assertNoOverlap(page, anchor, card) {
    const geom = await page.evaluate(([a, c]) => {
        const rects = [...a.getClientRects()].filter(r => r.width > 0 && r.height > 0);
        const box = c.getBoundingClientRect();
        const surface = (c.querySelector(".link-preview__surface") || c).getBoundingClientRect();
        const caretX = parseFloat(c.style.getPropertyValue("--caret-x"));
        const overlaps = rects.some(r =>
            surface.left < r.right && surface.right > r.left &&
            surface.top < r.bottom && surface.bottom > r.top
        );
        return {
            placement: c.dataset.placement,
            rects: rects.map(r => ({ left: r.left, right: r.right, top: r.top, bottom: r.bottom })),
            box: { left: box.left, right: box.right, top: box.top, bottom: box.bottom, width: box.width, height: box.height },
            surface: { left: surface.left, right: surface.right, top: surface.top, bottom: surface.bottom },
            caretX,
            caretY: parseFloat(c.style.getPropertyValue("--caret-y")),
            viewport: { width: window.innerWidth, height: window.innerHeight },
            overlaps,
        };
    }, [await anchor.elementHandle(), await card.elementHandle()]);

    assert.equal(geom.overlaps, false, `Preview must never overlap its trigger: ${JSON.stringify(geom)}`);
    assert.ok(geom.surface.left >= 0 && geom.surface.right <= geom.viewport.width, `Preview must stay within horizontal viewport: ${JSON.stringify(geom)}`);
    assert.ok(geom.surface.top >= 0 && geom.surface.bottom <= geom.viewport.height, `Preview must stay within vertical viewport: ${JSON.stringify(geom)}`);
    const side = ["left", "right"].includes(geom.placement);
    const caret = side ? geom.caretY : geom.caretX;
    assert.ok(caret >= 18 && caret <= (side ? geom.box.height : geom.box.width) - 18, `Caret must stay inside rounded corners: ${JSON.stringify(geom)}`);
    return geom;
}

async function runDesktopJourneys(browser, engineName) {
    for (const colorScheme of ["light", "dark"]) {
        const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme });
        await context.route("https://analytico.plosca.ru/**", route => route.abort());
        try {
            const page = await context.newPage();
            const errors = [];
            page.on("pageerror", error => errors.push(error.message));

            // Scope hygiene: /prose and /404 load no preview script or triggers; /about has only résumé triggers.
            for (const pathname of ["/prose", "/404-missing-preview-check"]) {
                await page.goto(baseURL + pathname);
                assert.equal(await page.locator('script[src="/preview.js"]').count(), 0, `${pathname} must not load preview.js`);
                assert.equal(await page.locator("a[data-previewable]").count(), 0, `${pathname} must have zero previewable links`);
                assert.equal(await page.locator('[role="status"]').count(), 0, `${pathname} must have zero status live regions for previews`);
            }
            await page.goto(baseURL + "/about");
            assert.equal(await page.locator('#connect a[href*="linkedin"][data-previewable]').count(), 0, "LinkedIn must not have a hover preview");
            assert.equal(await page.locator('#connect a[href*="github"][data-previewable]').count(), 0, "GitHub must not have a hover preview");
            assert.equal(await page.locator('#link-preview[role="status"]').count(), 0, "/about preview mount must not use role=status");

            // Homepage: Hello World is the only Writing entry; no internal scroll, title follows the same link.
            await page.goto(baseURL + "/");
            assert.equal(await page.locator('.directory-writing a').count(), 1, "Only Hello World belongs under Writing");
            assert.equal(await page.locator('[role="status"]').count(), 0, "Homepage must not mount role=status");
            const hw = page.locator('a.writing-title[href="/hello_world"]');
            const hwNoteId = await hw.getAttribute("aria-describedby");
            assert.equal(hwNoteId, "note-hello-world");
            const hwNote = page.locator(`#${hwNoteId}`);
            assert.equal(await hwNote.getAttribute("role"), "group");
            await hw.scrollIntoViewIfNeeded();
            // Escape during the cold-hover delay must cancel the queued note without popping up afterward.
            await page.mouse.move(10, 10);
            await hw.hover();
            await page.waitForTimeout(80);
            await page.keyboard.press("Escape");
            await page.waitForTimeout(350);
            assert.equal(await hwNote.isVisible(), false, "Escape during cold-hover delay must cancel the queued preview");
            await page.mouse.move(10, 10);
            await page.waitForTimeout(50);

            // Cold-hover check: very first hover after page load must respect cold delay (>180ms), never instant warm delay.
            const coldStart = Date.now();
            await hw.hover();
            await hwNote.waitFor({ state: "visible" });
            const coldElapsed = Date.now() - coldStart;
            assert.ok(coldElapsed >= 220, `First hover after load must use cold delay (opened in ${coldElapsed}ms)`);
            await assertNoOverlap(page, hw, hwNote);
            assert.equal(await hwNote.locator(".link-note__title a").getAttribute("href"), await hw.getAttribute("href"));
            assert.notEqual(await hwNote.locator(".link-preview__surface").evaluate(el => getComputedStyle(el).boxShadow), "none", "Editorial note surface must render its elevation shadow");
            assert.equal(await hwNote.evaluate(el => {
                const surface = el.querySelector(".link-preview__surface");
                return getComputedStyle(el).overflowY === "visible" &&
                    getComputedStyle(surface).overflowY === "visible";
            }), true, "Homepage excerpt must not be a scrollbox");
            await page.keyboard.press("Escape");
            await hwNote.waitFor({ state: "hidden" });

            // On the top row, leave the neighbouring projects uncovered.
            const typer = page.locator('[data-preview-note=note-typer]');
            const testNote = page.locator('#note-typer');
            await typer.evaluate(el => el.scrollIntoView({block: "center", behavior: "instant"}));
            await typer.hover();
            await testNote.waitFor({state: "visible"});
            assert.equal((await assertNoOverlap(page, typer, testNote)).placement, "top");
            const picture = testNote.locator("img");
            await picture.evaluate(el => el.decode());
            assert((await picture.evaluate(el => el.currentSrc)).endsWith("typer-card-" + colorScheme + ".webp"));
            await page.keyboard.press("Escape");
            await testNote.waitFor({state: "hidden"});

            // On a wide screen the actual definitions fit beside the copy.
            for (const [path, id] of [["/hello_world", "pandoc"], ["/projects/analytico", "analytico-plausible"]]) {
                await page.goto(baseURL + path);
                await page.evaluate(() => document.fonts.ready);
                const term = page.locator(`[data-preview-note=note-${id}]`);
                const note = page.locator("#note-" + id);
                await term.evaluate(el => el.scrollIntoView({block: "center", behavior: "instant"}));
                await term.hover();
                await note.waitFor({state: "visible"});
                const geom = await assertNoOverlap(page, term, note);
                assert(["left", "right"].includes(geom.placement), id + " fits in the margin");
                const paragraph = await term.evaluate(el => el.closest("p").getBoundingClientRect().toJSON());
                assert(geom.surface.right <= paragraph.left || geom.surface.left >= paragraph.right);
                const rect = geom.rects[0];
                const bridgeX = geom.placement === "left" ? paragraph.left - 7 : paragraph.right + 7;
                await page.mouse.move(bridgeX, (rect.top + rect.bottom) / 2, {steps: 10});
                await page.waitForTimeout(650);
                assert(await note.isVisible(), "the margin note stays open during a pause");
                await note.locator(".link-note__title a").hover();
                await page.keyboard.press("Escape");
                await note.waitFor({state: "hidden"});
            }
            // Smaller screens use the above/below placement in the reading column.
            await page.setViewportSize({width:1024, height:900});

            // Essay Journey 1: bridge pause (>500ms), edge click, reading-column alignment, selection, warm switch, scroll dismissal.
            await page.goto(baseURL + "/hello_world");
            assert.equal(await page.locator('[role="status"]').count(), 0, "Essay must not use role=status");
            const citations = page.locator("article a[data-previewable]");
            assert.equal(await citations.count(), 6, "Keep previews on the six explanatory references");

            const first = page.locator('a[data-preview-note="note-kiss"]'); // K.I.S.S.
            const second = page.locator('a[data-preview-note="note-pandoc"]'); // pandoc (same line, near left edge of paragraph)
            const firstNote = page.locator(`#${await first.getAttribute("aria-describedby")}`);
            const secondNote = page.locator(`#${await second.getAttribute("aria-describedby")}`);

            await first.scrollIntoViewIfNeeded();
            await first.hover();
            await firstNote.waitFor({ state: "visible" });
            const firstGeom = await assertNoOverlap(page, first, firstNote);

            // Card-facing edge click (2px inside the link edge nearest the card) must hit the link itself, never the bridge.
            const edgeRect = firstGeom.rects[0];
            const edgeClickY = firstGeom.placement === "bottom" ? edgeRect.bottom - 2 : edgeRect.top + 2;
            const edgeHitHref = await page.evaluate(([x, y]) => {
                const el = document.elementFromPoint(x, y);
                return el?.closest("a")?.getAttribute("href") || null;
            }, [(edgeRect.left + edgeRect.right) / 2, edgeClickY]);
            assert.equal(edgeHitHref, "https://en.wikipedia.org/wiki/KISS_principle", "Card-facing edge of citation must hit the link, not the bridge");

            // Cross slowly into the hover bridge and pause 650ms (> old 500ms timeout).
            const firstRect = firstGeom.rects[0];
            const bridgeX = firstGeom.box.left + firstGeom.caretX;
            const bridgeY = firstGeom.placement === "bottom"
                ? (firstRect.bottom + firstGeom.surface.top) / 2
                : (firstRect.top + firstGeom.surface.bottom) / 2;
            await page.mouse.move(bridgeX, bridgeY, { steps: 6 });
            await page.waitForTimeout(650);
            assert.equal(await firstNote.isVisible(), true, "Pausing in the hover bridge for 650ms must keep the note open");

            // Enter card and select text inside body.
            const bodyBox = await firstNote.locator(".link-note__body").boundingBox();
            await page.mouse.move(bodyBox.x + 8, bodyBox.y + 10);
            await page.mouse.down();
            await page.mouse.move(bodyBox.x + Math.min(120, bodyBox.width - 8), bodyBox.y + 10, { steps: 4 });
            await page.mouse.up();
            assert.ok((await page.evaluate(() => window.getSelection().toString().trim().length)) > 0, "Note text must be selectable");
            assert.equal(await firstNote.isVisible(), true, "Selecting text must keep the note open");

            // Warm hover switch to neighboring citation (pandoc) + reading-column alignment check.
            const t0 = Date.now();
            await second.hover();
            await secondNote.waitFor({ state: "visible" });
            const switchElapsed = Date.now() - t0;
            assert.ok(switchElapsed < 300, `Warm hover switch should feel responsive (took ${switchElapsed}ms)`);
            assert.equal(await firstNote.isVisible(), false, "Previous note must close when switching");
            const secondGeom = await assertNoOverlap(page, second, secondNote);
            const paraLeft = await second.evaluate(el => el.closest("p").getBoundingClientRect().left);
            assert.ok(secondGeom.surface.left >= paraLeft - 1, `Card left (${secondGeom.surface.left}) must stay inside essay reading column (${paraLeft})`);

            // Scrolling dismisses pointer-opened note.
            await page.evaluate(() => window.scrollBy(0, 120));
            await secondNote.waitFor({ state: "hidden" });

            // Essay Journey 2: keyboard Tab / Escape / Shift+Tab + mixed keyboard/mouse focus recovery.
            const nextKey = engineName === "webkit" ? "Alt+Tab" : "Tab";
            const prevKey = engineName === "webkit" ? "Shift+Alt+Tab" : "Shift+Tab";
            await page.mouse.move(10, 10);
            await first.scrollIntoViewIfNeeded();
            await page.keyboard.press(nextKey); // mark keyboardInput = true
            await first.focus();
            await firstNote.waitFor({ state: "visible" });
            await assertNoOverlap(page, first, firstNote);
            // Hover another citation temporarily, then move into empty margin -> focused link's note must restore!
            await second.hover();
            await secondNote.waitFor({ state: "visible" });
            await page.mouse.move(10, 10);
            await firstNote.waitFor({ state: "visible" });
            assert.equal(await secondNote.isVisible(), false, "Temporary hover note must close after moving to margin");
            // Explicitly dismiss focused link with Escape -> hovering another link and leaving must NOT reopen it!
            await page.keyboard.press("Escape");
            await firstNote.waitFor({ state: "hidden" });
            assert.equal(await first.evaluate(el => el === document.activeElement), true, "Escape must keep focus on the link");
            await second.hover();
            await secondNote.waitFor({ state: "visible" });
            await page.mouse.move(10, 10);
            await secondNote.waitFor({ state: "hidden" });
            await page.waitForTimeout(200);
            assert.equal(await firstNote.isVisible(), false, "Escape-dismissed focused link must stay closed after temporary hover");
            // Tab straight to next link, Shift+Tab back.
            await page.keyboard.press(nextKey);
            assert.equal(await second.evaluate(el => el === document.activeElement), true, "Tab must move straight to the next link without extra stops");
            await secondNote.waitFor({ state: "visible" });
            await assertNoOverlap(page, second, secondNote);
            await page.keyboard.press(prevKey);
            assert.equal(await first.evaluate(el => el === document.activeElement), true, "Shift+Tab must return to the previous link");
            await firstNote.waitFor({ state: "visible" });

            // Keyboard-opened note must stay open during mouse text selection, and the selection must belong to the note itself.
            const kbBodyBox = await firstNote.locator(".link-note__body").boundingBox();
            await page.mouse.move(kbBodyBox.x + 4, kbBodyBox.y + 10);
            await page.mouse.down();
            await page.mouse.move(kbBodyBox.x + Math.min(160, kbBodyBox.width - 6), kbBodyBox.y + 10, { steps: 6 });
            await page.mouse.up();
            assert.equal(await firstNote.isVisible(), true, "Keyboard-opened note must stay open while selecting its text");
            const kbSelection = await firstNote.evaluate(el => {
                const sel = window.getSelection();
                return {
                    text: sel.toString().trim(),
                    inNote: Boolean(sel.anchorNode && el.contains(sel.anchorNode) && sel.focusNode && el.contains(sel.focusNode)),
                };
            });
            assert.ok(kbSelection.text.length > 0 && kbSelection.inNote, `Selected text must come from inside the note: ${JSON.stringify(kbSelection)}`);

            // Mixed keyboard + mouse + wheel scroll: scrolling while temporarily hovering another citation restores the focused link's note.
            await first.scrollIntoViewIfNeeded();
            await page.keyboard.press(nextKey);
            await first.focus();
            await firstNote.waitFor({ state: "visible" });
            await second.hover();
            await secondNote.waitFor({ state: "visible" });
            await page.mouse.wheel(0, 20);
            await page.mouse.move(10, 10);
            await firstNote.waitFor({ state: "visible" });
            assert.equal(await secondNote.isVisible(), false, "Temporary hover note must close on wheel scroll");
            // Dismiss with Escape, repeat wheel during temporary hover -> must stay closed.
            await page.keyboard.press("Escape");
            await firstNote.waitFor({ state: "hidden" });
            await second.hover();
            await secondNote.waitFor({ state: "visible" });
            await page.mouse.wheel(0, 20);
            await page.mouse.move(10, 10);
            await secondNote.waitFor({ state: "hidden" });
            await page.waitForTimeout(200);
            assert.equal(await firstNote.isVisible(), false, "Escape-dismissed focused note must not reopen on wheel scroll");

            // Slow 1px-step pointer movement staying ON the same link after a 1px scroll:
            // 1px total movement must stay closed; the 2nd 1px step (2px cumulative) must reopen it.
            await page.keyboard.press("Escape");
            await page.mouse.move(10, 10);
            const kissBox = await first.boundingBox();
            const startX = Math.round(kissBox.x + 8);
            const startY = Math.round(kissBox.y + kissBox.height / 2);
            await page.mouse.move(startX, startY);
            await firstNote.waitFor({ state: "visible" });
            await page.mouse.wheel(0, 1);
            await firstNote.waitFor({ state: "hidden" });
            await page.mouse.move(startX + 1, startY);
            await page.waitForTimeout(360);
            assert.equal(await firstNote.isVisible(), false, "A single 1px move after scroll must not prematurely reopen the note");
            await page.mouse.move(startX + 2, startY);
            await firstNote.waitFor({ state: "visible" });

            // Escape while pointer is inside the card must NOT suppress the very next fresh hover on its link.
            const insideBox = await firstNote.locator(".link-note__body").boundingBox();
            await page.mouse.move(insideBox.x + 12, insideBox.y + 10);
            await page.keyboard.press("Escape");
            await firstNote.waitFor({ state: "hidden" });
            await page.mouse.move(10, 10);
            await first.hover();
            await firstNote.waitFor({ state: "visible" });

            // Escape during a warm handoff (while K.I.S.S. is open and Pandoc is queued) must dismiss Pandoc too.
            const pandocBox = await second.boundingBox();
            await page.mouse.move(pandocBox.x + 8, pandocBox.y + pandocBox.height / 2);
            await page.waitForTimeout(30);
            await page.keyboard.press("Escape");
            await firstNote.waitFor({ state: "hidden" });
            await page.mouse.move(pandocBox.x + 12, pandocBox.y + pandocBox.height / 2);
            await page.waitForTimeout(350);
            assert.equal(await secondNote.isVisible(), false, "Moving 4px within Pandoc after Escape during warm handoff must not reopen it");

            // Forced 2-line wrapped citation: hover line 1 to open note, then click center of line 2 and verify click reaches the link.
            const staticgen = citations.nth(0);
            const staticgenNote = page.locator("#note-staticgen");
            await page.mouse.move(10, 10);
            await page.keyboard.press("Escape");
            await staticgen.evaluate(el => {
                const p = el.closest("p");
                p.style.width = "155px";
                el.scrollIntoView({ block: "center" });
            });
            const wrappedRects = await staticgen.evaluate(el =>
                [...el.getClientRects()].filter(r => r.width > 0 && r.height > 0).map(r => ({
                    left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height,
                }))
            );
            assert.ok(wrappedRects.length >= 2, `Expected wrapped citation to span >=2 lines, got ${wrappedRects.length}`);
            const line1 = wrappedRects[0];
            const line2 = wrappedRects[wrappedRects.length - 1];
            await page.mouse.move(line1.left + line1.width / 2, line1.top + line1.height / 2);
            await staticgenNote.waitFor({ state: "visible" });
            await assertNoOverlap(page, staticgen, staticgenNote);
            // Intercept navigation to verify a real mouse click on the center of line 2 reaches the <a> element cleanly.
            await staticgen.evaluate(el => {
                window._wrappedLine2Clicked = false;
                el.addEventListener("click", event => {
                    event.preventDefault();
                    window._wrappedLine2Clicked = true;
                }, { once: true });
            });
            await page.mouse.click(line2.left + line2.width / 2, line2.top + line2.height / 2);
            assert.equal(await page.evaluate(() => window._wrappedLine2Clicked), true, "Clicking line 2 of a wrapped citation while its note is open must activate the link");

            assert.deepEqual(errors, []);
            console.log(`PASS ${engineName} ${colorScheme} desktop journeys (cold/warm timing, column clamp, bridge 650ms, edge & wrapped clicks, selection, mixed keyboard/mouse)`);
        } finally {
            await context.close();
        }
    }

    // Reproduced 820x420 short viewport & 150% enlarged text + reduced motion: NEVER overlap the anchor.
    const tight = await browser.newContext({ viewport: { width: 820, height: 420 }, reducedMotion: "reduce" });
    await tight.route("https://analytico.plosca.ru/**", route => route.abort());
    try {
        const page = await tight.newPage();
        await page.goto(baseURL + "/hello_world");
        const generatorLink = page.locator('article a[data-preview-note="note-staticgen"]');
        const note = page.locator("#note-staticgen");
        await generatorLink.evaluate(el => {
            const rect = el.getBoundingClientRect();
            window.scrollTo(0, window.scrollY + rect.top - 200);
        });
        await generatorLink.hover();
        await page.waitForTimeout(380);
        if (await note.isVisible()) {
            await assertNoOverlap(page, generatorLink, note);
        }
        // Enlarged text on short viewport: must either fit with zero overlap or cleanly suppress.
        await page.evaluate(() => { document.documentElement.style.fontSize = "150%"; });
        await page.mouse.move(10, 10);
        await page.waitForTimeout(200);
        await generatorLink.evaluate(el => el.scrollIntoView({ block: "center" }));
        await generatorLink.hover();
        await page.waitForTimeout(380);
        if (await note.isVisible()) {
            await assertNoOverlap(page, generatorLink, note);
        }
        console.log(`PASS ${engineName} 820x420 & 150% text zero-overlap invariant`);
    } finally {
        await tight.close();
    }

    // Natural Tab / Option+Tab from top of fresh /hello_world down to off-screen K.I.S.S. (no pre-scroll / no .focus()).
    const tabCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await tabCtx.route("https://analytico.plosca.ru/**", route => route.abort());
    try {
        const page = await tabCtx.newPage();
        await page.goto(baseURL + "/hello_world", { waitUntil: "networkidle" });
        const nextKey = engineName === "webkit" ? "Alt+Tab" : "Tab";
        let reachedKiss = false;
        for (let step = 0; step < 35; step++) {
            await page.keyboard.press(nextKey);
            const activeNote = await page.evaluate(() => document.activeElement?.getAttribute?.("data-preview-note") || "");
            if (activeNote === "note-kiss") {
                reachedKiss = true;
                break;
            }
        }
        assert.equal(reachedKiss, true, `${engineName} must reach K.I.S.S. via natural ${nextKey} from top of page`);
        const kissLink = page.locator('a[data-preview-note="note-kiss"]');
        const kissNote = page.locator("#note-kiss");
        await kissNote.waitFor({ state: "visible" });
        await assertNoOverlap(page, kissLink, kissNote);
        console.log(`PASS ${engineName} natural ${nextKey} from top reveals off-screen citation note after native focus scroll`);

        // Resize recovery: shrinking viewport hides focused note when it cannot fit; restoring height brings it back (unless Escape-dismissed).
        await page.setViewportSize({ width: 1000, height: 800 });
        await page.evaluate(() => { document.documentElement.style.fontSize = "150%"; });
        await kissLink.evaluate(el => {
            const rect = el.getBoundingClientRect();
            window.scrollTo(0, window.scrollY + rect.top - 175);
        });
        await kissNote.waitFor({ state: "visible" });
        await page.setViewportSize({ width: 1000, height: 360 });
        await kissNote.waitFor({ state: "hidden" });
        await page.setViewportSize({ width: 1000, height: 800 });
        await kissNote.waitFor({ state: "visible" });
        await assertNoOverlap(page, kissLink, kissNote);
        // Escape dismissal must survive resize shrink/grow while focus remains on the same link.
        await page.keyboard.press("Escape");
        await kissNote.waitFor({ state: "hidden" });
        await page.setViewportSize({ width: 1000, height: 360 });
        await page.setViewportSize({ width: 1000, height: 800 });
        await page.waitForTimeout(200);
        assert.equal(await kissNote.isVisible(), false, "Escape-dismissed focused note must stay hidden after resize recovery");
        console.log(`PASS ${engineName} focused note hides on tight resize, recovers when room returns, and respects Escape`);

        // Unplaceable hover must NOT hide an already-visible keyboard-focused note.
        await page.evaluate(() => { document.documentElement.style.fontSize = ""; });
        await page.setViewportSize({ width: 1000, height: 260 });
        await page.mouse.move(10, 10);
        await page.keyboard.press(nextKey);
        await kissLink.evaluate(el => {
            const rect = el.getBoundingClientRect();
            window.scrollTo(0, window.scrollY + rect.top - 50);
        });
        await kissLink.focus();
        await kissNote.waitFor({ state: "visible" });
        const pandocLink = page.locator('a[data-preview-note="note-pandoc"]');
        await pandocLink.hover();
        await page.waitForTimeout(250);
        assert.equal(await kissNote.isVisible(), true, "Hovering an unplaceable citation must keep the focused note visible");
        await page.mouse.move(10, 10);
        await page.waitForTimeout(220);
        assert.equal(await kissNote.isVisible(), true, "Leaving an unplaceable citation into margin must keep the focused note visible");
        // Pointer-only equivalent at 1000x260: hovering unplaceable Pandoc then moving to margin MUST close pointer-opened K.I.S.S.
        await page.mouse.click(10, 10);
        await kissNote.waitFor({ state: "hidden" });
        await kissLink.hover();
        await kissNote.waitFor({ state: "visible" });
        await pandocLink.hover();
        await page.waitForTimeout(120);
        await page.mouse.move(10, 10);
        await kissNote.waitFor({ state: "hidden" });
        // Keyboard-focused Pandoc (tabbed from K.I.S.S. at 1000x260 where Pandoc cannot fit) + hover K.I.S.S. + move to margin MUST dismiss K.I.S.S.
        await kissLink.focus();
        await kissLink.evaluate(el => {
            const rect = el.getBoundingClientRect();
            window.scrollTo(0, window.scrollY + rect.top - 50);
        });
        await page.keyboard.press(nextKey);
        assert.equal(await pandocLink.evaluate(el => el === document.activeElement), true, "Tabbing from K.I.S.S. must focus Pandoc");
        await kissLink.hover();
        await kissNote.waitFor({ state: "visible" });
        await page.mouse.move(10, 10);
        await kissNote.waitFor({ state: "hidden" });
        console.log(`PASS ${engineName} unplaceable hover & unplaceable focus-restore both behave cleanly`);
    } finally {
        await tabCtx.close();
    }

    // Natural two-line wrap on "static site generator": hover line 1 -> opens above with uninterrupted 920ms bridge pause & clickable line 2.
    // The two engines break text at different widths with the site fonts.
    const width = engineName === "webkit" ? 670 : 630;
    const wrapCtx = await browser.newContext({ viewport: { width, height: 900 } });
    await wrapCtx.route("https://analytico.plosca.ru/**", route => route.abort());
    try {
        const page = await wrapCtx.newPage();
        await page.goto(baseURL + "/hello_world", { waitUntil: "networkidle" });
        const staticgen = page.locator('a[data-preview-note="note-staticgen"]');
        const staticgenNote = page.locator("#note-staticgen");
        await staticgen.evaluate(el => el.scrollIntoView({ block: "center" }));
        const rects = await staticgen.evaluate(el =>
            [...el.getClientRects()].filter(r => r.width > 0 && r.height > 0).map(r => ({
                left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height,
            }))
        );
        assert.ok(rects.length >= 2, `Expected natural wrap at ${width}x900, got ${rects.length} rects`);
        const line1 = rects[0];
        const line2 = rects[rects.length - 1];
        await page.mouse.move(line1.left + line1.width / 2, line1.top + line1.height / 2);
        await staticgenNote.waitFor({ state: "visible" });
        const geom = await assertNoOverlap(page, staticgen, staticgenNote);
        assert.equal(geom.placement, "top", "Hovering upper line of wrapped citation with room above must place note above");
        const midY = (geom.surface.bottom + line1.top) / 2;
        await page.mouse.move(geom.box.left + geom.caretX, midY, { steps: 6 });
        await page.waitForTimeout(920);
        assert.equal(await staticgenNote.isVisible(), true, "Pausing 920ms along caret bridge above wrapped line 1 must keep note open");
        await staticgen.evaluate(el => {
            window._natWrapLine2Clicked = false;
            el.addEventListener("click", e => { e.preventDefault(); window._natWrapLine2Clicked = true; }, { once: true });
        });
        await page.mouse.click(line2.left + line2.width / 2, line2.top + line2.height / 2);
        assert.equal(await page.evaluate(() => window._natWrapLine2Clicked), true, "Clicking wrapped line 2 must still activate link");
        console.log(`PASS ${engineName} ${width}x900 natural wrap opens above line 1, survives 920ms bridge pause, and keeps line 2 clickable`);
    } finally {
        await wrapCtx.close();
    }

    // Deterministic mid-fade-out return check using Playwright clock (catches missing same-element exit cancellation).
    const clockCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await clockCtx.route("https://analytico.plosca.ru/**", route => route.abort());
    try {
        const page = await clockCtx.newPage();
        // Leave room for navigation before pausing; the browser clock can run ahead of Node.
        const start = new Date("2026-01-01T12:00:00Z");
        await page.clock.install({ time: start });
        await page.goto(baseURL + "/hello_world", { waitUntil: "networkidle" });
        const kiss = page.locator('a[data-preview-note="note-kiss"]');
        const kissNote = page.locator("#note-kiss");
        await kiss.scrollIntoViewIfNeeded();
        const box = await kiss.boundingBox();
        await page.clock.pauseAt(new Date(start.getTime() + 60_000));
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.clock.runFor(300);
        assert.equal(await kissNote.isVisible(), true, "K.I.S.S. note must open after cold delay");
        await page.mouse.move(10, 10);
        await page.clock.runFor(145); // starts 110ms fade-out (140ms grace elapsed)
        const fading = await kissNote.evaluate(el => !el.hidden && !el.hasAttribute("data-open"));
        assert.equal(fading, true, "Note must be mid-fade-out after 145ms grace");
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.clock.runFor(85); // 80ms warm reopen lands inside the 110ms fade-out window
        await page.clock.runFor(260); // well past the original 110ms exit timer
        assert.equal(await kissNote.isVisible(), true, "Returning mid-fade-out must cancel pending exit and keep the note open");
        assert.equal(await kissNote.getAttribute("data-open"), "true", "Reopened note must be in open state");
        console.log(`PASS ${engineName} deterministic mid-fade-out return cancels pending exit`);
    } finally {
        await clockCtx.close();
    }

    // Journey 3: Touch-only device ignores hover; hybrid touch-capable device still responds to mouse pointer.
    const touchCtx = await browser.newContext({ ...devices["iPhone 13"] });
    await touchCtx.route("https://analytico.plosca.ru/**", route => route.abort());
    try {
        const page = await touchCtx.newPage();
        await page.goto(baseURL + "/hello_world");
        const citation = page.locator("article a[data-previewable]").first();
        const note = page.locator(`#${await citation.getAttribute("aria-describedby")}`);
        // Simulate a touch pointerover — must NOT open a hover note.
        await citation.dispatchEvent("pointerover", { pointerType: "touch", bubbles: true, clientX: 80, clientY: 120 });
        await page.waitForTimeout(360);
        assert.equal(await note.isVisible(), false, "Touch pointer must not trigger hover notes");
        // A separate control reveals the source. It must not consume the
        // first tap on the link, change the scroll position or lose focus.
        for (const [path, id] of [["/hello_world", "pandoc"], ["/projects/analytico", "analytico-plausible"], ["/", "typer"], ["/", "tongue"], ["/", "sparkdate"], ["/projects/analytico", "analytico-sqlite"]]) {
            await page.goto(baseURL + path);
            if (id === "typer") await page.getByRole("button", {name: "Switch to dark theme"}).tap();
            const original = page.locator(`a[data-preview-note="note-${id}"]`);
            const toggle = page.locator(`a[data-preview-note="note-${id}"] ~ .note-toggle`);
            await original.evaluate(el => el.scrollIntoView({ block: "center" }));
            if (id === "pandoc") {
                assert.equal(await original.evaluate(el => el.parentNode.innerText.trim()), "Pandoc’s");
            }
            const before = await page.evaluate(() => scrollY);
            await toggle.tap();
            const sheet = page.getByRole("dialog", { name: "Link preview" });
            await sheet.waitFor();
            assert.equal(await sheet.locator(".link-note__title a").getAttribute("href"), await original.getAttribute("href"));
            assert(await sheet.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
            if (id === "typer" || id === "tongue" || id === "sparkdate") {
                const screenshot = sheet.locator("img");
                await page.waitForFunction(img => img.complete && img.naturalWidth > 0, await screenshot.elementHandle());
                const asset = {typer: "typer-card-dark", tongue: "tongue-door", sparkdate: "sparkdate-card"}[id];
                assert((await screenshot.evaluate(el => el.currentSrc)).endsWith(asset + ".webp"));
            }
            if (id === "pandoc" || id === "analytico-plausible") {
                const pandoc = id === "pandoc";
                assert.equal(await original.getAttribute("href"), pandoc ? "https://pandoc.org/" : "https://plausible.io/");
                assert.match(await sheet.locator(".link-note__body").innerText(), pandoc ? /converting documents/ : /web analytics tool/);
                assert.equal(await sheet.locator("code, .link-note__detail").count(), 0);
            }
            await sheet.getByRole("button", { name: "Close preview" }).tap();
            assert(!await sheet.isVisible());
            assert(Math.abs(await page.evaluate(() => scrollY) - before) < 3);
            if (id === "tongue" || id === "sparkdate") {
                await original.tap();
                await page.waitForURL(`**/projects/${id}`);
            }
        }
        await page.goto(baseURL + "/hello_world");
        // Hybrid mouse pointer on a touch-capable viewport — MUST open cleanly if space allows.
        await page.setViewportSize({ width: 1024, height: 768 });
        await citation.scrollIntoViewIfNeeded();
        await citation.hover();
        await note.waitFor({ state: "visible" });
        await assertNoOverlap(page, citation, note);
        console.log(`PASS ${engineName} touch isolation and hybrid mouse support`);
    } finally {
        await touchCtx.close();
    }
}

(async () => {
    for (const [name, engine] of [["webkit", webkit], ["chromium", chromium]]) {
        const browser = await engine.launch(name === "chromium" ? { channel: "chrome" } : {});
        try {
            await runDesktopJourneys(browser, name);
        } finally {
            await browser.close();
        }
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
