import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ClipboardPaste, Link2, Music2, Video } from "lucide-react";
import { useParams } from "react-router-dom";
import { JobActions, JobList, JobRow } from "@/components/JobList";
import { ToolShell } from "@/components/ToolShell";
import { FormatMenu, GlassCard, IconButton, Segmented, Setting, Settings, TabBar } from "@/components/ui";
import { seoPageForPath } from "@/content/seoCatalog";
import { useJobQueue } from "@/hooks/useJobQueue";
import { cn } from "@/lib/cn";
import { isPhone } from "@/lib/device";
import {
  availableTargets,
  defaultExtractSettings,
  formatDuration,
  isVideoTarget,
  outputSummary,
  parseMediaLinks,
  patchTargetSettings,
  qualityChoices,
  resolveMedia,
  TARGETS,
} from "@/lib/extract";
import { extractMedia, SourceExpiredError, trackInfo } from "@/lib/extractEngine";
import { formatBytes } from "@/lib/files";
import { phaseSwap } from "@/lib/motion";
import { autoSave } from "@/lib/save";
import { pageJsonLd, toolJsonLd, useSeo } from "@/lib/seo";

const STORAGE_KEY = "filzy-extract-target";
const KINDS = [
  { id: "audio", label: "Music", Icon: Music2 },
  { id: "video", label: "Video", Icon: Video },
];
const BITRATES = [320, 256, 192, 128].map((value) => ({ value: String(value), label: `${value} kbps` }));
const targetsOf = (kind) => TARGETS.filter((target) => target.kind === kind).map(({ value, label }) => ({ id: value, label }));
const kindOfTarget = (target) => (isVideoTarget(target) ? "video" : "audio");

let uid = 0;

function savedTarget() {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return TARGETS.some((target) => target.value === value) ? value : "";
  } catch {
    return "";
  }
}

// A few links are read ahead so names appear quickly without flooding the source.
let reading = 0;
const readers = [];
async function readMedia(source) {
  if (reading >= 4) await new Promise((resolve) => { readers.push(resolve); });
  reading += 1;
  try {
    return await resolveMedia(source);
  } finally {
    reading -= 1;
    readers.shift()?.();
  }
}

function Thumbnail({ item }) {
  const [broken, setBroken] = useState(false);
  const url = item.source.thumbnail || item.media?.thumbnail;
  const Icon = isVideoTarget(item.settings?.target || item.target) ? Video : Music2;
  return (
    <div className="relative flex h-[42px] w-[68px] sm:w-[74px] shrink-0 items-center justify-center overflow-hidden rounded-[8px] bg-bg">
      {url && !broken
        ? <img src={url} alt="" width="74" height="42" decoding="async" referrerPolicy="no-referrer" onError={() => setBroken(true)} className="h-full w-full object-cover" />
        : <Icon size={18} strokeWidth={1.33} absoluteStrokeWidth className="text-alt-text" />}
      <span className="absolute inset-0 rounded-[8px] outline outline-1 -outline-offset-1 outline-black/10" />
      {item.media?.durationSeconds > 0 && (
        <span className="absolute bottom-[3px] right-[3px] rounded-[4px] bg-black/75 px-[4px] text-[10px] leading-[14px] tabular-nums text-white">{formatDuration(item.media.durationSeconds)}</span>
      )}
    </div>
  );
}

function MediaRow({ item, onChange, onRetry, onRemove }) {
  const { media, settings, status } = item;
  const label = (settings?.target || item.target).toUpperCase();
  const video = isVideoTarget(settings?.target || item.target);
  const track = media && trackInfo(media);
  const title = !media ? item.named?.title || (status === "error" ? `${item.source.label} link` : "Reading link…") : video ? media.title : track.title;
  const byline = !media ? item.source.label : video ? media.author : track.artist;
  const detail = status === "done" ? [formatBytes(item.result.blob.size), label, byline].filter(Boolean).join(", ")
    : status === "working" && media ? `${item.statusText || "Starting"}, ${label}`
    : byline;
  return (
    <JobRow
      item={item}
      thumb={<Thumbnail item={item} />}
      name={title}
      detail={detail}
      onRetry={onRetry}
      onRemove={onRemove}
      settings={media && (
        <Settings>
          <Setting label="Save as" wide>
            <Segmented options={availableTargets(media).map(({ value, label: name }) => ({ id: value, label: name }))} value={settings.target} onChange={(target) => onChange(patchTargetSettings(media, settings, target))} />
          </Setting>
          <Setting label="Source" wide={settings.target !== "mp3"}>
            <FormatMenu ariaLabel="Source quality" value={settings.formatId} options={qualityChoices(media, settings.target)} onChange={(formatId) => onChange({ ...settings, formatId })} />
          </Setting>
          {settings.target === "mp3" && (
            <Setting label="Bitrate"><FormatMenu ariaLabel="MP3 bitrate" value={settings.bitrate} options={BITRATES} onChange={(bitrate) => onChange({ ...settings, bitrate })} /></Setting>
          )}
          <p className="col-span-2 px-[3px] text-[12px] leading-[16px] text-alt-text">{outputSummary(media, settings)}</p>
        </Settings>
      )}
    />
  );
}

export default function Extract() {
  const { preset } = useParams();
  const path = preset ? `/extract/${preset}` : "/extract";
  const seoPage = seoPageForPath(path);
  const [target, setTarget] = useState(() => seoPage?.target || savedTarget() || "mp3");
  const [draft, setDraft] = useState("");
  const [notice, setNotice] = useState("");
  const inputRef = useRef(null);
  const mediaById = useRef(new Map()); // id -> promise

  useSeo({
    title: seoPage?.title || "Extract video & audio",
    description: seoPage?.description || "Paste one or many links and save the music or video in the best quality the source has.",
    path,
    robots: preset && !seoPage ? "noindex, follow" : undefined,
    jsonLd: seoPage ? pageJsonLd(seoPage) : toolJsonLd({ name: "Media extractor", description: "Paste one or many links and save the music or video in the best quality the source has.", path }),
  });

  useEffect(() => {
    if (seoPage?.target) setTarget(seoPage.target);
  }, [seoPage]);

  const read = (id, source) => {
    const promise = readMedia(source);
    promise.catch(() => mediaById.current.delete(id));
    mediaById.current.set(id, promise);
    return promise;
  };

  const queue = useJobQueue(async (item, { signal, update }) => {
    const prepare = async () => {
      const media = await (mediaById.current.get(item.id) || read(item.id, item.source));
      const settings = item.settings || defaultExtractSettings(media, item.target);
      update({ media, settings });
      return [media, settings];
    };
    const options = {
      signal,
      onProgress: (progress) => update({ progress }),
      onPhase: (statusText) => update({ statusText }),
    };
    let result;
    try {
      result = await extractMedia(...await prepare(), options);
    } catch (error) {
      if (!(error instanceof SourceExpiredError)) throw error;
      // Source links only live for a while: read it again and go on.
      mediaById.current.delete(item.id);
      result = await extractMedia(...await prepare(), options);
    }
    autoSave(result);
    return result;
  }, { name: "extract", concurrency: isPhone() ? 2 : 4 });

  const { items } = queue;
  const hasItems = items.length > 0;

  const addLinks = (text) => {
    const { sources, rejected } = parseMediaLinks(text);
    const known = new Set(queue.items.map((item) => item.source.url));
    const fresh = sources.filter((source) => !known.has(source.url));
    if (fresh.length) {
      const added = fresh.map((source) => ({ id: ++uid, source, target, media: null, settings: null, status: "queued", progress: 0 }));
      added.forEach((item) => {
        void read(item.id, item.source).then((media) => {
          queue.patch(item.id, { media, settings: defaultExtractSettings(media, item.target) });
        }, (error) => {
          if (error?.media) queue.patch(item.id, { named: error.media });
        });
      });
      queue.add(added);
      setDraft("");
    }
    setNotice(rejected[0] || (fresh.length ? "" : sources.length ? "Already in the list." : text.trim() ? "No supported link found. Try YouTube, TikTok, Instagram or Facebook." : ""));
    return fresh.length;
  };
  const addRef = useRef(addLinks);
  addRef.current = addLinks;

  // Paste works anywhere on the page, not only inside the field.
  useEffect(() => {
    const onPaste = (event) => {
      if (event.target !== inputRef.current && event.target.closest?.("input, textarea, [contenteditable]")) return;
      const text = event.clipboardData?.getData("text") || "";
      if (!parseMediaLinks(text).sources.length) return;
      event.preventDefault();
      addRef.current(text);
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, []);

  const pasteFromClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text.trim()) addLinks(text);
      else setNotice("Your clipboard is empty. Copy a link first.");
    } catch {
      inputRef.current?.focus();
      setNotice("Paste your link into the field.");
    }
  };

  const chooseTarget = (value) => {
    setTarget(value);
    try { localStorage.setItem(STORAGE_KEY, value); } catch { /* private mode */ }
  };

  const remove = (id) => {
    mediaById.current.delete(id);
    queue.remove(id);
  };

  const kind = kindOfTarget(target);
  const hint = notice || TARGETS.find((entry) => entry.value === target)?.hint;

  return (
    <div className="flex min-h-[100svh] shrink-0 flex-col">
      <ToolShell align="left">
        <GlassCard>
          <TabBar tabs={KINDS} activeId={kind} onChange={(next) => next !== kind && chooseTarget(next === "video" ? "mp4" : "mp3")} />
          <Segmented key={kind} options={targetsOf(kind)} value={target} onChange={chooseTarget} />

          <form
            onSubmit={(event) => { event.preventDefault(); addLinks(draft); }}
            className="rounded-[12px] border border-border bg-white p-[5px] transition-colors duration-150 focus-within:border-text/50"
          >
            <div className="flex min-w-0 items-center gap-[8px] pl-[7px]">
            <Link2 size={16} strokeWidth={1.33} absoluteStrokeWidth className="shrink-0 text-alt-text" aria-hidden="true" />
            <input
              ref={inputRef}
              aria-label="Media links"
              name="media-link"
              type="text"
              inputMode="url"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              enterKeyHint="go"
              value={draft}
              onChange={(event) => { setDraft(event.target.value); setNotice(""); }}
              placeholder={hasItems ? "Paste more links…" : "Paste one or many links…"}
              className="h-[34px] min-w-0 flex-1 bg-transparent text-[14px] text-text outline-none placeholder:text-dalt-text"
            />
            <IconButton label="Paste from clipboard" Icon={ClipboardPaste} onClick={pasteFromClipboard} className="h-[34px] w-[34px] rounded-[8px]" />
            </div>
            <p aria-live="polite" className={cn("text-pretty px-[7px] pb-[4px] pt-[3px] text-[12px] leading-[16px]", notice ? "text-red-600" : "text-alt-text")}>{hint}</p>
          </form>

          <AnimatePresence initial={false} mode="popLayout">
            {hasItems && (
              <motion.div key="list" {...phaseSwap} className="w-full">
                <JobList items={items}>
                  {(item) => (
                    <MediaRow
                      item={item}
                      onChange={(settings) => queue.restart(item.id, { settings })}
                      onRetry={() => queue.restart(item.id)}
                      onRemove={() => remove(item.id)}
                    />
                  )}
                </JobList>
              </motion.div>
            )}
          </AnimatePresence>

          <JobActions
            items={items}
            verb="Extracting"
            zipName="filzy-music.zip"
            idle={draft.trim() ? { label: "Extract", onClick: () => addLinks(draft) } : hasItems ? null : { label: "Paste link", onClick: pasteFromClipboard }}
            onClear={() => { mediaById.current.clear(); queue.clear(); setNotice(""); }}
          />
        </GlassCard>
      </ToolShell>
    </div>
  );
}
