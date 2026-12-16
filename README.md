# shrink-to-size

Compress an image to an exact byte budget in the browser. No dependencies, no build step, no upload.

Forms ask for a file under a number: 100 KB for a passport photo, 500 KB for a job portal, 2 MB for a support ticket. They never ask for "JPEG quality 0.72". This library searches for the highest quality that still fits the number you were given, and shrinks the pixels when quality alone cannot get there.

## Use it

```html
<script type="module">
  import { shrinkImage } from './shrink.js';

  const file = document.querySelector('input[type=file]').files[0];
  const result = await shrinkImage(file, 500 * 1024); // 500 KB

  console.log(result.bytes, result.width, result.height, result.withinBudget);
  const url = URL.createObjectURL(result.blob); // or append result.blob to FormData
</script>
```

`shrinkImage(file, maxBytes, options)` resolves to:

| field | meaning |
| --- | --- |
| `blob` | the compressed file, a `Blob` you can download or upload |
| `bytes` | its size |
| `width`, `height` | the pixel size it ended up at |
| `quality` | the encoder quality that fit |
| `scale` | how much it had to shrink the pixels, `1` means not at all |
| `attempts` | how many encodes it took |
| `withinBudget` | `false` means it could not reach your number, and `blob` is the closest it got |
| `passthrough` | `true` when your file already fit and came back untouched |

Options: `type` (`'image/jpeg'` by default, or `'image/webp'`, `'image/png'`), `minQuality` (0.2), `maxQuality` (0.95), `qualitySteps` (7), `scaleSteps` (5), `scaleFloor` (0.2).

The two halves are exported separately if you want to drive your own encoder: `searchQuality(measure, maxBytes)` bisects quality against a `measure(quality)` callback, and `fitToBudget({ encode, maxBytes })` wraps it with the pixel-scaling loop. Both run in Node with no DOM, which is how the tests work.

## How it works

1. If the file already fits and the format is unchanged, it comes back untouched. No re-encode, no loss.
2. Otherwise it encodes at the highest quality, then bisects quality down until the result fits.
3. If even the lowest quality is too big, it scales the pixels by the square root of the overshoot and searches again, up to five rounds.
4. It never lies about the result: when the budget is unreachable it returns `withinBudget: false` with the smallest file it managed.

## What it does not do

- No HEIC or HEIF decoding. Browsers vary, and Safari's support is not portable.
- No PDF, no video, no server-side anything.
- No metadata preservation. The re-encoded image drops EXIF, including GPS. That is usually what you want before uploading a photo to a form.
- No fixed-dimension resizing or cropping. It picks the pixel size it needs to hit your budget, not the size a form specifies.
- No PNG compression control: PNG encoders in browsers ignore quality, so a PNG target is met by reducing pixels.

## Demo

This module powers DitchPaid's [live exact-size compressor](https://ditchpaid.blogspot.com/2026/12/compress-image-to-exact-file-size-kb-in.html). See the [tools index](https://ditchpaid.blogspot.com/p/tools.html) for the rest.

Open `index.html` from a local server (`python3 -m http.server`) and drop an image on it.

## Test

```
node --test
```

Runs the search and budget logic against fake encoders, so it needs no browser.

MIT.
