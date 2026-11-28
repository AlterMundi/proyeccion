import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import Ajv2020 from 'ajv/dist/2020.js';
import {basicCatalog, createProtocol} from '../src/protocol.js';

const manifestValidator = new Ajv2020().compile(JSON.parse(readFileSync(
  new URL('../docs/dac-v0-manifest.schema.json', import.meta.url),
)));

function beneath(base, path) {
  assert.ok(!path.split('/').some(segment => segment === '..' || segment === '.'));
  const url = new URL(path, base);
  assert.ok(url.origin === base.origin && url.pathname.startsWith(base.pathname));
  assert.equal(url.username + url.password + url.search + url.hash, '');
  return url;
}

function revisionReader(body) {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  return {
    async next() {
      for (;;) {
        const end = buffer.indexOf('\n\n');
        if (end !== -1) {
          const block = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          const fields = block.split('\n');
          if (fields.includes('event: revision')) {
            return JSON.parse(fields.filter(line => line.startsWith('data: '))
              .map(line => line.slice(6)).join('\n'));
          }
          continue;
        }
        const chunk = await reader.read();
        assert.equal(chunk.done, false, 'The revision feed closed before the committed effect');
        buffer += chunk.value;
        assert.ok(buffer.length <= 65536, 'Revision feed exceeded the test buffer');
        buffer = buffer.replaceAll('\r\n', '\n');
      }
    },
    close: () => reader.cancel(),
  };
}

/** Run against a disposable installed application with two writers, a reader and a denied actor. */
export async function checkDacV0({
  base, target, action, surface, args, nextArgs, invalidArgs, human, daimon, reader, denied, assertApplied,
}) {
  base = new URL(base);
  assert.ok(base.pathname.endsWith('/'));
  const signal = AbortSignal.timeout(8000);
  const request = (path, headers = human, body) => fetch(path instanceof URL ? path : new URL(path, base), {
    headers: body === undefined ? headers : {...headers, 'Content-Type': 'application/json'},
    method: body === undefined ? 'GET' : 'POST', body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'error', signal,
  });
  const json = async (requestPromise, status) => {
    const response = await requestPromise;
    assert.equal(response.status, status);
    return response.json();
  };
  const fail = async (requestPromise, status, reason) => {
    assert.deepEqual(await json(requestPromise, status), {ok: false, reason});
  };
  const manifest = await json(request('daimon-app.json'), 200);
  assert.equal(manifestValidator(manifest), true, JSON.stringify(manifestValidator.errors));
  for (const [entries, field] of [[manifest.resources, 'type'], [manifest.actions, 'name'],
    [manifest.projections.surface, 'id'], [manifest.projections.place ?? [], 'id']]) {
    assert.equal(new Set(entries.map(entry => entry[field])).size, entries.length);
  }
  const resourcePath = 'resources/' + encodeURIComponent(target);
  const actionPath = 'actions/' + encodeURIComponent(action);
  const eventsPath = 'events?' + new URLSearchParams({ref: target});
  const surfacePath = id => 'surfaces/' + encodeURIComponent(surface)
    + '?' + new URLSearchParams({ref: target, catalog: id});

  const initial = await json(request(resourcePath, reader), 200);
  assert.equal(initial.ref, target);
  assert.ok(typeof initial.revision === 'string' && initial.revision);
  const catalog = basicCatalog.id;
  assert.ok(manifest.projections.surface.find(item => item.id === surface)?.catalogs.includes(catalog));
  const ajv = new Ajv2020();
  const argsSchema = manifest.actions.find(item => item.name === action);
  const resourceSchema = manifest.resources.find(item => item.type === initial.type);
  assert.ok(argsSchema?.requires && resourceSchema);
  const validateArgs = ajv.compile(await json(request(beneath(base, argsSchema.input)), 200));
  const validateData = ajv.compile(await json(request(beneath(base, resourceSchema.schema)), 200));
  assert.equal(validateArgs(args), true);
  assert.equal(validateArgs(nextArgs), true);
  assert.equal(validateArgs(invalidArgs), false);
  assert.equal(validateData(initial.data), true);

  const snapshot = async revision => {
    const projected = await json(request(surfacePath(catalog), reader), 200);
    assert.equal(projected.ref, target);
    assert.equal(projected.revision, revision);
    assert.equal(projected.messages[0]?.createSurface?.catalogId, catalog);
    const faults = [];
    const protocol = createProtocol({send: envelope => faults.push(envelope), onTransportError: error => faults.push(error)});
    try {
      for (const envelope of projected.messages) protocol.receive(envelope);
      assert.ok(protocol.hasSurface(projected.messages[0].createSurface.surfaceId));
      assert.deepEqual(faults, []);
    } finally { protocol.dispose(); }
  };
  await snapshot(initial.revision);
  await fail(request(surfacePath('https://example.test/catalog'), reader), 406, 'invalid');
  await fail(request(resourcePath, denied), 403, 'forbidden');
  await fail(request(resourcePath, {}), 401, 'forbidden');
  await fail(request(surfacePath(catalog), denied), 403, 'forbidden');
  await fail(request(eventsPath, denied), 403, 'forbidden');

  const response = await request(eventsPath, reader);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /^text\/event-stream/);
  const revisions = revisionReader(response.body);
  try {
    const first = {target, expectedRevision: initial.revision, idempotencyKey: 'dac-check-one', args};
    await fail(request(actionPath, reader, first), 403, 'forbidden');
    await fail(request(actionPath, human, {...first, args: invalidArgs}), 400, 'invalid');
    const saved = await json(request(actionPath, human, first), 200);
    assert.equal(saved.ok, true);
    assert.ok(typeof saved.revision === 'string' && saved.revision !== initial.revision);
    assert.deepEqual(await revisions.next(), {ref: target, revision: saved.revision});
    assert.deepEqual(await json(request(actionPath, human, first), 200), saved);
    await fail(request(actionPath, human, {...first, args: nextArgs}), 409, 'invalid');
    await fail(request(actionPath, daimon, first), 409, 'stale');

    const changed = await json(request(resourcePath, daimon), 200);
    assert.equal(changed.revision, saved.revision);
    assert.equal(validateData(changed.data), true);
    assertApplied(changed.data, args);
    await snapshot(changed.revision);
    const second = {...first, expectedRevision: changed.revision, args: nextArgs};
    const result = await json(request(actionPath, daimon, second), 200);
    assert.equal(result.ok, true);
    assert.notEqual(result.revision, changed.revision);
    assert.deepEqual(await revisions.next(), {ref: target, revision: result.revision});
    assert.deepEqual(await json(request(actionPath, human, first), 200), saved);
    const final = await json(request(resourcePath), 200);
    assert.equal(final.revision, result.revision);
    assertApplied(final.data, nextArgs);
    await snapshot(result.revision);
  } finally {
    await revisions.close();
  }
}
