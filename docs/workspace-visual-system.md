# LavorAI: interfaccia dell'area autenticata

Il layout autenticato monta sempre AppShell: navigazione, fondo, palette, margini laterali, superfici e focus sono condivisi da lavoro, profilo e admin. I layout di landing, autenticazione e onboarding restano separati. La grafica non cambia permessi, stato delle candidature, regole d'invio o significato delle metriche.

- Usa AppTopbar per la testata di navigazione. AdminTopbar ci aggiunge notifica e periodo solo sui percorsi che li supportano. Nelle viste immersive mantieni i controlli contestuali.
- Usa lo stesso margine laterale e le superfici esistenti, anziché aggiungere sfondi o bordi per ogni pagina. Mantieni le tinte degli stati e il mint per azioni ed evidenza rilevante.
- Un riepilogo per informazione. Usa righe leggere per liste e tabelle; non trasformare ogni riga in una card. Mantieni filtri e paginazione vicini ai risultati.
- Su portatile, tieni riepiloghi e azioni principali nella prima vista quando possibile. Se il contenuto è più lungo, deve restare raggiungibile; non nasconderlo né ridurre il testo. Su telefono evita lo scorrimento orizzontale dell'intera pagina.
- Usa solo serie reali per i mini-grafici. Non cambiare l'etichetta o la natura dei contatori.

## Prove

- Test route/shell: `WORKSPACE_SHELL_ONLY=1 node --import tsx scripts/test-dashboard-viewport.ts` (tutte le pagine del gruppo autenticato, inclusi alias e route dinamiche con parametri sintetici).
- Browser: `node --import tsx scripts/test-dashboard-viewport.ts` per Dashboard, Analisi, Candidature e admin; `node scripts/test-product-consistency-browser.mjs --layout-audit` per le pagine del profilo.
- Browser: `node scripts/test-user-workspace-browser.mjs --cohesion-only` per Scopri e CV per posizione; `node scripts/test-inbox-replies-browser.mjs` e `node scripts/test-scoped-question-ui.mjs` per i flussi specifici.
- Per le anteprime e le prove, usa soltanto dati sintetici e blocca traffico, email e candidature reali.

### Finitura dei componenti

Mantieni un solo accento pieno per l'azione primaria; usa superficie neutra e bordo sottile per le secondarie. Non trasformare azioni distruttive in pulsanti mint. I controlli devono segnalare focus, selezione e disabilitazione senza muoversi. Usa lo stesso spessore di tratto per le icone UI; non sovrascrivere grafici, loghi o bandiere. Nei KPI non aggiungere bagliori senza una serie dati reale.

### Inbox

La lettura usa due colonne e tiene i dati della candidatura in linea, senza una terza colonna ripetitiva. Le cartelle si distinguono con un indicatore sottile, ispirato ai [Tabs di Origin UI su 21st.dev](https://21st.dev/originui/tabs). Sono mantenuti i pulsanti nativi e la semantica di navigazione esistenti, senza importare codice o dipendenze. Su mobile, tornando dalla conversazione il focus torna al messaggio aperto.

### Card KPI

Panoramica admin è il riferimento visivo. Dashboard, Analisi, Candidature, Inbox e pagine amministrative riusano `PeakKpiCard`: fondo neutro, etichetta, icona, valore e contesto sotto la linea. Le pagine definiscono la griglia, non l'aspetto della card. Le tinte identificano gli stati o le serie, non cambiano la superficie. I totali privi di storico restano senza grafico; il contesto dei contatori Inbox è disponibile anche senza aggiungere testo visibile.

### Gerarchia operativa

- Dashboard: il prossimo passo viene prima dei riepiloghi anche nell’ordine da tastiera. Andamento e Attività restano in prima vista su desktop; storico recente e CV hanno superfici più discrete. Non spostare controlli con il mouse e non trasformare ogni icona in un accento.
- Impostazioni: un indice separa account, posta, password, piano, privacy e dati. Su telefono diventa una riga di collegamenti che va a capo; non apre un nuovo menu.
- Admin: l’intestazione mette insieme titolo e azioni. Diagnostica mostra lo stato delle connessioni, non un report grezzo. Le metriche, i filtri, le autorizzazioni e le azioni restano gli stessi.
- In tutto lo spazio autenticato, i controlli condividono altezza minima, raggio, focus leggibile e stati disabilitato/errore, eccetto controlli volutamente densi come la paginazione. La landing pubblica mantiene la sua identità separata.
