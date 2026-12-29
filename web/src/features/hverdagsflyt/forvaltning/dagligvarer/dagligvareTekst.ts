import type { HandleturBetaling, UavklartGrunn } from "@app-types/dagligvarer";

export const GRUNN: Record<UavklartGrunn, string> = {
  ingen_kandidat: "ingen bankpost med samme beløp, butikk og dato",
  flere_kandidater: "flere bankposter passer",
  bankpost_brukt: "bankposten er allerede brukt av en annen handletur",
  eksisterende_kvittering: "bankposten har allerede en kvittering",
  ikke_dagligvarer: "bankposten er ikke ført i sin helhet på Dagligvarer",
  delt_post: "bankposten er delt med andre poster",
  flere_kvitteringer: "bankposten kan høre til mer enn én kvittering",
  ufullstendige_linjer: "linjene mangler eller noen mangler beløp",
  linjesum_avvik: "linjesummen stemmer ikke med kvitteringens total",
};

export function betalingTekst(b: HandleturBetaling): string {
  return b.status === "koblet"
    ? `Koblet til bankposten på ${b.plasseringNavn}`
    : `Betaling uavklart: ${GRUNN[b.grunn] ?? "ukjent grunn"}. Påvirker ikke Dagligvarer-summen.`;
}

export const visLinjer = (n: number): string => `Vis ${n} ${n === 1 ? "linje" : "linjer"}`;

export const datoTekst = (d: string): string =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString("nb-NO", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
