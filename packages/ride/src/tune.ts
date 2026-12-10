/** `?tune`: one slider per tunable, editing the live TUNING and FEEL objects. */
export function mountTune(...sections: object[]): void {
  const box = document.createElement('div');
  box.id = 'tune';
  for (const section of sections) {
    // Each section is a flat, live object of numbers (TUNING, FEEL).
    const knobs = section as Record<string, number>;
    for (const key of Object.keys(knobs)) {
      const v = knobs[key]!;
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
        knobs[key] = Number(range.value);
        num.textContent = range.value;
      };
      label.append(key, range, num);
      box.append(label);
    }
    box.append(document.createElement('hr'));
  }
  // Keep key presses from moving sliders while playing.
  box.addEventListener('keydown', (e) => e.stopPropagation());
  document.body.append(box);
}
