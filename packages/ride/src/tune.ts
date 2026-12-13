/**
 * `?tune`: one slider per tunable, editing the live objects (TUNING, FEEL, ...) under a heading each, plus a button per action
 * (keys pressed inside the panel stay in it, so an action such as "rebuild course" needs a button).
 * A section holding any negative value (an offset, such as SECTION_GRADE) gets sliders that run as far below 0 as above it.
 * `onChange` hears every slider move (the section's object, the key, the new value): the recorder logs it so a replay moves it too.
 */
export function mountTune(sections: Record<string, object>, actions: Record<string, () => void> = {}, onChange?: (section: object, key: string, value: number) => void): void {
  const box = document.createElement('div');
  box.id = 'tune';
  for (const [name, section] of Object.entries(sections)) {
    // Each section is a flat, live object of numbers.
    const knobs = section as Record<string, number>;
    const signed = Object.values(knobs).some((x) => x < 0);
    const heading = document.createElement('b');
    heading.textContent = name;
    box.append(heading);
    for (const key of Object.keys(knobs)) {
      const v = knobs[key]!;
      const label = document.createElement('label');
      const range = document.createElement('input');
      const num = document.createElement('span');
      const max = Math.max(Math.abs(v) * 3, 1);
      range.type = 'range';
      range.min = String(signed ? -max : 0);
      range.max = String(max);
      range.step = String(Math.max(Math.abs(v), 1) / 200);
      range.value = String(v);
      num.textContent = String(v);
      range.oninput = () => {
        knobs[key] = Number(range.value);
        num.textContent = range.value;
        onChange?.(section, key, knobs[key]);
      };
      label.append(key, range, num);
      box.append(label);
    }
    box.append(document.createElement('hr'));
  }
  for (const [name, run] of Object.entries(actions)) {
    const button = document.createElement('button');
    button.textContent = name;
    button.onclick = () => {
      button.blur(); // hand the keys back to the game
      run();
    };
    box.append(button);
  }
  // Keep key presses from moving sliders while playing.
  box.addEventListener('keydown', (e) => e.stopPropagation());
  document.body.append(box);
}
