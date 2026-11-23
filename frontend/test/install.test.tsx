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
  const btn = await screen.findByText("Installer BetFriends");
  btn.click();
  await waitFor(() => expect(prompt).toHaveBeenCalled());
  expect(ev.defaultPrevented).toBe(true);
});

const WHATSAPP_IOS = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36";
const ANDROID_WV = "Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0 Mobile Safari/537.36";

it("iPhone dans WhatsApp / Messenger : ouvrir dans Safari, avec copie du lien", async () => {
  setUA(WHATSAPP_IOS);
  const writeText = vi.fn(async (_t: string) => {});
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  render(<Install />);
  expect(await screen.findByText("Ouvre ce lien dans Safari")).toBeTruthy();
  screen.getByRole("button", { name: "Copier le lien" }).click();
  await screen.findByText("✓ Lien copié");
  expect(writeText).toHaveBeenCalled();
});

it("Android sans fenêtre d'installation : gestes du menu ⋮", async () => {
  setUA(ANDROID);
  render(<Install />);
  expect(await screen.findByText("« Installer l'application »")).toBeTruthy();
});

it("Android dans le navigateur d'une appli : ouvrir dans Chrome", async () => {
  setUA(ANDROID_WV);
  render(<Install />);
  expect(await screen.findByText("Ouvre ce lien dans Chrome")).toBeTruthy();
});

it("iPhone Safari : les 3 gestes et la flèche vers Partager", async () => {
  setUA(IPHONE);
  render(<Install />);
  await screen.findByText("Installe l'appli en 3 gestes");
  expect(document.querySelector(".ig-arrow")).toBeTruthy();
  expect(screen.getByText("« Ajouter »")).toBeTruthy();
});

it("ordinateur : pas d'invitation automatique", async () => {
  render(<Install />);
  await act(async () => {});
  expect(screen.queryByRole("dialog")).toBeNull();
});
