/**
 * Dagligvaredetaljer fra Trumf (#59, ordre 8194721005). Rene funksjoner:
 * tolking av en bunke, koblingsforslag mot bankposten og planlegging av
 * én samlet lagring. Kontrakten står i `@app-types/dagligvarer`.
 *
 * Ingenting her skriver eller endrer økonomi: transaksjoner, hendelser,
 * kvitteringer, fordelinger, regler og budsjett leses bare. Koblingen er et
 * beskrivende samband på handleturen, og Dagligvarer-summen er uendret.
 */
import type { BudsjettGruppe } from "@app-types/budsjettfamilie";
import {
  DAGLIGVARE_FORMAT,
  type Handletur,
  type HandleturBetaling,
  type TrumfKvitteringInn,
  type TrumfLinjeInn,
  type UavklartGrunn,
} from "@app-types/dagligvarer";
import type {
  HendelseRecord,
  KvitteringRecord,
  TransaksjonRecord,
  Varelinje,
} from "@app-types/forsoning";
import { budsjettpostMatcherId } from "../budsjettfamilie/budsjettfamilie";
import { advarsler, summer, type Advarsel, type Varelinjesummer } from "./varelinjer";

type Raa = Record<string, unknown>;
const erObjekt = (v: unknown): v is Raa => !!v && typeof v === "object" && !Array.isArray(v);
const heltall = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);
/**
 * Største beløp (øre, absoluttverdi) i en bunke: 100 mill. kr. Langt innenfor
 * `Number.MAX_SAFE_INTEGER`, også summert over mange linjer.
 */
export const MAKS_ORE = 10_000_000_000;
/** Et sikkert heltall i øre innenfor `MAKS_ORE`. */
const ore = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && Math.abs(v) <= MAKS_ORE;
/** Lengste kilde-ID. Holder nøkkelen godt under RTDBs 768 byte også ved full koding. */
export const MAKS_KILDEID = 60;
const ikkeTom = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
const ARTER = new Set(["vare", "pant", "retur", "justering"]);

// ── Tolking av bunken ────────────────────────────────────────────────────

export interface BunkeFeil {
  /** Plass i bunken (0-basert), eller `null` for feil i selve bunken. */
  indeks: number | null;
  kildeId?: string;
  melding: string;
}

export interface TolketBunke {
  kvitteringer: TrumfKvitteringInn[];
  feil: BunkeFeil[];
}

const gyldigDato = (d: unknown): d is string => {
  if (typeof d !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const t = new Date(`${d}T00:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d;
};

function tolkLinje(raw: unknown, i: number): TrumfLinjeInn | string {
  if (!erObjekt(raw)) return `linje ${i + 1} er ikke et objekt`;
  if (!ikkeTom(raw.tekst)) return `linje ${i + 1} mangler tekst`;
  const l: TrumfLinjeInn = { tekst: raw.tekst.trim() };
  if (raw.art !== undefined) {
    if (typeof raw.art !== "string" || !ARTER.has(raw.art)) return `linje ${i + 1} har ukjent art`;
    l.art = raw.art as TrumfLinjeInn["art"];
  }
  if (raw.originaltekst !== undefined) {
    if (!ikkeTom(raw.originaltekst)) return `linje ${i + 1} har ugyldig originaltekst`;
    l.originaltekst = raw.originaltekst;
  }
  if (raw.mengde !== undefined) {
    if (typeof raw.mengde !== "number" || !Number.isFinite(raw.mengde) || raw.mengde < 0)
      return `linje ${i + 1} har ugyldig mengde`;
    l.mengde = raw.mengde;
  }
  if (raw.enhet !== undefined) {
    if (!ikkeTom(raw.enhet)) return `linje ${i + 1} har ugyldig enhet`;
    l.enhet = raw.enhet;
  }
  if (raw.enhetsprisOre !== undefined) {
    if (!ore(raw.enhetsprisOre) || raw.enhetsprisOre < 0)
      return `linje ${i + 1} har ugyldig enhetspris`;
    l.enhetsprisOre = raw.enhetsprisOre;
  }
  if (raw.belopOre !== undefined) {
    if (!ore(raw.belopOre)) return `linje ${i + 1} har ugyldig beløp`;
    l.belopOre = raw.belopOre;
  }
  if (raw.rabattOre !== undefined) {
    if (!ore(raw.rabattOre) || raw.rabattOre < 0) return `linje ${i + 1} har ugyldig rabatt`;
    l.rabattOre = raw.rabattOre;
  }
  return l;
}

function tolkKvittering(raw: unknown): TrumfKvitteringInn | string {
  if (!erObjekt(raw)) return "kvitteringen er ikke et objekt";
  if (!ikkeTom(raw.kildeId)) return "kildeId mangler";
  if (raw.kildeId.trim().length > MAKS_KILDEID) return `kildeId er lengre enn ${MAKS_KILDEID} tegn`;
  if (!ikkeTom(raw.butikk)) return "butikk mangler";
  if (!ikkeTom(raw.kjede)) return "kjede mangler";
  if (!gyldigDato(raw.dato)) return "dato må være YYYY-MM-DD";
  if (!ore(raw.totalOre)) return "totalOre må være et sikkert heltall i øre";
  if (!Array.isArray(raw.linjer)) return "linjer mangler";
  const linjer: TrumfLinjeInn[] = [];
  for (const [i, l] of raw.linjer.entries()) {
    const t = tolkLinje(l, i);
    if (typeof t === "string") return t;
    linjer.push(t);
  }
  return {
    kildeId: raw.kildeId.trim(),
    butikk: raw.butikk.trim(),
    kjede: raw.kjede.trim(),
    dato: raw.dato,
    totalOre: raw.totalOre,
    linjer,
  };
}

/**
 * Tolker en bunke. En ugyldig kvittering tas ut med en feilmelding; de
 * gyldige kan fortsatt forhåndsvises og lagres. To kvitteringer med samme
 * kildeId i én bunke er begge ugyldige (ingen gjetting om hvilken som gjelder).
 */
export function tolkBunke(raw: unknown): TolketBunke {
  if (!erObjekt(raw)) {
    return { kvitteringer: [], feil: [{ indeks: null, melding: "Bunken er ikke et objekt." }] };
  }
  if (raw.format !== DAGLIGVARE_FORMAT) {
    return {
      kvitteringer: [],
      feil: [{ indeks: null, melding: `Ukjent format (forventet «${DAGLIGVARE_FORMAT}»).` }],
    };
  }
  if (raw.kilde !== "trumf") {
    return { kvitteringer: [], feil: [{ indeks: null, melding: "Kilden må være «trumf»." }] };
  }
  if (!Array.isArray(raw.kvitteringer)) {
    return { kvitteringer: [], feil: [{ indeks: null, melding: "kvitteringer mangler." }] };
  }
  const tolket = raw.kvitteringer.map(tolkKvittering);
  const antall = new Map<string, number>();
  for (const t of tolket)
    if (typeof t !== "string") antall.set(t.kildeId, (antall.get(t.kildeId) ?? 0) + 1);
  const kvitteringer: TrumfKvitteringInn[] = [];
  const feil: BunkeFeil[] = [];
  tolket.forEach((t, indeks) => {
    if (typeof t === "string") {
      const r = raw.kvitteringer as unknown[];
      const id =
        erObjekt(r[indeks]) && ikkeTom((r[indeks] as Raa).kildeId)
          ? String((r[indeks] as Raa).kildeId)
          : undefined;
      feil.push({ indeks, ...(id ? { kildeId: id } : {}), melding: t });
    } else if ((antall.get(t.kildeId) ?? 0) > 1) {
      feil.push({
        indeks,
        kildeId: t.kildeId,
        melding: "samme kildeId finnes flere ganger i bunken",
      });
    } else kvitteringer.push(t);
  });
  return { kvitteringer, feil };
}

// ── Varelinjer og innholds-id ────────────────────────────────────────────

/** Linjene i `Varelinje`-kontrakten, med stabil id etter plass i kvitteringen. */
export function tilVarelinjer(k: TrumfKvitteringInn): Varelinje[] {
  return k.linjer.map((l, i) => {
    const v: Varelinje = { id: `l${i + 1}`, art: l.art ?? "vare", tekst: l.tekst };
    if (l.originaltekst !== undefined) v.originaltekst = l.originaltekst;
    if (l.mengde !== undefined) v.mengde = l.mengde;
    if (l.enhet !== undefined) v.enhet = l.enhet;
    if (l.enhetsprisOre !== undefined) v.enhetsprisOre = l.enhetsprisOre;
    if (l.belopOre !== undefined) v.belopOre = l.belopOre;
    if (l.rabattOre !== undefined) v.rabattOre = l.rabattOre;
    return v;
  });
}

function stabil(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stabil).join(",")}]`;
  if (erObjekt(v))
    return `{${Object.keys(v)
      .filter((k) => v[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stabil(v[k])}`)
      .join(",")}}`;
  return JSON.stringify(v);
}

/** FNV-1a 32-bit to ganger → 16 heksadesimale tegn. */
function hash(t: string): string {
  const en = (start: number) => {
    let h = start;
    for (let i = 0; i < t.length; i++) {
      h ^= t.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(16).padStart(8, "0");
  };
  return en(0x811c9dc5) + en(0x01000193);
}

/** Innholds-id for den importerte kvitteringen: identisk innhold = samme id. */
export const innholdId = (k: TrumfKvitteringInn): string =>
  hash(
    stabil({
      kildeId: k.kildeId,
      butikk: k.butikk,
      kjede: k.kjede,
      dato: k.dato,
      totalOre: k.totalOre,
      varelinjer: tilVarelinjer(k),
    }),
  );

/**
 * RTDB-nøkkelen for en kilde-ID. Entydig (injektiv): `A–Z a–z 0–9 _ -` står
 * som de er, og alle andre tegn skrives som `~XX` per UTF-8-byte (`~` selv
 * blir `~7E`). To ulike kilde-ID-er gir derfor aldri samme nøkkel, og
 * nøkkelen inneholder aldri `.#$[]/` eller kontrolltegn.
 */
export function handleturNokkel(kildeId: string): string {
  let ut = "trumf-";
  for (const tegn of kildeId) {
    if (/^[A-Za-z0-9_-]$/.test(tegn)) ut += tegn;
    else
      for (const b of new TextEncoder().encode(tegn))
        ut += `~${b.toString(16).toUpperCase().padStart(2, "0")}`;
  }
  return ut;
}

export interface HandleturSummer extends Varelinjesummer {
  advarsler: Advarsel[];
}

/** Linjesum mot kvitteringstotalen (rabatt trukket én gang), med avvik. */
export function summerHandletur(linjer: readonly Varelinje[], totalOre: number): HandleturSummer {
  return { ...summer(linjer, totalOre / 100), advarsler: advarsler(linjer, totalOre / 100) };
}

// ── Kobling mot bankposten ───────────────────────────────────────────────

export interface Bankgrunnlag {
  transaksjoner: readonly TransaksjonRecord[];
  hendelser: readonly HendelseRecord[];
  receipts: readonly KvitteringRecord[];
}

const normaliser = (t: string): string =>
  t
    .toUpperCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Z0-9ÆØÅ]+/g, " ")
    .trim();

const ord = (t: string): string[] => normaliser(t).split(" ").filter(Boolean);

/** Kjeden står som et helt ord (eller ordsekvens) i bankteksten. */
export function kjedeMatcher(bankTekst: string, kjede: string): boolean {
  const b = ` ${normaliser(bankTekst)} `;
  const k = normaliser(kjede);
  return k !== "" && b.includes(` ${k} `);
}

/** Alle ord i butikknavnet står i bankteksten (samme butikk, ikke bare kjede). */
export function butikkMatcher(bankTekst: string, butikk: string): boolean {
  const b = new Set(ord(bankTekst));
  const o = ord(butikk);
  return o.length > 0 && o.every((w) => b.has(w));
}

const DAG_MS = 86_400_000;
/** Bokføringsdato minus kjøpsdato i hele dager. */
function dagerEtter(kjop: string, bokfort: string): number | null {
  const a = Date.parse(`${kjop}T00:00:00Z`);
  const b = Date.parse(`${(bokfort ?? "").slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return Math.round((b - a) / DAG_MS);
}

/**
 * Utgående bankposter med identisk beløp i øre og samsvarende kjede, bokført
 * 0–3 dager etter kjøpet. Dag 4 krever samsvarende butikk, ikke bare kjede.
 * Ignorerte poster er aldri kandidater.
 */
export function finnKandidater(
  k: TrumfKvitteringInn,
  transaksjoner: readonly TransaksjonRecord[],
): TransaksjonRecord[] {
  return transaksjoner.filter((t) => {
    if (!t || t.retning !== "ut" || t.status === "ignorert") return false;
    if (typeof t.belop !== "number" || Math.round(t.belop * 100) !== k.totalOre) return false;
    const d = dagerEtter(k.dato, t.dato);
    if (d === null || d < 0 || d > 4) return false;
    if (!kjedeMatcher(t.tekst ?? "", k.kjede)) return false;
    return d < 4 || butikkMatcher(t.tekst ?? "", k.butikk);
  });
}

/** Budsjettpostene som heter «Dagligvarer» (navnet trimmet, uten hensyn til store bokstaver). */
export function dagligvarePoster(budgetGroups: readonly BudsjettGruppe[]) {
  return budgetGroups.flatMap((g) =>
    (g.items ?? []).filter((p) => p && normaliser(p.name ?? "") === "DAGLIGVARER"),
  );
}

const uavklart = (grunn: UavklartGrunn): HandleturBetaling => ({ status: "uavklart", grunn });

/**
 * Koblingsforslag for én kvittering. Koblet bare når nøyaktig én kandidat
 * finnes, den ikke er brukt av en annen handletur, ingen annen kvittering
 * like gjerne kan høre til den (`omstridte`), ingen kvittering allerede
 * hører til den, og hele den matchede posten er bekreftet ført på
 * Dagligvarer (ferdig hendelse, alle fordelinger på Dagligvarer, summen lik
 * bankbeløpet). Ellers «Betaling uavklart» med grunn. Ingen ny bankpost.
 */
export function vurderBetaling(
  k: TrumfKvitteringInn,
  grunnlag: Bankgrunnlag,
  budgetGroups: readonly BudsjettGruppe[],
  brukte: ReadonlySet<string>,
  omstridte: ReadonlySet<string> = new Set(),
): HandleturBetaling {
  const kandidater = finnKandidater(k, grunnlag.transaksjoner);
  if (kandidater.length === 0) return uavklart("ingen_kandidat");
  if (kandidater.length > 1) return uavklart("flere_kandidater");
  const t = kandidater[0]!;
  if (brukte.has(t.id)) return uavklart("bankpost_brukt");
  if (omstridte.has(t.id)) return uavklart("flere_kvitteringer");
  const hendelse = grunnlag.hendelser.find((h) => h && h.transaksjonId === t.id);
  const harKvittering =
    !!hendelse?.receiptId ||
    grunnlag.receipts.some(
      (r) =>
        r &&
        !r.forkastet &&
        (r.transactionId === t.id ||
          r.suggestedTransactionId === t.id ||
          (!!hendelse && r.hendelseId === hendelse.id)),
    );
  if (harKvittering) return uavklart("eksisterende_kvittering");
  if (!hendelse || hendelse.status !== "ferdig") return uavklart("ikke_dagligvarer");
  const poster = dagligvarePoster(budgetGroups);
  const paaDagligvarer = (id: string) => poster.some((p) => budsjettpostMatcherId(p, id));
  const fordelinger = hendelse.fordelinger ?? [];
  const dv = fordelinger.filter((f) => f && paaDagligvarer(f.plasseringId));
  if (dv.length === 0) return uavklart("ikke_dagligvarer");
  if (dv.length !== fordelinger.length) return uavklart("delt_post");
  const sumOre = Math.round(dv.reduce((s, f) => s + (f.belop ?? 0), 0) * 100);
  if (sumOre !== k.totalOre) return uavklart("delt_post");
  const foerste = dv[0]!;
  if (dv.some((f) => f.plasseringId !== foerste.plasseringId)) return uavklart("delt_post");
  return {
    status: "koblet",
    transaksjonId: t.id,
    hendelseId: hendelse.id,
    plasseringId: foerste.plasseringId,
    plasseringNavn: foerste.plasseringNavn,
  };
}

/**
 * Linjene er fullstendige og avstemt mot totalen: minst én linje, alle med
 * beløp, og linjesummen (netto etter rabatt) lik totalen. Ellers grunnen.
 * Mengde × enhetspris som ikke stemmer, er bare informasjon og stopper ikke.
 */
export function linjeavstemming(s: Varelinjesummer & { antall: number }): UavklartGrunn | null {
  if (s.antall === 0 || s.utenBelop > 0) return "ufullstendige_linjer";
  if (s.differanseOre !== 0) return "linjesum_avvik";
  return null;
}

// ── Planlegging av én samlet lagring ─────────────────────────────────────

export type ImportUtfall =
  /** Ny handletur som lagres. */
  | "ny"
  /** Identisk gjentakelse: ingenting skrives. */
  | "allerede"
  /** Samme kildeId er lagret med annet innhold: ingenting overskrives. */
  | "konflikt";

export interface ImportRad {
  kildeId: string;
  nokkel: string;
  utfall: ImportUtfall;
  /** Handleturen slik den lagres (ved «ny») eller ble foreslått. */
  handletur: Handletur;
  summer: HandleturSummer;
}

export interface ImportPlan {
  rader: ImportRad[];
  /** Det som skal skrives: nøkkel → handletur, bare for «ny». */
  skriv: Record<string, Handletur>;
}

/** Bankpostene eksisterende handleturer allerede er koblet til. */
function brukteBankposter(eksisterende: Readonly<Record<string, unknown>>): Set<string> {
  const ut = new Set<string>();
  for (const v of Object.values(eksisterende)) {
    if (!erObjekt(v) || !erObjekt(v.betaling)) continue;
    const b = v.betaling;
    if (b.status === "koblet" && typeof b.transaksjonId === "string") ut.add(b.transaksjonId);
  }
  return ut;
}

/**
 * Bankposter som er kandidat for mer enn én kvittering: de nye i bunken
 * (uansett linjer) og lagrede handleturer med uavklart betaling.
 */
function omstridteBankposter(
  nye: readonly TrumfKvitteringInn[],
  eksisterende: Readonly<Record<string, unknown>>,
  transaksjoner: readonly TransaksjonRecord[],
): Set<string> {
  const lagredeUavklarte = Object.values(eksisterende).flatMap((v) =>
    erObjekt(v) &&
    erObjekt(v.betaling) &&
    v.betaling.status !== "koblet" &&
    ikkeTom(v.kildeId) &&
    typeof v.butikk === "string" &&
    typeof v.kjede === "string" &&
    gyldigDato(v.dato) &&
    ore(v.totalOre)
      ? [
          {
            kildeId: v.kildeId,
            butikk: v.butikk,
            kjede: v.kjede,
            dato: v.dato,
            totalOre: v.totalOre,
            linjer: [],
          },
        ]
      : [],
  );
  const antall = new Map<string, number>();
  for (const k of [...nye, ...lagredeUavklarte]) {
    for (const t of finnKandidater(k, transaksjoner)) antall.set(t.id, (antall.get(t.id) ?? 0) + 1);
  }
  return new Set([...antall].filter(([, n]) => n > 1).map(([id]) => id));
}

/**
 * Planlegger lagringen av bunken mot fersk `dagligvarehandler`-node og fersk
 * bankgrunnlag. Per kvittering: identisk gjentakelse er «allerede», samme
 * kildeId med annet innhold er «konflikt» (ingen overskriving), ellers «ny».
 *
 * En ny handletur kobles bare når linjene er avstemt (`linjeavstemming`).
 * En bankpost kobles til høyst én handletur: lagrede koblinger står, og en
 * bankpost som er kandidat for mer enn én kvittering (nye i bunken eller
 * lagrede uavklarte) kobles ikke for noen av dem. Rekkefølgen i bunken
 * avgjør derfor ingenting.
 */
export function planleggImport(
  kvitteringer: readonly TrumfKvitteringInn[],
  eksisterende: Readonly<Record<string, unknown>>,
  grunnlag: Bankgrunnlag,
  budgetGroups: readonly BudsjettGruppe[],
  naa: string,
): ImportPlan {
  const brukte = brukteBankposter(eksisterende);
  const nokler = kvitteringer.map((k) => handleturNokkel(k.kildeId));
  if (new Set(nokler).size !== nokler.length) {
    throw new Error("To kvitteringer i bunken har samme kildenøkkel. Ingenting planlegges.");
  }
  const omstridte = omstridteBankposter(
    kvitteringer.filter((_, i) => !erObjekt(eksisterende[nokler[i]!])),
    eksisterende,
    grunnlag.transaksjoner,
  );
  const rader: ImportRad[] = [];
  const skriv: Record<string, Handletur> = {};
  for (const [i, k] of kvitteringer.entries()) {
    const nokkel = nokler[i]!;
    const varelinjer = tilVarelinjer(k);
    const id = innholdId(k);
    const lagret = eksisterende[nokkel];
    const summerte = summerHandletur(varelinjer, k.totalOre);
    if (erObjekt(lagret)) {
      rader.push({
        kildeId: k.kildeId,
        nokkel,
        utfall: lagret.kildeId === k.kildeId && lagret.innholdId === id ? "allerede" : "konflikt",
        handletur: lagret as unknown as Handletur,
        summer: summerte,
      });
      continue;
    }
    const avvik = linjeavstemming({ ...summerte, antall: varelinjer.length });
    const betaling = avvik
      ? uavklart(avvik)
      : vurderBetaling(k, grunnlag, budgetGroups, brukte, omstridte);
    const handletur: Handletur = {
      kilde: "trumf",
      kildeId: k.kildeId,
      butikk: k.butikk,
      kjede: k.kjede,
      dato: k.dato,
      totalOre: k.totalOre,
      varelinjer,
      innholdId: id,
      betaling,
      importert: naa,
    };
    skriv[nokkel] = handletur;
    rader.push({ kildeId: k.kildeId, nokkel, utfall: "ny", handletur, summer: summerte });
  }
  return { rader, skriv };
}

/**
 * Sammenligner forhåndsvisningen med en plan laget mot fersk grunnlag rett
 * før lagring: en ny handletur hvis betalingsforslag eller innhold er endret,
 * lagres ikke («endret grunnlag»). Returnerer nøklene som er endret.
 */
export function endretSidenForhandsvisning(forhand: ImportPlan, fersk: ImportPlan): Set<string> {
  const ut = new Set<string>();
  const forRad = new Map(forhand.rader.map((r) => [r.nokkel, r]));
  for (const r of fersk.rader) {
    const f = forRad.get(r.nokkel);
    if (!f) continue;
    if (f.utfall !== r.utfall) ut.add(r.nokkel);
    else if (r.utfall === "ny" && stabil(f.handletur.betaling) !== stabil(r.handletur.betaling))
      ut.add(r.nokkel);
  }
  return ut;
}

// ── Lesing av lagrede handleturer ────────────────────────────────────────

/** Robust lesing av `dagligvarehandler`: ugyldige poster hoppes over. */
export function lesHandleturer(raw: unknown): (Handletur & { nokkel: string })[] {
  if (!erObjekt(raw)) return [];
  const ut: (Handletur & { nokkel: string })[] = [];
  for (const [nokkel, v] of Object.entries(raw)) {
    if (!erObjekt(v) || !ikkeTom(v.kildeId) || !gyldigDato(v.dato) || !heltall(v.totalOre))
      continue;
    const linjer = Array.isArray(v.varelinjer)
      ? v.varelinjer
      : erObjekt(v.varelinjer)
        ? Object.keys(v.varelinjer)
            .sort((a, b) => Number(a) - Number(b))
            .map((k) => (v.varelinjer as Raa)[k])
        : [];
    const b = erObjekt(v.betaling) ? v.betaling : null;
    const betaling: HandleturBetaling =
      b && b.status === "koblet" && typeof b.transaksjonId === "string"
        ? (b as unknown as HandleturBetaling)
        : { status: "uavklart", grunn: (b?.grunn as UavklartGrunn) ?? "ingen_kandidat" };
    ut.push({
      ...(v as unknown as Handletur),
      varelinjer: linjer.filter(erObjekt) as unknown as Varelinje[],
      betaling,
      nokkel,
    });
  }
  return ut.sort((a, b) => (a.dato < b.dato ? 1 : a.dato > b.dato ? -1 : 0));
}

/** Handleturen koblet til en bankpost, hvis noen. */
export function handleturForTransaksjon<T extends Handletur>(
  handleturer: readonly T[],
  transaksjonId: string,
): T | undefined {
  return handleturer.find(
    (h) => h.betaling.status === "koblet" && h.betaling.transaksjonId === transaksjonId,
  );
}
