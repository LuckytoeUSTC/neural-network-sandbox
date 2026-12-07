const a=require('assert/strict'),R=require('../dist/response'),M=require('../dist/model'),E=require('../dist/erm');
function signal(n,fn){const points=601,data=Float64Array.from({length:n*points},(_,k)=>fn(Math.floor(k/n),k%n));return{config:{n,sample:1,pairing:'matched',total:600},input:[{start:0,strength:1,cells:[0]}],baseline:{points,data:new Float64Array(data.length)},stimulated:{points,data}};}
const pulse=(t,delay)=>Math.exp(-Math.pow((t-100-delay)/12,2));
const chain=R.flow(signal(4,(t,i)=>pulse(t,20*i)),E);
a.deepEqual(chain.edges.map(e=>[e.i,e.j,e.lag]),[[0,1,20],[1,2,20],[2,3,20]]);
a.equal(chain.pairs.find(e=>e.i===0&&e.j===2).via,1);
a.ok(chain.solver.converged);a.ok(chain.solver.energy<=chain.solver.initialEnergy);
const x=Array.from({length:4},(_,i)=>chain.xy[2*i]);a.ok(x.every((v,i)=>!i||v<x[i-1])||x.every((v,i)=>!i||v>x[i-1]));
const periodic=R.flow(signal(4,(t,i)=>Math.sin((t-20*i)*2*Math.PI/60)),E);
a.equal(periodic.edges.length,0);a.ok(periodic.pairs.every(e=>e.ambiguous));
const signed=R.flow(signal(4,(t,i)=>(i%2?-1:1)*pulse(t,20*Math.floor(i/2))),E);
a.ok(signed.syncGroups.every(g=>!g.includes(0)||!g.includes(1)));
a.ok(Math.hypot(signed.xy[0]-signed.xy[2],signed.xy[1]-signed.xy[3])>.2);
const common=signal(3,t=>pulse(t,0));common.input[0].cells=[0,1,2];
const c=R.flow(common,E);a.ok(c.edges.every(e=>e.commonDrive&&e.lag===0));
for(const n of [18,48,96,128]){const f=R.flow(M.simulate({...M.preset('random'),n,m:4}),E);a.ok(f.xy.every(Number.isFinite));a.ok(f.solver.energy<=f.solver.initialEnergy);a.ok(f.edges.every(e=>e.reliable&&e.via==null&&!e.ambiguous&&!e.unstable&&e.forceRole!=='none'));console.log('Random',n,'edges',f.edges.length,'solver',f.solver.converged?'converged':'iteration limit',f.solver.residual);}
const h=M.simulate(M.preset('hopfield'));a.deepEqual(R.probeTemplates(h),[0,1]);
const oldInput=h.input.map(e=>({...e,cells:[0]}));a.ok(M.simulateStimulus(h.config,h.network,oldInput).data.every(v=>v===0));
for(const template of R.probeTemplates(h)){
 const survey=R.survey({...h,probeTemplate:template},M,E);a.ok(survey.influence.maxActivity>.5);a.ok(Math.max(...survey.influence.xy)-Math.min(...survey.influence.xy)>.5);
 const run=M.simulateStimulus(h.config,h.network,R.probeInput(h,0,template));a.ok(Math.max(...run.data.map(Math.abs))>.5);
}
console.log('PASS known chain redundancy, periodic aliases, polarity separation, common drive, energy descent and Hopfield non-cancelling probe templates.');
