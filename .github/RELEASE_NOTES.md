# GoCertius MCP v2.3.0

Over HTTP, the server now takes each caller's own user key. **Over stdio nothing changes**
(npx, or a client that launches the server as a command): the same 99 tools, the same
variables and commands. The n8n connector does not change.

## Changed in the MCP server

**Over HTTP, each caller sends its own user key.** In HTTP mode (`MCP_TRANSPORT=http`, the
mode the Docker image starts in) every request to `/mcp` carries
`Authorization: Bearer <your user key>`. The server exchanges the key with the platform for
a session, keeps that session until shortly before it expires, and runs the request with
it, so the server holds no credential of its own. Until now this mode accepted only a
session token: a client that had a user key got `401` on every request, and so did the
Docker image run with `-e MCP_AUTH_USER_KEY`.

- No header → `401`. A key the platform refuses (wrong, expired or revoked) → `401` with
  `invalid_token`. The platform unreachable during the exchange → `503`.
- The key never appears in the server's logs.
- A session token in the header still works as before, except with `MCP_HTTP_PUBLIC=true`:
  there it is refused unless token introspection or `MCP_ALLOW_UNVERIFIED_BEARER=true`
  covers it.
- `MCP_HTTP_PUBLIC=true` no longer needs token introspection to start, because the exchange
  verifies every key. It still needs `MCP_ALLOWED_ORIGINS` or `MCP_ALLOWED_HOSTS`.
- Over stdio the server signs in with `MCP_AUTH_USER_KEY`, as before.

To run the image as an HTTP service:

```bash
docker run --rm -p 127.0.0.1:8080:8080 gdigital/gocertius:2.3.0
```

and point the client at `http://127.0.0.1:8080/mcp` with that header.

**Over HTTP, cached results are kept per caller.** Two callers sending the same input to the
same tool within its idempotency window (60 seconds for write tools, 24 hours for the replay
of a long-running task) could get each other's result.

**`/healthz` reports the real version.** Under the Docker image and `npx` it said `0.0.1`.

**`session_login`'s error no longer says the server already retried three times**, which was
no longer true.

**The README no longer lists Smithery**, which closed its publishing on 31 October 2026.

## Changed in the n8n connector

Nothing: the same operations, fields and credential. Its version follows the server's.

## Upgrading the n8n connector

<!-- N8N_UPGRADE -->
### From 2.2.0

**Nothing to do.** Same operations, same fields, same credential: nothing in the connector
changed in this version.

### From 2.1.3

**Your credential does not change, and your workflows keep working.** One thing to check:

**The File URL field is gone** from **Evidence → Create** and **Signature → Signature
Request Add Document**. It never uploaded anything: the API ignored it, so the evidence
or the document was registered without its file, and a signature document left that way
stays PENDING and blocks the activation. If one of your workflows filled it in, the step
still runs and the value is no longer sent. Add an HTTP Request node after it that PUTs
the file's exact bytes to the URL the operation returns (`uploadFileUrl`, or `URL` for a
signature document), with the header `x-amz-checksum-sha256` set to the base64 of the
file's raw SHA-256 digest.

**Operations are named by their action under their resource**: under Case File, "Create
Case File" is now "Create", and the same for Chat, Dossier, Dossier Evidence and Evidence; "Login Session" is now "Login".
Nothing to change in your workflows.

**Certify and Certify Dossier Group return as soon as the platform accepts the call**, as
before: to know the result, get the dossier until its status is CERTIFIED (DRAFT means
the certification failed).

Some descriptions were reworded, and the icon follows the light and dark themes.

### From 2.1.2

**Nothing to do.** Same operations, same fields, same credential. A few descriptions
were reworded, and the documentation links on the node and on the credential now open
this README.

### From 2.1.1

**Nothing to do.** The node has two versions and n8n chooses between them for you:
a node already in one of your workflows stays on version 1, and a node you add from
now on is version 2. The only difference is **Case File → Delete Case File**: version
1 has it, version 2 does not offer it.

If one of your workflows had that operation, 2.1.0 and 2.1.1 showed the node as
invalid. From 2.1.2 it is valid again. The delete itself is still refused by
GoCertius — see "From 2.0.x" below — so that step fails when it runs, as it did in
2.0.0.

### From 2.1.0

**Nothing to do.** JSON fields you type into the node — list filter, order and page,
signature coordinates, the evidence IDs of a dossier, bulk receivers or participants —
now reach the API as JSON; in 2.1.0 a typed value was refused. Values written as
expressions keep working as before.

### From 2.0.x

**Nothing to do for your credential.**

**94 operations, up from 58.** The new **Signature** resource brings e-signature to
GoCertius: create a request, add documents and participants, place the signature
boxes, activate it, follow the signatories' progress, and download the signed document
and its certificate. It needs the signatures permit on your account; configurable
signing sequences and validators also depend on your company's plan.

**Case File → Delete Case File is no longer offered on new nodes.** GoCertius refuses
it to User Key credentials, which is the only kind this connector has used since
2.0.0, so it could not succeed. A node you already saved with it keeps the operation,
and GoCertius keeps refusing it. To delete a case file, use the GoCertius web app.

**Not in the connector, by design:** the one-call signature helper (it takes a file,
which this connector does not handle) and the two one-call notification helpers. Chain
the individual steps instead — every one of them is present.

### From 1.x

**If you already sign in with a User Key, there is nothing to do.** The credential type
has not changed — it keeps its name, and the **API Base URL** and **User Key** fields
keep theirs along with the values you already stored.

**If you sign in with an e-mail and password, that pair is gone.** Password sign-in now
requires 2FA / biometric verification, which cannot complete in an unattended workflow,
so no version of this connector can keep it working. Open the **GoCertius API**
credential, fill in **User Key**, and save. Editing the credential in place is enough:
you do not need to delete it, and you do not need to touch the nodes that use it.
Both fields are required:

| Field | Value |
|---|---|
| **API Base URL** | The GoCertius API root you connect to. |
| **User Key** | Your long-lived user key. Replaces the e-mail/password pair. |
<!-- /N8N_UPGRADE -->
