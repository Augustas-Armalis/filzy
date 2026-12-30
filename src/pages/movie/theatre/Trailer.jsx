import { useEffect, useRef, useState } from "react";

/*
  The trailer on the big screen while you choose a seat or fly around. It is
  YouTube's own player with its own messages. If the browser refuses the sound,
  it plays on silently, and "asking" lets a tap on the player itself switch the
  sound on, which every browser allows. The player is taller than the picture, so
  its title and logo fall outside the screen. No trailer leaves the artwork. Which
  trailer it is, Theatre.jsx decides: yours, or the host's for everyone.
*/
const HOST = "https://www.youtube-nocookie.com";
const STILLS = ["hq1", "hq2", "hq3"];
export const stillOf = (id, name) => `https://i.ytimg.com/vi/${encodeURIComponent(id)}/${name}.jpg`;

export function Trailer({ trailer, sound, volume = 100, paused, asking, film = 0, follow, time, remote, onTime, onLive, onStill, onHushed, onHeard, onFail }) {
  const node = useRef(null);
  const [live, setLive] = useState(false);
  const state = useRef({});
  const id = trailer.id;

  useEffect(() => {
    const me = { heard: false, part: -1, live: false, since: 0 };
    state.current = me;
    const say = (message) => node.current?.contentWindow?.postMessage(JSON.stringify({ id: "afilm", channel: "widget", ...message }), HOST);
    me.say = say;
    if (remote) remote.current = { seek: (to) => { me.moved = Date.now(); say({ event: "command", func: "seekTo", args: [Math.max(0, me.length ? Math.min(me.length - 1, to) : to), true] }); } };
    onTime?.({ time: 0, duration: 0 });
    if (time) time.current = 0;
    const show = (on) => { if (me.live === on) return; me.live = on; setLive(on); onLive(on); };
    const skip = () => { show(false); onFail(id); };
    const listen = (event) => {
      if (event.origin !== HOST || event.source !== node.current?.contentWindow) return;
      let data;
      try { data = JSON.parse(event.data); } catch { return; }
      me.heard = true;
      if (data.event === "onError") { skip(); return; }
      const info = data.info || {};
      if (info.playerState === 1) me.since ||= Date.now();
      if (info.muted != null) { if (me.muted && !info.muted && !me.told) onHeard(); me.told = false; me.muted = info.muted; }
      // Some browsers pause a video that turns its own sound on.
      if (info.playerState === 2 && Date.now() - (me.louder || 0) < 2500) { me.louder = 0; say({ event: "command", func: "mute", args: [] }); say({ event: "command", func: "playVideo", args: [] }); onHushed(); }
      // YouTube draws its title and buttons over the first seconds, so wait until they are gone.
      if (me.since && !me.live && Date.now() - me.since > 5200 && info.currentTime > 1) show(true);
      if (info.duration) me.length = info.duration;
      // Right after a jump the player still tells the old second once or twice.
      if (info.currentTime != null && Date.now() - (me.moved || 0) > 400) {
        if (time) time.current = info.currentTime;
        if (me.length && Math.floor(info.currentTime) !== me.told_) { me.told_ = Math.floor(info.currentTime); onTime?.({ time: me.told_, duration: Math.floor(me.length) }); }
      }
      if (info.currentTime != null && me.length && me.live) {
        const part = Math.min(2, Math.floor((info.currentTime / me.length) * 3));
        if (part !== me.part) { me.part = part; onStill(stillOf(id, STILLS[part])); }
      }
    };
    window.addEventListener("message", listen);
    const knock = window.setInterval(() => { if (me.heard) window.clearInterval(knock); else say({ event: "listening" }); }, 250);
    // A trailer that never starts leaves the artwork on the screen.
    const late = window.setTimeout(() => { if (!me.live) skip(); }, 17_000);
    return () => { window.removeEventListener("message", listen); window.clearInterval(knock); window.clearTimeout(late); if (me.live) { setLive(false); onLive(false); } };
  }, [id, onFail, onLive, onStill, onHushed, onHeard, onTime, remote, time]);

  useEffect(() => {
    if (!live || asking) return;
    // Already on, because you tapped the player: leave it be.
    if (sound && state.current.muted === false) return;
    if (sound) { state.current.louder = Date.now(); state.current.told = true; }
    state.current.say?.({ event: "command", func: sound ? "unMute" : "mute", args: [] });
    if (sound) state.current.say?.({ event: "command", func: "setVolume", args: [loud.current] });
  }, [asking, live, sound]);
  const loud = useRef(volume);
  loud.current = volume;
  useEffect(() => { if (live && sound) state.current.say?.({ event: "command", func: "setVolume", args: [volume] }); }, [volume]);

  useEffect(() => {
    if (!live) return;
    if (paused) state.current.louder = 0;
    state.current.say?.({ event: "command", func: paused ? "pauseVideo" : "playVideo", args: [] });
  }, [live, paused]);

  // The host's trailer is everybody's trailer: the same second, running or not.
  const followed = follow?.since || 0;
  useEffect(() => {
    if (!live || !follow) return;
    const spot = follow.at + (follow.reel === 1 ? (Date.now() - follow.since) / 1000 : 0);
    const goal = state.current.length ? spot % state.current.length : spot;
    if (Math.abs(goal - (time?.current || 0)) > 1.5) state.current.say?.({ event: "command", func: "seekTo", args: [goal, true] });
  }, [followed, live]);

  // The film's own picture has to cover the screen, and trailers of wide films carry
  // black bars inside their 16:9. So the player grows until only the bars fall outside.
  const shape = film || 16 / 9;
  const across = shape >= 16 / 9 ? `max(100cqw, ${(shape * 100).toFixed(2)}cqh)` : `max(177.78cqh, ${(177.78 / shape).toFixed(2)}cqw)`;
  const size = { width: `calc(${across} * 1.014)`, height: `calc(${across} * 0.5704 + 240px)` };
  const options = new URLSearchParams({ autoplay: 1, mute: 1, controls: 0, loop: 1, playlist: id, playsinline: 1, rel: 0, disablekb: 1, fs: 0, iv_load_policy: 3, cc_load_policy: 0, enablejsapi: 1, origin: window.location.origin });
  return <iframe key={id} ref={node} className="af-room__trailer" style={size} data-live={live || undefined} data-asking={asking || undefined} src={`${HOST}/embed/${encodeURIComponent(id)}?${options}`} title="Trailer" tabIndex={-1} allow="autoplay; encrypted-media" referrerPolicy="strict-origin-when-cross-origin" />;
}
