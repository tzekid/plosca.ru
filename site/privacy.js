// The Full collector for this site asks everyone. Until a grant it counts
// page views in Lite, without a persistent visitor or a replay.
(() => {
    const tracker = document.querySelector("script[data-site]");
    const prefix = "analytico:" + tracker.dataset.site + ":";
    const restricted = navigator.globalPrivacyControl === true || navigator.doNotTrack === "1";
    function stored(key) {
        try { return localStorage.getItem(prefix + key); } catch { return null; }
    }

    // Before the policy change an automatic ID could be created without a
    // choice. Don't send it on the first request or reuse it on acceptance.
    if (stored("consent") === "auto") {
        try {
            for (const key of ["visitor", "session", "replay", "click", "arrival", "consent"]) {
                localStorage.removeItem(prefix + key);
            }
        } catch { /* The collector also strips unconsented IDs. */ }
    }

    function savedChoice() {
        if (restricted || stored("consent") === "denied") return "denied";
        const timestamp = stored("visitor")?.split(".")[1];
        return stored("consent") === "granted" && Date.now() - Number(timestamp) < 395 * 86400000
            ? "granted" : null;
    }

    // A blocked tracker should never get in the way of reading.
    tracker.addEventListener("load", () => {
        if (!window.analytico?.consent) return;
        const buttons = `
            <div class="privacy-actions">
                <button type="button" value="denied">No, thanks</button>
                <button type="button" value="granted">Allow tracking</button>
            </div>`;
        const notice = document.createElement("aside");
        notice.className = "privacy-notice";
        notice.setAttribute("data-analytico-block", "");
        notice.setAttribute("aria-labelledby", "privacy-question");
        notice.innerHTML = `
            <div>
                <header>
                    <strong id="privacy-question">Can I track your visit?</strong>
                    <button class="privacy-more" type="button" aria-haspopup="dialog">Details</button>
                </header>
                <p>I count page views either way. To spot problems, I’d also like to see when you come back and replay your clicks and scrolling. What you type stays hidden.</p>
            </div>` + buttons;

        const dialog = document.createElement("dialog");
        dialog.className = "privacy-settings";
        dialog.setAttribute("data-analytico-block", "");
        dialog.setAttribute("aria-labelledby", "privacy-title");
        dialog.autofocus = true;
        dialog.innerHTML = `
            <header><h2 id="privacy-title">Site stats</h2>
                <button type="button" class="privacy-close" aria-label="Close privacy settings">×</button></header>
            <div class="privacy-copy">
                <p>I built <a href="/projects/analytico">Analytico</a> to see which pages people visit and where they get stuck. It runs on my own server. No ads or marketing.</p>
                <h3>Either way</h3>
                <p>I count page views and see where visitors came from, how far down the page they scroll and how quickly pages load. My server counts visitors afresh each day.</p>
                <h3>If you say yes</h3>
                <p>I save an ID in this browser for up to 13 months to recognise return visits. I can replay the sequence of clicks and scrolling during a visit. Your browser hides all text and anything you type before sending the recording. I keep recordings for up to 90 days.</p>
                <p>I can also see a map of where people click on each page.</p>
                <details>
                    <summary>What does “Stop tracking” do?</summary>
                    <p>I go back to basic stats. I stop recording your visits and using your ID to recognise you. Your browser keeps the old ID only for deletion requests. Earlier visits stay on the server and recordings still expire within 90 days.</p>
                </details>
                <p>Your browser saves your choice. You can change it anytime under Privacy settings at the bottom of the page. Questions? <a href="mailto:mircea@plosca.ru">Email me</a>.</p>
            </div>
            <footer><p class="privacy-status"></p>${buttons}</footer>`;

        const foot = document.createElement("footer");
        foot.className = "privacy-foot";
        foot.innerHTML = '<button type="button" aria-haspopup="dialog">Privacy settings</button>';
        const settings = foot.firstElementChild;
        const more = notice.querySelector(".privacy-more");
        const status = dialog.querySelector(".privacy-status");
        let choice = savedChoice();

        function render() {
            const full = choice === "granted";
            notice.hidden = Boolean(choice);
            status.textContent = restricted ? "Your browser asks me not to track you. Only basic stats are on."
                : !choice ? "Only basic stats are on for now."
                : full ? "You’ve allowed tracking." : "You’ve chosen basic stats only.";
            if (choice && choice !== savedChoice()) status.textContent += " This choice lasts for this page only.";
            dialog.querySelector("[value=denied]").textContent = full ? "Stop tracking" : choice ? "Keep basic stats" : "No, thanks";
            dialog.querySelector("[value=granted]").textContent = full ? "Keep tracking" : "Allow tracking";
            dialog.querySelector(".privacy-actions").hidden = restricted;
        }
        render();
        // The prompt belongs to the introduction. Let it scroll away with the
        // text so it never sits on top of a job, a diagram or a focused link.
        const title = document.querySelector("main h1");
        (title.closest(".home-top, .library-lead") || title.closest("header") || title).after(notice);
        // The tracker can finish loading while the mobile menu is open.
        foot.inert = document.querySelector("main").inert;
        document.body.append(foot, dialog);

        for (const button of [settings, more]) button.onclick = () => {
            render();
            dialog.showModal();
            dialog.querySelector("details").open = false;
            dialog.scrollTop = dialog.querySelector(".privacy-copy").scrollTop = 0;
        };
        dialog.querySelector(".privacy-close").onclick = () => dialog.close();
        dialog.addEventListener("click", event => {
            if (event.target !== dialog) return;
            const r = dialog.getBoundingClientRect();
            if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) dialog.close();
        });
        function focusAfterNotice() {
            const next = Array.from(document.querySelectorAll("main a[href], main button, main summary, main input"))
                .find(el => !notice.contains(el) && (notice.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) &&
                    el.tabIndex >= 0 && !el.disabled && el.getClientRects().length);
            (next || settings).focus();
        }
        for (const container of [notice, dialog]) {
            container.querySelector(".privacy-actions").onclick = event => {
                const value = event.target.value;
                if (!value || restricted) return;
                const moveFocus = !notice.hidden && event.detail === 0;
                window.analytico.consent(value);
                choice = value;
                dialog.close();
                render();
                if (moveFocus) focusAfterNotice();
            };
        }
        document.addEventListener("keydown", event => {
            if (event.key === "Escape" && notice.contains(document.activeElement)) {
                notice.hidden = true;
                focusAfterNotice();
            }
        });
        window.addEventListener("storage", event => {
            if (event.key !== prefix + "consent" && event.key !== null) return;
            const next = savedChoice();
            if (next === choice || restricted) return;
            if (next || choice === "granted") window.analytico.consent(next || "denied");
            choice = savedChoice();
            render();
        });
        window.addEventListener("pageshow", event => {
            if (!event.persisted) return;
            choice = savedChoice();
            render();
        });
    }, { once: true });
})();
