import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createServer} from 'node:http';
import test from 'node:test';
import {createWorkbench, workbenchSurface} from '../examples/workbench-model.js';
import {basicCatalog} from '../src/protocol.js';
import {checkDacV0} from '../test-support/dac-conformance.js';

test('DAC v0 workbench HTTP and A2UI contract', {timeout: 10000}, async () => {
  const app = createWorkbench();
  const {subjectRef: ref} = app.human.locate();
  const catalog = basicCatalog.id;
  const read = () => app.human.read(ref);
  const actors = new Map([['human', app.human], ['daimon', app.companion]]);
  const receipts = new Map();
  const action = 'study.rename';
  const manifest = {
    dac: '0', id: 'workbench', version: '0.1.0',
    resources: [{type: 'study', schema: 'schemas/study'}],
    actions: [{name: action, input: 'schemas/rename', requires: 'write'}],
    projections: {surface: [{id: 'study', catalogs: [catalog]}], place: [], text: true},
  };
  const title = {type: 'string', minLength: 1, maxLength: 120};
  const schema = {type: 'object', properties: {title}, required: ['title'], additionalProperties: false};
  const server = createServer(async (request, response) => {
    const url = new URL(request.url, 'http://localhost');
    const actor = request.headers.authorization;
    const send = (status, body) => response.writeHead(status, {'Content-Type': 'application/json'}).end(JSON.stringify(body));
    const fail = (status, reason) => send(status, {ok: false, reason});
    if (!actor) return fail(401, 'forbidden');
    const mayRead = actors.has(actor) || actor === 'reader';
    if (request.method === 'GET') {
      if (!mayRead) return fail(403, 'forbidden');
      if (url.pathname === '/daimon-app.json') return send(200, manifest);
      if (['/schemas/study', '/schemas/rename'].includes(url.pathname)) return send(200, schema);
      if (url.pathname === '/resources/' + encodeURIComponent(ref)) {
        const state = read();
        return send(200, {ref, type: 'study', revision: String(state.revision), data: {title: state.title}});
      }
      if (url.searchParams.get('ref') !== ref) return fail(404, 'invalid');
      if (url.pathname === '/surfaces/study') {
        if (url.searchParams.get('catalog') !== catalog) return fail(406, 'invalid');
        const state = read();
        const message = workbenchSurface('workbench', catalog, state);
        const button = message.createSurface.components.find(component => component.id === 'apply');
        button.action.event = {name: action, context: {args: {title: {'@path': '/title'}}}};
        return send(200, {ref, revision: String(state.revision), messages: [message]});
      }
      if (url.pathname === '/events') {
        response.writeHead(200, {'Content-Type': 'text/event-stream'});
        response.flushHeaders();
        const unsubscribe = app.subscribe(state => {
          response.write('event: revision\ndata: ' + JSON.stringify({ref, revision: String(state.revision)}) + '\n\n');
        });
        response.once('close', unsubscribe);
        return;
      }
      return fail(404, 'invalid');
    }
    if (request.method !== 'POST' || url.pathname !== '/actions/' + action) return fail(404, 'invalid');
    if (!actors.has(actor)) return fail(403, 'forbidden');
    let raw = '';
    for await (const chunk of request) raw += chunk;
    let body;
    try { body = JSON.parse(raw); } catch { return fail(400, 'invalid'); }
    if (body?.target !== ref || typeof body.idempotencyKey !== 'string' || !body.idempotencyKey
      || typeof body.args?.title !== 'string' || !body.args.title.trim() || body.args.title.length > 120) {
      return fail(400, 'invalid');
    }
    const key = JSON.stringify([actor, ref, action, body.idempotencyKey]);
    const previous = receipts.get(key);
    if (previous) return previous.raw === raw ? send(200, previous.outcome) : fail(409, 'invalid');
    const state = read();
    if (body.expectedRevision !== String(state.revision)) return fail(409, 'stale');
    const saved = actors.get(actor).rename({subjectRef: ref, expectedRevision: state.revision, title: body.args.title});
    const outcome = {ok: true, revision: String(saved.revision), result: {title: saved.title}};
    receipts.set(key, {raw, outcome});
    return send(200, outcome);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const identity = authorization => ({authorization});
    await checkDacV0({
      base: 'http://127.0.0.1:' + server.address().port + '/',
      target: ref, surface: 'study', action,
      args: {title: 'First revision'}, nextArgs: {title: 'Second revision'}, invalidArgs: {title: 4},
      human: identity('human'), daimon: identity('daimon'), reader: identity('reader'), denied: identity('denied'),
      assertApplied: (data, args) => assert.equal(data.title, args.title),
    });
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});
