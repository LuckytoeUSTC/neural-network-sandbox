// Response analyses run independently of the displayed experiment.
function createResponseAnalysis() {
  "use strict";
  function traces(result) {
    const { n, sample } = result.config, points = result.baseline.points;
    const onset = result.input.length ? Math.min(...result.input.map(e => e.start)) : 0;
    const first = Math.min(points - 1, Math.ceil(onset / sample));
    const data = Float64Array.from(result.stimulated.data, (v, i) => v - result.baseline.data[i]);
    return { data, n, points, first, onset, sample };
  }
  function stableResponseRange(result) {
    const {n,sample,total}=result.config,{points,data,first,onset}=traces(result);
    if(!result.input.length||first>=points-1)return null;
    const lo=new Float64Array(n).fill(Infinity),hi=new Float64Array(n).fill(-Infinity);
    let peak=0;
    for(let p=first;p<points;p++)for(let i=0;i<n;i++){const v=data[p*n+i];lo[i]=Math.min(lo[i],v);hi[i]=Math.max(hi[i],v);peak=Math.max(peak,Math.abs(v));}
    if(peak<1e-12)return null;
    const tolerance=Array.from(lo,(_,i)=>Math.max(1e-12,.01*Math.max(hi[i]-lo[i],peak*.001)));
    // A visibly decayed zero tail may still fluctuate relative to its tiny value.
    // Require both small network-scale amplitude and decay relative to each node's own peak.
    const quiet=Array.from(lo,(_,i)=>Math.max(1e-12,Math.min(.01*peak,.05*Math.max(Math.abs(lo[i]),Math.abs(hi[i])))));
    lo.fill(Infinity);hi.fill(-Infinity);
    let stable=points-1;
    // A suffix test examines ALL later samples, not just a locally flat interval.
    for(let p=points-1;p>=first;p--){
      let fits=true,decayed=true;
      for(let i=0;i<n;i++){const v=data[p*n+i];lo[i]=Math.min(lo[i],v);hi[i]=Math.max(hi[i],v);if(hi[i]-lo[i]>tolerance[i])fits=false;if(Math.max(Math.abs(lo[i]),Math.abs(hi[i]))>quiet[i])decayed=false;}
      if(!fits&&!decayed)break;stable=p;
    }
    const confirmed=(points-1-stable)*sample>=Math.max(80,8*sample);
    const lastInput=Math.max(...result.input.map(e=>{
      const constant=["step","pulse","paired"].includes(e.shape)&&e.cycleRepeat!=="on";
      return constant&&e.end>=total?e.start:e.end;
    }));
    const end=confirmed?Math.min(total,Math.ceil(Math.max(stable*sample+50,lastInput+50,onset+sample)/sample)*sample):total;
    return [Math.floor(onset/sample)*sample,end];
  }
  function strength(result) {
    const { n, sample } = result.config, points = result.baseline.points;
    const onset = result.input.length ? Math.min(...result.input.map(e => e.start)) : 0;
    const first = Math.min(points - 1, Math.ceil(onset / sample)), rms = new Float64Array(n);
    for (let p = first; p < points; p++) for (let i = 0; i < n; i++) {
      const k = p * n + i, delta = result.stimulated.data[k] - result.baseline.data[k]; rms[i] += delta * delta;
    }
    for (let i = 0; i < n; i++) rms[i] = Math.sqrt(rms[i] / Math.max(1, points - first));
    const max = Math.max(...rms);
    // Circle AREA, above a small visibility floor, is proportional to response RMS.
    const radii = Array.from(rms, v => max ? Math.sqrt(.16 + .84 * v / max) : 1);
    return { rms, radii, max };
  }
  function embedding(vectors, erm) {
    const n = vectors.length, norms = vectors.map(v => Math.sqrt(v.reduce((s, x) => s + x * x, 0)));
    const distances = new Float64Array(n * n);
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      let square = 0;
      for (let k = 0; k < vectors[i].length; k++) {
        const difference = (norms[i] ? vectors[i][k] / norms[i] : 0) - (norms[j] ? vectors[j][k] / norms[j] : 0);
        square += difference * difference;
      }
      distances[i * n + j] = distances[j * n + i] = Math.sqrt(square);
    }
    return erm.classical(distances, n);
  }
  // A local, signed sequence graph; distances are not forced onto a global time axis.
  function flow(result, erm) {
    if (result.config.model === "lif") throw new Error("Time flow is currently available for rate models.");
    if (result.config.n > 128) throw new Error("Time flow currently supports up to 128 neurons; reduce the network size.");
    if (result.config.pairing !== "matched") throw new Error("Choose Paired noise and run again for Time flow.");
    if (!result.input.some(e => e.strength !== 0)) throw new Error("Time flow needs a nonzero stimulus.");
    const trace = traces(result), {n, first, points, sample, data} = trace;
    const stride = Math.max(1, Math.ceil((points-first)/160)), step = stride*sample;
    const series = Array.from({length:n},(_,i)=>Float64Array.from({length:Math.ceil((points-first)/stride)},(_,b)=>{
      let sum=0, count=0; for(let p=first+b*stride;p<Math.min(points,first+(b+1)*stride);p++){sum+=data[p*n+i];count++;}return sum/count;
    }));
    const energy=series.map(a=>a.reduce((s,v)=>s+v*v,0)), peak=Math.max(...energy);
    let active=energy.map((v,i)=>v>Math.max(1e-20,peak*1e-4)?i:-1).filter(i=>i>=0);
    const unresponsive=energy.map((_,i)=>i).filter(i=>!active.includes(i));
    const window=Math.min(100,(points-first)*sample*.2), maxLag=Math.max(1,Math.floor(window/step));
    function atLag(i,j,k,start=0,end=series[i].length){
      const a=series[i],b=series[j],lo=Math.max(start,start-k),hi=Math.min(end,end-k),length=hi-lo;
      if(length<8)return null;
      let sa=0,sb=0,aa=0,bb=0,ab=0;
      for(let t=lo;t<hi;t++){const x=a[t],y=b[t+k];sa+=x;sb+=y;aa+=x*x;bb+=y*y;ab+=x*y;}
      const denom=Math.sqrt(Math.max(0,aa-sa*sa/length)*Math.max(0,bb-sb*sb/length));
      return {variance:Math.min(aa-sa*sa/length,bb-sb*sb/length),r:denom?Math.max(-1,Math.min(1,(ab-sa*sb/length)/denom)):0, retained:Math.min(aa/energy[i],bb/energy[j]),overlap:length/a.length};
    }
    const pairs=[];
    for(let a=0;a<active.length;a++)for(let b=a+1;b<active.length;b++){
      const i=active[a],j=active[b],zero=atLag(i,j,0);let best={...zero,k:0,score:Math.abs(zero.r)};
      for(let k=-maxLag;k<=maxLag;k++){
        const fit=atLag(i,j,k);if(!fit||fit.retained<.9||fit.overlap<.8)continue;
        const score=Math.abs(fit.r)*fit.retained;
        if(score>best.score+.005)best={...fit,k,score};
      }
      const boundary=Math.abs(best.k)===maxLag;
      const peaks=[];
      for(let k=-maxLag+1;k<maxLag;k++){
        const f=atLag(i,j,k),left=atLag(i,j,k-1),right=atLag(i,j,k+1);
        if(f&&f.retained>=.9&&f.overlap>=.8&&Math.abs(f.r)>=Math.abs(left.r)&&Math.abs(f.r)>=Math.abs(right.r)&&Math.abs(f.r)>.98*Math.abs(best.r))peaks.push(k);
      }
      const ambiguous=peaks.some(k=>Math.abs(k-best.k)>Math.max(2,Math.ceil(maxLag*.2)));
      const segments=[];
      for(let part=0;part<3;part++){
        const start=Math.floor(part*series[i].length/3),end=Math.floor((part+1)*series[i].length/3);
        let local=null;
        for(let k=-maxLag;k<=maxLag;k++){
          const f=atLag(i,j,k,start,end);
          if(!f||f.variance<Math.min(energy[i],energy[j])*.005||end-start-Math.abs(k)<(end-start)*.65)continue;
          if(!local||Math.abs(f.r)>Math.abs(local.r)+.005)local={r:f.r,k};
        }
        if(local&&Math.abs(local.r)>=.8&&Math.abs(local.k)<maxLag)segments.push(local);
      }
      const unstable=segments.length>=2&&segments.some(f=>Math.sign(f.r)!==Math.sign(best.r)||Math.abs(f.k-best.k)>Math.max(2,Math.abs(best.k)*.5));
      const drive=id=>JSON.stringify(result.input.filter(e=>e.cells?.includes(id)).map(({cells,...e})=>e));
      const commonDrive=drive(i)!=='[]'&&drive(i)===drive(j);
      pairs.push({i,j,r:best.r,zero:zero.r,lag:best.k*step,retained:best.retained,boundary,score:best.score,
        ambiguous,unstable,commonDrive,segments:segments.map(f=>({r:f.r,lag:f.k*step})),reliable:!boundary&&!ambiguous&&!unstable&&Math.abs(best.r)>=.8});
    }
    // Give synchrony and each temporal direction separate budgets. A synchronous
    // clique must not consume every nomination and erase delayed propagation.
    // Remove a long edge only when two strictly shorter, signed, additive delays
    // explain it with at least comparable correlation. This is redundancy, not causality.
    const directed=pairs.filter(e=>e.reliable&&Math.abs(e.lag)>step).map(e=>({e,from:e.lag>0?e.i:e.j,to:e.lag>0?e.j:e.i,d:Math.abs(e.lag)}));
    for(const ac of directed){
      const path=directed.find(ab=>ab.from===ac.from&&ab.d<ac.d-step/2&&directed.some(bc=>bc.from===ab.to&&bc.to===ac.to&&bc.d<ac.d-step/2&&Math.sign(ab.e.r)*Math.sign(bc.e.r)===Math.sign(ac.e.r)&&Math.abs(ab.d+bc.d-ac.d)<=step&&Math.min(Math.abs(ab.e.r),Math.abs(bc.e.r))>=Math.abs(ac.e.r)-.03));
      if(path)ac.e.via=path.to;
    }
    const keep=new Set();
    for(const i of active){
      const candidates=pairs.filter(e=>e.reliable&&e.via==null&&(e.i===i||e.j===i));
      const lag=e=>e.i===i?e.lag:-e.lag;
      for(const accept of [e=>Math.abs(lag(e))<=step,e=>lag(e)>step,e=>lag(e)<-step])
        candidates.filter(accept).sort((a,b)=>b.score-a.score).slice(0,3).forEach(e=>keep.add(e));
    }
    const edges=[...keep];
    const nearest=active.map(i=>Math.min(...edges.filter(e=>(e.i===i||e.j===i)&&Math.abs(e.lag)>step).map(e=>Math.abs(e.lag)))).filter(Number.isFinite).sort((a,b)=>a-b);
    const unit=nearest.length?nearest[Math.floor(nearest.length/2)]:step;
    for(const e of edges)e.forceRole=Math.abs(e.lag)<=1.5*unit?'attract':Math.abs(e.lag)<=4*unit?'repel':'none';
    const layoutEdges=edges.filter(e=>e.forceRole!=='none');
    const linked=new Set(layoutEdges.flatMap(e=>[e.i,e.j]));
    const isolated=active.filter(i=>!linked.has(i));
    active=active.filter(i=>linked.has(i));
    const excluded=[...unresponsive,...isolated].sort((a,b)=>a-b);
    if(!active.length) return {xy:new Float64Array(n*2).fill(.5),pairs,edges:layoutEdges,triples:0,unresponsive,isolated,excluded,window,step,groups:0,description:"No supported time-lag links; nodes are shown in the corner."};
    // Only positive, exactly synchronous responses share an initialization group.
    const parent=Array.from({length:n},(_,i)=>i);const find=i=>parent[i]===i?i:(parent[i]=find(parent[i]));
    for(const e of layoutEdges.filter(e=>e.lag===0&&e.r>.95).sort((a,b)=>b.score-a.score)) {
      const a=active.filter(i=>find(i)===find(e.i)),b=active.filter(i=>find(i)===find(e.j));
      if(find(e.i)===find(e.j))continue;
      // Complete-link synchrony: no transitive compression of a delayed pair.
      if(a.every(i=>b.every(j=>{const p=pairs.find(p=>p.i===Math.min(i,j)&&p.j===Math.max(i,j));return p?.reliable&&p.lag===0&&p.r>.95;}))) parent[find(e.j)]=find(e.i);
    }
    const groups=[...new Set(active.map(find))], groupIndex=new Map(groups.map((g,i)=>[g,i])), gCount=groups.length;
    const distance=new Float64Array(gCount*gCount).fill(Infinity);for(let g=0;g<gCount;g++)distance[g*gCount+g]=0;
    for(const e of layoutEdges){e.length=.12+.25*(1-Math.abs(e.r))+.65*Math.abs(e.lag)/Math.max(step,window)+(e.r<0?.12:0);
      const a=groupIndex.get(find(e.i)),b=groupIndex.get(find(e.j));if(a!==b)distance[a*gCount+b]=distance[b*gCount+a]=Math.min(distance[a*gCount+b],e.length);}
    for(let k=0;k<gCount;k++)for(let i=0;i<gCount;i++)for(let j=0;j<gCount;j++)distance[i*gCount+j]=Math.min(distance[i*gCount+j],distance[i*gCount+k]+distance[k*gCount+j]);
    // Embed disconnected components independently: no fabricated temporal distance.
    const components=[],seen=new Set(),groupXY=new Float64Array(gCount*2);
    for(let root=0;root<gCount;root++)if(!seen.has(root)){
      const component=Array.from({length:gCount},(_,i)=>i).filter(i=>Number.isFinite(distance[root*gCount+i]));
      component.forEach(i=>seen.add(i));components.push(component);
    }
    const columns=Math.ceil(Math.sqrt(components.length));
    components.forEach((component,ci)=>{
      const count=component.length,local=Float64Array.from(component.flatMap(i=>component.map(j=>distance[i*gCount+j])));
      const points=count>1?erm.classical(local,count):new Float64Array(2);
      let extent=1;for(const v of points)extent=Math.max(extent,Math.abs(v));
      component.forEach((g,k)=>{groupXY[2*g]=points[2*k]/extent+3*(ci%columns);groupXY[2*g+1]=points[2*k+1]/extent+3*Math.floor(ci/columns);});
    });
    const xy=new Float64Array(n*2);
    for(const g of groups){const members=active.filter(i=>find(i)===g),k=groupIndex.get(g);members.forEach((i,m)=>{
      const polarity=atLag(g,i,0)?.r<0?-1:1;xy[2*i]=groupXY[2*k]+.025*Math.cos(m*2.4);xy[2*i+1]=groupXY[2*k+1]+polarity*.035+.025*Math.sin(m*2.4);
    });}
    // Pair potentials only: local springs, finite-range middle-delay repulsion,
    // and collision avoidance. Every interaction has equal/opposite forces.
    const degree=new Float64Array(n);for(const e of layoutEdges){degree[e.i]++;degree[e.j]++;}
    const terms=layoutEdges.map(e=>({...e,w:e.score/Math.sqrt(degree[e.i]*degree[e.j]),radius:e.forceRole==='repel'?.65:e.r<0?.28:e.lag===0?.055:.12+.12*Math.abs(e.lag)/unit}));
    // A two-hop shortcut is not retained as an observed edge. Its additive delay
    // supplies a finite-range separation constraint, without a three-body line rule.
    for(const e of pairs.filter(e=>e.via!=null&&Math.abs(e.lag)>1.5*unit&&Math.abs(e.lag)<=4*unit&&linked.has(e.i)&&linked.has(e.j)))terms.push({...e,w:.25*e.score/Math.sqrt(degree[e.i]*degree[e.j]),radius:.65,forceRole:'repel'});
    function evaluate(pos){
      const gradient=new Float64Array(2*n);let energy=0;
      const term=(i,j,w,r,repel)=>{
        const dx=pos[2*j]-pos[2*i],dy=pos[2*j+1]-pos[2*i+1];
        if(repel&&dx*dx+dy*dy>=r*r)return;
        const d=Math.max(1e-10,Math.hypot(dx,dy));
        if(repel&&d>=r)return;
        const error=d-r;energy+=.5*w*error*error;
        const f=w*error/d;gradient[2*i]-=dx*f;gradient[2*i+1]-=dy*f;gradient[2*j]+=dx*f;gradient[2*j+1]+=dy*f;
      };
      for(const e of terms)term(e.i,e.j,e.w,e.radius,e.forceRole==='repel');
      for(let a=0;a<active.length;a++)for(let b=a+1;b<active.length;b++)term(active[a],active[b],.3,.045,true);
      return {energy,gradient};
    }
    let state=evaluate(xy),initialEnergy=state.energy,iterations=0,converged=false;
    for(;iterations<6000;iterations++){
      let residual=0;for(const i of active)residual=Math.max(residual,Math.hypot(state.gradient[2*i],state.gradient[2*i+1]));
      if(residual<1e-4){converged=true;break;}
      let alpha=.4,accepted=false;
      const slope=state.gradient.reduce((s,v)=>s+v*v,0);
      for(let backtrack=0;backtrack<16;backtrack++){
        const candidate=Float64Array.from(xy,(v,k)=>v-alpha*state.gradient[k]),next=evaluate(candidate);
        if(next.energy<=state.energy-1e-4*alpha*slope){xy.set(candidate);state=next;accepted=true;break;}
        alpha*=.5;
      }
      if(!accepted)break;
    }
    const solver={initialEnergy,energy:state.energy,iterations,converged,residual:Math.max(...active.map(i=>Math.hypot(state.gradient[2*i],state.gradient[2*i+1])))};
    let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity;
    for(const i of active){minX=Math.min(minX,xy[2*i]);maxX=Math.max(maxX,xy[2*i]);minY=Math.min(minY,xy[2*i+1]);maxY=Math.max(maxY,xy[2*i+1]);}
    const span=Math.max(.1,maxX-minX,maxY-minY);for(const i of active){xy[2*i]=.5+.8*(xy[2*i]-(minX+maxX)/2)/span;xy[2*i+1]=.5+.8*(xy[2*i+1]-(minY+maxY)/2)/span;}
    excluded.forEach(i=>{xy[2*i]=xy[2*i+1]=.5;});
    return {components:components.map(component=>active.filter(i=>component.includes(groupIndex.get(find(i))))),syncGroups:groups.map(g=>active.filter(i=>find(i)===g)),xy,pairs,edges:layoutEdges,solver,lagUnit:unit,triples:0,unresponsive,isolated,excluded,window,step,groups:gCount,description:`${layoutEdges.length} retained lag relationships · ${excluded.length} nodes outside the flow layout.`};
  }

  function profileStorage(n, bins) {
    // Exact features for classroom presets; bounded memory for larger experiments.
    const exact = n <= 64, dimensions = exact ? n * bins : 128;
    const response = Array.from({ length: n }, () => new Float64Array(dimensions));
    const influence = Array.from({ length: n }, () => new Float64Array(dimensions));
    function add(row, feature, value) {
      if (exact) { row[feature] += value; return; }
      for (let k = 0; k < 3; k++) {
        let hash = Math.imul(feature + 1, 0x9e3779b1 ^ (k * 0x85ebca6b)); hash ^= hash >>> 16;
        row[(hash >>> 0) % dimensions] += (hash & 256 ? 1 : -1) * value / Math.sqrt(3);
      }
    }
    return { response, influence, exact, dimensions, add };
  }
  function probeTemplates(result) {
    const seen=new Set();return [...new Set(result.input.flatMap(e=>e.cells))].sort((a,b)=>a-b).filter(i=>{
      const key=JSON.stringify(result.input.filter(e=>e.cells.includes(i)).map(({cells,...e})=>e));
      if(seen.has(key))return false;seen.add(key);return true;
    });
  }
  function probeInput(result,source,template=result.probeTemplate??probeTemplates(result)[0]) {
    return result.input.filter(e=>e.cells.includes(template)).map(e=>({...e,cells:[source]}));
  }
  function survey(result, model, erm, progress = () => {}) {
    if (!result.input.some(e => e.strength !== 0)) throw new Error("Enable a nonzero stimulus and run before comparing input and influence profiles.");
    const config = { ...result.config, pairing: "matched" }, n = config.n, bins = 16;
    const first = Math.min(result.baseline.points - 1, Math.ceil(Math.min(...result.input.map(e => e.start)) / config.sample));
    const count = result.baseline.points - first, storage = profileStorage(n, bins);
    const responseRMS = new Float64Array(n), influenceRMS = new Float64Array(n);
    let maxActivity = 0, maxRMS = 0;
    for (let source = 0; source < n; source++) {
      const input = probeInput(result,source);
      const run = model.simulateStimulus(config, result.network, input);
      const runEnergy = new Float64Array(n);
      const means = new Float64Array(n * bins), sizes = new Uint32Array(bins);
      for (let p = first; p < run.points; p++) {
        const b = Math.min(bins - 1, Math.floor((p - first) * bins / count)); sizes[b]++;
        for (let target = 0; target < n; target++) {
          const delta = run.data[p * n + target] - result.baseline.data[p * n + target];
          maxActivity = Math.max(maxActivity, Math.abs(delta)); runEnergy[target] += delta*delta;
          means[target * bins + b] += delta; responseRMS[target] += delta * delta; influenceRMS[source] += delta * delta;
        }
      }
      for (let target = 0; target < n; target++) for (let b = 0; b < bins; b++) {
        const value = means[target * bins + b] / Math.max(1, sizes[b]);
        storage.add(storage.response[target], source * bins + b, value);
        storage.add(storage.influence[source], target * bins + b, value);
      }
      for (const e of runEnergy) maxRMS = Math.max(maxRMS, Math.sqrt(e/count));
      progress({ completed: source + 1, total: n });
    }
    const output = { exact: storage.exact, bins, dimensions: storage.dimensions };
    for (const [name, vectors, rms] of [["responses", storage.response, responseRMS], ["influence", storage.influence, influenceRMS]]) {
      for (let i = 0; i < n; i++) rms[i] = Math.sqrt(rms[i] / (n * count));
      const xy = embedding(vectors, erm); let extent = 1e-10;
      for (const value of xy) extent = Math.max(extent, Math.abs(value));
      for (let k = 0; k < xy.length; k++) xy[k] = .5 + .4 * xy[k] / extent;
      output[name] = { xy, rms, maxActivity, maxRMS, vectors, description: `${n} single-node probes · ${bins} time bins · ${storage.exact ? "exact profiles" : "128-feature approximation"}. ${name === "responses" ? "Nearby neurons respond similarly across stimulus sites." : "Nearby input sites produce similar population responses."}` };
    }
    return output;
  }
  return { traces, probeTemplates, probeInput, stableResponseRange, strength, flow, survey, embedding, profileStorage };
}
(function () {
  const api = createResponseAnalysis(), cache = new WeakMap(), probes = new WeakMap();
  let analysisSource,probeSource;
  // One lifecycle for both jobs: cancellation and every failure release the worker.
  function workerJob(code,payload,signal,progress) {
    return new Promise((resolve,reject)=>{
      signal.throwIfAborted();
      const url=URL.createObjectURL(new Blob([code],{type:"text/javascript"}));
      let worker;try{worker=new Worker(url);}finally{URL.revokeObjectURL(url);}
      const finish=()=>{worker.terminate();signal.removeEventListener("abort",abort);};
      const abort=()=>{finish();reject(signal.reason);};
      signal.addEventListener("abort",abort,{once:true});
      worker.onerror=e=>{finish();reject(new Error(e.message));};
      worker.onmessageerror=()=>{finish();reject(new Error("Could not read the background analysis result."));};
      worker.onmessage=({data})=>{
        if(data.progress){progress?.(data.progress);return;}
        finish();if(data.error)reject(new Error(data.error));else resolve(data.value);
      };
      try{worker.postMessage(payload);}catch(error){finish();reject(error);}
    });
  }
  api.run = async function(result,kind,signal,progress,template) {
    signal.throwIfAborted();
    const all=cache.get(result)||{};cache.set(result,all);
    const saved=all[template??"default"]||{};all[template??"default"]=saved;
    if(saved[kind])return saved[kind];
    analysisSource ??= `${NeuroModel.workerSource()}\nconst E=(${createERM.toString()})();const A=(${createResponseAnalysis.toString()})();onmessage=({data})=>{try{const value=data.kind==='timing'?A.flow(data.result,E):A.survey(data.result,NeuroModel,E,p=>postMessage({progress:p}));postMessage({value});}catch(e){postMessage({error:e.message});}};`;
    const value=await workerJob(analysisSource,{kind,result:{probeTemplate:template,config:result.config,network:result.network,input:result.input,baseline:{data:result.baseline.data,points:result.baseline.points},stimulated:kind==="timing"?{data:result.stimulated.data,points:result.stimulated.points}:undefined}},signal,progress);
    if(kind==="timing")saved.timing=value;
    else{saved.responses=value.responses;saved.influence=value.influence;}
    return saved[kind];
  };
  api.probe = async function(result,source,signal,template) {
    signal.throwIfAborted();
    const key=`${source}:${template??"default"}`;
    let saved=probes.get(result);if(!saved){saved=new Map();probes.set(result,saved);}
    if(saved.has(key)){const run=saved.get(key);saved.delete(key);saved.set(key,run);return run;}
    probeSource ??= `${NeuroModel.workerSource()}\nonmessage=({data:r})=>{try{postMessage({value:NeuroModel.simulateStimulus({...r.config,pairing:'matched'},r.network,r.input)});}catch(e){postMessage({error:e.message});}};`;
    const run=await workerJob(probeSource,{config:result.config,network:result.network,input:api.probeInput(result,source,template)},signal);
    saved.set(key,run);while(saved.size>4)saved.delete(saved.keys().next().value);
    return run;
  };

  globalThis.NeuroResponse = api;
  if (typeof module !== "undefined") module.exports = api;
})();
