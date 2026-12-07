const a=require('assert/strict'),R=require('../dist/response.js'),M=require('../dist/model.js');
function run(fn,n=1,input=[{start:0,end:20,shape:'pulse'}]){const points=501,sample=2,data=Float64Array.from({length:points*n},(_,k)=>fn(Math.floor(k/n)*sample,k%n));return {config:{n,sample,total:1000},input,baseline:{points,data:new Float64Array(data.length)},stimulated:{points,data}};}
a.deepEqual(R.stableResponseRange(run(t=>Math.min(t/100,1))),[0,150]);
a.equal(R.stableResponseRange(run(t=>t<100?Math.sin(Math.PI*t/100):0))[1],150);
a.equal(R.stableResponseRange(run(t=>Math.sin(t/20)))[1],1000);
a.equal(R.stableResponseRange(run(t=>t/1000))[1],1000);
a.ok(R.stableResponseRange(run(t=>t<100?t/100:t<600?1:t<700?1+(t-600)/100:2))[1]>=748);
a.equal(R.stableResponseRange(run((t,i)=>i?Math.sin(t/20)*.001:Math.min(t/100,1),2))[1],1000);
a.equal(R.stableResponseRange(run(t=>Math.min(t/100,1),1,[{start:0,end:1000,shape:'step'}]))[1],150);
a.equal(R.stableResponseRange(run(()=>0)),null);
a.ok(R.stableResponseRange(M.simulate(M.preset('hopfield')))[1]<400);
console.log('PASS nonzero/zero plateaus, preserved plateau margin, late changes, persistent oscillation, drift, weak-node activity, sustained step and Hopfield.');

const ring=M.simulate(M.preset("ring"));a.deepEqual(R.stableResponseRange(ring),[120,878]);
const late=run(t=>t<100?Math.sin(Math.PI*t/100):t<700?.00001:Math.sin(t/20)*.2);a.equal(R.stableResponseRange(late)[1],1000);
console.log("PASS default Ring decayed tail trims to 878 ms; late renewed activity retained.");
