(() => {
  "use strict";
  const canonical = value => {
    if (ArrayBuffer.isView(value)) return Array.from(value);
    if (Array.isArray(value)) return value.map(canonical);
    if (value && typeof value === "object") return Object.fromEntries(Object.keys(value).sort().filter(k => value[k] !== undefined).map(k => [k, canonical(value[k])]));
    return value;
  };
  function hash(value) {
    const text = JSON.stringify(canonical(value)); let a=2166136261,b=3339675911;
    for(let i=0;i<text.length;i++){const c=text.charCodeAt(i);a=Math.imul(a^c,16777619);b=Math.imul(b^c,2246822519);}
    return (a>>>0).toString(16).padStart(8,"0")+(b>>>0).toString(16).padStart(8,"0");
  }
  const safe = value => String(value ?? "").replace(/[^a-zA-Z0-9.+-]+/g,"-").replace(/^-+|-+$/g,"");
  const short = (value,n=22) => safe(value).slice(0,n);
  function name(file, config, extra = {}, preset = "") {
    const c=config || {}, dot=file.lastIndexOf("."), ext=file.slice(dot), kind=file.slice(0,dot).replace(/^neural-network-/,"");
    const stimulus = c.waveform === "off" ? "stim-off" : c.waveform === "custom" ? `stim-custom${String(c.events||"").trim().split(/\n/).filter(Boolean).length}` : `stim-${safe(c.waveform)}-a${c.amplitude}-on${c.onset}-w${c.width}-to${short(c.targets)}`;
    const parts=[preset || c.topology || "custom",kind,`n${c.n}`,`t${c.total}ms`,stimulus];
    if(c.cycleRepeat === "on") parts.push(`repeat${c.repeatDuration}-period${c.waveform === "sine" ? 1000/c.frequency : c.repeatPeriod}`);
    if(extra.layout) parts.push(extra.layout,extra.condition || "",`node${extra.nodeSize ?? 1}`,extra.territory ? `color${extra.colorBlockSize ?? 1}` : "color-off",`speed${extra.speed ?? 1}`);
    return parts.map(safe).filter(Boolean).join("_").slice(0,210)+"_"+hash({config:c,extra})+ext;
  }
  globalThis.NeuroExport={name,hash};
})();
