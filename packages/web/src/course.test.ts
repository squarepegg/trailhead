import { describe, expect, it } from 'vitest';
import { buildCourse, LIFT_HANG } from './course.ts';
import { groundTop } from './terrain.ts';

describe('lift towers', () => {
  const { routes } = buildCourse();
  const trails = [...routes.jump.points(), ...routes.flow.points()];

  it('stand clear of the downhill trails, except the end stations', () => {
    for (const lift of [routes.gondola, routes.express]) {
      for (const tower of lift.towers.slice(1, -1)) {
        const nearest = Math.min(...trails.map((p) => Math.hypot(p.x - tower.top.x, p.z - tower.top.z)));
        expect(nearest).toBeGreaterThanOrEqual(5);
      }
    }
  });

  it('keep their order along the line and the cable above the ground', () => {
    for (const lift of [routes.gondola, routes.express]) {
      const s = lift.towers.map((t) => t.s);
      expect(s).toEqual([...s].sort((a, b) => a - b));
      for (let d = 0; d <= lift.length; d += 2) expect(lift.cableHeight(d)).toBeGreaterThan(lift.at(d).pos.y);
    }
  });

  it('keep the cabins clear of the hill along the whole line, including to either side', () => {
    for (const lift of [routes.gondola, routes.express]) {
      for (let s = 8; s <= lift.length - 8; s++) {
        const { pos, dir } = lift.at(s);
        const floor = lift.cableHeight(s) - LIFT_HANG;
        for (const side of [-2, 0, 2]) expect(floor - groundTop(pos.x - dir.z * side, pos.z + dir.x * side)).toBeGreaterThan(2);
      }
    }
  });
});
