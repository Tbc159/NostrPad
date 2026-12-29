/**
 * A promise with a time limit.
 *
 * Resolves or rejects as `promessa` does, if it settles within `ms`;
 * otherwise calls `allaScadenza` once and rejects with the error it returns.
 * The timer is always cleared, so nothing fires after the promise settled.
 *
 * Used for the requests to a remote signer (NIP-46), which the library would
 * otherwise wait for without end.
 */
export async function entroIlTempo<T>(
  promessa: Promise<T>,
  ms: number,
  allaScadenza: () => Error,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      promessa,
      new Promise<never>((_, rifiuta) => {
        timer = setTimeout(() => rifiuta(allaScadenza()), ms)
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}
