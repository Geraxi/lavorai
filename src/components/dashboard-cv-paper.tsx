import type { CVProfile } from "@/lib/cv-profile-types";

const dates = (start: string, end: string) => [start, end].filter(Boolean).join(" – ");
const details = (...values: string[]) => values.filter(Boolean).join(" · ");

export function DashboardCvPaper({ profile, name, lang }: { profile: CVProfile; name: string; lang: "it" | "en" }) {
  const tr = (it: string, en: string) => lang === "en" ? en : it;
  const contact = details(profile.city, profile.email, profile.phone);
  return (
    <div className="dash-cv-paper">
      {name && <strong className="dash-cv-name">{name}</strong>}
      {profile.title && <p className="dash-cv-role">{profile.title}</p>}
      {contact && <p className="dash-cv-meta">{contact}</p>}
      {profile.summary && <p className="dash-cv-summary">{profile.summary}</p>}
      {profile.experiences.length > 0 && (
        <section>
          <h3>{tr("Esperienza", "Experience")}</h3>
          <ul className="dash-cv-entries">
            {profile.experiences.map((e, index) => (
              <li key={index}>
                {e.role && <strong>{e.role}</strong>}
                <p className="dash-cv-meta">{details(e.company, e.location, dates(e.startDate, e.endDate))}</p>
                {e.description && <p>{e.description}</p>}
                {e.bullets.length > 0 && <ul className="dash-cv-bullets">{e.bullets.map((bullet, i) => <li key={i}>{bullet}</li>)}</ul>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {profile.education.length > 0 && (
        <section>
          <h3>{tr("Formazione", "Education")}</h3>
          <ul className="dash-cv-entries">
            {profile.education.map((e, i) => (
              <li key={i}>
                {e.degree && <strong>{e.degree}</strong>}
                <p className="dash-cv-meta">{details(e.school, e.location, dates(e.startDate, e.endDate))}</p>
                {e.notes && <p>{e.notes}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {profile.skills.length > 0 && (
        <section><h3>{tr("Competenze", "Skills")}</h3><p>{details(...profile.skills.map((skill) => skill.name))}</p></section>
      )}
      {profile.languages.length > 0 && (
        <section><h3>{tr("Lingue", "Languages")}</h3><p>{details(...profile.languages.map((language) => [language.name, language.level].filter(Boolean).join(" – ")))}</p></section>
      )}
      {profile.links.length > 0 && (
        <section>
          <h3>{tr("Link", "Links")}</h3>
          <ul className="dash-cv-entries">{profile.links.map(({ label, url }, i) => <li key={i}>{details(label, url)}</li>)}</ul>
        </section>
      )}
    </div>
  );
}
