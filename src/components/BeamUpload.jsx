import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Plus, X, Folder, FileArchive, FileText, FileSpreadsheet, FileCode, File as FileIcon, Headphones, Image as ImageIcon, Film } from "lucide-react";
import { Dropzone, GhostButton, ProgressBar, ScrollFade } from "@/components/ui";
import { cn } from "@/lib/cn";
import { formatBytes } from "@/lib/files";
import { row } from "@/lib/motion";

const ICON_BY_KIND = {
  archive: FileArchive,
  pdf: FileText,
  doc: FileText,
  sheet: FileSpreadsheet,
  code: FileCode,
  text: FileText,
  audio: Headphones,
  image: ImageIcon,
  video: Film,
  folder: Folder,
  file: FileIcon,
};

const THUMB = "h-[42px] w-[42px] shrink-0 rounded-[7px] object-cover outline outline-1 -outline-offset-1 outline-black/10";

export function Thumb({ item }) {
  const { kind, url } = item;
  const [unreadable, setUnreadable] = useState(false);
  const preview = url && !unreadable;
  const onError = () => setUnreadable(true);
  if (kind === "image" && preview) return <img onError={onError} src={url} alt="" width="42" height="42" decoding="async" className={THUMB} />;
  // A still frame, not a playing video: a list of looping clips drains phones.
  if (kind === "video" && preview) return <video onError={onError} src={`${url}#t=0.1`} muted playsInline preload="metadata" width="42" height="42" className={THUMB} />;
  const Icon = ICON_BY_KIND[kind] || FileIcon;
  return (
    <div className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-[7px] border border-border/50 bg-bg">
      <Icon size={20} strokeWidth={1.5} absoluteStrokeWidth className="text-alt-text" />
    </div>
  );
}

export function DropBox({ isDragging, onOpen }) {
  return <Dropzone isDragging={isDragging} onOpen={onOpen} Icon={Plus} title="Add files" dragTitle="Drop files to add" subtitle="Unlimited file size! Be the server" />;
}

// Apple-style middle truncation: keep the start + a tail (the extension) always visible.
export function splitName(name) {
  const TAIL = 7;
  if (name.length <= TAIL + 4) return [name, ""];
  return [name.slice(0, -TAIL), name.slice(-TAIL)];
}

/* One file, anywhere in Filzy: thumbnail, name, a line of detail or progress,
   and an action. Give it onClick or href to make the whole row tappable. */
export function FileLine({ item, name, detail, progress, action, onClick, href, className }) {
  const [head, tail] = splitName(name);
  const Tag = href ? "a" : onClick ? "button" : "div";
  const working = progress != null;
  return (
    <Tag
      {...(href ? { href, download: "" } : onClick ? { type: "button", onClick } : {})}
      className={cn(
        "flex w-full items-center gap-[8px] rounded-[12px] border border-border bg-white p-[6px] pr-[9px] text-left",
        (href || onClick) && "press group/line hover:bg-white-hover",
        className,
      )}
    >
      <Thumb item={item} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 text-[14px] leading-[19px] text-text" title={name}>
          <span className="overflow-hidden text-ellipsis whitespace-pre">{head}</span>
          {tail && <span className="shrink-0 whitespace-pre">{tail}</span>}
        </span>
        <span className="flex min-h-[15px] items-center gap-[6px] text-[12px] leading-[16px] tabular-nums text-alt-text">
          {working && <ProgressBar value={progress} className="h-[3px] min-w-0 flex-1" />}
          <span className={working ? "shrink-0" : "truncate"}>{working ? `${Math.round(progress * 100)}%` : detail}</span>
        </span>
      </span>
      {action}
    </Tag>
  );
}

export function RemoveButton({ onClick, label = "Remove" }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="press group/x relative flex h-[24px] w-[24px] shrink-0 items-center justify-center rounded-[6px] after:absolute after:-inset-[9px] after:content-[''] hover:bg-bg-hover"
    >
      <X size={14} strokeWidth={1.33} absoluteStrokeWidth className="text-alt-text transition-colors duration-150 group-hover/x:text-text" />
    </button>
  );
}

export function Row({ item, onRemove }) {
  const isFolder = item.kind === "folder";
  const name = isFolder ? item.name : item.file.name;
  const detail = isFolder
    ? `${item.fileCount} file${item.fileCount === 1 ? "" : "s"}, ${formatBytes(item.size)}`
    : formatBytes(item.file.size);
  return <FileLine item={item} name={name} detail={detail} action={onRemove && <RemoveButton label={`Remove ${name}`} onClick={() => onRemove(item.id)} />} />;
}

/* Header with the total and "Add more", then the files themselves. */
export function ItemList({ items, onRemove, onOpen, isDragging, limitBytes = Infinity, className = "max-h-[min(300px,42svh)]" }) {
  const totalBytes = items.reduce((sum, item) => sum + (item.kind === "folder" ? item.size : item.file.size), 0);
  const over = totalBytes > limitBytes;
  return (
    <>
      <div className={cn("flex w-full items-center justify-between rounded-[12px] border border-dashed bg-bg p-[7px] pl-[12px] transition-colors duration-150", isDragging ? "border-text bg-bg-hover" : "border-border")}>
        <p className={cn("min-w-0 truncate text-[14px] tabular-nums", isDragging ? "text-text" : "text-alt-text")}>
          {isDragging ? "Drop here!" : <>{items.length} item{items.length === 1 ? "" : "s"}, <span className={cn(over && "text-red-600")}>{formatBytes(totalBytes)}</span></>}
        </p>
        <GhostButton Icon={Plus} onClick={onOpen}>Add more</GhostButton>
      </div>
      <ScrollFade className={className}>
        <AnimatePresence initial={false} mode="popLayout">
          {items.map((item) => (
            <motion.div key={item.id} {...row}>
              <Row item={item} onRemove={onRemove} />
            </motion.div>
          ))}
        </AnimatePresence>
      </ScrollFade>
    </>
  );
}

export const FIELD = "h-[36px] w-full min-w-0 rounded-[10px] border border-border bg-white px-[10px] text-[13px] text-text outline-none transition-colors duration-150 placeholder:text-dalt-text focus:border-text/50";

export function FileList({ items, onRemove, onOpen, note, setNote, isDragging }) {
  return (
    <>
      <ItemList items={items} onRemove={onRemove} onOpen={onOpen} isDragging={isDragging} />
      <input type="text" value={note} onChange={(event) => setNote(event.target.value)} placeholder="Leave note…" maxLength={100} className={FIELD} />
    </>
  );
}
