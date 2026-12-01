import { GitBranch } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { discoveryApi } from '../../../api/discoveryApi.js';
import { DIFFICULTIES, OPEN_SOURCE_LINES, SECTION_NOTES } from '../content.js';
import SectionHead from './SectionHead.jsx';

/** Open-source tickets by difficulty, with how many are ready. Role and language are picked in the start form. */
export default function OpenSourceSection({ onStart }) {
  const [ready, setReady] = useState(null);

  // The count is a nice-to-have; the cards work without it.
  useEffect(() => {
    discoveryApi
      .ready()
      .then((data) => setReady(data.ready))
      .catch(() => {});
  }, []);

  return (
    <section id="open-source" className="section">
      <div className="container">
        <SectionHead title="Solve real open source." note={SECTION_NOTES.openSource} />
        <ul className="rgrid rgrid--three" data-reveal>
          {DIFFICULTIES.map(({ id, label }, index) => (
            <li key={id} style={{ '--i': index }}>
              <button type="button" className="rcard" onClick={() => onStart(id)}>
                <span className="rcard__body">
                  <span className="rcard__head">
                    <GitBranch aria-hidden="true" />
                    <span className="rcard__title">{label}</span>
                  </span>
                  <span className="rcard__line">{OPEN_SOURCE_LINES[id]}</span>
                  {ready && <span className="chip chip--green">{countAt(ready, id)} ready</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
        <Link to="/open-source" className="text-button rgrid__more">
          See all projects, or search GitHub for more
        </Link>
      </div>
    </section>
  );
}

const countAt = (ready, level) =>
  Object.values(ready)
    .flatMap((languages) => Object.values(languages))
    .reduce((total, levels) => total + (levels[level] ?? 0), 0);
