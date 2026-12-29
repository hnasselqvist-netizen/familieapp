import { Link } from "react-router-dom";
import type { HendelseDrillDownRad } from "@domain/budsjettfamilie/budsjettfamilie";
import { dagligvarePoster, handleturForTransaksjon } from "@domain/forsoning/dagligvarer";
import { kronerTekst } from "@domain/forsoning/varelinjer";
import type { BudsjettGruppe, BudsjettPost } from "@app-types/budsjettfamilie";
import type { Handletur } from "@app-types/dagligvarer";
import type { HendelseRecord } from "@app-types/forsoning";
import styles from "./Dagligvarer.module.css";
import { betalingTekst, datoTekst, visLinjer } from "./dagligvareTekst";
import { HandleturLinjer } from "./DagligvarerView";

export interface DagligvareDrilldown {
  topp: React.ReactNode;
  detaljer: (rad: HendelseDrillDownRad) => React.ReactNode;
}

/**
 * Dagligvaredetaljene i den eksisterende drilldownen (#59, ordre 8194721005).
 * Bare for Dagligvarer-posten: hvilke rader som har varelinjer fra Trumf,
 * hvilke som mangler detaljer, og månedens handleturer med uavklart betaling
 * (som ikke er med i summen). `null` for alle andre poster.
 */
export function dagligvareDrilldown(
  post: BudsjettPost | undefined,
  monthKey: string | undefined,
  rader: readonly HendelseDrillDownRad[],
  budgetGroups: readonly BudsjettGruppe[],
  hendelser: readonly HendelseRecord[],
  handleturer: readonly Handletur[] | null,
): DagligvareDrilldown | null {
  if (!post || !handleturer) return null;
  if (!dagligvarePoster(budgetGroups).some((p) => p.id === post.id)) return null;
  const transaksjonFor = new Map(hendelser.map((h) => [h.id, h.transaksjonId]));
  const turFor = (rad: HendelseDrillDownRad) => {
    const t = transaksjonFor.get(rad.hendelseId);
    return t ? handleturForTransaksjon(handleturer, t) : undefined;
  };
  const dokumentert = rader.filter((r) => turFor(r)).length;
  const uavklarte = handleturer.filter(
    (h) => h.betaling.status === "uavklart" && (!monthKey || h.dato.slice(0, 7) === monthKey),
  );
  return {
    topp: (
      <div className={styles.seksjon} aria-label="Dagligvaredetaljer">
        <p className={styles.dempet}>
          Varelinjer fra Trumf: {dokumentert} av {rader.length}{" "}
          {rader.length === 1 ? "post er dokumentert" : "poster er dokumentert"}
          {rader.length - dokumentert > 0 &&
            `, ${rader.length - dokumentert} mangler detaljer`}.{" "}
          <Link to="/forvaltning/dagligvarer" className={styles.lenke}>
            Dagligvaredetaljer ›
          </Link>
        </p>
        {uavklarte.length > 0 && (
          <div className={styles.notis}>
            {uavklarte.length === 1
              ? "1 handletur med uavklart betaling er ikke med i summen:"
              : `${uavklarte.length} handleturer med uavklart betaling er ikke med i summen:`}
            <ul>
              {uavklarte.map((h) => (
                <li key={h.kildeId}>
                  {h.butikk}, {datoTekst(h.dato)}, {kronerTekst(h.totalOre)}
                  <details className={styles.detaljer}>
                    <summary>{visLinjer(h.varelinjer.length)}</summary>
                    <HandleturLinjer h={h} />
                  </details>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    ),
    detaljer: (rad) => {
      const h = turFor(rad);
      if (!h) return null;
      return (
        <details className={styles.detaljer} style={{ padding: "0 12px 8px" }}>
          <summary>
            Varelinjer fra Trumf · {h.butikk} ({h.varelinjer.length})
          </summary>
          <p className={`${styles.status} ${styles.toneFerdig}`}>{betalingTekst(h.betaling)}</p>
          <HandleturLinjer h={h} />
        </details>
      );
    },
  };
}
