import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Bus } from '../js/bus.js';
import { Visit } from '../js/visit.js';
import { VISITORS } from '../js/visitors.js';

function rig() {
  let t = 0;
  const bus = new Bus();
  const visit = new Visit(bus, () => t);
  const stages = [];
  bus.on('stage', (s) => stages.push(s.stage));
  const wait = (secs) => { for (let i = 0; i < secs * 4; i++) { t += 0.25; visit.tick(); } };
  return { bus, visit, stages, wait };
}

test('a full visit runs idle to idle and sorts the visitor', () => {
  const { bus, visit, stages, wait } = rig();
  bus.emit('person.seen');
  wait(5);
  assert.equal(visit.stage, 'consent');
  bus.emit('phone.placed');
  assert.equal(visit.stage, 'you');
  for (const r of VISITORS.Gamma.slice(0, 14)) bus.emit('reel.ended', r);
  assert.equal(visit.stage, 'assessing');
  bus.emit('reel.ended', VISITORS.Gamma[14]);
  assert.equal(visit.stage, 'sorted');
  assert.equal(visit.verdict.caste, 'Gamma');
  wait(6);
  assert.equal(visit.stage, 'task');
  bus.emit('task.done', { passed: true, proof: '3 of 3 accepted.' });
  assert.equal(visit.stage, 'proof');
  assert.equal(visit.outcome.to, 'Gamma');
  wait(6); bus.emit('portrait.choice', { keep: true });
  bus.emit('debrief.continue');
  bus.emit('force', { stage: 'reset' }); wait(4);
  assert.equal(visit.stage, 'idle');
  assert.deepEqual(stages, ['seen', 'consent', 'you', 'assessing', 'sorted', 'task', 'proof', 'choice', 'debrief', 'wipe', 'reset', 'idle']);
});

test('the wipe forgets everything', () => {
  const { bus, visit, wait } = rig();
  bus.emit('person.seen'); wait(5); bus.emit('phone.placed');
  for (const r of VISITORS.Beta.slice(0, 10)) bus.emit('reel.ended', r);
  bus.emit('stop');
  assert.equal(visit.stage, 'wipe');
  wait(12 + 3 + 1);
  assert.equal(visit.reels.length, 0);
  assert.equal(visit.verdict, null);
  assert.equal(visit.stage, 'idle');
});

test('STOP works from every visiting stage', () => {
  for (const at of ['seen', 'consent', 'you', 'assessing', 'sorted', 'task', 'proof']) {
    const { bus, visit } = rig();
    bus.emit('force', { stage: at });
    bus.emit('stop');
    assert.equal(visit.stage, 'wipe', at);
  }
});

test('lifting the phone for 10 s ends the visit early', () => {
  const { bus, visit, wait } = rig();
  bus.emit('person.seen'); wait(5); bus.emit('phone.placed');
  bus.emit('reel.ended', { watched: 5 });
  bus.emit('phone.lifted');
  wait(11);
  assert.equal(visit.endedBy, 'left');
});

function sortedAs(caste) {
  const r = rig();
  r.bus.emit('person.seen'); r.wait(5); r.bus.emit('phone.placed');
  for (const reel of VISITORS[caste]) r.bus.emit('reel.ended', reel);
  r.wait(6);
  assert.equal(r.visit.stage, 'task');
  return r;
}

test('a test that runs out of time counts as a fail', () => {
  const { visit, wait } = sortedAs('Beta');
  wait(31);
  assert.equal(visit.stage, 'proof');
  assert.equal(visit.outcome.passed, false);
  assert.equal(visit.outcome.to, 'Gamma');
});

test('passing keeps the caste', () => {
  const { bus, visit } = sortedAs('Delta');
  bus.emit('task.done', { passed: true, proof: 'Waited 15 s. Took two.' });
  assert.deepEqual([visit.outcome.from, visit.outcome.to], ['Delta', 'Delta']);
  assert.match(visit.line(), /Delta confirmed/);
});

test('failing moves you down one caste', () => {
  const { bus, visit } = sortedAs('Gamma');
  bus.emit('task.done', { passed: false, proof: '1 of 3 accepted.' });
  assert.equal(visit.outcome.to, 'Delta');
  assert.match(visit.line(), /Moved down to Delta/);
});

test('a failed Alpha or Epsilon is Invalid', () => {
  for (const caste of ['Alpha', 'Epsilon']) {
    const { bus, visit } = sortedAs(caste);
    bus.emit('task.done', { passed: false, proof: 'x' });
    assert.equal(visit.outcome.to, 'Invalid', caste);
    assert.match(visit.line(), /Invalid\. Please leave/);
  }
});

test('the wipe forgets the outcome too', () => {
  const { bus, visit, wait } = sortedAs('Beta');
  bus.emit('task.done', { passed: true, proof: 'ok' });
  wait(6); bus.emit('portrait.choice', { keep: true });
  bus.emit('debrief.continue');
  bus.emit('force', { stage: 'reset' }); wait(4);
  assert.equal(visit.outcome, null);
  assert.equal(visit.stage, 'idle');
});

test('leaving before the phone goes down returns to idle', () => {
  const { bus, visit, wait } = rig();
  bus.emit('person.seen'); wait(5);
  bus.emit('person.gone'); wait(11);
  assert.equal(visit.stage, 'idle');
});

test('the wipe says what is kept, and STOP keeps nothing', () => {
  const run = (stop) => {
    const { bus, visit, wait } = rig();
    bus.emit('person.seen'); wait(5); bus.emit('phone.placed');
    if (stop) { bus.emit('reel.ended', { watched: 3 }); bus.emit('stop'); return visit.line(); }
    for (const r of VISITORS.Gamma) bus.emit('reel.ended', r);
    wait(6); bus.emit('task.done', { passed: true, proof: 'ok' }); wait(6.25); bus.emit('portrait.choice', {keep:true}); bus.emit('debrief.continue');
    assert.equal(visit.stage, 'wipe');
    return visit.line();
  };
  assert.match(run(false), /Take your exhibit profile/);
  assert.match(run(true), /Session ended/);
});

test('the two-minute timer starts at phone placement, even with no readable reels', () => {
  const { bus, visit, wait } = rig();
  bus.emit('person.seen'); wait(125);
  assert.equal(visit.stage, 'consent');
  bus.emit('phone.placed');
  wait(26);
  assert.match(visit.line(), /Adjust your phone/);
  wait(93);
  assert.equal(visit.stage, 'you');
  assert.equal(visit.scrollTimeLeft(), 1);
  wait(1);
  assert.equal(visit.stage, 'sorted');
  assert.equal(visit.verdict.signals.reels, 0);
});

test('the first readable reel does not restart the two-minute limit', () => {
  const { bus, visit, wait } = rig();
  bus.emit('person.seen'); wait(5); bus.emit('phone.placed');
  wait(45);
  for (const reel of VISITORS.Gamma.slice(0, 14)) bus.emit('reel.ended', reel);
  wait(74);
  assert.equal(visit.stage, 'assessing');
  assert.equal(visit.scrollTimeLeft(), 1);
  wait(1);
  assert.equal(visit.stage, 'sorted');
  assert.equal(visit.verdict.signals.reels, 14);
});

// Charlie, Nov 30: the wall keeps the visitor unless they press STOP during the wipe.
function toWipe() {
  const r = rig();
  r.bus.emit('person.seen'); r.wait(5); r.bus.emit('phone.placed');
  for (const x of VISITORS.Gamma) r.bus.emit('reel.ended', x);
  r.wait(6); r.bus.emit('task.done', { passed: true, proof: 'ok.' }); r.wait(6);
  r.wait(300);
  assert.equal(r.visit.stage, 'choice');
  return r;
}

test('only an explicit No erases the portrait and opens pickup', () => {
  const { bus, visit, wait } = toWipe();
  const seen = []; bus.on('stage', (s) => seen.push(s));
  assert.match(visit.line(), /May we use/);
  bus.emit('stop');
  assert.equal(visit.stage, 'choice');
  bus.emit('portrait.choice', { keep: false });
  assert.equal(visit.stage, 'debrief');
  bus.emit('debrief.continue');
  assert.equal(visit.stage, 'wipe');
  assert.equal(seen.at(-1).endedBy, 'erase');
  assert.match(seen.at(-1).line, /Take your exhibit profile/);
  bus.emit('stop'); // a second press changes nothing
  assert.equal(visit.endedBy, 'erase');
  wait(3600);
  assert.equal(visit.stage, 'wipe');
  bus.emit('force', { stage: 'reset' }); wait(4);
  assert.equal(visit.stage, 'idle');
});

test('without STOP the wipe keeps the face (no erase)', () => {
  const { bus, visit, wait } = toWipe();
  const seen = []; bus.on('stage', (s) => seen.push(s));
  bus.emit('portrait.choice', { keep:true });
  bus.emit('debrief.continue');
  wait(3600);
  assert.equal(visit.stage, 'wipe');
  bus.emit('force', { stage: 'reset' }); wait(4);
  assert.ok(seen.every((s) => s.endedBy !== 'erase'));
  assert.equal(visit.stage, 'idle');
});
test('repeated transition ids and post-sort inputs cannot change the result', () => {
  const { bus, visit } = rig();
  bus.emit('person.seen'); bus.emit('phone.placed');
  const first = { watched: 3, category: 'Food', transition: 'first' };
  bus.emit('reel.ended', first); bus.emit('reel.ended', first);
  assert.equal(visit.reels.length, 1);
  for (let i = 1; i < 15; i++) bus.emit('reel.ended', { watched: 3, category: 'Food', transition: String(i) });
  bus.emit('reel.ended', { watched: 3, category: 'Food', transition: 'late' });
  assert.equal(visit.stage, 'sorted');
  assert.equal(visit.reels.length, 15);
});

test('an operator correction with no category reports an unreadable reel once', () => {
  const { bus, visit, wait } = rig();
  bus.emit('operator.swipe');
  assert.equal(visit.reels.length, 0);
  bus.emit('person.seen'); bus.emit('phone.placed'); wait(4);
  bus.emit('operator.swipe', { handled: true });
  assert.equal(visit.reels.length, 0);
  let unreadable = 0; bus.on('reel.unreadable', () => unreadable++);
  bus.emit('operator.swipe'); bus.emit('operator.swipe');
  assert.equal(unreadable, 1);
  assert.equal(visit.reels.length, 0);
});

test('unreadable reels leave progress, likes and sorting unchanged', () => {
  const { bus, visit } = rig();
  bus.emit('person.seen'); bus.emit('phone.placed');
  for (const reel of VISITORS.Gamma.slice(0, 14)) bus.emit('reel.ended', reel);
  const guess = visit.guess;
  bus.emit('reel.ended', { watched: 22, liked: true, category: 'Unreadable' });
  bus.emit('reel.ended', { watched: 8, liked: true, category: null });
  assert.equal(visit.stage, 'assessing');
  assert.equal(visit.reels.length, 14);
  assert.equal(visit.guess, guess);
  bus.emit('reel.ended', VISITORS.Gamma[14]);
  assert.equal(visit.stage, 'sorted');
});
