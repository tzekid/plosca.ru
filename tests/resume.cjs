// PLOSCA_BASE_URL=https://plosca.ru node tests/resume.cjs
const assert = require("node:assert/strict");
const { webkit, chromium, devices } = require("playwright");
const baseURL = process.env.PLOSCA_BASE_URL;
assert.ok(baseURL, "Set PLOSCA_BASE_URL to the site under test");

(async () => {
    const browser = process.env.PLOSCA_BROWSER === "chrome"
        ? await chromium.launch({ channel: "chrome" }) : await webkit.launch();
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
            const trigger = page.getByRole("link", { name: "Preview résumé" });
            const hover = page.locator("#link-preview");
            const reader = page.getByRole("dialog", { name: "Résumé preview" });
            const paper = reader.getByRole("region", { name: "Document page" });
            const press = control => device ? control.tap() : control.click();
            const waitForPage = async number => {
                await reader.getByText(number + " / 2", { exact: true }).waitFor();
                await page.waitForFunction(n => document.querySelector(".resume-paper img").src.endsWith("/page-" + n + ".jpg"), number);
                await paper.locator("img").evaluate(img => img.decode());
                assert.match(await paper.locator("img").getAttribute("src"), new RegExp("page-" + number + "\\.jpg$"));
                assert.equal(await paper.locator("img").evaluate(img => img.naturalWidth), 1800);
                assert.equal(await reader.getByRole("link", { name: "Open PDF" }).getAttribute("href"), baseURL + "/resume.pdf#page=" + number);
            };
            await trigger.scrollIntoViewIfNeeded();
            const scroll = await page.evaluate(() => window.scrollY);
            assert(!requests.some(p => p.startsWith("/resume-pages/") || p === "/resume.pdf"));
            if (!device) {
                await trigger.hover();
                await hover.locator(".resume-sheet img").last().evaluate(img => img.decode());
                assert(!requests.some(p => p.includes("/page-") || p === "/resume.pdf"));
                await press(hover.getByRole("button", { name: "Page 2 Projects & skills" }));
            } else {
                await press(trigger);
                await reader.getByRole("button", { name: "Page 2 Projects & skills" }).waitFor();
                assert(!requests.some(p => p.includes("/page-") || p === "/resume.pdf"));
                await press(reader.getByRole("button", { name: "Page 2 Projects & skills" }));
            }
            await waitForPage(2);
            assert(await reader.getByRole("button", { name: "Next page" }).isDisabled());
            await reader.getByLabel("Page size").selectOption("larger");
            assert(await paper.evaluate(el => el.scrollWidth >= el.clientWidth * 1.8));
            await paper.evaluate(el => el.scrollTo(el.scrollWidth, el.scrollHeight));
            assert(await paper.evaluate(el => el.scrollTop > 0 && el.scrollLeft > 0));
            await press(reader.getByRole("button", { name: "Previous page" }));
            await waitForPage(1);
            assert(await paper.evaluate(el => el.scrollTop === 0 && el.scrollLeft === 0));
            assert(await reader.getByRole("button", { name: "Previous page" }).isDisabled());
            await reader.getByLabel("Page size").selectOption("page");
            assert(await paper.evaluate(el => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1));
            if (device) {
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
                await press(reader.getByRole("button", { name: "Next page" }));
                await waitForPage(2);
                await press(reader.getByRole("button", { name: "Close preview" }));
            } else {
                await page.keyboard.press("ArrowRight");
                await waitForPage(2);
                await page.keyboard.press("Escape");
            }
            await reader.waitFor({ state: "hidden" });
            await page.waitForFunction(() => document.activeElement.id === "resume-trigger");
            assert(Math.abs(await page.evaluate(() => window.scrollY) - scroll) <= 2);
            if (!device) {
                await page.keyboard.press("Enter");
                await reader.getByRole("button", { name: "Expand preview" }).press("Enter");
                await waitForPage(1);
                await page.keyboard.press("Escape");
            }
            assert.deepEqual(errors, []);
            await context.close();
            console.log("PASS résumé overview and reader at " + viewport.width + "×" + viewport.height);
        }
        const plain = await browser.newContext({ javaScriptEnabled: false, acceptDownloads: true });
        const page = await plain.newPage();
        await page.goto(baseURL + "/about");
        const source = page.getByRole("link", { name: "Preview résumé" });
        assert.equal(await source.getAttribute("href"), "/resume.pdf");
        const [download] = await Promise.all([
            page.waitForEvent("download"),
            page.getByRole("link", { name: "Download résumé (PDF)", exact: true }).click(),
        ]);
        assert.equal(download.suggestedFilename(), "resume.pdf");
        const pdf = await plain.request.get(new URL(await source.getAttribute("href"), baseURL).href);
        assert.equal(pdf.status(), 200);
        assert.equal((await pdf.body()).subarray(0, 5).toString(), "%PDF-");
        console.log("PASS direct PDF and download without JavaScript");
        await plain.close();
    } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
