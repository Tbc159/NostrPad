import type { EventTemplate } from './types.js'

/**
 * The `client` tag: who wrote the event.
 *
 * It is added at signing time, not when the event is composed: the user never
 * sees it in the form or in the preview of what is about to be signed, and
 * cannot choose it. Every signer of the app goes through `perLaFirma`.
 *
 * NIP-89 provides for `["client", "<name>"]` on a published event, and
 * clients really do write it — a calendar event received from Plektos carries
 * `["client", "Plektos"]`. It helps readers understand what composed it, and
 * developers know where a malformed event came from.
 *
 * It **overwrites** whatever it finds. That is not discourtesy towards the
 * other client: if we reopen a Plektos event and publish it again, that event
 * was written by this program, and leaving someone else's name would be
 * false. Changing the `client` tag does not rewrite history — the original
 * event stays on the relays with its own id, this is a new event.
 *
 * We use the simple form, without the handler event's `31990:…` coordinate:
 * we do not publish one, and declaring a coordinate that does not exist would
 * be worse than saying nothing.
 */

/** The name this client declares itself with. Hard-wired: not configurable. */
export const NOME_CLIENT = 'NostrPad'

/** The tag name, for whoever has to recognise it without typing it by hand. */
export const TAG_CLIENT = 'client'

/**
 * The same template with exactly one `client` tag, ours.
 *
 * Idempotent and with no effect on the original: it returns a copy.
 */
export function conTagClient(template: EventTemplate): EventTemplate {
  return {
    ...template,
    tags: [...template.tags.filter((t) => t[0] !== TAG_CLIENT), [TAG_CLIENT, NOME_CLIENT]],
  }
}

/**
 * Ephemeral kinds (NIP-01: 20000–29999) are not publications: Blossom's 24242,
 * NIP-98's 27235, NIP-42's 22242 are authorisations, and NIP-89 says not to
 * mark what is not published.
 */
export const isEphemeralKind = (kind: number): boolean => kind >= 20000 && kind < 30000

/**
 * The template as it is signed: with our `client` tag, unless it is an
 * ephemeral authorisation. Called by every signer, right before the signature.
 */
export function perLaFirma(template: EventTemplate): EventTemplate {
  return isEphemeralKind(template.kind) ? template : conTagClient(template)
}
