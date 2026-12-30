import { budsjettpostMatcherId, finnHendelserForPost } from "../budsjettfamilie/budsjettfamilie";
import type { BudsjettPost } from "@app-types/budsjettfamilie";
import type { Handletur } from "@app-types/dagligvarer";
import type { Dagligvarekategori } from "@app-types/dagligvarekategori";
import type { Varelinje } from "@app-types/forsoning";
import type { BankHendelse, BankTransaksjon, Kvittering } from "@app-types/gangen";
import { nettoOre, parseVarelinjer, summer } from "./varelinjer";
import {
  EIERE,
  fordelEierbelop,
  fordelVarelinjer,
  tommeEierbelop,
  type Eierbelop,
  type Eierfilter,
} from "./dagligvareeiere";

export const kategorier = {
  "Kjøtt, fisk og egg": ["Kjøtt", "Fisk", "Kylling", "Egg", "Kjøttpålegg"],
  "Frukt og grønt": ["Frukt", "Bær", "Grønnsaker", "Poteter"],
  Basisvarer: ["Brød", "Melk", "Ost", "Pasta og ris", "Mel", "Olje", "Tørrvarer"],
  Ferdigmat: ["Ferdigpizza", "Ferdigretter", "Salater", "Varmretter"],
  Snacks: ["Godteri", "Nøtter", "Potetgull", "Is", "Søtbakst"],
  Drikke: ["Juice", "Iste og saft", "Bris", "Brus", "Øl og alkohol", "Annen"],
  "Husholdning og hygiene": ["Vaskemidler", "Papirvarer", "Tannpleie", "Telys"],
} satisfies Record<string, string[]>;

export const MANGLER = "Mangler kvittering";
export const UTEN_LINJER = "Kvittering uten avstemte varelinjer";
const PRIVAT_MANGLER = "Private kjøp uten kvittering";
const PRIVAT_UTEN_LINJER = "Private kjøp uten avstemte varelinjer";
const UTEN_EIERFORDELTE_LINJER = "Varelinjer uten sikker eierfordeling";
export const UKATEGORISERT = "Ikke kategorisert";

export function gyldigKategori(verdi: unknown): verdi is Dagligvarekategori {
  if (!verdi || typeof verdi !== "object" || !("kategori" in verdi)) return false;
  const { kategori, underkategori } = verdi as Dagligvarekategori;
  if (typeof kategori !== "string" || !Object.hasOwn(kategorier, kategori)) return false;
  return (
    underkategori === undefined ||
    kategorier[kategori as keyof typeof kategorier].includes(underkategori)
  );
}

export function lesKategorier(raw: unknown): Record<string, Dagligvarekategori> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  return Object.fromEntries(Object.entries(raw).filter(([, verdi]) => gyldigKategori(verdi)));
}

const normaliser = (tekst: string) =>
  tekst.normalize("NFC").trim().replace(/\s+/gu, " ").toLowerCase();

export function kategorinokkel(linje: Varelinje): string | undefined {
  const tekst = normaliser(linje.tekst);
  if (!linje.itemId && !tekst) return;
  const identitet = linje.itemId ? "id:" + linje.itemId : "navn:" + tekst;
  const bytes = new TextEncoder().encode(identitet);
  if (bytes.length > 250) return;
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export interface Dagligvarehendelse {
  id: string;
  dato: string;
  tekst: string;
  ore: number;
  butikk?: string;
  mangler?: typeof MANGLER | typeof UTEN_LINJER | typeof UTEN_EIERFORDELTE_LINJER;
  eierbelop: Eierbelop;
  linjer: Varelinje[];
}

interface Oversiktsgrunnlag {
  poster: BudsjettPost[];
  hendelser: BankHendelse[];
  transaksjoner: BankTransaksjon[];
  receipts: Kvittering[];
  gyldigeObservasjonIder: Set<string>;
  handleturer: readonly Handletur[];
  periode: string;
  budsjettar: number;
}

export function dagligvarehendelser(grunnlag: Oversiktsgrunnlag): Dagligvarehendelse[] {
  const {
    poster,
    hendelser,
    transaksjoner,
    receipts,
    gyldigeObservasjonIder,
    handleturer,
    periode,
    budsjettar,
  } = grunnlag;
  const hendelseFor = new Map(hendelser.map((h) => [h.id, h]));
  const kvitteringFor = new Map(receipts.map((r) => [r.id, r]));
  const turerFor = new Map<string, Handletur[]>();
  for (const tur of handleturer) {
    if (tur.betaling.status !== "koblet") continue;
    const id = tur.betaling.transaksjonId;
    turerFor.set(id, [...(turerFor.get(id) ?? []), tur]);
  }
  const antallPerKvittering = new Map<string, number>();
  for (const h of hendelser) {
    if (h.status === "ferdig" && h.receiptId)
      antallPerKvittering.set(h.receiptId, (antallPerKvittering.get(h.receiptId) ?? 0) + 1);
  }
  const bidrag = new Map<string, Dagligvarehendelse>();
  for (const post of poster) {
    const manederMedHendelse = new Set<string>();
    for (const rad of finnHendelserForPost(
      hendelser,
      transaksjoner,
      receipts,
      post,
      undefined,
      gyldigeObservasjonIder,
    )) {
      if (!rad.dato.startsWith(periode + "-")) continue;
      manederMedHendelse.add(rad.dato.slice(0, 7));
      const eksisterende = bidrag.get(rad.hendelseId);
      const ore = Math.round(rad.belop * 100);
      const eierbelop = fordelEierbelop(ore, rad.eiere);
      if (eksisterende) {
        eksisterende.ore += ore;
        for (const eier of EIERE) eksisterende.eierbelop[eier] += eierbelop[eier];
      } else
        bidrag.set(rad.hendelseId, {
          id: rad.hendelseId,
          tekst: rad.tekst,
          dato: rad.dato,
          ore,
          eierbelop,
          linjer: [],
        });
    }
    // Økonomis historiske spent-fallback har bare månedsindeks, så den kan
    // bare knyttes til gjeldende budsjettår.
    if (periode.startsWith(String(budsjettar))) {
      post.months.forEach((value, index) => {
        const maned = budsjettar + "-" + String(index + 1).padStart(2, "0");
        if (
          (maned !== periode && !maned.startsWith(periode + "-")) ||
          manederMedHendelse.has(maned) ||
          !value?.spent
        )
          return;
        const id = "faktisk:" + post.id + ":" + maned;
        bidrag.set(id, {
          id,
          dato: maned,
          tekst: "Registrert faktiskbeløp",
          ore: Math.round(value.spent * 100),
          eierbelop: { ...tommeEierbelop(), "Uavklart eier": Math.round(value.spent * 100) },
          linjer: [],
        });
      });
    }
  }
  for (const rad of bidrag.values()) {
    const h = hendelseFor.get(rad.id);
    const receipt = h?.receiptId ? kvitteringFor.get(h.receiptId) : undefined;
    const turer = h?.transaksjonId ? turerFor.get(h.transaksjonId) : undefined;
    const tur = turer?.length === 1 ? turer[0] : undefined;
    const koblet =
      tur?.betaling.status === "koblet" && tur.betaling.hendelseId === rad.id ? tur : undefined;
    const butikk = receipt?.merchant || koblet?.butikk;
    if (butikk) rad.butikk = butikk;
    const heleBelopet = (h?.fordelinger ?? []).every((f) =>
      poster.some((p) => budsjettpostMatcherId(p, f.plasseringId)),
    );
    const linjer = parseVarelinjer(receipt ? receipt.varelinjer : koblet?.varelinjer);
    const summering = summer(linjer, rad.ore / 100);
    if (
      heleBelopet &&
      (receipt
        ? !receipt.forkastet &&
          antallPerKvittering.get(receipt.id) === 1 &&
          typeof receipt.total === "number" &&
          Math.round(receipt.total * 100) === rad.ore
        : koblet?.totalOre === rad.ore) &&
      linjer.length &&
      !summering.utenBelop &&
      summering.differanseOre === 0
    ) {
      rad.linjer = linjer;
    } else {
      rad.mangler = receipt || turer?.length ? UTEN_LINJER : MANGLER;
    }
  }
  return [...bidrag.values()].sort((a, b) => b.dato.localeCompare(a.dato));
}

export interface Oversiktsrad {
  navn: string;
  ore: number;
  nokkel?: string;
}

export interface Oversiktsgruppe extends Oversiktsrad {
  detaljer: Oversiktsrad[];
}

export function filtrerDagligvarehendelser(
  hendelser: Dagligvarehendelse[],
  eier: Eierfilter,
): Dagligvarehendelse[] {
  if (eier === "Alle") return hendelser;
  return hendelser.flatMap((hendelse) => {
    const ore = hendelse.eierbelop[eier];
    if (!ore) return [];
    if (hendelse.mangler) return [{ ...hendelse, ore }];
    const linjer = fordelVarelinjer(hendelse.linjer, hendelse.ore, hendelse.eierbelop, eier);
    return [
      { ...hendelse, ore, linjer, ...(linjer.length ? {} : { mangler: UTEN_EIERFORDELTE_LINJER }) },
    ];
  });
}

function delOppMangel(hendelse: Dagligvarehendelse, eier: Eierfilter): Oversiktsrad[] {
  const { mangler, eierbelop, ore } = hendelse;
  if (!mangler) return [];
  if (mangler === UTEN_EIERFORDELTE_LINJER) return [{ navn: mangler, ore }];
  const privatNavn = mangler === MANGLER ? PRIVAT_MANGLER : PRIVAT_UTEN_LINJER;
  if (eier !== "Alle")
    return [{ navn: eier === "Helen" || eier === "Eivind" ? privatNavn : mangler, ore }];
  const privatOre = eierbelop.Helen + eierbelop.Eivind;
  if (!privatOre) return [{ navn: mangler, ore }];
  const rest = ore - privatOre;
  return [...(rest ? [{ navn: mangler, ore: rest }] : []), { navn: privatNavn, ore: privatOre }];
}

export function grupperDagligvarer(
  hendelser: Dagligvarehendelse[],
  tilordninger: Record<string, Dagligvarekategori>,
  visning: "kategori" | "butikk",
  eier: Eierfilter = "Alle",
): Oversiktsgruppe[] {
  const grupper = new Map<string, Oversiktsgruppe>();
  function leggTil(navn: string, detalj: string, ore: number, nokkel?: string) {
    const gruppe = grupper.get(navn) ?? { navn, ore: 0, detaljer: [] };
    grupper.set(navn, gruppe);
    gruppe.ore += ore;
    const rad = gruppe.detaljer.find((r) =>
      nokkel ? r.nokkel === nokkel : r.navn === detalj && !r.nokkel,
    );
    if (rad) rad.ore += ore;
    else gruppe.detaljer.push({ navn: detalj, ore, ...(nokkel ? { nokkel } : {}) });
  }
  for (const h of hendelser) {
    if (h.mangler) {
      for (const del of delOppMangel(h, eier)) {
        if (visning === "butikk") leggTil(h.butikk ?? "Ukjent butikk", del.navn, del.ore);
        else leggTil(del.navn, h.tekst, del.ore);
      }
    } else if (visning === "butikk")
      leggTil(h.butikk ?? "Ukjent butikk", "Avstemte varelinjer", h.ore);
    else
      for (const linje of h.linjer) {
        const ore = nettoOre(linje) ?? 0;
        if (linje.art !== "vare") {
          leggTil("Pant, retur og justeringer", linje.tekst || linje.art, ore);
          continue;
        }
        const nokkel = kategorinokkel(linje);
        const melk = /^(?:(?:hel|lett|skummet|ekstra lett|[hl]-)?melk)(?:\s|$)/u.test(
          normaliser(linje.tekst),
        );
        const kategori = melk
          ? { kategori: "Basisvarer", underkategori: "Melk" }
          : nokkel
            ? tilordninger[nokkel]
            : undefined;
        leggTil(
          kategori?.kategori ?? UKATEGORISERT,
          kategori
            ? (kategori.underkategori ?? "Uten underkategori")
            : linje.tekst || "Ukjent vare",
          ore,
          kategori ? undefined : nokkel,
        );
      }
  }
  return [...grupper.values()]
    .map((g) => ({ ...g, detaljer: g.detaljer.sort((a, b) => b.ore - a.ore) }))
    .sort((a, b) => b.ore - a.ore || a.navn.localeCompare(b.navn, "nb"));
}
