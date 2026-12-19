import { DAY_MS } from '@viz/core';
import type { Desk } from './activity.ts';
import { discover, survey, trailState, validSnapshot, type LivingTrail, type Repository } from './living-data.ts';
import type { Run } from './run.ts';

const KEY = 'trailhead.living.v1';
const CAPACITY = 12;
type Entry = { trail: LivingTrail; best: number | null };

function saved(): Entry[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw || raw.length > 32_768) return [];
    const rows: unknown = JSON.parse(raw);
    if (!Array.isArray(rows) || rows.length > CAPACITY) return [];
    return rows.filter((row): row is Entry => row && validSnapshot(row.trail) && !row.trail.race &&
      (row.best === null || Number.isFinite(row.best) && row.best > 0));
  } catch { return []; } // Unavailable storage must not prevent an online survey.
}

function save(entries: Entry[]) {
  try { localStorage.setItem(KEY, JSON.stringify(entries)); return true; }
  catch { return false; }
}

function sameRace(a: LivingTrail, b: LivingTrail) {
  return a.id === b.id && a.release?.id === b.release?.id && a.merges === b.merges && a.commits === b.commits
    && trailState(a) === trailState(b);
}

export function livingFinish(r: Run): string {
  const t = r.activity!.living!;
  const title = `${t.owner}/${t.repo}${t.race ? ` · ${t.release!.tag} Cup` : ''}`;
  if (r.dead || !r.over) return `${title} · Did not finish. Try another line.`;
  const time = r.bike.time;
  const result = `${title} · ${time.toFixed(2)} s`;
  if (!t.race) return `${result}\n${trailState(t)} · ${t.commits} commits · ${t.merges} merged PRs`;
  const place = r.rivals.length ? `Place ${r.rank} of ${r.rivals.length + 1}` : 'Solo time trial';
  const entries = saved(), entry = entries.find(e => sameRace(e.trail, t));
  let message = 'Result not saved';
  if (entry) {
    if (entry.best !== null && entry.best <= time) message = `Best ${entry.best.toFixed(2)} s`;
    else {
      entry.best = time;
      if (save(entries)) message = 'Personal best';
    }
  }
  return `${result}\n${place} · ${message}`;
}

function changes(old: LivingTrail, next: LivingTrail) {
  const notes: string[] = [];
  if (trailState(old) !== trailState(next)) notes.push(trailState(next));
  for (const key of ['commits', 'merges'] as const) {
    const delta = next[key] - old[key];
    if (delta) notes.push(`${delta > 0 ? '+' : ''}${delta} ${key}`);
  }
  if (next.release?.id !== old.release?.id) notes.push(next.release ? `${next.release.tag} Cup opened` : 'Cup closed');
  for (const rider of next.contributors) if (!old.contributors.includes(rider)) notes.push(`@${rider} joined the ride`);
  return notes.length ? notes.join(' · ') : 'Survey current. No trail changes.';
}

export function livingPanel(desk: Desk): HTMLElement {
  let entries = saved();
  const root = document.createElement('section');
  root.style.overflowWrap = 'anywhere';
  root.innerHTML = `<div class="welcome"><small>Public GitHub · Trail crew</small><h2>Living mountain</h2></div>
    <p>Every commit extends the ridge. Ride the last six merged PRs as tables, then race the latest release. After 60 quiet days roots reclaim the line. Survey after a new push to clear it.</p>
    <form class="grid"><label>GitHub username<input name="owner" maxlength="39" autocapitalize="none" spellcheck="false" autocomplete="off" required></label>
      <button style="align-self:end" class="primary">Find trails</button></form>
    <small>Public repositories only. No sign-in. Surveys and Cup times stay in this browser; ride recordings include the public trail and rider names.</small>`;
  const form = root.querySelector('form')!, input = root.querySelector('input')!;
  input.value = entries[0]?.trail.owner ?? '';
  const picker = document.createElement('div'), status = document.createElement('p'), board = document.createElement('div');
  status.setAttribute('role', 'status');
  root.append(picker, status, board);

  function button(label: string, action: () => void, primary = false) {
    const b = document.createElement('button');
    b.type = 'button';
    if (primary) b.className = 'primary';
    b.textContent = label;
    b.onclick = action;
    b.style.margin = '6px 6px 0 0';
    return b;
  }
  let busy = false;
  async function load(message: string, operation: (signal: AbortSignal) => Promise<void>) {
    if (busy) return;
    busy = true;
    status.textContent = message;
    root.setAttribute('aria-busy', 'true');
    for (const c of root.querySelectorAll('button,input,select')) c.setAttribute('disabled', '');
    try { await operation(AbortSignal.timeout(20_000)); }
    catch (e) {
      status.textContent = e instanceof Error && e.name === 'Error' ? e.message
        : 'Could not reach GitHub or read its response. Check your connection and retry. Saved surveys are unchanged.';
    } finally {
      busy = false;
      root.removeAttribute('aria-busy');
      for (const c of root.querySelectorAll('button,input,select')) c.removeAttribute('disabled');
    }
  }

  function update(repo: Repository) {
    void load(`Surveying ${repo.owner}/${repo.repo}…`, async signal => {
      const previous = entries.find(e => e.trail.id === repo.id);
      const trail = await survey(repo, previous?.trail, signal);
      if (!root.isConnected) return;
      const best = previous && sameRace(previous.trail, trail) ? previous.best : null;
      entries = [{ trail, best }, ...entries.filter(e => e.trail.id !== trail.id)].slice(0, CAPACITY);
      status.textContent = (previous ? changes(previous.trail, trail) : `New trail · ${trailState(trail)}`)
        + (save(entries) ? '' : ' Storage unavailable. Ride now before leaving this page.');
      drawBoard();
    });
  }

  function list(owner: string, page: number) {
    picker.replaceChildren();
    void load(`Finding public trails for ${owner}…`, async signal => {
      const { repos, more } = await discover(owner, page, signal);
      if (!repos.length) {
        status.textContent = `No public repositories found for ${owner}.`;
        return;
      }
      const label = document.createElement('label'), select = document.createElement('select');
      label.textContent = `${owner} · public trails · page ${page}`;
      label.style.marginTop = '14px';
      for (const repo of repos) {
        const age = Date.now() - repo.created;
        select.add(new Option(repo.repo + (age < 7 * DAY_MS ? ' · Under construction' : '')));
      }
      label.append(select);
      picker.append(label, button('Survey trail', () => update(repos[select.selectedIndex]!), true));
      if (page > 1) picker.append(button('Previous', () => list(owner, page - 1)));
      if (more) picker.append(button('Next', () => list(owner, page + 1)));
      status.textContent = 'Select a repository to read its default branch, contributors, merged PRs and releases.';
    });
  }
  form.onsubmit = e => {
    e.preventDefault();
    list(input.value.trim().replace(/^@/, ''), 1);
  };
  input.oninput = () => { picker.replaceChildren(); status.textContent = ''; };

  function drawBoard() {
    board.replaceChildren();
    if (!entries.length) return;
    const title = document.createElement('h3'), cards = document.createElement('div');
    title.textContent = `Recent surveys · ${entries.length}/${CAPACITY}`;
    cards.className = 'grid';
    board.append(title, cards);
    for (const { trail: t, best } of entries) {
      const card = document.createElement('article');
      card.style.cssText = 'padding:14px;border:2px solid var(--ink);border-radius:8px;background:#fffef7';
      const badge = document.createElement('small'), name = document.createElement('h3'), stats = document.createElement('p');
      badge.textContent = `${trailState(t)} · ${new Date(t.surveyed).toLocaleString()}`;
      badge.style.color = trailState(t) === 'Overgrown' ? '#934418' : '#146249';
      name.textContent = `${t.owner}/${t.repo}`;
      name.style.marginTop = '.5em';
      stats.textContent = `${t.commits} commits · ${t.merges} merged PRs · ${Math.min(t.merges, 6)} tables`;
      const lineup = document.createElement('small');
      lineup.textContent = t.contributors.length ? `Riders · @${t.contributors.join(' · @')}` : 'No public contributor riders yet.';
      const ride = (race: boolean) => desk.ride({ kind: 'living', trail: 'living', living: { ...t, race } });
      card.append(badge, name, stats, lineup, button('Ride trail', () => ride(false), true));
      if (t.release) {
        const sprint = document.createElement('small');
        sprint.textContent = `${t.release.tag} Cup${best !== null ? ` · Best ${best.toFixed(2)} s` : ''}`;
        card.append(button('Race release', () => ride(true)), sprint);
      }
      card.append(button('Refresh', () => update(t)), button('Forget', () => {
        entries = entries.filter(e => e.trail.id !== t.id);
        status.textContent = save(entries) ? 'Survey removed.' : 'Storage unavailable. Could not remove the saved copy.';
        drawBoard();
      }));
      cards.append(card);
    }
  }
  drawBoard();
  return root;
}
