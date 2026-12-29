import { Keeper, type Order } from './keeper.ts';

const self = globalThis as unknown as { postMessage: (message: unknown) => void; onmessage: ((e: MessageEvent<Order>) => void) | null };
const keeper = new Keeper((reply) => self.postMessage(reply));
self.onmessage = (e) => void keeper.take(e.data);
