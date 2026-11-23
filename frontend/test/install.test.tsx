import { act, render, screen, waitFor } from "@testing-library/preact";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Install, resetInstallForTests } from "../src/screens/Install";

const setUA = (ua: string) => Object.defineProperty(navigator, "userAgent", { value: ua, configurable: true });
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1";
const mm = (matches: boolean) => (q: string) => ({ matches, media: q, addEventListener() {}, removeEventListener() {} });

beforeEach(() => {
  localStorage.clear();
  resetInstallForTests();
  vi.stubGlobal("matchMedia", mm(false));
});
afterEach(() => {
  vi.unstubAllGlobals();
  setUA("jsdom");
});

it("iPhone Safari : affiche les instructions, une seule fois", async () => {
  setUA(IPHONE);
  const { unmount } = render(<Install />);
  expect(await screen.findByText(/Sur l'écran d'accueil/)).toBeTruthy();
  expect(localStorage.getItem("bf.installShown")).toBe("1");
  unmount();
  render(<Install />);
  await act(async () => {});
  expect(screen.queryByText(/Sur l'écran d'accueil/)).toBeNull();
});

it("rien quand l'application est déjà installée", async () => {
  setUA(IPHONE);
  vi.stubGlobal("matchMedia", mm(true));
  render(<Install />);
  await act(async () => {});
  expect(screen.queryByText(/Sur l'écran d'accueil/)).toBeNull();
});

it("Android : bouton Installer via beforeinstallprompt", async () => {
  render(<Install />);
  const prompt = vi.fn(async () => {});
  const ev = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
    prompt,
    userChoice: Promise.resolve({ outcome: "accepted" }),
  });
  act(() => {
    window.dispatchEvent(ev);
  });
  const btn = await screen.findByText("Installer");
  btn.click();
  await waitFor(() => expect(prompt).toHaveBeenCalled());
  expect(ev.defaultPrevented).toBe(true);
});
