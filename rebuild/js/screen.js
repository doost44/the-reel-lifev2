// The mirror, in grey boxes: the visitor's own screen. The face pane is the
// system's perception of you: it drifts toward a caste template while the machine
// guesses (Engage), settles at the verdict (Result), holds or slips further after
// the test (Proof), and returns to you at the wipe, where the take-home QR shows.
import { STAGES } from './stages.js';
import { FACE_BLEND, CASTES } from './castes.js';
import { TESTS_UI } from './tests.js';
import { CONFIG, WALL_FACES } from './config.js';
import { renderDebrief } from "./debrief.js";
import { profilePayload, profileLink, qrSvg, qrCells, QR_PX } from './qr.js';


const $ = (sel, root = document) => root.querySelector(sel);
const REACTIONS = {
  Food: ['Appetite', '#b78b63', 'Food signal'],
  'Beauty / fashion': ['Style', '#ba95ae', 'Style signal'],
  'Money / luxury': ['Status', '#baaa72', 'Luxury signal'],
  'Comedy / memes': ['Humour', '#bca875', 'Comedy signal'],
  'Pets / cute': ['Affinity', '#be91a2', 'Pet signal'],
  'Fitness / sport': ['Movement', '#8ca4bc', 'Sport signal'],
  'Outrage / news': ['Headlines', '#b9857d', 'News signal'],
  'Travel / scenery': ['Escape', '#79a59f', 'Travel signal'],
  'Music / dance': ['Rhythm', '#9a8ebc', 'Music signal'],
};
const KEEP_SCROLLING = [
  'Acknowledged. Ignore this insight. Keep scrolling.',
  'Profile updated. Pay no attention. Scroll on.',
  'Interest noted. Forget this. Next Reel.',
  "Data point recorded. Don't stop. Keep swiping.",
];
const ACT = { idle: '', seen: 'ENGAGE', consent: 'ENGAGE', you: 'ENGAGE', assessing: 'ENGAGE', sorted: 'RESULT', task: 'PROOF', proof: 'PROOF', choice: 'DATA CONSENT', debrief: 'SESSION DEBRIEF', wipe: 'TAKEAWAY', reset: '' };

export class Screen {
  constructor(root, bus, { voice = false, profileBase = CONFIG.profileBase, previewBase = null, eye = null } = {}) {
    this.root = root; this.bus = bus; this.voice = voice; this.profileBase = profileBase; this.previewBase = previewBase; this.eye = eye;
    this.unmount = null; this.last = null;
    root.innerHTML = `
      <div class="stage-tag"></div>
      <div class="mirror-bank hidden">
      <section class="phone-monitor">
        <header><span>CAM 02</span><span>PHONE PLATFORM</span></header>
        <div class="phone-scope">
          <div class="phone-camera-frame">
            <video class="phone-live" muted playsinline aria-label="Live phone platform camera"></video>
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              <path class="scope-ticks" d="M4 10V4H10 M90 4H96V10 M96 90V96H90 M10 96H4V90 M49 50H51 M50 49V51"/>
              <polygon hidden />
            </svg>
          </div>
        </div>
        <footer class="phone-footer"><p class="phone-status" role="status">Phone camera off</p><span class="reel-count"></span><span class="scroll-clock"></span></footer>
        <p class="phone-result" aria-live="polite"></p>
      </section>
      <div class="face"><div class="face-label"><span>CAM 01</span><span>FACE TRACKING</span></div>
        <div class="pane you"><span>YOUR FACE<br><small>live camera</small></span></div>
        <div class="pane template"><span>CASTE TEMPLATE<br><small class="tname">none</small></span></div>
        <div class="facebox"></div>
        <div class="blend"><span>you</span><div class="meter"><i></i></div><span>template</span><b class="bval">0%</b></div>
      </div>
      <div class="task hidden"><div class="task-head"><b class="task-name"></b><span class="task-clock"></span></div><div class="task-slot"></div></div>
      <div class="proof hidden"></div>
      </div>
      <section class="reel-feedback hidden" aria-live="polite"><p class="reel-summary"></p><p class="reel-instruction"></p></section>
      <div class="guess hidden"><div class="ladder">${CASTES.map((c) => `<span data-c="${c}">${c}</span>`).join('')}</div><small class="gwhy"></small></div>
      <section class="choice hidden"><img width="144" alt="Your wall portrait"><button class="yes">Yes, use my data and keep my portrait</button><button class="no">No, show my private takeaway only</button></section>
      <section class="debrief hidden"><div class="session-summary"></div><button class="next">Continue to takeaway</button></section>
      <div class="takeaway hidden"><div class="qr"></div><div><b>Take your profile.</b><br>Scan on exhibit Wi-Fi for the full profile.<p class="pickup-code"></p><br><a class="plink" target="_blank" rel="noopener">Open full profile</a><details class="offline-result"><summary>Get result without Wi-Fi</summary><p>Scan and copy the result text.</p><div class="offline-qr" style="width:200px;background:white"></div></details></div></div>
      <small class="listening" role="status"></small>
      <p class="caption"></p>`;
    $('.yes', root).onclick = () => bus.emit('portrait.choice', { keep: true });
    $('.no', root).onclick = () => bus.emit('portrait.choice', { keep: false });
    $('.next', root).onclick = () => bus.emit('debrief.continue');
    eye?.attach($('.pane.you', root), $('.facebox', root));
    bus.on('stage', (s) => this.onStage(s));
    const platform = $('.phone-monitor', root);
    const status = $('.phone-status', platform);
    const outline = platform.querySelector('polygon');
    const frame = $('.phone-camera-frame', platform);
    const camera = $('.phone-live', frame);
    bus.on('phone.preview', ({ stream, width, height }) => {
      camera.srcObject = stream ?? null;
      if (!stream) return;
      frame.style.setProperty('--camera-width', width);
      frame.style.setProperty('--camera-height', height);
      frame.style.setProperty('--camera-ratio', width / height);
      camera.play().catch(() => {});
    });
    const result = $('.phone-result', platform);
    const feedback = $('.reel-feedback', root);
    const summary = $('.reel-summary', feedback);
    const instruction = $('.reel-instruction', feedback);
    let clearResult;
    function clearPhoneResult() {
      clearTimeout(clearResult);
      result.textContent = '';
      feedback.classList.add('hidden');
    }
    bus.on('reel.reading', () => {
      clearPhoneResult();
      platform.style.removeProperty('--reaction');
      result.textContent = 'Swipe seen · reading reel';
    });
    bus.on('reel.unreadable', () => {
      clearPhoneResult();
      platform.style.removeProperty('--reaction');
      result.textContent = 'Unreadable · hold the next reel steady';
      clearResult = setTimeout(clearPhoneResult, 3000);
    });
    bus.on('reel.accepted', ({ category, watched, liked, complete }) => {
      if (!['you', 'assessing', 'sorted'].includes(root.dataset.stage)) return;
      clearPhoneResult();
      if (complete) return;
      const cue = REACTIONS[category];
      const action = liked ? 'Liked' : watched < 2 ? 'Skipped' : watched >= 6 ? 'Held attention' : 'Watched';
      summary.textContent = [action, category, watched.toFixed(1) + ' s', cue?.[0]].filter(Boolean).join(' · ');
      const line = KEEP_SCROLLING[Math.floor(Math.random() * KEEP_SCROLLING.length)];
      instruction.textContent = line;
      feedback.style.setProperty('--cue', cue?.[1] ?? '#aaa');
      feedback.classList.remove('hidden');
      platform.style.setProperty('--reaction', cue?.[1] ?? '#888');
      if (cue && this.voice) this.speak(cue[2] + '. ' + action + '. ' + line);
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
        feedback.animate([{ opacity: 0.25, transform: 'translateY(3px)' }, { opacity:1, transform: 'none' }], 320);
      if (category && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        this.eye?.accentReel?.(category);
      }
      clearResult = setTimeout(clearPhoneResult, 3000);
    });
    bus.on('stage', ({ stage }) => { if (!['you', 'assessing'].includes(stage)) clearPhoneResult(); });
    const showPhone = (detail) => {
      const label = detail.status === 'Phone placed' ? 'Reading' : detail.status;
      if (status.textContent !== label) status.textContent = label;
      platform.classList.toggle('locked', detail.status === 'Phone placed');
      outline.toggleAttribute('hidden', !detail.quad);
      if (detail.quad) outline.setAttribute('points', detail.quad.map((point) => point.join(',')).join(' '));
    };
    bus.on('phone.like', () => {
      platform.classList.add('phone-liked');
      setTimeout(() => platform.classList.remove('phone-liked'), 650);
    });
    bus.on('phone.status', showPhone);
    bus.on('phone.placed', () => showPhone({ status: 'Phone placed' }));
    bus.on('phone.lifted', () => showPhone({ status: 'Place phone' }));
    bus.on('guess', (g) => this.onGuess(g));
    // the small copy of the wall's face, for the take-home link (miniface.js)
    bus.on('face.kept', ({ url, mini = null, still = null }) => { this.mini = mini; this.tempPortrait = still || url; });
    bus.on('stage', (s) => {
      if (s.stage === 'wipe' && s.endedBy === 'erase') this.dropStill(); // erased: the phone's copy goes too
      if (s.stage === 'idle') { this.mini = null; this.still = null; this.tempPortrait = null; }
    });
    // The take-home page from this laptop (tools/serve.py), so a phone on the same Wi-Fi gets
    // the very face the wall shows (Charlie, Nov 30). Without that server, the public page.
    bus.on('say', ({ text }) => this.say(text));
  }

  say(text) {
    $('.caption', this.root).textContent = text;
    this.speak(text);
  }

  speak(text) {
    if (this.voice && text && 'speechSynthesis' in window) {
      this.bus.emit('narration', { playing: true });
      const ticket = this.narrationTicket = Symbol();
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text); u.rate = 0.85; u.pitch = 0.6;
      u.onend = u.onerror = () => {
        if (ticket === this.narrationTicket) this.bus.emit('narration', { playing: false });
      };
      speechSynthesis.speak(u);
    }
  }

  setBlend(v, caste) {
    this.eye?.morph?.(caste, v); // the face as points, when it's on (cloud.js)
    const t = $('.template', this.root);
    t.style.opacity = caste ? v : 0.15;
    t.style.backgroundImage = caste ? `url(${CONFIG.faces}/templates/${caste}.png)` : '';
    t.classList.toggle('has-face', !!caste);
    $('.meter i', this.root).style.width = `${v * 100}%`;
    $('.bval', this.root).textContent = `${Math.round(v * 100)}%`;
    $('.tname', this.root).textContent = caste ?? 'none';
  }

  onGuess(g) {
    $('.reel-count', this.root).textContent = g.signals.reels + ' of ' + STAGES.assessing.fullAtReels + ' read';
    const box = $('.guess', this.root);
    box.classList.remove('hidden');
    box.querySelectorAll('span').forEach((s) => {
      s.classList.toggle('on', s.dataset.c === g.caste);
      s.classList.toggle('near', g.close && s.dataset.c === g.runnerUp);
    });
    $('.gwhy', this.root).textContent = `${g.why}${g.close ? `, close to ${g.runnerUp}` : ''}`;
    // Own face first, shifting toward the guessed caste as reels add up.
    const progress = Math.min(g.signals.reels / STAGES.assessing.fullAtReels, 1);
    this.setBlend(FACE_BLEND[g.caste] * progress, g.caste);
  }

  onStage(s) {
    const r = this.root;
    r.dataset.stage = s.stage;
    r.dataset.outcome = s.outcome ? (s.outcome.to === 'Invalid' ? 'invalid' : s.outcome.passed ? 'pass' : 'down') : '';
    $('.stage-tag', r).textContent = s.stage === 'task' ? 'PROOF · TEST' : ACT[s.stage];
    if (s.line) this.say(s.line);
    const show = (sel, on) => $(sel, r).classList.toggle('hidden', !on);
    show('.mirror-bank', !['idle', 'reset', 'choice', 'debrief', 'wipe'].includes(s.stage));
    show('.phone-monitor', ['seen', 'consent', 'you', 'assessing'].includes(s.stage));
    show('.guess', s.stage === 'assessing' && !!s.guess);
    show('.task', s.stage === 'task');
    show('.choice', s.stage === 'choice');
    show('.debrief', s.stage === 'debrief');
    if (s.stage === 'debrief' && s.verdict) renderDebrief($('.session-summary', r), profilePayload(s));
    this.listener?.abort();
    this.voiceToken = Symbol();
    $('.listening', r).textContent = '';
    if (s.stage !== 'wipe') {
      this.pickupToken = null;
      clearInterval(this.renewPickup);
    }
    if (s.stage === 'choice') {
      const image = $('.choice img', r);
      image.hidden = !this.tempPortrait;
      if (this.tempPortrait) image.src = this.tempPortrait;
      this.listenForAnswer("choice", word => {
        if (!["yes", "no"].includes(word)) return false;
        this.bus.emit("portrait.choice", { keep: word === "yes" });
        return true;
      });
    } else $('.choice img', r).removeAttribute('src');
    $('.reel-count', r).textContent = ['you', 'assessing'].includes(s.stage) ? s.reels + ' of ' + STAGES.assessing.fullAtReels + ' read' : '';
    show('.proof', s.stage === 'proof');
    show('.caption', s.stage !== 'proof'); // the proof panel carries the spoken line
    show('.takeaway', s.stage === 'wipe' && !!s.outcome && (!s.endedBy || s.endedBy === 'erase')); // STOP keeps nothing, gives nothing; erasing the wall face still gives the profile
    if (['idle', 'seen', 'consent', 'you', 'wipe'].includes(s.stage)) this.setBlend(0, null);
    if (['sorted', 'task'].includes(s.stage)) this.setBlend(FACE_BLEND[s.verdict.caste], s.verdict.caste);
    if (s.stage === 'proof' && s.outcome) this.setBlend(FACE_BLEND[s.outcome.to], s.outcome.to);
    if (s.stage !== 'task' && this.unmount) { this.unmount(); this.unmount = null; clearInterval(this.clock); }
    if (s.stage === 'task') {
      this.mountTest(s);
      if (['Alpha','Beta','Delta'].includes(s.verdict.caste)) {
        this.listenForAnswer('task', word => {
          this.bus.emit('task.voice', { word });
          return false;
        });
      }
    }
    if (s.stage === 'debrief') this.listenForAnswer('debrief', word => {
      if (word !== 'continue') return false;
      this.bus.emit('debrief.continue');
      return true;
    });
    if (s.stage === 'proof' && s.outcome) this.proof(s.outcome);
    if (s.stage === 'wipe' && s.outcome && (!s.endedBy || s.endedBy === 'erase')) {
      if (s.endedBy === 'erase') { this.mini = null; this.tempPortrait = null; }
      if (this.tempPortrait) {
        $('.pickup-code', r).textContent = 'Preparing your profile…';
        $('.takeaway .qr', r).replaceChildren();
        $('.plink', r).removeAttribute('href');
        this.keepStill(this.tempPortrait).then(() => { if (this.last === s) this.takeaway(s); });
      } else this.takeaway(s);
    }
    this.last = s;
  }

  listenForAnswer(stage, answer) {
    const label = $('.listening', this.root);
    const token = this.voiceToken;
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    const prompt = stage === 'choice' ? 'Say Yes or No.' : stage === 'debrief' ? 'Say Continue.' : 'Say your answer.';
    label.textContent = prompt;
    if (!Recognition) return;
    const listen = () => {
      if (this.voiceToken !== token || this.root.dataset.stage !== stage) return;
      if (window.speechSynthesis?.speaking || window.speechSynthesis?.pending) return setTimeout(listen, 200);
      const recognition = this.listener = new Recognition();
      recognition.lang = 'en-US';
      recognition.onstart = () => { label.textContent = 'Listening. ' + prompt; };
      recognition.onresult = event => {
        const word = event.results[0][0].transcript.trim().toLowerCase().replace(/[.!?]$/, '');
        if (this.voiceToken === token) answer(word);
      };
      recognition.onerror = event => {
        if (event.error === 'no-speech') return;
        label.textContent = 'Use the on-screen controls.';
        recognition.onend = null;
      };
      recognition.onend = () => setTimeout(listen, 300);
      try { recognition.start(); } catch { label.textContent = 'Use the Yes or No buttons.'; }
    };
    setTimeout(listen, 300);
  }

  mountTest(s) {
    const caste = s.verdict.caste;
    const slot = $('.task-slot', this.root); slot.innerHTML = '';
    $('.task-name', this.root).textContent = `${caste} test`;
    let left = 30;
    const c = $('.task-clock', this.root); c.textContent = '30 s';
    this.clock = setInterval(() => { left--; c.textContent = `${Math.max(left, 0)} s`; }, 1000);
    const ctx = { favourite: s.favourite ?? 'your favourite', wallFaces: WALL_FACES, frames: this.eye?.frames() ?? [], resting: this.eye?.resting() ?? null };
    this.unmount = TESTS_UI[caste](slot, this.bus, (result) => this.bus.emit('task.done', result), ctx);
  }

  proof(o) {
    const verdict = o.passed ? `${o.to.toUpperCase()} CONFIRMED` : o.to === 'Invalid' ? 'INVALID. PLEASE LEAVE.' : `MOVED DOWN: ${o.from.toUpperCase()} TO ${o.to.toUpperCase()}`;
    $('.proof', this.root).innerHTML = `<small>PROOF</small><p></p><b></b>`;
    $('.proof p', this.root).textContent = o.proof;
    $('.proof b', this.root).textContent = verdict;
  }

  async pickupAddress() {
    const response = await fetch('/api/lan', { cache: 'no-store' });
    if (!response.ok) throw new Error('Could not read the Wi-Fi address');
    const { ip, port } = await response.json();
    if (!ip || ip.startsWith('127.') || ip === '0.0.0.0') throw new Error('Wi-Fi unavailable');
    return new URL('/pickup', `http://${ip}:${port}`);
  }

  async takeaway(s) {
    const offline = $('.offline-result', this.root);
    offline.open = false;
    const signals = s.verdict.signals;
    const result = [
      'Reel Life',
      'Profile: ' + (s.outcome?.to ?? s.verdict.caste),
      'Readable reels: ' + signals.reels,
      'Likes: ' + signals.likes,
      'Skip rate: ' + Math.round(signals.skipRate * 100) + '%',
    ].join('\n');
    $('.offline-qr', offline).innerHTML = qrSvg(result);
    const token = this.pickupToken = Symbol();
    const pickup = $('.pickup-code', this.root);
    const box = $('.takeaway .qr', this.root);
    const open = $('.plink', this.root);
    clearInterval(this.renewPickup);
    pickup.textContent = 'Preparing pickup code…';
    box.replaceChildren();
    open.removeAttribute('href');

    const show = (address, code) => {
      pickup.textContent = address.href + ' · Code ' + code;
      address.searchParams.set('code', code);
      if (open.href === address.href) return;
      const svg = qrSvg(address.href);
      box.innerHTML = svg;
      box.style.width = box.style.height = Math.max(176, qrCells(svg) * QR_PX) + 'px';
      open.href = address.href;
    };

    try {
      const address = await this.pickupAddress();
      if (this.pickupToken !== token) return;
      const id = this.still?.id ?? null;
      const base = new URL('profile.html', location.href);
      const profile = new URL(profileLink(s, base.href, id ? null : this.mini, id));
      if (s.endedBy === 'erase') profile.searchParams.set('text', '1');
      const response = await fetch('/api/pickup', { method: 'POST', body: profile.search + profile.hash });
      if (!response.ok) throw new Error('Could not create the pickup code');
      const { code } = await response.json();
      if (this.pickupToken !== token) return;
      show(address, code);
      this.renewPickup = setInterval(async () => {
        try {
          const currentAddress = await this.pickupAddress();
          const renewal = await fetch('/api/pickup/renew', { method: 'POST', body: code });
          if (this.pickupToken !== token) return;
          if (renewal.status === 404) void this.takeaway(s);
          else if (renewal.ok) show(currentAddress, code);
        } catch {
          if (this.pickupToken === token) {
            pickup.textContent = 'Waiting for the exhibit Wi-Fi…';
            box.replaceChildren();
            open.removeAttribute('href');
          }
        }
      }, 15000);
    } catch (error) {
      if (this.pickupToken === token) {
        pickup.textContent = error.message + ' · retrying';
        this.renewPickup = setTimeout(() => { if (this.pickupToken === token) void this.takeaway(s); }, 5000);
      }
    }
  }

  // The wall's face of the visitor, as a picture on this laptop for their phone (serve.py keeps
  // it under an unguessable id). A newer one (the proof's) replaces the verdict's.
  keepStill(dataUrl) {
    const before = this.still;
    const job = this.still = { id: null };
    return fetch(dataUrl).then((r) => r.blob())
      .then((b) => fetch('/api/portrait', { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: b }))
      .then((r) => (r.ok ? r.json() : null))
      .then((res) => {
        if (!res?.id) return;
        job.id = res.id;
        if (this.still !== job) return this.dropStill(job); // replaced meanwhile
        if (before?.id) this.dropStill(before);

      })
      .catch(() => {});
  }

  dropStill(job = this.still) {
    if (job === this.still) this.still = null;
    if (job?.id) fetch(`/api/portrait/${job.id}/delete`, { method: 'POST' }).catch(() => {});
  }
}
