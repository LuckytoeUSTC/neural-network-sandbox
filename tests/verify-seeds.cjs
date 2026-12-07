const assert=require('node:assert/strict'),M=require('../dist/model.js');
const c={...M.preset('random'),total:40,warmup:0,onset:0,width:10,observeMode:'random',m:6};
const run=x=>M.simulate({...c,...x});
const a=run({}),same=run({});
assert.deepEqual(a.network.weights,same.network.weights);assert.deepEqual(a.baseline.data,same.baseline.data);assert.deepEqual(a.stimulated.data,same.stimulated.data);
const noise=run({noiseSeed:c.noiseSeed+1});assert.deepEqual(a.network.weights,noise.network.weights);assert.notDeepEqual(a.baseline.data,noise.baseline.data);
const net=run({networkSeed:c.networkSeed+1});assert.notDeepEqual(a.network.weights,net.network.weights);assert.deepEqual(a.baseline.data.slice(0,c.n),net.baseline.data.slice(0,c.n));
const obs=run({observeSeed:c.observeSeed+1});assert.deepEqual(a.baseline.data,obs.baseline.data);assert.deepEqual(a.stimulated.data,obs.stimulated.data);assert.notDeepEqual(M.chooseObservations(c,a.network),M.chooseObservations({...c,observeSeed:c.observeSeed+1},a.network));
const paired=run({waveform:'off'});assert.deepEqual(paired.baseline.data,paired.stimulated.data);
const unpaired=run({waveform:'off',pairing:'independent'});assert.notDeepEqual(unpaired.baseline.data,unpaired.stimulated.data);
const initialA=run({noise:0}),initialB=run({noise:0,initialSeed:c.initialSeed+1});assert.notDeepEqual(initialA.baseline.data,initialB.baseline.data);
assert.deepEqual(run({noise:0,initial:0}).baseline.data,run({noise:0,initial:0,noiseSeed:c.noiseSeed+1}).baseline.data);
for(const seed of [0,4294967295]){const config={networkSeed:seed,noiseSeed:seed,observeSeed:seed};assert.deepEqual(run(config).stimulated.data,run(config).stimulated.data);}
console.log('PASS: exact replay, four independent seed streams including readout, paired/independent trials, initial-state resampling, deterministic controls and uint32 boundaries.');

const fixed=run({model:'linear',initialCenter:'custom',initialMean:.4,initialDistribution:'fixed'});
assert.ok(Array.from(fixed.baseline.data.slice(0,c.n)).every(v=>Math.abs(v-.4)<1e-7));
const uniform=run({model:'linear',initialCenter:'custom',initialMean:.4,initialDistribution:'uniform',initial:.1});
assert.ok(Array.from(uniform.baseline.data.slice(0,c.n)).every(v=>Math.abs(v-.4)<=Math.sqrt(3)*.1));
const low=M.preset('lowrank'),keep=M.buildNetwork(low),removed=M.buildNetwork({...low,selfConnections:'remove'});
for(let i=0;i<low.n;i++)for(let j=0;j<low.n;j++)assert.equal(removed.weights[i][j],i===j?0:keep.weights[i][j]);
console.log('PASS: fixed/custom and uniform initial states; removing self edges preserves off-diagonal weights.');
