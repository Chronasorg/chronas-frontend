// The server sees the card path only. Restore the original app state without
// leaving a redirect in browser history. The destination is always our root.
const target = new URL('/', window.location.origin);
target.search = window.location.search;
target.hash = window.location.hash || document.querySelector('main a').hash;
window.location.replace(target.href);
