import { normalizedScreenPoint, screenTransform } from '../../web/js/eye/hearts.js';

const ASSETS = new URL('../../web/vendor/mediapipe/', import.meta.url);
const FINGERTIPS = [4, 8, 12, 16, 20];

// Keep short-lived screen coordinates. A touch near the heart can help
// confirm a colour change, and a fingertip moving vertically can support
// a reel transition even when the fast image motion was undersampled.
export class PhoneTouch {
  nearAt = -Infinity;
  dragAt = -Infinity;
  tapAt = -Infinity;
  previous = new Map();

  update(hands, quad, rotate, size, now) {
    const transform = hands.length ? screenTransform(quad, rotate) : null;
    const points = [];
    for (const [hand, landmarks] of hands.entries()) {
      for (const tip of FINGERTIPS) {
        const point = landmarks[tip];
        const screen = normalizedScreenPoint(transform, [point.x * size[0], point.y * size[1]]);
        if (screen) points.push([hand * 21 + tip, screen]);
      }
    }
    this.track(points, now);
  }

  track(points, now) {
    const next = new Map();
    for (const [id, screen] of points) {
      next.set(id, { screen, now });
      const [x, y] = screen;
      this.nearAt = now;
      const before = this.previous.get(id);
      if (before && now - before.now <= 0.2) {
        const dx = Math.abs(x - before.screen[0]), dy = Math.abs(y - before.screen[1]);
        if (dy > 0.075 && dy < 0.42 && dy > 1.3 * dx) this.dragAt = now;
      }
      if (x > 0.76 && y > 0.38 && y < 0.67 && now - this.dragAt > 0.38) this.tapAt = now;
    }
    this.previous = next;
  }
}

export async function startHandTracker() {
  const { HandLandmarker, FilesetResolver } = await import(new URL('vision_bundle.mjs', ASSETS));
  const files = await FilesetResolver.forVisionTasks(new URL('wasm', ASSETS).href);
  return HandLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: new URL('hand_landmarker.task', ASSETS).href, delegate: 'CPU' },
    runningMode: 'VIDEO', numHands: 2,
    minHandDetectionConfidence: 0.4, minHandPresenceConfidence: 0.4,
  });
}
