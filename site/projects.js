(() => {
  // Keep the responsive screenshots and their full-size links on the visitor’s chosen theme.
  const darkSources = Array.from(document.querySelectorAll("picture source[data-dark]"), source => ({
    source, media: source.media,
  }));
  const pictures = document.querySelectorAll("a[data-use-picture]");
  function updateFullImage(link) {
    const source = Array.from(link.querySelectorAll("source")).find(item => matchMedia(item.media).matches);
    link.href = (source || link.querySelector("img")).dataset.full;
  }
  function updatePictures() {
    const dark = document.documentElement.dataset.theme === "dark";
    for (const { source, media } of darkSources) {
      source.media = dark ? media.replace("(prefers-color-scheme: dark)", "(min-width: 0px)") : "not all";
    }
    pictures.forEach(updateFullImage);
  }
  if (darkSources.length) {
    updatePictures();
    new MutationObserver(updatePictures).observe(document.documentElement, {
      attributes: true, attributeFilter: ["data-theme"],
    });
    for (const link of pictures) {
      link.querySelector("img").addEventListener("load", () => updateFullImage(link));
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
  const title = viewer.querySelector("#image-title");
  let opener;

  for (const link of openers) {
    link.addEventListener("click", (event) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      opener = link;
      const source = link.querySelector("img");
      image.src = link.getAttribute("href") || source?.currentSrc || source?.src || "";
      image.alt = link.dataset.viewerAlt || source?.alt || "";
      title.textContent = link.dataset.viewerTitle || source?.alt || "Screenshot";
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
