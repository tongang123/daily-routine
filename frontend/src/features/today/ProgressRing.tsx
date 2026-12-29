const RADIUS = 44;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

interface ProgressRingProps {
  completed: number;
  total: number;
}

/** Circular completion meter: a soft track with a green arc and the percentage in the middle. */
export function ProgressRing({ completed, total }: ProgressRingProps) {
  const safeTotal = Math.max(0, total);
  const safeCompleted = Math.min(Math.max(0, completed), safeTotal);
  const ratio = safeTotal === 0 ? 0 : safeCompleted / safeTotal;
  const percent = Math.round(ratio * 100);

  return (
    <div className="progress-ring">
      <svg viewBox="0 0 104 104" role="img" aria-label={`${safeCompleted} of ${safeTotal} blocks done`}>
        <circle className="progress-ring__track" cx="52" cy="52" r={RADIUS} />
        <circle
          className="progress-ring__value"
          cx="52"
          cy="52"
          r={RADIUS}
          strokeDasharray={CIRCUMFERENCE}
          strokeDashoffset={CIRCUMFERENCE * (1 - ratio)}
        />
      </svg>
      <span className="progress-ring__label" aria-hidden="true">
        {percent}%
      </span>
    </div>
  );
}
