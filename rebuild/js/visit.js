// The visit: one state machine over the stages (Engage, Result, Proof, wipe). It listens to input events
// on the bus, keeps time with the clock it's given, and announces each stage.
// It draws nothing and keeps nothing after the wipe.
import { STAGES, LEAVE, CONDITIONING, TESTS } from './stages.js';
import { sort, demote, CATEGORY_VALUE } from './castes.js';

export class Visit {
  constructor(bus, clock = () => performance.now() / 1000) {
    this.bus = bus;
    this.clock = clock;
    this.reset();
    this.to('idle');
    const on = (t, fn) => bus.on(t, (d) => fn.call(this, d));
    on('person.seen', this.onPersonSeen);
    on('person.gone', () => { this.personAt = null; this.goneAt = this.clock(); });
    on('phone.placed', this.onPhonePlaced);
    on('phone.lifted', () => { this.phoneDown = false; this.liftedAt = this.clock(); });
    on('reel.ended', this.onReel);
    // The camera listener handles corrections when available. Otherwise the
    // operator can still record a witnessed transition with unknown content.
    bus.on('*', (request, name) => {
      if (name !== 'operator.swipe' || request.handled || !['you', 'assessing'].includes(this.stage)) return;
      const now = this.clock();
      if (now - this.reelStart < 0.8) return;
      this.onReel({ watched: now - this.reelStart, transition: Symbol('operator swipe') });
    });
    on('reel.liked', this.onLike);
    on('task.done', (d) => { if (this.stage === 'task') this.finish(d); });
    on('portrait.choice', ({ keep }) => {
      if (this.stage !== 'choice' || typeof keep !== 'boolean') return;
      this.endedBy = keep ? null : 'erase';
      this.to('debrief');
    });
    on('debrief.continue', () => { if (this.stage === 'debrief') this.to('wipe'); });
    on('stop', this.onStop);
    on('force', (d) => this.to(d.stage));
  }

  reset() {
    this.transitions = new Set();
    this.reels = [];          // { watched, liked, category }
    this.current = null;      // the reel on screen: { started, liked, category }
    this.verdict = null;
    this.guess = null;
    this.taskResult = null;
    this.outcome = null;      // { passed, proof, from, to } after the test
    this.endedBy = null;
    this.phoneDown = false;
    this.liftedAt = null;
    this.goneAt = null;
    this.scrollingSince = null;
    this.nudged = false;     // said the 'nothing to show me' line at You
  }

  to(stage) {
    this.stage = stage;
    this.since = this.clock();
    if (stage === 'wipe') this.bus.emit('wipe.begin', { reels: this.reels.length, likes: this.reels.filter((r) => r.liked).length });
    if (stage === 'reset') { this.reset(); this.bus.emit('wipe.done', {}); }
    if (stage === 'you' || stage === 'assessing') {
      this.scrollingSince ??= this.since;
      if (stage === 'you') this.reelStart = this.since;
    }
    if (stage === 'sorted') this.verdict = sort(this.reels);
    this.bus.emit('stage', this.snapshot());
  }

  line() {
    const st = STAGES[this.stage], c = this.verdict?.caste;
    if (this.stage === 'wipe' && this.endedBy) return st[this.endedBy];
    if (this.stage === 'you' && this.nudged) return st.nudge;
    return (st.say || '')
      .replace('{caste}', c ?? '').replace('{line}', c ? CONDITIONING[c] : '').replace('{test}', c ? TESTS[c] : '')
      .replace('{proof}', this.outcome ? this.outcomeLine() : '');
  }

  // Pass: the caste stands. Fail: one caste down, or Invalid.
  finish(result) {
    const from = this.verdict.caste;
    const passed = !!result.passed;
    this.taskResult = result;
    this.outcome = { passed, proof: result.proof ?? '', from, to: passed ? from : demote(from) };
    this.bus.emit('outcome', this.outcome);
    this.to('proof');
  }

  outcomeLine() {
    const o = this.outcome;
    if (o.passed) return `${o.proof} ${o.to} confirmed.`;
    if (o.to === 'Invalid') return `${o.proof} Invalid. Please leave.`;
    return `${o.proof} Moved down to ${o.to}.`;
  }

  snapshot() {
    return {
      stage: this.stage, line: this.line(), reels: this.reels.length,
      reelDetails: this.reels.map(r => ({ ...r })),
      likes: this.reels.filter((r) => r.liked).length, guess: this.guess, verdict: this.verdict,
      favourite: this.favourite(), taskResult: this.taskResult, outcome: this.outcome, endedBy: this.endedBy, elapsed: this.clock() - this.since,
    };
  }

  // The category the visitor watched longest (used by Delta's test).
  favourite() {
    const t = {};
    for (const r of this.reels) if (r.category) t[r.category] = (t[r.category] ?? 0) + r.watched;
    return Object.entries(t).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  }

  onPersonSeen() {
    this.goneAt = null;
    if (this.stage === 'idle') this.to('seen');
  }

  onPhonePlaced() {
    this.phoneDown = true;
    this.liftedAt = null;
    if (this.stage === 'consent' || this.stage === 'seen') this.to('you');
  }

  // A reel finished on the phone (swiped away). category may arrive later as null.
  onReel({ watched, liked = false, category = null, transition } = {}) {
    if (!Number.isFinite(watched) || watched < 0 || (transition && this.transitions.has(transition))) return;
    if (!['you', 'assessing'].includes(this.stage)) return;
    if (this.scrollTimeLeft() === 0) return this.checkFull();
    if (transition) this.transitions.add(transition);
    this.reelStart = this.clock();
    if (!Object.hasOwn(CATEGORY_VALUE, category)) {
      this.bus.emit('reel.unreadable', { watched });
      return;
    }
    if (this.stage === 'you') this.to('assessing');
    this.reels.push({ watched, liked, category });
    this.bus.emit('reel.accepted', { watched, liked, category, complete: this.reels.length === STAGES.assessing.fullAtReels });
    this.guess = sort(this.reels);
    this.bus.emit('guess', this.guess);
    this.checkFull();
  }

  onLike({ category = null } = {}) {
    if (this.stage === 'you') this.to('assessing');
    if (this.stage === 'assessing') this.bus.emit('claim', { category });
  }

  onStop() {
    // In the wipe, a visitor the wall is keeping can still say no: STOP erases their face.
    if (['choice', 'debrief'].includes(this.stage)) return;
    if (['idle', 'wipe', 'reset'].includes(this.stage)) return;
    this.endedBy = 'stop';
    this.to('wipe');
  }

  scrollTimeLeft() {
    if (this.scrollingSince === null || !['you', 'assessing'].includes(this.stage)) return null;
    return Math.max(0, STAGES.assessing.fullAtSeconds - (this.clock() - this.scrollingSince));
  }

  checkFull() {
    const st = STAGES.assessing;
    if (this.reels.length >= st.fullAtReels || this.scrollTimeLeft() === 0) this.to('sorted');
  }

  // Call often (each frame, or every 250 ms). Moves on by time.
  tick() {
    const now = this.clock(), held = now - this.since, st = STAGES[this.stage];
    const visiting = ['you', 'assessing'].includes(this.stage);
    if (['seen', 'consent'].includes(this.stage) && this.goneAt !== null && now - this.goneAt >= LEAVE.gone) return this.to('idle');
    if (visiting && !this.phoneDown && this.liftedAt !== null && now - this.liftedAt >= LEAVE.lifted) {
      this.endedBy = 'left';
      return this.to('wipe');
    }
    if (this.stage === 'seen' && held >= st.hold) return this.to(this.phoneDown ? 'you' : 'consent');
    if (visiting && this.scrollTimeLeft() === 0) return this.checkFull();
    // Offer help before the scrolling limit.
    if (this.stage === 'you' && !this.nudged && held >= st.patience) { this.nudged = true; return this.bus.emit('stage', this.snapshot()); }

    if (this.stage === 'assessing') return this.checkFull();
    if (this.stage === 'task' && held >= st.limit) return this.finish({ passed: false, timedOut: true, proof: 'Out of time.' });
    const next = { sorted: 'task', proof: 'choice', wipe: 'reset', reset: 'idle' }[this.stage];
    const hold = this.stage === 'wipe' && this.outcome && (!this.endedBy || this.endedBy === 'erase') ? Infinity : st.hold;
    if (next && held >= hold) this.to(next);
  }
}
