(() => {
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

    const revealProject = () => {
        const target = document.getElementById(location.hash.slice(1));
        const period = target?.closest("details.timeline-item");
        if (!period || !target.matches(".timeline-project")) return;
        period.open = true;
        target.scrollIntoView({ block: "start", behavior: "instant" });
    };
    window.addEventListener("hashchange", revealProject);
    if (location.hash) revealProject();

    const periods = [...document.querySelectorAll(".experience-timeline .timeline-item")];
    const display = document.getElementById("experience-display");
    display.hidden = false;
    const syncDisplay = () => {
        display.textContent = periods.every(period => period.open) ? "Collapse all" : "Expand all";
        if (periods.every(period => !period.open)) {
            for (const period of periods) period.setAttribute("name", "experience");
        }
    };
    display.addEventListener("click", () => {
        const expand = !periods.every(period => period.open);
        for (const period of periods) {
            if (expand) period.removeAttribute("name");
            period.open = expand;
        }
        syncDisplay();
    });

    periods.forEach(period => {
        period.addEventListener("toggle", syncDisplay);
        const summary = period.querySelector("summary");
        summary.addEventListener("click", event => {
            if (period.open || !period.hasAttribute("name") || event.defaultPrevented) return;
            event.preventDefault();

            const before = summary.getBoundingClientRect().top;
            period.open = true;

            // Pin the clicked header while the previous period collapses.
            const shift = summary.getBoundingClientRect().top - before;
            window.scrollTo({ top: window.scrollY + shift, behavior: "auto" });
            summary.scrollIntoView({
                block: "start",
                behavior: reducedMotion.matches ? "auto" : "smooth",
            });
        });
    });

    let printSnapshot = null;
    const enterPrint = () => {
        if (printSnapshot) return;
        printSnapshot = periods.map(period => ({ open: period.open, name: period.getAttribute("name") }));
        for (const period of periods) {
            period.removeAttribute("name");
            period.open = true;
        }
    };
    const exitPrint = () => {
        if (!printSnapshot) return;
        periods.forEach((period, index) => {
            const state = printSnapshot[index];
            period.open = state.open;
            if (state.name !== null) period.setAttribute("name", state.name);
            else period.removeAttribute("name");
        });
        printSnapshot = null;
        syncDisplay();
    };
    window.addEventListener("beforeprint", enterPrint);
    window.addEventListener("afterprint", exitPrint);
    const printMedia = window.matchMedia("print");
    const onPrintMedia = event => (event.matches ? enterPrint() : exitPrint());
    if (printMedia.addEventListener) printMedia.addEventListener("change", onPrintMedia);
    else if (printMedia.addListener) printMedia.addListener(onPrintMedia);
})();
