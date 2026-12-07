const assert = require('node:assert/strict');
const L = require('../dist/layout.js');
const M = require('../dist/model.js');
(async () => {
 const data = Float64Array.from([-1,-2,1,7, 0,0,0,7, 1,2,-1,7]);
 const c = await L.correlationLinks(data,4,3);
 assert.deepEqual(c.constant,[3]);
 const d = Array.from(c.links).filter((_,i)=>i%4===3);
 assert.ok(d[0]<1e-7); assert.ok(Math.abs(d[1]-.56)<1e-7); assert.ok(Math.abs(d[2]-.56)<1e-7);
 // Resuming a settled layout for dragging must apply full springs immediately.
 const resumed=L.springSystem([0,0,1,0],new Float64Array([0,1,.12,.12]),{mode:'covariance',loosen:false});
 let dragged=resumed.step();assert.ok(dragged.xy[0]>.007);
 resumed.pin(0,0,0);dragged=resumed.step();assert.ok(dragged.xy[2]<.98);
 // Grabbing a node during a layout transition also ends the initial release phase.
 const interrupted=L.springSystem([0,0,1,0],new Float64Array([0,1,.12,.12]),{mode:'covariance'});
 interrupted.pin(0,0,0);assert.ok(interrupted.step().xy[2]<.993);
 const network={order:[0,1],edges:[{from:0,to:1,value:1},{from:1,to:0,value:-2},{from:0,to:0,value:1000}]};
 assert.equal(L.connectionLinks(network).links[2],.12);
 const initial=[-.3,.1,.4,-.2,.2,.5], links=new Float64Array([0,1,.06,.12,1,2,.06,.12]);
 const angle=.73, transform=arr=>arr.flatMap((v,i)=>i%2?[]:[arr[i]*Math.cos(angle)-arr[i+1]*Math.sin(angle)+3,arr[i]*Math.sin(angle)+arr[i+1]*Math.cos(angle)-2]);
 const a=L.springSystem(initial,links), b=L.springSystem(transform(initial),links);
 let sa,sb;for(let i=0;i<250;i++){sa=a.step();sb=b.step();}
 transform(Array.from(sa.xy)).forEach((v,i)=>assert.ok(Math.abs(v-sb.xy[i])<1e-9));
 for(const preset of ['ring','random','clusters','lowrank']){
  const r=M.simulate(M.preset(preset)), n=r.config.n;
  const initial=Array.from({length:n},(_,i)=>[.5+.4*Math.cos(i*2*Math.PI/n),.5+.4*Math.sin(i*2*Math.PI/n)]).flat();
  for(const mode of ['connectivity','covariance']){
   const prepared=mode==='connectivity'?L.connectionLinks(r.network):await L.correlationLinks(r.stimulated.data,n,r.baseline.points);
   const solver=L.springSystem(initial,prepared.links,{mode}); let state;
   do {state=solver.step();} while(!state.done);
   assert.ok(Array.from(state.xy).every(Number.isFinite));
   console.log(preset,mode,state.iteration,state.converged);
  }
 }
 const signedData=Float64Array.from([-1,-1,1,1, 0,0,0,-2, 1,1,-1,1]);
 const signed=await L.correlationLinks(signedData,4,3,()=>{},'wgcna');
 assert.ok(Math.abs(signed.links[3])<1e-8); // Identical trajectories.
 assert.ok(Math.abs(signed.links[7]-.28*Math.sqrt(2))<1e-8); // Opposite trajectories.
 assert.ok(Math.abs(signed.links[11]-.28*Math.sqrt(1.5))<1e-8); // Orthogonal centered trajectories.
 console.log('PASS: correlation distances and constant trajectories, autapse exclusion, reciprocal weights, rigid-motion equivariance, finite preset layouts.');
})().catch(error=>{console.error(error);process.exitCode=1;});
