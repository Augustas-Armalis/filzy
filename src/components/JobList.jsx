import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowDownToLine, Plus, RotateCw, Settings2 } from "lucide-react";
import { RemoveButton, splitName } from "@/components/BeamUpload";
import { CtaButton, GhostButton, IconButton, ProgressBar, ScrollFade } from "@/components/ui";
import { summarize } from "@/hooks/useJobQueue";
import { cn } from "@/lib/cn";
import { isIOS } from "@/lib/device";
import { phaseSwap, row } from "@/lib/motion";
import { saveAll, saveOne } from "@/lib/save";

/* The working list shared by the extractor, compressor and converter: every
   file is a row that runs by itself, and the button below sums them up. */

const SMALL = "h-[34px] w-[34px] rounded-[9px]";

export function JobRow({ item, thumb, name, detail, control, settings, onRetry, onRemove }) {
  const [open, setOpen] = useState(false);
  const { status } = item;
  const working = status === "working" || status === "queued";
  const failed = status === "error";
  const [head, tail] = splitName(name);
  return (
    <div className="rounded-[12px] border border-border bg-white">
      <div className="flex min-w-0 items-center gap-[8px] p-[6px] pr-[8px]">
        {thumb}
        <div className="flex min-w-0 flex-1 flex-col">
          <p className="flex min-w-0 text-[14px] leading-[19px] text-text" title={name}>
            <span className="overflow-hidden text-ellipsis whitespace-pre">{head}</span>
            {tail && <span className="shrink-0 whitespace-pre">{tail}</span>}
          </p>
          <p role={failed ? "alert" : undefined} className={cn("text-[12px] leading-[16px] tabular-nums", failed ? "line-clamp-3 text-red-600" : "truncate text-alt-text")}>
            {failed ? item.error : detail}
          </p>
          {working && <ProgressBar value={item.progress} className="mb-[2px] mt-[4px] h-[3px]" />}
        </div>
        {status === "done" && <IconButton label={`Save ${item.result.name}`} Icon={ArrowDownToLine} onClick={() => void saveOne(item.result)} className={SMALL} />}
        {failed && onRetry && <IconButton label="Try again" Icon={RotateCw} onClick={onRetry} className={SMALL} />}
        {!failed && status !== "done" && control}
        {settings && <IconButton label="Settings" Icon={Settings2} expanded={open} onClick={() => setOpen((value) => !value)} className={cn(SMALL, open && "bg-bg-hover")} />}
        <RemoveButton label={working ? `Cancel ${name}` : `Remove ${name}`} onClick={onRemove} />
      </div>
      <AnimatePresence initial={false} mode="popLayout">
        {open && settings && <motion.div {...phaseSwap} className="w-full">{settings}</motion.div>}
      </AnimatePresence>
    </div>
  );
}

export function JobList({ items, children, className = "max-h-[min(440px,46svh)]" }) {
  return (
    <ScrollFade className={className}>
      <AnimatePresence initial={false} mode="popLayout">
        {items.map((item) => <motion.div key={item.id} {...row}>{children(item)}</motion.div>)}
      </AnimatePresence>
    </ScrollFade>
  );
}

/* What is in the list so far, and the way to add more. */
export function ListHeader({ isDragging, onOpen, children }) {
  return (
    <div className={cn("flex w-full items-center justify-between gap-[8px] rounded-[12px] border border-dashed bg-bg p-[7px] pl-[12px] transition-colors duration-150", isDragging ? "border-text bg-bg-hover" : "border-border")}>
      <p className={cn("min-w-0 truncate text-[14px] tabular-nums", isDragging ? "text-text" : "text-alt-text")}>{isDragging ? "Drop here!" : children}</p>
      <GhostButton Icon={Plus} onClick={onOpen}>Add more</GhostButton>
    </div>
  );
}

/* The main button. `idle` is what it offers while nothing is running or done. */
export function JobActions({ items, verb, zipName, idle, onClear }) {
  const [packing, setPacking] = useState(null);
  const { total, done, active, progress } = summarize(items);
  const save = async () => {
    setPacking(0);
    try {
      await saveAll(items.filter((item) => item.status === "done").map((item) => item.result), zipName, setPacking);
    } finally {
      setPacking(null);
    }
  };
  const saveLabel = done === 1 ? "Save file" : isIOS() ? `Save ${done} files` : `Save ${done} files as ZIP`;
  const button = packing ? { label: `Packing ${Math.round(packing * 100)}%`, progress: packing, disabled: true }
    : active ? { label: total === 1 ? `${verb} ${Math.round(progress * 100)}%` : `${verb} ${done + 1 > total ? total : done + 1} of ${total}`, progress, disabled: true }
    : idle || (done ? { label: saveLabel, onClick: save } : { label: verb, disabled: true });
  return (
    <div className="flex gap-[4px]">
      <CtaButton {...button} />
      {items.length > 0 && <GhostButton onClick={onClear} className="h-[38px] shrink-0 rounded-[11px] px-[14px]">{active ? "Stop" : "Clear"}</GhostButton>}
    </div>
  );
}

export function RowNotice({ children }) {
  return (
    <AnimatePresence initial={false} mode="popLayout">
      {children && <motion.p role="status" {...phaseSwap} className="w-full text-pretty rounded-[10px] bg-white px-[10px] py-[8px] text-center text-[12px] leading-[16px] text-alt-text">{children}</motion.p>}
    </AnimatePresence>
  );
}
