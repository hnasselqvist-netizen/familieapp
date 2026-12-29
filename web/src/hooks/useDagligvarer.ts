import { useCallback, useEffect, useMemo, useState } from "react";
import { aktivSesjon } from "@data/auth.repository";
import { subscribeBudgetGroups } from "@data/budsjettfamilie.repository";
import {
  type Forhandsvisning,
  type IkkeLest,
  type Lagringsresultat,
  type Utdatert,
  forhandsvisImport,
  lagreImport,
} from "@data/dagligvareImport.repository";
import { subscribeDagligvarehandler } from "@data/dagligvarer.repository";
import {
  type BunkeFeil,
  type ImportPlan,
  endretSidenForhandsvisning,
  lesHandleturer,
  planleggImport,
  tolkBunke,
} from "@domain/forsoning/dagligvarer";
import type { BudsjettGruppe } from "@app-types/budsjettfamilie";
import type { Handletur } from "@app-types/dagligvarer";
import { ForsoningSkrivingStengt, forsoningSkrivingAktiv } from "./forsoningAktivering";
import { useFamilyId } from "./useFamilyId";

/** Domenereglene datalaget kjører importen med (samme som emulatortestene). */
const REGLER = { tolkBunke, planleggImport, endretSidenForhandsvisning };

export type DagligvareForhandsvisning = Forhandsvisning<ImportPlan, BunkeFeil>;
export type LagretHandletur = Handletur & { nokkel: string };

export interface UseDagligvarerResult {
  /** Lagrede handleturer, nyeste først. `null` til første lesing er kommet. */
  handleturer: LagretHandletur[] | null;
  /** Budsjettet er lest (koblingsforslaget trenger Dagligvarer-posten). */
  klar: boolean;
  budgetGroups: BudsjettGruppe[];
  skrivingAktiv: boolean;
  /** Skrivefri forhåndsvisning mot fersk serverlesing. */
  forhandsvis: (raw: unknown) => Promise<DagligvareForhandsvisning | IkkeLest>;
  /** Lagrer bunken én gang (se `lagreImport`). Avvises mens porten er av. */
  lagre: (
    f: DagligvareForhandsvisning,
  ) => Promise<Lagringsresultat | IkkeLest | Utdatert | { type: "ukjent" }>;
}

/** Bare lesing av lagrede handleturer (Dagligvarer-drilldown). */
export function useHandleturer(): LagretHandletur[] | null {
  const familyId = useFamilyId();
  const [raw, setRaw] = useState<{ fam: string; v: unknown } | null>(null);
  useEffect(
    () => subscribeDagligvarehandler(familyId, (v) => setRaw({ fam: familyId, v })),
    [familyId],
  );
  return useMemo(
    () => (raw && raw.fam === familyId ? lesHandleturer(raw.v) : null),
    [raw, familyId],
  );
}

/**
 * Dagligvaredetaljer fra Trumf (#59, ordre 8194721005): innlasting med
 * skrivefri forhåndsvisning og én samlet lagring. Bare
 * `dagligvarehandler` skrives; økonomien leses fersk, men endres aldri.
 */
export function useDagligvarer(): UseDagligvarerResult {
  const familyId = useFamilyId();
  const handleturer = useHandleturer();
  const [budsjett, setBudsjett] = useState<{ fam: string; g: BudsjettGruppe[] } | null>(null);
  useEffect(
    () => subscribeBudgetGroups(familyId, (g) => setBudsjett({ fam: familyId, g })),
    [familyId],
  );
  const klar = !!budsjett && budsjett.fam === familyId;
  const budgetGroups = useMemo(() => (klar ? budsjett!.g : []), [klar, budsjett]);
  const skrivingAktiv = forsoningSkrivingAktiv();

  const forhandsvis = useCallback(
    (raw: unknown) => {
      const sesjon = aktivSesjon();
      return forhandsvisImport(familyId, raw, REGLER, budgetGroups, new Date().toISOString(), {
        ...(sesjon ? { sesjon } : {}),
      });
    },
    [familyId, budgetGroups],
  );

  const lagre = useCallback(
    async (f: DagligvareForhandsvisning) => {
      if (!forsoningSkrivingAktiv()) throw new ForsoningSkrivingStengt();
      const sesjon = aktivSesjon();
      return lagreImport(familyId, f, REGLER, budgetGroups, new Date().toISOString(), {
        ...(sesjon ? { sesjon } : {}),
      });
    },
    [familyId, budgetGroups],
  );

  return { handleturer, klar, budgetGroups, skrivingAktiv, forhandsvis, lagre };
}
