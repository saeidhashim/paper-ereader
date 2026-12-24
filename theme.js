'use strict';
const themeKey=`ereader:theme:${new URL('./',location.href).pathname}`;
const themeColors={light:'#f4efe4',dark:'#000000'};
function applyReaderTheme(theme) {
  const mode=theme==='light'?'light':'dark';
  document.documentElement.dataset.theme=mode;
  document.querySelector('meta[name="theme-color"]').content=themeColors[mode];
  return mode;
}
try { applyReaderTheme(localStorage.getItem(themeKey)); }
catch { applyReaderTheme('dark'); }
