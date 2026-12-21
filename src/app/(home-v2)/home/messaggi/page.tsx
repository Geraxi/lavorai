import type { Metadata } from "next";

export const metadata: Metadata = { title: "Messaggi · LavorAI" };

export default function MessaggiStubPage() {
  return (
    <div className="hv2-page">
      <div className="hv2-stub">
        <h1>Messaggi</h1>
        <p>Le risposte dei recruiter e gli inviti a colloquio compariranno qui nella prossima fase del redesign.</p>
      </div>
    </div>
  );
}
