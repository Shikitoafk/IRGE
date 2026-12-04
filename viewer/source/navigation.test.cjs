'use strict';

const assert = require('node:assert/strict');
const {test} = require('node:test');
const {createNavigation, RADIUS} = require('./navigation.cjs');

const plan={
  width:6, depth:6,
  rooms:[{x:0,y:0,w:6,d:6}],
  openings:[{kind:'entrance',axis:'x',from:2.5,to:3.5,fixed:0,rooms:[0]}],
};
const obstacle={x:2,y:2,w:1,d:1};
const nav=createNavigation({p:plan,walls:[],fixtures:[]},[obstacle]);

test('guided routes detect a rounded furniture corner between clear endpoints',()=>{
  const offset=(RADIUS-.0005)/Math.SQRT2;
  const half=.02/Math.SQRT2;
  const midpoint=2-offset;
  const start=[midpoint-half,midpoint+half],end=[midpoint+half,midpoint-half];
  assert(!nav.blocked(...start));
  assert(!nav.blocked(...end));
  assert(nav.blocked(midpoint,midpoint));
  assert.equal(nav.lineClear(start,end),false);
  assert.equal(nav.lineClear(end,start),false);
});

test('routes preserve rounded corners and reject a segment that crosses furniture',()=>{
  assert.equal(nav.lineClear([1.88,1.88],[1.9,1.9]),true);
  assert.equal(nav.lineClear([1.5,2.5],[3.5,2.5]),false);
  assert.equal(nav.lineClear([1.5,1.5],[3.5,1.5]),true);
  assert.equal(nav.lineClear([2.5,2.5],[2.5,2.5]),false);
  assert.equal(nav.lineClear([1.5,1.5],[1.5,1.5]),true);
});
