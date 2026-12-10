import type { Tuning } from './bike.ts';

/** `?tune`: one slider per tunable, editing the live TUNING object. */
export function mountTune(tuning: Tuning): void {
  const box = document.createElement('div');
  box.id = 'tune';
  for (const key of Object.keys(tuning) as (keyof Tuning)[]) {
    const v = tuning[key];
    const label = document.createElement('label');
    const range = document.createElement('input');
    const num = document.createElement('span');
    range.type = 'range';
    range.min = '0';
    range.max = String(Math.max(v * 3, 1));
    range.step = String(Math.max(v, 1) / 200);
    range.value = String(v);
    num.textContent = String(v);
    range.oninput = () => {
      tuning[key] = Number(range.value);
      num.textContent = range.value;
    };
    label.append(String(key), range, num);
    box.append(label);
  }
  // Keep key presses from moving sliders while playing.
  box.addEventListener('keydown', (e) => e.stopPropagation());
  document.body.append(box);
}
