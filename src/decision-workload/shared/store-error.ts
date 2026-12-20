export class StoreError extends Error {
  constructor(
    readonly code: 'duplicate-reference' | 'not-found' | 'forbidden' | 'invalid-transition',
    message: string,
  ) {
    super(message);
  }
}
