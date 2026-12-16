# GoCertius MCP v2.2.0

Dossier certification waits for its result over MCP, and the n8n connector loses a field
that never worked. **For the MCP server there is nothing to do**: the same 99 tools, the
same variables, the same Docker image and commands.

## Changed in the MCP server

**Certifying a dossier waits for the result.** `dossier_certify` and
`dossier_group_certify` used to return as soon as the platform accepted the call, and the
agent had to poll `dossier_get`. They now wait up to 45 seconds and return CERTIFIED, or
an error if the dossier went back to DRAFT. When the time runs out, the result says what
was last seen (CERTIFYING, or UNKNOWN) and the certification carries on. A client that
supports MCP Tasks gets them as tasks; any other client gets the outcome as the call's
own answer. After a server error from `dossier_group_certify`'s call, the tool checks
whether the dossier was created and says so, instead of advising a retry.

**Their descriptions tell a refused call from an outcome that is not known yet**, and say
what to do in each case.

**The repository's API skill for Claude Code (`gocertius-suite-api`) is 1.2.1**, up from
1.1.0. It documents the platform's event stream (Server-Sent Events): how to subscribe,
the events production sends and their payloads. It also says that a signature request
is finished at COMPLETED, not at FULLY_SIGNED.

## Changed in the n8n connector

**The File URL field is gone** from **Evidence → Create** and **Signature → Signature
Request Add Document**. Its description said the file would be downloaded and uploaded
for you. That is what the MCP server does, in its own code; the node sent the URL to the
API, which ignored it. The evidence or the document was registered and never received
its file, and a signature document left that way stays PENDING and blocks the activation.
To upload the file, PUT its exact bytes to the presigned URL the operation returns
(`uploadFileUrl`, or `URL` for a signature document) with an HTTP Request node, with the
header `x-amz-checksum-sha256` set to the base64 of the file's raw SHA-256 digest.

**Operations are named by their action under their resource.** Under Case File, "Create
Case File" is now "Create"; the same goes for Chat, Dossier, Dossier Evidence and Evidence, and "Login Session" is now
"Login". The actions list you see when adding a node keeps the full name ("Create case
file"), and saved workflows are not affected.

**Certify and Certify Dossier Group return at once, as before.** Only the MCP server
waits for the certificate. Their descriptions now say how to read the result: get the
dossier until its status is CERTIFIED (DRAFT means the certification failed).

**No description sends you to something the connector does not have.** Several texts
recommended a tool of the MCP server that is not an operation of the node; they now say
what to do in n8n.

**The icon follows n8n's light and dark themes.**

## Upgrading the n8n connector

<!-- N8N_UPGRADE -->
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
