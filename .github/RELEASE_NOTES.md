# GoCertius MCP v2.1.3

A release for the n8n connector. **The MCP server is unchanged from 2.1.0**: nothing to do
for a server deployment — Docker image, npx or any MCP client.

## Changed in the n8n connector

**The connector has its own repository:**
[g-digital-by-Garrigues/n8n-nodes-gocertius](https://github.com/g-digital-by-Garrigues/n8n-nodes-gocertius).
The npm package is published from there from this version on. It keeps its name,
`@g-digital/n8n-nodes-gocertius`, so an installed node updates as usual.

Nothing changes in what the node does: same operations, same fields, same credential.
Some texts read better in n8n — the node description, the description of two
operations, and the documentation links, which now open the connector's own README.

## Upgrading the n8n connector

<!-- N8N_UPGRADE -->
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
