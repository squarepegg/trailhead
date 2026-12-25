import './board-report.css';

/** Keep the Village and its paused range behind the real report, not a reconstruction of the board. */
export function openBoardReport(url: URL, board: AbortSignal, ride: () => void): void {
  const events = new AbortController(), { signal } = events;
  const dialog = document.createElement('dialog');
  dialog.className = 'desk village-report';
  dialog.setAttribute('aria-label', 'Repository report');
  const header = document.createElement('header');
  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = 'Back to the Village board';
  close.autofocus = true;
  header.append(close);
  const frame = document.createElement('iframe');
  frame.title = 'Repository report';
  frame.src = url.href;
  frame.referrerPolicy = 'origin';
  dialog.append(header, frame);
  function dismiss() {
    events.abort();
    dialog.close();
    dialog.remove();
  }
  close.addEventListener('click', dismiss, { signal });
  dialog.addEventListener('keydown', event => event.stopPropagation(), { signal });
  dialog.addEventListener('cancel', event => { event.preventDefault(); dismiss(); }, { signal });
  board.addEventListener('abort', dismiss, { signal });
  window.addEventListener('message', event => {
    if (event.origin !== url.origin || event.source !== frame.contentWindow) return;
    if (event.data?.type === 'trailhead:village-back') dismiss();
    else if (event.data?.type === 'trailhead:village-ride') {
      dismiss();
      ride();
    }
  }, { signal });
  document.body.append(dialog);
  dialog.showModal();
}
