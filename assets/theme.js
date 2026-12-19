(() => {
  const root = document.documentElement;
  let savedTheme = "light";
  try {
    savedTheme = localStorage.getItem("sap-theme") || "light";
  } catch {
    // Keep the page usable when browser storage is unavailable.
  }

  function applyTheme(theme) {
    root.dataset.theme = theme;
    const nextTheme = theme === "dark" ? "light" : "dark";
    const label = nextTheme === "dark" ? "◐ 블랙모드" : "☼ 화이트모드";
    for (const button of document.querySelectorAll("[data-theme-toggle]")) {
      button.textContent = label;
      button.setAttribute("aria-label", `${nextTheme === "dark" ? "블랙" : "화이트"}모드로 전환`);
    }
  }

  document.addEventListener("click", (event) => {
    const button = event.target.closest?.("[data-theme-toggle]");
    if (!button) return;
    const nextTheme = root.dataset.theme === "dark" ? "light" : "dark";
    try {
      localStorage.setItem("sap-theme", nextTheme);
    } catch {
      // The current page still changes even if the preference cannot be saved.
    }
    applyTheme(nextTheme);
  });

  window.SAPTheme = {
    applyTheme,
    refresh: () => applyTheme(root.dataset.theme === "dark" ? "dark" : "light")
  };

  applyTheme(savedTheme === "dark" ? "dark" : "light");

  if ("serviceWorker" in navigator
      && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("sw.js").catch(() => {});
    });
  }
})();
