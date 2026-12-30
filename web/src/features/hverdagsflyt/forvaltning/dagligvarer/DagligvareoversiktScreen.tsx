import { useId, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Card } from "@components/Card";
import { RoomHeader } from "@components/RoomHeader";
import { EIERE, type Eierfilter } from "@domain/forsoning/dagligvareeiere";
import { dagligvarePoster } from "@domain/forsoning/dagligvarer";
import {
  dagligvarehendelser,
  filtrerDagligvarehendelser,
  grupperDagligvarer,
  kategorier,
  UKATEGORISERT,
  type Oversiktsrad,
} from "@domain/forsoning/dagligvareoversikt";
import { kronerTekst, nettoOre } from "@domain/forsoning/varelinjer";
import { useBudsjettfamilie } from "@hooks/useBudsjettfamilie";
import { useDagligvarekategorier } from "@hooks/useDagligvarekategorier";
import { useHandleturer } from "@hooks/useDagligvarer";
import { useFamilyId } from "@hooks/useFamilyId";
import type { Dagligvarekategori } from "@app-types/dagligvarekategori";
import styles from "./DagligvareoversiktScreen.module.css";

type Visning = "kategori" | "butikk";
type Lagre = ReturnType<typeof useDagligvarekategorier>["lagre"];
const manedsnavn = new Intl.DateTimeFormat("nb-NO", { month: "long", timeZone: "UTC" });
const farger = [
  "var(--g-green)",
  "var(--g-terracotta)",
  "#8b794c",
  "#6b7f91",
  "#88748e",
  "#ab8573",
  "#828862",
  "#698985",
  "#9d8b7a",
  "#b5a582",
  "#9b9a90",
];

export function DagligvareoversiktScreen() {
  const family = useFamilyId();
  return <Dagligvareoversikt key={family} />;
}

function Dagligvareoversikt() {
  const budsjettar = new Date().getFullYear();
  const bf = useBudsjettfamilie("budget");
  const handleturer = useHandleturer();
  const { kategorier: tilordninger, status, lagre } = useDagligvarekategorier();
  const [ar, settAr] = useState(budsjettar);
  const [maned, settManed] = useState("");
  const [eier, settEier] = useState<Eierfilter>("Alle");
  const [visning, settVisning] = useState<Visning>("kategori");
  const [valgt, settValgt] = useState<string | null>(null);
  const [tilbakemelding, settTilbakemelding] = useState("");
  const detaljId = useId();
  const klar = bf.grupper.status === "loaded" && bf.grunnlagKlart && handleturer !== null;
  const poster = useMemo(
    () => (bf.grupper.status === "loaded" ? dagligvarePoster(bf.grupper.data) : []),
    [bf.grupper],
  );
  const arstall = [
    ...new Set([
      budsjettar,
      ...bf.hendelser.flatMap((h) =>
        h.dato && /^\d{4}-\d{2}-\d{2}$/.test(h.dato) ? [Number(h.dato.slice(0, 4))] : [],
      ),
    ]),
  ].sort((a, b) => b - a);
  const periode = maned ? `${ar}-${maned}` : String(ar);
  const alleHendelser = useMemo(
    () =>
      klar
        ? dagligvarehendelser({
            poster,
            hendelser: bf.hendelser,
            transaksjoner: bf.transaksjoner,
            receipts: bf.receipts,
            gyldigeObservasjonIder: bf.gyldigeObservasjonIder,
            handleturer,
            periode,
            budsjettar,
          })
        : [],
    [
      klar,
      poster,
      bf.hendelser,
      bf.transaksjoner,
      bf.receipts,
      bf.gyldigeObservasjonIder,
      handleturer,
      periode,
      budsjettar,
    ],
  );
  const hendelser = filtrerDagligvarehendelser(alleHendelser, eier);
  const total = hendelser.reduce((sum, rad) => sum + rad.ore, 0);
  const dokumentert = hendelser.reduce((sum, rad) => sum + (rad.linjer.length ? rad.ore : 0), 0);
  const grupper = grupperDagligvarer(hendelser, tilordninger, visning, eier);
  const valgtGruppe = grupper.find((gruppe) => gruppe.navn === valgt);
  const tegnDiagram = total > 0 && grupper.every((gruppe) => gruppe.ore >= 0);
  let prosent = 0;
  const sektorer = grupper.map((gruppe, i) => {
    const farge = farger[i % farger.length]!;
    const start = prosent;
    prosent += total ? (gruppe.ore / total) * 100 : 0;
    return { farge, start, slutt: prosent };
  });

  return (
    <div className={styles.side}>
      <RoomHeader eyebrow="ØKONOMI" title="Dagligvarer" />
      <Card>
        <div className={styles.kort}>
          <div className={styles.kontroller}>
            <label>
              År{" "}
              <select
                value={ar}
                onChange={(e) => {
                  settAr(Number(e.target.value));
                  settManed("");
                  settValgt(null);
                }}
              >
                {arstall.map((val) => (
                  <option key={val}>{val}</option>
                ))}
              </select>
            </label>
            <label>
              Måned{" "}
              <select
                value={maned}
                onChange={(e) => {
                  settManed(e.target.value);
                  settValgt(null);
                }}
              >
                <option value="">Hele året</option>
                {Array.from({ length: 12 }, (_, i) => (
                  <option key={i} value={String(i + 1).padStart(2, "0")}>
                    {manedsnavn.format(new Date(Date.UTC(ar, i, 1)))}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Eier{" "}
              <select
                value={eier}
                onChange={(e) => {
                  settEier(e.target.value as Eierfilter);
                  settValgt(null);
                }}
              >
                <option>Alle</option>
                {EIERE.filter(
                  (navn) =>
                    navn !== "Uavklart eier" ||
                    eier === navn ||
                    alleHendelser.some((rad) => rad.eierbelop[navn]),
                ).map((navn) => (
                  <option key={navn}>{navn}</option>
                ))}
              </select>
            </label>
          </div>
          {!klar ? (
            <p role="status">Laster dagligvarer…</p>
          ) : !poster.length ? (
            <p>Ingen post med navnet Dagligvarer i Økonomi.</p>
          ) : (
            <>
              <div className={styles.total}>
                <span>{eier === "Alle" ? "Brukt i perioden" : `Brukt i perioden · ${eier}`}</span>
                <strong>{kronerTekst(total)}</strong>
              </div>
              <section aria-label="Fordeling av dagligvarekostnader" className={styles.fordeling}>
                <h2>Hva gikk pengene til?</h2>
                <div role="group" aria-label="Visning" className={styles.kontroller}>
                  {(
                    [
                      ["kategori", "Kategorier"],
                      ["butikk", "Per butikk"],
                    ] as const
                  ).map(([type, navn]) => (
                    <button
                      type="button"
                      key={type}
                      aria-pressed={visning === type}
                      onClick={() => {
                        settVisning(type);
                        settValgt(null);
                      }}
                    >
                      {navn}
                    </button>
                  ))}
                </div>
                {status === "feil" && <p role="alert">Kunne ikke hente lagrede varekategorier.</p>}
                {status === "laster" && visning === "kategori" ? (
                  <p role="status">Laster varekategorier…</p>
                ) : (
                  <>
                    {hendelser.length ? (
                      <p className={styles.dempet}>
                        {kronerTekst(dokumentert)} av {kronerTekst(total)} har avstemte varelinjer.
                      </p>
                    ) : (
                      <p>Ingen dagligvarekostnader i perioden.</p>
                    )}
                    {hendelser.length > 0 && !tegnDiagram && (
                      <p className={styles.dempet}>
                        Beløpene vises i listen når fordelingen har negative beløp eller går i null.
                      </p>
                    )}
                    <div className={tegnDiagram ? styles.medDiagram : undefined}>
                      {tegnDiagram && (
                        <div
                          aria-hidden="true"
                          className={styles.diagram}
                          style={{
                            background: `conic-gradient(${sektorer.map(({ farge, start, slutt }) => `${farge} ${start}% ${slutt}%`).join(", ")})`,
                          }}
                        />
                      )}
                      <ul aria-label="Fordeling" className={styles.liste}>
                        {grupper.map((gruppe, index) => (
                          <li key={gruppe.navn}>
                            <button
                              type="button"
                              className={styles.rad}
                              aria-expanded={gruppe === valgtGruppe}
                              aria-controls={detaljId}
                              onClick={() => settValgt(gruppe === valgtGruppe ? null : gruppe.navn)}
                            >
                              <span>
                                <i
                                  aria-hidden="true"
                                  style={{ background: sektorer[index]?.farge }}
                                />
                                {gruppe.navn}
                              </span>
                              <strong>{kronerTekst(gruppe.ore)}</strong>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                    <p role="status" className={styles.tilbakemelding}>
                      {tilbakemelding}
                    </p>
                    <div id={detaljId} hidden={!valgtGruppe}>
                      {valgtGruppe && (
                        <div className={styles.detalj}>
                          <h3>{valgtGruppe.navn}</h3>
                          <ul className={styles.liste}>
                            {valgtGruppe.detaljer.map((rad) => (
                              <li key={rad.nokkel ?? rad.navn}>
                                <div className={styles.rad}>
                                  <span>{rad.navn}</span>
                                  <strong>{kronerTekst(rad.ore)}</strong>
                                </div>
                                {visning === "kategori" &&
                                  valgtGruppe.navn === UKATEGORISERT &&
                                  rad.nokkel &&
                                  status === "klar" && (
                                    <KategoriValg
                                      rad={rad}
                                      lagre={lagre}
                                      onLagret={() =>
                                        settTilbakemelding(`${rad.navn} er kategorisert.`)
                                      }
                                    />
                                  )}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  </>
                )}
              </section>
              {hendelser.length > 0 && (
                <details>
                  <summary>Vis hendelser bak dette tallet</summary>
                  <ul className={styles.liste}>
                    {hendelser.map((rad) => (
                      <li key={rad.id}>
                        <div className={styles.rad}>
                          <span>
                            {rad.butikk || rad.tekst} <small>{rad.dato}</small>
                          </span>
                          <strong>{kronerTekst(rad.ore)}</strong>
                        </div>
                        {rad.linjer.length > 0 && (
                          <details className={styles.linjer}>
                            <summary>Varelinjer</summary>
                            <ul>
                              {rad.linjer.map((linje) => (
                                <li key={linje.id}>
                                  {linje.tekst} · {kronerTekst(nettoOre(linje) ?? 0)}
                                </li>
                              ))}
                            </ul>
                          </details>
                        )}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </>
          )}
          <Link to="/forvaltning/dagligvarer" className={styles.lenke}>
            Trumf-import
          </Link>
        </div>
      </Card>
    </div>
  );
}

function KategoriValg({
  rad,
  lagre,
  onLagret,
}: {
  rad: Oversiktsrad;
  lagre: Lagre;
  onLagret: () => void;
}) {
  const [hoved, settHoved] = useState("");
  const [under, settUnder] = useState("");
  const [forsok, settForsok] = useState<"ledig" | "lagrer" | "bekreftet" | "ukjent">("ledig");
  const [melding, settMelding] = useState("");
  return (
    <form
      className={styles.kontroller}
      onSubmit={async (e) => {
        e.preventDefault();
        if (!rad.nokkel || !hoved || forsok !== "ledig") return;
        settForsok("lagrer");
        settMelding("");
        const kategori: Dagligvarekategori = {
          kategori: hoved,
          ...(under ? { underkategori: under } : {}),
        };
        const svar = await lagre(rad.nokkel, kategori);
        if (svar.type === "lagret") {
          settForsok("bekreftet");
          onLagret();
        } else if (svar.type === "ukjent") {
          settForsok("ukjent");
          settMelding(
            "Lagringen kunne ikke bekreftes. Last visningen på nytt før du prøver igjen.",
          );
        } else {
          settForsok("ledig");
          settMelding(
            svar.type === "stopp"
              ? "Varen er allerede kategorisert. Last visningen på nytt for å se kategorien."
              : "Kategorien ble ikke lagret. Valget ditt er beholdt.",
          );
        }
      }}
    >
      <label>
        Kategori{" "}
        <select
          aria-label={`Kategori for ${rad.navn}`}
          value={hoved}
          disabled={forsok !== "ledig"}
          onChange={(e) => {
            settHoved(e.target.value);
            settUnder("");
          }}
        >
          <option value="">Velg kategori</option>
          {Object.keys(kategorier).map((navn) => (
            <option key={navn}>{navn}</option>
          ))}
        </select>
      </label>
      {hoved && (
        <label>
          Underkategori{" "}
          <select
            aria-label={`Underkategori for ${rad.navn}`}
            value={under}
            disabled={forsok !== "ledig"}
            onChange={(e) => settUnder(e.target.value)}
          >
            <option value="">Ingen valgt</option>
            {kategorier[hoved as keyof typeof kategorier].map((navn) => (
              <option key={navn}>{navn}</option>
            ))}
          </select>
        </label>
      )}
      <button type="submit" disabled={!hoved || forsok !== "ledig"}>
        {forsok === "lagrer" ? "Lagrer…" : "Lagre kategori"}
      </button>
      {melding && <p role="alert">{melding}</p>}
    </form>
  );
}
