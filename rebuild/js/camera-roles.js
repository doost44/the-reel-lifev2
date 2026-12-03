export const isLogitech = label => /logitech|\blogi\b|\b046d\b|\bbrio\b|\bc(?:270|310|505|615|920|922|925|930)\w*\b/i.test(label);

export function cameraRoles(devices, settings) {
  const cameras = devices.filter(device => device.kind === 'videoinput' && device.deviceId);
  function saved(role) {
    const id = settings[role + 'Camera'];
    if (!id) return null;
    const exact = cameras.find(camera => camera.deviceId === id);
    if (exact) return exact;
    const matches = cameras.filter(camera => camera.label && camera.label === settings[role + 'Label']);
    return matches.length === 1 ? matches[0] : null;
  }
  let face = saved('face');
  let phone = saved('phone');
  if (!phone && !settings.phoneCamera && !settings.phoneOff && cameras.length >= 2) {
    const candidates = cameras.filter(camera => camera !== face && isLogitech(camera.label));
    if (candidates.length === 1) phone = candidates[0];
  }
  if (!face && !settings.faceCamera) face = cameras.find(camera => camera !== phone);
  return { face, phone };
}
