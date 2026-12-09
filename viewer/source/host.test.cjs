'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { EventEmitter } = require('node:events');

const hostSource = fs.readFileSync(path.join(__dirname,'../irge-host.js'),'utf8');
const origin = 'http://127.0.0.1:19177';
const hash = 'a'.repeat(64), version = 'b'.repeat(64);

function mounted(assetVersion) {
  const errors = new EventEmitter(), scope = new EventEmitter(), status = [];
  const frame = {
    contentWindow:{postMessage(){}},
    addEventListener:errors.on.bind(errors),
    removeEventListener:errors.off.bind(errors),
    remove(){this.removed=true;},
  };
  const window = {addEventListener:scope.on.bind(scope),removeEventListener:scope.off.bind(scope)};
  vm.runInNewContext(hostSource,{window,location:{href:origin+'/',origin},URL,document:{createElement:()=>frame},
    setTimeout:()=>1,clearTimeout(){}});
  window.IRGEViewerHost.mount({append(){}},{status:'asset',geometryHash:hash,assetVersion},
    {expectedHash:hash,onStatus:value=>status.push(value)});
  return {frame,status,ready(received,eventOrigin=origin){
    scope.emit('message',{origin:eventOrigin,source:frame.contentWindow,
      data:{type:'irge-view-status',state:'ready',hash,assetVersion:received}});
  }};
}

test('the versioned host only accepts the ready version it pinned on the iframe URL',()=>{
  const good=mounted(version);
  assert.equal(new URL(good.frame.src).searchParams.get('assetVersion'),version);
  good.ready(version,'http://127.0.0.1:19178');
  assert.deepEqual(good.status,['loading']);
  good.ready(version);
  assert.deepEqual(good.status,['loading','ready']);
  for(const received of [undefined,'c'.repeat(64)]){
    const stale=mounted(version);
    stale.ready(received);
    assert.deepEqual(stale.status,['loading','failed']);
    assert(stale.frame.removed);
  }
  const legacy=mounted(undefined);
  assert(!new URL(legacy.frame.src).searchParams.has('assetVersion'));
  legacy.ready(undefined);
  assert.deepEqual(legacy.status,['loading','ready']);
});
