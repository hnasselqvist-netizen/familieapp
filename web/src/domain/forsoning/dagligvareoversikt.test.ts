import { describe, expect, it } from "vitest";
import type { Handletur } from "@app-types/dagligvarer";
import {
  dagligvarehendelser,
  filtrerDagligvarehendelser,
  grupperDagligvarer,
  gyldigKategori,
  kategorinokkel,
  lesKategorier,
} from "./dagligvareoversikt";
import { EIERE, type Dagligvareeier } from "./dagligvareeiere";
import { nettoOre } from "./varelinjer";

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
  it("leser og viser begge de nye underkategoriene", () => {
    const vare = (id: string, tekst: string) => ({ id, tekst, art: "vare" as const, belopOre: 50 });
    const kaffe = vare("1", "Kaffe");
    const bolle = vare("2", "Bolle");
    const drikke = { kategori: "Drikke", underkategori: "Annen" };
    const snacks = { kategori: "Snacks", underkategori: "Søtbakst" };
    expect(gyldigKategori(drikke)).toBe(true);
    expect(gyldigKategori(snacks)).toBe(true);
    expect(gyldigKategori({ ...snacks, kategori: "Drikke" })).toBe(false);

    const tilordninger = lesKategorier({
      [kategorinokkel(kaffe)!]: drikke,
      [kategorinokkel(bolle)!]: snacks,
    });
    const [rad] = dagligvarehendelser(grunnlag).filter((h) => h.linjer.length > 0);
    const grupper = grupperDagligvarer(
      [{ ...rad!, ore: 100, linjer: [kaffe, bolle] }],
      tilordninger,
      "kategori",
    );
    expect(grupper.map(({ navn, detaljer }) => [navn, detaljer[0]?.navn])).toEqual([
      ["Drikke", "Annen"],
      ["Snacks", "Søtbakst"],
    ]);
  });

  it("filtrerer avstemte varelinjer, butikk og refusjoner uten å endre Alle", () => {
    const h1 = grunnlag.hendelser[0]!;
    const andeler = [
      { person: "Helen", prosent: 50 },
      { person: "Eivind", prosent: 50 },
    ];
    const rader = dagligvarehendelser({
      ...grunnlag,
      hendelser: [
        {
          ...h1,
          fordelinger: [
            { plasseringId: "mat", belop: 33.33, eiere: andeler },
            {
              plasseringId: "eldre-mat",
              belop: 66.67,
              eiere: [{ person: "Felles", prosent: 100 }],
            },
          ],
        },
        {
          ...h1,
          id: "retur",
          transaksjonId: null,
          kilde: "manuell",
          fordelinger: [{ plasseringId: "mat", belop: -0.03, eiere: andeler }],
        },
      ],
    });
    const forventet = { Felles: 6667, Helen: 1665, Eivind: 1665, "Uavklart eier": 0 };
    for (const eier of EIERE) {
      const valgt = filtrerDagligvarehendelser(rader, eier);
      expect(valgt.reduce((sum, rad) => sum + rad.ore, 0)).toBe(forventet[eier]);
      expect(
        grupperDagligvarer(valgt, {}, "kategori", eier).reduce((sum, g) => sum + g.ore, 0),
      ).toBe(forventet[eier]);
      expect(grupperDagligvarer(valgt, {}, "butikk", eier).reduce((sum, g) => sum + g.ore, 0)).toBe(
        forventet[eier],
      );
    }
    expect(filtrerDagligvarehendelser(rader, "Alle")).toBe(rader);
    const original = rader.find((h) => h.id === h1.id)!;
    expect(original.linjer).toEqual(linjer);
    for (const linje of original.linjer) {
      const eierlinjer = EIERE.flatMap((eier) =>
        filtrerDagligvarehendelser([original], eier).flatMap((rad) => rad.linjer),
      );
      expect(
        eierlinjer.filter((l) => l.id === linje.id).reduce((sum, l) => sum + (nettoOre(l) ?? 0), 0),
      ).toBe(nettoOre(linje));
    }
  });

  it("viser kun dagligvareandelen av blandet handel og skiller private kjøp uten varelinjer", () => {
    const h1 = grunnlag.hendelser[0]!;
    const rader = dagligvarehendelser({
      ...grunnlag,
      hendelser: [
        {
          ...h1,
          fordelinger: [
            {
              plasseringId: "mat",
              belop: 80,
              eiere: [
                { person: "Felles", prosent: 50 },
                { person: "Helen", prosent: 25 },
              ],
            },
            { plasseringId: "annet", belop: 20, eiere: [{ person: "Eivind", prosent: 100 }] },
          ],
        },
      ],
    });
    expect(rader[0]?.eierbelop).toEqual({
      Felles: 4000,
      Helen: 2000,
      Eivind: 0,
      "Uavklart eier": 2000,
    });
    expect(rader[0]?.linjer).toEqual([]);
    expect(grupperDagligvarer(rader, {}, "kategori").map((g) => [g.navn, g.ore])).toEqual([
      ["Kvittering uten avstemte varelinjer", 6000],
      ["Private kjøp uten avstemte varelinjer", 2000],
    ]);
    expect(filtrerDagligvarehendelser(rader, "Eivind")).toEqual([]);
    const helen: Dagligvareeier = "Helen";
    expect(
      grupperDagligvarer(filtrerDagligvarehendelser(rader, helen), {}, "kategori", helen)[0]?.ore,
    ).toBe(2000);
  });
});
