'use strict';

const IRGEPanoramaView=(()=>{
 function create(canvas){
  const gl=canvas.getContext('webgl',{antialias:false,alpha:false});if(!gl)return cpu(canvas);
  const shader=(type,src)=>{const sh=gl.createShader(type);gl.shaderSource(sh,src);gl.compileShader(sh);
   if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw Error('Панорама недоступна.');return sh;};
  const program=gl.createProgram();
  gl.attachShader(program,shader(gl.VERTEX_SHADER,'attribute vec2 position; varying vec2 plane; void main(){ plane=position; gl_Position=vec4(position,0.,1.); }'));
  gl.attachShader(program,shader(gl.FRAGMENT_SHADER,`precision mediump float;
   varying vec2 plane; uniform sampler2D panorama; uniform vec3 front,right,up;
   uniform float aspect,startYaw; const float PI=3.14159265359;
   void main(){float f=min(1.6,1.8*aspect);vec3 d=normalize(front+plane.x*aspect/f*right+plane.y/f*up);
   float a=atan(d.x,d.y+0.0000001);float u=fract(.5+(a-startYaw)/(2.*PI));float v=.5-asin(clamp(d.z,-1.,1.))/PI;
   gl_FragColor=texture2D(panorama,vec2(u,v));}`));
  gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))return null;gl.useProgram(program);
  const buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),gl.STATIC_DRAW);
  const position=gl.getAttribLocation(program,'position');gl.enableVertexAttribArray(position);gl.vertexAttribPointer(position,2,gl.FLOAT,false,0,0);
  const loc=Object.fromEntries(['front','right','up','aspect','startYaw','panorama'].map(k=>[k,gl.getUniformLocation(program,k)]));
  const image=gl.createTexture();gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,image);gl.uniform1i(loc.panorama,0);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);
  let ready=false,motion=null;
  return {load(img){
    if(gl.isContextLost()||img.naturalWidth!==2*img.naturalHeight||img.naturalHeight<256||img.naturalWidth>Math.min(4096,gl.getParameter(gl.MAX_TEXTURE_SIZE)))return false;
    gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,image);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,img);
    ready=gl.getError()===gl.NO_ERROR;return ready;
   },prepareMotion(a,b){
    try{motion??=IRGEPanoramaMotion.create(gl);return [motion.prepare(a),motion.prepare(b)];}catch{return null;}
   },motion(pair,view){try{return motion?.render(pair[0],pair[1],view,canvas.width,canvas.height)??false;}catch{gl.bindFramebuffer(gl.FRAMEBUFFER,null);return false;}},
   draw(front,right,up,startYaw){if(!ready||gl.isContextLost())return false;
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.disable(gl.DEPTH_TEST);gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.enableVertexAttribArray(position);gl.vertexAttribPointer(position,2,gl.FLOAT,false,0,0);
    gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,image);
    gl.viewport(0,0,canvas.width,canvas.height);gl.uniform1f(loc.aspect,canvas.width/canvas.height);
    gl.uniform1f(loc.startYaw,startYaw);gl.uniform3fv(loc.front,front);gl.uniform3fv(loc.right,right);gl.uniform3fv(loc.up,up);
    gl.drawArrays(gl.TRIANGLE_STRIP,0,4);return true;}};
 }

 function cpu(canvas){
  const out=canvas.getContext('2d',{alpha:false}),raw=document.createElement('canvas'),frame=document.createElement('canvas');
  const pixels=raw.getContext('2d',{willReadFrequently:true}),scratch=frame.getContext('2d');
  if(!out||!pixels||!scratch)return null;
  let src=null,sw=0,sh=0,buf=null;
  const wrap=x=>x-Math.floor(x);
  return {load(img){
   if(img.naturalWidth!==img.naturalHeight*2||img.naturalHeight<256||img.naturalWidth>4096)return false;
   raw.width=sw=img.naturalWidth;raw.height=sh=img.naturalHeight;pixels.drawImage(img,0,0);
   src=pixels.getImageData(0,0,sw,sh).data;return true;
  },draw(front,right,up,startYaw){
   if(!src||!canvas.width||!canvas.height)return false;
   const c=Math.min(1,470/canvas.width),w=Math.max(1,Math.round(canvas.width*c)),h=Math.max(1,Math.round(canvas.height*c));
   if(!buf||buf.width!==w||buf.height!==h){frame.width=w;frame.height=h;buf=scratch.createImageData(w,h);}
   const data=buf.data,aspect=w/h,f=Math.min(1.6,1.8*aspect);
   for(let y=0;y<h;y++){
    const v=(1-2*(y+.5)/h)/f,dx=front[0]+v*up[0],dy=front[1]+v*up[1],dz=front[2]+v*up[2];
    for(let x=0;x<w;x++){
     const u=(2*(x+.5)/w-1)*aspect/f,a=dx+u*right[0],b=dy+u*right[1],d=dz+u*right[2],len=Math.hypot(a,b,d);
     const sx=Math.floor(wrap(.5+(Math.atan2(a,b)-startYaw)/(2*Math.PI))*sw);
     const sy=Math.max(0,Math.min(sh-1,Math.floor((.5-Math.asin(Math.min(1,Math.max(-1,d/len)))/Math.PI)*sh)));
     const i=(y*w+x)*4,j=(sy*sw+sx)*4;
     data[i]=src[j];data[i+1]=src[j+1];data[i+2]=src[j+2];data[i+3]=255;
    }
   }
   scratch.putImageData(buf,0,0);out.imageSmoothingEnabled=true;out.drawImage(frame,0,0,canvas.width,canvas.height);return true;
  }};
 }
 return {create};
})();
