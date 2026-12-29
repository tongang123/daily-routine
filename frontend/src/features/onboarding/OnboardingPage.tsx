import { Link } from 'react-router-dom';
import { ArrowRight, CalendarPlus } from 'lucide-react';
import { useAuth } from '../../auth/useAuth';
import { Logo } from '../../components/Logo';
import { NotificationPanel } from '../push/NotificationPanel';

function firstNameOf(name: string | undefined): string {
  const trimmed = (name ?? '').trim();
  return trimmed === '' ? 'there' : trimmed.split(/\s+/)[0];
}

/**
 * Standalone welcome flow shown right after sign-up: turn on reminders, add a
 * first block, then head to Today. Every step can be skipped and revisited later.
 */
export function OnboardingPage() {
  const { user } = useAuth();
  const firstName = firstNameOf(user?.name);

  return (
    <div className="onboarding-shell">
      <header className="onboarding-top">
        <Link to="/today" className="onboarding-top__brand" aria-label="Daily Routine">
          <Logo size={34} />
          <span>Daily Routine</span>
        </Link>
        <Link to="/today" className="onboarding-skip">
          Skip for now
        </Link>
      </header>

      <main className="onboarding-main">
        <div className="onboarding-hero">
          <span className="eyebrow">Welcome, {firstName}</span>
          <h1 className="onboarding-hero__title">Two small steps, then your day plans itself.</h1>
          <p className="onboarding-hero__lede">
            Turn on reminders so you know the moment a block ends, and add your first time block. You
            can change either one later.
          </p>
        </div>

        <ol className="onboarding-steps">
          <li className="card onboarding-step">
            <div className="onboarding-step__label">
              <span className="onboarding-step__num" aria-hidden="true">
                1
              </span>
              <h2 className="onboarding-step__title">Turn on reminders</h2>
            </div>
            <NotificationPanel />
          </li>

          <li className="card onboarding-step">
            <div className="onboarding-step__label">
              <span className="onboarding-step__num" aria-hidden="true">
                2
              </span>
              <h2 className="onboarding-step__title">Add your first block</h2>
            </div>
            <p className="onboarding-step__text">
              A study session, a work sprint or a five-minute to-do — give it a start and end time,
              then pick the days it repeats.
            </p>
            <div className="onboarding-step__actions">
              <Link to="/routines/new" className="btn btn--primary">
                <CalendarPlus aria-hidden="true" />
                Create your first routine
              </Link>
            </div>
          </li>
        </ol>

        <div className="onboarding-foot">
          <Link to="/today" className="btn btn--secondary btn--lg">
            Go to Today
            <ArrowRight aria-hidden="true" />
          </Link>
          <p className="field__hint">You can turn reminders on any time from Settings.</p>
        </div>
      </main>
    </div>
  );
}
