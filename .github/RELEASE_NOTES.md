# GoCertius MCP v3.1.0

You can finish the upload of an evidence whose file never arrived. One new tool, 100 in all;
the other tools, their inputs and the variables are the same.

## New tool

**`evidence_upload_url_create`** finishes an evidence that is registered and has no file yet,
because its upload URL expired or the upload was cut short. With `file`, it uploads the file.
Without it, it returns a new URL for you to upload to. It takes only the file whose hash the
evidence was registered with.

Before, that evidence stayed `IN_PROCESS`, and a group sealed with it stayed `CLOSING`.

## Check if you limit files

**`evidence_create` and `evidence_upload` now respect `MCP_FILE_MAX_BYTES`,
`MCP_FILE_URL_ALLOWED_HOSTS` and `MCP_FILE_ALLOWED_ROOTS`.** They ignored them. If you set any of
the three, files that went through before may be refused. If you set none, nothing changes.

## Changed in the MCP server

**`evidence_create` with `fileUrl` checks the file first.** If it does not match `hash`, nothing
is registered. Before, the evidence was left registered without its file.

**If an upload fails after registering**, the error gives the evidence's id and how to finish it.

**A repeated call no longer hides a change.** The server answers an identical call within 60
seconds with the saved result. Setting a value to A, to B and back to A left it in B and
answered OK. Now the third call runs. An immediate retry still does not run twice, and a
saved result says that it is one.

**Only network failures are called "transient".** Other errors no longer invite the agent to
retry the same call.

**The server states its real version** when a client connects. It said `1.0.0`.

**Over HTTP** (`MCP_TRANSPORT=http`, the mode the Docker image starts in), requests from the web
origins of the main AI platforms, automation tools and MCP directories are accepted without
configuration. Any other origin is still refused unless you list it in
`MCP_ALLOWED_ORIGINS`.

```bash
docker run --rm -p 127.0.0.1:8080:8080 gdigital/gocertius:3.1.0
```

## Changed in the n8n connector

One new operation, **Evidence → Create Evidence Upload Url**, and clearer descriptions. Same credential.

## Upgrading the n8n connector

<!-- N8N_UPGRADE -->
### From 3.0.0

**Nothing to do.** Your credential and your workflows keep working.

**New operation: Evidence → Create Evidence Upload Url.** It gives a new upload URL for an
evidence that is already registered and whose file never arrived. Use the file name and the
hash the evidence was registered with, and add an HTTP Request node after it that PUTs the
file's exact bytes to `uploadFileUrl`, with the header `x-amz-checksum-sha256` set to the base64 of
the file's raw SHA-256 digest. A different file is refused at the upload.

**Some ID fields said that the node fills them in, and it does not.** Their descriptions now
ask you for the ID. What the operations do has not changed.

### From 2.3.0

**Check the nodes that create an evidence group.** The evidence type now offers only
**File**. **Photo**, **Video** and **Web Plugin** are gone: that evidence has to be captured
in the GoCertius app or plugin. If one of your nodes has one of those three, open it, choose
**File** and save. **File** takes any file, images and videos included.

If none of your nodes uses them, there is nothing to do. The credential and the operations do
not change.

### From 2.2.0

The same as from 2.3.0: nothing else changed in the connector.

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
