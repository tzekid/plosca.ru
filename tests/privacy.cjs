// Run against a disposable Full Analytico site matching the public snippet.
// See README for the required site settings and allowed origins.
const assert = require("node:assert/strict");
const { chromium, webkit, devices } = require("playwright");
const base = process.env.PLOSCA_BASE_URL;
const collector = process.env.PLOSCA_TEST_COLLECTOR;
assert(base && /^http:\/\/127\.0\.0\.1:\d+$/.test(collector), "Set PLOSCA_BASE_URL and a loopback PLOSCA_TEST_COLLECTOR");

async function journey(browser, options, signal = "") {
    const context = await browser.newContext(options);
    if (signal) await context.addInitScript(key => {
        Object.defineProperty(navigator, key, { value: key === "doNotTrack" ? "1" : true });
    }, signal);
    const calls = [];
    const errors = [];
    let withdrawing = false;
    // Exercise the real tracker, consent decisions and recorder, keeping
    // all data (including tab closure beacons) out of production.
    await context.route("https://analytico.plosca.ru/**", async route => {
        const request = route.request();
        const { pathname, search } = new URL(request.url());
        const call = { pathname, withdrawing, records: pathname === "/e" ? request.postDataJSON().records : [] };
        calls.push(call);
        try {
            const response = await route.fetch({
                url: collector + pathname + search, headers: { ...request.headers(), origin: base, "x-forwarded-for": "198.51.100.27" }
            });
            // A final buffered chunk from the other tab can arrive after
            // withdrawal. The collector must refuse that old session.
            const revoked = (call.withdrawing || withdrawing) && pathname === "/r" && response.status() === 403 &&
                (await response.json()).error === "unknown_session";
            if (!response.ok() && !revoked) errors.push(pathname + " returned " + response.status());
            if (pathname === "/e") call.decision = await response.json();
            await route.fulfill({ response });
        } catch (error) {
            if (!error.message.includes("closed")) errors.push(error.message);
            await route.abort().catch(() => {});
        }
    });
    const page = await context.newPage();
    page.on("pageerror", e => errors.push(e.message));
    const hit = el => options.hasTouch ? el.tap() : el.click();
    const notice = page.locator(".privacy-notice");
    const dialog = page.locator(".privacy-settings");
    const settings = p => p.getByRole("button", { name: "Privacy settings", exact: true });
    const storage = () => page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith("analytico:")).map(k => k.split(":").pop()));
    const expectBasic = start => {
        for (const call of calls.slice(start)) {
            assert(!call.pathname.startsWith("/t/replay") && call.pathname !== "/r");
            assert(!call.decision?.replay);
            for (const r of call.records) assert(!r.visitor_id && !r.session_id);
        }
    };
    const visit = async (target, path) => {
        const response = target.waitForResponse(r => r.url() === "https://analytico.plosca.ru/e" &&
            r.request().postDataJSON().records.some(record => record.type === "page_view" && record.path === path));
        await Promise.all([response, target.goto(base + path)]);
    };
    try {
        await visit(page, "/");
        assert(calls.some(c => c.records.some(r => r.type === "page_view")));
        assert.deepEqual(await storage(), []);
        if (signal) {
            assert(!await notice.isVisible());
            await hit(settings(page));
            assert.match(await dialog.innerText(), /browser asks/);
            assert(!await dialog.locator("[value=granted]").isVisible());
            expectBasic(0);
            return;
        }

        await notice.waitFor();
        assert(await notice.evaluate(el => {
            const box = el.getBoundingClientRect();
            const work = document.querySelector(".directory-experience").getBoundingClientRect();
            const projects = document.querySelector(".directory-projects").getBoundingClientRect();
            const overlaps = r => box.left < r.right && box.right > r.left && box.top < r.bottom && box.bottom > r.top;
            return !overlaps(work) && !overlaps(projects) && getComputedStyle(el).position === "static";
        }), "A first visit keeps the job history and project links clear");
        assert.equal(await notice.locator("button[value]").count(), 2);
        for (const b of await notice.locator("button[value]").all()) {
            await b.scrollIntoViewIfNeeded();
            const box = await b.boundingBox();
            assert(box.height >= 44 && box.y >= 0 && box.y + box.height <= options.viewport.height);
        }
        await hit(notice.getByText("Details"));
        await dialog.waitFor();
        assert.match(await dialog.innerText(), /how far down the page/);
        assert.match(await dialog.innerText(), /90 days/);
        assert.match(await dialog.innerText(), /map of where people click/);
        await hit(dialog.locator("summary"));
        assert.match(await dialog.innerText(), /Earlier visits stay on the server/);
        await page.keyboard.press("Escape");
        assert(await notice.isVisible());
        await hit(notice.getByText("No, thanks"));
        assert.deepEqual(await storage(), ["consent"]);
        await visit(page, "/projects/analytico");
        assert(!await notice.isVisible());
        expectBasic(0);

        await hit(settings(page));
        const recorded = page.waitForResponse(r => r.url().startsWith("https://analytico.plosca.ru/r?") && r.status() === 204);
        await hit(dialog.locator("[value=granted]"));
        await recorded;
        assert((await storage()).includes("visitor"));
        assert(calls.some(c => c.decision?.replay));
        const second = await context.newPage();
        await visit(second, "/about");
        assert(!await second.locator(".privacy-notice").isVisible());
        await hit(settings(second));
        assert.match(await second.locator(".privacy-status").innerText(), /allowed tracking/);
        withdrawing = true;
        // Wait for this withdrawal to reach the collector. The other tab
        // can still have outstanding images and background measurements.
        const refused = second.waitForResponse(r => r.url().endsWith("/e") &&
            r.request().postDataJSON().records.some(record => record.type === "consent" && record.state === "denied"));
        await hit(second.locator(".privacy-settings [value=denied]"));
        const decision = await (await refused).json();
        assert.equal(decision.upgrade, "never");
        assert.equal(decision.drop_state, "denied");
        await page.bringToFront();
        await page.waitForFunction(() => document.querySelector(".privacy-status").textContent.includes("basic stats"));
        assert(!(await storage()).includes("visitor"));
        assert(!(await storage()).includes("session"));
        assert((await storage()).includes("withdrawn"), "Withdrawn ID kept separately for deletion requests");
        await second.close();
        withdrawing = false;
        const start = calls.length;
        await visit(page, "/projects/typer");
        await visit(page, "/about");
        assert(!await notice.isVisible());
        expectBasic(start);
        assert(calls.slice(start).some(c => c.records.some(r => r.type === "page_view" && r.consent_mode === "denied")));

        // The old site assigned an automatic ID. An upgrade must ask again
        // without using the ID, even on the first visit to an article.
        const old = await page.evaluate(() => {
            const prefix = "analytico:" + document.querySelector("script[data-site]").dataset.site + ":";
            const id = crypto.randomUUID();
            localStorage.setItem(prefix + "consent", "auto");
            localStorage.setItem(prefix + "visitor", id + "." + Date.now());
            return id;
        });
        await visit(page, "/hello_world");
        await notice.waitFor();
        await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
        assert(await notice.evaluate(el =>
            el.scrollWidth <= el.clientWidth + 1 &&
            el.firstElementChild.clientWidth >= el.clientWidth * .4
        ), "enlarged consent copy stays readable in a narrow article column");
        await hit(notice.getByText("Details"));
        assert(await dialog.locator(".privacy-copy").evaluate(el => el.clientHeight > 90));
        await page.keyboard.press("Escape");
        await page.evaluate(() => { document.documentElement.style.fontSize = ""; });
        await visit(page, "/projects/xvid");
        await notice.waitFor();
        expectBasic(start);
        const accepted = page.waitForResponse(r => r.url().endsWith("/e") &&
            r.request().postDataJSON().records.some(record => record.state === "granted"));
        await hit(notice.locator("[value=granted]"));
        assert((await (await accepted).json()).replay);
        assert(!calls.some(c => c.records.some(r => r.visitor_id === old)));
        await visit(page, "/");
        assert(!await notice.isVisible());
    } finally {
        // Keep the disposable collector route alive through tab closure. A
        // close beacon can still be using its response when the page exits.
        try {
            await Promise.all(context.pages().map(tab => tab.close()));
            await context.unrouteAll({ behavior: "wait" });
        } finally {
            await context.close();
        }
        assert.deepEqual(errors, []);
    }
}
(async () => {
    for (const engine of [chromium, webkit]) {
        const browser = await engine.launch(engine === chromium ? { channel: "chrome" } : {});
        try {
            const phone = { ...devices["iPhone 13"], viewport: { width: 390, height: 844 } };
            await journey(browser, { viewport: { width: 1440, height: 900 } });
            await journey(browser, { ...phone, colorScheme: "dark" });
            await journey(browser, phone, "globalPrivacyControl");
            await journey(browser, phone, "doNotTrack");
            console.log("PASS", engine.name(), "basic stats, explicit grant, replay, cross-tab withdrawal, GPC and DNT");
        } finally { await browser.close(); }
    }
})().catch(err => { console.error(err); process.exitCode = 1; });
