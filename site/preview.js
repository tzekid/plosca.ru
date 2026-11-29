(() => {
    const showDelayMs = 300;
    const hideDelayMs = 500;
    const cache = new Map();
    let activeAnchor = null;
    let pendingAnchor = null;
    let activeRequest = null;
    let showTimer = null;
    let hideTimer = null;
    let keyboardInput = false;
    let dismissedAnchor = null;

    const coarsePointer = () => window.matchMedia?.("(hover: none), (pointer: coarse)").matches === true;
    const target = () => document.getElementById("link-preview");

    const cancelShow = () => {
        if (showTimer !== null) window.clearTimeout(showTimer);
        showTimer = null;
        pendingAnchor = null;
    };

    const cancelHide = () => {
        if (hideTimer !== null) window.clearTimeout(hideTimer);
        hideTimer = null;
    };

    const cancelRequest = () => {
        activeRequest?.abort();
        activeRequest = null;
    };

    const hide = () => {
        cancelShow();
        cancelHide();
        cancelRequest();
        activeAnchor = null;
        const box = target();
        if (!box) return;
        box.hidden = true;
        box.removeAttribute("aria-busy");
        box.style.left = "";
        box.style.top = "";
        box.style.width = "";
    };

    const scheduleHide = () => {
        cancelHide();
        if (!activeAnchor) return;
        hideTimer = window.setTimeout(() => {
            hideTimer = null;
            const box = target();
            if (activeAnchor?.matches(":hover") ||
                box?.matches(":hover") ||
                activeAnchor === document.activeElement ||
                box?.contains(document.activeElement)) return;
            hide();
        }, hideDelayMs);
    };

    const position = () => {
        const box = target();
        if (!box || !activeAnchor?.isConnected) return hide();
        const anchorRect = activeAnchor.getBoundingClientRect();
        const margin = 16;
        const preferredWidth = box.classList.contains("resume-preview") ? 470
            : box.classList.contains("link-preview--article") ? 560
                : 420;
        box.style.width = `${Math.min(preferredWidth, window.innerWidth - margin * 2)}px`;
        const boxRect = box.getBoundingClientRect();
        const left = Math.min(
            Math.max(margin, anchorRect.left),
            window.innerWidth - boxRect.width - margin,
        );
        const below = anchorRect.bottom + margin;
        const top = below + boxRect.height <= window.innerHeight - margin
            ? below
            : Math.max(margin, anchorRect.top - boxRect.height - margin);
        box.style.left = `${left}px`;
        box.style.top = `${top}px`;
    };

    const install = (template, anchor) => {
        if (anchor !== activeAnchor) return;
        const replacement = template.content.firstElementChild?.cloneNode(true);
        if (!(replacement instanceof HTMLElement) || replacement.id !== "link-preview") {
            throw new Error("invalid preview fragment");
        }
        if (replacement.dataset.previewHref !== anchor.getAttribute("href")) {
            throw new Error("preview fragment does not match its link");
        }
        const box = target();
        if (!box) throw new Error("preview target is missing");
        box.replaceWith(replacement);
        replacement.hidden = false;
        replacement.removeAttribute("aria-busy");
        position();
    };

    const request = async (anchor) => {
        cancelShow();
        cancelHide();
        if (anchor === dismissedAnchor || document.querySelector("dialog:modal")) return;
        if (activeAnchor === anchor && !target()?.hidden) return;
        cancelRequest();
        activeAnchor = anchor;

        const source = anchor.dataset.previewSrc;
        if (!source) return hide();
        if (source.startsWith("#")) {
            install(document.getElementById(source.slice(1)), anchor);
            return;
        }
        const url = new URL(source, window.location.href);
        if (url.origin !== window.location.origin) return hide();

        const cached = cache.get(url.pathname);
        if (cached !== undefined) {
            try {
                install(cached, anchor);
            } catch (error) {
                console.error(error);
                hide();
            }
            return;
        }

        const controller = new AbortController();
        activeRequest = controller;
        const loadingTarget = target();
        if (loadingTarget) {
            loadingTarget.hidden = true;
            loadingTarget.setAttribute("aria-busy", "true");
        }
        try {
            const response = await fetch(url.pathname, {
                credentials: "same-origin",
                headers: { Accept: "text/html" },
                signal: controller.signal,
            });
            if (!response.ok) throw new Error(`preview request failed: ${response.status}`);
            const html = await response.text();
            const template = document.createElement("template");
            template.innerHTML = html.trim();
            cache.set(url.pathname, template);
            if (!controller.signal.aborted) install(template, anchor);
        } catch (error) {
            if (error?.name !== "AbortError" && anchor === activeAnchor) {
                console.error(error);
                hide();
            }
        } finally {
            if (activeRequest === controller) {
                activeRequest = null;
                target()?.removeAttribute("aria-busy");
            }
        }
    };

    const scheduleShow = (anchor) => {
        cancelShow();
        pendingAnchor = anchor;
        showTimer = window.setTimeout(() => {
            showTimer = null;
            const candidate = pendingAnchor;
            pendingAnchor = null;
            if (candidate !== anchor || !anchor.isConnected || coarsePointer() || !anchor.matches(":hover")) return;
            void request(anchor);
        }, showDelayMs);
    };

    document.addEventListener("pointerover", (event) => {
        const element = event.target instanceof Element ? event.target : null;
        if (element?.id === "link-preview" || element?.closest("#link-preview")) {
            cancelHide();
            return;
        }
        const anchor = element?.closest("a[data-previewable][data-preview-src]");
        if (!anchor || coarsePointer() || anchor.contains(event.relatedTarget)) return;
        if (anchor === activeAnchor) {
            cancelHide();
            return;
        }
        scheduleShow(anchor);
    });

    document.addEventListener("pointerout", (event) => {
        const element = event.target instanceof Element ? event.target : null;
        const related = event.relatedTarget instanceof Node ? event.relatedTarget : null;
        const box = element?.id === "link-preview" ? element : element?.closest("#link-preview");
        if (box) {
            if (related && (box.contains(related) || activeAnchor?.contains(related))) return;
            scheduleHide();
            return;
        }
        const anchor = element?.closest("a[data-previewable][data-preview-src]");
        if (!anchor || (related && anchor.contains(related))) return;
        if (anchor === dismissedAnchor) dismissedAnchor = null;
        if (anchor === pendingAnchor) cancelShow();
        if (anchor !== activeAnchor) return;
        if (related && target()?.contains(related)) {
            cancelHide();
            return;
        }
        scheduleHide();
    });

    document.addEventListener("focusin", (event) => {
        const element = event.target instanceof Element ? event.target : null;
        if (element?.id === "link-preview" || element?.closest("#link-preview")) {
            cancelHide();
            return;
        }
        const anchor = element?.closest("a[data-previewable][data-preview-src]");
        if (anchor && keyboardInput) void request(anchor);
    });

    document.addEventListener("focusout", (event) => {
        const element = event.target instanceof Element ? event.target : null;
        const related = event.relatedTarget instanceof Node ? event.relatedTarget : null;
        if (element?.id === "link-preview" || element?.closest("#link-preview")) {
            if (related && (target()?.contains(related) || activeAnchor?.contains(related))) return;
            scheduleHide();
            return;
        }
        if (event.target === dismissedAnchor) dismissedAnchor = null;
        if (event.target === activeAnchor && !(related && target()?.contains(related))) scheduleHide();
    });

    document.addEventListener("keydown", (event) => {
        keyboardInput = true;
        if (event.key === "Escape") {
            if (activeAnchor && target()?.classList.contains("resume-preview")) {
                dismissResumePeek();
            } else {
                hide();
            }
        }
    });
    document.addEventListener("pointerdown", (event) => {
        keyboardInput = false;
        cancelShow();
        const element = event.target instanceof Element ? event.target : null;
        if (element?.closest(".link-preview__close")) {
            event.preventDefault();
            hide();
        } else if (!element?.closest("#link-preview") && !element?.closest("a[data-previewable]")) {
            hide();
        }
    });

    const dismissResumePeek = () => {
        const anchor = activeAnchor;
        const restoreFocus = target()?.contains(document.activeElement);
        hide();
        dismissedAnchor = anchor;
        if (restoreFocus) anchor?.focus({ preventScroll: true });
    };

    const viewportChanged = () => {
        if (activeAnchor === document.activeElement) {
            position();
            return;
        }
        hide();
    };
    window.addEventListener("scroll", viewportChanged, { passive: true });
    window.addEventListener("resize", viewportChanged);
    window.addEventListener("blur", hide);

    const reader = document.getElementById("resume-reader");
    if (!reader) return;
    const triggers = document.querySelectorAll('a[data-preview-src="#resume-preview"]');
    let opener;
    const overview = document.getElementById("resume-preview").content.firstElementChild;
    const paper = reader.querySelector(".resume-paper");
    const image = paper.querySelector("img");
    const tools = reader.querySelector(".resume-tools");
    const scale = tools.querySelector("select");
    const previous = tools.querySelector('[data-step="-1"]');
    const next = tools.querySelector('[data-step="1"]');
    let pageIndex = 0;

    // Use the same authored overview in the hover card and the modal.
    // Keep its images inside the template until the first explicit open.
    const openReader = anchor => {
        if (reader.open) return;
        opener = anchor || opener || triggers[0];
        if (!opener) return;
        if (!reader.querySelector(".resume-sheets")) {
            const clone = overview.cloneNode(true);
            reader.prepend(...clone.children);
        }
        hide();
        dismissedAnchor = opener;
        showOverview();
        reader.showModal();
        const first = keyboardInput ? reader.querySelector(".resume-sheet") : reader.querySelector(".resume-heading");
        if (!keyboardInput) first.tabIndex = -1;
        first.focus({ preventScroll: true });
    };

    function showOverview() {
        reader.classList.remove("reading");
        paper.hidden = tools.hidden = true;
        reader.querySelector(".resume-sheets").hidden = false;
        const actions = reader.querySelector(".resume-actions");
        actions.hidden = false;
        const files = reader.querySelector(".resume-files");
        if (opener) files.querySelector("a[target]").href = opener.href;
        actions.prepend(files);
    }

    function showPage(index) {
        const cards = reader.querySelectorAll(".resume-sheet");
        if (!cards[index]) return;
        const wasReading = !paper.hidden;
        pageIndex = index;
        const card = cards[index];
        const files = reader.querySelector(".resume-files");
        reader.querySelector(".resume-close").before(files);
        if (opener) files.querySelector("a[target]").href = opener.href + "#page=" + (index + 1);
        reader.querySelector(".resume-sheets").hidden = true;
        reader.querySelector(".resume-actions").hidden = true;
        paper.hidden = tools.hidden = false;
        reader.classList.add("reading");
        if (!wasReading) scale.value = "width";
        paper.dataset.scale = scale.value;
        // The selected thumbnail is already available even on a slow connection.
        image.src = card.querySelector("img").src;
        const fullPage = new Image();
        fullPage.onload = () => {
            if (reader.open && pageIndex === index) image.src = fullPage.src;
        };
        fullPage.src = card.dataset.image;
        image.alt = "Page " + (index + 1) + ". " + card.querySelector("span").textContent + ".";
        paper.scrollTo(0, 0);
        tools.querySelector("output").textContent = (index + 1) + " / " + cards.length;
        const active = document.activeElement;
        previous.disabled = index === 0;
        next.disabled = index === cards.length - 1;
        if (!wasReading) paper.focus({ preventScroll: true });
        else if (active === next && next.disabled) previous.focus({ preventScroll: true });
        else if (active === previous && previous.disabled) next.focus({ preventScroll: true });
    }

    for (const trigger of triggers) {
        trigger.setAttribute("aria-haspopup", "dialog");
        trigger.setAttribute("aria-controls", reader.id);
        trigger.addEventListener("click", event => {
            if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            openReader(trigger);
        });
    }
    document.addEventListener("click", event => {
        const control = event.target.closest(".resume-preview button");
        if (!control) return;
        if (control.matches(".resume-close")) {
            if (reader.open) reader.close();
            else dismissResumePeek();
        } else if (control.hasAttribute("data-page")) {
            openReader(activeAnchor);
            showPage(Number(control.dataset.page) - 1);
        } else if (control.hasAttribute("data-step")) {
            showPage(pageIndex + Number(control.dataset.step));
        } else if (control.matches(".resume-both")) {
            showOverview();
            reader.querySelectorAll(".resume-sheet")[pageIndex].focus({ preventScroll: true });
        }
    });
    scale.addEventListener("change", () => {
        paper.dataset.scale = scale.value;
        paper.scrollTo(0, 0);
    });
    reader.addEventListener("keydown", event => {
        if (paper.hidden || event.target === scale || event.altKey || event.ctrlKey || event.metaKey) return;
        // At enlarged sizes the arrow keys pan the document.
        if (event.target === paper && paper.scrollWidth > paper.clientWidth) return;
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        showPage(pageIndex + (event.key === "ArrowRight" ? 1 : -1));
    });
    const onBackdrop = event => {
        if (event.target !== reader) return false;
        const bounds = reader.getBoundingClientRect();
        return event.clientX < bounds.left || event.clientX >= bounds.right ||
            event.clientY < bounds.top || event.clientY >= bounds.bottom;
    };
    let pressedBackdrop = false;
    reader.addEventListener("pointerdown", event => {
        pressedBackdrop = event.isPrimary && event.button === 0 && onBackdrop(event);
    });
    reader.addEventListener("pointercancel", () => { pressedBackdrop = false; });
    reader.addEventListener("click", event => {
        if (pressedBackdrop && onBackdrop(event)) reader.close();
        pressedBackdrop = false;
    });
    reader.addEventListener("close", () => {
        if (reader.open) return;
        dismissedAnchor = opener && (opener.matches(":hover") || keyboardInput) ? opener : null;
        hide();
        opener?.focus({ preventScroll: true });
    });
})();
