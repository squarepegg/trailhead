/** Every tunable of the camera, effects and sound. Mutable on purpose: `?tune` edits it live next to TUNING. Presentation only: nothing here touches the sim. */
export const FEEL = {
  /** On-screen bike length (px, at a 900 px tall window) when riding at cruiseSpeed. */
  bikePx: 120,
  cruiseSpeed: 14,
  /** Pixels of bike length lost per m/s above cruise (the view pulls back with speed), clamped to +-zoomRange of bikePx. */
  zoomPerSpeed: 2.5,
  zoomRange: 0.25,
  zoomRate: 1.5,
  /** Seconds of travel the camera looks ahead, and how fast it follows. */
  lookAhead: 0.35,
  lookAheadY: 0.12,
  followX: 6,
  followY: 3,
  /**
   * In the air the camera follows this share less of the rider's height over the ground: at 0 it holds the rider still on screen and
   * moves the world (a 1.5 s air then looks like a slow drift, though the bike falls at full gravity); at 0.7 the rider visibly
   * rises and drops.
   */
  airFollow: 0.7,
  /**
   * Camera roll on a descent, so the grade reads on screen: the view tilts until the trail looks (1 + tilt) times its true angle
   * (0 shows the true angle; 0.8 shows an 18% grade, 10 degrees, at 18). Set from the section grade, not the bumps, eased at tiltRate
   * per second. In 3D the roll also makes up for the chase camera's perspective, which on its own shows a gentle descent as level or
   * climbing. Off by default: the A-Line runs are steep for real, so the view shows the true angle. Kept on ?tune to try.
   */
  tilt: 0,
  tiltRate: 2,
  /** Where the camera focus sits on screen (fractions of width, height from the top). */
  anchorX: 0.42,
  anchorY: 0.62,
  /** Shake: px amplitude at 25 m/s, px at full trauma, trauma added per m/s of landing impact, per crash, and decay per second. */
  shakeSpeed: 1.5,
  shakeTrauma: 14,
  shakeLanding: 0.06,
  shakeCrash: 0.8,
  shakeDecay: 2.2,
  /** Touchdowns softer than this (m/s) make no dust, shake or sound. */
  landMin: 1.5,
  /** Dust: particles per second at 10 m/s, and the speed it starts at. */
  dustRate: 14,
  dustSpeed: 4,
  /** Landing burst: particles per m/s of impact and the cap. */
  burstPerImpact: 3,
  burstMax: 28,
  /** Tyre scrub on brake: particles per second at 10 m/s. */
  scrubRate: 40,
  /** Landing squash: fraction per m/s of impact, the cap, and decay per second. */
  squashPerImpact: 0.03,
  squashMax: 0.3,
  squashDecay: 9,
  /** Speed lines start at this speed (m/s) and reach full strength 10 m/s above it. */
  lineSpeed: 15,
  /** Sound: master volume and per-voice gains (0 to 1). */
  volume: 0.5,
  windGain: 0.35,
  tyreGain: 0.18,
  thudGain: 0.8,
  chimeGain: 0.25,
};

export type Feel = typeof FEEL;
