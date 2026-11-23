import { useEffect, useState } from "preact/hooks";
import { InstallGuide } from "../components/InstallGuide";
import { useInstallMode } from "../lib/install";

export { resetInstallForTests } from "../lib/install";

const KEY = "bf.installShown";

function alreadyShown(): boolean {
  try {
    return localStorage.getItem(KEY) !== null;
  } catch {
    return false;
  }
}
export function markInstallShown(): void {
  try {
    localStorage.setItem(KEY, "1");
  } catch {
    // tant pis : l'invitation pourra se réafficher
  }
}

/**
 * Invitation à installer, affichée une fois après la première connexion réussie (si l'aide n'a pas déjà été
 * vue sur la page d'invitation). Sur ordinateur, rien : l'aide reste accessible depuis le Profil.
 */
export function Install() {
  const mode = useInstallMode();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (open || alreadyShown() || mode === "installed" || mode === "desktop") return;
    setOpen(true);
    markInstallShown();
  }, [mode, open]);
  if (!open || mode === "installed") return null;
  return (
    <div class="install" role="dialog" aria-label="Installer l'appli">
      <InstallGuide mode={mode} onClose={() => setOpen(false)} />
    </div>
  );
}
