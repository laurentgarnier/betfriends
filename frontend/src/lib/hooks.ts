import { useCallback, useEffect, useRef, useState } from "preact/hooks";

export type AsyncState<T> = { data: T | undefined; error: Error | undefined; loading: boolean; reload: () => void };

/** Exécute fn au montage et quand deps change ; reload() relance. Ignore les réponses obsolètes. */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]): AsyncState<T> {
  const [state, setState] = useState<{ data: T | undefined; error: Error | undefined; loading: boolean }>({
    data: undefined,
    error: undefined,
    loading: true,
  });
  const [tick, setTick] = useState(0);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  // numéro de la requête attendue ; incrémenté dès reload() ou dès le rendu où deps change,
  // sans attendre l'effet : une réponse arrivée entre-temps est ignorée
  const reqId = useRef(0);
  const prevDeps = useRef(deps);
  if (deps.length !== prevDeps.current.length || deps.some((d, i) => !Object.is(d, prevDeps.current[i]))) {
    prevDeps.current = deps;
    reqId.current++;
  }

  useEffect(() => {
    const id = ++reqId.current;
    setState((s) => ({ ...s, loading: true, error: undefined }));
    fnRef.current().then(
      (data) => id === reqId.current && setState({ data, error: undefined, loading: false }),
      (error) => id === reqId.current && setState((s) => ({ data: s.data, error: error as Error, loading: false })),
    );
    return () => {
      reqId.current++;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);

  const reload = useCallback(() => {
    reqId.current++;
    setTick((t) => t + 1);
  }, []);
  return { ...state, reload };
}

export function useOnline(): boolean {
  const [online, setOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine));
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);
  return online;
}

/** Appelle onTick toutes les 60 s tant que enabled et que la page est visible. */
export function useLive(enabled: boolean, onTick: () => void): void {
  const visible = useVisible();
  const ref = useRef(onTick);
  ref.current = onTick;
  useEffect(() => {
    if (!enabled || !visible) return;
    const id = setInterval(() => ref.current(), 60_000);
    return () => clearInterval(id);
  }, [enabled, visible]);
}

export function useVisible(): boolean {
  const [visible, setVisible] = useState(() => document.visibilityState !== "hidden");
  useEffect(() => {
    const on = () => setVisible(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, []);
  return visible;
}
