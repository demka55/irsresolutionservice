/**
 * Minimal, dependency-free helpers for streaming a single CSV out of a .zip
 * and parsing it row by row.
 *
 * Why hand-rolled: Netlify's build image gives us Node with no guaranteed
 * native deps, the DOL files are 50-400 MB, and we only ever need one
 * forward pass. No zip library, no CSV library, no memory blow-up.
 */

import { open, createReadStream } from 'node:fs';
import { promises as fsp } from 'node:fs';
import { createInflateRaw } from 'node:zlib';

const SIG_EOCD = 0x06054b50;
const SIG_CEN = 0x02014b50;

/**
 * Locate the first entry in a zip whose name matches `match` (default: *.csv)
 * by reading the central directory. Returns { name, method, compressedSize,
 * uncompressedSize, dataStart }.
 */
export async function findZipEntry(zipPath, match = /\.(csv|txt)$/i) {
  const fh = await fsp.open(zipPath, 'r');
  try {
    const { size } = await fh.stat();
    if (size < 22) throw new Error(`${zipPath} is too small to be a zip`);

    // End-of-central-directory lives in the last 64KB (comment can pad it).
    const tailLen = Math.min(size, 65557);
    const tail = Buffer.alloc(tailLen);
    await fh.read(tail, 0, tailLen, size - tailLen);

    let eocd = -1;
    for (let i = tail.length - 22; i >= 0; i--) {
      if (tail.readUInt32LE(i) === SIG_EOCD) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error(`No zip end-of-central-directory in ${zipPath}`);

    const entryCount = tail.readUInt16LE(eocd + 10);
    const cenSize = tail.readUInt32LE(eocd + 12);
    const cenOffset = tail.readUInt32LE(eocd + 16);
    if (entryCount === 0xffff || cenOffset === 0xffffffff) {
      throw new Error(
        `${zipPath} uses ZIP64. Unzip it by hand and pass the .csv path instead.`
      );
    }

    const cen = Buffer.alloc(cenSize);
    await fh.read(cen, 0, cenSize, cenOffset);

    let p = 0;
    for (let i = 0; i < entryCount && p + 46 <= cen.length; i++) {
      if (cen.readUInt32LE(p) !== SIG_CEN) break;
      const method = cen.readUInt16LE(p + 10);
      const compressedSize = cen.readUInt32LE(p + 20);
      const uncompressedSize = cen.readUInt32LE(p + 24);
      const nameLen = cen.readUInt16LE(p + 28);
      const extraLen = cen.readUInt16LE(p + 30);
      const commentLen = cen.readUInt16LE(p + 32);
      const localOffset = cen.readUInt32LE(p + 42);
      const name = cen.toString('utf8', p + 46, p + 46 + nameLen);

      if (match.test(name)) {
        // Local header: 30 fixed bytes, then name + extra, then the data.
        const lh = Buffer.alloc(30);
        await fh.read(lh, 0, 30, localOffset);
        const lhNameLen = lh.readUInt16LE(26);
        const lhExtraLen = lh.readUInt16LE(28);
        return {
          name,
          method,
          compressedSize,
          uncompressedSize,
          dataStart: localOffset + 30 + lhNameLen + lhExtraLen,
        };
      }
      p += 46 + nameLen + extraLen + commentLen;
    }
    throw new Error(`No CSV entry found inside ${zipPath}`);
  } finally {
    await fh.close();
  }
}

/** Readable stream of decompressed bytes for one zip entry. */
export async function zipEntryStream(zipPath, match) {
  const e = await findZipEntry(zipPath, match);
  const raw = createReadStream(zipPath, {
    start: e.dataStart,
    end: e.dataStart + e.compressedSize - 1,
    highWaterMark: 1 << 20,
  });
  if (e.method === 0) return { entry: e, stream: raw };          // stored
  if (e.method === 8) return { entry: e, stream: raw.pipe(createInflateRaw()) }; // deflate
  throw new Error(`Unsupported zip compression method ${e.method} in ${e.name}`);
}

/**
 * Streaming RFC-4180-ish CSV reader. Yields arrays of strings.
 * Handles double-quoted fields, "" escapes, embedded commas and newlines,
 * CRLF or LF, and a UTF-8 BOM.
 */
export async function* csvRows(stream) {
  let field = '';
  let row = [];
  let inQuotes = false;
  let quoteJustClosed = false;
  let first = true;

  stream.setEncoding('utf8');

  for await (let chunk of stream) {
    if (first) { chunk = chunk.replace(/^﻿/, ''); first = false; }

    for (let i = 0; i < chunk.length; i++) {
      const ch = chunk[i];

      if (inQuotes) {
        if (ch === '"') { inQuotes = false; quoteJustClosed = true; }
        else field += ch;
        continue;
      }

      if (ch === '"') {
        // A quote right after a closing quote is a literal quote.
        if (quoteJustClosed) { field += '"'; inQuotes = true; quoteJustClosed = false; }
        else { inQuotes = true; }
        continue;
      }
      quoteJustClosed = false;

      if (ch === ',') { row.push(field); field = ''; continue; }
      if (ch === '\n') { row.push(field); field = ''; yield row; row = []; continue; }
      if (ch === '\r') continue;
      field += ch;
    }
  }

  if (field.length || row.length) { row.push(field); yield row; }
}

/**
 * Resolve the column indexes we need from a real header row.
 *
 * DOL renames and retires fields between form years, so every column except
 * the join key is looked up by a list of candidate names (exact, then loose)
 * and reported back. Missing optional columns degrade to null rather than
 * silently producing empty output.
 *
 * spec: { logicalName: [candidate, candidate, /regex/] }
 */
export function resolveColumns(header, spec) {
  const norm = header.map((h) => h.trim().toUpperCase());
  const out = {};
  const report = [];

  for (const [logical, candidates] of Object.entries(spec)) {
    let idx = -1;
    let matched = null;
    for (const c of candidates) {
      if (c instanceof RegExp) {
        idx = norm.findIndex((h) => c.test(h));
      } else {
        idx = norm.indexOf(String(c).toUpperCase());
      }
      if (idx >= 0) { matched = header[idx]; break; }
    }
    out[logical] = idx >= 0 ? idx : null;
    report.push({ logical, column: matched, index: idx >= 0 ? idx : null });
  }
  return { cols: out, report };
}

export function printColumnReport(label, report, header) {
  const missing = report.filter((r) => r.index === null);
  console.log(`\n  ${label}: matched ${report.length - missing.length}/${report.length} columns`);
  for (const r of report) {
    if (r.index === null) console.log(`    MISSING  ${r.logical}`);
  }
  if (missing.length) {
    console.log(`    header seen (${header.length} cols): ${header.slice(0, 40).join(', ')}${header.length > 40 ? ' …' : ''}`);
  }
}
