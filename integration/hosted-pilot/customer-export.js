'use strict';

// The drawing and download must both come from the customer's confirmed scene version.
(() => {
 const open = document.getElementById('engineerPreview');
 const button = document.getElementById('engineerPack');
 const dialog = document.getElementById('engineerDialog');
 const status = document.createElement('p');
 const L = window.IRGELocale;
 status.setAttribute('role','status');
 button.after(status);
 let offerId;
 open.addEventListener('click',() => {
  offerId = matchOfferKey;
  status.textContent = '';
 });
 button.onclick = async () => {
  if (!dialog.open || !engineerSelection || !/^[a-f0-9-]{36}$/.test(offerId ?? '')) return;
  const opened = engineerSelection;
  const requested = offerId;
  button.disabled = true;
  try {
   const response = await fetch('/api/pilot/offers/'+requested+'/export',{cache:'no-store'});
   if (!response.ok) throw Error('Export unavailable');
   const exact = await response.json();
   const { p,index } = opened;
   const geometryHash = await IRGEPanoramaPlan.hash(p);
   if (exact.schema!=='irge.pilot-export/1' || exact.offerId!==requested ||
     exact.geometryHash!==geometryHash || exact.houseSpec?.hash!==geometryHash ||
     await IRGEPanoramaPlan.hash(exact.houseSpec.p)!==geometryHash ||
     !await confirmPbrVersion(requested,exact.planId,geometryHash,exact) ||
     exact.preview?.geometryHash!==geometryHash || exact.preview.assetVersion!==exact.assetVersion) {
    throw Error('The confirmed house changed');
   }
   if (engineerSelection!==opened || !dialog.open || offerId!==requested) return;
   const {assetVersion,houseSpec} = exact;
   const digests = files => Object.fromEntries(Object.entries(files)
    .filter(([,entry])=>entry?.sha256).map(([key,{sha256,byteLength}])=>[key,{sha256,byteLength}]));
   const manifest = {schema:'irge.pilot-export/1',geometryHash,assetVersion,houseSpec,
    scene:digests(exact.asset),previews:digests(exact.preview.images)};
   const files = IRGEPack.files(p,{drawing:svg(p),model:obj(p,false),language:L?.lang,roomName:roomLabel});
   files.push(['05-verified-scene.json',JSON.stringify(manifest,null,2)+'\n']);
   download(IRGEPack.zip(files),'IRGE-'+geometryHash.slice(0,12)+'-concept.zip','application/zip');
  } catch {
   if (engineerSelection===opened && dialog.open) status.textContent = L?.t(
    'Подтвердите актуальную детальную версию дома и повторите экспорт.',
    'Confirm the current detailed house and try the export again.') ?? 'Export unavailable.';
  } finally {
   button.disabled = false;
  }
 };
})();
