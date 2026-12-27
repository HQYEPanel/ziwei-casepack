/** Wenmo Tianji .mlk identification (no LZMA / DES dependency). */

export const WENMO_MLK_MAGIC = 0x1000005d;

export function isWenmoMlkBytes(data: Uint8Array): boolean {
  if (data.byteLength < 5) return false;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (view.getUint32(0, true) === WENMO_MLK_MAGIC) return true;
  return data[0] === 0x5d;
}
