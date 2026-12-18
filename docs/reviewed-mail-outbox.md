# Coda email del pilot: quote per account e invio simulato

## Cosa è disponibile

- Coda PostgreSQL persistente collegata al solo esito del pilot Greenhouse finto.
  Il CV, le risposte e i dati dell’annuncio non sono nel messaggio. Una notifica
  fallita non modifica la ricevuta ATS: il worker può ricreare la notifica da una
  ricevuta sintetica già salvata. Gli eventi ripetuti generano una sola riga.
- Il destinatario del test deve essere un account locale `pilot-…@example.invalid`.
  La coda e il worker sono disattivi in produzione. Non esiste un trasporto
  reale in questo percorso; anche un risultato senza ID di prova non è
  registrato come accettato.
- Una prenotazione atomica e al massimo un invio in corso per account, condivisi
  tra processi. Si usa il clock PostgreSQL dopo l’acquisizione del lock.
  Rate-limit di squadra, intervallo minimo tra invii, limite applicativo
  di 95/giorno e 2.900/mese anche su piani senza cap, con riserva di 25/giorno
  e 100/mese per le notifiche critiche. Le quote critiche sono esercitate
  da sonde locali, non da auth reale.
- Il campione di [Resend Account Usage](https://resend.com/changelog/account-usage-api)
  include invii **e ricezioni**, limiti e orari di reset. Il parser conserva
  solo contatori e scadenze. A un campione scaduto, mancante o oltre reset
  non si invia. Al totale del campione il worker aggiunge conservativamente
  le prenotazioni dopo il campione (con un secondo di sovrapposizione) e
  le prenotazioni o incertezze recenti non risolte. Sovrastimare leggermente
  è preferibile a superare il limite. Nessuna franchigia rimborsata da
  cancellazione o errore.
- Ritenta solo su 429 esplicitamente classificato, rispettando Retry-After,
  il reset della quota se applicabile e un massimo di tre tentativi, con
  la stessa chiave di idempotenza. Timeout, 5xx, risposte ambigue e lease
  scaduti sono quarantinati: nessun reinvio automatico. L’accettazione
  del provider non viene descritta come consegna al destinatario.
- Cifratura tramite il meccanismo AES-GCM esistente. Payload cancellato al
  termine, alla scadenza o con l’account; il registro delle prenotazioni
  conserva solo riferimenti opachi e orari.

## Come provarlo

Seguire `reviewed-auto-apply-pilot.md` per il database locale e aggiungere
`APPROVED_APPLY_MAIL_PILOT=true` solo all’ambiente di prova. Dopo un invio
sintetico approvato:

    NODE_ENV=development node --import tsx scripts/run-reviewed-mail-pilot.ts

La CLI usa quote e risposte simulate, senza credenziali o rete del provider.
Può gestire al massimo una notifica per esecuzione. Riutilizza la ricevuta
sintetica salvata e mostra lo stato nella pagina locale /applications/pilot.
Stop separato: `APPROVED_APPLY_MAIL_STOP=true`. Restano validi gli stop del
pilot e delle candidature.

Test automatico, con database locale **vuoto** chiamato
`lavorai_approved_pilot_mail` e URL in `REVIEWED_MAIL_TEST_DATABASE_URL`:

    npm run test:reviewed-mail-pilot

Esegue le tabelle e i vincoli SQL in PostgreSQL, verifica una ricevuta con
Playwright e il Greenhouse finto, quindi simula 117 richieste concorrenti di
drain e i casi 429, cap, scadenze, timeout, stop e cancellazione.

## Prima di un rilascio reale

Non collegare Resend cambiando una flag. Separare il lettore `GET /usage`
(la documentazione richiede una chiave full-access) dal mittente con credenziale
minima e usare un secret manager. Il campionamento deve usare il timestamp
di inizio lettura e passare per il limite di squadra. Valutare margini e
latenza con misure reali; migrare o riservare esplicitamente anche i mittenti
legacy (auth, nudges, mailbox e webhook) prima di chiamare il limite
“globale” in produzione. La coda del pilot non modifica questi mittenti e
non risolve ancora il burst osservato in produzione. Verificare consegna e
bounce con webhook autenticati, retention e cleanup del registro, metriche
degli esiti ambigui e capacità di stop. Una prova con un datore reale richiede
inoltre una destinazione autorizzata, consenso sullo specifico materiale e
approvazione separata del pilot reale.
