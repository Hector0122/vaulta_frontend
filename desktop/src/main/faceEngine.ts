// Face engine (InsightFace buffalo_l): SCRFD det_10g finds faces and 5 landmarks, ArcFace
// w600k_r50 turns each aligned face into 512 numbers. Runs in the main process on the CPU.
// Pre/post-processing follows insightface/python-package (scrfd.py, face_align.py).
import type { InferenceSession } from 'onnxruntime-node'
import type { DetectedFace } from '../shared/scan'

const DET_SIZE = 640
const DET_THRESHOLD = 0.5
const NMS_THRESHOLD = 0.4
const STRIDES = [8, 16, 32]
const ANCHORS_PER_CELL = 2
const ALIGN_SIZE = 112
/** Where ArcFace expects eyes, nose and mouth corners in its 112×112 input. */
const ARCFACE_DST: [number, number][] = [
  [38.2946, 51.6963],
  [73.5318, 51.5014],
  [56.0252, 71.7366],
  [41.5493, 92.3655],
  [70.7299, 92.2041]
]

/** An RGBA picture (canvas ImageData layout). */
export interface Rgba {
  data: Uint8Array | Uint8ClampedArray
  width: number
  height: number
}

/** Maps output pixel (u, v) to source point (a*u + b*v + c, d*u + e*v + f). */
type Affine = [number, number, number, number, number, number]

/**
 * Bilinear resample into a planar RGB float tensor (NCHW), normalized as (v - mean) / std.
 * Outside the source: the nearest edge pixel when `clamp` (like cv2.resize), else 0 (like cv2.warpAffine).
 */
export function sampleToTensor(src: Rgba, m: Affine, outW: number, outH: number, mean: number, std: number, clamp = false): Float32Array {
  const out = new Float32Array(3 * outW * outH)
  const plane = outW * outH
  const { data, width: w, height: h } = src
  const px = (x: number, y: number, c: number) => {
    if (clamp) {
      x = Math.min(w - 1, Math.max(0, x))
      y = Math.min(h - 1, Math.max(0, y))
    } else if (x < 0 || y < 0 || x >= w || y >= h) return 0
    return data[(y * w + x) * 4 + c]
  }
  for (let v = 0; v < outH; v++) {
    for (let u = 0; u < outW; u++) {
      const sx = m[0] * u + m[1] * v + m[2]
      const sy = m[3] * u + m[4] * v + m[5]
      const x0 = Math.floor(sx)
      const y0 = Math.floor(sy)
      const fx = sx - x0
      const fy = sy - y0
      for (let c = 0; c < 3; c++) {
        const val =
          px(x0, y0, c) * (1 - fx) * (1 - fy) +
          px(x0 + 1, y0, c) * fx * (1 - fy) +
          px(x0, y0 + 1, c) * (1 - fx) * fy +
          px(x0 + 1, y0 + 1, c) * fx * fy
        out[c * plane + v * outW + u] = (val - mean) / std
      }
    }
  }
  return out
}

/**
 * Least-squares similarity (scale, rotation, shift) taking `from` onto `to`, returned inverted
 * (output pixel → source point), the form sampleToTensor wants.
 */
export function similarityInverse(from: [number, number][], to: [number, number][]): Affine {
  const n = from.length
  const mean = (pts: [number, number][], i: 0 | 1) => pts.reduce((s, p) => s + p[i], 0) / n
  const fx = mean(from, 0), fy = mean(from, 1), tx = mean(to, 0), ty = mean(to, 1)
  let num1 = 0, num2 = 0, den = 0
  for (let i = 0; i < n; i++) {
    const ax = from[i][0] - fx, ay = from[i][1] - fy, bx = to[i][0] - tx, by = to[i][1] - ty
    num1 += ax * bx + ay * by
    num2 += ax * by - ay * bx
    den += ax * ax + ay * ay
  }
  // Forward: to = [a -b; b a] · from + t
  const a = num1 / den, b = num2 / den
  const t0 = tx - (a * fx - b * fy), t1 = ty - (b * fx + a * fy)
  // Inverse of [a -b; b a] is [a b; -b a] / (a² + b²)
  const s = a * a + b * b
  return [a / s, b / s, -(a * t0 + b * t1) / s, -b / s, a / s, (b * t0 - a * t1) / s]
}

export interface RawFace {
  score: number
  box: [number, number, number, number]
  kps: [number, number][]
}

/** Greedy non-maximum suppression (IoU on boxes), highest score first. */
export function nms(faces: RawFace[], threshold = NMS_THRESHOLD): RawFace[] {
  const sorted = [...faces].sort((a, b) => b.score - a.score)
  const area = (f: RawFace) => (f.box[2] - f.box[0] + 1) * (f.box[3] - f.box[1] + 1)
  const keep: RawFace[] = []
  for (const f of sorted) {
    const overlaps = keep.some((k) => {
      const w = Math.min(k.box[2], f.box[2]) - Math.max(k.box[0], f.box[0]) + 1
      const h = Math.min(k.box[3], f.box[3]) - Math.max(k.box[1], f.box[1]) + 1
      if (w <= 0 || h <= 0) return false
      const inter = w * h
      return inter / (area(k) + area(f) - inter) > threshold
    })
    if (!overlaps) keep.push(f)
  }
  return keep
}

/**
 * Turns SCRFD outputs for one stride into faces in detector-input pixels.
 * Anchors walk the grid row by row, ANCHORS_PER_CELL per cell; distances are in stride units.
 */
export function decodeStride(stride: number, scores: Float32Array, boxes: Float32Array, kps: Float32Array, threshold = DET_THRESHOLD): RawFace[] {
  const cols = Math.ceil(DET_SIZE / stride)
  const out: RawFace[] = []
  for (let i = 0; i < scores.length; i++) {
    if (scores[i] < threshold) continue
    const cell = Math.floor(i / ANCHORS_PER_CELL)
    const cx = (cell % cols) * stride
    const cy = Math.floor(cell / cols) * stride
    const d = (k: number) => boxes[i * 4 + k] * stride
    out.push({
      score: scores[i],
      box: [cx - d(0), cy - d(1), cx + d(2), cy + d(3)],
      kps: Array.from({ length: 5 }, (_, k) => [cx + kps[i * 10 + 2 * k] * stride, cy + kps[i * 10 + 2 * k + 1] * stride] as [number, number])
    })
  }
  return out
}

export class FaceEngine {
  private ort: typeof import('onnxruntime-node')
  private det: InferenceSession
  private rec: InferenceSession

  private constructor(ort: typeof import('onnxruntime-node'), det: InferenceSession, rec: InferenceSession) {
    this.ort = ort
    this.det = det
    this.rec = rec
  }

  static async load(detPath: string, recPath: string): Promise<FaceEngine> {
    const ort = await import('onnxruntime-node')
    const [det, rec] = await Promise.all([ort.InferenceSession.create(detPath), ort.InferenceSession.create(recPath)])
    return new FaceEngine(ort, det, rec)
  }

  /** Faces in `img` with boxes in img pixels; `img` is the ≤1024 px picture the server stores boxes against. */
  async detect(img: Rgba): Promise<DetectedFace[]> {
    const raw = await this.findFaces(img)
    const faces: DetectedFace[] = []
    for (const f of raw) {
      const input = sampleToTensor(img, similarityInverse(f.kps, ARCFACE_DST), ALIGN_SIZE, ALIGN_SIZE, 127.5, 127.5)
      const name = this.rec.inputNames[0]
      const res = await this.rec.run({ [name]: new this.ort.Tensor('float32', input, [1, 3, ALIGN_SIZE, ALIGN_SIZE]) })
      const e = res[this.rec.outputNames[0]].data as Float32Array
      const norm = Math.hypot(...e)
      faces.push({
        encoding: Array.from(e, (v) => v / norm),
        boxX: f.box[0],
        boxY: f.box[1],
        boxWidth: f.box[2] - f.box[0],
        boxHeight: f.box[3] - f.box[1]
      })
    }
    return faces
  }

  private async findFaces(img: Rgba): Promise<RawFace[]> {
    // Fit inside 640×640 at the top-left keeping proportions; the rest stays black.
    const scale = Math.min(DET_SIZE / img.width, DET_SIZE / img.height)
    const inv = 1 / scale
    // Pixel-center mapping (like cv2.resize): src = (dst + 0.5) / scale - 0.5, and 0 outside the fitted area.
    const fitW = Math.round(img.width * scale), fitH = Math.round(img.height * scale)
    const fitted = sampleToTensor(img, [inv, 0, 0.5 * inv - 0.5, 0, inv, 0.5 * inv - 0.5], fitW, fitH, 0, 1, true)
    const input = new Float32Array(3 * DET_SIZE * DET_SIZE)
    for (let c = 0; c < 3; c++)
      for (let y = 0; y < DET_SIZE; y++)
        for (let x = 0; x < DET_SIZE; x++)
          input[c * DET_SIZE * DET_SIZE + y * DET_SIZE + x] = ((x < fitW && y < fitH ? fitted[c * fitW * fitH + y * fitW + x] : 0) - 127.5) / 128
    const res = await this.det.run({ [this.det.inputNames[0]]: new this.ort.Tensor('float32', input, [1, 3, DET_SIZE, DET_SIZE]) })

    // Outputs are 3 scores, 3 boxes, 3 landmark sets; pick each by shape (anchors × 1|4|10), never by order
    // or plain length: stride 8 scores and stride 16 boxes both hold 12800 numbers.
    const outs = this.det.outputNames.map((n) => res[n])
    const raw = STRIDES.flatMap((stride) => {
      const anchors = (DET_SIZE / stride) ** 2 * ANCHORS_PER_CELL
      const of = (cols: number) => {
        const t = outs.find((o) => o.dims[o.dims.length - 1] === cols && o.dims[o.dims.length - 2] === anchors)
        if (!t) throw new Error(`El detector de caras no dio la salida esperada (${stride}×${cols})`)
        return t.data as Float32Array
      }
      return decodeStride(stride, of(1), of(4), of(10))
    })
    return nms(raw).map((f) => ({
      score: f.score,
      box: f.box.map((v) => v / scale) as RawFace['box'],
      kps: f.kps.map(([x, y]) => [x / scale, y / scale] as [number, number])
    }))
  }
}
