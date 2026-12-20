import { FilePenLine, Mail, MessageSquareReply } from "lucide-react";
import { PeakKpiCard, type PeakKpiAccent } from "@/components/ui-premium/peak-kpi";

type InboxMetric = {
  key: string;
  value: number;
  label: string;
  hint: string;
};

const visuals = {
  replies: { icon: MessageSquareReply, accent: "mint", note: ["Candidature", "Applications"] },
  unread: { icon: Mail, accent: "blue", note: ["Messaggi di lavoro", "Job messages"] },
  drafts: { icon: FilePenLine, accent: "amber", note: ["Non inviate", "Not sent"] },
} satisfies Record<string, { icon: typeof Mail; accent: PeakKpiAccent; note: [string, string] }>;

export function InboxSummary({ label, metrics, locale }: { label: string; metrics: InboxMetric[]; locale: string }) {
  const format = new Intl.NumberFormat(locale);
  return (
    <section className="inbox-stats" aria-label={label}>
      {metrics.map((metric) => {
        const { icon: Icon, accent, note } = visuals[metric.key as keyof typeof visuals] ?? visuals.unread;
        return <PeakKpiCard key={metric.key} id={`inbox-${metric.key}`} label={metric.label}
          value={format.format(metric.value)} icon={<Icon size={15} />} accent={accent}
          hint={<><span aria-hidden title={metric.hint}>{note[locale === "en" ? 1 : 0]}</span><span className="sr-only">{metric.hint}</span></>} />;
      })}
    </section>
  );
}
