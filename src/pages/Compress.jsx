import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, Plus } from "lucide-react";
import { useParams } from "react-router-dom";
import { FIELD, Thumb } from "@/components/BeamUpload";
import { JobActions, JobList, JobRow, ListHeader, RowNotice } from "@/components/JobList";
import { ToolShell } from "@/components/ToolShell";
import { Dropzone, FormatMenu, GlassCard, Phases, Segmented, Setting, Settings, SwitchRow, TabBar } from "@/components/ui";
import { seoPageForPath } from "@/content/seoCatalog";
import { flattenDrop, useFileDrop } from "@/hooks/useFileDrop";
import { useJobQueue } from "@/hooks/useJobQueue";
import { COMPRESS_ACCEPT, compressMedia, DEFAULT_TARGET_MB, defaultCompressionSettings, isCompressibleMedia } from "@/lib/compress";
import { formatBytes, kindOf } from "@/lib/files";
import { categoryOf } from "@/lib/formats";
import { phaseSwap } from "@/lib/motion";
import { canWriteAvif } from "@/lib/raster";
import { pageJsonLd, toolJsonLd, useSeo } from "@/lib/seo";

let uid = 0;
const STORAGE_KEY = "filzy:compress-target:v3";
const TARGETS = [
  { id: "discord", label: "Discord", target: { mode: "size", mb: DEFAULT_TARGET_MB } },
  { id: "10", label: "10 MB", target: { mode: "size", mb: 10 } },
  { id: "half", label: "Half", target: { mode: "percent", percent: 50 } },
  { id: "custom", label: "Custom" },
];

const QUALITY_OPTIONS = [
  { id: "fast", label: "Fast" },
  { id: "balanced", label: "Balanced" },
  { id: "best", label: "Best" },
];

const RESOLUTION_OPTIONS = [
  { value: "auto", label: "Smart" },
  { value: "original", label: "Original" },
  { value: "2160", label: "4K" },
  { value: "1080", label: "1080p" },
  { value: "720", label: "720p" },
  { value: "480", label: "480p" },
];

const FPS_OPTIONS = [
  { value: "auto", label: "Smart" },
  { value: "original", label: "Original" },
  { value: "60", label: "60 fps" },
  { value: "30", label: "30 fps" },
  { value: "24", label: "24 fps" },
];

const IMAGE_FORMAT_OPTIONS = [
  { value: "auto", label: "Smart" },
  { value: "same", label: "Keep format" },
  { value: "webp", label: "WEBP" },
  { value: "jpg", label: "JPG" },
  { value: "avif", label: "AVIF" },
  { value: "png", label: "PNG" },
];

const IMAGE_DIMENSION_OPTIONS = [
  { value: "auto", label: "Smart" },
  { value: "original", label: "Original" },
  { value: "3840", label: "4K max" },
  { value: "2560", label: "2K max" },
  { value: "1920", label: "1080p max" },
  { value: "1280", label: "720p max" },
];

const IMAGE_QUALITY_OPTIONS = [
  { value: "auto", label: "Smart" },
  { value: "95", label: "95%" },
  { value: "85", label: "85%" },
  { value: "75", label: "75%" },
  { value: "60", label: "60%" },
];

const AUDIO_FORMAT_OPTIONS = [
  { value: "mp3", label: "MP3" },
  { value: "aac", label: "AAC" },
  { value: "opus", label: "OPUS" },
];

const AUDIO_BITRATE_OPTIONS = [
  { value: "auto", label: "Smart" },
  { value: "320", label: "320 kbps" },
  { value: "256", label: "256 kbps" },
  { value: "192", label: "192 kbps" },
  { value: "128", label: "128 kbps" },
  { value: "96", label: "96 kbps" },
  { value: "64", label: "64 kbps" },
];

const SAMPLE_RATE_OPTIONS = [
  { value: "original", label: "Original" },
  { value: "48000", label: "48 kHz" },
  { value: "44100", label: "44.1 kHz" },
  { value: "32000", label: "32 kHz" },
  { value: "22050", label: "22.05 kHz" },
];

const CHANNEL_OPTIONS = [
  { value: "original", label: "Original" },
  { value: "stereo", label: "Stereo" },
  { value: "mono", label: "Mono" },
];

const AUTOMATIC = JSON.stringify(defaultCompressionSettings());

function startingTarget(seoPage) {
  if (seoPage?.targetPercent) return { id: "half", mb: DEFAULT_TARGET_MB };
  if (seoPage?.targetMb) return { id: TARGETS.find(({ target }) => target?.mb === seoPage.targetMb)?.id || "custom", mb: seoPage.targetMb };
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (TARGETS.some(({ id }) => id === saved?.id) && saved.mb > 0) return saved;
  } catch { /* first visit or private mode */ }
  return { id: "discord", mb: DEFAULT_TARGET_MB };
}

const resolveTarget = ({ id, mb }) => TARGETS.find((entry) => entry.id === id)?.target || { mode: "size", mb };
const describe = (target) => (target.mode === "percent" ? "half the size" : target.mb < 1 ? `${Math.round(target.mb * 1000)} KB` : `${target.mb} MB`);

function rowDetail({ file, status, result, statusText }) {
  const before = formatBytes(file.size);
  if (status === "queued") return `${before}, next up`;
  if (status !== "done") return statusText || `${before}, compressing`;
  if (result.over) return `${formatBytes(result.blob.size)}, as small as it gets`;
  if (result.unchanged) return `${before}, already small enough`;
  return `${before} → ${formatBytes(result.blob.size)}`;
}

function CompressionSettings({ file, value, onChange }) {
  const kind = categoryOf(file);
  const menu = (label, key, options) => (
    <Setting label={label}><FormatMenu ariaLabel={label} value={String(value[key])} options={options} onChange={(next) => onChange({ [key]: next })} /></Setting>
  );
  if (kind === "video") {
    return (
      <Settings>
        <Setting label="Speed or quality" wide><Segmented options={QUALITY_OPTIONS} value={value.videoQuality} onChange={(videoQuality) => onChange({ videoQuality })} /></Setting>
        {menu("Resolution", "videoResolution", RESOLUTION_OPTIONS)}
        {menu("Frame rate", "videoFps", FPS_OPTIONS)}
        <div className="col-span-2"><SwitchRow label="Keep sound" on={value.keepAudio} onChange={(keepAudio) => onChange({ keepAudio })} /></div>
      </Settings>
    );
  }
  if (kind === "audio") {
    return (
      <Settings>
        {menu("Format", "audioFormat", AUDIO_FORMAT_OPTIONS)}
        {menu("Bitrate", "audioBitrate", AUDIO_BITRATE_OPTIONS)}
        {menu("Sample rate", "audioSampleRate", SAMPLE_RATE_OPTIONS)}
        {menu("Channels", "audioChannels", CHANNEL_OPTIONS)}
      </Settings>
    );
  }
  return (
    <Settings>
      {menu("Format", "imageFormat", IMAGE_FORMAT_OPTIONS.filter(({ value: format }) => format !== "avif" || canWriteAvif()))}
      {menu("Quality", "imageQuality", IMAGE_QUALITY_OPTIONS)}
      <Setting label="Largest side" wide><FormatMenu ariaLabel="Largest side" value={value.imageDimension} options={IMAGE_DIMENSION_OPTIONS} onChange={(imageDimension) => onChange({ imageDimension })} /></Setting>
    </Settings>
  );
}

/* Typing doesn't restart anything until the number is confirmed. */
function CustomSize({ mb, onCommit }) {
  const [draft, setDraft] = useState(String(mb));
  useEffect(() => setDraft(String(mb)), [mb]);
  const parsed = Number(draft.replace(",", "."));
  const commit = () => {
    if (parsed > 0 && parsed <= 10_000) onCommit(Math.round(parsed * 100) / 100);
    else setDraft(String(mb));
  };
  return (
    <form className="relative" onSubmit={(event) => { event.preventDefault(); event.currentTarget.querySelector("input").blur(); }}>
      <input aria-label="Target size in MB" inputMode="decimal" enterKeyHint="done" value={draft} onChange={(event) => setDraft(event.target.value)} onFocus={(event) => event.target.select()} onBlur={commit} className={`${FIELD} pr-[70px] tabular-nums`} />
      <span className="pointer-events-none absolute right-[34px] top-[9px] text-[13px] leading-[18px] text-alt-text">MB</span>
      <button type="submit" aria-label="Use this size" className="press absolute right-[4px] top-[4px] flex h-[28px] w-[28px] items-center justify-center rounded-[7px] text-alt-text hover:bg-bg-hover hover:text-text"><Check size={16} strokeWidth={1.5} absoluteStrokeWidth /></button>
    </form>
  );
}

export default function Compress() {
  const { preset } = useParams();
  const path = preset ? "/compress/" + preset : "/compress";
  const seoPage = seoPageForPath(path);
  const [choice, setChoice] = useState(() => startingTarget(seoPage));
  const [notice, setNotice] = useState("");
  const inputRef = useRef(null);
  const target = resolveTarget(choice);

  useSeo({
    title: seoPage?.title || "Compress media",
    description: seoPage?.description || "Compress images, video, and audio to a target file size directly in your browser.",
    path,
    robots: preset && !seoPage ? "noindex, follow" : undefined,
    jsonLd: seoPage ? pageJsonLd(seoPage) : toolJsonLd({ name: "Media compressor", description: "Compress images, video, and audio to a target size.", path }),
  });

  const queue = useJobQueue((item, { signal, update }) => compressMedia(item.file, {
    ...item.target,
    settings: item.settings,
    force: JSON.stringify(item.settings) !== AUTOMATIC,
    signal,
    onProgress: (progress) => update({ progress }),
    onStatus: (statusText) => update({ statusText }),
  }), { name: "compress" });
  const { items } = queue;

  const choose = (next, { remember = true } = {}) => {
    setChoice(next);
    if (remember) try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { /* private mode */ }
    const nextTarget = resolveTarget(next);
    if (JSON.stringify(nextTarget) !== JSON.stringify(target)) queue.items.forEach((item) => queue.restart(item.id, { target: nextTarget }));
  };

  useEffect(() => {
    if (seoPage?.targetMb || seoPage?.targetPercent) choose(startingTarget(seoPage), { remember: false });
  }, [path]);

  const addFiles = (files) => {
    const accepted = files.filter(isCompressibleMedia);
    const skipped = files.length - accepted.length;
    setNotice(skipped ? `Skipped ${skipped} file${skipped === 1 ? "" : "s"}. Images, video and audio only.` : "");
    queue.add(accepted.map((file) => {
      const kind = kindOf(file);
      return { id: ++uid, file, kind, url: ["image", "video"].includes(kind) ? URL.createObjectURL(file) : null, target, settings: defaultCompressionSettings(), status: "queued", progress: 0 };
    }));
  };
  const isDragging = useFileDrop((entries) => addFiles(flattenDrop(entries)));
  const openPicker = () => inputRef.current?.click();

  const forget = (list) => list.forEach((item) => item.url && URL.revokeObjectURL(item.url));
  const itemsRef = useRef(items);
  itemsRef.current = items;
  useEffect(() => () => forget(itemsRef.current), []);

  const before = items.reduce((sum, item) => sum + item.file.size, 0);
  const after = items.reduce((sum, item) => sum + (item.result?.blob.size ?? item.file.size), 0);

  return (
    <div className="flex min-h-[100svh] shrink-0 flex-col">
      <ToolShell align="left">
        <GlassCard>
          <TabBar tabs={TARGETS} activeId={choice.id} onChange={(id) => choose({ ...choice, id })} />
          <AnimatePresence initial={false} mode="popLayout">
            {choice.id === "custom" && <motion.div key="custom" {...phaseSwap} className="w-full"><CustomSize mb={choice.mb} onCommit={(mb) => choose({ id: "custom", mb })} /></motion.div>}
          </AnimatePresence>
          <Phases id={items.length ? "list" : "empty"}>
            {items.length ? (
              <>
                <ListHeader isDragging={isDragging} onOpen={openPicker}>
                  {items.length} file{items.length === 1 ? "" : "s"}, {after < before ? `${formatBytes(before - after)} saved` : formatBytes(before)}
                </ListHeader>
                <JobList items={items}>
                  {(item) => (
                    <JobRow
                      item={item}
                      thumb={<Thumb item={item} />}
                      name={item.file.name}
                      detail={rowDetail(item)}
                      settings={<CompressionSettings file={item.file} value={item.settings} onChange={(change) => queue.restart(item.id, { settings: { ...item.settings, ...change } })} />}
                      onRetry={() => queue.restart(item.id)}
                      onRemove={() => { forget([item]); queue.remove(item.id); }}
                    />
                  )}
                </JobList>
              </>
            ) : (
              <Dropzone isDragging={isDragging} onOpen={openPicker} Icon={Plus} title="Add videos, images or audio" subtitle={target.mode === "percent" ? "Each one shrinks to half its size" : `Each one is made to fit ${describe(target)}`} dragTitle="Drop to compress" height="h-[158px]" />
            )}
          </Phases>
          <RowNotice>{notice}</RowNotice>
          <JobActions
            items={items}
            verb="Compressing"
            zipName="filzy-compressed.zip"
            idle={items.length ? null : { label: "Choose files", onClick: openPicker }}
            onClear={() => { forget(items); queue.clear(); setNotice(""); }}
          />
        </GlassCard>
        <input ref={inputRef} type="file" multiple hidden accept={COMPRESS_ACCEPT} onChange={(event) => { addFiles(Array.from(event.target.files || [])); event.target.value = ""; }} />
      </ToolShell>
    </div>
  );
}
