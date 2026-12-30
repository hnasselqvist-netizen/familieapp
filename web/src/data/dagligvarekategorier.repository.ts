import { onValue, ref } from "firebase/database";
import type { Dagligvarekategori } from "@app-types/dagligvarekategori";
import type { FamilyId } from "@app-types/family";
import { getFirebaseDatabase } from "./firebase";
import { kjorVersjonertPost } from "./versjonertPost";

const sti = (family: FamilyId) => `families/${family}/dagligvarekategorier`;

export function abonnerDagligvarekategorier(
  family: FamilyId,
  motta: (raw: unknown) => void,
  feil: () => void,
) {
  return onValue(
    ref(getFirebaseDatabase(), sti(family)),
    (snapshot) => motta(snapshot.val()),
    feil,
  );
}

export async function tilordneDagligvarekategori(
  family: FamilyId,
  nokkel: string,
  kategori: Dagligvarekategori,
  sesjon: string,
) {
  if (!/^(?:[0-9a-f]{2}){1,250}$/.test(nokkel)) return { type: "avvist" } as const;
  return kjorVersjonertPost(
    `${sti(family)}/${nokkel}`,
    (eksport) =>
      eksport === null
        ? { type: "skriv", eksport: kategori }
        : { type: "stopp", utfall: "allerede-kategorisert" as const },
    { sesjon, fristMs: 8000, logg: "Dagligvarekategori" },
  );
}
