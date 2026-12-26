import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Cloud, Plus, Radio, Settings2, WavesLadder, X } from "lucide-react";
import { useLocation } from "react-router-dom";
import { DropBox, FIELD, FileList } from "@/components/BeamUpload";
import { Streaming, StreamStopped } from "@/components/Streaming";
import { ExpirySelect, TransferAdvancedSettings, TransferFileList, TransferProgress, TransferSuccess } from "@/components/TransferUI";
import { CtaButton, Dropzone, GlassCard, IconButton, Phases, TabBar } from "@/components/ui";
import { basePages, seoPageForPath } from "@/content/seoCatalog";
import { useBeamHost } from "@/hooks/useBeamHost";
import { gatherDropItems, kindOf } from "@/lib/files";
import { phaseSwap } from "@/lib/motion";
import { pageJsonLd, useSeo } from "@/lib/seo";
import { addPoolTransfer, closePool, createPool, poolShareUrl } from "@/lib/pools";
import { createDropShare } from "@/lib/drops";
import { MAX_TRANSFER_BYTES, cancelTransferJob, flattenTransferItems, startHostedTransfer, waitForHostedTransfer } from "@/lib/transferCompanion";

const TABS = [
  { id: "drop", label: "Drop", Icon: Cloud },
  { id: "beam", label: "Beam", Icon: Radio },
  { id: "pool", label: "Pool", Icon: WavesLadder },
];

let uid = 0;
function toItems(gathered) {
  return gathered.map((entry) => {
    if (entry.type === "folder") {
      const size = entry.files.reduce((sum, file) => sum + file.size, 0);
      return { id: ++uid, kind: "folder", name: entry.name, fileCount: entry.files.length, size, files: entry.files };
    }
    const kind = kindOf(entry.file);
    const url = kind === "image" || kind === "video" ? URL.createObjectURL(entry.file) : null;
    return { id: ++uid, kind, file: entry.file, url };
  });
}

function intentForPath(pathname) {
  const value = pathname.match(/^\/send\/(drop|beam|pool)/)?.[1];
  return value || "drop";
}

export default function Home() {
  const location = useLocation();
  const seoPage = seoPageForPath(location.pathname) || basePages[0];
  const [activeId, setActiveId] = useState(() => intentForPath(location.pathname));
  const [phase, setPhase] = useState("upload");
  const [items, setItems] = useState([]);
  const [note, setNote] = useState("");
  const [poolName, setPoolName] = useState("");
  const [expiry, setExpiry] = useState(7);
  const [password, setPassword] = useState("");
  const [maxDownloads, setMaxDownloads] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [transfer, setTransfer] = useState({ state: "", localProgress: 0, transferProgress: 0, error: "", jobId: "", shareUrl: "" });
  const dragDepth = useRef(0);
  const inputRef = useRef(null);
  const abortRef = useRef(null);
  const poolRef = useRef(null);
  const beam = useBeamHost();
  const phaseRef = useRef(phase);
  const itemsRef = useRef(items);
  phaseRef.current = phase;
  itemsRef.current = items;
  const hasFiles = items.length > 0;
  const totalBytes = flattenTransferItems(items).reduce((sum, file) => sum + file.size, 0);
  const tooBig = activeId !== "beam" && totalBytes > MAX_TRANSFER_BYTES;

  useSeo({ title: seoPage.title, description: seoPage.description, path: seoPage.path, jsonLd: pageJsonLd(seoPage) });

  const openPicker = () => inputRef.current?.click();
  const addNewItems = (newItems) => {
    if (!newItems.length) return;
    setItems((current) => [...current, ...newItems]);
    if (phaseRef.current === "live") beam.addItems(newItems);
  };
  const removeItem = (id) => setItems((current) => {
    const item = current.find((candidate) => candidate.id === id);
    if (item?.url) URL.revokeObjectURL(item.url);
    if (item && phaseRef.current === "live") beam.removeItem(item);
    return current.filter((candidate) => candidate.id !== id);
  });

  useEffect(() => () => {
    abortRef.current?.abort();
    itemsRef.current.forEach((item) => item.url && URL.revokeObjectURL(item.url));
  }, []);

  useEffect(() => {
    const hasFilesInDrag = (event) => Array.from(event.dataTransfer?.types || []).includes("Files");
    const reset = () => { dragDepth.current = 0; setIsDragging(false); };
    const enter = (event) => { if (!hasFilesInDrag(event)) return; event.preventDefault(); dragDepth.current += 1; setIsDragging(true); };
    const over = (event) => { if (hasFilesInDrag(event)) event.preventDefault(); };
    const leave = (event) => { if (!hasFilesInDrag(event)) return; dragDepth.current -= 1; if (dragDepth.current <= 0) reset(); };
    const drop = async (event) => {
      if (!hasFilesInDrag(event)) return;
      event.preventDefault(); reset();
      if (!["upload", "live"].includes(phaseRef.current)) return;
      try { addNewItems(toItems(await gatherDropItems(event.dataTransfer))); } catch { /* ignore unreadable entries */ }
    };
    window.addEventListener("dragenter", enter); window.addEventListener("dragover", over); window.addEventListener("dragleave", leave); window.addEventListener("drop", drop); window.addEventListener("dragend", reset);
    return () => { window.removeEventListener("dragenter", enter); window.removeEventListener("dragover", over); window.removeEventListener("dragleave", leave); window.removeEventListener("drop", drop); window.removeEventListener("dragend", reset); };
  }, []);

  const onInputChange = (event) => {
    if (event.target.files?.length) addNewItems(toItems(Array.from(event.target.files).map((file) => ({ type: "file", file }))));
    event.target.value = "";
  };

  const beginDrop = async () => {
    const controller = new AbortController();
    abortRef.current = controller;
    setPhase("transfer");
    setTransfer({ state: "staging", localProgress: 0, transferProgress: 0, error: "", jobId: "", shareUrl: "" });
    try {
      const started = await startHostedTransfer({
        items,
        expiresInDays: expiry,
        maxDownloads,
        message: note,
        signal: controller.signal,
        onProgress: (localProgress) => setTransfer((value) => ({ ...value, localProgress })),
        onState: (job) => setTransfer((value) => ({ ...value, ...job, jobId: job.id })),
      });
      setTransfer((value) => ({ ...value, ...started, jobId: started.id }));
      const complete = await waitForHostedTransfer(started.id, {
        signal: controller.signal,
        onState: (job) => setTransfer((value) => ({ ...value, ...job, jobId: job.id })),
      });
      const share = await createDropShare({ transfer: complete, items, note, expiresInDays: expiry, password, maxDownloads });
      setTransfer((value) => ({ ...value, ...complete, shareUrl: share.shareUrl }));
      setPhase("transfer-success");
    } catch (error) {
      if (error?.name === "AbortError") return;
      setTransfer((value) => ({ ...value, state: "error", error: error?.message || "Transfer stopped." }));
    }
  };

  const beginPool = async () => {
    const controller = new AbortController();
    abortRef.current = controller;
    setPhase("transfer");
    setTransfer({ state: "opening", localProgress: 0, transferProgress: 0, error: "", jobId: "", shareUrl: "" });
    try {
      // "Try again" continues with the pool that is already open.
      const created = poolRef.current ||= await createPool({ name: poolName, expiresInDays: expiry, password, maxDownloads });
      const shareUrl = poolShareUrl(created.id);
      if (!hasFiles) {
        setTransfer((value) => ({ ...value, state: "complete", shareUrl, poolId: created.id }));
        setPhase("transfer-success");
        return;
      }
      setTransfer((value) => ({ ...value, state: "staging", poolId: created.id, shareUrl }));
      const started = await startHostedTransfer({
        items,
        expiresInDays: expiry,
        maxDownloads,
        title: poolName || "Filzy pool upload",
        signal: controller.signal,
        onProgress: (localProgress) => setTransfer((value) => ({ ...value, localProgress })),
        onState: (job) => setTransfer((value) => ({ ...value, ...job, jobId: job.id, poolId: created.id, shareUrl })),
      });
      const complete = await waitForHostedTransfer(started.id, {
        signal: controller.signal,
        onState: (job) => setTransfer((value) => ({ ...value, ...job, jobId: job.id, poolId: created.id, shareUrl })),
      });
      await addPoolTransfer(created.id, complete, items);
      setTransfer((value) => ({ ...value, ...complete, shareUrl, poolId: created.id }));
      setPhase("transfer-success");
    } catch (error) {
      if (error?.name === "AbortError") return;
      setTransfer((value) => ({ ...value, state: "error", error: error?.message || "Pool creation stopped." }));
    }
  };

  const cancelDrop = async () => {
    abortRef.current?.abort();
    if (transfer.jobId) await cancelTransferJob(transfer.jobId).catch(() => {});
    if (poolRef.current) closePool(poolRef.current.id, poolRef.current.ownerSecret).catch(() => {});
    poolRef.current = null;
    setTransfer({ state: "", localProgress: 0, transferProgress: 0, error: "", jobId: "", shareUrl: "" });
    setPhase("upload");
  };

  const reset = () => {
    poolRef.current = null;
    items.forEach((item) => item.url && URL.revokeObjectURL(item.url));
    setItems([]); setNote(""); setPoolName(""); setPassword(""); setMaxDownloads(0); setSettingsOpen(false); setPhase("upload");
    setTransfer({ state: "", localProgress: 0, transferProgress: 0, error: "", jobId: "", shareUrl: "" });
  };

  const startCurrent = () => {
    if (tooBig) { setActiveId("beam"); setSettingsOpen(false); return; }
    if (activeId === "beam") { beam.start(items, note); setPhase("live"); return; }
    if (activeId === "drop") { void beginDrop(); return; }
    void beginPool();
  };

  const stats = { state: transfer.state, localProgress: transfer.localProgress, transferProgress: transfer.transferProgress, totalBytes, error: transfer.error };
  const uploadStep = (
    <>
      {!hasFiles && <TabBar tabs={TABS} activeId={activeId} onChange={setActiveId} />}
      <Phases id={hasFiles ? "files" : "empty"}>
        {!hasFiles ? (
          activeId === "beam" ? <DropBox isDragging={isDragging} onOpen={openPicker} /> : (
            <Dropzone
              isDragging={isDragging}
              onOpen={openPicker}
              Icon={Plus}
              title="Add files"
              subtitle={activeId === "pool" ? "Add now, or open an empty pool" : "Share up to 900 MB with one link"}
              dragTitle="Drop files to add"
            />
          )
        ) : activeId === "beam" ? (
          <FileList items={items} onRemove={removeItem} onOpen={openPicker} note={note} setNote={setNote} isDragging={isDragging} />
        ) : (
          <TransferFileList items={items} onRemove={removeItem} onOpen={openPicker} mode={activeId} note={note} setNote={setNote} expiry={expiry} setExpiry={setExpiry} poolName={poolName} setPoolName={setPoolName} isDragging={isDragging} />
        )}
      </Phases>
      <AnimatePresence initial={false} mode="popLayout">
        {activeId === "pool" && !hasFiles && (
          <motion.div key="pool" {...phaseSwap} className="flex w-full gap-[4px]">
            <ExpirySelect value={expiry} onChange={setExpiry} />
            <input value={poolName} onChange={(event) => setPoolName(event.target.value)} placeholder="Pool name…" className={`${FIELD} flex-1`} />
          </motion.div>
        )}
        {activeId !== "beam" && settingsOpen && (
          <motion.div key="settings" {...phaseSwap} className="w-full">
            <TransferAdvancedSettings password={password} setPassword={setPassword} maxDownloads={maxDownloads} setMaxDownloads={setMaxDownloads} />
          </motion.div>
        )}
        {tooBig && (
          <motion.p key="too-big" {...phaseSwap} className="w-full text-pretty rounded-[10px] bg-white px-[10px] py-[7px] text-center text-[12px] leading-[16px] text-alt-text">
            Links hold up to 900 MB. Beam sends any size straight to the other device.
          </motion.p>
        )}
      </AnimatePresence>
      <div className="flex gap-[4px]">
        <CtaButton
          label={activeId !== "pool" && !hasFiles ? "Choose files" : tooBig ? "Use Beam instead" : activeId === "beam" ? "Start streaming" : activeId === "pool" ? "Start a pool" : "Get a link"}
          disabled={(hasFiles || activeId === "pool") && Boolean(password) && password.length < 4}
          onClick={activeId !== "pool" && !hasFiles ? openPicker : startCurrent}
        />
        {activeId !== "beam" && <IconButton label="Transfer settings" Icon={settingsOpen ? X : Settings2} expanded={settingsOpen} onClick={() => setSettingsOpen((value) => !value)} />}
      </div>
    </>
  );
  const live = phase === "live";

  return (
    <>
      <div className="flex min-h-[100svh] shrink-0 items-center justify-center page-pad [&>*]:pointer-events-auto lg:justify-start lg:p-0 lg:pl-32">
        {/* Every step of a transfer happens in one card; only going live, which
            needs two, replaces it. */}
        <AnimatePresence initial={false} mode="popLayout">
          <motion.div key={live ? "live" : "card"} {...phaseSwap} className={live ? "w-full max-w-[400px] lg:max-w-[770px]" : "w-full max-w-[400px]"}>
            {live ? (
              <Streaming items={items} users={beam.users} speed={beam.aggregateSpeed} shareUrl={beam.shareUrl} onStop={() => { beam.stop(); setPhase("stopped"); }} onKick={beam.kick} onOverdrive={beam.setOverdrive} onAddMore={openPicker} onRemove={removeItem} isDragging={isDragging} />
            ) : (
              <GlassCard>
                <Phases id={phase}>
                  {phase === "upload" ? uploadStep
                    : phase === "transfer" ? <TransferProgress {...stats} onCancel={cancelDrop} onRetry={activeId === "pool" ? beginPool : beginDrop} />
                    : phase === "transfer-success" ? <TransferSuccess shareUrl={transfer.shareUrl} pool={Boolean(transfer.poolId)} onReset={reset} />
                    : <StreamStopped onUploadMore={reset} />}
                </Phases>
              </GlassCard>
            )}
          </motion.div>
        </AnimatePresence>
      </div>
      <input ref={inputRef} type="file" multiple hidden onChange={onInputChange} />
    </>
  );
}
