'use strict';

const Route = require('./route.cjs');
const RADIUS = .13;
const REFERENCE = '1441ca686a851fb84585f033707f302f94f6596b4111a080f9d520df325b5406';
const distance = (a,b) => Math.hypot(a[0]-b[0],a[1]-b[1]);
const clamp = (n,min,max) => Math.max(min,Math.min(n,max));
const center = (a,b) => (a+b)/2;

function segmentHitsBox(a,b,box) {
  const [ax,ay]=a, [bx,by]=b;
  const left=box.x,right=left+box.w,top=box.y,bottom=top+box.d;
  if(Math.max(ax,bx)<=left-RADIUS||Math.min(ax,bx)>=right+RADIUS||
      Math.max(ay,by)<=top-RADIUS||Math.min(ay,by)>=bottom+RADIUS) return false;
  const dx=bx-ax,dy=by-ay,lengthSquared=dx*dx+dy*dy;
  if(!lengthSquared) return false; // The caller already checks both endpoints.
  // A segment either crosses a box edge or reaches its minimum distance at an endpoint or corner.
  if(dx) for(const edge of [left,right]) {
    const t=(edge-ax)/dx,y=ay+t*dy;
    if(t>=0&&t<=1&&y>=top&&y<=bottom) return true;
  }
  if(dy) for(const edge of [top,bottom]) {
    const t=(edge-ay)/dy,x=ax+t*dx;
    if(t>=0&&t<=1&&x>=left&&x<=right) return true;
  }
  for(const x of [left,right]) for(const y of [top,bottom]) {
    const scale=clamp(((x-ax)*dx+(y-ay)*dy)/lengthSquared,0,1);
    const offsetX=x-(ax+scale*dx),offsetY=y-(ay+scale*dy);
    if(offsetX*offsetX+offsetY*offsetY<RADIUS*RADIUS) return true;
  }
  return false;
}

function entrance(plan) {
  const door = plan.openings.find(o => o.kind==='entrance');
  if (!door) throw Error('HouseSpec has no entrance');
  const r = plan.rooms[door.rooms[0]];
  const across = center(door.from,door.to);
  const inPositive = door.axis==='x' ? r.y+r.d/2>door.fixed : r.x+r.w/2>door.fixed;
  const sign = inPositive ? 1 : -1;
  return {
    at: depth => door.axis==='x' ? [across,door.fixed+depth*sign] : [door.fixed+depth*sign,across],
    yaw: door.axis==='x' ? (sign>0?0:Math.PI) : sign*Math.PI/2,
  };
}

function createNavigation(spec, colliders, {roomFraming=false,legacyFurniture=true}={}) {
  const p=spec.p;
  const entry=entrance(p);
  const yard = clamp(Math.min(p.width,p.depth)*.35,3.2,4.8);
  const yardLimit=entry.at(-(yard+3));
  const bounds=[Math.min(-2.3,yardLimit[0]-1.2),Math.min(-2.3,yardLimit[1]-1.2),
    Math.max(p.width+2.3,yardLimit[0]+1.2),Math.max(p.depth+2.3,yardLimit[1]+1.2)];
  const obstacles=[...spec.walls.filter(Route.blocking),...spec.fixtures.filter(f =>
    /^(kitchen-cabinet|bath-shell|bath-vanity|toilet-pedestal|toilet-seat)$/.test(f.name))];
  if (colliders) {
    obstacles.push(...colliders);
  } else if(legacyFurniture) {
    // Legacy factory exports bake these props into the same mesh as the shell.
    const living=p.rooms.find(r => r.t==='living');
    if (living) {
      const sx=living.w/4.411549154227194, sy=living.d/4.393953939957689;
      obstacles.push({x:living.x+.26*sx,y:living.y+1.09*sy,w:.86*sx,d:2.59*sy},
        {x:living.x+1.57*sx,y:living.y+1.85*sy,w:.80*sx,d:.80*sy});
    }
    for (const r of p.rooms.filter(r => r.t==='bed')) {
      obstacles.push({x:r.x+.31,y:r.y+1.91,w:Math.min(r.w-.8,1.57),d:2.05});
    }
  }

  function blocked(x,y) {
    if (x<bounds[0] || y<bounds[1] || x>bounds[2] || y>bounds[3]) return true;
    return obstacles.some(o => {
      const dx=x-clamp(x,o.x,o.x+o.w), dy=y-clamp(y,o.y,o.y+o.d);
      return dx*dx+dy*dy < RADIUS*RADIUS;
    });
  }

  function move(pos,dx,dy) {
    const n=Math.max(1,Math.ceil(Math.hypot(dx,dy)/.055));
    let [x,y]=pos;
    for(let i=0;i<n;i++) {
      const tx=x+dx/n,ty=y+dy/n;
      if(!blocked(tx,y)) x=tx;
      if(!blocked(x,ty)) y=ty;
    }
    return [x,y];
  }

  function lineClear(a,b) {
    return !blocked(...a)&&!blocked(...b)&&!obstacles.some(box=>segmentHitsBox(a,b,box));
  }

  const door=entry.at(0);
  const entrancePad=entry.at(-.33);
  let spawn=null;
  let firstClear=null;
  for(const lateral of [0,-.48,.48,-.92,.92]) {
    for(const depth of [yard,yard-.65,yard-1.3,yard+1.25,yard+2.5,.70]) {
      const [x,y]=entry.at(-depth);
      const candidate=[x+Math.cos(entry.yaw)*lateral,y-Math.sin(entry.yaw)*lateral];
      if(blocked(...candidate)) continue;
      firstClear??=candidate;
      if(lineClear(candidate,entrancePad)) {spawn=candidate;break;}
    }
    if(spawn)break;
  }
  spawn??=firstClear;
  if(!spawn) throw Error('No walkable entrance viewpoint');
  const spawnYaw=Math.atan2(door[0]-spawn[0],door[1]-spawn[1]);

  const roomPoses=new Map();

  function frameRoom(r,seed) {
    const inRoom=b=>b.x+b.w*.5>r.x&&b.x+b.w*.5<r.x+r.w&&b.y+b.d*.5>r.y&&b.y+b.d*.5<r.y+r.d;
    const furniture=(colliders??[]).filter(b=>inRoom(b)&&b.w*b.d>.22);
    const cabinet=spec.fixtures.filter(b=>inRoom(b)&&(/^kitchen-cabinet$/.test(b.name)&&r.t==='kitchen'||/^bath-(shell|vanity)$/.test(b.name)&&r.t==='bath'));
    const details=cabinet.length?cabinet:furniture.sort((a,b)=>b.w*b.d-a.w*a.d).slice(0,1);
    const focus=details.length?details.reduce(([x,y],b)=>[x+(b.x+b.w*.5)/details.length,y+(b.y+b.d*.5)/details.length],[0,0])
      :[r.x+r.w*.5,r.y+r.d*.5];
    const ideal=r.t==='bath'?1.75:Math.min(2.8,Math.hypot(r.w,r.d)*.57);
    let best=seed,score=Infinity;
    for(let x=r.x+.32;x<r.x+r.w-.30;x+=.22) for(let y=r.y+.32;y<r.y+r.d-.30;y+=.22) {
      const length=distance([x,y],focus);
      if(length<Math.min(1.15,ideal*.58)||blocked(x,y)) continue;
      const ahead=Math.min(.85,length*.55)/length;
      if(!lineClear([x,y],[x+(focus[0]-x)*ahead,y+(focus[1]-y)*ahead])) continue;
      const clear=[[-.14,0],[.14,0],[0,-.14],[0,.14]].every(([dx,dy])=>!blocked(x+dx,y+dy));
      const cost=Math.abs(length-ideal)+distance([x,y],seed)*.17+(clear?0:.48);
      if(cost>=score) continue;
      score=cost;
      best=[x,y,Math.atan2(focus[0]-x,focus[1]-y),-Math.atan2(r.t==='bath'?.44:.50,length)];
    }
    return best;
  }

  function pose(i) {
    if(i<0) return [...spawn,spawnYaw,-.025];
    if(roomPoses.has(i)) return roomPoses.get(i);
    const r=p.rooms[i];
    const node=spec.nodes?.nodes?.find(item=>item.index===i);
    let [x,y,yaw,pitch]=[r.x+r.w/2,r.y+r.d/2,node?.yaw??0,node?.pitch??-.04];
    if(legacyFurniture&&!roomFraming&&spec.hash===REFERENCE) {
      if(r.t==='living') [x,y,yaw,pitch]=[3.3,3.41,-2.31,-.15];
      if(r.t==='bed') [x,y,yaw,pitch]=[r.x+r.w-.46,r.y+1.38,-.32,-.13];
      if(r.t==='kitchen') [x,y,yaw,pitch]=[r.x+.82,r.y+r.d*.54,2.62,-.15];
      if(r.t==='bath') [x,y,yaw,pitch]=[r.x+r.w*.44,r.y+r.d*.46,0,-.20];
    }
    const desired=[x,y];
    let best=blocked(x,y)?null:desired;
    if(!best) {
      for(let a=r.x+.20;a<r.x+r.w-.18;a+=.15) {
        for(let b=r.y+.20;b<r.y+r.d-.18;b+=.15) {
          if(!blocked(a,b) && (!best || distance([a,b],desired)<distance(best,desired))) best=[a,b];
        }
      }
    }
    const result=best?(roomFraming?frameRoom(r,[...best,yaw,pitch]):[...best,yaw,pitch]):null;
    roomPoses.set(i,result);
    return result;
  }

  function passage(from,to) {
    if(lineClear(from,to)) return [from,to];
    // Search local walkable space if a door waypoint or large prop blocks a straight leg.
    const step=.17;
    const x0=bounds[0],y0=bounds[1];
    const width=Math.ceil((bounds[2]-x0)/step)+1,height=Math.ceil((bounds[3]-y0)/step)+1;
    const point=id=>[x0+id%width*step,y0+Math.floor(id/width)*step];
    function anchor(pos) {
      const a=Math.round((pos[0]-x0)/step),b=Math.round((pos[1]-y0)/step);
      let best=-1;
      for(let j=b-2;j<=b+2;j++) for(let i=a-2;i<=a+2;i++) {
        const id=j*width+i;
        if(i>=0&&i<width&&j>=0&&j<height&&lineClear(pos,point(id))&&
            (best<0||distance(pos,point(id))<distance(pos,point(best)))) best=id;
      }
      return best;
    }
    const start=anchor(from),end=anchor(to);
    if(start<0||end<0) return null;
    const scores=new Float32Array(width*height).fill(Infinity);
    const prev=new Int32Array(width*height).fill(-1);
    const open=new Set([start]);
    const closed=new Set();
    scores[start]=0;
    while(open.size) {
      let id=-1,best=Infinity;
      for(const next of open) {
        const score=scores[next]+distance(point(next),to);
        if(score<best){id=next;best=score;}
      }
      if(id===end) {
        const path=[to];
        for(let node=id;node>=0;node=prev[node]) path.push(point(node));
        path.push(from);
        path.reverse();
        const simple=[from];
        for(let i=0;i<path.length-1;) {
          let j=path.length-1;
          while(j>i+1&&!lineClear(path[i],path[j])) j--;
          simple.push(path[j]);i=j;
        }
        return simple;
      }
      open.delete(id);closed.add(id);
      const here=point(id);
      const a=id%width,b=Math.floor(id/width);
      for(let dy=-1;dy<=1;dy++) for(let dx=-1;dx<=1;dx++) {
        if((!dx&&!dy)||a+dx<0||a+dx>=width||b+dy<0||b+dy>=height) continue;
        const next=id+dx+dy*width;
        const score=scores[id]+step*Math.hypot(dx,dy);
        if(closed.has(next)||score>=scores[next]||!lineClear(here,point(next))) continue;
        scores[next]=score;prev[next]=id;open.add(next);
      }
    }
    return null;
  }

  const roomAt = pos => Route.roomAt(p,...pos);

  function path(from,index) {
    const target=pose(index)?.slice(0,2);
    if(!target) return null;
    const start=roomAt(from)<0?entry.at(.30):from;
    const way=Route.walkGraph(p,start,index).slice(1,-1);
    const points=start===from?[from,...way,target]:[from,entry.at(-.32),start,...way,target];
    const segments=[];
    for(let i=1;i<points.length;i++) {
      const segment=passage(points[i-1],points[i]);
      if(!segment) return passage(from,target);
      segments.push(...segment.slice(1));
    }
    return [from,...segments].filter((point,i,list)=>!i||distance(point,list[i-1])>1e-9);
  }

  return {blocked,lineClear,move,pose,path,roomAt};
}

module.exports={createNavigation,entrance,REFERENCE,RADIUS};
