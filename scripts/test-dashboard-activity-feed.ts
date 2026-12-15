import assert from "node:assert/strict";
import { buildDashboardActivityFeed, parseAttentionTitle } from "../src/lib/dashboard-activity-feed";

function testParseTitles() {
  assert.deepEqual(
    parseAttentionTitle({
      id: "a1",
      href: "/applications",
      kind: "application",
      title: "Product Designer · Studio Lume",
      detail: "Rivedi la candidatura preparata",
      date: null,
    }),
    { company: "Studio Lume", role: "Product Designer" },
  );
  assert.deepEqual(
    parseAttentionTitle({
      id: "a2",
      href: "/applications",
      kind: "application",
      title: "Engineer · ",
      detail: "Completa le risposte richieste",
      date: null,
    }),
    { company: null, role: "Engineer" },
  );
  assert.deepEqual(
    parseAttentionTitle({
      id: "m1",
      href: "/inbox",
      kind: "message",
      title: "Linea Studio",
      detail: "Nessuna tua risposta nella selezione recente · controlla il messaggio",
      date: null,
    }),
    { company: "Linea Studio", role: null },
  );
  assert.deepEqual(
    parseAttentionTitle({
      id: "m2",
      href: "/inbox",
      kind: "message",
      title: "Messaggio recruiter",
      detail: "Controlla in Gmail · risposte esterne non rilevate",
      date: null,
    }),
    { company: null, role: null },
  );
  console.log("PASS parseAttentionTitle keeps company only when known");
}

function testFeedCopy() {
  const items = buildDashboardActivityFeed({
    locale: "it",
    attention: {
      items: [
        {
          id: "review",
          kind: "application",
          title: "Product Designer · Studio Lume",
          detail: "Rivedi la candidatura preparata",
          href: "/applications/1",
          unread: true,
          date: null,
        },
        {
          id: "reply",
          kind: "message",
          title: "Linea Studio",
          detail: "Nessuna tua risposta nella selezione recente · controlla il messaggio",
          href: "/inbox",
          unread: true,
          date: "2026-12-15T10:00:00.000Z",
        },
        {
          id: "generic",
          kind: "message",
          title: "Messaggio recruiter",
          detail: "Controlla in Gmail · risposte esterne non rilevate",
          href: "/inbox?m=2",
          unread: true,
          date: null,
        },
      ],
    },
    recent: [
      {
        id: "d1",
        status: "success",
        submittedVia: "email",
        submitConfirmation: "CONFIRMED",
        submissionReceiptJson: "{}",
        confirmedAt: new Date("2026-12-10T12:00:00.000Z"),
        submittedAt: new Date("2026-12-10T12:00:00.000Z"),
        emailAttempts: [],
        job: { title: "Platform Engineer", company: "Demo Cloud" },
      },
      {
        id: "d2",
        status: "success",
        submittedVia: "email",
        submitConfirmation: "CONFIRMED",
        submissionReceiptJson: "{}",
        confirmedAt: new Date("2026-12-11T12:00:00.000Z"),
        submittedAt: new Date("2026-12-11T12:00:00.000Z"),
        emailAttempts: [],
        job: { title: "Designer", company: null },
      },
    ],
  });

  const byId = Object.fromEntries(items.map((item) => [item.id, item]));
  assert.equal(byId.review.actor, "Studio Lume");
  assert.equal(byId.review.role, "Product Designer");
  assert.equal(byId.review.action, "Azione richiesta");
  assert.doesNotMatch(JSON.stringify(byId.review), /Rivedi la candidatura|Approva la bozza/);

  assert.equal(byId.reply.actor, "Linea Studio");
  assert.equal(byId.reply.kind, "reply");
  assert.equal(byId.reply.role, null);
  assert.equal(byId.reply.action, "Risposta richiesta");
  assert.doesNotMatch(JSON.stringify(byId.reply), /Nessuna tua risposta/);

  assert.equal(byId.generic.actor, null);
  assert.equal(byId.generic.role, null);
  assert.equal(byId.generic.action, "Risposta richiesta");
  assert.doesNotMatch(JSON.stringify(byId.generic), /Controlla in Gmail/);

  assert.equal(byId["delivered:d1"].actor, "Demo Cloud");
  assert.equal(byId["delivered:d1"].role, "Platform Engineer");
  assert.equal(byId["delivered:d1"].action, "Candidatura consegnata");
  assert.equal(byId["delivered:d2"].actor, null);
  assert.equal(byId["delivered:d2"].role, "Designer");
  assert.doesNotMatch(JSON.stringify(byId["delivered:d2"]), /Azienda|Company/);

  const en = buildDashboardActivityFeed({
    locale: "en",
    attention: {
      items: [
        {
          id: "review",
          kind: "application",
          title: "Product Designer · Studio Lume",
          detail: "Review the prepared application",
          href: "/applications/1",
          date: null,
        },
      ],
    },
    recent: [],
  });
  assert.equal(en[0]!.actor, "Studio Lume");
  assert.equal(en[0]!.role, "Product Designer");
  assert.equal(en[0]!.action, "Action needed");
  console.log("PASS activity feed uses company · role lines and short status copy");
}

testParseTitles();
testFeedCopy();
