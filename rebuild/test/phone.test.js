import assert from 'node:assert/strict';
import test from 'node:test';
import { Detector, WARP_HEIGHT } from '../../web/js/eye/detector.js';
import { HeartWatcher } from '../../web/js/eye/hearts.js';
import { reelCategory } from '../js/phone-reel.js';

test('phone labels require multiple samples and a clear majority', () => {
  const food = { category: 'Food', guess: 'Food', confidence: 0.8, runner_up_confidence: 0.15 };
  const tie = { ...food, confidence: 0.48, runner_up_confidence: 0.46 };
  assert.equal(reelCategory([{ ...food, confidence: 0.6 }], 1, 'ready').category, null);
  assert.equal(reelCategory([food], 1, 'ready').category, 'Food');
  assert.equal(reelCategory([food, tie], 2, 'ready').category, null);
  assert.equal(reelCategory([food, tie, food], 3, 'ready').category, 'Food');
  assert.equal(reelCategory([], 0, 'ready').reason, 'No clear screen frames');
});

test('settled swipes count once and a snap back cancels the swipe', () => {
  function simulate(steps, clarity = 0.8) {
    const detector = Object.create(Detector.prototype);
    Object.assign(detector, {
      previous: null, run: null, landedAt: null, swipes: 0,
      settings: {
        min_step: 0.02, min_response: 0.2, max_swipe_seconds: 0.65,
        refractory_seconds: 0.3, swipe_travel: 0.35, min_follow_through: 0.1,
        settle_frames: 2, still_clarity: 0.25, confirm_swipe: true,
      },
      correlator: { correlate: () => {
        const step = steps.shift();
        return [[0, -step * WARP_HEIGHT], step ? 0.8 : clarity];
      } },
    });
    return [null, ...steps].flatMap((_, i) => detector.trackMotion(new Uint8Array([10, 30]), i * 0.05));
  }
  assert.equal(simulate([0.2, 0.2, 0, 0, 0]).length, 1);
  assert.equal(simulate([0.2, 0.2, -0.2, -0.2, 0, 0]).length, 0);
  assert.equal(simulate([0.55, 0, 0]).length, 0);
  assert.equal(simulate([0.2, 0.2, 0, 0, 0, 0], 0.05).length, 1);
  assert.equal(simulate([0.2, 0.2, -0.2, -0.2, 0, 0, 0, 0], 0.05).length, 0);
  assert.equal(simulate([0, 0, 0, 0, 0], 0.05).length, 0);
});

test('a short occlusion preserves phone presence', () => {
  const detector = Object.create(Detector.prototype);
  Object.assign(detector, { present: true, hiddenSince: null, settings: { lift_seconds: 1.25 } });
  assert.deepEqual(detector.updatePresence(false, 1), []);
  assert.deepEqual(detector.updatePresence(false, 1.8), []);
  assert.deepEqual(detector.updatePresence(true, 2), []);
  detector.updatePresence(false, 3);
  assert.equal(detector.updatePresence(false, 4.3)[0].present, false);
});

test('the heart learns preliked reels and only emits sustained changes', () => {
  const watcher = new HeartWatcher({
    red_share: 0.22, outline_share: 0.08, frames: 2, settle_seconds: 0.4, max_drift: 0.03,
  });
  const quad = [[0, 0], [10, 0], [10, 20], [0, 20]];
  watcher.setButton([0.9, 0.6]);
  let share = 0.4;
  watcher.look = () => share;
  const read = () => watcher.process(null, quad, 0, 3, true, 0);
  assert.deepEqual([read(), read()], [[], []]);
  share = 0;
  read();
  assert.equal(read()[0].type, 'unlike');
  share = 0.4;
  read();
  share = 0.15;
  read();
  share = 0.4;
  assert.deepEqual(read(), []);
  assert.equal(read()[0].type, 'like');
  assert.deepEqual(read(), []);
});
