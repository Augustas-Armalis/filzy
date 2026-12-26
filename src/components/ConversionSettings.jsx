import { FormatMenu, Segmented, Setting, Settings, SwitchRow } from "@/components/ui";

const pairs = (entries) => entries.map(([value, label]) => ({ value, id: value, label }));
const QUALITY = pairs([["small", "Smaller"], ["balanced", "Balanced"], ["best", "Best"]]);
const RESOLUTION = pairs([["original", "Original"], ["1080", "1080p"], ["720", "720p"], ["480", "480p"]]);
const FRAME_RATE = pairs([["original", "Original"], ["60", "60 fps"], ["30", "30 fps"], ["24", "24 fps"]]);
const GIF_WIDTH = pairs([["320", "320 px"], ["480", "480 px"], ["720", "720 px"]]);
const GIF_RATE = pairs([["8", "8 fps"], ["12", "12 fps"], ["18", "18 fps"]]);
const BITRATE = pairs([["320", "320 kbps"], ["256", "256 kbps"], ["192", "192 kbps"], ["128", "128 kbps"]]);
const SAMPLE_RATE = pairs([["auto", "Same as source"], ["44100", "44.1 kHz"], ["48000", "48 kHz"]]);
const WIDTH = pairs([["original", "Original"], ["3840", "3840 px"], ["1920", "1920 px"], ["1280", "1280 px"], ["640", "640 px"]]);

const LOSSLESS_IMAGES = new Set(["png", "bmp", "tiff", "ico", "ppm", "tga", "pam", "pbm", "pcx", "pgm"]);
const LOSSLESS_AUDIO = new Set(["wav", "flac", "aiff", "au", "caf"]);

export function defaultConversionSettings(category, target) {
  if (target === "svg") return {
    svgQuality: "fine",
    svgFilter: "edge2",
    svgColors: 2,
    svgTransparent: true,
    svgInvert: false,
    svgMonochrome: true,
    svgColor: "#111111",
    svgThreshold: 242,
  };
  if (target === "gif") return { quality: "balanced", width: 480, fps: 12, loop: true };
  if (category === "image") return { quality: "balanced", width: null, height: null, lockAspect: true };
  if (category === "video") return { quality: "balanced", resolution: "original", fps: "original", mute: false };
  if (category === "audio") return { bitrate: "192", sampleRate: "auto", mono: false };
  return { quality: "balanced" };
}

/** What can be adjusted for a target, or null when there is nothing to adjust. */
export function ConversionSettings({ category, target, value, onChange }) {
  const menu = (label, key, options, read = (current) => String(current), write = (next) => next) => (
    <Setting label={label}><FormatMenu ariaLabel={label} value={read(value[key] ?? options[0].value)} options={options} onChange={(next) => onChange({ ...value, [key]: write(next) })} /></Setting>
  );
  const quality = <Setting label="Quality" wide><Segmented options={QUALITY} value={value.quality || "balanced"} onChange={(next) => onChange({ ...value, quality: next })} /></Setting>;

  if (target === "gif") return <Settings>{menu("Width", "width", GIF_WIDTH, String, Number)}{menu("Frame rate", "fps", GIF_RATE, String, Number)}</Settings>;
  if (category === "image") {
    return (
      <Settings>
        {!LOSSLESS_IMAGES.has(target) && quality}
        <Setting label="Width" wide><FormatMenu ariaLabel="Width" value={String(value.width || "original")} options={WIDTH} onChange={(next) => onChange({ ...value, width: next === "original" ? null : Number(next), height: null })} /></Setting>
      </Settings>
    );
  }
  if (category === "video") {
    return (
      <Settings>
        {quality}
        {menu("Resolution", "resolution", RESOLUTION)}
        {menu("Frame rate", "fps", FRAME_RATE)}
        <div className="col-span-2"><SwitchRow label="Keep sound" on={!value.mute} onChange={(on) => onChange({ ...value, mute: !on })} /></div>
      </Settings>
    );
  }
  if (category === "audio") {
    return (
      <Settings>
        {!LOSSLESS_AUDIO.has(target) && menu("Bitrate", "bitrate", BITRATE)}
        {menu("Sample rate", "sampleRate", SAMPLE_RATE)}
        <div className="col-span-2"><SwitchRow label="Mono" on={Boolean(value.mono)} onChange={(mono) => onChange({ ...value, mono })} /></div>
      </Settings>
    );
  }
  return null;
}
