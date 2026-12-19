import * as THREE from 'three';
import type { Desk } from './activity.ts';
import { buildBase } from './base-park.ts';
import { type FieldNotes, rangeMap } from './range-map.ts';
import { makeLocals, makeRider } from './range-rider.ts';
import { makeScenery } from './range-scenery.ts';
import { Hillside, RangeRide, SUMMIT, bridgeAt, clamp, grade, inGlade, lineAt, lines, marked, onSlab, startPose, type Drive } from './range-world.ts';
import './range-ui.css';

function district(ride: RangeRide, notes: FieldNotes) {
  const { x, y, z } = ride;
  if (ride.lift) return `Chair 01 · ${Math.ceil(z - SUMMIT)} m to go`;
  if (ride.canBoard) return 'Lower station';
  if (z >= 0) return z < 44 ? 'Main Street' : 'Village park';
  if (z < -402) return 'Summit';
  if (bridgeAt(x, z)) return grade(z) - y > 2 ? 'Underpass' : 'Trestle';
  const lane = lineAt(x, z);
  if (lane >= 0 && (lane < marked || notes.secrets.has(lane))) return lines[lane]!.name;
  if (y < grade(z) - 4) return 'Dry creek';
  return onSlab(x, z) ? 'Granite face' : inGlade(x, z) ? 'Fern clearing' : 'Backcountry';
}

function disposeScene(scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
  const materials = new Set<THREE.Material>(), geometries = new Set<THREE.BufferGeometry>(), textures = new Set<THREE.Texture>();
  scene.traverse(object => {
    if (object instanceof THREE.InstancedMesh) object.dispose();
    if (object instanceof THREE.Mesh || object instanceof THREE.Sprite || object instanceof THREE.Line) {
      geometries.add(object.geometry);
      if (Array.isArray(object.material)) for (const m of object.material) materials.add(m);
      else materials.add(object.material);
    }
  });
  for (const material of materials) {
    for (const property of Object.values(material)) if (property instanceof THREE.Texture) textures.add(property);
    material.dispose();
  }
  for (const texture of textures) texture.dispose();
  for (const geometry of geometries) geometry.dispose();
  renderer.dispose();
  renderer.forceContextLoss();
}

export function openRange(parent: HTMLElement, start: 'base' | 'summit', desk: Desk): () => void {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(60, 1, .08, 430);
  const hill = new Hillside(), scenery = makeScenery(scene, hill), park = buildBase(scene, desk);
  const ride = new RangeRide(hill, park, start, scenery.tree), pose = makeRider(scene), locals = makeLocals(scene, hill);
  const ui = document.createElement('div');
  ui.className = 'range-ui';
  ui.innerHTML = `
    <header><div><small>TRAILHEAD &nbsp; / &nbsp; OPEN RANGE</small><strong></strong><output></output></div>
      <button data-key="Escape">Esc · Lodge</button></header>
    <aside><button data-key="KeyM" aria-label="Toggle personal trail map"><canvas aria-label="Personal trail map"></canvas><span>M · Map</span></button>
      <section><h2>Field notes</h2><p class="range-legend"></p><p class="range-found"></p>
        <p>White tracks are yours. Follow the creek under the bridges. Two old lines lie beyond the marked routes.</p>
        <h3>Retry pins</h3><div class="range-pins"></div><button data-key="Home">Start point</button>
        <button data-key="KeyM">M · Ride on</button></section></aside>
    <footer><div class="range-callout" role="status"></div><button class="range-action" data-key="KeyE"></button>
      <div class="range-hint"></div><nav><button data-key="KeyP">P · Pin</button><button data-key="KeyR">R · Retry</button>
      <span>W pedal &nbsp; S brake &nbsp; A/D steer &nbsp; Shift push / pump &nbsp; Space jump &nbsp; F tabletop</span></nav>
      <div class="range-touch"><div><button data-hold="KeyA">Left</button><button data-hold="KeyD">Right</button><button data-hold="ShiftLeft">Push</button></div>
      <div><button data-hold="KeyF">Style</button><button data-key="Space">Jump</button><button data-hold="KeyS">Brake</button><button data-hold="KeyW">Ride</button></div></div></footer>`;
  ui.prepend(renderer.domElement);
  parent.append(ui);
  const canvas = ui.querySelector('aside canvas') as HTMLCanvasElement;
  const map = rangeMap(canvas, ride), notes = map.notes;
  const title = ui.querySelector('strong')!, stats = ui.querySelector('output')!;
  const notice = ui.querySelector('.range-callout')!, action = ui.querySelector<HTMLButtonElement>('.range-action')!;
  const hint = ui.querySelector('.range-hint')!, keysHelp = ui.querySelector('nav span')!;
  const keyboard = keysHelp.textContent;
  const resize = () => {
    const width = ui.clientWidth, height = ui.clientHeight;
    camera.aspect = width / Math.max(height, 1);
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    renderer.setSize(width, height, false);
  };
  resize();
  const observer = new ResizeObserver(resize);
  observer.observe(ui);
  const keys = new Set<string>(), pointers = new Map<number, string>();
  const controls: Drive = { turn: 0, pedal: 0, brake: 0, push: false, jump: false, trick: false };
  let large = false, live = true, seconds = 0, gamepad = false, previousButtons = 0;
  let frame = 0, last = performance.now(), remainder = 0, cameraYaw = 0, cameraPitch = 0;
  const events = new AbortController(), { signal } = events;
  function toggleMap() {
    large = !large;
    ui.classList.toggle('range-open', large);
    if (large) {
      const legend = ui.querySelector('.range-legend')!, pins = ui.querySelector('.range-pins')!;
      legend.replaceChildren(); pins.replaceChildren();
      lines.forEach((line, i) => {
        if (i >= marked && !notes.secrets.has(i)) return;
        const item = document.createElement('b');
        item.style.color = line.color; item.textContent = line.name;
        legend.append(item);
      });
      ui.querySelector('.range-found')!.textContent = `${notes.secrets.size} / ${lines.length - marked} hidden routes · ${notes.cells.size} square${notes.cells.size === 1 ? '' : 's'} explored`;
      if (!notes.pins.length) pins.textContent = 'Press P on the ground to mark a return point.';
      notes.pins.forEach((pin, i) => {
        const button = document.createElement('button');
        button.dataset.pin = String(i);
        button.textContent = `${i + 1} · ${pin.z >= 0 ? 'Village' : `${Math.round(pin.y)} m up`} · ${Math.round(pin.speed * 3.6)} km/h`;
        pins.append(button);
      });
    }
    map.draw(large, seconds);
  }
  function nearby() {
    if (ride.lift || !ride.ground) return;
    return park.actions.find(a => Math.hypot(a.x - ride.x, a.z - ride.z) <= a.radius);
  }
  function press(code: string, pin = 0) {
    if (code === 'Escape') return desk.show('hub');
    if (code === 'KeyM') return toggleMap();
    if (code === 'KeyR' || code === 'Home') {
      const target = code === 'KeyR' ? notes.pins[pin] : undefined;
      ride.restore(target ?? startPose(start));
      cameraYaw = ride.yaw;
      ride.message(target ? `Pin ${pin + 1}  /  go again` : 'Back at the start');
      if (large) toggleMap();
      return;
    }
    if (large) return;
    if (code === 'KeyE') {
      if (ride.canBoard) ride.board();
      else nearby()?.use();
    } else if (code === 'KeyP') {
      if (!ride.ground || ride.grinding) return ride.message('Pin on solid ground');
      notes.pin(ride);
      ride.message('Pinned  /  R to retry');
    } else if (code === 'Space') controls.jump = true;
  }
  window.addEventListener('keydown', event => {
    if (event.metaKey || event.altKey || event.ctrlKey || event.code === 'Escape') return;
    if (event.code.startsWith('Arrow') || event.code === 'Space' || event.code === 'Home') event.preventDefault();
    keys.add(event.code);
    if (!event.repeat) press(event.code);
  }, { signal });
  window.addEventListener('keyup', event => keys.delete(event.code), { signal });
  window.addEventListener('blur', () => { keys.clear(); pointers.clear(); controls.jump = false; }, { signal });
  ui.addEventListener('click', event => {
    const data = (event.target as Element).closest('button')?.dataset;
    if (data?.key) press(data.key);
    if (data?.pin) press('KeyR', Number(data.pin));
  });
  ui.addEventListener('pointerdown', event => {
    const button = (event.target as Element).closest('button');
    if (button?.dataset.hold) {
      pointers.set(event.pointerId, button.dataset.hold);
      button.setPointerCapture(event.pointerId);
    }
  });
  ui.addEventListener('lostpointercapture', event => pointers.delete(event.pointerId));
  function held(key: string) {
    if (keys.has(key)) return true;
    for (const v of pointers.values()) if (v === key) return true;
    return false;
  }
  const buttons = ['Space', 'KeyR', 'KeyE', 'KeyP', '', '', '', '', 'KeyM', 'Escape'];
  function input() {
    const pad = navigator.getGamepads?.().find(p => p?.connected);
    if (gamepad !== !!pad) {
      gamepad = !!pad;
      keysHelp.textContent = gamepad ? 'Stick steer · RT ride · LT brake · LB push · A jump · RB style · X use · Y pin · B retry · View map' : keyboard;
    }
    let bits = 0;
    if (pad) for (let i = 0; i < buttons.length; i++) {
      if (!pad.buttons[i]?.pressed) continue;
      bits |= 1 << i;
      if (!(previousButtons & (1 << i))) press(buttons[i]!);
    }
    previousButtons = bits;
    const axis = pad?.axes[0] ?? 0;
    controls.turn = clamp(Number(held('KeyA') || held('ArrowLeft')) - Number(held('KeyD') || held('ArrowRight'))
      - (Math.abs(axis) > .12 ? axis : 0), -1, 1);
    controls.pedal = held('KeyW') || held('ArrowUp') ? 1 : pad?.buttons[7]?.value ?? 0;
    controls.brake = held('KeyS') || held('ArrowDown') ? 1 : pad?.buttons[6]?.value ?? 0;
    controls.push = held('ShiftLeft') || held('ShiftRight') || !!pad?.buttons[4]?.pressed;
    controls.trick = held('KeyF') || !!pad?.buttons[5]?.pressed;
  }
  function chase(dt: number) {
    const { x, y, z, yaw } = ride;
    if (ride.lift) {
      // Stay between the pylons and under the roof until the chair clears the station.
      const clear = clamp(Math.min(-z, z - SUMMIT) / 16, 0, 1);
      camera.position.set(x + 1.7, y + 1.75 + 2.4 * clear, z + 4.6 + 1.7 * clear);
      camera.lookAt(x - .6, y + .45 - 1.55 * clear, z - 1.7);
      cameraYaw = 0;
      return;
    }
    cameraYaw += (yaw - cameraYaw) * (1 - Math.exp(-dt * 10));
    cameraPitch += (ride.pitch - cameraPitch) * (1 - Math.exp(-dt * 3));
    const dx = Math.sin(cameraYaw), dz = Math.cos(cameraYaw);
    const length = 4.55 + ride.speed * .065 + (ride.ground ? 0 : .8);
    let distance = length;
    for (let d = .8; d < length; d += .42) {
      const cx = x - dx * d, cz = z - dz * d;
      if (cz >= 0 ? park.blocked(cx, cz) : scenery.tree(cx, cz)) {
        distance = Math.max(1.55, d - .52);
        break;
      }
    }
    const cx = x - dx * distance, cz = z - dz * distance;
    const ground = ride.floor(cx, cz, y + 1.5);
    let cy = Math.max(ground + 1.42, y + 1.72 + distance * (.27 - .67 * cameraPitch));
    if (bridgeAt(cx, cz) && grade(cz) - y > 2.4) cy = Math.min(cy, grade(cz) - .82);
    camera.position.set(cx, cy, cz);
    camera.lookAt(x + dx * 2.6, y + 1.03 + cameraPitch * 1.4, z + dz * 2.6);
  }
  function updateHud() {
    const text = district(ride, notes);
    if (title.textContent !== text) title.textContent = text;
    const status = ride.lift ? 'W / RT fast lift' : ride.pushing ? 'Pushing' : ride.grinding ? 'Grind' : ride.trick > .45 ? 'Tabletop' : !ride.ground ? 'Air' : `${Math.round(ride.speed * 3.6)} km/h`;
    const output = `${status}   /   ${Math.round(ride.y)} m`;
    if (stats.textContent !== output) stats.textContent = output;
    const target = ride.canBoard ? 'Board chairlift' : nearby()?.label;
    action.hidden = !target;
    const label = target ? `${gamepad ? 'X' : 'E'} · ${target}` : '';
    if (action.textContent !== label) action.textContent = label;
    const parkHint = park.tick(seconds, ride.x, ride.z, ride.ground, ride.speed, ride.grinding);
    const help = ride.lift ? 'Watch the lines below · Hold Ride for express' : parkHint || (ride.z < -397 ? 'S-bends left · High wire straight · Slab city right' : '');
    if (hint.textContent !== help) hint.textContent = help;
    const note = ride.noteTime > 0 ? ride.note : '';
    if (notice.textContent !== note) notice.textContent = note;
  }
  const tick = (time: number) => {
    const dt = clamp((time - last) / 1000, 0, .08);
    last = time;
    input();
    if (!live) return;
    if (!large) {
      remainder += dt;
      const step = 1 / 90;
      while (remainder >= step) {
        ride.step(step, controls);
        controls.jump = false;
        locals(ride, step);
        seconds += step;
        remainder -= step;
      }
      if (!ride.lift) {
        const found = notes.visit(ride.x, ride.z);
        if (found) ride.message(`Discovered  /  ${found}`);
      }
      pose(ride, seconds);
      scenery.update(ride, seconds);
      chase(dt);
      updateHud();
      map.draw(false, seconds);
      renderer.render(scene, camera);
    }
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
  return () => {
    live = false;
    cancelAnimationFrame(frame);
    events.abort();
    observer.disconnect();
    park.dispose?.();
    disposeScene(scene, renderer);
    ui.remove();
    notes.save(localStorage);
  };
}
