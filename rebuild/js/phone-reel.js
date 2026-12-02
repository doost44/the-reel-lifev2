export function reelCategory(votes, frames, classifierState) {
  if (!frames) return { category: null, reason: 'No clear screen frames' };
  if (classifierState !== 'ready') return { category: null, reason: 'Classifier ' + classifierState };
  if (votes.length < 2) return { category: null, reason: 'Too few samples' };

  const counts = new Map();
  for (const vote of votes) {
    if (vote.category !== vote.guess || vote.confidence - (vote.runner_up_confidence ?? 0) < 0.12) continue;
    counts.set(vote.guess, (counts.get(vote.guess) ?? 0) + 1);
  }
  for (const [category, count] of counts) {
    if (count > votes.length / 2) return { category, reason: null };
  }
  return { category: null, reason: 'Categories unclear or split' };
}

// Classify the content inside the portrait feed, away from its status bar,
// caption and right-hand action rail. Keep the full crop for calibration.
export function reelContent(image) {
  const left = Math.round(image.width * 0.04);
  const right = Math.round(image.width * 0.82);
  const top = Math.round(image.height * 0.14);
  const bottom = Math.round(image.height * 0.80);
  const width = right - left;
  const pixels = new Uint8ClampedArray(width * (bottom - top) * 4);
  for (let y = top; y < bottom; y++) {
    const start = (y * image.width + left) * 4;
    pixels.set(image.data.subarray(start, start + width * 4), (y - top) * width * 4);
  }
  return new ImageData(pixels, width, bottom - top);
}
