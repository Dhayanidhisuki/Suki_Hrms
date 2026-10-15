/**
 * The company logo must fit the logo box of the uploaded document templates
 * (Admin > Document Templates): same shape (width : height) within a small
 * tolerance, and big enough to print sharply. The box comes from the logo
 * field of the company's active templates — so a new template design with a
 * different logo box changes the rule automatically.
 *
 * Client-safe (rules, messages, image size); reading the templates is in
 * logo-slot.ts (server).
 */

export type LogoSlot = { width: number; height: number };
export type LogoSpec = {
  /** Shape of the template's logo box (width / height). */
  ratio: number;
  /** Size to export the logo at, in pixels. */
  recommended: { width: number; height: number };
  /** Smallest accepted size, in pixels. */
  minimum: { width: number; height: number };
};

/** How far the logo's shape may be from the box's shape (12 %). */
export const LOGO_RATIO_TOLERANCE = 0.12;
const PRINT_SCALE = 6.5; // pixels per template point for a sharp print (~470 dpi)
const MIN_SCALE = 2.2; // pixels per point below which the logo prints soft

export function logoSpecFor(slot: LogoSlot): LogoSpec {
  const ratio = slot.width / slot.height;
  const round = (n: number) => Math.round(n / 10) * 10;
  return {
    ratio,
    recommended: { width: round(slot.width * PRINT_SCALE), height: round(slot.height * PRINT_SCALE) },
    minimum: { width: round(slot.width * MIN_SCALE), height: round(slot.height * MIN_SCALE) },
  };
}

/** "3 : 1" style label for a ratio. */
export const ratioLabel = (ratio: number) => (ratio >= 1 ? `${(Math.round(ratio * 10) / 10).toString()} : 1` : `1 : ${(Math.round((1 / ratio) * 10) / 10).toString()}`);

/** Why an image of this size can't be the logo, or null when it fits. */
export function logoProblem(size: { width: number; height: number }, spec: LogoSpec): string | null {
  const ratio = size.width / size.height;
  if (Math.abs(ratio - spec.ratio) / spec.ratio > LOGO_RATIO_TOLERANCE) {
    return `The logo is ${size.width} × ${size.height} px (shape ${ratioLabel(ratio)}), but the templates' logo box is ${ratioLabel(spec.ratio)}. Crop or export it at ${spec.recommended.width} × ${spec.recommended.height} px.`;
  }
  if (size.width < spec.minimum.width || size.height < spec.minimum.height) {
    return `The logo is too small (${size.width} × ${size.height} px) and would print blurred. Use at least ${spec.minimum.width} × ${spec.minimum.height} px — ${spec.recommended.width} × ${spec.recommended.height} px is best.`;
  }
  return null;
}

/** Pixel size of a PNG or JPEG from its header, or null. */
export function imagePixelSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length > 24 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return { width: dv.getUint32(16), height: dv.getUint32(20) };
  }
  if (bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) return null;
      const marker = bytes[i + 1];
      const len = (bytes[i + 2] << 8) | bytes[i + 3];
      // SOF0–SOF15 (except DHT C4, JPG C8, DAC CC) carry the frame size.
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { height: (bytes[i + 5] << 8) | bytes[i + 6], width: (bytes[i + 7] << 8) | bytes[i + 8] };
      }
      i += 2 + len;
    }
  }
  return null;
}
