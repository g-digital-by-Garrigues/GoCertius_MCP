// GoCertius credential for n8n — @g-digital/n8n-nodes-gocertius 3.0.0. Generated file: do not edit by hand.
// Architecture: REST-direct (Epic 12 ADR 0008). Token: fetched by the node for
// session/token auth; for the OAuth2 service-account style, n8n's oAuth2Api acquires it.

import {
  ICredentialType,
  INodeProperties,
} from 'n8n-workflow';

export class GocertiusApi implements ICredentialType {
  name = 'gocertiusApi';
  displayName = 'GoCertius API';

  icon = { light: 'file:icon.svg', dark: 'file:icon.dark.svg' } as const;
  documentationUrl = 'https://github.com/g-digital-by-Garrigues/n8n-nodes-gocertius#credentials';

  properties: INodeProperties[] = [
    {
      displayName: 'API Base URL',
      name: 'baseUrl',
      type: 'string',
      required: true,
      default: 'https://api-gocertius.gocertius.io',
      description: "The GoCertius API root. Pre-filled with the production host; change it only to reach another environment.",
    },
    {
      displayName: 'User Key',
      name: 'userKey',
      type: 'string',
      typeOptions: { password: true },
      required: true,
      default: '',
      description: "Long-lived GoCertius user key, exchanged automatically for a short-lived session token. Use it for headless or automated access instead of an account password. (See https://www.gocertius.io for credential acquisition.)",
    },
  ];

  // No *declarative* test here: the User Key exchange posts the key in the request
  // BODY and reads the session token out of the response, which
  // ICredentialTestRequest cannot express. The node supplies a programmatic one
  // instead — see the `testAuth` credentialTest method in the node class, wired up
  // through `testedBy`. The credential still gets its green check on Save.
}
