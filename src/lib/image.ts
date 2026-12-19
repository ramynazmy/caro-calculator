/**
 * Getting a photo or PDF of a bill ready to send to a vision model.
 *
 * A modern phone camera produces a 12 MP, 4 MB JPEG. Sending that raw is slow
 * on mobile data and buys no accuracy — once the print is legible, more pixels
 * add nothing. So photos are downscaled and re-compressed on the device first.
 *
 * Re-encoding through a canvas also normalises the format, which quietly
 * solves the iPhone HEIC problem: whatever goes in, JPEG comes out. It also
 * drops the photo's metadata, including where it was taken.
 *
 * A PDF is sent as it is. It is text or an already-compressed scan, so there
 * is nothing to gain by touching it.
 */

export interface PreparedFile {
  /** Base64 with no data: prefix, which is what the model API wants. */
  base64: string
  mimeType: string
}

export type PrepareErrorCode =
  /** Not a picture or PDF this browser can open. */
  | 'image'
  | 'too-many'
  | 'too-big'

export class PrepareError extends Error {
  readonly code: PrepareErrorCode

  constructor(code: PrepareErrorCode) {
    super(code)
    this.name = 'PrepareError'
    this.code = code
  }
}

/** Pages of one bill, not a month of them. */
export const MAX_FILES = 5

/**
 * Receipts are long and narrow, so the long edge has to stay generous or the
 * print across the short one becomes unreadable.
 */
const MAX_EDGE = 2400
const JPEG_QUALITY = 0.82

/**
 * Google refuses a request over 20 MB. Base64 characters are what gets sent,
 * and the prompt needs a little room too.
 */
const MAX_TOTAL_BASE64 = 18_000_000

async function loadBitmap(file: File): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof createImageBitmap === 'function') {
    try {
      // `imageOrientation: 'from-image'` applies the EXIF rotation, without
      // which photos taken in portrait arrive on their side.
      return await createImageBitmap(file, { imageOrientation: 'from-image' })
    } catch {
      // Some browsers cannot decode HEIC this way; fall through.
    }
  }

  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve(img)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new PrepareError('image'))
    }
    img.src = url
  })
}

function afterComma(dataUrl: string): string {
  return dataUrl.slice(dataUrl.indexOf(',') + 1)
}

async function preparePhoto(file: File): Promise<PreparedFile> {
  const source = await loadBitmap(file)
  if (!source.width || !source.height) throw new PrepareError('image')

  const scale = Math.min(1, MAX_EDGE / Math.max(source.width, source.height))
  const width = Math.max(1, Math.round(source.width * scale))
  const height = Math.max(1, Math.round(source.height * scale))

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new PrepareError('image')
  // White underneath: a transparent PNG would otherwise flatten to black and
  // make the text unreadable.
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, width, height)
  ctx.drawImage(source, 0, 0, width, height)
  if ('close' in source) source.close()

  return { base64: afterComma(canvas.toDataURL('image/jpeg', JPEG_QUALITY)), mimeType: 'image/jpeg' }
}

function preparePdf(file: File): Promise<PreparedFile> {
  // Checked before reading: base64 is a third larger than the file.
  if ((file.size * 4) / 3 > MAX_TOTAL_BASE64) throw new PrepareError('too-big')
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () =>
      resolve({ base64: afterComma(String(reader.result)), mimeType: 'application/pdf' })
    reader.onerror = () => reject(new PrepareError('image'))
    reader.readAsDataURL(file)
  })
}

function isPdf(file: File): boolean {
  return file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')
}

export async function prepareBillFiles(files: File[]): Promise<PreparedFile[]> {
  if (files.length > MAX_FILES) throw new PrepareError('too-many')

  // One at a time: five full-size photos decoded at once can exhaust the
  // memory a phone browser is allowed, and the tab reloads.
  const prepared: PreparedFile[] = []
  for (const file of files) {
    prepared.push(isPdf(file) ? await preparePdf(file) : await preparePhoto(file))
  }

  const total = prepared.reduce((sum, p) => sum + p.base64.length, 0)
  if (total > MAX_TOTAL_BASE64) throw new PrepareError('too-big')
  return prepared
}
