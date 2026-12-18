/*
 * Which build of the client the server is serving. The live feed says so
 * each time it connects (after a deploy it reconnects to the new server);
 * the first it says is the build this page was loaded from. Another, later:
 * this page runs old code. A tab out of sight reloads at once; one in sight
 * offers to, and reloads itself once it is next out of sight.
 */

let ours: string | null = null;
let stale = false;

const reload = () => location.reload();

function offer() {
  if (document.querySelector('.new-version')) return;
  const bar = document.createElement('div');
  bar.className = 'new-version';
  bar.setAttribute('role', 'status');
  bar.textContent = 'A new version of Graywatch is ready. ';
  const go = document.createElement('button');
  go.type = 'button';
  go.textContent = 'Reload';
  go.onclick = reload;
  bar.append(go);
  document.body.append(bar);
}

/** The build the server named; null: it serves no client (development). */
export function noteBuild(build: string | null | undefined): void {
  if (!build || stale) return;
  if (ours === null) {
    ours = build;
    return;
  }
  if (build === ours) return;
  stale = true;
  if (document.hidden) return reload();
  offer();
  document.addEventListener('visibilitychange', () => document.hidden && reload());
}
