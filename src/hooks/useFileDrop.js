import { useEffect, useRef, useState } from "react";
import { gatherDropItems } from "@/lib/files";

/** Files dropped anywhere on the page. Calls back with [{ type, file | files }]
    and returns whether a drag is hovering right now. */
export function useFileDrop(onDrop) {
  const [isDragging, setIsDragging] = useState(false);
  const handler = useRef(onDrop);
  handler.current = onDrop;

  useEffect(() => {
    let depth = 0;
    const hasFiles = (event) => Array.from(event.dataTransfer?.types || []).includes("Files");
    const reset = () => { depth = 0; setIsDragging(false); };
    const enter = (event) => { if (!hasFiles(event)) return; event.preventDefault(); depth += 1; setIsDragging(true); };
    const over = (event) => { if (hasFiles(event)) event.preventDefault(); };
    const leave = (event) => { if (!hasFiles(event)) return; depth -= 1; if (depth <= 0) reset(); };
    const drop = async (event) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      reset();
      const entries = await gatherDropItems(event.dataTransfer).catch(() => []);
      if (entries.length) handler.current(entries);
    };
    const events = { dragenter: enter, dragover: over, dragleave: leave, drop, dragend: reset };
    Object.entries(events).forEach(([name, listener]) => window.addEventListener(name, listener));
    return () => Object.entries(events).forEach(([name, listener]) => window.removeEventListener(name, listener));
  }, []);

  return isDragging;
}

/** Dropped folders as a flat list of files. */
export const flattenDrop = (entries) => entries.flatMap((entry) => (entry.type === "folder" ? entry.files : [entry.file]));
