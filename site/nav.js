(() => {
    const toggle = document.getElementById("nav");
    // The native checkbox and label already work before this script or without it.
    // Keep the checked state if a visitor opened the menu during loading.
    const label = toggle.labels[0];
    const button = document.createElement("button");
    button.type = "button";
    button.className = label.className;
    button.setAttribute("aria-label", toggle.getAttribute("aria-label"));
    button.setAttribute("aria-controls", toggle.getAttribute("aria-controls"));
    button.append(...label.childNodes);
    const navigation = document.getElementById("primary-navigation");
    navigation.before(button);
    label.remove();
    toggle.hidden = true;
    const mobile = window.matchMedia("(max-width: 864px)");
    const background = [document.querySelector(".skip-to-content"), document.querySelector("main"), document.querySelector(".logo"), document.querySelector(".theme-toggle")];
    const links = Array.from(navigation.querySelectorAll("a"));
    const currentLink = navigation.querySelector('[aria-current="page"]');
    let keyboardInput = false;

    document.addEventListener("pointerdown", () => { keyboardInput = false; }, true);

    const clearMenuFocus = () => {
        const focused = document.activeElement;
        if (focused === button || navigation.contains(focused)) focused.blur();
    };

    const sync = () => {
        const open = mobile.matches && toggle.checked;
        background.forEach(element => { element.inert = open; });
        button.setAttribute("aria-expanded", String(open));
    };

    const close = () => {
        toggle.checked = false;
        sync();
        clearMenuFocus();
    };

    button.addEventListener("click", () => {
        toggle.checked = !toggle.checked;
        sync();
        if (keyboardInput) {
            const target = toggle.checked ? currentLink || links[0] : button;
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
            button.focus({ preventScroll: true });
        } else if (event.key === "Tab") {
            event.preventDefault();
            const controls = [button, ...links];
            const current = controls.indexOf(document.activeElement);
            const next = (current + (event.shiftKey ? -1 : 1) + controls.length) % controls.length;
            controls[next].focus({ preventScroll: true });
        }
    });

    navigation.addEventListener("click", (event) => {
        if (event.target.closest("a") || (mobile.matches && toggle.checked)) close();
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
