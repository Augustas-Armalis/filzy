// Minimal, dependency-free ZIP writer (store / no compression) + download helper.
// Entries stay as Blobs: only checksums are computed by streaming, so bundling
// several gigabytes never pulls the files into memory. Switches to ZIP64
// records when a size or offset no longer fits in 32 bits.

const CRC_TABLES = (() => {
  // Slicing-by-4 tables: several times faster than byte-at-a-time.
  const tables = Array.from({ length: 4 }, () => new Uint32Array(256));
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    tables[0][n] = c >>> 0;
  }
  for (let n = 0; n < 256; n += 1) {
    for (let t = 1; t < 4; t += 1) {
      const previous = tables[t - 1][n];
      tables[t][n] = (tables[0][previous & 0xff] ^ (previous >>> 8)) >>> 0;
    }
  }
  return tables;
})();

export function crc32Update(state, bytes) {
  const [t0, t1, t2, t3] = CRC_TABLES;
  let c = state;
  let i = 0;
  const end = bytes.length - (bytes.length % 4);
  for (; i < end; i += 4) {
    c ^= bytes[i] | (bytes[i + 1] << 8) | (bytes[i + 2] << 16) | (bytes[i + 3] << 24);
    c = t3[c & 0xff] ^ t2[(c >>> 8) & 0xff] ^ t1[(c >>> 16) & 0xff] ^ t0[c >>> 24];
  }
  for (; i < bytes.length; i += 1) c = t0[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return c;
}

const READ_STEP = 8 * 1024 * 1024;

async function crc32Blob(blob, onBytes) {
  let state = 0xffffffff;
  for (let offset = 0; offset < blob.size; offset += READ_STEP) {
    const bytes = new Uint8Array(await blob.slice(offset, offset + READ_STEP).arrayBuffer());
    state = crc32Update(state, bytes);
    onBytes?.(bytes.byteLength);
  }
  return (state ^ 0xffffffff) >>> 0;
}

const encoder = new TextEncoder();
const MAX32 = 0xffffffff;

function zip64Extra(values) {
  const view = new DataView(new ArrayBuffer(4 + values.length * 8));
  view.setUint16(0, 0x0001, true);
  view.setUint16(2, values.length * 8, true);
  values.forEach((value, index) => view.setBigUint64(4 + index * 8, BigInt(value), true));
  return new Uint8Array(view.buffer);
}

/** ["song.mp3", "song.mp3"] → ["song.mp3", "song-1.mp3"] */
export function uniqueNames(names) {
  const used = new Set();
  return names.map((name) => {
    let candidate = name;
    for (let n = 1; used.has(candidate); n += 1) {
      candidate = /\.[^./]+$/.test(name) ? name.replace(/(\.[^./]+)$/, `-${n}$1`) : `${name}-${n}`;
    }
    used.add(candidate);
    return candidate;
  });
}

// entries: [{ name: string, blob: Blob }] → Promise<Blob> (application/zip)
export async function zipBlobs(entries, { onProgress } = {}) {
  const names = uniqueNames(entries.map(({ name }) => name));
  const total = entries.reduce((sum, { blob }) => sum + blob.size, 0) || 1;
  const parts = [];
  const central = [];
  let offset = 0;
  let hashed = 0;

  for (let index = 0; index < entries.length; index += 1) {
    const { blob } = entries[index];
    const nameBytes = encoder.encode(names[index]);
    const crc = await crc32Blob(blob, (count) => {
      hashed += count;
      onProgress?.(hashed / total);
    });
    const bigSize = blob.size >= MAX32;
    const bigOffset = offset >= MAX32;
    const localExtra = bigSize ? zip64Extra([blob.size, blob.size]) : new Uint8Array();

    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); // local file header signature
    local.setUint16(4, bigSize ? 45 : 20, true); // version needed
    local.setUint16(6, 0x0800, true); // flags: UTF-8 names
    local.setUint16(12, 0x0021, true); // mod date (1980-01-01)
    local.setUint32(14, crc, true);
    local.setUint32(18, bigSize ? MAX32 : blob.size, true); // compressed size
    local.setUint32(22, bigSize ? MAX32 : blob.size, true); // uncompressed size
    local.setUint16(26, nameBytes.length, true);
    local.setUint16(28, localExtra.length, true);
    parts.push(new Uint8Array(local.buffer), nameBytes, localExtra, blob);

    const wide = [...(bigSize ? [blob.size, blob.size] : []), ...(bigOffset ? [offset] : [])];
    const centralExtra = wide.length ? zip64Extra(wide) : new Uint8Array();
    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true); // central dir signature
    cd.setUint16(4, wide.length ? 45 : 20, true); // version made by
    cd.setUint16(6, wide.length ? 45 : 20, true); // version needed
    cd.setUint16(8, 0x0800, true); // flags
    cd.setUint16(14, 0x0021, true); // date
    cd.setUint32(16, crc, true);
    cd.setUint32(20, bigSize ? MAX32 : blob.size, true);
    cd.setUint32(24, bigSize ? MAX32 : blob.size, true);
    cd.setUint16(28, nameBytes.length, true);
    cd.setUint16(30, centralExtra.length, true);
    cd.setUint32(42, bigOffset ? MAX32 : offset, true); // local header offset
    central.push(new Uint8Array(cd.buffer), nameBytes, centralExtra);

    offset += 30 + nameBytes.length + localExtra.length + blob.size;
  }

  const centralSize = central.reduce((sum, chunk) => sum + chunk.length, 0);
  const tail = [];
  if (offset >= MAX32 || centralSize >= MAX32 || entries.length >= 0xffff) {
    const record = new DataView(new ArrayBuffer(56));
    record.setUint32(0, 0x06064b50, true); // ZIP64 end of central directory
    record.setBigUint64(4, 44n, true);
    record.setUint16(12, 45, true);
    record.setUint16(14, 45, true);
    record.setBigUint64(24, BigInt(entries.length), true);
    record.setBigUint64(32, BigInt(entries.length), true);
    record.setBigUint64(40, BigInt(centralSize), true);
    record.setBigUint64(48, BigInt(offset), true);
    const locator = new DataView(new ArrayBuffer(20));
    locator.setUint32(0, 0x07064b50, true);
    locator.setBigUint64(8, BigInt(offset + centralSize), true);
    locator.setUint32(16, 1, true);
    tail.push(new Uint8Array(record.buffer), new Uint8Array(locator.buffer));
  }

  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); // end of central dir signature
  end.setUint16(8, Math.min(entries.length, 0xffff), true); // entries on this disk
  end.setUint16(10, Math.min(entries.length, 0xffff), true); // total entries
  end.setUint32(12, Math.min(centralSize, MAX32), true);
  end.setUint32(16, Math.min(offset, MAX32), true); // central dir offset

  return new Blob([...parts, ...central, ...tail, new Uint8Array(end.buffer)], { type: "application/zip" });
}

// Trigger a browser download for a Blob (works on desktop + mobile via <a download>).
export function downloadBlob(filename, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Revoking early cancels slow saves: phones ask for confirmation first and
  // large files are still being copied long after the click.
  setTimeout(() => URL.revokeObjectURL(url), 10 * 60 * 1000);
}

// Save files that already live behind download URLs.
export async function downloadUrls(urls) {
  for (let index = 0; index < urls.length; index += 1) {
    const a = document.createElement("a");
    a.href = urls[index];
    a.download = "";
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
    if (index < urls.length - 1) await new Promise((resolve) => setTimeout(resolve, 700));
  }
}

// Save several files one after another. Browsers drop downloads that are fired
// in the same tick, so space them out.
export async function downloadBlobs(entries) {
  const names = uniqueNames(entries.map(({ name }) => name));
  for (let index = 0; index < entries.length; index += 1) {
    downloadBlob(names[index], entries[index].blob);
    if (index < entries.length - 1) await new Promise((resolve) => setTimeout(resolve, 350));
  }
}
