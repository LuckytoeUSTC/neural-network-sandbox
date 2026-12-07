(() => {
  "use strict";
  const M = globalThis.NeuroModel, V = globalThis.NeuroViz;
  const compute = globalThis.NeuroCompute;
  const $ = id => document.getElementById(id);
  const viewInfo = $("view-info"), viewInfoHome = document.querySelector(".result-actions");
  let controlsRoot = $("view-controls");
  const matrixExport = $("save-matrix");
  const slots = new Map();
  const levels = { baseline: "Baseline", stimulated: "Stimulus", overlay: "Baseline + Stimulus", delta: "Difference" };
  const plots = {
    traces: ["Traces", "Compare recorded activity between Baseline and Stimulus."],
    activity: ["Raster", ""],
    population: ["Population", ""],
    covariance: ["Covariance", ""],
    connectivity: ["Connectivity", "In J, columns are sources and rows are targets. "],
    compare: ["Compare", ""],
    methods: ["Models & methods", ""]
  };
  const fields = {
    "model-fields": [
      ["model", "Model", "wide"], ["tau", "Time constant τ (ms)", "rate"],
      ["capacitance", "Membrane capacitance (pF)", "lif"], ["leak", "Leak conductance (nS)", "lif"],
      ["rest", "Leak reversal (mV)", "lif"], ["reset", "Reset potential (mV)", "lif"], ["threshold", "Spike threshold (mV)", "lif"],
      ["reversalE", "E reversal (mV)", "lif"], ["reversalI", "I reversal (mV)", "lif"],
      ["tauE", "E decay time (ms)", "lif"], ["tauI", "I decay time (ms)", "lif"],
      ["delay", "Synaptic delay (ms)", "lif"], ["refractory", "Refractory period (ms)", "lif"],
      ["adapt", "Adaptation increment (pA)", "lif"], ["adaptTau", "Adaptation decay (ms)", "lif"]
    ],
    "initial-fields": [["initialDistribution", "Distribution", "wide"], ["initialCenter", "Mean", "wide"], ["initialMean", "Initial mean"], ["initial", "Initial SD"], ["initialSeed", "Initial seed", "wide"], ["pairing", "Trial pairing", "wide"]],
    "network-fields": [
      ["topology", "Topology", "wide"], ["n", "Neurons"], ["gain", "Gain"],
      ["density", "Connection probability", "random ei cluster lowrank"], ["jitter", "Relative weight jitter", "ring chain ei cluster"],
      ["eiFraction", "E fraction", "ei"], ["inhibRatio", "I/E weight ratio", "ei"],
      ["groups", "Clusters", "cluster"], ["between", "Between/within weight", "cluster"],
      ["rank", "Rank-one terms", "lowrank"], ["bulk", "Random bulk strength", "lowrank"],
      ["matrixFormat", "Connectivity format", "custom wide"], ["matrix", "Source, Target, Weight", "custom wide"],
      ["selfConnections", "Self-connections", "wide"], ["networkSeed", "Network seed", "wide"]
    ],
    "input-fields": [
      ["waveform", "Stimulus waveform", "wide"], ["targets", "Target IDs", "pulse step paired sine gaussianWave exponential wide"],
      ["amplitude", "Amplitude", "pulse step paired sine gaussianWave exponential"], ["onset", "Onset (ms)", "pulse step paired sine exponential"],
      ["width", "Duration (ms)", "pulse paired gaussianWave"], ["center", "Center time (ms)", "gaussianWave"], ["interval", "Onset interval (ms)", "paired"],
      ["frequency", "Frequency (Hz)", "sine"], ["decay", "Decay time (ms)", "exponential"],
      ["cycleRepeat", "Cycle repeat", "pulse sine gaussianWave exponential wide"], ["repeatPeriod", "Period (ms)", "repeatPeriod"], ["gap", "Gap (ms)", "repeatGap"], ["repeatDuration", "Repeat duration (ms)", "repeatTrain"], ["events", "Onset (ms), Duration (ms), Amplitude, Target IDs", "customWave wide"],
    ],
    "noise-fields": [
      ["bias", "Background drive"], ["noise", "Noise SD"], ["noiseTau", "Noise correlation time (ms)"], ["shared", "Shared variance fraction"],
      ["noiseSeed", "Noise seed", "wide"]
    ],
    "time-fields": [["total", "Duration (ms)"], ["warmup", "Warm-up (ms)"], ["dt", "Time step (ms)"], ["sample", "Sample interval (ms)"]],
    "observe-fields": [
      ["observeMode", "Readout", "wide"], ["m", "Recorded neurons", "auto"], ["group", "Group ID", "group"],
      ["observe", "Recorded IDs", "manual wide"], ["observeSeed", "Readout seed", "randomObs wide"]
    ]
  };
  const gifLabel = document.createElement("label"); gifLabel.className = "wide";
  const gifTitle = document.createElement("span"); gifTitle.textContent = "GIF frame interval (sim. ms)";
  const gifInterval = document.createElement("input"); gifInterval.id = "gif-frame-interval"; gifInterval.type = "number"; gifInterval.min = .1; gifInterval.max = 20000; gifInterval.step = "any"; gifInterval.value = 20;
  gifInterval.title = "Simulated time between GIF frames. Rounded up to a saved-sample interval. Does not change simulation or CSV data. For intervals below 20 ms, slow playback down before export.";
  gifInterval.addEventListener("blur", () => { if (!gifInterval.value) gifInterval.value = 20; });
  gifLabel.append(gifTitle, gifInterval);
  const observationKeys = new Set(["observeMode", "m", "group", "observe", "observeSeed"]);
  const fieldLabels = Object.fromEntries(Object.values(fields).flat().map(([key, label]) => [key, label]));
  let result = null, recording = null, observed = [], observationController = null, view = "traces", controller = null, revision = 0, activePreset = "ring", dirty = false;
  let viewState = null, nodesExpanded = false;
  let theoryLanguage = "zh", probeController = null;
  const isProfile = () => view === "connectivity" && nodesExpanded && viewState?.layoutMode === "profiles";
  let reference = null, comparison = null, compareState = {};
  let runState = "pending", runProgress = 0;
  const chartNodes = [];
  let updateRangeView = null;

  function optionElements(choices, selected) {
    return Object.entries(choices).map(([value, label]) => {
      const option = new Option(label, value);
      if (String(selected) === value) option.selected = true;
      return option;
    });
  }

  function field([key, text, modes = ""]) {
    const label = document.createElement("label"), title = document.createElement("span");
    label.className = modes.includes("wide") ? "wide" : "";
    title.textContent = text;
    const choices = key === "dt" ? Object.fromEntries(M.stepOptions.map(dt => [dt, dt])) : M.choices[key];
    const bounds = M.settings[key];
    let input;
    if(key==="cycleRepeat"){
      input=document.createElement("input");input.type="checkbox";input.setAttribute("role","switch");
      Object.defineProperty(input,"value",{get(){return this.checked?"on":"off";},set(v){this.checked=v==="on";}});
      label.classList.add("switch-field");
    } else if (choices) {
      input = document.createElement("select");
      input.append(...optionElements(choices));
    } else if (["matrix", "events"].includes(key)) {
      input = document.createElement("textarea");
      input.rows = 5;
      input.spellcheck = false;
    } else {
      input = document.createElement("input");
      input.type = bounds ? "number" : "text";
      if (bounds) {
        input.min = bounds[0];
        input.max = bounds[1];
        input.step = bounds[2] || "any";
      } else {
        input.placeholder = "1, 4, 7-10";
      }
    }
    input.id = key;
    label.append(title, input);
    slots.set(key, { label, title, input, modes: modes.split(" ").filter(value => value && value !== "wide") });
    return label;
  }

  for (const [id, definitions] of Object.entries(fields)) {
    if (id !== "model-fields") {
      $(id).replaceChildren(...definitions.map(field));
      continue;
    }
    const [main, ...advanced] = definitions;
    const details = document.createElement("details");
    details.className = "wide";
    const summary = document.createElement("summary"), body = document.createElement("div");
    summary.textContent = "Model parameters";
    body.className = "field-grid";
    body.append(...advanced.map(field));
    details.append(summary, body);
    $(id).append(field(main), details);
  }
  const gaussianTiming = document.createElement("div"); gaussianTiming.className = "derived-timing wide";
  gaussianTiming.innerHTML = '<div>Onset (ms)<output id="gaussian-onset"></output></div><div>Duration (ms)<output id="gaussian-duration"></output></div>';
  slots.get("center").label.after(gaussianTiming);
  $("settings").noValidate = true;
  $("preset").append(...optionElements(Object.fromEntries(Object.entries(M.presets).map(([k, [title]]) => [k, title]))));
  const editedOption = new Option("Custom experiment", "");
  editedOption.disabled = true;
  $("preset").append(editedOption);

  function syncForm() {
    const spiking = $("model").value === "lif";
    const topology = $("topology").value, waveform = $("waveform").value, observation = $("observeMode").value;
    const active = new Set([spiking ? "lif" : "rate", topology, waveform === "custom" ? "customWave" : waveform === "gaussian" ? "gaussianWave" : waveform, observation,
      observation === "manual" ? "" : "auto", ["random", "orthogonal", "gaussian"].includes(observation) ? "randomObs" : ""]);
    if($("cycleRepeat").value==="on"&&["pulse","sine","gaussian","exponential"].includes(waveform)){active.add("repeatTrain");if(waveform!=="sine")active.add("repeatPeriod");if(waveform==="pulse")active.add("repeatGap");}
    $("gap").readOnly=true;$("gap").value=Number($("repeatPeriod").value)-Number($("width").value);
    $("gap").title="Calculated as Period minus Duration.";
    for (const { label, modes } of slots.values()) {
      if (!modes.length) continue;
      label.hidden = !modes.some(mode => active.has(mode));
    }
    slots.get("width").title.textContent=waveform==="gaussian"?"FWHM (ms)":"Duration (ms)";
    gaussianTiming.hidden = waveform !== "gaussian";
    if (waveform === "gaussian") {
      const duration = 6 * Number($("width").value) / (2*Math.sqrt(2*Math.log(2)));
      $("gaussian-onset").value = V.number(Number($("center").value) - duration/2, 7);
      $("gaussian-duration").value = V.number(duration, 7);
    }
    $("pairing").title="Baseline & Stimulus: Paired shares the initial state and noise; Independent samples them separately.";
    const units = spiking ? " (pA)" : "";
    for (const key of ["bias", "noise", "amplitude"]) slots.get(key).title.textContent = fieldLabels[key] + units;
    slots.get("initial").title.textContent = "Initial SD" + (spiking ? " (mV)" : "");
    slots.get("initialMean").title.textContent = "Initial mean" + (spiking ? " (mV)" : "");
    slots.get("initialMean").label.hidden = $("initialCenter").value !== "custom";
    $("initial").disabled = $("initialDistribution").value === "fixed";
    $("initialSeed").title = "Initial state before warm-up. Fixed initialization does not use this seed.";
    slots.get("matrix").title.textContent = $("matrixFormat").value === "dense" ? "Connectivity matrix J (rows: Target; columns: Source)" : "Source, Target, Weight";
    $("selfConnections").title = "Keep preserves the model or matrix diagonal; Remove sets it to zero.";
    slots.get("density").title.textContent=topology==="lowrank"?"Random connection probability":"Connection probability";
    $("density").disabled=topology==="lowrank"&&Number($("bulk").value)===0;
    $("density").title=topology==="lowrank"?"Applies only to the random bulk; structured outer-product terms are dense.":"";
    $("seed-observe").hidden = !["random", "orthogonal", "gaussian"].includes(observation);
    slots.get("m").title.textContent = ["orthogonal", "gaussian"].includes(observation) ? "Readout channels" : "Recorded neurons";
    $("seed-network").hidden = topology === "custom" || (["chain", "ring"].includes(topology) && Number($("jitter").value) === 0);
    $("m").max = $("n").value;
    $("m").disabled = observation === "all";
    if (observation === "all") $("m").value = $("n").value;
  }

  function fillForm(config, preset) {
    for (const [key, { input }] of slots) input.value = config[key];
    $("preset").value = preset;
    syncForm();
  }

  function readForm() {
    return Object.fromEntries([...slots].map(([key, { input }]) => [key, input.value]));
  }

  function message(text = "", state = "normal") {
    $("message").textContent = text;
    $("message").dataset.state = state;
    if (state === "error") { runState = "error"; runButton(Boolean(controller)); }
  }

  function formError(error) {
    const field = slots.get(error.field);
    if (field && !field.label.hidden) {
      for (let parent = field.label.parentElement; parent && parent !== $("settings"); parent = parent.parentElement) {
        if (parent.tagName === "DETAILS") parent.open = true;
      }
      field.input.setAttribute("aria-invalid", "true");
      message(field.title.textContent + ": " + error.message, "error");
    } else message(error.message, "error");
  }

  function newSeed() {
    return crypto.getRandomValues(new Uint32Array(1))[0];
  }

  async function refreshObservation() {
    observationController?.abort();
    const request = new AbortController(), current = result;
    observationController = request;
    runButton(false);
    try {
    const form = readForm(), config = { ...result.config };
    for (const key of observationKeys) config[key] = ["m", "group", "observeSeed"].includes(key) ? Number(form[key]) : form[key];
    if (config.observeMode === "all") config.m = config.n;
    for (const key of ["m", "group", "observeSeed"]) {
      if (form[key] === "" || !Number.isInteger(config[key]) || config[key] < M.settings[key][0] || config[key] > M.settings[key][1]) {
        const error = new Error("Enter an integer within the allowed range.");
        error.field = key;
        throw error;
      }
    }
    M.chooseObservations(config, current.network);
    viewState.covariance?.controller?.abort();
    viewState.covariance = null;
    message();
    const next = compute ? await compute.recordAsync(current, config, request.signal) : M.record(current, config);
    if (request !== observationController || current !== result) return;
    result.config = config;
    recording = next;
    result.recording = next;
    observed = next.ids;
    viewState.traceIds = viewState.traceIds?.filter(id => observed.includes(id));
    if (!viewState.traceIds?.length) viewState.traceIds = null;
    if (!(next.projected ? observed : result.network.order).includes(viewState.inputCell)) viewState.inputCell = next.projected ? 0 : result.input[0]?.cells[0];
    if (next.projected) viewState.groups = false;
    viewState.covariance = null;
    renderView();
    runState = dirty ? "pending" : "complete"; message();
    } catch (error) {
      if (request === observationController && error.name !== "AbortError") {
        formError(error);
        if (view === "covariance" && !viewState.covariance) requestCovariance();
      }
    }
    finally { if (request === observationController) { observationController = null; runButton(Boolean(controller)); } }
  }

  function resetActivityPlayback() {
    // Update live transports without rebuilding the view or stealing field focus.
    document.querySelectorAll("[data-activity-transport]").forEach(button => button.dispatchEvent(new CustomEvent("reset-frame")));
    if (viewState) { viewState.graphPoint = 0; viewState.graphPlaying = false; }
    compareState.time = 0; compareState.playing = false;
  }

  function changed(target) {
    probeController?.abort();
    resetActivityPlayback();
    revision++;
    $("preset").value = "";
    activePreset = "";
    target.removeAttribute("aria-invalid");
    syncForm();
    if (target.id === "n" && Number($("n").value) > 0 && Number($("m").value) > Number($("n").value)) $("m").value = $("n").value;
    if (observationKeys.has(target.id) && result && !dirty && !controller) {
      void refreshObservation();
      return;
    }
    dirty = true;
    if (!controller) { runState = "pending"; runProgress = 0; }
    message(); runButton(Boolean(controller));
  }

  $("time-fields").append(gifLabel);

  $("settings").addEventListener("input", event => {
    if (slots.has(event.target.id)) changed(event.target);
    else resetActivityPlayback();
  });

  function labelCell(cell) {
    return String(cell + 1);
  }

  function syncPin() {
    document.querySelectorAll("[data-pin-chart]").forEach(pin => {
      const active = Boolean(reference) && reference.chartKind === pin.dataset.pinChart && reference.sourceResult === result;
      NeuroUI.iconize(pin, active ? "unpin" : "pin", active ? "Unpin reference" : "Pin this chart");
      pin.setAttribute("aria-pressed", String(active));
      pin.disabled = Boolean(controller || observationController || !result);
    });
  }
  function pinChart(kind) {
    if (controller || observationController || !result) return;
    if (reference?.chartKind === kind && reference.sourceResult === result) {
      reference = null; compareState = {}; clearCompareNotice(); renderView(); return;
    }
    const settings = {};
    for (const key of ["condition", "activityCondition", "covCondition", "covKind", "window", "covFirst", "covLast", "first", "last", "groups", "edgeMode", "nodeSize", "territory", "colorBlockSize", "traceHighlight"]) settings[key] = viewState[key];
    if(kind === "connectivity" && !nodesExpanded) settings.edgeMode=viewState.halfEdgeMode||"overview";
    if (kind === "connectivity" && nodesExpanded) {
      settings.layoutMode = viewState.layoutMode || "preset";
      settings.positions = viewState.layoutMode && viewState.layoutMode !== "preset" ? viewState.forcePositions : viewState.manualPositions;
      settings.isolatedNodes = viewState.layoutMode === "timing" ? viewState.responseAnalysis?.isolated : [];
      settings.excludedNodes = viewState.layoutMode === "timing" ? viewState.responseAnalysis?.excluded : [];
      settings.radii = viewState.responseSizing === "response" ? viewState.responseStrength?.radii : null;
    } else settings.territory = false;
    const displayedResult = kind === "connectivity" && isProfile() && viewState.probeRun
      ? { ...result, stimulated: viewState.probeRun, input: NeuroResponse.probeInput(result,viewState.probeSource,viewState.probeTemplate) } : result;
    reference = structuredClone({ result: displayedResult, observed, recording, chartKind: kind, settings });
    reference.sourceResult = result;
    compareState = { view: kind, condition: kind === "activity" ? viewState.activityCondition : kind.startsWith("cov-") ? viewState.covCondition : viewState.condition,
      graphMode: viewState.graphMode, time: viewState.graphPoint * result.config.sample, playbackSpeed: viewState.playbackSpeed || 1,
      first: viewState.first, last: viewState.last, showInput: viewState.showInput, inputCell: viewState.inputCell,
      referenceIds: viewState.traceIds ? [...viewState.traceIds] : null, currentIds: viewState.traceIds ? [...viewState.traceIds] : null,
      referenceHighlight: [...(viewState.traceHighlight || [])], currentHighlight: [...(viewState.traceHighlight || [])],
      referenceNode: viewState.selected, currentNode: viewState.selected, focusEdges: settings.edgeMode === "selected", edgeMode: settings.edgeMode };
    renderView(); compareTab.classList.add("reference-new", "reference-pulse");
    compareTab.setAttribute("aria-description", "Reference available for comparison");
  }
  function mountChartPins() {
    if (!["traces", "activity", "population", "covariance", "connectivity"].includes(view)) return;
    chartNodes.forEach((card, index) => {
      if (view === "connectivity" && nodesExpanded) return;
      const heading = card.querySelector("h3");
      if (!heading || heading.querySelector("[data-pin-chart]")) return;
      const kind = view === "connectivity" ? (index ? "matrix" : "connectivity") : view === "covariance" ? (index ? "cov-spectrum" : "cov-matrix") : view;
      const pin = document.createElement("button"); pin.type = "button"; pin.className = "icon-button chart-pin"; pin.dataset.pinChart = kind;
      pin.addEventListener("click", () => pinChart(kind));
      const nodeTitle = heading.querySelector(".nodes-title");
      if (nodeTitle) nodeTitle.insertBefore(pin, nodeTitle.firstElementChild);
      else {
        const title = document.createElement("span"); title.className = "chart-title-group";
        if (heading.firstChild?.nodeType === Node.TEXT_NODE) title.append(heading.firstChild);
        title.append(pin); heading.prepend(title);
      }
    });
    syncPin();
    placeViewInfo();
  }

  function runButton(busy) {
    const state = busy ? "running" : observationController ? "reading" : runState;
    const pct = Math.floor(runProgress * 100);
    const labels = { pending: "Run current settings", running: `Stop · ${pct}%`, complete: "Run again", stopped: `Run again · ${pct}% stopped`, error: "Retry", reading: "Updating readout" };
    const icons = { pending: "play", running: "stop", complete: "check", stopped: "play", error: "error", reading: "refresh" };
    const button = $("run");
    // Progress updates retain DOM identity and keyboard/accessibility focus.
    if (button.dataset.state !== state) {
      button.replaceChildren(globalThis.NeuroUI.icon(icons[state]), document.createElement("span"));
      button.dataset.state = state;
    }
    const text = button.lastElementChild;
    if (text.textContent !== labels[state]) text.textContent = labels[state];
    button.style.setProperty("--run-progress", `${pct}%`);
    button.title = state === "stopped" ? "Restart from the beginning with current settings" : state === "running" ? "Stop computation; keep the previous result" : "Run with current settings";
    button.disabled = state === "reading";
    const summary = result ? `${result.config.n} neurons · ${observed.length} ${recording?.projected ? "channels" : "recorded"}` : "";
    if ($("run-summary").textContent !== summary) $("run-summary").textContent = summary;
    $("run-summary").title = "Current completed result";
    syncPin();
    $("save-data").disabled = Boolean(observationController) || !result;
    $("save-readout").disabled = busy || Boolean(observationController) || !recording;
  }

  let exportPreset = "ring";
  async function runExperiment(source) {
    const runPreset = exportPreset;
    observationController?.abort(); observationController = null;
    if (controller) controller.abort();
    const request = new AbortController();
    controller = request;
    const expected = revision;
    runState = "running"; runProgress = 0; runButton(true);
    message();
    // Let the run state paint before entering the numerical integration loop.
    await new Promise(resolve => setTimeout(resolve, 0));
    try {
      const next = await (compute || M).simulateAsync(source, request.signal, fraction => {
        if (request === controller) { runProgress = Math.min(0.99, Math.max(0, fraction)); runButton(true); }
      });
      if (request !== controller) return false;
      viewState?.covariance?.controller?.abort();
      const previousState = viewState, previousConfig = result?.config;
      next.exportPreset = runPreset;
      result = next;
      recording = next.recording || M.record(next);
      observed = recording.ids;
      dirty = expected !== revision;
      const sample = result.config.sample;
      const standardWindow = Math.max(sample, Math.round(Math.min(40, result.config.total / 4) / sample) * sample);
      const firstTarget = result.input[0]?.cells[0];
      viewState = {
        condition: result.input.length ? "stimulated" : "baseline",
        activityCondition: result.input.length ? "stimulated" : "baseline",
        covCondition: result.input.length ? "stimulated" : "baseline", first: 0, last: result.config.total, firstLocked: true, covFirstLocked: true,
        covFirst: 0, covLast: result.config.total, covKind: result.baseline.spikes ? "spike" : "point",
        window: standardWindow, page: 0, selected: firstTarget ?? observed[0], edge: null, focusEdges: false,
        groups: false, covariance: null, showInput: Boolean(result.input.length), inputVisibility: { baseline: false }, inputCell: recording.projected ? 0 : firstTarget,
        graphMode: result.input.length ? "delta" : "baseline", territory: true, responseSizing: "response", graphPoint: 0, graphPlaying: false, graphScales: new Map()
      };
      if (previousState) {
        for (const key of ["condition", "activityCondition", "covCondition", "firstLocked", "covFirstLocked", "showInput", "inputVisibility", "playbackSpeed", "graphMode", "focusEdges", "edgeMode", "halfEdgeMode", "groups", "layoutMode", "layoutCondition", "layoutMetric", "covarianceMetric", "profileMetric", "responseSizing", "territory", "graphViewport", "traceHighlight"]) viewState[key] = previousState[key];
        const snap = value => Math.max(0, Math.min(result.config.total, Math.round(value / sample) * sample));
        for (const [a, b] of [["first", "last"], ["covFirst", "covLast"]]) {
          const full = previousState[a] === 0 && previousState[b] === previousConfig.total;
          viewState[a] = full ? 0 : snap(previousState[a]);
          viewState[b] = full ? result.config.total : snap(previousState[b]);
          if (viewState[b] <= viewState[a]) { viewState[a] = 0; viewState[b] = result.config.total; }
        }
        viewState.window = Math.max(sample, Math.min(result.config.total, snap(previousState.window)));
        viewState.covKind = previousState.covKind === "spike" && !result.baseline.counts ? "point" : previousState.covKind;
        viewState.selected = Math.min(previousState.selected, result.config.n - 1);
        viewState.inputCell = (recording.projected ? observed : result.network.order).includes(previousState.inputCell) ? previousState.inputCell : viewState.inputCell;
        viewState.traceIds = previousState.traceIds?.filter(id => observed.includes(id));
        if (!viewState.traceIds?.length) viewState.traceIds = null;
        // A completed calculation starts a new playback at the first saved frame.
        viewState.graphPoint = 0; compareState.time = 0; compareState.playing = false;
        if (previousConfig.n === result.config.n) viewState.forcePositions = previousState.forcePositions;
        if (recording.projected) viewState.groups = false;
      }
      renderView();
      runState = dirty ? "pending" : "complete"; runProgress = dirty ? 0 : 1; message();
      return true;
    } catch (error) {
      if (request === controller) {
        if (error.name === "AbortError") { runState = "stopped"; message(); }
        else formError(error);
      }
      return false;
    } finally {
      if (request === controller) {
        controller = null;
        runButton(false);
      }
    }
  }

  $("settings").addEventListener("submit", event => {
    event.preventDefault();
    if (controller) controller.abort();
    else void runExperiment(readForm());
  });

  const compareTab = $("views").querySelector('[data-view="compare"]');
  function clearCompareNotice() {
    compareTab.classList.remove("reference-new", "reference-pulse");
    compareTab.removeAttribute("aria-description");
  }
  compareTab.addEventListener("animationend", () => compareTab.classList.remove("reference-pulse"));

  $("preset").addEventListener("change", () => {
    resetActivityPlayback();
    activePreset = $("preset").value;
    exportPreset = activePreset;
    const config = M.preset(activePreset);
    revision++;
    dirty = true;
    fillForm(config, activePreset);
    void runExperiment(config);
  });

  for (const [button, id] of [["seed-initial", "initialSeed"], ["seed-network", "networkSeed"], ["seed-noise", "noiseSeed"], ["seed-observe", "observeSeed"]]) {
    $(button).addEventListener("click", () => {
      $(id).value = newSeed();
      changed($(id));
      if (id !== "observeSeed" || dirty) void runExperiment(readForm());
    });
  }

  function readout(text) {
    $("readout").textContent = text;
  }

  function note(text) {
    const condition = view === "covariance" ? viewState?.covCondition : view === "activity" ? viewState?.activityCondition : viewState?.condition;
    if (["traces", "activity", "population", "covariance"].includes(view) && condition === "delta" && !text.includes(differenceNote())) text += " " + differenceNote();
    $("result-note").textContent = text;
    viewInfo.hidden = !text.trim();
    const description = $("view-description");
    description.replaceChildren(...text.split(/\n\n/).filter(Boolean).map(value => { const paragraph = document.createElement("p"); paragraph.textContent = value; return paragraph; }));
    if (!text.trim()) { description.hidden = true; viewInfo.setAttribute("aria-expanded", "false"); }
    placeViewInfo();
  }

  function placeViewInfo() {
    const index=view==="connectivity"?1:0;
    const title=chartNodes[index]?.querySelector(".chart-title-group");
    if(title&&["traces","activity","population","covariance","connectivity"].includes(view)) title.append(viewInfo);
    else viewInfoHome.append(viewInfo);
    if(view==="covariance") {
      const spectrum=chartNodes[1]?.querySelector(".chart-title-group");
      if(spectrum&&!spectrum.querySelector(".info-button")) {
        const info=document.createElement("button");info.type="button";info.className="icon-button info-button";
        NeuroUI.iconize(info,"info","About covariance eigenvalues");
        NeuroUI.bindInfo(info,()=>"Eigenvalues give the variance along principal axes of the displayed covariance matrix. PR = (sum of eigenvalues)² / sum of squared eigenvalues summarizes the effective number of axes carrying that variance.");
        spectrum.append(info);
      }
    }
  }

  function control(label, id, choices, current, change) {
    const wrapper = document.createElement("label");
    const select = document.createElement("select");
    select.id = id;
    select.setAttribute("aria-label", label || "Displayed activity");
    select.append(...optionElements(choices, current));
    select.value = String(current);
    select.addEventListener("change", () => change(select.value));
    wrapper.append(label, select);
    controlsRoot.append(wrapper);
    return select;
  }

  function tool(label, handler) {
    const button = document.createElement("button");
    button.className = "tool";
    button.type = "button";
    button.textContent = label;
    button.addEventListener("click", handler);
    controlsRoot.append(button);
    return button;
  }

  function resetGraphSizes() {
    viewState.nodeSize = 1; viewState.colorBlockSize = 1;
  }

  function syncActivityCondition(value) {
    if (value === "structure") return;
    const single = value === "overlay" ? "stimulated" : value;
    if (viewState.layoutCondition !== single) resetGraphSizes();
    viewState.condition = value;
    viewState.activityCondition = single === "delta" && result.config.model === "lif" && !recording.projected ? "stimulated" : single;
    viewState.covCondition = single;
    if (viewState.graphMode !== "structure") viewState.graphMode = single;
    viewState.layoutCondition = single;
    viewState.showInput = viewState.inputVisibility[value] ?? (value !== "baseline");
    viewState.covariance?.controller?.abort(); viewState.covariance = null;
    // Compare owns the display captured by Pin; ordinary view changes do not replace it.
  }

  function updateView(key, value, focus) {
    if (key === "graphMode" && viewState[key] !== value) resetGraphSizes();
    viewState[key] = value;
    if (["condition", "activityCondition", "covCondition", "graphMode"].includes(key)) syncActivityCondition(value);
    if (view === "covariance") {
      viewState.covariance?.controller?.abort();
      viewState.covariance = null;
    }
    renderView();
    if (focus) $(focus)?.focus({ preventScroll: true });
  }

  function responseTimeRange() {
    if (viewState.responseTimeRange) return viewState.responseTimeRange;
    return viewState.responseTimeRange=NeuroResponse.stableResponseRange(result);
  }

  function plotRange(keyA = "first", keyB = "last", includeWindow = false) {
    const { sample, total } = result.config;
    const form = document.createElement("form"); form.className = "range-controls";
    const range = document.createElement("div"); range.className = "time-range";
    const decimals = String(sample).split(".")[1]?.length || 0;
    range.style.setProperty("--time-value-width", `${Math.max(6, String(total).length + (decimals ? decimals + 1 : 0) + 2)}ch`);
    const track = document.createElement("div"); track.className = "dual-range";
    const lockKey = keyA + "Locked";
    let span = viewState[keyB] - viewState[keyA];
    const pan = document.createElement("div"); pan.className = "range-pan"; pan.setAttribute("aria-hidden", "true"); track.append(pan);
    const lock = document.createElement("button"); lock.type = "button"; lock.className = "range-lock";
    const fit = document.createElement("button"); fit.type = "button"; fit.className = "range-fit";
    globalThis.NeuroUI.iconize(fit, "fit", "Show full duration");
    const makeValue = (key, label, min) => {
      const input = document.createElement("input"); input.type = "number"; input.name = key;
      input.className = "range-value"; input.value = viewState[key]; input.min = min; input.max = total; input.step = sample; input.required = true;
      input.setAttribute("aria-label", label); input.title = label; return input;
    };
    const from = makeValue(keyA, "From", 0), to = makeValue(keyB, "To", sample);
    const makeThumb = label => {
      const input = document.createElement("input"); input.type = "range"; input.min = 0; input.max = total; input.step = sample;
      input.setAttribute("aria-label", label); track.append(input); return input;
    };
    const left = makeThumb("From slider"), right = makeThumb("To slider");
    left.className = "range-from"; right.className = "range-to";
    range.append(from, track, to, lock, fit); form.append(range);
    let responseButton=null,responseRange=null;
    if(["traces","population"].includes(view)){
      responseRange=responseTimeRange();
      if(responseRange&&includeWindow){responseRange=[...responseRange];responseRange[1]=Math.min(total,Math.max(responseRange[1],responseRange[0]+2*viewState.window));}
      responseButton=document.createElement("button");responseButton.type="button";responseButton.className="range-response";
      responseButton.title="Show response interval: trim a stable plateau or sufficiently decayed near-zero tail, keeping 50 ms.";responseButton.setAttribute("aria-label","Show response interval");
      responseButton.disabled=!responseRange;
      responseButton.append(NeuroUI.icon("trimTail"));
      range.append(responseButton);range.classList.add("has-response-range");
    }
    if (includeWindow || keyA === "covFirst") {
      const label = document.createElement("label"), window = makeValue("window", "Window", sample);
      window.classList.remove("range-value"); label.append("Window", window); form.append(label);
      if (!includeWindow) { label.style.visibility = "hidden"; window.disabled = true; }
    }
    let queued = 0;
    const sync = () => {
      left.value = from.value; right.value = to.value;
      track.style.setProperty("--range-from", `${Number(from.value) / total * 100}%`);
      track.style.setProperty("--range-to", `${Number(to.value) / total * 100}%`);
      left.setAttribute("aria-valuemax", String(Number(to.value) - sample));
      right.setAttribute("aria-valuemin", String(Number(from.value) + sample));
      track.dataset.locked = String(Boolean(viewState[lockKey]));
      fit.setAttribute("aria-pressed", String(Number(from.value) === 0 && Number(to.value) === total));
      if(responseButton)responseButton.setAttribute("aria-pressed",String(Boolean(responseRange&&Number(from.value)===responseRange[0]&&Number(to.value)===responseRange[1])));
      pan.style.left = `calc(8px + (100% - 16px) * ${Number(from.value) / total})`;
      pan.style.width = `calc((100% - 16px) * ${(Number(to.value) - Number(from.value)) / total})`;
    };
    const commit = (report = false) => {
      cancelAnimationFrame(queued); queued = 0;
      if (!form.isConnected || composing) return;
      for (const input of form.elements) input.removeAttribute("aria-invalid");
      if (!from.checkValidity() || !to.checkValidity() || (includeWindow && !form.elements.namedItem("window").checkValidity())) {
        for (const input of form.elements) if (!input.validity.valid) input.setAttribute("aria-invalid", "true");
        if (report) form.reportValidity(); return;
      }
      const a = Number(from.value), z = Number(to.value);
      if (a >= z) { from.setAttribute("aria-invalid", "true"); readout("From must be earlier than To."); return; }
      const window = includeWindow ? Number(form.elements.namedItem("window").value) : viewState.window;
      const windowChanged = window !== viewState.window;
      sync(); readout("");
      if (a === viewState[keyA] && z === viewState[keyB] && window === viewState.window) return;
      const resized = z - a !== span;
      viewState[keyA] = a; viewState[keyB] = z; viewState.window = window;
      if (resized && !viewState[lockKey]) { span = z - a; viewState[lockKey] = true; lockLabel(); sync(); }
      viewState.covariance?.controller?.abort(); viewState.covariance = null;
      if (updateRangeView && !windowChanged) updateRangeView();
      else renderView({ keepControls: true });
    };
    const shiftTo = a => {
      a = Math.max(0, Math.min(total - span, Math.round(a / sample) * sample));
      from.value = a; to.value = Number((a + span).toFixed(8)); sync();
    };
    const schedule = () => { if (!queued) queued = requestAnimationFrame(() => { queued = 0; commit(); }); };
    const drag = isFrom => {
      if (viewState[lockKey]) shiftTo(isFrom ? Number(left.value) : Number(right.value) - span);
      else if (isFrom) from.value = Math.min(Number(left.value), Number(to.value) - sample);
      else to.value = Math.max(Number(right.value), Number(from.value) + sample);
      sync();
      if (viewState[lockKey]) schedule();
    };
    left.addEventListener("input", () => drag(true)); right.addEventListener("input", () => drag(false));
    left.addEventListener("change", () => commit()); right.addEventListener("change", () => commit());
    const applyTyped = input => {
      if (viewState[lockKey] && [from, to].includes(input) && input.value !== "" && Number.isFinite(input.valueAsNumber)) shiftTo(input === from ? Number(from.value) : Number(to.value) - span);
      commit(true);
    };
    form.addEventListener("focusout", event => { if (event.target.type === "number") applyTyped(event.target); });
    form.addEventListener("keydown", event => {
      if (event.target.tagName === "BUTTON") return;
      if (event.key !== "Enter" || event.isComposing || composing || event.keyCode === 229) return;
      event.preventDefault(); if (!event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey) applyTyped(event.target);
    });
    form.addEventListener("submit", event => { event.preventDefault(); commit(true); });
    const lockLabel = () => {
      globalThis.NeuroUI.iconize(lock, viewState[lockKey] ? "lock" : "unlock", viewState[lockKey] ? "Unlock time window" : "Lock time window");
      lock.setAttribute("aria-pressed", String(Boolean(viewState[lockKey])));
      track.title = viewState[lockKey] ? "Drag the selected interval or either handle to pan" : "Drag either handle; plots update on release";
    };
    lock.addEventListener("click", () => {
      commit(); span = viewState[keyB] - viewState[keyA];
      viewState[lockKey] = !viewState[lockKey]; lockLabel(); sync();
      if (updateRangeView && keyA === "first") updateRangeView();
    });
    fit.addEventListener("click", () => { from.value = 0; to.value = total; sync(); commit(); span = total; });
    responseButton?.addEventListener("click",()=>{
      const active=responseButton.getAttribute("aria-pressed")==="true";
      [from.value,to.value]=active?[0,total]:responseRange;sync();commit();span=Number(to.value)-Number(from.value);
    });
    let panning = null;
    pan.addEventListener("pointerdown", event => {
      if (!viewState[lockKey] || event.button !== 0) return;
      event.preventDefault(); panning = { x: event.clientX, from: Number(from.value) };
      pan.setPointerCapture(event.pointerId); track.classList.add("panning");
    });
    pan.addEventListener("pointermove", event => {
      if (!panning) return;
      shiftTo(panning.from + (event.clientX - panning.x) / (track.clientWidth - 16) * total); schedule();
    });
    const endPan = () => { if (panning) { panning = null; track.classList.remove("panning"); commit(); } };
    pan.addEventListener("pointerup", endPan); pan.addEventListener("pointercancel", endPan); pan.addEventListener("lostpointercapture", endPan);
    lockLabel();
    sync(); controlsRoot.append(form);
  }

  function attach(node, parent = $("viz-wrap")) {
    chartNodes.push(node);
    parent.append(node);
    placeViewInfo();
  }

  function selectedRows() {
    const { config } = result;
    return { first: Math.round(viewState.first / config.sample), last: Math.round(viewState.last / config.sample), step: config.sample };
  }

  function timeChart(frame, update) {
    attach(frame);
    updateRangeView = update ?? (() => frame.updateWindow({ ...selectedRows(), locked: Boolean(viewState.firstLocked) }));
    if (viewState.firstLocked) updateRangeView();
    return frame;
  }

  function chartBands(condition) {
    return condition === "baseline" ? [] : result.input;
  }

  function conditionSelect(stateKey, options = levels) {
    control("", "condition", options, viewState[stateKey], value => updateView(stateKey, value, "condition"));
  }

  function differenceNote() {
    return result.config.pairing === "matched" ? "Baseline and Stimulus share the same initial state and noise." : "Baseline and Stimulus use independent initial states and noise.";
  }

  function nodePoint(condition, p, i, counts = false) {
    const { baseline, config } = result, stimulated = isProfile() && viewState.probeRun ? viewState.probeRun : result.stimulated, offset = p * config.n + i;
    const field = counts ? "counts" : "data";
    if (condition === "baseline") return baseline[field][offset];
    if (condition === "delta") return stimulated[field][offset] - baseline[field][offset];
    return stimulated[field][offset];
  }

  function point(condition, p, i, counts = false) {
    if (!recording?.projected) return nodePoint(condition, p, i, counts);
    const offset = p * recording.m + i, field = counts ? "counts" : "data";
    if (condition === "baseline") return recording.baseline[field][offset];
    if (condition === "delta") return recording.stimulated[field][offset] - recording.baseline[field][offset];
    return recording.stimulated[field][offset];
  }

  function inputPoint(cell, index) {
    const { dt } = result.config;
    return result.input.reduce((sum, event) => {
      const weight = recording?.projected ? event.cells.reduce((total, i) => total + recording.weights[cell][i], 0) : Number(event.cells.includes(cell));
      return sum + weight * M.eventDrive(event, index, dt);
    }, 0);
  }

  const readoutName = () => recording?.projected ? "Channel" : "Neuron";

  function tracesFor(labels, values) {
    const condition = viewState.condition;
    return labels.flatMap((label, index) => {
      const color = V.palette[index % V.palette.length];
      const single = key => ({ color, label, group: label, condition: levels[key], at: p => values(key, p, index) });
      if (condition !== "overlay") return [single(condition)];
      return [{ ...single("baseline"), label: label + " Baseline", dash: true }, { ...single("stimulated"), label: label + " Stimulus" }];
    });
  }

  function traceView() {
    const spiking = result.config.model === "lif";
    conditionSelect("condition");
    const ids = viewState.traceIds?.filter(id => observed.includes(id)) || observed;
    controlsRoot.append(globalThis.NeuroUI.neuronInput({ available: observed, selected: ids, id: "trace-neurons",
      noun: readoutName(),
      onChange: selection => { viewState.traceIds = selection; renderView({ keepControls: true }); } }));
    plotRange();
    {
      const toggle = tool(viewState.showInput ? "Hide stimulus" : "Show stimulus", () => {
        viewState.showInput = !viewState.showInput;
        viewState.inputVisibility[viewState.condition] = viewState.showInput;
        label();
        if ($("input-cell")) $("input-cell").disabled = !viewState.showInput;
        chartNodes.find(card => card.showSecondary)?.showSecondary(viewState.showInput);
      });
      toggle.id = "input-toggle";
      toggle.disabled = !result.input.length;
      const label = () => {
        globalThis.NeuroUI.iconize(toggle, viewState.showInput ? "stimulus" : "stimulusOff", viewState.showInput ? "Hide stimulus" : "Show stimulus");
        toggle.setAttribute("aria-pressed", String(viewState.showInput));
      };
      label();
      {
        const cells = recording.projected ? observed : [...new Set(result.input.flatMap(item => item.cells))].sort((a, b) => a - b);
        {
          if (!cells.length) cells.push(0);
          if (!cells.includes(viewState.inputCell)) viewState.inputCell = cells[0];
          const target = control("Input", "input-cell", Object.fromEntries(cells.map(i => [i, (recording.projected ? "Ch " : "N ") + labelCell(i)])), viewState.inputCell,
            value => updateView("inputCell", Number(value), "input-cell"));
          target.disabled = !viewState.showInput || !result.input.length;
        }
      }
    }
    const labels = ids.map(i => readoutName() + " " + labelCell(i));
    const condition = viewState.condition;
    note(`${observed.length} ${recording.projected ? "readout channels; each is a fixed linear mixture of the full network" : "recorded neurons"}. ${condition === "overlay" ? "Dashed lines show Baseline; solid lines show Stimulus. " : ""}${chartBands(condition).length ? "Green bands mark stimulus intervals. " : ""}${condition === "delta" ? "Difference shows Stimulus − Baseline at each time point." : ""}`);
    note($("result-note").textContent + "\n\nClick names in the table to highlight one or more traces; click again to deselect.");
    const activitySeries = tracesFor(labels, (key, p, i) => point(key, p, ids[i]));
    const readoutSeries = [...activitySeries], secondarySeries = [];
    const { dt, sample } = result.config;
    if (result.input.length) {
      const command = inputPoint;
      secondarySeries.push({ color: V.palette[2], label: "Stimulus input", at: index => command(viewState.inputCell, index), stairs: true, width: 3.2 });
      for (const cell of [...new Set([...ids, viewState.inputCell])]) readoutSeries.push({
        color: V.palette[2], label: readoutName() + " " + labelCell(cell), group: readoutName() + " " + labelCell(cell),
        condition: spiking ? "Input (pA)" : "Input", at: p => command(cell, Math.round(p * sample / dt))
      });
      note($("result-note").textContent + " The orange stimulus trace uses a separate scale; read its values in the Input column.");
    }
    timeChart(V.lines({
      title: recording.projected ? (spiking ? "Projected voltage (mV)" : "Projected activity") : spiking ? "Membrane potential (mV)" : "Activity curves",
      traceReadout: true, series: activitySeries, readoutSeries, secondarySeries,
      highlighted: viewState.traceHighlight || [], onHighlight: labels => { viewState.traceHighlight = labels; },
      secondaryStep: dt, secondaryLabel: spiking ? "Input (pA)" : "Input",
      secondaryVisible: viewState.showInput, fullLast: result.baseline.points - 1,
      ...selectedRows(), bands: chartBands(condition),
      reference: spiking && !recording.projected && condition !== "delta" ? result.config.threshold : 0
    }));
  }

  function activityView() {
    const spiking = result.config.model === "lif" && !recording.projected;
    const available = spiking ? { baseline: "Baseline", stimulated: "Stimulus" } : { baseline: "Baseline", stimulated: "Stimulus", delta: "Difference" };
    if (!Object.hasOwn(available, viewState.activityCondition)) viewState.activityCondition = "stimulated";
    conditionSelect("activityCondition", available);
    plotRange();
    if (spiking) tool("Export spikes", exportSpikes);
    const condition = viewState.activityCondition;
    const run = condition === "baseline" ? result.baseline : result.stimulated;
    note(spiking ? `Each of the ${observed.length} rows represents a recorded neuron; each tick marks a spike. Spike times lie on the integration grid.` :
      `Each of the ${observed.length} rows represents a ${recording.projected ? "readout channel, not an individual neuron" : "recorded neuron"}; color indicates ${recording.projected && result.config.model === "lif" ? "projected membrane potential (mV)" : "activity"}. ${condition === "delta" ? "Difference shows Stimulus − Baseline at each time point." : ""}`);
    timeChart(V.activity({
      title: spiking ? "Spike raster" : recording.projected ? "Projected activity" : "Activity heatmap",
      rowLabel: readoutName(), valueLabel: recording.projected && result.config.model === "lif" ? "Projected V (mV)" : "Activity",
      count: observed.length, labels: observed.map(labelCell),
      ...selectedRows(), bands: chartBands(condition),
      fullLast: result.baseline.points - 1,
      value: (p, i) => point(condition, p, observed[i], spiking),
      events: spiking ? observed.map(i => run.spikes[i]) : null
    }));
  }

  function populationView() {
    const { config, network } = result, spiking = config.model === "lif";
    conditionSelect("condition");
    if (!recording.projected && network.groupNames.length > 1) control("Aggregation", "population-groups", { all: "All recorded", groups: "By group" },
      viewState.groups ? "groups" : "all", value => updateView("groups", value === "groups", "population-groups"));
    plotRange("first", "last", spiking);
    const lists = !recording.projected && viewState.groups && network.groupNames.length > 1 ?
      network.groupNames.map((name, group) => [name, observed.filter(i => network.group[i] === group)]).filter(([, list]) => list.length) :
      [[recording.projected ? "Readout mean" : "Recorded population", observed]];
    const labels = lists.map(([name, ids]) => `${name} (${ids.length} ${recording.projected ? "channels" : "neurons"})`);
    const range = selectedRows();
    let { first, last } = range;
    const windowSamples = Math.round(viewState.window / config.sample);
    const dt = spiking ? windowSamples * config.sample : config.sample;
    let positions = spiking ? Math.floor((last - first) / windowSamples) : last - first + 1;
    if (spiking && positions < 2) {
      readout("This interval contains fewer than two complete firing-rate windows. Extend the interval or shorten the window.");
      return;
    }
    const cache = new Map();
    const prefixes = new Map();
    function firingRate(condition, start, groupIndex) {
      const key = `${condition}|${groupIndex}`, cells = lists[groupIndex][1];
      if (!prefixes.has(key)) {
        const sums = new Float64Array(result.baseline.points + 1);
        for (let p = 0; p < result.baseline.points; p++) {
          let count = 0; for (const cell of cells) count += point(condition, p, cell, true);
          sums[p + 1] = sums[p] + count;
        }
        prefixes.set(key, sums);
      }
      const sums = prefixes.get(key);
      return (sums[start + windowSamples + 1] - sums[start + 1]) * 1000 / dt / cells.length;
    }
    function aggregate(condition, p, groupIndex) {
      if (spiking) return firingRate(condition, first + p * windowSamples, groupIndex);
      const key = `${condition}|${p}|${groupIndex}`;
      if (cache.has(key)) return cache.get(key);
      const cells = lists[groupIndex][1];
      let sum = 0;
      for (const cell of cells) sum += point(condition, p, cell);
      const average = sum / cells.length;
      cache.set(key, average);
      return average;
    }
    const condition = viewState.condition;
    const shift = first * config.sample + dt / 2;
    const bands = chartBands(condition);
    note((recording.projected ? (spiking ? `Signed spike counts are projected, divided by each ${dt} ms window duration, then averaged across channels. This signed channel mean can be negative and depends on the readout weights. ` : "Mean across projected channels; this value depends on the chosen basis and can cancel across channels. ") : spiking ? `Mean firing rate is the spike count divided by the number of recorded neurons and the window duration in seconds. The ${dt} ms windows do not overlap; points mark their centers. ` :
      "Instantaneous mean across recorded neurons. Positive and negative activity can cancel. ") + (condition === "delta" ? "Difference shows Stimulus − Baseline at each time point." : ""));
    const frame = V.lines({
      title: recording.projected ? (spiking ? "Mean projected rate (Hz)" : "Mean projected activity") : spiking ? "Mean firing rate (Hz/neuron)" : "Mean activity",
      series: tracesFor(labels, aggregate), bands,
      first: spiking ? 0 : first, last: spiking ? positions - 1 : last, step: dt,
      timeOffset: spiking ? shift : 0, timeLabel: spiking ? "Window center" : "Time", reference: 0
      ,fullLast: result.baseline.points - 1, fullTime: config.total,
      scaleSeries: spiking ? tracesFor(labels, firingRate) : tracesFor(labels, aggregate),
      scaleLast: spiking ? result.baseline.points - windowSamples - 1 : result.baseline.points - 1
    });
    timeChart(frame, () => {
      ({ first, last } = selectedRows());
      positions = spiking ? Math.floor((last - first) / windowSamples) : last - first + 1;
      if (spiking && positions < 2) { renderView({ keepControls: true }); return; }
      frame.updateWindow({ first: spiking ? 0 : first, last: spiking ? positions - 1 : last,
        timeOffset: spiking ? first * config.sample + dt / 2 : 0, locked: Boolean(viewState.firstLocked) });
    });
  }

  function covarianceView() {
    conditionSelect("covCondition", { baseline: "Baseline", stimulated: "Stimulus", delta: "Difference" });
    const spiking = Boolean(result.baseline.spikes);
    const kinds = {
      point: "Equal-time",
      mean: "Window mean", integrated: "Integrated",
      ...(spiking ? { spike: "Binned rate" } : {})
    };
    control("Estimator", "cov-kind", kinds, viewState.covKind, value => updateView("covKind", value, "cov-kind"));
    plotRange("covFirst", "covLast", viewState.covKind !== "point");
    const exportButton = tool("Export covariance", () => {
      const calculation = viewState.covariance?.value;
      if (!calculation) return;
      const rows = [[readoutName().toLowerCase(), ...observed.map(labelCell)].join(",")];
      calculation.matrix.forEach((row, index) => rows.push([labelCell(observed[index]), ...row].join(",")));
      download("covariance.csv", rows.join("\n"), "text/csv");
    });
    exportButton.id = "save-covariance";
    exportButton.disabled = true;
    if ($("save-covariance")) $("save-covariance").disabled = true;
    const description = {
      point: `Each sample is a ${recording.projected ? "projected " : ""}${spiking ? "membrane-potential" : "activity"} vector. Subtract each ${readoutName().toLowerCase()}'s temporal mean, then divide the covariance sum by M − 1.`,
      mean: "Average activity within complete, nonoverlapping windows, then compute covariance across the window-mean vectors.",
      integrated: "Window-mean covariance multiplied by window duration in seconds.",
      spike: recording.projected ? "Project each neuron's binned spike counts, divide by window duration in seconds, then compute covariance across the signed readout-rate vectors (Hz²)." : "For each neuron, divide the spike count in each window by the window duration in seconds, then compute covariance across the resulting firing-rate vectors."
    };
    note(description[viewState.covKind] + (viewState.covCondition === "delta" ? ` For Difference, subtract Baseline ${viewState.covKind === "spike" ? "spike counts" : "activity"} from Stimulus before computing covariance.` : ""));
    updateRangeView = requestCovariance;
    requestCovariance();
  }

  function requestCovariance() {
    if ($("save-covariance")) $("save-covariance").disabled = true;
    let calculation;
    try {
      const key = [M.recordingKey(result.config), observed.join(","), viewState.covFirst, viewState.covLast, viewState.window, viewState.covKind, viewState.covCondition].join("|");
      if (viewState.covariance?.key !== key) {
        viewState.covariance?.controller?.abort();
        const options = { start: viewState.covFirst, end: viewState.covLast,
          window: viewState.window, kind: viewState.covKind, condition: viewState.covCondition };
        if (compute) {
          const state = viewState;
          const entry = { key, controller: new AbortController(), value: null, error: null };
          state.covariance = entry;
          compute.measureAsync(result, observed, options, entry.controller.signal).then(value => {
            if (viewState !== state || state.covariance !== entry) return;
            entry.value = value;
            if (view === "covariance") finishCovariance();
          }).catch(error => {
            if (viewState !== state || state.covariance !== entry || error.name === "AbortError") return;
            entry.error = error;
            if (view === "covariance") readout(error.message);
          });
        } else viewState.covariance = { key, value: M.measure(result, observed, { ...options, recording }) };
      }
      if (viewState.covariance.error) throw viewState.covariance.error;
      if (!viewState.covariance.value) { if (!chartNodes.length) readout("Computing covariance…"); $("viz-wrap").setAttribute("aria-busy", "true"); return; }
      calculation = viewState.covariance.value;
    } catch (error) { readout(error.message); return; }
    drawCovariance(calculation);
  }

  function finishCovariance() {
    // Keep controls and keyboard focus in place when the asynchronous result arrives.
    readout("");
    drawCovariance(viewState.covariance.value);
  }

  function drawCovariance(calculation) {
    const previousExport = $("save-covariance");
    if (previousExport) controlsRoot.append(previousExport);
    for (const card of chartNodes.splice(0)) card.dispose();
    $("viz-wrap").replaceChildren(); $("viz-wrap").removeAttribute("aria-busy");
    const spiking = Boolean(result.baseline.spikes);
    const { matrix, spectrum, dimensions, samples } = calculation;
    const grid = document.createElement("div"); grid.className = "viz-grid";
    $("viz-wrap").append(grid);
    const unit = viewState.covKind === "spike" ? " Hz²" : spiking ? " mV²" : "";
    const covarianceCard = V.matrix({
      title: (recording.projected ? "Readout covariance" : "Recorded covariance matrix") + (unit ? ` (${unit.trim()}${viewState.covKind === "integrated" ? "·s" : ""})` : ""),
      data: matrix, labels: observed.map(labelCell), direction: false, valueLabel: "Covariance",
      pairLabel: recording.projected ? "Channel pair" : "Neuron pair",
      unit: unit + (viewState.covKind === "integrated" ? (unit ? "·s" : " s") : "")
    });
    covarianceCard.classList.add("covariance-matrix-card");
    const covarianceExport = $("save-covariance");
    if (covarianceExport) covarianceCard.querySelector("h3").append(covarianceExport);
    attach(covarianceCard, grid);
    const spectrumCard = V.spectrum(spectrum);
    attach(spectrumCard, grid);
    const stats = document.createElement("dl");
    stats.className = "covariance-summary";
    for (const [label, value] of [[recording.projected ? "Channels m" : "Recorded neurons m", observed.length], ["Samples M", samples],
      ["Spatial fraction f", V.numericFormat(0, 1)(observed.length / result.config.n)], ["Sample ratio m/M", V.numericFormat(0, observed.length / samples)(observed.length / samples)],
      ["Participation ratio", dimensions === null ? "—" : V.numericFormat(0, observed.length)(dimensions)],
      ["Relative PR", dimensions === null ? "—" : V.numericFormat(0, 1)(dimensions / observed.length)]]) {
      const row = document.createElement("div"), term = document.createElement("dt"), detail = document.createElement("dd");
      term.textContent = label; detail.textContent = value; detail.className = "numeric-value"; row.append(term, detail); stats.append(row);
    }
    spectrumCard.append(stats);
    mountChartPins();
    for (const card of chartNodes) card.paintNow();
    if ($("save-covariance")) $("save-covariance").disabled = false;
  }

  function connectivityView() {
    const { network, config } = result, selected = viewState.selected;
    viewState.edgeMode ||= "overview";
    viewState.halfEdgeMode ||= "overview";
    const effectiveEdgeMode=nodesExpanded?viewState.edgeMode:viewState.halfEdgeMode;
    const grid = document.createElement("div"); grid.className = "viz-grid";
    $("viz-wrap").append(grid);
    const unit = config.model === "lif" ? " nS" : "";
    const weightFormat = V.numericFormat(-network.maxAbs, network.maxAbs);
    const signed = v => weightFormat(v) + unit;
    const shade = viewState.graphMode !== "structure";
    const center = config.model === "lif" && viewState.graphMode !== "delta" ? config.rest : 0;
    const activity = shade ? cell => nodePoint(viewState.graphMode, viewState.graphPoint, cell) - center : null;
    if (shade && !viewState.graphScales.has(viewState.graphMode)) {
      let scale = 0;
      for (let p = 0; p < result.baseline.points; p++) {
        for (let i = 0; i < config.n; i++) scale = Math.max(scale, Math.abs(nodePoint(viewState.graphMode, p, i) - center));
      }
      viewState.graphScales.set(viewState.graphMode, scale);
    }
    const scale = isProfile() && viewState.responseAnalysis ? Math.max(1e-12, viewState.responseAnalysis.maxActivity) : viewState.graphScales.get(viewState.graphMode);
    viewState.graphViewport ||= { k: 1, x: 0, y: 0 };
    const graphResult = isProfile() && viewState.probeSource != null ? { ...result, input: NeuroResponse.probeInput(result,viewState.probeSource,viewState.probeTemplate) } : result;
    const graph = V.graph({ result: graphResult, observed: recording.projected ? [] : observed, selected, onlySelected: effectiveEdgeMode === "selected", hideEdges: effectiveEdgeMode === "none", activity, scale,
      positions: nodesExpanded ? (viewState.layoutMode && viewState.layoutMode !== "preset" ? viewState.forcePositions : viewState.manualPositions) : null,
      fitToLayout: nodesExpanded && viewState.layoutMode !== "preset",
      isolatedNodes: nodesExpanded && viewState.layoutMode === "timing" ? viewState.responseAnalysis?.isolated || [] : [],
      excludedNodes: nodesExpanded && viewState.layoutMode === "timing" ? viewState.responseAnalysis?.excluded || [] : [],
      interactive: nodesExpanded, viewport: nodesExpanded ? viewState.graphViewport : { k: 1, x: 0, y: 0 },
      colorBlockSize: viewState.colorBlockSize || 1, nodeSize: nodesExpanded ? viewState.nodeSize || 1 : 1, territory: nodesExpanded && viewState.territory,
      onMove: points => { if (viewState.layoutMode && viewState.layoutMode !== "preset") viewState.forcePositions = points; else viewState.manualPositions = points; },
      onDrag: (...args) => graph.handleDrag?.(...args),
      select: (cell, focusGraph) => selectNode(cell, focusGraph ? "graph" : null) });
    graph.classList.add("nodes-card");
    graph.dataset.layoutState=viewState.forceSettled?"settled":"pending";
    attach(graph, grid);
    graph.querySelector("canvas").id = "graph";
    configureNodes(graph, center, scale, shade);
    if(nodesExpanded&&!viewState.nodesInitiallyFitted){
      viewState.nodesInitiallyFitted=true;
      requestAnimationFrame(()=>{if(graph.isConnected)graph.fitCamera(1,!viewState.layoutMode||viewState.layoutMode==="preset");});
    }
    if (nodesExpanded) { matrixExport.hidden = true; note(plots.connectivity[1]); return; }
    const matrixCard=V.matrix({
      title: "Connectivity matrix J", data: network.weights, labels: network.order.map(labelCell),
      initial: viewState.edge, unit,
      onSelect: (to, from) => { viewState.edge = [to, from]; selectNode(from, "weight-heatmap"); }
    });
    matrixCard.classList.add("connectivity-matrix-card");
    matrixCard.querySelector("h3").append(matrixExport);
    attach(matrixCard, grid);
    grid.querySelectorAll("canvas")[0].id = "graph";
    grid.querySelectorAll("canvas")[1].id = "weight-heatmap";
    const summary = document.createElement("h4"); summary.className = "selection-summary";
    const group = network.groupNames.length > 1 ? " · " + network.groupNames[network.group[selected]] : "";
    summary.textContent = `Neuron ${selected + 1}${group}`;
    const details = document.createElement("div"); details.className = "edge-tables";
    for (const [label, values, incoming] of [["Incoming", network.incoming[selected], true], ["Outgoing", network.outgoing[selected], false]]) {
      const section = document.createElement("details"), heading = document.createElement("summary");
      section.open = true;
      heading.textContent = `${label} (${values.length})`;
      section.append(heading);
      if (values.length) {
        const table = document.createElement("table");
        table.innerHTML = "<thead><tr><th>Connection</th><th>Weight</th></tr></thead><tbody></tbody>";
        for (const [node, weight] of values) {
          const row = table.tBodies[0].insertRow();
          row.insertCell().textContent = incoming ? `${node + 1} → ${selected + 1}` : `${selected + 1} → ${node + 1}`;
          const valueCell = row.insertCell(); valueCell.className = "numeric-value"; valueCell.textContent = signed(weight);
        }
        section.append(table);
      } else {
        const empty = document.createElement("p"); empty.textContent = "No connections."; section.append(empty);
      }
      details.append(section);
    }
    note(plots.connectivity[1]);
    const connections = document.createElement("div"); connections.className = "connectivity-data";
    connections.append(summary, details);
    const sidebar = document.createElement("aside"); sidebar.className = "nodes-data"; sidebar.setAttribute("aria-label", "Selected neuron data");
    const probe = graph.querySelector(":scope > .readout-panel"); if (probe) sidebar.append(probe);
    sidebar.append(connections); graph.append(sidebar);
  }

  function setNodesExpanded(value) {
    nodesExpanded = value;
    document.body.classList.toggle("nodes-expanded", value);
    document.body.style.setProperty("--app-header-bottom", `${document.querySelector(".topbar").getBoundingClientRect().bottom}px`);
    $("view-description").hidden = true; viewInfo.setAttribute("aria-expanded", "false");
    renderView(); $("nodes-expand")?.focus({ preventScroll: true });
  }

  function configureNodes(graph, center, scale, shade) {
    const UI = globalThis.NeuroUI, { config, baseline } = result;
    const effectiveEdgeMode = (nodesExpanded ? viewState.edgeMode : viewState.halfEdgeMode) || "overview";
    const activityLabel = config.model === "lif" ? (viewState.graphMode === "delta" ? "ΔV (mV)" : "V (mV)") : "Activity";
    const lifetime = new AbortController(), dispose = graph.dispose;
    graph.dispose = () => { lifetime.abort(); dispose(); };
    const heading = graph.querySelector("h3"); heading.classList.add("nodes-heading");
    const title = document.createElement("span"); title.className = "nodes-title"; title.append("Nodes");
    const about = document.createElement("button"); about.type = "button"; about.className = "icon-button info-button";
    about.append(UI.icon("info")); about.title = "About Nodes"; about.setAttribute("aria-label", "About Nodes"); about.setAttribute("aria-expanded", "false");
    const details = document.createElement("div"); details.className = "nodes-info"; details.id = "nodes-info"; details.hidden = true;
    const scaleNote = shade ? "Activity colors use a fixed scale throughout playback." : "";
    const colorNote = shade ? "Color shows activity; thick borders mark recorded neurons, orange borders mark stimulus targets." : "Filled nodes are recorded; orange borders mark stimulus targets.";
    const edgeNote = graph.edgeSummary.split(". ")[0] + ". Green solid edges are positive; orange dashed edges are negative. Arrows point to the target; loops are self-connections.";
    details.append(...[edgeNote, `${colorNote} ${scaleNote}`].map(text => { const p = document.createElement("p"); p.textContent = text; return p; }));
    UI.bindInfo(about, () => [...details.children].map(p => p.textContent).join("\n\n"));
    title.append(about);
    const actions = document.createElement("span"); actions.className = "nodes-controls";
    const mode = document.createElement("select"); mode.id = "graph-mode"; mode.setAttribute("aria-label", "Nodes activity");
    mode.append(...optionElements({ structure: recording.projected ? "Structure" : "Recording", baseline: "Baseline", stimulated: "Stimulus", delta: "Difference" }, viewState.graphMode));
    mode.value = viewState.graphMode;
    mode.disabled = isProfile();
    mode.addEventListener("change", () => { if (mode.value === "structure") viewState.graphPlaying = false; updateView("graphMode", mode.value, "graph-mode"); });
    const edgesButton=document.createElement("button");edgesButton.type="button";edgesButton.id="nodes-edges";edgesButton.className="icon-button edge-toggle";
    const edgeModes=["overview","selected","none"],edgeMode=effectiveEdgeMode;
    edgesButton.dataset.mode=edgeMode;
    edgesButton.title=edgesButton.ariaLabel=`Edges: ${edgeMode[0].toUpperCase()+edgeMode.slice(1)}. Click to cycle.`;
    edgesButton.append(UI.icon({overview:"edgesOverview",selected:"edgesSelected",none:"edgesNone"}[edgeMode]));
    edgesButton.onclick=()=>{viewState[nodesExpanded?"edgeMode":"halfEdgeMode"]=edgeModes[(edgeModes.indexOf(edgeMode)+1)%3];if(nodesExpanded)viewState.focusEdges=viewState.edgeMode==="selected";renderView();$("nodes-edges")?.focus({preventScroll:true});};
    const expand = document.createElement("button"); expand.type = "button"; expand.id = "nodes-expand";
    UI.iconize(expand, nodesExpanded ? "collapse" : "expand", nodesExpanded ? "Exit Nodes full screen" : "Expand Nodes");
    expand.setAttribute("aria-expanded", String(nodesExpanded)); expand.addEventListener("click", () => setNodesExpanded(!nodesExpanded));
    const activityFormat = V.numericFormat(center - (scale || 0), center + (scale || 0));
    let activityRows = [], timeline, timeReadout;
    if (nodesExpanded) {
      const sidebar = document.createElement("aside"); sidebar.className = "nodes-data nodes-activity-data";
      const search = document.createElement("div"); search.className = "nodes-search";
      const searchButton = document.createElement("button"); searchButton.type = "button"; searchButton.id = "nodes-search-toggle";
      UI.iconize(searchButton, "search", "Find neuron"); searchButton.setAttribute("aria-expanded", "false"); searchButton.setAttribute("aria-controls", "nodes-search-popup");
      const popup = document.createElement("form"); popup.id = "nodes-search-popup"; popup.hidden = true; popup.noValidate = true;
      popup.setAttribute("role", "dialog"); popup.setAttribute("aria-label", "Find neuron");
      const label = document.createElement("label");
      const input = document.createElement("input"); input.id = "nodes-search-number"; input.type = "text"; input.inputMode = "numeric"; input.autocomplete = "off";
      input.placeholder = `1–${config.n}`; input.setAttribute("aria-label", "Neuron number"); input.setAttribute("aria-describedby", "nodes-search-status"); label.append(input);
      const status = document.createElement("small"); status.id = "nodes-search-status"; status.setAttribute("role", "status");
      popup.append(label, status); search.append(popup, searchButton); graph.append(search);
      const closeSearch = () => { popup.hidden = true; searchButton.setAttribute("aria-expanded", "false"); };
      searchButton.addEventListener("click", () => {
        if (!popup.hidden) { closeSearch(); return; }
        popup.hidden = false; searchButton.setAttribute("aria-expanded", "true"); status.textContent = ""; input.removeAttribute("aria-invalid");
        input.value = ""; input.focus();
      });
      search.addEventListener("focusout", event => { if (!search.contains(event.relatedTarget)) closeSearch(); });
      popup.addEventListener("keydown", event => {
        if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); closeSearch(); searchButton.focus(); }
      });
      popup.addEventListener("submit", event => {
        event.preventDefault(); const text = input.value.trim(), value = Number(text);
        if (!/^\d+$/.test(text) || !Number.isSafeInteger(value) || value < 1 || value > config.n) {
          status.textContent = `Enter a neuron number from 1 to ${config.n}.`; input.setAttribute("aria-invalid", "true"); input.focus(); return;
        }
        closeSearch(); selectNode(value - 1, "graph", true);
      });
      sidebar.setAttribute("aria-label", recording.projected ? "Full-network neuron activity" : "Recorded neuron activity");
      const scrolling = document.createElement("div"); scrolling.className = "nodes-activity-scroll";
      const table = document.createElement("table"); table.id = "nodes-activity-table";
      table.innerHTML = `<thead><tr><th>Neuron</th><th>${shade ? activityLabel : "Role"}</th></tr></thead><tbody></tbody>`;
      const targets = new Set(isProfile() && viewState.probeSource != null ? [viewState.probeSource] : result.input.flatMap(event => event.cells));
      activityRows = (recording.projected ? result.network.order : observed).map(cell => {
        const row = table.tBodies[0].insertRow(); row.dataset.neuron = cell + 1;
        row.classList.toggle("selected", cell === viewState.selected);
        const name = row.insertCell(), value = row.insertCell(), button = document.createElement("button");
        button.type = "button"; button.className = "node-id";
        const dot = document.createElement("span"); dot.className = "activity-dot"; dot.setAttribute("aria-hidden", "true");
        if (targets.has(cell)) dot.classList.add("stimulated");
        dot.style.backgroundColor = "#dcebe2";
        button.append(dot, String(cell + 1)); name.append(button);
        button.setAttribute("aria-label", `Select neuron ${cell + 1}`);
        button.addEventListener("click", () => {
          const top = scrolling.scrollTop; selectNode(cell);
          const next = document.querySelector(".nodes-activity-scroll"); if (next) next.scrollTop = top;
        });
        value.textContent = targets.has(cell) ? "Stimulated" : recording.projected ? "Mixed" : "Recorded";
        return { cell, value, dot };
      });
      scrolling.append(table); sidebar.append(scrolling);
      const legend = V.colorLegend(center, scale || 1, config.model === "lif" ? "mV" : "Activity");
      if (!shade) { legend.style.visibility = "hidden"; legend.setAttribute("aria-hidden", "true"); }
      sidebar.append(legend);
      graph.append(sidebar);
      graph.querySelector("canvas").setAttribute("aria-describedby", table.id);
      {
        const bar = document.createElement("div"); bar.className = "nodes-timeline";
        timeline = document.createElement("input"); timeline.type = "range"; timeline.id = "nodes-time";
        timeline.min = 0; timeline.max = baseline.points - 1; timeline.step = 1;
        timeline.setAttribute("aria-label", "Playback time");
        timeReadout = document.createElement("output"); timeReadout.id = "nodes-time-value"; timeReadout.htmlFor = timeline.id;
        bar.append(timeline); actions.append(bar);
        if (!shade) { bar.style.visibility = "hidden"; timeline.disabled = true; }
      }
    }
    {
      const play = document.createElement("button"); play.type = "button"; play.id = "nodes-play";
      const transport = document.createElement("span"); transport.className = "nodes-transport";
      if (!timeReadout) { timeReadout = document.createElement("output"); timeReadout.id = "nodes-time-value"; }
      const gif = NeuroGIF.control({
        filename: () => NeuroExport.name("nodes-activity.gif", config, { layout: nodesExpanded ? ({timing:"timeflow",profiles:"multistimulus"}[viewState.layoutMode] || viewState.layoutMode || "preset") : "preset", condition: viewState.graphMode, nodeSize: viewState.nodeSize, territory: viewState.territory, colorBlockSize: viewState.colorBlockSize, speed: viewState.playbackSpeed || 1, interval: Number(gifInterval.value), settings: Object.fromEntries(["selected","edgeMode","responseSizing","layoutMetric","covarianceMetric","profileMetric","layoutCondition","graphViewport","manualPositions","forcePositions","probeSource","probeTemplate"].map(k=>[k,k==="edgeMode"?effectiveEdgeMode:viewState[k]])) }, result.exportPreset), signal: lifetime.signal, plan: () => NeuroGIF.framePlan(config.total, Number(gifInterval.value), config.sample, viewState.playbackSpeed || 1),
        beforeStart: () => playback.pause(),
        renderFrame: fraction => {
          const previous = viewState.graphPoint;
          const point = Math.round(fraction * (baseline.points - 1));
          try {
            viewState.graphPoint = point;
            return NeuroGIF.compose([{ canvas: graph.capture(640, 420), title: `Nodes · ${levels[viewState.graphMode] || viewState.graphMode}`, center, scale, unit: config.model === "lif" ? "mV" : "" }], point * config.sample);
          } finally { viewState.graphPoint = previous; }
        },
        onError: error => UI.showInfo("GIF export", error.message)
      });
      gif.id = "nodes-gif";
      const speed = UI.speedControl(viewState.playbackSpeed || 1, value => {
        viewState.playbackSpeed = value;
        playback.changeSpeed();
      });
      transport.append(play, timeReadout, speed, gif);
      if (!shade) { transport.style.visibility = "hidden"; play.disabled = true; }
      const probe = nodesExpanded ? null : V.fieldsReadout(["Neuron", activityLabel]);
      if (probe) V.linkProbe(graph, probe);
      if (probe && !shade) { probe.style.visibility = "hidden"; probe.setAttribute("aria-hidden", "true"); }
      const setPoint = index => {
        viewState.graphPoint = index;
        const ms = `${V.number(index * config.sample, 8)} ms`;
        timeReadout.textContent = ms;
        probe?.update([String(viewState.selected + 1), activityFormat(nodePoint(viewState.graphMode, index, viewState.selected))]);
        if (timeline) { timeline.value = index; timeline.setAttribute("aria-valuetext", ms); }
        for (const { cell, value, dot } of shade ? activityRows : []) {
          const activity = nodePoint(viewState.graphMode, index, cell);
          value.classList.add("numeric-value"); value.textContent = activityFormat(activity); dot.style.backgroundColor = V.activityColor(activity - center, scale);
        }
        graph.refresh();
      };
      const label = () => { UI.iconize(play, viewState.graphPlaying ? "pause" : "play", viewState.graphPlaying ? "Pause activity" : "Play activity"); play.setAttribute("aria-pressed", String(viewState.graphPlaying)); };
      const playback = UI.playback({
        time: () => viewState.graphPoint * config.sample, duration: () => config.total,
        sample: () => config.sample, speed: () => viewState.playbackSpeed || 1,
        playing: () => viewState.graphPlaying, active: () => graph.isConnected,
        setTime: time => setPoint(Math.min(baseline.points - 1, Math.round(time / config.sample))),
        setPlaying: value => { viewState.graphPlaying = value; label(); }
      });
      lifetime.signal.addEventListener("abort", playback.stop, { once: true });
      play.addEventListener("click", playback.toggle);
      play.dataset.activityTransport = "true";
      play.addEventListener("step-frame", event => { if (shade) playback.step(event.detail); });
      play.addEventListener("reset-frame", () => { if (shade) playback.seek(0); });
      timeline?.addEventListener("input", () => playback.seek(Number(timeline.value) * config.sample));
      label(); setPoint(viewState.graphPoint); if (shade && viewState.graphPlaying) playback.start();
      actions.prepend(transport);
    }
    let spatialTools;
    if (nodesExpanded) {
      spatialTools = document.createElement("span"); spatialTools.className = "nodes-spatial-tools";
      const sizeLabel = document.createElement("label"); sizeLabel.textContent = "Node";
      const size = document.createElement("input"); size.id = "nodes-size"; size.type = "range"; size.min = .5; size.max = 12; size.step = .1; size.value = viewState.nodeSize || 1;
      size.setAttribute("aria-label", "Node size");
      size.addEventListener("input", () => { viewState.nodeSize = Number(size.value); graph.setNodeSize(viewState.nodeSize); }); sizeLabel.append(size);
      const blockLabel = document.createElement("label"); blockLabel.textContent = "Color Block"; blockLabel.className = "color-block-size";
      const blockSize = document.createElement("input"); blockSize.id = "nodes-color-size"; blockSize.type = "hidden";
      blockSize.min = .2; blockSize.max = 3; blockSize.step = .05; blockSize.value = viewState.colorBlockSize || 1;
      blockSize.setAttribute("aria-label", "Color block size"); blockSize.title = "Color block size";
      blockSize.disabled = !shade || !viewState.territory;
      blockSize.addEventListener("input", () => { viewState.colorBlockSize = Number(blockSize.value); graph.setColorBlockSize(viewState.colorBlockSize); });
      const blockButtons=document.createElement("span");blockButtons.className="size-stepper";
      const syncBlock=()=>{for(const b of blockButtons.children)b.disabled=blockSize.disabled||(b.dataset.action==="reset"&&Math.abs(Number(blockSize.value)-1)<1e-6);};
      for(const [action,label] of [["minus","Decrease color block"],["reset","Automatic size"],["plus","Increase color block"]]){
        const b=document.createElement("button");b.type="button";b.dataset.action=action;b.id=`color-block-${action}`;b.title=label;b.setAttribute("aria-label",label);
        if(action==="reset")b.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="5" fill="none" stroke="currentColor" stroke-width="1.7"/></svg>';
        else b.textContent=action==="plus"?"+":"−";
        b.addEventListener("click",()=>{blockSize.value=action==="reset"?1:Math.max(.2,Math.min(3,Math.round(Number(blockSize.value)*(action==="plus"?1.1:1/1.1)*100)/100));blockSize.dispatchEvent(new Event("input"));syncBlock();});blockButtons.append(b);
      }
      blockLabel.append(blockSize,blockButtons);syncBlock();
      const sizing = document.createElement("button"); sizing.type="button";sizing.id="nodes-sizing";sizing.className="icon-button display-mode";
      viewState.responseSizing ||= "response";
      const paintSizing=()=>{
        const response=viewState.responseSizing==="response";sizing.dataset.mode=viewState.responseSizing;
        sizing.title=sizing.ariaLabel=response?"Node size: Response RMS. Switch to Uniform.":"Node size: Uniform. Switch to Response RMS.";
        sizing.replaceChildren(UI.icon(response?"responseRMS":"uniformNodes"));
      };
      const applySizing = () => {
        viewState.responseStrength = NeuroResponse.strength(isProfile() && viewState.probeRun ? { ...result, stimulated: viewState.probeRun } : result);
        if (isProfile() && viewState.responseAnalysis) { const maximum = viewState.responseAnalysis.maxRMS || 1; viewState.responseStrength.radii = Array.from(viewState.responseStrength.rms, v => Math.sqrt(.16 + .84 * v / maximum)); }
        graph.setFieldRMS(viewState.responseStrength.rms);
        graph.setResponseRadii(viewState.responseSizing === "response" ? viewState.responseStrength.radii : null);

      };
      sizing.addEventListener("click", () => { viewState.responseSizing = viewState.responseSizing==="response"?"uniform":"response";paintSizing();applySizing(); });
      paintSizing();applySizing();sizeLabel.insertBefore(sizing,size);
      const autoSize = () => {
        resetGraphSizes(); size.value = 1; blockSize.value = 1;
        graph.setNodeSize(1); graph.setColorBlockSize(1); syncBlock();
      };
      const territory = document.createElement("button"); territory.type = "button"; territory.id = "nodes-territory"; territory.className = "tool";
      territory.className="icon-button display-mode";territory.disabled=!shade;
      const paintTerritory=()=>{
        territory.dataset.mode=viewState.territory?"blocks":"points";
        territory.title=territory.ariaLabel=viewState.territory?"Color Block: shown. Switch to points.":"Color Block: hidden. Switch to blocks.";
        const symbol=UI.icon("territory");
        if(!viewState.territory)symbol.querySelectorAll("path").forEach(path=>path.remove());
        territory.replaceChildren(symbol);
      };
      paintTerritory();blockLabel.insertBefore(territory,blockSize);
      territory.addEventListener("click",()=>{viewState.territory=!viewState.territory;paintTerritory();graph.setTerritory(viewState.territory);blockSize.disabled=!shade||!viewState.territory;syncBlock();});
      const fit = document.createElement("button"); fit.type = "button"; fit.id = "nodes-fit";
      UI.iconize(fit, "resetView", "Reset view: fit and center current layout");
      const cameraTools = document.createElement("div"); cameraTools.className = "nodes-camera-tools"; cameraTools.append(fit); graph.append(cameraTools);
      const updateCamera = () => { const v = viewState.graphViewport, home = graph.cameraHome(); fit.hidden = !v || (Math.abs(v.k - home.k) < 1e-6 && Math.abs(v.x - home.x) < 1e-6 && Math.abs(v.y - home.y) < 1e-6); };
      graph.onViewChange = updateCamera; updateCamera();
      fit.addEventListener("click", () => { graph.querySelector("canvas").focus({ preventScroll: true }); graph.resetCamera(); });
      const restore = document.createElement("button"); restore.type = "button"; restore.id = "nodes-restore-layout";
      UI.iconize(restore, "restoreLayout", "Restore preset layout");
      viewState.layoutMode ||= "preset";
      if (viewState.graphMode !== "structure") viewState.layoutCondition = viewState.graphMode;
      viewState.layoutCondition ||= result.input.length ? "stimulated" : "baseline";
      const updateRestore = () => {
        const enabled = viewState.layoutMode === "preset" && Boolean(viewState.manualPositions);
        restore.style.visibility = enabled ? "visible" : "hidden"; restore.disabled = !enabled;
      };
      const clusterDefaults=M.preset("clusters");
      const profileKeys=["model","topology","n","gain","groups","density","between","jitter","selfConnections","networkSeed","tau","bias","initial","initialMean","initialCenter","initialDistribution","initialSeed","noise","noiseTau","shared","noiseSeed","pairing","waveform","amplitude","onset","width","targets","cycleRepeat","repeatDuration","repeatPeriod","warmup","total","dt","sample"];
      const groupOnlyProfile=profileKeys.every(key=>config[key]===clusterDefaults[key]);
      const eiUnavailable=config.topology==="ei";
      const disabledLayouts=eiUnavailable?{
        timing:"TimeFlow and Multi-stimulus are unavailable for E/I networks: voltage-difference relationships are sensitive to spike resets, initial states and noise; their layout interpretations have not been validated.",
        profiles:"TimeFlow and Multi-stimulus are unavailable for E/I networks: voltage-difference relationships are sensitive to spike resets, initial states and noise; their layout interpretations have not been validated."
      }:groupOnlyProfile?{profiles:"Multi-stimulus unavailable: this Clustered experiment needs group stimulation to reveal its sustained response."}:{};
      if(disabledLayouts[viewState.layoutMode]){viewState.layoutMode=eiUnavailable?"connectivity":"preset";viewState.responseAnalysis=null;viewState.probeRun=null;viewState.forcePositions=null;viewState.forceSettled=false;}
      let task, relaxation, transition = 0;
      const layout = UI.layoutControl(viewState.layoutMode, mode => {
        const initial = graph.normalizedPositions();stop();
        viewState.layoutEdges ||= {};
        viewState.layoutEdges[viewState.layoutMode]=viewState.edgeMode||"overview";
        viewState.edgeMode=viewState.layoutEdges[mode]||(mode==="timing"?"none":mode==="profiles"?"none":"overview");
        viewState.focusEdges=viewState.edgeMode==="selected";
        viewState.layoutMode=mode;autoSize();
        viewState.layoutMetric=mode==="timing"?(viewState.flowMetric||"timing"):mode==="profiles"?(viewState.profileMetric||"influence"):(viewState.covarianceMetric||"correlation");
        viewState.forceSettled=false;viewState.responseAnalysis=null;
        if(mode==="preset"){updateRestore();updateMetric();return restorePreset(initial);}
        viewState.forcePositions=initial;
        if(["timing","profiles"].includes(mode)){viewState.graphMode="delta";viewState.layoutCondition="delta";}
        renderView();
      }, disabledLayouts);
      const metricControl=document.createElement("span");metricControl.className="layout-metric";metricControl.id="layout-metric";
      viewState.layoutMetric ||= "correlation";
      const extraMetric=document.createElement("select");extraMetric.id="response-layout";extraMetric.setAttribute("aria-label","Layout method");
      const metricOptions=viewState.layoutMode==="timing"?{timing:"Local forces"}:viewState.layoutMode==="profiles"?{influence:"Influence",responses:"Response"}:{correlation:"Correlation",erm:"ERM",wgcna:"WGCNA"};
      extraMetric.append(...optionElements(metricOptions,viewState.layoutMetric));
      const analysisNote = document.createElement("span"); analysisNote.className = "response-analysis-note";
      analysisNote.id = "response-analysis-note"; analysisNote.setAttribute("role", "status");
      const cancelAnalysis = document.createElement("button"); cancelAnalysis.type = "button"; cancelAnalysis.textContent = "Stop"; cancelAnalysis.className = "analysis-stop"; cancelAnalysis.hidden = true;
      actions.append(analysisNote, cancelAnalysis);
      if (isProfile()) {
        const templates=NeuroResponse.probeTemplates(result);
        if(!templates.includes(viewState.probeTemplate))viewState.probeTemplate=templates[0];
        const templateSelect=document.createElement("select");templateSelect.id="probe-template";templateSelect.setAttribute("aria-label","Probe waveform");
        templateSelect.title="Use the input waveform originally delivered to this node for every single-site probe. Other nodes' inputs are not added.";
        templateSelect.append(...templates.map(i=>new Option(`Input: N${i+1}`,String(i))));templateSelect.value=String(viewState.probeTemplate);
        templateSelect.onchange=()=>{probeController?.abort();viewState.probeTemplate=Number(templateSelect.value);viewState.responseAnalysis=null;viewState.forceSettled=false;viewState.probeRun=null;viewState.probeSource=null;viewState.probeHistory=[];viewState.probeCursor=-1;viewState.responseStrength=null;renderView();};actions.append(templateSelect);
        const trialTools=document.createElement("div");trialTools.className="probe-controls";
        const trialMode=document.createElement("select");trialMode.id="probe-mode";trialMode.setAttribute("aria-label","Experiment comparison");
        viewState.probeMode ||= "play";
        trialMode.append(...optionElements({play:"Replay",frame:"Same time"},viewState.probeMode));
        trialMode.addEventListener("change",()=>{viewState.probeMode=trialMode.value;});
        for(const [id,label,delta] of [["probe-back","Previous experiment [",-1],["probe-forward","Next experiment ]",1]]){
          const b=document.createElement("button");b.type="button";b.id=id;b.textContent=delta<0?"←":"→";b.title=label;b.setAttribute("aria-label",label);
          b.disabled=!viewState.probeHistory||viewState.probeCursor+delta<0||viewState.probeCursor+delta>=viewState.probeHistory.length;
          b.addEventListener("click",()=>switchProbe(viewState.probeHistory[viewState.probeCursor+delta],viewState.probeCursor+delta));trialTools.append(b);
        }
        const source=document.createElement("span");source.id="probe-source";source.textContent=viewState.probeSource==null?"":`Stimulus: N${viewState.probeSource+1}`;
        trialTools.title="Click a node to stimulate it. Same time compares frames; Replay starts at stimulus onset.";
        const compareTitle=document.createElement("span");compareTitle.className="compare-mode-title";compareTitle.textContent="Compare mode";
        trialTools.prepend(compareTitle,trialMode);trialTools.append(source);actions.append(trialTools);
      }
      const showAnalysis = data => {
        analysisNote.textContent="";graph.setTimingAxis?.(null);
        actions.querySelector(".response-relations")?.remove();
        const panel=document.createElement("section");panel.className="response-relations";
        const summary=document.createElement("h4"),scroll=document.createElement("div");scroll.className="response-relations-scroll";panel.append(summary,scroll);
        const i=viewState.selected,table=document.createElement("table");table.className="response-metrics";
        let rows=[];
        if(data.pairs){
          // Order by observed response onset, not neuron ID or a presumed causal hierarchy.
          if(!data.arrivals){
            const traces=NeuroResponse.traces(result);data.arrivals=Array(traces.n).fill(Infinity);
            for(let id=0;id<traces.n;id++){
              let peak=0;for(let t=traces.first;t<traces.points;t++)peak=Math.max(peak,Math.abs(traces.data[t*traces.n+id]));
              if(!peak)continue;
              for(let t=traces.first;t<traces.points-1;t++)if(Math.abs(traces.data[t*traces.n+id])>=peak*.1&&Math.abs(traces.data[(t+1)*traces.n+id])>=peak*.1){data.arrivals[id]=t*traces.sample;break;}
            }
          }
          rows=data.edges.map(e=>({...e,first:e.lag<0?e.j:e.i,j:e.lag<0?e.i:e.j,lag:Math.abs(e.lag)}));
          rows.sort((a,b)=>data.arrivals[a.first]-data.arrivals[b.first]||a.first-b.first||a.lag-b.lag||Math.abs(b.r)-Math.abs(a.r)||a.j-b.j);
        }
        else if(data.vectors){const a=data.vectors[i],norm=v=>Math.sqrt(v.reduce((s,x)=>s+x*x,0)),an=norm(a);rows=data.vectors.map((b,j)=>({j,r:an*norm(b)?a.reduce((s,x,k)=>s+x*b[k],0)/(an*norm(b)):null})).filter(e=>e.j!==i&&e.r!=null).sort((a,b)=>b.r-a.r).slice(0,3);}
        summary.textContent=data.pairs?`Lag relationships (${rows.length})`:`N${i+1} · Profile neighbours`;
        summary.title=data.pairs?"Exactly the retained relationships used by the force layout, grouped by observed source onset. Periodic ambiguity, inconsistent segments and redundant two-hop relationships are filtered. Arrows indicate lag, not proven direct connectivity; ↔ means zero lag.":"Click a pair to inspect its response signatures.";
        table.innerHTML = `<thead><tr><th>${data.pairs?"Pair":"Neuron"}</th><th>${data.pairs?"r":"Cosine"}</th>${data.pairs?"<th>Lag (ms)</th>":""}</tr></thead>`;
        const body=table.createTBody();
        for(const row of rows){const tr=body.insertRow(),button=document.createElement("button");button.type="button";button.className="node-id";button.textContent=data.pairs?`N${row.first+1} ${row.lag===0?"↔":"→"} N${row.j+1}`:`N${row.j+1}`;button.title=data.pairs?`${row.commonDrive?"Same external input; ":""}${row.forceRole} · ${row.segments?.length||0} informative segments. Inspect response curves`:"Inspect response curves";button.onclick=()=>showResponsePair(data,row.first??i,row.j);tr.dataset.sourceNeuron=String((row.first??i)+1);tr.insertCell().append(button);tr.insertCell().textContent=row.r.toFixed(2);if(data.pairs)tr.insertCell().textContent=row.lag.toFixed(1);}
        if(!rows.length){const cell=body.insertRow().insertCell();cell.colSpan=3;cell.textContent="No measurable relationship.";}
        scroll.append(table);actions.append(panel);
        if(data.pairs) requestAnimationFrame(()=>{
          if(!scroll.isConnected)return;
          const target=body.querySelector(`[data-source-neuron="${i+1}"]`);
          if(target) scroll.scrollTop=target.getBoundingClientRect().top-scroll.getBoundingClientRect().top+scroll.scrollTop-table.tHead.getBoundingClientRect().height;
        });
      };
      if (["timing","profiles"].includes(viewState.layoutMode) && viewState.responseAnalysis) showAnalysis(viewState.responseAnalysis);
      const updateMetric = () => {
        graph.nodeDraggingEnabled = !(["timing","profiles"].includes(viewState.layoutMode));
        extraMetric.value = viewState.layoutMetric;
        metricControl.style.visibility=["covariance","profiles","timing"].includes(viewState.layoutMode)?"visible":"hidden";
        extraMetric.disabled=!["covariance","profiles","timing"].includes(viewState.layoutMode);
      };
      extraMetric.addEventListener("change",()=>{
        stop();viewState.layoutMetric=extraMetric.value;
        viewState[viewState.layoutMode==="timing"?"flowMetric":viewState.layoutMode==="profiles"?"profileMetric":"covarianceMetric"]=extraMetric.value;
        viewState.forcePositions=graph.normalizedPositions();viewState.forceSettled=false;viewState.responseAnalysis=null;autoSize();renderView();
      });
      metricControl.append(extraMetric);
      updateMetric();
      const stop = () => { relaxation?.abort(); task = null; cancelAnimationFrame(transition); cancelAnalysis.hidden = true; layout.removeAttribute("aria-busy"); };
      cancelAnalysis.addEventListener("click", () => {
        if (cancelAnalysis.dataset.retry === "true") { start(); return; }
        stop(); graph.dataset.layoutState = "cancelled"; analysisNote.textContent = "Analysis cancelled.";
        cancelAnalysis.textContent = "Retry"; cancelAnalysis.dataset.retry = "true"; cancelAnalysis.hidden = false;
      });
      lifetime.signal.addEventListener("abort", stop, { once: true });
      const restorePreset = initial => {
        const target = graph.presetPositions(), started = performance.now();
        const duration = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 260;
        const tick = now => {
          if (lifetime.signal.aborted) return;
          const fraction = duration ? Math.min(1, (now - started) / duration) : 1;
          const eased = 1 - (1 - fraction) ** 3;
          const points = initial.map(([x, y], i) => [x + eased * (target[i][0] - x), y + eased * (target[i][1] - y)]);
          viewState.manualPositions = points; graph.setPositions(points); graph.fitCamera(fraction === 1 ? 1 : .2, true);
          if (fraction < 1) transition = requestAnimationFrame(tick);
          else { viewState.forcePositions = null; viewState.manualPositions = null; graph.setPositions(null); updateRestore(); renderView(); }
        };
        transition = requestAnimationFrame(tick);
      };
      restore.addEventListener("click", () => { stop(); restorePreset(graph.normalizedPositions()); graph.querySelector("canvas").focus({ preventScroll: true }); });
      const start = (initial = graph.normalizedPositions(), loosen = false, resume = false) => {
        stop(); cancelAnalysis.textContent = "Stop"; cancelAnalysis.className = "analysis-stop"; delete cancelAnalysis.dataset.retry; relaxation = new AbortController();
        const currentState = viewState, signal = relaxation.signal, mode = currentState.layoutMode;
        const condition = currentState.layoutCondition;
        delete graph.dataset.ermFit; delete graph.dataset.ermStress; delete graph.dataset.ermInitialStress; metricControl.removeAttribute("title");
        currentState.forceSettled = false; layout.setAttribute("aria-busy", "true"); graph.dataset.layoutState = "relaxing";
        graph.setTimingAxis?.(null); analysisNote.textContent = "";
        if (["timing","profiles"].includes(mode)) {
          const kind = currentState.layoutMetric;
          analysisNote.textContent = kind === "timing" ? "Measuring signed time lags…" : `Probing each of ${config.n} neurons…`;
          cancelAnalysis.hidden = false;
          const analysis=NeuroResponse.run(result, kind, signal, p => { analysisNote.textContent = `Probing neurons: ${p.completed} / ${p.total}`; },currentState.probeTemplate);
          analysis.then(data => {
            if (signal.aborted) return;
            currentState.responseAnalysis = data;
            graph.setExcludedNodes(mode === "timing" ? data.excluded : [], mode === "timing" ? data.isolated : []);
            const target = Array.from({ length: config.n }, (_, i) => [data.xy[2 * i], data.xy[2 * i + 1]]), began = performance.now();
            const duration = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 850;
            const tick = now => {
              if (signal.aborted) return;
              const fraction = duration ? Math.min(1, (now - began) / duration) : 1, blend = 1 - (1 - fraction) ** 3;
              currentState.forcePositions = initial.map(([x, y], i) => [x + blend * (target[i][0] - x), y + blend * (target[i][1] - y)]);
              graph.setPositions(currentState.forcePositions); graph.fitCamera(fraction === 1 ? 1 : .1);
              if (fraction < 1) transition = requestAnimationFrame(tick);
              else {
                showAnalysis(data); currentState.forceSettled = true; currentState.forceCondition = condition;
                graph.dataset.layoutState = "settled"; if(data.solver)graph.dataset.flowSolver=JSON.stringify(data.solver); layout.removeAttribute("aria-busy"); cancelAnalysis.hidden = true;
                if (isProfile()) renderView();
              }
            };
            transition = requestAnimationFrame(tick);
          }).catch(error => {
            if (signal.aborted) return;
            graph.dataset.layoutState = "error"; layout.removeAttribute("aria-busy"); cancelAnalysis.hidden = true;
            analysisNote.textContent = error.message;
          });
          return;
        }
        currentState.responseAnalysis = null;
        task = NeuroLayout.relax(result.network, initial, signal, (positions, status) => {
          if (signal.aborted) return;
          currentState.forcePositions = positions; graph.setPositions(positions); graph.fitCamera(.08);
          graph.dataset.layoutIteration = status.iteration;
        }, initial, {
          mode, result, condition, metric: currentState.layoutMetric, loosen, resume, aspect: graph.layoutAspect(),
          onComplete: status => {
            graph.dataset.layoutState = status.converged ? "settled" : "iteration-limit";
            graph.dataset.constantNeurons = status.constant.length;
            if (status.parameters) {
              graph.dataset.ermFit = JSON.stringify(status.parameters);
              graph.dataset.ermStress = status.stress;
              graph.dataset.ermInitialStress = status.initialStress;
              metricControl.title = `ERM fit: μ=${status.parameters.mu.toFixed(3)}, L=${status.parameters.L.toFixed(3)}, R²=${status.parameters.r2.toFixed(3)}; Sammon error=${status.stress.toFixed(5)}`;
              if (status.parameters.boundary || status.parameters.r2 < .8) metricControl.title += ". Weak kernel fit; interpret the layout cautiously.";
            }
            layout.title = `${mode === "covariance" ? (currentState.layoutMetric === "wgcna" ? "WGCNA signed distance, β = 2." : currentState.layoutMetric === "erm" ? "Fitted ERM distances, classical MDS and SMACOF." : "Correlation distances across all neurons and the complete saved recording.") : "Symmetric springs from absolute connection weights."} ${status.converged ? "Relaxation converged." : "Relaxation reached its iteration limit."}` +
              (status.constant.length ? ` ${status.constant.length} constant trajectories have no defined correlation and do not constrain the activity layout.` : "");
          }
        });
        task.then(positions => {
          if (signal.aborted) return;
          currentState.forcePositions = positions; graph.fitCamera(1); currentState.forceSettled = true; currentState.forceCondition = condition;
          task = null; layout.removeAttribute("aria-busy");
        }).catch(error => { if (error.name !== "AbortError") { layout.removeAttribute("aria-busy"); graph.dataset.layoutState = "error"; UI.showInfo("Node layout", error.message); } });
      };
      graph.handleDrag = (id, position, released) => {
        if (viewState.layoutMode === "preset") { cancelAnimationFrame(transition); updateRestore(); return; }
        if (["timing","profiles"].includes(viewState.layoutMode)) {
          return; // Response coordinates encode measured relationships and remain fixed.
        }
        if (released) { task?.pin(null); return; }
        if (!task) start(undefined, false, true);
        task.pin(id, position[0], position[1]);
      };
      const sizeStack=document.createElement("span");sizeStack.className="node-size-stack";sizeStack.append(sizeLabel,blockLabel);
      updateRestore(); spatialTools.append(layout, metricControl, edgesButton, sizeStack, restore);
      if (viewState.layoutMode !== "preset" && (!viewState.forceSettled ||
          (viewState.layoutMode !== "connectivity" && viewState.forceCondition !== viewState.layoutCondition))) {
        requestAnimationFrame(() => { if (!lifetime.signal.aborted) start(); });
      }

    }
    if (nodesExpanded) {
      const sidebar = graph.querySelector(".nodes-activity-data");
      actions.classList.add("nodes-sidebar-playback");
      sidebar.prepend(actions);
      const selectionControls = [...controlsRoot.querySelectorAll(":scope > label")];
      heading.replaceChildren(title, mode, ...selectionControls, spatialTools, expand);
    } else {
      const displayControls=document.createElement("span");displayControls.className="nodes-controls";
      displayControls.append(edgesButton,mode,expand);heading.replaceChildren(title,displayControls);
      actions.classList.add("nodes-inline-playback");
      const information=graph.querySelector(":scope > .readout-panel");
      if(information){information.classList.add("nodes-information-bar");information.prepend(actions);}
    }
    heading.after(details);
    return scaleNote;
  }

  function showResponsePair(data, first, second) {
    const dialog=document.createElement("dialog");dialog.className="response-pair-dialog";
    const title=document.createElement("h3");
    title.textContent=data.pairs?`Response timing · N${first+1} and N${second+1}`:viewState.layoutMetric==="influence"?`Network responses to stimulating N${first+1} or N${second+1}`:`Responses of N${first+1} and N${second+1} across stimuli`;dialog.append(title);
    const caption=document.createElement("p");dialog.append(caption);
    const plotObservers=[];
    function plot(a,b,label,profile=false){
      const figure=document.createElement("figure"),canvas=document.createElement("canvas"),heading=document.createElement("figcaption");heading.textContent=label;
      canvas.setAttribute("role","img");canvas.setAttribute("aria-label",label);
      const segmented = profile && result.config.n <= 64;
      let visibleBins = 16, fullWindow = false;
      if (segmented) {
        // One shared time window for every segment and both signatures.
        // Crop only the quiet tail; normalized features and similarities stay unchanged.
        const energy = Array.from({length:16}, (_,bin) => {
          let sum=0; for(let j=0;j<result.config.n;j++) sum+=a[j*16+bin]**2+b[j*16+bin]**2; return sum;
        });
        const total=energy.reduce((sum,v)=>sum+v,0);let cumulative=0;
        if(total>0)for(let bin=0;bin<16;bin++){cumulative+=energy[bin];if(cumulative>=total*.995){visibleBins=Math.min(16,Math.max(4,bin+2));break;}}
      }
      const windowSwitch=document.createElement("span");windowSwitch.className="response-window-switch";windowSwitch.setAttribute("role","group");windowSwitch.setAttribute("aria-label","Displayed time range");
      const paint=()=>{
      const width=canvas.getBoundingClientRect().width;if(!width)return;
      const bins=fullWindow?16:visibleBins;
      const indices=segmented?Array.from({length:result.config.n*bins},(_,i)=>Math.floor(i/bins)*16+i%bins):Array.from({length:a.length},(_,i)=>i);
      if(segmented){
        const onset=Math.min(...result.input.map(e=>e.start));
        const duration=Math.max(0,(result.baseline.points-1)*result.config.sample-onset);
        heading.firstChild.textContent=`${label} · 0–${Math.round(duration*bins/16)} ms after stimulus `;
      }
      const ratio=window.devicePixelRatio||1;canvas.width=Math.round(width*ratio);canvas.height=Math.round(width*220/720*ratio);
      const ctx=canvas.getContext("2d"),values=[...a,...b],low=Math.min(0,...values),high=Math.max(1e-12,...values),range=high-low||1;
      ctx.setTransform(canvas.width/720,0,0,canvas.height/220,0,0);
      ctx.fillStyle="#fbfcf8";ctx.fillRect(0,0,720,220);ctx.font="12px sans-serif";ctx.fillStyle="#254b42";
      ctx.fillText(high.toPrecision(3),4,18);ctx.fillText(low.toPrecision(3),4,198);
      const zero=190-(0-low)/range*170;ctx.strokeStyle="#ccd8d0";ctx.beginPath();ctx.moveTo(55,zero);ctx.lineTo(710,zero);ctx.stroke();
      if(profile&&result.config.n<=64){const n=result.config.n;ctx.font="10px sans-serif";ctx.textAlign="center";for(let j=0;j<n;j++){const x=55+j*bins/Math.max(1,indices.length-1)*650;ctx.strokeStyle="#e5ebe6";ctx.lineWidth=.45;ctx.beginPath();ctx.moveTo(x,25);ctx.lineTo(x,195);ctx.stroke();if(n<=24||j%Math.ceil(n/24)===0){ctx.fillStyle="#46645c";ctx.fillText(`N${j+1}`,x+Math.min(18,325/n),211);}}}
      ctx.textAlign="start";
      for(const [values,color,name] of [[a,"#087c69",`N${first+1}`],[b,"#b65335",`N${second+1}`]]){ctx.strokeStyle=color;ctx.lineWidth=2;ctx.beginPath();indices.forEach((index,i)=>{const v=values[index],x=55+i/Math.max(1,indices.length-1)*650,y=190-(v-low)/range*170;i&&!(segmented&&i%bins===0)?ctx.lineTo(x,y):ctx.moveTo(x,y);});ctx.stroke();ctx.fillStyle=color;ctx.fillText(name,color==="#087c69"?570:630,18);}
      };
      if(segmented&&visibleBins<16){
        for(const [mode,text] of [[false,"Response"],[true,"Full"]]){
          const button=document.createElement("button");button.type="button";button.textContent=text;
          button.setAttribute("aria-pressed",String(fullWindow===mode));
          button.onclick=()=>{fullWindow=mode;for(const sibling of windowSwitch.children)sibling.setAttribute("aria-pressed",String(sibling===button));paint();};windowSwitch.append(button);
        }
        heading.append(windowSwitch);
      }
      figure.append(heading,canvas);dialog.append(figure);const observer=new ResizeObserver(paint);observer.observe(canvas);plotObservers.push(observer);
    }
    if(data.pairs){
      const pair=data.pairs.find(e=>(e.i===first&&e.j===second)||(e.j===first&&e.i===second));
      const lag=pair.i===first?pair.lag:-pair.lag,trace=NeuroResponse.traces(result),a=[],b=[];
      // Match the analysis time bins so the displayed overlap reproduces its correlation.
      const stride=Math.max(1,Math.ceil((trace.points-trace.first)/160));
      for(let p=trace.first;p<trace.points;p+=stride){let av=0,bv=0,count=0;for(let q=p;q<Math.min(trace.points,p+stride);q++){av+=trace.data[q*trace.n+first];bv+=trace.data[q*trace.n+second];count++;}a.push(av/count);b.push(bv/count);}
      plot(a,b,`Difference · ${trace.onset.toFixed(0)}–${((trace.points-1)*trace.sample).toFixed(0)} ms`);
      const k=Math.round(lag/(stride*trace.sample)),lo=Math.max(0,-k),hi=Math.min(a.length,a.length-k);
      const normalize=v=>{const mean=v.reduce((s,x)=>s+x,0)/v.length,sd=Math.sqrt(v.reduce((s,x)=>s+(x-mean)**2,0)/v.length)||1;return v.map(x=>(x-mean)/sd);};
      plot(normalize(a.slice(lo,hi)),normalize(b.slice(lo+k,hi+k)),`Overlap, standardized · N${second+1} shifted ${lag>=0?"earlier":"later"} by ${Math.abs(lag).toFixed(1)} ms`);
      caption.textContent=`r = ${pair.r.toFixed(3)} · retained energy ≥ ${(pair.retained*100).toFixed(1)}%. Signs are preserved; the shifted plot shows only the overlap.`;
    }else{
      const normalize=v=>{const norm=Math.sqrt(v.reduce((s,x)=>s+x*x,0))||1;return Array.from(v,x=>x/norm);};
      plot(normalize(data.vectors[first]),normalize(data.vectors[second]),result.config.n>64?"Projected response features":viewState.layoutMetric==="influence"?"By responding neuron":"By stimulus site",true);
      caption.remove();
    }
    const close=document.createElement("button");close.type="button";close.className="dialog-close";close.textContent="×";close.setAttribute("aria-label","Close");close.onclick=()=>dialog.close();dialog.append(close);dialog.addEventListener("close",()=>{plotObservers.forEach(o=>o.disconnect());dialog.remove();},{once:true});document.body.append(dialog);dialog.showModal();
  }

  async function switchProbe(cell, cursor = null) {
    if (!isProfile() || !viewState.responseAnalysis) return;
    probeController?.abort(); probeController=new AbortController();
    const state=viewState, original=result, signal=probeController.signal;
    state.graphPlaying=false;
    const status=$("probe-source");if(status)status.textContent=`Computing N${cell+1}…`;
    try {
      const run=await NeuroResponse.probe(original,cell,signal,state.probeTemplate);
      if(signal.aborted||viewState!==state||result!==original||dirty)return;
      state.probeRun=run;state.probeSource=cell;
      if(cursor==null){state.probeHistory=(state.probeHistory||[]).slice(0,(state.probeCursor??-1)+1);if(state.probeHistory.at(-1)!==cell)state.probeHistory.push(cell);state.probeCursor=state.probeHistory.length-1;}else state.probeCursor=cursor;
      state.selected=cell;state.responseStrength=null;
      if(state.probeMode==="play"){state.graphPoint=Math.ceil(Math.min(...original.input.map(e=>e.start))/original.config.sample);state.graphPlaying=true;}
      renderView();
    }catch(error){if(!signal.aborted&&status)status.textContent=error.message;}
  }
  function selectNode(cell, focus, markOnly = false) {
    if(isProfile() && !markOnly){void switchProbe(cell);return;}
    viewState.selected = cell;
    if (focus !== "weight-heatmap") viewState.edge = null;
    renderView();
    if (focus) $(focus)?.focus({ preventScroll: true });
  }

  const theoryTop=document.createElement("button");theoryTop.id="theory-top";theoryTop.type="button";theoryTop.className="icon-button theory-back-top";theoryTop.hidden=true;
  NeuroUI.iconize(theoryTop,"backTop","回到顶部");document.body.append(theoryTop);
  function positionTheoryTop(){
    if(theoryTop.hidden)return;
    const theory=$("theory"),rect=theory.getBoundingClientRect();
    const internal=theory.scrollHeight>theory.clientHeight+1&&getComputedStyle(theory).overflowY!=="visible";
    const right=internal?rect.left+theory.clientLeft+theory.clientWidth:Math.min(rect.right,document.documentElement.clientWidth);
    theoryTop.style.right=`${Math.max(16,innerWidth-right+12)}px`;
    theoryTop.style.bottom=`${Math.max(16,innerHeight-Math.min(rect.bottom,innerHeight)+12)}px`;
  }
  new ResizeObserver(positionTheoryTop).observe($("theory"));
  window.addEventListener("resize",positionTheoryTop);
  theoryTop.addEventListener("click",()=>{
    const theory=$("theory"),top=theory.querySelector("#theory-contents"),behavior=matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth";
    if(theory.scrollHeight>theory.clientHeight+1&&getComputedStyle(theory).overflowY!=="visible")theory.scrollTo({top:0,behavior});
    else top.scrollIntoView({block:"start",behavior});
    top.focus({preventScroll:true});
  });
  $("theory").innerHTML = globalThis.NeuroTheory.zh;
  $("theory-language").addEventListener("click", async event => {
    const button = event.target.closest("button[data-language]");
    if (!button || button.dataset.language === theoryLanguage) return;
    const theory=$("theory"),scrolls=theory.scrollHeight>theory.clientHeight+1&&getComputedStyle(theory).overflowY!=="visible";
    const top=scrolls?theory.getBoundingClientRect().top:0;
    const anchors=[...theory.querySelectorAll("h3[id],h4[id]")];
    const anchor=anchors.filter(node=>node.getBoundingClientRect().top<=top+24).at(-1)||anchors[0];
    const id=anchor?.id,section=anchor?.closest("section")||anchor;
    const fraction=anchor?Math.max(0,(top-anchor.getBoundingClientRect().top)/Math.max(1,section.getBoundingClientRect().height)):0;
    theoryLanguage = button.dataset.language;
    theoryTop.title=theoryLanguage==="zh"?"回到顶部":"Back to top";theoryTop.setAttribute("aria-label",theoryTop.title);
    const requestedLanguage=theoryLanguage;
    $("theory").lang = theoryLanguage === "zh" ? "zh-CN" : "en";
    for (const option of $("theory-language").querySelectorAll("button")) option.setAttribute("aria-pressed", String(option === button));
    await globalThis.NeuroMath.setSource(theory, globalThis.NeuroTheory[theoryLanguage]);
    if(theoryLanguage!==requestedLanguage)return;
    const target=id&&theory.querySelector(`#${id}`);
    if(target){
      const container=target.closest("section")||target;
      const delta=target.getBoundingClientRect().top-(scrolls?theory.getBoundingClientRect().top:0)+fraction*container.getBoundingClientRect().height;
      if(scrolls)theory.scrollTop+=delta;else window.scrollBy(0,delta);
    }
  });
  const renderers = { traces: traceView, activity: activityView, population: populationView, covariance: covarianceView, connectivity: connectivityView };
  function renderView({ keepControls = false } = {}) {
    globalThis.NeuroUI.closeInfo();
    updateRangeView = null;
    $("viz-wrap").removeAttribute("aria-busy");
    if (view !== "connectivity" && nodesExpanded) { nodesExpanded = false; document.body.classList.remove("nodes-expanded"); }
    controlsRoot = keepControls ? document.createElement("div") : $("view-controls");
    try {
    viewInfoHome.prepend(matrixExport);
    syncPin();
    if (viewInfo.dataset.infoView !== view) { $("view-description").hidden = true; viewInfo.setAttribute("aria-expanded", "false"); viewInfo.dataset.infoView = view; }
    viewInfoHome.append(viewInfo);
    comparison?.dispose();
    comparison = null;
    for (const card of chartNodes.splice(0)) card.dispose();
    for (const id of ["viz-wrap", ...(keepControls ? [] : ["view-controls"]), "result-details"]) $(id).replaceChildren();
    readout("");
    for (const tab of $("views").querySelectorAll("button")) tab.setAttribute("aria-pressed", String(tab.dataset.view === view));
    const activeTab = $("views").querySelector('[aria-pressed="true"]');
    if (activeTab) {
      const frame = $("views").getBoundingClientRect(), tab = activeTab.getBoundingClientRect();
      if (tab.left < frame.left) $("views").scrollLeft += tab.left - frame.left;
      else if (tab.right > frame.right) $("views").scrollLeft += tab.right - frame.right;
    }
    $("results").dataset.view = view;
    $("save-matrix").hidden = view !== "connectivity";
    $("result-title").textContent = plots[view][0];
    note(plots[view][1]);
    $("theory").hidden = view !== "methods";
    theoryTop.hidden=view!=="methods"||nodesExpanded;
    if(!theoryTop.hidden)requestAnimationFrame(positionTheoryTop);
    $("theory-language").hidden = view !== "methods";
    if (view === "methods") { void globalThis.NeuroMath.render($("theory")); return; }
    if (view === "compare") {

      comparison = globalThis.NeuroCompare.render({
        root: $("viz-wrap"), reference, current: result ? { result, observed, recording } : null,
        controls: $("view-controls"), gifFrameInterval: () => Number(gifInterval.value),
        onInfo: note, onViewChange: syncPin,
        state: compareState, labels: fieldLabels,
        onUnpin: () => { reference = null; compareState = {}; clearCompareNotice(); renderView(); },
        onExportReference: () => {
          if (reference) download("reference-experiment.json", JSON.stringify({ version: 2, preset: reference.result.exportPreset, config: reference.result.config }, null, 2), "application/json", reference.result.config, reference.result.exportPreset);
        }
      });
      return;
    }
    if (result) { renderers[view](); mountChartPins(); }
    else note("Results will appear when the simulation finishes.");
    } finally { controlsRoot = $("view-controls"); }
  }

  $("views").addEventListener("click", event => {
    const tab = event.target.closest("button[data-view]");
    if (tab) { view = tab.dataset.view; renderView(); }
  });

  // A backdrop press closes a dialog; dragging out from its content does not.
  let backdropDialog=null;
  const outsideDialog=(event,dialog)=>{const b=dialog.getBoundingClientRect();return event.clientX<b.left||event.clientX>b.right||event.clientY<b.top||event.clientY>b.bottom;};
  document.addEventListener("pointerdown",event=>{backdropDialog=event.target.matches?.("dialog[open]")&&outsideDialog(event,event.target)?event.target:null;});
  document.addEventListener("pointerup",event=>{if(backdropDialog===event.target&&backdropDialog&&outsideDialog(event,backdropDialog))backdropDialog.close();backdropDialog=null;});
  const shortcutDialog = $("shortcuts-dialog");
  let composing = false;
  $("shortcuts").addEventListener("click", () => shortcutDialog.showModal());
  document.addEventListener("compositionstart", () => { composing = true; }, true);
  document.addEventListener("compositionend", () => { composing = false; }, true);
  addEventListener("blur", () => { composing = false; });
  // Committed plot choices return keyboard control to playback. An open select
  // still owns its arrow/Space keys; text fields keep their editing behavior.
  document.addEventListener("change", event => {
    if (event.target.matches?.("select") && event.target.closest(".nodes-card, .nodes-spatial-tools, .nodes-sidebar-playback")) event.target.blur();
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Tab") $("views").querySelectorAll(".shortcut-focus").forEach(tab => tab.classList.remove("shortcut-focus"));
    if (event.key === "Enter" && event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey && !event.isComposing && !composing && event.keyCode !== 229 && !document.querySelector("dialog[open]") && !event.target.closest?.("textarea, [contenteditable]:not([contenteditable='false'])")) {
      event.preventDefault();
      if (!event.repeat && !controller) void runExperiment(readForm());
      return;
    }
    if (event.key === "Escape" && !event.defaultPrevented && nodesExpanded && !document.querySelector("dialog[open]") && !event.isComposing && !composing) {
      event.preventDefault(); setNodesExpanded(false); return;
    }
    if (!event.defaultPrevented && !event.ctrlKey && !event.altKey && !event.metaKey && ["F2", "F8", "F9"].includes(event.key)) {
      // These explicit commands also work from a field, without reloading the page.
      event.preventDefault();
      if (event.repeat || event.isComposing || composing || event.keyCode === 229 || document.querySelector("dialog[open]")) return;
      if (event.key === "F2") { $("seed-initial").click(); return; }
      if (event.key === "F9") { $("seed-noise").click(); return; }
      const topology = $("topology").value;
      if (topology === "custom") { message("Custom connectivity is fixed. Edit the matrix to change its connections."); return; }
      if (["ring", "chain"].includes(topology) && Number($("jitter").value) === 0) {
        message("This connectivity is deterministic. Set Relative weight jitter above zero to resample weights.");
        return;
      }
      $("seed-network").click();
      return;
    }
    if (event.defaultPrevented || event.isComposing || composing || event.keyCode === 229 || event.ctrlKey || event.altKey || event.metaKey || shortcutDialog.open) return;
    if (event.key === "PageUp" && !event.shiftKey && nodesExpanded &&
        !document.querySelector("dialog[open]") && !event.target.closest?.("select, [role='combobox'], [role='listbox']")) {
      const play = document.querySelector(".nodes-card [data-activity-transport]");
      event.preventDefault();
      if (play && !play.disabled) play.dispatchEvent(new CustomEvent("reset-frame"));
      return;
    }
    // Range sliders have no text entry; keep playback shortcuts available after dragging.
    const editing = event.target.closest?.("input:not([type='range']), select, textarea, [contenteditable]:not([contenteditable='false']), [role='textbox'], dialog");
    // Space controls playback from a closed select even when its value did not
    // change. Native open menus retain their own selection/confirmation keys.
    const focusedSelect = event.target.closest?.("select");
    let selectOpen = false;
    try { selectOpen = Boolean(focusedSelect?.matches(":open")); } catch { /* Older browsers lack :open. */ }
    // P opens Nodes from any result view; closed choices and non-text controls
    // remain valid shortcut targets. Open menus and editing keep their keys.
    if (event.key.toLowerCase() === "p" && !event.shiftKey &&
        !document.querySelector("dialog[open]") && !selectOpen &&
        !event.target.closest?.("input:not([type='range']):not([type='checkbox']):not([type='radio']):not([type='button']):not([type='submit']), textarea, [contenteditable]:not([contenteditable='false']), [role='textbox'], [role='combobox'], [role='listbox']")) {
      if (result) {
        event.preventDefault();
        if (!event.repeat && !nodesExpanded) { view = "connectivity"; setNodesExpanded(true); }
      }
      return;
    }
    const selectPlayback = event.key === " " && focusedSelect && !selectOpen && !focusedSelect.closest("dialog");
    if (!event.shiftKey && [" ", "d", "f"].includes(event.key.toLowerCase()) && (!editing || selectPlayback)) {
      const play = [...document.querySelectorAll('[data-activity-transport]')].find(button => !button.disabled && button.getClientRects().length && getComputedStyle(button).visibility !== "hidden");
      if (play) {
        event.preventDefault();
        if (event.key === " ") { if (!event.repeat) play.click(); }
        else play.dispatchEvent(new CustomEvent("step-frame", { detail: event.key.toLowerCase() === "d" ? -1 : 1 }));
        return;
      }
    }
    if (!event.shiftKey && ["x", "c"].includes(event.key.toLowerCase()) && (!editing || event.target.matches?.(".playback-speed input"))) {
      const speed = [...document.querySelectorAll('.playback-speed input')].find(input => input.getClientRects().length && getComputedStyle(input).visibility !== "hidden");
      if (speed) {
        event.preventDefault();
        speed.value = NeuroUI.nextPlaybackSpeed(speed.value, event.key.toLowerCase() === "c" ? 1 : -1);
        speed.dispatchEvent(new Event("change", { bubbles: true }));
      }
      return;
    }
    if (!editing && isProfile() && ["[", "]"].includes(event.key)) {
      event.preventDefault();$(event.key==="["?"probe-back":"probe-forward")?.click();return;
    }
    if (editing) return;
    if (event.repeat) return;
    if (event.key === "?") {
      event.preventDefault();
      shortcutDialog.showModal();
    } else if (["b", "n"].includes(event.key.toLowerCase())) {
      event.preventDefault();
      const tabs = [...$("views").querySelectorAll("button[data-view]")];
      const position = tabs.findIndex(tab => tab.dataset.view === view);
      const next = tabs[(position + (event.key.toLowerCase() === "n" ? 1 : -1) + tabs.length) % tabs.length];
      view = next.dataset.view;
      renderView();
      next.classList.add("shortcut-focus");
      next.addEventListener("blur", () => next.classList.remove("shortcut-focus"), { once: true });
      next.focus({ preventScroll: true });
    }
  });

  function download(name, payload, type, config = result?.config, preset = result?.exportPreset) {
    name = NeuroExport.name(name, config, { contentHash: NeuroExport.hash(payload) }, preset);
    const url = URL.createObjectURL(new Blob(payload instanceof Array ? payload : [payload], { type }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = name;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  $("save-config").addEventListener("click", () => {
    try {
      const { config } = M.prepare(readForm());
      download("neural-network-experiment.json", JSON.stringify({ version: 2, preset: exportPreset, config }, null, 2), "application/json", config, exportPreset);
    } catch (error) { formError(error); }
  });

  $("load-config").addEventListener("change", async event => {
    const input = event.target, file = input.files[0];
    if (!file) return;
    try {
      if (file.size > 32000000) throw new Error("The configuration file exceeds 32 MB.");
      const parsed = JSON.parse(await file.text());
      if (parsed.version !== 2 || !parsed.config) throw new Error("Choose a version 2 experiment configuration.");
      const { config } = M.prepare(parsed.config);
      resetActivityPlayback();
      revision++;
      activePreset = "";
      exportPreset = parsed.preset || config.topology;
      dirty = true;
      fillForm(config, "");
      await runExperiment(config);
    } catch (error) { formError(error); }
    finally { input.value = ""; }
  });

  function exportSpikes() {
    if (recording?.projected) return;
    const parts = ["condition,neuron,time_ms\n"];
    for (const [name, run] of [["baseline", result.baseline], ["stimulated", result.stimulated]]) {
      for (const id of observed) parts.push(run.spikes[id].map(time => `${name},${id + 1},${time}\n`).join(""));
    }
    download("spike-events.csv", parts, "text/csv");
  }

  $("save-data").addEventListener("click", () => {
    if (!result) return;
    const { config, baseline, stimulated } = result, spiking = Boolean(baseline.spikes);
    const prefix = recording.projected ? "readout_" : "";
    const header = ["time_ms", ...observed.map(id => `u_${prefix}${id + 1}`)];
    for (const condition of ["baseline", "stimulated"]) {
      header.push(...observed.map(id => `${condition}_${prefix}${spiking ? "mV" : "activity"}_${id + 1}`));
      if (spiking) header.push(...observed.map(id => `${condition}_${recording.projected ? "projected_count" : "spike_count"}_${id + 1}`));
    }
    const parts = [header.join(",") + "\n"];
    const stimulus = new Float64Array(config.n);
    for (let p = 0; p < baseline.points; p++) {
      const time = p * config.sample;
      M.stimulusAt(result.input, Math.round(time / config.dt), config.dt, stimulus);
      const row = [time, ...observed.map(id => recording.projected ? inputPoint(id, Math.round(time / config.dt)) : stimulus[id])];
      for (const condition of ["baseline", "stimulated"]) {
        row.push(...observed.map(id => point(condition, p, id)));
        if (spiking) row.push(...observed.map(id => point(condition, p, id, true)));
      }
      parts.push(row.join(",") + "\n");
    }
    download("neural-network-recordings.csv", parts, "text/csv");
  });

  $("save-matrix").addEventListener("click", () => {
    if (result) download("neural-network-weights.csv", result.network.weights.map(row => Array.from(row).join(",")).join("\n"), "text/csv");
  });

  $("save-readout").addEventListener("click", () => {
    if (!recording || observationController) return;
    const header = [recording.projected ? "channel" : "neuron", ...result.network.order.map(id => `neuron_${id + 1}`)];
    const rows = recording.weights.map((row, i) => [recording.ids[i] + 1, ...row].join(","));
    download("readout-matrix-R.csv", [header.join(","), ...rows].join("\n"), "text/csv");
  });

  const initial = M.preset(activePreset);
  fillForm(initial, activePreset);
  renderView();
  void runExperiment(initial);
})();
