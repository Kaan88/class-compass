/** Fake Cache Storage and worker scope, to run `src/client/sw/appWorker.ts` in a test (S26b, S56e). */
import { vi } from 'vitest';

export const ORIGIN = 'https://school.example.org';

export class FakeCache {
  store = new Map<string, Response>();
  async match(r: Request | string) {
    const hit = this.store.get(typeof r === 'string' ? new URL(r, ORIGIN).href : r.url);
    return hit ? hit.clone() : undefined;
  }
  async put(r: Request | string, res: Response) {
    this.store.set(typeof r === 'string' ? new URL(r, ORIGIN).href : r.url, res);
  }
  async keys() {
    return [...this.store.keys()].map((url) => ({ url }));
  }
  async delete(r: Request | string) {
    return this.store.delete(typeof r === 'string' ? new URL(r, ORIGIN).href : r.url);
  }
  async addAll(rs: Request[]) {
    for (const r of rs) await this.put(r, await fetch(r));
  }
}
export class FakeCaches {
  all = new Map<string, FakeCache>();
  async open(name: string) {
    if (!this.all.has(name)) this.all.set(name, new FakeCache());
    return this.all.get(name)!;
  }
  async keys() {
    return [...this.all.keys()];
  }
  async delete(name: string) {
    return this.all.delete(name);
  }
}

type Handler = (e: any) => void;
export function fakeScope() {
  const handlers = new Map<string, Handler>();
  const scope = {
    location: { origin: ORIGIN },
    skipWaiting: vi.fn(async () => undefined),
    clients: { claim: vi.fn(async () => undefined), get: async (id: string) => (id ? { url: `${ORIGIN}${id}` } : undefined) },
    addEventListener: (type: string, fn: Handler) => handlers.set(type, fn),
  };
  const lifecycle = async (type: 'install' | 'activate') => {
    const waits: Promise<unknown>[] = [];
    handlers.get(type)!({ waitUntil: (p: Promise<unknown>) => waits.push(p) });
    await Promise.all(waits);
  };
  /**
   * Dispatch a fetch; resolves to the response, or null when the worker did not answer. `client` is
   * the path of the page that asks (the fake `clients.get` takes the path as the client id).
   */
  const fetchEvent = async (path: string, mode: RequestMode | 'navigate' = 'cors', client = '') => {
    let answer: Promise<Response> | null = null;
    const waits: Promise<unknown>[] = [];
    const request = { url: `${ORIGIN}${path}`, method: 'GET', mode } as unknown as Request;
    handlers.get('fetch')!({ request, clientId: client, respondWith: (r: Promise<Response>) => (answer = Promise.resolve(r)), waitUntil: (p: Promise<unknown>) => waits.push(p) });
    const answered = answer as Promise<Response> | null;
    const res = answered ? await answered : null;
    await Promise.all(waits);
    return res;
  };
  const message = async (data: unknown) => {
    const waits: Promise<unknown>[] = [];
    handlers.get('message')!({ data, ports: [], waitUntil: (p: Promise<unknown>) => waits.push(p) });
    await Promise.all(waits);
  };
  return { scope, lifecycle, fetchEvent, handlers, message };
}
