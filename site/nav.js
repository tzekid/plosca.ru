(() => {
    const toggle = document.getElementById("nav");
    const navigation = document.getElementById("primary-navigation");
    const mobile = window.matchMedia("(max-width: 864px)");
    const background = [document.querySelector("main"), document.querySelector(".logo"), document.querySelector(".theme-toggle")];
    const links = Array.from(navigation.querySelectorAll("a"));

    const sync = () => {
        const open = mobile.matches && toggle.checked;
        background.forEach(element => { element.inert = open; });
        toggle.setAttribute("aria-expanded", String(open));
    };

    const close = () => {
        toggle.checked = false;
        sync();
    };

    toggle.addEventListener("change", () => {
        sync();
        if (toggle.checked) links[0].focus({ preventScroll: true });
        else toggle.focus({ preventScroll: true });
    });

    document.addEventListener("keydown", (event) => {
        if (!mobile.matches || !toggle.checked) return;
        if (event.key === "Escape") {
            event.preventDefault();
            close();
            toggle.focus({ preventScroll: true });
        } else if (event.key === "Tab") {
            event.preventDefault();
            const controls = [toggle, ...links];
            const current = controls.indexOf(document.activeElement);
            const next = (current + (event.shiftKey ? -1 : 1) + controls.length) % controls.length;
            controls[next].focus({ preventScroll: true });
        }
    });

    navigation.addEventListener("click", (event) => {
        if (event.target.closest("a")) close();
    });

    // Reset before Safari saves a page and after it restores form controls.
    window.addEventListener("pagehide", close);
    window.addEventListener("pageshow", close);
    mobile.addEventListener("change", close);
    sync();
})();
