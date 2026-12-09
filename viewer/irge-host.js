'use strict';

// Website adapter. The caller owns selected-plan state and the technical fallback.
window.IRGEViewerHost=Object.freeze({
  mount(container,selection,{expectedHash,viewerUrl='/viewer/irge.html',initialMode='exterior',onStatus=()=>{},onNavigation=()=>{},onExit=()=>{},onProgress=()=>{}}) {
    if(selection?.status!=='asset'||selection.geometryHash!==expectedHash||!/^[a-f0-9]{64}$/.test(expectedHash)) {
      throw new Error('The detailed scene does not match the selected plan');
    }
    const url=new URL(viewerUrl,location.href);
    if(url.origin!==location.origin||!/^https?:$/.test(url.protocol)) throw new Error('Same-origin viewer required');
    const commands=new Set(['exterior','dollhouse','walk','plan','fly']);
    if(!commands.has(initialMode)) throw new Error('Invalid initial 3D mode');

    const frame=document.createElement('iframe');
    frame.title='Интерактивная 3D-модель выбранного дома';
    frame.allow='fullscreen';
    url.searchParams.set('hash',expectedHash);
    const assetVersion=selection.assetVersion;
    if(assetVersion!==undefined){
      if(typeof assetVersion!=='string'||!/^[a-f0-9]{64}$/.test(assetVersion)) throw new Error('Invalid scene asset version');
      url.searchParams.set('assetVersion',assetVersion);
    }
    frame.src=url.href;
    let mode=initialMode,disposed=false,state='loading';
    let timeout;
    let phaseIndex=-1,bytesSeen=-1;
    const phases=['model','materials','lighting','final'];
    function armTimeout() {
      clearTimeout(timeout);
      timeout=setTimeout(fail,32000);
    }
    armTimeout();
    const send=data=>frame.contentWindow?.postMessage(data,url.origin);

    function destroy() {
      if(disposed) return;
      disposed=true;
      clearTimeout(timeout);
      window.removeEventListener('message',receive);
      frame.removeEventListener('error',fail);
      frame.remove();
    }

    function fail() {
      if(disposed) return;
      destroy();
      onStatus('failed');
    }

    function receive(event) {
      if(event.source!==frame.contentWindow||event.origin!==url.origin) return;
      const data=event.data;
      if(!['irge-view-request','irge-view-status','irge-view-navigation','irge-view-progress'].includes(data?.type)) return;
      if(data.hash!==expectedHash) {fail();return;}
      if(data.type==='irge-view-progress'&&state==='loading') {
        const index=phases.indexOf(data.phase);
        if(index<0||index<phaseIndex) return;
        const {loaded,total}=data;
        const measured=index===0&&Number.isSafeInteger(loaded)&&Number.isSafeInteger(total)&&total>0&&loaded>=0&&loaded<=total;
        if(index===phaseIndex&&(!measured||loaded<=bytesSeen)) return;
        phaseIndex=index;
        if(measured) bytesSeen=loaded;
        armTimeout();
        onProgress(measured?{phase:data.phase,loaded,total}:{phase:data.phase});
        return;
      }
      if(data.type==='irge-view-navigation'&&state==='ready'){
        if(data.mode==='exit')onExit();
        else if(data.mode==='walk'){mode=data.mode;onNavigation(mode);}
        return;
      }
      if(data.type==='irge-view-request'&&state==='loading') {
        armTimeout();
        send({type:'irge-view-load',selection});
        send({type:'irge-view-mode',mode});
      }
      if(data.type==='irge-view-status') {
        if(data.state==='failed'){fail();return;}
        if(data.state!=='ready'||state!=='loading') return;
        if(assetVersion!==undefined&&data.assetVersion!==assetVersion){fail();return;}
        state='ready';clearTimeout(timeout);
        send({type:'irge-view-mode',mode});
        onStatus('ready',frame);
      }
    }

    window.addEventListener('message',receive);
    frame.addEventListener('error',fail);
    container.append(frame);
    onStatus('loading',frame);
    return Object.freeze({frame,destroy,mode(next){
      if(disposed||!commands.has(next)) return;
      mode=next;
      if(state==='ready') send({type:'irge-view-mode',mode});
    }});
  },
});
