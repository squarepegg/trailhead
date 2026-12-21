import * as THREE from 'three';
import type { Gear } from './mountain.ts';
import { cuts, forms } from './rider-shapes.ts';
import { enhanced } from './pressure.ts';

type Palette = { name: string; jersey: string; pants: string; helmet: string; stripe: string; lens: string; frame: string };
export const KITS: Record<Gear, Palette> = {
  local: { name: 'The Local', jersey: '#ff632b', pants: '#193f42', helmet: '#ffe8b4', stripe: '#fff1ca', lens: '#ff9225', frame: '#31c7a9' },
  night: { name: 'Night Shift', jersey: '#bc97ff', pants: '#402749', helmet: '#30263e', stripe: '#ff4774', lens: '#5ff5df', frame: '#ffebc8' },
  pine: { name: 'Alpine Pine', jersey: '#14845d', pants: '#103638', helmet: '#ffefc4', stripe: '#d6f552', lens: '#088d7b', frame: '#ed8439' },
  sunset: { name: 'Sunset', jersey: '#ff4963', pants: '#421939', helmet: '#c51d61', stripe: '#ffda60', lens: '#ff8634', frame: '#ff9f58' },
  glacier: { name: 'Glacier', jersey: '#9aefff', pants: '#152b55', helmet: '#2954c7', stripe: '#f6fffd', lens: '#27bcff', frame: '#dafaff' },
};
export type RiderId = keyof typeof KITS;

type RacePrint = { name: string; hue: number; number: number };
const teamCuts: readonly RiderId[] = ['sunset', 'pine', 'local', 'glacier', 'night'];

function racePalette(id: RiderId, rider: RacePrint): Palette {
  const h = rider.hue;
  return {
    ...KITS[id], jersey: `hsl(${h},84%,49%)`, pants: `hsl(${h},41%,16%)`,
    frame: `hsl(${h},85%,58%)`, helmet: id === 'night' ? '#332444' : `hsl(${h},77%,80%)`,
  };
}

/** The same back patch on the picker and the jersey. Coordinates run from -50 to 50. */
export function badge(ctx: CanvasRenderingContext2D, id: RiderId): void {
  const kit = KITS[id];
  const paint = (color: string, shape: string) => {
    ctx.fillStyle = color;
    ctx.fill(new Path2D(shape));
  };
  const disc = (color: string, x: number, y: number, r: number) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 2 * Math.PI);
    ctx.fill();
  };
  if (id === 'local') {
    disc(kit.pants, 0, 0, 50);
    disc(kit.stripe, 0, 0, 46);
    disc(kit.pants, 0, 0, 40);
    disc(kit.jersey, 10, -13, 20);
    paint(kit.stripe, 'M-37 14 L-14 -15 -6 -8 8 -29 37 14 20 6 8 -12 2 -2 -12 13 -14 2 -25 12Z');
    paint(kit.frame, 'M-30 19 Q0 12 30 18 L-10 22 18 26 -12 32 0 27Z');
  } else if (id === 'night') {
    const star = 'M0 -50 L9 -14 39 -34 17 -4 50 1 16 10 32 37 6 17 0 50 -8 15 -40 33 -17 5 -50 0 -14 -9 -31 -39 -4 -16Z';
    ctx.save();
    paint(kit.pants, star);
    ctx.scale(0.82, 0.82);
    paint(kit.stripe, star);
    ctx.scale(0.58, 0.58);
    paint(kit.lens, star);
    ctx.restore();
  } else if (id === 'pine') {
    paint(kit.pants, 'M0 -50 L46 -33 V0 Q46 30 0 50 Q-46 30 -46 0 V-33Z');
    paint(kit.stripe, 'M0 -43 L39 -28 V0 Q39 23 0 42 Q-39 23 -39 0 V-28Z');
    paint(kit.pants, 'M0 -33 L18 -8 H10 L25 9 H14 L29 23 H5 V33 H-5 V23 H-29 L-14 9 H-25 L-10 -8 H-18Z');
  } else if (id === 'sunset') {
    disc(kit.pants, 0, 0, 50);
    disc(kit.lens, 0, 0, 43);
    disc(kit.stripe, 5, -10, 24);
    paint(kit.pants, 'M-45 10 L-27 -8 -9 10 12 -2 23 5 31 -1 45 11 30 34 0 46 -30 34Z');
    paint(kit.jersey, 'M-34 18 H34 L29 24 H-29Z M-22 30 H22 L12 36 H-12Z');
  } else {
    paint(kit.pants, 'M0 -50 L45 -25 V25 L0 50 -45 25 V-25Z');
    paint(kit.helmet, 'M0 -43 L39 -21 V21 L0 43 -39 21 V-21Z');
    ctx.save();
    const branch = new Path2D('M-4 0 V-16 L-15 -25 -10 -30 -4 -25 V-37 H4 V-25 L10 -30 15 -25 4 -16 V0Z');
    ctx.fillStyle = kit.stripe;
    for (let i = 0; i < 6; i++) {
      ctx.fill(branch);
      ctx.rotate(Math.PI / 3);
    }
    ctx.restore();
    disc(kit.lens, 0, 0, 7);
  }
}

/** Hard-edged pools of shade, kicks of light and seams are part of the print.
 * Repaint one sheet on a kit switch; the plain and ink materials share it. */
function printKit(map: THREE.CanvasTexture, id: RiderId, kit: Palette, race?: RacePrint): void {
  const ctx = (map.image as HTMLCanvasElement).getContext('2d')!;
  const ink = '#16192d', paper = '#fff9de', shade = '#18133166', light = '#fff5ce78';
  const accent = id === 'local' ? kit.frame : kit.stripe;
  const panel = (cut: keyof typeof cuts, base: string) => {
    const [y, h] = cuts[cut];
    ctx.setTransform(1, 0, 0, h / 256, 0, y);
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 512, 256);
  };
  const fill = (color: string, path: string) => {
    ctx.fillStyle = color;
    ctx.fill(new Path2D(path));
  };

  panel('shirt', kit.jersey);
  if (id === 'pine') {
    ctx.fillStyle = kit.pants;
    ctx.fill(new Path2D('M0 0 H512 V34 H382 L321 223 H191 L130 34 H0Z'));
    ctx.fillStyle = kit.helmet;
    ctx.fill(new Path2D('M112 34 H130 L191 223 H173Z M400 34 H382 L321 223 H339Z'));
  } else if (id === 'sunset') {
    ctx.fillStyle = kit.stripe;
    ctx.fillRect(0, 86, 512, 27);
    ctx.fillStyle = kit.lens;
    ctx.fillRect(0, 113, 512, 30);
    ctx.fillStyle = kit.pants;
    ctx.fillRect(0, 143, 512, 18);
    ctx.fillRect(0, 169, 512, 8);
  } else if (id === 'glacier') {
    ctx.fillStyle = kit.helmet;
    ctx.fill(new Path2D('M0 220 L133 58 197 146 239 22 309 156 391 70 512 220 V256 H0Z'));
    ctx.fillStyle = kit.stripe;
    ctx.fill(new Path2D('M95 205 L171 85 156 166 231 131 170 211 186 173Z M328 204 L389 98 374 185 430 170 358 236Z'));
  } else {
    ctx.fillStyle = id === 'local' ? kit.stripe : kit.pants;
    ctx.fill(new Path2D('M0 54 H136 L256 88 376 54 H512 V96 H376 L256 132 136 96 H0Z'));
  }
  // Raglan seams, shoulder light, alternating folds pinched in at the waist.
  fill(shade, 'M0 0H512V45L408 42 375 120 348 151 357 106 336 131 360 45 329 38 284 68 207 49 179 33 154 52 169 109 142 85 121 139 98 65 0 45Z');
  fill(light, 'M147 50L172 24 209 31 186 38 171 63 171 49 154 86Z M291 19L341 28 354 51 328 42 316 73 319 42Z');
  fill(shade, 'M0 115L130 93 177 143 155 135 191 176 162 165 199 205 131 183 85 202 0 177Z M512 133L376 89 339 151 362 132 319 184 351 169 336 190 415 177 512 205Z');
  fill(shade, 'M0 214L136 198 213 228 178 207 269 229 379 189 355 215 512 205V256H0Z');
  fill(ink + 'b3', 'M141 109L176 139 154 129 191 165 156 144Z M159 181L213 204 173 198Z M335 155L369 119 352 149Z M362 174L308 204 345 195Z M191 236L232 241 326 224 234 246Z');
  fill(light, 'M132 148L162 179 152 172 170 194 133 172Z M353 202L385 168 374 193Z M188 223L235 230 280 220 233 235Z');
  fill(ink, 'M0 238L161 248 236 253 367 240 512 238V256H0Z');
  if (id === 'night') {
    fill(kit.lens, 'M296 52L300 63 310 66 300 69 296 78 293 69 282 66 293 62Z');
    fill(paper, 'M190 54L194 67 206 70 194 74 190 87 187 75 175 70 187 67Z M321 134L325 145 337 148 325 151 321 165 317 152 304 148 317 145Z');
  }
  ctx.save();
  if (race) {
    // Race bibs use the same back panel as the garage patch. The slanted
    // numerals and name stay with the rider through every turn and jump.
    ctx.translate(256, 127);
    ctx.transform(1, 0, -0.09, 1, 0, 0);
    fill(ink, 'M-68 -71H68V42L0 76 -68 42Z');
    fill(kit.stripe, 'M-68 -71H68V-30H-68Z M-58 42L0 65 58 42 0 53Z');
    ctx.textAlign = 'center';
    ctx.fillStyle = ink;
    ctx.font = '900 32px sans-serif';
    ctx.fillText(race.name.toUpperCase(), 0, -39, 120);
    ctx.fillStyle = paper;
    ctx.font = '900 85px sans-serif';
    ctx.fillText(String(race.number).padStart(2, '0'), 0, 39, 116);
  } else {
    ctx.translate(256, 131);
    ctx.scale(1.15, 1.36);
    badge(ctx, id);
  }
  ctx.restore();

  // Helmet: crown vents, a cinched goggle strap, and a recessed exhaust above
  // the neck. The strap's centre mark faces the chase camera, not the seam.
  panel('helmet', kit.helmet);
  fill(shade, 'M0 0H124L187 26 158 40 173 95 0 120Z M512 0H392L324 42 365 50 333 100 512 118Z');
  fill(accent, 'M42 85L111 24 220 8 240 29 225 40 235 84 205 60 193 40 128 47Z M470 85L401 24 292 8 272 29 287 40 277 84 307 60 319 40 384 47Z');
  fill(ink, 'M104 87L152 52 182 51 203 95 145 106Z M408 87L360 52 330 51 309 95 367 106Z M185 44L215 53 224 81 202 64Z M327 44L297 53 288 81 310 64Z');
  fill(paper, 'M145 43L190 19 236 10 189 29Z M155 85L178 59 181 83Z');
  fill(ink, 'M0 79L160 86 256 93 352 86 512 79V167L388 176 256 164 124 176 0 167Z');
  const strap = id === 'local' ? kit.jersey : kit.stripe;
  fill(strap, 'M0 94L151 99 222 107 204 139 130 131 0 132Z M512 94L361 99 290 107 308 139 382 131 512 132Z');
  fill(paper, 'M120 136L199 145 196 149 122 143Z M392 136L313 145 316 149 390 143Z');
  if (id === 'night') {
    fill(kit.lens, 'M256 96L261 114 279 105 269 121 289 126 269 131 280 146 261 138 256 157 251 138 233 146 243 130 223 126 243 121 233 105 251 114Z');
  } else {
    fill(paper, 'M221 146L242 116 248 122 262 102 291 146 273 134 261 119 247 138 243 131Z');
  }
  fill(ink, 'M0 152L124 161 194 166 226 212H286L318 166 388 161 512 152V256H0Z');
  fill(accent, 'M35 202L161 165 203 172 239 218 196 209 170 190 100 222Z M477 202L351 165 309 172 273 218 316 209 342 190 412 222Z');
  fill(kit.helmet, 'M215 224L297 224 279 238H232Z');
  fill('#677984', 'M222 175H290L281 183H231Z M235 193H277L271 198H241Z');

  panel('lens', ink);
  fill(kit.lens, 'M94 33L168 24H344L418 33 391 152 330 214 279 201 256 171 233 201 182 214 121 152Z');
  fill(shade, 'M94 33L168 24H344L418 33 397 94 331 52 195 54 117 127Z M136 167L222 170 256 149 278 177 346 192 330 214 279 201 256 171 233 201 182 214Z');
  fill(paper, 'M152 72L199 49 171 175Z M207 52L228 52 199 130Z M320 46L348 50 293 144Z');
  panel('jaw', ink);
  fill(kit.helmet, 'M0 95L119 41 183 51 226 174H286L329 51 393 41 512 95V179L365 210 320 227H192L147 210 0 179Z');
  fill(accent, 'M33 138L133 78 169 88 141 109 195 187 136 166 117 132Z M479 138L379 78 343 88 371 109 317 187 376 166 395 132Z');
  fill('#536677', 'M210 67H302L294 89H218Z M221 107H291L280 127H232Z');
  panel('peak', kit.helmet);
  fill(accent, 'M0 0H89L174 176 55 96 0 136Z M512 0H423L338 176 457 96 512 136Z');
  fill(ink, 'M0 162L151 182 204 67 308 67 361 182 512 162V256H0Z');

  panel('hood', kit.jersey);
  fill(shade, 'M0 38L168 55 245 115 343 54 512 38V256H0Z');
  fill(kit.pants, 'M112 64L223 133 297 115 405 53 309 176 231 194Z');
  fill(ink, 'M0 0H512V20L355 37 303 106 232 117 166 49 0 20Z M127 125L237 225 363 143 257 255Z');
  panel('hem', kit.jersey);
  fill(shade, 'M0 0H512V115L349 56 232 149 122 59 0 115Z');
  fill(ink, 'M0 215L157 193 208 228 368 175 512 215V256H0Z');

  panel('sleeve', kit.jersey);
  fill(ink, 'M0 66L175 89 247 64 340 85 512 66V137L333 159 251 139 178 158 0 137Z');
  fill(kit.stripe, 'M0 73L175 98 247 74 340 94 512 73V129L333 150 251 128 178 149 0 129Z');
  fill(light, 'M84 228L114 157 147 146 136 181 178 139 202 145 142 214 139 193Z M343 139L398 180 387 151 436 228 389 199 392 228Z');
  fill(shade, 'M0 0H512V256H471L425 177 449 191 408 63 333 104 352 65 297 78 256 36 193 88 121 31 59 196 88 163 11 256H0Z');
  fill(ink, 'M0 0H512V35L371 22 328 53 333 30 256 15 166 32 128 15 0 35Z');
  panel('pants', kit.pants);
  fill(light, 'M85 46L157 80 102 205Z M225 72L254 172 193 113Z M362 28L421 70 398 162Z');
  fill(shade, 'M0 0H512V256H462L393 65 315 137 287 76 255 197 171 104 185 159 116 75 42 256H0Z');
  fill(ink, 'M0 4L161 42 256 15 351 42 512 4V104L369 72 311 127 205 127 143 72 0 104Z M151 156L214 195 266 186 357 127 319 194 242 216Z');
  fill(strap, 'M0 35L166 60 256 42 346 60 512 35V54L350 75 256 61 162 75 0 54Z');
  panel('glove', ink);
  fill(kit.pants, 'M0 31L173 21 264 90 385 21 512 31V180L339 214 174 201 0 180Z');
  fill(kit.jersey, 'M108 38L191 42 259 119 318 42 422 38 325 144 265 170 213 136Z');
  panel('shoe', kit.pants);
  fill(ink, 'M0 0H512V89L367 159 256 69 145 159 0 89Z M0 171H512V256H0Z');
  fill(kit.stripe, 'M0 184H512V221H0Z M54 58L121 82 135 113 66 88Z M458 58L391 82 377 113 446 88Z');
  panel('fork', ink);
  fill(kit.frame, 'M0 40H512V137H0Z');
  fill('#eda93f', 'M0 173H512V256H0Z');
  fill(paper, 'M92 51H157L115 114Z M397 114L355 51H420Z M109 174H140V256H109Z M372 174H403V256H372Z');
  map.needsUpdate = true;
}

const block = new THREE.BoxGeometry();

/** One articulated rig. Keep materials (and their ink counterparts) alive across switches. */
export class RiderKit {
  readonly jersey = new THREE.MeshStandardMaterial({ flatShading: true });
  readonly pants = new THREE.MeshStandardMaterial({ flatShading: true });
  readonly frame = new THREE.Color();
  readonly head = new THREE.Group();
  readonly torso: THREE.Mesh;
  readonly gloves: THREE.Mesh[] = [];
  readonly shoes: THREE.Mesh[] = [];
  readonly #helmet = new THREE.MeshStandardMaterial({ flatShading: true });
  readonly #stripe = new THREE.MeshStandardMaterial();
  readonly #lens = new THREE.MeshStandardMaterial({ flatShading: true });
  readonly #sheet: THREE.CanvasTexture;
  readonly #print: THREE.MeshBasicMaterial;
  readonly #tail = new THREE.Group();
  readonly #strap = new THREE.Group();
  readonly #hem = new THREE.Group();
  readonly #spokes: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[] = [];
  #surge = 0;
  readonly #hood: THREE.Mesh;
  readonly #trim: { id: RiderId; mesh: THREE.Mesh }[] = [];
  #wearing?: RiderId;

  readonly race?: RacePrint;

  constructor(race?: RacePrint) {
    this.race = race;
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 1024;
    this.#sheet = new THREE.CanvasTexture(canvas);
    this.#sheet.colorSpace = THREE.SRGBColorSpace;
    this.#print = new THREE.MeshBasicMaterial({ map: this.#sheet });
    this.torso = new THREE.Mesh(forms.shirt, this.#print);
    this.torso.castShadow = true;
    this.#hood = new THREE.Mesh(forms.hood, this.#print);
    this.#hood.position.set(-0.109, 0.465, 0);
    this.torso.add(this.#hood);
    // Hinge the loose back of the jersey just below the printed patch.
    this.#hem.position.set(-0.159, -0.395, 0);
    this.#hem.add(new THREE.Mesh(forms.hem, this.#print));
    this.torso.add(this.#hem);

    const helmet = new THREE.Mesh(forms.head, this.#print);
    helmet.castShadow = true;
    this.head.add(helmet);
    this.#tail.position.set(-0.13, -0.04, 0.112);
    this.head.add(this.#tail);
    const ribbon = new THREE.Mesh(forms.ribbon, this.#stripe);
    this.#tail.add(ribbon);
    const tie = new THREE.Mesh(block, this.#lens);
    tie.scale.set(0.045, 0.065, 0.054);
    tie.position.set(-0.26, -0.024, 0.046);
    tie.rotation.z = 0.23;
    tie.userData.inkNoHull = true;
    this.#tail.add(tie);
    this.#strap.position.set(-0.113, 0.033, -0.135);
    const strap = new THREE.Mesh(block, this.#stripe);
    strap.scale.set(0.28, 0.046, 0.035);
    strap.position.x = -0.135;
    strap.userData.inkNoHull = true;
    this.#strap.add(strap);
    this.head.add(this.#strap);
    if (race) this.wear(teamCuts[(race.number + teamCuts.length - 1) % teamCuts.length]!);
  }

  // Attach before ink dresses the rig. A switch only toggles visibility; the
  // moving tubes and wheels carry their own trim through suspension and tricks.
  #detail(id: RiderId, parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material): THREE.Mesh {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.userData.inkNoHull = true;
    mesh.visible = id === this.#wearing;
    this.#trim.push({ id, mesh });
    parent.add(mesh);
    return mesh;
  }

  attach(body: THREE.Group, sleeves: THREE.Mesh[], suspension: readonly THREE.Mesh[], wheels: readonly THREE.Group[]): void {
    // Re-skin the supplied bones, not their pivots or the cockpit materials.
    for (const limb of body.children) {
      if (!(limb instanceof THREE.Mesh)) continue;
      if (limb.material === this.jersey) limb.geometry = sleeves.includes(limb) ? forms.sleeve : forms.forearm;
      else if (limb.material === this.pants) limb.geometry = forms.leg;
      else continue;
      limb.material = this.#print;
    }
    body.add(this.torso, this.head);

    // Twin vent rails, a swept spoiler and a faceted ice crest.
    for (const side of [-1, 1]) {
      const rail = this.#detail('pine', this.head, block, this.pants);
      rail.scale.set(0.24, 0.048, 0.044);
      rail.position.set(-0.025, 0.183, side * 0.073);
      rail.rotation.z = 0.19;
    }
    const spoiler = this.#detail('sunset', this.head, block, this.#stripe);
    spoiler.scale.set(0.19, 0.045, 0.31);
    spoiler.position.set(-0.147, 0.157, 0);
    spoiler.rotation.z = -0.24;
    const crest = this.#detail('glacier', this.head, forms.crest, this.#stripe);
    crest.scale.set(0.21, 0.107, 0.074);
    crest.position.set(-0.04, 0.18, 0);
    crest.rotation.z = 0.26;

    // Each tube is a unit cylinder scaled between its two pivot points.
    // Ribbed boots, race bands or tapered polygonal guards.
    const { boot, band, guard, hub, rim, rotor } = forms;
    for (const tube of suspension) {
      this.#detail('pine', tube, boot, this.#stripe);
      this.#detail('sunset', tube, band, this.#helmet).position.y = 0.12;
      this.#detail('sunset', tube, band, this.#stripe).position.y = -0.12;
      this.#detail('glacier', tube, guard, this.#helmet);
    }
    // After the two rear stays, the fork runs from head tube to front axle.
    const fork = suspension[2]!;
    fork.geometry = forms.fork;
    fork.material = this.#print;
    const wheelPaint = new THREE.MeshBasicMaterial({ vertexColors: true });
    for (const wheel of wheels) {
      if (enhanced && !this.race) {
        const spokes = new THREE.Mesh(forms.spokes, new THREE.MeshBasicMaterial({
          vertexColors: true, transparent: true, depthWrite: false,
        }));
        spokes.userData.inkNoHull = true;
        this.#spokes.push(spokes);
        wheel.add(spokes);
      }
      const gear = new THREE.Mesh(this.#spokes.length ? forms.hardware : forms.wheel, wheelPaint);
      gear.userData.inkNoHull = true;
      wheel.add(gear);
      this.#detail('pine', wheel, hub, this.#lens);
      this.#detail('sunset', wheel, rim, this.#stripe);
      this.#detail('glacier', wheel, rotor, this.#lens).position.z = -0.021;
    }
    for (let i = 0; i < sleeves.length; i++) {
      const glove = new THREE.Mesh(forms.glove, this.#print);
      const shoe = new THREE.Mesh(forms.shoe, this.#print);
      body.add(glove, shoe);
      this.gloves.push(glove);
      this.shoes.push(shoe);
    }
  }

  wear(id: RiderId): void {
    if (id === this.#wearing) return;
    this.#wearing = id;
    for (const trim of this.#trim) trim.mesh.visible = trim.id === id;
    const kit = this.race ? racePalette(id, this.race) : KITS[id];
    this.frame.set(kit.frame);
    this.jersey.color.set(kit.jersey);
    this.pants.color.set(kit.pants);
    this.#helmet.color.set(kit.helmet);
    this.#lens.color.set(kit.lens);
    this.#stripe.color.set(kit.stripe);
    this.#hood.visible = id === 'local';
    this.#tail.visible = id === 'night';
    printKit(this.#sheet, id, kit, this.race);
  }

  rolling(rear: number, front: number, surge: number): void {
    this.#surge = surge;
    for (let i = 0; i < this.#spokes.length; i++) {
      const spokes = this.#spokes[i]!;
      const sweep = THREE.MathUtils.smoothstep(Math.abs(i ? front : rear), 6, 52);
      spokes.morphTargetInfluences![0] = sweep;
      spokes.material.opacity = 1 / (1 + 7 * sweep);
    }
  }

  flutter(time: number, speed: number, rush: boolean): void {
    const wind = Math.min(1, speed / 12);
    if (this.#tail.visible) {
      this.#tail.rotation.z = 0.9 - wind * (0.84 + 0.14 * Math.sin(time * 16));
      this.#tail.rotation.y = 0.48 + 0.15 * wind * Math.sin(time * 9);
    }
    this.#strap.visible = this.#hem.visible = rush;
    this.#hood.rotation.z = rush ? wind * (0.32 + 0.2 * Math.sin(time * 13)) : 0;
    if (!rush) return;
    const gust = Math.min(1, speed / 21);
    const ripple = gust * (0.22 * Math.sin(time * 28) + 0.12 * Math.sin(time * 41));
    this.#strap.rotation.set(0, -0.35 - 0.15 * gust * Math.sin(time * 17), 1.18 - wind + ripple);
    this.#hem.rotation.set(0.12 * gust * Math.sin(time * 19), 0, -0.22 - 0.72 * gust + ripple);
    if (this.#surge) {
      this.#strap.rotation.z -= 0.42 * this.#surge;
      this.#hem.rotation.z -= 0.32 * this.#surge;
      this.#hem.rotation.y = 0.19 * this.#surge * Math.sin(time * 23);
    }
  }
}
