'use strict';
const {mirrorShapes,near}=require('../research/generative/data.cjs');
const likeGeometry=(a,b)=>a.rooms.length===b.rooms.length&&near(mirrorShapes(a)[0],mirrorShapes(b));
module.exports={likeGeometry};
