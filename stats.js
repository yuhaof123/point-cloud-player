// Anonymous visit and usage counts, sent to GoatCounter (no cookies, no script from outside).
// Only the fixed words below are sent, never file names or contents.
const CODE = "yuhaof123";   // the site code: <CODE>.goatcounter.com. Empty = nothing is counted.
export const counting = CODE !== "";

const seen = new Set();
/// Counts `path` once per page load; `event` is something done on the page rather than a visit.
function send(path, title, event) {
  if (!counting || seen.has(path) || /^(localhost|127\.|\[::1\])/.test(location.hostname)) return;
  seen.add(path);
  const q = new URLSearchParams({ p: path, t: title, s: screen.width, rnd: Math.random().toString(36).slice(2, 7) });
  if (event) q.set("e", "true"); else if (document.referrer) q.set("r", document.referrer);
  if (navigator.webdriver) q.set("b", "153");   // GoatCounter's mark for automated browsers
  new Image().src = `https://${CODE}.goatcounter.com/count?${q}`;
}
export const countVisit = () => send("/", "Point Cloud Player", false);
export const countUse = what => send(what, what, true);
