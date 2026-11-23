import { useEffect, useState } from "preact/hooks";
import { isStandalone } from "../lib/install";
import { disablePush, enablePush, pushState, refreshPush, type PushState } from "../lib/push";
import { showToast } from "./Toast";

const ASKED = "bf.pushAsked";

function usePushState(): [PushState | null, (s: PushState) => void] {
  const [state, setState] = useState<PushState | null>(null);
  useEffect(() => {
    let alive = true;
    pushState()
      .then((s) => alive && setState(s))
      .catch(() => alive && setState("unsupported"));
    return () => {
      alive = false;
    };
  }, []);
  return [state, setState];
}

async function toggle(on: boolean): Promise<PushState> {
  try {
    const s = on ? await enablePush() : await disablePush();
    if (s === "on") showToast("Rappels activés");
    else if (s === "denied") showToast("Notifications refusées", "error");
    else if (!on) showToast("Rappels désactivés");
    return s;
  } catch (e) {
    showToast(e instanceof Error ? e.message : "Activation impossible", "error");
    return on ? "off" : "on";
  }
}

/** Rubrique « Rappels » du Profil : interrupteur, ou explication quand ce n'est pas possible ici. */
export function ReminderSetting() {
  const [state, setState] = usePushState();
  const [busy, setBusy] = useState(false);
  if (state === null) return null;
  const on = state === "on";
  return (
    <section class="card reminders">
      <h2>Rappels</h2>
      <div class="reminder-row">
        <span class="reminder-text">
          <span class="row-title">Me rappeler la veille de chaque journée</span>
          <span class="muted">À 12 h, seulement s'il me manque des pronos.</span>
        </span>
        {(state === "on" || state === "off") && (
          <button
            type="button"
            role="switch"
            aria-checked={on}
            aria-label="Rappels la veille de chaque journée"
            class={`switch${on ? " on" : ""}`}
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setState(await toggle(!on));
              setBusy(false);
            }}
          >
            <span class="switch-knob" />
          </button>
        )}
      </div>
      {state === "needs-install" && (
        <p class="muted">Sur iPhone, les rappels ne marchent que dans l'appli installée : installe-la (rubrique Appli ci-dessous), puis active-les depuis l'appli.</p>
      )}
      {state === "denied" && (
        <p class="muted">Notifications bloquées pour BetFriends : autorise-les dans les réglages du téléphone (Réglages → Notifications → BetFriends), puis reviens ici.</p>
      )}
      {state === "unsupported" && <p class="muted">Ce navigateur ne gère pas les notifications.</p>}
    </section>
  );
}

function asked(): boolean {
  try {
    return localStorage.getItem(ASKED) !== null;
  } catch {
    return true;
  }
}

/**
 * Proposition unique, à l'ouverture de l'appli installée (suite de l'aide à l'installation) :
 * « Veux-tu un rappel la veille de chaque journée ? ». Rien si déjà demandé, activé ou refusé.
 */
export function ReminderOffer() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!isStandalone() || asked()) return;
    let alive = true;
    pushState().then((s) => {
      if (alive && s === "off" && Notification.permission === "default") setOpen(true);
    });
    return () => {
      alive = false;
    };
  }, []);
  if (!open) return null;
  const close = () => {
    try {
      localStorage.setItem(ASKED, "1");
    } catch {
      // tant pis
    }
    setOpen(false);
  };
  return (
    <div class="install" role="dialog" aria-label="Rappels">
      <div class="ig">
        <p class="ig-title">🔔 Un rappel la veille de chaque journée ?</p>
        <p class="ig-text">À 12 h, seulement s'il te manque des pronos. Tu pourras changer d'avis dans ton Profil.</p>
        <button
          type="button"
          class="btn"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await toggle(true);
            close();
          }}
        >
          Oui, me rappeler
        </button>
        <button type="button" class="btn secondary" onClick={close}>
          Non merci
        </button>
      </div>
    </div>
  );
}

/** Au démarrage connecté : garde l'abonnement de l'appareil rattaché au joueur courant. */
export function PushSync() {
  useEffect(() => {
    void refreshPush();
  }, []);
  return null;
}
