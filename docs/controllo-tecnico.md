# Controllo tecnico di Timbrò

Controllo sul codice di `MEM-Software/Timbro`, a partire dal commit
`10974dd5f9511926726054a3c13774543b40d994`. Le verifiche usano archivi sintetici;
il file personale `data/ore.json` non è stato modificato.

## Problemi corretti

| Area | Problema osservato | Risultato |
| --- | --- | --- |
| Inserimento | La ricostruzione dei campi a ogni tasto faceva perdere il cursore. I campi numerici e `parseFloat` non gestivano in modo affidabile la virgola. | Campi stabili durante la digitazione; supporto a `1,5`, `1.5`, `1:30`, `1h30`, `30min`. Durate mostrate come `1 h 30 min`. |
| Validazione | Valori incompleti o negativi potevano diventare zero; nessun limite giornaliero ai permessi. | Un valore invalido non sostituisce il dato salvato. Permesso compreso fra 0 e 8 ore; straordinario fra 0 e 24 ore. |
| Annualità | Monte ore, riporti e archivio non erano nel JSON sincronizzato. Le modifiche del monte ore e la chiusura dell'anno non avviavano il push. | Tutte le sezioni vengono sincronizzate; i vecchi JSON restano compatibili. |
| Avvio e ritorno nell'app | L'auto-sync leggeva i campi della finestra impostazioni, inizialmente vuoti, e poteva cancellare la configurazione salvata. | I processi automatici usano la configurazione persistita. La finestra viene letta soltanto su comando esplicito. |
| Coda di sincronizzazione | Il riferimento al timer non veniva azzerato dopo il push, bloccando i pull successivi. La coda non sopravviveva a errori o ricaricamenti. | Timer azzerato, invii seriali, stato delle modifiche pendenti persistito e ripresa al ritorno online o alla riapertura. |
| Uso da più dispositivi | Pull e push sostituivano interi archivi, anche in presenza di modifiche concorrenti. | Unione a tre vie dei cambiamenti indipendenti; blocco sui conflitti dello stesso dato e scelta locale/remota con backup preventivo. Il controllo SHA di GitHub protegge anche da aggiornamenti durante la richiesta. |
| Aggiornamenti durante un invio | La versione in corso di invio non distingueva modifiche successive. | Le modifiche inserite durante la richiesta restano pendenti e vengono inviate in un'operazione successiva. |
| Risposte non valide | Dati remoti non validi potevano sostituire l'archivio locale e rompere l'interfaccia. | Validazione delle sezioni e delle durate prima della sostituzione; l'errore resta visibile. |
| File remoto assente | Un file assente deve essere distinto da un archivio vuoto, per non cancellare l'archivio locale. | Un pull con risposta 404 conserva tutti i dati; un push esplicito ricrea il file con l'archivio locale completo. |
| Connessione lenta | Una richiesta sospesa poteva occupare indefinitamente la sincronizzazione. | Timeout di 20 secondi per richiesta e dati locali conservati per un nuovo tentativo. |
| Esportazione PDF | L'evento del clic era interpretato come anno: nome file `timbro-riepilogo-[object PointerEvent].pdf` e dati errati. | Anno selezionato e nome file corretti; PDF reale verificato. |
| PDF offline | La libreria PDF veniva caricata da un CDN non incluso nella cache. | jsPDF 4.2.1 incluso nell'app e nella cache offline, con licenza MIT. |
| Service worker | La pulizia eliminava tutte le cache dell'origine, comprese quelle di altre app. Venivano tentate scritture in cache senza attendere la loro conclusione. | Pulizia limitata alle cache `timbro-cache-*`, operazioni di cache attese, esclusione delle richieste esterne e non GET, nessuna memorizzazione di risposte HTTP fallite. |
| Turni e fuso orario | La lettura delle date degli ancoraggi come UTC poteva spostare il lunedì alla domenica in alcuni fusi. | Lettura come data locale, verificata anche in `America/Los_Angeles`. |
| Navigazione | Visualizzare una settimana creava voci nell'archivio pur senza inserimenti. | La navigazione legge soltanto; le giornate vengono create quando si modificano. |
| Memoria locale piena | Un errore di `localStorage` poteva interrompere l'inserimento senza un'indicazione utile. | Avviso visibile e possibilità di esportare i dati ancora presenti in memoria. |
| Pubblicazione | Ogni salvataggio del file dati riavviava il deploy e l'intero repository veniva copiato nel sito. | Le modifiche a `data/**` non avviano il deploy. Vengono pubblicati soltanto HTML, manifest, service worker, icone e libreria PDF. |

## Inserimento di un periodo

Il comando **Segna un periodo** applica una durata comune a un intervallo di
date, con weekend esclusi e festività nazionali e patrono deselezionati
automaticamente. L'anteprima elenca i giorni con il nome delle feste; permette
di reincludere un festivo oppure escludere altre eccezioni. Il valore sostituisce soltanto la voce scelta; non viene
aggiunto al permesso standard del venerdì. L'annullamento conserva correzioni
individuali fatte successivamente. La sincronizzazione invia il periodo come
un'unica modifica dell'archivio, non come una richiesta per giornata.

Il calendario viene calcolato sul dispositivo, anche offline: comprende Pasqua
e Pasquetta, le festività nazionali fisse e San Francesco d'Assisi dal 2026.
Il patrono predefinito è San Giovanni Battista a Genova, il 24 giugno, come
richiesto. Giorno e mese sono modificabili o rimovibili dal comando del periodo;
l'impostazione viene conservata nel backup e sincronizzata nella nuova sezione
opzionale `calendar`, mantenendo compatibili i vecchi archivi.

I venerdì festivi senza dati precedenti non generano l'ora di permesso
automatica. Le registrazioni già salvate sono preservate, anche quando una
giornata viene esclusa dal periodo. Cambiare date o durata non perde le spunte
manuali sulle date già presenti. Dopo l'applicazione si può modificare ogni
giornata separatamente.

## Monte ore condiviso: regola confermata

Ferie e permessi scalano dallo stesso monte ore annuale e hanno un unico saldo
residuo, sia per gli inserimenti giornalieri sia per quelli per periodo. La voce
`permesso` dell'archivio comprende entrambe le assenze; lo straordinario resta
separato. Non è necessaria alcuna riclassificazione dei dati storici.

## Altre regole di conteggio

- **Giornate standard:** vengono assunte 8 ore dal lunedì al venerdì, con 1 ora
  di permesso automatico nei venerdì non festivi. Il calendario nazionale e
  il patrono vengono riconosciuti automaticamente; l'anteprima del periodo
  permette di cambiare l'inclusione di singole date.
- **Ore ordinarie e straordinarie:** la formula preesistente delle ore lavorate
  è `max(0, 8 − permesso)`; lo straordinario alimenta un saldo separato. Le etichette
  ora esplicitano “ore ordinarie”. Non viene mostrato un totale unico che sommi
  ordinarie e straordinarie.
- **Periodi di riepilogo:** la settimana include anche i suoi giorni futuri;
  mese e anno si fermano a oggi. I giorni standard non sono timbrature reali:
  derivano dal calendario e dalle assenze registrate.
- **Anno chiuso:** la chiusura salva una fotografia del residuo e propone il
  riporto solo se non è già impostato. Modificare in seguito le giornate di un anno
  chiuso non ricalcola automaticamente il riporto già inserito.
- **Conflitti sui turni:** la sequenza degli ancoraggi viene trattata come un
  unico programma. Se viene modificata da entrambi i dispositivi, la scelta
  locale/remota riguarda l'intero programma dei turni mostrato nel conflitto.

## Visibilità dei dati

Il repository esaminato è pubblico e include `data/ore.json`: quel file è
consultabile da chiunque. Escluderlo dal sito pubblicato non lo rende privato
su GitHub. L'app permette già di indicare un repository dati separato e privato;
la sua creazione e la migrazione dei dati non fanno parte di queste modifiche.
Token e impostazioni non sono inseriti né nel JSON remoto né nei backup.

## Verifiche

33 verifiche automatiche con Chromium e Playwright, GitHub simulato, dati sintetici e
data di riferimento fissa. Copre inserimento e formati, validazione, budget
annuali, inserimenti multipli e annullamento, serializzazione completa, riavvio
dopo errore, modifiche concorrenti, scelta dei conflitti, modifiche durante
un invio, vecchi archivi, dati remoti non validi, memoria locale piena, fusi orari,
PDF reale e offline, backup, conservazione delle cache delle altre app e layout
da 320, 375, 430 e 768 pixel.

Le verifiche del calendario coprono Natale e Santo Stefano, il Venerdì Santo
come giorno ordinario, Pasquetta mobile in più anni, sovrapposizione con il
25 aprile, San Francesco prima e dopo il 2026, intervalli a cavallo d'anno,
patrono di Genova, modifica e rimozione del patrono, date non valide, vecchie
basi di sincronizzazione, inclusioni manuali dei festivi, correzioni di singole
giornate dopo un periodo e conservazione delle registrazioni già presenti.

Le verifiche funzionali della sincronizzazione usano API GitHub simulate e non
scrivono nel file dati personale. Il PDF di prova è stato anche riletto con
`pdftotext`; `npm audit` non ha segnalato vulnerabilità nelle dipendenze installate.
