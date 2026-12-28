import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { BellRing, Check } from 'lucide-react';
import { Logo } from '../../components/Logo';

const SAMPLE_BLOCKS = [
  { time: '09:00', title: 'Deep work', meta: 'Work', tone: 'work' },
  { time: '13:00', title: 'Review inbox', meta: 'To-do', tone: 'todo' },
  { time: '18:00', title: 'Study maths', meta: 'Study · ends 19:00', tone: 'study', live: true },
];

const POINTS = [
  'Time blocks for study, work and to-dos',
  'A gentle push the moment a block ends — even with the app closed',
  'Works on Android, desktop and iPhone (iOS 16.4+, installed to Home Screen)',
];

function SampleDay() {
  return (
    <div className="day-preview">
      <div className="day-preview__head">
        <span className="day-preview__kicker">Example day</span>
        <span className="day-preview__date">Tuesday, 29 Dec</span>
      </div>
      <ul className="day-preview__list">
        {SAMPLE_BLOCKS.map((block) => (
          <li
            key={block.time}
            className={`day-preview__row tone-${block.tone}${block.live ? ' day-preview__row--live' : ''}`}
          >
            <span className="day-preview__time">{block.time}</span>
            <span className="day-preview__bar" />
            <span className="day-preview__title">
              {block.title}
              <small>{block.meta}</small>
            </span>
          </li>
        ))}
      </ul>
      <div className="day-preview__bell">
        <span className="day-preview__bell-icon">
          <BellRing aria-hidden="true" />
        </span>
        <span>
          <strong>Time&rsquo;s up: Study maths</strong>
          <small>Study block finished.</small>
        </span>
      </div>
    </div>
  );
}

export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="auth-shell">
      <section className="auth-story" aria-label="About Daily Routine">
        <Link to="/login" className="auth-story__brand" aria-label="Daily Routine">
          <Logo size={40} />
          <span>Daily Routine</span>
        </Link>

        <div className="auth-story__mid">
          <h1 className="auth-story__headline">
            Plan your day. We&rsquo;ll tell you <em>when time&rsquo;s up.</em>
          </h1>
          <p className="auth-story__lede">
            Simple time blocks for studying, working and getting things done — with a reminder on your
            phone the moment each block ends.
          </p>
          <div className="auth-story__preview-wrap">
            <div className="auth-story__preview" aria-hidden="true">
              <SampleDay />
            </div>
          </div>
        </div>

        <ul className="auth-story__foot">
          {POINTS.map((point) => (
            <li key={point} className="auth-story__foot-item">
              <Check aria-hidden="true" />
              <span>{point}</span>
            </li>
          ))}
        </ul>
      </section>

      <main className="auth-main">
        <div className="auth-mobile">
          <Link to="/login" className="auth-mobile__brand" aria-label="Daily Routine">
            <Logo size={32} />
            <span>Daily Routine</span>
          </Link>
          <p className="auth-mobile__promise">
            Plan your day. We&rsquo;ll tell you <em>when time&rsquo;s up.</em>
          </p>
        </div>
        <div className="auth-panel">{children}</div>
      </main>
    </div>
  );
}
