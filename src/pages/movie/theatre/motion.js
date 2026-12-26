import { Euler, Quaternion, Vector3 } from "three";

/*
  Looking around by moving the phone. The sensors say how the phone lies in the
  world. Only the change from one moment to the next turns the view, so it does
  not matter how you hold the phone when you start, sitting or lying down.
*/
const RIGHT = Math.PI / 180;
const FRONT = new Vector3(0, 0, 1);
// The sensors call a phone flat on the table straight. A camera looks out of its back.
const BACK = new Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2);
const LEAST = 0.0012;
const LONGEST_JUMP = 0.6;

export const poseOf = ({ alpha, beta, gamma }, side = 0) => new Quaternion()
  .setFromEuler(new Euler(beta * RIGHT, alpha * RIGHT, -gamma * RIGHT, "YXZ"))
  .multiply(BACK)
  .multiply(new Quaternion().setFromAxisAngle(FRONT, -side * RIGHT));

const wrap = (turn) => turn - Math.round(turn / (Math.PI * 2)) * Math.PI * 2;

// How far the view turned between two poses: left and up are positive.
export function turned(before, now) {
  const [from, to] = [before, now].map((pose) => new Euler().setFromQuaternion(pose, "YXZ"));
  // Held straight up or down there is no telling left from right by the horizon,
  // so then the phone itself is the measure.
  if (Math.max(Math.abs(from.x), Math.abs(to.x)) > 1.05) {
    const step = new Euler().setFromQuaternion(before.clone().invert().multiply(now), "YXZ");
    return { yaw: step.y, pitch: step.x };
  }
  return { yaw: wrap(to.y - from.y), pitch: to.x - from.x };
}

// A still hand is never quite still. The first bit of a turn does nothing.
export const steady = (turn, slack) => Math.sign(turn) * Math.max(0, Math.abs(turn) - slack);

export const canMove = () => typeof window.DeviceOrientationEvent !== "undefined" && window.isSecureContext && window.matchMedia("(pointer: coarse)").matches;
export const handheld = () => (Math.min(window.screen.width, window.screen.height) > 700 ? "tablet" : "phone");
// iPhones ask first, and only right after a tap.
export const mustAsk = () => typeof window.DeviceOrientationEvent?.requestPermission === "function";
// Android has the same question but usually answers it by itself.
export async function mayMove() {
  if (!mustAsk()) return true;
  try { return (await navigator.permissions.query({ name: "gyroscope" })).state === "granted"; } catch { return false; }
}
export async function askToMove() {
  if (!mustAsk()) return true;
  try { return (await window.DeviceOrientationEvent.requestPermission()) === "granted"; } catch { return false; }
}

export function followPhone({ isTurned, onTurn, onNothing }) {
  let last = null;
  let side = 0;
  let heard = false;
  const angle = () => (isTurned() ? 90 : window.screen.orientation?.angle ?? window.orientation ?? 0);
  const listen = (event) => {
    if (event.alpha == null || event.beta == null || event.gamma == null) return;
    heard = true;
    const now = poseOf(event, angle());
    // The screen turned, not the person.
    if (!last || side !== angle()) { last = now; side = angle(); return; }
    const { yaw, pitch } = turned(last, now);
    const far = Math.hypot(yaw, pitch);
    if (far < LEAST) return;
    last = now;
    if (far < LONGEST_JUMP) onTurn(yaw, pitch);
  };
  const again = () => { last = null; };
  window.addEventListener("deviceorientation", listen);
  document.addEventListener("visibilitychange", again);
  const timer = window.setTimeout(() => { if (!heard) onNothing?.(); }, 1800);
  return () => { window.clearTimeout(timer); window.removeEventListener("deviceorientation", listen); document.removeEventListener("visibilitychange", again); };
}
