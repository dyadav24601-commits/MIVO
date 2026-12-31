// Zero-dependency, zero-copy MP4 (+faststart) box reorderer for instant video startup.
// Moves the `moov` metadata atom before the first `mdat` atom and patches all `stco`
// (32-bit) and `co64` (64-bit) chunk offset entries so mobile browsers can start playback
// immediately without seeking to the end of the file first.
//
// Memory-safe for 500 MB – 2 GB+ files: only reads 8–16 byte box headers and the `moov`
// atom itself, then composes the output using lazy Blob slices (no full-file copy in RAM).

export type FaststartResult = {
  file: Blob;
  optimized: boolean;
  reason:
    | "moved-moov"
    | "already-faststart"
    | "not-mp4"
    | "fragmented"
    | "no-moov-or-mdat"
    | "stco-overflow"
    | "unsupported-box"
    | "error";
  moovBytes?: number;
};

type TopBox = {
  type: string;
  start: number;
  size: number;
  headerSize: number;
};

const CONTAINER_BOXES = new Set(["trak", "mdia", "minf", "stbl"]);
const MP4_MIME_RE = /^(?:video\/mp4|video\/quicktime|video\/x-m4v)$/i;
const MP4_EXT_RE = /\.(?:mp4|m4v|mov)$/i;

function readAscii4(view: DataView, offset: number): string {
  return String.fromCharCode(
    view.getUint8(offset),
    view.getUint8(offset + 1),
    view.getUint8(offset + 2),
    view.getUint8(offset + 3)
  );
}

function readUint64Safe(view: DataView, offset: number): number | null {
  const high = view.getUint32(offset, false);
  const low = view.getUint32(offset + 4, false);
  // Ensure exact IEEE-754 integer precision (< 2^53)
  if (high > 0x1fffff) return null;
  return high * 0x100000000 + low;
}

function writeUint64(view: DataView, offset: number, value: number): void {
  const high = Math.floor(value / 0x100000000);
  const low = value >>> 0;
  view.setUint32(offset, high, false);
  view.setUint32(offset + 4, low, false);
}

function isMp4Candidate(file: Blob, contentType?: string, fileName?: string): boolean {
  const mime = (contentType || file.type || "").split(";")[0].trim();
  if (mime && MP4_MIME_RE.test(mime)) return true;
  const name = (fileName || (file as File).name || "").trim();
  if (name && MP4_EXT_RE.test(name)) return true;
  return false;
}

async function parseTopLevelBoxes(file: Blob): Promise<TopBox[] | null> {
  const totalSize = file.size;
  if (totalSize < 16) return null;
  const boxes: TopBox[] = [];
  let pos = 0;
  // Guard against malformed loops (no valid MP4 has anywhere near 5000 top-level boxes)
  let safety = 0;

  while (pos < totalSize) {
    if (++safety > 5000) return null;
    if (pos + 8 > totalSize) return null;

    const headLen = Math.min(16, totalSize - pos);
    const headBuf = await file.slice(pos, pos + headLen).arrayBuffer();
    const view = new DataView(headBuf);
    const size32 = view.getUint32(0, false);
    const type = readAscii4(view, 4);

    let headerSize = 8;
    let size = size32;

    if (size32 === 1) {
      if (headLen < 16) return null;
      const extSize = readUint64Safe(view, 8);
      if (extSize === null || extSize < 16) return null;
      size = extSize;
      headerSize = 16;
    } else if (size32 === 0) {
      size = totalSize - pos;
    } else if (size32 < 8) {
      return null;
    }

    if (pos + size > totalSize) return null;
    boxes.push({ type, start: pos, size, headerSize });
    pos += size;
  }

  return pos === totalSize ? boxes : null;
}

type PatchStatus = "ok" | "fragmented" | "stco-overflow" | "unsupported-box";

function patchMoovOffsets(
  moovView: DataView,
  start: number,
  end: number,
  shiftStart: number,
  shiftEnd: number,
  shiftDelta: number
): PatchStatus {
  let pos = start;
  while (pos + 8 <= end) {
    const size32 = moovView.getUint32(pos, false);
    const type = readAscii4(moovView, pos + 4);
    let headerSize = 8;
    let boxSize = size32;

    if (size32 === 1) {
      if (pos + 16 > end) return "unsupported-box";
      const ext = readUint64Safe(moovView, pos + 8);
      if (ext === null || ext < 16) return "unsupported-box";
      boxSize = ext;
      headerSize = 16;
    } else if (size32 === 0) {
      boxSize = end - pos;
    } else if (size32 < 8) {
      return "unsupported-box";
    }

    const boxEnd = pos + boxSize;
    if (boxEnd > end) return "unsupported-box";

    if (type === "mvex") {
      // Fragmented MP4 — already streamable; do not rewrite offsets
      return "fragmented";
    }

    if (type === "saio") {
      // Sample auxiliary info offsets could point into mdat — leave original untouched for safety
      return "unsupported-box";
    }

    if (type === "stco") {
      if (pos + headerSize + 8 > boxEnd) return "unsupported-box";
      const entryCount = moovView.getUint32(pos + headerSize + 4, false);
      const tableStart = pos + headerSize + 8;
      if (tableStart + entryCount * 4 > boxEnd) return "unsupported-box";
      for (let i = 0; i < entryCount; i++) {
        const offPos = tableStart + i * 4;
        const oldOffset = moovView.getUint32(offPos, false);
        if (oldOffset >= shiftStart && oldOffset < shiftEnd) {
          const newOffset = oldOffset + shiftDelta;
          if (newOffset > 0xffffffff) {
            return "stco-overflow";
          }
          moovView.setUint32(offPos, newOffset, false);
        }
      }
    } else if (type === "co64") {
      if (pos + headerSize + 8 > boxEnd) return "unsupported-box";
      const entryCount = moovView.getUint32(pos + headerSize + 4, false);
      const tableStart = pos + headerSize + 8;
      if (tableStart + entryCount * 8 > boxEnd) return "unsupported-box";
      for (let i = 0; i < entryCount; i++) {
        const offPos = tableStart + i * 8;
        const oldOffset = readUint64Safe(moovView, offPos);
        if (oldOffset === null) return "unsupported-box";
        if (oldOffset >= shiftStart && oldOffset < shiftEnd) {
          const newOffset = oldOffset + shiftDelta;
          if (newOffset > Number.MAX_SAFE_INTEGER) return "unsupported-box";
          writeUint64(moovView, offPos, newOffset);
        }
      }
    } else if (CONTAINER_BOXES.has(type)) {
      const sub = patchMoovOffsets(
        moovView,
        pos + headerSize,
        boxEnd,
        shiftStart,
        shiftEnd,
        shiftDelta
      );
      if (sub !== "ok") return sub;
    }

    pos = boxEnd;
  }

  return "ok";
}

/**
 * Checks whether an uploaded MP4/MOV file has its `moov` metadata atom at the end of the
 * file and, if so, moves it right before the first `mdat` atom (+faststart) using
 * zero-copy Blob slicing so even 500 MB – 2 GB files process in milliseconds.
 *
 * Always falls back safely to the original Blob if the file is non-MP4, already faststart,
 * fragmented, malformed, or would overflow 32-bit `stco` offsets.
 */
export async function optimizeMp4Faststart(
  file: Blob,
  contentType?: string,
  fileName?: string
): Promise<FaststartResult> {
  try {
    if (!file || file.size < 32 || !isMp4Candidate(file, contentType, fileName)) {
      return { file, optimized: false, reason: "not-mp4" };
    }

    const boxes = await parseTopLevelBoxes(file);
    if (!boxes || boxes.length < 2) {
      return { file, optimized: false, reason: "not-mp4" };
    }

    if (boxes[0].type !== "ftyp") {
      return { file, optimized: false, reason: "not-mp4" };
    }

    if (boxes.some(b => b.type === "moof" || b.type === "sidx")) {
      return { file, optimized: false, reason: "fragmented" };
    }

    const moovIdx = boxes.findIndex(b => b.type === "moov");
    const firstMdatIdx = boxes.findIndex(b => b.type === "mdat");
    if (moovIdx === -1 || firstMdatIdx === -1) {
      return { file, optimized: false, reason: "no-moov-or-mdat" };
    }

    if (moovIdx < firstMdatIdx) {
      return { file, optimized: false, reason: "already-faststart", moovBytes: boxes[moovIdx].size };
    }

    const moovBox = boxes[moovIdx];
    const firstMdatBox = boxes[firstMdatIdx];

    // Hard safety cap: never pull a corrupted >64 MB moov box into RAM on mobile
    if (moovBox.size > 64 * 1024 * 1024) {
      return { file, optimized: false, reason: "unsupported-box", moovBytes: moovBox.size };
    }

    const moovBuf = await file.slice(moovBox.start, moovBox.start + moovBox.size).arrayBuffer();
    const moovView = new DataView(moovBuf);
    const insertPos = firstMdatBox.start;

    // Every byte originally inside [insertPos, moovBox.start) shifts forward by +moovBox.size.
    // Bytes before insertPos or after moovBox.start + moovBox.size keep their exact original offsets.
    const status = patchMoovOffsets(
      moovView,
      moovBox.headerSize,
      moovBox.size,
      insertPos,
      moovBox.start,
      moovBox.size
    );

    if (status !== "ok") {
      return { file, optimized: false, reason: status, moovBytes: moovBox.size };
    }

    // Compose zero-copy slices:
    //   1. [0, insertPos)                -> ftyp + any leading boxes before first mdat
    //   2. patchedMoov                   -> moov moved directly before mdat
    //   3. [insertPos, moovBox.start)    -> mdat (and anything between first mdat and moov)
    //   4. [moovBox.start + size, EOF)   -> any trailing boxes after moov
    const parts: BlobPart[] = [
      file.slice(0, insertPos),
      moovBuf,
      file.slice(insertPos, moovBox.start)
    ];
    const moovEnd = moovBox.start + moovBox.size;
    if (moovEnd < file.size) {
      parts.push(file.slice(moovEnd, file.size));
    }

    const mime = (contentType || file.type || "video/mp4").split(";")[0].trim() || "video/mp4";
    const outName = (fileName || (file as File).name || "video.mp4").trim();
    const optimizedFile =
      typeof File === "function"
        ? new File(parts, outName, {
            type: mime,
            lastModified: (file as File).lastModified || Date.now()
          })
        : new Blob(parts, { type: mime });

    if (optimizedFile.size !== file.size) {
      return { file, optimized: false, reason: "error" };
    }

    return {
      file: optimizedFile,
      optimized: true,
      reason: "moved-moov",
      moovBytes: moovBox.size
    };
  } catch {
    return { file, optimized: false, reason: "error" };
  }
}
