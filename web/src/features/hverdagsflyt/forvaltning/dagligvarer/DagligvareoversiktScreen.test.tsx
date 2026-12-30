import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { kronerTekst } from "@domain/forsoning/varelinjer";
import { DagligvareoversiktScreen } from "./DagligvareoversiktScreen";

vi.mock("@hooks/useBudsjettfamilie", () => ({
  useBudsjettfamilie: () => ({
    grupper: {
      status: "loaded",
      data: [{ items: [{ id: "mat", name: "Dagligvarer", months: [] }] }],
    },
    grunnlagKlart: true,
    transaksjoner: [],
    receipts: [],
    gyldigeObservasjonIder: new Set(),
    hendelser: [
      {
        id: "syntetisk1",
        dato: `${new Date().getFullYear()}-01-12`,
        status: "ferdig",
        kilde: "manuell",
        kommentar: "Felles mat",
        fordelinger: [
          { plasseringId: "mat", belop: 85, eiere: [{ person: "Felles", prosent: 100 }] },
        ],
      },
      {
        id: "syntetisk2",
        dato: `${new Date().getFullYear()}-01-13`,
        status: "ferdig",
        kilde: "manuell",
        kommentar: "Privat mat",
        fordelinger: [
          { plasseringId: "mat", belop: 40, eiere: [{ person: "Helen", prosent: 100 }] },
        ],
      },
    ],
  }),
}));

vi.mock("@hooks/useFamilyId", () => ({ useFamilyId: () => "syntetisk-familie" }));
vi.mock("@hooks/useDagligvarer", () => ({ useHandleturer: () => [] }));
vi.mock("@hooks/useDagligvarekategorier", () => ({
  useDagligvarekategorier: () => ({ kategorier: {}, status: "klar", lagre: vi.fn() }),
}));

it("lar eierfilteret styre totalsum, kategorier, butikker og hendelser", () => {
  render(
    <MemoryRouter>
      <DagligvareoversiktScreen />
    </MemoryRouter>,
  );
  const filter = screen.getByRole("combobox", { name: "Eier" });
  expect(filter).toHaveValue("Alle");
  expect(screen.getByText("Brukt i perioden").parentElement).toHaveTextContent(kronerTekst(12500));

  fireEvent.change(filter, { target: { value: "Felles" } });
  expect(screen.getByText("Brukt i perioden · Felles").parentElement).toHaveTextContent(
    kronerTekst(8500),
  );
  expect(screen.queryByRole("button", { name: /Private kjøp/ })).toBeNull();
  fireEvent.click(screen.getByText("Vis hendelser bak dette tallet"));
  expect(screen.getByText("Felles mat")).toBeVisible();
  expect(screen.queryByText("Privat mat")).toBeNull();

  fireEvent.change(filter, { target: { value: "Helen" } });
  expect(screen.getByRole("button", { name: /Private kjøp uten kvittering/ })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Per butikk" }));
  expect(
    within(screen.getByRole("list", { name: "Fordeling" })).getByRole("button", {
      name: /Ukjent butikk/,
    }),
  ).toHaveTextContent(kronerTekst(4000));
  expect(screen.queryByText("Felles mat")).toBeNull();
});
