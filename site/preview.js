(() => {
    const COLD_SHOW_MS = 280;
    const SOURCE_SHOW_MS = 460;
    const WARM_SHOW_MS = 80;
    const WARM_WINDOW_MS = 600;
    const HIDE_GRACE_MS = 140;
    const EXIT_MS = 110;
    const TRIGGER_SELECTOR = "a[data-previewable][data-preview-note], a[data-previewable][data-preview-src]";

    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)");

    let activeAnchor = null;
    let activeBox = null;
    let activeMode = null; // "pointer" | "focus"
    let pendingAnchor = null;
    let showTimer = null;
    let hideTimer = null;
    let exitTimer = null;
    let exitingBox = null;
    let lastClosedAt = -Infinity;
    let keyboardInput = false;
    let dismissedPointerAnchor = null;
    let focusOpenedAnchor = null;
    let dismissedFocusAnchor = null;
    let scrollDismissed = false;
    let scrollDismissOrigin = null;
    let activeCorridor = null;
    let selectingInside = false;
    let lastPointer = null;

    const clamp = (value, min, max) => Math.min(Math.max(value, min), max);
    const isNoteBox = box => Boolean(box?.classList.contains("link-preview--note"));
    const isReducedMotion = () => reducedMotion?.matches === true;

    const clearShowTimer = () => {
        if (showTimer !== null) window.clearTimeout(showTimer);
        showTimer = null;
        pendingAnchor = null;
    };

    const clearHideTimer = () => {
        if (hideTimer !== null) window.clearTimeout(hideTimer);
        hideTimer = null;
    };

    const finalizeExit = () => {
        if (exitTimer !== null) window.clearTimeout(exitTimer);
        exitTimer = null;
        if (!exitingBox) return;
        const box = exitingBox;
        exitingBox = null;
        box.hidden = true;
        delete box.dataset.open;
        delete box.dataset.instant;
        delete box.dataset.placement;
        delete box.dataset.compact;
        box.style.left = "";
        box.style.top = "";
        box.style.width = "";
        box.style.visibility = "";
    };

    const resetBoxImmediately = box => {
        if (!box) return;
        if (box === exitingBox) {
            if (exitTimer !== null) window.clearTimeout(exitTimer);
            exitTimer = null;
            exitingBox = null;
        }
        box.hidden = true;
        delete box.dataset.open;
        delete box.dataset.instant;
        delete box.dataset.placement;
        delete box.dataset.compact;
        box.style.left = "";
        box.style.top = "";
        box.style.width = "";
        box.style.visibility = "";
    };

    const hide = (instant = false) => {
        clearShowTimer();
        clearHideTimer();
        const box = activeBox;
        activeAnchor = null;
        activeBox = null;
        activeMode = null;
        activeCorridor = null;
        if (!box) return;
        lastClosedAt = performance.now();

        if (!instant && isNoteBox(box) && !isReducedMotion()) {
            finalizeExit();
            exitingBox = box;
            delete box.dataset.instant;
            delete box.dataset.open;
            exitTimer = window.setTimeout(finalizeExit, EXIT_MS);
            return;
        }
        resetBoxImmediately(box);
    };

    const restoreFocusedIfEligible = () => {
        const focused = document.activeElement instanceof Element
            ? document.activeElement.closest(TRIGGER_SELECTOR)
            : null;
        if (
            focused &&
            focused === focusOpenedAnchor &&
            focused !== dismissedFocusAnchor &&
            !document.querySelector("dialog:modal")
        ) {
            open(focused, "focus");
            return activeAnchor === focused && Boolean(activeBox && !activeBox.hidden);
        }
        return false;
    };

    const pointerInCorridor = () => {
        if (!activeCorridor || !lastPointer) return false;
        const { left, right, top, bottom } = activeCorridor;
        return lastPointer.x >= left && lastPointer.x <= right &&
            lastPointer.y >= top && lastPointer.y <= bottom;
    };

    const scheduleHide = () => {
        clearHideTimer();
        if (!activeAnchor || !activeBox) return;
        hideTimer = window.setTimeout(() => {
            hideTimer = null;
            if (!activeAnchor || !activeBox || selectingInside) return;
            if (
                activeAnchor.matches(":hover") ||
                activeBox.matches(":hover") ||
                pointerInCorridor() ||
                (activeMode === "focus" && activeAnchor === document.activeElement) ||
                activeBox.contains(document.activeElement)
            ) {
                return;
            }
            if (activeMode === "pointer" && restoreFocusedIfEligible()) return;
            hide(false);
        }, HIDE_GRACE_MS);
    };

    const getTopInset = () => {
        let inset = 12;
        const nav = document.querySelector(".nav");
        if (nav) {
            const style = window.getComputedStyle(nav);
            if (style.position === "fixed" || style.position === "sticky") {
                const rect = nav.getBoundingClientRect();
                if (rect.top <= 1 && rect.bottom > 0 && rect.width >= window.innerWidth * 0.5) {
                    inset = Math.max(inset, rect.bottom + 8);
                }
            }
        }
        return inset;
    };

    const pickFocusRect = (rects, placement, mode) => {
        if (mode === "pointer" && lastPointer) {
            let best = rects[0];
            let bestDist = Infinity;
            for (const rect of rects) {
                const dx = lastPointer.x < rect.left ? rect.left - lastPointer.x
                    : lastPointer.x > rect.right ? lastPointer.x - rect.right : 0;
                const dy = lastPointer.y < rect.top ? rect.top - lastPointer.y
                    : lastPointer.y > rect.bottom ? lastPointer.y - rect.bottom : 0;
                const dist = dx * dx + dy * dy;
                if (dist < bestDist) {
                    bestDist = dist;
                    best = rect;
                }
            }
            return best;
        }
        if (placement === "bottom") {
            return rects.reduce((best, rect) => (rect.bottom > best.bottom ? rect : best), rects[0]);
        }
        return rects.reduce((best, rect) => (rect.top < best.top ? rect : best), rects[0]);
    };

    const place = (anchor, box, mode) => {
        if (!anchor?.isConnected || !box?.isConnected) return false;
        const rects = [...anchor.getClientRects()].filter(rect => rect.width > 0 && rect.height > 0);
        if (!rects.length) return false;

        let uTop = Infinity;
        let uBottom = -Infinity;
        let uLeft = Infinity;
        let uRight = -Infinity;
        for (const rect of rects) {
            if (rect.top < uTop) uTop = rect.top;
            if (rect.bottom > uBottom) uBottom = rect.bottom;
            if (rect.left < uLeft) uLeft = rect.left;
            if (rect.right > uRight) uRight = rect.right;
        }

        if (uBottom <= 0 || uTop >= window.innerHeight || uRight <= 0 || uLeft >= window.innerWidth) {
            return false;
        }

        const margin = 12;
        const topInset = getTopInset();
        const isResume = box.classList.contains("resume-preview");
        const gap = isResume ? 8 : 10;

        if (isResume) {
            box.style.width = `${Math.min(470, window.innerWidth - margin * 2)}px`;
        } else {
            box.style.width = "";
        }

        const wasHidden = box.hidden;
        if (wasHidden) {
            box.style.visibility = "hidden";
            box.hidden = false;
        }
        const boxW = box.offsetWidth;
        const bottom = window.innerHeight;
        const availBelow = bottom - margin - (uBottom + gap);
        const availAbove = (uTop - gap) - topInset;
        delete box.dataset.compact;
        let boxH = box.offsetHeight;
        // On wide article pages, use empty paper beside the paragraph.
        // Never put a note on top of a figure, a neighbouring column, or
        // the visitor's privacy controls. Leave pointer travel unobstructed.
        if (box.classList.contains("link-preview--source") || anchor.closest(".article-with-summary")) {
            const col = anchor.closest("p, li")?.getBoundingClientRect();
            if (col && bottom - margin - boxH >= topInset) {
                const focus = pickFocusRect(rects, "bottom", mode);
                const mid = (focus.top + focus.bottom) / 2;
                const nearLeft = focus.left - col.left <= col.right - focus.right;
                const obstacles = document.querySelectorAll("main figure, main table, main [data-exhibit], main .project-actions, main .privacy-notice, main #TOC, main pre");
                const sideGap = 16;
                // A column at the edge of a two-column opener has less room.
                // Keep a minimum readable measure before reverting to a pop-up.
                const minimum = 14.5 * parseFloat(getComputedStyle(document.documentElement).fontSize);
                for (const left of [nearLeft, !nearLeft]) {
                    const space = (left ? col.left : innerWidth - col.right) - sideGap - margin;
                    const width = Math.min(boxW, Math.floor(space));
                    if (width < minimum) continue;
                    box.style.width = width + "px";
                    const height = box.offsetHeight;
                    const x = left ? col.left - width - sideGap : col.right + sideGap;
                    let min = topInset;
                    let max = bottom - margin - height;
                    for (const el of obstacles) {
                        const r = el.getBoundingClientRect();
                        if (!r.width || x >= r.right || x + width <= r.left) continue;
                        if (r.top > mid) max = Math.min(max, r.top - height - margin);
                        else min = Math.max(min, r.bottom + margin);
                    }
                    if (min > max || min > mid || max + height < mid) continue;
                    const y = Math.round(clamp(mid - 46, min, max));
                    box.dataset.placement = left ? "left" : "right";
                    box.style.left = Math.round(x) + "px";
                    box.style.top = y + "px";
                    box.style.setProperty("--caret-y", clamp(mid - y, 18, height - 18) + "px");
                    box.style.visibility = "";
                    activeCorridor = {
                        left: left ? x + width - 6 : focus.right - 6,
                        right: left ? focus.left + 6 : x + 6,
                        top: Math.min(focus.top, y + 12) - 6,
                        bottom: Math.max(focus.bottom, y + height - 12) + 6,
                    };
                    return true;
                }
                box.style.width = "";
            }
        }

        if (isNoteBox(box) && boxH > Math.max(availBelow, availAbove)) {
            // Keep the source summary readable when the expanded card cannot fit.
            box.dataset.compact = "true";
            boxH = box.offsetHeight;
        }

        // If a multi-line link is hovered on an upper line, prefer placing the card above so
        // crossing to the card never passes across lower lines or unrelated paragraph text.
        const initialFocusRect = mode === "pointer" && lastPointer
            ? pickFocusRect(rects, "bottom", mode)
            : null;
        // Open away from the rest of the project list whenever space permits.
        const project = anchor.closest(".software-card");
        const firstRow = project && project.offsetTop === project.parentElement.firstElementChild.offsetTop;
        const preferAbove = firstRow || Boolean(
            initialFocusRect && rects.length > 1 && initialFocusRect.bottom < uBottom - 2
        );

        let placement;
        let top;
        if (preferAbove && boxH <= availAbove) {
            placement = "top";
            top = uTop - gap - boxH;
        } else if (boxH <= availBelow) {
            placement = "bottom";
            top = uBottom + gap;
        } else if (boxH <= availAbove) {
            placement = "top";
            top = uTop - gap - boxH;
        } else {
            if (wasHidden) {
                box.hidden = true;
                box.style.visibility = "";
            }
            return false;
        }

        const focusRect = pickFocusRect(rects, placement, mode);
        const anchorX = mode === "pointer" && lastPointer && focusRect.width > 180
            ? clamp(lastPointer.x, focusRect.left + 16, focusRect.right - 16)
            : focusRect.left + focusRect.width / 2;

        const column = anchor.closest("p, li, .directory-writing, .home-directory, .home-box, main > article, main");
        const columnRect = column?.getBoundingClientRect();
        const fitsColumn = Boolean(columnRect && columnRect.width >= boxW);
        const minLeft = fitsColumn ? Math.max(margin, columnRect.left) : margin;
        const maxRight = fitsColumn
            ? Math.min(window.innerWidth - margin, columnRect.right)
            : window.innerWidth - margin;
        const maxLeft = Math.max(minLeft, maxRight - boxW);
        const left = clamp(anchorX - boxW / 2, minLeft, maxLeft);

        const roundedLeft = Math.round(left);
        const roundedTop = Math.round(top);

        const overlaps = rects.some(rect =>
            roundedLeft < rect.right && roundedLeft + boxW > rect.left &&
            roundedTop < rect.bottom && roundedTop + boxH > rect.top
        );
        if (overlaps) {
            if (wasHidden) {
                box.hidden = true;
                box.style.visibility = "";
            }
            return false;
        }

        // Keep the invisible hover bridge strictly inside the empty gap so it never intercepts clicks on any line of the trigger.
        const caretX = clamp(anchorX - roundedLeft, 18, Math.max(18, boxW - 18));
        const edgeRect = placement === "bottom"
            ? rects.reduce((best, rect) => (rect.bottom > best.bottom ? rect : best), rects[0])
            : rects.reduce((best, rect) => (rect.top < best.top ? rect : best), rects[0]);
        const bridgeLeftEdge = Math.min(focusRect.left, edgeRect.left);
        const bridgeRightEdge = Math.max(focusRect.right, edgeRect.right);
        const bridgeSpan = Math.min(boxW, Math.max(48, Math.min(bridgeRightEdge - bridgeLeftEdge + 8, boxW)));
        const bridgeX = clamp(caretX - bridgeSpan / 2, 0, Math.max(0, boxW - bridgeSpan));
        const gapHeight = placement === "bottom"
            ? Math.max(0, Math.floor(roundedTop - uBottom))
            : Math.max(0, Math.floor(uTop - (roundedTop + boxH)));

        // Non-intercepting crossing corridor for multi-line fallback where the hovered line is not adjacent to the card edge.
        if (placement === "bottom" && focusRect.bottom < uBottom - 2) {
            activeCorridor = {
                left: Math.min(focusRect.left, roundedLeft + bridgeX) - 6,
                right: Math.max(focusRect.right, roundedLeft + bridgeX + bridgeSpan) + 6,
                top: focusRect.bottom,
                bottom: roundedTop,
            };
        } else if (placement === "top" && focusRect.top > uTop + 2) {
            activeCorridor = {
                left: Math.min(focusRect.left, roundedLeft + bridgeX) - 6,
                right: Math.max(focusRect.right, roundedLeft + bridgeX + bridgeSpan) + 6,
                top: roundedTop + boxH,
                bottom: focusRect.top,
            };
        } else {
            activeCorridor = null;
        }

        box.dataset.placement = placement;
        box.style.left = `${roundedLeft}px`;
        box.style.top = `${roundedTop}px`;
        box.style.setProperty("--caret-x", `${Math.round(caretX)}px`);
        box.style.setProperty("--bridge-x", `${Math.round(bridgeX)}px`);
        box.style.setProperty("--bridge-w", `${Math.round(bridgeSpan)}px`);
        box.style.setProperty("--bridge-h", `${gapHeight}px`);
        box.style.visibility = "";
        return true;
    };

    const resolveBox = anchor => {
        const noteId = anchor.dataset.previewNote;
        if (noteId) {
            const note = document.getElementById(noteId);
            return note instanceof HTMLElement ? note : null;
        }
        const source = anchor.dataset.previewSrc;
        if (!source || !source.startsWith("#")) return null;
        const template = document.getElementById(source.slice(1));
        const replacement = template?.content?.firstElementChild?.cloneNode(true);
        if (!(replacement instanceof HTMLElement) || replacement.id !== "link-preview") return null;
        if (replacement.dataset.previewHref !== anchor.getAttribute("href")) return null;
        const mount = document.getElementById("link-preview");
        if (!mount) return null;
        replacement.hidden = true;
        mount.replaceWith(replacement);
        return replacement;
    };

    const open = (anchor, mode) => {
        clearShowTimer();
        if (!anchor?.isConnected || document.querySelector("dialog:modal")) return;
        if (mode === "pointer" && anchor === dismissedPointerAnchor) return;
        if (mode === "focus" && anchor === dismissedFocusAnchor) return;
        if (activeAnchor === anchor && activeBox && !activeBox.hidden) {
            clearHideTimer();
            activeMode = mode;
            if (!place(anchor, activeBox, mode)) hide(true);
            return;
        }

        const previousBox = activeBox;
        const previousCorridor = activeCorridor;
        const switching = Boolean(previousBox);

        const box = resolveBox(anchor);
        if (!box) return;

        // Cancel any in-flight fade-out on the same element before measuring/placing it.
        const cancellingSameExit = box === exitingBox;
        if (cancellingSameExit) {
            if (exitTimer !== null) window.clearTimeout(exitTimer);
            exitTimer = null;
            exitingBox = null;
        }

        if (!place(anchor, box, mode)) {
            activeCorridor = previousCorridor;
            if (box !== previousBox) resetBoxImmediately(box);
            if (previousBox && !previousBox.isConnected) {
                activeAnchor = null;
                activeBox = null;
                activeMode = null;
                activeCorridor = null;
                restoreFocusedIfEligible();
            } else if (
                previousBox &&
                activeMode === "pointer" &&
                !activeAnchor?.matches(":hover") &&
                !previousBox.matches(":hover")
            ) {
                scheduleHide();
            }
            return;
        }

        clearHideTimer();
        if (previousBox && previousBox !== box) resetBoxImmediately(previousBox);
        finalizeExit();

        activeAnchor = anchor;
        activeBox = box;
        activeMode = mode;
        scrollDismissed = false;
        scrollDismissOrigin = null;

        if (isNoteBox(box)) {
            if (isReducedMotion()) {
                box.dataset.instant = "true";
                box.dataset.open = "true";
            } else {
                delete box.dataset.instant;
                delete box.dataset.open;
                // Force initial offset/opacity before transitioning to open.
                void box.offsetWidth;
                if (switching) {
                    box.dataset.open = "true";
                } else {
                    window.requestAnimationFrame(() => {
                        if (activeBox === box && !box.hidden) box.dataset.open = "true";
                    });
                }
            }
        }
    };

    const scheduleShow = anchor => {
        clearShowTimer();
        pendingAnchor = anchor;
        const warm = Boolean(activeBox) || (performance.now() - lastClosedAt) < WARM_WINDOW_MS;
        const note = document.getElementById(anchor.dataset.previewNote);
        const source = note?.classList.contains("link-preview--source");
        const delay = source ? SOURCE_SHOW_MS : warm ? WARM_SHOW_MS : COLD_SHOW_MS;
        showTimer = window.setTimeout(() => {
            showTimer = null;
            const candidate = pendingAnchor;
            pendingAnchor = null;
            if (candidate !== anchor || !anchor.isConnected || scrollDismissed || !anchor.matches(":hover")) return;
            open(anchor, "pointer");
        }, delay);
    };

    const dismissActive = (restoreFocusToAnchor = false) => {
        const anchor = activeAnchor;
        const mode = activeMode;
        const shouldRestore = restoreFocusToAnchor && Boolean(activeBox?.contains(document.activeElement));
        hide(true);
        if (anchor?.matches(":hover")) {
            dismissedPointerAnchor = anchor;
        }
        if (mode === "focus" || anchor === focusOpenedAnchor) {
            dismissedFocusAnchor = anchor;
        }
        if (shouldRestore) anchor?.focus({ preventScroll: true });
    };

    const trackPointer = event => {
        const point = { x: event.clientX, y: event.clientY };
        if (scrollDismissed) {
            if (
                !scrollDismissOrigin ||
                Math.hypot(point.x - scrollDismissOrigin.x, point.y - scrollDismissOrigin.y) >= 2
            ) {
                scrollDismissed = false;
                scrollDismissOrigin = null;
            }
        }
        lastPointer = point;
    };

    document.addEventListener("pointermove", event => {
        if (event.pointerType === "touch") return;
        const prev = lastPointer;
        const wasScrollDismissed = scrollDismissed;
        trackPointer(event);
        if (activeCorridor && activeBox && !pointerInCorridor() && !activeBox.matches(":hover") && !activeAnchor?.matches(":hover")) {
            scheduleHide();
        }
        const clearedScrollGuard = wasScrollDismissed && !scrollDismissed;
        const movedEnough = Boolean(prev && Math.hypot(event.clientX - prev.x, event.clientY - prev.y) >= 2);
        if (!scrollDismissed && (clearedScrollGuard || movedEnough)) {
            const element = event.target instanceof Element ? event.target : null;
            const anchor = element?.closest(TRIGGER_SELECTOR);
            if (anchor && anchor !== activeAnchor && anchor !== pendingAnchor && anchor !== dismissedPointerAnchor) {
                scheduleShow(anchor);
            }
        }
    }, { passive: true });

    document.addEventListener("pointerover", event => {
        if (event.pointerType === "touch") return;
        trackPointer(event);
        const element = event.target instanceof Element ? event.target : null;
        if (activeBox && (element === activeBox || element?.closest?.(".link-preview") === activeBox)) {
            clearHideTimer();
            return;
        }
        const anchor = element?.closest(TRIGGER_SELECTOR);
        if (!anchor || (event.relatedTarget instanceof Node && anchor.contains(event.relatedTarget))) return;
        if (anchor === activeAnchor && activeBox && !activeBox.hidden) {
            clearHideTimer();
            return;
        }
        if (anchor === dismissedPointerAnchor || scrollDismissed) return;
        scheduleShow(anchor);
    });

    document.addEventListener("pointerout", event => {
        if (event.pointerType === "touch") return;
        const element = event.target instanceof Element ? event.target : null;
        const related = event.relatedTarget instanceof Node ? event.relatedTarget : null;
        const box = element?.closest?.(".link-preview") || null;
        if (box && box === activeBox) {
            if (selectingInside) return;
            if (related && (box.contains(related) || activeAnchor?.contains(related))) return;
            scheduleHide();
            return;
        }
        const anchor = element?.closest(TRIGGER_SELECTOR);
        if (!anchor || (related && anchor.contains(related))) return;
        if (anchor === dismissedPointerAnchor) dismissedPointerAnchor = null;
        if (anchor === pendingAnchor) clearShowTimer();
        if (anchor !== activeAnchor) return;
        if (related && activeBox?.contains(related)) {
            clearHideTimer();
            return;
        }
        scheduleHide();
    });

    document.addEventListener("focusin", event => {
        const element = event.target instanceof Element ? event.target : null;
        if (activeBox && (element === activeBox || activeBox.contains(element))) {
            clearHideTimer();
            return;
        }
        const anchor = element?.closest(TRIGGER_SELECTOR);
        if (anchor && keyboardInput) {
            focusOpenedAnchor = anchor;
            open(anchor, "focus");
            // WebKit can dispatch focusin before native focus-scrolling moves an off-screen link into view.
            if (activeAnchor !== anchor) {
                window.requestAnimationFrame(() => {
                    if (document.activeElement === anchor && activeAnchor !== anchor) {
                        restoreFocusedIfEligible();
                    }
                });
            }
        }
    });

    document.addEventListener("focusout", event => {
        const element = event.target instanceof Element ? event.target : null;
        const related = event.relatedTarget instanceof Node ? event.relatedTarget : null;
        if (activeBox && (element === activeBox || activeBox.contains(element))) {
            if (related && (activeBox.contains(related) || activeAnchor?.contains(related))) return;
            scheduleHide();
            return;
        }
        if (event.target === dismissedFocusAnchor) dismissedFocusAnchor = null;
        if (event.target === focusOpenedAnchor && !(related && activeBox?.contains(related))) {
            focusOpenedAnchor = null;
        }
        if (event.target === activeAnchor && !(related && activeBox?.contains(related))) {
            if (selectingInside) {
                activeMode = "pointer";
                return;
            }
            if (activeMode === "focus") hide(true);
            else scheduleHide();
        }
    });

    document.addEventListener("keydown", event => {
        keyboardInput = true;
        if (event.key === "Escape") {
            const queued = pendingAnchor;
            if (activeBox && !activeBox.hidden) {
                dismissActive(true);
            }
            if (queued) {
                if (queued.matches(":hover")) dismissedPointerAnchor = queued;
                clearShowTimer();
            }
            if (focusOpenedAnchor && document.activeElement === focusOpenedAnchor) {
                dismissedFocusAnchor = focusOpenedAnchor;
            }
        }
    });

    document.addEventListener("pointerdown", event => {
        keyboardInput = false;
        clearShowTimer();
        const element = event.target instanceof Element ? event.target : null;
        if (activeBox && (element === activeBox || activeBox.contains(element))) {
            selectingInside = true;
            clearHideTimer();
            return;
        }
        focusOpenedAnchor = null;
        dismissedFocusAnchor = null;
        if (event.pointerType === "touch") {
            hide(true);
            return;
        }
        const anchor = element?.closest(TRIGGER_SELECTOR);
        if (!anchor) {
            hide(true);
        } else if (anchor.dataset.previewNote) {
            hide(true);
        }
    });

    const endSelection = () => {
        if (!selectingInside) return;
        selectingInside = false;
        if (activeBox && !activeBox.matches(":hover") && !activeAnchor?.matches(":hover")) {
            scheduleHide();
        }
    };
    window.addEventListener("pointerup", endSelection, { passive: true });
    window.addEventListener("pointercancel", endSelection, { passive: true });

    window.addEventListener("scroll", () => {
        if (!activeAnchor || !activeBox) {
            if (pendingAnchor) {
                const candidate = pendingAnchor;
                if (candidate.isConnected && candidate.matches(":hover")) {
                    scheduleShow(candidate);
                } else {
                    clearShowTimer();
                }
            }
            restoreFocusedIfEligible();
            return;
        }
        const sourceHasFocus = activeBox.classList.contains("link-preview--source") &&
            activeBox.contains(document.activeElement);
        if (sourceHasFocus || (activeMode === "focus" && activeAnchor === document.activeElement)) {
            if (!place(activeAnchor, activeBox, "focus")) {
                if (sourceHasFocus) dismissActive(true);
                else hide(true);
            }
            return;
        }
        scrollDismissed = true;
        scrollDismissOrigin = lastPointer ? { ...lastPointer } : null;
        hide(true);
        restoreFocusedIfEligible();
    }, { passive: true });

    window.addEventListener("resize", () => {
        if (!activeAnchor || !activeBox) {
            restoreFocusedIfEligible();
            return;
        }
        if (!place(activeAnchor, activeBox, activeMode || "pointer")) hide(true);
    });

    window.addEventListener("blur", () => {
        selectingInside = false;
        hide(true);
    });

    // A real link still opens its destination in one tap. On touch screens
    // the adjacent information button offers the same note without leaving.
    const references = document.querySelectorAll("a[data-preview-note]");
    if (document.querySelector(".link-note__sample source")) {
        const matchTheme = () => {
            const dark = document.documentElement.dataset.theme === "dark";
            for (const source of document.querySelectorAll(".link-note__sample source")) {
                source.media = dark ? "all" : "not all";
            }
        };
        matchTheme();
        new MutationObserver(matchTheme).observe(document.documentElement, { attributeFilter: ["data-theme"] });
    }
    if (references.length) {
        const sheet = document.createElement("dialog");
        sheet.className = "note-sheet";
        sheet.autofocus = true;
        sheet.setAttribute("aria-label", "Link preview");
        sheet.innerHTML = '<button type="button" aria-label="Close preview">×</button><div></div>';
        document.body.append(sheet);
        sheet.querySelector("button").onclick = () => sheet.close();
        sheet.addEventListener("click", event => {
            if (event.target !== sheet) return;
            const r = sheet.getBoundingClientRect();
            if (event.clientY < r.top || event.clientY > r.bottom || event.clientX < r.left || event.clientX > r.right) sheet.close();
        });
        for (const link of references) {
            const note = document.getElementById(link.dataset.previewNote);
            if (!note) continue;
            const title = note.querySelector(".link-note__title");
            if (!title.querySelector("a")) {
                const source = document.createElement("a");
                source.setAttribute("href", link.getAttribute("href"));
                source.textContent = title.textContent;
                // Older essay notes sit after the article. The same link is
                // already reachable in the text at the correct tab position.
                if (!link.parentElement.contains(note)) source.tabIndex = -1;
                title.replaceChildren(source);
                note.setAttribute("role", "group");
                note.setAttribute("aria-label", title.textContent);
            }
            const toggle = document.createElement("button");
            toggle.type = "button";
            toggle.className = "note-toggle";
            toggle.setAttribute("aria-label", "Preview " + link.textContent.trim());
            toggle.setAttribute("aria-haspopup", "dialog");
            toggle.innerHTML = '<svg aria-hidden="true" width="17" height="17" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.4"><circle cx="9" cy="9" r="7.5"/><path d="M7.4 8.3H9V13M7.4 13h3.2"/><circle cx="9" cy="5.4" r="1" stroke="none" fill="currentColor"/></svg>';
            if (link.closest("p")) {
                const pair = document.createElement("span");
                pair.className = "note-pair";
                // Keep possessives and punctuation with the word, ahead of the button.
                const following = link.nextSibling === note ? note.nextSibling : link.nextSibling;
                const suffix = following?.nodeType === Node.TEXT_NODE && following.data.match(/^(?:’s|™)?[.,!?;:]*/)[0];
                link.before(pair);
                pair.append(link);
                if (suffix) {
                    pair.append(suffix);
                    following.deleteData(0, suffix.length);
                }
                pair.append(toggle);
            } else link.after(toggle);
            toggle.onclick = () => {
                hide(true);
                const content = note.querySelector(".link-preview__surface").cloneNode(true);
                for (const element of content.querySelectorAll("[id]")) element.removeAttribute("id");
                content.querySelector("a").removeAttribute("tabindex");
                sheet.querySelector("div").replaceChildren(content);
                sheet.showModal();
                sheet.scrollTop = 0;
            };
        }
    }



    const reader = document.getElementById("resume-reader");
    if (!reader) return;
    const triggers = document.querySelectorAll('a[data-preview-src="#resume-preview"]');
    let opener;
    const overview = document.getElementById("resume-preview").content.firstElementChild;
    const paper = reader.querySelector(".resume-paper");
    const originals = [...paper.querySelectorAll(".resume-page")];
    const textStatus = reader.querySelector(".resume-text-status");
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
            clone.querySelector(".resume-expand").remove();
            for (const img of clone.querySelectorAll("img")) img.loading = "lazy";
            reader.prepend(...clone.children);
        }
        hide(true);
        dismissedPointerAnchor = opener.matches(":hover") ? opener : null;
        dismissedFocusAnchor = opener;
        scale.value = matchMedia("(max-width: 52rem)").matches ? "text" : "width";
        showOverview();
        reader.showModal();
    };

    function showOverview() {
        clearPageSelection();
        textStatus.hidden = true;
        reader.classList.remove("reading");
        renderId++;
        paper.hidden = tools.hidden = true;
        reader.querySelector(".resume-sheets").hidden = false;
        const actions = reader.querySelector(".resume-actions");
        actions.hidden = false;
        const files = reader.querySelector(".resume-files");
        if (opener) files.querySelector("a[target]").href = opener.href;
        actions.prepend(files);
    }

    // PDF word boxes keep selection aligned even on justified lines and in tables.
    // Measure in ems once. Container units scale the result with the paper.
    function pageLines({ width, height, blocks }) {
        const fragment = document.createDocumentFragment();
        const measure = document.createElement("canvas").getContext("2d");
        measure.font = "100px Arial";
        const space = measure.measureText(" ").width / 100;
        let list;
        for (const { kind, box: [left, top, w, h], lines } of blocks) {
            if (kind === "item" && !list) {
                list = document.createElement("div");
                list.setAttribute("role", "list");
                fragment.append(list);
            } else if (kind !== "item") list = null;
            const group = document.createElement("div");
            group.className = "resume-block";
            group.style.left = (100 * left / width) + "%";
            group.style.top = (100 * top / height) + "%";
            group.style.width = (100 * w / width) + "%";
            group.style.height = (100 * h / height) + "%";
            if (kind.startsWith("h")) {
                group.setAttribute("role", "heading");
                group.setAttribute("aria-level", kind.slice(1));
            } else if (list) group.setAttribute("role", "listitem");
            (list || fragment).append(group);

            // WebKit exposes a single readable item for the positioned words.
            const paragraph = document.createElement("div");
            paragraph.setAttribute("role", "text paragraph");
            group.append(paragraph);
            for (const [index, run] of lines.entries()) {
                const line = document.createElement("span");
                line.className = "resume-line";
                const size = run.h / 1.36; // Open Sans PDF line box in ems
                const nextLine = lines[index + 1];
                const leading = nextLine ? nextLine.y - run.y : run.h;
                line.style.fontSize = (100 * size / width) + "cqw";
                line.style.lineHeight = (leading / size);
                if (run.rotated) line.classList.add("rotated");
                run.words.forEach(([start, advance, text], i) => {
                    const span = document.createElement("span");
                    const next = run.words[i + 1];
                    span.textContent = text + (next ? " " : "");
                    const natural = measure.measureText(text).width / 100;
                    const tracking = (advance / size - natural) / [...text].length;
                    span.style.letterSpacing = tracking + "em";
                    if (next) span.style.wordSpacing = ((next[0] - start - advance) / size - space - tracking) + "em";
                    line.append(span);
                });
                if (index === lines.length - 1) line.append("\n");
                else if (!line.textContent.endsWith("-")) line.append(" ");
                paragraph.append(line);
            }
        }
        return fragment;
    }

    // The text view and the precise PDF overlay share one extraction.
    const pages = new Map();
    function pageData(index) {
        if (!pages.has(index)) {
            pages.set(index, fetch("/resume-pages/text-" + (index + 1) + ".json").then(response => {
                if (!response.ok) throw new Error("Page text unavailable");
                return response.json();
            }).catch(() => {
                pages.delete(index);
                return null;
            }));
        }
        return pages.get(index);
    }

    function reflow(data, index) {
        const section = document.createElement("section");
        section.setAttribute("aria-label", "Page " + (index + 1));
        if (!index) {
            const portrait = document.createElement("span");
            portrait.className = "resume-portrait";
            section.append(portrait);
        }
        let list;
        for (const { kind, lines } of data.blocks) {
            const text = lines.map(line => line.words.map(word => word[2]).join(" ")).join("\n")
                .replace(/-\n/g, "-").replace(/\n/g, " ");
            const item = kind === "item";
            const node = document.createElement(item ? "li" : kind);
            if (item && !list) {
                list = document.createElement("ul");
                section.append(list);
            }
            if (!item) list = null;
            (list || section).append(node);
            node.textContent = text.replace(/^• /, "");
            if (kind !== "p") continue;
            // Keep the PDF's two-column skills rows legible in a single column.
            const words = lines[0].words;
            const split = words.findIndex(([x], i) => i && x - words[i - 1][0] - words[i - 1][1] > lines[0].h / 2);
            if (split > 0 && !text.includes(":") && lines.length === 1) {
                const label = document.createElement("strong");
                label.textContent = words.slice(0, split).map(word => word[2]).join(" ");
                node.replaceChildren(label, " " + text.slice(label.textContent.length + 1));
            } else if (text.startsWith("Contact:") || text.startsWith("Portfolio:")) {
                node.replaceChildren();
                for (const part of text.split(/(github\.com\/\w+|[\w.+-]+@[\w.-]+|\+[\d ]+\d)/)) {
                    if (!/^(github\.com\/|\+)|@/.test(part)) { node.append(part); continue; }
                    const link = document.createElement("a");
                    link.textContent = part;
                    link.href = part.includes("@") ? "mailto:" + part : part.startsWith("+")
                        ? "tel:" + part.replaceAll(" ", "") : "https://" + part;
                    node.append(link);
                }
            }
        }
        return section;
    }

    function setCurrent(index) {
        pageIndex = index;
        originals.forEach((sheet, i) => sheet.toggleAttribute("data-current", i === index));
        const cards = reader.querySelectorAll(".resume-sheet");
        const pdf = reader.querySelector(".resume-files a[target]");
        pdf.href = opener.href + "#page=" + (index + 1);
        tools.querySelector("output").textContent = (index + 1) + " / " + cards.length;
        const active = document.activeElement;
        previous.disabled = index === 0;
        next.disabled = index === cards.length - 1;
        if (active === next && next.disabled) previous.focus({ preventScroll: true });
        else if (active === previous && previous.disabled) next.focus({ preventScroll: true });
    }

    const flow = paper.querySelector(".resume-flow");
    // The original pages have independent image and text layers. Turning a
    // page is a scroll, so a late download can never replace the other page.
    function loadOriginal(index) {
        const sheet = originals[index];
        const card = reader.querySelectorAll(".resume-sheet")[index];
        const image = sheet.querySelector("img");
        const layer = sheet.querySelector(".resume-text");
        if (!image.hasAttribute("src")) {
            image.alt = "Page " + (index + 1) + ". " + card.querySelector("span").textContent + ".";
            image.src = card.querySelector("img").src;
        }
        if (!sheet.dataset.image) {
            sheet.dataset.image = "loading";
            const full = new Image();
            full.fetchPriority = index === pageIndex ? "high" : "low";
            full.onload = () => {
                image.src = full.src;
                sheet.dataset.image = "ready";
            };
            full.onerror = () => {
                delete sheet.dataset.image;
                pageWarning(sheet, "The full page couldn’t load. Try Text view or open the PDF.");
            };
            full.src = card.dataset.image;
        }
        if (!layer.hasChildNodes()) {
            pageData(index).then(data => {
                if (!data) return pageWarning(sheet, "Text selection is unavailable. Open the PDF to copy text.");
                if (!layer.hasChildNodes()) layer.append(pageLines(data));
                image.alt = "";
            });
        }
    }

    function pageWarning(sheet, message) {
        if (!reader.open || paper.hidden || sheet.hidden) return;
        textStatus.textContent = message;
        textStatus.hidden = false;
    }

    let renderId = 0;
    async function showPage(index) {
        const card = reader.querySelectorAll(".resume-sheet")[index];
        if (!card) return;
        const current = ++renderId;
        const isCurrent = () => reader.open && !paper.hidden && current === renderId;
        clearPageSelection();
        const wasReading = !paper.hidden;
        reader.querySelector(".resume-close").before(reader.querySelector(".resume-files"));
        reader.querySelector(".resume-sheets").hidden = true;
        reader.querySelector(".resume-actions").hidden = true;
        paper.hidden = tools.hidden = false;
        reader.classList.add("reading");
        const reading = scale.value === "text";
        paper.dataset.scale = scale.value;
        originals.forEach((sheet, i) => {
            sheet.hidden = reading || (scale.value === "page" && i !== index);
        });
        flow.hidden = !reading;
        textStatus.hidden = true;
        setCurrent(index);
        if (!wasReading) {
            paper.classList.toggle("pointer-focus", !keyboardInput);
            paper.focus({ preventScroll: true });
        }

        if (reading) {
            if (!flow.children.length) {
                flow.textContent = "Loading résumé…";
                const data = await Promise.all([pageData(0), pageData(1)]);
                if (!isCurrent()) return;
                if (data.includes(null)) {
                    scale.value = "width";
                    await showPage(index);
                    textStatus.textContent = "Text view is unavailable. Showing the original page instead.";
                    textStatus.hidden = false;
                    return;
                }
                flow.replaceChildren(...data.map(reflow));
            }
            const top = flow.children[index].getBoundingClientRect().top - flow.getBoundingClientRect().top;
            paper.scrollTo(0, top);
            return;
        }

        loadOriginal(index);
        if (scale.value !== "page") loadOriginal(1 - index);
        const first = scale.value === "page" ? originals[index] : originals[0];
        paper.scrollTo(0, originals[index].getBoundingClientRect().top - first.getBoundingClientRect().top);
    }

    paper.addEventListener("blur", () => paper.classList.remove("pointer-focus"));
    paper.addEventListener("keydown", () => paper.classList.remove("pointer-focus"));

    paper.addEventListener("scroll", () => {
        if (!reader.open || paper.hidden || scale.value === "page") return;
        const second = flow.hidden ? originals[1] : flow.children[1];
        if (!second) return;
        const breakAt = paper.getBoundingClientRect().top + paper.clientHeight / 3;
        const atEnd = paper.scrollTop > 0 && paper.scrollTop + paper.clientHeight >= paper.scrollHeight - 1;
        const index = atEnd || second.getBoundingClientRect().top <= breakAt ? 1 : 0;
        if (index !== pageIndex) setCurrent(index);
    }, { passive: true });


    for (const trigger of triggers) {
        trigger.setAttribute("aria-haspopup", "dialog");
        trigger.setAttribute("aria-controls", reader.id);
        trigger.addEventListener("click", event => {
            if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            openReader(trigger);
            showPage(0);
        });
    }
    document.addEventListener("click", event => {
        const control = event.target.closest(".resume-preview button");
        if (!control) return;
        if (control.matches(".resume-close")) {
            if (reader.open) reader.close();
            else dismissActive(true);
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
    scale.addEventListener("change", () => showPage(pageIndex));
    // Leave vertical scrolling, pinch zoom and enlarged-page panning to the browser.
    const selectingPage = () => {
        const selection = window.getSelection();
        return selection && !selection.isCollapsed &&
            (paper.contains(selection.anchorNode) || paper.contains(selection.focusNode));
    };
    function clearPageSelection() {
        if (selectingPage()) window.getSelection().removeAllRanges();
    }
    const canSwipe = () => !selectingPage() && reader.open && !paper.hidden &&
        (scale.value === "text" || scale.value === "width" || scale.value === "page") &&
        paper.scrollWidth <= paper.clientWidth + 1 &&
        (window.visualViewport?.scale ?? 1) <= 1.01;
    let swipeStart = null;
    reader.addEventListener("pointerdown", event => {
        if (event.pointerType === "touch" && !event.isPrimary) swipeStart = null;
    }, { capture: true, passive: true });
    paper.addEventListener("pointerdown", event => {
        if (event.pointerType !== "touch" || !event.isPrimary || !canSwipe()) return;
        // Don't compete with browser/OS gestures beginning at the viewport edge.
        if (event.clientX < 24 || event.clientX > document.documentElement.clientWidth - 24) return;
        swipeStart = { id: event.pointerId, x: event.clientX, y: event.clientY,
            textStart: !!event.target.closest(".resume-line, .resume-flow"), time: event.timeStamp };
    }, { passive: true });
    // An immediate drag can turn the page from anywhere. A hold on a word
    // belongs to the native selection UI, even if a handle moves afterwards.
    paper.addEventListener("pointermove", event => {
        if (event.pointerId !== swipeStart?.id || !swipeStart.textStart) return;
        if (event.timeStamp - swipeStart.time > 300) swipeStart = null;
        else if (Math.abs(event.clientX - swipeStart.x) > 10) swipeStart.textStart = false;
    }, { passive: true });
    document.addEventListener("selectionchange", () => {
        if (swipeStart && selectingPage()) swipeStart = null;
    });
    paper.addEventListener("contextmenu", () => { swipeStart = null; });
    paper.addEventListener("selectstart", () => { swipeStart = null; });
    const cancelSwipe = event => {
        if (event.pointerId === swipeStart?.id) swipeStart = null;
    };
    paper.addEventListener("pointercancel", cancelSwipe, { passive: true });
    paper.addEventListener("lostpointercapture", cancelSwipe, { passive: true });
    paper.addEventListener("pointerup", event => {
        const start = swipeStart;
        if (event.pointerId !== start?.id) return;
        swipeStart = null;
        if (!canSwipe() || (start.textStart && event.timeStamp - start.time > 300)) return;
        const dx = event.clientX - start.x;
        const dy = event.clientY - start.y;
        if (Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
        showPage(pageIndex + (dx < 0 ? 1 : -1));
    }, { passive: true });
    reader.addEventListener("keydown", event => {
        if (paper.hidden || event.target === scale || event.shiftKey || selectingPage() || event.altKey || event.ctrlKey || event.metaKey) return;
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
        renderId++;
        clearPageSelection();
        dismissedPointerAnchor = opener && opener.matches(":hover") ? opener : null;
        dismissedFocusAnchor = opener && keyboardInput ? opener : null;
        hide(true);
        opener?.focus({ preventScroll: true });
    });
})();
