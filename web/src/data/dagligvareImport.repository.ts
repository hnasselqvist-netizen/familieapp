/**
 * Importflyten for dagligvaredetaljer fra Trumf (#59, ordre 8194721005),
 * uten React. Domenereglene injiseres (`DagligvareRegler`), så emulatortestene
 * kjører nøyaktig samme vei som appen.
 *
 * 1. `forhandsvisImport` er skrivefri: bunken tolkes, og planen lages mot en
 *    FERSK serverlesing av transaksjoner, hendelser, kvitteringer og
 *    `dagligvarehandler` (aldri SDK-cachen).
 * 2. `lagreImport` leser bankgrunnlaget fersk på nytt, og planlegger på nytt
 *    inne i den versjonsbetingede skrivingen av `dagligvarehandler`. En
 *    kvittering hvis koblingsforslag er endret siden forhåndsvisningen,
 *    lagres ikke («endret grunnlag»). Resten lagres i én skriving.
 *
 * Bare `dagligvarehandler` skrives. Økonomien (transaksjoner, hendelser,
 * kvitteringer, regler, budsjett) leses, men endres aldri.
 */
import { dagligvarehandlerPath, lagreHandleturer } from "./dagligvarer.repository";
import { type FerskLesing, lesForsoningNodeFersk, nodeListe } from "./forsoningSkriving.repository";
import { fraEksport } from "./gaver.repository";
import { kjorVersjonertPost } from "./versjonertPost";
import type { BudsjettGruppe } from "@app-types/budsjettfamilie";
import type { TrumfKvitteringInn } from "@app-types/dagligvarer";
import type { FamilyId } from "@app-types/family";
import type { HendelseRecord, KvitteringRecord, TransaksjonRecord } from "@app-types/forsoning";

/**
 * Domenereglene importflyten bruker, injisert av hook-laget (samme mønster
 * som `ItemMatchRules`): datalaget kjenner ikke `domain/`, og emulatortestene
 * kobler inn nøyaktig de samme rene reglene som appen.
 */
export interface DagligvareRegler<Plan extends PlanForm, Feil> {
  tolkBunke: (raw: unknown) => { kvitteringer: TrumfKvitteringInn[]; feil: Feil[] };
  planleggImport: (
    kvitteringer: readonly TrumfKvitteringInn[],
    eksisterende: Readonly<Record<string, unknown>>,
    grunnlag: {
      transaksjoner: readonly TransaksjonRecord[];
      hendelser: readonly HendelseRecord[];
      receipts: readonly KvitteringRecord[];
    },
    budgetGroups: readonly BudsjettGruppe[],
    naa: string,
  ) => Plan;
  endretSidenForhandsvisning: (forhand: Plan, fersk: Plan) => Set<string>;
}

/** Det datalaget trenger å vite om en plan. */
export interface PlanForm {
  rader: { kildeId: string; nokkel: string; utfall: "ny" | "allerede" | "konflikt" }[];
  skriv: Record<string, unknown>;
}

export const DAGLIGVARE_FRIST_MS = 15_000;

export type IkkeLest = { type: "ikkeLest" | "avvist" | "byttet" };

export interface Forhandsvisning<Plan extends PlanForm = PlanForm, Feil = unknown> {
  type: "klar";
  kvitteringer: TrumfKvitteringInn[];
  feil: Feil[];
  plan: Plan;
  /**
   * Familien og påloggingssesjonen forhåndsvisningen ble laget i. Lagring
   * fra en annen familie eller sesjon avvises før noe leses eller skrives.
   */
  kontekst: { familyId: FamilyId; sesjon: string | null };
}

/** Forhåndsvisningen hører til en annen familie eller pålogging: forhåndsvis på nytt. */
export type Utdatert = { type: "utdatert" };

type Valg = { fristMs?: number; sesjon?: string };

async function lesBankgrunnlag(familyId: FamilyId, valg: Valg) {
  const v = {
    fristMs: valg.fristMs ?? DAGLIGVARE_FRIST_MS,
    ...(valg.sesjon ? { sesjon: valg.sesjon } : {}),
  };
  const [t, h, r] = await Promise.all([
    lesForsoningNodeFersk(familyId, "transaksjoner", v),
    lesForsoningNodeFersk(familyId, "hendelser", v),
    lesForsoningNodeFersk(familyId, "receipts", v),
  ]);
  const ikke = [t, h, r].find(
    (x): x is Exclude<FerskLesing, { type: "lest" }> => x.type !== "lest",
  );
  if (ikke) return ikke;
  const liste = <T>(x: FerskLesing) =>
    nodeListe<T>(fraEksport((x as { eksport: unknown }).eksport)).filter(Boolean);
  return {
    type: "lest" as const,
    grunnlag: {
      transaksjoner: liste<TransaksjonRecord>(t),
      hendelser: liste<HendelseRecord>(h),
      receipts: liste<KvitteringRecord>(r),
    },
  };
}

/** Skrivefri lesing av `dagligvarehandler` (verdiform), fersk fra serveren. */
async function lesHandlerFersk(familyId: FamilyId, valg: Valg) {
  let lest: unknown = null;
  const r = await kjorVersjonertPost<"lest">(
    dagligvarehandlerPath(familyId),
    (eksport) => {
      lest = fraEksport(eksport);
      return { type: "stopp", utfall: "lest" };
    },
    {
      fristMs: valg.fristMs ?? DAGLIGVARE_FRIST_MS,
      logg: "dagligvarer",
      ...(valg.sesjon ? { sesjon: valg.sesjon } : {}),
    },
  );
  if (r.type !== "stopp") return { type: r.type === "lagret" ? "ikkeLest" : r.type } as IkkeLest;
  const v =
    lest && typeof lest === "object" && !Array.isArray(lest)
      ? (lest as Record<string, unknown>)
      : {};
  return { type: "lest" as const, handler: v };
}

/** Tolker og forhåndsviser en bunke. Skriver aldri. */
export async function forhandsvisImport<Plan extends PlanForm, Feil>(
  familyId: FamilyId,
  raw: unknown,
  regler: DagligvareRegler<Plan, Feil>,
  budgetGroups: readonly BudsjettGruppe[],
  naa: string,
  valg: Valg = {},
): Promise<Forhandsvisning<Plan, Feil> | IkkeLest> {
  const { kvitteringer, feil } = regler.tolkBunke(raw);
  const bank = await lesBankgrunnlag(familyId, valg);
  if (bank.type !== "lest") return { type: bank.type };
  const handler = await lesHandlerFersk(familyId, valg);
  if (handler.type !== "lest") return handler;
  return {
    type: "klar",
    kvitteringer,
    feil,
    kontekst: { familyId, sesjon: valg.sesjon ?? null },
    plan: regler.planleggImport(kvitteringer, handler.handler, bank.grunnlag, budgetGroups, naa),
  };
}

export type LagretUtfall = "lagret" | "allerede" | "konflikt" | "endret_grunnlag";

export interface Lagringsresultat {
  type: "ferdig";
  /** Resultat per kvittering (kilde-ID → utfall). */
  per: Record<string, LagretUtfall>;
}

/**
 * Lagrer bunken én gang. En forhåndsvisning fra en annen familie eller
 * påloggingssesjon gir «utdatert» uten lesing eller skriving. Planlegges på nytt mot fersk grunnlag; kvitteringer
 * med endret grunnlag eller konflikt skrives ikke, identiske gjentakelser er
 * «allerede». `ukjent` betyr at skrivingen ble sendt uten svar: les på nytt
 * (forhåndsvis) for å se om den ble lagret — en ny lagring kan aldri gi
 * duplikater, siden kilde-ID-en er nøkkelen.
 */
export async function lagreImport<Plan extends PlanForm, Feil>(
  familyId: FamilyId,
  forhand: Forhandsvisning<Plan, Feil>,
  regler: DagligvareRegler<Plan, Feil>,
  budgetGroups: readonly BudsjettGruppe[],
  naa: string,
  valg: Valg = {},
): Promise<Lagringsresultat | IkkeLest | Utdatert | { type: "ukjent" }> {
  if (forhand.kontekst.familyId !== familyId || forhand.kontekst.sesjon !== (valg.sesjon ?? null)) {
    return { type: "utdatert" };
  }
  const bank = await lesBankgrunnlag(familyId, valg);
  if (bank.type !== "lest") return { type: bank.type };
  const r = await lagreHandleturer<Record<string, LagretUtfall>>(
    familyId,
    (fersk) => {
      const plan = regler.planleggImport(
        forhand.kvitteringer,
        fersk,
        bank.grunnlag,
        budgetGroups,
        naa,
      );
      const endret = regler.endretSidenForhandsvisning(forhand.plan, plan);
      const per: Record<string, LagretUtfall> = {};
      const nye: Record<string, unknown> = {};
      for (const rad of plan.rader) {
        if (rad.utfall === "ny" && endret.has(rad.nokkel)) per[rad.kildeId] = "endret_grunnlag";
        else if (rad.utfall === "ny") {
          per[rad.kildeId] = "lagret";
          nye[rad.nokkel] = plan.skriv[rad.nokkel];
        } else per[rad.kildeId] = rad.utfall;
      }
      return Object.keys(nye).length > 0
        ? { type: "skriv", nye, utfall: per }
        : { type: "stopp", utfall: per };
    },
    {
      fristMs: valg.fristMs ?? DAGLIGVARE_FRIST_MS,
      ...(valg.sesjon ? { sesjon: valg.sesjon } : {}),
    },
  );
  if (r.type === "lagret" || r.type === "stopp") return { type: "ferdig", per: r.utfall };
  if (r.type === "ukjent") return { type: "ukjent" };
  return { type: r.type };
}
