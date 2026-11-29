# Daimon App Contract v0

A Daimon Matrix application owns its resource state, typed actions and
authorization. Hosts present those resources. A human and a daimon act as
themselves through the same command authority. This application binding
preserves existing identities, relationships, scopes, lineage and writers.

## Discovery

An authorized installation supplies the HTTPS application base and supported
catalogs. The base serves `daimon-app.json`. Local conformance fixtures use
loopback HTTP. The manifest is descriptive. Installation and each runtime call
use existing authorization for the actor, intended service and resource.
A declared permission, placement, or surface never grants access.
The [manifest schema](dac-v0-manifest.schema.json) defines the document shape.

```json
{
  "dac": "0",
  "id": "study",
  "version": "0.1.0",
  "resources": [{"type": "study", "schema": "schemas/study.json"}],
  "actions": [{"name": "study.rename", "input": "schemas/study.rename.json", "requires": "write"}],
  "projections": {
    "surface": [{"id": "study", "catalogs": ["https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json"]}],
    "place": [],
    "text": true
  }
}
```

Resource and action schemas are JSON Schema 2020-12 served under the app base.
They describe the resource's `data` and the action's `args`, respectively.
Schema and placement locations are base-relative, same-origin and confined to
the app base. Portable consumers resolve bundled schema references locally.
They never follow redirects or automatically fetch schema dependencies.
Actions and resource types have unique stable names. Catalogs use their actual
A2UI IDs and must be supported by the host. The app may also advertise an
optional `place` using a unique ID, `kind: "gltf+anchors"` and an `entry`.
Asset loading and placement authorization are outside the four endpoints.

## Four endpoints

All selectors are opaque strings. Encode each path segment or query value.
Success bodies are JSON except for the event stream. Revisions are opaque
strings compared for equality within a resource. Clients never increment them.

| Request | Response |
| --- | --- |
| `GET resources/{ref}` | `{ref, type, revision, data}` |
| `POST actions/{name}` | Accepts `{target, expectedRevision, idempotencyKey, args}`. Returns `{ok: true, revision, result}` for the confirmed effect. |
| `GET events?ref=…` | SSE with `event: revision` and JSON data `{ref, revision}` for confirmed changes to that resource. |
| `GET surfaces/{id}?ref=…&catalog=…` | `{ref, revision, messages}`, where `messages` are ordered A2UI 1.0 server envelopes for the selected catalog. |

Failures use `{ok: false, reason}`. An authenticated actor without the
necessary grant receives `403 forbidden`. Missing authentication is `401
forbidden`. A stale revision is `409 stale`. Invalid inputs are `400 invalid`.
An unknown surface or resource may return `404 invalid`. An unavailable catalog
returns `406 invalid`. If selection would reveal a protected resource, access
checks take precedence over discovery errors.

The writer validates actor, target and action. A successful retry with the same
actor, target, action, idempotency key and body returns the original receipt,
even if the resource has since changed. Current authorization is checked before
returning it. Key reuse with a different body in that scope returns `409
invalid`. The effect, its receipt and the logical revision notification are
committed together. Validation failures and retries create no new effect or
revision. A timeout may leave an unknown outcome. Repeat only the exact
retained request with its original key. The owner defines the supported
receipt retention window.

The event stream scopes and rechecks delivery authorization. A connected stream
is a notification channel. Clients read the current resource or surface after
connecting and reconnecting and reconcile by revision. v0 does not require
durable event replay. No snapshot is emitted as a logical revision event.
The stream holds no arbitrary local host state.

## Surface and tool binding

The snapshot starts with `createSurface` and uses A2UI's existing envelopes and
catalog rules. Later notifications let a host refresh its snapshot. Preserve
view-local drafts and input during refresh using the renderer and host's
existing facilities. Never silently retarget a pending gesture to the new
revision.

A portable UI event that writes application state uses the manifest action
name and a resolved `context.args` object. The host binds `target` and
`expectedRevision` from the snapshot that produced the interaction and sends
the same action request a direct client would send. It assigns a fresh key
for a new gesture and retains that key for its retry. The writer trusts its
authenticated actor and validation, independently of what the catalog draws.
Tool discovery and text readers use the same schemas and resources. MCP is
an optional adapter over this contract.

## Current evidence and next receiver

Proyección's existing workbench already projects one domain state in web
and Three.js and accepts direct typed input. Both projections are part of
one test host, with different catalogs. The DAC loopback test uses that
domain fixture and the pinned A2UI processor to check the HTTP boundary and
one reusable surface. Live mounting in Holodeck and an independent second
host remains open.

Run `node --test test/dac-v0.test.js` after `npm ci`. Application adapters
can invoke `checkDacV0` in `test-support/dac-conformance.js` with a disposable
target, two independent writer identities, a read-only identity and a denied
identity. Supply two valid commands with different effects, one invalid
argument and an assertion for the resulting domain data.

The spatial catalog is an A2UI extension. Binding a supplied spatial button
to a mesh is verified separately. Equivalent rendering of arbitrary Basic
Catalog controls and interaction with physical sliders require host support.
Existing A2UI transport bindings continue to work independently of DAC.

The reference application is daimon-cards. Its existing card and Questbook
renderer emits the spatial catalog and dispatches through the card authority.
Its receiver needs the four routes, an authorized installation and a catalog
that the two intended hosts can share. Qualify that adapter with the same
HTTP suite before claiming reference-app adoption. Existing Questbook and
Holodeck writers keep serving their current consumers.

## Basic Catalog web mount

Install the renderer and import `mountDacWeb` from `proyeccion/dac-web`.
Give it a sized, positioned `viewport`, a same-origin DAC `base` ending in
a slash, the installed `surface` ID and resource `ref`. The embedding
host resolves this binding and supplies its existing authenticated route
to the app. The adapter requests Basic Catalog snapshots, rereads after
revision notifications, and maps declared A2UI actions to DAC POSTs with
the revision of the surface that issued the action. It makes no automatic
write retries. The host supplies `onError` for its own status display and
calls `dispose()` on navigation or logout. The mount is viewport-local
and leaves app admission, authentication and request-origin checks to its
owner. A changed snapshot replaces the current mounted surface. This adapter
does not carry an unfinished form across a changed snapshot.
