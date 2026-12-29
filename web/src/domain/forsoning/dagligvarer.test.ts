import { describe, expect, it } from "vitest";
import type { BudsjettGruppe } from "@app-types/budsjettfamilie";
import { DAGLIGVARE_FORMAT, type TrumfKvitteringInn } from "@app-types/dagligvarer";
import type { HendelseRecord, KvitteringRecord, TransaksjonRecord } from "@app-types/forsoning";
import {
  type Bankgrunnlag,
  butikkMatcher,
  endretSidenForhandsvisning,
  finnKandidater,
  handleturForTransaksjon,
  handleturNokkel,
  innholdId,
  kjedeMatcher,
  lesHandleturer,
  planleggImport,
  summerHandletur,
  tilVarelinjer,
  tolkBunke,
  vurderBetaling,
} from "./dagligvarer";
// Det dokumenterte, syntetiske eksempelet (docs/arkitektur/dagligvarer-trumf.md).
import eksempelJson from "../../../../docs/arkitektur/dagligvarer-trumf.eksempel.json?raw";

// ── Syntetiske data ──────────────────────────────────────────────────────

const NAA = "2026-12-29T18:00:00.000Z";
const mnd = () => Array.from({ length: 12 }, () => ({ budget: 0, spent: 0 }));
const GRUPPER = [
  {
    id: "g-mat",
    label: "Mat",
    items: [
      { id: "p-dv", name: "Dagligvarer", months: mnd(), legacyIds: ["p-dv-gammel"] },
      { id: "p-kantine", name: "Kantine", months: mnd() },
    ],
  },
] as unknown as BudsjettGruppe[];

const kv = (over: Partial<TrumfKvitteringInn> = {}): TrumfKvitteringInn => ({
  kildeId: "trumf-001",
  butikk: "KIWI Storgata",
  kjede: "KIWI",
  dato: "2026-12-01",
  totalOre: 45690,
  linjer: [
    { tekst: "Melk 1l", belopOre: 2290 },
    { tekst: "Brød", belopOre: 3990, rabattOre: 1000 },
    { tekst: "Pant", art: "pant", belopOre: 300 },
    { tekst: "Kjøtt", belopOre: 40110 },
  ],
  ...over,
});

const tx = (over: Partial<TransaksjonRecord> = {}): TransaksjonRecord => ({
  id: "t1",
  dato: "2026-12-02",
  tekst: "KIWI STORGATA OSLO",
  belop: 456.9,
  retning: "ut",
  konto: "felles",
  status: "plassert",
  ...over,
});

const hendelse = (over: Partial<HendelseRecord> = {}): HendelseRecord => ({
  id: "h1",
  status: "ferdig",
  paaVentAarsak: null,
  transaksjonId: "t1",
  receiptId: null,
  fordelinger: [
    {
      plasseringId: "p-dv",
      plasseringType: "budget",
      plasseringNavn: "Dagligvarer",
      belop: 456.9,
      eiere: [],
    },
  ],
  dato: "2026-12-02",
  regelId: null,
  opprettet: NAA,
  oppdatert: NAA,
  ...over,
});

const grunnlag = (over: Partial<Bankgrunnlag> = {}): Bankgrunnlag => ({
  transaksjoner: [tx()],
  hendelser: [hendelse()],
  receipts: [],
  ...over,
});

// ── Tolking ──────────────────────────────────────────────────────────────

describe("tolkBunke", () => {
  const bunke = (kvitteringer: unknown[]) => ({
    format: DAGLIGVARE_FORMAT,
    kilde: "trumf",
    kvitteringer,
  });

  it("godtar en gyldig bunke og trimmer tekst", () => {
    const r = tolkBunke(bunke([{ ...kv(), butikk: "  KIWI Storgata " }]));
    expect(r.feil).toEqual([]);
    expect(r.kvitteringer).toHaveLength(1);
    expect(r.kvitteringer[0]!.butikk).toBe("KIWI Storgata");
  });

  it("avviser feil format eller kilde for hele bunken", () => {
    expect(tolkBunke({ ...bunke([kv()]), format: "x" }).kvitteringer).toEqual([]);
    expect(tolkBunke({ ...bunke([kv()]), kilde: "rema" }).feil[0]!.indeks).toBeNull();
    expect(tolkBunke(null).feil).toHaveLength(1);
  });

  it("tar ut ugyldige kvitteringer med grunn, og beholder de gyldige", () => {
    const r = tolkBunke(
      bunke([
        kv({ kildeId: "a" }),
        { ...kv({ kildeId: "b" }), dato: "2026-02-30" },
        { ...kv({ kildeId: "c" }), totalOre: 12.5 },
        { ...kv({ kildeId: "d" }), linjer: [{ tekst: "", belopOre: 1 }] },
        { ...kv({ kildeId: "e" }), linjer: [{ tekst: "X", rabattOre: -1 }] },
        { ...kv({ kildeId: "f" }), linjer: [{ tekst: "X", art: "gave" }] },
      ]),
    );
    expect(r.kvitteringer.map((k) => k.kildeId)).toEqual(["a"]);
    expect(r.feil.map((f) => [f.indeks, f.kildeId])).toEqual([
      [1, "b"],
      [2, "c"],
      [3, "d"],
      [4, "e"],
      [5, "f"],
    ]);
  });

  it("samme kildeId to ganger i én bunke: begge avvises", () => {
    const r = tolkBunke(bunke([kv(), kv({ totalOre: 1 })]));
    expect(r.kvitteringer).toEqual([]);
    expect(r.feil).toHaveLength(2);
  });

  it("en linje uten beløp er lov (ufullstendig), men vises som avvik i summen", () => {
    const r = tolkBunke(bunke([kv({ linjer: [{ tekst: "Ukjent" }] })]));
    expect(r.kvitteringer).toHaveLength(1);
    const s = summerHandletur(tilVarelinjer(r.kvitteringer[0]!), 45690);
    expect(s.utenBelop).toBe(1);
    expect(s.advarsler.map((a) => a.type)).toEqual(["uten_belop", "avvik_total"]);
  });
});

// ── Varelinjer, summer, idempotens ───────────────────────────────────────

describe("varelinjer og summer", () => {
  it("bruker Varelinje-kontrakten med stabil id og art «vare» som standard", () => {
    const l = tilVarelinjer(kv());
    expect(l.map((x) => [x.id, x.art])).toEqual([
      ["l1", "vare"],
      ["l2", "vare"],
      ["l3", "pant"],
      ["l4", "vare"],
    ]);
    expect(l[1]).toEqual({ id: "l2", art: "vare", tekst: "Brød", belopOre: 3990, rabattOre: 1000 });
  });

  it("rabatt trekkes én gang, pant vises særskilt, og summen stemmer mot totalen", () => {
    const s = summerHandletur(tilVarelinjer(kv()), 45690);
    expect(s.rabattOre).toBe(1000);
    expect(s.pantReturOre).toBe(300);
    expect(s.vareOre).toBe(2290 + 2990 + 40110);
    expect(s.sumOre).toBe(45690);
    expect(s.differanseOre).toBe(0);
    expect(s.advarsler).toEqual([]);
  });

  it("avvik mot totalen vises og skjules aldri", () => {
    const s = summerHandletur(tilVarelinjer(kv()), 45700);
    expect(s.differanseOre).toBe(10);
    expect(s.advarsler).toEqual([{ type: "avvik_total", differanseOre: 10, ufullstendig: false }]);
  });

  it("innholds-id er lik for identisk innhold og ulik ved endret innhold", () => {
    expect(innholdId(kv())).toBe(innholdId(kv()));
    expect(innholdId(kv())).not.toBe(innholdId(kv({ totalOre: 45691 })));
    expect(innholdId(kv())).toMatch(/^[0-9a-f]{16}$/);
  });

  it("nøkkelen er trygg for RTDB også når kilde-ID-en ikke er det", () => {
    expect(handleturNokkel("ABC-123_x")).toBe("trumf-ABC-123_x");
    expect(handleturNokkel("a/b.c#d")).toBe("trumf-a~2Fb~2Ec~23d");
    expect(handleturNokkel("ø~")).toBe("trumf-~C3~B8~7E");
    expect(handleturNokkel("a/b.c#d")).not.toMatch(/[.#$[\]/]/);
  });

  it("nøkkelen er entydig: kjente kollisjonsforløp gir ulike nøkler", () => {
    // Den gamle formen ga «trumf-h<hash>» for usikre id-er, som en sikker
    // id «h<hash>» kunne treffe. Nå er kodingen injektiv.
    const usikker = "a/b";
    const ids = [usikker, `h${usikker}`, "a~2Fb", "a_2Fb", "a-2Fb", "~", "~7E", "A", "a"];
    const nokler = ids.map(handleturNokkel);
    expect(new Set(nokler).size).toBe(ids.length);
  });

  it("bunken avviser for lange kilde-ID-er og beløp som ikke er sikre heltall", () => {
    const bunke = (kvitteringer: unknown[]) => ({
      format: DAGLIGVARE_FORMAT,
      kilde: "trumf",
      kvitteringer,
    });
    const r = tolkBunke(
      bunke([
        kv({ kildeId: "x".repeat(60) }),
        kv({ kildeId: "y".repeat(61) }),
        kv({ kildeId: "stor", totalOre: Number.MAX_SAFE_INTEGER + 1 }),
        kv({ kildeId: "over-maks", totalOre: 10_000_000_001 }),
        kv({ kildeId: "linje", linjer: [{ tekst: "X", belopOre: 2 ** 60 }] }),
        kv({ kildeId: "rabatt", linjer: [{ tekst: "X", belopOre: 1, rabattOre: 1e16 }] }),
      ]),
    );
    expect(r.kvitteringer.map((k) => k.kildeId)).toEqual(["x".repeat(60)]);
    expect(r.feil.map((f) => f.melding)).toEqual([
      "kildeId er lengre enn 60 tegn",
      "totalOre må være et sikkert heltall i øre",
      "totalOre må være et sikkert heltall i øre",
      "linje 1 har ugyldig beløp",
      "linje 1 har ugyldig rabatt",
    ]);
  });

  it("planleggingen nekter to kvitteringer med samme nøkkel (ingen stille overskriving)", () => {
    expect(() => planleggImport([kv(), kv({ totalOre: 1 })], {}, grunnlag(), GRUPPER, NAA)).toThrow(
      /samme kildenøkkel/,
    );
  });
});

// ── Kobling ──────────────────────────────────────────────────────────────

describe("kjede og butikk", () => {
  it("kjeden må stå som helt ord", () => {
    expect(kjedeMatcher("KIWI 123 STORGATA", "Kiwi")).toBe(true);
    expect(kjedeMatcher("KIWIFRUKT AS", "KIWI")).toBe(false);
    expect(kjedeMatcher("REMA 1000 SENTRUM", "REMA 1000")).toBe(true);
  });
  it("butikk krever alle ordene i butikknavnet", () => {
    expect(butikkMatcher("KIWI STORGATA OSLO", "KIWI Storgata")).toBe(true);
    expect(butikkMatcher("KIWI TORGET OSLO", "KIWI Storgata")).toBe(false);
  });
});

describe("finnKandidater", () => {
  it("identisk øre, utgående, kjede og 0–3 dager", () => {
    for (const dato of ["2026-12-01", "2026-12-02", "2026-12-04"]) {
      expect(finnKandidater(kv(), [tx({ dato })])).toHaveLength(1);
    }
  });
  it("dag 4 krever samme butikk; kjede alene holder ikke", () => {
    expect(finnKandidater(kv(), [tx({ dato: "2026-12-05" })])).toHaveLength(1);
    expect(
      finnKandidater(kv(), [tx({ dato: "2026-12-05", tekst: "KIWI TORGET OSLO" })]),
    ).toHaveLength(0);
    expect(finnKandidater(kv(), [tx({ dato: "2026-12-06" })])).toHaveLength(0);
  });
  it("før kjøpet, annet beløp, inngående, ignorert eller annen kjede er ikke kandidater", () => {
    const ikke = [
      tx({ dato: "2026-11-30" }),
      tx({ belop: 456.91 }),
      tx({ retning: "inn" }),
      tx({ status: "ignorert" }),
      tx({ tekst: "REMA 1000 STORGATA" }),
    ];
    expect(finnKandidater(kv(), ikke)).toEqual([]);
  });
});

describe("vurderBetaling", () => {
  const vurder = (g: Bankgrunnlag, brukte = new Set<string>()) =>
    vurderBetaling(kv(), g, GRUPPER, brukte);

  it("entydig kandidat, ført i sin helhet på Dagligvarer: koblet", () => {
    expect(vurder(grunnlag())).toEqual({
      status: "koblet",
      transaksjonId: "t1",
      hendelseId: "h1",
      plasseringId: "p-dv",
      plasseringNavn: "Dagligvarer",
    });
  });

  it("historisk plasserings-id (legacyIds) på Dagligvarer godtas", () => {
    const h = hendelse();
    h.fordelinger[0]!.plasseringId = "p-dv-gammel";
    expect(vurder(grunnlag({ hendelser: [h] })).status).toBe("koblet");
  });

  it("to kandidater: uavklart", () => {
    expect(
      vurder(grunnlag({ transaksjoner: [tx(), tx({ id: "t2", dato: "2026-12-03" })] })),
    ).toEqual({ status: "uavklart", grunn: "flere_kandidater" });
  });

  it("ingen banktreff: uavklart, ingen ny bankpost", () => {
    expect(vurder(grunnlag({ transaksjoner: [] }))).toEqual({
      status: "uavklart",
      grunn: "ingen_kandidat",
    });
  });

  it("bankposten er allerede brukt: uavklart", () => {
    expect(vurder(grunnlag(), new Set(["t1"]))).toEqual({
      status: "uavklart",
      grunn: "bankpost_brukt",
    });
  });

  it("eksisterende kvittering på bankposten: uavklart", () => {
    const viaHendelse = grunnlag({ hendelser: [hendelse({ receiptId: "r1" })] });
    const viaKvittering = grunnlag({
      receipts: [{ id: "r1", transactionId: "t1" } as KvitteringRecord],
    });
    for (const g of [viaHendelse, viaKvittering]) {
      expect(vurder(g)).toEqual({ status: "uavklart", grunn: "eksisterende_kvittering" });
    }
    const forkastet = grunnlag({
      receipts: [{ id: "r1", transactionId: "t1", forkastet: true } as KvitteringRecord],
    });
    expect(vurder(forkastet).status).toBe("koblet");
  });

  it("ikke ferdig plassert eller ikke på Dagligvarer: uavklart", () => {
    expect(vurder(grunnlag({ hendelser: [] })).status).toBe("uavklart");
    expect(vurder(grunnlag({ hendelser: [hendelse({ status: "uplassert" })] }))).toEqual({
      status: "uavklart",
      grunn: "ikke_dagligvarer",
    });
    const kantine = hendelse();
    kantine.fordelinger[0]!.plasseringId = "p-kantine";
    expect(vurder(grunnlag({ hendelser: [kantine] }))).toEqual({
      status: "uavklart",
      grunn: "ikke_dagligvarer",
    });
  });

  it("delt post (Dagligvarer + annet, eller bare delvis beløp): uavklart", () => {
    const delt = hendelse({
      fordelinger: [
        {
          plasseringId: "p-dv",
          plasseringType: "budget",
          plasseringNavn: "Dagligvarer",
          belop: 400,
          eiere: [],
        },
        {
          plasseringId: "p-kantine",
          plasseringType: "budget",
          plasseringNavn: "Kantine",
          belop: 56.9,
          eiere: [],
        },
      ],
    });
    const delvis = hendelse();
    delvis.fordelinger[0]!.belop = 400;
    // Hele beløpet på Dagligvarer, men posten er også ført et annet sted.
    const ogsaAnnet = hendelse();
    ogsaAnnet.fordelinger.push({
      plasseringId: "p-kantine",
      plasseringType: "budget",
      plasseringNavn: "Kantine",
      belop: 0,
      eiere: [],
    });
    for (const h of [delt, delvis, ogsaAnnet]) {
      expect(vurder(grunnlag({ hendelser: [h] }))).toEqual({
        status: "uavklart",
        grunn: "delt_post",
      });
    }
  });
});

// ── Planlegging, idempotens, konflikt ────────────────────────────────────

describe("planleggImport", () => {
  it("ny kvittering: skrives med varelinjer, kobling og innholds-id", () => {
    const p = planleggImport([kv()], {}, grunnlag(), GRUPPER, NAA);
    expect(p.rader.map((r) => r.utfall)).toEqual(["ny"]);
    const h = p.skriv["trumf-trumf-001"]!;
    expect(h).toMatchObject({
      kilde: "trumf",
      kildeId: "trumf-001",
      totalOre: 45690,
      innholdId: innholdId(kv()),
      importert: NAA,
      betaling: { status: "koblet", transaksjonId: "t1" },
    });
    expect(h.varelinjer).toHaveLength(4);
  });

  it("identisk gjentakelse er «allerede» og skriver ingenting", () => {
    const forste = planleggImport([kv()], {}, grunnlag(), GRUPPER, NAA);
    const andre = planleggImport([kv()], forste.skriv, grunnlag(), GRUPPER, "senere");
    expect(andre.rader.map((r) => r.utfall)).toEqual(["allerede"]);
    expect(andre.skriv).toEqual({});
  });

  it("samme kildeId med annet innhold er «konflikt» og overskriver ikke", () => {
    const forste = planleggImport([kv()], {}, grunnlag(), GRUPPER, NAA);
    const endret = planleggImport([kv({ totalOre: 100 })], forste.skriv, grunnlag(), GRUPPER, NAA);
    expect(endret.rader.map((r) => r.utfall)).toEqual(["konflikt"]);
    expect(endret.skriv).toEqual({});
  });

  it("to nye kvitteringer til samme bankpost: begge uavklart, uansett rekkefølge", () => {
    const a = kv();
    const b = kv({ kildeId: "trumf-002" });
    const forventet = { status: "uavklart", grunn: "flere_kvitteringer" };
    for (const rekke of [
      [a, b],
      [b, a],
    ]) {
      const p = planleggImport(rekke, {}, grunnlag(), GRUPPER, NAA);
      expect(p.rader.map((r) => r.handletur.betaling)).toEqual([forventet, forventet]);
    }
  });

  it("også en ny kvittering med avvikende linjer eller flere kandidater gjør bankposten omstridt", () => {
    const avvik = kv({ kildeId: "avvik", linjer: [{ tekst: "Noe", belopOre: 1 }] });
    const p = planleggImport([kv(), avvik], {}, grunnlag(), GRUPPER, NAA);
    expect(p.rader.map((r) => r.handletur.betaling)).toEqual([
      { status: "uavklart", grunn: "flere_kvitteringer" },
      { status: "uavklart", grunn: "linjesum_avvik" },
    ]);
  });

  it("en lagret sikker kobling står; senere kvitteringer får «bankpost_brukt»", () => {
    const forste = planleggImport([kv()], {}, grunnlag(), GRUPPER, NAA);
    expect(forste.rader[0]!.handletur.betaling.status).toBe("koblet");
    for (const rekke of [
      [kv(), kv({ kildeId: "trumf-003" })],
      [kv({ kildeId: "trumf-003" }), kv()],
    ]) {
      const p = planleggImport(rekke, forste.skriv, grunnlag(), GRUPPER, NAA);
      const rad = (id: string) => p.rader.find((r) => r.kildeId === id)!;
      expect(rad("trumf-001").utfall).toBe("allerede");
      expect(rad("trumf-003").handletur.betaling).toEqual({
        status: "uavklart",
        grunn: "bankpost_brukt",
      });
    }
  });

  it("en lagret uavklart kvittering til samme bankpost gjør den omstridt for nye", () => {
    const lagret = planleggImport(
      [kv({ kildeId: "gammel", linjer: [] })],
      {},
      grunnlag(),
      GRUPPER,
      NAA,
    ).skriv;
    expect(lagret["trumf-gammel"]!.betaling).toEqual({
      status: "uavklart",
      grunn: "ufullstendige_linjer",
    });
    const p = planleggImport([kv()], lagret, grunnlag(), GRUPPER, NAA);
    expect(p.rader[0]!.handletur.betaling).toEqual({
      status: "uavklart",
      grunn: "flere_kvitteringer",
    });
  });

  it("netto etter rabatt lik totalen kobles; mengde × pris-avvik er bare informasjon", () => {
    const medMengde = kv({
      linjer: [
        {
          tekst: "Epler",
          mengde: 1,
          enhetsprisOre: 100,
          belopOre: 45690 - 300 + 500,
          rabattOre: 500,
        },
        { tekst: "Pant", art: "pant", belopOre: 300 },
      ],
    });
    const p = planleggImport([medMengde], {}, grunnlag(), GRUPPER, NAA);
    expect(p.rader[0]!.summer.differanseOre).toBe(0);
    expect(p.rader[0]!.summer.advarsler.map((a) => a.type)).toEqual(["mengde_pris"]);
    expect(p.rader[0]!.handletur.betaling.status).toBe("koblet");
  });

  it("ufullstendige eller uavstemte linjer kobles aldri; linjene beholdes med synlig årsak", () => {
    const tilfeller: [TrumfKvitteringInn, string][] = [
      [kv({ linjer: [] }), "ufullstendige_linjer"],
      [
        kv({ linjer: [{ tekst: "Uten beløp" }, { tekst: "Rest", belopOre: 45690 }] }),
        "ufullstendige_linjer",
      ],
      [kv({ linjer: [{ tekst: "Rabatt uten beløp", rabattOre: 100 }] }), "ufullstendige_linjer"],
      [kv({ totalOre: 45690, linjer: [{ tekst: "For lite", belopOre: 45680 }] }), "linjesum_avvik"],
      // Rabatten trukket to ganger i kildedata gir avvik, ikke en tvungen kobling.
      [
        kv({ linjer: [{ tekst: "Vare", belopOre: 45690 - 1000, rabattOre: 1000 }] }),
        "linjesum_avvik",
      ],
    ];
    for (const [k, grunn] of tilfeller) {
      const p = planleggImport([k], {}, grunnlag(), GRUPPER, NAA);
      expect(p.rader[0]!.utfall).toBe("ny");
      expect(p.rader[0]!.handletur.betaling).toEqual({ status: "uavklart", grunn });
      expect(p.skriv["trumf-trumf-001"]!.varelinjer).toHaveLength(k.linjer.length);
    }
  });

  it("uavklart betaling: kvitteringen og linjene lagres likevel separat", () => {
    const p = planleggImport([kv()], {}, grunnlag({ transaksjoner: [] }), GRUPPER, NAA);
    expect(p.rader[0]!.utfall).toBe("ny");
    expect(p.skriv["trumf-trumf-001"]!.betaling).toEqual({
      status: "uavklart",
      grunn: "ingen_kandidat",
    });
  });

  it("endret grunnlag siden forhåndsvisningen fanges per kvittering", () => {
    const forhand = planleggImport(
      [kv(), kv({ kildeId: "x", totalOre: 999 })],
      {},
      grunnlag(),
      GRUPPER,
      NAA,
    );
    const fersk = planleggImport(
      [kv(), kv({ kildeId: "x", totalOre: 999 })],
      {},
      grunnlag({ hendelser: [hendelse({ receiptId: "r9" })] }),
      GRUPPER,
      NAA,
    );
    expect([...endretSidenForhandsvisning(forhand, fersk)]).toEqual(["trumf-trumf-001"]);
  });

  it("leser bankgrunnlaget uten å endre det (ingen økonomi rørt)", () => {
    const g = grunnlag();
    const foer = JSON.stringify(g);
    planleggImport([kv()], {}, g, GRUPPER, NAA);
    expect(JSON.stringify(g)).toBe(foer);
  });
});

describe("lesHandleturer", () => {
  it("leser lagrede handleturer robust, også linjer i RTDB-objektform, nyeste først", () => {
    const p = planleggImport(
      [kv(), kv({ kildeId: "eldre", dato: "2026-11-01" })],
      {},
      grunnlag(),
      GRUPPER,
      NAA,
    );
    const lagret = JSON.parse(JSON.stringify(p.skriv)) as Record<string, Record<string, unknown>>;
    lagret["trumf-eldre"]!.varelinjer = {
      "0": { id: "l1", art: "vare", tekst: "Melk 1l", belopOre: 2290 },
    };
    const r = lesHandleturer({ ...lagret, ugyldig: { kildeId: "", dato: "x" } });
    expect(r.map((h) => h.kildeId)).toEqual(["trumf-001", "eldre"]);
    expect(r[1]!.varelinjer).toHaveLength(1);
    expect(handleturForTransaksjon(r, "t1")?.kildeId).toBe("trumf-001");
    expect(handleturForTransaksjon(r, "t9")).toBeUndefined();
  });
});

describe("dokumentert eksempel", () => {
  it("docs/arkitektur/dagligvarer-trumf.eksempel.json er gyldig og summerer til totalen", () => {
    const raw: unknown = JSON.parse(eksempelJson);
    const { kvitteringer, feil } = tolkBunke(raw);
    expect(feil).toEqual([]);
    expect(kvitteringer).toHaveLength(1);
    const k = kvitteringer[0]!;
    const s = summerHandletur(tilVarelinjer(k), k.totalOre);
    expect(s.differanseOre).toBe(0);
    expect(s.rabattOre).toBe(1500);
    expect(s.pantReturOre).toBe(300);
    expect(s.advarsler).toEqual([]);
  });
});
