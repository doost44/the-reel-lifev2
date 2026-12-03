// The visit in three acts (Engage, Result, Proof), then the wipe. Each stage's
// line and hold. {caste}, {line}, {test}, {proof} fill in. Lines are drafts.
export const STAGES = {
  // Engage
  idle:     { say: 'Place your phone face up in the marked area. Scroll your feed. I will assign you a role after I read 15 reels or two minutes pass. You choose whether your portrait stays on the wall.' },
  seen:     { say: 'I see you. You have not been sorted.', hold: 4 },
  consent:  { say: 'Place your phone face up in the marked area.' },
  you:      { say: 'Scroll when you are ready. Pause briefly on each reel so I can read it.', patience: 25, nudge: 'Adjust your phone until the screen outline appears, then scroll.' },
  assessing:{ say: '', fullAtReels: 15, fullAtSeconds: 120 },
  // Result
  sorted:   { say: 'You have been sorted. Please stop scrolling. You are {caste}.', hold: 5 },
  // Proof
  task:     { say: '{test}', limit: 30 },
  proof:    { say: '{proof}', hold: 6 },
  // The wipe (the take-home QR shows here)
  // The wall keeps the visitor unless they press STOP here (Charlie, Nov 30).
  choice: { say: "May we use your session data for this exhibit and keep your portrait on the wall?" },
  debrief: { say: "Here is what I inferred from your session." },
  wipe:     { say: 'Take your exhibit profile. Join the exhibit Wi-Fi and scan the code or enter the pickup code.', hold: 12,
              stop: 'Session ended.', left: 'Leave. You were nearly sorted. Nothing kept.',
              erase: 'Take your exhibit profile. Join the exhibit Wi-Fi and scan the code or enter the pickup code.' },
  reset:    { say: '', hold: 3 },
};

// The machine's claim about each caste, said at the verdict.
export const CONDITIONING = {
  Alpha: 'You are the most intelligent viewer in the room. Prove it.',
  Beta: 'You are reliable. Prove you are human.',
  Gamma: 'You are perceptive. Show me.',
  Delta: 'You are impulsive. Wait.',
  Epsilon: 'You will not be tested. You will be averaged.',
};

// The instruction each test opens with.
export const TESTS = {
  Alpha: 'Complete the pattern. Turn toward your answer. LIKE to confirm.',
  Beta: 'Select every image where this person looks interested.',
  Gamma: 'React when asked.',
  Delta: 'One reel now, or two if you wait fifteen seconds.',
  Epsilon: 'Hold still.',
};

export const LEAVE = {
  gone: 10,       // nobody seen this long (before the phone is down): back to idle
  lifted: 10,     // phone off the platform this long during a visit: it ends early
};

export const ORDER = ['idle', 'seen', 'consent', 'you', 'assessing', 'sorted', 'task', 'proof', 'choice', 'debrief', 'wipe', 'reset'];
