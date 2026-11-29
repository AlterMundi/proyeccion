import {PerspectiveCamera, Scene} from 'three';
import {basicCatalog, createProyeccion} from './index.js';

function segment(value) {
  if (typeof value !== 'string' || !value || value === '.' || value === '..') {
    throw new TypeError('Invalid DAC path selector');
  }
  return encodeURIComponent(value);
}

/** Mount one Basic Catalog surface selected by the authorized web host.
 * The base is a same-origin route backed by the host's existing access check. */
export function mountDacWeb({viewport, base, surface, ref, onError = () => {}}) {
  const window = viewport.ownerDocument.defaultView;
  base = new URL(base, window.location.href);
  if (base.origin !== window.location.origin || !base.pathname.endsWith('/')
    || base.username || base.password || base.search || base.hash) {
    throw new TypeError('Expected a same-origin DAC app base ending in a slash');
  }
  const revisionEvents = new URL('events?' + new URLSearchParams({ref}), base);
  const surfaceUrl = new URL('surfaces/' + segment(surface) + '?'
    + new URLSearchParams({ref, catalog: basicCatalog.id}), base);
  const abort = new AbortController();
  const camera = new PerspectiveCamera(42, 1, 0.01, 50);
  const scene = new Scene();
  let projection;
  let current;
  let actions;
  let generation = 0;
  let updates = Promise.resolve();

  function draw() {
    const {clientWidth: width, clientHeight: height} = viewport;
    if (!projection || !width || !height) return;
    camera.aspect = width / height;
    camera.position.set(0, 0, Math.max(3.4, 3.15 * height / width));
    camera.updateProjectionMatrix();
    projection.render(camera);
  }

  function clear() {
    generation++;
    current = undefined;
    projection?.dispose();
    projection = undefined;
  }

  async function read(url, options = {}) {
    const response = await window.fetch(url, {
      credentials: 'same-origin', redirect: 'error', cache: 'no-store', signal: abort.signal, ...options,
    });
    if (!response.ok) throw Object.assign(new Error('DAC request was rejected'), {status: response.status});
    return response.json();
  }

  function refresh() {
    updates = updates.then(async () => {
      if (abort.signal.aborted || !actions) return;
      const previousGeneration = generation;
      const snapshot = await read(surfaceUrl);
      if (abort.signal.aborted || previousGeneration !== generation) return;
      if (snapshot.ref !== ref || typeof snapshot.revision !== 'string' || !Array.isArray(snapshot.messages)) {
        throw new TypeError('Invalid DAC surface snapshot');
      }
      const create = snapshot.messages[0]?.createSurface;
      if (create?.catalogId !== basicCatalog.id || typeof create.surfaceId !== 'string') {
        throw new TypeError('Expected a Basic Catalog DAC surface');
      }
      for (const [index, envelope] of snapshot.messages.entries()) {
        const payload = index === 0 ? envelope.createSurface : envelope.updateComponents ?? envelope.updateDataModel;
        if (payload?.surfaceId !== create.surfaceId || Object.keys(envelope).length !== 2) {
          throw new TypeError('Unexpected message in a DAC surface snapshot');
        }
      }
      // A grant change can alter the surface without changing the resource revision.
      const messages = JSON.stringify(snapshot.messages);
      if (current?.revision === snapshot.revision && current.messages === messages) return;
      clear();
      let fault;
      const mounted = createProyeccion({parent: scene, viewport, send, onTransportError(error) {
        if (current) onError(error);
        else fault = error;
      }});
      projection = mounted;
      await mounted.receiveBatch(snapshot.messages, {strictCatalog: true});
      if (abort.signal.aborted || projection !== mounted) return;
      if (fault) throw fault;
      if (!mounted.hasSurface(create.surfaceId)) throw new TypeError('The DAC surface could not be mounted');
      current = {revision: snapshot.revision, id: create.surfaceId, messages};
      draw();
    }).catch(error => {
      if (!abort.signal.aborted) {
        clear();
        onError(error);
      }
    });
    return updates;
  }

  async function send(envelope) {
    const origin = current;
    const event = envelope.action;
    if (!origin || !event || event.surfaceId !== origin.id || !actions?.has(event.name)) return;
    const args = event.context?.args;
    if (!args || typeof args !== 'object' || Array.isArray(args)) return;
    try {
      const url = new URL('actions/' + segment(event.name), base);
      const result = await read(url, {
        method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({target: ref, expectedRevision: origin.revision,
          idempotencyKey: window.crypto.randomUUID(), args}),
      });
      if (result.ok !== true || typeof result.revision !== 'string') throw new TypeError('Invalid DAC receipt');
      await refresh();
    } catch (error) {
      if (abort.signal.aborted) return;
      if (error.status === 401 || error.status === 403 || error.status === 409) await refresh();
      onError(error);
    }
  }

  const observer = new window.ResizeObserver(draw);
  observer.observe(viewport);
  const source = new window.EventSource(revisionEvents);
  source.addEventListener('open', () => void refresh());
  source.addEventListener('revision', event => {
    try {
      if (JSON.parse(event.data).ref === ref) void refresh();
    } catch (error) { onError(error); }
  });
  source.addEventListener('error', () => {
    clear();
    void refresh();
  });
  const ready = read(new URL('daimon-app.json', base)).then(async manifest => {
    if (abort.signal.aborted) return;
    if (manifest.dac !== '0' || !manifest.projections?.surface?.some(item =>
      item.id === surface && item.catalogs.includes(basicCatalog.id))) {
      throw new TypeError('The app does not advertise this Basic Catalog surface');
    }
    actions = new Set(manifest.actions.map(item => item.name));
    await refresh();
  }).catch(error => {
    if (!abort.signal.aborted) {
      clear();
      source.close();
      onError(error);
    }
  });

  return {ready, dispose() {
    abort.abort();
    source.close();
    observer.disconnect();
    clear();
  }};
}
