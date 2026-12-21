import type { Activity, Desk } from './activity.ts';
import { seasons, weeklyTour } from './career.ts';
import { trophyCase } from './journey-club.ts';
import { loadJourney, paths, rivalry, title, type Journey } from './journey-data.ts';
import { localName } from './locals.ts';
import { raceClock } from './mountain.ts';
import { trailById } from './park.ts';
import { CREW } from './rivals.ts';
import { loadCareer } from './sponsors.ts';
import './journey.css';

export { journeyName, journeyWelcome, rememberJourney } from './journey-data.ts';

const months = { winter: 'Dec – Feb', spring: 'Mar – May', summer: 'Jun – Aug', autumn: 'Sep – Nov' };
const order = ['winter', 'spring', 'summer', 'autumn'] as const;

/** The featured ride rotates on UTC dates; the race office stays open year-round. */
export function seasonCalendar(now: number) {
  const index = Math.floor(((new Date(now).getUTCMonth() + 1) % 12) / 3);
  return order.map((_, i) => {
    const id = order[(index + i) % order.length]!;
    if (id === 'summer') {
      const activity: Activity = { kind: 'hardcore', trail: 'a-line-rush', condition: 'bluebird' };
      return { id, name: 'High summer', task: 'Hardcore · One life, solo.', record: `solo:${activity.trail}`, activity };
    }
    const { name, surface, trail, condition } = seasons[id];
    const activity: Activity = { kind: 'season', season: id, trail, condition };
    return { id, name, task: surface, record: id, activity };
  });
}

function calendar(desk: Desk): HTMLElement {
  const data = loadCareer();
  const now = Date.now();
  const tour = weeklyTour(now);
  const times = data.tour?.week === tour.week ? data.tour.times : [];
  const section = document.createElement('section');
  section.innerHTML = `<h3>Season calendar</h3><p>Featured by season · Ride any date. Best times carry over.</p>
    <div class="grid"></div><button>Weekly championship · ${times.length}/${tour.stages.length} stages</button>`;
  const grid = section.querySelector('.grid')!;
  section.querySelector('button')!.onclick = () => desk.show('career');
  for (const [i, event] of seasonCalendar(now).entries()) {
    const card = document.createElement('section');
    const best = data.best[event.record];
    card.innerHTML = `<small>${!i ? 'Now · ' : ''}${event.id} / ${months[event.id]}</small><strong>${event.name}</strong>
      <p>${trailById(event.activity.trail)!.name} · ${event.task}</p><button ${!i ? 'class="primary"' : ''}>${best ? `Beat ${raceClock(best)}` : `Ride ${event.name}`}</button>`;
    card.querySelector('button')!.onclick = () => desk.ride(event.activity);
    grid.append(card);
  }
  return section;
}

// The local's reply depends on the actual result, not a scripted race order.
const replies: Record<typeof CREW[number]['name'], { won: string; lost: string }> = {
  Racer: { won: '“You can have the podium. I want the next gate.”', lost: '“Stay off the brakes on the exit. See you at the gate.”' },
  Local: { won: '“Been studying my shortcuts?”', lost: '“Look for the green jersey at the fork.”' },
  Sender: { won: '“Fast on the ground. Now take the high line.”', lost: '“Pop off the lip. See how much trail you can skip.”' },
  Technician: { won: '“Clean work. Let’s try it in the wet.”', lost: '“Light hands over roots. Save the brakes for firm dirt.”' },
  Stylist: { won: '“You got the clock. How about a whip next time?”', lost: '“One move at a time. Straighten up before touchdown.”' },
};

function locals(desk: Desk, data: Journey): HTMLElement {
  const section = document.createElement('section');
  section.innerHTML = `<h3>The regulars</h3><p>Five computer riders, one start gate. ${data.races.length ? 'Recent races · newest first. Rematches bring the whole field.' : 'Race the full field to start a rivalry.'}</p><div class="grid"></div>`;
  const grid = section.querySelector('.grid')!;
  for (const c of CREW) {
    const { latest, comeback, wins, losses } = rivalry(data, c.name);
    const name = localName(c.name);
    const card = document.createElement('section');
    card.style.borderTopColor = `hsl(${c.hue} 75% 48%)`;
    const reply = latest ? replies[c.name][latest.won ? 'won' : 'lost'] : c.bio;
    card.innerHTML = `<small>${c.name}${latest ? ` · ${wins} W / ${losses} L` : ''}</small><strong>${name}</strong><p>${reply}</p>`;
    if (latest) {
      const memory = document.createElement('p');
      const trail = trailById(latest.trail)!;
      const result = comeback ? 'You took the rematch' : latest.won ? 'You won' : `${name} won`;
      memory.textContent = `${result} on ${trail.name} · Your time ${raceClock(latest.time)}`;
      const form = document.createElement('div');
      form.className = 'results';
      for (const race of data.races) {
        const stamp = document.createElement('span');
        const lost = race.ahead.includes(c.name);
        stamp.textContent = lost ? 'L' : 'W';
        stamp.title = `${trailById(race.trail)!.name} · ${lost ? 'Loss' : 'Win'} · ${raceClock(race.time)}`;
        stamp.setAttribute('aria-label', stamp.title);
        if (lost) stamp.className = 'loss';
        form.append(stamp);
      }
      card.append(form, memory);
    }
    const label = latest ? `Rematch ${name}` : `Race ${name}`;
    if (latest?.season) {
      const season = latest.season;
      const { trail, condition } = seasons[season];
      const button = document.createElement('button');
      button.textContent = label;
      button.onclick = () => desk.ride({ kind: 'season', season, trail, condition });
      card.append(button);
    } else {
      const link = document.createElement('a');
      link.href = `?trail=${encodeURIComponent(latest?.trail ?? 'meadow-run')}`;
      link.textContent = label;
      card.append(link);
    }
    grid.append(card);
  }
  const records = document.createElement('button');
  records.textContent = 'All-time records & sponsors';
  records.onclick = () => desk.show('clubhouse');
  section.append(records);
  return section;
}

export function journeyPanel(desk: Desk): HTMLElement {
  const data = loadJourney();
  const root = trophyCase(desk, data);
  const news = document.createElement('section');
  news.innerHTML = '<h3>Village news</h3>';
  if (data.awards.length) {
    const list = document.createElement('ol');
    for (const award of data.awards) {
      const item = document.createElement('li');
      const date = document.createElement('time');
      date.dateTime = new Date(award.at).toISOString().slice(0, 10);
      date.textContent = date.dateTime;
      item.append(date, `${paths[award.branch].title} · ${title(award)} earned on ${award.trail}`);
      list.append(item);
    }
    news.append(list);
  } else {
    const prompt = document.createElement('p');
    prompt.textContent = 'Your first milestone makes the front page. Start at the gate and finish with the standard physics.';
    news.append(prompt);
  }
  root.append(news, locals(desk, data), calendar(desk));
  return root;
}
