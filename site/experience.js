(() => {
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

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
