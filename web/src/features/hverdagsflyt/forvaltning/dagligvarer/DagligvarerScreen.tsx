import { useState } from "react";
import { type DagligvareForhandsvisning, useDagligvarer } from "@hooks/useDagligvarer";
import { DagligvarerView, type LagringsMelding } from "./DagligvarerView";

const IKKE_LEST =
  "Kunne ikke lese fersk data fra serveren. Ingenting er lagret. Sjekk nettforbindelsen og prøv igjen.";

const UTFALL_TEKST = {
  lagret: "lagret",
  allerede: "allerede lagret, ingenting endret",
  konflikt: "konflikt, lagret med annet innhold og ikke overskrevet",
  endret_grunnlag: "ikke lagret, bankgrunnlaget er endret siden forhåndsvisningen",
} as const;

/** `/forvaltning/dagligvarer` (#59, ordre 8194721005). */
export function DagligvarerScreen() {
  const d = useDagligvarer();
  const [forhand, setForhand] = useState<DagligvareForhandsvisning | null>(null);
  const [melding, setMelding] = useState<LagringsMelding | null>(null);

  const forhandsvis = async (tekst: string) => {
    setMelding(null);
    let raw: unknown;
    try {
      raw = JSON.parse(tekst);
    } catch {
      setForhand(null);
      setMelding({ tone: "avvik", tekst: "Bunken er ikke gyldig JSON. Ingenting er lest inn." });
      return;
    }
    try {
      const f = await d.forhandsvis(raw);
      if (f.type !== "klar") {
        setForhand(null);
        setMelding({ tone: "avvik", tekst: IKKE_LEST });
        return;
      }
      setForhand(f);
    } catch {
      setForhand(null);
      setMelding({ tone: "avvik", tekst: IKKE_LEST });
    }
  };

  const lagre = async () => {
    if (!forhand) return;
    try {
      const r = await d.lagre(forhand);
      if (r.type === "ferdig") {
        const navn = new Map(forhand.kvitteringer.map((k) => [k.kildeId, k.butikk]));
        const detaljer = Object.entries(r.per).map(
          ([id, u]) => `${navn.get(id) ?? id} (${id}): ${UTFALL_TEKST[u]}`,
        );
        const holdtTilbake = Object.values(r.per).some((u) => u !== "lagret" && u !== "allerede");
        setMelding({
          tone: holdtTilbake ? "avvik" : "ferdig",
          tekst: holdtTilbake
            ? "Bunken er behandlet. Noen kvitteringer ble ikke lagret; de andre er lagret."
            : "Bunken er lagret.",
          detaljer,
        });
        setForhand(null);
      } else if (r.type === "utdatert") {
        setForhand(null);
        setMelding({
          tone: "avvik",
          tekst:
            "Forhåndsvisningen hører til en annen familie eller pålogging. Ingenting er lagret. Forhåndsvis bunken på nytt.",
        });
      } else if (r.type === "ukjent") {
        setMelding({
          tone: "avvik",
          tekst:
            "Fikk ikke svar fra serveren. Forhåndsvis på nytt for å se hva som ble lagret; en ny lagring gir aldri duplikater.",
        });
      } else {
        setMelding({ tone: "avvik", tekst: IKKE_LEST });
      }
    } catch (e) {
      setMelding({
        tone: "avvik",
        tekst:
          e instanceof Error && e.message ? e.message : "Kunne ikke lagre. Ingenting er lagret.",
      });
    }
  };

  return (
    <DagligvarerView
      klar={d.klar}
      skrivingAktiv={d.skrivingAktiv}
      handleturer={d.handleturer}
      forhandsvisning={forhand ? { rader: forhand.plan.rader, feil: forhand.feil } : null}
      melding={melding}
      onForhandsvis={forhandsvis}
      onLagre={lagre}
      onForkast={() => setForhand(null)}
    />
  );
}
