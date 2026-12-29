// GoCertius node for n8n — @g-digital/n8n-nodes-gocertius 3.1.0. Generated file: do not edit by hand.
// The node calls the GoCertius REST API directly — via fetch() for session/token
// auth, and via n8n's httpRequestWithAuthentication for the OAuth2 service-account style.
// Operations: evidence_create, evidence_upload_url_create, evidence_list, evidence_seal, evidence_get, evidence_group_create, evidence_group_list, evidence_group_get, evidence_group_update, evidence_group_delete, evidence_download_url, evidence_update, evidence_delete, dossier_create, dossier_update, dossier_certify, dossier_list, dossier_list_by_user, dossier_get, dossier_template_list, dossier_preview, dossier_document_url, dossier_package_url, dossier_visibility, dossier_delete, dossier_group_certify, dossier_evidence_link, dossier_evidence_list_to_link, dossier_evidence_list, dossier_evidence_list_by_dossier, dossier_evidence_get, dossier_evidence_delete, notification_document_add, notification_request_create, notification_request_send, notification_request_status, notification_receiver_add, notification_certificate_get, notification_request_list, notification_request_update, notification_request_delete, notification_request_duplicate, notification_request_case_file_move, notification_receiver_list, notification_receiver_update, notification_receiver_delete, notification_receiver_add_bulk, notification_receiver_invalid_purge, notification_document_list, notification_document_delete, notification_document_download_url, notification_certificate_list, notification_certificate_document_url, notification_certificate_package_url, case_file_create, case_file_list, case_file_get, case_file_update, chat_create, chat_get, chat_invitation_url, chat_certificate_create, chat_certificate_get, chat_list, chat_message_list, chat_participant_list, session_login, profile_get, signature_group_create, signature_group_list, signature_request_create, signature_request_get, signature_request_cancel, signature_request_add_document, signature_document_list, signature_document_signatory_list, signature_document_observer_list, signature_signatory_progress_list, signature_participant_create, signature_participant_add_bulk, signature_participant_list, signature_participant_update, signature_participant_delete, signature_participant_invalid_purge, assign_validator_to_signatory, signature_validator_list, signature_validator_unassign, activate_signature_request, signature_coordinate_set, signature_certificate_get, signature_request_list, signature_document_signed_url, signature_certificate_package_url, signature_request_resend, signature_request_close
// Retired operations, kept on the node versions that had them: case_file_delete (up to v1)

import { randomUUID } from 'node:crypto';
import {
  IDataObject,
  IExecuteFunctions,
  INodeExecutionData,
  INodeType,
  INodeTypeDescription,
  JsonObject,
  NodeApiError,
  NodeConnectionTypes,
  NodeOperationError,
  ICredentialsDecrypted,
  ICredentialTestFunctions,
  INodeCredentialTestResult,
} from 'n8n-workflow';

export class Gocertius implements INodeType {
  description: INodeTypeDescription = {
    displayName: 'GoCertius',
    name: 'gocertius',
    group: ['transform'],
    version: [1, 2],
    defaultVersion: 2,
    icon: { light: 'file:icon.svg', dark: 'file:icon.dark.svg' },
    usableAsTool: true,
    description: "GoCertius: evidence, simple and two-factor advanced e-signature, dossiers, notifications, chats.",
    subtitle: '={{$parameter["operation"]}}',
    defaults: { name: 'GoCertius' },
    inputs: [NodeConnectionTypes.Main],
    outputs: [NodeConnectionTypes.Main],
    credentials: [{ name: 'gocertiusApi', required: true, testedBy: 'testAuth' }],
    properties: [
      {
        displayName: 'Resource',
        name: 'resource',
        type: 'options',
        noDataExpression: true,
        options: [
          { name: "Case File", value: 'caseFile' },
          { name: "Chat", value: 'chat' },
          { name: "Dossier", value: 'dossier' },
          { name: "Dossier Evidence", value: 'dossierEvidence' },
          { name: "Evidence", value: 'evidence' },
          { name: "Notification", value: 'notification' },
          { name: "Session", value: 'session' },
          { name: "Signature", value: 'signature' },
        ],
        default: 'caseFile',
      },
      {
        displayName: 'Operation',
        name: 'operation',
        type: 'options',
        noDataExpression: true,
        displayOptions: { show: { '@version': [1], resource: ['caseFile'] } },
        options: [
          {
            name: "Create",
            value: 'case_file_create',
            description: "Creates a case file, the top-level container for evidence, signatures, notifications, dossiers and chats. Generate a UUID v4 for `ID`: the API returns no body, so that `ID` IS the caseFileId later calls need. For `useCaseId` use the General use case `063a016a-1d62-4b7b-a24f-7cf4d1d289bf` unless a specific one is required; it must be enabled for your company.",
            action: 'Create case file',
          },
          {
            name: "Delete",
            value: 'case_file_delete',
            description: "Deletes a case file and everything filed inside it — evidence groups, dossiers, notifications and their certificates. Irreversible, with no confirmation step and no recycle bin. Requires: caseFileId. Returns no body (HTTP 204); confirm with case_file_list. Do not call it to 'clean up' unless the user asked for that case file to be destroyed.",
            action: 'Delete case file',
          },
          {
            name: "Get",
            value: 'case_file_get',
            description: "Retrieves details of a specific case file. Requires: caseFileId. Use to verify a case file exists before creating evidence groups, dossiers, or notifications.",
            action: 'Get case file',
          },
          {
            name: "List",
            value: 'case_file_list',
            description: "Lists all case files in your GoCertius account. Pass userId (from session_login or profile_get) to scope results to your account. Returns paginated list with IDs, names, and status.",
            action: 'List case file',
          },
          {
            name: "Update",
            value: 'case_file_update',
            description: "Renames a case file or changes its reference, description or status (OPEN or CLOSED). Every field is optional: send only what changes. A CLOSED case file refuses new evidence groups and evidences (evidence_group_create, evidence_create) until it is set back to OPEN. Needs the editor role or higher on the case file; the user's personal case file cannot be updated (403). Requires: case_file_create → caseFileId. Returns no body; confirm with case_file_get.",
            action: 'Update case file',
          },
        ],
        default: 'case_file_create',
      },
      {
        displayName: 'Operation',
        name: 'operation',
        type: 'options',
        noDataExpression: true,
        displayOptions: { show: { '@version': [2], resource: ['caseFile'] } },
        options: [
          {
            name: "Create",
            value: 'case_file_create',
            description: "Creates a case file, the top-level container for evidence, signatures, notifications, dossiers and chats. Generate a UUID v4 for `ID`: the API returns no body, so that `ID` IS the caseFileId later calls need. For `useCaseId` use the General use case `063a016a-1d62-4b7b-a24f-7cf4d1d289bf` unless a specific one is required; it must be enabled for your company.",
            action: 'Create case file',
          },
          {
            name: "Get",
            value: 'case_file_get',
            description: "Retrieves details of a specific case file. Requires: caseFileId. Use to verify a case file exists before creating evidence groups, dossiers, or notifications.",
            action: 'Get case file',
          },
          {
            name: "List",
            value: 'case_file_list',
            description: "Lists all case files in your GoCertius account. Pass userId (from session_login or profile_get) to scope results to your account. Returns paginated list with IDs, names, and status.",
            action: 'List case file',
          },
          {
            name: "Update",
            value: 'case_file_update',
            description: "Renames a case file or changes its reference, description or status (OPEN or CLOSED). Every field is optional: send only what changes. A CLOSED case file refuses new evidence groups and evidences (evidence_group_create, evidence_create) until it is set back to OPEN. Needs the editor role or higher on the case file; the user's personal case file cannot be updated (403). Requires: case_file_create → caseFileId. Returns no body; confirm with case_file_get.",
            action: 'Update case file',
          },
        ],
        default: 'case_file_create',
      },
      {
        displayName: 'Operation',
        name: 'operation',
        type: 'options',
        noDataExpression: true,
        displayOptions: { show: { resource: ['chat'] } },
        options: [
          {
            name: "Chat Invitation Url",
            value: 'chat_invitation_url',
            description: "Returns the Telegram invitation URL for a certified chat. Requires: chat_create → chatId and the personal caseFileId. Do not call while chat_get still shows status `creating`; wait until the chat is registered/active, otherwise the API can answer Chat not found. Share the returned invitationUrl with participants so they can join the certified channel.",
            action: 'Chat invitation url',
          },
          {
            name: "Create",
            value: 'chat_create',
            description: "Creates a certified chat channel (Telegram). IMPORTANT: Chats can only be created in the user's personal case file (created automatically when the GoCertius account was opened). Do not use a manually created case file — its ID is defaultCaseFileId in profile_get. Generate a UUID v4 for `ID`. Set service to Telegram. Returns immediately and the chat may start in status `creating`; call chat_get and wait until it is registered/active before requesting the invitation URL or certificates.",
            action: 'Create chat',
          },
          {
            name: "Create Chat Certificate",
            value: 'chat_certificate_create',
            description: "Creates a certificate of a range of messages from a certified chat. Requires: chat_create → chatId, personal caseFileId, chat_get → registeredAt, and messages already present in the Telegram channel. Generate a UUID v4 for `ID`. Do not use createdAt as a substitute for registeredAt; if registeredAt is missing, the chat is not ready to certify. Specify chatMessagesFrom and chatMessagesTo as ISO timestamps: chatMessagesFrom at or after registeredAt (else 422) and before chatMessagesTo; a future chatMessagesTo is cut to the current time. ASYNC: poll chat_certificate_get until status === CERTIFIED.",
            action: 'Create chat certificate',
          },
          {
            name: "Get",
            value: 'chat_get',
            description: "Retrieves details of a certified chat. Requires: personal caseFileId and chat_create → chatId. Returns status, participants, and registeredAt timestamp. After chat_create, poll chat_get until status is active/registered and registeredAt is present; createdAt is not enough for certificate creation.",
            action: 'Get chat',
          },
          {
            name: "Get Chat Certificate",
            value: 'chat_certificate_get',
            description: "Retrieves a chat certificate: status, code, name, the certified message range (chatMessagesFrom/To), validity dates and certifiedAt. Requires: chat_certificate_create → ID, chatId and the chat's caseFileId. CERTIFYING → CERTIFIED, or back to DRAFT if certification fails (then create a new one with chat_certificate_create); poll this tool until CERTIFIED or DRAFT. When CERTIFIED the response also carries documentUrl.",
            action: 'Get chat certificate',
          },
          {
            name: "List",
            value: 'chat_list',
            description: "Lists the certified chats of one case file. Requires: case_file_create → caseFileId (chats live in the user's personal case file). Optional filters: filter.search (free text), filter.service (Telegram), filter.status, filter.createdFrom and filter.createdUntil (creation-date range, ISO 8601), filter.ID (one chat's ID). Status: creating — just created, waiting for the messaging platform to confirm it; until then its messages, participants, invitation URL and certificates answer 404; active — confirmed and usable; inactive — defined by the API but not set by the current platform version. order.title or order.createdAt sorts ASC or DESC; page.number (from 1) and page.size (up to 100, default 20) paginate. Returns { data, meta }; use an item's ID as chatId in chat_get, chat_message_list and chat_certificate_create.",
            action: 'List chat',
          },
          {
            name: "List Chat Message",
            value: 'chat_message_list',
            description: "Lists the messages the GoCertius bot recorded in one chat, so you can pick the range to certify. Requires: case_file_create → caseFileId and chat_list or chat_create → chatId. Optional filters: filter.writtenFrom and filter.writtenTo (ISO 8601 date-time); order.writtenAt sorts ASC or DESC; page.number and page.size (up to 100) paginate. Returns { data, meta }. Then call chat_certificate_create with chatMessagesFrom at or after the chat's registeredAt (see chat_get).",
            action: 'List chat message',
          },
          {
            name: "List Chat Participant",
            value: 'chat_participant_list',
            description: "Lists the participants of one chat. Requires: case_file_create → caseFileId and chat_list or chat_create → chatId. Optional filter.ID narrows to one participant; page.number and page.size (up to 100) paginate. Returns { data, meta }. Use it to confirm who joined the Telegram group before certifying the conversation with chat_certificate_create.",
            action: 'List chat participant',
          },
        ],
        default: 'chat_invitation_url',
      },
      {
        displayName: 'Operation',
        name: 'operation',
        type: 'options',
        noDataExpression: true,
        displayOptions: { show: { resource: ['dossier'] } },
        options: [
          {
            name: "Certify",
            value: 'dossier_certify',
            description: "Certifies a DRAFT dossier, generating its certificate (403 if not DRAFT; also 403 if you are not the dossier's owner or lack the editor role on the case file). Requires: dossierId, caseFileId, and at least one evidence linked with dossier_evidence_link, all COMPLETED and no more than the platform's maximum, else 409. The dossier goes DRAFT → CERTIFYING → CERTIFIED within seconds, or back to DRAFT if certification fails. Read the result: status CERTIFIED means it is done, so download with dossier_document_url; an error saying the dossier is back in DRAFT means certification failed, and the call can be repeated; any other error means the call was refused: fix the cause before calling it again; any other answer means the outcome is not known yet, so poll dossier_get until CERTIFIED (DRAFT there means it failed) and do not certify again meanwhile. For one evidence group, dossier_group_certify creates and certifies in one call.",
            action: 'Certify dossier',
          },
          {
            name: "Certify Dossier Group",
            value: 'dossier_group_certify',
            description: "Creates AND certifies a dossier from ONE evidence group in one call (express path). Requires: case_file_create → caseFileId, evidence_group_create → evidenceGroupId. Generate a UUID v4 for `ID`: the API returns no body, so that `ID` IS the dossierId. Without evidenceIds it certifies the group's relevant evidences: evidences are created relevant, so all of them unless evidence_update set relevant=false. Only COMPLETED evidences are certified: any other (still processing, or an ID not in the group) is left out without an error, and it answers 409 only if none remains, so call it once every evidence is COMPLETED. The API does not require the group to be sealed, but sealing it first (evidence_seal) is advised. On GoCertius the evidence files are not embedded in the certificate. The dossier goes CERTIFYING → CERTIFIED within seconds, or to DRAFT if certification fails. Read the result: status CERTIFIED means it is done, so download with dossier_document_url; an error saying the dossier is back in DRAFT means certification failed: certify it again with dossier_certify, with that ID as dossierId; any other error means the call was refused and, unless the error says a dossier with that ID exists, nothing was created: fix the cause and call it again with the same ID; any other answer means the outcome is not known yet, so poll dossier_get until CERTIFIED (DRAFT there means it failed) and do not call this tool again meanwhile. For several groups use dossier_create, dossier_evidence_link and dossier_certify.",
            action: 'Certify dossier group',
          },
          {
            name: "Create",
            value: 'dossier_create',
            description: "Creates a DRAFT dossier, whose certificate (a PDF) covers the evidences you link to it. Requires: case_file_create → caseFileId. Generate a UUID v4 for `ID`: the API returns no body, so that `ID` IS the dossierId. Then link evidence with dossier_evidence_link (every linked evidence must be COMPLETED; the API does not require its group to be sealed, but sealing it first (evidence_seal) is advised) and certify with dossier_certify. For one evidence group, dossier_group_certify does all three in one call.",
            action: 'Create dossier',
          },
          {
            name: "Delete",
            value: 'dossier_delete',
            description: "Deletes a dossier. Available in DRAFT status (to discard before certification) or in CERTIFIED status (to permanently remove the certified dossier; anyone outside who had asked for its withdrawal is emailed that it was accepted). Irreversible. Requires: caseFileId and dossierId.",
            action: 'Delete dossier',
          },
          {
            name: "Dossier Document Url",
            value: 'dossier_document_url',
            description: "Returns the download URL for the certified dossier PDF. Requires: dossier_certify (CERTIFIED status), caseFileId, dossierId.",
            action: 'Dossier document url',
          },
          {
            name: "Dossier List By User",
            value: 'dossier_list_by_user',
            description: "Lists every dossier belonging to a user, across all of their case files. Requires: userId (from session_login or profile_get). Use this when you do not know which case file a dossier is in; use dossier_list when you already have a caseFileId. Supports filter, order and page. Returns { data, meta.totalElements }.",
            action: 'Dossier list by user',
          },
          {
            name: "Dossier Package Url",
            value: 'dossier_package_url',
            description: "Returns the download URL for the full dossier package (PDF + evidence files). Requires: dossier_certify (CERTIFIED status), caseFileId, dossierId.",
            action: 'Dossier package url',
          },
          {
            name: "Dossier Visibility",
            value: 'dossier_visibility',
            description: "Updates the visibility (public/private) of a certified dossier. Anyone outside who has asked for the dossier to be withdrawn is emailed the answer: RECALLED accepts the request, ACCESSIBLE denies it. Requires: dossier_certify (CERTIFIED status), caseFileId, dossierId.",
            action: 'Dossier visibility',
          },
          {
            name: "Get",
            value: 'dossier_get',
            description: "Retrieves the full details of a specific dossier including status, linked evidence, and download URLs. Use to check current state or get certificate download URLs after CERTIFIED. Requires: caseFileId and dossierId.",
            action: 'Get dossier',
          },
          {
            name: "List",
            value: 'dossier_list',
            description: "Lists all dossiers in a case file with their status and metadata. Use to find an existing dossierId or monitor certification progress. Requires: caseFileId. Returns paginated list with IDs, names, status, and creation dates.",
            action: 'List dossier',
          },
          {
            name: "List Dossier Template",
            value: 'dossier_template_list',
            description: "Lists available dossier templates. No prerequisites. Returns template IDs and their translations per language. Use the returned ID as dossierTemplateId in dossier_create.",
            action: 'List dossier template',
          },
          {
            name: "Preview",
            value: 'dossier_preview',
            description: "Returns an HTML preview URL of a dossier before certification. Requires: caseFileId and dossierId.",
            action: 'Preview dossier',
          },
          {
            name: "Update",
            value: 'dossier_update',
            description: "Updates the metadata of an existing dossier (name, template fields, expiry). Requires: dossier_create → dossierId, caseFileId. Only available while dossier is in DRAFT status.",
            action: 'Update dossier',
          },
        ],
        default: 'dossier_certify',
      },
      {
        displayName: 'Operation',
        name: 'operation',
        type: 'options',
        noDataExpression: true,
        displayOptions: { show: { resource: ['dossierEvidence'] } },
        options: [
          {
            name: "Delete",
            value: 'dossier_evidence_delete',
            description: "Removes an evidence item from a dossier. Only available while dossier is in DRAFT status. Requires: caseFileId, dossierId, evidenceId.",
            action: 'Delete dossier evidence',
          },
          {
            name: "Dossier Evidence List By Dossier",
            value: 'dossier_evidence_list_by_dossier',
            description: "Lists every evidence item linked to a dossier, across all of its evidence groups. Requires: caseFileId and dossierId. This is the dossier-wide view; dossier_evidence_list is the narrower per-group one and additionally needs a dossierEvidenceGroupId. Supports filter, order and page. Returns { data, meta.totalElements }.",
            action: 'Dossier evidence list by dossier',
          },
          {
            name: "Dossier Evidence List To Link",
            value: 'dossier_evidence_list_to_link',
            description: "Lists the evidences that can be linked to a dossier: COMPLETED evidences of the case file (capture-metadata records excluded), whatever their group's status; already-linked ones come back flagged as linked. Requires: caseFileId and dossierId.",
            action: 'Dossier evidence list to link',
          },
          {
            name: "Get",
            value: 'dossier_evidence_get',
            description: "Retrieves details of a specific evidence item linked to a dossier. Requires: caseFileId, dossierId, evidenceId.",
            action: 'Get dossier evidence',
          },
          {
            name: "Link",
            value: 'dossier_evidence_link',
            description: "Links evidence to a DRAFT dossier. Requires: dossier_create → dossierId, caseFileId. caseFileToLinkId is the case file holding the evidence (often caseFileId); call once per such case file. Every ID in `IDs` must be evidence of that case file (else 403; also 403 if you are not the dossier's owner or lack the editor role on the case file); already-linked IDs are skipped. Certifying needs every linked evidence COMPLETED: dossier_evidence_list_to_link lists those. The API does not require the evidence group to be sealed, but sealing it first (evidence_seal) is advised. Then call dossier_certify. For one evidence group, dossier_group_certify creates and certifies in one call.",
            action: 'Link dossier evidence',
          },
          {
            name: "List",
            value: 'dossier_evidence_list',
            description: "Lists the evidence items linked to ONE evidence group of a dossier. Requires: caseFileId, dossierId AND dossierEvidenceGroupId — all three are mandatory. For every evidence item in the dossier regardless of group, use dossier_evidence_list_by_dossier instead. Supports filter, order and page.",
            action: 'List dossier evidence',
          },
        ],
        default: 'dossier_evidence_delete',
      },
      {
        displayName: 'Operation',
        name: 'operation',
        type: 'options',
        noDataExpression: true,
        displayOptions: { show: { resource: ['evidence'] } },
        options: [
          {
            name: "Create",
            value: 'evidence_create',
            description: "Registers a NEW evidence record in an evidence group. Requires: evidence_group_create → evidenceGroupId (a FILE group), case_file_create → caseFileId. Generate a UUID v4 for `ID`; compute the file's SHA-256 hex hash BEFORE calling. INTERNAL (default custodyType): the response returns uploadFileUrl, a presigned S3 URL that expires. PUT the exact bytes to it with header x-amz-checksum-sha256 set to the raw SHA-256 digest in base64 (not the hex), verify with evidence_get/evidence_list, and ONLY THEN call evidence_seal. If the URL expired or the upload failed, finish it with evidence_upload_url_create: do not register it again. EXTERNAL registers the hash only; use it only on purpose. WARNING: {code:'EvidenceCreateError'} can come back even when the evidence WAS persisted: check evidence_list before retrying, and never reuse an ID whose outcome is unknown.",
            action: 'Create evidence',
          },
          {
            name: "Create Evidence Group",
            value: 'evidence_group_create',
            description: "Creates an evidence group inside a case file. Requires: case_file_create → caseFileId. Generate a UUID v4 for `ID`. Set evidenceType to FILE, for any file, images and videos included. Returns evidenceGroupId. One group can contain multiple evidence records.",
            action: 'Create evidence group',
          },
          {
            name: "Create Evidence Upload Url",
            value: 'evidence_upload_url_create',
            description: "Finishes the upload of an evidence that is already registered and has no file yet: its uploadFileUrl expired, or the upload was cut short. Requires: the evidence's ID, evidenceGroupId and caseFileId, and the fileName and SHA-256 hex hash it was registered with (evidence_get shows them). Returns a new uploadFileUrl and its expiration: PUT the exact bytes there with header x-amz-checksum-sha256 = base64 of the same SHA-256. It does not change the registered hash: for another file, evidence_delete this one and register a new one. Then poll evidence_get until COMPLETED. A group left CLOSING because this file never arrived closes once it does.",
            action: 'Create evidence upload url',
          },
          {
            name: "Delete",
            value: 'evidence_delete',
            description: "Deletes one evidence (a logical delete). Irreversible from this connector. The platform allows it only when the evidence is COMPLETED, is still waiting for its file (INTERNAL custody, bytes not uploaded yet), or a required timestamp ended in ERROR; it refuses while the evidence is being processed and when it is under, or entering, qualified archiving. Requires: case_file_create → caseFileId, evidence_group_create → evidenceGroupId, and evidence_create → evidenceId passed as ID. Returns no body.",
            action: 'Delete evidence',
          },
          {
            name: "Delete Evidence Group",
            value: 'evidence_group_delete',
            description: "Deletes (discards) an evidence group. Irreversible. The platform refuses it when the group is CLOSING or already discarded, when the group is OPEN and any of its evidences is COMPLETED, and when the group is CLOSED (sealed) and holds no evidence at all or any evidence other than capture-metadata records: in practice neither a sealed group with real evidence nor an empty sealed group can be deleted. When it succeeds, the group's evidences go with it. Requires: case_file_create → caseFileId and evidence_group_create → evidenceGroupId, passed as ID. Returns no body.",
            action: 'Delete evidence group',
          },
          {
            name: "Evidence Download Url",
            value: 'evidence_download_url',
            description: "Returns a download URL for the file of one evidence, in the field downloadFileUrl. Requires: case_file_create → caseFileId, evidence_group_create → evidenceGroupId, and evidence_create → evidenceId passed as ID; the evidence must belong to that case file. Use it to hand the certified file back to your user.",
            action: 'Evidence download url',
          },
          {
            name: "Get",
            value: 'evidence_get',
            description: "Retrieves a specific evidence record. Requires: evidence_create → evidenceId, evidence_group_create → evidenceGroupId, case_file_create → caseFileId. Returns status (COMPLETED, IN_PROCESS or ERROR), hash, and tspTimestamp when certified.",
            action: 'Get evidence',
          },
          {
            name: "Get Evidence Group",
            value: 'evidence_group_get',
            description: "Reads one evidence group: name, description, type, status (OPEN, CLOSING or CLOSED), evidenceStats and who created it. Requires: case_file_create → caseFileId and evidence_group_create → evidenceGroupId, passed as ID. Use it to check whether a group is already sealed before linking it to a dossier or before trying evidence_group_delete.",
            action: 'Get evidence group',
          },
          {
            name: "List",
            value: 'evidence_list',
            description: "Lists all evidence records in a specific evidence group. Use to review uploaded documents before sealing the group, or to find a specific evidenceId. Requires: caseFileId and evidenceGroupId. Returns paginated list with IDs, titles, status, and timestamps.",
            action: 'List evidence',
          },
          {
            name: "List Evidence Group",
            value: 'evidence_group_list',
            description: "Lists all evidence groups in a case file with their current status (OPEN, CLOSING, CLOSED). Use to find an existing group or check which groups are ready for sealing. Requires: caseFileId.",
            action: 'List evidence group',
          },
          {
            name: "Seal",
            value: 'evidence_seal',
            description: "Seals (closes) an evidence group. Requires: caseFileId, evidenceGroupId, and EVERY evidence in the group COMPLETED: check evidence_list first. Sealed with one still IN_PROCESS, the group stays CLOSING until that one completes, and for ever if its file never arrives: finish it with evidence_upload_url_create, or evidence_delete it before sealing. Set evidencesCount to the number of evidences in the group. ASYNC: the group goes OPEN → CLOSING → CLOSED; poll evidence_group_list until CLOSED, then use dossier_group_certify or dossier_evidence_link.",
            action: 'Seal evidence',
          },
          {
            name: "Update",
            value: 'evidence_update',
            description: "Changes the title of one evidence, or its relevant flag. Evidences are created relevant (true); set relevant=false to leave one out of dossier_group_certify called without evidenceIds, which certifies only the group's relevant evidences. Requires: case_file_create → caseFileId, evidence_group_create → evidenceGroupId, and evidence_create → evidenceId passed as ID; title and relevant are both optional. Returns no body; confirm with evidence_get, which shows relevant.",
            action: 'Update evidence',
          },
          {
            name: "Update Evidence Group",
            value: 'evidence_group_update',
            description: "Renames an evidence group or changes its description. Requires: case_file_create → caseFileId, evidence_group_create → evidenceGroupId passed as ID, and name (required even when unchanged); description is optional. Returns no body; confirm with evidence_group_get.",
            action: 'Update evidence group',
          },
        ],
        default: 'evidence_create',
      },
      {
        displayName: 'Operation',
        name: 'operation',
        type: 'options',
        noDataExpression: true,
        displayOptions: { show: { resource: ['notification'] } },
        options: [
          {
            name: "Add Notification Document",
            value: 'notification_document_add',
            description: 'Attaches a document to a notification. Two steps: this call registers the file and returns { URL }, a presigned upload URL, and you then PUT the raw bytes to that URL with an x-amz-checksum-sha256 header. Generate a UUID v4 for `ID`, and compute the file\'s SHA-256 hex hash BEFORE calling — it goes in `hash`. ORDER MATTERS AND GETTING IT WRONG FAILS THE SEND: add every document BEFORE adding recipients, and wait until each document reaches READY_TO_SEND (poll notification_document_list; roughly 8 seconds) before calling notification_request_send. Attaching after recipients, or sending while a document is still PENDING, returns 409/404 NOTIFICATION_NOT_FOUND. The maximum number of attachments is a per-subscription setting rather than a fixed API limit, so do not assume a number. Attachments can be bundled into the delivery certificate — see notification_certificate_package_url.',
            action: 'Add notification document',
          },
          {
            name: "Add Notification Receiver",
            value: 'notification_receiver_add',
            description: "Adds a recipient to a notification request. Requires: notification_request_create → notificationRequestId, case_file_create → caseFileId. The `ID` can be a UUID v4 or custom string (e.g. your internal user ID). Returns receiverId — save it for notification_certificate_get. Delivery is by email always; set sendWaUrl for a WhatsApp link, sendSmsUrl for an RCS/SMS link (the channel negotiates: RCS where the handset supports it, SMS otherwise), and otpRequired to challenge the recipient with a one-time code. Any of those three needs phonePrefix (with the +) and phoneNumber. Add all receivers before calling notification_request_send — but if the notification has attachments, add those FIRST (see notification_document_add).",
            action: 'Add notification receiver',
          },
          {
            name: "Create Notification Request",
            value: 'notification_request_create',
            description: "Creates a certified notification request. Requires: case_file_create → caseFileId. Generate a UUID v4 for `ID`. Set language to en_GB or es_ES. Returns notificationRequestId. Add at least one receiver with notification_receiver_add before sending. IMPORTANT: The `content` field must be valid HTML — plain text without HTML tags will not render on the recipient landing page. Only the following HTML formats are supported: paragraphs (<p>), bold (<strong>), italic (<em>), unordered lists (<ul><li>), ordered lists (<ol><li>). Do not use other HTML tags or CSS. Avoid special typographic characters (em dashes, smart quotes) in `subject`; use standard ASCII equivalents (hyphen, straight quotes) instead.",
            action: 'Create notification request',
          },
          {
            name: "Delete Notification Document",
            value: 'notification_document_delete',
            description: "Removes an attachment from a notification. Requires documentId (from notification_document_list), notificationRequestId and caseFileId.",
            action: 'Delete notification document',
          },
          {
            name: "Delete Notification Receiver",
            value: 'notification_receiver_delete',
            description: "Removes a recipient from a notification. Requires receiverId, notificationRequestId and caseFileId. To remove every address the platform rejected in one call, use notification_receiver_invalid_purge rather than deleting them one by one.",
            action: 'Delete notification receiver',
          },
          {
            name: "Delete Notification Request",
            value: 'notification_request_delete',
            description: "Deletes a notification. Requires notificationRequestId and caseFileId. There is no undo. TESTED: once the notification has been sent the API rejects this with 403 Forbidden — a sent notification is delivery evidence and cannot be removed. If you only want it filed elsewhere, use notification_request_case_file_move instead.",
            action: 'Delete notification request',
          },
          {
            name: "Get Notification Certificate",
            value: 'notification_certificate_get',
            description: "Creates or retrieves the delivery certificate for ONE receiver. Requires: notification_request_send, notification_receiver_add → receiverId, notificationRequestId, caseFileId. 403 while the notification is DRAFT or that receiver is still READY_TO_SEND (see notification_receiver_list). Generate a UUID v4 for `ID` once and reuse it when polling: the tool returns the existing certificate with that ID instead of creating a duplicate. CERTIFYING → CERTIFIED; poll until CERTIFIED, when documentUrl is included. partial: true means it was issued before the receiver READ (NO_RESPONSE type) or ANSWERED (other types); for the final one, call again with a new ID once it has.",
            action: 'Get notification certificate',
          },
          {
            name: "List Notification Certificate",
            value: 'notification_certificate_list',
            description: "Lists the delivery certificates already generated for one recipient, so you can reuse one instead of generating a duplicate. Requires receiverId, notificationRequestId and caseFileId. Returns per certificate: ID, status (DRAFT, CERTIFYING, CERTIFIED), language, createdAt, certifiedAt, `partial` — whether it is an intermediate certificate issued before the recipient finished responding — and `embeddedDocuments`. Do not read `embeddedDocuments` as \"the package contains the attachments\": in a tested run it was false on a notification that had an attachment, and notification_certificate_package_url still returned a ZIP carrying that attachment. Once a certificate is CERTIFIED, download it with notification_certificate_document_url (the certificate alone) or notification_certificate_package_url (a ZIP that also carries the attachments).",
            action: 'List notification certificate',
          },
          {
            name: "List Notification Document",
            value: 'notification_document_list',
            description: "Lists the documents attached to a notification with their processing status, and it is what you poll after notification_document_add: a newly registered document starts at PENDING and reaches READY_TO_SEND in roughly 8 seconds. Calling notification_request_send while any document is still PENDING fails with 409/404 NOTIFICATION_NOT_FOUND. Poll with a bounded retry — every few seconds, a dozen attempts at most. Requires notificationRequestId and caseFileId. Paginated.",
            action: 'List notification document',
          },
          {
            name: "List Notification Receiver",
            value: 'notification_receiver_list',
            description: "Lists a notification's recipients with their individual delivery state. Returns per recipient: ID, firstName, lastName, email, phonePrefix/phoneNumber, status (INVALID, READY_TO_SEND, SENT, READ, ANSWERED, ERROR), statusUpdatedAt, `answer` once they respond, emailBounced, and validationError (TAKEN, IS_DEFINED, IS_INVALID) for a rejected address. Worth calling before notification_request_send to see whether any address came back INVALID, and after sending to see who read or answered. Also the way to recover a receiverId for notification_certificate_get. Paginated; filterable by ID.",
            action: 'List notification receiver',
          },
          {
            name: "List Notification Request",
            value: 'notification_request_list',
            description: "Lists the certified notifications visible to a user. Requires userId (from session_login or profile_get) — this listing is user-scoped, not case-file-scoped, so it spans every case file unless you filter. Use this to recover a notificationRequestId you no longer have; it is the only way to find one. Returns per notification: ID, code, subject, status, type, sentAt, receiverStats and the owning caseFile. Filter by `status` or `statuses` (CREATING, DRAFT, IN_PROCESS, SENT, PARTIALLY_READ, FULLY_READ, PARTIALLY_ANSWERED, FULLY_ANSWERED), by `caseFileIds`, by `search` over the subject, or by `receiversSearch` to find the notification sent to a given recipient. Paginated.",
            action: 'List notification request',
          },
          {
            name: "Notification Certificate Document Url",
            value: 'notification_certificate_document_url',
            description: "Returns { documentUrl } for the certificate PDF on its own, WITHOUT the attachments. Requires certificateId, receiverId, notificationRequestId and caseFileId. Wait until the certificate is CERTIFIED: generation is asynchronous and the first call can 404 or come back empty while it is still CERTIFYING, so poll a few times with a bounded retry rather than hammering it. If you want the attachments bundled in, use notification_certificate_package_url instead.",
            action: 'Notification certificate document url',
          },
          {
            name: "Notification Certificate Package Url",
            value: 'notification_certificate_package_url',
            description: "Returns { packageUrl } for a ZIP containing the certificate AND the notification's attachments — the \"with annexes\" form. There is no separate preview flag anywhere in the API: the package carries the annexes, the document is the certificate alone. Requires certificateId, receiverId, notificationRequestId and caseFileId. Same preconditions as notification_certificate_document_url — wait for CERTIFIED, and expect the first call to fail while generation is still running.",
            action: 'Notification certificate package url',
          },
          {
            name: "Notification Document Download Url",
            value: 'notification_document_download_url',
            description: "Returns { downloadUrl }, a temporary link to an attachment as it was sent. Requires documentId (from notification_document_list), notificationRequestId and caseFileId. Use it to retrieve a file you attached or to verify what a recipient received. The URL is presigned and expires — fetch it when you need it rather than storing it.",
            action: 'Notification document download url',
          },
          {
            name: "Notification Receiver Add Bulk",
            value: 'notification_receiver_add_bulk',
            description: "Adds several recipients in one call instead of one notification_receiver_add per person. Pass `receivers` as an array; each entry needs `ID` (you generate it), firstName, lastName and email, and may carry phonePrefix (with the +) and phoneNumber. Note this bulk form does NOT accept the per-recipient otpRequired, sendWaUrl or sendSmsUrl flags that the single-recipient tool does — set the defaults on the request instead (otpByDefault, sendWaUrlByDefault, sendSmsUrlByDefault). The maximum number of recipients is a per-subscription setting, not a fixed API limit: it varies by tenant and platform, so do not assume a number — add them and read the error if the tenant's cap is exceeded. Add every recipient before calling notification_request_send, then check the result with notification_receiver_list, since a rejected address appears with status INVALID.",
            action: 'Notification receiver add bulk',
          },
          {
            name: "Notification Receiver Invalid Purge",
            value: 'notification_receiver_invalid_purge',
            description: "Removes every recipient whose status is INVALID — addresses the platform rejected as malformed or duplicated — from a notification in a single call. Requires notificationRequestId and caseFileId. Recipients in any other status are left untouched. AN INVALID RECIPIENT BLOCKS THE SEND, so run this (or fix the addresses with notification_receiver_update) before notification_request_send, or the notification will not go out. Use notification_receiver_list first to see what will go.",
            action: 'Notification receiver invalid purge',
          },
          {
            name: "Notification Request Case File Move",
            value: 'notification_request_case_file_move',
            description: "Moves a notification to a different case file. Note the two caseFileId values: the one in the path is where the notification is NOW, and the one in the body is the destination. Notifications are grouped by case file, and this is the only way to change that grouping without duplicating.",
            action: 'Notification request case file move',
          },
          {
            name: "Notification Request Duplicate",
            value: 'notification_request_duplicate',
            description: "Creates a new DRAFT notification from an existing one, copying its content, its recipients and its attachments. Works whatever state the original is in, so this is how you resend to the same people or reuse a sent notification as a template. Generate a UUID v4 for `ID` and supply a new `subject`; pass `caseFileId` in the body to place the copy in a different case file, or omit it to keep it alongside the original. THE COPY IS BUILT ASYNCHRONOUSLY: it starts in CREATING with zero recipients and zero documents, and fills in afterwards, so reading it immediately shows an empty notification that is not empty. Poll notification_request_status until the status is DRAFT before inspecting or sending it. Because recipients ARE copied, review them with notification_receiver_list before calling notification_request_send — otherwise you will send to the original list again.",
            action: 'Notification request duplicate',
          },
          {
            name: "Notification Request Status",
            value: 'notification_request_status',
            description: "Checks the delivery status of a certified notification. Requires: notificationRequestId, caseFileId. Returns status (CREATING, DRAFT, IN_PROCESS, SENT, PARTIALLY_READ, FULLY_READ, PARTIALLY_ANSWERED, FULLY_ANSWERED). Poll until status is SENT or beyond. Do not call notification_certificate_get while status is CREATING, DRAFT, or IN_PROCESS.",
            action: 'Notification request status',
          },
          {
            name: "Send Notification Request",
            value: 'notification_request_send',
            description: "Sends a DRAFT certified notification to its receivers. Requires: notification_request_create → notificationRequestId, caseFileId and at least one receiver (notification_receiver_add). 403 if it is not DRAFT; 409 if no receiver is READY_TO_SEND, any is INVALID (see notification_receiver_invalid_purge) or the plan's receiver or document cap is exceeded. ASYNC: the status becomes IN_PROCESS; poll notification_request_status until SENT or beyond before calling notification_certificate_get.",
            action: 'Send notification request',
          },
          {
            name: "Update Notification Receiver",
            value: 'notification_receiver_update',
            description: "Corrects a recipient's details: firstName, lastName, email, phonePrefix, phoneNumber. Requires receiverId, notificationRequestId and caseFileId. Use this to fix a mistyped address rather than deleting and re-adding, which would lose the receiverId. phonePrefix must include the + (for example +34). A phone number is required if the recipient is to receive the RCS/SMS link (sendSmsUrl), the WhatsApp link (sendWaUrl), or an OTP challenge (otpRequired).",
            action: 'Update notification receiver',
          },
          {
            name: "Update Notification Request",
            value: 'notification_request_update',
            description: "Edits a notification that has not been sent: subject, content, type and language. Requires notificationRequestId and caseFileId. `content` must be valid HTML — plain text is accepted by the API but does NOT render on the recipient landing page. Supported tags only: <p>, <strong>, <em>, <ul><li>, <ol><li>; no other tags and no CSS. Keep `subject` to plain ASCII (no em dashes, no smart quotes), 100 characters maximum. TESTED: once the notification has been sent the API rejects this with 403 Forbidden, so editing only works before the send. To change which case file it belongs to use notification_request_case_file_move — this tool does not move it.",
            action: 'Update notification request',
          },
        ],
        default: 'notification_document_add',
      },
      {
        displayName: 'Operation',
        name: 'operation',
        type: 'options',
        noDataExpression: true,
        displayOptions: { show: { resource: ['session'] } },
        options: [
          {
            name: "Get Profile",
            value: 'profile_get',
            description: "Returns the authenticated user's own profile. It identifies the caller from the session token alone — no email or any other input needed — so it works on every deployment, including a per-request Bearer one. Its `ID` field IS your userId (UUID): the value required by case_file_list and every /users/{userId}/... operation. Also returns companyId (needed to subscribe to the notifications SSE stream) and defaultCaseFileId (the personal case file — the one chats must use). Also returns `permit`, a set of booleans — { evidences, idVerifications, notifications, chats, signatures } — that says which tool families this account may use at all: a false entry means every tool in that family returns 403 regardless of inputs, and no retry or different argument will help. Read it before calling into a family for the first time. Note that a family with no tools in this server will read false and that is expected, not a misconfiguration. No parameters.",
            action: 'Get profile',
          },
          {
            name: "Login",
            value: 'session_login',
            description: "Signs in with the credential's User Key and returns your user ID and when the session expires. Every operation already signs in on its own: use this one only to read those two values.",
            action: 'Login session',
          },
        ],
        default: 'profile_get',
      },
      {
        displayName: 'Operation',
        name: 'operation',
        type: 'options',
        noDataExpression: true,
        displayOptions: { show: { resource: ['signature'] } },
        options: [
          {
            name: "Activate Signature Request",
            value: 'activate_signature_request',
            description: "Sends a DRAFT signature request to its signers (DRAFT → ACTIVE): every signatory receives the invitation. IRREVERSIBLE — confirm with your user first; no documents or participants can be added afterwards. The platform checks: at least one SIGNATORY; every document READY_TO_SIGN (signature_document_list — a document still PENDING or in ERROR makes activation fail with an opaque 504); every PDF, and every .docx sent with convertToPdf, has a position for every signatory linked to it, whatever the signature type (else 409 SignatoriesWithoutCoordinates; signature_document_list's signatoryCoordinatesStats.missing shows it); no participant marked invalid (409 InvalidParticipants). INTERPOSITION may also send the link by WhatsApp/SMS; ADVANCED sends a one-time code to each signatory's mobile. Follow it with signature_signatory_progress_list or signature_document_signatory_list; once the request is COMPLETED, get each document's certificate with signature_certificate_get. Requires: signature_request_create → requestId, case_file_create → caseFileId.",
            action: 'Activate signature request',
          },
          {
            name: "Assign Validator To Signatory",
            value: 'assign_validator_to_signatory',
            description: "Assigns one or more validators to a specific signatory in a signature request. The validator must approve before the signatory can sign. Requires: signature_participant_create (validator) → validatorId in validatorIds array, signature_participant_create (signatory) → signatoryId, signature_request_create → requestId, case_file_create → caseFileId.",
            action: 'Assign validator to signatory',
          },
          {
            name: "Cancel Signature Request",
            value: 'signature_request_cancel',
            description: "Cancels a signature request that is ACTIVE, PARTIALLY_SIGNED or REJECTED (refused with 403 in any other status, DRAFT included): it becomes CANCELLED at once, the signing stops and every signatory, validator and observer is emailed that it was cancelled. Nothing can be downloaded afterwards: signed documents and certificates exist only for COMPLETED or COMPLETED_MANUAL requests. Irreversible: confirm with your user first. To end the signing early but keep what was already signed, use signature_request_close instead. Requires: case_file_create → caseFileId, signature_request_create → requestId. Returns no body.",
            action: 'Cancel signature request',
          },
          {
            name: "Create Signature Group",
            value: 'signature_group_create',
            description: "Creates a signing-order group for a CONFIGURABLE signature request in DRAFT (403 otherwise). type: Document (a round of documents; its ID is the groupId for signature_request_add_document), Signatory (a round of signatories; the groupId for signature_participant_create) or DocumentSignatory (links one document to a round; needs documentId). Creating a CONFIGURABLE request pre-creates a Document and a Signatory group at index 1: use them for the first document and signatory (read their IDs with signature_group_list) and create only the additional rounds (index 2, 3…). Add participants with linkToAllDocuments:true (signature_participant_create; the bulk call links them itself) so DocumentSignatory groups are generated at the right index; without it they stay unlinked to documents and signature_coordinate_set fails with 'Signatory not found'.",
            action: 'Create signature group',
          },
          {
            name: "Create Signature Participant",
            value: 'signature_participant_create',
            description: "Adds one participant to a DRAFT signature request. This is the ONLY participant create endpoint: `role` selects SIGNATORY (must sign), OBSERVER (receives a read-only copy) or VALIDATOR (must approve before its signatory can sign; only if your company's plan allows validators, else 409 SignatureValidatorsNotAllowed). Requires: signature_request_create → requestId, case_file_create → caseFileId, plus role, firstName, lastName and email. YOU generate `ID` (UUID v4) and the call returns HTTP 201 with NO body, so nothing is handed back — the ID you generated IS the participantId, and it is the signatoryId if you passed role SIGNATORY or the validatorId if you passed role VALIDATOR. Keep it. For ADVANCED signatures phonePrefix and phoneNumber are mandatory because the signer receives the OTP there, and WhatsApp delivery is NOT supported for ADVANCED; for INTERPOSITION and WITH_CERTIFICATE the phone is optional, and sendWaUrl (WhatsApp) or sendSmsUrl (SMS, where the platform enables it) also sends the link there. Add at least one SIGNATORY before activating. For role VALIDATOR do NOT include groupId or linkToAllDocuments — link it afterwards with assign_validator_to_signatory. Use signature_participant_add_bulk to add many at once, and signature_participant_list to re-read what exists.",
            action: 'Create signature participant',
          },
          {
            name: "Create Signature Request",
            value: 'signature_request_create',
            description: "Creates a signature request in DRAFT status. Requires: case_file_create → caseFileId. YOU generate `ID` (UUID v4): the call returns HTTP 201 with NO body, so that ID is the requestId. name: up to 64 characters. deadline: ISO 8601 date-time, in the future and at most 31 days ahead. signatureType: INTERPOSITION (simple signature through a link), ADVANCED (the signer confirms with a one-time code sent to their mobile, so each signatory needs a phone) or WITH_CERTIFICATE (the signer's own digital certificate). sequence: PARALLEL (everyone signs at once) or CONFIGURABLE (signing rounds; see signature_group_list), only if your company's plan allows it (else 409 SignatureSequenceNotAllowed). closeCondition: ALL_REQUIRED (completes when everyone has signed) or PARTIAL_ALLOWED (completes once nothing is pending; a rejection does not block the others). dashboardUrl: ANONYMIZED (the default) or NONE, whether signers get a link to the co-signer dashboard. Then add documents with signature_request_add_document and participants with signature_participant_create, and send it with activate_signature_request.",
            action: 'Create signature request',
          },
          {
            name: "Delete Signature Participant",
            value: 'signature_participant_delete',
            description: "Removes one participant from a signature request. Requires: signature_participant_create → participantId, signature_request_create → requestId, case_file_create → caseFileId. Use it to drop someone added by mistake, or to change a role (delete, then create again with the new role, since role is not updatable). Returns no body; confirm with signature_participant_list. To drop every invalid participant at once use signature_participant_invalid_purge instead.",
            action: 'Delete signature participant',
          },
          {
            name: "Get Signature Certificate",
            value: 'signature_certificate_get',
            description: "Retrieves the signature certificate of one document: documentUrl, a temporary link to the certificate PDF. Available only once the WHOLE request is COMPLETED (or COMPLETED_MANUAL) — check with signature_request_get; before that the platform refuses (403). Requires: signature_request_add_document → documentId, signature_request_create → requestId, case_file_create → caseFileId.",
            action: 'Get signature certificate',
          },
          {
            name: "Get Signature Request",
            value: 'signature_request_get',
            description: "Retrieves one signature request: its status (CREATING, DRAFT, ACTIVE, PARTIALLY_SIGNED, FULLY_SIGNED, COMPLETED, COMPLETED_MANUAL, CLOSING, REJECTED or CANCELLED), name, deadline, signature type, close condition and signatory/observer/validator counts. It does NOT include the documents or their processing status — use signature_document_list — nor the people — use signature_participant_list. Requires: signature_request_create → requestId, case_file_create → caseFileId.",
            action: 'Get signature request',
          },
          {
            name: "List Signature Document",
            value: 'signature_document_list',
            description: "Lists the documents of a signature request with a document-level status and per-document statistics. Requires: signature_request_create → requestId, case_file_create → caseFileId. Items are { ID, requestId, groupId, status, title, fileName, fileSize, convertToPdf, participantStats, signatoryStatusStats, signatoryCoordinatesStats } — for example status PARTIALLY_SIGNED with signatoryStatusStats { pending: 0, readyToSign: 1, signed: 1, rejected: 0 } and signatoryCoordinatesStats { defined: 2, missing: 0 } (live-read on INT 2026-09-07). signatoryCoordinatesStats.missing === 0 is the direct check that every required signatory has coordinates before activate_signature_request. status is also the document's processing state: PENDING (including the conversion to PDF) until processed, then READY_TO_SIGN, or ERROR (the bytes did not match the hash, or the registration failed) — poll it before activate_signature_request; once sent, PARTIALLY_SIGNED, SIGNED, or REJECTED when a signatory declines. For the signatories of one document use signature_document_signatory_list.",
            action: 'List signature document',
          },
          {
            name: "List Signature Document Observer",
            value: 'signature_document_observer_list',
            description: "Lists the OBSERVERS of one document in a signature request — participants created with role OBSERVER, who receive a copy but never sign. Requires: signature_request_add_document → documentId, signature_request_create → requestId, case_file_create → caseFileId. Items carry only { ID, email, firstName, lastName }: there is deliberately no status field, because an observer has nothing to complete. For the signers of the same document use signature_document_signatory_list.",
            action: 'List signature document observer',
          },
          {
            name: "List Signature Document Signatory",
            value: 'signature_document_signatory_list',
            description: "Lists the SIGNATORIES of one document in a signature request, with each signatory's status on that document. Requires: signature_request_add_document → documentId, signature_request_create → requestId, case_file_create → caseFileId. Items are { ID, groupId, email, firstName, lastName, status, coordinates, uniqueValidator, phonePrefix, phoneNumber, participantStats } and status is PENDING, READY_TO_SIGN, VALIDATING, SIGNED or REJECTED. Each `ID` is the participant ID — the one signature_coordinate_set takes. For the DOCUMENT's own processing status (READY_TO_SIGN before activation) use signature_document_list. Certificates are available once the whole request is COMPLETED (signature_request_get).",
            action: 'List signature document signatory',
          },
          {
            name: "List Signature Group",
            value: 'signature_group_list',
            description: "Lists all signing order groups of a CONFIGURABLE signature request (403 for any other sequence). Returns ID, type (Document/Signatory/DocumentSignatory), index, and documentId for each group. On a CONFIGURABLE request, call it right after signature_request_create to retrieve the pre-created index:1 group IDs before adding documents or participants.",
            action: 'List signature group',
          },
          {
            name: "List Signature Participant",
            value: 'signature_participant_list',
            description: "Lists every participant of a signature request with the role each was created under — SIGNATORY, OBSERVER or VALIDATOR — plus contact details and validity. Requires: signature_request_create → requestId, case_file_create → caseFileId. Items are { ID, requestId, groupId, role, firstName, lastName, email, phonePrefix, phoneNumber, createdAt, editable, emailBounced, valid, validationError, participantStats, documentStats }. This is the tool that resolves IDs: an item's `ID` is the participantId, and it is also the signatoryId when role is SIGNATORY and the validatorId when role is VALIDATOR. Supports filter, order and page.",
            action: 'List signature participant',
          },
          {
            name: "List Signature Request",
            value: 'signature_request_list',
            description: "Lists the signature requests of one case file. Requires: case_file_create → caseFileId. Optional filters: filter.status (one status) or filter.statuses (several), each one of CREATING, DRAFT, ACTIVE, PARTIALLY_SIGNED, FULLY_SIGNED, CANCELLED, COMPLETED, REJECTED, CLOSING or COMPLETED_MANUAL; filter.createdFrom and filter.createdUntil (ISO 8601 date-time); filter.search (free text); filter.ID. order.createdAt sorts ASC or DESC; page paginates. Returns { data, meta }; use an item's ID as requestId in signature_request_get and the other signature tools.",
            action: 'List signature request',
          },
          {
            name: "List Signature Signatory Progress",
            value: 'signature_signatory_progress_list',
            description: "Lists the documents assigned to ONE signatory of a signature request, with that signatory's progress on each. Requires: caseFileId, requestId and signatoryId. The signatoryId is the `ID` of a participant whose role is SIGNATORY — read it from signature_participant_list or signature_document_signatory_list. Passing a participant ID whose role is not SIGNATORY returns 404 'Signatory not found' — observed on INT 2026-09-07 with a VALIDATOR ID; it is one ID space, but the signatory-scoped endpoints accept only the IDs of SIGNATORY participants. Returns { data, meta.totalElements } with items { ID, fileName, fileSize, status }, where status is PENDING, READY_TO_SIGN, SIGNED or REJECTED.",
            action: 'List signature signatory progress',
          },
          {
            name: "List Signature Validator",
            value: 'signature_validator_list',
            description: "Lists the validators currently linked to ONE signatory of a signature request. Requires: signature_participant_create (signatory) → signatoryId, signature_request_create → requestId, case_file_create → caseFileId. Items carry { ID, email, firstName, lastName }, where each `ID` is a validatorId. Note the two-step model: creating a participant with role VALIDATOR does not attach it to anyone, so a validator can exist on the request and not appear here until assign_validator_to_signatory links it — an empty list means nothing is linked yet, not that no validator exists.",
            action: 'List signature validator',
          },
          {
            name: "Set Signature Coordinate",
            value: 'signature_coordinate_set',
            description: "Sets where a signatory signs on one document: coordinates is an array of {page (from 1), x, y} — x/y in PDF points from the page's bottom-left corner, (x, y) being the bottom-left corner of the signature stamp, which occupies x+15..x+104 by y..y+66.5 (measured live 2026-11-26; see the signature guide). A page the PDF does not have is not refused: a blank page is appended and signed. Required at activation on every PDF, and every .docx sent with convertToPdf, for every signatory linked to it — whatever the signature type; other files need none. signatoryId is the participant ID (the ID you gave signature_participant_create); the call replaces that signatory's positions on that document, so it is safe to repeat, and works any time while the request is DRAFT once the signatory is linked to the document. Requires: signature_request_add_document → documentId, signature_request_create → requestId, case_file_create → caseFileId.",
            action: 'Set signature coordinate',
          },
          {
            name: "Signature Certificate Package Url",
            value: 'signature_certificate_package_url',
            description: "Returns the download URL of the evidential package (a ZIP) of one document of a signature request, in the field packageUrl. Only works once the whole signature request is COMPLETED or COMPLETED_MANUAL: before that the API rejects the call, so check the status with signature_request_get first. Requires: case_file_create → caseFileId, signature_request_create → requestId, signature_document_list → documentId. For the signed PDF alone use signature_document_signed_url; for the completion certificate use signature_certificate_get.",
            action: 'Signature certificate package url',
          },
          {
            name: "Signature Document Signed Url",
            value: 'signature_document_signed_url',
            description: "Returns the download URL of the SIGNED PDF of one document of a signature request, in the field signedDocumentUrl. Only works once the whole signature request is COMPLETED or COMPLETED_MANUAL: before that the API rejects the call, so check the status with signature_request_get first. Requires: case_file_create → caseFileId, signature_request_create → requestId, signature_document_list → documentId. For the completion certificate use signature_certificate_get; for the evidential package (a ZIP) use signature_certificate_package_url.",
            action: 'Signature document signed url',
          },
          {
            name: "Signature Participant Add Bulk",
            value: 'signature_participant_add_bulk',
            description: "Adds many participants to a DRAFT signature request in one call. Requires: signature_request_create → requestId, case_file_create → caseFileId, and a `participants` array; each entry takes the `ID` you mint, `role` (SIGNATORY, OBSERVER or VALIDATOR), firstName, lastName, email and a phone (phonePrefix with the +, phoneNumber), REQUIRED for every SIGNATORY of an ADVANCED request. The platform links every valid signatory and observer to all documents itself, so there is no groupId or linkToAllDocuments; in a CONFIGURABLE request all signatories go to round 1 (use signature_participant_create with groupId for later rounds), and validators are linked afterwards with assign_validator_to_signatory. A bad entry (for example an ADVANCED signatory without a phone) is NOT refused: the call still returns 201 with no body and stores it invalid and unlinked, which blocks activation, so re-read with signature_participant_list and remove invalid ones with signature_participant_invalid_purge. A SIGNATORY with a phone in an INTERPOSITION or WITH_CERTIFICATE request is ALSO invited by WhatsApp (and by SMS where the platform enables it): leave the phone out to invite by email only. One VALIDATOR on a plan without validators rejects the whole call (409 SignatureValidatorsNotAllowed).",
            action: 'Signature participant add bulk',
          },
          {
            name: "Signature Participant Invalid Purge",
            value: 'signature_participant_invalid_purge',
            description: "Removes every participant of a signature request that the platform has marked invalid, in one call. Requires: signature_request_create → requestId, case_file_create → caseFileId. signature_participant_list identifies them via `valid: false` and `validationError` — typically an undeliverable email or a malformed phone number. Returns no body; confirm with signature_participant_list. Prefer signature_participant_update when the detail can be repaired rather than the person dropped.",
            action: 'Signature participant invalid purge',
          },
          {
            name: "Signature Request Add Document",
            value: 'signature_request_add_document',
            description: 'Adds a document to a DRAFT signature request. Requires: signature_request_create → requestId, case_file_create → caseFileId. Give the document a new UUID as `ID` (it is the documentId for coordinates and certificates) and the SHA-256 hex `hash` of its exact bytes. It returns `URL`, a presigned upload URL: PUT the exact bytes there with header x-amz-checksum-sha256 = base64 of the same SHA-256. Processing is asynchronous: poll signature_document_list until the document is READY_TO_SIGN (ERROR: the bytes or the registration failed). A registered document that never receives its bytes stays PENDING and blocks activation. convertToPdf only for a file name ending in .docx. Not after activate_signature_request. For CONFIGURABLE sequence: `groupId` must reference a Document type group (not Signatory or DocumentSignatory) — a wrong group type returns \'Signature group not found\'.',
            action: 'Signature request add document',
          },
          {
            name: "Signature Request Close",
            value: 'signature_request_close',
            description: "Closes a signature request that is ACTIVE, PARTIALLY_SIGNED or REJECTED, ending the signing process before every signatory has signed. Irreversible: confirm with your user first. Asynchronous: the request moves to CLOSING and the platform finishes the close afterwards, so poll signature_request_get until the status is no longer CLOSING; every participant is then emailed that the process has ended, with the signed copies if there are any. Requires: case_file_create → caseFileId, signature_request_create → requestId. Returns no body.",
            action: 'Signature request close',
          },
          {
            name: "Signature Request Resend",
            value: 'signature_request_resend',
            description: "Sends the signing invitation again to every signatory and validator of a signature request that is ACTIVE, PARTIALLY_SIGNED or REJECTED (observers are not messaged again) and clears their bounced-email flag. Use it when signers have lost the invitation; not after signature_participant_update, which already sends it again to the person corrected. This messages real people: confirm with your user before calling it. Requires: case_file_create → caseFileId, signature_request_create → requestId. Returns no body.",
            action: 'Signature request resend',
          },
          {
            name: "Signature Validator Unassign",
            value: 'signature_validator_unassign',
            description: "Unlinks one validator from one signatory, reversing assign_validator_to_signatory. Requires: signature_validator_list → validatorId, signature_participant_create (signatory) → signatoryId, signature_request_create → requestId, case_file_create → caseFileId. This removes the LINK only: the validator remains a participant of the request, so use signature_participant_delete to remove the person entirely. Returns no body; confirm with signature_validator_list.",
            action: 'Signature validator unassign',
          },
          {
            name: "Update Signature Participant",
            value: 'signature_participant_update',
            description: "Corrects a participant's details, while the request is a DRAFT or during the signing. During the signing, whoever had a message pending is sent it again at the new email or phone, and whoever has already signed or validated cannot be changed (409). Requires: signature_participant_create → participantId, signature_request_create → requestId, case_file_create → caseFileId. Any of groupId, firstName, lastName, email, phonePrefix and phoneNumber may be sent. The role CANNOT be changed, so to turn a signatory into an observer, delete it and create it again. Use this to repair a bounced or mistyped email — signature_participant_list reports emailBounced and validationError. Returns no body; confirm with signature_participant_list.",
            action: 'Update signature participant',
          },
        ],
        default: 'activate_signature_request',
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        description: "UUID of the case file",
        required: true,
        displayOptions: { show: { operation: ['evidence_create'] } },
      },
      {
        displayName: "Evidence Group ID",
        name: 'evidenceGroupId',
        type: 'string',
        default: "",
        description: "UUID of the evidence group",
        required: true,
        displayOptions: { show: { operation: ['evidence_create'] } },
      },
      {
        displayName: "ID",
        name: 'id',
        type: 'string',
        default: "",
        description: "UUID v4 identifier. Leave empty — the node generates it automatically.",
        displayOptions: { show: { operation: ['evidence_create'] } },
      },
      {
        displayName: "Title",
        name: 'title',
        type: 'string',
        default: "",
        description: "Human-readable title for the evidence",
        required: true,
        displayOptions: { show: { operation: ['evidence_create'] } },
      },
      {
        displayName: "File Name",
        name: 'fileName',
        type: 'string',
        default: "",
        description: "Original file name including extension",
        required: true,
        displayOptions: { show: { operation: ['evidence_create'] } },
      },
      {
        displayName: "Hash",
        name: 'hash',
        type: 'string',
        default: "",
        description: "SHA-256 hex digest of the file content (64 hex chars)",
        required: true,
        displayOptions: { show: { operation: ['evidence_create'] } },
      },
      {
        displayName: "Custody Type",
        name: 'custodyType',
        type: 'options',
        options: [
          { name: "External", value: "EXTERNAL" },
          { name: "Internal", value: "INTERNAL" },
        ],
        default: "INTERNAL",
        description: "Who holds the file. INTERNAL = the platform stores and custodies it. EXTERNAL = it lives outside; only its hash is attested.",
        required: true,
        displayOptions: { show: { operation: ['evidence_create'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        description: "UUID of the case file",
        required: true,
        displayOptions: { show: { operation: ['evidence_upload_url_create'] } },
      },
      {
        displayName: "Evidence Group ID",
        name: 'evidenceGroupId',
        type: 'string',
        default: "",
        description: "UUID of the evidence group",
        required: true,
        displayOptions: { show: { operation: ['evidence_upload_url_create'] } },
      },
      {
        displayName: "ID",
        name: 'id',
        type: 'string',
        default: "",
        description: "UUID of the evidence, already registered",
        displayOptions: { show: { operation: ['evidence_upload_url_create'] } },
      },
      {
        displayName: "File Name",
        name: 'fileName',
        type: 'string',
        default: "",
        description: "Original file name including extension",
        required: true,
        displayOptions: { show: { operation: ['evidence_upload_url_create'] } },
      },
      {
        displayName: "Hash",
        name: 'hash',
        type: 'string',
        default: "",
        description: "SHA-256 hex digest the evidence was registered with (64 hex chars)",
        required: true,
        displayOptions: { show: { operation: ['evidence_upload_url_create'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['evidence_list'] } },
      },
      {
        displayName: "Evidence Group ID",
        name: 'evidenceGroupId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['evidence_list'] } },
      },
      {
        displayName: "Filter",
        name: 'filter',
        type: 'json',
        default: {},
        displayOptions: { show: { operation: ['evidence_list'] } },
      },
      {
        displayName: "Order",
        name: 'order',
        type: 'json',
        default: {},
        description: 'Sort direction / ordering for the results',
        displayOptions: { show: { operation: ['evidence_list'] } },
      },
      {
        displayName: "Page",
        name: 'page',
        type: 'json',
        default: {},
        description: 'Zero-based page number for paginated results (e.g. 0 for the first page)',
        displayOptions: { show: { operation: ['evidence_list'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['evidence_seal'] } },
      },
      {
        displayName: "ID",
        name: 'id',
        type: 'string',
        default: "",
        description: "UUID of the record. Fill it in: the node does not generate it for this operation.",
        displayOptions: { show: { operation: ['evidence_seal'] } },
      },
      {
        displayName: "Evidences Count",
        name: 'evidencesCount',
        type: 'number',
        default: 0,
        required: true,
        typeOptions: {"minValue":1},
        displayOptions: { show: { operation: ['evidence_seal'] } },
      },
      {
        displayName: "Web URL",
        name: 'webUrl',
        type: 'string',
        default: "",
        displayOptions: { show: { operation: ['evidence_seal'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['evidence_get'] } },
      },
      {
        displayName: "Evidence Group ID",
        name: 'evidenceGroupId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['evidence_get'] } },
      },
      {
        displayName: "ID",
        name: 'id',
        type: 'string',
        default: "",
        description: "UUID of the record. Fill it in: the node does not generate it for this operation.",
        displayOptions: { show: { operation: ['evidence_get'] } },
      },
      {
        displayName: "ID",
        name: 'id',
        type: 'string',
        default: "",
        description: "UUID v4 identifier. Leave empty — the node generates it automatically.",
        displayOptions: { show: { operation: ['evidence_group_create'] } },
      },
      {
        displayName: "Evidence Type",
        name: 'evidenceType',
        type: 'options',
        options: [
          { name: "File", value: "FILE" },
        ],
        default: "FILE",
        required: true,
        displayOptions: { show: { operation: ['evidence_group_create'] } },
      },
      {
        displayName: "Name",
        name: 'name',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['evidence_group_create'] } },
      },
      {
        displayName: "Item Description",
        name: 'description',
        type: 'string',
        default: "",
        description: "Short plain-text description (e.g. \"My case file\"). Required by the API.",
        required: true,
        displayOptions: { show: { operation: ['evidence_group_create'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['evidence_group_create'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['evidence_group_list'] } },
      },
      {
        displayName: "Filter",
        name: 'filter',
        type: 'json',
        default: {},
        displayOptions: { show: { operation: ['evidence_group_list'] } },
      },
      {
        displayName: "Order",
        name: 'order',
        type: 'json',
        default: {},
        description: 'Sort direction / ordering for the results',
        displayOptions: { show: { operation: ['evidence_group_list'] } },
      },
      {
        displayName: "Page",
        name: 'page',
        type: 'json',
        default: {},
        description: 'Zero-based page number for paginated results (e.g. 0 for the first page)',
        displayOptions: { show: { operation: ['evidence_group_list'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['evidence_group_get'] } },
      },
      {
        displayName: "ID",
        name: 'id',
        type: 'string',
        default: "",
        description: "UUID of the record. Fill it in: the node does not generate it for this operation.",
        displayOptions: { show: { operation: ['evidence_group_get'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['evidence_group_update'] } },
      },
      {
        displayName: "ID",
        name: 'id',
        type: 'string',
        default: "",
        description: "UUID of the record. Fill it in: the node does not generate it for this operation.",
        displayOptions: { show: { operation: ['evidence_group_update'] } },
      },
      {
        displayName: "Name",
        name: 'name',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['evidence_group_update'] } },
      },
      {
        displayName: "Item Description",
        name: 'description',
        type: 'string',
        default: "",
        description: "Short plain-text description (e.g. \"My case file\"). Required by the API.",
        required: true,
        displayOptions: { show: { operation: ['evidence_group_update'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['evidence_group_delete'] } },
      },
      {
        displayName: "ID",
        name: 'id',
        type: 'string',
        default: "",
        description: "UUID of the record. Fill it in: the node does not generate it for this operation.",
        displayOptions: { show: { operation: ['evidence_group_delete'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['evidence_download_url'] } },
      },
      {
        displayName: "Evidence Group ID",
        name: 'evidenceGroupId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['evidence_download_url'] } },
      },
      {
        displayName: "ID",
        name: 'id',
        type: 'string',
        default: "",
        description: "UUID of the record. Fill it in: the node does not generate it for this operation.",
        displayOptions: { show: { operation: ['evidence_download_url'] } },
      },
      {
        displayName: "Evidence Group ID",
        name: 'evidenceGroupId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['evidence_update'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['evidence_update'] } },
      },
      {
        displayName: "ID",
        name: 'id',
        type: 'string',
        default: "",
        description: "UUID of the record. Fill it in: the node does not generate it for this operation.",
        displayOptions: { show: { operation: ['evidence_update'] } },
      },
      {
        displayName: "Title",
        name: 'title',
        type: 'string',
        default: "",
        displayOptions: { show: { operation: ['evidence_update'] } },
      },
      {
        displayName: "Relevant",
        name: 'relevant',
        type: 'boolean',
        default: false,
        description: "Whether to enable this option. Evidences are created with relevant=true. false leaves this evidence out of dossier_group_certify called without evidenceIds, which certifies only the group's relevant evidences; dossier_evidence_list_to_link can filter on relevant.",
        displayOptions: { show: { operation: ['evidence_update'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['evidence_delete'] } },
      },
      {
        displayName: "Evidence Group ID",
        name: 'evidenceGroupId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['evidence_delete'] } },
      },
      {
        displayName: "ID",
        name: 'id',
        type: 'string',
        default: "",
        description: "UUID of the record. Fill it in: the node does not generate it for this operation.",
        displayOptions: { show: { operation: ['evidence_delete'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['dossier_create'] } },
      },
      {
        displayName: "Dossier Template ID",
        name: 'dossierTemplateId',
        type: 'string',
        default: "",
        description: "UUID of the dossier template to use. Mandatory — the template also determines which of evidenceIds / filledFields you must supply.",
        required: true,
        displayOptions: { show: { operation: ['dossier_create'] } },
      },
      {
        displayName: "Purpose",
        name: 'purpose',
        type: 'string',
        default: "",
        displayOptions: { show: { operation: ['dossier_create'] } },
      },
      {
        displayName: "ID",
        name: 'id',
        type: 'string',
        default: "",
        description: "UUID v4 identifier. Leave empty — the node generates it automatically.",
        displayOptions: { show: { operation: ['dossier_create'] } },
      },
      {
        displayName: "Model ID",
        name: 'modelId',
        type: 'string',
        default: "",
        displayOptions: { show: { operation: ['dossier_create'] } },
      },
      {
        displayName: "Name",
        name: 'name',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['dossier_create'] } },
      },
      {
        displayName: "Language",
        name: 'language',
        type: 'options',
        options: [
          { name: "English (UK)", value: "en_GB" },
          { name: "Portuguese (Portugal)", value: "pt_PT" },
          { name: "Spanish (Spain)", value: "es_ES" },
        ],
        default: "en_GB",
        description: 'Language used for generated documents and notices',
        required: true,
        displayOptions: { show: { operation: ['dossier_create'] } },
      },
      {
        displayName: "Filled Fields",
        name: 'filledFields',
        type: 'json',
        default: {},
        description: "Template field values. REQUIRED by some dossier templates — which ones depends on the dossierTemplateId you chose.",
        displayOptions: { show: { operation: ['dossier_create'] } },
      },
      {
        displayName: "Validity From",
        name: 'validityFrom',
        type: 'string',
        default: "",
        description: "ISO 8601 datetime (e.g. 2026-01-01T00:00:00.000Z). Leave empty — defaults to now.",
        required: true,
        displayOptions: { show: { operation: ['dossier_create'] } },
      },
      {
        displayName: "Validity To",
        name: 'validityTo',
        type: 'string',
        default: "",
        description: "ISO 8601 datetime. Leave empty — defaults to 1 year from now.",
        required: true,
        displayOptions: { show: { operation: ['dossier_create'] } },
      },
      {
        displayName: "Access Token",
        name: 'accessToken',
        type: 'string',
								typeOptions: { password: true },
        default: "",
        displayOptions: { show: { operation: ['dossier_create'] } },
      },
      {
        displayName: "Embedded Evidences",
        name: 'embeddedEvidences',
        type: 'boolean',
        default: false,
        description: "Whether to enable this option. Optional, default false: the evidence files are not embedded. true embeds the evidence files linked to this dossier as attachments inside the dossier certificate PDF. GoCertius does not offer evidence embedding: on this deployment dossier_create always stores false, whatever is sent. Leave this field unset on GoCertius.",
        displayOptions: { show: { operation: ['dossier_create'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['dossier_update'] } },
      },
      {
        displayName: "Dossier ID",
        name: 'dossierId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['dossier_update'] } },
      },
      {
        displayName: "Dossier Template ID",
        name: 'dossierTemplateId',
        type: 'string',
        default: "",
        description: "UUID of the dossier template to use. Mandatory — the template also determines which of evidenceIds / filledFields you must supply.",
        required: true,
        displayOptions: { show: { operation: ['dossier_update'] } },
      },
      {
        displayName: "Purpose",
        name: 'purpose',
        type: 'string',
        default: "",
        displayOptions: { show: { operation: ['dossier_update'] } },
      },
      {
        displayName: "Model ID",
        name: 'modelId',
        type: 'string',
        default: "",
        displayOptions: { show: { operation: ['dossier_update'] } },
      },
      {
        displayName: "Name",
        name: 'name',
        type: 'string',
        default: "",
        displayOptions: { show: { operation: ['dossier_update'] } },
      },
      {
        displayName: "Language",
        name: 'language',
        type: 'options',
        options: [
          { name: "English (UK)", value: "en_GB" },
          { name: "Portuguese (Portugal)", value: "pt_PT" },
          { name: "Spanish (Spain)", value: "es_ES" },
        ],
        default: "en_GB",
        description: 'Language used for generated documents and notices',
        required: true,
        displayOptions: { show: { operation: ['dossier_update'] } },
      },
      {
        displayName: "Filled Fields",
        name: 'filledFields',
        type: 'json',
        default: {},
        description: "Template field values. REQUIRED by some dossier templates — which ones depends on the dossierTemplateId you chose.",
        displayOptions: { show: { operation: ['dossier_update'] } },
      },
      {
        displayName: "Access Token",
        name: 'accessToken',
        type: 'string',
								typeOptions: { password: true },
        default: "",
        displayOptions: { show: { operation: ['dossier_update'] } },
      },
      {
        displayName: "Embedded Evidences",
        name: 'embeddedEvidences',
        type: 'boolean',
        default: false,
        description: "Whether to enable this option. Optional. true embeds the evidence files linked to this dossier as attachments inside the dossier certificate PDF; false does not (false is what dossier_create stores by default). GoCertius does not offer evidence embedding: on this deployment dossier_create always stores false, whatever is sent. Leave this field unset on GoCertius.",
        displayOptions: { show: { operation: ['dossier_update'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        description: "UUID of the case file that owns this dossier",
        required: true,
        displayOptions: { show: { operation: ['dossier_certify'] } },
      },
      {
        displayName: "Dossier ID",
        name: 'dossierId',
        type: 'string',
        default: "",
        description: "UUID of the dossier to certify (must be in DRAFT status)",
        required: true,
        displayOptions: { show: { operation: ['dossier_certify'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['dossier_list'] } },
      },
      {
        displayName: "Filter",
        name: 'filter',
        type: 'json',
        default: {},
        displayOptions: { show: { operation: ['dossier_list'] } },
      },
      {
        displayName: "Order",
        name: 'order',
        type: 'json',
        default: {},
        description: 'Sort direction / ordering for the results',
        displayOptions: { show: { operation: ['dossier_list'] } },
      },
      {
        displayName: "Page",
        name: 'page',
        type: 'json',
        default: {},
        description: 'Zero-based page number for paginated results (e.g. 0 for the first page)',
        displayOptions: { show: { operation: ['dossier_list'] } },
      },
      {
        displayName: "User ID",
        name: 'userId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['dossier_list_by_user'] } },
      },
      {
        displayName: "Filter",
        name: 'filter',
        type: 'json',
        default: {},
        displayOptions: { show: { operation: ['dossier_list_by_user'] } },
      },
      {
        displayName: "Order",
        name: 'order',
        type: 'json',
        default: {},
        description: 'Sort direction / ordering for the results',
        displayOptions: { show: { operation: ['dossier_list_by_user'] } },
      },
      {
        displayName: "Page",
        name: 'page',
        type: 'json',
        default: {},
        description: 'Zero-based page number for paginated results (e.g. 0 for the first page)',
        displayOptions: { show: { operation: ['dossier_list_by_user'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['dossier_get'] } },
      },
      {
        displayName: "Dossier ID",
        name: 'dossierId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['dossier_get'] } },
      },
      {
        displayName: "Page",
        name: 'page',
        type: 'json',
        default: {},
        description: 'Zero-based page number for paginated results (e.g. 0 for the first page)',
        displayOptions: { show: { operation: ['dossier_template_list'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['dossier_preview'] } },
      },
      {
        displayName: "Dossier ID",
        name: 'dossierId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['dossier_preview'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['dossier_document_url'] } },
      },
      {
        displayName: "Dossier ID",
        name: 'dossierId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['dossier_document_url'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['dossier_package_url'] } },
      },
      {
        displayName: "Dossier ID",
        name: 'dossierId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['dossier_package_url'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['dossier_visibility'] } },
      },
      {
        displayName: "Dossier ID",
        name: 'dossierId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['dossier_visibility'] } },
      },
      {
        displayName: "Visibility",
        name: 'visibility',
        type: 'options',
        options: [
          { name: "Accessible", value: "ACCESSIBLE" },
          { name: "Pending Recall", value: "PENDING_RECALL" },
          { name: "Recalled", value: "RECALLED" },
        ],
        default: "ACCESSIBLE",
        required: true,
        displayOptions: { show: { operation: ['dossier_visibility'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['dossier_delete'] } },
      },
      {
        displayName: "Dossier ID",
        name: 'dossierId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['dossier_delete'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['dossier_group_certify'] } },
      },
      {
        displayName: "Evidence Group ID",
        name: 'evidenceGroupId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['dossier_group_certify'] } },
      },
      {
        displayName: "ID",
        name: 'id',
        type: 'string',
        default: "",
        description: "UUID of the record. Fill it in: the node does not generate it for this operation.",
        displayOptions: { show: { operation: ['dossier_group_certify'] } },
      },
      {
        displayName: "Model ID",
        name: 'modelId',
        type: 'string',
        default: "",
        displayOptions: { show: { operation: ['dossier_group_certify'] } },
      },
      {
        displayName: "Evidence IDs",
        name: 'evidenceIds',
        type: 'json',
        default: {},
        description: "Evidence UUIDs to include. REQUIRED by some dossier templates — which ones depends on the dossierTemplateId you chose.",
        displayOptions: { show: { operation: ['dossier_group_certify'] } },
      },
      {
        displayName: "Name",
        name: 'name',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['dossier_group_certify'] } },
      },
      {
        displayName: "Language",
        name: 'language',
        type: 'options',
        options: [
          { name: "English (UK)", value: "en_GB" },
          { name: "Portuguese (Portugal)", value: "pt_PT" },
          { name: "Spanish (Spain)", value: "es_ES" },
        ],
        default: "en_GB",
        description: 'Language used for generated documents and notices',
        required: true,
        displayOptions: { show: { operation: ['dossier_group_certify'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        description: "UUID of the case file that owns the dossier",
        required: true,
        displayOptions: { show: { operation: ['dossier_evidence_link'] } },
      },
      {
        displayName: "Dossier ID",
        name: 'dossierId',
        type: 'string',
        default: "",
        description: "UUID of the DRAFT dossier to link evidences to",
        required: true,
        displayOptions: { show: { operation: ['dossier_evidence_link'] } },
      },
      {
        displayName: "Case File To Link ID",
        name: 'caseFileToLinkId',
        type: 'string',
        default: "",
        description: "UUID of the case file containing the evidences (often same as caseFileId)",
        required: true,
        displayOptions: { show: { operation: ['dossier_evidence_link'] } },
      },
      {
        displayName: "IDs",
        name: 'ids',
        type: 'json',
        default: {},
        description: "UUIDs of the evidence items to link",
        required: true,
        displayOptions: { show: { operation: ['dossier_evidence_link'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['dossier_evidence_list_to_link'] } },
      },
      {
        displayName: "Dossier ID",
        name: 'dossierId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['dossier_evidence_list_to_link'] } },
      },
      {
        displayName: "Case File To Link ID",
        name: 'caseFileToLinkId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['dossier_evidence_list_to_link'] } },
      },
      {
        displayName: "Filter",
        name: 'filter',
        type: 'json',
        default: {},
        displayOptions: { show: { operation: ['dossier_evidence_list_to_link'] } },
      },
      {
        displayName: "Order",
        name: 'order',
        type: 'json',
        default: {},
        description: 'Sort direction / ordering for the results',
        displayOptions: { show: { operation: ['dossier_evidence_list_to_link'] } },
      },
      {
        displayName: "Page",
        name: 'page',
        type: 'json',
        default: {},
        description: 'Zero-based page number for paginated results (e.g. 0 for the first page)',
        displayOptions: { show: { operation: ['dossier_evidence_list_to_link'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['dossier_evidence_list'] } },
      },
      {
        displayName: "Dossier ID",
        name: 'dossierId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['dossier_evidence_list'] } },
      },
      {
        displayName: "Dossier Evidence Group ID",
        name: 'dossierEvidenceGroupId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['dossier_evidence_list'] } },
      },
      {
        displayName: "Filter",
        name: 'filter',
        type: 'json',
        default: {},
        displayOptions: { show: { operation: ['dossier_evidence_list'] } },
      },
      {
        displayName: "Order",
        name: 'order',
        type: 'json',
        default: {},
        description: 'Sort direction / ordering for the results',
        displayOptions: { show: { operation: ['dossier_evidence_list'] } },
      },
      {
        displayName: "Page",
        name: 'page',
        type: 'json',
        default: {},
        description: 'Zero-based page number for paginated results (e.g. 0 for the first page)',
        displayOptions: { show: { operation: ['dossier_evidence_list'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['dossier_evidence_list_by_dossier'] } },
      },
      {
        displayName: "Dossier ID",
        name: 'dossierId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['dossier_evidence_list_by_dossier'] } },
      },
      {
        displayName: "Filter",
        name: 'filter',
        type: 'json',
        default: {},
        displayOptions: { show: { operation: ['dossier_evidence_list_by_dossier'] } },
      },
      {
        displayName: "Order",
        name: 'order',
        type: 'json',
        default: {},
        description: 'Sort direction / ordering for the results',
        displayOptions: { show: { operation: ['dossier_evidence_list_by_dossier'] } },
      },
      {
        displayName: "Page",
        name: 'page',
        type: 'json',
        default: {},
        description: 'Zero-based page number for paginated results (e.g. 0 for the first page)',
        displayOptions: { show: { operation: ['dossier_evidence_list_by_dossier'] } },
      },
      {
        displayName: "Dossier Evidence Group ID",
        name: 'dossierEvidenceGroupId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['dossier_evidence_get'] } },
      },
      {
        displayName: "Dossier ID",
        name: 'dossierId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['dossier_evidence_get'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['dossier_evidence_get'] } },
      },
      {
        displayName: "Dossier Evidence ID",
        name: 'dossierEvidenceId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['dossier_evidence_get'] } },
      },
      {
        displayName: "Dossier Evidence Group ID",
        name: 'dossierEvidenceGroupId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['dossier_evidence_delete'] } },
      },
      {
        displayName: "Dossier ID",
        name: 'dossierId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['dossier_evidence_delete'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['dossier_evidence_delete'] } },
      },
      {
        displayName: "Dossier Evidence ID",
        name: 'dossierEvidenceId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['dossier_evidence_delete'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_document_add'] } },
      },
      {
        displayName: "Notification Request ID",
        name: 'notificationRequestId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_document_add'] } },
      },
      {
        displayName: "ID",
        name: 'id',
        type: 'string',
        default: "",
        description: "UUID v4 identifier. Leave empty — the node generates it automatically.",
        displayOptions: { show: { operation: ['notification_document_add'] } },
      },
      {
        displayName: "File Name",
        name: 'fileName',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_document_add'] } },
      },
      {
        displayName: "Hash",
        name: 'hash',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_document_add'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_request_create'] } },
      },
      {
        displayName: "ID",
        name: 'id',
        type: 'string',
        default: "",
        description: "UUID v4 identifier. Leave empty — the node generates it automatically.",
        displayOptions: { show: { operation: ['notification_request_create'] } },
      },
      {
        displayName: "Type",
        name: 'type',
        type: 'options',
        options: [
          { name: "Accepted Or Not", value: "ACCEPTED_OR_NOT" },
          { name: "No Response", value: "NO_RESPONSE" },
          { name: "Received Agree", value: "RECEIVED_AGREE" },
        ],
        default: "NO_RESPONSE",
        displayOptions: { show: { operation: ['notification_request_create'] } },
      },
      {
        displayName: "Subject",
        name: 'subject',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_request_create'] } },
      },
      {
        displayName: "Content (HTML)",
        name: 'content',
        type: 'string',
        default: "",
        description: "Must be valid HTML. Supported tags only: <p>, <strong>, <em>, <ul><li>, <ol><li>. No other tags or CSS. Example: <p>Your document is <strong>ready</strong> for review.</p>",
        required: true,
        displayOptions: { show: { operation: ['notification_request_create'] } },
      },
      {
        displayName: "Language",
        name: 'language',
        type: 'options',
        options: [
          { name: "English (UK)", value: "en_GB" },
          { name: "Spanish (Spain)", value: "es_ES" },
        ],
        default: "en_GB",
        description: 'Language used for generated documents and notices',
        required: true,
        displayOptions: { show: { operation: ['notification_request_create'] } },
      },
      {
        displayName: "OTP By Default",
        name: 'otpByDefault',
        type: 'boolean',
        default: false,
        description: 'Whether to apply OTP by default to participants that do not state their own setting',
        displayOptions: { show: { operation: ['notification_request_create'] } },
      },
      {
        displayName: "Send WA URL By Default",
        name: 'sendWaUrlByDefault',
        type: 'boolean',
        default: false,
        description: 'Whether to deliver over WhatsApp by default for participants that do not state their own setting',
        displayOptions: { show: { operation: ['notification_request_create'] } },
      },
      {
        displayName: "Send SMS URL By Default",
        name: 'sendSmsUrlByDefault',
        type: 'boolean',
        default: false,
        description: "Whether to enable this option",
        displayOptions: { show: { operation: ['notification_request_create'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_request_send'] } },
      },
      {
        displayName: "Notification Request ID",
        name: 'notificationRequestId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_request_send'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_request_status'] } },
      },
      {
        displayName: "Notification Request ID",
        name: 'notificationRequestId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_request_status'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_receiver_add'] } },
      },
      {
        displayName: "Notification Request ID",
        name: 'notificationRequestId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_receiver_add'] } },
      },
      {
        displayName: "ID",
        name: 'id',
        type: 'string',
        default: "",
        description: "UUID v4 identifier. Leave empty — the node generates it automatically.",
        displayOptions: { show: { operation: ['notification_receiver_add'] } },
      },
      {
        displayName: "First Name",
        name: 'firstName',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_receiver_add'] } },
      },
      {
        displayName: "Last Name",
        name: 'lastName',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_receiver_add'] } },
      },
      {
        displayName: "Email",
        name: 'email',
        type: 'string',
								placeholder: 'name@email.com',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_receiver_add'] } },
      },
      {
        displayName: "Phone Number",
        name: 'phoneNumber',
        type: 'string',
        default: "",
        description: "Phone number. REQUIRED when the signature request uses signatureType ADVANCED (set in the Create Signature Request step); optional otherwise.",
        displayOptions: { show: { operation: ['notification_receiver_add'] } },
      },
      {
        displayName: "Phone Prefix",
        name: 'phonePrefix',
        type: 'string',
        default: "",
        description: "International dialling prefix for the phone (e.g. 34 for Spain). REQUIRED whenever a phone is used — OTP or WhatsApp delivery, and ADVANCED signatures.",
        displayOptions: { show: { operation: ['notification_receiver_add'] } },
      },
      {
        displayName: "OTP Required",
        name: 'otpRequired',
        type: 'boolean',
        default: false,
        description: "Whether to require an OTP code to open/sign. REQUIRED (true) for signature types that authenticate the signatory by phone, e.g. ADVANCED — the signatory phone must then also be supplied.",
        displayOptions: { show: { operation: ['notification_receiver_add'] } },
      },
      {
        displayName: "Send WA URL",
        name: 'sendWaUrl',
        type: 'boolean',
        default: false,
        description: "Whether to deliver the access URL over WhatsApp. Needs the signatory phone (with phonePrefix) to be supplied.",
        displayOptions: { show: { operation: ['notification_receiver_add'] } },
      },
      {
        displayName: "Send SMS URL",
        name: 'sendSmsUrl',
        type: 'boolean',
        default: false,
        description: "Whether to enable this option",
        displayOptions: { show: { operation: ['notification_receiver_add'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_certificate_get'] } },
      },
      {
        displayName: "Notification Request ID",
        name: 'notificationRequestId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_certificate_get'] } },
      },
      {
        displayName: "Receiver ID",
        name: 'receiverId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_certificate_get'] } },
      },
      {
        displayName: "ID",
        name: 'id',
        type: 'string',
        default: "",
        description: "UUID of the record. Fill it in: the node does not generate it for this operation.",
        displayOptions: { show: { operation: ['notification_certificate_get'] } },
      },
      {
        displayName: "Language",
        name: 'language',
        type: 'options',
        options: [
          { name: "English (UK)", value: "en_GB" },
          { name: "Spanish (Spain)", value: "es_ES" },
        ],
        default: "en_GB",
        description: 'Language used for generated documents and notices',
        required: true,
        displayOptions: { show: { operation: ['notification_certificate_get'] } },
      },
      {
        displayName: "Embedded Documents",
        name: 'embeddedDocuments',
        type: 'boolean',
        default: false,
        description: "Whether to enable this option. True embeds the notification's documents in the certificate (409 if the notification has none). Fixed when the certificate is created: to change it, use a new ID.",
        displayOptions: { show: { operation: ['notification_certificate_get'] } },
      },
      {
        displayName: "User ID",
        name: 'userId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_request_list'] } },
      },
      {
        displayName: "Filter",
        name: 'filter',
        type: 'json',
        default: {},
        displayOptions: { show: { operation: ['notification_request_list'] } },
      },
      {
        displayName: "Order",
        name: 'order',
        type: 'json',
        default: {},
        description: 'Sort direction / ordering for the results',
        displayOptions: { show: { operation: ['notification_request_list'] } },
      },
      {
        displayName: "Page",
        name: 'page',
        type: 'json',
        default: {},
        description: 'Zero-based page number for paginated results (e.g. 0 for the first page)',
        displayOptions: { show: { operation: ['notification_request_list'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_request_update'] } },
      },
      {
        displayName: "Notification Request ID",
        name: 'notificationRequestId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_request_update'] } },
      },
      {
        displayName: "Type",
        name: 'type',
        type: 'options',
        options: [
          { name: "Accepted Or Not", value: "ACCEPTED_OR_NOT" },
          { name: "No Response", value: "NO_RESPONSE" },
          { name: "Received Agree", value: "RECEIVED_AGREE" },
        ],
        default: "NO_RESPONSE",
        displayOptions: { show: { operation: ['notification_request_update'] } },
      },
      {
        displayName: "Subject",
        name: 'subject',
        type: 'string',
        default: "",
        displayOptions: { show: { operation: ['notification_request_update'] } },
      },
      {
        displayName: "Content (HTML)",
        name: 'content',
        type: 'string',
        default: "",
        description: "Must be valid HTML. Supported tags only: <p>, <strong>, <em>, <ul><li>, <ol><li>. No other tags or CSS. Example: <p>Your document is <strong>ready</strong> for review.</p>",
        required: true,
        displayOptions: { show: { operation: ['notification_request_update'] } },
      },
      {
        displayName: "Language",
        name: 'language',
        type: 'options',
        options: [
          { name: "English (UK)", value: "en_GB" },
          { name: "Spanish (Spain)", value: "es_ES" },
        ],
        default: "en_GB",
        description: 'Language used for generated documents and notices',
        required: true,
        displayOptions: { show: { operation: ['notification_request_update'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_request_delete'] } },
      },
      {
        displayName: "Notification Request ID",
        name: 'notificationRequestId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_request_delete'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        displayOptions: { show: { operation: ['notification_request_duplicate'] } },
      },
      {
        displayName: "Notification Request ID",
        name: 'notificationRequestId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_request_duplicate'] } },
      },
      {
        displayName: "ID",
        name: 'id',
        type: 'string',
        default: "",
        description: "UUID of the record. Fill it in: the node does not generate it for this operation.",
        displayOptions: { show: { operation: ['notification_request_duplicate'] } },
      },
      {
        displayName: "Subject",
        name: 'subject',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_request_duplicate'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_request_case_file_move'] } },
      },
      {
        displayName: "Notification Request ID",
        name: 'notificationRequestId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_request_case_file_move'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_receiver_list'] } },
      },
      {
        displayName: "Notification Request ID",
        name: 'notificationRequestId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_receiver_list'] } },
      },
      {
        displayName: "Filter",
        name: 'filter',
        type: 'json',
        default: {},
        displayOptions: { show: { operation: ['notification_receiver_list'] } },
      },
      {
        displayName: "Order",
        name: 'order',
        type: 'json',
        default: {},
        description: 'Sort direction / ordering for the results',
        displayOptions: { show: { operation: ['notification_receiver_list'] } },
      },
      {
        displayName: "Page",
        name: 'page',
        type: 'json',
        default: {},
        description: 'Zero-based page number for paginated results (e.g. 0 for the first page)',
        displayOptions: { show: { operation: ['notification_receiver_list'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_receiver_update'] } },
      },
      {
        displayName: "Notification Request ID",
        name: 'notificationRequestId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_receiver_update'] } },
      },
      {
        displayName: "Receiver ID",
        name: 'receiverId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_receiver_update'] } },
      },
      {
        displayName: "First Name",
        name: 'firstName',
        type: 'string',
        default: "",
        displayOptions: { show: { operation: ['notification_receiver_update'] } },
      },
      {
        displayName: "Last Name",
        name: 'lastName',
        type: 'string',
        default: "",
        displayOptions: { show: { operation: ['notification_receiver_update'] } },
      },
      {
        displayName: "Email",
        name: 'email',
        type: 'string',
								placeholder: 'name@email.com',
        default: "",
        displayOptions: { show: { operation: ['notification_receiver_update'] } },
      },
      {
        displayName: "Phone Prefix",
        name: 'phonePrefix',
        type: 'string',
        default: "",
        description: "International dialling prefix for the phone (e.g. 34 for Spain). REQUIRED whenever a phone is used — OTP or WhatsApp delivery, and ADVANCED signatures.",
        displayOptions: { show: { operation: ['notification_receiver_update'] } },
      },
      {
        displayName: "Phone Number",
        name: 'phoneNumber',
        type: 'string',
        default: "",
        description: "Phone number. REQUIRED when the signature request uses signatureType ADVANCED (set in the Create Signature Request step); optional otherwise.",
        displayOptions: { show: { operation: ['notification_receiver_update'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_receiver_delete'] } },
      },
      {
        displayName: "Notification Request ID",
        name: 'notificationRequestId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_receiver_delete'] } },
      },
      {
        displayName: "Receiver ID",
        name: 'receiverId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_receiver_delete'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_receiver_add_bulk'] } },
      },
      {
        displayName: "Notification Request ID",
        name: 'notificationRequestId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_receiver_add_bulk'] } },
      },
      {
        displayName: "Receivers",
        name: 'receivers',
        type: 'json',
        default: {},
        required: true,
        displayOptions: { show: { operation: ['notification_receiver_add_bulk'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_receiver_invalid_purge'] } },
      },
      {
        displayName: "Notification Request ID",
        name: 'notificationRequestId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_receiver_invalid_purge'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_document_list'] } },
      },
      {
        displayName: "Notification Request ID",
        name: 'notificationRequestId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_document_list'] } },
      },
      {
        displayName: "Filter",
        name: 'filter',
        type: 'json',
        default: {},
        displayOptions: { show: { operation: ['notification_document_list'] } },
      },
      {
        displayName: "Order",
        name: 'order',
        type: 'json',
        default: {},
        description: 'Sort direction / ordering for the results',
        displayOptions: { show: { operation: ['notification_document_list'] } },
      },
      {
        displayName: "Page",
        name: 'page',
        type: 'json',
        default: {},
        description: 'Zero-based page number for paginated results (e.g. 0 for the first page)',
        displayOptions: { show: { operation: ['notification_document_list'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_document_delete'] } },
      },
      {
        displayName: "Notification Request ID",
        name: 'notificationRequestId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_document_delete'] } },
      },
      {
        displayName: "Document ID",
        name: 'documentId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_document_delete'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_document_download_url'] } },
      },
      {
        displayName: "Notification Request ID",
        name: 'notificationRequestId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_document_download_url'] } },
      },
      {
        displayName: "Document ID",
        name: 'documentId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_document_download_url'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_certificate_list'] } },
      },
      {
        displayName: "Notification Request ID",
        name: 'notificationRequestId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_certificate_list'] } },
      },
      {
        displayName: "Receiver ID",
        name: 'receiverId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_certificate_list'] } },
      },
      {
        displayName: "Filter",
        name: 'filter',
        type: 'json',
        default: {},
        displayOptions: { show: { operation: ['notification_certificate_list'] } },
      },
      {
        displayName: "Order",
        name: 'order',
        type: 'json',
        default: {},
        description: 'Sort direction / ordering for the results',
        displayOptions: { show: { operation: ['notification_certificate_list'] } },
      },
      {
        displayName: "Page",
        name: 'page',
        type: 'json',
        default: {},
        description: 'Zero-based page number for paginated results (e.g. 0 for the first page)',
        displayOptions: { show: { operation: ['notification_certificate_list'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_certificate_document_url'] } },
      },
      {
        displayName: "Notification Request ID",
        name: 'notificationRequestId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_certificate_document_url'] } },
      },
      {
        displayName: "Receiver ID",
        name: 'receiverId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_certificate_document_url'] } },
      },
      {
        displayName: "Certificate ID",
        name: 'certificateId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_certificate_document_url'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_certificate_package_url'] } },
      },
      {
        displayName: "Notification Request ID",
        name: 'notificationRequestId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_certificate_package_url'] } },
      },
      {
        displayName: "Receiver ID",
        name: 'receiverId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_certificate_package_url'] } },
      },
      {
        displayName: "Certificate ID",
        name: 'certificateId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['notification_certificate_package_url'] } },
      },
      {
        displayName: "ID",
        name: 'id',
        type: 'string',
        default: "",
        description: "UUID v4 identifier. Leave empty — the node generates it automatically.",
        displayOptions: { show: { operation: ['case_file_create'] } },
      },
      {
        displayName: "Name",
        name: 'name',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['case_file_create'] } },
      },
      {
        displayName: "Item Description",
        name: 'description',
        type: 'string',
        default: "",
        description: "Short plain-text description (e.g. \"My case file\"). Required by the API.",
        required: true,
        displayOptions: { show: { operation: ['case_file_create'] } },
      },
      {
        displayName: "Use Case ID",
        name: 'useCaseId',
        type: 'string',
        default: "063a016a-1d62-4b7b-a24f-7cf4d1d289bf",
        description: "UUID of the use case. Default is the general GoCertius use case (063a016a-1d62-4b7b-a24f-7cf4d1d289bf). Change only if you need a specific use case.",
        required: true,
        displayOptions: { show: { operation: ['case_file_create'] } },
      },
      {
        displayName: "User ID",
        name: 'userId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['case_file_list'] } },
      },
      {
        displayName: "Filter",
        name: 'filter',
        type: 'json',
        default: {},
        displayOptions: { show: { operation: ['case_file_list'] } },
      },
      {
        displayName: "Order",
        name: 'order',
        type: 'json',
        default: {},
        description: 'Sort direction / ordering for the results',
        displayOptions: { show: { operation: ['case_file_list'] } },
      },
      {
        displayName: "Page",
        name: 'page',
        type: 'json',
        default: {},
        description: 'Zero-based page number for paginated results (e.g. 0 for the first page)',
        displayOptions: { show: { operation: ['case_file_list'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['case_file_get'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['case_file_update'] } },
      },
      {
        displayName: "Status",
        name: 'status',
        type: 'options',
        options: [
          { name: "Closed", value: "CLOSED" },
          { name: "Open", value: "OPEN" },
        ],
        default: "OPEN",
        description: "OPEN or CLOSED. OPEN is the state every case file is created in; it accepts new evidence groups and evidences. CLOSED: creating evidence groups and evidences (evidence_group_create, evidence_create) is refused while the case file stays closed.",
        displayOptions: { show: { operation: ['case_file_update'] } },
      },
      {
        displayName: "Name",
        name: 'name',
        type: 'string',
        default: "",
        displayOptions: { show: { operation: ['case_file_update'] } },
      },
      {
        displayName: "Item Description",
        name: 'description',
        type: 'string',
        default: "",
        description: "Short plain-text description (e.g. \"My case file\"). Required by the API.",
        required: true,
        displayOptions: { show: { operation: ['case_file_update'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['chat_create'] } },
      },
      {
        displayName: "ID",
        name: 'id',
        type: 'string',
        default: "",
        description: "UUID v4 identifier. Leave empty — the node generates it automatically.",
        displayOptions: { show: { operation: ['chat_create'] } },
      },
      {
        displayName: "Title",
        name: 'title',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['chat_create'] } },
      },
      {
        displayName: "Service Title",
        name: 'serviceTitle',
        type: 'string',
        default: "",
        displayOptions: { show: { operation: ['chat_create'] } },
      },
      {
        displayName: "Service Description",
        name: 'serviceDescription',
        type: 'string',
        default: "",
        displayOptions: { show: { operation: ['chat_create'] } },
      },
      {
        displayName: "Service",
        name: 'service',
        type: 'options',
        options: [
          { name: "Telegram", value: "Telegram" },
        ],
        default: "Telegram",
        required: true,
        displayOptions: { show: { operation: ['chat_create'] } },
      },
      {
        displayName: "Language",
        name: 'language',
        type: 'options',
        options: [
          { name: "English (UK)", value: "en_GB" },
          { name: "Spanish (Spain)", value: "es_ES" },
        ],
        default: "en_GB",
        description: 'Language used for generated documents and notices',
        required: true,
        displayOptions: { show: { operation: ['chat_create'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['chat_get'] } },
      },
      {
        displayName: "Chat ID",
        name: 'chatId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['chat_get'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['chat_invitation_url'] } },
      },
      {
        displayName: "Chat ID",
        name: 'chatId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['chat_invitation_url'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['chat_certificate_create'] } },
      },
      {
        displayName: "Chat ID",
        name: 'chatId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['chat_certificate_create'] } },
      },
      {
        displayName: "ID",
        name: 'id',
        type: 'string',
        default: "",
        description: "UUID v4 identifier. Leave empty — the node generates it automatically.",
        displayOptions: { show: { operation: ['chat_certificate_create'] } },
      },
      {
        displayName: "Name",
        name: 'name',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['chat_certificate_create'] } },
      },
      {
        displayName: "Language",
        name: 'language',
        type: 'options',
        options: [
          { name: "English (UK)", value: "en_GB" },
          { name: "Spanish (Spain)", value: "es_ES" },
        ],
        default: "en_GB",
        description: 'Language used for generated documents and notices',
        required: true,
        displayOptions: { show: { operation: ['chat_certificate_create'] } },
      },
      {
        displayName: "Chat Messages From",
        name: 'chatMessagesFrom',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['chat_certificate_create'] } },
      },
      {
        displayName: "Chat Messages To",
        name: 'chatMessagesTo',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['chat_certificate_create'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        description: "UUID of the case file that owns the chat",
        required: true,
        displayOptions: { show: { operation: ['chat_certificate_get'] } },
      },
      {
        displayName: "Chat ID",
        name: 'chatId',
        type: 'string',
        default: "",
        description: "UUID of the chat",
        required: true,
        displayOptions: { show: { operation: ['chat_certificate_get'] } },
      },
      {
        displayName: "ID",
        name: 'id',
        type: 'string',
        default: "",
        description: "UUID of the certificate to retrieve",
        displayOptions: { show: { operation: ['chat_certificate_get'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['chat_list'] } },
      },
      {
        displayName: "Filter",
        name: 'filter',
        type: 'json',
        default: {},
        displayOptions: { show: { operation: ['chat_list'] } },
      },
      {
        displayName: "Order",
        name: 'order',
        type: 'json',
        default: {},
        description: 'Sort direction / ordering for the results',
        displayOptions: { show: { operation: ['chat_list'] } },
      },
      {
        displayName: "Page",
        name: 'page',
        type: 'json',
        default: {},
        description: 'Zero-based page number for paginated results (e.g. 0 for the first page)',
        displayOptions: { show: { operation: ['chat_list'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['chat_message_list'] } },
      },
      {
        displayName: "Chat ID",
        name: 'chatId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['chat_message_list'] } },
      },
      {
        displayName: "Filter",
        name: 'filter',
        type: 'json',
        default: {},
        displayOptions: { show: { operation: ['chat_message_list'] } },
      },
      {
        displayName: "Order",
        name: 'order',
        type: 'json',
        default: {},
        description: 'Sort direction / ordering for the results',
        displayOptions: { show: { operation: ['chat_message_list'] } },
      },
      {
        displayName: "Page",
        name: 'page',
        type: 'json',
        default: {},
        description: 'Zero-based page number for paginated results (e.g. 0 for the first page)',
        displayOptions: { show: { operation: ['chat_message_list'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['chat_participant_list'] } },
      },
      {
        displayName: "Chat ID",
        name: 'chatId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['chat_participant_list'] } },
      },
      {
        displayName: "Filter",
        name: 'filter',
        type: 'json',
        default: {},
        displayOptions: { show: { operation: ['chat_participant_list'] } },
      },
      {
        displayName: "Order",
        name: 'order',
        type: 'json',
        default: {},
        description: 'Sort direction / ordering for the results',
        displayOptions: { show: { operation: ['chat_participant_list'] } },
      },
      {
        displayName: "Page",
        name: 'page',
        type: 'json',
        default: {},
        description: 'Zero-based page number for paginated results (e.g. 0 for the first page)',
        displayOptions: { show: { operation: ['chat_participant_list'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_group_create'] } },
      },
      {
        displayName: "Request ID",
        name: 'requestId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_group_create'] } },
      },
      {
        displayName: "ID",
        name: 'id',
        type: 'string',
        default: "",
        description: "UUID v4 identifier. Leave empty — the node generates it automatically.",
        displayOptions: { show: { operation: ['signature_group_create'] } },
      },
      {
        displayName: "Document ID",
        name: 'documentId',
        type: 'string',
        default: "",
        displayOptions: { show: { operation: ['signature_group_create'] } },
      },
      {
        displayName: "Type",
        name: 'type',
        type: 'options',
        options: [
          { name: "Document", value: "Document" },
          { name: "Document Signatory", value: "DocumentSignatory" },
          { name: "Signatory", value: "Signatory" },
        ],
        default: "Document",
        required: true,
        displayOptions: { show: { operation: ['signature_group_create'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_group_list'] } },
      },
      {
        displayName: "Request ID",
        name: 'requestId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_group_list'] } },
      },
      {
        displayName: "Filter",
        name: 'filter',
        type: 'json',
        default: {},
        displayOptions: { show: { operation: ['signature_group_list'] } },
      },
      {
        displayName: "Order",
        name: 'order',
        type: 'json',
        default: {},
        description: 'Sort direction / ordering for the results',
        displayOptions: { show: { operation: ['signature_group_list'] } },
      },
      {
        displayName: "Page",
        name: 'page',
        type: 'json',
        default: {},
        description: 'Zero-based page number for paginated results (e.g. 0 for the first page)',
        displayOptions: { show: { operation: ['signature_group_list'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_request_create'] } },
      },
      {
        displayName: "ID",
        name: 'id',
        type: 'string',
        default: "",
        description: "UUID v4 identifier. Leave empty — the node generates it automatically.",
        displayOptions: { show: { operation: ['signature_request_create'] } },
      },
      {
        displayName: "Name",
        name: 'name',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_request_create'] } },
      },
      {
        displayName: "Language",
        name: 'language',
        type: 'options',
        options: [
          { name: "English (UK)", value: "en_GB" },
          { name: "Spanish (Spain)", value: "es_ES" },
        ],
        default: "en_GB",
        description: 'Language used for generated documents and notices',
        required: true,
        displayOptions: { show: { operation: ['signature_request_create'] } },
      },
      {
        displayName: "Signature Type",
        name: 'signatureType',
        type: 'options',
        options: [
          { name: "Advanced", value: "ADVANCED" },
          { name: "Interposition", value: "INTERPOSITION" },
          { name: "With Certificate", value: "WITH_CERTIFICATE" },
        ],
        default: "INTERPOSITION",
        description: "How the document is signed. INTERPOSITION = the platform mediates (e.g. OTP). ADVANCED = advanced electronic signature (requires the signatory phone).",
        required: true,
        displayOptions: { show: { operation: ['signature_request_create'] } },
      },
      {
        displayName: "Dashboard URL",
        name: 'dashboardUrl',
        type: 'options',
        options: [
          { name: "Anonymized", value: "ANONYMIZED" },
          { name: "None", value: "NONE" },
        ],
        default: "NONE",
        displayOptions: { show: { operation: ['signature_request_create'] } },
      },
      {
        displayName: "Sequence",
        name: 'sequence',
        type: 'options',
        options: [
          { name: "Configurable", value: "CONFIGURABLE" },
          { name: "Parallel", value: "PARALLEL" },
        ],
        default: "PARALLEL",
        description: "Signing order. Leave at 0 for PARALLEL signing (all signatories sign at once — the API default). Set 1, 2, 3… only to require a sequential order.",
        displayOptions: { show: { operation: ['signature_request_create'] } },
      },
      {
        displayName: "Deadline",
        name: 'deadline',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_request_create'] } },
      },
      {
        displayName: "Objective ID",
        name: 'objectiveId',
        type: 'string',
        default: "",
        displayOptions: { show: { operation: ['signature_request_create'] } },
      },
      {
        displayName: "Close Condition",
        name: 'closeCondition',
        type: 'options',
        options: [
          { name: "All Required", value: "ALL_REQUIRED" },
          { name: "Partial Allowed", value: "PARTIAL_ALLOWED" },
        ],
        default: "ALL_REQUIRED",
        displayOptions: { show: { operation: ['signature_request_create'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_request_get'] } },
      },
      {
        displayName: "Request ID",
        name: 'requestId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_request_get'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_request_cancel'] } },
      },
      {
        displayName: "Request ID",
        name: 'requestId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_request_cancel'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        description: "UUID of the case file",
        required: true,
        displayOptions: { show: { operation: ['signature_request_add_document'] } },
      },
      {
        displayName: "Request ID",
        name: 'requestId',
        type: 'string',
        default: "",
        description: "UUID of the signature request (DRAFT)",
        required: true,
        displayOptions: { show: { operation: ['signature_request_add_document'] } },
      },
      {
        displayName: "ID",
        name: 'id',
        type: 'string',
        default: "",
        description: "UUID for the document — becomes documentId for coordinate_set and certificate_get",
        displayOptions: { show: { operation: ['signature_request_add_document'] } },
      },
      {
        displayName: "Title",
        name: 'title',
        type: 'string',
        default: "",
        description: "Document title shown to signatories",
        required: true,
        displayOptions: { show: { operation: ['signature_request_add_document'] } },
      },
      {
        displayName: "File Name",
        name: 'fileName',
        type: 'string',
        default: "",
        description: "File name including extension (e.g. contract.pdf)",
        required: true,
        displayOptions: { show: { operation: ['signature_request_add_document'] } },
      },
      {
        displayName: "Hash",
        name: 'hash',
        type: 'string',
        default: "",
        description: "SHA-256 hex digest of the PDF content (64 hex chars)",
        required: true,
        displayOptions: { show: { operation: ['signature_request_add_document'] } },
      },
      {
        displayName: "Group ID",
        name: 'groupId',
        type: 'string',
        default: "",
        description: "For CONFIGURABLE sequence: ID of a Document type group",
        displayOptions: { show: { operation: ['signature_request_add_document'] } },
      },
      {
        displayName: "Convert To PDF",
        name: 'convertToPdf',
        type: 'boolean',
        default: false,
        description: "Whether to convert non-PDF to PDF before processing",
        displayOptions: { show: { operation: ['signature_request_add_document'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_document_list'] } },
      },
      {
        displayName: "Request ID",
        name: 'requestId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_document_list'] } },
      },
      {
        displayName: "Filter",
        name: 'filter',
        type: 'json',
        default: {},
        displayOptions: { show: { operation: ['signature_document_list'] } },
      },
      {
        displayName: "Order",
        name: 'order',
        type: 'json',
        default: {},
        description: 'Sort direction / ordering for the results',
        displayOptions: { show: { operation: ['signature_document_list'] } },
      },
      {
        displayName: "Page",
        name: 'page',
        type: 'json',
        default: {},
        description: 'Zero-based page number for paginated results (e.g. 0 for the first page)',
        displayOptions: { show: { operation: ['signature_document_list'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_document_signatory_list'] } },
      },
      {
        displayName: "Request ID",
        name: 'requestId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_document_signatory_list'] } },
      },
      {
        displayName: "Document ID",
        name: 'documentId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_document_signatory_list'] } },
      },
      {
        displayName: "Page",
        name: 'page',
        type: 'json',
        default: {},
        description: 'Zero-based page number for paginated results (e.g. 0 for the first page)',
        displayOptions: { show: { operation: ['signature_document_signatory_list'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_document_observer_list'] } },
      },
      {
        displayName: "Request ID",
        name: 'requestId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_document_observer_list'] } },
      },
      {
        displayName: "Document ID",
        name: 'documentId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_document_observer_list'] } },
      },
      {
        displayName: "Page",
        name: 'page',
        type: 'json',
        default: {},
        description: 'Zero-based page number for paginated results (e.g. 0 for the first page)',
        displayOptions: { show: { operation: ['signature_document_observer_list'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_signatory_progress_list'] } },
      },
      {
        displayName: "Request ID",
        name: 'requestId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_signatory_progress_list'] } },
      },
      {
        displayName: "Signatory ID",
        name: 'signatoryId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_signatory_progress_list'] } },
      },
      {
        displayName: "Filter",
        name: 'filter',
        type: 'json',
        default: {},
        displayOptions: { show: { operation: ['signature_signatory_progress_list'] } },
      },
      {
        displayName: "Order",
        name: 'order',
        type: 'json',
        default: {},
        description: 'Sort direction / ordering for the results',
        displayOptions: { show: { operation: ['signature_signatory_progress_list'] } },
      },
      {
        displayName: "Page",
        name: 'page',
        type: 'json',
        default: {},
        description: 'Zero-based page number for paginated results (e.g. 0 for the first page)',
        displayOptions: { show: { operation: ['signature_signatory_progress_list'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_participant_create'] } },
      },
      {
        displayName: "Request ID",
        name: 'requestId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_participant_create'] } },
      },
      {
        displayName: "ID",
        name: 'id',
        type: 'string',
        default: "",
        description: "UUID v4 identifier. Leave empty — the node generates it automatically.",
        displayOptions: { show: { operation: ['signature_participant_create'] } },
      },
      {
        displayName: "Group ID",
        name: 'groupId',
        type: 'string',
        default: "",
        displayOptions: { show: { operation: ['signature_participant_create'] } },
      },
      {
        displayName: "Role",
        name: 'role',
        type: 'options',
        options: [
          { name: "Observer", value: "OBSERVER" },
          { name: "Signatory", value: "SIGNATORY" },
          { name: "Validator", value: "VALIDATOR" },
        ],
        default: "SIGNATORY",
        required: true,
        displayOptions: { show: { operation: ['signature_participant_create'] } },
      },
      {
        displayName: "First Name",
        name: 'firstName',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_participant_create'] } },
      },
      {
        displayName: "Last Name",
        name: 'lastName',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_participant_create'] } },
      },
      {
        displayName: "Email",
        name: 'email',
        type: 'string',
								placeholder: 'name@email.com',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_participant_create'] } },
      },
      {
        displayName: "Link To All Documents",
        name: 'linkToAllDocuments',
        type: 'boolean',
        default: false,
        description: "Whether to enable this option",
        displayOptions: { show: { operation: ['signature_participant_create'] } },
      },
      {
        displayName: "Send WA URL",
        name: 'sendWaUrl',
        type: 'boolean',
        default: false,
        description: "Whether to deliver the access URL over WhatsApp. Needs the signatory phone (with phonePrefix) to be supplied.",
        displayOptions: { show: { operation: ['signature_participant_create'] } },
      },
      {
        displayName: "Send SMS URL",
        name: 'sendSmsUrl',
        type: 'boolean',
        default: false,
        description: "Whether to also send this signatory the signing link by SMS (RCS), where the platform enables SMS links. Only for role SIGNATORY on an INTERPOSITION or WITH_CERTIFICATE request: the API rejects it for ADVANCED requests and for observers and validators. Needs phonePrefix (with its leading +, e.g. +34) and phoneNumber.",
        displayOptions: { show: { operation: ['signature_participant_create'] } },
      },
      {
        displayName: "Phone Number",
        name: 'phoneNumber',
        type: 'string',
        default: "",
        description: "Phone number. REQUIRED when the signature request uses signatureType ADVANCED (set in the Create Signature Request step); optional otherwise.",
        displayOptions: { show: { operation: ['signature_participant_create'] } },
      },
      {
        displayName: "Phone Prefix",
        name: 'phonePrefix',
        type: 'string',
        default: "",
        description: "International dialling prefix for the phone (e.g. 34 for Spain). REQUIRED whenever a phone is used — OTP or WhatsApp delivery, and ADVANCED signatures.",
        displayOptions: { show: { operation: ['signature_participant_create'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_participant_add_bulk'] } },
      },
      {
        displayName: "Request ID",
        name: 'requestId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_participant_add_bulk'] } },
      },
      {
        displayName: "Participants",
        name: 'participants',
        type: 'json',
        default: {},
        required: true,
        displayOptions: { show: { operation: ['signature_participant_add_bulk'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_participant_list'] } },
      },
      {
        displayName: "Request ID",
        name: 'requestId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_participant_list'] } },
      },
      {
        displayName: "Filter",
        name: 'filter',
        type: 'json',
        default: {},
        displayOptions: { show: { operation: ['signature_participant_list'] } },
      },
      {
        displayName: "Order",
        name: 'order',
        type: 'json',
        default: {},
        description: 'Sort direction / ordering for the results',
        displayOptions: { show: { operation: ['signature_participant_list'] } },
      },
      {
        displayName: "Page",
        name: 'page',
        type: 'json',
        default: {},
        description: 'Zero-based page number for paginated results (e.g. 0 for the first page)',
        displayOptions: { show: { operation: ['signature_participant_list'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_participant_update'] } },
      },
      {
        displayName: "Request ID",
        name: 'requestId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_participant_update'] } },
      },
      {
        displayName: "Participant ID",
        name: 'participantId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_participant_update'] } },
      },
      {
        displayName: "Group ID",
        name: 'groupId',
        type: 'string',
        default: "",
        displayOptions: { show: { operation: ['signature_participant_update'] } },
      },
      {
        displayName: "First Name",
        name: 'firstName',
        type: 'string',
        default: "",
        displayOptions: { show: { operation: ['signature_participant_update'] } },
      },
      {
        displayName: "Last Name",
        name: 'lastName',
        type: 'string',
        default: "",
        displayOptions: { show: { operation: ['signature_participant_update'] } },
      },
      {
        displayName: "Email",
        name: 'email',
        type: 'string',
								placeholder: 'name@email.com',
        default: "",
        displayOptions: { show: { operation: ['signature_participant_update'] } },
      },
      {
        displayName: "Phone Prefix",
        name: 'phonePrefix',
        type: 'string',
        default: "",
        description: "International dialling prefix for the phone (e.g. 34 for Spain). REQUIRED whenever a phone is used — OTP or WhatsApp delivery, and ADVANCED signatures.",
        displayOptions: { show: { operation: ['signature_participant_update'] } },
      },
      {
        displayName: "Phone Number",
        name: 'phoneNumber',
        type: 'string',
        default: "",
        description: "Phone number. REQUIRED when the signature request uses signatureType ADVANCED (set in the Create Signature Request step); optional otherwise.",
        displayOptions: { show: { operation: ['signature_participant_update'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_participant_delete'] } },
      },
      {
        displayName: "Request ID",
        name: 'requestId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_participant_delete'] } },
      },
      {
        displayName: "Participant ID",
        name: 'participantId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_participant_delete'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_participant_invalid_purge'] } },
      },
      {
        displayName: "Request ID",
        name: 'requestId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_participant_invalid_purge'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['assign_validator_to_signatory'] } },
      },
      {
        displayName: "Request ID",
        name: 'requestId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['assign_validator_to_signatory'] } },
      },
      {
        displayName: "Signatory ID",
        name: 'signatoryId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['assign_validator_to_signatory'] } },
      },
      {
        displayName: "Validator IDs",
        name: 'validatorIds',
        type: 'json',
        default: {},
        required: true,
        displayOptions: { show: { operation: ['assign_validator_to_signatory'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_validator_list'] } },
      },
      {
        displayName: "Request ID",
        name: 'requestId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_validator_list'] } },
      },
      {
        displayName: "Signatory ID",
        name: 'signatoryId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_validator_list'] } },
      },
      {
        displayName: "Page",
        name: 'page',
        type: 'json',
        default: {},
        description: 'Zero-based page number for paginated results (e.g. 0 for the first page)',
        displayOptions: { show: { operation: ['signature_validator_list'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_validator_unassign'] } },
      },
      {
        displayName: "Request ID",
        name: 'requestId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_validator_unassign'] } },
      },
      {
        displayName: "Signatory ID",
        name: 'signatoryId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_validator_unassign'] } },
      },
      {
        displayName: "Validator ID",
        name: 'validatorId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_validator_unassign'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['activate_signature_request'] } },
      },
      {
        displayName: "Request ID",
        name: 'requestId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['activate_signature_request'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_coordinate_set'] } },
      },
      {
        displayName: "Request ID",
        name: 'requestId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_coordinate_set'] } },
      },
      {
        displayName: "Document ID",
        name: 'documentId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_coordinate_set'] } },
      },
      {
        displayName: "Signatory ID",
        name: 'signatoryId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_coordinate_set'] } },
      },
      {
        displayName: "Coordinates",
        name: 'coordinates',
        type: 'json',
        default: {},
        required: true,
        displayOptions: { show: { operation: ['signature_coordinate_set'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_certificate_get'] } },
      },
      {
        displayName: "Request ID",
        name: 'requestId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_certificate_get'] } },
      },
      {
        displayName: "Document ID",
        name: 'documentId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_certificate_get'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_request_list'] } },
      },
      {
        displayName: "Filter",
        name: 'filter',
        type: 'json',
        default: {},
        displayOptions: { show: { operation: ['signature_request_list'] } },
      },
      {
        displayName: "Order",
        name: 'order',
        type: 'json',
        default: {},
        description: 'Sort direction / ordering for the results',
        displayOptions: { show: { operation: ['signature_request_list'] } },
      },
      {
        displayName: "Page",
        name: 'page',
        type: 'json',
        default: {},
        description: 'Zero-based page number for paginated results (e.g. 0 for the first page)',
        displayOptions: { show: { operation: ['signature_request_list'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_document_signed_url'] } },
      },
      {
        displayName: "Request ID",
        name: 'requestId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_document_signed_url'] } },
      },
      {
        displayName: "Document ID",
        name: 'documentId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_document_signed_url'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_certificate_package_url'] } },
      },
      {
        displayName: "Request ID",
        name: 'requestId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_certificate_package_url'] } },
      },
      {
        displayName: "Document ID",
        name: 'documentId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_certificate_package_url'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_request_resend'] } },
      },
      {
        displayName: "Request ID",
        name: 'requestId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_request_resend'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_request_close'] } },
      },
      {
        displayName: "Request ID",
        name: 'requestId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { operation: ['signature_request_close'] } },
      },
      {
        displayName: "Case File ID",
        name: 'caseFileId',
        type: 'string',
        default: "",
        required: true,
        displayOptions: { show: { '@version': [1], operation: ['case_file_delete'] } },
      },
      {
        displayName: 'Additional Fields',
        name: 'additionalFields',
        type: 'collection',
        placeholder: 'Add Field',
        default: {},
        displayOptions: { show: { operation: ['dossier_update'] } },
        options: [
          {
            displayName: "Validity From",
            name: 'validityFrom',
            type: 'string',
            description: "ISO 8601 datetime (e.g. 2026-01-01T00:00:00.000Z). Leave empty — defaults to now.",
            default: "",
          },
          {
            displayName: "Validity To",
            name: 'validityTo',
            type: 'string',
            description: "ISO 8601 datetime. Leave empty — defaults to 1 year from now.",
            default: "",
          },
        ],
      },
      {
        displayName: 'Additional Fields',
        name: 'additionalFields',
        type: 'collection',
        placeholder: 'Add Field',
        default: {},
        displayOptions: { show: { operation: ['notification_document_add'] } },
        options: [
          {
            displayName: "File Size",
            name: 'fileSize',
            type: 'number',
            default: 0,
          },
        ],
      },
      {
        displayName: 'Additional Fields',
        name: 'additionalFields',
        type: 'collection',
        placeholder: 'Add Field',
        default: {},
        displayOptions: { show: { operation: ['case_file_create'] } },
        options: [
          {
            displayName: "Reference",
            name: 'reference',
            type: 'string',
            description: "Optional user-defined reference code (max 32 chars, e.g. \"EXP-2026-001\"). Do not use a UUID.",
            default: "",
          },
        ],
      },
      {
        displayName: 'Additional Fields',
        name: 'additionalFields',
        type: 'collection',
        placeholder: 'Add Field',
        default: {},
        displayOptions: { show: { operation: ['case_file_update'] } },
        options: [
          {
            displayName: "Reference",
            name: 'reference',
            type: 'string',
            description: "Optional user-defined reference code (max 32 chars, e.g. \"EXP-2026-001\"). Do not use a UUID.",
            default: "",
          },
        ],
      },
      {
        displayName: 'Additional Fields',
        name: 'additionalFields',
        type: 'collection',
        placeholder: 'Add Field',
        default: {},
        displayOptions: { show: { operation: ['signature_request_add_document'] } },
        options: [
          {
            displayName: "File Size",
            name: 'fileSize',
            type: 'number',
            description: "File size in bytes (optional)",
            default: 0,
          },
        ],
      },
    ],
  };

  // Credential test. The User Key exchange posts the key in the request BODY and
  // reads the session token out of the response, which ICredentialTestRequest cannot
  // express — hence a programmatic test wired up via `testedBy` above. It mirrors
  // execute()'s auth block so the green check means the same thing the node will do
  // at run time, and it reports the misconfigurations the user can actually fix
  // rather than a bare HTTP code.
  methods = {
    credentialTest: {
      async testAuth(
        this: ICredentialTestFunctions,
        credential: ICredentialsDecrypted,
      ): Promise<INodeCredentialTestResult> {
        const creds = (credential.data ?? {}) as IDataObject;
        const baseUrl = String(creds.baseUrl ?? '').replace(/\/$/, '');
        const userKey = String(creds.userKey ?? '').trim();
        if (!baseUrl) {
          return { status: 'Error', message: 'Base URL is empty.' };
        }
        // n8n's `required: true` is a form hint, not an enforced non-empty value —
        // without this guard an empty key is POSTed and the user gets a bare 401.
        if (!userKey) {
          // Named the change, not just the missing field: the people who hit this
          // are upgrading from a credential that had an e-mail and a password, and
          // 'A User Key is required.' left them to work out on their own why the
          // two fields they had filled in are gone.
          return {
            status: 'Error',
            message:
              'This credential needs a User Key. It no longer accepts an e-mail and password: ' +
              'password sign-in now requires an interactive second factor (2FA / biometric), ' +
              'which cannot complete in an unattended workflow. Paste your User Key above and ' +
              'save — see "Upgrading" in the node README.',
          };
        }
        try {
          const keyRes = await fetch(`${baseUrl}/user-keys/session`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ key: userKey }),
          });
          if (keyRes.status === 404) {
            return {
              status: 'Error',
              message: 'User Key sign-in is not available on this environment (POST /user-keys/session returned 404). Point Base URL at an environment where User Keys are enabled.',
            };
          }
          if (!keyRes.ok) {
            return { status: 'Error', message: `User Key rejected (HTTP ${keyRes.status}).` };
          }
          const keyBody = await keyRes.json() as { jwt?: string; token?: string };
          if (!(keyBody.jwt ?? keyBody.token)) {
            return { status: 'Error', message: 'The User Key exchange returned no session token.' };
          }
          return { status: 'OK', message: 'Authentication successful.' };
        } catch (error) {
          return { status: 'Error', message: `Could not reach ${baseUrl}: ${(error as Error).message}` };
        }
      },
    },
  };

  async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
    const items = this.getInputData();
    const out: INodeExecutionData[] = [];
    const creds = await this.getCredentials('gocertiusApi');
    const baseUrl = String(creds.baseUrl ?? '').replace(/\/$/, '');

    // --- Obtain Bearer token (once per execute call) ---
    // Auth: one flow. A User Key (long-lived, issued out-of-band) is exchanged at
    // POST /user-keys/session for the short-lived session JWT used as the Bearer.
    // Minting is wrapped in a function so a 401 mid-run can re-mint and replay the
    // call (the JWT is short-lived; a workflow may run longer than it lives).
    const userKey = String(creds.userKey ?? '').trim();
    // n8n's `required: true` is a form hint, not an enforced non-empty value —
    // without this guard an empty key is POSTed and the user gets a bare 401.
    if (!userKey) {
      throw new NodeOperationError(
        this.getNode(),
        'The GoCertius API credential has no User Key.',
        {
          description:
            'It no longer accepts an e-mail and password: password sign-in now requires an ' +
            'interactive second factor (2FA / biometric), which cannot complete in an ' +
            'unattended workflow. Open the GoCertius API credential, paste your User Key, ' +
            'and save. Editing it in place is enough — you do not need to re-select it on this ' +
            'node. See "Upgrading" in the node README.',
        },
      );
    }
    const obtainBearer = async (): Promise<string> => {
      const keyRes = await fetch(`${baseUrl}/user-keys/session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // The key travels in the BODY, not as a Bearer header.
        body: JSON.stringify({ key: userKey }),
      });
      if (keyRes.status === 404) {
        throw new NodeOperationError(this.getNode(), 'User Key sign-in is not available on this environment (POST /user-keys/session returned 404). Point Base URL at an environment where User Keys are enabled.');
      }
      if (!keyRes.ok) {
        const keyErr = await keyRes.json().catch(() => ({ message: `HTTP ${keyRes.status}` }));
        throw new NodeApiError(this.getNode(), keyErr as never, { httpCode: String(keyRes.status) });
      }
      const keyBody = await keyRes.json() as { jwt?: string; token?: string };
      return keyBody.jwt ?? keyBody.token ?? '';
    };
    let bearer = await obtainBearer();

    // --- Per-item REST calls ---
    for (let i = 0; i < items.length; i++) {
      try {
        const operation = this.getNodeParameter('operation', i) as string;
        const meta = OPERATION_META[operation];
        if (!meta) {
          throw new NodeOperationError(this.getNode(), `Unknown operation: ${operation}`, { itemIndex: i });
        }
        if (meta.stub) {
          throw new NodeOperationError(
            this.getNode(),
            `Operation '${operation}' is not available in this connector.`,
            { itemIndex: i },
          );
        }
        if (meta.signIn) {
          // This operation's endpoint is the one the node signs in at. Sent as the
          // REST call below it would carry no key — the operation takes no
          // parameters — and the API answers 401. The sign-in it names has already
          // happened: the Bearer was obtained there, with the credential's User Key,
          // when this run started. So it answers with that session: who signed in and
          // until when. Never the token.
          //
          // Looking up the user never throws: it must not fail a sign-in that
          // succeeded, so what went wrong is reported next to the session instead.
          const readUser = async (): Promise<{ status: number; id?: string; error?: string }> => {
            try {
              const res = await fetch(`${baseUrl}/profile`, {
                headers: { Authorization: `Bearer ${bearer}` },
              });
              if (!res.ok) return { status: res.status, error: `GET /profile returned HTTP ${res.status}` };
              const profile = await res.json() as { id?: unknown };
              return typeof profile.id === 'string' && profile.id !== ''
                ? { status: res.status, id: profile.id }
                : { status: res.status, error: 'GET /profile returned no id' };
            } catch (error) {
              return { status: 0, error: error instanceof Error ? error.message : String(error) };
            }
          };
          let user = await readUser();
          // Same replay as every other call: an item reached late in a long run can
          // find the session expired. A sign-in refused here fails the operation.
          if (user.status === 401) {
            bearer = await obtainBearer();
            user = await readUser();
          }
          const expiresAt = sessionExpiry(bearer);
          out.push({
            json: {
              authenticated: true,
              flow: 'user-key',
              message: user.error
                ? 'Session is active, but the user could not be identified.'
                : 'Session is active.',
              ...(user.id ? { userId: user.id } : {}),
              ...(user.error ? { identityError: user.error } : {}),
              ...(expiresAt ? { expiresAt } : {}),
            },
            pairedItem: { item: i },
          });
          continue;
        }

        // Replace URL path params {paramName} from input; remaining args → body/query.
        // Story 13.3 (FR53): for multi-manager products, insert the per-operation
        // manager base-path prefix between the credential's gateway-root base URL and
        // the operation path, so one credential serves every manager. Empty for
        // single-API products.
        let url = `${baseUrl}${OPERATION_BASE_PREFIX[operation] ?? ''}${meta.urlTemplate}`;
        const propsForOp = OPERATION_PROPERTY_NAMES[operation] ?? [];
        const body: IDataObject = {};
        // Story 13.2a tier 3: path-param values kept aside so a pre-flight guard can
        // build its own lookup URL after `url` has already been substituted.
        const pathParamValues: IDataObject = {};
        const isCreateOrAdd = operation.endsWith('_create') || operation.endsWith('_add');
        // An id in the URL names something that exists: it is never made up.
        const idInPath = meta.urlTemplate.includes('{id}');
        let generatedId: string | undefined;
        for (const propName of propsForOp) {
          let val = this.getNodeParameter(propName, i);
          // Auto-generate UUID for 'id' in _create/_add BEFORE the skip check
          if (propName === 'id' && isCreateOrAdd && !idInPath && (val === '' || val === null || val === undefined)) {
            val = randomUUID();
            generatedId = val as string;
          }
          if (val === '' || val === null || val === undefined) continue;
          val = parseJsonProperty(this, operation, propName, val, i) as typeof val;
          if (val === '') continue;
          if (typeof val === 'object' && !Array.isArray(val) && Object.keys(val as object).length === 0) continue;
          const placeholder = `{${propName}}`;
          const isPathParam = url.includes(placeholder);
          // Story 13.1 (FR51): omit an OPTIONAL body parameter the user left at its
          // declared default — n8n always returns the default from getNodeParameter,
          // so without this a boolean 'false', a number '0', or a defaulted string
          // (e.g. language) would be sent on every call and rejected by the API.
          // Required params and path params are never in OPTIONAL_DEFAULTS, so a real
          // missing-required gap still surfaces as an API error.
          if (!isPathParam) {
            const optDefaults = OPTIONAL_DEFAULTS[operation];
            if (
              optDefaults &&
              Object.prototype.hasOwnProperty.call(optDefaults, propName) &&
              JSON.stringify(val) === JSON.stringify(optDefaults[propName])
            ) {
              continue;
            }
          }
          if (isPathParam) {
            pathParamValues[propName] = val as IDataObject[string];
            url = url.replace(placeholder, encodeURIComponent(String(val)));
          } else {
            body[propName] = val;
          }
        }

        // Story 13.2b (FR52): "Additional Fields" collection — secondary parameters.
        // n8n returns ONLY the keys the user explicitly added, so an unset field is
        // simply absent: no default-comparison (Story 13.1) is needed here. Path
        // params never live in the collection, so these only ever reach body/query.
        const additionalFields = this.getNodeParameter('additionalFields', i, {}) as IDataObject;
        for (const [propName, rawVal] of Object.entries(additionalFields)) {
          if (rawVal === '' || rawVal === null || rawVal === undefined) continue;
          const val = parseJsonProperty(this, operation, propName, rawVal, i);
          if (val === '') continue;
          if (typeof val === 'object' && !Array.isArray(val) && Object.keys(val as object).length === 0) continue;
          body[propName] = val as IDataObject[string];
        }
        // Substitute any remaining {placeholder} patterns from credential values,
        // matched by credential key name (e.g. a {baseUrl} or {userKey} in a path).
        for (const [credKey, credVal] of Object.entries(creds)) {
          const placeholder = `{${credKey}}`;
          if (url.includes(placeholder) && credVal) {
            url = url.replace(placeholder, encodeURIComponent(String(credVal)));
          }
        }
        // Nothing filled this placeholder — neither an input nor a credential. Firing
        // the URL with a literal `{name}` in it only yields an opaque 404, so name the
        // missing input instead.
        const unresolved = /\{([^}]+)\}/.exec(url);
        if (unresolved) {
          throw new NodeOperationError(
            this.getNode(),
            `Operation '${operation}' needs '${unresolved[1]}', but it was left empty and no credential field supplies it.`,
            { itemIndex: i },
          );
        }

        // --- Smart defaults for remaining body fields ---
        // validityFrom: default to now (ISO 8601)
        if ('validityFrom' in body && (body.validityFrom === '' || body.validityFrom === null || body.validityFrom === undefined)) {
          body.validityFrom = new Date().toISOString();
        }
        // validityTo: default to 1 year from now
        if ('validityTo' in body && (body.validityTo === '' || body.validityTo === null || body.validityTo === undefined)) {
          const oneYearLater = new Date();
          oneYearLater.setFullYear(oneYearLater.getFullYear() + 1);
          body.validityTo = oneYearLater.toISOString();
        }

        // --- Story 13.2a tier 3 (FR52): pre-flight guards ---
        // Some parameters are mandatory only in a configuration this node cannot see: the
        // driver was set on a DIFFERENT operation (a previous node), so n8n's displayOptions
        // cannot express it and the API's rejection is opaque. When such a field is left
        // empty we resolve the driver from the server once and explain the problem instead.
        // Zero cost when the user filled the field in — only empty ones trigger a lookup.
        // Best-effort by design: any lookup failure falls through to the real API call
        // rather than inventing a blocker.
        const guards = (PREFLIGHT_GUARDS[operation] ?? []).filter((g) => body[g.field] === undefined);
        if (guards.length > 0) {
          const lookupCache = new Map<string, IDataObject>();
          for (const guard of guards) {
            let lookupUrl = `${baseUrl}${OPERATION_BASE_PREFIX[operation] ?? ''}${guard.lookupUrl}`;
            for (const [k, v] of Object.entries(pathParamValues)) {
              lookupUrl = lookupUrl.replace(`{${k}}`, encodeURIComponent(String(v)));
            }
            if (lookupUrl.includes('{')) continue; // a path param wasn't supplied — can't guard
            let state = lookupCache.get(lookupUrl);
            if (!state) {
              try {
                const lookupRes = await fetch(lookupUrl, { headers: { Authorization: `Bearer ${bearer}` } });
                if (!lookupRes.ok) continue;
                state = await lookupRes.json().catch(() => ({})) as IDataObject;
              } catch { continue; }
              lookupCache.set(lookupUrl, state);
            }
            let scope: IDataObject | undefined = state;
            if (guard.arrayPath && guard.matchParam) {
              const arr = state[guard.arrayPath];
              const wanted = String(pathParamValues[guard.matchParam] ?? '');
              scope = Array.isArray(arr)
                ? (arr as IDataObject[]).find((entry) => String(entry.id) === wanted)
                : undefined;
            }
            const driverVal = scope ? scope[guard.driver] : undefined;
            if (driverVal === undefined || driverVal === null) continue;
            const conditionHolds = guard.equals !== undefined
              ? String(driverVal) === guard.equals
              : new RegExp(guard.matchesRe as string, 'i').test(String(driverVal));
            if (conditionHolds) {
              throw new NodeOperationError(this.getNode(), guard.message, { itemIndex: i });
            }
          }
        }

        const isBodyless = meta.method === 'GET' || meta.method === 'DELETE';
        if (isBodyless && Object.keys(body).length > 0) {
          const pairs: Array<[string, string]> = [];
          if (QUERY_PARAM_STYLE === 'flat') {
            // Story 13.6: the API's search endpoints expect FLAT query params
            // (`?status=OPEN&size=20`) and ignore bracketed ones. A top-level object
            // param (e.g. `filter`) is spread so its fields become the query params.
            const pushVal = (key: string, v: unknown): void => {
              if (v === null || v === undefined || v === '') return;
              if (Array.isArray(v)) { for (const item of v) pairs.push([key, String(item)]); }
              else if (typeof v === 'object') { for (const [k2, v2] of Object.entries(v as IDataObject)) pushVal(`${key}[${k2}]`, v2); }
              else pairs.push([key, String(v)]);
            };
            for (const [k, v] of Object.entries(body)) {
              if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
                // Spread the wrapper object (filter) into flat params.
                for (const [k2, v2] of Object.entries(v as IDataObject)) pushVal(k2, v2);
              } else {
                pushVal(k, v);
              }
            }
          } else {
            // 'bracket' (default): qs/NestJS-style nested notation, matching hey-api:
            // { filter: { ownerId: 'uuid' }, page: { number: 1 } } → filter[ownerId]=uuid&page[number]=1
            const flattenQs = (obj: IDataObject, prefix = ''): Array<[string, string]> => {
              const out: Array<[string, string]> = [];
              for (const [k, v] of Object.entries(obj)) {
                if (v === null || v === undefined || v === '') continue;
                const key = prefix ? `${prefix}[${k}]` : k;
                if (typeof v === 'object' && !Array.isArray(v)) {
                  if (Object.keys(v as object).length === 0) continue;
                  out.push(...flattenQs(v as IDataObject, key));
                } else if (Array.isArray(v)) {
                  for (const item of v) out.push([`${key}[]`, String(item)]);
                } else {
                  out.push([key, String(v)]);
                }
              }
              return out;
            };
            pairs.push(...flattenQs(body));
          }
          if (pairs.length > 0) {
            url = `${url}?${new URLSearchParams(pairs).toString()}`;
          }
        }

        const callApi = () => fetch(url, {
          method: meta.method,
          headers: {
            Authorization: `Bearer ${bearer}`,
            ...(isBodyless ? {} : { 'Content-Type': 'application/json' }),
          },
          ...(isBodyless ? {} : { body: JSON.stringify(body) }),
        });
        let apiRes = await callApi();
        // The session JWT is short-lived and minted once per execute() — a long
        // workflow can outlive it. Re-mint once and replay before surfacing a 401.
        if (apiRes.status === 401) {
          bearer = await obtainBearer();
          apiRes = await callApi();
        }

        if (!apiRes.ok) {
          const errBody = await apiRes.json().catch(() => ({ message: `${operation} failed: HTTP ${apiRes.status}` }));
          throw new NodeApiError(this.getNode(), errBody as never, {
            httpCode: String(apiRes.status),
            itemIndex: i,
          });
        }

        // 204 No Content or empty body → return empty object
        const contentLength = apiRes.headers.get('content-length');
        const hasBody = apiRes.status !== 204 && contentLength !== '0';
        const json: IDataObject = hasBody
          ? await apiRes.json().catch(() => ({})) as IDataObject
          : {};
        // Inject auto-generated id with semantic field name so downstream nodes
        // can reference it directly (e.g. $json.caseFileId, $json.chatId).
        if (generatedId) {
          const semanticId = AUTO_ID_OUTPUT_FIELD[operation];
          if (semanticId && !json[semanticId]) json[semanticId] = generatedId;
          // The same id also answers to a role-specific name on some operations
          // (e.g. a participant created with role SIGNATORY is a signatoryId).
          // The role is read from the request body we just sent. Emitted only for
          // products that actually have such an operation, so a product without one
          // keeps the byte-for-byte output it had before this table existed.
          const roleRule = AUTO_ID_ROLE_FIELD[operation];
          if (roleRule) {
            // Own-property lookup only: `role` is caller-supplied, and a plain
            // object literal inherits Object.prototype, so an unguarded index
            // would resolve 'constructor'/'toString'/... to a prototype member.
            const roleKey = String(body[roleRule.param] ?? '');
            const roleField = Object.prototype.hasOwnProperty.call(roleRule.byValue, roleKey)
              ? roleRule.byValue[roleKey]
              : undefined;
            if (roleField && !json[roleField]) json[roleField] = generatedId;
          }
          if (!json['id']) json['id'] = generatedId;
        }
        // chat_certificate_get: when CERTIFIED, fetch documentUrl via a second call
        if (operation === 'chat_certificate_get' && (json as IDataObject).status === 'CERTIFIED' && !json['documentUrl']) {
          try {
            const docUrlRes = await fetch(`${url}/document-url`, {
              headers: { Authorization: `Bearer ${bearer}` },
            });
            if (docUrlRes.ok) {
              const docData = await docUrlRes.json().catch(() => ({})) as IDataObject;
              if (docData.documentUrl) (json as IDataObject).documentUrl = docData.documentUrl;
            }
          } catch { /* non-fatal */ }
        }
        // pairedItem links this output back to the input item it came from, so the
        // execution UI can trace a row through the workflow.
        out.push({ json: json as IDataObject, pairedItem: { item: i } });
      } catch (error) {
        if (this.continueOnFail()) {
          out.push({
            json: this.getInputData(i)[0].json,
            error: error as NodeOperationError,
            pairedItem: { item: i },
          });
          continue;
        }
        // Always wrap: a raw re-throw loses the HTTP context in the n8n UI, and n8n's
        // require-node-api-error rule rejects any bare `throw error` inside a catch —
        // even one guarded by an instanceof. NodeApiError carries the message of
        // whatever it is given, so our own NodeApiError/NodeOperationError throws
        // (auth, pre-flight guards, unknown operation) still read the same.
        throw new NodeApiError(this.getNode(), error as JsonObject, { itemIndex: i });
      }
    }

    return [out];
  }
}

// Semantic output field name for auto-generated 'id' values.
// When a _create/_add operation auto-generates a UUID for 'id', it is also
// injected into the output under this field name so downstream nodes can
// reference it with its domain-specific name (e.g. $json.caseFileId).
// Generated per-node from the operations this product actually exposes — entries
// for absent operations (e.g. chat_* on a node without chat) are never emitted.
const AUTO_ID_OUTPUT_FIELD: Record<string, string> = {
  'evidence_create': 'evidenceId',
  'evidence_group_create': 'evidenceGroupId',
  'dossier_create': 'dossierId',
  'dossier_group_certify': 'dossierId',
  'notification_document_add': 'documentId',
  'notification_request_create': 'notificationRequestId',
  'notification_receiver_add': 'receiverId',
  'case_file_create': 'caseFileId',
  'chat_create': 'chatId',
  'chat_certificate_create': 'certificateId',
  'signature_group_create': 'groupId',
  'signature_request_create': 'requestId',
  'signature_participant_create': 'participantId',
};

// Role-specific alias for the same auto-generated 'id'. Emitted alongside
// AUTO_ID_OUTPUT_FIELD because one operation can hand back one id under two
// names: signature_participant_create's id IS the participantId, and it is
// ALSO the signatoryId when role=SIGNATORY or the validatorId when
// role=VALIDATOR. A role with no entry (OBSERVER) adds nothing. Absent
// entirely — declaration and lookup both — for products with no such
// operation, which keeps their node file byte-identical.
const AUTO_ID_ROLE_FIELD: Record<string, { param: string; byValue: Record<string, string> }> = {
  'signature_participant_create': { param: 'role', byValue: {"SIGNATORY":"signatoryId","VALIDATOR":"validatorId"} },
};

// HTTP metadata per operation — method + URL template.
// 'stub: true' means the tool has no REST annotation and requires self-hosted n8n.
// 'signIn: true' means the endpoint is the one the node signs in at: the operation is
// answered with the session the node already holds, not sent as a REST call.
const OPERATION_META: Record<string, { method: string; urlTemplate: string; stub?: true; signIn?: true }> = {
  'evidence_create': { method: 'POST', urlTemplate: "/evidences" },
  'evidence_upload_url_create': { method: 'POST', urlTemplate: "/case-files/{caseFileId}/evidence-groups/{evidenceGroupId}/evidences/{id}/upload-url" },
  'evidence_list': { method: 'GET', urlTemplate: "/case-files/{caseFileId}/evidence-groups/{evidenceGroupId}/evidences" },
  'evidence_seal': { method: 'POST', urlTemplate: "/case-files/{caseFileId}/evidence-groups/{id}/close" },
  'evidence_get': { method: 'GET', urlTemplate: "/case-files/{caseFileId}/evidence-groups/{evidenceGroupId}/evidences/{id}" },
  'evidence_group_create': { method: 'POST', urlTemplate: "/evidence-groups" },
  'evidence_group_list': { method: 'GET', urlTemplate: "/case-files/{caseFileId}/evidence-groups" },
  'evidence_group_get': { method: 'GET', urlTemplate: "/case-files/{caseFileId}/evidence-groups/{id}" },
  'evidence_group_update': { method: 'PUT', urlTemplate: "/case-files/{caseFileId}/evidence-groups/{id}" },
  'evidence_group_delete': { method: 'DELETE', urlTemplate: "/case-files/{caseFileId}/evidence-groups/{id}" },
  'evidence_download_url': { method: 'GET', urlTemplate: "/case-files/{caseFileId}/evidence-groups/{evidenceGroupId}/evidences/{id}/download-url" },
  'evidence_update': { method: 'PUT', urlTemplate: "/case-files/{caseFileId}/evidence-groups/{evidenceGroupId}/evidences/{id}" },
  'evidence_delete': { method: 'DELETE', urlTemplate: "/case-files/{caseFileId}/evidence-groups/{evidenceGroupId}/evidences/{id}" },
  'dossier_create': { method: 'POST', urlTemplate: "/case-files/{caseFileId}/dossiers" },
  'dossier_update': { method: 'PUT', urlTemplate: "/case-files/{caseFileId}/dossiers/{dossierId}" },
  'dossier_certify': { method: 'PUT', urlTemplate: "/case-files/{caseFileId}/dossiers/{dossierId}/certify" },
  'dossier_list': { method: 'GET', urlTemplate: "/case-files/{caseFileId}/dossiers" },
  'dossier_list_by_user': { method: 'GET', urlTemplate: "/users/{userId}/dossiers" },
  'dossier_get': { method: 'GET', urlTemplate: "/case-files/{caseFileId}/dossiers/{dossierId}" },
  'dossier_template_list': { method: 'GET', urlTemplate: "/dossier-templates" },
  'dossier_preview': { method: 'GET', urlTemplate: "/case-files/{caseFileId}/dossiers/{dossierId}/report-preview" },
  'dossier_document_url': { method: 'GET', urlTemplate: "/case-files/{caseFileId}/dossiers/{dossierId}/document-url" },
  'dossier_package_url': { method: 'GET', urlTemplate: "/case-files/{caseFileId}/dossiers/{dossierId}/package-url" },
  'dossier_visibility': { method: 'PUT', urlTemplate: "/case-files/{caseFileId}/dossiers/{dossierId}/visibility" },
  'dossier_delete': { method: 'DELETE', urlTemplate: "/case-files/{caseFileId}/dossiers/{dossierId}" },
  'dossier_group_certify': { method: 'POST', urlTemplate: "/case-files/{caseFileId}/evidence-groups/{evidenceGroupId}/dossier-express" },
  'dossier_evidence_link': { method: 'POST', urlTemplate: "/case-files/{caseFileId}/dossiers/{dossierId}/case-files-to-link/{caseFileToLinkId}/link-evidences" },
  'dossier_evidence_list_to_link': { method: 'GET', urlTemplate: "/case-files/{caseFileId}/dossiers/{dossierId}/case-files-to-link/{caseFileToLinkId}/evidences-to-link" },
  'dossier_evidence_list': { method: 'GET', urlTemplate: "/case-files/{caseFileId}/dossiers/{dossierId}/evidence-groups/{dossierEvidenceGroupId}/evidences" },
  'dossier_evidence_list_by_dossier': { method: 'GET', urlTemplate: "/case-files/{caseFileId}/dossiers/{dossierId}/evidences" },
  'dossier_evidence_get': { method: 'GET', urlTemplate: "/case-files/{caseFileId}/dossiers/{dossierId}/evidence-groups/{dossierEvidenceGroupId}/evidences/{dossierEvidenceId}" },
  'dossier_evidence_delete': { method: 'DELETE', urlTemplate: "/case-files/{caseFileId}/dossiers/{dossierId}/evidence-groups/{dossierEvidenceGroupId}/evidences/{dossierEvidenceId}" },
  'notification_document_add': { method: 'POST', urlTemplate: "/case-files/{caseFileId}/notification-requests/{notificationRequestId}/documents" },
  'notification_request_create': { method: 'POST', urlTemplate: "/case-files/{caseFileId}/notification-requests" },
  'notification_request_send': { method: 'PUT', urlTemplate: "/case-files/{caseFileId}/notification-requests/{notificationRequestId}/send" },
  'notification_request_status': { method: 'GET', urlTemplate: "/case-files/{caseFileId}/notification-requests/{notificationRequestId}" },
  'notification_receiver_add': { method: 'POST', urlTemplate: "/case-files/{caseFileId}/notification-requests/{notificationRequestId}/receivers" },
  'notification_certificate_get': { method: 'POST', urlTemplate: "/case-files/{caseFileId}/notification-requests/{notificationRequestId}/receivers/{receiverId}/certificates" },
  'notification_request_list': { method: 'GET', urlTemplate: "/users/{userId}/notification-requests" },
  'notification_request_update': { method: 'PUT', urlTemplate: "/case-files/{caseFileId}/notification-requests/{notificationRequestId}" },
  'notification_request_delete': { method: 'DELETE', urlTemplate: "/case-files/{caseFileId}/notification-requests/{notificationRequestId}" },
  'notification_request_duplicate': { method: 'POST', urlTemplate: "/case-files/{caseFileId}/notification-requests/{notificationRequestId}/duplicate" },
  'notification_request_case_file_move': { method: 'PUT', urlTemplate: "/case-files/{caseFileId}/notification-requests/{notificationRequestId}/case-file-id" },
  'notification_receiver_list': { method: 'GET', urlTemplate: "/case-files/{caseFileId}/notification-requests/{notificationRequestId}/receivers" },
  'notification_receiver_update': { method: 'PUT', urlTemplate: "/case-files/{caseFileId}/notification-requests/{notificationRequestId}/receivers/{receiverId}" },
  'notification_receiver_delete': { method: 'DELETE', urlTemplate: "/case-files/{caseFileId}/notification-requests/{notificationRequestId}/receivers/{receiverId}" },
  'notification_receiver_add_bulk': { method: 'POST', urlTemplate: "/case-files/{caseFileId}/notification-requests/{notificationRequestId}/receivers/massive" },
  'notification_receiver_invalid_purge': { method: 'DELETE', urlTemplate: "/case-files/{caseFileId}/notification-requests/{notificationRequestId}/invalid-receivers" },
  'notification_document_list': { method: 'GET', urlTemplate: "/case-files/{caseFileId}/notification-requests/{notificationRequestId}/documents" },
  'notification_document_delete': { method: 'DELETE', urlTemplate: "/case-files/{caseFileId}/notification-requests/{notificationRequestId}/documents/{documentId}" },
  'notification_document_download_url': { method: 'GET', urlTemplate: "/case-files/{caseFileId}/notification-requests/{notificationRequestId}/documents/{documentId}/download-url" },
  'notification_certificate_list': { method: 'GET', urlTemplate: "/case-files/{caseFileId}/notification-requests/{notificationRequestId}/receivers/{receiverId}/certificates" },
  'notification_certificate_document_url': { method: 'GET', urlTemplate: "/case-files/{caseFileId}/notification-requests/{notificationRequestId}/receivers/{receiverId}/certificates/{certificateId}/document-url" },
  'notification_certificate_package_url': { method: 'GET', urlTemplate: "/case-files/{caseFileId}/notification-requests/{notificationRequestId}/receivers/{receiverId}/certificates/{certificateId}/package-url" },
  'case_file_create': { method: 'POST', urlTemplate: "/case-files" },
  'case_file_list': { method: 'GET', urlTemplate: "/users/{userId}/case-files" },
  'case_file_get': { method: 'GET', urlTemplate: "/case-files/{caseFileId}" },
  'case_file_update': { method: 'PUT', urlTemplate: "/case-files/{caseFileId}" },
  'chat_create': { method: 'POST', urlTemplate: "/case-files/{caseFileId}/chats" },
  'chat_get': { method: 'GET', urlTemplate: "/case-files/{caseFileId}/chats/{chatId}" },
  'chat_invitation_url': { method: 'GET', urlTemplate: "/case-files/{caseFileId}/chats/{chatId}/invitation-url" },
  'chat_certificate_create': { method: 'POST', urlTemplate: "/case-files/{caseFileId}/chats/{chatId}/certificate-express" },
  'chat_certificate_get': { method: 'GET', urlTemplate: "/case-files/{caseFileId}/chats/{chatId}/certificates/{id}" },
  'chat_list': { method: 'GET', urlTemplate: "/case-files/{caseFileId}/chats" },
  'chat_message_list': { method: 'GET', urlTemplate: "/case-files/{caseFileId}/chats/{chatId}/messages" },
  'chat_participant_list': { method: 'GET', urlTemplate: "/case-files/{caseFileId}/chats/{chatId}/participants" },
  'session_login': { method: 'POST', urlTemplate: "/user-keys/session", signIn: true },
  'profile_get': { method: 'GET', urlTemplate: "/profile" },
  'signature_group_create': { method: 'POST', urlTemplate: "/case-files/{caseFileId}/signature-requests/{requestId}/groups" },
  'signature_group_list': { method: 'GET', urlTemplate: "/case-files/{caseFileId}/signature-requests/{requestId}/groups" },
  'signature_request_create': { method: 'POST', urlTemplate: "/case-files/{caseFileId}/signature-requests" },
  'signature_request_get': { method: 'GET', urlTemplate: "/case-files/{caseFileId}/signature-requests/{requestId}" },
  'signature_request_cancel': { method: 'PUT', urlTemplate: "/case-files/{caseFileId}/signature-requests/{requestId}/cancel" },
  'signature_request_add_document': { method: 'POST', urlTemplate: "/case-files/{caseFileId}/signature-requests/{requestId}/documents" },
  'signature_document_list': { method: 'GET', urlTemplate: "/case-files/{caseFileId}/signature-requests/{requestId}/documents" },
  'signature_document_signatory_list': { method: 'GET', urlTemplate: "/case-files/{caseFileId}/signature-requests/{requestId}/documents/{documentId}/signatories" },
  'signature_document_observer_list': { method: 'GET', urlTemplate: "/case-files/{caseFileId}/signature-requests/{requestId}/documents/{documentId}/observers" },
  'signature_signatory_progress_list': { method: 'GET', urlTemplate: "/case-files/{caseFileId}/signature-requests/{requestId}/signatories/{signatoryId}/documents" },
  'signature_participant_create': { method: 'POST', urlTemplate: "/case-files/{caseFileId}/signature-requests/{requestId}/participants" },
  'signature_participant_add_bulk': { method: 'POST', urlTemplate: "/case-files/{caseFileId}/signature-requests/{requestId}/participants/massive" },
  'signature_participant_list': { method: 'GET', urlTemplate: "/case-files/{caseFileId}/signature-requests/{requestId}/participants" },
  'signature_participant_update': { method: 'PUT', urlTemplate: "/case-files/{caseFileId}/signature-requests/{requestId}/participants/{participantId}" },
  'signature_participant_delete': { method: 'DELETE', urlTemplate: "/case-files/{caseFileId}/signature-requests/{requestId}/participants/{participantId}" },
  'signature_participant_invalid_purge': { method: 'DELETE', urlTemplate: "/case-files/{caseFileId}/signature-requests/{requestId}/invalid-participants" },
  'assign_validator_to_signatory': { method: 'POST', urlTemplate: "/case-files/{caseFileId}/signature-requests/{requestId}/signatories/{signatoryId}/validators" },
  'signature_validator_list': { method: 'GET', urlTemplate: "/case-files/{caseFileId}/signature-requests/{requestId}/signatories/{signatoryId}/validators" },
  'signature_validator_unassign': { method: 'DELETE', urlTemplate: "/case-files/{caseFileId}/signature-requests/{requestId}/signatories/{signatoryId}/validators/{validatorId}" },
  'activate_signature_request': { method: 'PUT', urlTemplate: "/case-files/{caseFileId}/signature-requests/{requestId}/activate" },
  'signature_coordinate_set': { method: 'PUT', urlTemplate: "/case-files/{caseFileId}/signature-requests/{requestId}/documents/{documentId}/signatories/{signatoryId}/coordinates" },
  'signature_certificate_get': { method: 'GET', urlTemplate: "/case-files/{caseFileId}/signature-requests/{requestId}/documents/{documentId}/certificates/document-url" },
  'signature_request_list': { method: 'GET', urlTemplate: "/case-files/{caseFileId}/signature-requests" },
  'signature_document_signed_url': { method: 'GET', urlTemplate: "/case-files/{caseFileId}/signature-requests/{requestId}/documents/{documentId}/signed-document-url" },
  'signature_certificate_package_url': { method: 'GET', urlTemplate: "/case-files/{caseFileId}/signature-requests/{requestId}/documents/{documentId}/certificates/package-url" },
  'signature_request_resend': { method: 'PUT', urlTemplate: "/case-files/{caseFileId}/signature-requests/{requestId}/resend" },
  'signature_request_close': { method: 'PUT', urlTemplate: "/case-files/{caseFileId}/signature-requests/{requestId}/close" },
  'case_file_delete': { method: 'DELETE', urlTemplate: "/case-files/{caseFileId}" },
};

// When the session a sign-in opened ends, read from the `exp` the token carries — the
// only thing read from it. Undefined when it carries none it can report (absent, not
// a number, already past, or not in seconds): a date is not made up.
//
// How long a session lasts is set per deployment and nothing bounds it: one day on
// one, 180 on another (seen 2026-12). So the only ceiling is the one that tells
// seconds from milliseconds — ten years ahead is not a session.
function sessionExpiry(jwt: string): string | undefined {
  const payload = jwt.split('.')[1];
  if (!payload) return undefined;
  try {
    const { exp } = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { exp?: unknown };
    if (typeof exp !== 'number' || !Number.isFinite(exp)) return undefined;
    const expiresAt = exp * 1000;
    const now = Date.now();
    if (expiresAt <= now || expiresAt > now + 10 * 365 * 24 * 3600_000) return undefined;
    return new Date(expiresAt).toISOString();
  } catch {
    return undefined;
  }
}

// Per-operation input property names for argument gathering.
const OPERATION_PROPERTY_NAMES: Record<string, readonly string[]> = {
  'evidence_create': ['caseFileId', 'evidenceGroupId', 'id', 'title', 'fileName', 'hash', 'custodyType'],
  'evidence_upload_url_create': ['caseFileId', 'evidenceGroupId', 'id', 'fileName', 'hash'],
  'evidence_list': ['caseFileId', 'evidenceGroupId', 'filter', 'order', 'page'],
  'evidence_seal': ['caseFileId', 'id', 'evidencesCount', 'webUrl'],
  'evidence_get': ['caseFileId', 'evidenceGroupId', 'id'],
  'evidence_group_create': ['id', 'evidenceType', 'name', 'description', 'caseFileId'],
  'evidence_group_list': ['caseFileId', 'filter', 'order', 'page'],
  'evidence_group_get': ['caseFileId', 'id'],
  'evidence_group_update': ['caseFileId', 'id', 'name', 'description'],
  'evidence_group_delete': ['caseFileId', 'id'],
  'evidence_download_url': ['caseFileId', 'evidenceGroupId', 'id'],
  'evidence_update': ['evidenceGroupId', 'caseFileId', 'id', 'title', 'relevant'],
  'evidence_delete': ['caseFileId', 'evidenceGroupId', 'id'],
  'dossier_create': ['caseFileId', 'dossierTemplateId', 'purpose', 'id', 'modelId', 'name', 'language', 'filledFields', 'validityFrom', 'validityTo', 'accessToken', 'embeddedEvidences'],
  'dossier_update': ['caseFileId', 'dossierId', 'dossierTemplateId', 'purpose', 'modelId', 'name', 'language', 'filledFields', 'accessToken', 'embeddedEvidences'],
  'dossier_certify': ['caseFileId', 'dossierId'],
  'dossier_list': ['caseFileId', 'filter', 'order', 'page'],
  'dossier_list_by_user': ['userId', 'filter', 'order', 'page'],
  'dossier_get': ['caseFileId', 'dossierId'],
  'dossier_template_list': ['page'],
  'dossier_preview': ['caseFileId', 'dossierId'],
  'dossier_document_url': ['caseFileId', 'dossierId'],
  'dossier_package_url': ['caseFileId', 'dossierId'],
  'dossier_visibility': ['caseFileId', 'dossierId', 'visibility'],
  'dossier_delete': ['caseFileId', 'dossierId'],
  'dossier_group_certify': ['caseFileId', 'evidenceGroupId', 'id', 'modelId', 'evidenceIds', 'name', 'language'],
  'dossier_evidence_link': ['caseFileId', 'dossierId', 'caseFileToLinkId', 'ids'],
  'dossier_evidence_list_to_link': ['caseFileId', 'dossierId', 'caseFileToLinkId', 'filter', 'order', 'page'],
  'dossier_evidence_list': ['caseFileId', 'dossierId', 'dossierEvidenceGroupId', 'filter', 'order', 'page'],
  'dossier_evidence_list_by_dossier': ['caseFileId', 'dossierId', 'filter', 'order', 'page'],
  'dossier_evidence_get': ['dossierEvidenceGroupId', 'dossierId', 'caseFileId', 'dossierEvidenceId'],
  'dossier_evidence_delete': ['dossierEvidenceGroupId', 'dossierId', 'caseFileId', 'dossierEvidenceId'],
  'notification_document_add': ['caseFileId', 'notificationRequestId', 'id', 'fileName', 'hash'],
  'notification_request_create': ['caseFileId', 'id', 'type', 'subject', 'content', 'language', 'otpByDefault', 'sendWaUrlByDefault', 'sendSmsUrlByDefault'],
  'notification_request_send': ['caseFileId', 'notificationRequestId'],
  'notification_request_status': ['caseFileId', 'notificationRequestId'],
  'notification_receiver_add': ['caseFileId', 'notificationRequestId', 'id', 'firstName', 'lastName', 'email', 'phoneNumber', 'phonePrefix', 'otpRequired', 'sendWaUrl', 'sendSmsUrl'],
  'notification_certificate_get': ['caseFileId', 'notificationRequestId', 'receiverId', 'id', 'language', 'embeddedDocuments'],
  'notification_request_list': ['userId', 'filter', 'order', 'page'],
  'notification_request_update': ['caseFileId', 'notificationRequestId', 'type', 'subject', 'content', 'language'],
  'notification_request_delete': ['caseFileId', 'notificationRequestId'],
  'notification_request_duplicate': ['caseFileId', 'notificationRequestId', 'id', 'subject'],
  'notification_request_case_file_move': ['caseFileId', 'notificationRequestId'],
  'notification_receiver_list': ['caseFileId', 'notificationRequestId', 'filter', 'order', 'page'],
  'notification_receiver_update': ['caseFileId', 'notificationRequestId', 'receiverId', 'firstName', 'lastName', 'email', 'phonePrefix', 'phoneNumber'],
  'notification_receiver_delete': ['caseFileId', 'notificationRequestId', 'receiverId'],
  'notification_receiver_add_bulk': ['caseFileId', 'notificationRequestId', 'receivers'],
  'notification_receiver_invalid_purge': ['caseFileId', 'notificationRequestId'],
  'notification_document_list': ['caseFileId', 'notificationRequestId', 'filter', 'order', 'page'],
  'notification_document_delete': ['caseFileId', 'notificationRequestId', 'documentId'],
  'notification_document_download_url': ['caseFileId', 'notificationRequestId', 'documentId'],
  'notification_certificate_list': ['caseFileId', 'notificationRequestId', 'receiverId', 'filter', 'order', 'page'],
  'notification_certificate_document_url': ['caseFileId', 'notificationRequestId', 'receiverId', 'certificateId'],
  'notification_certificate_package_url': ['caseFileId', 'notificationRequestId', 'receiverId', 'certificateId'],
  'case_file_create': ['id', 'name', 'description', 'useCaseId'],
  'case_file_list': ['userId', 'filter', 'order', 'page'],
  'case_file_get': ['caseFileId'],
  'case_file_update': ['caseFileId', 'status', 'name', 'description'],
  'chat_create': ['caseFileId', 'id', 'title', 'serviceTitle', 'serviceDescription', 'service', 'language'],
  'chat_get': ['caseFileId', 'chatId'],
  'chat_invitation_url': ['caseFileId', 'chatId'],
  'chat_certificate_create': ['caseFileId', 'chatId', 'id', 'name', 'language', 'chatMessagesFrom', 'chatMessagesTo'],
  'chat_certificate_get': ['caseFileId', 'chatId', 'id'],
  'chat_list': ['caseFileId', 'filter', 'order', 'page'],
  'chat_message_list': ['caseFileId', 'chatId', 'filter', 'order', 'page'],
  'chat_participant_list': ['caseFileId', 'chatId', 'filter', 'order', 'page'],
  'session_login': [],
  'profile_get': [],
  'signature_group_create': ['caseFileId', 'requestId', 'id', 'documentId', 'type'],
  'signature_group_list': ['caseFileId', 'requestId', 'filter', 'order', 'page'],
  'signature_request_create': ['caseFileId', 'id', 'name', 'language', 'signatureType', 'dashboardUrl', 'sequence', 'deadline', 'objectiveId', 'closeCondition'],
  'signature_request_get': ['caseFileId', 'requestId'],
  'signature_request_cancel': ['caseFileId', 'requestId'],
  'signature_request_add_document': ['caseFileId', 'requestId', 'id', 'title', 'fileName', 'hash', 'groupId', 'convertToPdf'],
  'signature_document_list': ['caseFileId', 'requestId', 'filter', 'order', 'page'],
  'signature_document_signatory_list': ['caseFileId', 'requestId', 'documentId', 'page'],
  'signature_document_observer_list': ['caseFileId', 'requestId', 'documentId', 'page'],
  'signature_signatory_progress_list': ['caseFileId', 'requestId', 'signatoryId', 'filter', 'order', 'page'],
  'signature_participant_create': ['caseFileId', 'requestId', 'id', 'groupId', 'role', 'firstName', 'lastName', 'email', 'linkToAllDocuments', 'sendWaUrl', 'sendSmsUrl', 'phoneNumber', 'phonePrefix'],
  'signature_participant_add_bulk': ['caseFileId', 'requestId', 'participants'],
  'signature_participant_list': ['caseFileId', 'requestId', 'filter', 'order', 'page'],
  'signature_participant_update': ['caseFileId', 'requestId', 'participantId', 'groupId', 'firstName', 'lastName', 'email', 'phonePrefix', 'phoneNumber'],
  'signature_participant_delete': ['caseFileId', 'requestId', 'participantId'],
  'signature_participant_invalid_purge': ['caseFileId', 'requestId'],
  'assign_validator_to_signatory': ['caseFileId', 'requestId', 'signatoryId', 'validatorIds'],
  'signature_validator_list': ['caseFileId', 'requestId', 'signatoryId', 'page'],
  'signature_validator_unassign': ['caseFileId', 'requestId', 'signatoryId', 'validatorId'],
  'activate_signature_request': ['caseFileId', 'requestId'],
  'signature_coordinate_set': ['caseFileId', 'requestId', 'documentId', 'signatoryId', 'coordinates'],
  'signature_certificate_get': ['caseFileId', 'requestId', 'documentId'],
  'signature_request_list': ['caseFileId', 'filter', 'order', 'page'],
  'signature_document_signed_url': ['caseFileId', 'requestId', 'documentId'],
  'signature_certificate_package_url': ['caseFileId', 'requestId', 'documentId'],
  'signature_request_resend': ['caseFileId', 'requestId'],
  'signature_request_close': ['caseFileId', 'requestId'],
  'case_file_delete': ['caseFileId'],
 };

// Per-operation properties of n8n type 'json'. n8n's JSON editor stores what the
// user typed as a string; it has to be parsed before it is sent, or the API receives
// a string where it expects an array/object. An expression already yields a value.
const JSON_PROPERTY_NAMES: Record<string, readonly string[]> = {
  'evidence_list': ['filter', 'order', 'page'],
  'evidence_group_list': ['filter', 'order', 'page'],
  'dossier_create': ['filledFields'],
  'dossier_update': ['filledFields'],
  'dossier_list': ['filter', 'order', 'page'],
  'dossier_list_by_user': ['filter', 'order', 'page'],
  'dossier_template_list': ['page'],
  'dossier_group_certify': ['evidenceIds'],
  'dossier_evidence_link': ['ids'],
  'dossier_evidence_list_to_link': ['filter', 'order', 'page'],
  'dossier_evidence_list': ['filter', 'order', 'page'],
  'dossier_evidence_list_by_dossier': ['filter', 'order', 'page'],
  'notification_request_list': ['filter', 'order', 'page'],
  'notification_receiver_list': ['filter', 'order', 'page'],
  'notification_receiver_add_bulk': ['receivers'],
  'notification_document_list': ['filter', 'order', 'page'],
  'notification_certificate_list': ['filter', 'order', 'page'],
  'case_file_list': ['filter', 'order', 'page'],
  'chat_list': ['filter', 'order', 'page'],
  'chat_message_list': ['filter', 'order', 'page'],
  'chat_participant_list': ['filter', 'order', 'page'],
  'signature_group_list': ['filter', 'order', 'page'],
  'signature_document_list': ['filter', 'order', 'page'],
  'signature_document_signatory_list': ['page'],
  'signature_document_observer_list': ['page'],
  'signature_signatory_progress_list': ['filter', 'order', 'page'],
  'signature_participant_add_bulk': ['participants'],
  'signature_participant_list': ['filter', 'order', 'page'],
  'assign_validator_to_signatory': ['validatorIds'],
  'signature_validator_list': ['page'],
  'signature_coordinate_set': ['coordinates'],
  'signature_request_list': ['filter', 'order', 'page'],
 };

// The subset of the above whose schema also accepts a plain string (an id, a date, an
// enum): typed text that does not open like JSON is that string and is sent as-is.
const JSON_TEXT_PROPERTY_NAMES: Record<string, readonly string[]> = {
 };

function parseJsonProperty(
  ctx: IExecuteFunctions,
  operation: string,
  propName: string,
  val: unknown,
  itemIndex: number,
): unknown {
  if (typeof val !== 'string' || !(JSON_PROPERTY_NAMES[operation] ?? []).includes(propName)) return val;
  const text = val.trim();
  if (text === '') return '';
  const acceptsText = (JSON_TEXT_PROPERTY_NAMES[operation] ?? []).includes(propName);
  if (acceptsText && !/^[[{"]/.test(text)) return text;
  try {
    return JSON.parse(text) as unknown;
  } catch (err) {
    if (acceptsText) return text;
    throw new NodeOperationError(ctx.getNode(), `The "${propName}" field must be valid JSON.`, {
      itemIndex,
      description: `It could not be parsed (${(err as Error).message}). Write a JSON array or object, for example [1, 2] or {"key": "value"}.`,
    });
  }
}

// Per-operation default values for OPTIONAL body parameters (Story 13.1 / FR51).
// A value equal to its default is treated as "unset" and omitted from the request.
// Required params and path params are never listed here, so a genuinely missing
// required field still surfaces as an API error.
const OPTIONAL_DEFAULTS: Record<string, Record<string, unknown>> = {
  'evidence_update': { 'relevant': false, },
  'dossier_create': { 'embeddedEvidences': false, },
  'dossier_update': { 'embeddedEvidences': false, },
  'notification_request_create': { 'type': "NO_RESPONSE", 'otpByDefault': false, 'sendWaUrlByDefault': false, 'sendSmsUrlByDefault': false, },
  'notification_receiver_add': { 'otpRequired': false, 'sendWaUrl': false, 'sendSmsUrl': false, },
  'notification_certificate_get': { 'embeddedDocuments': false, },
  'notification_request_update': { 'type': "NO_RESPONSE", },
  'case_file_update': { 'status': "OPEN", },
  'signature_request_create': { 'dashboardUrl': "NONE", 'sequence': "PARALLEL", 'closeCondition': "ALL_REQUIRED", },
  'signature_request_add_document': { 'convertToPdf': false, },
  'signature_participant_create': { 'linkToAllDocuments': false, 'sendWaUrl': false, 'sendSmsUrl': false, },
 };

// Per-operation manager base-path prefix (Story 13.3 / FR53). Non-empty only for
// multi-manager products; inserted between the credential base URL and the op path
// so a single credential (gateway root) serves every manager.
const OPERATION_BASE_PREFIX: Record<string, string> = {
 };

// Per-operation pre-flight guards (Story 13.2a tier 3 / FR52). Each entry says "this
// field is mandatory when the server reports <driver> is X" — a condition set on a
// DIFFERENT operation, which n8n's displayOptions cannot see. execute() resolves it from
// the server ONLY when the field was left empty, and never blocks on a failed lookup.
interface PreflightGuard {
  field: string;
  lookupUrl: string;
  arrayPath?: string;
  matchParam?: string;
  driver: string;
  equals?: string;
  matchesRe?: string;
  message: string;
}
const PREFLIGHT_GUARDS: Record<string, readonly PreflightGuard[]> = {
 };

// GET query-parameter serialization style (Story 13.3/13.6). 'flat' spreads a
// top-level object (e.g. filter) into key=val params; 'bracket' uses qs-style
// filter[key]=val. Empty template value → default 'bracket'.
const QUERY_PARAM_STYLE: 'bracket' | 'flat' = ('' as string) === 'flat' ? 'flat' : 'bracket';
