import { useEffect, useState } from "preact/hooks";

/**
 * Installation comme application (PWA). Aucun navigateur ne permet d'installer sans geste du joueur :
 * - Android (Chrome & co) : `beforeinstallprompt` permet un bouton « Installer » qui ouvre la fenêtre du navigateur ;
 * - iPhone : seul Safari sait le faire, par Partager → « Sur l'écran d'accueil » ; on ne peut qu'expliquer ;
 * - navigateur intégré (WhatsApp, Messenger, Instagram…) : impossible, il faut ouvrir le lien dans Safari / Chrome.
 */
export type InstallMode =
  | "installed" // déjà ouverte comme application
  | "android" // bouton Installer disponible (beforeinstallprompt reçu)
  | "android-manual" // Android sans l'événement : menu ⋮ du navigateur
  | "ios-safari"
  | "ios-other" // iPhone hors Safari (navigateur intégré, Chrome, Firefox…)
  | "android-inapp" // Android, navigateur intégré d'une appli
  | "desktop";

export type InstallEvent = Event & { prompt(): Promise<void> };

// L'événement peut arriver avant que l'écran qui l'utilise soit monté : on le garde dès le chargement du module.
let deferred: InstallEvent | null = null;
let installed = false;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferred = e as InstallEvent;
    notify();
  });
  window.addEventListener("appinstalled", () => {
    installed = true;
    deferred = null;
    notify();
  });
}

/** Réinitialise l'état mémorisé (tests uniquement). */
export function resetInstallForTests(): void {
  deferred = null;
  installed = false;
}

export function isStandalone(): boolean {
  try {
    return window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
  } catch {
    return false;
  }
}

export function installMode(): InstallMode {
  if (installed || isStandalone()) return "installed";
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua);
  if (ios) {
    // navigateur intégré (WKWebView : pas de « Safari/ » dans l'UA) ou autre navigateur iOS
    if (!/Safari\//.test(ua) || /CriOS|FxiOS|EdgiOS|OPiOS|FBAN|FBAV|Instagram|Line\//.test(ua)) return "ios-other";
    return "ios-safari";
  }
  if (/Android/.test(ua)) {
    if (/; wv\)|FBAN|FBAV|Instagram|Line\//.test(ua)) return "android-inapp";
    return deferred ? "android" : "android-manual";
  }
  return deferred ? "android" : "desktop";
}

/** Mode d'installation courant, mis à jour à l'arrivée de beforeinstallprompt / appinstalled. */
export function useInstallMode(): InstallMode {
  const [mode, setMode] = useState(installMode);
  useEffect(() => {
    const on = () => setMode(installMode());
    listeners.add(on);
    on();
    return () => {
      listeners.delete(on);
    };
  }, []);
  return mode;
}

/** Ouvre la fenêtre d'installation du navigateur (Android) ; true si elle a pu s'ouvrir. */
export async function promptInstall(): Promise<boolean> {
  const e = deferred;
  if (!e) return false;
  deferred = null; // l'événement ne sert qu'une fois
  try {
    await e.prompt();
    return true;
  } finally {
    notify();
  }
}
