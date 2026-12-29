import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { deleteApp, initializeApp } from "firebase-admin/app";
import { getDatabase } from "firebase-admin/database";
import { DATABASE_URL, E2E_USER, FAMILY_ID, PROJECT_ID } from "../e2e/seed-config.mjs";

/**
 * Første Trumf-versjon i Dagligvarer (#59, ordre 8194721005) — KUN mot
 * Firebase-emulatoren, syntetiske data, ekte React-UI på mobilbredde:
 * last inn bunke → skrivefri forhåndsvisning → lagre én gang → varelinjene
 * vises under Dagligvarer. Økonomien leses rett fra emulatoren og er
 * identisk før og etter; gjentatt import lagrer ingenting.
 */
const FAM = `families/${FAMILY_ID}`;

async function medDb<T>(fn: (db: ReturnType<typeof getDatabase>) => Promise<T>): Promise<T> {
  const app = initializeApp(
    { projectId: PROJECT_ID, databaseURL: DATABASE_URL },
    `e2e-trumf-${Date.now()}-${Math.random()}`,
  );
  try {
    return await fn(getDatabase(app));
  } finally {
    await deleteApp(app);
  }
}
const les = (node: string) => medDb(async (db) => (await db.ref(`${FAM}/${node}`).get()).val());
const sett = (noder: Record<string, unknown>) =>
  medDb(async (db) => {
    for (const [node, verdi] of Object.entries(noder)) await db.ref(`${FAM}/${node}`).set(verdi);
  });
const okonomi = async () => ({
  transaksjoner: await les("transaksjoner"),
  hendelser: await les("hendelser"),
  receipts: await les("receipts"),
  budget: await les("budget"),
});

const DATO = new Date().toISOString().slice(0, 10); // inneværende måned
/** Det dokumenterte eksempelet, flyttet til i dag, pluss én uten banktreff. */
const EKSEMPEL = JSON.parse(
  readFileSync(
    resolve(process.cwd(), "../docs/arkitektur/dagligvarer-trumf.eksempel.json"),
    "utf8",
  ),
) as { kvitteringer: Record<string, unknown>[] };
const BUNKE = {
  ...EKSEMPEL,
  kvitteringer: [
    { ...EKSEMPEL.kvitteringer[0], dato: DATO },
    {
      kildeId: "EKSEMPEL-0002",
      butikk: "KIWI Eksempelveien",
      kjede: "KIWI",
      dato: DATO,
      totalOre: 4990,
      linjer: [{ tekst: "Kaffe", belopOre: 4990 }],
    },
  ],
};

async function loggInn(page: Page) {
  await page.goto("/");
  await page.getByPlaceholder("din@epost.no").fill(E2E_USER.email);
  await page.getByPlaceholder("••••••••").fill(E2E_USER.password);
  await page.getByRole("button", { name: "Logg inn" }).click();
  await expect(page.getByPlaceholder("din@epost.no")).not.toBeVisible();
}

test.afterEach(async () => {
  await sett({
    transaksjoner: null,
    hendelser: null,
    receipts: null,
    budget: null,
    dagligvarehandler: null,
  });
});

test("Trumf: forhåndsvis → lagre → Dagligvarer viser linjene; økonomien er urørt og gjentak er no-op", async ({
  page,
}) => {
  await sett({
    dagligvarehandler: null,
    transaksjoner: [
      {
        id: "e2e-t1",
        dato: DATO,
        tekst: "KIWI EKSEMPELVEIEN",
        belop: 157.7,
        retning: "ut",
        konto: "felles",
        status: "plassert",
      },
    ],
    hendelser: [
      {
        id: "e2e-h1",
        status: "ferdig",
        transaksjonId: "e2e-t1",
        fordelinger: [
          {
            plasseringId: "dagligvarer",
            plasseringType: "budget",
            plasseringNavn: "Dagligvarer",
            belop: 157.7,
            eiere: [{ person: "Felles", prosent: 100 }],
          },
        ],
        dato: DATO,
        opprettet: "2026-11-01T10:00:00.000Z",
        oppdatert: "2026-11-01T10:00:00.000Z",
      },
    ],
    receipts: [{ id: "e2e-r-gammel", merchant: "Syntetisk", total: 10, matchingStatus: "matched" }],
    budget: { mat: { dagligvarer: { name: "Dagligvarer", months: {} } } },
  });
  const foer = await okonomi();
  await page.setViewportSize({ width: 390, height: 844 });
  await loggInn(page);

  await page.goto("/forvaltning/kvitteringer");
  await page.getByRole("link", { name: "Dagligvaredetaljer fra Trumf ›" }).click();
  await page.getByLabel("Eller lim inn").fill(JSON.stringify(BUNKE));
  await page.getByRole("button", { name: "Forhåndsvis" }).click();

  const fv = page.getByRole("region", { name: "Forhåndsvisning" });
  await expect(fv.getByText("2 nye · 0 allerede lagret · 0 konflikter · 0 ugyldige")).toBeVisible();
  await expect(fv.getByText("Koblet til bankposten på Dagligvarer")).toBeVisible();
  await expect(fv.getByText(/Betaling uavklart: ingen bankpost/)).toBeVisible();
  expect(await les("dagligvarehandler")).toBeNull();
  expect(await okonomi()).toEqual(foer);

  await fv.getByRole("button", { name: "Lagre 2 handleturer" }).click();
  await expect(page.getByRole("status").getByText("Bunken er lagret.")).toBeVisible();
  const lagret = (await les("dagligvarehandler")) as Record<string, Record<string, unknown>>;
  expect(Object.keys(lagret).sort()).toEqual(["trumf-EKSEMPEL-0001", "trumf-EKSEMPEL-0002"]);
  expect(lagret["trumf-EKSEMPEL-0001"]!.betaling).toMatchObject({
    status: "koblet",
    transaksjonId: "e2e-t1",
  });
  expect(await okonomi()).toEqual(foer);

  // Gjentatt import: ingenting nytt, ingenting skrives.
  await page.getByRole("button", { name: "Forhåndsvis" }).click();
  await expect(fv.getByText("0 nye · 2 allerede lagret · 0 konflikter · 0 ugyldige")).toBeVisible();
  await expect(fv.getByRole("button", { name: "Lagre 0 handleturer" })).toBeDisabled();
  expect(await les("dagligvarehandler")).toEqual(lagret);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    "390 px uten vannrett rulling",
  ).toBe(true);
  await page.screenshot({ path: "test-results/dagligvarer-trumf-390.png", fullPage: true });

  // Dagligvarer: eksisterende detaljvisning viser linjene og det uavklarte.
  await page.goto("/forvaltning/okonomi?omrade=kostnader");
  await page.getByText("Mat og dagligvarer").first().click();
  await page.getByRole("button", { name: "Vis hendelser bak dette tallet" }).first().click();
  const dialog = page.getByRole("dialog").last();
  await expect(
    dialog.getByText(/Varelinjer fra Trumf: 1 av 1 post er dokumentert\./),
  ).toBeVisible();
  await expect(
    dialog.getByText("1 handletur med uavklart betaling er ikke med i summen:"),
  ).toBeVisible();
  await dialog.getByText("Varelinjer fra Trumf · KIWI Eksempelveien (5)").click();
  await expect(dialog.getByText("Lettmelk 1 l")).toBeVisible();
  await expect(dialog.getByText("Rabatt (trukket fra)").first()).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    "390 px uten vannrett rulling i drilldown",
  ).toBe(true);
  await page.screenshot({ path: "test-results/dagligvarer-drilldown-390.png" });
  expect(await okonomi()).toEqual(foer);
});
