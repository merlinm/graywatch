/*
 * The help pages: #/help lists the guides; #/help/<guide> shows one, with its
 * contents down the side; #/help/<guide>/<section> opens it at that section.
 */

import { useEffect } from 'react';
import { GUIDES, helpHref } from './guides';

export function HelpPage({ guide, section }: { guide?: string; section?: string }) {
  const g = guide ? GUIDES.find((x) => x.slug === guide) : undefined;
  /* Open at the section asked for (each time the address names another), or at the top. */
  useEffect(() => {
    const el = section ? document.getElementById(`help-${section}`) : null;
    if (el) el.scrollIntoView({ block: 'start' });
    else scrollTo(0, 0);
  }, [guide, section]);

  if (!g)
    return (
      <div className="page help-page">
        <h1>Help</h1>
        {guide && <p className="error">There is no guide called “{guide}”.</p>}
        <ul className="card help-index">
          {GUIDES.map((x) => (
            <li key={x.slug}>
              <a href={helpHref(x.slug)}>{x.title}</a>
              <p>{x.blurb}</p>
            </li>
          ))}
          <li>
            <a href="/map-format.html" target="_blank" rel="noopener">
              Map format
            </a>
            <p>The map file, for making maps in other programs (or with an AI) and loading them here.</p>
          </li>
        </ul>
      </div>
    );

  return (
    <div className="page help-page help-guide">
      <aside className="card help-contents" aria-label="Contents">
        <a className="help-up" href="#/help">
          All help
        </a>
        <h2>{g.title}</h2>
        <ol>
          {g.sections.map((s) => (
            <li key={s.id}>
              <a href={helpHref(g.slug, s.id)} aria-current={s.id === section ? 'location' : undefined}>
                {s.title}
              </a>
            </li>
          ))}
        </ol>
      </aside>
      <article className="card help-article">
        <h1>{g.title}</h1>
        <p className="help-blurb">{g.blurb}</p>
        {g.sections.map((s) => (
          <section key={s.id} className={s.id === section ? 'help-here' : undefined}>
            <h2 id={`help-${s.id}`}>
              <a href={helpHref(g.slug, s.id)}>{s.title}</a>
            </h2>
            {s.body}
          </section>
        ))}
      </article>
    </div>
  );
}
