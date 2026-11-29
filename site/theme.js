(function () {
  var root = document.documentElement;
  root.dataset.js = "1";
  var media = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;
  var storageKey = "plosca:theme";
  var channelName = "plosca:theme";
  var memoryTheme = null;
  var channel = null;
  var controlsReady = false;

  function isTheme(value) {
    return value === "light" || value === "dark";
  }

  function systemTheme() {
    return media && media.matches ? "dark" : "light";
  }

  function readFrom(name) {
    try {
      var store = window[name];
      var value = store && store.getItem(storageKey);
      if (isTheme(value)) return value;
      if (value !== null && store) store.removeItem(storageKey);
    } catch (_) {
      return null;
    }
    return null;
  }

  function readStoredTheme() {
    return readFrom("localStorage") || readFrom("sessionStorage");
  }

  function writeStoredTheme(theme) {
    memoryTheme = theme;
    try {
      var local = window.localStorage;
      if (local) local.setItem(storageKey, theme);
    } catch (_) {
      // Fall back to sessionStorage or in-memory state when localStorage is unavailable.
    }
    try {
      var session = window.sessionStorage;
      if (session) session.setItem(storageKey, theme);
    } catch (_) {
      // Keep the choice for this page when sessionStorage is unavailable.
    }
  }

  function effectiveTheme() {
    return readStoredTheme() || memoryTheme || systemTheme();
  }

  function syncMeta(theme) {
    var themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute("content", theme === "dark" ? "#171717" : "#ffffff");
    }
  }

  function syncButtons(theme) {
    if (!controlsReady) return;

    var buttons = Array.prototype.slice.call(document.querySelectorAll(".theme-toggle"));
    var next = theme === "dark" ? "light" : "dark";

    buttons.forEach(function (button) {
      var glyph = button.querySelector("[aria-hidden='true']");
      button.setAttribute("aria-label", "Switch to " + next + " theme");
      button.setAttribute("aria-pressed", theme === "dark" ? "true" : "false");
      if (glyph) glyph.textContent = theme === "dark" ? "<{ ◑ }>" : "<{ ◐ }>";
    });
  }

  function applyTheme(theme) {
    root.dataset.theme = theme;
    syncMeta(theme);
    syncButtons(theme);
  }

  function broadcastTheme(theme) {
    if (!channel) return;
    try {
      channel.postMessage({ type: "theme-state", theme: theme });
    } catch (_) {
      channel = null;
    }
  }

  function setupControls() {
    controlsReady = true;

    Array.prototype.slice.call(document.querySelectorAll(".theme-toggle")).forEach(function (button) {
      button.addEventListener("click", function () {
        var next = effectiveTheme() === "dark" ? "light" : "dark";
        writeStoredTheme(next);
        applyTheme(next);
        broadcastTheme(next);
      });
    });

    syncButtons(effectiveTheme());

    // Enable transitions only after the initial styles have been painted.
    window.requestAnimationFrame(function () {
      window.requestAnimationFrame(function () {
        root.setAttribute("data-interactive", "");
      });
    });
  }

  if ("BroadcastChannel" in window) {
    try {
      channel = new window.BroadcastChannel(channelName);
      channel.addEventListener("message", function (event) {
        var message = event.data || {};

        if (message.type === "request-theme") {
          var storedTheme = readStoredTheme() || memoryTheme;
          if (storedTheme) broadcastTheme(storedTheme);
          return;
        }

        if (message.type === "theme-state" && isTheme(message.theme)) {
          writeStoredTheme(message.theme);
          applyTheme(message.theme);
        }
      });
    } catch (_) {
      channel = null;
    }
  }

  if (media) {
    var onSystemThemeChange = function () {
      if (!readStoredTheme() && !memoryTheme) applyTheme(systemTheme());
    };
    if (media.addEventListener) {
      media.addEventListener("change", onSystemThemeChange);
    } else if (media.addListener) {
      media.addListener(onSystemThemeChange);
    }
  }

  var initialTheme = readStoredTheme();
  applyTheme(initialTheme || systemTheme());

  if (!initialTheme && channel) {
    try {
      channel.postMessage({ type: "request-theme" });
    } catch (_) {
      channel = null;
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", setupControls);
  } else {
    setupControls();
  }
})();
