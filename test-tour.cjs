const A=require('node:assert/strict'), E=require('./engine.js'),R=require('./tour-route.js');
let moved=0,count=0;
for(const area of [75,90,120,150,185,220,240])for(let bed=1;bed<=5;bed++)for(let bath=1;bath<=3;bath++)for(const utility of [false,true])for(let variant=0;variant<3;variant++){
 let p;try{p=E.generate({area,bed,bath,utility},variant);}catch{continue;}
 const ws=E.mesh(p,false).filter(R.blocking);count++;
 for(let i=0;i<p.rooms.length;i++)for(let j=0;j<p.rooms.length;j++){
  const from=R.mid(p.rooms[i]), to=R.mid(p.rooms[j]), steps=R.route(p,from,j);
  A(Math.hypot(steps.at(-1)[0]-to[0],steps.at(-1)[1]-to[1])<1e-4);
  for(let k=1;k<steps.length;k++){
   const a=steps[k-1],b=steps[k],n=Math.ceil(Math.hypot(a[0]-b[0],a[1]-b[1])/.05);
   for(let l=0;l<=n;l++){
    const x=a[0]+(b[0]-a[0])*l/n,y=a[1]+(b[1]-a[1])*l/n;
    A(R.clear(p,ws,x,y),JSON.stringify({area,bed,bath,utility,variant,i,j,x,y}));
   }
  }
  moved++;
 }
}
console.log({plans:count,doorRoutes:moved});
