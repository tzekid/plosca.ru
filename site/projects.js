(() => {
  for (const explorer of document.querySelectorAll("[data-explorer]")) {
    const choices = explorer.querySelector(".explorer-choices");
    const links = [...choices.querySelectorAll('a[href^="#"]')];
    const panels = links.map((link) => document.getElementById(link.hash.slice(1)));
    const activate = (index) => {
      links.forEach((link, i) => {
        link.tabIndex = i === index ? 0 : -1;
        link.setAttribute("aria-selected", String(i === index));
        panels[i].hidden = i !== index;
      });
    };
    const revealTab = (index) => {
      if (!narrow.matches) return;
      const tab = links[index].getBoundingClientRect();
      const rail = choices.getBoundingClientRect();
      if (tab.left < rail.left + 16) choices.scrollLeft += tab.left - rail.left - 16;
      else if (tab.right > rail.right - 16) choices.scrollLeft += tab.right - rail.right + 16;
    };
    const choose = (index) => {
      activate(index);
      history.replaceState(history.state, "", links[index].hash);
      revealTab(index);
    };
    const indexFromHash = () => links.findIndex((link) => link.hash === location.hash);
    choices.setAttribute("role", "tablist");
    const narrow = window.matchMedia("(max-width: 760px)");
    const showOverflow = () =>
      choices.classList.toggle(
        "has-more",
        narrow.matches && choices.scrollWidth - choices.clientWidth - choices.scrollLeft > 2,
      );
    const setOrientation = () => {
      choices.setAttribute("aria-orientation", narrow.matches ? "horizontal" : "vertical");
      showOverflow();
    };
    choices.addEventListener("scroll", showOverflow, { passive: true });
    new ResizeObserver(showOverflow).observe(choices);
    setOrientation();
    narrow.addEventListener("change", setOrientation);
    for (const [i, link] of links.entries()) {
      link.setAttribute("role", "tab");
      link.id = panels[i].id + "-tab";
      link.setAttribute("aria-controls", panels[i].id);
      panels[i].setAttribute("role", "tabpanel");
      panels[i].setAttribute("aria-labelledby", link.id);
      panels[i].tabIndex = 0;
      link.addEventListener("click", (event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        choose(i);
      });
      link.addEventListener("keydown", (event) => {
        const horizontal = narrow.matches;
        let next;
        switch (event.key) {
          case "ArrowLeft":
            if (!horizontal) return;
            next = (i + links.length - 1) % links.length;
            break;
          case "ArrowRight":
            if (!horizontal) return;
            next = (i + 1) % links.length;
            break;
          case "ArrowUp":
            if (horizontal) return;
            next = (i + links.length - 1) % links.length;
            break;
          case "ArrowDown":
            if (horizontal) return;
            next = (i + 1) % links.length;
            break;
          case "Home":
            next = 0;
            break;
          case "End":
            next = links.length - 1;
            break;
          default:
            return;
        }
        event.preventDefault();
        choose(next);
        links[next].focus();
      });
    }
    explorer.classList.add("enhanced");
    activate(Math.max(0, indexFromHash()));
    const followHash = () => {
      const i = indexFromHash();
      if (i < 0) return;
      activate(i);
      revealTab(i);
      explorer.scrollIntoView({ block: "start" });
    };
    window.addEventListener("hashchange", followHash);
    if (indexFromHash() >= 0) {
      followHash();
      document.fonts.ready.then(() => {
        const index = indexFromHash();
        if (index >= 0) revealTab(index);
      });
    }
  }

  const openers = document.querySelectorAll(".image-inspect");
  if (!openers.length) return;
  const viewer = document.createElement("dialog");
  viewer.className = "project-viewer";
  viewer.setAttribute("aria-labelledby", "image-title");
  viewer.innerHTML =
    '<header><strong id="image-title"></strong><div><button type="button" class="image-scale">Actual size</button><button type="button" class="image-close" autofocus>Close</button></div></header><div class="viewer-scroll" role="region" aria-label="Full-size project image" tabindex="0"><img alt=""></div>';
  document.body.append(viewer);
  const image = viewer.querySelector("img");
  const scroll = viewer.querySelector(".viewer-scroll");
  const scale = viewer.querySelector(".image-scale");
  let opener;
  for (const link of openers) {
    link.addEventListener("click", (event) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      opener = link;
      const figure = link.closest("figure");
      const source = figure.querySelector("img");
      image.src = source.currentSrc || source.src;
      image.alt = source.alt;
      viewer.querySelector("#image-title").textContent =
        figure.closest(".specimen")?.querySelector("h3")?.textContent || source.alt;
      viewer.classList.remove("is-zoomed");
      scale.textContent = "Actual size";
      viewer.showModal();
      scroll.scrollTo(0, 0);
    });
  }
  scale.addEventListener("click", () => {
    const zoomed = viewer.classList.toggle("is-zoomed");
    scale.textContent = zoomed ? "Fit image" : "Actual size";
    scroll.scrollTo(0, 0);
    scroll.focus({ preventScroll: true });
  });
  const onBackdrop = (event) => {
    if (event.target !== viewer) return false;
    const rect = viewer.getBoundingClientRect();
    return (
      event.clientX < rect.left ||
      event.clientX >= rect.right ||
      event.clientY < rect.top ||
      event.clientY >= rect.bottom
    );
  };
  let pressedBackdrop = false;
  viewer.addEventListener("pointerdown", (event) => {
    pressedBackdrop = event.isPrimary && event.button === 0 && onBackdrop(event);
  });
  viewer.addEventListener("pointercancel", () => {
    pressedBackdrop = false;
  });
  viewer.addEventListener("click", (event) => {
    if (pressedBackdrop && onBackdrop(event)) viewer.close();
    pressedBackdrop = false;
  });
  viewer.querySelector(".image-close").addEventListener("click", () => viewer.close());
  viewer.addEventListener("close", () => opener?.focus({ preventScroll: true }));
})();
