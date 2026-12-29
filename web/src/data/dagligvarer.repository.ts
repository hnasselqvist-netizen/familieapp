/**
 * Datalag for dagligvaredetaljer fra Trumf (#59, ordre 8194721005):
 * `families/{familyId}/dagligvarehandler/{nokkel}`. Se `@app-types/dagligvarer`
 * for hvorfor dette er en egen node og ikke `receipts`.
 *
 * Eneste skrivevei er `lagreHandleturer`: én versjonsbetinget REST-skriving
 * av noden (`kjorVersjonertPost`) med fersk eksportlesing og ETag. Bare
 * nøklene i endringen legges til; alle andre handleturer, ukjente felt og
 * prioriteter står (`flettEksport`). Et stopp sender ingenting. Transaksjoner,
 * hendelser, kvitteringer, regler og budsjett skrives aldri herfra.
 */
import { onValue, ref } from "firebase/database";
import { getFirebaseDatabase } from "./firebase";
import { flettEksport, fraEksport } from "./gaver.repository";
import { type PostUtfall, kjorVersjonertPost } from "./versjonertPost";
import type { FamilyId } from "@app-types/family";

export function dagligvarehandlerPath(familyId: FamilyId): string {
  return `families/${familyId}/dagligvarehandler`;
}

/** Abonnerer på hele noden (rå verdi; domenet tolker). */
export function subscribeDagligvarehandler(
  familyId: FamilyId,
  onChange: (raw: unknown) => void,
): () => void {
  return onValue(ref(getFirebaseDatabase(), dagligvarehandlerPath(familyId)), (s) =>
    onChange(s.exists() ? s.val() : null),
  );
}

/** Det beslutningen ser: noden i verdiform (uten prioriteter), lest fersk fra serveren. */
export type HandleturBeslutning<U> =
  { type: "skriv"; nye: Record<string, unknown>; utfall: U } | { type: "stopp"; utfall: U };

export type HandleturLagring<U> =
  | { type: "lagret"; utfall: U }
  | { type: "stopp"; utfall: U }
  | Exclude<PostUtfall<U>, { type: "lagret" } | { type: "stopp" }>;

/**
 * Legger til nye handleturer i én versjonsbetinget skriving. `beslutt` får den
 * ferske noden (verdiform) og avgjør hva som skrives; den kan kjøres på nytt
 * ved en samtidig endring (412), og bare siste beslutning gjelder. En nøkkel
 * som allerede finnes, skrives aldri over: `beslutt` må stoppe den, og
 * datalaget avviser den uansett.
 */
export async function lagreHandleturer<U>(
  familyId: FamilyId,
  beslutt: (fersk: Record<string, unknown>) => HandleturBeslutning<U>,
  valg: { fristMs: number; sesjon?: string },
): Promise<HandleturLagring<U>> {
  let siste: U | undefined;
  const r = await kjorVersjonertPost<U>(
    dagligvarehandlerPath(familyId),
    (eksport) => {
      const raa = fraEksport(eksport);
      const fersk =
        raa && typeof raa === "object" && !Array.isArray(raa)
          ? (raa as Record<string, unknown>)
          : {};
      const b = beslutt(fersk);
      siste = b.utfall;
      if (b.type === "stopp") return b;
      const kolliderer = Object.keys(b.nye).filter((k) => Object.hasOwn(fersk, k));
      if (kolliderer.length > 0) {
        throw new Error(
          `Handleturen finnes allerede (${kolliderer.join(", ")}). Ingenting skrives.`,
        );
      }
      if (Object.keys(b.nye).length === 0) return { type: "stopp", utfall: b.utfall };
      return { type: "skriv", eksport: flettEksport(eksport, b.nye) };
    },
    { fristMs: valg.fristMs, logg: "dagligvarer", ...(valg.sesjon ? { sesjon: valg.sesjon } : {}) },
  );
  if (r.type === "lagret") return { type: "lagret", utfall: siste as U };
  return r;
}
