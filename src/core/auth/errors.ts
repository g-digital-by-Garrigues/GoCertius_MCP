/**
 * A refusal that no retry, no other key and no agent action can clear: a PERSON has to act on the platform
 * first — e.g. accept new legal texts in the web app (2026-11-26: GoCertius answered the user-key exchange
 * with 409 RequiredToAcceptNewLegalTexts). It carries the remediation to show the agent verbatim, so the
 * agent tells its user what to do instead of retrying or blaming the credentials.
 */
export class HumanActionRequiredError extends Error {
  constructor(
    message: string,
    readonly remediation: string,
  ) {
    super(message);
    this.name = "HumanActionRequiredError";
  }
}

/**
 * The platform answered the credential exchange with a definitive refusal (#139): HTTP 400/401/403 from
 * `POST /user-keys/session` — g-certius-back's user-key strategy turns every bad, expired or revoked key into a
 * 401. Retrying the same key cannot change that answer, so AuthSession does not retry it (each retry would be
 * one more exchange against the auth endpoint with a key already known to be bad).
 */
export class CredentialRejectedError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "CredentialRejectedError";
  }
}
