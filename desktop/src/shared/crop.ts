/** The scanner shrinks every picture so its long side is at most this before detecting; face boxes are in those pixels. */
export const FACE_DETECT_MAX_SIDE = 1024
/** How much around the face box is shown. */
const MARGIN = 1.8

export interface FaceBox {
  boxX: number
  boxY: number
  boxWidth: number
  boxHeight: number
}

/**
 * Where to put a picture inside a square frame so only the face (and some margin) shows.
 * All three are percentages of the frame's side; the picture keeps its own proportions.
 */
export function faceCrop(naturalWidth: number, naturalHeight: number, box: FaceBox): { width: number; left: number; top: number } {
  const scale = Math.min(1, FACE_DETECT_MAX_SIDE / Math.max(naturalWidth, naturalHeight))
  const width = naturalWidth * scale
  const height = naturalHeight * scale
  // A square around the face, never larger than the picture nor hanging off its edges.
  const side = Math.min(Math.max(box.boxWidth, box.boxHeight) * MARGIN, width, height)
  const clamp = (v: number, max: number): number => Math.min(Math.max(v, 0), max)
  const x = clamp(box.boxX + box.boxWidth / 2 - side / 2, width - side)
  const y = clamp(box.boxY + box.boxHeight / 2 - side / 2, height - side)
  return { width: (width / side) * 100, left: (-x / side) * 100, top: (-y / side) * 100 }
}
