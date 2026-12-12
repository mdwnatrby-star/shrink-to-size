import test from 'node:test';
import assert from 'node:assert/strict';
import { searchQuality, fitToBudget, shrinkImage, bytesLabel } from './shrink.js';

// A fake encoder whose size falls with quality and with the square of the
// scale, the way a JPEG does. Enough to exercise the search without a browser.
const jpegLike = (base = 2_000_000) => async (scale, quality) => ({
  bytes: Math.round(base * scale * scale * quality * quality),
});

test('searchQuality finds the highest quality that fits the budget', async () => {
  const base = 2_000_000;
  const maxBytes = 500_000;
  const measure = async (quality) => ({ bytes: Math.round(base * quality * quality) });

  const { best, fits } = await searchQuality(measure, maxBytes, {
    minQuality: 0.2,
    maxQuality: 0.95,
    qualitySteps: 7,
  });

  assert.equal(fits, true);
  assert.ok(best.bytes <= maxBytes, `${best.bytes} should fit ${maxBytes}`);
  // The exact answer is quality = sqrt(0.25) = 0.5.
  assert.ok(Math.abs(best.quality - 0.5) < 0.02, `landed on ${best.quality}`);
});

test('searchQuality reports fits: false when even the lowest quality is too big', async () => {
  const measure = async () => ({ bytes: 4_000_000 });
  const { fits, best } = await searchQuality(measure, 100_000, { qualitySteps: 7 });
  assert.equal(fits, false);
  assert.equal(best.bytes, 4_000_000);
});

test('a file that already fits is returned untouched', async () => {
  const file = { size: 120_000, type: 'image/jpeg' };
  const result = await shrinkImage(file, 500_000);
  assert.equal(result.passthrough, true);
  assert.equal(result.blob, file);
  assert.equal(result.attempts, 0);
  assert.equal(result.withinBudget, true);
});

test('scales the pixels down when quality alone cannot reach the budget', async () => {
  const result = await fitToBudget({ encode: jpegLike(2_000_000), maxBytes: 50_000 });
  assert.equal(result.withinBudget, true);
  assert.ok(result.bytes <= 50_000, `${result.bytes} should fit 50000`);
  assert.ok(result.scale < 1, `scale ${result.scale} should be below 1`);
  assert.ok(result.scale > 0.2, `scale ${result.scale} should not hit the floor`);
});

test('an encoder that ignores quality still terminates inside the budget', async () => {
  // PNG works like this: quality has no effect, only pixels do.
  const encode = async (scale) => ({ bytes: Math.round(3_000_000 * scale * scale) });
  const result = await fitToBudget({ encode, maxBytes: 300_000 });
  assert.equal(result.withinBudget, true);
  assert.ok(result.bytes <= 300_000);
  assert.ok(result.attempts < 40, `took ${result.attempts} attempts`);
});

test('an unreachable budget reports withinBudget: false instead of pretending', async () => {
  const encode = async () => ({ bytes: 1_000_000 });
  const result = await fitToBudget({ encode, maxBytes: 1_000 });
  assert.equal(result.withinBudget, false);
  assert.ok(result.attempts < 40, `took ${result.attempts} attempts`);
});

test('rejects a budget that is not a positive number', async () => {
  await assert.rejects(() => fitToBudget({ encode: jpegLike(), maxBytes: 0 }), /maxBytes/);
  await assert.rejects(() => fitToBudget({ encode: jpegLike(), maxBytes: -1 }), /maxBytes/);
});

test('bytesLabel reads the way a file manager does', () => {
  assert.equal(bytesLabel(900), '900 B');
  assert.equal(bytesLabel(1536), '1.5 KB');
  assert.equal(bytesLabel(2 * 1024 * 1024), '2.00 MB');
});
