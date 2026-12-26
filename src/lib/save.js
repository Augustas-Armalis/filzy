import { isIOS } from "@/lib/device";
import { downloadBlob, zipBlobs } from "@/lib/zip";

let chain = Promise.resolve();

/** Save a finished file right away, without a tap. Browsers drop downloads that
    start in the same instant, so several in a row are spaced out. iPhones ask
    about each one, so there the person saves them from the list instead. */
export function autoSave({ name, blob }) {
  if (isIOS()) return false;
  chain = chain.then(() => {
    downloadBlob(name, blob);
    return new Promise((resolve) => { setTimeout(resolve, 400); });
  });
  return true;
}

/** On iPhone and iPad the share sheet saves into Photos or Files in one go. */
export async function shareFiles(files) {
  if (!isIOS() || !navigator.canShare?.({ files })) return false;
  try {
    await navigator.share({ files });
  } catch (error) {
    if (error?.name !== "AbortError") return false;
  }
  return true;
}

const asFile = ({ name, blob }) => new File([blob], name, { type: blob.type });

export async function saveOne(result) {
  if (!await shareFiles([asFile(result)])) downloadBlob(result.name, result.blob);
}

/** Everything at once: the share sheet on iPhone, one ZIP elsewhere. */
export async function saveAll(results, zipName, onProgress) {
  if (!results.length) return;
  if (results.length === 1) { await saveOne(results[0]); return; }
  if (await shareFiles(results.map(asFile))) return;
  downloadBlob(zipName, await zipBlobs(results, { onProgress }));
}
