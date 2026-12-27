import { cssMatrix, frameMatrix, multiply, outlineOf } from "@/pages/movie/theatre/projection";
import { SCREEN } from "@/pages/movie/theatre/stadium/doors";

/*
  The song: YouTube's own player with the official video, laid on the big screen
  under the canvas, the same way the trailer is. Nothing is copied. While it loads,
  or if it never does, a still and the lights carry the show.
*/
const HOST = "https://www.youtube-nocookie.com";
const SONG = "dQw4w9WgXcQ";
const WIDE = 1280;
const TALL = 720;
// The player is taller than the picture, so its title and logo fall outside.
const PAST = 130;
const LOUD = 85;
// How long the song is, until the player says so itself.
const LENGTH = 212;
// Its own buttons show for a moment when it starts. Until they are gone the still stays.
const BUTTONS = 4200;
const APPLE = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

export class Song {
  constructor(holder, { cover, onSound } = {}) {
    this.cover = cover;
    this.canvas = holder.querySelector("canvas");
    this.onSound = onSound;
    // Safari on iPhone and iPad only takes a tap in the player itself.
    this.refused = APPLE;
    this.sound = !APPLE;
    this.volume = -1;
    this.wanted = 0;
    this.time = null;
    const frame = document.createElement("div");
    frame.style.cssText = "position:absolute;inset:0;overflow:hidden;pointer-events:none;visibility:hidden";
    const sheet = document.createElement("div");
    sheet.style.cssText = `position:absolute;top:0;left:0;width:${WIDE}px;height:${TALL}px;overflow:hidden;background:#000;transform-origin:0 0;opacity:0`;
    frame.append(sheet);
    holder.prepend(frame);
    this.frame = frame;
    this.sheet = sheet;
    this.listen = this.listen.bind(this);
  }
  // A frame of the video itself for the screen, only once it is really there.
  async still() {
    for (const name of ["maxres3", "hq3"]) {
      const picture = new Image();
      picture.src = `https://i.ytimg.com/vi/${SONG}/${name}.jpg`;
      try { await picture.decode(); } catch { continue; }
      if (this.gone) return;
      picture.alt = "";
      picture.style.cssText = "position:absolute;inset:0;width:100%;height:100%;object-fit:cover";
      this.sheet.prepend(picture);
      this.sheet.style.opacity = 1;
      this.ready = true;
      return;
    }
  }
  // It runs without a sound until its cue, so it is there at once when it is wanted.
  play() {
    if (this.playing || this.gone) return;
    this.playing = true;
    if (this.player) { this.say("playVideo"); return; }
    this.still();
    const player = document.createElement("iframe");
    const options = new URLSearchParams({ autoplay: 1, mute: 1, controls: 0, loop: 1, playlist: SONG, playsinline: 1, rel: 0, disablekb: 1, fs: 0, iv_load_policy: 3, cc_load_policy: 0, enablejsapi: 1, origin: window.location.origin });
    Object.assign(player, { title: "Music video", tabIndex: -1, allow: "autoplay; encrypted-media", referrerPolicy: "strict-origin-when-cross-origin", src: `${HOST}/embed/${SONG}?${options}` });
    player.style.cssText = `position:absolute;left:0;top:-${PAST}px;width:100%;height:${TALL + PAST * 2}px;border:0;opacity:0;transition:opacity 700ms ease`;
    this.sheet.append(player);
    this.player = player;
    window.addEventListener("message", this.listen);
    this.knock = window.setInterval(() => { if (this.heard) window.clearInterval(this.knock); else this.post({ event: "listening" }); }, 250);
  }
  pause() {
    if (!this.playing) return;
    this.playing = false;
    this.louder = 0;
    window.clearTimeout(this.reveal);
    this.reveal = 0;
    window.clearTimeout(this.doubt);
    this.doubt = 0;
    this.player.style.opacity = 0;
    this.told = true;
    this.say("mute");
    this.say("pauseVideo");
    this.cued = false;
    this.volume = -1;
  }
  // Now, from the first note.
  cue() {
    if (this.cued || this.gone) return;
    this.cued = true;
    if (this.live) this.begin();
  }
  // The picture without the buttons that come up after every start and jump.
  get clean() { return this.ready && this.cued && performance.now() - (this.fresh || 0) > BUTTONS; }
  begin() {
    // Until the player says so itself, what it told about its time is old.
    this.time = null;
    this.fresh = performance.now();
    this.volume = -1;
    // Friends who are already here hear it from where it is, and so do you.
    this.start = (this.from?.() || 0) % (this.length || LENGTH);
    this.say("seekTo", this.start, true);
    if (this.sound) { this.louder = Date.now(); this.told = true; this.say("setVolume", 0); this.say("unMute"); }
    else if (this.refused) this.ask(true);
  }
  // Somebody is further into it than you are.
  jump() { if (this.live && this.cued) { this.start = (this.from?.() || 0) % (this.length || LENGTH); this.time = null; this.fresh = performance.now(); this.say("seekTo", this.start, true); } }
  post(message) { this.player?.contentWindow?.postMessage(JSON.stringify({ id: "afilm-stage", channel: "widget", ...message }), HOST); }
  say(func, ...args) { this.post({ event: "command", func, args }); }

  listen(event) {
    if (event.origin !== HOST || event.source !== this.player?.contentWindow) return;
    let data;
    try { data = JSON.parse(event.data); } catch { return; }
    this.heard = true;
    // Not allowed here, or gone: the still and the lights go on.
    if (data.event === "onError") { window.clearTimeout(this.reveal); this.player.style.opacity = 0; this.live = false; return; }
    const info = data.info || {};
    if (info.duration > 30) this.length = info.duration;
    if (info.currentTime != null && !(this.cued && Math.abs(info.currentTime - (this.start || 0)) > 3 && performance.now() - this.fresh < 1500)) { this.time = info.currentTime; this.since = performance.now(); }
    if (info.playerState != null) {
      this.moving = info.playerState === 1;
      // Some browsers pause a video that turns its own sound on.
      // While it buffers it also says so, for a few milliseconds. That is not a no.
      if (info.playerState === 2 && this.playing) this.doubt ||= window.setTimeout(() => {
        this.doubt = 0;
        if (Date.now() - (this.louder || 0) < 3000) { this.louder = 0; this.sound = false; this.refused = true; this.told = false; this.say("mute"); this.ask(true); }
        this.say("playVideo");
      }, 350);
      else { window.clearTimeout(this.doubt); this.doubt = 0; }
      if (this.moving && this.playing) this.reveal ||= window.setTimeout(() => { this.sheet.style.opacity = 1; this.player.style.opacity = 1; this.ready = true; }, BUTTONS);
    }
    if (info.muted != null) {
      // Turned on by a tap in the player itself, the one way every browser allows.
      if (this.muted && !info.muted && !this.told) { this.sound = true; this.refused = false; this.volume = -1; this.ask(false); }
      this.told = false;
      this.muted = info.muted;
    }
    if (this.moving && !this.live && this.time > 0.2) {
      this.live = true;
      if (this.cued) this.begin();
    }
  }

  // How loud it is where you stand, 0 to 1.
  hear(level) {
    if (!this.live || !this.sound || !this.cued) return;
    const volume = Math.round(level * LOUD);
    if (volume === this.volume || (Math.abs(volume - this.volume) < 3 && volume !== 0) || performance.now() - (this.set || 0) < 90) return;
    this.volume = volume;
    this.set = performance.now();
    this.say("setVolume", volume);
  }
  toggle() {
    if (this.asking) { this.ask(false); return; }
    if (!this.sound && this.refused) { this.ask(true); return; }
    this.sound = !this.sound;
    if (!this.cued) { this.tell(); return; }
    this.volume = -1;
    this.told = true;
    if (this.sound) this.louder = Date.now();
    this.say(this.sound ? "unMute" : "mute");
    this.tell();
  }
  tell() { this.onSound?.({ on: this.sound, asking: Boolean(this.asking) }); }
  // Lets a tap through to the player, only where the big screen is. Everywhere else you still look around.
  ask(on) {
    this.asking = on;
    // A tap needs the pointer back.
    if (on && document.pointerLockElement) document.exitPointerLock();
    if (this.player) this.player.style.pointerEvents = on ? "auto" : "";
    if (this.canvas) this.canvas.style.pointerEvents = on ? "none" : "";
    if (!on && this.cover) this.cover.style.clipPath = "";
    this.tell();
  }

  // Seconds into the song, smooth between the player's messages.
  now() { return this.cued && this.live && this.moving && this.time != null ? this.time + Math.min(1.5, (performance.now() - this.since) / 1000) : null; }

  // "box" is the doorway it may be seen through, null when that is out of sight.
  place(view, size, box) {
    if (box === null || !this.ready) { this.frame.style.visibility = "hidden"; return; }
    const matrix = multiply(view.projectionMatrix.elements, view.matrixWorldInverse.elements);
    this.sheet.style.transform = cssMatrix(frameMatrix(matrix, { left: -SCREEN.width / 2, top: SCREEN.middle + SCREEN.height / 2, z: SCREEN.z, scale: SCREEN.width / WIDE }, size));
    this.frame.style.clipPath = box ? `inset(${size.height - box.y - box.w}px ${size.width - box.x - box.z}px ${box.y}px ${box.x}px)` : "";
    this.frame.style.visibility = "visible";
    if (!this.asking || !this.cover) return;
    const { width, height } = size;
    const seen = multiply(matrix, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, SCREEN.z, 1]);
    const hole = outlineOf(seen, { left: -SCREEN.width / 2, right: SCREEN.width / 2, top: SCREEN.middle + SCREEN.height / 2, bottom: SCREEN.middle - SCREEN.height / 2 }, size).map(([x, y]) => `${x.toFixed(1)}px ${y.toFixed(1)}px`);
    this.cover.style.clipPath = hole.length > 2 ? `polygon(evenodd, 0 0, ${width}px 0, ${width}px ${height}px, 0 ${height}px, 0 0, ${hole.join(", ")}, ${hole[0]})` : "";
  }
  hide() { this.frame.style.visibility = "hidden"; if (this.asking) this.ask(false); }

  dispose() {
    this.gone = true;
    if (this.asking) this.ask(false);
    window.clearInterval(this.knock);
    window.clearTimeout(this.reveal);
    window.clearTimeout(this.doubt);
    window.removeEventListener("message", this.listen);
    this.frame.remove();
    this.player = null;
  }
}
