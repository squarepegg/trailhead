import type { Condition } from './mountain.ts';
import type { View } from './render.ts';
import type { Scene3D } from './render3d.ts';
import { PhotoPrint, PhotoRig } from './lens-camera.ts';

/** The caller owns the simulation pause. Keep the live canvas and its GPU
 * context; the dialog is transparent and is never part of the PNG. */
export function openPhoto(scene: Scene3D, view: View, close: () => void): () => void {
  const { run } = view;
  const rig = new PhotoRig(scene.camera, scene.photoSubject(), run.course.plan.at(run.bike.x).h);
  const { camera } = rig;
  const print = new PhotoPrint(camera);
  const controls = new AbortController();
  const { signal } = controls;
  const dialog = document.createElement('dialog');
  dialog.className = 'lens-photo';
  dialog.setAttribute('aria-label', 'Photo mode');
  dialog.innerHTML = `
    <div class="lens-finder" aria-label="Drag to look around"></div>
    <header><strong>TRAILHEAD <b>/</b> PHOTO</strong>
      <button data-fold aria-expanded="true">Hide panel</button>
      <button data-exit>Exit · I</button>
    </header>
    <section>
      <label>Time of day<select aria-label="Time of day">
        <option value="">As ridden</option><option value="bluebird">Daylight</option>
        <option value="golden">Golden hour</option><option value="dusk">Dusk</option><option value="night">Night</option>
      </select></label>
      <div class="lens-sliders"></div>
      <div class="lens-buttons"><button data-frame>Frame rider · F</button><button data-reset>Reset</button></div>
      <div class="lens-buttons"><button data-pan aria-pressed="false">Pan</button><button data-out>Back</button><button data-in>Forward</button></div>
      <small>Drag to look · Shift-drag to pan · Scroll to move<br>WASD to fly · Q / E down / up · Shift for speed</small>
      <button data-save>Save photo · PNG</button>
      <output role="status"></output>
    </section>`;
  const button = (key: string) => dialog.querySelector<HTMLButtonElement>(`[data-${key}]`)!;
  const finder = dialog.querySelector<HTMLElement>('.lens-finder')!;
  const panel = dialog.querySelector<HTMLElement>('section')!;
  const status = panel.querySelector('output')!;
  const light = panel.querySelector('select')!;
  const pressed = new Set<string>();
  const overlay = view.ctx.canvas;
  const visibility = overlay.style.visibility;
  let autoFocus = true, pan = false, dirty = true;
  let req = 0, previous = 0;
  let width = view.W, height = view.H;

  function slider(name: string, min: number, max: number, step: number, initial: number, unit: string) {
    const label = document.createElement('label');
    const field = document.createElement('input');
    const caption = document.createElement('span');
    field.type = 'range';
    field.min = String(min);
    field.max = String(max);
    field.step = String(step);
    field.setAttribute('aria-label', name);
    const set = (value: number) => {
      field.valueAsNumber = value;
      caption.textContent = `${field.value}${unit}`;
    };
    set(initial);
    field.oninput = () => {
      if (field === focus.field) autoFocus = false;
      set(field.valueAsNumber);
      request();
    };
    label.append(name, caption, field);
    panel.querySelector('.lens-sliders')!.append(label);
    return { field, set };
  }
  const focal = slider('Focal length', 8, 135, 1, 24, ' mm');
  const focus = slider('Focus distance', .1, 200, .1, rig.focus(), ' m');
  const blur = slider('Depth of field blur', 0, 100, 1, 23, '%');
  const exposure = slider('Exposure', -3, 3, .1, 0, ' EV');
  light.onchange = request;
  function render() {
    if (autoFocus) focus.set(rig.focus());
    const condition = (light.value || run.condition) as Condition;
    scene.expose(camera, condition, (renderer, world) => {
      const ratio = Math.min(2, devicePixelRatio || 1);
      if (width !== innerWidth || height !== innerHeight || renderer.getPixelRatio() !== ratio) {
        width = innerWidth;
        height = innerHeight;
        renderer.setDrawingBufferSize(width, height, ratio);
      }
      camera.aspect = scene.canvas.width / scene.canvas.height;
      camera.setFocalLength(focal.field.valueAsNumber);
      print.draw(renderer, world, camera, focus.field.valueAsNumber, blur.field.valueAsNumber, exposure.field.valueAsNumber);
    });
    dirty = false;
  }
  function frame(now: number) {
    req = 0;
    if (pressed.size) {
      const axis = (a: string, b: string) => Number(pressed.has(a)) - Number(pressed.has(b));
      const speed = (pressed.has('ShiftLeft') || pressed.has('ShiftRight') ? 14 : 3.8) * Math.min(.05, (now - previous) / 1000);
      const x = axis('KeyD', 'KeyA'), y = axis('KeyE', 'KeyQ'), z = axis('KeyW', 'KeyS');
      if (x || y || z) {
        rig.move(x * speed, y * speed, z * speed);
        dirty = true;
        req = requestAnimationFrame(frame);
      }
    }
    previous = now;
    if (dirty) render();
  }
  function request() {
    dirty = true;
    if (!req) {
      previous = performance.now();
      req = requestAnimationFrame(frame);
    }
  }
  function cleanup() {
    if (signal.aborted) return;
    controls.abort();
    cancelAnimationFrame(req);
    dialog.close();
    dialog.remove();
    overlay.style.visibility = visibility;
    print.dispose();
  }
  function exit() {
    if (signal.aborted) return;
    cleanup();
    close();
  }
  button('exit').onclick = exit;
  dialog.oncancel = e => { e.preventDefault(); exit(); };
  button('fold').onclick = () => {
    panel.hidden = !panel.hidden;
    button('fold').textContent = panel.hidden ? 'Show panel' : 'Hide panel';
    button('fold').setAttribute('aria-expanded', String(!panel.hidden));
  };
  button('frame').onclick = () => { rig.frame(); autoFocus = true; request(); };
  button('reset').onclick = () => {
    rig.reset();
    autoFocus = true;
    focal.set(24);
    blur.set(23);
    exposure.set(0);
    light.value = '';
    request();
  };
  button('pan').onclick = () => {
    pan = !pan;
    button('pan').setAttribute('aria-pressed', String(pan));
    finder.classList.toggle('pan', pan);
  };
  button('out').onclick = () => { rig.move(0, 0, -.65); request(); };
  button('in').onclick = () => { rig.move(0, 0, .65); request(); };
  button('save').onclick = () => {
    // WebGL's default framebuffer does not survive presentation. Compose and
    // request the pixels in this same task, before yielding to the browser.
    render();
    scene.canvas.toBlob(blob => {
      if (!blob) { status.textContent = 'Could not encode the image.'; return; }
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `trailhead-${run.course.trail?.id ?? 'ride'}-${Date.now()}.png`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(link.href), 10000);
      status.textContent = `PNG · ${scene.canvas.width} × ${scene.canvas.height}`;
    }, 'image/png');
  };
  let x = 0, y = 0;
  finder.oncontextmenu = e => e.preventDefault();
  finder.onpointerdown = e => {
    if (!e.isPrimary) return;
    finder.setPointerCapture(e.pointerId);
    x = e.clientX;
    y = e.clientY;
  };
  finder.onpointermove = e => {
    if (!finder.hasPointerCapture(e.pointerId)) return;
    const scale = camera.fov * Math.PI / (180 * finder.clientHeight);
    const dx = (e.clientX - x) * scale, dy = (e.clientY - y) * scale;
    if (pan || e.shiftKey || (e.buttons & 2)) rig.move(-dx * 4, dy * 4, 0);
    else rig.turn(-dx, -dy);
    x = e.clientX;
    y = e.clientY;
    request();
  };
  finder.onwheel = e => {
    e.preventDefault();
    rig.move(0, 0, -Math.sign(e.deltaY) * (e.shiftKey ? 1.7 : .33));
    request();
  };
  window.addEventListener('keydown', e => {
    e.stopImmediatePropagation();
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.code === 'KeyI' || e.code === 'Escape') {
      e.preventDefault();
      if (!e.repeat) exit();
    } else if (e.code === 'KeyF') {
      e.preventDefault();
      button('frame').click();
    } else if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ShiftLeft', 'ShiftRight'].includes(e.code)) {
      if (!e.code.startsWith('Shift')) e.preventDefault();
      pressed.add(e.code);
      if (!e.repeat) request();
    }
  }, { capture: true, signal });
  window.addEventListener('keyup', e => { pressed.delete(e.code); e.stopImmediatePropagation(); }, { capture: true, signal });
  window.addEventListener('blur', () => pressed.clear(), { signal });
  window.addEventListener('resize', request, { signal });
  document.body.append(dialog);
  dialog.showModal();
  overlay.style.visibility = 'hidden';
  request();
  return cleanup;
}
