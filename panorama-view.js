'use strict';

const IRGEPanoramaView=(()=>{
 function create(canvas){
  const gl=canvas.getContext('webgl',{antialias:false,alpha:false});if(!gl)return null;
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
  let ready=false;
  return {load(img){
    if(gl.isContextLost()||img.naturalWidth!==2*img.naturalHeight||img.naturalHeight<256||img.naturalWidth>Math.min(4096,gl.getParameter(gl.MAX_TEXTURE_SIZE)))return false;
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,img);
    ready=gl.getError()===gl.NO_ERROR;return ready;
   },draw(front,right,up,startYaw){if(!ready||gl.isContextLost())return false;
    gl.viewport(0,0,canvas.width,canvas.height);gl.uniform1f(loc.aspect,canvas.width/canvas.height);
    gl.uniform1f(loc.startYaw,startYaw);gl.uniform3fv(loc.front,front);gl.uniform3fv(loc.right,right);gl.uniform3fv(loc.up,up);
    gl.drawArrays(gl.TRIANGLE_STRIP,0,4);return true;}};
 }
 return {create};
})();
