(() => {
    const toggle = document.getElementById("nav");
    const navigation = document.getElementById("primary-navigation");
    const mobile = window.matchMedia("(max-width: 864px)");
    const background = [document.querySelector("main"), document.querySelector(".logo"), document.querySelector(".theme-toggle")];
    const links = Array.from(navigation.querySelectorAll("a"));
    const currentLink = navigation.querySelector('[aria-current="page"]');
    let keyboardInput = false;

    document.addEventListener("pointerdown", () => { keyboardInput = false; }, true);

    const clearMenuFocus = () => {
        const focused = document.activeElement;
        if (focused === toggle || navigation.contains(focused)) focused.blur();
    };

    const sync = () => {
        const open = mobile.matches && toggle.checked;
        background.forEach(element => { element.inert = open; });
        toggle.setAttribute("aria-expanded", String(open));
    };

    const close = () => {
        toggle.checked = false;
        sync();
        clearMenuFocus();
    };

    toggle.addEventListener("change", () => {
        sync();
        if (keyboardInput) {
            const target = toggle.checked ? currentLink || links[0] : toggle;
            target.focus({ preventScroll: true });
        } else {
            clearMenuFocus();
        }
    });

    document.addEventListener("keydown", (event) => {
        keyboardInput = true;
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
    window.addEventListener("pageshow", (event) => {
        const returning = event.persisted || performance.getEntriesByType("navigation").some(entry => entry.type === "back_forward");
        if (returning) close();
        else sync();
    });
    mobile.addEventListener("change", () => {
        if (!mobile.matches) toggle.checked = false;
        sync();
    });
    sync();
})();
