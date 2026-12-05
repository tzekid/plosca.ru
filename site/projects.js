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
  if (typeof viewer.showModal !== "function") return;
  viewer.className = "project-viewer";
  viewer.setAttribute("aria-labelledby", "image-title");
  viewer.innerHTML =
    `<header>
       <div class="viewer-caption"><strong id="image-title"></strong><a class="image-original">Open original</a></div>
       <div><button type="button" class="image-scale">Actual size</button><button type="button" class="image-close" autofocus>Close</button></div>
     </header>
     <div class="viewer-body">
       <p class="viewer-status" role="status"></p>
       <div class="viewer-scroll" role="region" aria-label="Full-size project image" tabindex="0"></div>
     </div>`;
  document.body.append(viewer);

  const original = viewer.querySelector(".image-original");
  const status = viewer.querySelector(".viewer-status");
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
      const image = new Image();
      original.href = link.getAttribute("href") || source?.currentSrc || source?.src || "";
      // Reserve the fitted report's footprint before its first image bytes arrive.
      const [width, height] = link.dataset.viewerSize?.split(" ") ||
        (source?.src === original.href ? [source.getAttribute("width"), source.getAttribute("height")] : []);
      viewer.classList.toggle("unmeasured", !(width && height));
      status.style.maxWidth = width ? width + "px" : "";
      status.style.aspectRatio = width ? width + " / " + height : "";
      status.textContent = "Loading image…";
      scroll.hidden = false;
      scroll.tabIndex = -1;
      scale.disabled = true;
      scroll.replaceChildren(image);
      const showImage = () => {
        if (image.parentElement !== scroll) return;
        status.textContent = "";
        image.alt = link.dataset.viewerAlt || source?.alt || "";
        scroll.tabIndex = 0;
        scale.disabled = false;
      };
      image.onload = showImage;
      image.onerror = () => {
        if (image.parentElement !== scroll) return;
        scroll.hidden = true;
        status.textContent = "The image could not be loaded.";
      };
      image.alt = "";
      title.textContent = link.dataset.viewerTitle || source?.alt || "Screenshot";
      viewer.classList.remove("is-zoomed");
      scale.textContent = "Actual size";
      image.src = original.href;
      if (image.complete && image.naturalWidth) showImage();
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
  viewer.addEventListener("close", () => {
    if (!viewer.open) opener?.focus({ preventScroll: true });
  });
})();
