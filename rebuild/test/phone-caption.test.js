import assert from 'node:assert/strict';
import test from 'node:test';
import { Detector, WARP_WIDTH, WARP_HEIGHT } from '../../web/js/eye/detector.js';

test('a persistent content and caption change counts once while a scene cut or heart alone does not', () => {
  const detector = Object.create(Detector.prototype);
  Object.assign(detector, { settings: { min_response: 0.05 }, swipes: 0, landedAt: null, run: null });
  function frame(content, caption, heart = 0) {
    const pixels = new Uint8Array(WARP_WIDTH * WARP_HEIGHT);
    for (let y = 31; y < 133; y++) pixels.fill(content, y * WARP_WIDTH + 13, y * WARP_WIDTH + 91);
    for (let y = 138; y < 168; y++) pixels.fill(caption, y * WARP_WIDTH + 8, y * WARP_WIDTH + 76);
    for (let y = 90; y < 108; y++) pixels.fill(heart, y * WARP_WIDTH + 94, y * WARP_WIDTH + 104);
    return pixels;
  }
  function feed(pixels, start) {
    return Array.from({ length: 6 }, (_, i) => detector.trackCaptionChange(pixels, start + i * 0.08)).flat();
  }
  assert.equal(feed(frame(40, 15), 0).length, 0);
  assert.equal(feed(frame(180, 15), 1).length, 0);
  assert.equal(feed(frame(180, 15, 255), 2).length, 0);
  assert.equal(feed(frame(70, 95), 3).length, 1);
  assert.equal(feed(frame(70, 95), 4).length, 0);
});
