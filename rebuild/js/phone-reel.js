export function reelCategory(votes, frames, classifierState, spoken = null) {
  if (!frames) return { category: null, reason: 'No clear screen frames' };
  if (classifierState !== 'ready') return { category: null, reason: 'Classifier ' + classifierState };
  if (votes.length === 1) {
    const vote = votes[0];
    if (vote.category === vote.guess && vote.confidence >= 0.78 &&
        vote.confidence - (vote.runner_up_confidence ?? 0) >= 0.5) {
      return { category: vote.guess, reason: null };
    }
  }
  if (votes.length < 2 && !spoken) return { category: null, reason: 'Too few samples' };

  const counts = new Map();
  for (const vote of votes) {
    if (vote.category !== vote.guess || vote.confidence - (vote.runner_up_confidence ?? 0) < 0.12) continue;
    counts.set(vote.guess, (counts.get(vote.guess) ?? 0) + 1);
  }
  for (const [category, count] of counts) {
    if (votes.length >= 2 && count > votes.length / 2) return { category, reason: null };
  }
  if (spoken && votes.some(vote =>
    (vote.guess === spoken && vote.confidence >= 0.25) ||
    (vote.runner_up === spoken && vote.runner_up_confidence >= 0.20))) {
    return { category: spoken, reason: 'Supported by reel audio' };
  }
  return { category: null, reason: votes.length < 2 ? 'Too few samples' : 'Categories unclear or split' };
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
