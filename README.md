# Timbrò

PWA per la gestione di ore lavorate, permessi e straordinari, con:

- Turno di entrata **alternato 7:00 / 9:00** settimana per settimana (impostabile e correggibile in caso di scambio turno con un collega)
- Riepilogo mensile e annuale, export PDF
- Sincronizzazione multi-dispositivo tramite GitHub (stesso meccanismo usato nelle altre app: Contents API + Personal Access Token)
- Installabile come app (PWA) su telefono/desktop, funziona offline grazie al service worker
- Inserimento di un periodo intero, con esclusione di weekend e festività, anteprima delle date e annullamento
- Durate leggibili in ore e minuti: `30min`, `1h30`, `1:30`, `1,5` e `1.5` sono accettati nei campi

## Inserire ore e periodi

Per una singola giornata scrivi, per esempio, `30min` o `1h30`. Sono accettate
anche le ore decimali con virgola o punto. Il campo e i riepiloghi mostrano poi
`30 min` o `1 h 30 min`. Nel JSON rimangono ore numeriche, compatibili con i dati
già esistenti: `1.5` significa un'ora e mezza. I totali vengono sommati in minuti
interi, evitando artefatti decimali nella visualizzazione.

Per più giornate usa **Segna un periodo**: scegli le date iniziale e finale,
la voce da modificare e una durata comune (per esempio giornata intera, 8 ore).
Sabato e domenica sono esclusi. Le festività nazionali italiane e il patrono
sono deselezionati automaticamente; l'anteprima mostra il nome di ogni festa.
Puoi reincludere un festivo oppure togliere altri giorni cambiando le spunte.
La durata **sostituisce** la voce scelta, senza sommarla al valore precedente;
gli straordinari restano invariati se modifichi i permessi, e viceversa.
**Annulla inserimento del periodo** ripristina i valori precedenti, conservando
eventuali successive correzioni manuali. L'annullamento è disponibile fino a
un nuovo inserimento multiplo o alla chiusura/ricaricamento della pagina.

L'app conserva la regola precedente: 8 ore ordinarie dal lunedì al venerdì,
con 1 ora di permesso automatico il venerdì, esclusi i venerdì festivi.
Le ore ordinarie sono `8 − permesso`,
gli straordinari sono mostrati separatamente. La settimana comprende tutti i suoi
cinque giorni; mese e anno conteggiano soltanto i giorni fino a oggi. Ferie e
permessi scalano dallo stesso monte ore annuale, con un unico saldo residuo.

## Festività e patrono

Il calendario è incluso nell'app e funziona offline. Riconosce Capodanno,
Epifania, Pasqua e Pasquetta, 25 aprile, 1° maggio, 2 giugno, Ferragosto,
Ognissanti, Immacolata, Natale e Santo Stefano. Include anche San Francesco
d'Assisi il 4 ottobre a partire dal 2026. Non sposta al lunedì una festa che
cade nel weekend; il Venerdì Santo e la vigilia di Natale restano giorni normali.

Il patrono è già impostato su **Genova: San Giovanni Battista, 24 giugno**.
In **Segna un periodo → Calendario e festa patronale** puoi cambiare giorno e mese
o rimuovere questa esclusione. La scelta vale ogni anno e viene sincronizzata
con gli altri dispositivi insieme ai dati, senza includere le credenziali.

Una giornata esclusa dall'inserimento multiplo mantiene gli eventuali dati già
registrati. La soppressione del permesso automatico nei venerdì festivi riguarda
solo il valore predefinito: le ore già salvate non vengono cancellate o riscritte.
Ogni giornata rimane modificabile singolarmente dopo l'inserimento del periodo.

## File del repository

```
index.html                  → l'app (tutto in un unico file: HTML+CSS+JS)
manifest.json                → manifest PWA (nome, icone, colori)
sw.js                        → service worker (cache offline, versionata)
vendor/jspdf.umd.min.js      → libreria PDF inclusa anche nella cache offline
vendor/jspdf.LICENSE         → licenza della libreria PDF
icons/icon-192.png
icons/icon-512.png
icons/icon-512-maskable.png  → icone dell'app
```

I dati (ore, permessi, straordinari, turni) vivono in `localStorage` sul
dispositivo e, se configurata, vengono sincronizzati su un file JSON
(`data/ore.json` di default) dentro questo stesso repository, tramite le API
di GitHub.

## 1. Creare il repository

1. Su GitHub, crea un nuovo repository (es. `timbro`), **pubblico** (per
   GitHub Pages gratuito serve pubblico, a meno di avere un piano
   Pro/Team/Enterprise che supporta Pages su repo privati).
2. Carica in root i file elencati sopra (`index.html`, `manifest.json`,
   `sw.js`, cartelle `icons/` e `vendor/`, workflow `.github/workflows/pages.yml`).

Il repository dei **dati** può essere separato e privato: configurane il nome
nelle impostazioni dell'app e autorizza il token a quel repository. Un file
`data/ore.json` dentro un repository pubblico è leggibile da chiunque, anche se
il token resta privato. Non inserire mai il token nel file dati.

## 2. Attivare GitHub Pages

1. Nel repository, vai su **Settings → Pages**.
2. In "Build and deployment" scegli **GitHub Actions** per usare il workflow incluso.
3. Esegui il workflow oppure pubblica una modifica dell'app su `main`.
4. Dopo qualche minuto l'app sarà raggiungibile su:
   `https://<tuo-utente>.github.io/<nome-repo>/`

Il workflow pubblica soltanto l'app, le icone e la libreria PDF. I file dati,
i test e i file di sviluppo non vengono copiati nel sito. Le sole modifiche a
`data/**` non avviano un nuovo deploy dell'app.

## 3. Creare il token per la sincronizzazione

Per sincronizzare i dati serve un **Personal Access Token** con permesso di
scrittura sui contenuti di questo repository:

1. Vai su **GitHub → Settings (del tuo account) → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
2. **Repository access**: "Only select repositories" → seleziona solo questo repo (`timbro`).
3. **Permissions → Repository permissions → Contents**: imposta su **Read and write**.
4. Genera il token e copialo subito (non sarà più visibile dopo).

> ⚠️ Il token dà accesso in scrittura solo a questo repository (se creato
> come fine-grained e scoped correttamente), ma va comunque trattato come una
> password: non condividerlo in chat/email, non committarlo nel codice. Se
> pensi sia stato esposto, revocalo subito da GitHub e generane uno nuovo.

## 4. Configurare la sincronizzazione nell'app

1. Apri l'app (dal link di GitHub Pages, o installata come PWA).
2. Apri le impostazioni di sincronizzazione (icona ingranaggio).
3. Compila:
   - **Repository**: `<tuo-utente>/timbro`
   - **Percorso file dati**: `data/ore.json` (va bene il default, viene creato automaticamente al primo push)
   - **Branch**: `main`
   - **Personal Access Token**: quello creato al punto 3
4. Premi **"⬆ Sincronizza ora"** per il primo push, oppure **"⬇ Carica da GitHub"** se stai configurando un secondo dispositivo e vuoi scaricare i dati già presenti.

Da qui in poi ogni modifica (ore, permessi, turni) viene inviata in automatico
a GitHub circa 1 secondo dopo la modifica (push).

**Novità:** oltre al push automatico, l'app fa anche un **pull automatico**
ogni volta che viene aperta o torna in primo piano (cambio di tab, si
riaccende lo schermo del telefono, si torna sull'app dopo averla lasciata in
background). Quindi, per esempio: modifichi qualcosa su iPhone → viene
salvato su GitHub dopo ~1 secondo → quando riapri o torni sul PC, l'app
scarica in automatico l'ultima versione. Non serve premere manualmente
"Carica da GitHub", a meno che tu voglia forzare un aggiornamento immediato
senza cambiare app/finestra.

La sincronizzazione include giornate, turni, monte ore annuale, riporti, archivio
e impostazione del patrono.
Le credenziali rimangono nel browser: non vengono inviate nel file dati né nel
backup. Le modifiche locali in attesa di invio sopravvivono al ricaricamento;
gli invii vengono eseguiti in sequenza. Modifiche indipendenti fatte da dispositivi
diversi vengono unite. Se cambia lo stesso campo, l'app conserva entrambe le
versioni e propone nelle impostazioni quali valori mantenere, scaricando prima
un backup locale. Anche durante una sincronizzazione lenta le nuove modifiche
restano salvate e vengono inviate successivamente.

**Scarica backup dati**, nelle impostazioni, esporta un JSON completo senza
token. Conservalo prima di cambiare repository dei dati. Il backup è un file dati,
non comprende le credenziali di accesso; l'app non include un comando di importazione.

## 5. Sincronizzare più dispositivi

Su ogni dispositivo:

1. Apri l'URL di GitHub Pages (o installa l'app come PWA — su Chrome/Edge
   "Installa app", su Safari iOS "Condividi → Aggiungi a Home").
2. Inserisci le **stesse** credenziali di sincronizzazione (repo, path,
   branch, token) nelle impostazioni.
3. Premi **"⬇ Carica da GitHub"** per allineare subito i dati.

Da quel momento i dispositivi restano sincronizzati automaticamente ogni
volta che l'app è aperta e connessa.

## Aggiornare l'app in futuro

Quando `index.html` (o qualsiasi asset) viene modificato, ricordati di
incrementare `CACHE_NAME` in `sw.js` (es. `timbro-cache-v1` →
`timbro-cache-v2`) per rinnovare anche gli asset nella cache offline.
L'HTML usa comunque la rete prima della cache quando la rete è disponibile.

## Verifiche di sviluppo

L'app resta statica: non serve Node per pubblicarla o usarla. Per i test:

```sh
npm ci
npx playwright install chromium
npm test
```

Se Chromium è già installato, imposta `CHROMIUM_EXECUTABLE` al suo percorso;
su Linux viene rilevato automaticamente `/usr/bin/chromium`. I test avviano un
server locale temporaneo, usano dati sintetici e simulano GitHub senza accedere
ai dati reali. Coprono durate, periodi, saldi, sincronizzazione, conflitti, PDF,
cache offline e dimensioni dello schermo da 320 a 768 pixel.

La libreria PDF inclusa è jsPDF 4.2.1 (MIT). Dopo un aggiornamento della
dipendenza esegui `npm run vendor:pdf` e incrementa la versione della cache.
Il [resoconto tecnico](docs/controllo-tecnico.md) riporta i problemi rilevati
e le regole di conteggio da verificare separatamente.
