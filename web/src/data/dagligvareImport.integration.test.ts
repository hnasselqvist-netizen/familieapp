/**
 * Dagligvaredetaljer fra Trumf (#59, ordre 8194721005) mot EKTE Firebase-
 * emulator, syntetisk familie og syntetiske data. Samme vei som appen:
 * `forhandsvisImport` (skrivefri) og `lagreImport` (fersk grunnlag, én
 * versjonsbetinget skriving av `dagligvarehandler`).
 *
 * Låser at økonomien (transaksjoner, hendelser, kvitteringer, budsjett) er
 * IDENTISK i eksportform, med prioriteter, før og etter; at bare
 * `dagligvarehandler` skrives; idempotens, konflikt, endret grunnlag og
 * samtidig skriving; og at andre handleturer, ukjente felt og prioriteter står.
 */
import { randomUUID } from "node:crypto";
import { signInWithCustomToken } from "firebase/auth";
import { type App as AdminApp, deleteApp, initializeApp } from "firebase-admin/app";
import { getAuth as getAdminAuth } from "firebase-admin/auth";
import { getDatabase as getAdminDatabase } from "firebase-admin/database";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  endretSidenForhandsvisning,
  lesHandleturer,
  planleggImport,
  tolkBunke,
} from "@domain/forsoning/dagligvarer";
import type { BudsjettGruppe } from "@app-types/budsjettfamilie";
import { DAGLIGVARE_FORMAT } from "@app-types/dagligvarer";
import {
  type Forhandsvisning,
  forhandsvisImport,
  lagreImport,
} from "./dagligvareImport.repository";
import { aktivSesjon } from "./auth.repository";
import { getFirebaseAuth } from "./firebase";
import { tilordneDagligvarekategori } from "./dagligvarekategorier.repository";

/** Samme regler som hook-laget injiserer. */
const REGLER = { tolkBunke, planleggImport, endretSidenForhandsvisning };

const FAM = `familie-dagligvarer-${randomUUID().slice(0, 8)}`;
const NAA = "2026-12-29T18:00:00.000Z";
let adminApp: AdminApp;
const db = () => getAdminDatabase(adminApp);
const eksport = async (sti: string) =>
  (await db().ref(`families/${FAM}/${sti}`).get()).exportVal() as unknown;

const mnd = () => Array.from({ length: 12 }, () => ({ budget: 0, spent: 0 }));
const GRUPPER = [
  { id: "g-mat", label: "Mat", items: [{ id: "p-dv", name: "Dagligvarer", months: mnd() }] },
] as unknown as BudsjettGruppe[];

const tx = (id: string, dato: string, tekst: string, belop: number) => ({
  id,
  dato,
  tekst,
  belop,
  retning: "ut",
  konto: "felles",
  status: "plassert",
});
const hendelse = (id: string, transaksjonId: string, belop: number, over = {}) => ({
  id,
  status: "ferdig",
  paaVentAarsak: null,
  transaksjonId,
  receiptId: null,
  fordelinger: [
    {
      plasseringId: "p-dv",
      plasseringType: "budget",
      plasseringNavn: "Dagligvarer",
      belop,
      eiere: [{ person: "Felles", prosent: 100 }],
    },
  ],
  dato: "2026-12-02",
  regelId: null,
  opprettet: NAA,
  oppdatert: NAA,
  ...over,
});

/** Kvittering: entydig kobling (t1), to kandidater (t2/t3), ingen treff, og delt post (t4). */
const kv = (kildeId: string, totalOre: number, over = {}) => ({
  kildeId,
  butikk: "KIWI Storgata",
  kjede: "KIWI",
  dato: "2026-12-01",
  totalOre,
  linjer: [
    { tekst: "Melk 1l", belopOre: 2290 },
    { tekst: "Brød", belopOre: totalOre - 2290 + 1000, rabattOre: 1000 },
  ],
  ...over,
});
const BUNKE = {
  format: DAGLIGVARE_FORMAT,
  kilde: "trumf",
  kvitteringer: [
    kv("sikker", 45690),
    kv("to", 12000),
    kv("ingen", 99900),
    kv("delt", 30000),
    { kildeId: "ugyldig", dato: "x" },
  ],
};

async function seed() {
  await db()
    .ref(`families/${FAM}`)
    .update({
      transaksjoner: [
        tx("t1", "2026-12-02", "KIWI STORGATA OSLO", 456.9),
        tx("t2", "2026-12-02", "KIWI STORGATA OSLO", 120),
        tx("t3", "2026-12-03", "KIWI STORGATA OSLO", 120),
        tx("t4", "2026-12-02", "KIWI STORGATA OSLO", 300),
      ],
      hendelser: [
        hendelse("h1", "t1", 456.9),
        hendelse("h2", "t2", 120),
        hendelse("h3", "t3", 120),
        hendelse("h4", "t4", 300, {
          fordelinger: [
            {
              plasseringId: "p-dv",
              plasseringType: "budget",
              plasseringNavn: "Dagligvarer",
              belop: 200,
              eiere: [],
            },
            {
              plasseringId: "p-annet",
              plasseringType: "budget",
              plasseringNavn: "Husholdning",
              belop: 100,
              eiere: [],
            },
          ],
        }),
      ],
      receipts: [{ id: "r-gammel", merchant: "REMA 1000", total: 10, ukjent: { a: 1 } }],
      budget: { mat: { ".priority": 3, navn: "Mat" } },
    });
  // Prioriteter i økonomien, så «identisk før og etter» også dekker dem.
  await db()
    .ref(`families/${FAM}/transaksjoner/0`)
    .setPriority(7, () => {});
  await db()
    .ref(`families/${FAM}/hendelser`)
    .setPriority("h", () => {});
}

async function okonomi() {
  return {
    transaksjoner: await eksport("transaksjoner"),
    hendelser: await eksport("hendelser"),
    receipts: await eksport("receipts"),
    budget: await eksport("budget"),
  };
}

const forhandsvis = async (bunke: unknown = BUNKE) => {
  const f = await forhandsvisImport(FAM, bunke, REGLER, GRUPPER, NAA, { fristMs: 5_000 });
  if (f.type !== "klar") throw new Error(`forhåndsvisning: ${f.type}`);
  return f;
};
const lagre = (f: Forhandsvisning<ReturnType<typeof planleggImport>, unknown>) =>
  lagreImport(FAM, f, REGLER, GRUPPER, NAA, { fristMs: 5_000 });

/** Teller REST-kall mot `dagligvarehandler`. `foerPut` kjøres før første PUT. */
function rest(valg: { foerPut?: () => Promise<void> } = {}) {
  const ekte = globalThis.fetch;
  const kall: string[] = [];
  let foer = valg.foerPut;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    if (!String(input).includes("/dagligvarehandler")) return ekte(input, init);
    const m = init?.method ?? "GET";
    kall.push(m);
    if (m === "PUT" && foer) {
      const f = foer;
      foer = undefined;
      await f();
    }
    return ekte(input, init);
  });
  return kall;
}

beforeAll(async () => {
  adminApp = initializeApp(
    {
      projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
      databaseURL: import.meta.env.VITE_FIREBASE_DATABASE_URL,
    },
    "integration-test-admin-dagligvarer",
  );
  const uid = `test-dagligvarer-${randomUUID()}`;
  await getAdminAuth(adminApp).createUser({ uid });
  await db().ref(`families/${FAM}/members/${uid}`).set(true);
  await signInWithCustomToken(
    getFirebaseAuth(),
    await getAdminAuth(adminApp).createCustomToken(uid),
  );
});

beforeEach(async () => {
  await db().ref(`families/${FAM}/dagligvarehandler`).remove();
  await seed();
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await db().ref(`families/${FAM}`).remove();
  await deleteApp(adminApp);
});

describe("Trumf-import mot emulatoren", () => {
  it("forhåndsvisning er skrivefri og viser kobling, uavklarte og ugyldige", async () => {
    const foer = await okonomi();
    const kall = rest();
    const f = await forhandsvis();
    expect(kall).toEqual(["GET"]);
    expect(await eksport("dagligvarehandler")).toBeNull();
    expect(await okonomi()).toEqual(foer);
    expect(f.feil.map((x) => x.kildeId)).toEqual(["ugyldig"]);
    expect(Object.fromEntries(f.plan.rader.map((r) => [r.kildeId, r.handletur.betaling]))).toEqual({
      sikker: {
        status: "koblet",
        transaksjonId: "t1",
        hendelseId: "h1",
        plasseringId: "p-dv",
        plasseringNavn: "Dagligvarer",
      },
      to: { status: "uavklart", grunn: "flere_kandidater" },
      ingen: { status: "uavklart", grunn: "ingen_kandidat" },
      delt: { status: "uavklart", grunn: "delt_post" },
    });
  });

  it("lagring: én skriving, varelinjer under handleturen, og økonomien identisk med prioriteter", async () => {
    const foer = await okonomi();
    const f = await forhandsvis();
    const kall = rest();
    expect(await lagre(f)).toEqual({
      type: "ferdig",
      per: { sikker: "lagret", to: "lagret", ingen: "lagret", delt: "lagret" },
    });
    expect(kall).toEqual(["GET", "PUT"]);
    expect(await okonomi()).toEqual(foer);
    const lagret = lesHandleturer(
      (await db().ref(`families/${FAM}/dagligvarehandler`).get()).val(),
    );
    expect(lagret).toHaveLength(4);
    const sikker = lagret.find((h) => h.kildeId === "sikker")!;
    expect(sikker.betaling).toMatchObject({ status: "koblet", transaksjonId: "t1" });
    expect(sikker.varelinjer.map((l) => [l.tekst, l.belopOre, l.rabattOre])).toEqual([
      ["Melk 1l", 2290, undefined],
      ["Brød", 44400, 1000],
    ]);
  });

  it("gjentatt import er en no-op: ingen PUT, noden uendret", async () => {
    await lagre(await forhandsvis());
    const etterForste = await eksport("dagligvarehandler");
    const f = await forhandsvis();
    expect(f.plan.rader.every((r) => r.utfall === "allerede")).toBe(true);
    const kall = rest();
    expect(await lagre(f)).toEqual({
      type: "ferdig",
      per: { sikker: "allerede", to: "allerede", ingen: "allerede", delt: "allerede" },
    });
    expect(kall).toEqual(["GET"]);
    expect(await eksport("dagligvarehandler")).toEqual(etterForste);
  });

  it("samme kilde-ID med annet innhold er konflikt og overskriver ikke", async () => {
    await lagre(await forhandsvis());
    const etterForste = await eksport("dagligvarehandler");
    const endret = { ...BUNKE, kvitteringer: [kv("sikker", 45690, { butikk: "KIWI Torget" })] };
    const r = await lagre(await forhandsvis(endret));
    expect(r).toEqual({ type: "ferdig", per: { sikker: "konflikt" } });
    expect(await eksport("dagligvarehandler")).toEqual(etterForste);
  });

  it("endret grunnlag etter forhåndsvisningen: den kvitteringen lagres ikke, de andre lagres", async () => {
    const f = await forhandsvis();
    // En annen klient kobler en kvittering til bankposten t1 etterpå.
    await db().ref(`families/${FAM}/hendelser/0/receiptId`).set("r-ny");
    const r = await lagre(f);
    expect(r).toEqual({
      type: "ferdig",
      per: { sikker: "endret_grunnlag", to: "lagret", ingen: "lagret", delt: "lagret" },
    });
    const lagret = (await db().ref(`families/${FAM}/dagligvarehandler`).get()).val() as object;
    expect(Object.keys(lagret).sort()).toEqual(["trumf-delt", "trumf-ingen", "trumf-to"]);
  });

  it("andre handleturer, ukjente felt og prioriteter står; samtidig skriving gir ny runde uten tap", async () => {
    await db()
      .ref(`families/${FAM}/dagligvarehandler/trumf-eldre`)
      .set({
        ".priority": 5,
        kilde: "trumf",
        kildeId: "eldre",
        butikk: "MENY Sentrum",
        kjede: "MENY",
        dato: "2026-11-01",
        totalOre: 100,
        varelinjer: [{ id: "l1", art: "vare", tekst: "Eple", belopOre: 100 }],
        innholdId: "x",
        betaling: { status: "uavklart", grunn: "ingen_kandidat" },
        importert: NAA,
        fremtidig: { ".value": 1, ".priority": 9 },
      });
    const eldre = (await eksport("dagligvarehandler/trumf-eldre")) as object;
    const f = await forhandsvis({ ...BUNKE, kvitteringer: [kv("sikker", 45690)] });
    const kall = rest({
      foerPut: () =>
        db()
          .ref(`families/${FAM}/dagligvarehandler/trumf-samtidig`)
          .set({ kilde: "trumf", kildeId: "samtidig", dato: "2026-11-02", totalOre: 1 }),
    });
    expect(await lagre(f)).toEqual({ type: "ferdig", per: { sikker: "lagret" } });
    expect(kall).toEqual(["GET", "PUT", "GET", "PUT"]);
    expect(await eksport("dagligvarehandler/trumf-eldre")).toEqual(eldre);
    const naa = (await db().ref(`families/${FAM}/dagligvarehandler`).get()).val() as object;
    expect(Object.keys(naa).sort()).toEqual(["trumf-eldre", "trumf-samtidig", "trumf-sikker"]);
  });

  it("forhåndsvisningen er bundet til familie og sesjon: en annen gir «utdatert» uten noen REST-kall", async () => {
    const sesjon = aktivSesjon();
    expect(sesjon).toBeTruthy();
    const f = await forhandsvisImport(FAM, BUNKE, REGLER, GRUPPER, NAA, {
      fristMs: 5_000,
      sesjon: sesjon!,
    });
    if (f.type !== "klar") throw new Error(f.type);
    expect(f.kontekst).toEqual({ familyId: FAM, sesjon });
    const foer = await okonomi();
    const ekte = globalThis.fetch;
    const kall: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      kall.push(`${init?.method ?? "GET"} ${String(input)}`);
      return ekte(input, init);
    });
    // En annen sesjon (f.eks. ny innlogging) og en annen familie.
    expect(
      await lagreImport(FAM, f, REGLER, GRUPPER, NAA, { fristMs: 5_000, sesjon: "annen-sesjon" }),
    ).toEqual({ type: "utdatert" });
    expect(await lagreImport(FAM, f, REGLER, GRUPPER, NAA, { fristMs: 5_000 })).toEqual({
      type: "utdatert",
    });
    expect(
      await lagreImport(`${FAM}-annen`, f, REGLER, GRUPPER, NAA, {
        fristMs: 5_000,
        sesjon: sesjon!,
      }),
    ).toEqual({ type: "utdatert" });
    expect(kall).toEqual([]);
    vi.restoreAllMocks();
    expect(await eksport("dagligvarehandler")).toBeNull();
    expect(await okonomi()).toEqual(foer);
    // Samme familie og sesjon lagrer som vanlig.
    expect(
      await lagreImport(FAM, f, REGLER, GRUPPER, NAA, { fristMs: 5_000, sesjon: sesjon! }),
    ).toMatchObject({ type: "ferdig" });
  });
  it("lagrer kategorisering separat uten å overskrive en samtidig tilordning", async () => {
    const sesjon = aktivSesjon();
    expect(sesjon).not.toBeNull();
    if (!sesjon) throw new Error("Mangler emulatorsesjon");
    const okonomi = await eksport("hendelser");
    const handleturer = await eksport("dagligvarehandler");
    const nokkel = "7465737476617265";
    const kategori = { kategori: "Basisvarer", underkategori: "Brød" };
    expect(await tilordneDagligvarekategori(FAM, nokkel, kategori, "tidligere-sesjon")).toEqual({
      type: "byttet",
    });
    expect(await tilordneDagligvarekategori(FAM, nokkel, kategori, sesjon)).toMatchObject({
      type: "lagret",
    });
    expect(await tilordneDagligvarekategori(FAM, nokkel, { kategori: "Snacks" }, sesjon)).toEqual({
      type: "stopp",
      utfall: "allerede-kategorisert",
    });
    expect(await eksport(`dagligvarekategorier/${nokkel}`)).toEqual(kategori);
    expect(await eksport("hendelser")).toEqual(okonomi);
    expect(await eksport("dagligvarehandler")).toEqual(handleturer);
  });
});
