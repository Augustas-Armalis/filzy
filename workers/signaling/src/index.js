/**
 * Filzy — Signaling Worker + BeamRoom Durable Object.
 *
 * Brokers the tiny WebRTC handshake (SDP/ICE) between two peers of a Beam.
 * Beam remains pure peer-to-peer, so Beam file bytes never pass through here.
 * Each Beam id maps to one Durable Object "room"; peers connect over a
 * WebSocket and the room relays messages, targeted (by `to`) or broadcast.
 * Drop and Pool use the same Worker for short-link metadata and streamed
 * downloads; file bodies are passed through without being buffered or stored.
 *
 * Client contract (src/lib/signaling.js → WebSocketSignaling):
 *   wss://<worker>/beam/<beamId>?self=<peerId>
 *   messages are JSON: { kind, beam, from, to?, sdp?, candidate?, __id? }
 *
 * Also serves GET /turn → short-lived Cloudflare TURN credentials, dormant
 * until TURN_KEY_ID / TURN_KEY_SECRET secrets are set.
 */

export { AFilmParty } from "./party.js";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname.startsWith("/afilm/analytics/")) {
      if (request.method === "OPTIONS") return analyticsCors(request, new Response(null, { status: 204 }));
      return analyticsCors(request, await analyticsGateway(request, url, env));
    }
    // Friends who watch the same AFilm showing, see party.js.
    const party = url.pathname.match(/^\/afilm\/party\/([a-z0-9]{10})$/);
    if (party) {
      if (!AFILM_ALLOWED_ORIGINS.has(request.headers.get("origin"))) return new Response("Origin not allowed.", { status: 403 });
      return env.AFILM_PARTY.get(env.AFILM_PARTY.idFromName(party[1])).fetch(request);
    }
    if (request.method === "OPTIONS") return cors(new Response(null, { status: 204 }));
    if (url.pathname === "/" || url.pathname === "/health") {
      return cors(json({ ok: true, service: "filzy-signaling" }));
    }
    if (url.pathname === "/turn") return cors(await turnCreds(env));
    if (url.pathname.startsWith("/transfer/")) return cors(await proxyTransferApi(request, url, env));

    const storeMatch = url.pathname.match(/^\/store\/([A-Za-z0-9_-]{20,120})(?:\/.*)?$/);
    if (storeMatch) {
      if (!["POST", "PUT", "DELETE"].includes(request.method)) return cors(poolJson({ error: "Not found." }, 404));
      const id = env.BEAM_ROOMS.idFromName(`stored-${storeMatch[1]}`);
      return cors(await env.BEAM_ROOMS.get(id).fetch(request));
    }

    const poolMatch = url.pathname.match(/^\/pool\/([A-Za-z0-9_-]+)(?:\/.*)?$/);
    if (poolMatch) {
      const id = env.BEAM_ROOMS.idFromName(`pool-${poolMatch[1]}`);
      return cors(await env.BEAM_ROOMS.get(id).fetch(request));
    }

    const dropMatch = url.pathname.match(/^\/drop\/([A-Za-z0-9_-]+)(?:\/.*)?$/);
    if (dropMatch) {
      const id = env.BEAM_ROOMS.idFromName(`drop-${dropMatch[1]}`);
      return cors(await env.BEAM_ROOMS.get(id).fetch(request));
    }

    const match = url.pathname.match(/^\/beam\/([A-Za-z0-9_-]+)$/);
    if (!match) return cors(new Response("Not found", { status: 404 }));

    const id = env.BEAM_ROOMS.idFromName(match[1]);
    return env.BEAM_ROOMS.get(id).fetch(request);
  },
};

// Mint short-lived TURN credentials from a Cloudflare TURN key. Returns an empty
// iceServers list (harmless — client falls back to STUN) until the key secrets
// are configured, so signaling works the instant this Worker is deployed.
async function turnCreds(env) {
  const keyId = env.TURN_KEY_ID;
  const keySecret = env.TURN_KEY_SECRET;
  if (!keyId || !keySecret) return json({ iceServers: [] });
  try {
    const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${keyId}/credentials/generate`, {
      method: "POST",
      headers: { Authorization: `Bearer ${keySecret}`, "Content-Type": "application/json" },
      // ~1h TTL: comfortably longer than any transfer, still short enough that a
      // leaked credential expires fast.
      body: JSON.stringify({ ttl: 3600 }),
    });
    if (!r.ok) return json({ iceServers: [] });
    return json(await r.json()); // { iceServers: { urls, username, credential } }
  } catch {
    return json({ iceServers: [] });
  }
}

function json(obj) {
  return new Response(JSON.stringify(obj), { headers: { "content-type": "application/json" } });
}
function cors(res) {
  const headers = new Headers(res.headers);
  headers.set("Access-Control-Allow-Origin", "*");
  headers.set("Access-Control-Allow-Methods", "GET, HEAD, POST, PUT, DELETE, OPTIONS");
  headers.set("Access-Control-Allow-Headers", "*");
  headers.set("Access-Control-Expose-Headers", "Content-Length, Content-Range, Accept-Ranges, Content-Disposition");
  return new Response(res.body, {
    status: res.status,
    statusText: res.statusText,
    headers,
    webSocket: res.webSocket,
  });
}

const AFILM_ALLOWED_ORIGINS = new Set([
  "https://filzy.site",
  "https://www.filzy.site",
  "http://localhost:4177",
  "http://127.0.0.1:4177",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
]);

function analyticsCors(request, response) {
  const headers = new Headers(response.headers);
  const origin = request.headers.get("origin") || "";
  if (AFILM_ALLOWED_ORIGINS.has(origin)) headers.set("Access-Control-Allow-Origin", origin);
  headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
  headers.set("Cache-Control", "private, no-store");
  headers.set("Vary", "Origin");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

async function analyticsGateway(request, url, env) {
  const origin = request.headers.get("origin") || "";
  const collecting = url.pathname === "/afilm/analytics/collect";
  if ((collecting && !AFILM_ALLOWED_ORIGINS.has(origin)) || (origin && !AFILM_ALLOWED_ORIGINS.has(origin))) return poolJson({ error: "Origin not allowed." }, 403);
  if (!env.AFILM_ANALYTICS) return poolJson({ error: "Analytics storage is not configured." }, 503);

  if (url.pathname === "/afilm/analytics/collect" && request.method !== "POST") return poolJson({ error: "Method not allowed." }, 405);
  const adminRoute = url.pathname === "/afilm/analytics/summary";
  if (adminRoute) {
    if (request.method !== "GET") return poolJson({ error: "Method not allowed." }, 405);
    if (!env.AFILM_ADMIN_TOKEN) return poolJson({ error: "Analytics admin access is not configured." }, 503);
    const supplied = String(request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    if (!await secureSecretEqual(supplied, env.AFILM_ADMIN_TOKEN)) return poolJson({ error: "Unauthorized." }, 401);
  } else if (url.pathname !== "/afilm/analytics/collect") {
    return poolJson({ error: "Not found." }, 404);
  }

  // The address and the browser's name stop here. Only the country and the kind
  // of device go on, and they are counted apart from the film.
  let forwarded = new Request(`https://afilm.internal/summary${url.search}`);
  if (collecting) {
    const agent = request.headers.get("user-agent") || "";
    if (AFILM_ROBOTS.test(agent)) return poolJson({ ok: false }, 202);
    const text = await request.text();
    let count = null;
    try { if (text.length <= AFILM_BODY_MAX) count = JSON.parse(text); } catch { /* not a count */ }
    const country = /^[A-Z]{2}$/.test(request.cf?.country || "") ? request.cf.country : "XX";
    forwarded = new Request("https://afilm.internal/collect", { method: "POST", body: JSON.stringify({ count, country, device: deviceKind(agent) }) });
  }
  const id = env.AFILM_ANALYTICS.idFromName("afilm-global");
  return env.AFILM_ANALYTICS.get(id).fetch(forwarded);
}

async function secureSecretEqual(left, right) {
  if (!left || !right) return false;
  const [leftHash, rightHash] = await Promise.all([hashSecret(left), hashSecret(right)]);
  let different = leftHash.length ^ rightHash.length;
  for (let index = 0; index < Math.max(leftHash.length, rightHash.length); index += 1) {
    different |= (leftHash.charCodeAt(index) || 0) ^ (rightHash.charCodeAt(index) || 0);
  }
  return different === 0;
}

/** One room per Beam. Relays signaling between peers using hibernatable
 *  WebSockets, so an idle room consumes no compute while staying connected. */
export class BeamRoom {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    // Answered by the runtime without waking a hibernating room.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/store/")) return this.storeRequest(request, url);
    if (url.pathname.startsWith("/pool/")) return this.poolRequest(request, url);
    if (url.pathname.startsWith("/drop/")) return this.dropRequest(request, url);
    const self = url.searchParams.get("self");
    if (request.headers.get("Upgrade") !== "websocket" || !self) {
      return new Response("Expected a WebSocket with ?self=", { status: 426 });
    }
    const beam = (url.pathname.match(/\/beam\/([^/?]+)/) || [])[1] || "";

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    // Hibernation API: tag the socket with its peer id so we can target relays
    // after the DO wakes (in-memory maps don't survive hibernation). The
    // attachment carries the peer + beam id for the server-generated "bye".
    this.ctx.acceptWebSocket(server, [self]);
    server.serializeAttachment({ self, beam });

    return new Response(null, { status: 101, webSocket: client });
  }

  async poolRequest(request, url) {
    const fileMatch = url.pathname.match(/^\/pool\/[^/]+\/files\/([A-Za-z0-9_-]+)\/(\d+)$/);
    const action = (url.pathname.match(/^\/pool\/[^/]+(?:\/(init|batches|close|unlock))?$/) || [])[1] || "read";
    const state = await this.ctx.storage.get("pool");
    if (["GET", "HEAD"].includes(request.method) && fileMatch) {
      if (!state) return poolJson({ error: "Pool not found." }, 404);
      if (state.expiresAt <= Date.now()) return poolJson({ error: "This pool has expired." }, 410);
      const batch = state.batches.find((candidate) => candidate.id === fileMatch[1]);
      if (!batch) return poolJson({ error: "File not found." }, 404);
      if (!await transferAccessAllowed(state, url.searchParams.get("access"))) return poolJson({ error: "Password required." }, 401);
      return this.limitedFile(request, "pool", state, batch, Number(fileMatch[2]));
    }
    if (request.method === "GET" && action === "read") {
      if (!state) return poolJson({ error: "Pool not found." }, 404);
      if (state.expiresAt <= Date.now()) {
        await this.ctx.storage.deleteAll();
        return poolJson({ error: "This pool has expired." }, 410);
      }
      return poolJson(publicPool(state, await transferAccessAllowed(state, url.searchParams.get("access"))));
    }

    if (request.method !== "POST") return poolJson({ error: "Method not allowed." }, 405);
    const body = await safePoolJson(request);
    if (!body) return poolJson({ error: "Invalid pool request." }, 400);

    if (action === "init") {
      if (state) return poolJson({ error: "Pool already exists." }, 409);
      const days = Number(body.expiresInDays);
      const password = cleanPassword(body.password);
      if (![1, 7].includes(days) || !validSecret(body.ownerSecret) || password === null) return poolJson({ error: "Invalid pool settings." }, 400);
      const accessToken = password ? randomSecret() : "";
      const pool = {
        name: cleanPoolText(body.name, 80) || "Shared pool",
        ownerHash: await hashSecret(body.ownerSecret),
        createdAt: Date.now(),
        expiresAt: Date.now() + days * 24 * 60 * 60 * 1000,
        closed: false,
        passwordHash: password ? await hashSecret(password) : "",
        accessToken,
        accessHash: accessToken ? await hashSecret(accessToken) : "",
        maxDownloads: cleanMaxDownloads(body.maxDownloads),
        batches: [],
      };
      await this.ctx.storage.put("pool", pool);
      await this.ctx.storage.setAlarm(pool.expiresAt);
      return poolJson(publicPool(pool, true), 201);
    }

    if (!state) return poolJson({ error: "Pool not found." }, 404);
    if (state.expiresAt <= Date.now()) return poolJson({ error: "This pool has expired." }, 410);
    if (action === "unlock") {
      if (!state.passwordHash || await hashSecret(String(body.password || "")) !== state.passwordHash) return poolJson({ error: "Incorrect password." }, 401);
      return poolJson({ ...publicPool(state, true), accessToken: state.accessToken });
    }
    if (action === "close") {
      if (!validSecret(body.ownerSecret) || await hashSecret(body.ownerSecret) !== state.ownerHash) return poolJson({ error: "Only the pool owner can close it." }, 403);
      state.closed = true;
      await this.ctx.storage.put("pool", state);
      return poolJson(publicPool(state, true));
    }
    if (action === "batches") {
      if (state.closed) return poolJson({ error: "This pool is closed." }, 409);
      const transferId = String(body.transferId || "");
      const files = Array.isArray(body.files) ? body.files.slice(0, 500).map((file) => ({
        name: cleanPoolText(file?.name, 220) || "file",
        size: Math.max(0, Math.min(Number(file?.size) || 0, 50 * 1024 ** 3)),
        kind: cleanPoolText(file?.kind, 24),
      })) : [];
      const access = cleanTransferAccess(body.access, files);
      if (!/^[A-Za-z0-9_-]+$/.test(transferId) || files.length < 1 || !access) return poolJson({ error: "Invalid transfer metadata." }, 400);
      if (state.batches.some((batch) => batch.transferId === transferId)) return poolJson(publicPool(state, true));
      state.batches.push({
        id: crypto.randomUUID(),
        transferId,
        createdAt: Date.now(),
        files,
        access,
      });
      state.batches = state.batches.slice(-100);
      await this.ctx.storage.put("pool", state);
      return poolJson(publicPool(state, true), 201);
    }
    return poolJson({ error: "Not found." }, 404);
  }

  async dropRequest(request, url) {
    const state = await this.ctx.storage.get("drop");
    const fileMatch = url.pathname.match(/^\/drop\/[^/]+\/files\/(\d+)$/);
    if (["GET", "HEAD"].includes(request.method) && fileMatch) {
      if (!state) return poolJson({ error: "Transfer not found." }, 404);
      if (state.expiresAt <= Date.now()) return poolJson({ error: "This transfer has expired." }, 410);
      if (!await transferAccessAllowed(state, url.searchParams.get("access"))) return poolJson({ error: "Password required." }, 401);
      return this.limitedFile(request, "drop", state, state, Number(fileMatch[1]));
    }
    if (request.method === "GET") {
      if (!state) return poolJson({ error: "Transfer not found." }, 404);
      if (state.expiresAt <= Date.now()) {
        await this.ctx.storage.deleteAll();
        return poolJson({ error: "This transfer has expired." }, 410);
      }
      if (state.spentAt) return poolJson({ error: "These files were deleted after their last download." }, 410);
      return poolJson(publicDrop(state, await transferAccessAllowed(state, url.searchParams.get("access"))));
    }
    if (request.method !== "POST") return poolJson({ error: "Method not allowed." }, 405);
    const body = await safePoolJson(request);
    if (url.pathname.endsWith("/unlock")) {
      if (!state) return poolJson({ error: "Transfer not found." }, 404);
      if (!state.passwordHash || await hashSecret(String(body?.password || "")) !== state.passwordHash) return poolJson({ error: "Incorrect password." }, 401);
      return poolJson({ ...publicDrop(state, true), accessToken: state.accessToken });
    }
    if (state) return poolJson({ error: "Transfer already exists." }, 409);
    const days = Number(body?.expiresInDays);
    const transferId = String(body?.transferId || "");
    const files = Array.isArray(body?.files) ? body.files.slice(0, 500).map((file) => ({
      name: cleanPoolText(file?.name, 220) || "file",
      size: Math.max(0, Math.min(Number(file?.size) || 0, 50 * 1024 ** 3)),
      kind: cleanPoolText(file?.kind, 80),
    })) : [];
    const access = cleanTransferAccess(body?.access, files);
    const password = cleanPassword(body?.password);
    if (![1, 7].includes(days) || password === null || !/^[A-Za-z0-9_-]+$/.test(transferId) || files.length < 1 || !access) {
      return poolJson({ error: "Invalid transfer metadata." }, 400);
    }
    const accessToken = password ? randomSecret() : "";
    const drop = {
      note: cleanPoolText(body.note, 100),
      transferId,
      files,
      access,
      passwordHash: password ? await hashSecret(password) : "",
      accessToken,
      accessHash: accessToken ? await hashSecret(accessToken) : "",
      maxDownloads: cleanMaxDownloads(body?.maxDownloads),
      createdAt: Date.now(),
      expiresAt: Date.now() + days * 24 * 60 * 60 * 1000,
    };
    await this.ctx.storage.put("drop", drop);
    await this.ctx.storage.setAlarm(drop.expiresAt);
    return poolJson(publicDrop(drop, true), 201);
  }

  // Serves a file and, when the sender set a download limit, counts it once its
  // last byte is out. A file at its limit can still be resumed for a moment.
  async limitedFile(request, key, state, entry, index) {
    const limit = state.maxDownloads || 0;
    const resumes = /^bytes=[1-9]/.test(request.headers.get("range") || "");
    if (limit && !resumes && (entry.downloads?.[index] || 0) >= limit) {
      return poolJson({ error: "This file was deleted after its last download." }, 410);
    }
    const response = await proxyTransferFile(request, entry.access, index, entry.files, this.env);
    if (!limit || request.method !== "GET" || !response.ok || !response.body) return response;
    const range = storedRange(request.headers.get("range"), entry.files[index].size);
    if (!range || range.end !== entry.files[index].size - 1) return response;
    const counted = new TransformStream({ flush: () => this.countDownload(key, entry.id, index) });
    return new Response(response.body.pipeThrough(counted), response);
  }

  async countDownload(key, batchId, index) {
    const state = await this.ctx.storage.get(key);
    const entry = key === "pool" ? state?.batches.find((batch) => batch.id === batchId) : state;
    if (!entry || entry.spentAt) return;
    entry.downloads = entry.files.map((_, position) => (entry.downloads?.[position] || 0) + (position === index ? 1 : 0));
    const spent = entry.downloads.every((count) => count >= state.maxDownloads);
    if (spent) entry.spentAt = Date.now();
    await this.ctx.storage.put(key, state);
    if (spent) await this.ctx.storage.setAlarm(Math.min(state.expiresAt, Date.now() + SPENT_GRACE_MS));
  }

  async alarm() {
    const pool = await this.ctx.storage.get("pool");
    const state = pool || await this.ctx.storage.get("drop");
    for (const entry of pool ? pool.batches : [state]) {
      if (entry?.spentAt && entry.access?.provider === "filzy") {
        const id = this.env.BEAM_ROOMS.idFromName(`stored-${entry.access.transferId}`);
        await this.env.BEAM_ROOMS.get(id).fetch(`https://${INTERNAL_HOST}/store/${entry.access.transferId}`, { method: "DELETE" });
      }
    }
    if (!state || state.expiresAt <= Date.now() || (!pool && !state.spentAt)) {
      await this.ctx.storage.deleteAll();
      return;
    }
    // Spent files are gone; the link itself keeps explaining why until it expires.
    if (pool) pool.batches = pool.batches.filter((batch) => !batch.spentAt);
    else state.access = null;
    await this.ctx.storage.put(pool ? "pool" : "drop", state);
    await this.ctx.storage.setAlarm(state.expiresAt);
  }

  async storeRequest(request, url) {
    const transferId = (url.pathname.match(/^\/store\/([A-Za-z0-9_-]{20,120})/) || [])[1] || "";
    const fileMatch = url.pathname.match(/^\/store\/[A-Za-z0-9_-]+\/files\/(\d+)$/);
    const chunkMatch = url.pathname.match(/^\/store\/[A-Za-z0-9_-]+\/files\/(\d+)\/chunks\/(\d+)$/);
    const action = url.pathname.endsWith("/init") ? "init" : url.pathname.endsWith("/complete") ? "complete" : "";
    const state = await this.ctx.storage.get("storedTransfer");

    if (["GET", "HEAD"].includes(request.method) && fileMatch) {
      if (!state || state.transferId !== transferId || !state.complete) return poolJson({ error: "File not found." }, 404);
      if (state.expiresAt <= Date.now()) {
        await this.ctx.storage.deleteAll();
        return poolJson({ error: "This file has expired." }, 410);
      }
      return this.storedFileResponse(request, state, Number(fileMatch[1]));
    }

    if (request.method === "POST" && action === "init") {
      if (state) return poolJson({ error: "Upload already exists." }, 409);
      const body = await safePoolJson(request);
      const days = Number(body?.expiresInDays);
      const files = Array.isArray(body?.files) ? body.files.slice(0, 500).map((file) => ({
        name: cleanPoolText(file?.name, 220) || "file",
        size: Math.max(0, Math.floor(Number(file?.size) || 0)),
        kind: cleanPoolText(file?.kind, 100) || "application/octet-stream",
      })) : [];
      const totalBytes = files.reduce((sum, file) => sum + file.size, 0);
      if (!validSecret(body?.ownerSecret) || ![1, 7].includes(days) || !files.length || totalBytes > STORED_TRANSFER_MAX_BYTES) {
        return poolJson({ error: "Invalid upload settings." }, 400);
      }
      const storedTransfer = {
        transferId,
        ownerHash: await hashSecret(body.ownerSecret),
        createdAt: Date.now(),
        expiresAt: Date.now() + days * 24 * 60 * 60 * 1000,
        complete: false,
        files,
      };
      await this.ctx.storage.put("storedTransfer", storedTransfer);
      await this.ctx.storage.setAlarm(storedTransfer.expiresAt);
      return poolJson({ ok: true, transferId, chunkSize: STORED_CHUNK_BYTES }, 201);
    }

    if (!state || state.transferId !== transferId) return poolJson({ error: "Upload not found." }, 404);
    if (request.method === "DELETE" && url.hostname === INTERNAL_HOST) {
      await this.ctx.storage.deleteAll();
      return poolJson({ ok: true });
    }
    if (!validSecret(request.headers.get("x-owner-secret")) || await hashSecret(request.headers.get("x-owner-secret")) !== state.ownerHash) {
      return poolJson({ error: "Upload access denied." }, 403);
    }
    if (state.expiresAt <= Date.now()) return poolJson({ error: "This upload has expired." }, 410);

    if (request.method === "DELETE" && url.pathname === `/store/${transferId}`) {
      await this.ctx.storage.deleteAll();
      return poolJson({ ok: true });
    }

    if (request.method === "PUT" && chunkMatch) {
      if (state.complete) return poolJson({ error: "Upload is already complete." }, 409);
      const fileIndex = Number(chunkMatch[1]);
      const partIndex = Number(chunkMatch[2]);
      const file = state.files[fileIndex];
      if (!file) return poolJson({ error: "File not found." }, 404);
      const partCount = Math.max(1, Math.ceil(file.size / STORED_CHUNK_BYTES));
      if (!Number.isInteger(partIndex) || partIndex < 0 || partIndex >= partCount) return poolJson({ error: "Invalid upload part." }, 400);
      const expectedBytes = partIndex === partCount - 1 ? file.size - partIndex * STORED_CHUNK_BYTES : STORED_CHUNK_BYTES;
      const declaredBytes = Number(request.headers.get("content-length") || -1);
      if (declaredBytes > STORED_CHUNK_BYTES || declaredBytes !== -1 && declaredBytes !== expectedBytes) {
        return poolJson({ error: "Upload part has the wrong size." }, 400);
      }
      const bytes = await request.arrayBuffer();
      if (bytes.byteLength !== expectedBytes) return poolJson({ error: "Upload part has the wrong size." }, 400);
      // The small size marker is what "complete" checks later. Reading the
      // chunks themselves back would load the whole upload into this object's
      // 128 MB of memory and crash it.
      await this.ctx.storage.put({
        [storedChunkKey(fileIndex, partIndex)]: bytes,
        [storedPartKey(fileIndex, partIndex)]: bytes.byteLength,
      });
      return poolJson({ ok: true, part: partIndex });
    }

    if (request.method === "POST" && action === "complete") {
      for (let fileIndex = 0; fileIndex < state.files.length; fileIndex += 1) {
        const file = state.files[fileIndex];
        const partCount = Math.max(1, Math.ceil(file.size / STORED_CHUNK_BYTES));
        const markers = await this.ctx.storage.list({ prefix: `part:${fileIndex}:` });
        let size = 0;
        for (let partIndex = 0; partIndex < partCount; partIndex += 1) {
          let partSize = markers.get(storedPartKey(fileIndex, partIndex));
          if (partSize === undefined) {
            // Uploaded before size markers existed: check that one chunk alone.
            const chunk = await this.ctx.storage.get(storedChunkKey(fileIndex, partIndex));
            if (chunk === undefined) return poolJson({ error: `Upload is missing part of ${file.name}.`, file: fileIndex, part: partIndex }, 409);
            partSize = storedBytes(chunk).byteLength;
          }
          size += partSize;
        }
        if (size !== file.size) return poolJson({ error: `Upload is incomplete for ${file.name}.` }, 409);
      }
      state.complete = true;
      await this.ctx.storage.put("storedTransfer", state);
      return poolJson({ ok: true, transferId });
    }

    return poolJson({ error: "Not found." }, 404);
  }

  async storedFileResponse(request, state, fileIndex) {
    const file = state.files[fileIndex];
    if (!file) return poolJson({ error: "File not found." }, 404);
    const range = storedRange(request.headers.get("range"), file.size);
    if (!range) return new Response(null, { status: 416, headers: { "content-range": `bytes */${file.size}` } });
    const { start, end, partial } = range;
    const length = end >= start ? end - start + 1 : 0;
    const headers = new Headers({
      "accept-ranges": "bytes",
      "content-type": file.kind || "application/octet-stream",
      "content-length": String(length),
      "cache-control": "private, no-store",
    });
    if (partial) headers.set("content-range", `bytes ${start}-${end}/${file.size}`);
    if (request.method === "HEAD" || length === 0) return new Response(null, { status: partial ? 206 : 200, headers });

    let position = start;
    const storage = this.ctx.storage;
    const body = new ReadableStream({
      async pull(controller) {
        if (position > end) {
          controller.close();
          return;
        }
        const partIndex = Math.floor(position / STORED_CHUNK_BYTES);
        const chunk = storedBytes(await storage.get(storedChunkKey(fileIndex, partIndex)));
        if (!chunk.byteLength) {
          controller.error(new Error("Stored upload part is missing."));
          return;
        }
        const offset = position - partIndex * STORED_CHUNK_BYTES;
        const count = Math.min(chunk.byteLength - offset, end - position + 1);
        controller.enqueue(chunk.slice(offset, offset + count));
        position += count;
      },
    });
    return new Response(body, { status: partial ? 206 : 200, headers });
  }

  webSocketMessage(ws, raw) {
    if (typeof raw !== "string") return;
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (!msg) return;
    if (msg.to) {
      // Targeted relay (offer / answer / ice) — send only to the addressed peer.
      for (const peer of this.ctx.getWebSockets(msg.to)) {
        try {
          peer.send(raw);
        } catch {
          /* peer closing */
        }
      }
    } else {
      // Broadcast (hello / join / bye) to everyone except the sender.
      for (const peer of this.ctx.getWebSockets()) {
        if (peer === ws) continue;
        try {
          peer.send(raw);
        } catch {
          /* peer closing */
        }
      }
    }
  }

  webSocketClose(ws) {
    this.announceBye(ws);
  }
  webSocketError(ws) {
    this.announceBye(ws);
  }

  // Tell the rest of the room a peer left, so the other side can react instead
  // of hanging. Includes `beam` because the client ignores messages for a
  // different beam id.
  announceBye(ws) {
    let att;
    try {
      att = ws.deserializeAttachment();
    } catch {
      att = null;
    }
    if (!att || !att.self) return;
    const bye = JSON.stringify({ kind: "bye", beam: att.beam, from: att.self });
    for (const peer of this.ctx.getWebSockets()) {
      if (peer === ws) continue;
      try {
        peer.send(bye);
      } catch {
        /* peer closing */
      }
    }
  }
}

const AFILM_BODY_MAX = 2048;
const AFILM_ROBOTS = /bot|crawl|spider|slurp|headless|lighthouse|preview|facebookexternalhit/i;
const AFILM_HERE_MS = 75_000;
const AFILM_SPANS = { today: 0, week: 6, month: 29 };

function deviceKind(agent) {
  if (/iPhone|iPod/.test(agent)) return "iPhone";
  if (/iPad/.test(agent)) return "iPad";
  if (/TV|Tizen|Web0S|BRAVIA|AFT[A-Z]/.test(agent)) return "TV";
  if (/Android/.test(agent)) return /Mobile/.test(agent) ? "Android phone" : "Android tablet";
  if (/Macintosh/.test(agent)) return "Mac";
  if (/Windows/.test(agent)) return "Windows";
  if (/CrOS|Linux/.test(agent)) return "Linux";
  return "Other";
}

/** AFilm's totals per day: visits, people, films, countries, devices, sources
 * and time watched. Each total stands alone and there is no visitor in here, so
 * nobody can see who watched what.
 *
 * Who is here right now is kept in memory only, under a random tag that a page
 * makes up when it opens, and is dropped 75 seconds after its last sign of life.
 *
 * Until December 2026 this object kept a row per visitor ("sessions", "events").
 * Their totals were carried over once, then both tables were deleted. */
export class AFilmAnalytics {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.sql = ctx.storage.sql;
    this.here = new Map();
    this.ctx.blockConcurrencyWhile(async () => {
      this.sql.exec("CREATE TABLE IF NOT EXISTS visits (day TEXT PRIMARY KEY, count INTEGER NOT NULL DEFAULT 0)");
      this.sql.exec("CREATE TABLE IF NOT EXISTS plays (day TEXT NOT NULL, media_type TEXT NOT NULL, media_id TEXT NOT NULL, title TEXT NOT NULL, count INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, media_type, media_id))");
      this.sql.exec("CREATE TABLE IF NOT EXISTS facts (day TEXT NOT NULL, kind TEXT NOT NULL, name TEXT NOT NULL, count INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, kind, name))");
      this.sql.exec("CREATE TABLE IF NOT EXISTS carried (done INTEGER PRIMARY KEY)");
      this.carryOver();
      if (this.hasVisitors()) {
        this.sql.exec("DROP TABLE events");
        this.sql.exec("DROP TABLE sessions");
        await this.ctx.storage.deleteAlarm();
      }
    });
  }

  hasVisitors() {
    return [...this.sql.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('sessions', 'events')")].length === 2;
  }

  // Once: the old rows become plain totals per day.
  carryOver() {
    if ([...this.sql.exec("SELECT done FROM carried")].length) return;
    if (this.hasVisitors()) {
      this.sql.exec(`INSERT OR IGNORE INTO visits (day, count)
        SELECT date(started_at / 1000, 'unixepoch'), COUNT(*) FROM sessions GROUP BY 1`);
      this.sql.exec(`INSERT OR IGNORE INTO plays (day, media_type, media_id, title, count)
        SELECT date(occurred_at / 1000, 'unixepoch'), media_type, media_id, MAX(title),
          COUNT(DISTINCT session_id || ':' || COALESCE(season, 0) || ':' || COALESCE(episode, 0))
        FROM events WHERE event_type = 'player_play' AND media_id != '' GROUP BY 1, 2, 3`);
    }
    this.sql.exec("INSERT INTO carried (done) VALUES (1)");
  }

  async fetch(request) {
    const { pathname, searchParams } = new URL(request.url);
    if (pathname === "/collect" && request.method === "POST") return this.collect(await request.json());
    if (pathname === "/summary" && request.method === "GET") return this.summary(searchParams.get("span"));
    return poolJson({ error: "Not found." }, 404);
  }

  add(kind, name, count = 1) {
    this.sql.exec("INSERT INTO facts (day, kind, name, count) VALUES (?, ?, ?, ?) ON CONFLICT (day, kind, name) DO UPDATE SET count = count + excluded.count", new Date().toISOString().slice(0, 10), kind, name, count);
  }

  collect({ count: body, country, device }) {
    const day = new Date().toISOString().slice(0, 10);
    const done = () => poolJson({ ok: true }, 202);
    if (body?.count === "visit") {
      this.sql.exec("INSERT INTO visits (day, count) VALUES (?, 1) ON CONFLICT (day) DO UPDATE SET count = count + 1", day);
      this.add("country", country);
      this.add("device", device);
      this.add("source", /^[a-z0-9.-]{3,80}$/.test(body.from || "") ? body.from : "Direct");
      if (!body.today) this.add("person", body.first === false ? "back" : "new");
      return done();
    }
    const film = cleanAnalyticsFilm(body?.media || body?.film);
    if (body?.count === "play" && film) {
      this.sql.exec(`INSERT INTO plays (day, media_type, media_id, title, count) VALUES (?, ?, ?, ?, 1)
        ON CONFLICT (day, media_type, media_id) DO UPDATE SET count = count + 1, title = excluded.title`, day, film.type, film.id, film.title);
      return done();
    }
    const tag = /^[a-f0-9]{24}$/.test(body?.tag || "") ? body.tag : "";
    if (tag && (body.count === "here" || body.count === "gone")) {
      const now = Date.now();
      const last = this.here.get(tag);
      if (last?.playing) this.add("watched", "seconds", Math.round(Math.min(AFILM_HERE_MS, now - last.seen) / 1000));
      this.here.delete(tag);
      if (body.count === "here" && this.here.size < 5000) this.here.set(tag, { seen: now, country, film, playing: Boolean(film) && body.playing === true });
      return done();
    }
    return poolJson({ ok: false }, 202);
  }

  live() {
    for (const [tag, { seen }] of this.here) if (Date.now() - seen > AFILM_HERE_MS) this.here.delete(tag);
    const all = [...this.here.values()];
    // Films and countries are two separate lists on purpose.
    const tally = (items, key, make) => {
      const found = new Map();
      for (const item of items) { const at = key(item); found.set(at, { ...make(item), count: (found.get(at)?.count || 0) + 1 }); }
      return [...found.values()].sort((a, b) => b.count - a.count).slice(0, 12);
    };
    return {
      here: all.length,
      watching: all.filter(({ playing }) => playing).length,
      films: tally(all.filter(({ playing }) => playing), ({ film }) => `${film.type}:${film.id}`, ({ film }) => film),
      countries: tally(all, ({ country }) => country, ({ country }) => ({ name: country })),
    };
  }

  summary(wanted) {
    const back = (days) => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const span = Object.hasOwn(AFILM_SPANS, wanted) ? wanted : "all";
    const since = span === "all" ? "" : back(AFILM_SPANS[span]);
    const month = back(29);
    const number = (query, ...values) => [...this.sql.exec(query, ...values)][0].total;
    const fact = (kind, name) => number("SELECT COALESCE(SUM(count), 0) AS total FROM facts WHERE day >= ? AND kind = ? AND name = ?", since, kind, name);
    const list = (kind) => [...this.sql.exec("SELECT name, SUM(count) AS count FROM facts WHERE day >= ? AND kind = ? GROUP BY name ORDER BY count DESC, name ASC LIMIT 12", since, kind)];
    const perDay = (query, ...values) => Object.fromEntries([...this.sql.exec(query, ...values)].map(({ day, count }) => [day, count]));
    const visits = perDay("SELECT day, count FROM visits WHERE day >= ?", month);
    const plays = perDay("SELECT day, SUM(count) AS count FROM plays WHERE day >= ? GROUP BY day", month);
    const people = perDay("SELECT day, SUM(count) AS count FROM facts WHERE day >= ? AND kind = 'person' GROUP BY day", month);
    return poolJson({
      span,
      live: this.live(),
      visits: number("SELECT COALESCE(SUM(count), 0) AS total FROM visits WHERE day >= ?", since),
      plays: number("SELECT COALESCE(SUM(count), 0) AS total FROM plays WHERE day >= ?", since),
      fresh: fact("person", "new"),
      returning: fact("person", "back"),
      seconds: fact("watched", "seconds"),
      // Countries, devices and people are counted from this day on.
      since: [...this.sql.exec("SELECT MIN(day) AS day FROM facts")][0].day,
      days: Array.from({ length: 30 }, (_, index) => back(29 - index)).map((day) => ({ day, people: people[day] || 0, visits: visits[day] || 0, plays: plays[day] || 0 })),
      films: [...this.sql.exec("SELECT media_type AS type, media_id AS id, MAX(title) AS title, SUM(count) AS count FROM plays WHERE day >= ? GROUP BY media_type, media_id ORDER BY count DESC, title ASC LIMIT 12", since)],
      countries: list("country"),
      devices: list("device"),
      sources: list("source"),
    });
  }
}

function cleanAnalyticsFilm(value) {
  const id = cleanAnalyticsText(value?.id, 80);
  return id ? { type: value.type === "tv" ? "tv" : "movie", id, title: cleanAnalyticsText(value.title, 180) || "Untitled" } : null;
}

function cleanAnalyticsText(value, max = 180) {
  return String(value || "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);
}

function validSecret(value) {
  return typeof value === "string" && /^[A-Za-z0-9_-]{20,120}$/.test(value);
}

function cleanPoolText(value, max) {
  return String(value || "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);
}

function cleanPassword(value) {
  const password = String(value || "");
  if (!password) return "";
  return password.length >= 4 && password.length <= 100 ? password : null;
}

function cleanMaxDownloads(value) {
  const count = Number(value || 0);
  return Number.isInteger(count) && count >= 1 && count <= 1000 ? count : 0;
}

function randomSecret() {
  return crypto.randomUUID().replaceAll("-", "") + crypto.randomUUID().replaceAll("-", "");
}

async function transferAccessAllowed(state, token) {
  if (!state?.passwordHash) return true;
  return Boolean(token) && await hashSecret(String(token)) === state.accessHash;
}

async function safePoolJson(request) {
  const length = Number(request.headers.get("content-length") || 0);
  if (length > 512 * 1024) return null;
  try {
    const text = await request.text();
    if (text.length > 512 * 1024) return null;
    return JSON.parse(text);
  } catch { return null; }
}

async function hashSecret(value) {
  const bytes = new TextEncoder().encode(String(value || ""));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function publicPool(pool, unlocked = false) {
  return {
    name: pool.name,
    createdAt: pool.createdAt,
    expiresAt: pool.expiresAt,
    closed: pool.closed,
    locked: Boolean(pool.passwordHash) && !unlocked,
    maxDownloads: pool.maxDownloads || 0,
    batches: unlocked || !pool.passwordHash ? pool.batches.filter((batch) => !batch.spentAt).map(({ access, downloads, ...batch }) => batch) : [],
  };
}

function publicDrop(drop, unlocked = false) {
  const { access, passwordHash, accessToken, accessHash, downloads, ...value } = drop;
  if (passwordHash && !unlocked) {
    return { note: value.note, createdAt: value.createdAt, expiresAt: value.expiresAt, locked: true, files: [] };
  }
  return { ...value, locked: false };
}

function cleanTransferAccess(value, files) {
  if (!value || typeof value !== "object") return null;
  const entries = Array.isArray(value.files) ? value.files : [];
  if (value.provider === "filzy") {
    const transferId = String(value.transferId || "");
    const cleaned = entries.map((entry) => ({
      name: String(entry?.name || "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 500),
    }));
    if (!validSecret(transferId) || cleaned.length !== files.length || cleaned.some((entry) => !entry.name)) return null;
    return { provider: "filzy", transferId, files: cleaned };
  }
  if (value.provider !== "temporary" || entries.length !== files.length) return null;
  const cleaned = entries.map((entry) => ({
    id: String(entry?.id || ""),
    name: String(entry?.name || "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 500),
  }));
  if (cleaned.some((entry) => !/^[A-Za-z0-9_-]{9,24}$/.test(entry.id) || !entry.name)) return null;
  return { provider: "temporary", files: cleaned };
}

async function proxyTransferFile(request, access, index, files, env) {
  const entry = access?.files?.[index];
  const publicFile = files?.[index];
  if (!entry || !publicFile || !Number.isInteger(index) || index < 0) return poolJson({ error: "File not found." }, 404);
  const requestHeaders = new Headers();
  for (const name of ["range", "if-match", "if-none-match", "if-modified-since", "if-unmodified-since"]) {
    const value = request.headers.get(name);
    if (value) requestHeaders.set(name, value);
  }

  let upstream;
  try {
    if (access.provider === "filzy" && validSecret(access.transferId)) {
      const id = env.BEAM_ROOMS.idFromName(`stored-${access.transferId}`);
      upstream = await env.BEAM_ROOMS.get(id).fetch(new Request(`https://${INTERNAL_HOST}/store/${access.transferId}/files/${index}`, {
        method: request.method === "HEAD" ? "HEAD" : "GET",
        headers: requestHeaders,
      }));
    } else {
      const upstreamUrl = `https://storage.to/${encodeURIComponent(entry.id)}/download`;
      upstream = await fetch(upstreamUrl, {
        method: request.method === "HEAD" ? "HEAD" : "GET",
        headers: requestHeaders,
        redirect: "follow",
      });
    }
  } catch {
    return poolJson({ error: "The download could not be reached." }, 502);
  }
  if (![200, 206].includes(upstream.status)) return poolJson({ error: "This file is no longer available." }, upstream.status === 404 ? 410 : 502);

  const headers = new Headers();
  for (const name of ["content-type", "content-length", "content-range", "accept-ranges", "cache-control", "etag", "last-modified"]) {
    const value = upstream.headers.get(name);
    if (value) headers.set(name, value);
  }
  const filename = String(publicFile.name || entry.name || "download");
  const ascii = filename.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  headers.set("content-disposition", `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`);
  headers.set("cache-control", "private, no-store");
  return new Response(upstream.body, { status: upstream.status, statusText: upstream.statusText, headers });
}

const INTERNAL_HOST = "filzy.internal"; // only this Worker can call itself by this name
const SPENT_GRACE_MS = 10 * 60 * 1000;
const STORED_CHUNK_BYTES = 1024 ** 2;
const STORED_TRANSFER_MAX_BYTES = 900 * 1024 ** 2;

function storedChunkKey(fileIndex, partIndex) {
  return `chunk:${fileIndex}:${String(partIndex).padStart(6, "0")}`;
}

function storedPartKey(fileIndex, partIndex) {
  return `part:${fileIndex}:${String(partIndex).padStart(6, "0")}`;
}

function storedBytes(value) {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  return new Uint8Array();
}

function storedRange(header, size) {
  if (!header) return { start: 0, end: size - 1, partial: false };
  const match = String(header).match(/^bytes=(\d*)-(\d*)$/);
  if (!match || !size) return null;
  let start;
  let end;
  if (!match[1]) {
    const suffix = Number(match[2]);
    if (!Number.isInteger(suffix) || suffix <= 0) return null;
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] ? Number(match[2]) : size - 1;
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start >= size || end < start) return null;
    end = Math.min(end, size - 1);
  }
  return { start, end, partial: true };
}

const TRANSFER_API_ROUTES = [
  ["POST", /^\/transfer\/upload\/(?:init|parts|complete-multipart|abort|confirm)$/],
  ["POST", /^\/transfer\/collection$/],
  ["POST", /^\/transfer\/collection\/[A-Za-z0-9_-]{9,24}\/(?:ready|expiry|max-downloads)$/],
  ["DELETE", /^\/transfer\/collection\/[A-Za-z0-9_-]{9,24}$/],
  ["POST", /^\/transfer\/file\/[A-Za-z0-9_-]{9,24}\/(?:expiry|max-downloads)$/],
];

async function proxyTransferApi(request, url, env) {
  if (!TRANSFER_API_ROUTES.some(([method, pattern]) => request.method === method && pattern.test(url.pathname))) {
    return poolJson({ success: false, error: "Not found." }, 404);
  }
  const length = Number(request.headers.get("content-length") || 0);
  if (length > 128 * 1024) return poolJson({ success: false, error: "Request too large." }, 413);
  const headers = new Headers({
    "content-type": "application/json",
    "accept": "application/json",
    // storage.to's edge security rejects the default server-side fetch user
    // agent on upload initialization. Identify this documented API client.
    "user-agent": "Filzy/1.0 (+https://filzy.site)",
  });
  for (const name of ["x-visitor-token", "authorization", "x-owner-token"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  // Authenticated control calls avoid anonymous shared-egress blocking while
  // the browser still uploads file bytes straight to the presigned R2 URL.
  if (env.STORAGE_TO_TOKEN) {
    const owner = request.headers.get("authorization");
    if (owner?.startsWith("Owner ")) headers.set("x-owner-token", owner.slice(6));
    headers.set("authorization", `Bearer ${env.STORAGE_TO_TOKEN}`);
  }
  let response;
  try {
    response = await fetch(`https://storage.to/api${url.pathname.slice("/transfer".length)}`, {
      method: request.method,
      headers,
      body: request.method === "DELETE" ? undefined : await request.text(),
      redirect: "manual",
    });
  } catch {
    return poolJson({ success: false, error: "The upload service could not be reached." }, 502);
  }
  const responseHeaders = new Headers({
    "content-type": response.headers.get("content-type") || "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  const retryAfter = response.headers.get("retry-after");
  if (retryAfter) responseHeaders.set("retry-after", retryAfter);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers: responseHeaders });
}

function poolJson(value, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}
