import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Radio, Users, WifiOff, Signal, User, X, Settings2, Download, BadgeCheck, Check, Loader, Zap } from "lucide-react";
import { FileLine, ItemList, RemoveButton } from "@/components/BeamUpload";
import { InAppHint, ShareLink } from "@/components/TransferUI";
import { CtaButton, GlassCard, IconButton, ProgressBar, ScrollFade, StackIcon, SwitchRow } from "@/components/ui";
import { cn } from "@/lib/cn";
import { isIOS, isPhone } from "@/lib/device";
import { formatBytes } from "@/lib/files";
import { phaseSwap, row } from "@/lib/motion";

// Shown as the recipient subtitle when the sharer left no note.
const DEFAULT_NOTE = "Download now, while the sender is still online";

// Compact "time left" from seconds: 45s, 3m 20s, 1h 4m.
function formatEta(secs) {
  if (!(secs > 0) || secs > 24 * 3600) return "";
  const s = Math.max(1, Math.round(secs));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

const STATUS = {
  downloading: { Icon: Download, label: "Downloading…", dot: "bg-blue-500", pulse: true },
  downloaded: { Icon: BadgeCheck, label: "Downloaded!", dot: "bg-yellow-400" },
  connected: { Icon: null, label: "Connected", dot: "bg-green-500" },
  offline: { Icon: null, label: "Offline", dot: "bg-red-500" },
};

function StatPill({ Icon, children, green }) {
  return (
    <div className="flex h-[32px] flex-1 items-center justify-center gap-[4px] rounded-[9px] border border-border bg-white">
      <Icon size={14} strokeWidth={1.17} absoluteStrokeWidth className={cn("transition-colors duration-150", green ? "text-green-500" : "text-alt-text")} />
      <p className={cn("text-[14px] tabular-nums transition-colors duration-150", green ? "text-green-600" : "text-alt-text")}>{children}</p>
    </div>
  );
}

// The "centered icon + title + subtitle" box (live / empty / stopped / recipient).
function StatusBox({ Icon, title, subtitle, iconClass, spin }) {
  return (
    <div className="flex flex-col items-center justify-center gap-[8px] rounded-[12px] border border-border bg-bg px-[12px] pb-[16px] pt-[12px]">
      <StackIcon Icon={Icon} iconClassName={iconClass} spin={spin} />
      <div className="flex flex-col items-center gap-[1px] text-center">
        <p className="text-balance text-[15px] leading-[20px] text-text">{title}</p>
        <p className="text-pretty text-[12px] leading-[16px] text-alt-text">{subtitle}</p>
      </div>
    </div>
  );
}

/* One bar for the whole transfer. */
function TotalBar({ value, children }) {
  return (
    <div className="flex items-center gap-[8px] rounded-[10px] border border-border bg-white px-[10px] py-[9px]">
      <ProgressBar value={value} className="h-[4px] min-w-0 flex-1" />
      <span className="shrink-0 text-[12px] tabular-nums text-alt-text">{children}</span>
    </div>
  );
}

function UserRow({ user, onRemove }) {
  const s = STATUS[user.status] || STATUS.connected;
  return (
    <div className="flex items-center gap-[8px] rounded-[12px] border border-border bg-white p-[6px] pr-[8px]">
      <div className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-[7px] border border-border/50 bg-bg">
        <User size={20} strokeWidth={1.5} absoluteStrokeWidth className="text-alt-text" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-[3px]">
        <p className="truncate text-[14px] text-text">{user.name}</p>
        {user.status === "downloading" ? (
          <div className="flex min-w-0 items-center gap-[6px] text-[12px] text-alt-text">
            <ProgressBar value={user.progress} className="h-[3px] min-w-0 flex-1" />
            <span className="shrink-0 tabular-nums">{Math.round((user.progress || 0) * 100)}%</span>
          </div>
        ) : (
          <div className="flex min-w-0 items-center gap-[5px] text-[12px] text-alt-text">
            {s.Icon && <s.Icon size={12} strokeWidth={1} absoluteStrokeWidth className="shrink-0" />}
            <span className="shrink-0">{s.label}</span>
            <div className={cn("h-[3.5px] w-[3.5px] shrink-0 rounded-full", s.dot, s.pulse && "animate-pulse")} />
            <span className="truncate">{user.location}</span>
          </div>
        )}
      </div>
      <RemoveButton label="Disconnect" onClick={onRemove} />
    </div>
  );
}

// The streamed-files settings: add / remove files live + Overdrive. Edits are
// applied to the running beam (manifest is rebroadcast to every recipient).
function FileModule({ items, onRemove, onAddMore, isDragging, overdrive, onToggleOverdrive }) {
  return (
    <>
      <ItemList items={items} onRemove={onRemove} onOpen={onAddMore} isDragging={isDragging} className="max-h-[200px]" />
      <SwitchRow label="Overdrive" Icon={Zap} iconClassName={overdrive && "fill-green-500 text-green-500"} on={overdrive} onChange={onToggleOverdrive} />
    </>
  );
}

// Left card: the live server + copy link / QR / share.
function ServerCard({ shareUrl }) {
  return (
    <GlassCard width="max-w-[280px]">
      <StatusBox Icon={Radio} iconClass="text-green-500 animate-pulse [animation-duration:2.4s]" title="Your server is live!" subtitle={isPhone() ? "Keep Filzy open until they have the files" : "It's available as long as you run it here"} />
      <ShareLink url={shareUrl} />
    </GlassCard>
  );
}

// Right card: live stats + connected users (or empty) + stop + (toggled) file settings.
function StreamCard({ users, speed, items, onStop, onKick, onOverdrive, onAddMore, onRemove, isDragging }) {
  const [filesOpen, setFilesOpen] = useState(false);
  const [overdrive, setOverdrive] = useState(false);
  const online = users.filter((user) => user.status !== "offline").length;
  const downloading = users.filter((user) => user.status === "downloading");
  const average = downloading.length ? downloading.reduce((sum, user) => sum + (user.progress || 0), 0) / downloading.length : 0;

  const toggleOverdrive = () => {
    const next = !overdrive;
    setOverdrive(next);
    onOverdrive?.(next);
  };

  return (
    <GlassCard width="max-w-[280px]">
      <div className="flex gap-[4px]">
        <StatPill Icon={Signal} green={overdrive}>{formatBytes(speed || 0)}/s</StatPill>
        <StatPill Icon={User}>{online} online</StatPill>
      </div>
      <AnimatePresence initial={false} mode="popLayout">
        {/* One summary bar averaging everyone currently downloading. */}
        {downloading.length > 1 && (
          <motion.div key="average" {...phaseSwap} className="w-full"><TotalBar value={average}>{Math.round(average * 100)}%</TotalBar></motion.div>
        )}
        {users.length ? (
          <motion.div key="users" {...phaseSwap} className="w-full">
            <ScrollFade className="max-h-[210px]">
              <AnimatePresence initial={false} mode="popLayout">
                {users.map((user) => (
                  <motion.div key={user.id} {...row}><UserRow user={user} onRemove={() => onKick?.(user.id)} /></motion.div>
                ))}
              </AnimatePresence>
            </ScrollFade>
          </motion.div>
        ) : (
          <motion.div key="empty" {...phaseSwap} className="w-full">
            <StatusBox Icon={Users} title="Users will appear here" subtitle="Keep this page open while transferring" />
          </motion.div>
        )}
      </AnimatePresence>
      <div className="flex gap-[4px]">
        <CtaButton label="Stop streaming" onClick={onStop} />
        <IconButton label="Files and settings" Icon={filesOpen ? X : Settings2} expanded={filesOpen} onClick={() => setFilesOpen((value) => !value)} />
      </div>
      <AnimatePresence initial={false} mode="popLayout">
        {filesOpen && (
          <motion.div {...phaseSwap} className="flex w-full flex-col gap-[8px]">
            <FileModule items={items} onRemove={onRemove} onAddMore={onAddMore} isDragging={isDragging} overdrive={overdrive} onToggleOverdrive={toggleOverdrive} />
          </motion.div>
        )}
      </AnimatePresence>
    </GlassCard>
  );
}

export function Streaming({ shareUrl, ...stream }) {
  return (
    <div className="flex w-[280px] max-w-full flex-col items-center gap-[10px] lg:w-[570px] lg:flex-row lg:items-center">
      <ServerCard shareUrl={shareUrl} />
      <StreamCard {...stream} />
    </div>
  );
}

export function StreamStopped({ onUploadMore }) {
  return (
    <>
      <StatusBox Icon={WifiOff} title="Stream stopped!" subtitle="Nobody can access the files anymore" />
      <CtaButton label="Upload more" onClick={onUploadMore} />
    </>
  );
}

/* ── Recipient side: what someone opening a shared link sees ──────────────── */

const LINE_ICON = { size: 15, strokeWidth: 1.33, absoluteStrokeWidth: true };

export function Receive({ note, files, status, progress, speed, connection, saveLabel, onSaveOne, onSaveAll }) {
  // Byte-weighted, so a small file finishing doesn't make the bar jump.
  const engaged = files.filter((file) => ["downloading", "done"].includes(status[file.id]?.state));
  const total = engaged.reduce((sum, file) => sum + file.size, 0);
  const done = engaged.reduce((sum, file) => sum + file.size * (status[file.id].state === "done" ? 1 : progress[file.id] || 0), 0);
  const active = engaged.some((file) => status[file.id].state === "downloading");
  const finished = files.length > 0 && files.every((file) => status[file.id]?.state === "done");
  const overall = total ? done / total : Number(finished);
  const percent = Math.floor(overall * 100);
  const offline = connection !== "connected" && !finished;
  const eta = active && speed > 0 ? formatEta((total - done) / speed) : "";

  const heading = offline
    ? connection === "unreachable"
      ? { Icon: WifiOff, title: "Waiting for the sender", subtitle: "Keep this open. It continues where it stopped." }
      : { Icon: Loader, spin: true, title: "Reconnecting…", subtitle: "Your progress is safe" }
    : finished
      ? { Icon: BadgeCheck, iconClass: "text-green-600", title: "Everything arrived!", subtitle: isIOS() ? "Tap save to keep them on this device" : "Now go and thank your friend" }
      : { Icon: Radio, title: "Someone is sending you files!", subtitle: note?.trim() || DEFAULT_NOTE };

  return (
    <>
      <StatusBox {...heading} />
      <AnimatePresence initial={false} mode="popLayout">
        {engaged.length > 0 && !finished && (
          <motion.div {...phaseSwap} className="flex w-full flex-col gap-[4px]">
            <div className="flex gap-[4px]">
              <StatPill Icon={Signal} green={active && !offline}>{formatBytes(offline ? 0 : speed || 0)}/s</StatPill>
              <StatPill Icon={Download}>{percent}%</StatPill>
            </div>
            <TotalBar value={overall}>{eta && !offline ? `${eta} left` : `${formatBytes(done)} of ${formatBytes(total)}`}</TotalBar>
          </motion.div>
        )}
      </AnimatePresence>
      <ScrollFade className="max-h-[min(280px,40svh)]">
        {files.map((file) => {
          const entry = status[file.id];
          const saved = entry?.state === "done";
          return (
            <FileLine
              key={file.id}
              item={{ ...file, url: entry?.url }}
              name={file.name}
              progress={entry?.state === "downloading" ? progress[file.id] || 0 : null}
              detail={saved ? `${formatBytes(file.size)}, tap to save${isIOS() ? "" : " again"}` : entry?.error || formatBytes(file.size)}
              onClick={() => onSaveOne(file.id)}
              action={saved
                ? <Check {...LINE_ICON} className="mr-[3px] shrink-0 text-green-600" />
                : <Download {...LINE_ICON} className="mr-[3px] shrink-0 text-alt-text transition-colors duration-150 group-hover/line:text-text" />}
            />
          );
        })}
      </ScrollFade>
      <InAppHint />
      <CtaButton label={saveLabel || (active ? `Downloading… ${percent}%` : files.length === 1 ? "Download" : "Download all")} progress={active && !saveLabel ? percent / 100 : undefined} onClick={onSaveAll} disabled={active} />
    </>
  );
}

// Before the file list is known: connecting, or nobody there.
const RECEIVE_STATUS = {
  connecting: { Icon: Loader, spin: true, title: "Connecting…", subtitle: "Linking you to the sender" },
  unreachable: { Icon: WifiOff, title: "Can't reach the sender yet", subtitle: "Still trying. Ask them to keep their Filzy page open." },
  closed: { Icon: WifiOff, title: "Connection closed", subtitle: "The sender stopped sharing these files.", retry: true },
};

export function ReceiveStatus({ state, onRetry }) {
  const { retry, ...box } = RECEIVE_STATUS[state] || RECEIVE_STATUS.connecting;
  return (
    <>
      <StatusBox {...box} />
      {retry && <CtaButton label="Try again" onClick={onRetry} />}
    </>
  );
}
