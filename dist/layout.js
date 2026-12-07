(() => {
  "use strict";
  const ermFactory = globalThis.createERM || (typeof require === "function" ? require("./erm.js").createERM : null);
  // Display coordinates only: neither connectivity nor simulated activity is modified.
  function connectionLinks(network) {
    const n = network.order.length, strength = new Float64Array(n), pairs = new Map();
    for (const { from, to, value } of network.edges) {
      if (from === to) continue; // Autapses affect dynamics, not spatial normalization.
      const weight = Math.abs(value), a = Math.min(from, to), b = Math.max(from, to), key = a * n + b;
      strength[a] += weight; strength[b] += weight;
      pairs.set(key, (pairs.get(key) || 0) + weight);
    }
    const links = new Float64Array(pairs.size * 4);
    let offset = 0;
    for (const [key, weight] of pairs) {
      const a = Math.floor(key / n), b = key % n;
      links.set([a, b, .12 * weight / Math.max(strength[a], strength[b], 1e-12), .12], offset); offset += 4;
    }
    return { links, constant: [] };
  }

  async function correlationLinks(data, n, points, progress = () => {}, metric = "correlation") {
    // Center and normalize each complete saved trajectory; no readout projection or eigensolver.
    const vectors = new Array(n), constant = [];
    for (let i = 0; i < n; i++) {
      let mean = 0, high = 0;
      for (let p = 0; p < points; p++) { const value = data[p * n + i]; mean += (value - mean) / (p + 1); high = Math.max(high, Math.abs(value)); }
      const vector = new Float64Array(points); let norm = 0;
      for (let p = 0; p < points; p++) { const value = data[p * n + i] - mean; vector[p] = value; norm += value * value; }
      norm = Math.sqrt(norm);
      if (norm <= Number.EPSILON * Math.max(1, high) * Math.sqrt(points) * 16) { constant.push(i); vectors[i] = null; }
      else { for (let p = 0; p < points; p++) vector[p] /= norm; vectors[i] = vector; }
      if (i % 32 === 0) { progress(i / Math.max(n, 1) * .2); await new Promise(resolve => setTimeout(resolve, 0)); }
    }
    const count = n - constant.length, links = new Float64Array(count * (count - 1) / 2 * 4);
    let offset = 0, last = performance.now();
    for (let i = 0; i < n; i++) {
      if (!vectors[i]) continue;
      for (let j = i + 1; j < n; j++) {
        if (!vectors[j]) continue;
        let dot = 0; for (let p = 0; p < points; p++) dot += vectors[i][p] * vectors[j][p];
        const correlation = Math.max(-1, Math.min(1, dot));
        // WGCNA signed adjacency; convert similarity to a chord distance for layout.
        const similarity = metric === "wgcna" ? ((1 + correlation) / 2) ** 2 : correlation;
        const distance = Math.sqrt(Math.max(0, 2 * (1 - similarity)));
        links.set([i, j, .24 / Math.max(1, count - 1), .28 * distance], offset); offset += 4;
      }
      if (performance.now() - last > 15) { progress(.2 + .8 * (i + 1) / n); await new Promise(resolve => setTimeout(resolve, 0)); last = performance.now(); }
    }
    if (metric === "erm") {
      const erm = globalThis.NeuroERM || ermFactory();
      return { ...erm.prepare(links, n), constant, metric };
    }
    return { links, constant, metric };
  }

  function springSystem(initial, links, options = {}) {
    const xy = Float64Array.from(initial), n = xy.length / 2;
    const velocity = new Float64Array(xy.length), force = new Float64Array(xy.length);
    const covariance = options.mode === "covariance", separation = Math.min(.075, .28 / Math.sqrt(Math.max(n, 1)));
    let iteration = 0, relaxationPhase = options.loosen === false ? 110 : 0;
    let quiet = 0, pinned = null, converged = false;
    const step = () => {
      force.fill(0);
      let cx = 0, cy = 0;
      for (let i = 0; i < n; i++) { cx += xy[2 * i] / n; cy += xy[2 * i + 1] / n; }
      // Release local crowding before gradually applying the new target springs.
      const blend = Math.max(0, Math.min(1, (relaxationPhase - 25) / 85));
      // A short-range visual exclusion remains after relaxation, including for identical trajectories.
      const collision = .22;
      if (collision > 0) for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        let dx = xy[2 * i] - xy[2 * j], dy = xy[2 * i + 1] - xy[2 * j + 1];
        let distance = Math.hypot(dx, dy);
        if (distance >= separation * (1.35 - .35 * blend)) continue;
        if (distance < 1e-12) {
          // Coincident points have no intrinsic direction. A deterministic tiny perturbation breaks the tie.
          const angle = (i * 137.508 + j * 71.17) * Math.PI / 180;
          dx = Math.cos(angle) * 1e-8; dy = Math.sin(angle) * 1e-8; distance = 1e-8;
        }
        const magnitude = collision * (separation * (1.35 - .35 * blend) - distance) / distance;
        force[2 * i] += dx * magnitude; force[2 * i + 1] += dy * magnitude;
        force[2 * j] -= dx * magnitude; force[2 * j + 1] -= dy * magnitude;
      }
      for (let k = 0; k < links.length; k += 4) {
        const i = links[k], j = links[k + 1], dx = xy[2 * j] - xy[2 * i], dy = xy[2 * j + 1] - xy[2 * i + 1];
        const distance = Math.hypot(dx, dy);
        if (distance < 1e-12) continue;
        const magnitude = blend * links[k + 2] * (distance - links[k + 3]) / distance;
        force[2 * i] += dx * magnitude; force[2 * i + 1] += dy * magnitude;
        force[2 * j] -= dx * magnitude; force[2 * j + 1] -= dy * magnitude;
      }
      let maxSpeed = 0;
      for (let i = 0; i < n; i++) {
        const a = 2 * i, b = a + 1;
        if (pinned?.id === i) { xy[a] = pinned.x; xy[b] = pinned.y; velocity[a] = velocity[b] = 0; continue; }
        if (!covariance) { force[a] += .0003 * (cx - xy[a]); force[b] += .0003 * (cy - xy[b]); }
        let fx = force[a], fy = force[b], length = Math.hypot(fx, fy);
        const limit = Math.min(1, .008 / Math.max(length, 1e-20));
        velocity[a] = .7 * velocity[a] + fx * limit;
        velocity[b] = .7 * velocity[b] + fy * limit;
        const speed = Math.hypot(velocity[a], velocity[b]); maxSpeed = Math.max(maxSpeed, speed);
        xy[a] += velocity[a]; xy[b] += velocity[b];
      }
      iteration++; relaxationPhase++;
      quiet = iteration > 180 && maxSpeed < 1e-5 ? quiet + 1 : 0;
      converged = quiet >= 24;
      return { xy, iteration, converged, done: !pinned && (converged || iteration >= 800) };
    };
    return { step, pin(id, x, y) { pinned = id == null ? null : { id, x, y }; iteration = 0; relaxationPhase = 110; quiet = 0; } };
  }

  function workerMain(makeSystem, makeConnections, makeCorrelation, makeERM) {
    const erm = makeERM(); globalThis.NeuroERM = erm;
    let system = null, pendingPin = null;
    onmessage = async ({ data }) => {
      if (data.type === "pin") { pendingPin = data; system?.pin(data.id, data.x, data.y); return; }
      try {
        let prepared = data.prepared;
        if (!prepared) {
          prepared = data.mode === "covariance" ? await makeCorrelation(data.data, data.n, data.points,
            progress => postMessage({ progress }), data.metric) : makeConnections(data.network);
          postMessage({ prepared });
        }
        const isERM = data.mode === "covariance" && data.metric === "erm";
        system = isERM ? erm.system(data.initial, prepared.links, { resume: data.resume }) : makeSystem(data.initial, prepared.links, { mode: data.mode, loosen: data.loosen });
        const display = Float64Array.from(data.initial), velocity = new Float64Array(display.length);
        let solved = false, lastState;
        if (pendingPin) system.pin(pendingPin.id, pendingPin.x, pendingPin.y);
        function batch() {
          const started = performance.now(); let state;
          for (let i = 0; i < (isERM ? 16 : data.animated ? 3 : 40); i++) {
            state = solved && !pendingPin ? lastState : system.step();
            if (state.done || performance.now() - started > 12) break;
          }
          lastState = state; solved = state.done;
          let frame = state.xy, done = state.done;
          if (isERM && data.animated) {
            let error = 0;
            for (let i = 0; i < display.length; i++) {
              velocity[i] = .5 * velocity[i] + .08 * (state.xy[i] - display[i]); display[i] += velocity[i];
              error = Math.max(error, Math.abs(state.xy[i] - display[i]));
            }
            if (pendingPin?.id != null) { display[2 * pendingPin.id] = pendingPin.x; display[2 * pendingPin.id + 1] = pendingPin.y; }
            done = state.done && error < 1e-5;
            frame = done ? state.xy : display;
          }
          postMessage({ xy: new Float64Array(frame), done, converged: state.converged, iteration: state.iteration, constant: prepared.constant,
            stress: state.stress, initialStress: state.initialStress, gradient: state.gradient, parameters: prepared.parameters });
          if (!done) setTimeout(batch, data.animated ? 16 : 0);
        }
        batch();
      } catch (error) { postMessage({ error: error.message }); }
    };
  }

  const cache = new WeakMap();
  function relax(network, anchors, signal, onFrame, initial, options = {}) {
    const mode = options.mode || "connectivity", result = options.result;
    const condition = options.condition || "stimulated", identity = mode === "covariance" ? result : network;
    const metric = options.metric || "correlation";
    const key = mode === "covariance" ? `${condition}:${metric}` : mode;
    const saved = cache.get(identity) || new Map(); cache.set(identity, saved);
    const aspect = options.aspect || [1, 1], source = initial || anchors;
    let worker;
    const promise = new Promise((resolve, reject) => {
      if (signal.aborted) { reject(signal.reason); return; }
      const code = `(${workerMain.toString()})(${springSystem.toString()},${connectionLinks.toString()},${correlationLinks.toString()},${ermFactory.toString()});`;
      const url = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
      try { worker = new Worker(url); } finally { URL.revokeObjectURL(url); }
      const end = () => { worker.terminate(); signal.removeEventListener("abort", abort); };
      const abort = () => { end(); reject(signal.reason); };
      signal.addEventListener("abort", abort, { once: true });
      worker.onerror = event => { end(); reject(new Error(event.message || "Layout failed.")); };
      worker.onmessage = ({ data }) => {
        if (data.error) { end(); reject(new Error(data.error)); return; }
        if (data.prepared) { saved.set(key, data.prepared); return; }
        if (data.progress !== undefined) { options.onProgress?.(data.progress); return; }
        const positions = Array.from({ length: network.order.length }, (_, i) => [data.xy[2 * i] / aspect[0], data.xy[2 * i + 1] / aspect[1]]);
        onFrame?.(positions, data);
        if (data.done) { options.onComplete?.(data); end(); resolve(positions); }
      };
      const data = { mode, metric, resume: Boolean(options.resume), loosen: options.loosen !== false, n: network.order.length, initial: source.flatMap(([x, y]) => [x * aspect[0], y * aspect[1]]), animated: Boolean(onFrame), prepared: saved.get(key) };
      if (!data.prepared) {
        if (mode === "connectivity") data.network = { edges: network.edges, order: network.order };
        else {
          data.points = result.baseline.points;
          data.data = condition === "baseline" ? result.baseline.data : condition === "stimulated" ? result.stimulated.data :
            Float64Array.from(result.stimulated.data, (value, i) => value - result.baseline.data[i]);
        }
      }
      worker.postMessage(data);
    });
    promise.pin = (id, x, y) => worker?.postMessage({ type: "pin", id, x: x * aspect[0], y: y * aspect[1] });
    return promise;
  }
  const api = { relax, connectionLinks, correlationLinks, springSystem };
  globalThis.NeuroLayout = api;
  if (typeof module !== "undefined") module.exports = api;
})();
