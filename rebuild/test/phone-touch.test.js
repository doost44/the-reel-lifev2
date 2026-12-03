import test from 'node:test';
import assert from 'node:assert/strict';
import { PhoneTouch } from '../js/phone-touch.js';

test('a fingertip near the heart and a vertical scroll are distinct cues', () => {
  const finger = new PhoneTouch();
  finger.track([[8, [0.88, 0.50]]], 1);
  assert.equal(finger.tapAt, 1);
  assert.equal(finger.dragAt, -Infinity);
  finger.track([[8, [0.88, 0.40]]], 1.08);
  assert.equal(finger.dragAt, 1.08);
  assert.equal(finger.tapAt, 1);
  finger.track([], 1.2);
  assert.equal(finger.nearAt, 1.08);
});
