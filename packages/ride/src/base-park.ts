import type { Scene } from 'three';
import type { Desk } from './activity.ts';
import { villageScenery } from './base-scenery.ts';
import { BaseSessions, challenges, mechanic } from './base-sessions.ts';
import { baseTerrain } from './base-terrain.ts';
import type { BasePark } from './range-world.ts';

/** OpenRange owns the render loop, input, and disposal of the shared scene. */
export function buildBase(scene: Scene, desk: Desk): BasePark {
  const sessions = new BaseSessions();
  const best = desk.highlight?.();
  const latest = desk.latest?.();
  const recording = best ?? latest;
  const comment = mechanic(latest);
  const updateFlags = villageScenery(scene, recording, sessions);
  const screen = recording && desk.watch ? () => desk.watch!(recording, 'hub') : undefined;
  return {
    ...baseTerrain,
    actions: [
      { x: 12, z: 20, radius: 6, label: 'Bike shop', use: () => desk.show('shop') },
      { x: 12, z: 34, radius: 6, label: 'Mechanic · service', use: () => desk.show('repair') },
      { x: -12, z: 20, radius: 6, label: screen ? `Pub · watch ${best ? 'personal best' : 'last run'}` : 'Pub · film studio', use: screen ?? (() => desk.show('studio')) },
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
