export interface PushMessage {
  to: string;
  title: string;
  body: string;
  /** Read by the app when the message is tapped. */
  data: Record<string, string>;
  /** Selects the buttons shown on the message. */
  categoryId?: string;
  channelId: string;
  /** The message is dropped if the phone cannot be reached within this time. */
  ttlSeconds: number;
}

export type PushResult =
  | { status: 'sent'; ticketId: string }
  /** The app was removed or push was turned off, so the token should be forgotten. */
  | { status: 'unregistered' }
  | { status: 'failed'; reason: string };

export interface PushProvider {
  /** Results are in the order of the messages. Throws when the whole batch should be retried. */
  send(messages: PushMessage[]): Promise<PushResult[]>;
  /** Returns the tickets whose device is no longer registered. */
  findUnregistered(ticketIds: string[]): Promise<string[]>;
}
