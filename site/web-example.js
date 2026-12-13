// The initial responses are the writer's actual output. Mirror html.text
// on edits, keeping the visitor's title in text nodes throughout.
(() => {
    const controls = document.querySelector(".title-input");
    const input = controls.querySelector("input");
    const entities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
    const utf8 = new TextEncoder();
    const response = document.querySelector(".response-view");
    const sources = response.querySelectorAll("pre code");

    function render() {
        const title = input.value;
        const encoded = title.replace(/[&<>"'\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, c =>
            entities[c] || "&#x" + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0") + ";");
        for (const name of document.querySelectorAll("[data-title]")) name.textContent = title;
        for (const snippet of document.querySelectorAll("[data-escaped]")) snippet.textContent = encoded;
        response.querySelectorAll("[data-size]").forEach((size, index) => {
            size.textContent = utf8.encode(sources[index].textContent).length;
        });
    }

    input.addEventListener("input", render);
    controls.querySelector("button").addEventListener("click", () => {
        input.value = input.defaultValue;
        render();
        input.focus();
    });
    controls.hidden = false;
    document.querySelector(".edit-hint").hidden = false;
    render();
})();
