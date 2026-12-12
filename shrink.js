/**
 * shrink-to-size
 * Compress an image to a byte budget in the browser.
 * No dependencies, no build step, no upload.
 * MIT (c) 2026 mdwnatrby-star
 */

export const DEFAULTS = {
  type: 'image/jpeg',
  minQuality: 0.2,
  maxQuality: 0.95,
  qualitySteps: 7,
  scaleSteps: 5,
  scaleFloor: 0.2,
};

export function bytesLabel(bytes) {
  if (!Number.isFinite(bytes)) return '?';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Find the highest quality whose encoded size fits maxBytes.
 *
 * @param {(quality: number) => Promise<{bytes: number}>} measure
 * @param {number} maxBytes
 * @returns {Promise<{best: object, attempts: number, fits: boolean}>}
 *   fits is false when even minQuality is over budget; best is then the
 *   smallest encode it produced, so the caller can decide what to do.
 */
export async function searchQuality(measure, maxBytes, options = {}) {
  const minQuality = options.minQuality ?? DEFAULTS.minQuality;
  const maxQuality = options.maxQuality ?? DEFAULTS.maxQuality;
  const steps = options.qualitySteps ?? DEFAULTS.qualitySteps;

  let attempts = 0;
  const run = async (quality) => {
    attempts += 1;
    const result = await measure(quality);
    return { ...result, quality };
  };

  const atMax = await run(maxQuality);
  if (atMax.bytes <= maxBytes) return { best: atMax, attempts, fits: true };

  const atMin = await run(minQuality);
  if (atMin.bytes > maxBytes) return { best: atMin, attempts, fits: false };

  let lo = minQuality;
  let hi = maxQuality;
  let best = atMin;

  for (let i = 0; i < steps; i += 1) {
    const mid = (lo + hi) / 2;
    const result = await run(mid);
    if (result.bytes <= maxBytes) {
      best = result;
      lo = mid;
    } else {
      hi = mid;
    }
  }

  return { best, attempts, fits: true };
}

/**
 * Fit an encoded image to a budget, scaling the pixels down when quality
 * alone cannot get there.
 *
 * @param {(scale: number, quality: number) => Promise<{bytes: number}>} encode
 * @returns {Promise<object>} the winning encode result plus scale, quality,
 *   attempts and withinBudget.
 */
export async function fitToBudget({ encode, maxBytes, options = {} }) {
  const o = { ...DEFAULTS, ...options };
  if (!(maxBytes > 0)) throw new Error('maxBytes must be a positive number');

  let scale = 1;
  let smallest = null;
  let attempts = 0;

  for (let round = 0; round <= o.scaleSteps; round += 1) {
    const measure = async (quality) => {
      const result = await encode(scale, quality);
      attempts += 1;
      if (!smallest || result.bytes < smallest.bytes) smallest = { ...result, scale, quality };
      return result;
    };

    const found = await searchQuality(measure, maxBytes, o);
    if (found.fits) {
      return {
        ...found.best,
        scale,
        quality: found.best.quality,
        attempts,
        withinBudget: found.best.bytes <= maxBytes,
      };
    }

    // Even the lowest quality is too big: drop the pixel count by the
    // square root of the overshoot and search again.
    const floorBytes = found.best.bytes;
    const ratio = Math.sqrt(maxBytes / floorBytes) * 0.95;
    const next = Math.max(o.scaleFloor, scale * ratio);
    if (next >= scale) break;
    scale = next;
  }

  return { ...smallest, withinBudget: smallest.bytes <= maxBytes, attempts };
}

async function decode(file) {
  if (typeof createImageBitmap === 'function') {
    return await createImageBitmap(file);
  }
  const url = URL.createObjectURL(file);
  try {
    return await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('This file could not be decoded as an image'));
      img.src = url;
    });
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

function makeCanvas() {
  if (typeof OffscreenCanvas === 'function') return new OffscreenCanvas(1, 1);
  return document.createElement('canvas');
}

async function toBlob(canvas, type, quality) {
  if (typeof canvas.convertToBlob === 'function') {
    return await canvas.convertToBlob({ type, quality });
  }
  return await new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error(`This browser cannot encode ${type}`))),
      type,
      quality,
    );
  });
}

/**
 * Compress an image file to at most maxBytes.
 *
 * @param {Blob|File} file
 * @param {number} maxBytes
 * @param {object} [options] DEFAULTS plus `type` for the output format.
 * @returns {Promise<{blob: Blob, bytes: number, width: number|null,
 *   height: number|null, quality: number|null, scale: number,
 *   attempts: number, withinBudget: boolean, passthrough?: boolean}>}
 */
export async function shrinkImage(file, maxBytes, options = {}) {
  const o = { ...DEFAULTS, ...options };
  if (!(maxBytes > 0)) throw new Error('maxBytes must be a positive number');

  const sameType = !o.type || o.type === file.type;
  if (file.size <= maxBytes && sameType) {
    return {
      blob: file,
      bytes: file.size,
      width: null,
      height: null,
      quality: null,
      scale: 1,
      attempts: 0,
      withinBudget: true,
      passthrough: true,
    };
  }

  const source = await decode(file);
  const canvas = makeCanvas();
  const context = canvas.getContext('2d');

  const encode = async (scale, quality) => {
    const width = Math.max(1, Math.round(source.width * scale));
    const height = Math.max(1, Math.round(source.height * scale));
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    context.clearRect(0, 0, width, height);
    context.drawImage(source, 0, 0, width, height);
    const blob = await toBlob(canvas, o.type, quality);
    return { blob, bytes: blob.size, width, height };
  };

  try {
    const result = await fitToBudget({ encode, maxBytes, options: o });
    return { ...result, type: o.type };
  } finally {
    if (typeof source.close === 'function') source.close();
  }
}
