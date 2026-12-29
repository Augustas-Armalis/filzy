import { useEffect } from "react";
import { bareScreen, isAppleTouch } from "@/pages/movie/phoneScreen";

/*
  The cinema takes the whole screen, like a game does: the click that opens it is the press
  a browser asks for. Leaving the cinema gives the screen back, but only if it was taken here.

  An iPhone gives full screen to videos only. An iPad does, but a swipe down ends it, and
  swiping is how you look around in there. A television's browser fills the screen anyway.
*/
const FEEL_KEY = "afilm-hall-feel";
const node = () => document.fullscreenElement || document.webkitFullscreenElement || null;
export const canFill = () => !bareScreen && !isAppleTouch() && !document.documentElement.classList.contains("is-tv")
  && Boolean(document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen);
const wanted = () => { try { return JSON.parse(localStorage.getItem(FEEL_KEY) || "{}").full !== false; } catch { return true; } };
export async function fill(stage) {
  if (node() === stage) return;
  await (stage.requestFullscreen || stage.webkitRequestFullscreen).call(stage, { navigationUI: "hide" });
}

export function useWholeScreen({ stage, on, inside, full, leave }) {
  useEffect(() => {
    if (!on || node() || !canFill() || !wanted()) return undefined;
    let mine = false;
    let gone = false;
    const take = () => fill(stage.current).then(() => { mine = true; if (gone) leave(); });
    // Somebody who came by a link has not pressed anything yet, so their first click does it.
    const press = () => { if (wanted() && !node()) take().catch(() => {}); };
    const wait = () => { if (!gone) window.addEventListener("click", press, { capture: true, once: true }); };
    if (navigator.userActivation && !navigator.userActivation.isActive) wait(); else take().catch(wait);
    return () => {
      gone = true;
      window.removeEventListener("click", press, { capture: true });
      if (mine && node() === stage.current) leave();
    };
  }, [leave, on, stage]);
  // Esc means "back" in the hall. Where a browser lets us have it, holding it down leaves full screen.
  useEffect(() => {
    if (!full || !inside || !navigator.keyboard?.lock) return undefined;
    navigator.keyboard.lock(["Escape"]).catch(() => {});
    return () => navigator.keyboard.unlock();
  }, [full, inside]);
}
