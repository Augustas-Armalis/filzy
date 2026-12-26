// Coarse device checks. Only used to pick sensible limits (how many jobs to run
// at once, whether a system save picker or share sheet makes sense).

export function isIOS() {
  if (typeof navigator === "undefined") return false;
  return /iPhone|iPad|iPod/.test(navigator.userAgent || "")
    || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

export function isPhone() {
  if (typeof navigator === "undefined" || typeof window === "undefined") return false;
  return isIOS() || /Android/i.test(navigator.userAgent || "");
}

/** How many heavy media jobs this device can comfortably run side by side. */
export function mediaConcurrency() {
  if (isPhone()) return 1;
  const cores = globalThis.navigator?.hardwareConcurrency || 4;
  return cores >= 8 ? 3 : 2;
}

/** Apps like Instagram or Messenger open links in a stripped-down browser that
    cannot save files. */
export function isInAppBrowser() {
  if (!isPhone()) return false;
  const agent = navigator.userAgent || "";
  if (/FBAN|FBAV|FB_IAB|Instagram|Line\/|Snapchat|TikTok|musical_ly|BytedanceWebview|LinkedInApp|Pinterest|; wv\)/i.test(agent)) return true;
  // Real iOS browsers all identify as Safari; embedded views leave it out.
  return isIOS() && !/Safari\//.test(agent) && !navigator.standalone;
}

/** A link that hands this page over to the phone's own browser. */
export function realBrowserUrl(href) {
  if (isIOS()) return href.replace(/^http/, "x-safari-http");
  const { host, pathname, search, protocol } = new URL(href);
  return `intent://${host}${pathname}${search}#Intent;scheme=${protocol.slice(0, -1)};end`;
}
