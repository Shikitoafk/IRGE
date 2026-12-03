'use strict';
const IRGEPanoramaMotion=(()=>{
 const N=256,H=128,TAU=2*Math.PI;
 const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
 const mix=(a,b,k)=>a+(b-a)*k, smooth=x=>x*x*(3-2*x);
 const angle=(a,b,k)=>a+Math.atan2(Math.sin(b-a),Math.cos(b-a))*k;
 function route(graph,from,to,yaw,pitch=0){
  const A=graph?.nodes[from],B=graph?.nodes[to],door=A?.neighbors.find(d=>d.i===to);
  if(!door||!B?.reachable)return null;
  const [a,b,c]=[A.eye,[...door.xy,A.eye[2]],B.eye];
  const d1=Math.hypot(b[0]-a[0],b[1]-a[1]),d2=Math.hypot(c[0]-b[0],c[1]-b[1]),total=d1+d2;
  if(!(d1>.1&&d2>.1))return null;
  const first=Math.atan2(b[0]-a[0],b[1]-a[1]),second=Math.atan2(c[0]-b[0],c[1]-b[1]);
  const duration=clamp(total*720,1350,A.id==='outside'||B.id==='outside'?6000:3300),corner=d1/total;
  const rounding=Math.min(.13,d1*.17,d2*.17)/total;
  const near=a.map((x,i)=>mix(x,b[i],1-rounding/corner));
  const far=b.map((x,i)=>mix(x,c[i],rounding/(1-corner)));
  return {duration,sample(t){
   t=clamp(t,0,1);
   const k=smooth(t),z=clamp((k-corner+rounding)/(2*rounding),0,1);
   const point=k<corner-rounding?a.map((x,i)=>mix(x,b[i],k/corner)):
    k>corner+rounding?b.map((x,i)=>mix(x,c[i],(k-corner)/(1-corner))):
    near.map((x,i)=>(1-z)*(1-z)*x+2*(1-z)*z*b[i]+z*z*far[i]);
   point[2]=a[2];
   const toward=angle(first,second,smooth(clamp((k-(corner-.19))/.45,0,1)));
   const look=angle(yaw,toward,smooth(Math.min(1,t/.33)));
   return {eye:point,yaw:look,pitch:mix(pitch,-.05,smooth(t)),blend:smooth(clamp((k-corner+.20)/.40,0,1))};
  }};
 }
 function mesh(buffer,eye){
  if(buffer?.byteLength!==(N+1)*H*2||eye.length!==3)return null;
  const d=new Uint16Array(buffer),v=new Float32Array(d.length*5),index=[];
  for(let j=0;j<H;j++){
   const row=j/(H-1),pitch=(.5-row)*Math.PI,c=Math.cos(pitch),s=Math.sin(pitch);
   for(let i=0;i<=N;i++){
    const u=i/N,a=(u-.5)*TAU,k=j*(N+1)+i,p=5*k,len=d[k]/1000;
    if(len<.034||len>48)return null;
    v[p]=eye[0]+len*Math.sin(a)*c;v[p+1]=eye[1]+len*Math.cos(a)*c;v[p+2]=eye[2]+len*s;v[p+3]=u;v[p+4]=row;
   }
  }
  const add=(a,b,c)=>{
   const lo=Math.min(d[a],d[b],d[c]),hi=Math.max(d[a],d[b],d[c]);
   if(hi-lo<=Math.max(135,lo*.24))index.push(a,b,c);
  };
  for(let j=0;j<H-1;j++)for(let i=0;i<N;i++){
   const a=j*(N+1)+i,b=a+1,c=a+N+1,q=c+1;add(a,b,c);add(b,q,c);
  }
  return {v,index:new Uint16Array(index)};
 }
 function create(gl){
  function program(v,f){
   const p=gl.createProgram();
   for(const [type,src] of [[gl.VERTEX_SHADER,v],[gl.FRAGMENT_SHADER,f]]){
    const s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);
    if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));
    gl.attachShader(p,s);gl.deleteShader(s);
   }
   gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));return p;
  }
  const project=program(`attribute vec3 pos; attribute vec2 st; varying vec2 uv;
  uniform vec3 eye,front,right,up;uniform float aspect;
  void main(){vec3 q=pos-eye;float z=dot(q,front),f=min(1.6,1.8*aspect);
  gl_Position=vec4(dot(q,right)*f/aspect,dot(q,up)*f,1.0006*z-.105,z);uv=st;}`,
   `precision mediump float;uniform sampler2D textureIn;varying vec2 uv;void main(){gl_FragColor=vec4(texture2D(textureIn,uv).rgb,1.);}`);
  const compose=program(`attribute vec2 pos;varying vec2 plane;void main(){plane=pos;gl_Position=vec4(pos,0,1);}`,
  `precision mediump float;varying vec2 plane;
   uniform sampler2D a,b,backdrop;uniform float k,aspect;uniform vec2 px;uniform vec3 front,right,up;const float PI=3.14159265359;
   vec4 cover(sampler2D tex,vec2 uv){
    vec4 c=texture2D(tex,uv);if(c.a>.07)return c;
    vec4 p0=texture2D(tex,uv+vec2(px.x*1.4,0.)),p1=texture2D(tex,uv-vec2(px.x*1.4,0.)),
         p2=texture2D(tex,uv+vec2(0.,px.y*1.4)),p3=texture2D(tex,uv-vec2(0.,px.y*1.4));
    return .25*(p0+p1+p2+p3);
   }
   void main(){
    vec2 uv=.5+.5*plane;vec4 l=cover(a,uv),r=cover(b,uv);
    float x=(1.-k)*l.a,y=k*r.a,w=x+y;
    if(w>.001){gl_FragColor=vec4((l.rgb*(1.-k)+r.rgb*k)/w,1.);return;}
    if(l.a>.01||r.a>.01){gl_FragColor=l.a>.01?l:r;return;}
    float f=min(1.6,1.8*aspect);vec3 d=normalize(front+plane.x*aspect/f*right+plane.y/f*up);
    gl_FragColor=texture2D(backdrop,vec2(fract(.5+atan(d.x,d.y+.000001)/(2.*PI)),.5-asin(clamp(d.z,-1.,1.))/PI));
   }`);
  const pl=Object.fromEntries(['eye','front','right','up','aspect','textureIn'].map(k=>[k,gl.getUniformLocation(project,k)]));
  const cl=Object.fromEntries(['a','b','backdrop','k','aspect','px','front','right','up'].map(k=>[k,gl.getUniformLocation(compose,k)]));
  const pos=gl.getAttribLocation(project,'pos'),uv=gl.getAttribLocation(project,'st'),fullpos=gl.getAttribLocation(compose,'pos');
  const rect=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,rect);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
  const memo=new Map();let targets=[],last='';
  const parameters=()=>{
   gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
   gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  };
  function prepare(entry){
   if(memo.has(entry.id))return memo.get(entry.id);
   const o=mesh(entry.depth,entry.eye);if(!o?.index.length)throw Error('Missing depth');
   const v=gl.createBuffer(),idx=gl.createBuffer(),tex=gl.createTexture();
   gl.bindBuffer(gl.ARRAY_BUFFER,v);gl.bufferData(gl.ARRAY_BUFFER,o.v,gl.STATIC_DRAW);
   gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,idx);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,o.index,gl.STATIC_DRAW);
   gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,tex);parameters();
   gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,entry.img);
   if(gl.getError()!==gl.NO_ERROR)throw Error('Cannot prepare 3D pan');
   const result={v,idx,tex,n:o.index.length};memo.set(entry.id,result);return result;
  }
  function resize(w,h){
   const sig=w+'x'+h;if(sig===last)return;
   for(const o of targets){gl.deleteFramebuffer(o.frame);gl.deleteTexture(o.tex);gl.deleteRenderbuffer(o.depth);}
   targets=[];
   for(let i=0;i<2;i++){
    const frame=gl.createFramebuffer(),tex=gl.createTexture(),depth=gl.createRenderbuffer();
    gl.bindTexture(gl.TEXTURE_2D,tex);parameters();gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
    gl.bindFramebuffer(gl.FRAMEBUFFER,frame);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,tex,0);
    gl.bindRenderbuffer(gl.RENDERBUFFER,depth);gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT16,w,h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,depth);
    if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)throw Error('3D pan buffer');
    targets.push({frame,tex,depth});
   }
   gl.bindFramebuffer(gl.FRAMEBUFFER,null);last=sig;
  }
  function render(a,b,view,w,h){
   if(gl.isContextLost())return false;
   resize(w,h);gl.viewport(0,0,w,h);gl.useProgram(project);gl.enable(gl.DEPTH_TEST);gl.depthMask(true);gl.disable(gl.BLEND);
   gl.uniform1i(pl.textureIn,0);gl.uniform1f(pl.aspect,w/h);
   for(const field of ['eye','front','right','up'])gl.uniform3fv(pl[field],view[field]);
   for(let i=0;i<2;i++){
    const src=i===0?a:b;
    gl.bindFramebuffer(gl.FRAMEBUFFER,targets[i].frame);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    gl.bindBuffer(gl.ARRAY_BUFFER,src.v);gl.enableVertexAttribArray(pos);gl.enableVertexAttribArray(uv);
    gl.vertexAttribPointer(pos,3,gl.FLOAT,false,20,0);gl.vertexAttribPointer(uv,2,gl.FLOAT,false,20,12);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,src.idx);gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,src.tex);
    gl.drawElements(gl.TRIANGLES,src.n,gl.UNSIGNED_SHORT,0);
   }
   gl.disableVertexAttribArray(pos);gl.disableVertexAttribArray(uv);
   gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.disable(gl.DEPTH_TEST);
   gl.useProgram(compose);gl.bindBuffer(gl.ARRAY_BUFFER,rect);gl.enableVertexAttribArray(fullpos);gl.vertexAttribPointer(fullpos,2,gl.FLOAT,false,0,0);
   for(const [id,slot,tex] of [['a',0,targets[0].tex],['b',1,targets[1].tex],['backdrop',2,(view.blend<.5?a:b).tex]]){
    gl.activeTexture(gl.TEXTURE0+slot);gl.bindTexture(gl.TEXTURE_2D,tex);gl.uniform1i(cl[id],slot);
   }
   gl.uniform1f(cl.k,view.blend);gl.uniform1f(cl.aspect,w/h);gl.uniform2f(cl.px,1/w,1/h);
   for(const k of ['front','right','up'])gl.uniform3fv(cl[k],view[k]);
   gl.drawArrays(gl.TRIANGLE_STRIP,0,4);gl.disableVertexAttribArray(fullpos);return true;
  }
  return {prepare,render};
 }
 return {route,mesh,create};
})();
if(typeof module!=='undefined')module.exports=IRGEPanoramaMotion;
