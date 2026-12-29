import { useState } from "react";
import { Button } from "@components/Button";
import { Card } from "@components/Card";
import { RoomHeader } from "@components/RoomHeader";
import type { ImportRad } from "@domain/forsoning/dagligvarer";
import { kronerTekst } from "@domain/forsoning/varelinjer";
import type { Handletur } from "@app-types/dagligvarer";
import { betalingTekst, datoTekst, visLinjer } from "./dagligvareTekst";
import { VarelinjeListe } from "../kvitteringer/Varelinjer";
import styles from "./Dagligvarer.module.css";

export type LagringsMelding = { tone: "ferdig" | "avvik"; tekst: string; detaljer?: string[] };

/** Linjene til en handletur, med summer og avvik mot totalen. */
export function HandleturLinjer({ h, tittel }: { h: Handletur; tittel?: string }) {
  return (
    <VarelinjeListe
      linjer={h.varelinjer}
      total={h.totalOre / 100}
      tittel={tittel ?? "Varelinjer fra Trumf"}
      forklaring={false}
    />
  );
}

const UTFALL: Record<ImportRad["utfall"], { tekst: string; tone: string }> = {
  ny: { tekst: "Ny", tone: styles.toneFerdig ?? "" },
  allerede: { tekst: "Allerede lagret, ingenting endres", tone: styles.toneVent ?? "" },
  konflikt: {
    tekst: "Konflikt: lagret med annet innhold. Ikke overskrevet.",
    tone: styles.toneAvvik ?? "",
  },
};

function ForhandsvisningRad({ rad }: { rad: ImportRad }) {
  const h = rad.handletur;
  const u = UTFALL[rad.utfall];
  return (
    <li className={styles.tur}>
      <span className={styles.turTopp}>
        <span>
          {h.butikk} · {datoTekst(h.dato)}
        </span>
        <span className={styles.belop}>{kronerTekst(h.totalOre)}</span>
      </span>
      <span className={`${styles.status} ${u.tone}`}>{u.tekst}</span>
      {rad.utfall === "ny" && (
        <span
          className={`${styles.status} ${h.betaling.status === "koblet" ? styles.toneFerdig : styles.toneVent}`}
        >
          {betalingTekst(h.betaling)}
        </span>
      )}
      {rad.summer.differanseOre !== undefined && rad.summer.differanseOre !== 0 && (
        <span className={`${styles.status} ${styles.toneAvvik}`}>
          Avvik mot kvitteringens total: {kronerTekst(rad.summer.differanseOre)}
        </span>
      )}
      {rad.utfall !== "konflikt" && (
        <details className={styles.detaljer}>
          <summary>{visLinjer(h.varelinjer.length)}</summary>
          <HandleturLinjer h={h} />
        </details>
      )}
    </li>
  );
}

export interface DagligvarerViewProps {
  klar: boolean;
  skrivingAktiv: boolean;
  handleturer: (Handletur & { nokkel: string })[] | null;
  forhandsvisning: {
    rader: ImportRad[];
    feil: { indeks: number | null; kildeId?: string; melding: string }[];
  } | null;
  melding: LagringsMelding | null;
  onForhandsvis: (tekst: string) => Promise<void>;
  onLagre: () => Promise<void>;
  onForkast: () => void;
}

/**
 * Dagligvaredetaljer fra Trumf (#59, ordre 8194721005). Bunken lastes inn,
 * forhåndsvises skrivefritt med koblingsresultat og lagres én gang. Bare
 * beskrivelse: økonomien, fordelingene og Dagligvarer-summen endres ikke.
 */
export function DagligvarerView({
  klar,
  skrivingAktiv,
  handleturer,
  forhandsvisning,
  melding,
  onForhandsvis,
  onLagre,
  onForkast,
}: DagligvarerViewProps) {
  const [tekst, setTekst] = useState("");
  const [arbeider, setArbeider] = useState(false);
  const nye = forhandsvisning?.rader.filter((r) => r.utfall === "ny").length ?? 0;
  const tell = (u: ImportRad["utfall"]) =>
    forhandsvisning?.rader.filter((r) => r.utfall === u).length ?? 0;

  const lesFil = async (fil: File | undefined) => {
    if (fil) setTekst(await fil.text());
  };
  const kjor = async (f: () => Promise<void>) => {
    setArbeider(true);
    try {
      await f();
    } finally {
      setArbeider(false);
    }
  };

  return (
    <div>
      <RoomHeader
        eyebrow="FORVALTNING"
        title="Dagligvaredetaljer"
        description="Varelinjer fra Trumf. Bare beskrivelse: økonomien endres ikke."
      />

      <section className={styles.seksjon} aria-label="Last inn bunke">
        <h2 className={styles.tittel}>Last inn bunke</h2>
        <p className={styles.dempet}>
          En bunke er en JSON-fil i formatet «hverdagsflyt.dagligvarer.v1». Forhåndsvisningen lagrer
          ingenting.
        </p>
        <label className={styles.felt}>
          Velg fil
          <input
            type="file"
            accept="application/json,.json"
            onChange={(e) => void lesFil(e.target.files?.[0])}
          />
        </label>
        <label className={styles.felt}>
          Eller lim inn
          <textarea
            className={styles.tekstfelt}
            value={tekst}
            onChange={(e) => setTekst(e.target.value)}
            spellCheck={false}
          />
        </label>
        <div className={styles.handlinger}>
          <Button
            disabled={!klar || tekst.trim() === "" || arbeider}
            onClick={() => void kjor(() => onForhandsvis(tekst))}
          >
            Forhåndsvis
          </Button>
        </div>
      </section>

      {melding && (
        <div
          className={melding.tone === "ferdig" ? styles.notis : styles.feil}
          role="status"
          style={{ marginBottom: 16 }}
        >
          {melding.tekst}
          {melding.detaljer && melding.detaljer.length > 0 && (
            <ul>
              {melding.detaljer.map((d) => (
                <li key={d}>{d}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {forhandsvisning && (
        <section className={styles.seksjon} aria-label="Forhåndsvisning">
          <h2 className={styles.tittel}>Forhåndsvisning</h2>
          <p className={styles.dempet}>
            {nye} nye · {tell("allerede")} allerede lagret · {tell("konflikt")} konflikter ·{" "}
            {forhandsvisning.feil.length} ugyldige
          </p>
          {forhandsvisning.feil.length > 0 && (
            <div className={styles.feil}>
              Ugyldige kvitteringer lagres ikke:
              <ul>
                {forhandsvisning.feil.map((f, i) => (
                  <li key={i}>
                    {f.indeks === null
                      ? f.melding
                      : `Nr. ${f.indeks + 1}${f.kildeId ? ` (${f.kildeId})` : ""}: ${f.melding}`}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {forhandsvisning.rader.length > 0 && (
            <Card>
              <ul className={styles.liste}>
                {forhandsvisning.rader.map((r) => (
                  <ForhandsvisningRad key={r.nokkel} rad={r} />
                ))}
              </ul>
            </Card>
          )}
          <div className={styles.handlinger}>
            <Button
              disabled={!skrivingAktiv || nye === 0 || arbeider}
              onClick={() => void kjor(onLagre)}
            >
              {nye === 1 ? "Lagre 1 handletur" : `Lagre ${nye} handleturer`}
            </Button>
            <Button variant="secondary" disabled={arbeider} onClick={onForkast}>
              Forkast
            </Button>
          </div>
        </section>
      )}

      <section className={styles.seksjon} aria-label="Lagrede handleturer">
        <h2 className={styles.tittel}>Lagrede handleturer</h2>
        {handleturer === null ? (
          <p className={styles.dempet}>Laster…</p>
        ) : handleturer.length === 0 ? (
          <p className={styles.dempet}>Ingen handleturer er lagret ennå.</p>
        ) : (
          <Card>
            <ul className={styles.liste}>
              {handleturer.map((h) => (
                <li key={h.nokkel} className={styles.tur}>
                  <span className={styles.turTopp}>
                    <span>
                      {h.butikk} · {datoTekst(h.dato)}
                    </span>
                    <span className={styles.belop}>{kronerTekst(h.totalOre)}</span>
                  </span>
                  <span
                    className={`${styles.status} ${h.betaling.status === "koblet" ? styles.toneFerdig : styles.toneVent}`}
                  >
                    {betalingTekst(h.betaling)}
                  </span>
                  <details className={styles.detaljer}>
                    <summary>{visLinjer(h.varelinjer.length)}</summary>
                    <HandleturLinjer h={h} />
                  </details>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </section>
    </div>
  );
}
