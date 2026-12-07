/* ERM geometry: fit the correlation kernel, initialize by classical MDS,
   then minimize Sammon stress with weighted SMACOF. No neural dynamics change. */
function createERM() {
  "use strict";
  let squareDistances;
  function quantile(a, q) { const x = q * (a.length - 1), i = Math.floor(x); return a[i] + (a[Math.min(i + 1, a.length - 1)] - a[i]) * (x - i); }
  function fit(correlations) {
    const magnitudes = Array.from(correlations, Math.abs).filter(x => Number.isFinite(x)).sort((a,b) => a-b);
    if (magnitudes.length < 3 || quantile(magnitudes,.95)-quantile(magnitudes,.05) < 1e-8)
      throw new Error("ERM needs at least three varying neuron pairs with a spread of correlations. Use Correlation for this recording.");
    const epsilon = 1/32, dimension = 2;
    // Eq. 21: log h(R) = intercept - (1+d/mu) log R. Record this
    // tail estimate, but small networks often lack a usable power-law tail.
    const positive = Array.from(correlations).filter(x => x > 1e-6 && x < 1-1e-8).sort((a,b)=>a-b);
    let tail = null;
    if (positive.length >= 24) {
      const lo = quantile(positive,.3), hi = quantile(positive,.95), bins = 10;
      if (hi > lo * 1.5) {
        const logLo=Math.log(lo), step=(Math.log(hi)-logLo)/bins, counts=new Uint32Array(bins);
        for(const r of positive) {const k=Math.floor((Math.log(r)-logLo)/step);if(k>=0&&k<bins)counts[k]++;}
        const rows=[];
        for(let k=0;k<bins;k++)if(counts[k]>=2)rows.push([logLo+(k+.5)*step,Math.log(counts[k]/correlations.length/(Math.exp(logLo+(k+1)*step)-Math.exp(logLo+k*step)))]);
        if(rows.length>=4){const mx=rows.reduce((a,r)=>a+r[0],0)/rows.length,my=rows.reduce((a,r)=>a+r[1],0)/rows.length;let xx=0,xy=0,yy=0;for(const [x,y]of rows){xx+=(x-mx)**2;xy+=(x-mx)*(y-my);yy+=(y-my)**2;}const slope=xy/xx,intercept=my-slope*mx;
          if(slope < -1.01){const mu=-dimension/(slope+1),L=epsilon*Math.sqrt(2*Math.PI/(mu*Math.exp(intercept)));tail={mu,L,r2:yy?xy*xy/(xx*yy):0,bins:rows.length};}
        }
      }
    }
    // Fit the full kernel to pair-correlation quantiles under the same uniform
    // square model. Deterministic quadrature avoids sparse histogram bin noise.
    if(!squareDistances){const radical=(i,b)=>{let x=0,f=1/b;while(i){x+=(i%b)*f;i=Math.floor(i/b);f/=b;}return x;};squareDistances=Array.from({length:16384},(_,i)=>Math.hypot(radical(i+1,2)-radical(i+1,5),radical(i+1,3)-radical(i+1,7))).sort((a,b)=>a-b);}
    const samples=Array.from({length:64},(_,i)=>{const q=.025+.95*(i+.5)/64;return [quantile(squareDistances,q),Math.log(Math.max(1e-8,quantile(magnitudes,1-q)))];});
    const loss=(logMu,logRatio)=>{const mu=Math.exp(logMu),ratio=Math.exp(logRatio);let sum=0;for(const [u,y]of samples){const residual=-mu/2*Math.log1p((ratio*u)**2)-y;sum+=residual*residual;}return sum/samples.length;};
    const bounds=[Math.log(.02),Math.log(20),Math.log(.01),Math.log(1e6)];
    let best={loss:Infinity},a=bounds[0],b=bounds[1],c=bounds[2],d=bounds[3];
    for(let pass=0;pass<5;pass++){const dx=(b-a)/20,dy=(d-c)/20;for(let i=0;i<=20;i++)for(let j=0;j<=20;j++){const x=a+i*dx,y=c+j*dy,value=loss(x,y);if(value<best.loss)best={x,y,loss:value};}a=Math.max(bounds[0],best.x-dx);b=Math.min(bounds[1],best.x+dx);c=Math.max(bounds[2],best.y-dy);d=Math.min(bounds[3],best.y+dy);}
    const mean=samples.reduce((v,p)=>v+p[1],0)/samples.length,variance=samples.reduce((v,p)=>v+(p[1]-mean)**2,0)/samples.length;
    const boundary=best.x-bounds[0]<.002||bounds[1]-best.x<.002||best.y-bounds[2]<.002||bounds[3]-best.y<.002;
    return {dimension,epsilon,mu:Math.exp(best.x),L:epsilon*Math.exp(best.y),logRMSE:Math.sqrt(best.loss),r2:variance?1-best.loss/variance:0,negativeFraction:Array.from(correlations).filter(x=>x<0).length/correlations.length,boundary,tail,method:"uniform-square-quantiles"};
  }
  function prepare(correlationLinks,n) {
    const correlations=Float64Array.from({length:correlationLinks.length/4},(_,i)=>Math.max(-1,Math.min(1,1-(correlationLinks[i*4+3]/.28)**2/2)));
    const parameters=fit(correlations),{epsilon,mu,L}=parameters;
    const links=Float64Array.from(correlationLinks),lengths=[];
    for(let i=0;i<correlations.length;i++){
      const r=Math.max(1e-8,Math.abs(correlations[i]));
      // Work in log distance to avoid overflow at small fitted mu.
      const exponent=-2*Math.log(r)/mu;
      const logDistance=Math.log(epsilon)+(exponent>40?exponent/2:Math.log(Math.expm1(exponent))/2);
      const distance=logDistance>Math.log(L)?L*(1+logDistance-Math.log(L)):Math.exp(logDistance);
      links[i*4+3]=distance;if(distance>0)lengths.push(distance);
    }
    lengths.sort((a,b)=>a-b);const median=quantile(lengths,.5)||1,scale=.28/median;
    for(let k=0;k<links.length;k+=4){const distance=Math.max(1e-6,links[k+3]*scale);links[k+3]=distance;links[k+2]=1/distance;}
    return {links,parameters:{...parameters,displayScale:scale,distanceFloor:1e-6}};
  }
  function jacobi(matrix,n) {
    const a=Float64Array.from(matrix),vectors=new Float64Array(n*n);for(let i=0;i<n;i++)vectors[i*n+i]=1;
    const tol=Math.max(1e-15,...Array.from({length:n},(_,i)=>Math.abs(a[i*n+i])))*1e-13;
    for(let sweep=0;sweep<60;sweep++){let changed=false;
      for(let p=0;p<n-1;p++)for(let q=p+1;q<n;q++){const v=a[p*n+q];if(Math.abs(v)<=tol)continue;changed=true;const ratio=(a[q*n+q]-a[p*n+p])/(2*v),t=(ratio>=0?1:-1)/(Math.abs(ratio)+Math.hypot(ratio,1)),c=1/Math.hypot(t,1),s=t*c;a[p*n+p]-=t*v;a[q*n+q]+=t*v;a[p*n+q]=a[q*n+p]=0;
        for(let k=0;k<n;k++){if(k!==p&&k!==q){const x=a[k*n+p],y=a[k*n+q];a[k*n+p]=a[p*n+k]=c*x-s*y;a[k*n+q]=a[q*n+k]=s*x+c*y;}const x=vectors[k*n+p],y=vectors[k*n+q];vectors[k*n+p]=c*x-s*y;vectors[k*n+q]=s*x+c*y;}
      }if(!changed)break;
    }
    return {values:Array.from({length:n},(_,i)=>a[i*n+i]),vectors};
  }
  function classical(distances,n) {
    const means=new Float64Array(n);let total=0;
    for(let i=0;i<n;i++)for(let j=0;j<n;j++){means[i]+=distances[i*n+j]**2/n;}
    for(const m of means)total+=m/n;
    const gram=Float64Array.from(distances,(v,k)=>-.5*(v*v-means[Math.floor(k/n)]-means[k%n]+total));
    let eigen, basis=null,dimension=n;
    if(n<=96)eigen=jacobi(gram,n);
    else {
      // Lanczos with full reorthogonalization: compute only the leading MDS axes.
      basis=[];const alpha=[],beta=[];let q=Float64Array.from({length:n},(_,i)=>Math.sin(i*1.618+1)),norm=Math.hypot(...q);for(let i=0;i<n;i++)q[i]/=norm;
      for(let k=0;k<Math.min(n,96);k++){
        basis.push(q);const z=new Float64Array(n);for(let i=0;i<n;i++)for(let j=0;j<n;j++)z[i]+=gram[i*n+j]*q[j];
        let a=0;for(let i=0;i<n;i++)a+=q[i]*z[i];alpha.push(a);
        for(let pass=0;pass<2;pass++)for(const v of basis){let dot=0;for(let i=0;i<n;i++)dot+=v[i]*z[i];for(let i=0;i<n;i++)z[i]-=dot*v[i];}
        norm=Math.hypot(...z);
        if(norm<1e-12){
          // Restart in the orthogonal complement to retain repeated eigenvalues.
          beta.push(0);q=Float64Array.from({length:n},(_,i)=>Math.sin((i+1)*(k+2)*1.618)+Math.cos((i+1)*(k+3)*.719));
          for(let pass=0;pass<2;pass++)for(const v of basis){let dot=0;for(let i=0;i<n;i++)dot+=q[i]*v[i];for(let i=0;i<n;i++)q[i]-=dot*v[i];}
          norm=Math.hypot(...q);if(norm<1e-12)break;for(let i=0;i<n;i++)q[i]/=norm;
        }else{beta.push(norm);q=Float64Array.from(z,v=>v/norm);}
      }
      dimension=basis.length;const tri=new Float64Array(dimension*dimension);for(let i=0;i<dimension;i++){tri[i*dimension+i]=alpha[i];if(i+1<dimension)tri[i*dimension+i+1]=tri[(i+1)*dimension+i]=beta[i];}eigen=jacobi(tri,dimension);
    }
    const order=Array.from({length:dimension},(_,i)=>i).sort((a,b)=>eigen.values[b]-eigen.values[a]);const xy=new Float64Array(n*2);
    for(let axis=0;axis<Math.min(2,dimension);axis++){const col=order[axis],scale=Math.sqrt(Math.max(0,eigen.values[col]));for(let i=0;i<n;i++){let value=0;if(basis){for(let k=0;k<dimension;k++)value+=basis[k][i]*eigen.vectors[k*dimension+col];}else value=eigen.vectors[i*dimension+col];xy[2*i+axis]=scale*value;}}
    return xy;
  }
  function system(initial,links,options={}) {
    const totalN=initial.length/2,ids=[...new Set(Array.from(links).filter((_,i)=>i%4<2))].sort((a,b)=>a-b),n=ids.length,index=new Map(ids.map((id,i)=>[id,i]));
    const distances=new Float64Array(n*n),weights=new Float64Array(n*n),diagonal=new Float64Array(n);let targetSum=0;
    for(let k=0;k<links.length;k+=4){const i=index.get(links[k]),j=index.get(links[k+1]),d=links[k+3],w=1/d;distances[i*n+j]=distances[j*n+i]=d;weights[i*n+j]=weights[j*n+i]=w;diagonal[i]+=w;diagonal[j]+=w;targetSum+=d;}
    const xy=Float64Array.from(initial);let local=options.resume?Float64Array.from(ids.flatMap(id=>[initial[2*id],initial[2*id+1]])):classical(distances,n);
    // Align the MDS axes to the current view by a rigid transform, preserving distances.
    let cx=0,cy=0,lx=0,ly=0;for(let i=0;i<n;i++){cx+=initial[2*ids[i]]/n;cy+=initial[2*ids[i]+1]/n;lx+=local[2*i]/n;ly+=local[2*i+1]/n;}
    let dot=0,cross=0;for(let i=0;i<n;i++){const x=local[2*i]-lx,y=local[2*i+1]-ly,u=initial[2*ids[i]]-cx,v=initial[2*ids[i]+1]-cy;dot+=x*u+y*v;cross+=x*v-y*u;}const angle=Math.atan2(cross,dot),cos=Math.cos(angle),sin=Math.sin(angle);
    for(let i=0;i<n;i++){const x=local[2*i]-lx,y=local[2*i+1]-ly;local[2*i]=x*cos-y*sin;local[2*i+1]=x*sin+y*cos;}
    const stress=values=>{let sum=0;for(let i=0;i<n;i++)for(let j=i+1;j<n;j++){const error=Math.hypot(values[2*i]-values[2*j],values[2*i+1]-values[2*j+1])-distances[i*n+j];sum+=weights[i*n+j]*error*error;}return targetSum?sum/targetSum:0;};
    // Factor the fixed weighted Laplacian once for small networks. At larger n,
    // preconditioned conjugate gradients avoids an O(n^3) dense factorization.
    let factor=null;const gauge=n?Math.max(...diagonal)/n:1;
    if(n<=128&&n>1){factor=new Float64Array(n*n);for(let i=0;i<n;i++)for(let j=0;j<=i;j++){let value=(i===j?diagonal[i]:-weights[i*n+j])+gauge;for(let k=0;k<j;k++)value-=factor[i*n+k]*factor[j*n+k];factor[i*n+j]=i===j?Math.sqrt(Math.max(1e-20,value)):value/factor[j*n+j];}}
    const multiply=(v,out)=>{let sum=0;for(const x of v)sum+=x;for(let i=0;i<n;i++){let value=diagonal[i]*v[i]+gauge*sum;for(let j=0;j<n;j++)value-=weights[i*n+j]*v[j];out[i]=value;}};
    function solve(rhs,guess){
      const x=Float64Array.from(guess);
      if(factor){for(let i=0;i<n;i++){let value=rhs[i];for(let j=0;j<i;j++)value-=factor[i*n+j]*x[j];x[i]=value/factor[i*n+i];}for(let i=n-1;i>=0;i--){let value=x[i];for(let j=i+1;j<n;j++)value-=factor[j*n+i]*x[j];x[i]=value/factor[i*n+i];}return x;}
      const r=new Float64Array(n),z=new Float64Array(n),p=new Float64Array(n),ap=new Float64Array(n);multiply(x,ap);let rz=0,norm=0;for(let i=0;i<n;i++){r[i]=rhs[i]-ap[i];p[i]=z[i]=r[i]/(diagonal[i]+gauge);rz+=r[i]*z[i];norm+=rhs[i]*rhs[i];}
      for(let iter=0;iter<Math.min(n,80)&&rz>1e-26;iter++){multiply(p,ap);let denom=0;for(let i=0;i<n;i++)denom+=p[i]*ap[i];if(denom<=0)break;const alpha=rz/denom;let residual=0;for(let i=0;i<n;i++){x[i]+=alpha*p[i];r[i]-=alpha*ap[i];residual+=r[i]*r[i];}if(residual<Math.max(1e-24,norm*1e-14))break;let next=0;for(let i=0;i<n;i++){z[i]=r[i]/(diagonal[i]+gauge);next+=r[i]*z[i];}for(let i=0;i<n;i++)p[i]=z[i]+next/rz*p[i];rz=next;}
      return x;
    }
    let iteration=0,current=stress(local),initialStress=current,converged=n<2,pinned=null,gradient=Infinity;
    const publish=()=>{for(let i=0;i<n;i++){xy[2*ids[i]]=local[2*i]+cx;xy[2*ids[i]+1]=local[2*i+1]+cy;}};publish();
    function step(){
      if(pinned !== null){return {xy,iteration,stress:current,initialStress,gradient,converged:false,done:false};}
      if(!converged){const bx=new Float64Array(n),by=new Float64Array(n);
        for(let i=0;i<n;i++)for(let j=i+1;j<n;j++){let dx=local[2*i]-local[2*j],dy=local[2*i+1]-local[2*j+1],r=Math.hypot(dx,dy);if(r<1e-14){const a=i*2.399+j*1.71;dx=Math.cos(a)*1e-12;dy=Math.sin(a)*1e-12;r=1e-12;}const v=weights[i*n+j]*distances[i*n+j]/r;bx[i]+=v*dx;bx[j]-=v*dx;by[i]+=v*dy;by[j]-=v*dy;}
        const x=solve(bx,Float64Array.from({length:n},(_,i)=>local[2*i])),y=solve(by,Float64Array.from({length:n},(_,i)=>local[2*i+1]));let next=Float64Array.from({length:2*n},(_,i)=>i%2?y[i>>1]:x[i>>1]),value=stress(next);
        // Safeguard inexact large-n linear solves while retaining monotone stress.
        for(let shrink=0;value>current+1e-12&&shrink<16;shrink++){for(let i=0;i<next.length;i++)next[i]=(next[i]+local[i])/2;value=stress(next);}
        if(value<=current+1e-12){local=next;current=value;}
        gradient=0;const gx=new Float64Array(n),gy=new Float64Array(n);
        for(let i=0;i<n;i++)for(let j=i+1;j<n;j++){const dx=local[2*i]-local[2*j],dy=local[2*i+1]-local[2*j+1],r=Math.max(1e-14,Math.hypot(dx,dy)),v=2*weights[i*n+j]*(r-distances[i*n+j])/r/targetSum;gx[i]+=v*dx;gx[j]-=v*dx;gy[i]+=v*dy;gy[j]-=v*dy;}
        for(let i=0;i<n;i++)gradient=Math.max(gradient,Math.hypot(gx[i],gy[i]));iteration++;converged=current<1e-4||gradient<1e-4;publish();
      }
      return {xy,iteration,stress:current,initialStress,gradient,converged,done:converged||iteration>=500};
    }
    return {step,stress:()=>current,pin(id,x,y){if(id==null){pinned=null;converged=false;iteration=0;current=stress(local);return;}pinned=id;const i=index.get(id);xy[2*id]=x;xy[2*id+1]=y;if(i!==undefined){local[2*i]=x-cx;local[2*i+1]=y-cy;}},parameters:options.parameters};
  }
  return {fit,prepare,classical,system};
}
const NeuroERM=createERM();
if(typeof globalThis!=="undefined")globalThis.NeuroERM=NeuroERM;
if(typeof module!=="undefined")module.exports={...NeuroERM,createERM};
