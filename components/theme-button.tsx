"use client";

export function ThemeButton() {
  function toggle() {
    const root = document.documentElement;
    const next = root.dataset.theme === "dark" ? "light" : "dark";
    root.dataset.theme = next;
    try { localStorage.setItem("theme", next); } catch { /* The choice lasts until the page closes. */ }
  }
  return (
    <button type="button" onClick={toggle} aria-label="Switch between day and night" title="Day or night" className="grid size-10 cursor-pointer place-items-center hover:bg-bench">
      <svg viewBox="0 0 20 20" className="size-5" aria-hidden="true">
        <circle cx="10" cy="10" r="7.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path d="M10 2.75a7.25 7.25 0 0 1 0 14.5z" fill="currentColor" />
      </svg>
    </button>
  );
}
