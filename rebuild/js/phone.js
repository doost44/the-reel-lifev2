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
  const crop = document.querySelector('.phone-crop');
  const diagnostic = document.querySelector('.phone-diagnostic');
  const lock = document.querySelector('.phone-lock');
  const setHeart = document.querySelector('.phone-heart');
  const calibration = settings.phoneCalibration?.device === deviceId
    ? settings.phoneCalibration : { device: deviceId };
  let stream, detector, frame, timer, heart, classifier;
  let started = null, manualLike = false, heartLike = false;
  let stage = 'idle', generation = 0, busy = false, votes = [], frames = 0;
  let lastSample = -Infinity, lastHeart = -Infinity, lastResult = '';
  let pickingHeart = false;
  const active = () => stage === 'you' || stage === 'assessing';
  const status = (label, detail = {}) => bus.emit('phone.status', { status: label, ...detail });

  function reset(start = null) {
    generation++;
    started = start;
    manualLike = heartLike = false;
    frames = 0;
    votes = [];
    lastSample = -Infinity;
    heart?.reset();
    crop?.getContext('2d').clearRect(0, 0, crop.width, crop.height);
  }

  function finish(end) {
    if (!active() || started === null || end - started < 0.45) return;
    const result = reelCategory(votes.filter(v => v.time < end - 0.1), frames, classifier.state);
    lastResult = result.category ?? result.reason;
    bus.emit('reel.ended', { watched: end - started, liked: manualLike || heartLike, ...result });
  }

  async function classify(image, token, time) {
    busy = true;
    try {
      const verdict = await classifier.classify(reelContent(image));
      if (generation === token) votes.push({ ...verdict, time });
    } catch (error) {
      console.error('Phone classification failed', error);
    } finally {
      busy = false;
    }
  }

  const offStage = bus.on('stage', (event) => {
    if (event.stage !== stage && event.stage !== 'assessing') {
      reset(event.stage === 'you' && detector?.present ? performance.now() / 1000 : null);
      lastResult = '';
    }
    stage = event.stage;
  });
  const offLike = bus.on('reel.liked', ({ source }) => {
    if (active() && started !== null && source !== 'heart') manualLike = true;
  });

  function stop(label) {
    reset();
    clearInterval(timer);
    offStage();
    offLike();
    if (classifier) {
      void classifier.loading?.finally(() => classifier.worker?.terminate());
    }
    frame?.delete();
    detector?.dispose();
    stream?.getTracks().forEach(track => track.stop());
    if (detector?.present) bus.emit('phone.lifted');
    if (lock) lock.onclick = setHeart.onclick = crop.onclick = null;
    status(label);
  }

  try {
    if (deviceId === faceDeviceId) throw new Error('Assign a different camera to the phone.');
    status('Connecting');
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { deviceId: { exact: deviceId }, width: { ideal: 720 }, height: { ideal: 480 }, frameRate: { ideal: 60 } },
    });
    const video = document.createElement('video');
    Object.assign(video, { muted: true, playsInline: true, srcObject: stream });
    const [config] = await Promise.all([loadConfig(), openCv(), video.play()]);
    const canvas = new OffscreenCanvas(video.videoWidth, video.videoHeight);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    frame = new cv.Mat(canvas.height, canvas.width, cv.CV_8UC4);
    const sampler = new ReelSampler(config.reel_face, config.detection.rotate, () => {});
    classifier = new Classifier(config.classifier, rootUrl);
    classifier.load();
    detector = new Detector({ ...config.detection, confirm_swipe: true, lift_seconds: 1.25 });
    detector.lock(calibration.zone ?? null);
    heart = new HeartWatcher(config.hearts);
    heart.setButton(calibration.heart);

    function updateControls() {
      lock.textContent = calibration.zone ? 'Unlock phone area' : 'Lock phone area';
      setHeart.textContent = pickingHeart ? 'Click the heart in the crop'
        : calibration.heart ? 'Move like position' : 'Set like position';
      lock.disabled = !calibration.zone && (!detector.present || !detector.quadFound);
      setHeart.disabled = !detector.present || !frames;
    }
    function storeCalibration() {
      settings.phoneCalibration = calibration;
      save();
      updateControls();
    }
    if (editor) {
      updateControls();
      lock.onclick = () => {
        calibration.zone = calibration.zone ? null : detector.zoneFromQuad([canvas.width, canvas.height]);
        detector.lock(calibration.zone);
        reset(active() && detector.present ? performance.now() / 1000 : null);
        storeCalibration();
      };
      setHeart.onclick = () => { pickingHeart = !pickingHeart; updateControls(); };
      crop.onclick = (event) => {
        if (!pickingHeart || !detector.present || !detector.visible || !frames) return;
        const rect = crop.getBoundingClientRect();
        calibration.heart = [(event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height];
        heart.setButton(calibration.heart);
        pickingHeart = false;
        storeCalibration();
      };
    }

    function sample(now) {
      lastSample = now;
      sampler.takeStill(frame, detector.quad, now);
      const image = sampler.stills.at(-1)?.[1];
      sampler.clear();
      if (!image) return;
      frames++;
      if (crop) {
        const drawing = crop.getContext('2d');
        drawing.putImageData(image, 0, 0);
        if (heart.button) {
          drawing.strokeStyle = '#fff';
          drawing.lineWidth = 2;
          drawing.strokeRect(heart.button[0] * crop.width - 10, heart.button[1] * crop.height - 10, 20, 20);
        }
      }
      if (active() && !busy && classifier.state === 'ready' && votes.length < 40) classify(image, generation, now);
    }

    let lastFrame = -1, lastReadout = -Infinity;
    status('Place phone');
    stream.getVideoTracks()[0].addEventListener('ended', () => stop('Camera disconnected'), { once: true });
    timer = setInterval(() => {
      if (video.readyState < 2 || video.currentTime === lastFrame) return;
      lastFrame = video.currentTime;
      const now = performance.now() / 1000;
      try {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        frame.data.set(ctx.getImageData(0, 0, canvas.width, canvas.height).data);
        for (const event of detector.process(frame, now)) {
          if (event.type === 'phone') {
            if (!event.present) finish(detector.hiddenSince ?? now);
            reset(event.present ? now : null);
            bus.emit(event.present ? 'phone.placed' : 'phone.lifted');
          } else if (event.type === 'swipe' && detector.present) {
            finish(event.t);
            reset(now);
            bus.emit('reel.swiped');
          }
        }
        const steady = detector.present && detector.visible && detector.quadFound && detector.run === null;
        if (active() && heart.button && now - lastHeart >= 0.05) {
          lastHeart = now;
          if (!steady) { heart.reading = null; heart.count = 0; }
          else if (heart.drifted(detector.quad)) heart.reset();
          for (const event of heart.process(frame, steady ? detector.quad : null, config.detection.rotate, now, steady, detector.landedAt)) {
            heartLike = event.type === 'like';
            bus.emit('phone.' + event.type);
            if (heartLike && !manualLike) bus.emit('reel.liked', { source: 'heart' });
          }
        }
        if (steady && (editor || active()) && now - (started ?? detector.landedAt ?? now) > 0.35 && now - lastSample >= 0.65) sample(now);
        if (now - lastReadout < 0.1) return;
        lastReadout = now;
        const quad = detector.zoneFromQuad([canvas.width, canvas.height]);
        if (editor) {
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
            detector.swipes + ' swipes', detector.visible ? 'screen visible' : 'screen lost',
            classifier.state === 'ready' ? votes.length + ' samples' : 'classifier ' + classifier.state,
            votes.at(-1)?.guess && votes.at(-1).guess + ' ' + Math.round(votes.at(-1).confidence * 100) + '%',
            heart.button ? 'heart ' + (heart.state ?? 'learning') : 'like position unset', lastResult,
          ].filter(Boolean).join(' / ');
          updateControls();
        }
        const label = !detector.present ? 'Place phone' : !detector.visible ? 'Hold phone in place' : 'Phone placed';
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

      note.textContent = cameras.length ? '' : 'Allow webcam access, then refresh.';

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

    save();

    note.textContent = 'Saved. Restart cameras to apply.';

  }

  face.onchange = phone.onchange = saveCameras;

  root.querySelector('.camera-refresh').onclick = refresh;

  root.querySelector('.camera-apply').onclick = () => location.reload();

  media?.addEventListener('devicechange', refresh);

  await refresh();

}

