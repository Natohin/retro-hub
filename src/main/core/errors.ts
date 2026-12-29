/** Erreur attendue, dont le message est destiné à l'utilisateur. */
export class UserError extends Error {
  constructor(readonly code: string, message: string) {
    super(message)
  }
}
