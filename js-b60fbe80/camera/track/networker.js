// The network on its own thread, for browsers without a graphics card (frontB.js starts it there). The page then
// only fetches the picture and reads the answer, so the next picture can go in while the last one is decoded.
//   in:  { op: 'init', modelUrl } → { op: 'ready', threads } or { op: 'fail', error }
//        { op: 'run', id, input: Float32Array(3·IN·IN), dims } → { op: 'out', id, out: { name: Float32Array } }

const ORT_BASE = new URL('../../../vendor/onnxruntime/', import.meta.url).href;
let ort = null, session = null, queue = Promise.resolve();

onmessage = ({ data: m }) => {
  queue = queue.then(async () => {
    try {
      if (m.op === 'init') {
        ort = await import(ORT_BASE + 'ort.wasm.min.mjs'); ort.env.wasm.wasmPaths = ORT_BASE; ort.env.logLevel = 'error';
        session = await ort.InferenceSession.create(m.modelUrl, { executionProviders: ['wasm'], graphOptimizationLevel: 'all', logSeverityLevel: 3 });
        postMessage({ op: 'ready', threads: ort.env.wasm.numThreads });
      } else if (m.op === 'run') {
        const res = await session.run({ image: new ort.Tensor('float32', m.input, m.dims) }), out = {}, give = [];
        for (const k of Object.keys(res)) { const d = res[k].data; out[k] = d.byteLength === d.buffer.byteLength ? d : d.slice(); give.push(out[k].buffer); }
        postMessage({ op: 'out', id: m.id, out }, give);
      }
    } catch (e) { postMessage({ op: 'fail', id: m.id ?? null, error: String((e && e.message) || e) }); }
  });
};
