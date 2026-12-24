import type { Scene } from 'three';
import type { Desk } from './activity.ts';
import { todayBoard, villageScenery } from './base-scenery.ts';
import { BaseSessions, challenges, mechanic } from './base-sessions.ts';
import { baseTerrain } from './base-terrain.ts';
import type { BasePark } from './range-world.ts';

/** OpenRange owns the render loop, input, and disposal of the shared scene. */
export function buildBase(scene: Scene, desk: Desk, readBoard?: () => void): BasePark {
  const sessions = new BaseSessions();
  const latest = desk.latest?.();
  const comment = mechanic(latest);
  const updateFlags = villageScenery(scene, desk.highlight?.() ?? latest, sessions, !!readBoard);
  return {
    ...baseTerrain,
    blocked: readBoard ? (x, z) => baseTerrain.blocked(x, z) || (Math.abs(x - todayBoard.x) < 2.25 && Math.abs(z - todayBoard.z) < .4) : baseTerrain.blocked,
    actions: readBoard ? [{ ...todayBoard, use: readBoard }] : [
      { x: 12, z: 20, radius: 6, label: 'Bike shop', use: () => desk.show('shop') },
      { x: 12, z: 34, radius: 6, label: 'Mechanic · service', use: () => desk.show('repair') },
      { x: -12, z: 20, radius: 6, label: 'Last Lap Pub', use: () => desk.show('pub') },
      { x: -12, z: 34, radius: 6, label: 'Race league', use: () => desk.show('league') },
      ...challenges.map(c => ({ x: c.x, z: 47, radius: 6, label: `${c.name} · records`, use: () => sessions.show(c) })),
    ],
    tick(seconds, x, z, grounded, _speed, grinding) {
      const prompt = sessions.tick(seconds, x, z, grounded, grinding);
      updateFlags();
      if (Math.hypot(x - 12, z - 34) < 8) return comment;
      if (prompt) return prompt;
      if (z > 0 && z < 44) return 'Main Street · Shop & mechanic left · Pub & league right · Ride ahead for the park';
      return '';
    },
  };
}
