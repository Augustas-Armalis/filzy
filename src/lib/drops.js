import { TransferError, flattenTransferItems, hostedTransferId, withRetry } from "./transferCompanion";

const DROP_API = import.meta.env.VITE_DROP_API || "https://filzy-signaling.sendfilzy-cdf.workers.dev";

function shortId() {
  const bytes = crypto.getRandomValues(new Uint8Array(7));
  return btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

async function request(path, options = {}) {
  let response;
  try {
    response = await fetch(`${DROP_API}${path}`, { ...options, headers: { "content-type": "application/json", ...options.headers } });
  } catch {
    throw new TransferError("The Filzy link service could not be reached.", { code: "OFFLINE" });
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new TransferError(payload.error || "The Filzy link could not be created.", { status: response.status });
  return payload;
}

export async function createDropShare({ transfer, items, note, expiresInDays, password = "", maxDownloads = 0 }) {
  const id = shortId();
  const transferId = transfer.access?.transferId || hostedTransferId(transfer.transferUrl);
  const files = flattenTransferItems(items).map((file) => ({ name: file.name, size: file.size, kind: file.type || "file" }));
  await withRetry(() => request(`/drop/${id}/init`, {
    method: "POST",
    body: JSON.stringify({ transferId, files, access: transfer.access, note, expiresInDays, password, maxDownloads }),
  }).catch((error) => {
    if (error.status !== 409) throw error; // a lost first answer: the link already exists
  }), { attempts: 5 });
  return { id, shareUrl: `${window.location.origin}/d/${id}` };
}

export function getDropShare(id, accessToken = "") {
  const query = accessToken ? `?access=${encodeURIComponent(accessToken)}` : "";
  return withRetry(() => request(`/drop/${encodeURIComponent(id)}${query}`), { attempts: 4 });
}

export function unlockDropShare(id, password) {
  return request(`/drop/${encodeURIComponent(id)}/unlock`, { method: "POST", body: JSON.stringify({ password }) });
}

export function dropFileUrl(id, index, accessToken = "") {
  const query = accessToken ? `?access=${encodeURIComponent(accessToken)}` : "";
  return `${DROP_API}/drop/${encodeURIComponent(id)}/files/${index}${query}`;
}

export { DROP_API };
