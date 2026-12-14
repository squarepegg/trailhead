import { expect, it } from 'vitest';

// TEMPORARY, to be removed before merge: 70 s of tests that never give the worker's event loop a turn, as chunks.test.ts does on a
// slow runner. Without a yield between tests, vitest's 60 s RPC timeout fires and fails the run.
for (let i = 0; i < 70; i++)
  it(`busy ${i}`, () => {
    const end = Date.now() + 1000;
    while (Date.now() < end);
    expect(true).toBe(true);
  });
