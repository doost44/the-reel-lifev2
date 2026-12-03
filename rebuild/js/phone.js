import { spokenReelCategory } from './reel-audio.js';
import { PhoneTouch, startHandTracker } from './phone-touch.js';
import { HeartWatcher } from '../../web/js/eye/hearts.js';
import { reelCategory, reelContent } from './phone-reel.js';
import { Detector } from '../../web/js/eye/detector.js';

import { ReelSampler } from '../../web/js/eye/sampler.js';

import { Classifier } from '../../web/js/eye/classifier.js';

import { loadConfig, rootUrl } from '../../web/js/eye/config.js';



let runtime;

function openCv() {

  return runtime ??= new Promise((resolve, reject) => {

    const script = document.createElement('script');

    script.src = new URL('../../web/vendor/opencv/opencv.js', import.meta.url);

    script.onerror = () => reject(new Error('Could not load the phone detector.'));

    script.onload = () => {

      if (globalThis.cv?.Mat) resolve();

      else if (globalThis.cv) globalThis.cv.onRuntimeInitialized = () => resolve();

      else reject(new Error('The phone detector did not initialize.'));

    };

    document.head.append(script);

  });

}



export async function watchPhone(deviceId, bus, faceDeviceId, settings, save) {
  if (!deviceId) return;
  const editor = document.querySelector('.phone-preview');
  const editorVisible = () => editor && !editor.closest('[hidden]');
  const crop = document.querySelector('.phone-crop');
  const diagnostic = document.querySelector('.phone-diagnostic');
  const lock = document.querySelector('.phone-lock');
  const cornersButton = document.querySelector('.phone-corners');
  const instructions = document.querySelector('.corner-instructions');
  const calibration = settings.phoneCalibration?.device === deviceId
    ? settings.phoneCalibration : { device: deviceId };
  let stream, detector, frame, timer, heart, classifier, handTracker;
  let stopped = false, lastHandFrame = -Infinity;
  const touch = new PhoneTouch();
  let started = null, manualLike = false, heartLike = false;
  let lastTransition = -Infinity, lastCorrection = -Infinity;
  let stage = 'idle', busy = false;
  let reel = { samples: [], words: "" };
  const completed = [];
  let lastSample = -Infinity, lastHeart = -Infinity, lastResult = '';
  const active = () => stage === 'you' || stage === 'assessing';
  const status = (label, detail = {}) => bus.emit('phone.status', { status: label, ...detail });

  function reset(start = null) {
    started = start;
    manualLike = heartLike = false;
    reel = { samples: [], words: "" };
    lastSample = -Infinity;
    heart?.reset();
    crop?.getContext('2d').clearRect(0, 0, crop.width, crop.height);
  }

  function finish(end, transition) {
    if (!active() || started === null || end <= started) return false;
    const samples = reel.samples.filter(sample => sample.time < end - 0.08);
    completed.push({
      samples, spoken: spokenReelCategory(reel.words), watched: end - started, liked: manualLike || heartLike,
      transition, expires: performance.now() / 1000 + 7,
    });
    bus.emit('reel.reading');
    return true;
  }

  async function classify(sample) {
    busy = true;
    sample.pending = true;
    try {
      sample.vote = await classifier.classify(reelContent(sample.image));
    } catch (error) {
      console.error('Phone classification failed', error);
    } finally {
      sample.pending = false;
      sample.image = null;
      busy = false;
    }
  }

  function readReels(now) {
    while (completed.length) {
      const next = completed[0];
      const votes = next.samples.flatMap(sample => sample.vote ? [sample.vote] : []);
      const result = reelCategory(votes, next.samples.length, classifier.state, next.spoken);
      const remaining = next.samples.find(sample => sample.image && !sample.pending);
      const pending = next.samples.some(sample => sample.pending);
      if (!result.category && now < next.expires && (remaining || pending) && votes.length < 3 &&
          classifier.state !== 'failed') {
        if (remaining && !busy && classifier.state === 'ready') void classify(remaining);
        return;
      }
      completed.shift();
      lastResult = (result.category ?? result.reason) + ' · ' + votes.length + '/' + next.samples.length + ' frames read';
      bus.emit('reel.ended', { watched: next.watched, liked: next.liked, transition: next.transition, samples: next.samples.length, reads: votes.length, ...result });
    }
    if (!active() || busy || classifier.state !== 'ready') return;
    const sample = reel.samples.findLast(entry => entry.image && !entry.pending);
    if (sample) void classify(sample);
  }

  const offStage = bus.on('stage', (event) => {
    if (event.stage !== stage && event.stage !== 'assessing') {
      completed.length = 0;
      reset(event.stage === 'you' && detector?.present ? performance.now() / 1000 : null);
      lastResult = '';
      if (event.stage === 'you') lastTransition = lastCorrection = -Infinity;
    }
    stage = event.stage;
  });
  const offWords = bus.on('reel.words', ({ words }) => {
    if (active() && detector?.present && started !== null) reel.words = (reel.words + ' ' + words).slice(-650);
  });
  const offLike = bus.on('reel.liked', ({ source }) => {
    if (active() && started !== null && source !== 'heart') manualLike = true;
  });

  const offCorrection = bus.on('operator.swipe', request => {
    if (!active() || !detector?.present || !classifier || started === null) return;
    request.handled = true;
    const now = performance.now() / 1000;
    if (now - lastTransition < 0.8) return;
    const end = detector.run?.start > started ? detector.run.start : now;
    if (!finish(end, Symbol('operator swipe'))) return;
    lastTransition = lastCorrection = now;
    detector.run = null;
    detector.previous = null;
    detector.landedAt = now;
    reset(now);
    bus.emit('reel.swiped');
  });

  function stop(label) {
    stopped = true;
    handTracker?.close();
    handTracker = null;
    reset();
    completed.length = 0;
    clearInterval(timer);
    offStage();
    offLike();
    offWords();
    offCorrection();
    if (classifier) {
      void classifier.loading?.finally(() => classifier.worker?.terminate());
    }
    frame?.delete();
    detector?.dispose();
    stream?.getTracks().forEach(track => track.stop());
    if (detector?.present) bus.emit('phone.lifted');
    if (lock) lock.onclick = cornersButton.onclick = editor.onclick = null;
    bus.emit('phone.preview', {});
    status(label);
  }

  try {
    if (deviceId === faceDeviceId) throw new Error('Assign a different camera to the phone.');
    status('Connecting');
    const c270 = /\bc270\b/i.test(settings.phoneLabel || '');
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { deviceId: { exact: deviceId }, width: { ideal: c270 ? 640 : 720 }, height: { ideal: 480 }, frameRate: { ideal: c270 ? 30 : 60 } },
    });
    const video = document.createElement('video');
    Object.assign(video, { muted: true, playsInline: true, srcObject: stream });
    const [config] = await Promise.all([loadConfig(), openCv(), video.play()]);
    const canvas = new OffscreenCanvas(video.videoWidth, video.videoHeight);
    bus.emit('phone.preview', { stream, width: canvas.width, height: canvas.height });
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    frame = new cv.Mat(canvas.height, canvas.width, cv.CV_8UC4);
    const rotate = settings.phoneRotation ?? config.detection.rotate;
    const sampler = new ReelSampler(config.reel_face, rotate, () => {});
    classifier = new Classifier(config.classifier, rootUrl);
    classifier.load();
    detector = new Detector({ ...config.detection, rotate, min_area: Math.max(config.detection.min_area, 0.022), confirm_swipe: true, track_clipped: true, prefer_center: true, caption_transitions: true, settle_frames: 2, swipe_travel: 0.30, min_follow_through: 0.06, max_swipe_seconds: 0.65, lift_seconds: 1.25 });
    detector.lock(calibration.zone ?? null);
    heart = new HeartWatcher(config.hearts);
    heart.setButton([0.90, 0.51]);
    startHandTracker().then(tracker => {
      if (stopped) tracker.close();
      else handTracker = tracker;
    }).catch(error => console.warn('Hand tracking unavailable', error));
    const handFrame = document.createElement('canvas');
    handFrame.width = Math.min(480, canvas.width);
    handFrame.height = Math.round(canvas.height * handFrame.width / canvas.width);
    const handPicture = handFrame.getContext('2d');
    function trackHand(now) {
      if (!handTracker || !detector.quad || !active() || now - lastHandFrame < 0.067) return;
      lastHandFrame = now;
      try {
        handPicture.drawImage(video, 0, 0, handFrame.width, handFrame.height);
        const hands = handTracker.detectForVideo(handFrame, now * 1000).landmarks;
        touch.update(hands, detector.quad, rotate, [canvas.width, canvas.height], now);
      } catch (error) {
        handTracker.close();
        handTracker = null;
        console.warn('Hand tracking interrupted', error);
      }
    }

    function updateControls() {
      lock.textContent = calibration.zone ? 'Unlock phone area' : 'Lock phone area';
      lock.disabled = !calibration.zone && (!detector.present || !detector.quadFound);
    }
    function storeCalibration() {
      settings.phoneCalibration = calibration;
      save();
      updateControls();
    }
    let corners = null;
    if (editor) {
      editor.width = canvas.width;
      editor.height = canvas.height;
      updateControls();
      cornersButton.onclick = () => {
        corners = corners ? null : [];
        instructions.textContent = corners ? 'Click the phone screen’s top-left, top-right, bottom-right, then bottom-left corner.' : '';
      };
      editor.onclick = event => {
        if (!corners) return;
        const rect = editor.getBoundingClientRect();
        corners.push([(event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height]);
        if (corners.length < 4) {
          instructions.textContent = 'Next corner · ' + ['top-left', 'top-right', 'bottom-right', 'bottom-left'][corners.length];
          return;
        }
        const edges = corners.map(([x,y], i) => [corners[(i+1)%4][0]-x, corners[(i+1)%4][1]-y]);
        const convex = edges.every(([x,y], i) => x*edges[(i+1)%4][1]-y*edges[(i+1)%4][0] > 0.005);
        if (convex) {
          calibration.zone = corners;
          detector.lock(corners);
          reset(active() && detector.present ? performance.now() / 1000 : null);
          storeCalibration();
        }
        corners = null;
        instructions.textContent = convex ? 'Phone area saved.' : 'Corners must enclose the screen in clockwise order. Try again.';
      };
      lock.onclick = () => {
        calibration.zone = calibration.zone ? null : detector.zoneFromQuad([canvas.width, canvas.height]);
        detector.lock(calibration.zone);
        reset(active() && detector.present ? performance.now() / 1000 : null);
        storeCalibration();
      };
    }

    function sample(now) {
      lastSample = now;
      sampler.takeStill(frame, detector.quad, now);
      const image = sampler.stills.at(-1)?.[1];
      sampler.clear();
      if (!image) return;
      if (active()) {
        reel.samples.push({ image, time: now });
        if (reel.samples.length > 5) {
          const obsolete = reel.samples.findIndex(entry => !entry.pending && !entry.vote);
          reel.samples.splice(obsolete >= 0 ? obsolete : 0, 1);
        }
      }
      if (crop && editorVisible()) {
        const drawing = crop.getContext('2d');
        drawing.putImageData(image, 0, 0);
        if (heart.button) {
          drawing.strokeStyle = '#fff';
          drawing.lineWidth = 2;
          drawing.strokeRect(heart.button[0] * crop.width - 10, heart.button[1] * crop.height - 10, 20, 20);
        }
      }

    }

    let lastFrame = -1, lastReadout = -Infinity;
    status('Place phone');
    stream.getVideoTracks()[0].addEventListener('ended', () => stop('Camera disconnected'), { once: true });
    timer = setInterval(() => {
      if (active()) readReels(performance.now() / 1000);
      if (video.readyState < 2 || video.currentTime === lastFrame) return;
      lastFrame = video.currentTime;
      const now = performance.now() / 1000;
      try {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        frame.data.set(ctx.getImageData(0, 0, canvas.width, canvas.height).data);
        trackHand(now);
        detector.fingerAt = touch.nearAt;
        detector.dragAt = touch.dragAt;
        for (const event of detector.process(frame, now)) {
          if (event.type === 'phone') {
            reset(event.present ? now : null);
            bus.emit(event.present ? 'phone.placed' : 'phone.lifted');
          } else if (event.type === 'swipe' && detector.present && active()) {
            if (event.t < lastCorrection + 0.8 || !finish(event.t, Symbol('phone transition'))) continue;
            lastTransition = now;
            reset(now);
            bus.emit('reel.swiped');
          }
        }
        const stableOutline = detector.quad && (detector.quadFound || now - (detector.lostSince ?? now) < 0.4);
        const steady = detector.present && detector.stable && stableOutline && detector.run === null;
        if (active() && heart.button && now - lastHeart >= 0.05) {
          lastHeart = now;
          if (!steady) { heart.reading = null; heart.count = 0; }
          else if (heart.drifted(detector.quad)) heart.reset();
          for (const event of heart.process(frame, steady ? detector.quad : null, rotate, now, steady, detector.landedAt, now - touch.tapAt < 0.65)) {
            heartLike = event.type === 'like';
            bus.emit('phone.' + event.type);
            if (heartLike && !manualLike) bus.emit('reel.liked', { source: 'heart' });
          }
        }
        if (steady && (editorVisible() || active()) && now - (started ?? detector.landedAt ?? now) > 0.24 && now - lastSample >= 0.48) sample(now);
        if (now - lastReadout < 0.1) return;
        lastReadout = now;
        const quad = detector.zoneFromQuad([canvas.width, canvas.height]);
        const votes = reel.samples.flatMap(sample => sample.vote ? [sample.vote] : []);
        if (editorVisible()) {
          const preview = editor.getContext('2d');
          preview.drawImage(video, 0, 0, editor.width, editor.height);
          if (quad) {
            preview.beginPath();
            quad.forEach(([x, y], i) => preview[i ? 'lineTo' : 'moveTo'](x * editor.width, y * editor.height));
            preview.closePath();
            preview.strokeStyle = 'white';
            preview.stroke();
          }
          diagnostic.textContent = [
            video.videoWidth + '×' + video.videoHeight, detector.swipes + ' swipes', completed.length ? completed.length + ' queued' : '', detector.visible ? 'screen visible' : 'screen lost',
            classifier.state === 'ready' ? votes.length + ' samples' : 'classifier ' + classifier.state,
            votes.at(-1)?.guess && votes.at(-1).guess + ' ' + Math.round(votes.at(-1).confidence * 100) + '%',
            heart.button ? 'heart ' + (heart.state ?? 'learning') + (steady ? ' (' + Math.round(heart.share * 100) + '% red)' : ' (paused)') : 'like position unset',
            handTracker ? now - touch.dragAt < 0.45 ? 'finger drag' : now - touch.nearAt < 0.25 ? 'finger on screen' : 'hand tracker ready' : 'hand tracker unavailable',
            heartLike ? 'current reel liked' : '', lastResult,
          ].filter(Boolean).join(' / ');
          updateControls();
        }
        const label = !detector.present ? 'Place phone' : !detector.visible ? 'Adjust phone into the outline' : 'Phone placed';
        status(label, {
          quad: quad?.map(([x, y]) => [100 * x, 100 * y]),
        });
      } catch (error) {
        console.error('Phone tracking failed', error);
        stop('Tracking interrupted');
      }
    }, 17);
  } catch (error) {
    console.error('Phone camera could not start', error);
    stop(error.name === 'NotAllowedError' ? 'Camera permission needed' : 'Check phone camera');
  }
}

export async function mountCameraSettings(root, settings, save) {

  const media = navigator.mediaDevices;

  const face = root.querySelector('.face-camera');

  const phone = root.querySelector('.phone-camera');

  const note = root.querySelector('.camera-note');

  function fill(select, cameras, selected, fallback) {

    select.replaceChildren(new Option(fallback, ''));

    for (const [index, camera] of cameras.entries()) {

      select.append(new Option(camera.label || `Camera ${index + 1}`, camera.deviceId));

    }

    if (selected && !cameras.some(({ deviceId }) => deviceId === selected)) {

      select.append(new Option('Saved camera (unavailable)', selected));

    }

    select.value = selected || '';

  }

  async function refresh() {

    try {

      const cameras = (await media.enumerateDevices()).filter((d) => d.kind === 'videoinput' && d.deviceId);

      fill(face, cameras, settings.faceCamera, 'Default camera');

      fill(phone, cameras, settings.phoneCamera, 'Off');

      note.textContent = cameras.length ? cameras.map(d => d.label || 'Unnamed camera').join(' / ') : 'Allow webcam access, then refresh.';

    } catch {

      note.textContent = 'Camera list unavailable.';

    }

  }

  function saveCameras() {

    if (face.value && face.value === phone.value) {

      note.textContent = 'Choose a different camera for each view.';

      return;

    }

    settings.faceCamera = face.value;

    settings.phoneCamera = phone.value;
    settings.phoneOff = !phone.value;
    settings.phoneLabel = phone.value ? phone.selectedOptions[0].textContent : '';
    settings.faceLabel = face.value ? face.selectedOptions[0].textContent : '';

    save();

    note.textContent = 'Saved. Restart cameras to apply.';

  }

  face.onchange = phone.onchange = saveCameras;

  root.querySelector('.camera-refresh').onclick = refresh;

  root.querySelector('.camera-apply').onclick = () => location.reload();
  const rotation = root.querySelector('.phone-rotation');
  rotation.value = String(settings.phoneRotation ?? 0);
  rotation.onchange = () => {
    settings.phoneRotation = Number(rotation.value);
    save();
    note.textContent = 'Saved. Restart cameras to apply rotation.';
  };

  media?.addEventListener('devicechange', refresh);

  root.addEventListener('camera-roles-ready', refresh);
  await refresh();

}

