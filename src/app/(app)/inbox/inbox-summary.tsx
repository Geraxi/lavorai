type InboxMetric = {
  key: string;
  value: number;
  label: string;
  hint: string;
};

export function InboxSummary({ label, metrics, locale }: { label: string; metrics: InboxMetric[]; locale: string }) {
  const format = new Intl.NumberFormat(locale);
  return (
    <dl className="inbox-stats" aria-label={label}>
      {metrics.map((metric) => (
        <div key={metric.key} className="inbox-stat" data-stat={metric.key} title={metric.hint}>
          <dt>{metric.label}</dt>
          <dd className="inbox-stat-value">{format.format(metric.value)}</dd>
          <dd className="sr-only inbox-stat-hint">{metric.hint}</dd>
        </div>
      ))}
    </dl>
  );
}
