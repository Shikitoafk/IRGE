'use strict';

(() => {
 const radians = degrees => degrees * Math.PI / 180;
 const canvas = (width, height) => Object.assign(document.createElement('canvas'), {width, height});
 const limit = (number, min, max) => Math.min(max, Math.max(min, number));

 function pixels(image, width, height) {
  const ctx = canvas(width, height).getContext('2d', {willReadFrequently: true});
  ctx.drawImage(image, 0, 0, width, height);
  return ctx.getImageData(0, 0, width, height);
 }

 function calibration(image, plan, placement, geometryHash, assetVersion) {
  const p = placement;
  const width = image.naturalWidth, height = image.naturalHeight;
  const horizon = p.horizon / 100, x = p.x / 100, y = limit(p.y, p.horizon + 7, 97) / 100;
  const horizontal = Math.tan(radians(p.lens / 2)), vertical = horizontal * height / width;
  const pitch = -Math.atan((.5 - horizon) * 2 * vertical), roll = radians(p.roll);
  const verticalRay = (x - .5) * 2 * horizontal * Math.sin(roll) + (.5 - y) * 2 * vertical * Math.cos(roll);
  const descent = -(verticalRay * Math.cos(pitch) + Math.sin(pitch));
  if (descent <= .025) throw Error('Переместите основание дома ниже линии горизонта.');
  const distance = Math.hypot(plan.width, plan.depth) / (2 * horizontal * p.scale * .0055);
  const eye = distance * descent;
  if (eye < .15 || eye > 100) throw Error('Уточните масштаб и положение дома на фото.');
  return {
   geometryHash, assetVersion, image: {width, height},
   camera: {hfovDeg: p.lens, horizon, rollDeg: p.roll, height: eye},
   house: {anchor: [x, y], headingDeg: p.angle},
   sun: {azimuthDeg: 90 - p.sun, elevationDeg: p.elevation, shadowRatio: .92 - .8 * p.shadow / 100,
    discDeg: .5 + 9 * p.softness / 100, kelvin: limit(5600 - 25 * p.warmth, 3000, 9000)},
   sky: IRGESiteMontageHQ.measure(pixels(image, 192, 128), horizon)
  };
 }

 async function loadLayer(bytes, width, height) {
  const image = new Image();
  image.src = 'data:image/png;base64,' + bytes;
  await image.decode();
  if (image.naturalWidth !== width || image.naturalHeight !== height) {
   throw Error('Размеры слоёв не совпали с фотографией.');
  }
  return pixels(image, width, height);
 }

 function maskFrom(snapshot, width, height) {
  const mask = snapshot.mask(width, height);
  if (!mask) return null;
  for (let i = 0; i < mask.data.length; i += 4) mask.data[i] = mask.data[i + 3];
  return mask;
 }

 async function exportImage(snapshot, signal) {
  const { image, plan, placement, geometryHash, assetVersion } = snapshot;
  const parameters = calibration(image, plan, placement, geometryHash, assetVersion);
  const response = await fetch('/api/site-montage', {
   method: 'POST', headers: {'content-type': 'application/json'},
   body: JSON.stringify(parameters), cache: 'no-store', signal
  });
  if (response.status === 409) throw Error('Не удалось начать экспорт. Подождите или обновите модель.');
  if (!response.ok) throw Error('Детальный экспорт недоступен. Можно сохранить обычный PNG.');
  const result = await response.json();
  const {width, height} = result;
  if (result.geometryHash !== geometryHash || result.assetVersion !== assetVersion ||
      !Number.isInteger(width) || !Number.isInteger(height) || Math.min(width, height) < 16 ||
      Math.max(width, height) > 2400 || !Number.isFinite(result.whiteGround)) {
   throw Error('Версия дома для экспорта изменилась.');
  }
  const [house, shadow] = await Promise.all([
   loadLayer(result.house, width, height), loadLayer(result.shadow, width, height)
  ]);
  signal.throwIfAborted();
  if (image.src !== snapshot.photoSrc) throw Error('Фото изменилось. Запустите экспорт снова.');
  const source = pixels(image, width, height);
  const options = {
   reference: {whiteGround: result.whiteGround},
   horizon: parameters.camera.horizon, eye: parameters.camera.height,
   groundAlbedo: .22 / (2 ** placement.exposure)
  };
  const mask = maskFrom(snapshot, width, height);
  const {image: composed} = IRGESiteMontageHQ.compose(source, house, shadow, mask, options);
  const output = canvas(width, height);
  output.getContext('2d').putImageData(composed, 0, 0);
  return new Promise(resolve => output.toBlob(resolve, 'image/png'));
 }

 function install({dialog, save, status, snapshot}) {
  if (!window.IRGESiteMontageHQ) return;
  const action = document.createElement('button');
  action.type = 'button';
  action.className = 'plain';
  action.id = 'siteSaveDetailed';
  action.textContent = 'Детальный PNG';
  save.after(action);
  let controller;
  const update = () => {
   const ready = dialog.dataset.montageState === 'ready' && Boolean(dialog.dataset.assetVersion);
   action.disabled = !ready || Boolean(controller);
   if (!ready) controller?.abort();
  };
  new MutationObserver(update).observe(dialog, {attributes: true, attributeFilter: ['data-montage-state', 'data-asset-version']});
  dialog.addEventListener('close', () => controller?.abort());
  update();
  action.addEventListener('click', async () => {
   const current = snapshot();
   if (controller || !current) return;
   controller = new AbortController();
   const {signal} = controller;
   update();
   status.textContent = 'Готовим детальный фотомонтаж. Это может занять несколько минут.';
   try {
    const blob = await exportImage(current, signal);
    const latest = snapshot();
    if (latest?.assetVersion !== current.assetVersion || latest?.image.src !== current.photoSrc) {
     throw Error('Фото или проект изменились. Запустите экспорт снова.');
    }
    if (!blob) throw Error('Не удалось сохранить PNG.');
    signal.throwIfAborted();
    const uri = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = uri;
    link.download = 'IRGE-site-detailed-' + current.geometryHash.slice(0, 12) + '.png';
    link.click();
    setTimeout(() => URL.revokeObjectURL(uri), 3000);
    status.textContent = 'Детальный фотомонтаж готов.';
   } catch (error) {
    if (!signal.aborted) status.textContent = error.message || 'Не удалось завершить фотомонтаж.';
   } finally {
    controller = null;
    update();
   }
  });
 }

 window.IRGESitePhotoHQ = Object.freeze({install});
})();
