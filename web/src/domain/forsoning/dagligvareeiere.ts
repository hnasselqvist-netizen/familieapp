import type { Eierandel, Varelinje } from "@app-types/forsoning";
import { nettoOre } from "./varelinjer";

export const EIERE = ["Felles", "Helen", "Eivind", "Uavklart eier"] as const;
export type Dagligvareeier = (typeof EIERE)[number];
export type Eierfilter = "Alle" | Dagligvareeier;
export type Eierbelop = Record<Dagligvareeier, number>;

export const tommeEierbelop = (): Eierbelop => ({
  Felles: 0,
  Helen: 0,
  Eivind: 0,
  "Uavklart eier": 0,
});

/** Fordel hver bokførte plassering med signert ørebeløp og stabil restfordeling. */
export function fordelEierbelop(ore: number, andeler: readonly Eierandel[]): Eierbelop {
  const grunnlag = tommeEierbelop();
  for (const andel of Array.isArray(andeler) ? andeler : []) {
    const { person, prosent } = andel ?? {};
    if (typeof prosent !== "number" || !Number.isFinite(prosent) || prosent <= 0) continue;
    const eier = EIERE.find((navn) => navn === person) ?? "Uavklart eier";
    grunnlag[eier] += prosent;
  }
  const oppgitt = EIERE.reduce((sum, eier) => sum + grunnlag[eier], 0);
  if (oppgitt > 100 + 1e-8) return { ...tommeEierbelop(), "Uavklart eier": ore };
  // Manglende andel blir synlig, også for eldre poster uten eierfelt.
  grunnlag["Uavklart eier"] += Math.max(0, 100 - oppgitt);
  const total = Math.max(100, oppgitt);
  let sumProsent = 0;
  let fordelt = 0;
  const resultat = tommeEierbelop();
  const sign = Math.sign(ore);
  const absolutt = Math.abs(ore);
  for (const eier of EIERE) {
    sumProsent += grunnlag[eier];
    const kumulert = Math.round((sumProsent / total) * absolutt);
    resultat[eier] = sign * (kumulert - fordelt) || 0;
    fordelt = kumulert;
  }
  resultat["Uavklart eier"] += ore - sign * fordelt;
  return resultat;
}

/**
 * Ta den valgte eierens andel av en avstemt kvittering. Hver runde deler
 * de resterende linjene mellom én eier og resten. Avrunding på løpende
 * sum gjør at både linjene og eiertotalene avstemmes, også med returer.
 */
export function fordelVarelinjer(
  linjer: readonly Varelinje[],
  totalOre: number,
  eierbelop: Eierbelop,
  valgt: Dagligvareeier,
): Varelinje[] {
  const aktive = EIERE.filter((eier) => eierbelop[eier] !== 0);
  if (!totalOre || aktive.some((eier) => Math.sign(eierbelop[eier]) !== Math.sign(totalOre)))
    return [];
  if (aktive.length === 1 && aktive[0] === valgt) return [...linjer];

  let restTotal = totalOre;
  let restLinjer = linjer.map((linje) => nettoOre(linje) ?? 0);
  for (const eier of aktive) {
    const andel = eierbelop[eier];
    let restKumulert = 0;
    let forrige = 0;
    const linjebelop = restLinjer.map((ore) => {
      restKumulert += ore;
      const absolutt = Math.round((Math.abs(restKumulert) / Math.abs(restTotal)) * Math.abs(andel));
      const kumulert = Math.sign(restKumulert) * absolutt;
      const del = kumulert - forrige;
      forrige = kumulert;
      return del;
    });
    if (eier === valgt) {
      return linjer.flatMap((linje, i) => {
        const ore = linjebelop[i]!;
        return ore ? [{ ...linje, belopOre: ore, rabattOre: 0 }] : [];
      });
    }
    restLinjer = restLinjer.map((ore, i) => ore - linjebelop[i]!);
    restTotal -= andel;
  }
  return [];
}
