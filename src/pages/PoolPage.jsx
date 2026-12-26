import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Plus, Unlink, WavesLadder, X } from "lucide-react";
import { useParams } from "react-router-dom";
import { DownloadLine, InAppHint, Notice, PasswordGate, ShareLink, TransferLoading, TransferProgress } from "@/components/TransferUI";
import { CtaButton, GlassCard, IconButton, Phases, ScrollFade, StackIcon } from "@/components/ui";
import { cn } from "@/lib/cn";
import { row } from "@/lib/motion";
import { gatherDropItems, kindOf } from "@/lib/files";
import { addPoolTransfer, closePool, getPool, ownerSecretForPool, poolFileUrl, poolShareUrl, unlockPool } from "@/lib/pools";
import { cancelTransferJob, startHostedTransfer, waitForHostedTransfer } from "@/lib/transferCompanion";
import { useSeo } from "@/lib/seo";
import { useStoredFiles } from "@/hooks/useStoredFiles";

function daysLeft(expiresAt) {
  return Math.max(0, Math.ceil((expiresAt - Date.now()) / (24 * 60 * 60 * 1000)));
}

export default function PoolPage() {
  const { poolId = "" } = useParams();
  const [pool, setPool] = useState(null);
  const [phase, setPhase] = useState("loading");
  const [error, setError] = useState("");
  const [transfer, setTransfer] = useState({});
  const [password, setPassword] = useState("");
  const [accessToken, setAccessToken] = useState(() => sessionStorage.getItem(`filzy-pool-access:${poolId}`) || "");
  const inputRef = useRef(null);
  const abortRef = useRef(null);
  const pendingRef = useRef([]);
  const poolRef = useRef(null);
  const [isDragging, setIsDragging] = useState(false);
  const ownerSecret = ownerSecretForPool(poolId);
  const shareUrl = poolShareUrl(poolId);

  useSeo({ title: pool?.name ? `${pool.name} | Filzy Pool` : "Shared Filzy Pool", description: "Add and download files in a shared Filzy pool.", path: `/p/${poolId}`, robots: "noindex, nofollow" });

  const refresh = async () => {
    try { const next = await getPool(poolId, accessToken); setPool(next); setError(""); poolRef.current = next; setPhase((value) => value === "loading" || value === "error" ? "ready" : value); }
    catch (cause) {
      // One missed refresh must not replace a pool that is already on screen.
      if (poolRef.current && ![404, 410].includes(cause?.status)) return;
      poolRef.current = null;
      setPool(null);
      setError(cause?.message || "This pool is unavailable.");
      setPhase((value) => value === "uploading" ? value : "error");
    }
  };

  useEffect(() => {
    void refresh();
    const refreshVisible = () => { if (document.visibilityState === "visible") void refresh(); };
    const timer = window.setInterval(refreshVisible, 5000);
    document.addEventListener("visibilitychange", refreshVisible);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", refreshVisible); };
  }, [poolId, accessToken]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const unlock = async () => {
    try {
      const next = await unlockPool(poolId, password);
      sessionStorage.setItem(`filzy-pool-access:${poolId}`, next.accessToken);
      setAccessToken(next.accessToken);
      setPool(next);
      setPassword("");
      setError("");
    } catch (cause) { setError(cause?.message || "Incorrect password."); }
  };

  const upload = async (files) => {
    if (!files.length || !poolRef.current || poolRef.current.closed) return;
    pendingRef.current = files;
    const items = files.map((file, index) => ({ id: index, file, kind: kindOf(file) }));
    const controller = new AbortController();
    abortRef.current = controller;
    setPhase("uploading"); setTransfer({ state: "staging", localProgress: 0, transferProgress: 0 });
    try {
      const expiry = Math.max(1, daysLeft(poolRef.current.expiresAt));
      const supportedExpiry = [1, 7].find((days) => days >= expiry) || 7;
      const started = await startHostedTransfer({
        items,
        expiresInDays: supportedExpiry,
        maxDownloads: poolRef.current.maxDownloads || 0,
        title: poolRef.current.name,
        signal: controller.signal,
        onProgress: (localProgress) => setTransfer((value) => ({ ...value, localProgress })),
        onState: (job) => setTransfer((value) => ({ ...value, ...job, jobId: job.id })),
      });
      const complete = await waitForHostedTransfer(started.id, { signal: controller.signal, onState: (job) => setTransfer((value) => ({ ...value, ...job, jobId: job.id })) });
      await addPoolTransfer(poolId, complete, items);
      await refresh();
      pendingRef.current = [];
      setPhase("ready");
    } catch (cause) {
      if (cause?.name === "AbortError") return;
      setTransfer((value) => ({ ...value, state: "error", error: cause?.message || "Upload stopped." }));
    }
  };

  const onPick = (event) => {
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    void upload(files);
  };

  const uploadRef = useRef(upload);
  uploadRef.current = upload;
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  useEffect(() => {
    let depth = 0;
    const relevant = (event) => Array.from(event.dataTransfer?.types || []).includes("Files");
    const enter = (event) => { if (!relevant(event)) return; event.preventDefault(); depth += 1; setIsDragging(true); };
    const over = (event) => { if (relevant(event)) event.preventDefault(); };
    const leave = (event) => { if (relevant(event) && --depth <= 0) { depth = 0; setIsDragging(false); } };
    const drop = async (event) => {
      if (!relevant(event)) return;
      event.preventDefault();
      depth = 0;
      setIsDragging(false);
      if (phaseRef.current !== "ready") return;
      const gathered = await gatherDropItems(event.dataTransfer).catch(() => []);
      void uploadRef.current(gathered.flatMap((entry) => entry.type === "folder" ? entry.files : [entry.file]));
    };
    window.addEventListener("dragenter", enter); window.addEventListener("dragover", over); window.addEventListener("dragleave", leave); window.addEventListener("drop", drop);
    return () => { window.removeEventListener("dragenter", enter); window.removeEventListener("dragover", over); window.removeEventListener("dragleave", leave); window.removeEventListener("drop", drop); };
  }, []);

  const cancel = async () => {
    abortRef.current?.abort();
    if (transfer.jobId) await cancelTransferJob(transfer.jobId).catch(() => {});
    setPhase("ready"); setTransfer({});
  };

  const close = async () => {
    if (!ownerSecret) return;
    try { setPool(await closePool(poolId, ownerSecret)); } catch (cause) { setError(cause?.message || "Pool could not be closed."); }
  };

  const batches = pool?.batches || [];
  const files = batches.flatMap((batch) => batch.files.map((file, fileIndex) => ({ ...file, batchId: batch.id, fileIndex, url: poolFileUrl(poolId, batch.id, fileIndex, accessToken) })));
  const stored = useStoredFiles(files, `${pool?.name || "filzy-pool"}.zip`);

  const left = pool ? daysLeft(pool.expiresAt) : 0;
  const step = phase === "uploading" ? "uploading" : pool?.locked ? "locked" : pool ? "pool" : phase === "error" ? "error" : "loading";
  const uploadBytes = pendingRef.current.reduce((sum, file) => sum + file.size, 0);

  return (
    <div className="flex min-h-[100svh] items-center justify-center page-pad [&>*]:pointer-events-auto lg:justify-start lg:p-0 lg:pl-32">
      <GlassCard width="max-w-[280px]">
        <Phases id={step}>
          {step === "uploading" ? (
            <TransferProgress state={transfer.state} localProgress={transfer.localProgress} transferProgress={transfer.transferProgress} totalBytes={uploadBytes} error={transfer.error} onCancel={cancel} onRetry={() => void upload(pendingRef.current)} />
          ) : step === "locked" ? (
            <PasswordGate title="Enter it to open this pool." cta="Open pool" password={password} setPassword={setPassword} error={error} onUnlock={unlock} />
          ) : step === "pool" ? (
            <>
              <div className="flex min-h-[104px] flex-col items-center justify-center gap-[8px] rounded-[12px] border border-border bg-bg px-[14px] py-[12px] text-center">
                <StackIcon Icon={WavesLadder} />
                <div>
                  <p className="text-balance text-[14px] text-text">{pool.name}</p>
                  <p className="text-[12px] tabular-nums text-alt-text">{pool.closed ? "This pool is closed." : `${left} day${left === 1 ? "" : "s"} left, ${files.length} file${files.length === 1 ? "" : "s"}`}</p>
                </div>
              </div>
              {!pool.closed && (
                <button type="button" onClick={() => inputRef.current?.click()} className={cn("press flex h-[64px] w-full items-center justify-center gap-[6px] rounded-[12px] border border-dashed bg-bg text-alt-text hover:bg-bg-hover", isDragging ? "border-text text-text" : "border-border")}>
                  <Plus size={16} strokeWidth={1.33} absoluteStrokeWidth />
                  <span className="text-[14px]">{isDragging ? "Drop files to add" : "Add files"}</span>
                </button>
              )}
              {files.length > 0 && (
                <ScrollFade className="max-h-[min(300px,40svh)]">
                  <AnimatePresence initial={false} mode="popLayout">
                    {files.map((file) => (
                      <motion.div key={`${file.batchId}-${file.fileIndex}`} {...row}>
                        <DownloadLine file={file} href={file.url} />
                      </motion.div>
                    ))}
                  </AnimatePresence>
                </ScrollFade>
              )}
              {(error || stored.error) && <p role="alert" className="rounded-[10px] bg-white px-[10px] py-[7px] text-center text-[12px] text-red-600">{error || stored.error}</p>}
              <InAppHint />
              {files.length > 0 && <CtaButton label={stored.label} progress={stored.progress} disabled={stored.busy} onClick={() => void stored.run()} />}
              <ShareLink url={shareUrl} quiet={files.length > 0}>
                {ownerSecret && !pool.closed && <IconButton label="Close pool" Icon={X} onClick={close} />}
              </ShareLink>
            </>
          ) : step === "error" ? (
            <>
              <Notice Icon={Unlink}>{error}</Notice>
              <CtaButton label="Try again" onClick={refresh} />
            </>
          ) : <TransferLoading label="Opening pool…" />}
        </Phases>
      </GlassCard>
      <input ref={inputRef} type="file" multiple hidden onChange={onPick} />
    </div>
  );
}
