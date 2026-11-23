import { useEffect, useState } from "preact/hooks";

export type Route = {
  path: string;
  params: Record<string, string>;
  query: URLSearchParams;
};

export function parseHash(hash: string): Route {
  let h = hash.startsWith("#") ? hash.slice(1) : hash;
  const qi = h.indexOf("?");
  const queryString = qi >= 0 ? h.slice(qi + 1) : "";
  if (qi >= 0) h = h.slice(0, qi);
  if (!h.startsWith("/")) h = "/" + h;
  return { path: h, params: {}, query: new URLSearchParams(queryString) };
}

export function matchPath(pattern: string, path: string): Record<string, string> | null {
  const p = pattern.split("/").filter(Boolean);
  const s = path.split("/").filter(Boolean);
  if (p.length !== s.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < p.length; i++) {
    if (p[i].startsWith(":")) {
      try {
        params[p[i].slice(1)] = decodeURIComponent(s[i]);
      } catch {
        return null;
      }
    } else if (p[i] !== s[i]) {
      return null;
    }
  }
  return params;
}

export function navigate(path: string): void {
  location.hash = "#" + (path.startsWith("/") ? path : "/" + path);
}

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parseHash(location.hash));
  useEffect(() => {
    const onChange = () => setRoute(parseHash(location.hash));
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return route;
}
