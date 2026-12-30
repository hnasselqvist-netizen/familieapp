import { createBrowserRouter, Navigate, type RouteObject } from "react-router-dom";
import { GangenScreen } from "@features/hverdagsflyt/gangen/GangenScreen";
import { DagligvareoversiktScreen } from "@features/hverdagsflyt/forvaltning/dagligvarer/DagligvareoversiktScreen";
import { GaverScreen } from "@features/hverdagsflyt/familie/gaver/GaverScreen";
import { HjemFamilieScreen } from "@features/hverdagsflyt/familie/HjemFamilieScreen";
import { MealLibraryScreen } from "@features/hverdagsflyt/mat/bibliotek/MealLibraryScreen";
import { FreezerScreen } from "@features/hverdagsflyt/mat/freezer/FreezerScreen";
import { HandlelisteScreen } from "@features/hverdagsflyt/mat/handleliste/HandlelisteScreen";
import { MatLayout } from "@features/hverdagsflyt/mat/MatLayout";
import { RecipesScreen } from "@features/hverdagsflyt/mat/kokebok/RecipesScreen";
import { PlanScreen } from "@features/hverdagsflyt/mat/plan/PlanScreen";
import { ArsbudsjettScreen } from "@features/hverdagsflyt/forvaltning/arsbudsjett/ArsbudsjettScreen";
import { DagligvarerScreen } from "@features/hverdagsflyt/forvaltning/dagligvarer/DagligvarerScreen";
import { KvitteringsinnboksScreen } from "@features/hverdagsflyt/forvaltning/kvitteringer/KvitteringsinnboksScreen";
import { TransaksjonsoversiktScreen } from "@features/hverdagsflyt/forvaltning/transaksjoner/TransaksjonsoversiktScreen";
import { RegelsenterScreen } from "@features/hverdagsflyt/forvaltning/regelsenter/RegelsenterScreen";
import { AvstemmingScreen } from "@features/hverdagsflyt/forvaltning/avstemming/AvstemmingScreen";
import { LonnsdagsrundeScreen } from "@features/hverdagsflyt/forvaltning/runde/LonnsdagsrundeScreen";
import { MellomvaerendeScreen } from "@features/hverdagsflyt/forvaltning/mellomvaerende/MellomvaerendeScreen";
import { ForvaltningHub } from "@features/hverdagsflyt/forvaltning/hub/ForvaltningHub";
import { ForvaltningLayout } from "@features/hverdagsflyt/forvaltning/ForvaltningLayout";
import { HistorikkeksportScreen } from "@features/hverdagsflyt/mer/HistorikkeksportScreen";
import { MerScreen } from "@features/hverdagsflyt/mer/MerScreen";
import { OkonomiScreen } from "@features/hverdagsflyt/forvaltning/okonomi/OkonomiScreen";
import { okonomiLenke } from "@features/hverdagsflyt/forvaltning/okonomi/okonomiLenke";
import { SpilleromScreen } from "@features/hverdagsflyt/forvaltning/spillerom/SpilleromScreen";
import { AppLayout } from "./AppLayout";

/**
 * Det tiltenkte rutetreet for hele Hverdagsflyt (§Fase 0, punkt 5),
 * satt opp i sin helhet nå — ikke bare for Fryser — slik at neste
 * migrerte modul slår inn i en eksisterende rute i stedet for å kreve
 * en ny routing-diskusjon. Se LegacyBridge for hvordan ikke-migrerte
 * områder håndteres i mellomtiden.
 *
 * Eksportert som en egen `routes`-liste (§Kontrolltårn-handoff, Issue #20,
 * "hovedløft") slik at `router.test.tsx` kan bygge en `createMemoryRouter`
 * av NØYAKTIG samme rutetre i stedet for å duplisere det — kun
 * `createBrowserRouter` (produksjon) vs. `createMemoryRouter` (test)
 * skiller seg.
 */
export const routes: RouteObject[] = [
  {
    path: "/",
    element: <AppLayout />,
    children: [
      { index: true, element: <GangenScreen /> },
      {
        path: "mat",
        element: <MatLayout />,
        children: [
          { index: true, element: <Navigate to="/mat/plan" replace /> },
          { path: "plan", element: <PlanScreen /> },
          { path: "bibliotek", element: <MealLibraryScreen /> },
          { path: "kokebok", element: <RecipesScreen /> },
          { path: "handle", element: <HandlelisteScreen /> },
          { path: "fryser", element: <FreezerScreen /> },
        ],
      },
      {
        path: "forvaltning",
        // Fast fanerad for rommets fem deler (#59), som Kjøkkenets MatLayout.
        element: <ForvaltningLayout />,
        children: [
          // Indeksen er React-inngangen etter R3b-cutover (forsoningsporten
          // PÅ, legacy-setterne sperret); med porten AV (rollback) er den
          // broen til legacy — se ForvaltningHub.
          { index: true, element: <ForvaltningHub /> },
          // Spillerom er ett rom (#59): oversikten og detaljene er slått sammen
          // på /spillerom; den gamle oversikt-adressen sender dit.
          { path: "oversikt", element: <Navigate to="/forvaltning/spillerom" replace /> },
          { path: "spillerom", element: <SpilleromScreen /> },
          // Inntekter, kostnader og sparing som én flate (#59). De tidligere
          // separate skjermene sender hit med riktig område valgt.
          { path: "okonomi", element: <OkonomiScreen /> },
          { path: "okonomi/dagligvarer", element: <DagligvareoversiktScreen /> },
          { path: "budsjett", element: <Navigate to={okonomiLenke("kostnader")} replace /> },
          { path: "inntekter", element: <Navigate to={okonomiLenke("inntekter")} replace /> },
          { path: "sparing", element: <Navigate to={okonomiLenke("sparing")} replace /> },
          { path: "arsbudsjett", element: <ArsbudsjettScreen /> },
          // Skriver bak forsoningsporten (§hooks/regelsenterAktivering.ts).
          { path: "regelsenter", element: <RegelsenterScreen /> },
          // Skriver receipts bak forsoningsporten (ADR 0002).
          { path: "kvitteringer", element: <KvitteringsinnboksScreen /> },
          // Dagligvaredetaljer fra Trumf (#59): skriver bare sin egen node,
          // `dagligvarehandler`, bak forsoningsporten.
          { path: "dagligvarer", element: <DagligvarerScreen /> },
          // Bankimport/behandling: skriver transaksjoner/hendelser bak
          // forsoningsporten (ADR 0002).
          { path: "transaksjoner", element: <TransaksjonsoversiktScreen /> },
          // Lønnsdagsrunden (#59): ledet rute gjennom stegene over, uten
          // egen lagret state — status utledes av dataene.
          { path: "runde", element: <LonnsdagsrundeScreen /> },
          // Saldoavstemming per konto og kalendermåned (#59). Skriver bare
          // sin egen node, `saldokontroller`.
          { path: "avstemming", element: <AvstemmingScreen /> },
          // Mellomværende (#95): avtalen i `mellomvaerender`, kostnad og
          // oppgjør som manuelle hendelser bak forsoningsporten.
          { path: "mellomvaerende", element: <MellomvaerendeScreen /> },
        ],
      },
      // Hjem & familie samler inngangene til gaver og dagligvareoversikten.
      {
        path: "hjem-familie",
        children: [
          { index: true, element: <HjemFamilieScreen /> },
          { path: "gaver", element: <GaverScreen /> },
        ],
      },
      // «Mer» (#59): React-meny med direkte lenker til flyttede verktøy og
      // en merket vei til dagens app for resten.
      { path: "verktoy", element: <MerScreen /> },
      { path: "verktoy/historikkeksport", element: <HistorikkeksportScreen /> },
    ],
  },
];

export const router = createBrowserRouter(routes);
