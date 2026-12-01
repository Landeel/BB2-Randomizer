"use strict";
/* Write side of the ROM tools: rebuild NARCs and Gen 5 text files, and patch files into the ROM.
   The patched ROM is a Blob stitched from slices of the original file, so a 512 MB ROM is never
   copied into memory. */
(function () {
  const { u16, u32, w16, w32 } = BB2;

  /** Rebuild a NARC with new file contents, keeping the original name table. */
  function buildNarc(orig, files) {
    let pos = u16(orig, 0x0c), btnf = null;
    for (let s = 0; s < 3; s++) {
      const magic = BB2.ascii(orig, pos, 4), size = u32(orig, pos + 4);
      if (magic === "BTNF") btnf = orig.slice(pos, pos + size);
      pos += size;
    }
    const n = files.length, starts = [];
    let dataLen = 0;
    for (const f of files) { starts.push(dataLen); dataLen += (f.length + 3) & ~3; }
    const btafSize = 12 + 8 * n, gmifSize = 8 + dataLen, total = 0x10 + btafSize + btnf.length + gmifSize;
    const out = new Uint8Array(total).fill(0xff);
    out.set([0x4e, 0x41, 0x52, 0x43, 0xfe, 0xff, 0x00, 0x01]);
    w32(out, 8, total); w16(out, 0x0c, 0x10); w16(out, 0x0e, 3);
    let p = 0x10;
    out.set([0x42, 0x54, 0x41, 0x46], p); w32(out, p + 4, btafSize); w16(out, p + 8, n); w16(out, p + 10, 0);
    files.forEach((f, i) => { w32(out, p + 12 + i * 8, starts[i]); w32(out, p + 16 + i * 8, starts[i] + f.length); });
    p += btafSize;
    out.set(btnf, p); p += btnf.length;
    out.set([0x47, 0x4d, 0x49, 0x46], p); w32(out, p + 4, gmifSize); p += 8;
    files.forEach((f, i) => out.set(f, p + starts[i]));
    return out;
  }

  /** Lines of a Gen 5 text file as raw (decrypted) UTF-16 code arrays, control codes and terminator kept. */
  function readTextRaw(data) {
    if (u16(data, 0) !== 1) throw new Error("text file with more than one section");
    const numLines = u16(data, 2), secOff = u32(data, 12), lines = [];
    for (let i = 0; i < numLines; i++) {
      const rel = u32(data, secOff + 4 + i * 8), count = u16(data, secOff + 8 + i * 8), start = secOff + rel;
      const dec = new Array(count);
      if (count) {
        let key = u16(data, start + (count - 1) * 2) ^ 0xffff;
        for (let j = count - 1; j >= 0; j--) { dec[j] = u16(data, start + j * 2) ^ key; key = ((key >> 3) | (key << 13)) & 0xffff; }
      }
      lines.push(dec);
    }
    return lines;
  }

  /** Encrypt and pack raw lines back into a Gen 5 text file (one section). */
  function buildText(orig, lines) {
    const n = lines.length, tableLen = 8 * n;
    let charsLen = 0;
    for (const l of lines) charsLen += l.length * 2;
    const secSize = (4 + tableLen + charsLen + 3) & ~3, secOff = 0x10, out = new Uint8Array(secOff + secSize);
    w16(out, 0, 1); w16(out, 2, n); w32(out, 4, secSize); w32(out, 8, u32(orig, 8)); w32(out, 12, secOff);
    w32(out, secOff, secSize);
    let p = 4 + tableLen;
    lines.forEach((l, i) => {
      w32(out, secOff + 4 + i * 8, p); w16(out, secOff + 8 + i * 8, l.length); w16(out, secOff + 10 + i * 8, 0);
      // Same scheme the game decodes: each line's key is chosen freely; the last code (0xFFFF) carries it.
      let key = (0x7c89 + i * 0x2983) & 0xffff;
      for (let j = 0; j < l.length; j++) { w16(out, secOff + p + j * 2, l[j] ^ key); key = ((key << 3) | (key >> 13)) & 0xffff; }
      p += l.length * 2;
    });
    return out;
  }

  /** Turn plain text into raw codes (no terminator). */
  const encodeChars = (s) => Array.from(s, (ch) => ch.charCodeAt(0));

  // NDS header CRC: CRC-16/MODBUS over bytes 0..0x15D.
  function crc16Modbus(data) {
    let c = 0xffff;
    for (let i = 0; i < data.length; i++) {
      c ^= data[i];
      for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xa001 : c >>> 1;
    }
    return c;
  }

  class RomPatcher {
    constructor(rom) { this.rom = rom; this.files = new Map(); this.overlays = new Map(); }
    /** Replace the file at a path (or file id) with new bytes. */
    setFile(pathOrId, bytes) {
      const fid = typeof pathOrId === "number" ? pathOrId : this.rom.paths[pathOrId];
      if (fid === undefined) throw new Error("The ROM has no " + pathOrId + ".");
      this.files.set(fid, bytes);
    }
    /** Replace ARM9 overlay n with new (uncompressed) code. */
    setOverlay(n, bytes) { this.overlays.set(n, bytes); }

    async build() {
      const rom = this.rom, hdr = (await rom.read(0, 0x200)).slice();
      const fatOff = u32(hdr, 0x48), fatSize = u32(hdr, 0x4c), y9Off = u32(hdr, 0x50), y9Size = u32(hdr, 0x54);
      const fat = (await rom.read(fatOff, fatSize)).slice(), y9 = (await rom.read(y9Off, y9Size)).slice();
      for (const [n, bytes] of this.overlays) {
        const e = n * 32, fid = u32(y9, e + 0x18);
        w32(y9, e + 0x1c, u32(y9, e + 0x1c) & 0xfe000000);  // stored uncompressed now
        this.files.set(fid, bytes);
      }
      // Everything that starts somewhere in the ROM, to know how much room a file has where it is.
      const starts = [];
      for (let i = 0; i < fatSize / 8; i++) starts.push(u32(fat, i * 8));
      for (const o of [0x20, 0x30, 0x40, 0x48, 0x50, 0x58, 0x68, 0x80]) starts.push(u32(hdr, o));
      const twl = hdr[0x12] & 2;
      if (twl) { const h2 = await rom.read(0x1c0, 0x60); starts.push(u32(h2, 0), u32(h2, 0x10), u16(hdr, 0x90) * 0x80000); }
      starts.sort((a, b) => a - b);
      const nextStart = (s) => { for (const v of starts) if (v > s) return v; return Infinity; };
      let end = u32(hdr, 0x80);
      const ext = await rom.read(0x210, 4);
      if (twl) end = Math.max(end, u32(ext, 0));
      for (let i = 0; i < fatSize / 8; i++) end = Math.max(end, u32(fat, i * 8 + 4));
      let append = (end + 0x1ff) & ~0x1ff;
      const pieces = [];
      for (const [fid, bytes] of this.files) {
        const s = u32(fat, fid * 8);
        let at = s;
        if (bytes.length > nextStart(s) - s) { at = append; append = (append + bytes.length + 0x1ff) & ~0x1ff; }
        w32(fat, fid * 8, at); w32(fat, fid * 8 + 4, at + bytes.length);
        pieces.push({ off: at, bytes });
      }
      const newEnd = append;
      if (twl && newEnd > u32(ext, 0)) { const e2 = new Uint8Array(4); w32(e2, 0, newEnd); pieces.push({ off: 0x210, bytes: e2 }); }
      while ((0x20000 << hdr[0x14]) < Math.max(newEnd, rom.blob.size)) hdr[0x14]++;
      w16(hdr, 0x15e, crc16Modbus(hdr.subarray(0, 0x15e)));
      pieces.push({ off: 0, bytes: hdr }, { off: fatOff, bytes: fat }, { off: y9Off, bytes: y9 });
      pieces.sort((a, b) => a.off - b.off);
      const parts = [];
      let cur = 0;
      for (const { off, bytes } of pieces) {
        if (off < cur) throw new Error("overlapping ROM writes at 0x" + off.toString(16));
        if (off > cur) parts.push(off <= rom.blob.size ? rom.blob.slice(cur, off) : padTo(rom.blob, cur, off));
        parts.push(bytes);
        cur = off + bytes.length;
      }
      if (cur < rom.blob.size) parts.push(rom.blob.slice(cur));
      return new Blob(parts, { type: "application/octet-stream" });
    }
  }

  function padTo(blob, from, to) {
    const parts = [];
    if (from < blob.size) { parts.push(blob.slice(from)); from = blob.size; }
    parts.push(new Uint8Array(to - from).fill(0xff));
    return new Blob(parts);
  }

  /** Read one file out of a NARC inside the ROM without loading the whole NARC. */
  async function narcMember(rom, path, index) {
    const [s] = rom.fat[rom.paths[path]];
    const head = await rom.read(s, 0x10);
    let pos = u16(head, 0x0c);
    const btaf = await rom.read(s + pos, 12), count = u16(btaf, 8), btafSize = u32(btaf, 4);
    if (index >= count) throw new Error(path + " has no file " + index);
    const ent = await rom.read(s + pos + 12 + index * 8, 8);
    pos += btafSize;
    const btnfSize = u32(await rom.read(s + pos + 4, 4), 0);
    pos += btnfSize;
    const gmif = s + pos + 8;
    return rom.read(gmif + u32(ent, 0), u32(ent, 4) - u32(ent, 0));
  }

  Object.assign(BB2, { buildNarc, readTextRaw, buildText, encodeChars, crc16Modbus, RomPatcher, narcMember });
})();
