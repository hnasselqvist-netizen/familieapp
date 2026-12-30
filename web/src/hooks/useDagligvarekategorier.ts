import { useEffect, useState } from "react";
import { aktivSesjon } from "@data/auth.repository";
import {
  abonnerDagligvarekategorier,
  tilordneDagligvarekategori,
} from "@data/dagligvarekategorier.repository";
import { gyldigKategori, lesKategorier } from "@domain/forsoning/dagligvareoversikt";
import type { Dagligvarekategori } from "@app-types/dagligvarekategori";
import { useFamilyId } from "./useFamilyId";

export function useDagligvarekategorier() {
  const family = useFamilyId();
  const [status, settStatus] = useState<"laster" | "klar" | "feil">("laster");
  const [kategorier, settKategorier] = useState<Record<string, Dagligvarekategori>>({});

  useEffect(
    () =>
      abonnerDagligvarekategorier(
        family,
        (raw) => {
          settKategorier(lesKategorier(raw));
          settStatus("klar");
        },
        () => settStatus("feil"),
      ),
    [family],
  );

  const sesjon = aktivSesjon();
  async function lagre(nokkel: string, kategori: Dagligvarekategori) {
    if (status !== "klar" || !sesjon || aktivSesjon() !== sesjon || !gyldigKategori(kategori))
      return { type: "avvist" } as const;
    return tilordneDagligvarekategori(family, nokkel, kategori, sesjon);
  }

  return { kategorier, status, lagre };
}
