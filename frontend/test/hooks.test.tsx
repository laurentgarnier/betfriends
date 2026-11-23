import { act, render, screen, waitFor } from "@testing-library/preact";
import { useState } from "preact/hooks";
import { expect, it } from "vitest";
import { type AsyncState, useAsync } from "../src/lib/hooks";

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

let state: AsyncState<string>;
function Probe({ dep, fn }: { dep: number; fn: () => Promise<string> }) {
  state = useAsync(fn, [dep]);
  return <p>{state.data ?? "vide"}</p>;
}

it("useAsync : une réponse arrivée après reload() est ignorée, même avant le nouvel appel", async () => {
  const pending: ReturnType<typeof deferred<string>>[] = [];
  const fn = () => {
    const d = deferred<string>();
    pending.push(d);
    return d.promise;
  };
  render(<Probe dep={1} fn={fn} />);
  expect(pending).toHaveLength(1);
  // reload puis réponse de l'ancien appel avant que l'effet ne relance la requête
  state.reload();
  pending[0]!.resolve("ancienne");
  await Promise.resolve();
  await Promise.resolve();
  await act(async () => {});
  expect(screen.queryByText("ancienne")).toBeNull();
  await waitFor(() => expect(pending).toHaveLength(2));
  await act(async () => pending[1]!.resolve("nouvelle"));
  await screen.findByText("nouvelle");
});

it("useAsync : une réponse arrivée après un changement de dépendance est ignorée", async () => {
  const pending: ReturnType<typeof deferred<string>>[] = [];
  const fn = () => {
    const d = deferred<string>();
    pending.push(d);
    return d.promise;
  };
  let setDep!: (n: number) => void;
  function Parent() {
    const [dep, set] = useState(1);
    setDep = set;
    return <Probe dep={dep} fn={fn} />;
  }
  render(<Parent />);
  // hors act() : le rendu se fait tout de suite, l'effet (nouvel appel) plus tard
  setDep(2);
  await new Promise((r) => setTimeout(r, 0));
  pending[0]!.resolve("dep1");
  await Promise.resolve();
  await Promise.resolve();
  await act(async () => {});
  expect(screen.queryByText("dep1")).toBeNull();
  await waitFor(() => expect(pending).toHaveLength(2));
  await act(async () => pending[1]!.resolve("dep2"));
  await screen.findByText("dep2");
});
