# Kartlegging: gave- og relasjonsmodulen (julegaver først)

**Status:** kartleggingen ble godkjent i #103 (review 5731097785). S1 er implementert etter oppdraget i #59 6566492516. Avsnitt 3 beskriver den **implementerte** kontrakten (`web/src/types/gaver.ts`). Ingen produksjonsdata er opprettet av utviklingen.

Produktgrunnlaget er Helens beslutninger 26.07, gjeninnført 31.10 ([`docs/roadmap.md`](../roadmap.md) «Omprioritering 31.10»).

## 1. Hva som finnes i dag

Søket dekket `index.html`, `web/src`, `mcp-server/src`, `infra/firebase` og `docs/`. Søkeordene var gave, relasjon, bursdag, anledning, mottaker, person og birthday. I produksjonen ble bare **nodenavn** lest, i tillegg til navnet på én budsjettpost.

| Område                         | Funn                                                                                                                                                                                                       | Kilde                                                                                                 |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Personer, anledninger og ideer | **Finnes ikke** i kode, skjema eller produksjonsdata. Ingen av de 27 toppnodene under familien er et person- eller gaveregister.                                                                           | Kodesøk; `data_nokler("")`                                                                            |
| `members`                      | Tilgangsstyring (Firebase-uid), **ikke** et relasjonsregister. Skal ikke gjenbrukes. MCP-skrivevakten sperrer noden.                                                                                       | `infra/firebase/database.rules.json`, `mcp-server/src/data/skriving.ts`                               |
| `events`                       | Legacy-hendelseslogg (`{type, meta, ts}`, 19 nøkler), ikke anledninger.                                                                                                                                    | `index.html` (`dbSet(${FAM}/events/…)`)                                                               |
| Hjem & familie                 | Ruten `/hjem-familie` og bunnmenyen finnes, men viser legacy-plassholderen «Her kommer vedlikehold, hjem og familie» via `LegacyBridge`. Ingen funksjon. Rommet er parkert.                                | `web/src/routes/router.tsx`, `web/src/components/BottomNav.tsx`, `index.html` `HjemFamilieScreen`     |
| Budsjett: Gaver                | Kostnadsgruppen `gaver` finnes med posten `gaver` («Gaver») og en egen post `msszmus4yazn` («Gavepapir, kort og annet»). **Den felles posten for gavepapir, kort og bånd finnes altså allerede.**          | `web/src/types/budsjettfamilie.ts` `GROUP_TEMPLATES`; `data_nokler("budget/gaver")`                   |
| Faktisk gavekostnad            | Føres som `hendelser/{id}.fordelinger[]` med `plasseringId` = budsjettpost (`plasseringType: "budget"`). Den knyttes til en banktransaksjon, eller er manuell (`kilde: "manuell"`, for eksempel gavekort). | `web/src/types/forsoning.ts`, `web/src/domain/forsoning/fordeling.ts`, `ManuellRegistreringPanel.tsx` |
| Mellomværende (#95)            | Gaveutlegg som en annen har betalt, føres som faktisk kostnad på Gaver via manuell hendelse med `mellomvaerende`-kobling. Ingen avtaler er lagret ennå (noden finnes ikke).                                | `web/src/types/mellomvaerende.ts`, `web/src/domain/mellomvaerende/`                                   |
| Mottatte gaver                 | Inntektsposter `pengegaver` og `gavekort` (gruppe Annet). Er ikke en del av første skive.                                                                                                                  | `index.html` `INCOME_GROUP_TEMPLATE`                                                                  |
| Gangen                         | `MAKS_PUNKTER = 3`. Låst valg C: ingen økonomi i Gangen. Et gavepunkt kan bare være ikke-økonomisk («2 mangler gave») og er en egen beslutning.                                                            | `web/src/domain/gangen/dagensPunkter.ts`                                                              |
| Rules                          | `families/$familyId` har lese- og skrivetilgang for medlemmer. **En ny node krever ingen rules-endring og ingen rules-deploy.**                                                                            | `infra/firebase/database.rules.json`                                                                  |
| MCP                            | `data_les`, `data_nokler` og `data_skriv` er generiske på stier under familien. Nye noder blir lesbare uten MCP-endring. Skriving fra Work skjer bare på bestilling. Fra Claude-økten skrives det aldri.   | `mcp-server/src/data/`                                                                                |

Konklusjon: det finnes ingen gave- eller relasjonsfunksjon å gjenbruke som skjerm eller data. Økonomisiden, det vil si budsjettposter, hendelser og mellomværende, finnes og skal gjenbrukes uten å føres dobbelt.

## 2. Gjenbruk og prinsipper

- **Ingen dobbeltføring.**
  - Gavemodulen lagrer **aldri** brukt beløp. Faktisk kostnad er fortsatt hendelsenes fordeling på Gaver-postene.
  - Planlagt beløp per gave er bare plan.
  - Gavemodulen leser ikke årsbudsjettet i Økonomi (roadmap Gaver punkt 5, §7). Den tidligere sammenligningen med desemberbudsjettet er fjernet.
- **Gavepapir, kort og bånd** bruker den eksisterende posten `msszmus4yazn` og fordeles ikke på mottakere (26.07).
- **Kobling til faktisk kjøp** (senere skive) skjer som en referanse `hendelseId` på gaven. Det er samme mønster som kvittering ↔ transaksjon (`matchedTransactionId`), uten å endre hendelsen. Er gaven betalt av en annen, er det fortsatt mellomværende (#95) som fører kostnaden.
- **Felles register, ingen nye roller.** Registeret tilhører familien (`families/{familyId}`) og har ingen eier eller familierolle. Det bygges ikke noe multi-tenant-UI (CLAUDE.md).
- **Personopplysninger og skriving.** Navn, fødselsdato og notater om ekte personer lagres som familiens øvrige data.
  - Ingen automatisk oppretting eller import, og ingen produksjonsdata i utvikling eller test (bare emulator).
  - Konkrete brukerskrivinger skjer etter gjeldende autorisasjon: autoriserte familiemedlemmer via UI, og Work på konkret brukerbestilling.
  - Rapportering fra Claude-økten følger dagens regel: bare tellinger og utfall, aldri innhold.

## 3. Datakontrakt (implementert i S1)

Kontrakten følger det vedtatte grunnlaget (26.07, gjeninnført 31.10):

- Gruppene gir standardanledninger **og** gavebudsjett. Personen kan ha unntak.
- Anledningen registreres som utgangspunkt.
- Idéliste og gavehistorikk oppstår av seg selv.

Beløp lagres i øre. Tidspunkter er ISO-strenger. Ukjente felt bevares ved skriving. **Alle beløp er plan**: ingenting skrives til `budget`, `hendelser`, `transaksjoner`, `receipts` eller `rules`.

**RTDB-stabilitet (review 5731097785):**

- Firebase lagrer aldri `null`; feltet forsvinner. Budsjettvalget er derfor en diskriminert union med eksplisitt `type`, slik at «arv», «ikke satt» og et beløp (også 0) overlever en rundtur.
- Et manglende felt betyr alltid «arv». `false` og `0` er ekte valg.
- Datalaget avviser `null` før skriving, **rekursivt** gjennom objekter og arrays, med stien i feilen (review 5731352564). Eksplisitt `undefined` som hele verdien på en endringssti betyr sletting av akkurat det feltet.

Kildefilen er `web/src/types/gaver.ts`. Kort:

```ts
type AnledningsType = "jul" | "bursdag";
type FastBudsjett = { type: "ikke_satt" } | { type: "belop"; belopOre: number }; // ≥ 0
type Budsjettvalg = { type: "arv" } | FastBudsjett;

// families/{familyId}/relasjonsgrupper/{gruppeId}
// gruppeId ∈ "naer" | "utvidet" | "venner" | "andre" (fast i koden; visningsnavn
// nærmeste familie / utvidet familie / venner / andre)
{ standard: { jul?: { aktiv?: boolean; budsjett?: FastBudsjett }, bursdag?: … }, versjon }

// families/{familyId}/relasjoner/{personId}
{ navn, gruppe, fodselsdato?, notat?, arkivert?,
  unntak: { jul?: { aktiv?: boolean; budsjett?: Budsjettvalg }, bursdag?: … },
  versjon, opprettet, oppdatert }

// families/{familyId}/anledninger/{anledningId}
{ type: AnledningsType | "annen", aar, navn?,
  mottakere: { [personId]: { budsjett: FastBudsjett; fjernet?: string } },
  versjon, opprettet, oppdatert }

// families/{familyId}/gaver/{gaveId}
{ personId, anledningId?, tekst, status: "ide" | "kjopt" | "gitt",
  valgt?: true, planlagtOre?, kjopsdato?: "YYYY-MM-DD", versjon, opprettet, oppdatert }
```

`sisteSkriving` (en innholdsbasert skrive-ID) lagres i tillegg av datalaget, så en retry blir idempotent. `hendelseId` kommer først i en senere skive.

**Arv** (`effektivStandard` i `web/src/domain/gaver/gaver.ts`) går feltvis: personens unntak, deretter gruppens standard, deretter standarden.

- Standarden er at jul og bursdag er aktive og budsjettet ikke er satt.
- Ingen kronebeløp legges inn som standard.
- `{type: "arv"}` og et manglende felt arver begge.

**Anledningens identitet og opprettelse:**

- **Jul:** `anledningId = "jul-<år>"`. Én per år.
- **Bursdag:** `"bursdag-<personId>-<år>"`. Én per person og år.
- **Annen anledning:** en generert push-ID, så flere slike samme år har hver sin stabile identitet.
- **Opprettelse:** anledningen opprettes eksplisitt («Start juleplanlegging 2026»), før det finnes noen ideer eller gaver. Jul og bursdag skrives med create-if-absent (betinget REST-skriving på den deterministiske stien), så to enheter ikke kan lage duplikater.
- **Mottakere:** ved opprettelse fylles `mottakere` fra registeret, det vil si ikke-arkiverte personer med effektiv `aktiv`, sammen med effektivt budsjett.
  - Senere kan mottakere legges til og budsjettet endres **for denne anledningen**, uten å endre gruppen eller personen.
  - Personer som er lagt til i registeret etter oppstart, foreslås, men legges aldri til automatisk.
  - **Fjerning er myk** (`fjernet`): gavene beholdes og vises under «Fjernet fra årets liste» uten å telle i summene, og mottakeren kan legges tilbake med samme øyeblikksbilde.
- **Kontrakten låser ikke** framtidige bursdager eller ad hoc-anledninger. S1 bygger bare jul.

**Idéliste, historikk og status:**

- **Idéliste:** gaver med `status: "ide"`. Uten `anledningId` er de personens løpende idéliste, og med `anledningId` hører de til anledningen.
- **Historikk** oppstår av seg selv: gaver og mottakere på tidligere anledninger.
  - Arkivering eller redigering av en person endrer ikke tidligere anledninger. Mottakere og budsjett er et øyeblikksbilde, gaver refererer til en stabil `personId`, og personer slettes aldri.
  - Gruppebytte påvirker bare anledninger som opprettes senere.
- **«Mangler gave»** utledes: en mottaker på anledningen uten gave med `status` `kjopt` eller `gitt` og samme `anledningId`. En idé teller ikke som kjøpt.
- **Planlagt sum** er summen for valgte ideer (`valgt`), kjøpte og gitte gaver. Ideer som ikke er valgt, er alternativer og telles ikke, så flere ideer gir ikke en misvisende sum.

**Skriving** (`web/src/data/gaver.repository.ts`) skjer per post, aldri på hele noden. En endring (`endrePost`) er en versjonsbetinget REST-skriving på postens egen sti (`web/src/data/versjonertPost.ts`, #20 ordre 7013713991). En oppretting er én transaksjon på stien:

- **Versjonsvakt:** kalleren sender versjonen brukeren så. Avviker serverens versjon, avbrytes skrivingen med `EndretAvAndre`. UI-et beholder utkastet og lar brukeren lagre sin versjon likevel eller forkaste den.
- **Fersk serververdi i eksportform:** posten leses fersk fra serveren (`format=export`, med prioriteter og ETag), aldri fra SDK-cachen.
  - Konflikt, egen retry og en slettet post er stopp. De sender ingen skriving, så ingenting endres, heller ikke prioriteter.
  - En slettet post gjenopprettes aldri. Unntaket er en gruppe som lagres første gang (`nyHvisMangler`).
  - En faktisk endring sendes som PUT av posten i eksportform med `if-match`. Bare feltene i endringen, `versjon`, `oppdatert` og `sisteSkriving` endres. Prioriteter på posten, på nøstede objekter og på blader står, og det samme gjør ukjente felt.
  - En samtidig endring (også bare en prioritet) gir en ny runde mot fersk lesing.
- **Frist og innlogging:** hele forsøket har én frist og er bundet til innloggingen som startet det.
  - Ble ingenting sendt, er utfallet «ikke lagret» (`EndringIkkeLagret`).
  - Ble skrivingen sendt uten svar, er utfallet ukjent (`UkjentSkriveUtfall`). Et mislykket nytt forsøk avgjør aldri et tidligere ukjent forsøk.
  - Stopper et nytt forsøk på konflikt, slettet post eller ukjent status, sier feilen både at posten er endret, og at det forrige forsøket fortsatt er uavklart (`EndretAvAndre.tidligereUkjent`).
  - Hva som er uavklart, holdes per familie og poststi (review 5980273065). Et innloggingsbytte avklarer ingenting.
- **Idempotent retry:** samme endring fra samme grunnlag gir «allerede», ikke konflikt.
- **Oppretting** er create-if-absent (`opprettPost`, #20 ordre 7021325054), og en eksisterende post overskrives aldri.
  - Posten leses fersk i eksportform med ETag. Finnes den, returneres den lagrede verdien, og ingenting sendes. Prioriteter, ukjente felt og glisne nøkler står.
  - Mangler den, sendes én PUT med `if-match` mot den tomme stien. En samtidig oppretting gir 412, og da leses og brukes vinneren.
  - Frist, innlogging og utfall er de samme som for endringer: «ikke lagret», «ukjent», og uavklarte forsøk per familie og poststi.
  - **Registrering i to steg:** anledningen leses og skrives først når gaven er bekreftet lagret. Får anledningen et ukjent utfall, sier UI-et «Gaven er lagret. Vi vet ikke om bursdagen ble lagret.» «Fullfør bursdag» oppretter den bare hvis den mangler.
  - **Hele registreringen hører til innloggingen den startet i** (review 5984223179). Byttes innloggingen mellom stegene, sendes ingenting mer, og en bekreftet gave forblir bekreftet.
  - **Forsøket fryses ved første sending** (`lagRegistrering`): gaven, bursdagen med budsjettøyeblikksbildet og innloggingen.
    - Er utfallet ukjent eller bursdagen gjenstår, sender «Lagre» og «Fullfør bursdag» nøyaktig det samme forsøket. Det gjelder også når skjemaet eller registeret er endret.
    - Endringer i skjemaet blir stående som utkast. Kommer svaret sent, vises det at gaven er registrert slik den først ble sendt, og utkastet står.
    - Det frosne forsøket beholdes så lenge et tidligere utfall er uavklart. Det gjelder også ved konflikt med `tidligereUkjent` og ved stopp etter byttet innlogging (review 5984516377). Gjentatte klikk bygger aldri et nytt forsøk.
    - Et endret utkast står også når et sent svar gir delvis registrering og bursdagen så fullføres.
  - **Returverdien** (`Opprettelse.lagret`) er serverens bekreftede svar, altså verdien slik RTDB lagret den. Listeindekser bevares.
  - `jul-<år>`: retry og en annen enhet får den lagrede anledningen, aldri en reset.
  - Ny person eller gave fra et skjema lagrer en innholdsbasert skrive-ID. En retry godtas bare når den lagrede posten er **nøyaktig** denne opprettingen og uendret siden.
  - Er posten endret, enten av en annen enhet eller fordi utkastet er endret, gir det konflikt, og utkastet beholdes. Fersk versjon adopteres aldri automatisk; «Lagre min versjon likevel» er en eksplisitt endring mot den lagrede versjonen (review 5731352564 P1).
- **Bare feltene skjemaet eier, patches** (`domain/gaver/endringer.ts`), for eksempel `unntak/jul/aktiv`, `…/budsjett/type`, `…/budsjett/belopOre`, og bare `fjernet` ved gjenoppretting. Ukjente felt og underfelt bevares, og «arv» sletter bare de kjente feltene.
- Ingen ferdigmelding vises før lagringen er bekreftet.
- **Utkast eies av siden, ikke av raden** (review 5731615381):
  - Åpne skjemaer og utkastene i dem ligger i et utkastlager på `GaverView`-nivå (`features/.../gaver/utkast.ts`), sammen med det opprinnelige grunnlaget.
  - Flytter et abonnement raden, for eksempel ved gruppebytte eller når en gave flyttes mellom lister, henter raden på det nye stedet samme utkast.
  - Forsvinner raden, for eksempel fordi mottakeren er fjernet eller personen arkivert, vises utkastet under «Ulagrede utkast». Der velger brukeren selv å lagre (mot opprinnelig versjon) eller forkaste. Ingenting gjenopprettes eller flyttes automatisk.
  - Begge fanene er montert, så fanebytte beholder åpne utkast.

Modulen ligger i `domain/gaver`, `data/gaver.repository.ts`, `hooks/useGaver.ts` og `features/hverdagsflyt/familie/` innenfor dagens modulgrenser.

## 4. Første nyttige skive (S1): julegaver 2026

Plassering: `/hjem-familie/gaver` blir første React-innhold i Hjem & familie, og erstatter plassholderen bare for denne delen. Resten av rommet forblir parkert.

**Inn:**

1. **Personregister:** legg til, rediger og arkiver personer (navn, gruppe, valgfri fødselsdato og notat), gruppert etter gruppe.
2. **Gruppestandard for jul:** aktiv og planlagt budsjett per mottaker, per gruppe. Personunntak overstyrer det samme for én person.
3. **Start juleplanlegging 2026:** oppretter `jul-2026` med mottakere og budsjett fra arven. Mottakere kan legges til eller fjernes for i år.
4. **Per mottaker:** ideer (også personens løpende idéliste) og gaver med status idé → kjøpt → gitt, og valgfritt planlagt beløp.
5. **Juleoversikt:**
   - mottakere, hvem som mangler gave og hvem som er ferdig;
   - planlagt budsjett mot sum planlagt per gave;
   - ~~til sammenligning, desemberbudsjettet for Gaver-postene~~ — fjernet i roadmap Gaver punkt 5 (§7).

   Det vises ingen faktisk kostnad før hendelseskoblingen finnes.

6. **Tester:**
   - enhetstester av ren domenelogikk (arv og unntak, opprettelse av mottakere, mangler/ferdig, summer, at historikk står seg når en person arkiveres, redigeres eller bytter gruppe);
   - emulatortest av repository (create-if-absent for `jul-2026`, per-post-skriving, ukjente felt bevares);
   - én e2e-flyt mot emulatoren.

**Senere skiver, ikke i S1:**

- bursdag og andre anledninger i UI, selv om kontrakten bærer dem;
- påminnelser og Gangen-punkt;
- kobling til faktisk kostnad (`hendelseId`);
- egne historikkvisninger;
- ~~statusen «pakket»~~: implementert i #20 ordre 7005959850, se §7;
- MCP-verktøy;
- mottatte gaver.

## 5. Gjenværende avklaring

Det tidligere vedtatte grunnlaget er ivaretatt i kontrakten. Plassering, status og når hendelseskoblingen kommer, er tekniske og reversible valg, og ble avgjort i review 5730949528. Det er **ingen gjenværende produktspørsmål** til Helen før et implementeringsoppdrag.

Én standard er valgt fordi grunnlaget ikke sier det eksplisitt, og den kan endres i UI uten datatap: uten lagret gruppeinnstilling er jul og bursdag aktive for alle fire gruppene, og budsjettet er ikke satt.

Ingenting krever IAM, rules, billing eller driftssteg.

## 6. Skive: helårsoversikt og etterregistrering (roadmap Gaver punkt 2, #20)

Fanen **«Året {år}»** i `/hjem-familie/gaver` viser per person bursdag, jul, samlet gaveverdi og gjenstående rom mot personens eget gavebudsjett, og lar brukeren eksplisitt registrere en gave som allerede er kjøpt eller gitt. Logikken er `helaarsoversikt` i `web/src/domain/gaver/helaar.ts`.

**Kontrakten gjenbrukes; den eneste nye verdien er valgfri `kjopsdato` på en gave.**

- **År og anledning** avgjøres bare av `anledningId` (`jul-<år>`, `bursdag-<personId>-<år>`), aldri av `kjopsdato`. En bursdagsgave kjøpt i desember i fjor teller i år, og en julegave kjøpt i januar teller i fjor.
- **Bursdag** er anledningen `bursdag-<personId>-<år>` fra §3. Den opprettes create-if-absent først når brukeren registrerer en bursdagsgave, med budsjettet fra arven som øyeblikksbilde. Finnes den fra før, brukes den lagrede uendret, også når to enheter registrerer samtidig.
- **Rekkefølge ved registrering** (`registrerGaveOgAnledning`, review 5820769716): **gaven først**, deretter bursdagen. Begge er create-if-absent; RTDB har ingen betinget skriving over to stier.
  - Gavefeil eller konflikt, for eksempel en retry med endret mottaker på samme gave-id, skriver ingenting. Ingen tom bursdag med låst budsjett blir liggende for senere registreringer.
  - Feiler bursdagssteget, er gaven lagret og teller i oversikten med personens gjeldende budsjett. Datalaget kaster da `AnledningGjenstar` (review 5821211956). Registreringsskjemaet viser «Gaven er lagret. Bursdagen gjenstår.» og tilbyr bare «Fullfør bursdag», aldri en ny registrering med ny gave-id, så samme gave telles ikke to ganger. Lukkes skjemaet, kan bursdagen fullføres fra personens kort i oversikten.
  - En bursdag finnes derfor aldri uten en registrert gave.
- **Jul**: en registrert julegave legges på `jul-<år>`. Juleplanen opprettes ikke herfra, og jul kan bare velges når den er startet.
- **Budsjett per anledning:**
  - når anledningen finnes: øyeblikksbildet på den, som i juleplanen;
  - ellers: `effektivStandard` (personunntak, deretter gruppe, deretter standard).
- **Bursdagsbudsjettet** kan settes under «Personer», både som gruppens standard og som personens eget valg. Det bruker samme felt og arv som jul (`standard/bursdag/budsjett`, `unntak/bursdag/budsjett`), og bare budsjettfeltene patches. Per bursdag kan det endres med den eksisterende versjonerte mottakerbudsjett-skrivingen.
- **Manglende budsjett** for en anledning som er med, gir **ukjent** budsjett og rom for året, aldri 0. Eksplisitt 0 kr er et ekte budsjett.
- **Gaveverdi** er beløpene for gaver i planen (valgt idé, kjøpt, gitt), som i juleoversikten. Gaver uten beløp telles for seg.
- **Ingen** automatisk gaveoppretting, migrering, økonomipostering eller sletting. Årsbudsjettkoblingen ble fjernet i neste skive (§7).

## 7. Skive: ingen kobling til årsbudsjettet (roadmap Gaver punkt 5, #20)

Helen ønsket at gavemodulen foreløpig ikke skal sammenligne mot årsbudsjettet i Økonomi.

- **Fjernet:**
  - sammenligningen «Fra budsjettet i Økonomi, desember» i juleoversikten;
  - `desemberSammenligning` i domenet;
  - abonnementet på `budget` i `useGaver`. Gavesiden venter dermed ikke lenger på økonomibudsjettet før den vises.
- **Beholdt:** gavebudsjettet fra personer, grupper og lagrede anledninger i juleplanen og årsoversikten, sammen med registrering, historikk og kjøpsdato som er adskilt fra anledning og år.
- **Urørt:** årsbudsjettdata og `budsjettfamilie.repository` brukes som før av Økonomi.
- **Ingen** datamigrering, økonomipostering eller endring av IAM eller rules.

## 7. Skive: status «Pakket» (#20, ordre 7005959850)

**Status:**
- Klargjort i PR #187 som **forberedelse**, med valget av (review 5973381911). Publisert av.
- Aktiveringen (`PAKKET_AKTIVERT = true`, ordre #20 7038853728) er levert i #192. Publisert 29.12 med Hosting [52564600008](https://github.com/hnasselqvist-netizen/familieapp/actions/runs/52564600008) på `c4c9ba554341030a7a45fae204ba427977535877` etter fire grønne main-CI-jobber. Offentlig skrivefri kontroll bekreftet `assets/index-DSSyjUTI.js` og aktivt statusvalg. Hosting-versjon `41855f5f4561b3c5`.
- Ingen ekte bruk. Trinn, testing, eldre faner og rollback står i [`docs/drift/gaver-pakket-utrulling.md`](../drift/gaver-pakket-utrulling.md).

- **Kontrakt:** `GaveStatus` er `ide | kjopt | pakket | gitt`. Rekkefølgen i statusvalg (`STATUS_TEKST`, `statusValg`) er Idé, Kjøpt, Pakket, Gitt. Det finnes ingen egen pakket-markering ved siden av statusen.
- **Semantikk:** Pakket teller som kjøpt (`erKjopt`, «Ferdig», ikke «Mangler gave») og i planen (`iPlanen`), med nøyaktig samme beløpssemantikk som Kjøpt i juleplanen og helårsoversikten. Pakket er ikke Gitt. «valgt» gjelder bare en idé.
- **Bryter** `PAKKET_AKTIVERT` (`domain/gaver/statusAktivering.ts`). Den er `true` i aktiveringscommiten. Valget styres av den rene `kanVelgeStatusMed`. Rollback-modus (`false`):
  - Pakket tilbys ikke i noe statusvalg, og hook-handlingene avviser den før skriving.
  - En gave som allerede er pakket, vises riktig, kan endres bort og kan lagres med uendret status.
  - Rollback er å revertere aktiveringscommiten, aldri forberedelsen.
- **Skriving:** samme feltpresise, versjonsbetingede `endrePost`, nå med `gaveVakt` (samme versjon OG kjent status). Ukjente felt, beløp, anledning og kjøpsdato står. En gammel versjon gir konflikt. En slettet gave gjenopprettes ikke. Retry gir «allerede».
- **Ingen** automatisk overgang, migrering, økonomikobling eller endring av gavebudsjett. Gruppesortering, personunntak, anledning/år og kjøpsdatoens informasjonsrolle er uendret.
- **Tester:**
  - domene: `gaver.test.ts`, `helaar.test.ts`, `endringer.test.ts`;
  - parser: `gaver.repository.test.ts`;
  - emulator: `gaver.repository.integration.test.ts`;
  - hook: `useGaver.pakketAktivert.test.tsx` (aktivert, ekte bryter) og `useGaver.test.tsx` (rollback-blokk, bryteren av);
  - UI: `Gaver.pakketAktivert.test.tsx` (aktivert, ekte bryter) og `Gaver.test.tsx` (rollback-blokk, bryteren av);
  - e2e på 390 px: `e2e-skriving/gaver-pakket.spec.ts`.
