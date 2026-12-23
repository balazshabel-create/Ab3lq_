/**
 * Minimal exact PNG reader (8-bit RGB, non-interlaced). Going through a canvas is not safe for
 * numeric data: colour management or fingerprint protection can alter the pixel values.
 */
export async function decodePng(buf: ArrayBuffer): Promise<{ w: number; h: number; data: Uint8Array }> {
  const v = new DataView(buf), u8 = new Uint8Array(buf);
  let p = 8, w = 0, h = 0;
  const idat: Uint8Array<ArrayBuffer>[] = [];
  while (p < buf.byteLength) {
    const len = v.getUint32(p), type = String.fromCharCode(u8[p + 4], u8[p + 5], u8[p + 6], u8[p + 7]);
    if (type === 'IHDR') {
      w = v.getUint32(p + 8);
      h = v.getUint32(p + 12);
      if (u8[p + 16] !== 8 || u8[p + 17] !== 2 || u8[p + 20] !== 0) throw new Error('unsupported PNG layout');
    } else if (type === 'IDAT') idat.push(u8.slice(p + 8, p + 8 + len));
    else if (type === 'IEND') break;
    p += 12 + len;
  }
  const raw = new Uint8Array(await new Response(new Blob(idat).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
  const bpp = 3, stride = w * bpp, out = new Uint8Array(stride * h);
  for (let y = 0, r = 0; y < h; y++) {
    const f = raw[r++], o = y * stride, up = o - stride;
    for (let i = 0; i < stride; i++, r++) {
      const a = i >= bpp ? out[o + i - bpp] : 0, b = y ? out[up + i] : 0;
      let pr = 0;
      if (f === 1) pr = a;
      else if (f === 2) pr = b;
      else if (f === 3) pr = (a + b) >> 1;
      else if (f === 4) {
        const c = i >= bpp && y ? out[up + i - bpp] : 0, q = a + b - c;
        const pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c);
        pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      out[o + i] = raw[r] + pr;
    }
  }
  return { w, h, data: out };
}
