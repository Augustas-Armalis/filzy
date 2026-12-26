import { useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { motion } from "framer-motion";
import { ArrowRightLeft, Plus } from "lucide-react";
import { Thumb } from "@/components/BeamUpload";
import { ConversionSettings, defaultConversionSettings } from "@/components/ConversionSettings";
import { ConvertFormatPicker } from "@/components/ConvertFormatPicker";
import { JobActions, JobList, JobRow, ListHeader, RowNotice } from "@/components/JobList";
import { SvgTraceWorkspace } from "@/components/SvgTraceWorkspace";
import { ToolShell } from "@/components/ToolShell";
import { Dropzone, GlassCard, Phases } from "@/components/ui";
import { seoPageForPath } from "@/content/seoCatalog";
import { flattenDrop, useFileDrop } from "@/hooks/useFileDrop";
import { useJobQueue } from "@/hooks/useJobQueue";
import { convertFile } from "@/lib/convert";
import { formatBytes, kindOf } from "@/lib/files";
import {
  acceptForFormat,
  catalogFormatByValue,
  categoryOf,
  enabledOutputValuesForFile,
  fileMatchesFormat,
  formatByValue,
  FORMATS,
  normalizeFormatValue,
  outputsFor,
  outputValuesForSourceValue,
  pickerCatalog,
  sourceValueOf,
} from "@/lib/formats";
import { canWriteAvif } from "@/lib/raster";
import { pageJsonLd, toolJsonLd, useSeo } from "@/lib/seo";

let uid = 0;
const SETTINGS_STORAGE_KEY = "filzy:conversion-settings:v2";
const COMMON_TARGET = { image: "jpg", video: "mp4", audio: "mp3" };
const SUBTITLE_TARGET = { srt: "vtt", vtt: "srt" };

function storedSettings(target) {
  if (!target) return {};
  try {
    return JSON.parse(window.localStorage.getItem(SETTINGS_STORAGE_KEY) || "{}")[target] || {};
  } catch {
    return {};
  }
}

function rememberSettings(target, settings) {
  if (!target) return;
  try {
    const current = JSON.parse(window.localStorage.getItem(SETTINGS_STORAGE_KEY) || "{}");
    window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({ ...current, [target]: settings }));
  } catch {
    /* Private browsing/storage limits should never block conversion. */
  }
}

function targetCategory(file, target) {
  return formatByValue(target)?.category || categoryOf(file);
}

function settingsFor(file, target) {
  const saved = storedSettings(target);
  const settings = { ...defaultConversionSettings(targetCategory(file, target), target), ...saved };
  if (target === "svg" && !saved.svgQuality) {
    if (saved.svgResolution === "original" || saved.svgDetail === "maximum") settings.svgQuality = "max";
    else if (Number(saved.svgResolution) > 0 && Number(saved.svgResolution) <= 900) settings.svgQuality = "fast";
  }
  return settings;
}

function possibleTargets(file) {
  const values = enabledOutputValuesForFile(file);
  if (!canWriteAvif()) values.delete("avif");
  return values;
}

// The chosen format where the file can become it, else the most useful one.
function targetFor(file, preferred) {
  const enabled = possibleTargets(file);
  if (preferred !== "any" && enabled.has(preferred)) return preferred;
  const source = normalizeFormatValue(sourceValueOf(file));
  const common = SUBTITLE_TARGET[source] || COMMON_TARGET[categoryOf(file)];
  if (common && common !== source) return common;
  return outputsFor(categoryOf(file)).find((option) => option.value !== source)?.value
    || [...enabled].find((value) => normalizeFormatValue(value) !== source);
}

const tracesSvg = (file, target) => target === "svg" && categoryOf(file) === "image";
const nameOfFormat = (value) => catalogFormatByValue(value)?.label || value.toUpperCase();

function ConvertRow({ item, queue, onForget }) {
  const { file, target, settings, status } = item;
  const outputs = useMemo(() => pickerCatalog(possibleTargets(file)), [file]);
  const svg = tracesSvg(file, target);
  const idle = status === "idle";
  const from = nameOfFormat(sourceValueOf(file));

  const retarget = (next) => {
    const change = { target: next, settings: settingsFor(file, next) };
    // Picking a format is the go-ahead, except for SVG, which has a preview to tune.
    if (tracesSvg(file, next)) queue.hold(item.id, change);
    else queue.restart(item.id, change);
  };
  const adjust = (next) => {
    rememberSettings(target, next);
    if (idle || svg) { queue.hold(item.id, { settings: next }); return; }
    queue.restart(item.id, { settings: next });
  };
  const picker = (
    <ConvertFormatPicker value={target} options={outputs} onChange={retarget} ariaLabel={`Convert ${file.name} to`} />
  );
  const controls = ConversionSettings({ category: targetCategory(file, target), target, value: settings, onChange: adjust });
  const detail = status === "done" ? `${from} → ${nameOfFormat(target)}, ${formatBytes(item.result.blob.size)}`
    : status === "queued" ? `${formatBytes(file.size)}, next up`
    : status === "working" ? item.statusText || `${from} → ${nameOfFormat(target)}`
    : `${from}, ${formatBytes(file.size)}`;

  return (
    <>
      <JobRow
        item={item}
        thumb={<Thumb item={item} />}
        name={file.name}
        detail={detail}
        control={idle && <div className="w-[92px] shrink-0">{picker}</div>}
        settings={svg || (idle && !controls) ? null : (
          <>
            {!idle && <div className="border-t border-border bg-bg p-[6px] pb-0">{picker}</div>}
            {controls && <div className={idle ? undefined : "[&>*]:border-t-0"}>{controls}</div>}
          </>
        )}
        onRetry={() => queue.restart(item.id)}
        onRemove={() => { onForget([item]); queue.remove(item.id); }}
      />
      {svg && (
        <div className="mt-[4px] overflow-hidden rounded-[12px] border border-border bg-white">
          <SvgTraceWorkspace item={item} value={settings} onChange={adjust} disabled={status === "working"} />
        </div>
      )}
    </>
  );
}

export default function Convert() {
  const { pair } = useParams();
  const [routeFrom, routeTo] = useMemo(() => {
    if (!pair) return [null, null];
    const parts = pair.toLowerCase().split(/-to-|-2-|_to_/);
    return [catalogFormatByValue(parts[0])?.value || null, catalogFormatByValue(parts[1])?.value || null];
  }, [pair]);

  const [sourceFormat, setSourceFormat] = useState(routeFrom || "any");
  const [target, setTarget] = useState(routeTo || "any");
  const [notice, setNotice] = useState("");
  const [swapTurn, setSwapTurn] = useState(0);
  const inputRef = useRef(null);

  useEffect(() => {
    setSourceFormat(routeFrom || "any");
    setTarget(routeTo || "any");
  }, [routeFrom, routeTo]);

  const fromLabel = routeFrom ? catalogFormatByValue(routeFrom)?.label : null;
  const toLabel = routeTo ? catalogFormatByValue(routeTo)?.label : null;
  const seoTitle = fromLabel && toLabel ? `${fromLabel} to ${toLabel} converter` : "Free file converter";
  const seoDescription = fromLabel && toLabel ? `Convert ${fromLabel} to ${toLabel} locally in your browser.` : "Convert files locally in your browser with format-specific settings.";
  const path = pair ? `/convert/${pair}` : "/convert";
  const seoPage = seoPageForPath(path);
  useSeo({
    title: seoPage?.title || seoTitle,
    description: seoPage?.description || seoDescription,
    path,
    robots: pair && !seoPage ? "noindex, follow" : undefined,
    jsonLd: seoPage ? pageJsonLd(seoPage) : toolJsonLd({ name: seoTitle, description: seoDescription, path }),
  });

  const queue = useJobQueue((item, { signal, update }) => convertFile(item.file, item.target, {
    ...item.settings,
    signal,
    onStatus: (statusText) => update({ statusText }),
    onProgress: (progress) => update({ progress }),
  }), { name: "convert" });
  const { items } = queue;

  const inputOptions = useMemo(() => pickerCatalog([], "input"), []);
  const outputOptions = useMemo(() => pickerCatalog(sourceFormat === "any" ? FORMATS.map((format) => format.value) : outputValuesForSourceValue(sourceFormat)), [sourceFormat]);
  const tracing = items.some((item) => tracesSvg(item.file, item.target));
  const waiting = items.filter((item) => item.status === "idle");
  const isBusy = items.some((item) => ["queued", "working"].includes(item.status));

  const addFiles = (files) => {
    const matching = files.filter((file) => fileMatchesFormat(file, sourceFormat));
    const added = matching.map((file) => {
      const next = targetFor(file, target);
      if (!next) return null;
      const kind = kindOf(file);
      return {
        id: ++uid,
        file,
        kind,
        url: ["image", "video"].includes(kind) || categoryOf(file) === "image" ? URL.createObjectURL(file) : null,
        target: next,
        settings: settingsFor(file, next),
        // With a format chosen up front there is nothing left to ask.
        status: next === target && !tracesSvg(file, next) ? "queued" : "idle",
        progress: 0,
      };
    }).filter(Boolean);
    queue.add(added);
    const skipped = files.length - added.length;
    setNotice(target === "avif" && !canWriteAvif() ? "This browser can't make AVIF files, Safari can. Pick another format here."
      : !skipped ? "" : matching.length < files.length
      ? `Skipped ${skipped} file${skipped === 1 ? "" : "s"}. "From" is set to ${nameOfFormat(sourceFormat)}.`
      : `Skipped ${skipped} file${skipped === 1 ? "" : "s"} Filzy can't convert yet.`);
  };
  const isDragging = useFileDrop((entries) => addFiles(flattenDrop(entries)));
  const openPicker = () => inputRef.current?.click();

  const chooseTarget = (next) => {
    setTarget(next);
    if (next === "any") return;
    queue.items.forEach((item) => {
      if (item.target === next && item.status !== "idle") return;
      if (!possibleTargets(item.file).has(next)) return;
      const change = { target: next, settings: settingsFor(item.file, next) };
      if (tracesSvg(item.file, next)) queue.hold(item.id, change);
      else queue.restart(item.id, change);
    });
  };
  const chooseSource = (next) => {
    setSourceFormat(next);
    if (next !== "any" && target !== "any" && !outputValuesForSourceValue(next).has(target)) setTarget("any");
  };
  const swapFormats = () => {
    setSwapTurn((turn) => turn + 1);
    setSourceFormat(target);
    setTarget(sourceFormat !== "any" && target !== "any" && !outputValuesForSourceValue(target).has(sourceFormat) ? "any" : sourceFormat);
  };

  const forget = (list) => list.forEach((item) => item.url && URL.revokeObjectURL(item.url));
  const itemsRef = useRef(items);
  itemsRef.current = items;
  useEffect(() => () => forget(itemsRef.current), []);

  return (
    <div className="flex min-h-[100svh] shrink-0 flex-col">
      <ToolShell align="left">
        <GlassCard width={tracing ? "max-w-[760px]" : "max-w-[400px]"} className="transition-[max-width] duration-[360ms] ease-[cubic-bezier(0.22,1,0.36,1)]">
          <div className="flex w-full items-center gap-[6px]">
            <ConvertFormatPicker variant="hero" value={sourceFormat} options={inputOptions} onChange={chooseSource} allowAny label="From" ariaLabel="Input format" className="min-w-0 flex-1" />
            <motion.button
              type="button"
              onClick={swapFormats}
              animate={{ rotate: swapTurn * 180 }}
              transition={{ type: "spring", duration: 0.45, bounce: 0.15 }}
              className="relative flex h-[34px] w-[34px] shrink-0 cursor-pointer items-center justify-center rounded-full border border-border bg-white text-alt-text transition-colors duration-150 after:absolute after:-inset-[5px] after:content-[''] hover:bg-white-hover hover:text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-text/20"
              aria-label="Swap input and output formats"
            >
              <ArrowRightLeft size={15} strokeWidth={1.45} absoluteStrokeWidth />
            </motion.button>
            <ConvertFormatPicker variant="hero" value={target} options={outputOptions} onChange={chooseTarget} allowAny label="To" ariaLabel="Output format for all files" className="min-w-0 flex-1" />
          </div>

          <Phases id={items.length ? "list" : "empty"}>
            {items.length ? (
              <>
                <ListHeader isDragging={isDragging} onOpen={openPicker}>
                  {items.length} file{items.length === 1 ? "" : "s"}, {formatBytes(items.reduce((sum, item) => sum + item.file.size, 0))}
                </ListHeader>
                <JobList items={items} className={tracing ? "max-h-[min(640px,60svh)]" : undefined}>
                  {(item) => <ConvertRow item={item} queue={queue} onForget={forget} />}
                </JobList>
              </>
            ) : (
              <Dropzone isDragging={isDragging} onOpen={openPicker} Icon={Plus} title="Add files" subtitle={target === "any" ? "Images, video, audio, subtitles and data" : `They turn into ${nameOfFormat(target)} right away`} dragTitle="Drop files to convert" height="h-[158px]" />
            )}
          </Phases>
          <RowNotice>{notice}</RowNotice>
          <JobActions
            items={items}
            verb="Converting"
            zipName="filzy-converted.zip"
            idle={!items.length ? { label: "Choose files", onClick: openPicker }
              : waiting.length && !isBusy ? { label: waiting.length > 1 ? `Convert ${waiting.length} files` : "Convert", onClick: () => waiting.forEach((item) => queue.restart(item.id)) } : null}
            onClear={() => { forget(items); queue.clear(); setNotice(""); }}
          />
        </GlassCard>
        <input ref={inputRef} type="file" multiple hidden accept={acceptForFormat(sourceFormat)} onChange={(event) => { addFiles(Array.from(event.target.files || [])); event.target.value = ""; }} />
      </ToolShell>
    </div>
  );
}
