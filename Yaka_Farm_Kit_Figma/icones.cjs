// Move the viewBox with the icon so the original 24 px / 2 px ratio is preserved.
function iconPaths(path, color) {
 if (!path) return "";
 return '<path d="'+path+'" fill="none" stroke="'+color+'" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>';
}
if (typeof module !== "undefined") module.exports = {iconPaths};
