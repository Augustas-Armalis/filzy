import { useEffect, useRef, useState } from "react";

/*
  The trailer on the big screen while you choose a seat or fly around. It is
  YouTube's own player with its own messages. If the browser refuses the sound,
  it plays on silently, and "asking" lets a tap on the player itself switch the
  sound on, which every browser allows. The player is taller than the picture, so
  its title and logo fall outside the screen. No trailer leaves the artwork.
*/
const HOST = "https://www.youtube-nocookie.com";
const STILLS = ["hq1", "hq2", "hq3"];
export const stillOf = (id, name) => `https://i.ytimg.com/vi/${encodeURIComponent(id)}/${name}.jpg`;

export function Trailer({ trailers, sound, paused, asking, onLive, onStill, onHushed, onHeard }) {
  const node = useRef(null);
  const [turn, setTurn] = useState(0);
  const [live, setLive] = useState(false);
  const state = useRef({});
  const trailer = trailers[turn];

  useEffect(() => {
    if (!trailer) return undefined;
    const me = { heard: false, part: -1, live: false, since: 0 };
    state.current = me;
    const say = (message) => node.current?.contentWindow?.postMessage(JSON.stringify({ id: "afilm", channel: "widget", ...message }), HOST);
    me.say = say;
    const show = (on) => { if (me.live === on) return; me.live = on; setLive(on); onLive(on); };
    const skip = () => { show(false); setTurn((old) => old + 1); };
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
      if (info.currentTime != null && me.length && me.live) {
        const part = Math.min(2, Math.floor((info.currentTime / me.length) * 3));
        if (part !== me.part) { me.part = part; onStill(stillOf(trailer.id, STILLS[part])); }
      }
    };
    window.addEventListener("message", listen);
    const knock = window.setInterval(() => { if (me.heard) window.clearInterval(knock); else say({ event: "listening" }); }, 250);
    // A trailer that never starts leaves the artwork on the screen.
    const late = window.setTimeout(() => { if (!me.live) skip(); }, 17_000);
    return () => { window.removeEventListener("message", listen); window.clearInterval(knock); window.clearTimeout(late); if (me.live) onLive(false); };
  }, [trailer, onLive, onStill, onHushed, onHeard]);

  useEffect(() => {
    if (!live || asking) return;
    // Already on, because you tapped the player: leave it be.
    if (sound && state.current.muted === false) return;
    if (sound) { state.current.louder = Date.now(); state.current.told = true; }
    state.current.say?.({ event: "command", func: sound ? "unMute" : "mute", args: [] });
    if (sound) state.current.say?.({ event: "command", func: "setVolume", args: [70] });
  }, [asking, live, sound]);

  useEffect(() => {
    if (!live) return;
    if (paused) state.current.louder = 0;
    state.current.say?.({ event: "command", func: paused ? "pauseVideo" : "playVideo", args: [] });
  }, [live, paused]);

  if (!trailer) return null;
  const id = encodeURIComponent(trailer.id);
  const options = new URLSearchParams({ autoplay: 1, mute: 1, controls: 0, loop: 1, playlist: trailer.id, playsinline: 1, rel: 0, disablekb: 1, fs: 0, iv_load_policy: 3, cc_load_policy: 0, enablejsapi: 1, origin: window.location.origin });
  return <iframe key={trailer.id} ref={node} className="af-room__trailer" data-live={live || undefined} data-asking={asking || undefined} src={`${HOST}/embed/${id}?${options}`} title="Trailer" tabIndex={-1} allow="autoplay; encrypted-media" referrerPolicy="strict-origin-when-cross-origin" />;
}
