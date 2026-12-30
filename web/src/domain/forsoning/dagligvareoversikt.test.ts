import { describe, expect, it } from "vitest";
import type { Handletur } from "@app-types/dagligvarer";
import { dagligvarehendelser, grupperDagligvarer, kategorinokkel } from "./dagligvareoversikt";

const linjer: Handletur["varelinjer"] = [
  { id: "1", art: "vare", tekst: "Lettmelk", belopOre: 4000, rabattOre: 500 },
  { id: "2", art: "vare", tekst: "Maiskjerner", belopOre: 6200 },
  { id: "3", art: "pant", tekst: "Pant", belopOre: 300 },
];

const tur: Handletur = {
  kilde: "trumf",
  kildeId: "syntetisk-1",
  butikk: "Eksempelbutikken",
  kjede: "Eksempel",
  dato: "2026-11-30",
  totalOre: 10000,
  varelinjer: linjer,
  innholdId: "syntetisk",
  betaling: {
    status: "koblet",
    transaksjonId: "bank-1",
    hendelseId: "h1",
    plasseringId: "mat",
    plasseringNavn: "Dagligvarer",
  },
  importert: "2026-12-01T00:00:00Z",
};

const grunnlag: Parameters<typeof dagligvarehendelser>[0] = {
  poster: [{ id: "mat", name: "Dagligvarer", months: [], legacyIds: ["eldre-mat"] }],
  hendelser: [
    {
      id: "h1",
      status: "ferdig",
      transaksjonId: "bank-1",
      receiptId: null,
      dato: "2026-12-01",
      fordelinger: [
        { plasseringId: "mat", belop: 60 },
        { plasseringId: "eldre-mat", belop: 40 },
      ],
    },
    {
      id: "h2",
      status: "ferdig",
      transaksjonId: "bank-2",
      receiptId: null,
      dato: "2026-12-24",
      fordelinger: [{ plasseringId: "mat", belop: 95 }],
    },
  ],
  transaksjoner: [
    { id: "bank-1", status: "ferdig" },
    { id: "bank-2", status: "ferdig" },
  ],
  receipts: [],
  gyldigeObservasjonIder: new Set(["bank-1", "bank-2"]),
  handleturer: [
    tur,
    { ...tur, kildeId: "syntetisk-2", betaling: { status: "uavklart", grunn: "ingen_kandidat" } },
  ],
  periode: "2026",
  budsjettar: 2026,
};

describe("Dagligvareoversikt", () => {
  it("avstemmer varelinjene én gang på bokføringsmåneden og viser det som mangler", () => {
    const desember = dagligvarehendelser({ ...grunnlag, periode: "2026-12" });
    expect(desember.reduce((sum, rad) => sum + rad.ore, 0)).toBe(19500);
    expect(dagligvarehendelser({ ...grunnlag, periode: "2026-11" })).toEqual([]);
    expect(
      grupperDagligvarer(desember, {}, "kategori").map(({ navn, ore }) => [navn, ore]),
    ).toEqual([
      ["Mangler kvittering", 9500],
      ["Ikke kategorisert", 6200],
      ["Basisvarer", 3500],
      ["Pant, retur og justeringer", 300],
    ]);
    expect(grupperDagligvarer(desember, {}, "butikk").map(({ navn, ore }) => [navn, ore])).toEqual([
      ["Eksempelbutikken", 10000],
      ["Ukjent butikk", 9500],
    ]);
  });

  it("gjenbruker en varetilordning i andre kjøp uten å flytte melk", () => {
    const rader = dagligvarehendelser(grunnlag);
    const nokkel = kategorinokkel(linjer[1]!)!;
    expect(kategorinokkel({ ...linjer[1]!, tekst: "  MAISKJERNER  " })).toBe(nokkel);
    const kategorier = {
      [nokkel]: { kategori: "Frukt og grønt", underkategori: "Grønnsaker" },
      [kategorinokkel(linjer[0]!)!]: { kategori: "Drikke" },
    };
    const grupper = grupperDagligvarer(rader, kategorier, "kategori");
    expect(grupper.find((g) => g.navn === "Frukt og grønt")?.detaljer).toEqual([
      { navn: "Grønnsaker", ore: 6200 },
    ]);
    expect(grupper.find((g) => g.navn === "Basisvarer")?.detaljer).toEqual([
      { navn: "Melk", ore: 3500 },
    ]);
    expect(grupper.some((g) => g.navn === "Ikke kategorisert")).toBe(false);
  });

  it("holder en kvittering uten avstemte linjer adskilt fra en bankpost uten kvittering", () => {
    const rader = dagligvarehendelser({
      ...grunnlag,
      handleturer: [{ ...tur, varelinjer: linjer.slice(1) }],
    });
    expect(grupperDagligvarer(rader, {}, "kategori").map(({ navn, ore }) => [navn, ore])).toEqual([
      ["Kvittering uten avstemte varelinjer", 10000],
      ["Mangler kvittering", 9500],
    ]);
  });
});
