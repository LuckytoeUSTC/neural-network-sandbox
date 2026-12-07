const a=require('assert/strict'),M=require('../dist/model.js');
const c=M.preset('hopfield'),r=M.simulate(c),rand=M.random(c.networkSeed),patterns=Array.from({length:c.rank},()=>Array.from({length:c.n},()=>rand()<.5?-1:1));
for(let i=0;i<c.n;i++)for(let j=0;j<c.n;j++){a.equal(r.network.weights[i][j],r.network.weights[j][i]);if(i===j)a.equal(r.network.weights[i][j],0);}
function energy(t){const v=Array.from(r.stimulated.data.slice(t*c.n,(t+1)*c.n)),x=v.map(Math.atanh);return v.reduce((s,vi,i)=>s+vi*x[i]-Math.log(Math.cosh(x[i]))-.5*vi*r.network.weights[i].reduce((sum,w,j)=>sum+w*v[j],0),0);}
let increase=0;for(let t=102;t<r.stimulated.points;t++)increase=Math.max(increase,energy(t)-energy(t-1));a.ok(increase<1e-9);
const last=Array.from(r.stimulated.data.slice(-c.n)),accuracy=patterns[0].reduce((s,v,i)=>s+Number(Math.sign(last[i])===v),0)/c.n;a.equal(accuracy,1);a.ok(r.baseline.data.every(v=>v===0));
// All three memories, each cued on half the nodes, must recover independently.
for(const pattern of patterns){const events=[-1,1].map(sign=>`120,80,${sign*1.5},${pattern.map((v,i)=>i<c.n/2&&v===sign?i+1:null).filter(v=>v!==null).join(' ')}`).join('\n');const run=M.simulate({...c,events}),final=run.stimulated.data.slice(-c.n);a.equal(pattern.reduce((s,v,i)=>s+Number(Math.sign(final[i])===v),0),c.n);}
console.log('PASS continuous Hopfield: symmetric zero diagonal, all 3 partial-cue recalls, stable zero baseline, post-cue energy nonincrease:',increase);

const manual={...M.preset('ring'),model:'tanh',topology:'lowrank',n:48,gain:2.4,rank:3,bulk:0,density:1,selfConnections:'remove',noise:0,initial:0,bias:0,waveform:'custom',warmup:0,total:1000,m:48,observeMode:'all',events:'120,80,-1.5,1 3 8 9 14 17 18 19 20\n120,80,1.5,2 4 5 6 7 10 11 12 13 15 16 21 22 23 24'};
const rebuilt=M.simulate(manual);a.deepEqual(rebuilt.network.weights,r.network.weights);a.deepEqual(rebuilt.baseline.data,r.baseline.data);a.deepEqual(rebuilt.stimulated.data,r.stimulated.data);console.log('PASS manually assembled ordinary configuration reproduces Hopfield weights and both trajectories exactly.');
