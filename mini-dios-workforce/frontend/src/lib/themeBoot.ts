/** Theme constants shared by the server layout (boot script) and the client switch (lib/theme.ts). */
export type Theme = "dark" | "light";

export const THEME_STORAGE_KEY = "mini-dios-theme";

/** Browser bar colour on phones, per theme. Matches the page background. */
export const THEME_BAR_COLOR: Record<Theme, string> = {
  dark: "#060a12",
  light: "#eef2f7",
};

/** Inline script for <head>: apply the saved theme before React loads. Kept tiny and dependency-free. */
export const THEME_BOOT_SCRIPT = `(function(){try{var t=localStorage.getItem("${THEME_STORAGE_KEY}");if(t!=="light"&&t!=="dark")t="dark";var d=document.documentElement;d.dataset.theme=t;d.classList.toggle("dark",t==="dark");var m=document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute("content",t==="light"?"${THEME_BAR_COLOR.light}":"${THEME_BAR_COLOR.dark}");}catch(e){}})();`;

