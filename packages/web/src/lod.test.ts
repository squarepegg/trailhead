import { PlaneGeometry } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { simplifierReady, simplify } from './lod.ts';

beforeAll(() => simplifierReady);

describe('simplify', () => {
  const grid = new PlaneGeometry(1, 1, 32, 32); // 2048 triangles, indexed, with uv and normal

  it('keeps about the asked share of the triangles', () => {
    const light = simplify(grid, 0.25);
    const kept = light.index!.count / grid.index!.count;
    expect(kept).toBeGreaterThan(0.05);
    expect(kept).toBeLessThanOrEqual(0.26);
  });

  it('shares the vertex buffers and bounds, so skinning and uvs carry over', () => {
    const light = simplify(grid, 0.25);
    for (const name of Object.keys(grid.attributes)) expect(light.attributes[name]).toBe(grid.attributes[name]);
    expect(Math.max(...light.index!.array)).toBeLessThan(grid.attributes.position!.count);
  });

  it('is cached per source and setting', () => {
    expect(simplify(grid, 0.25)).toBe(simplify(grid, 0.25));
    expect(simplify(grid, 0.5)).not.toBe(simplify(grid, 0.25));
  });

  it('does not touch the source', () => {
    const before = grid.index!.count;
    simplify(grid, 0.1);
    expect(grid.index!.count).toBe(before);
  });
});
