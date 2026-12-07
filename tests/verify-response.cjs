const assert=require('node:assert/strict'),M=require('../dist/model.js'),A=require('../dist/response.js'),E=require('../dist/erm.js');
const n=4,points=201,sample=1,data=new Float64Array(n*points);
for(let p=0;p<points;p++){const pulse=t=>t>=0?Math.exp(-(((t-20)/10)**2)):0;data[p*n]=pulse(p-20);data[p*n+1]=2*pulse(p-45);data[p*n+2]=-pulse(p-70);}
const result={config:{n,sample,pairing:'matched'},input:[{start:20,strength:1}],baseline:{points,data:new Float64Array(data.length)},stimulated:{points,data}};
const strength=A.strength(result);assert.ok(Math.abs(strength.rms[1]/strength.rms[0]-2)<1e-8);assert.ok(strength.radii[1]>strength.radii[0]);
assert.throws(()=>A.flow({...result,config:{...result.config,pairing:'independent'}},E),/Paired/);
const r=M.simulate({...M.preset('ring'),n:6,m:6});
assert.deepEqual(M.simulateStimulus(r.config,r.network,r.input).data,r.stimulated.data);
const original=JSON.stringify(r.config),originalData=r.stimulated.data.slice();
const survey=A.survey(r,M,E);assert.equal(JSON.stringify(r.config),original);assert.deepEqual(r.stimulated.data,originalData);
assert.ok(survey.responses.xy.every(Number.isFinite));assert.ok(survey.influence.xy.every(Number.isFinite));
const large=A.profileStorage(1000,16);assert.equal(large.dimensions,128);assert.equal(large.response[0].length,128);
console.log('Response timing, sign, strength, probe reuse, isolation and bounded storage passed.');
