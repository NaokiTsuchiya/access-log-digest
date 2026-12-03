import type { Sender } from "../aws.ts";

export interface SentCommand {
  name: string;
  input: Record<string, unknown>;
}

// biome-ignore lint/suspicious/noExplicitAny: responses mirror SDK outputs
type Responder = (input: any) => unknown;

export function fakeSender(responders: Record<string, Responder | unknown[]>): Sender & { sent: SentCommand[] } {
  const sent: SentCommand[] = [];
  const queues = new Map<string, unknown[]>();
  return {
    sent,
    // biome-ignore lint/suspicious/noExplicitAny: SDK command
    async send(command: any) {
      const name = command.constructor.name as string;
      sent.push({ name, input: command.input });
      const responder = responders[name];
      if (responder === undefined) {
        throw new Error(`unexpected ${name}`);
      }
      if (typeof responder === "function") {
        return responder(command.input);
      }
      const queue = queues.get(name) ?? [...responder];
      queues.set(name, queue);
      const next = queue.shift();
      if (next instanceof Error) {
        throw next;
      }
      return next;
    },
  };
}
