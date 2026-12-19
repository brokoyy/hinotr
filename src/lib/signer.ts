import type { EventTemplate, VerifiedEvent } from 'nostr-tools';

export type AuthMethod = 'nip07' | 'nosskey';

export interface NostrSigner {
  method: AuthMethod;
  getPublicKey: () => Promise<string>;
  signEvent: (event: EventTemplate) => Promise<VerifiedEvent>;
}
