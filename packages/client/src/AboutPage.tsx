/* About Graywatch: who made it, who helped, and the rules' licence. Open to all, signed in or not. */

const THANKS: { name: string; where?: string }[] = [{ name: 'Chris McKeown' }, { name: 'u/preplexo', where: 'on Reddit' }];

/** `signedOut`: shown from the sign-in page, with a way back to it. */
export function AboutPage({ signedOut = false }: { signedOut?: boolean }) {
  return (
    <div className="page about-page">
      <article className="card about-card">
        {signedOut && (
          <a className="about-back" href="#/">
            ← Sign in
          </a>
        )}
        <h1>About Graywatch</h1>
        <p className="about-blurb">
          A virtual tabletop for fifth-edition play, built on the SRD 5.1: the rules run on the server, so the table can get on with the story.
        </p>
        <section>
          <h2>Who made it</h2>
          <div className="about-maker">
            <span className="about-mono" aria-hidden="true">
              MM
            </span>
            <div>
              <h3>Merlin Moncure</h3>
              <p className="muted">Designer and developer · New Mexico</p>
              <p>
                Merlin is a programmer with a long history in the PostgreSQL community: years of answers on its mailing lists, and writing on its features, from
                advisory locks to arrays of composite types. Graywatch grew from that: a game table whose every move is an event in Postgres, with the rules
                worked out on the server.
              </p>
              <p>
                Merlin has been an avid tabletop gamer since he was a young child, falling asleep reading the BECMI modules back to back, over and over again.
              </p>
            </div>
          </div>
        </section>
        <section>
          <h2>Thanks</h2>
          <p>People who helped shape Graywatch:</p>
          <ul className="about-thanks">
            {THANKS.map((t) => (
              <li key={t.name}>
                <b>{t.name}</b>
                {t.where && <span className="muted small"> {t.where}</span>}
              </li>
            ))}
          </ul>
        </section>
        <section>
          <h2>The rules</h2>
          <p className="small">
            This work includes material taken from the System Reference Document 5.1 (“SRD 5.1”), available under the{' '}
            <a href="https://creativecommons.org/licenses/by/4.0/legalcode" target="_blank" rel="noopener">
              Creative Commons Attribution 4.0 International License
            </a>
            . Graywatch is not affiliated with the publisher of the SRD.
          </p>
          <p className="small">
            <a href="/privacy.html">Privacy</a> · <a href="/terms.html">Terms</a>
          </p>
        </section>
      </article>
    </div>
  );
}
