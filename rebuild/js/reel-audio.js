const LISTEN = { langs: ['en-US'], processLocally: true };
const TERMS = {
  Food: /\b(recipe|ingredients|oven|baking|cookbook|stir|teaspoon|tablespoon|marinate|simmer|parmesan)\b/g,
  'Beauty / fashion': /\b(makeup|concealer|mascara|skincare|outfit|foundation|lipstick|wardrobe|fashion)\b/g,
  'Money / luxury': /\b(investment|stocks|finance|luxury|mortgage|portfolio|millionaire|dividend|designer)\b/g,
  'Comedy / memes': /\b(punchline|comedy|comedian|skit|prank|standup|meme)\b/g,
  'Pets / cute': /\b(puppy|dog|kitten|cat|veterinarian|grooming|leash|adopted|pet)\b/g,
  'Fitness / sport': /\b(workout|reps|repetitions|squat|deadlift|training|tournament|fitness|playoffs|goalkeeper)\b/g,
  'Outrage / news': /\b(election|headline|government|breaking news|investigation|parliament|senate|president|reporter)\b/g,
  'Travel / scenery': /\b(flight|airport|itinerary|tourism|destination|hiking|road trip|landscape|passport)\b/g,
  'Music / dance': /\b(guitar|choreography|dancer|album|melody|chorus|concert|rhythm|songwriter|orchestra)\b/g,
};

export function spokenReelCategory(words) {
  const ranked = Object.entries(TERMS).map(([category, pattern]) =>
    [category, new Set(words.toLowerCase().match(pattern) ?? []).size])
    .sort((a,b) => b[1] - a[1]);
  return ranked[0][1] >= 2 && ranked[0][1] > ranked[1][1] ? ranked[0][0] : null;
}

export function mountReelAudio(bus, settings, save, button, label) {
  const Recognition = window.SpeechRecognition;
  let reading = false, speaking = false, ready = false, current, retry, blocked = false;
  const report = text => { label.textContent = text; bus.emit('phone.audio.status', { text }); };
  function stop() {
    clearTimeout(retry);
    const old = current;
    current = null;
    old?.abort();
  }
  function listen() {
    if (!ready || !reading || speaking || blocked || current || !settings.reelAudio) return;
    const listener = new Recognition();
    if (!('processLocally' in listener)) return;
    current = listener;
    listener.processLocally = true;
    listener.lang = 'en-US';
    listener.continuous = true;
    listener.onresult = event => {
      if (current !== listener || !reading || speaking) return;
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const line = event.results[i];
        if (line.isFinal) bus.emit('reel.words', { words: line[0].transcript });
      }
    };
    listener.onerror = event => {
      if (current !== listener || ['no-speech', 'aborted'].includes(event.error)) return;
      blocked = true;
      report('Reel audio unavailable · ' + event.error);
    };
    listener.onend = () => {
      if (current !== listener) return;
      current = null;
      retry = setTimeout(listen, 250);
    };
    try { listener.start(); }
    catch { current = null; blocked = true; report('Reel audio could not start'); }
  }

  bus.on('stage', ({stage}) => {
    reading = stage === 'you' || stage === 'assessing';
    if (reading) listen();
    else stop();
  });
  bus.on('narration', ({playing}) => {
    speaking = playing;
    if (playing) stop();
    else listen();
  });
  bus.on('reel.swiped', () => {
    if (!current) return;
    stop();
    retry = setTimeout(listen, 150);
  });
  if (!Recognition?.available) {
    button.disabled = true;
    report('Local reel audio unavailable in this browser');
    return;
  }
  function update() {
    button.textContent = settings.reelAudio ? 'Turn off reel audio' : 'Enable local reel audio';
    report(settings.reelAudio ? (ready ? 'Local reel audio enabled' : 'Local English pack needed') : 'Reel audio off');
  }
  Recognition.available(LISTEN).then(state => { ready = state === 'available'; update(); listen(); }).catch(() => report('Local reel audio unavailable'));
  button.onclick = async () => {
    if (settings.reelAudio && ready) {
      settings.reelAudio = false;
      stop(); save(); update();
      return;
    }
    button.disabled = true;
    try {
      ready = await Recognition.available(LISTEN) === 'available' ||
        (typeof Recognition.install === 'function' && await Recognition.install(LISTEN));
      settings.reelAudio = ready;
      blocked = false;
      save(); update(); listen();
    } catch {
      report('Could not enable local reel audio');
    } finally {
      button.disabled = false;
    }
  };
}
