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

    document.querySelectorAll(".experience-timeline .timeline-item").forEach(period => {
        const summary = period.querySelector("summary");
        summary.addEventListener("click", event => {
            if (period.open || event.defaultPrevented) return;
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
})();
