import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { Receive, ReceiveStatus } from "@/components/Streaming";
import { GlassCard, Phases } from "@/components/ui";
import { BeamReceiver } from "@/lib/beam";
import { isIOS } from "@/lib/device";
import { kindOf } from "@/lib/files";
import { selfId as genSelfId } from "@/lib/ids";
import { shareFiles } from "@/lib/save";
import { releaseSpooled } from "@/lib/spool";
import { useSeo } from "@/lib/seo";
import { allowSleep, preventSleep } from "@/lib/wakelock";
import { downloadBlob, zipBlobs } from "@/lib/zip";

// Above this, writing straight to a file the user picks beats keeping a
// temporary copy first. Below it, a plain download needs no dialog.
const PICKER_BYTES = 1024 ** 3;

const baseName = (name) => name.split("/").pop();
const cleanSegment = (segment) => segment.replace(/[\\:*?"<>|\u0000-\u001f]/g, "_").replace(/^\.+$/, "_") || "_";

function pickedFile(handle) {
  let writable = null;
  const open = async () => (writable ||= await handle.createWritable());
  return {
    write: async (data, position) => (await open()).write({ type: "write", position, data }),
    finish: async () => { await (await open()).close(); return null; },
    abort: async () => { await writable?.abort().catch(() => {}); },
  };
}

async function fileInFolder(directory, name) {
  const segments = name.split("/").map(cleanSegment);
  const fileName = segments.pop();
  let folder = directory;
  for (const segment of segments) folder = await folder.getDirectoryHandle(segment, { create: true });
  return folder.getFileHandle(fileName, { create: true });
}

/*
  The recipient. Opens filzy.site/s/<beamId>, connects to the sender over
  WebRTC, shows the advertised files, and saves them. A dropped connection is
  picked up again by the engine, so this page only shows what is going on.
*/
export default function ReceivePage() {
  const { id } = useParams();
  useSeo({
    title: "Receive a Filzy Beam",
    description: "Receive files from a live Filzy Beam.",
    path: id ? `/s/${id}` : "/s",
    robots: "noindex, nofollow",
  });
  const [attempt, setAttempt] = useState(0);
  const [connection, setConnection] = useState("connecting");
  const [files, setFiles] = useState([]);
  const [note, setNote] = useState("");
  const [status, setStatus] = useState({}); // id -> { state: "downloading" | "done" | "error", error, url }
  const [progress, setProgress] = useState({}); // id -> 0..1
  const [speed, setSpeed] = useState(0);
  const [saveLabel, setSaveLabel] = useState("");

  const rxRef = useRef(null);
  const blobs = useRef(new Map());
  const filesRef = useRef([]);
  const statusRef = useRef({});
  const bundle = useRef(null); // ids that should be saved together

  const mark = (fileId, entry) => {
    statusRef.current = { ...statusRef.current, [fileId]: entry };
    setStatus(statusRef.current);
  };
  const nameOf = (fileId) => filesRef.current.find((file) => file.id === fileId)?.name || "file";

  const saveBundle = async (ids) => {
    const entries = ids.filter((fileId) => blobs.current.has(fileId)).map((fileId) => ({ name: nameOf(fileId), blob: blobs.current.get(fileId) }));
    if (!entries.length) return; // already written into the chosen folder
    if (entries.length === 1) { downloadBlob(baseName(entries[0].name), entries[0].blob); return; }
    try {
      const zip = await zipBlobs(entries, { onProgress: (value) => setSaveLabel(`Packing… ${Math.round(value * 100)}%`) });
      downloadBlob("filzy-files.zip", zip);
    } finally {
      setSaveLabel("");
    }
  };

  // A bundle is ready once nothing in it is still on its way.
  const settleBundle = () => {
    const ids = bundle.current;
    if (!ids || ids.some((fileId) => statusRef.current[fileId]?.state === "downloading")) return;
    bundle.current = null;
    // iPhones only open the share sheet from a tap, so the button offers it.
    if (isIOS()) return;
    void saveBundle(ids);
  };

  useEffect(() => {
    if (!id) return undefined;
    setConnection("connecting");
    setFiles([]);
    setNote("");
    setProgress({});
    setSpeed(0);
    setSaveLabel("");
    statusRef.current = {};
    setStatus({});
    filesRef.current = [];
    bundle.current = null;
    const saved = new Map();
    const previews = [];
    blobs.current = saved;

    const rx = new BeamReceiver(id, genSelfId(), {
      onState: setConnection,
      onManifest: (manifest) => {
        const next = manifest.files.map((file) => ({ ...file, kind: kindOf({ type: file.mime, name: file.name }) }));
        filesRef.current = next;
        setFiles(next);
        setNote(manifest.message || "");
      },
      onProgress: (update) => {
        setProgress(update.files);
        setSpeed(update.speed);
      },
      onFileComplete: (fileId, blob) => {
        let url;
        if (blob) {
          saved.set(fileId, blob);
          if (["image", "video"].includes(kindOf({ type: blob.type, name: nameOf(fileId) }))) {
            url = URL.createObjectURL(blob);
            previews.push(url);
          }
        }
        mark(fileId, { state: "done", url });
        if (bundle.current?.includes(fileId)) settleBundle();
        else if (blob && !isIOS()) downloadBlob(baseName(nameOf(fileId)), blob);
      },
      onFileError: (fileId, error) => {
        mark(fileId, { state: "error", error });
        settleBundle();
      },
    });
    rxRef.current = rx;
    void preventSleep("receive");
    const leave = (event) => { if (!event.persisted) rx.close(); };
    window.addEventListener("pagehide", leave);

    return () => {
      window.removeEventListener("pagehide", leave);
      rx.close();
      previews.forEach((url) => URL.revokeObjectURL(url));
      // Downloads already started may still be copying from these files.
      setTimeout(() => saved.forEach(releaseSpooled), 10 * 60 * 1000);
      void allowSleep("receive");
    };
  }, [id, attempt]);

  const request = (ids) => {
    void preventSleep("receive"); // a tap reliably grabs the wake lock
    ids.forEach((fileId) => mark(fileId, { state: "downloading" }));
    rxRef.current?.extract(ids);
  };

  const saveOne = async (fileId) => {
    const file = filesRef.current.find((entry) => entry.id === fileId);
    if (!file || statusRef.current[fileId]?.state === "downloading") return;
    const blob = blobs.current.get(fileId);
    if (blob) {
      const named = new File([blob], baseName(file.name), { type: file.mime });
      if (!await shareFiles([named])) downloadBlob(baseName(file.name), blob);
      return;
    }
    if (file.size >= PICKER_BYTES && window.showSaveFilePicker) {
      try {
        rxRef.current?.setSink(fileId, pickedFile(await window.showSaveFilePicker({ suggestedName: baseName(file.name) })));
      } catch (error) {
        if (error?.name === "AbortError") return; // the save dialog was dismissed
      }
    }
    request([fileId]);
  };

  const saveAll = async () => {
    const all = filesRef.current;
    if (!all.length) return;
    if (all.length === 1) { void saveOne(all[0].id); return; }
    const missing = all.filter((file) => statusRef.current[file.id]?.state !== "done");
    if (!missing.length) {
      const ids = all.map((file) => file.id);
      const shareable = ids.filter((fileId) => blobs.current.has(fileId)).map((fileId) => new File([blobs.current.get(fileId)], baseName(nameOf(fileId)), { type: blobs.current.get(fileId).type }));
      if (!shareable.length || !await shareFiles(shareable)) await saveBundle(ids);
      return;
    }
    if (missing.reduce((sum, file) => sum + file.size, 0) >= PICKER_BYTES && window.showDirectoryPicker) {
      try {
        const directory = await window.showDirectoryPicker({ mode: "readwrite" });
        for (const file of missing) rxRef.current?.setSink(file.id, pickedFile(await fileInFolder(directory, file.name)));
      } catch (error) {
        if (error?.name === "AbortError") return;
      }
    }
    bundle.current = all.map((file) => file.id);
    request(missing.map((file) => file.id));
  };

  const finished = files.length > 0 && files.every((file) => status[file.id]?.state === "done");
  const inHand = finished || (connection !== "closed" && files.length > 0);
  const step = inHand ? "files" : ["unreachable", "closed"].includes(connection) ? connection : "connecting";

  return (
    <div className="flex flex-1 items-center justify-center page-pad [&>*]:pointer-events-auto lg:justify-start lg:p-0 lg:pl-32">
      <GlassCard width="max-w-[280px]">
        <Phases id={step}>
          {step === "files" ? (
            <Receive
              note={note}
              files={files}
              status={status}
              progress={progress}
              speed={speed}
              connection={connection}
              saveLabel={saveLabel || (finished ? (isIOS() ? `Save ${files.length > 1 ? `${files.length} files` : "file"}` : files.length > 1 ? "Save all again" : "Save again") : "")}
              onSaveOne={saveOne}
              onSaveAll={saveAll}
            />
          ) : (
            <ReceiveStatus state={step} onRetry={() => setAttempt((value) => value + 1)} />
          )}
        </Phases>
      </GlassCard>
    </div>
  );
}
