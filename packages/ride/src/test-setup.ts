import { beforeEach } from 'vitest';

/**
 * Before each test, let the worker's event loop take one turn. Vitest awaits only microtasks between tests, so a file of synchronous
 * tests that runs for over 60 s (chunks.test.ts on a slow runner) never reads the reply to the task update it sent at the start, and
 * the RPC's 60 s timer fails the whole run with `Timeout calling "onTaskUpdate"` even when every test passed. One setImmediate
 * reads any reply that has arrived.
 */
beforeEach(() => new Promise<void>((resolve) => setImmediate(resolve)));
