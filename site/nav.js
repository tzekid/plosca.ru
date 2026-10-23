(() => {
    const toggle = document.getElementById("nav");
    const navigation = document.getElementById("primary-navigation");

    const close = () => {
        toggle.checked = false;
    };

    navigation.addEventListener("click", (event) => {
        if (event.target.closest("a")) close();
    });

    // Reset before Safari saves a page and after it restores form controls.
    window.addEventListener("pagehide", close);
    window.addEventListener("pageshow", close);
})();
