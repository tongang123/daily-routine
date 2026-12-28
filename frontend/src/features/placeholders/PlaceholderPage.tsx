interface PlaceholderPageProps {
  title: string;
  note: string;
}

export function PlaceholderPage({ title, note }: PlaceholderPageProps) {
  return (
    <section className="page">
      <header className="page-head">
        <div className="page-head__text">
          <span className="eyebrow">Daily Routine</span>
          <h1 className="page-title">{title}</h1>
        </div>
      </header>
      <div className="card placeholder-card">
        <p className="placeholder-card__note">{note}</p>
      </div>
    </section>
  );
}
