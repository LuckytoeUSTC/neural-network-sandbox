(() => {
  "use strict";

  // Comparison is a view over completed runs. It never simulates or edits a run.
  function render({ root, controls, reference, current, state = {}, labels = {}, gifFrameInterval = () => 20, onExportReference, onUnpin, onInfo, onViewChange, onConditionChange }) {
    const V = globalThis.NeuroViz, M = globalThis.NeuroModel, UI = globalThis.NeuroUI;
    const charts = new Set();
    let disposed = false, events = null;
    let sharedValueRange, timeRange, duration = 0, timeStep = 1, playButton, timeDisplay;
    let graphUpdates = [], graphExports = [], colorScales = {};
    const scaleCache = new Map();
    const measures = new Map();
    let additionalInfo = "";
    root.classList.add("neuro-compare");
    state.view = reference?.chartKind || state.view || "connectivity";
    if (!["baseline", "stimulated", "delta", "overlay"].includes(state.condition)) state.condition = "stimulated";
    if (!["structure", "baseline", "stimulated", "delta"].includes(state.graphMode)) state.graphMode = "stimulated";
    if (!Number.isFinite(state.time)) state.time = 0;
    for (const side of ["reference", "current"]) {
      if (!Number.isInteger(state[side + "Node"])) state[side + "Node"] = 0;
    }

    const el = (tag, text, className) => {
      const node = document.createElement(tag);
      if (text !== undefined) node.textContent = text;
      if (className) node.className = className;
      return node;
    };
    function listen(node, type, action) {
      node.addEventListener(type, action, { signal: events.signal });
    }
    function button(text, action, key) {
      const node = el("button", text, "cmp-button");
      node.type = "button";
      node.dataset.cmpFocus = key;
      listen(node, "click", action);
      return node;
    }
    function select(label, options, value, action, key) {
      const wrap = el("label", undefined, "cmp-control"), name = el("span", label), input = el("select");
      input.dataset.cmpFocus = key;
      input.setAttribute("aria-label", label || "Displayed activity");
      for (const [id, text] of Object.entries(options)) {
        const option = el("option", text);
        option.value = id;
        input.append(option);
      }
      input.value = String(value);
      listen(input, "change", () => { action(input.value); input.blur(); });
      wrap.append(name, input);
      return wrap;
    }
    function update(key, value) {
      if (["view", "graphMode"].includes(key)) state.playing = false;
      state[key] = value;
      if (key === "condition") state.showInput = value !== "baseline";
      if (["condition", "graphMode"].includes(key)) onConditionChange?.(value);
      if (key === "view") onViewChange?.();
      draw();
    }
    function attach(chart, parent) {
      charts.add(chart);
      parent.append(chart);
      return chart;
    }
    function clearCharts() {
      for (const chart of charts) chart.dispose?.();
      charts.clear();
    }
    function modelName(config) { return M.models[config.model] ?? config.model; }
    function topologyName(config) { return M.topologies[config.topology] ?? config.topology; }
    function idsFor(run) {
      return Array.from(run.observed ?? []).filter(id => Number.isInteger(id) && id >= 0 && id < run.result.config.n);
    }
    function selectedIds(side, run) {
      const available = idsFor(run), key = side + "Ids";
      // Only explicit selections are stored; the default follows the full readout.
      const ids = state[key]?.filter(id => available.includes(id));
      state[key] = ids?.length ? ids : null;
      return state[key] ?? available;
    }
    function valueAt(run, condition, point, id) {
      const offset = point * run.result.config.n + id;
      if (condition === "delta") return run.result.stimulated.data[offset] - run.result.baseline.data[offset];
      return run.result[condition].data[offset];
    }
    function recordedValueAt(run, condition, point, id) {
      if (!run.recording?.projected) return valueAt(run, condition, point, id);
      const offset = point * run.recording.m + id;
      if (condition === "delta") return run.recording.stimulated.data[offset] - run.recording.baseline.data[offset];
      return run.recording[condition].data[offset];
    }
    function fieldName(key) {
      return labels[key] ?? key.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, c => c.toUpperCase());
    }
    function fieldValue(key, value) {
      if (value === undefined || value === null) return "Not set";
      if (key === "matrix" || key === "events") {
        const text = String(value), rows = text.split(/\r?\n/).filter(line => line.trim()).length;
        return text.trim() ? `${rows} non-empty rows · ${text.length} characters` : "Empty";
      }
      const option = M.choices?.[key]?.[value];
      if (option) return option;
      if (Array.isArray(value)) return value.join(", ");
      const text = String(value);
      // Long programs are summarized, never injected as HTML or laid out in full.
      return text.length > 100 ? `${text.length} characters (text differs)` : text;
    }
    function comparisonRanges() {
      const runs = [reference, current].filter(run => run?.result);
      const sameUnits = runs.every(run => (run.result.config.model === "lif") === (runs[0].result.config.model === "lif"));
      sharedValueRange = undefined;
      timeRange = [state.first ?? 0, state.last ?? Math.max(...runs.map(run => run.result.config.total))];
      duration = Math.min(...runs.map(run => run.result.config.total));
      timeStep = Math.min(...runs.map(run => run.result.config.sample));
      state.time = Math.max(0, Math.min(duration, state.time));
      if (state.view === "connectivity" && state.graphMode !== "structure") {
        if (!scaleCache.has(state.graphMode)) {
          const scales = {};
          const sharedCenter = state.graphMode !== "delta" && runs[0].result.config.model === "lif"
            ? runs.reduce((sum, run) => sum + run.result.config.rest, 0) / runs.length : 0;
          for (const [side, run] of [["reference", reference], ["current", current]]) {
            if (!run?.result) continue;
            const { config, baseline } = run.result;
            const center = sameUnits ? sharedCenter : state.graphMode !== "delta" && config.model === "lif" ? config.rest : 0;
            let scale = 0;
            for (let p = 0; p < baseline.points; p++) for (let id = 0; id < config.n; id++) scale = Math.max(scale, Math.abs(valueAt(run, state.graphMode, p, id) - center));
            scales[side] = { center, scale };
          }
          if (sameUnits) {
            const scale = Math.max(...Object.values(scales).map(value => value.scale));
            for (const value of Object.values(scales)) value.scale = scale;
          }
          scaleCache.set(state.graphMode, scales);
        }
        colorScales = scaleCache.get(state.graphMode);
      }
      if (state.view === "traces" && sameUnits) {
        let low = Infinity, high = -Infinity;
        for (const [side, run] of [["reference", reference], ["current", current]]) {
          if (!run?.result) continue;
          const config = run.result.config, data = run.result.baseline;
          const selected = selectedIds(side, run);
          const points = Math.min(data.points, Math.floor(data.data.length / config.n));
          for (let point = 0; point < points; point++) {
            for (const id of selected) for (const condition of state.condition === "overlay" ? ["baseline", "stimulated"] : [state.condition]) {
              const value = recordedValueAt(run, condition, point, id);
              if (Number.isFinite(value)) { low = Math.min(low, value); high = Math.max(high, value); }
            }
          }
        }
        if (Number.isFinite(low) && Number.isFinite(high)) {
          const margin = high > low ? (high - low) * 0.06 : Math.max(0.1, Math.abs(low) * 0.04);
          sharedValueRange = [low - margin, high + margin];
        }
      }
      return sameUnits;
    }
    function tracePlot(side, run, plots) {
      const { config, baseline } = run.result, selected = selectedIds(side, run);
      if (timeRange[1] > config.total || timeRange[0] >= config.total) { plots.append(el("p", "The pinned time interval is outside this run. Pin a shared interval to compare.", "cmp-empty")); return; }
      const last = Math.min(baseline.points - 1, Math.floor(baseline.data.length / config.n) - 1);
      if (last < 1) { plots.append(el("p", "At least two recorded samples are needed for a trace.", "cmp-empty")); return; }
      const noun = run.recording?.projected ? "Channel" : "Neuron";
      const conditions = state.condition === "overlay" ? ["baseline", "stimulated"] : [state.condition];
      const series = selected.flatMap((id, index) => conditions.map(key => ({
        label: `${noun} ${id + 1}${conditions.length > 1 ? " " + (key === "baseline" ? "Baseline" : "Stimulus") : ""}`,
        group: `${noun} ${id + 1}`, condition: { baseline: "Baseline", stimulated: "Stimulus", delta: "Difference" }[key],
        color: V.palette[index % V.palette.length], dash: conditions.length > 1 && key === "baseline",
        at: point => recordedValueAt(run, key, point, id)
      })));
      const inputCell = Math.max(0, Math.min((run.recording?.projected ? run.recording.m : config.n) - 1, state.inputCell ?? 0));
      const inputAt = index => run.result.input.reduce((sum, event) => {
        const weight = run.recording?.projected ? event.cells.reduce((total, id) => total + run.recording.weights[inputCell][id], 0) : Number(event.cells.includes(inputCell));
        return sum + weight * M.eventDrive(event, index, config.dt);
      }, 0);
      const secondarySeries = run.result.input.length ? [{ color: V.palette[2], label: "Stimulus input", at: inputAt, stairs: true, width: 3.2 }] : [];
      const first = Math.max(0, Math.min(last - 1, Math.round(timeRange[0] / config.sample)));
      const end = Math.max(first + 1, Math.min(last, Math.round(timeRange[1] / config.sample)));
      attach(V.lines({ title: run.recording?.projected ? (config.model === "lif" ? "Projected voltage (mV)" : "Projected activity") : config.model === "lif" ? (state.condition === "delta" ? "Difference (mV)" : "Membrane potential (mV)") : "Activity curves",
        traceReadout: true, highlighted: state[side + "Highlight"] || [], onHighlight: values => { state[side + "Highlight"] = values; },
        series, first, last: end, step: config.sample, height: 320, valueRange: sharedValueRange, timeRange,
        secondarySeries, secondaryStep: config.dt, secondaryVisible: state.showInput ?? true, fullLast: last,
        secondaryLabel: config.model === "lif" ? "Input (pA)" : "Input",
        bands: state.condition === "baseline" ? [] : run.result.input,
        reference: config.model === "lif" && !run.recording?.projected && state.condition !== "delta" ? config.threshold : 0 }), plots);
    }
    function signature(run) {
      const spiking = run.result.config.model === "lif";
      return [state.view, spiking ? "voltage" : "activity", state.view === "connectivity" || state.view === "matrix" ? "network" : run.recording?.projected ? "projected" : "neurons"].join(":");
    }
    function chartTitle(run) {
      const spike = run.result.config.model === "lif", projected = run.recording?.projected;
      return ({ connectivity: "Nodes", matrix: "Connectivity matrix J", "cov-matrix": "Recorded covariance matrix", "cov-spectrum": "Covariance eigenvalues",
        traces: projected ? (spike ? "Projected voltage" : "Projected activity curves") : spike ? "Membrane potential" : "Activity curves",
        activity: spike && !projected ? "Spike raster" : "Activity heatmap", population: spike ? "Mean firing rate" : "Mean activity" })[state.view];
    }
    function measured(run) {
      const key = run === reference ? "reference" : "current";
      if (!measures.has(key)) {
        const s = reference.settings;
        measures.set(key, M.measure(run.result, idsFor(run), {start:s.covFirst,end:s.covLast,window:s.window,kind:s.covKind,condition:state.condition,recording:run.recording}));
      }
      return measures.get(key);
    }
    function genericPlot(run, plots) {
      const {result, recording} = run, {config, baseline, stimulated, network} = result;
      const settings = reference.settings, ids = idsFor(run), spike = config.model === "lif";
      const first = Math.round(state.first / config.sample), last = Math.round(state.last / config.sample);
      if (!["matrix", "cov-matrix", "cov-spectrum"].includes(state.view) && (state.first < 0 || state.last > config.total || first >= last)) throw new Error("The pinned time interval is outside this run. Pin a shared interval to compare.");
      const read = (condition, p, id, counts = false) => {
        const stride = recording?.projected ? recording.m : config.n, field = counts ? "counts" : "data";
        const source = recording?.projected ? recording : result;
        const a = source.baseline[field][p * stride + id], b = source.stimulated[field][p * stride + id];
        return condition === "delta" ? b - a : condition === "baseline" ? a : b;
      };
      if (state.view === "matrix") {
        attach(V.matrix({title: chartTitle(run), data: network.weights, colorScale: Math.max(reference.result.network.maxAbs, current?.result.network.maxAbs || 0), labels: network.order.map(id=>String(id+1)), unit: spike ? " nS" : ""}), plots); return;
      }
      if (state.view.startsWith("cov-")) {
        const options = {start: settings.covFirst, end: settings.covLast, window: settings.window, kind: settings.covKind, condition: state.condition, recording};
        const measurement = measured(run);
        let other; try { other = measured(run === reference ? current : reference); } catch { other = measurement; }
        const maximum = Math.max(measurement.spectrum[0] || 0, other.spectrum[0] || 0);
        let colorScale=0; for(const m of [measurement,other]) for(const row of m.matrix) for(const value of row) colorScale=Math.max(colorScale,Math.abs(value));
        attach(state.view === "cov-spectrum" ? V.spectrum(measurement.spectrum, maximum) : V.matrix({title: chartTitle(run), data: measurement.matrix, colorScale, labels: ids.map(id=>String(id+1)), direction:false, valueLabel:"Covariance", pairLabel: recording?.projected ? "Channel pair" : "Neuron pair"}), plots); return;
      }
      const conditions = state.condition === "overlay" ? ["baseline", "stimulated"] : [state.condition];
      if (state.view === "activity") {
        if (spike && !recording?.projected && !["baseline", "stimulated"].includes(state.condition)) throw new Error("Spike raster requires Baseline or Stimulus.");
        attach(V.activity({ title:chartTitle(run), count:ids.length, labels:ids.map(id=>String(id+1)), rowLabel:recording?.projected ? "Channel" : "Neuron", valueLabel:spike ? "V (mV)" : "Activity", first,last,step:config.sample,fullLast:baseline.points-1,
          value:(p,i)=>read(state.condition,p,ids[i]), events:spike&&!recording?.projected ? ids.map(id=>(state.condition === "baseline" ? baseline : stimulated).spikes[id]) : null,
          bands:state.condition === "baseline" ? [] : result.input}),plots); return;
      }
      const groups = settings.groups && !recording?.projected ? network.groupNames.map((name,g)=>[name,ids.filter(id=>network.group[id]===g)]).filter(([,ids])=>ids.length) : [["Recorded population",ids]];
      const width = Math.max(1,Math.round(settings.window/config.sample)), dt=spike?width*config.sample:config.sample;
      const points=spike?Math.floor((last-first)/width):last-first+1;
      if(points<2) throw new Error("At least two complete windows are required.");
      const series=groups.flatMap(([name,cells],i)=>conditions.map(condition=>({label:name+(conditions.length>1?" "+condition:""),group:name,color:V.palette[i%V.palette.length],dash:condition==="baseline"&&conditions.length>1,at:p=>{
        if(!spike)return cells.reduce((sum,id)=>sum+read(condition,p,id),0)/cells.length;
        let sum=0;for(let k=1;k<=width;k++)for(const id of cells)sum+=read(condition,first+p*width+k,id,true);
        return sum*1000/dt/cells.length;
      }})));
      attach(V.lines({title:chartTitle(run)+(spike?" (Hz)":""),series,first:spike?0:first,last:spike?points-1:last,step:dt,timeOffset:spike?first*config.sample+dt/2:0,reference:0,traceReadout:true,bands:state.condition==="baseline"?[]:result.input}),plots);
    }
    function refreshTraces() {
      comparisonRanges();
      for (const [side, run] of [["reference", reference], ["current", current]]) {
        const plots = root.querySelector(`[data-side="${side}"] .cmp-plots`);
        if (!plots || !run?.result) continue;
        for (const chart of charts) if (plots.contains(chart)) { chart.dispose(); charts.delete(chart); }
        plots.replaceChildren(); tracePlot(side, run, plots);
      }
      for (const chart of charts) chart.paintNow?.();
    }
    function refreshActivity() {
      if (timeDisplay) timeDisplay.textContent = `${V.number(state.time, 8)} ms`;
      for (const refresh of graphUpdates) refresh();
    }
    function playbackLabel() {
      if (playButton) { UI.iconize(playButton, state.playing ? "pause" : "play", state.playing ? "Pause comparison" : "Play comparison"); playButton.setAttribute("aria-pressed", String(Boolean(state.playing))); }
    }
    const playback = UI.playback({
      time: () => state.time, duration: () => duration, sample: () => timeStep,
      speed: () => state.playbackSpeed || 1, playing: () => state.playing, active: () => !disposed,
      setTime: time => { state.time = time; refreshActivity(); },
      setPlaying: value => { state.playing = value; playbackLabel(); }
    });
    function differences(parent) {
      const section = el("section", undefined, "cmp-differences"), heading = el("h3", "Configuration changes");
      section.append(heading);
      if (!reference?.result || !current?.result) {
        section.append(el("p", "Complete both runs to compare configurations."));
        parent.append(section);
        return;
      }
      const before = reference.result.config, after = current.result.config;
      const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])];
      const changed = keys.filter(key => JSON.stringify(before[key]) !== JSON.stringify(after[key]));
      const beforeIds = idsFor(reference).map(id => id + 1), afterIds = idsFor(current).map(id => id + 1);
      const recordingChanged = JSON.stringify(beforeIds) !== JSON.stringify(afterIds);
      if (!changed.length && !recordingChanged) {
        section.append(el("p", "No configuration or recording-selection changes."));
        parent.append(section);
        return;
      }
      const table = el("table", undefined, "cmp-diff-table");
      const caption = el("caption", "Only changed settings are listed.");
      table.append(caption);
      const header = table.createTHead().insertRow();
      for (const text of ["Setting", "Reference", "Current"]) {
        const th = el("th", text); th.scope = "col"; header.append(th);
      }
      const body = table.createTBody();
      function row(name, a, b) {
        const tr = body.insertRow(), th = el("th", name);
        th.scope = "row"; tr.append(th);
        for (const [title, value] of [["Reference", a], ["Current", b]]) {
          const td = tr.insertCell(); td.dataset.column = title; td.textContent = value;
        }
      }
      for (const key of changed) {
        row(fieldName(key), fieldValue(key, before[key]), fieldValue(key, after[key]));
      }
      if (recordingChanged) {
        row("Readout IDs", fieldValue("recordedIDs", beforeIds), fieldValue("recordedIDs", afterIds));
      }
      section.append(table);
      if (changed.includes("matrix") || changed.includes("events")) {
        additionalInfo = "Custom connectivity and stimulus programs are summarized by size. Matching sizes do not imply matching contents; these rows appear only when the text differs.";
      }
      parent.append(section);
    }
    function sidePanel(side, run, grid) {
      const panel = el("section", undefined, "cmp-side"), header = el("header", undefined, "cmp-side-header");
      panel.dataset.side = side;
      const title = side === "reference" ? "Reference" : "Current";
      header.append(el("h3", title), el("span", side === "reference" ? "Pinned run" : "Completed run", "cmp-run-kind"));
      panel.append(header);
      grid.append(panel);
      if (!run?.result) {
        panel.append(el("p", side === "reference" ? "Pin a completed run to keep it here." : "Run an experiment to show the current result.", "cmp-empty"));
        return;
      }
      const result = run.result, config = result.config, observed = idsFor(run);
      const meta = el("div", undefined, "cmp-run-meta");
      meta.append(el("p", `${modelName(config)} · ${topologyName(config)}`));
      meta.append(el("p", `${config.n} ${config.n === 1 ? "neuron" : "neurons"} · ${observed.length} ${run.recording?.projected ? "channels" : "recorded"} · ${config.total} ms`));
      meta.append(el("p", M.sampling[config.observeMode]));
      if (state.view === "traces") meta.append(el("p", `Sample interval: ${config.sample} ms`));
      panel.append(meta);
      const controls = el("div", undefined, "cmp-side-controls"), plots = el("div", undefined, "cmp-plots");
      panel.append(controls, plots);
      if (state.view === "traces") {
        if (!observed.length) {
          plots.append(el("p", "No recorded channels in this run.", "cmp-empty"));
          return;
        }
        controls.append(UI.neuronInput({ available: observed, selected: selectedIds(side, run), focusKey: side + "-neurons", noun: run.recording?.projected ? "Channel" : "Neuron",
          onChange: ids => { state[side + "Ids"] = ids; refreshTraces(); } }));
        tracePlot(side, run, plots);
      } else if (state.view !== "connectivity") {
        try { genericPlot(run, plots); } catch (error) { plots.append(el("p", error.message, "cmp-empty")); }
      } else {
        const key = side + "Node";
        state[key] = Math.max(0, Math.min(config.n - 1, state[key]));
        controls.append(select("Inspect neuron", Object.fromEntries(result.network.order.map(id => [id, `Neuron ${id + 1}`])),
          state[key], value => update(key, Number(value)), side + "-node"));
        const shade = state.graphMode !== "structure", { center = 0, scale = 1 } = colorScales[side] ?? {};
        const point = () => Math.max(0, Math.min(result.baseline.points - 1, Math.round(state.time / config.sample)));
        const graph = V.graph({ result, observed: run.recording?.projected ? [] : observed, selected: state[key], onlySelected: state.edgeMode === "selected", hideEdges: state.edgeMode === "none",
          activity: shade ? id => valueAt(run, state.graphMode, point(), id) - center : null, scale,
          positions: reference.settings?.positions?.length === config.n ? reference.settings.positions : null,
          fitToLayout: Boolean(reference.settings?.positions?.length === config.n),
            isolatedNodes: reference.settings?.isolatedNodes || [],
            excludedNodes: reference.settings?.excludedNodes || [],
          nodeSize: reference.settings?.nodeSize || 1, territory: Boolean(reference.settings?.territory), colorBlockSize: reference.settings?.colorBlockSize || 1,
          select: (id, focusGraph) => {
            state[key] = id;
            draw(focusGraph ? side + "-graph" : undefined);
          }
        });
        if (reference.settings?.radii) graph.setResponseRadii(side === "reference" ? reference.settings.radii : NeuroResponse.strength(result).radii);
        const canvas = graph.querySelector("canvas");
        if (canvas) {
          canvas.dataset.cmpFocus = side + "-graph";
          canvas.id = "cmp-" + side + "-graph";
        }
        attach(graph, plots);
        graphExports.push({ graph, title: `${title} · ${state.graphMode === "delta" ? "Difference" : state.graphMode === "baseline" ? "Baseline" : "Stimulus"}`, center, scale, unit: config.model === "lif" ? "mV" : "" });
        {
          const probe = V.fieldsReadout(["Neuron", config.model === "lif" ? (state.graphMode === "delta" ? "ΔV (mV)" : "V (mV)") : "Activity"]);
          V.linkProbe(graph, probe);
          if (!shade) { probe.style.visibility = "hidden"; probe.setAttribute("aria-hidden", "true"); }
          const formatActivity = V.numericFormat(center - scale, center + scale);
          const refresh = () => { probe.update([String(state[key] + 1), formatActivity(valueAt(run, shade ? state.graphMode : "stimulated", point(), state[key]))]); graph.refresh(); };
          graphUpdates.push(refresh); refresh();
        }
      }
    }
    function draw(focusKey) {
      if (disposed) return;
      const active = document.activeElement;
      const restore = focusKey ?? (root.contains(active) || controls?.contains(active) ? active?.dataset.cmpFocus : null);
      playback.stop(); graphUpdates = []; graphExports = []; playButton = null; timeDisplay = null;
      UI.closeInfo();
      clearCharts();
      events?.abort();
      events = new AbortController();
      root.replaceChildren();
      controls?.replaceChildren();
      const header = el("div", undefined, "cmp-heading");
      const actions = el("div", undefined, "cmp-actions");
      if (reference?.result && onExportReference) actions.append(button("Export reference config", () => onExportReference(reference), "export-reference"));

      if (actions.childElementCount && !controls) { header.append(actions); root.append(header); }
      if (!reference?.result) {
        onInfo?.("Pin a completed experiment, change its configuration and run again, then open Compare. The pinned result stays unchanged until you unpin it.");
        root.append(el("p", "Use Pin reference after a completed run, then change the configuration and run again. The pinned result will stay unchanged.", "cmp-empty"));
        return;
      }
      const toolbar = el("div", undefined, "cmp-toolbar");
      if (current?.result && signature(reference) !== signature(current)) {
        (controls || root).append(actions);
        root.append(el("p", `Cannot compare ${chartTitle(reference)} with ${chartTitle(current)}. Pin matching chart types and readout quantities.`, "cmp-empty"));
        if (onUnpin) actions.append(button("Unpin", onUnpin, "unpin"));
        differences(root); return;
      }
      const sameUnits = comparisonRanges();
      toolbar.append(el("strong", chartTitle(reference)));
      if (onUnpin) actions.append(button("Unpin", onUnpin, "unpin"));
      if (state.view === "connectivity") {
        toolbar.append(select("", { structure: reference.recording?.projected || current?.recording?.projected ? "Structure" : "Recording", baseline: "Baseline", stimulated: "Stimulus", delta: "Difference" }, state.graphMode,
          value => update("graphMode", value), "activity"));
        {
          const transport = el("div", undefined, "cmp-transport");
          playButton = button("", playback.toggle, "play");
          playButton.dataset.activityTransport = "true";
          listen(playButton, "step-frame", event => playback.step(event.detail));
          listen(playButton, "reset-frame", () => playback.seek(0));
          timeDisplay = el("output", `${V.number(state.time, 8)} ms`, "cmp-time"); timeDisplay.setAttribute("aria-label", "Comparison time");
          const gif = NeuroGIF.control({
            filename: () => NeuroExport.name("comparison-activity.gif", current.result.config, { layout: "compare-" + (reference.settings?.layoutMode || "preset"), condition: state.graphMode, speed: state.playbackSpeed || 1, interval: gifFrameInterval(), reference: {config:reference.result.config,settings:reference.settings}, state }, current.result.exportPreset), signal: events.signal, plan: () => NeuroGIF.framePlan(duration, gifFrameInterval(), timeStep, state.playbackSpeed || 1),
            beforeStart: playback.pause,
            renderFrame: fraction => {
              const previous = state.time;
              try {
                state.time = fraction * duration;
                return NeuroGIF.compose(graphExports.map(({graph, ...item}) => ({ ...item, canvas: graph.capture(440, 360) })), state.time);
              } finally { state.time = previous; }
            },
            onError: error => UI.showInfo("GIF export", error.message)
          });
          gif.dataset.cmpFocus = "gif";
          const speed = UI.speedControl(state.playbackSpeed || 1, value => { state.playbackSpeed = value; playback.changeSpeed(); });
          playbackLabel(); transport.append(gif, speed, playButton, timeDisplay); toolbar.append(transport);
          if (state.graphMode === "structure") { transport.style.visibility = "hidden"; playButton.disabled = true; }
        }
      } else if (!["matrix", "cov-matrix", "cov-spectrum"].includes(state.view)) {
        toolbar.append(select("", state.view === "activity" ? (reference.result.config.model === "lif" && !reference.recording?.projected ? {baseline:"Baseline",stimulated:"Stimulus"} : {baseline:"Baseline",stimulated:"Stimulus",delta:"Difference"}) : { baseline: "Baseline", stimulated: "Stimulus", delta: "Difference", overlay: "Baseline + Stimulus" }, state.condition,
          value => update("condition", value), "condition"));
      }
      if (state.view === "traces") { const reserve = el("div", undefined, "cmp-transport transport-placeholder"); reserve.setAttribute("aria-hidden", "true"); toolbar.append(reserve); }
      (controls || root).append(toolbar);
      if (controls) toolbar.append(actions);
      const projected = reference.recording?.projected || current?.recording?.projected;
      const identity = projected ? "Neuron and channel IDs are local to each run. Channel weights are set separately in each run; export R to compare readouts. " : "Neuron IDs are local to each run. ";
      const explanation = state.view === "traces"
        ? identity + (sameUnits ? "Time and value axes are shared for the displayed records." : "Time axes are shared; value axes are independent because the units differ.")
        : state.graphMode === "structure"
          ? identity + "Filled nodes mark individually recorded neurons; orange borders mark stimulus targets. Projected channels mix activity across nodes. Arrows point from source to target."
          : identity + (sameUnits ? "Both networks use the same fixed activity color scale. " : "Activity color scales are independent because the units differ. ") + "Nodes shows the original neurons, including under projected recording. Playback covers the shared duration; each side uses its nearest saved sample.";
      const grid = el("div", undefined, "cmp-grid");
      root.append(grid);
      sidePanel("reference", reference, grid);
      sidePanel("current", current, grid);
      additionalInfo = ""; differences(root);
      const difference = (state.view === "traces" ? state.condition : state.graphMode) === "delta" ? "Difference = Stimulus − Baseline within each run." : "";
      onInfo?.([!["traces", "connectivity"].includes(state.view) ? "Both panels use the pinned chart type and analysis settings. " + identity : explanation, difference].filter(Boolean).join("\n\n"));
      if (state.playing && state.view === "connectivity" && state.graphMode !== "structure") playback.start();
      if (restore) {
        const target = [...root.querySelectorAll("[data-cmp-focus]"), ...controls?.querySelectorAll("[data-cmp-focus]") || []].find(node => node.dataset.cmpFocus === restore);
        target?.focus({ preventScroll: true });
      }
    }
    draw();
    return { dispose() {
      if (disposed) return;
      disposed = true;
      state.playing = false; playback.stop();
      events?.abort();
      clearCharts();
      root.replaceChildren();
      controls?.replaceChildren();
      root.classList.remove("neuro-compare");
    } };
  }
  globalThis.NeuroCompare = { render };
})();
