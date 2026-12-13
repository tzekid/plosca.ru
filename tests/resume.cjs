// PLOSCA_BASE_URL=https://plosca.ru node tests/resume.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const { webkit, chromium, devices } = require("playwright");
const baseURL = process.env.PLOSCA_BASE_URL;
assert.ok(baseURL, "Set PLOSCA_BASE_URL to the site under test");

(async () => {
    const publishedPDF = await fs.readFile(path.join(__dirname, "../site/resume.pdf"));
    const pdfHash = require("node:crypto").createHash("sha256").update(publishedPDF).digest("hex");
    async function checkDownload(page, link) {
        const [download] = await Promise.all([page.waitForEvent("download"), link.click()]);
        assert.equal(download.suggestedFilename(), "Mircea-Ilie-Ploscaru-Resume.pdf");
        assert.ok((await fs.readFile(await download.path())).equals(publishedPDF), "download the full published résumé");
    }
    const browser = process.env.PLOSCA_BROWSER === "chrome"
        ? await chromium.launch(process.env.PLOSCA_CHROMIUM_PATH
            ? { executablePath: process.env.PLOSCA_CHROMIUM_PATH } : { channel: "chrome" }) : await webkit.launch();
    try {
        for (const [device, viewport, colorScheme] of [
            [null, { width: 1440, height: 900 }, "dark"],
            ["iPhone 13", { width: 390, height: 664 }, "light"],
            ["iPhone 13", { width: 320, height: 568 }, "dark"],
            ["iPhone 13", { width: 740, height: 360 }, "dark"],
        ]) {
            const context = await browser.newContext({ ...devices[device], viewport, colorScheme });
            await context.route("https://analytico.plosca.ru/**", route => route.abort());
            const page = await context.newPage();
            const errors = [];
            const requests = [];
            page.on("pageerror", e => errors.push(e.message));
            page.on("request", req => requests.push(new URL(req.url()).pathname));
            await page.goto(baseURL + "/about#experience");
            const trigger = page.locator(".resume-entry").getByRole("link", { name: "Preview résumé" });
            const connect = page.locator("#connect").getByRole("link", { name: "Preview résumé" });
            const hover = page.locator("#link-preview");
            const reader = page.getByRole("dialog", { name: "Résumé preview" });
            const paper = reader.getByRole("region", { name: "Document page" });
            const waitForFocus = async control => page.waitForFunction(
                el => el === document.activeElement, await control.elementHandle(),
            );
            const press = control => device ? control.tap() : control.click();
            const currentSheet = paper.locator(".resume-page[data-current]");
            const waitForPage = async number => {
                await reader.locator("output").getByText(number + " / 2", { exact: true }).waitFor();
                await page.waitForFunction(n => document.querySelector(".resume-page[data-current] img").src.endsWith("/page-" + n + ".jpg"), number);
                await currentSheet.locator("img").evaluate(img => img.decode());
                assert.match(await currentSheet.locator("img").getAttribute("src"), new RegExp("page-" + number + "\\.jpg$"));
                assert.equal(await currentSheet.locator("img").evaluate(img => img.naturalWidth), 1800);
                assert.equal(await reader.getByRole("link", { name: "Open PDF" }).getAttribute("href"), baseURL + "/resume.pdf#page=" + number);
            };
            // Coordinates measured on the PDF, independent of the selectable overlay.
            async function copyInk(start, end, expected) {
                await paper.evaluate((region, [a, b]) => {
                    const image = region.querySelector(".resume-page[data-current] img").getBoundingClientRect();
                    const view = region.getBoundingClientRect();
                    region.scrollBy(image.x + (a[0] + b[0]) / 2 * image.width / 596 - view.x - view.width / 2,
                        image.y + (a[1] + b[1]) / 2 * image.height / 843 - view.y - view.height / 2);
                }, [start, end]);
                const box = await currentSheet.locator("img").boundingBox();
                const point = ([x, y]) => [box.x + x * box.width / 596, box.y + y * box.height / 843];
                await page.mouse.move(...point(start));
                await page.mouse.down();
                await page.mouse.move(...point(end), { steps: 15 });
                await page.mouse.up();
                const selected = await page.evaluate(() => getSelection().toString());
                assert.equal(selected, expected);
                const modifier = process.platform === "darwin" ? "Meta" : "Control";
                await page.keyboard.press(modifier + "+c");
                const paste = await reader.evaluateHandle(el => el.appendChild(document.createElement("textarea")));
                await paste.focus();
                await page.keyboard.press(modifier + "+v");
                assert.equal(await paste.inputValue(), expected);
                await paste.evaluate(el => el.remove());
            }
            async function checkSourcePage(number) {
                const layer = await (await context.request.get(baseURL + "/resume-pages/text-" + number + ".json")).json();
                assert.equal(layer.pdfSha256, pdfHash, "selection and download must come from the same PDF");
                await currentSheet.getByRole("heading", { name: "Mircea Ilie Ploscaru" }).waitFor();
                const allText = await currentSheet.evaluate(region => {
                    const range = document.createRange(), selection = getSelection();
                    range.selectNodeContents(region.querySelector(".resume-text"));
                    selection.removeAllRanges();
                    selection.addRange(range);
                    const text = selection.toString();
                    selection.removeAllRanges();
                    return text;
                });
                const words = layer.blocks.flatMap(block => block.lines.flatMap(line => line.words.map(word => word[2])));
                const compact = text => text.replace(/\s/g, "");
                assert.equal(compact(allText), compact(words.join("")), "each PDF word is selectable exactly once in order");
                const headings = await currentSheet.getByRole("heading").allTextContents();
                assert.equal(headings.filter(text => text.trim() === "Mircea Ilie Ploscaru").length, 1);
                const order = number === 1 ? ["CAREER HIGHLIGHTS", "Senior Full-Stack Developer"] :
                    ["PROJECTS", "Railway measurement", "SKILLS", "Technical skills", "Education & training"];
                let previous = -1;
                for (const prefix of order) {
                    const index = headings.findIndex(text => text.startsWith(prefix));
                    assert(index > previous, "heading order: " + prefix);
                    previous = index;
                }
            }
            async function checkSidePager() {
                const prev = reader.getByRole("button", { name: "Previous page" });
                const next = reader.getByRole("button", { name: "Next page" });
                const region = await paper.boundingBox();
                const left = await prev.boundingBox(), right = await next.boundingBox();
                assert(left.x + left.width <= region.x && right.x >= region.x + region.width,
                    "both buttons are outside the entire scrollport");
                assert(right.width >= 44 && right.height >= 44);
                assert(Math.abs(right.y + right.height / 2 - region.y - region.height / 2) < 4);

                await page.mouse.click(right.x + right.width / 2, right.y - 12);
                await waitForPage(1); // The empty gutter is not a page-turn target.
                const word = currentSheet.getByText("French", { exact: true });
                await word.scrollIntoViewIfNeeded();
                assert.deepEqual(await next.boundingBox(), right, "the side control stays put while reading");
                await word.dblclick();
                assert.equal(await page.evaluate(() => getSelection().toString().trim()), "French");
                await word.click({ button: "right" });
                await waitForPage(1);
                const box = await word.boundingBox();
                await page.mouse.move(box.x + 1, box.y + box.height / 2);
                await page.mouse.down();
                await page.mouse.move(right.x + right.width / 2, right.y + right.height / 2, { steps: 15 });
                await page.mouse.up();
                await waitForPage(1);
                await next.focus();
                await page.keyboard.press("Enter");
                await waitForPage(2);
                await waitForFocus(prev);
                await prev.press("Space");
                await waitForPage(1);
                await waitForFocus(next);

                await page.setViewportSize({ width: 900, height: 800 });
                const footer = await reader.locator(".resume-tools").boundingBox();
                const compact = await next.boundingBox();
                assert(compact.y >= footer.y && compact.y + compact.height <= footer.y + footer.height);
                assert.equal(await reader.locator("[data-step]").count(), 2);
                await page.setViewportSize(viewport);
            }
            await trigger.scrollIntoViewIfNeeded();
            const scroll = await page.evaluate(() => window.scrollY);
            assert(!requests.some(p => p.startsWith("/resume-pages/") || p === "/resume.pdf"));
            if (!device) {
                await trigger.hover();
                await hover.waitFor({ state: "visible" });
                await page.mouse.click(3, 3);
                await hover.waitFor({ state: "hidden" });
                await trigger.hover();
                await hover.locator(".resume-sheet img").last().evaluate(img => img.decode());
                assert(!requests.some(p => p.includes("/page-") || p.includes("/text-") || p === "/resume.pdf"));
                await checkDownload(page, hover.getByRole("link", { name: "Download", exact: true }));
                await press(hover.getByRole("button", { name: "Page 2 Projects & skills" }));
            } else {
                await press(trigger);
                const flow = paper.locator(".resume-flow");
                const sections = flow.locator("section");
                await sections.nth(1).waitFor();
                assert.equal(await reader.getByLabel("Page view").inputValue(), "text");
                assert(!requests.some(p => p.includes("/page-") || p === "/resume.pdf"), "no full-page images needed to read the text");
                for (const index of [0, 1]) {
                    const data = await (await context.request.get(baseURL + "/resume-pages/text-" + (index + 1) + ".json")).json();
                    const words = data.blocks.flatMap(b => b.lines.flatMap(l => l.words.map(w => w[2])));
                    const compact = s => s.replace(/[\s•]/g, "");
                    assert.equal(compact(await sections.nth(index).innerText()), compact(words.join("")));
                    assert.equal(data.pdfSha256, pdfHash);
                }
                assert.equal(await flow.locator("p strong").count(), 6, "skill labels remain distinct");
                assert.equal(await flow.locator("a[href^='mailto:'],a[href^='tel:'],a[href^='https://github.com']").count(), 3);
                assert(await paper.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
                assert(await flow.locator("li").first().evaluate(el => parseFloat(getComputedStyle(el).fontSize) >= 16));
                await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
                assert(await reader.evaluate(el => el.scrollWidth <= el.clientWidth + 1), "reader controls fit at 200% text");
                assert(await paper.evaluate(el => el.scrollWidth <= el.clientWidth + 1 && el.clientHeight > 90), "enlarged text stays readable");
                await page.evaluate(() => { document.documentElement.style.fontSize = ""; });
                await checkDownload(page, reader.getByRole("link", { name: "Download", exact: true }));
                await paper.evaluate(el => el.scrollTop = el.scrollHeight);
                await reader.locator("output").getByText("2 / 2").waitFor();
                assert.equal(await reader.getByRole("link", { name: "Open PDF" }).getAttribute("href"), baseURL + "/resume.pdf#page=2");
                await press(reader.getByRole("button", { name: "Previous page" }));
                assert.equal(await paper.evaluate(el => el.scrollTop), 0);
                await press(reader.getByRole("button", { name: "Next page" }));
                await reader.getByLabel("Page view").selectOption("width");
            }
            await waitForPage(2);
            assert.equal(await paper.locator(".resume-page:visible").count(), 2);
            if (!device) {
                // Starting on Page 2, read back and cross the page boundary
                // without the arrows. The PDF action follows the visible page.
                await paper.evaluate(el => el.scrollTo(0, 0));
                await waitForPage(1);
                await paper.hover();
                await page.mouse.wheel(0, 1600);
                await waitForPage(2);
            }
            for (const arrow of await reader.locator(".resume-pager button").all()) {
                const offset = await arrow.evaluate(button => {
                    const box = button.getBoundingClientRect();
                    const ink = button.querySelector("path").getBoundingClientRect();
                    return Math.max(Math.abs(ink.x + ink.width / 2 - box.x - box.width / 2),
                        Math.abs(ink.y + ink.height / 2 - box.y - box.height / 2));
                });
                assert(offset <= .5, "the drawn chevron must be centered inside its button");
            }
            if (!device) {
                await checkSourcePage(2);
                await copyInk([74.4, 540], [476, 555], "• Analytico. Developed a self-hosted analytics service in Zig and SQLite. Its web dashboard and native iOS and macOS apps show live traffic, referral sources and conversions.");
                await reader.getByLabel("Page view").selectOption("page");
                await copyInk([545, 313], [179, 330], "third-level financial-sector");
                await copyInk([429.2, 749], [165.7, 766], "(no degree)\nAI literacy training");
            }
            assert(await reader.getByRole("button", { name: "Next page" }).isDisabled());
            await reader.getByLabel("Page view").selectOption("larger");
            assert(await paper.evaluate(el => el.scrollWidth >= el.clientWidth * 1.8));
            await paper.evaluate(el => el.scrollTo(el.scrollWidth, el.scrollHeight));
            assert(await paper.evaluate(el => el.scrollTop > 0 && el.scrollLeft > 0));
            const position = await paper.evaluate(el => [el.scrollLeft, el.scrollTop]);
            await checkDownload(page, reader.getByRole("link", { name: "Download", exact: true }));
            await waitForPage(2);
            assert.deepEqual(await paper.evaluate(el => [el.scrollLeft, el.scrollTop]), position);
            await press(reader.getByRole("button", { name: "Previous page" }));
            await waitForPage(1);
            assert(await paper.evaluate(el => el.scrollTop === 0 && el.scrollLeft === 0));
            assert(await reader.getByRole("button", { name: "Previous page" }).isDisabled());
            if (!device) {
                await checkSourcePage(1);
                await copyInk([281.3, 434], [308, 434], "shop");
                await copyInk([55, 294.5], [55, 193.5], "CAREER HIGHLIGHTS");
                await reader.getByLabel("Page view").selectOption("width");
                await copyInk([74.4, 247], [282.8, 263], "• Built AWS imports that match partner records to existing MongoDB accounts and detect duplicates across different file formats.");
                await checkSidePager();
            }
            await reader.getByLabel("Page view").selectOption("page");
            assert(await paper.evaluate(el => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1));
            if (device) {
                const closeBox = await reader.getByRole("button", { name: "Close preview" }).boundingBox();
                const downloadBox = await reader.getByRole("link", { name: "Download", exact: true }).boundingBox();
                assert.ok(Math.abs(closeBox.y - downloadBox.y) <= 1, "file actions and close share a row");
                const bounds = await reader.locator(".resume-tools").boundingBox();
                assert(bounds.y >= 0 && bounds.y + bounds.height <= viewport.height + 1);
                assert(await reader.evaluate(el => el.scrollWidth <= el.clientWidth));
                for (const el of await reader.locator(".resume-tools button, .resume-tools select").all()) {
                    const box = await el.boundingBox();
                    assert(box.height >= 44 && box.width >= 44, `Touch target ${await el.evaluate(e => e.outerHTML)} is ${box.width}×${box.height}`);
                }
            }
            await press(reader.getByRole("button", { name: "Both pages" }));
            await press(reader.getByRole("button", { name: "Page 1 Career highlights" }));
            await waitForPage(1);
            if (device) {
                const cdp = process.env.PLOSCA_BROWSER === "chrome" ? await context.newCDPSession(page) : null;
                // Chromium uses trusted touch input; WebKit exercises the same gesture handler using PointerEvents.
                const gesture = async (dx, dy, { cancel = false, twoFingers = false, fromEdge = false, fromText = false } = {}) => {
                    const box = await paper.boundingBox();
                    const word = fromText && await paper.locator(".resume-line span").first().boundingBox();
                    const x = word ? Math.round(word.x + word.width / 2) : fromEdge ? 16 : Math.round(box.x + box.width / 2);
                    const y = word ? Math.round(word.y + word.height / 2) : await paper.evaluate((el, x) => {
                        const rect = el.getBoundingClientRect();
                        for (let y = Math.round(rect.top + rect.height * .55); y < rect.bottom - 10; y++) {
                            const blank = offset => {
                                const hit = document.elementFromPoint(x, y + offset);
                                return el.contains(hit) && !hit.closest(".resume-line");
                            };
                            if (blank(-2) && blank(0) && blank(2)) return y;
                        }
                        throw new Error("No visible whitespace for swipe");
                    }, x);
                    if (cdp && !cancel && !twoFingers && !fromEdge) {
                        const send = (type, touchPoints) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
                        await send("touchStart", [{ x, y }]);
                        for (let step = 1; step <= 8; step++) {
                            await send("touchMove", [{ x: Math.round(x + dx * step / 8), y: Math.round(y + dy * step / 8) }]);
                        }
                        // Pause before ending the drag so it does not start an inertial fling.
                        await new Promise(resolve => setTimeout(resolve, 150));
                        await send("touchEnd", []);
                        return;
                    }
                    await paper.evaluate((el, { x, y, dx, dy, cancel, twoFingers }) => {
                        const target = document.elementFromPoint(x, y);
                        const dispatch = (type, clientX, clientY, id = 1) => target.dispatchEvent(new PointerEvent(type, {
                            bubbles: true, pointerType: "touch", isPrimary: id === 1,
                            pointerId: id, clientX, clientY,
                        }));
                        dispatch("pointerdown", x, y);
                        if (twoFingers) dispatch("pointerdown", x + 24, y, 2);
                        if (cancel) dispatch("pointercancel", x, y);
                        dispatch("pointerup", x + dx, y + dy);
                    }, { x, y, dx, dy, cancel, twoFingers });
                };
                assert.equal(await paper.evaluate(el => getComputedStyle(el).touchAction), "pan-y pinch-zoom");
                await paper.locator(".resume-line span").first().waitFor();
                await gesture(-90, 0, { fromText: true });
                await waitForPage(2);
                await gesture(90, 0);
                await waitForPage(1);
                await paper.locator(".resume-line").first().evaluate(line => {
                    const range = document.createRange();
                    range.selectNodeContents(line);
                    getSelection().removeAllRanges();
                    getSelection().addRange(range);
                });
                await gesture(-90, 0);
                await waitForPage(1);
                await page.evaluate(() => getSelection().removeAllRanges());
                await gesture(-80, -110);
                await waitForPage(1);
                if (cdp) {
                    // In a short viewport the document overflows, and a real vertical drag scrolls it.
                    if (await paper.evaluate(el => el.scrollHeight > el.clientHeight + 20)) {
                        await gesture(0, -100);
                        await page.waitForFunction(() => document.querySelector(".resume-paper").scrollTop > 0);
                        await waitForPage(1);
                    }
                }
                await gesture(-30, 0);
                await waitForPage(1);
                await gesture(-100, 0, { cancel: true });
                await waitForPage(1);
                await gesture(-100, 0, { twoFingers: true });
                await waitForPage(1);
                await gesture(100, 0);
                await waitForPage(1);
                await gesture(-100, 0);
                await waitForPage(2);
                await gesture(100, 0, { fromEdge: true });
                await waitForPage(2);
                await gesture(-100, 0);
                await waitForPage(2);
                await reader.getByLabel("Page view").selectOption("larger");
                assert.equal(await paper.evaluate(el => getComputedStyle(el).touchAction), "auto");
                await gesture(-100, 0);
                if (cdp) await page.waitForFunction(() => document.querySelector(".resume-paper").scrollLeft > 0);
                await gesture(100, 0);
                await waitForPage(2);
                await reader.getByLabel("Page view").selectOption("page");
                await gesture(100, 0);
                await waitForPage(1);
                await press(reader.getByRole("button", { name: "Next page" }));
                await waitForPage(2);
                await press(reader.getByRole("button", { name: "Close preview" }));
            } else {
                await page.keyboard.press("ArrowRight");
                await waitForPage(2);
                await page.keyboard.press("Escape");
            }
            await reader.waitFor({ state: "hidden" });
            await waitForFocus(trigger);
            assert(Math.abs(await page.evaluate(() => window.scrollY) - scroll) <= 2);
            if (!device) {
                await page.keyboard.press("Enter");
                await waitForPage(1);
                await page.keyboard.press("Escape");
            }
            await press(connect);
            await reader.waitFor();
            await reader.locator(".resume-heading").click();
            assert.ok(await reader.isVisible(), "clicks inside the frame keep the preview open");
            if (device) {
                await press(reader.getByRole("button", { name: "Both pages" }));
                await reader.locator(".resume-sheet").first().waitFor();
                await page.touchscreen.tap(3, 3);
            }
            else await page.mouse.click(3, 3);
            await reader.waitFor({ state: "hidden" });
            await waitForFocus(connect);
            if (!device) {
                await trigger.click();
                await waitForPage(1);
                const frame = await reader.boundingBox();
                await page.mouse.move(frame.x + 12, frame.y + 12);
                await page.mouse.down();
                await page.mouse.move(3, 3);
                await page.mouse.up();
                assert.ok(await reader.isVisible(), "dragging out of the reader must not dismiss it");
                await page.mouse.click(3, 3);
                await reader.waitFor({ state: "hidden" });
                await waitForFocus(trigger);
                // Re-hovering after closing the modal via backdrop must immediately show the hover preview.
                await trigger.hover();
                await hover.waitFor({ state: "visible" });
                // Clicking 2px inside the card-facing edge of Preview résumé while the hover card is open must still open the reader.
                const triggerBox = await trigger.boundingBox();
                const placement = await hover.getAttribute("data-placement");
                const edgeY = placement === "top" ? triggerBox.y + 2 : triggerBox.y + triggerBox.height - 2;
                await page.mouse.click(triggerBox.x + triggerBox.width / 2, edgeY);
                await reader.waitFor({ state: "visible" });
                await page.mouse.click(3, 3);
                await reader.waitFor({ state: "hidden" });
                await hover.waitFor({ state: "hidden" });
            }
            assert.deepEqual(errors, []);
            await context.close();
            console.log("PASS résumé overview and reader at " + viewport.width + "×" + viewport.height);
        }
        // A missing transcript must not strand someone in a blank reader.
        const missing = await browser.newContext({ ...devices["iPhone 13"] });
        await missing.route("https://analytico.plosca.ru/**", route => route.abort());
        await missing.route("**/resume-pages/text-2.json", route => route.abort());
        const recovered = await missing.newPage();
        await recovered.goto(baseURL + "/about");
        await recovered.locator(".resume-entry [data-previewable]").tap();
        await recovered.locator(".resume-text-status").waitFor();
        assert.equal(await recovered.getByLabel("Page view").inputValue(), "width");
        await recovered.locator(".resume-page[data-current] img").evaluate(img => img.decode());
        await missing.close();
        const plain = await browser.newContext({ javaScriptEnabled: false, acceptDownloads: true });
        const page = await plain.newPage();
        await page.goto(baseURL + "/about");
        assert.equal(await page.locator(".theme-toggle").isVisible(), false, "theme toggle stays hidden without JavaScript");
        const sources = page.getByRole("link", { name: "Preview résumé" });
        assert.equal(await sources.count(), 2);
        for (const link of await sources.all()) assert.equal(await link.getAttribute("href"), "/resume.pdf");
        const source = sources.first();
        await checkDownload(page, page.getByRole("link", { name: "Download PDF" }));
        const pdf = await plain.request.get(new URL(await source.getAttribute("href"), baseURL).href);
        assert.equal(pdf.status(), 200);
        assert.equal((await pdf.body()).subarray(0, 5).toString(), "%PDF-");
        console.log("PASS direct PDF, hidden theme toggle, and download without JavaScript");
        await plain.close();
    } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
