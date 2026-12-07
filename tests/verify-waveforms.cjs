const assert=require('assert/strict'),M=require('../dist/model.js');
const make=o=>M.prepare({...M.preset('ring'),onset:0,total:1000,...o});
let p=make({waveform:'pulse',cycleRepeat:'on',width:10,repeatPeriod:15,gap:5,repeatDuration:40});
const at=t=>M.eventDrive(p.input[0],Math.round(t/p.config.dt),p.config.dt);
assert.equal(at(0),1.8);assert.equal(at(10),0);assert.equal(at(15),1.8);assert.equal(at(39.5),1.8);assert.equal(at(40),0);
p=make({waveform:'sine',frequency:7,cycleRepeat:'off'});assert.ok(Math.abs(p.input[0].end-1000/7)<1e-9);
let old={...M.preset('ring'),onset:0,waveform:'sine',frequency:8,width:36};delete old.cycleRepeat;delete old.repeatDuration;const legacy=M.prepare(old);assert.equal(legacy.input[0].end,36);
p=make({waveform:'gaussian',width:40,center:180});const e=p.input[0],sigma=40/(2*Math.sqrt(2*Math.log(2)));
const valueAt=t=>M.eventDrive(e,Math.round((t-.25)/.5),.5);assert.ok(Math.abs(valueAt(180)/1.8-1)<.001);assert.ok(Math.abs(valueAt(200)/1.8-.5)<.01);
assert.ok(Math.abs(e.start-(180-3*sigma))<1e-10);assert.ok(Math.abs(e.end-(180+3*sigma))<1e-10);
let oldGaussian={...M.preset('ring'),waveform:'gaussian',onset:120,width:40};delete oldGaussian.center;assert.ok(Math.abs(M.prepare(oldGaussian).input[0].start-120)<1e-10);
assert.throws(()=>make({waveform:'gaussian',width:40,center:10}),/Center time/);
p=make({waveform:'exponential',decay:20});assert.ok(Math.abs(M.eventDrive(p.input[0],0,.5)-1.8*Math.exp(-.25/20))<1e-12);assert.equal(p.input[0].end,120);
p=make({waveform:'custom',cycleRepeat:'on',events:'0,30,1,1'});assert.equal(M.eventDrive(p.input[0],40,.5),1);
console.log('PASS: pulse train gaps and cutoff, single-cycle sine, legacy sine, Gaussian FWHM, exponential decay and custom isolation.');

// Legacy pulse configs migrate gap to period without changing the input train.
const legacyPulse={...M.preset('ring'),onset:0,width:10,gap:5,cycleRepeat:'on',repeatDuration:40};delete legacyPulse.repeatPeriod;
assert.equal(M.prepare(legacyPulse).config.repeatPeriod,15);
assert.throws(()=>make({waveform:'pulse',cycleRepeat:'on',width:20,repeatPeriod:10}),/Period/);
for(const waveform of ['gaussian','exponential']){
  const config={waveform,cycleRepeat:'on',repeatPeriod:30,repeatDuration:300,width:20,center:60,decay:20};
  const repeated=make(config),event=repeated.input[0],single=make({...config,cycleRepeat:'off'}).input[0];
  for(let step=0;step<1900;step++){
    const t=(step+.5)*repeated.config.dt;
    let expected=0;
    if(t>=event.start&&t<event.end){for(let k=0;single.start+k*30<=t;k++){const shifted={...single,start:single.start+k*30,end:single.end+k*30,begin:Math.floor((single.start+k*30)/.5),endStep:Math.ceil((single.end+k*30)/.5)};expected+=M.eventDrive(shifted,step,.5);}}
    assert.ok(Math.abs(M.eventDrive(event,step,.5)-expected)<1e-10,`${waveform} mismatch at ${t}`);
  }
}
console.log('PASS: Gaussian/exponential repeat equals summed shifted pulses, exact train cutoff, period validation and legacy gap migration.');
