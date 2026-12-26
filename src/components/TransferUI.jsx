import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { CalendarDays, Check, ChevronDown, ChevronUp, Compass, Copy, Download, KeyRound, Link as LinkIcon, LoaderCircle, LockKeyhole, PartyPopper, QrCode, Share2, UploadCloud, WavesLadder, X } from "lucide-react";
import { FIELD, FileLine, ItemList } from "@/components/BeamUpload";
import { QRCode } from "@/components/QRCode";
import { CtaButton, IconButton, ProgressBar, ScrollFade, StackIcon } from "@/components/ui";
import { cn } from "@/lib/cn";
import { formatBytes, kindOf } from "@/lib/files";
import { phaseSwap } from "@/lib/motion";
import { copyText } from "@/lib/clipboard";
import { dropFileUrl } from "@/lib/drops";
import { MAX_TRANSFER_BYTES } from "@/lib/transferCompanion";
import { isInAppBrowser, isPhone, realBrowserUrl } from "@/lib/device";
import { useStoredFiles } from "@/hooks/useStoredFiles";

const EXPIRIES = [1, 7];

export function ExpirySelect({ value, onChange, className }) {
  return (
    <div className={cn("relative min-w-0 flex-1", className)}>
      <select
        aria-label="Link expiry"
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        className="h-[36px] w-full cursor-pointer appearance-none rounded-[10px] border border-border bg-white pl-[31px] pr-[28px] text-[13px] text-text outline-none transition-colors hover:bg-white-hover focus:border-text/50"
      >
        {EXPIRIES.map((days) => <option key={days} value={days}>{days} day{days === 1 ? "" : "s"}</option>)}
      </select>
      <CalendarDays size={14} strokeWidth={1.17} absoluteStrokeWidth className="pointer-events-none absolute left-[10px] top-[11px] text-alt-text" />
      <ChevronDown size={14} strokeWidth={1.17} absoluteStrokeWidth className="pointer-events-none absolute right-[9px] top-[11px] text-alt-text" />
    </div>
  );
}

export function TransferFileList({ items, onRemove, onOpen, mode, note, setNote, expiry, setExpiry, poolName, setPoolName, isDragging }) {
  const pool = mode === "pool";
  return (
    <>
      <ItemList items={items} onRemove={onRemove} onOpen={onOpen} isDragging={isDragging} limitBytes={MAX_TRANSFER_BYTES} />
      <div className="flex gap-[4px]">
        <ExpirySelect value={expiry} onChange={setExpiry} />
        <input
          value={pool ? poolName : note}
          onChange={(event) => (pool ? setPoolName : setNote)(event.target.value)}
          placeholder={pool ? "Pool name…" : "Leave note…"}
          maxLength={pool ? 80 : 100}
          className={cn(FIELD, "w-auto flex-1")}
        />
      </div>
    </>
  );
}

export function TransferAdvancedSettings({ password, setPassword, maxDownloads, setMaxDownloads }) {
  return (
      <div className="flex flex-col gap-[4px] rounded-[12px] border border-border bg-bg p-[6px]">
        <div className="relative">
          <KeyRound size={14} strokeWidth={1.17} absoluteStrokeWidth className="pointer-events-none absolute left-[10px] top-[11px] text-alt-text" />
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="Password (optional)"
            minLength={4}
            maxLength={100}
            className="h-[36px] w-full rounded-[10px] border border-border bg-white pl-[31px] pr-[10px] text-[13px] text-text outline-none placeholder:text-dalt-text focus:border-text/50"
          />
        </div>
        <div className="relative">
          <select
            aria-label="Automatic deletion after downloads"
            value={maxDownloads}
            onChange={(event) => setMaxDownloads(Number(event.target.value))}
            className="h-[36px] w-full cursor-pointer appearance-none rounded-[10px] border border-border bg-white px-[10px] pr-[28px] text-[13px] text-text outline-none transition-colors hover:bg-white-hover focus:border-text/50"
          >
            <option value={0}>Keep until expiry</option>
            <option value={1}>Delete after 1 download</option>
            <option value={5}>Delete after 5 downloads</option>
            <option value={10}>Delete after 10 downloads</option>
            <option value={50}>Delete after 50 downloads</option>
          </select>
          <ChevronDown size={14} strokeWidth={1.17} absoluteStrokeWidth className="pointer-events-none absolute right-[9px] top-[11px] text-alt-text" />
        </div>
      </div>
  );
}

// Average speed over the last few seconds, so the estimate does not jump around.
function useUploadSpeed(bytes, active) {
  const samples = useRef([]);
  const [speed, setSpeed] = useState(0);
  useEffect(() => {
    if (!active) {
      samples.current = [];
      return;
    }
    const now = performance.now();
    samples.current = [...samples.current.filter((sample) => now - sample.at < 8000), { at: now, bytes }];
    const first = samples.current[0];
    if (now - first.at > 1200) setSpeed(Math.max(0, ((bytes - first.bytes) * 1000) / (now - first.at)));
  }, [bytes, active]);
  return speed;
}

function timeLeft(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return "";
  if (seconds < 60) return `${Math.max(1, Math.round(seconds))}s left`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} min left`;
  return `${(seconds / 3600).toFixed(1)} h left`;
}

export function TransferProgress({ state, localProgress, transferProgress, totalBytes = 0, error, onCancel, onRetry }) {
  const staging = ["receiving", "staging", "opening", "loading-files"].includes(state);
  const value = Math.max(localProgress || 0, transferProgress || 0);
  const sent = value * totalBytes;
  const speed = useUploadSpeed(sent, !staging && !error);
  const finishing = value >= 1;
  const label = staging ? "Preparing your files…" : finishing ? "Creating your link…" : "Uploading your files…";
  const detail = staging || finishing
    ? "This only takes a moment."
    : totalBytes
      ? [`${formatBytes(sent)} of ${formatBytes(totalBytes)}`, speed > 0 && timeLeft((totalBytes - sent) / speed)].filter(Boolean).join(" · ")
      : `${Math.round(value * 100)}% complete`;
  return (
    <div className="flex flex-col gap-[8px]">
      <div className="flex min-h-[126px] flex-col items-center justify-center gap-[9px] rounded-[12px] border border-border bg-bg px-[18px] text-center">
        <StackIcon Icon={UploadCloud} />
        <div>
          <p className="text-[14px] text-text">{error || label}</p>
          {!error && <p className="mt-[1px] text-[12px] tabular-nums text-alt-text">{detail}</p>}
        </div>
        {!error && <ProgressBar value={value || 0} className="max-w-[240px]" />}
      </div>
      {error ? (
        <div className="flex gap-[4px]"><CtaButton label="Try again" onClick={onRetry} /><IconButton label="Back" Icon={X} onClick={onCancel} /></div>
      ) : (
        <CtaButton label="Cancel upload" onClick={onCancel} />
      )}
    </div>
  );
}

export function TransferLoading({ label = "Opening…" }) {
  return (
    <div role="status" className="flex min-h-[126px] flex-col items-center justify-center gap-[9px] rounded-[12px] border border-border bg-bg px-[18px] text-center">
      <StackIcon Icon={LoaderCircle} spin />
      <p className="text-[14px] text-text">{label}</p>
    </div>
  );
}

/* Pass a link on. Phones open the share sheet right here, because leaving the
   page to paste a link somewhere would freeze a running Beam. */
export function ShareLink({ url, quiet = false, children }) {
  const [copied, setCopied] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = async () => {
    if (!await copyText(url)) return;
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 1600);
  };
  const canShare = Boolean(navigator.share);
  const share = () => void navigator.share({ url }).catch((error) => { if (error?.name !== "AbortError") void copy(); });
  const shareFirst = canShare && isPhone();
  return (
    <>
      <div className="flex gap-[4px]">
        {shareFirst
          ? <><CtaButton quiet={quiet} label="Share link" onClick={share} /><IconButton label={copied ? "Copied" : "Copy link"} Icon={copied ? Check : Copy} onClick={copy} /></>
          : <><CtaButton quiet={quiet} label={copied ? "Copied!" : "Copy link"} onClick={copy} />{canShare && <IconButton label="Share link" Icon={Share2} onClick={share} />}</>}
        <IconButton label={showQr ? "Hide QR code" : "Show QR code"} Icon={showQr ? ChevronUp : QrCode} expanded={showQr} onClick={() => setShowQr((value) => !value)} />
        {children}
      </div>
      <QrPanel open={showQr} value={url} />
    </>
  );
}

/* Shown only inside apps whose built-in browser cannot save files. */
export function InAppHint() {
  if (!isInAppBrowser()) return null;
  return (
    <a href={realBrowserUrl(window.location.href)} onClick={() => void copyText(window.location.href)} className="press flex w-full items-center gap-[10px] rounded-[12px] border border-border bg-white p-[10px] pl-[12px]">
      <Compass size={18} strokeWidth={1.33} absoluteStrokeWidth className="shrink-0 text-text" />
      <span className="flex min-w-0 flex-col">
        <span className="text-[14px] leading-[19px] text-text">Open in your browser</span>
        <span className="text-pretty text-[12px] leading-[16px] text-alt-text">This app can't save files. The link is copied when you tap.</span>
      </span>
    </a>
  );
}

export function TransferSuccess({ shareUrl, pool = false, onReset }) {
  return (
    <div className="flex flex-col gap-[8px]">
      <div className="flex min-h-[110px] flex-col items-center justify-center gap-[9px] rounded-[12px] border border-border bg-bg px-[18px] text-center">
        <StackIcon Icon={pool ? WavesLadder : PartyPopper} />
        <div><p className="text-[14px] text-text">{pool ? "Your pool is open!" : "Upload successful!"}</p><p className="text-[12px] text-alt-text">{pool ? "Share the link and let everyone add files." : "Send the link to anyone."}</p></div>
      </div>
      <ShareLink url={shareUrl}>{onReset && <IconButton label="Close" Icon={X} onClick={onReset} />}</ShareLink>
    </div>
  );
}

export function DropReceiveCard({ share, accessToken = "" }) {
  const days = Math.max(0, Math.ceil((share.expiresAt - Date.now()) / (24 * 60 * 60 * 1000)));
  const files = share.files.map((file, index) => ({ ...file, url: dropFileUrl(share.id, index, accessToken) }));
  const stored = useStoredFiles(files, "filzy-files.zip");
  const total = share.files.reduce((sum, file) => sum + (file.size || 0), 0);
  return (
    <>
      <div className="flex min-h-[104px] flex-col items-center justify-center gap-[8px] rounded-[12px] border border-border bg-bg px-[18px] py-[12px] text-center">
        <StackIcon Icon={LinkIcon} />
        <div>
          <p className="text-[14px] text-text">{stored.ready ? "Ready to save!" : "Files shared with Filzy"}</p>
          <p className="text-pretty text-[12px] text-alt-text">{share.note || `${files.length} file${files.length === 1 ? "" : "s"}, ${formatBytes(total)}`}</p>
          <p className="text-[12px] text-alt-text">{days > 0 ? `Expires in ${days} day${days === 1 ? "" : "s"}` : "Expires today"}</p>
        </div>
      </div>
      <ScrollFade className="max-h-[min(300px,45svh)]">
        {files.map((file) => (
          <DownloadLine key={file.url} file={file} href={file.url} />
        ))}
      </ScrollFade>
      <InAppHint />
      {stored.error && <p role="alert" className="rounded-[10px] bg-white px-[10px] py-[7px] text-center text-[12px] text-red-600">{stored.error}</p>}
      <CtaButton label={stored.label} progress={stored.progress} disabled={stored.busy} onClick={() => void stored.run()} />
    </>
  );
}

/* A stored file behind a download link. */
export function DownloadLine({ file, href }) {
  return (
    <FileLine
      item={{ kind: kindOf({ name: file.name, type: file.kind || "" }) }}
      name={file.name}
      detail={formatBytes(file.size)}
      href={href}
      action={<Download size={15} strokeWidth={1.33} absoluteStrokeWidth className="mr-[3px] shrink-0 text-alt-text transition-[color,transform] duration-200 ease-out group-hover/line:translate-y-[1px] group-hover/line:text-text" />}
    />
  );
}

export function QrPanel({ open, value }) {
  return (
    <AnimatePresence initial={false} mode="popLayout">
      {open && <motion.div {...phaseSwap} className="w-full rounded-[12px] border border-border bg-white p-[16px]"><QRCode value={value} /></motion.div>}
    </AnimatePresence>
  );
}

/* A centered icon with one sentence, for errors and closed links. */
export function Notice({ Icon, children }) {
  return (
    <div className="flex min-h-[126px] flex-col items-center justify-center gap-[9px] rounded-[12px] border border-border bg-bg px-[18px] py-[14px] text-center">
      <StackIcon Icon={Icon} />
      <p className="text-pretty text-[13px] leading-[18px] text-alt-text">{children}</p>
    </div>
  );
}

export function PasswordGate({ title, cta, password, setPassword, error, onUnlock }) {
  const ready = password.length >= 4;
  return (
    <form className="contents" onSubmit={(event) => { event.preventDefault(); if (ready) void onUnlock(); }}>
      <div className="flex min-h-[112px] flex-col items-center justify-center gap-[8px] rounded-[12px] border border-border bg-bg px-[18px] text-center">
        <StackIcon Icon={LockKeyhole} />
        <div><p className="text-[14px] text-text">Password required</p><p className="text-[12px] text-alt-text">{title}</p></div>
      </div>
      <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Password" autoFocus enterKeyHint="go" className={cn(FIELD, "h-[38px]")} />
      {error && <p role="alert" className="px-[4px] text-center text-[12px] text-red-600">{error}</p>}
      <CtaButton label={cta} disabled={!ready} onClick={onUnlock} />
    </form>
  );
}
