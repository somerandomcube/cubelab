// An MP4 file from H.264 pictures made by the browser's VideoEncoder (WebCodecs): one video track, no
// sound, everything about the pictures at the front so a phone can start playing before it has it all.

const u16 = (n) => [(n >>> 8) & 255, n & 255];
const u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const ascii = (s) => [...s].map((c) => c.charCodeAt(0));
const MATRIX = [0x00010000, 0, 0, 0, 0x00010000, 0, 0, 0, 0x40000000].flatMap(u32);

function cat(parts) {
  let n = 0; for (const p of parts) n += p.length;
  const out = new Uint8Array(n); let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
const box = (type, ...parts) => { const body = cat(parts.map((p) => (p instanceof Uint8Array ? p : Uint8Array.from(p)))); return cat([Uint8Array.from([...u32(body.length + 8), ...ascii(type)]), body]); };
const full = (type, version, flags, ...parts) => box(type, [version, (flags >>> 16) & 255, (flags >>> 8) & 255, flags & 255], ...parts);

/**
 * @param chunks  [{ data: Uint8Array, ts: µs, key: boolean }] in the order the encoder gave them
 * @param description  the avcC record (decoderConfig.description)
 * @param end  µs: when the last picture stops showing
 * @returns Blob (video/mp4)
 */
export function muxMp4({ width, height, chunks, description, end }) {
  if (!chunks.length) throw new Error('No pictures to put in the video');
  const T = 90000, at = (us) => Math.round((us * T) / 1e6);
  const pts = chunks.map((c) => at(c.ts)), dts = [...pts].sort((a, b) => a - b), stop = Math.max(at(end), dts[dts.length - 1] + 1);
  // how long each picture lasts, in runs of equal length
  const stts = []; for (let i = 0; i < dts.length; i++) { const d = (i + 1 < dts.length ? dts[i + 1] : stop) - dts[i], last = stts[stts.length - 1]; if (last && last[1] === d) last[0]++; else stts.push([1, d]); }
  const shift = pts.map((p, i) => p - dts[i]), reordered = shift.some((x) => x !== 0);
  const keys = chunks.map((c, i) => (c.key ? i + 1 : 0)).filter(Boolean);
  const total = chunks.reduce((a, c) => a + c.data.length, 0), ms = Math.round((stop * 1000) / T);
  if (total > 0xfff00000) throw new Error('The video is too big');
  const avc1 = box('avc1', [0, 0, 0, 0, 0, 0], u16(1), u16(0), u16(0), new Array(12).fill(0), u16(width), u16(height), u32(0x00480000), u32(0x00480000), u32(0), u16(1),
    [7, ...ascii('CubeLab'), ...new Array(24).fill(0)], u16(0x18), u16(0xffff), box('avcC', description));
  const moov = (offset) => box('moov',
    full('mvhd', 0, 0, u32(0), u32(0), u32(1000), u32(ms), u32(0x00010000), u16(0x0100), u16(0), new Array(8).fill(0), MATRIX, new Array(24).fill(0), u32(2)),
    box('trak',
      full('tkhd', 0, 3, u32(0), u32(0), u32(1), u32(0), u32(ms), new Array(8).fill(0), u16(0), u16(0), u16(0), u16(0), MATRIX, u32(width * 65536), u32(height * 65536)),
      box('mdia',
        full('mdhd', 0, 0, u32(0), u32(0), u32(T), u32(stop), u16(0x55c4), u16(0)),
        full('hdlr', 0, 0, u32(0), ascii('vide'), new Array(12).fill(0), ascii('VideoHandler'), [0]),
        box('minf',
          full('vmhd', 0, 1, u16(0), u16(0), u16(0), u16(0)),
          box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1))),
          box('stbl',
            full('stsd', 0, 0, u32(1), avc1),
            full('stts', 0, 0, u32(stts.length), stts.flatMap(([n, d]) => [...u32(n), ...u32(d)])),
            ...(reordered ? [full('ctts', 1, 0, u32(shift.length), shift.flatMap((x) => [...u32(1), ...u32(x >>> 0)]))] : []),
            full('stss', 0, 0, u32(keys.length), keys.flatMap(u32)),
            full('stsc', 0, 0, u32(1), u32(1), u32(chunks.length), u32(1)),
            full('stsz', 0, 0, u32(0), u32(chunks.length), chunks.flatMap((c) => u32(c.data.length))),
            full('stco', 0, 0, u32(1), u32(offset)))))));
  const ftyp = box('ftyp', ascii('isom'), u32(512), ascii('isomiso2avc1mp41'));
  const head = moov(0).length, mdat = Uint8Array.from([...u32(total + 8), ...ascii('mdat')]);
  return new Blob([ftyp, moov(ftyp.length + head + 8), mdat, ...chunks.map((c) => c.data)], { type: 'video/mp4' });
}
