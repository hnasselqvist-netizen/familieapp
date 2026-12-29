/**
 * Dagligvaredetaljer fra Trumf (#59, ordre 8194721005): handleturer med
 * beskrivende varelinjer, lagret i `families/{familyId}/dagligvarehandler`.
 *
 * Egen node, IKKE `receipts`: en handletur skal være ren beskrivelse og
 * aldri gå inn i kvitteringsinnboksen, matcheren eller `kobleKvittering`
 * (som oppretter og endrer hendelser og fordelinger). Koblingen til
 * bankposten er derfor bare et beskrivende samband: ingen transaksjon,
 * hendelse, kvittering, fordeling, regel eller budsjettpost endres.
 */
import type { Varelinje } from "./forsoning";

/** Formatet Dot/Kontrolltårnet produserer (én bunke). */
export const DAGLIGVARE_FORMAT = "hverdagsflyt.dagligvarer.v1";

/** Én linje slik den kommer inn i bunken (penger i heltallsøre). */
export interface TrumfLinjeInn {
  tekst: string;
  originaltekst?: string;
  art?: Varelinje["art"];
  mengde?: number;
  enhet?: string;
  enhetsprisOre?: number;
  /** Linjebeløp FØR rabatt, med fortegn (negativt = pant/retur-trekk). */
  belopOre?: number;
  /** Rabatt (≥ 0), trekkes én gang. */
  rabattOre?: number;
}

/** Én kvittering slik den kommer inn i bunken. */
export interface TrumfKvitteringInn {
  /** Stabil kilde-ID fra Trumf. Idempotensnøkkel. */
  kildeId: string;
  /** Butikkens navn slik Trumf viser det, f.eks. «KIWI Storgata». */
  butikk: string;
  /** Kjeden, f.eks. «KIWI». */
  kjede: string;
  /** Kjøpsdato `YYYY-MM-DD`. */
  dato: string;
  /** Kvitteringens total i øre. */
  totalOre: number;
  linjer: TrumfLinjeInn[];
}

/** Hvorfor betalingen ikke er koblet automatisk. */
export type UavklartGrunn =
  /** Ingen utgående bankpost med samme beløp, kjede/butikk og dato. */
  | "ingen_kandidat"
  /** Mer enn én bankpost passer. */
  | "flere_kandidater"
  /** Bankposten er allerede brukt av en annen handletur. */
  | "bankpost_brukt"
  /** Bankposten har allerede en kvittering. */
  | "eksisterende_kvittering"
  /** Bankposten er ikke ferdig plassert, eller ikke ført på Dagligvarer. */
  | "ikke_dagligvarer"
  /** Bankposten er delt mellom Dagligvarer og andre poster. */
  | "delt_post"
  /** Bankposten kan like gjerne høre til en annen kvittering. */
  | "flere_kvitteringer"
  /** Ingen linjer, eller noen linjer mangler beløp. */
  | "ufullstendige_linjer"
  /** Linjesummen (netto etter rabatt) stemmer ikke med totalen. */
  | "linjesum_avvik";

export type HandleturBetaling =
  | {
      status: "koblet";
      /** Beskrivende samband: bankposten handleturen hører til. */
      transaksjonId: string;
      hendelseId: string;
      plasseringId: string;
      plasseringNavn: string;
    }
  | { status: "uavklart"; grunn: UavklartGrunn };

/** En lagret handletur (`dagligvarehandler/{nokkel}`). */
export interface Handletur {
  kilde: "trumf";
  kildeId: string;
  butikk: string;
  kjede: string;
  dato: string;
  totalOre: number;
  varelinjer: Varelinje[];
  /** Innholdsbasert id for importert innhold: lik id = identisk gjentakelse. */
  innholdId: string;
  betaling: HandleturBetaling;
  importert: string;
}
