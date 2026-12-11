/**
 * A problem with what the reader asked for: a file outside the project, a missing item, an empty question.
 * The message is written for the reader; the status says which kind it is. The API answers with that status,
 * and any other error is a 500 (a bug, a failed model call), so a reworded message can never change a status.
 */
export class UserError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404 | 409 | 415 | 503 = 400,
  ) {
    super(message);
    this.name = "UserError";
  }
}

/** "<what> not found", as a 404. */
export const notFound = (what: string) => new UserError(`${what} not found`, 404);
