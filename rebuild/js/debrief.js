export function renderDebrief(root, profile) {
  const add = (tag, text, parent = root) => {
    const node = document.createElement(tag);
    node.textContent = text;
    parent.append(node);
    return node;
  };
  root.replaceChildren();
  add('h2', 'Sorted ' + profile.c + (profile.t === profile.c ? '' : ' · Final profile ' + profile.t));
  if (profile.p) add('p', profile.p);
  add('p', 'Sorting signal · ' + profile.w);
  add('p', [profile.n + ' reels', profile.l + ' liked', profile.d + ' s typical watch', profile.k + '% skipped'].join(' · '));
  if (!Array.isArray(profile.r)) return;
  const categories = new Map();
  for (const [label, seconds, liked] of profile.r) {
    const group = categories.get(label) ?? { seconds: 0, watched: 0, likes: 0 };
    group.seconds += seconds;
    group.watched++;
    group.likes += liked;
    categories.set(label, group);
  }
  const ranked = Array.from(categories).sort((a, b) => b[1].seconds - a[1].seconds);
  const mostWatched = ranked.find(([label]) => label);
  const mostLiked = [...ranked].filter(([label, group]) => label && group.likes > 0)
    .sort((a, b) => b[1].likes - a[1].likes)[0];
  const total = profile.r.reduce((sum, [,seconds]) => sum + seconds, 0);
  add('p', total.toFixed(1) + ' s total watch time · ' + (profile.n - profile.l) + ' without a like');
  if (mostWatched) add('p', 'Most watched · ' + mostWatched[0]);
  if (mostLiked) add('p', 'Most liked · ' + mostLiked[0] + ' (' + mostLiked[1].likes + ')');
  const summary = add('ul', '');
  for (const [label, group] of ranked) {
    add('li', (label ?? 'Unreadable') + ' · ' + group.watched + ' reels · ' + group.seconds.toFixed(1) + ' s · ' + group.likes + ' liked', summary);
  }
  const track = add('details', '');
  add('summary', 'Reel timeline', track);
  const timeline = add('ol', '', track);
  for (const [label, seconds, liked] of profile.r) {
    add('li', (label ?? 'Unreadable') + ' · ' + seconds.toFixed(1) + ' s' + (liked ? ' · Liked' : ''), timeline);
  }
}
