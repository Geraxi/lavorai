# LavorAI: pilot locale Muse

Prova isolata per verificare il collegamento tra [Meta Model API / Computer Use](https://dev.meta.ai/docs/computer-use) e Playwright. Muse può aprire l'anteprima di una candidatura inventata. La pagina è incorporata nel codice e non può inviare niente. Non ci sono route, impostazioni dashboard, accessi al database o collegamenti ai worker e ai cron di produzione.

## Verifica senza chiave Meta

```bash
npm ci
npx playwright install chromium
node --import tsx scripts/test-muse-browser-pilot.ts
```

Il test esegue Chromium e simula le risposte HTTP, senza contattare Meta. Verifica sia la reale apertura dell'anteprima sul modulo finto, sia i rifiuti. Su una macchina già dotata di Chromium è possibile indicarne il percorso con `MUSE_PILOT_CHROMIUM_PATH`.

## Verifica con la vera API (solo dati fittizi)

Creare una chiave nel [pannello Meta Model API](https://dev.meta.ai/help/api-keys/create-api-key) e iniettarla nella sessione locale tramite il gestore di segreti come `META_MODEL_API_KEY`. Non incollarla in chat né inserirla nel repository. La chiamata al modello è a consumo.

```bash
MUSE_BROWSER_PILOT=1 node --import tsx scripts/run-muse-browser-pilot.ts
```

Esito atteso: `{"outcome":"preview_ready","mode":"synthetic"}`. Il browser non può navigare verso siti esterni: blocca tutte le richieste, non esegue JavaScript e non ha un form di invio. Solo il processo Node chiama l'endpoint Meta, senza seguire redirect. Per questa prova usiamo `previous_response_id` con `store: true`: a Meta vanno solo le immagini del modulo finto e l'istruzione di aprire l'anteprima. Nessun CV o dato reale. Nessuna risposta grezza, screenshot o chiave nei log.

Ogni risposta è validata. Usciamo al primo controllo di sicurezza, azione non prevista, errore API o dopo tre richieste; nessun retry. Un clic è accettato solo se il punto ricade sul controllo di anteprima; il codice esegue un clic sul controllo esplicitamente ammesso e verifica l'esito nel browser invece di fidarsi del testo del modello.

## Prima di un pilot con un ATS

Non basta spostare la variabile d'ambiente in produzione. Prima servono una prova con chiave Meta e dati fittizi, un ATS di test autorizzato, una decisione sulla minimizzazione/retention delle immagini, il riuso delle approvazioni versionate e una prova di ricezione verificata in modo indipendente. I percorsi ATS e i controlli di invio esistenti non vengono modificati.
