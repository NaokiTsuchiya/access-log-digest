import type { Sender } from "../aws.ts";

// biome-ignore lint/suspicious/noExplicitAny: responses mirror SDK outputs
type Responder = (input: any) => unknown;

function fakeSender(responders: Record<string, Responder | unknown[]>): Sender & { sent: SentCommand[] } {
  const sent: SentCommand[] = [];
  const queues = new Map<string, unknown[]>();
  // biome-ignore lint/suspicious/noExplicitAny: SDK command
  const reply = (command: any): unknown => {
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
    return queue.shift();
  };
  return {
    sent,
    send: (command) => {
      try {
        return Promise.resolve(reply(command));
      } catch (error) {
        return Promise.reject(error);
      }
    },
  };
}

export interface SentCommand {
  name: string;
  input: Record<string, unknown>;
}

export { fakeSender };
