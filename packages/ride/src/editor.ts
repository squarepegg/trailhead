import type { Desk } from './activity.ts';
import { APPROACH, LIMITS, NODES, PIECE_NAMES, PIECES, PROPS, STEP_X, validateBlueprint, type Blueprint, type Piece, type Prop } from './blueprint.ts';
import { profile, type Projection } from './blueprint-profile.ts';
import { decodeTrail, LINK_LIMIT, REVIEWED, savedTrails, trailHash, updateGallery } from './gallery.ts';

const PROPS_LABEL = { fir: 'Fir', cairn: 'Cairn', flag: 'Pennant', tent: 'Camp tent' };
const workbench = { draft: validateBlueprint(REVIEWED[0]), selected: 0 };
let incoming: Blueprint | null | undefined;

export function receiveTrail(hash: string): boolean {
  if (!hash.startsWith('#trail=')) return false;
  try { incoming = decodeTrail(hash); }
  catch { incoming = null; }
  return true;
}

function newPiece(kind: Piece['kind']): Piece {
  const base = { grade: 12, decor: [] };
  switch (kind) {
    case 'earth': return { ...base, kind, heights: [0, 0, 0] };
    case 'gap': case 'table': return { ...base, kind, grade: 20, ramp: 7, rise: 20, span: 5, drop: 8 };
    case 'berm': return { ...base, kind, length: 54, side: -1, sweep: 28, apex: 50 };
    case 'bridge': return { ...base, kind, length: 16, depth: 35 };
    case 'rail': case 'skinny': return { ...base, kind, length: 14, offset: 0 };
    case 'fork': case 'wallride': case 'logs': return { ...base, kind };
  }
}

function button(parent: HTMLElement, text: string, click: () => void, disabled = false) {
  const btn = document.createElement('button');
  btn.type = 'button'; btn.textContent = text; btn.disabled = disabled;
  btn.onclick = click;
  parent.append(btn);
  return btn;
}

function ride(desk: Desk, design: Blueprint) {
  // A test gets its own snapshot. Returning to the workbench keeps the same
  // selection, without adding a test start to future saves or shared links.
  desk.ride({ kind: 'custom', trail: 'custom', blueprint: validateBlueprint(design) });
}

function share(parent: HTMLElement, get: () => Blueprint | null) {
  const box = document.createElement('div');
  box.className = 'tl-share';
  box.hidden = true;
  const text = document.createElement('input');
  text.readOnly = true; text.setAttribute('aria-label', 'Trail link');
  text.onclick = () => text.select();
  const message = document.createElement('small');
  message.setAttribute('role', 'status');
  const review = document.createElement('a');
  review.textContent = 'Submit for public review on GitHub';
  review.target = '_blank'; review.rel = 'noopener noreferrer';
  box.append(text, message, review);
  button(parent, 'Share link', async () => {
    const design = get();
    if (!design) return;
    const link = location.origin + location.pathname + trailHash(design);
    text.value = link;
    box.hidden = false;
    const query = new URLSearchParams({ title: `Gallery submission: ${design.name}`, body: `Please review this trail for the public gallery.\n\n${link}` });
    review.href = 'https://github.com/squarepegg/trailhead/issues/new?' + query;
    message.textContent = 'Copy this link to send a playable version.';
    try {
      await navigator.clipboard.writeText(link);
      message.textContent = 'Link copied. Edits won’t change this version.';
    } catch { text.select(); }
  });
  parent.append(box);
  return box;
}

/** A room edit is a private working copy until the rider publishes it. In
 * particular it cannot replace the unsaved trail on their personal bench. */
export function editorPanel(desk: Desk, room?: { blueprint: Blueprint; publish: (design: Blueprint) => void }): HTMLElement {
  let { draft, selected } = room ? { draft: validateBlueprint(room.blueprint), selected: 0 } : workbench;
  const root = document.createElement('div');
  root.className = 'tl-editor';
  root.innerHTML = `<h2>Trail builder</h2>
    <div class="tl-actions"><input required maxlength="36" aria-label="Trail name" placeholder="Trail name"></div>
    <small role="status"></small>
    <section><div class="tl-row"><h3>Line profile</h3><small></small></div>
      <canvas class="tl-overview" width="1200" height="166" aria-label="Select a piece on the trail profile"></canvas>
      <div class="tl-row tl-sequence"><select aria-label="Selected piece"></select></div>
      <div class="tl-row tl-library"><select aria-label="Feature library"></select></div>
    </section>
    <div class="tl-inspector"><section class="tl-feature"><h3></h3>
      <canvas width="920" height="236" aria-label="Selected feature profile"></canvas>
      <small></small><div class="tl-controls"></div></section>
      <section class="tl-props"><h3>Scenery</h3><small>Placed along this feature. Orange marks show the side of the trail.</small>
      <div class="tl-objects"></div></section></div>
    <p>Test from the approach, then use Backspace to rewind or Esc to edit. Save a snapshot before opening another trail.</p>`;
  const actions = root.querySelector<HTMLElement>('.tl-actions')!;
  const name = actions.querySelector('input')!;
  name.value = draft.name;
  const status = root.querySelector<HTMLElement>('[role=status]')!;
  const sequence = root.querySelector<HTMLElement>('.tl-sequence')!;
  const picker = sequence.querySelector('select')!;
  const library = root.querySelector<HTMLElement>('.tl-library')!;
  const add = library.querySelector('select')!;
  const overview = root.querySelector<HTMLCanvasElement>('.tl-overview')!;
  const detail = root.querySelector<HTMLCanvasElement>('.tl-feature canvas')!;
  const controls = root.querySelector<HTMLElement>('.tl-controls')!;
  const objects = root.querySelector<HTMLElement>('.tl-objects')!;
  const summary = root.querySelector<HTMLElement>('.tl-row small')!;
  const hint = root.querySelector<HTMLElement>('.tl-feature small')!;
  const current = () => {
    try { return validateBlueprint(draft); }
    catch {
      status.textContent = 'Name this trail using letters, numbers, spaces or simple punctuation.';
      name.focus();
      return null;
    }
  };
  if (room) {
    root.querySelector('h2')!.textContent = 'Crew workbench';
    root.querySelector('p')!.textContent = 'Publish to share with the room. Save to keep a private copy in your gallery.';
    button(actions, 'Publish to room', () => { const b = current(); if (b) room.publish(b); }).className = 'primary';
  } else {
    button(actions, 'Test feature', () => { const b = current(); if (b) ride(desk, { ...b, start: selected }); }).className = 'primary';
    button(actions, 'Ride full trail', () => { const b = current(); if (b) ride(desk, b); });
  }
  button(actions, 'Save', () => { const b = current(); if (b) status.textContent = updateGallery(b); });
  if (!room) button(actions, 'Gallery', () => desk.show('gallery'));
  const link = room ? null : share(actions, current);
  name.oninput = () => { draft.name = name.value.trim(); if (link) link.hidden = true; status.textContent = ''; };

  for (const [value, label] of Object.entries(PIECE_NAMES)) add.add(new Option(label, value));
  const insert = button(library, 'Insert after', () => {
    draft.pieces.splice(++selected, 0, newPiece(add.value as Piece['kind']));
    inspect();
  });
  button(library, 'New trail', () => {
    if (!confirm('Start a new trail? Unsaved changes will be lost.')) return;
    selected = 0;
    draft = { version: 1, name: 'Fresh Cut', pieces: [newPiece('earth')] };
    name.value = draft.name;
    inspect();
  });
  picker.onchange = () => { selected = picker.selectedIndex; inspect(); };
  function move(by: number) {
    const [piece] = draft.pieces.splice(selected, 1);
    selected += by; draft.pieces.splice(selected, 0, piece!);
    inspect();
  }
  const earlier = button(sequence, 'Earlier', () => move(-1));
  const later = button(sequence, 'Later', () => move(1));
  const remove = button(sequence, 'Remove', () => {
    draft.pieces.splice(selected, 1);
    selected = Math.min(selected, draft.pieces.length - 1);
    inspect();
  });

  let full: Projection, zoom: Projection;
  function redraw() {
    status.textContent = ''; if (link) link.hidden = true;
    full = profile(overview, draft);
    zoom = profile(detail, draft, selected);
    const x = full.starts[selected]!;
    const ctx = overview.getContext('2d')!;
    ctx.strokeStyle = '#ffb74d'; ctx.lineWidth = 5;
    ctx.strokeRect(20 + x * full.sx, 3, zoom.length * full.sx, overview.height - 6);
    summary.textContent = `${Math.round(full.length)} m built · ${Math.round(full.drop)} m descent · ${draft.pieces.length}/${PIECES} pieces`;
    root.querySelector('.tl-feature h3')!.textContent = `${PIECE_NAMES[draft.pieces[selected]!.kind]} · ${Math.round(zoom.length - APPROACH)} m`;
  }
  overview.onclick = event => {
    const rect = overview.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width * overview.width - 20) / full.sx;
    selected = Math.max(0, full.starts.findLastIndex(s => s <= x));
    inspect();
  };
  const dial = (parent: HTMLElement, title: string, value: number, limits: readonly [number, number], suffix: string, set: (v: number) => void, scale = 1) => {
    const label = document.createElement('label');
    const range = document.createElement('input'), out = document.createElement('output');
    range.type = 'range'; range.min = String(limits[0]); range.max = String(limits[1]); range.value = String(value);
    range.setAttribute('aria-label', title);
    out.value = `${value / scale}${suffix}`;
    range.oninput = () => {
      const n = range.valueAsNumber;
      out.value = `${n / scale}${suffix}`;
      set(n); redraw();
    };
    label.append(title, out, range); parent.append(label);
    return range;
  };
  function direction(parent: HTMLElement, target: { side: -1 | 1 }) {
    const row = document.createElement('div'); row.className = 'tl-row';
    for (const side of [-1, 1] as const) {
      const btn = button(row, side === -1 ? 'Left' : 'Right', () => { target.side = side; inspect(); });
      btn.setAttribute('aria-pressed', String(side === target.side));
    }
    parent.append(row);
  }
  function inspect() {
    if (!room) Object.assign(workbench, { draft, selected });
    const piece = draft.pieces[selected]!;
    insert.disabled = draft.pieces.length >= PIECES;
    remove.disabled = draft.pieces.length === 1;
    earlier.disabled = selected === 0; later.disabled = selected === draft.pieces.length - 1;
    picker.replaceChildren(...draft.pieces.map((p, i) => new Option(`${i + 1} · ${PIECE_NAMES[p.kind]}`, String(i))));
    picker.selectedIndex = selected;
    controls.replaceChildren(); objects.replaceChildren();
    detail.onpointerdown = null; detail.onpointermove = null;
    detail.classList.toggle('tl-sculpt', piece.kind === 'earth');
    hint.textContent = 'Grade controls the approach and exit.';
    dial(controls, 'Grade', piece.grade, LIMITS.grade, '%', v => piece.grade = v);
    switch (piece.kind) {
      case 'earth': {
        hint.textContent = 'Drag the gold points up or down. Each point adds 10 m of dirt.';
        const { heights } = piece;
        const sliders = heights.map((n, i) => dial(controls, `${STEP_X * (i + 1)} m lift`, n, LIMITS.height, ' m', v => heights[i] = v, 10));
        button(controls, 'Add point', () => { heights.push(0); inspect(); }, heights.length >= NODES);
        button(controls, 'Trim last', () => { heights.pop(); inspect(); }, heights.length <= 1);
        detail.onpointerdown = e => {
          const rect = detail.getBoundingClientRect();
          const dx = ((e.clientX - rect.left) / rect.width * detail.width - 20) / zoom.sx;
          const index = Math.max(0, Math.min(heights.length - 1, Math.round(dx / STEP_X) - 1));
          const initial = heights[index]!, unit = zoom.sy * rect.height / detail.height;
          detail.setPointerCapture(e.pointerId);
          detail.onpointermove = move => {
            if (!detail.hasPointerCapture(move.pointerId)) return;
            const slider = sliders[index]!;
            slider.value = String(Math.round(initial + (e.clientY - move.clientY) * 10 / unit));
            if (heights[index] !== slider.valueAsNumber) slider.dispatchEvent(new Event('input'));
          };
        };
        break;
      }
      case 'gap': case 'table':
        hint.textContent = piece.kind === 'gap' ? 'An open pit. Carry speed to clear the far edge.' : 'A filled deck. Land on the downslope for a clean jump.';
        dial(controls, 'Ramp', piece.ramp, LIMITS.ramp, ' m', v => piece.ramp = v);
        dial(controls, 'Lip rise', piece.rise, LIMITS.rise, ' m', v => piece.rise = v, 10);
        dial(controls, 'Span', piece.span, LIMITS.span, ' m', v => piece.span = v);
        dial(controls, 'Landing drop', piece.drop, LIMITS.drop, ' m', v => piece.drop = v, 10);
        break;
      case 'berm':
        hint.textContent = 'Gold shows the line from above. A later apex tightens the return.';
        direction(controls, piece);
        dial(controls, 'Length', piece.length, LIMITS.bank, ' m', v => piece.length = v);
        dial(controls, 'Sweep', piece.sweep, LIMITS.sweep, '°', v => piece.sweep = v);
        dial(controls, 'Apex', piece.apex, LIMITS.apex, '%', v => piece.apex = v);
        break;
      case 'bridge':
        dial(controls, 'Deck', piece.length, LIMITS.length, ' m', v => piece.length = v);
        dial(controls, 'Gully', piece.depth, LIMITS.depth, ' m', v => piece.depth = v, 10);
        break;
      case 'skinny': case 'rail':
        hint.textContent = 'Negative offsets move the line left, positive offsets right.';
        dial(controls, 'Length', piece.length, LIMITS.length, ' m', v => piece.length = v);
        dial(controls, 'Offset', piece.offset, LIMITS.offset, ' m', v => piece.offset = v, 10);
        break;
      case 'fork': hint.textContent = 'Hop onto the upper deck or ride the roots below.'; break;
      case 'wallride': hint.textContent = 'Carry at least 10 m/s to stick to the wall.'; break;
      case 'logs': hint.textContent = 'Hop each log or let the bumps scrub speed.'; break;
    }
    const addProp = document.createElement('div'); addProp.className = 'tl-row';
    for (const [kind, label] of Object.entries(PROPS_LABEL)) button(addProp, `+ ${label}`, () => {
      piece.decor.push({ kind: kind as Prop['kind'], at: 25 * (piece.decor.length + 1), side: 1, distance: 4 });
      inspect();
    }, piece.decor.length >= PROPS);
    objects.append(addProp);
    piece.decor.forEach((prop, i) => {
      const row = document.createElement('div'); row.className = 'tl-controls tl-object';
      button(row, `Remove ${PROPS_LABEL[prop.kind]}`, () => { piece.decor.splice(i, 1); inspect(); });
      direction(row, prop);
      dial(row, 'Position', prop.at, LIMITS.at, '%', v => prop.at = v);
      dial(row, 'From centre', prop.distance, LIMITS.distance, ' m', v => prop.distance = v);
      objects.append(row);
    });
    redraw();
  }
  inspect();
  return root;
}

export function galleryPanel(desk: Desk): HTMLElement {
  const root = document.createElement('div');
  root.className = 'tl-editor';
  root.innerHTML = `<h2>Trail gallery</h2><div class="tl-row"><input aria-label="Import trail link" placeholder="Paste a trail link or #trail=…"></div>
    <small role="status"></small><div class="tl-inbox"></div><h3>Saved in this browser</h3><div class="grid tl-saved"></div>
    <h3>Public collection</h3><p>Ride or remix these curated trails. Share a link to submit your own on GitHub. Approved designs appear with a site update.</p>
    <div class="grid tl-reviewed"></div>`;
  const actions = root.querySelector<HTMLElement>('.tl-row')!;
  const input = actions.querySelector('input')!;
  const message = root.querySelector<HTMLElement>('[role=status]')!;
  input.maxLength = LINK_LIMIT + 512;
  button(actions, 'Import link', () => {
    const text = input.value.trim();
    const at = text.indexOf('#');
    if (at < 0 || !receiveTrail(text.slice(at))) incoming = null;
    inbox();
  });
  button(actions, 'Open builder', () => desk.show('editor'));
  function card(parent: HTMLElement, b: Blueprint, saved: boolean) {
    const section = document.createElement('section');
    const title = document.createElement('h3'); title.textContent = b.name;
    const graph = document.createElement('canvas'); graph.width = 720; graph.height = 184;
    const info = profile(graph, b);
    const details = document.createElement('small');
    details.textContent = `${Math.round(info.length)} m built · ${b.pieces.map(p => PIECE_NAMES[p.kind]).join(' / ')}`;
    const row = document.createElement('div'); row.className = 'tl-row';
    button(row, 'Ride', () => { workbench.draft = validateBlueprint(b); workbench.selected = 0; ride(desk, workbench.draft); }).className = 'primary';
    button(row, 'Edit', () => { workbench.draft = validateBlueprint(b); workbench.selected = 0; desk.show('editor'); });
    const status = document.createElement('small'); status.setAttribute('role', 'status');
    button(row, saved ? 'Delete' : 'Save', () => {
      if (saved && !confirm(`Remove ${b.name} from this browser?`)) return;
      const result = updateGallery(b, saved);
      if (saved) message.textContent = result; else status.textContent = result;
      refreshSaved();
    });
    share(row, () => b);
    section.append(title, graph, details, row, status); parent.append(section);
  }
  function inbox() {
    const container = root.querySelector<HTMLElement>('.tl-inbox')!;
    container.replaceChildren();
    message.textContent = incoming === null ? 'Invalid or unsupported trail link. No changes were saved.' : incoming ? 'Shared trail · not saved automatically' : '';
    if (incoming) card(container, incoming, false);
  }
  function refreshSaved() {
    const saved = root.querySelector<HTMLElement>('.tl-saved')!;
    saved.replaceChildren();
    try {
      const designs = savedTrails();
      if (!designs.length) saved.textContent = 'Save a build or a shared trail to keep it here.';
      for (const b of designs) card(saved, b, true);
    } catch { saved.textContent = 'Could not read saved trails. Shared links still work.'; }
  }
  inbox(); refreshSaved();
  const reviewed = root.querySelector<HTMLElement>('.tl-reviewed')!;
  for (const b of REVIEWED) card(reviewed, b, false);
  return root;
}
