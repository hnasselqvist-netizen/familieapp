/**
 * Dagligvaredetaljer fra Trumf i UI (#59, ordre 8194721005). Reglene er
 * testet i domenet og skrivingen mot emulatoren; her låses at
 * forhåndsvisningen viser koblingsresultat, avvik, pant/rabatt, konflikt og
 * ugyldige, at lagring bare tilbys når noe er nytt og porten er på, og at
 * Dagligvarer-drilldownen viser hva som er dokumentert og hva som mangler.
 */
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import type { HendelseDrillDownRad } from "@domain/budsjettfamilie/budsjettfamilie";
import { planleggImport } from "@domain/forsoning/dagligvarer";
import type { BudsjettGruppe } from "@app-types/budsjettfamilie";
import type { TrumfKvitteringInn } from "@app-types/dagligvarer";
import type { HendelseRecord, TransaksjonRecord } from "@app-types/forsoning";
import { DrilldownModal } from "../budsjettfamilie/DrilldownModal";
import { dagligvareDrilldown } from "./DagligvareDetaljer";
import { DagligvarerView, type DagligvarerViewProps } from "./DagligvarerView";

const NAA = "2026-12-29T18:00:00.000Z";
const mnd = () => Array.from({ length: 12 }, () => ({ budget: 0, spent: 0 }));
const GRUPPER = [
  {
    id: "g",
    label: "Mat",
    items: [
      { id: "p-dv", name: "Dagligvarer", months: mnd() },
      { id: "p-annet", name: "Kantine", months: mnd() },
    ],
  },
] as unknown as BudsjettGruppe[];

const kv = (kildeId: string, over: Partial<TrumfKvitteringInn> = {}): TrumfKvitteringInn => ({
  kildeId,
  butikk: "KIWI Storgata",
  kjede: "KIWI",
  dato: "2026-12-01",
  totalOre: 10_000,
  linjer: [
    { tekst: "Melk", belopOre: 9_000, rabattOre: 500 },
    { tekst: "Pant", art: "pant", belopOre: 1_500 },
  ],
  ...over,
});
const tx = (id: string, belop: number): TransaksjonRecord =>
  ({
    id,
    dato: "2026-12-02",
    tekst: "KIWI STORGATA",
    belop,
    retning: "ut",
    status: "plassert",
  }) as TransaksjonRecord;
const hendelse = (id: string, transaksjonId: string, belop: number): HendelseRecord =>
  ({
    id,
    status: "ferdig",
    transaksjonId,
    receiptId: null,
    dato: "2026-12-02",
    fordelinger: [
      {
        plasseringId: "p-dv",
        plasseringType: "budget",
        plasseringNavn: "Dagligvarer",
        belop,
        eiere: [],
      },
    ],
  }) as unknown as HendelseRecord;

const GRUNNLAG = {
  transaksjoner: [tx("t1", 100)],
  hendelser: [hendelse("h1", "t1", 100), hendelse("h2", "t2", 50)],
  receipts: [],
};

function forhandsvisning() {
  const lagret = planleggImport([kv("lagret", { totalOre: 7 })], {}, GRUNNLAG, GRUPPER, NAA).skriv;
  const plan = planleggImport(
    [
      kv("sikker"),
      kv("uten-bank", { totalOre: 4_200, linjer: [{ tekst: "Brød", belopOre: 4_000 }] }),
      kv("uten-treff", { totalOre: 3_000, linjer: [{ tekst: "Ost", belopOre: 3_000 }] }),
      kv("lagret", { totalOre: 8 }),
    ],
    lagret,
    GRUNNLAG,
    GRUPPER,
    NAA,
  );
  return {
    rader: plan.rader,
    feil: [{ indeks: 3, kildeId: "x", melding: "dato må være YYYY-MM-DD" }],
  };
}

const props = (over: Partial<DagligvarerViewProps> = {}): DagligvarerViewProps => ({
  klar: true,
  skrivingAktiv: true,
  handleturer: [],
  forhandsvisning: null,
  melding: null,
  onForhandsvis: vi.fn(async () => {}),
  onLagre: vi.fn(async () => {}),
  onForkast: vi.fn(),
  ...over,
});

describe("DagligvarerView", () => {
  it("forhåndsvisningen viser kobling, uavklart betaling, konflikt, avvik og ugyldige", async () => {
    render(<DagligvarerView {...props({ forhandsvisning: forhandsvisning() })} />);
    const fv = screen.getByRole("region", { name: "Forhåndsvisning" });
    expect(
      within(fv).getByText("3 nye · 0 allerede lagret · 1 konflikter · 1 ugyldige"),
    ).toBeTruthy();
    expect(within(fv).getByText("Koblet til bankposten på Dagligvarer")).toBeTruthy();
    expect(
      within(fv).getByText(
        "Betaling uavklart: ingen bankpost med samme beløp, butikk og dato. Påvirker ikke Dagligvarer-summen.",
      ),
    ).toBeTruthy();
    // Beløpsavvik: ikke koblet, årsaken vises og linjene beholdes.
    expect(
      within(fv).getByText(
        "Betaling uavklart: linjesummen stemmer ikke med kvitteringens total. Påvirker ikke Dagligvarer-summen.",
      ),
    ).toBeTruthy();
    expect(
      within(fv).getByText("Konflikt: lagret med annet innhold. Ikke overskrevet."),
    ).toBeTruthy();
    expect(within(fv).getByText(/Avvik mot kvitteringens total: 2,00/)).toBeTruthy();
    expect(within(fv).getByText("Nr. 4 (x): dato må være YYYY-MM-DD")).toBeTruthy();
    // Pant og rabatt vises særskilt, rabatten er trukket én gang.
    await userEvent.click(within(fv).getAllByText("Vis 2 linjer")[0]!);
    expect(within(fv).getByText("Pant, retur og justering")).toBeTruthy();
    expect(within(fv).getByText("Rabatt (trukket fra)")).toBeTruthy();
    expect(within(fv).getAllByText("Lagre 3 handleturer")).toHaveLength(1);
  });

  it("lagring tilbys bare når noe er nytt og skriveporten er på", async () => {
    const onLagre = vi.fn(async () => {});
    const { rerender } = render(
      <DagligvarerView {...props({ forhandsvisning: forhandsvisning(), onLagre })} />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Lagre 3 handleturer" }));
    expect(onLagre).toHaveBeenCalledTimes(1);
    rerender(
      <DagligvarerView {...props({ forhandsvisning: forhandsvisning(), skrivingAktiv: false })} />,
    );
    expect(screen.getByRole("button", { name: "Lagre 3 handleturer" })).toHaveProperty(
      "disabled",
      true,
    );
    const bareKonflikt = forhandsvisning();
    bareKonflikt.rader = bareKonflikt.rader.filter((r) => r.utfall === "konflikt");
    rerender(<DagligvarerView {...props({ forhandsvisning: bareKonflikt })} />);
    expect(screen.getByRole("button", { name: "Lagre 0 handleturer" })).toHaveProperty(
      "disabled",
      true,
    );
  });

  it("forhåndsvisning krever lest budsjett og innhold", async () => {
    const onForhandsvis = vi.fn(async () => {});
    const { rerender } = render(<DagligvarerView {...props({ klar: false, onForhandsvis })} />);
    await userEvent.type(screen.getByLabelText("Eller lim inn"), "x");
    expect(screen.getByRole("button", { name: "Forhåndsvis" })).toHaveProperty("disabled", true);
    rerender(<DagligvarerView {...props({ onForhandsvis })} />);
    await userEvent.click(screen.getByRole("button", { name: "Forhåndsvis" }));
    expect(onForhandsvis).toHaveBeenCalledWith("x");
  });

  it("lagrede handleturer vises med betaling og linjer", () => {
    const skriv = planleggImport([kv("sikker")], {}, GRUNNLAG, GRUPPER, NAA).skriv;
    const handleturer = Object.entries(skriv).map(([nokkel, h]) => ({ ...h, nokkel }));
    render(<DagligvarerView {...props({ handleturer })} />);
    const l = screen.getByRole("region", { name: "Lagrede handleturer" });
    expect(within(l).getByText("Koblet til bankposten på Dagligvarer")).toBeTruthy();
    expect(within(l).getByText("Vis 2 linjer")).toBeTruthy();
  });
});

describe("Dagligvarer i drilldown", () => {
  const rad = (hendelseId: string, belop: number): HendelseDrillDownRad => ({
    hendelseId,
    dato: "2026-12-02",
    tekst: "KIWI STORGATA",
    belop,
    plasseringNavn: "Dagligvarer",
    eiere: [],
    erKvittering: false,
    erManuell: false,
    receiptId: null,
  });
  const rader = [rad("h1", 100), rad("h2", 50)];
  const handleturer = Object.values(
    planleggImport([kv("sikker"), kv("uten-bank", { totalOre: 4_200 })], {}, GRUNNLAG, GRUPPER, NAA)
      .skriv,
  );
  const post = GRUPPER[0]!.items[0]!;

  it("bare for Dagligvarer-posten", () => {
    expect(
      dagligvareDrilldown(
        GRUPPER[0]!.items[1]!,
        "2026-12",
        rader,
        GRUPPER,
        GRUNNLAG.hendelser,
        handleturer,
      ),
    ).toBeNull();
    expect(
      dagligvareDrilldown(post, "2026-12", rader, GRUPPER, GRUNNLAG.hendelser, null),
    ).toBeNull();
  });

  it("viser dokumentert, manglende detaljer og uavklarte utenfor summen, under eksisterende rader", async () => {
    const dv = dagligvareDrilldown(
      post,
      "2026-12",
      rader,
      GRUPPER,
      GRUNNLAG.hendelser,
      handleturer,
    )!;
    render(
      <MemoryRouter>
        <DrilldownModal tittel="Hendelser — Dagligvarer" rader={rader} onClose={() => {}} {...dv} />
      </MemoryRouter>,
    );
    expect(
      screen.getByText(/Varelinjer fra Trumf: 1 av 2 poster er dokumentert, 1 mangler detaljer\./),
    ).toBeTruthy();
    expect(
      screen.getByText("1 handletur med uavklart betaling er ikke med i summen:"),
    ).toBeTruthy();
    // Radene og beløpene bak tallet er uendret.
    expect(screen.getAllByText("KIWI STORGATA")).toHaveLength(2);
    const summary = screen.getByText("Varelinjer fra Trumf · KIWI Storgata (2)");
    await userEvent.click(summary);
    const detaljer = summary.closest("details")!;
    expect(detaljer.open).toBe(true);
    expect(within(detaljer).getByText("Melk")).toBeTruthy();
    expect(within(detaljer).getByText("Koblet til bankposten på Dagligvarer")).toBeTruthy();
  });

  it("andre måneder: uavklarte fra en annen måned vises ikke", () => {
    const dv = dagligvareDrilldown(post, "2027-01", [], GRUPPER, GRUNNLAG.hendelser, handleturer)!;
    render(<MemoryRouter>{dv.topp}</MemoryRouter>);
    expect(screen.queryByText(/uavklart betaling/)).toBeNull();
  });
});
