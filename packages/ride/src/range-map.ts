import { BOTTOM, EDGE, SUMMIT, TOP, bridges, clamp, jumps, lineAt, lines, marked, type Pose, type RangeRide } from './range-world.ts';

const key = 'trailhead.open.map.1';
const step = 4, columns = 1 + Math.ceil(EDGE * 2 / step), rows = 1 + Math.ceil((BOTTOM - TOP) / step);
const pinLimit = 5;

/** A sparse, bounded grid, not a frame-by-frame recording. It records off-piste lines too. */
export class FieldNotes {
  readonly cells = new Set<number>();
  readonly secrets = new Set<number>();
  readonly pins: Pose[] = [];
  dirty = false;
  constructor(raw: string | null) {
    if (!raw) return;
    let data;
    try { data = JSON.parse(raw); } catch { return; }
    if (!Array.isArray(data?.cells) || !Array.isArray(data.pins) || !Array.isArray(data.secrets)) return;
    for (const id of data.cells) if (Number.isInteger(id) && id >= 0 && id < columns * rows) this.cells.add(id);
    for (const id of data.secrets) if (Number.isInteger(id) && id >= marked && id < lines.length) this.secrets.add(id);
    for (const p of data.pins.slice(0, pinLimit)) {
      if (p && [p.x, p.y, p.z, p.yaw, p.speed].every(Number.isFinite) && Math.abs(p.x) < EDGE && p.z > TOP && p.z < BOTTOM
        && p.y >= -10 && p.y < 120 && p.speed >= 0 && p.speed <= 19) this.pins.push(p);
    }
  }
  save(storage?: Pick<Storage, 'setItem'>) {
    if (!this.dirty) return;
    try {
      (storage ?? localStorage).setItem(key, JSON.stringify({ cells: [...this.cells], pins: this.pins, secrets: [...this.secrets] }));
      this.dirty = false;
    } catch (e) {
      // Keep unsaved notes available for the next periodic save or exit.
      if (!(e instanceof DOMException)) throw e;
    }
  }
  visit(x: number, z: number) {
    const id = Math.round((z - TOP) / step) * columns + Math.round((x + EDGE) / step);
    if (!this.cells.has(id)) {
      this.cells.add(id);
      this.dirty = true;
    }
    const lane = lineAt(x, z);
    if (lane >= marked && Math.abs(x) > 57 && !this.secrets.has(lane)) {
      this.secrets.add(lane);
      this.dirty = true;
      return lines[lane]!.name;
    }
  }
  pin({ x, y, z, yaw, speed }: Pose) {
    this.pins.unshift({ x, y, z, yaw, speed });
    if (this.pins.length > pinLimit) this.pins.pop();
    this.dirty = true;
  }
}

export function rangeMap(canvas: HTMLCanvasElement, ride: RangeRide) {
  let raw = null;
  try { raw = localStorage.getItem(key); } catch (e) {
    if (!(e instanceof DOMException)) throw e;
  }
  const notes = new FieldNotes(raw);
  const brush = canvas.getContext('2d')!;
  const plan = document.createElement('canvas');
  plan.width = (EDGE * 2 + 24) * 2; plan.height = (BOTTOM - TOP + 28) * 2;
  const ctx = plan.getContext('2d')!;
  // Summit at the top; the heading marker rotates with the rider, not the paper.
  const X = (x: number) => EDGE + 12 + x, Z = (z: number) => z - TOP + 14;
  // Shops face the street; stagger the closely spaced park labels below their gates.
  const destinations = ride.park.actions.slice().sort((a, b) => a.x - b.x).map(({ x, z, label }) => ({
    x, z, name: label.split(/[·/—:]/)[0]!.trim(),
  }));
  function paint() {
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    ctx.fillStyle = '#19373a'; ctx.fillRect(0, 0, plan.width / 2, plan.height / 2);
    for (let z = TOP; z < 0; z += 5) for (let x = -EDGE; x < EDGE; x += 5) {
      const h = ride.hill.ground(x, z);
      ctx.fillStyle = ['#254540', '#2c5046', '#345a4e', '#426556'][Math.floor(h * .16) % 4]!;
      ctx.fillRect(X(x), Z(z), 5, 5);
    }
    ctx.fillStyle = '#335153'; ctx.fillRect(X(-EDGE), Z(0), EDGE * 2, BOTTOM);
    ctx.fillStyle = '#5a8085';
    for (const b of bridges) ctx.fillRect(X(-76), Z(b.z - 3), 152, 6);
    ctx.lineJoin = 'round';
    for (let i = 0; i < lines.length; i++) {
      if (i >= marked && !notes.secrets.has(i)) continue;
      const line = lines[i]!;
      ctx.strokeStyle = line.color; ctx.lineWidth = 2.6;
      ctx.beginPath();
      for (let z = line.from; z <= line.to; z += 2) ctx.lineTo(X(line.x(z)), Z(z));
      ctx.stroke();
    }
    ctx.fillStyle = '#ffd571';
    for (const j of jumps) {
      if (j.line >= marked && !notes.secrets.has(j.line)) continue;
      ctx.fillRect(X(lines[j.line]!.x(j.z)) - 4, Z(j.z) - 1.5, 8, 3);
    }
    ctx.fillStyle = '#fff6d6';
    for (const id of notes.cells) ctx.fillRect(X(id % columns * step - EDGE) - 1.1, Z(Math.floor(id / columns) * step + TOP) - 1.1, 2.2, 2.2);
    ctx.font = 'bold 8px system-ui'; ctx.textAlign = 'center';
    for (const [name, x, z] of [['SUMMIT', 0, SUMMIT - 6], ['RAVINE', -68, -235], ['SLABS', -61, -285], ['GLADE', 61, -145], ['LIFT', 0, 3]] as const) {
      ctx.fillText(name, X(x), Z(z));
    }
    let gate = 0;
    for (const { x, z, name } of destinations) {
      ctx.fillStyle = '#f8b252';
      ctx.fillRect(X(x) - 2, Z(z) - 2, 4, 4);
      const street = z < 44;
      const offset = street ? 0 : 9 + (gate++ % 3) * 12;
      if (!street) ctx.fillRect(X(x), Z(z), 1, offset);
      ctx.textAlign = street ? x < 0 ? 'right' : 'left' : 'center';
      ctx.fillStyle = '#fff6d6';
      ctx.fillText(name, X(street ? x + Math.sign(x) * 6 : x), Z(z + offset + (street ? 3 : 8)), 46);
    }
    ctx.textAlign = 'center';
    notes.pins.forEach((p, i) => {
      ctx.fillStyle = '#d74638'; ctx.beginPath(); ctx.arc(X(p.x), Z(p.z), 6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.fillText(String(i + 1), X(p.x), Z(p.z) + 3);
    });
  }
  let lastPaint = -1, lastSave = 0, lastLarge: boolean | undefined;
  paint();
  return {
    notes,
    draw(large: boolean, seconds: number) {
      if (lastLarge === large && seconds - lastPaint < .08) return;
      lastPaint = seconds;
      if (lastLarge !== large) {
        canvas.width = large ? plan.width : 280;
        canvas.height = large ? plan.height : 280;
        lastLarge = large;
      }
      if (notes.dirty && (large || seconds - lastSave >= 1)) {
        paint(); notes.save(); lastSave = seconds;
      }
      const cx = large ? 0 : 70 - X(ride.x), cz = large ? 0 : 70 - Z(ride.z);
      brush.setTransform(2, 0, 0, 2, 0, 0);
      brush.fillStyle = '#19373a'; brush.fillRect(0, 0, canvas.width, canvas.height);
      brush.drawImage(plan, cx, cz, plan.width / 2, plan.height / 2);
      brush.translate(X(ride.x) + cx, Z(ride.z) + cz); brush.rotate(-ride.yaw);
      brush.fillStyle = '#fff'; brush.strokeStyle = '#1d252f'; brush.lineWidth = 1.5;
      brush.beginPath(); brush.moveTo(0, 8); brush.lineTo(-5, -5); brush.lineTo(0, -3); brush.lineTo(5, -5); brush.closePath();
      brush.fill(); brush.stroke();
    },
  };
}
