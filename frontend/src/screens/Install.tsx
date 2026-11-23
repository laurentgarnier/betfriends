import { useEffect, useState } from "preact/hooks";

type InstallEvent = Event & { prompt(): Promise<void> };
const KEY = "bf.installShown";

// L'événement peut arriver avant la connexion : on le garde dès le chargement du module.
let deferred: InstallEvent | null = null;
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferred = e as InstallEvent;
  });
}

/** Réinitialise l'événement mémorisé (tests uniquement). */
export function resetInstallForTests(): void {
  deferred = null;
}

function alreadyShown(): boolean {
  try {
    return localStorage.getItem(KEY) !== null;
  } catch {
    return false;
  }
}
function markShown(): void {
  try {
    localStorage.setItem(KEY, "1");
  } catch {
    // tant pis : l'invitation pourra se réafficher
  }
}
function isStandalone(): boolean {
  try {
    return window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
  } catch {
    return false;
  }
}
function isIosSafari(): boolean {
  const ua = navigator.userAgent;
  return /iPhone|iPad/.test(ua) && !/CriOS|FxiOS/.test(ua);
}

/** Invitation « Ajouter à l'écran d'accueil », affichée une seule fois (monté après la première connexion réussie). */
export function Install() {
  const [mode, setMode] = useState<"ios" | "android" | null>(null);
  const [event, setEvent] = useState<InstallEvent | null>(null);

  useEffect(() => {
    if (alreadyShown() || isStandalone()) return;
    if (isIosSafari()) {
      setMode("ios");
      markShown();
      return;
    }
    const show = (e: InstallEvent) => {
      setEvent(e);
      setMode("android");
      markShown();
    };
    if (deferred) show(deferred);
    const on = (e: Event) => {
      e.preventDefault();
      show(e as InstallEvent);
    };
    window.addEventListener("beforeinstallprompt", on);
    return () => window.removeEventListener("beforeinstallprompt", on);
  }, []);

  if (!mode) return null;
  const close = () => {
    setMode(null);
    setEvent(null);
  };
  const install = async () => {
    try {
      await event?.prompt();
    } finally {
      close();
    }
  };

  return (
    <div class="install" role="dialog" aria-label="Ajouter à l'écran d'accueil">
      <strong>Ajouter à l'écran d'accueil</strong>
      {mode === "ios" ? (
        <p>Dans Safari, touche Partager puis « Sur l'écran d'accueil » : Partager → Sur l'écran d'accueil.</p>
      ) : (
        <p>Installe BetFriends pour y accéder comme une application.</p>
      )}
      <div class="install-actions">
        {mode === "android" && (
          <button type="button" class="btn" onClick={install}>
            Installer
          </button>
        )}
        <button type="button" class="btn secondary" onClick={close}>
          Plus tard
        </button>
      </div>
    </div>
  );
}
