# Dagligvarer: første Trumf-versjon

**Første Trumf-versjon i Dagligvarer:** Publisert 29.12 med [Hosting 52600560516](https://github.com/hnasselqvist-netizen/familieapp/actions/runs/52600560516) på `ecc0e2564cb49f7e0e38b3aef4a6200af9445aa2`. Fire grønne main-CI-jobber i 52594406121. Offentlig skrivefri etterkontroll 30.12 bekreftet `assets/index-BDEkslQo.js` og Trumf-inngangen. Hosting-versjon `4ddecf30e2940bfe`. Levert i #194 etter oppdrag #59 8194721005. Første ekte import følges separat. Varelinjer fra Trumf lastes inn i Forvaltning og vises fra Dagligvarer. Første versjon har ingen OCR i appen, ingen Trumf-innlogging eller -integrasjon, ingen varig bilde- eller PDF-lagring (B), ingen Mat-aliaser og ingen lager- eller handlelisteskriving.

Handleturene er **bare beskrivelse**. Transaksjoner, hendelser, kvitteringer (`receipts`), fordelinger, regler, budsjett og Mat-data leses, men endres aldri. Dagligvarer-summen er den samme før og etter import.

## Flyt

1. Dot eller Kontrolltårnet lager en liten bunke strukturert kvitteringsdata fra Trumf. Tung klargjøring av kvitteringsbildene skjer utenfor appen.
2. Helen åpner `/forvaltning/dagligvarer` (fra Kvitteringer: «Dagligvaredetaljer fra Trumf ›»), velger filen eller limer den inn og trykker «Forhåndsvis».
3. Forhåndsvisningen skriver ingenting. Den viser per kvittering:
   - om kvitteringen er ny, allerede lagret eller i konflikt;
   - om betalingen er koblet eller uavklart, og hvorfor;
   - avvik mot kvitteringstotalen;
   - linjene med pant, retur og rabatt for seg.

   Ugyldige kvitteringer listes med grunn.
4. «Lagre N handleturer» lagrer bunken én gang. Resultatet vises per kvittering.
5. Under Økonomi → Dagligvarer → postens hendelser viser den eksisterende detaljvisningen:
   - hvor mange poster som har varelinjer, og hvor mange som mangler detaljer;
   - varelinjene under hver koblet bankpost;
   - månedens handleturer med uavklart betaling. De er ikke med i summen.

## Kontrakt (`web/src/types/dagligvarer.ts`)

Eksempel: [`dagligvarer-trumf.eksempel.json`](dagligvarer-trumf.eksempel.json). Eksempelet er syntetisk, og en enhetstest kontrollerer at det er gyldig og summerer til totalen.

```ts
{
  format: "hverdagsflyt.dagligvarer.v1",
  kilde: "trumf",
  kvitteringer: [{
    kildeId: string,   // stabil Trumf-kilde-ID, idempotensnøkkel
    butikk: string,    // «KIWI Eksempelveien»
    kjede: string,     // «KIWI»
    dato: "YYYY-MM-DD",// kjøpsdato
    totalOre: number,  // heltall
    linjer: [{ tekst, originaltekst?, art?, mengde?, enhet?, enhetsprisOre?, belopOre?, rabattOre? }]
  }]
}
```

Linjene følger `Varelinje` og reglene fra varelinjene til kvitteringer (#105, [`kvitteringer-varelinjer.md`](kvitteringer-varelinjer.md)):

- **Penger** er heltall i øre. `belopOre` er linjebeløpet før rabatt og har fortegn. `rabattOre` er minst 0 og trekkes én gang.
- **Art:** `art` mangler betyr `vare`. Pant, retur og justering summeres for seg.
- **Manglende beløp** betyr «ikke oppgitt», ikke 0.
- **Avvik** mot totalen vises ved forhåndsvisningen og skjules aldri.
- **Grenser:** `kildeId` har høyst 60 tegn. Alle pengefelt er sikre heltall med absoluttverdi høyst 10 000 000 000 øre. Ellers er kvitteringen ugyldig.

Linjene får stabil id `l1`, `l2` og videre etter plassen sin på kvitteringen.

## Kobling til bankposten

Automatisk kobling foreslås bare når **alle** disse vilkårene er oppfylt:

- **Avstemte linjer:** kvitteringen har minst én linje, alle linjene har beløp, og linjesummen (netto etter rabatt, pant og retur med fortegn) er lik totalen. At mengde × enhetspris ikke stemmer med linjebeløpet, er bare informasjon og stopper ikke koblingen.

- **Én bankpost:** nøyaktig én utgående bankpost har identisk beløp i øre. Ignorerte poster telles ikke.
- **Kjede:** kjeden står som helt ord i bankteksten.
- **Dato:** bokføringsdatoen er 0–3 dager etter kjøpet. Dag 4 godtas bare når alle ordene i butikknavnet står i bankteksten, altså samme butikk og ikke bare kjede.
- **Ledig bankpost:** ingen lagret handletur er koblet til bankposten. Lagrede sikre koblinger står.
- **Ingen konkurrent:** bankposten er ikke kandidat for mer enn én kvittering. Det gjelder de nye kvitteringene i bunken, uansett linjer, og lagrede handleturer med uavklart betaling. Da er bankposten tvetydig, og ingen av kvitteringene kobles, uansett rekkefølge i filen.
- **Ingen kvittering:** bankposten har ingen kvittering fra før. Det gjelder `receiptId` på hendelsen og kvitteringer med `transactionId`, `suggestedTransactionId` eller `hendelseId` mot den.
- **Hele posten på Dagligvarer:** hendelsen er `ferdig`, og alle fordelingene ligger på samme Dagligvarer-post, også via `legacyIds`. Summen av dem er lik bankbeløpet.

Ellers står kvitteringen med linjene som **«Betaling uavklart»** med grunn:

| Grunn | Betydning |
| --- | --- |
| `ingen_kandidat` | Ingen bankpost passer. |
| `flere_kandidater` | Flere bankposter passer. |
| `bankpost_brukt` | Bankposten er allerede koblet til en annen handletur. |
| `eksisterende_kvittering` | Bankposten har allerede en kvittering. |
| `ikke_dagligvarer` | Bankposten er ikke ferdig plassert på Dagligvarer. |
| `delt_post` | Bankposten er delt med andre poster eller ført med et annet beløp. |
| `flere_kvitteringer` | Bankposten kan like gjerne høre til en annen kvittering. |
| `ufullstendige_linjer` | Ingen linjer, eller noen linjer mangler beløp. |
| `linjesum_avvik` | Linjesummen stemmer ikke med kvitteringens total. |

Det lages aldri en ny bankpost. Koblingen er et beskrivende samband på handleturen (`betaling.transaksjonId`, `hendelseId`, `plasseringId`, `plasseringNavn`). `kobleKvittering` brukes ikke, fordi den oppretter og endrer hendelser og fordelinger.

## Lagring

Handleturene lagres i en egen node: `families/{familyId}/dagligvarehandler/{nokkel}`.

**Hvorfor ikke `receipts`:** `receipts` er én helnode med bilder i base64. Den leses av innboksen, matcheren, bakgrunnsforslaget og `kobleKvittering`. En Trumf-kvittering der ville kommet i innboksen som en ukoblet kvittering, og en kobling der har økonomisk følge.

Den egne noden holder importen beskrivende og påvirker ikke eksisterende flyt. Security rules trenger ingen endring, fordi familiemedlemmer har generell lese- og skrivetilgang under `families/{familyId}`.

- **Nøkkel:** `trumf-` pluss en entydig koding av kilde-ID-en. `A–Z a–z 0–9 _ -` står som de er, og alle andre tegn skrives som `~XX` per UTF-8-byte (`~` selv blir `~7E`). To ulike kilde-ID-er gir aldri samme nøkkel. Planleggingen avviser i tillegg to kvitteringer med samme nøkkel.
- **Lagret felt:** `kilde`, `kildeId`, `butikk`, `kjede`, `dato`, `totalOre`, `varelinjer`, `innholdId`, `betaling` og `importert`. `innholdId` er en innholdsbasert hash av den importerte kvitteringen.
- **Forhåndsvisning:** skrivefri, og bundet til familien og påloggingssesjonen den ble laget i. Lagring fra en annen familie eller sesjon gir «utdatert» før noe leses eller skrives, og skjermen ber om ny forhåndsvisning. Bankgrunnlaget (`transaksjoner`, `hendelser`, `receipts`) og `dagligvarehandler` leses fersk fra serveren, ikke fra SDK-cachen.
- **Lagring:** bankgrunnlaget leses fersk på nytt. Bunken planlegges på nytt inne i én versjonsbetinget REST-skriving av `dagligvarehandler`, med ETag og `if-match`. En samtidig endring gir en ny runde. Lagringen legger bare til nye nøkler med `flettEksport`. Andre handleturer, ukjente felt og prioriteter står.
- **Utfall per kvittering:**
  - **Lagret:** kvitteringen er ny og lagres.
  - **Allerede:** samme `kildeId` og samme `innholdId`. Ingen skriving.
  - **Konflikt:** samme `kildeId` med annet innhold. Ingenting overskrives.
  - **Endret grunnlag:** koblingsforslaget er endret siden forhåndsvisningen, for eksempel fordi bankposten har fått en kvittering. Kvitteringen lagres ikke, mens de andre lagres.

  En kvittering i konflikt kan derfor håndteres uten ny buntimport og uten duplikater.
- **Ukjent utfall:** ved tidsavbrudd sier skjermen fra. En ny forhåndsvisning viser hva som ble lagret, og en ny lagring gir aldri duplikater.
- **Ingen generell skriving:** ingen generell `data_skriv` og ingen skriving på familieroten.

## Kode

- **Domene:** `web/src/domain/forsoning/dagligvarer.ts`, med tester i `dagligvarer.test.ts`.
- **Data:**
  - `web/src/data/dagligvarer.repository.ts`
  - `web/src/data/dagligvareImport.repository.ts`
  - emulatortest: `dagligvareImport.integration.test.ts`
- **Hook:** `web/src/hooks/useDagligvarer.ts`
- **UI:**
  - `web/src/features/hverdagsflyt/forvaltning/dagligvarer/`
  - `DrilldownModal` (`topp` og `detaljer`)
  - `PostDrilldown` (`post` og `monthKey`)
