import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import { type InstallMode, promptInstall } from "../lib/install";

/** Icônes reprises de l'interface des navigateurs, pour que le joueur reconnaisse le bouton à toucher. */
const svg = (d: ComponentChildren) => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    {d}
  </svg>
);
export const ShareIcon = () =>
  svg(
    <>
      <path d="M12 3v12" />
      <path d="M8 7l4-4 4 4" />
      <path d="M8 11H6a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-2" />
    </>,
  );
const PlusSquareIcon = () =>
  svg(
    <>
      <rect x="4" y="4" width="16" height="16" rx="3" />
      <path d="M12 8v8M8 12h8" />
    </>,
  );
const DotsVIcon = () =>
  svg(
    <>
      <circle cx="12" cy="5" r="1" />
      <circle cx="12" cy="12" r="1" />
      <circle cx="12" cy="19" r="1" />
    </>,
  );

function Step({ n, children }: { n: number; children: ComponentChildren }) {
  return (
    <li class="ig-step">
      <span class="ig-n" aria-hidden="true">
        {n}
      </span>
      <span>{children}</span>
    </li>
  );
}

const Ico = ({ children }: { children: ComponentChildren }) => <span class="ig-ico">{children}</span>;

/**
 * Aide à l'installation adaptée au téléphone : bouton Installer (Android), gestes Safari illustrés (iPhone),
 * ou consigne d'ouvrir le lien dans Safari / Chrome quand on est dans WhatsApp, Messenger…
 */
export function InstallGuide({ mode, onClose, closeLabel = "Plus tard" }: { mode: InstallMode; onClose?: () => void; closeLabel?: string }) {
  const [copied, setCopied] = useState(false);
  const link = location.href.split("#")[0] + (location.hash.startsWith("#/join/") ? location.hash : "");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setCopied(false);
      window.prompt("Copie ce lien :", link);
    }
  };
  const close = onClose && (
    <button type="button" class="btn secondary" onClick={onClose}>
      {closeLabel}
    </button>
  );

  if (mode === "installed") {
    return (
      <div class="ig">
        <p class="ig-title">L'appli est déjà installée sur ce téléphone 👍</p>
        {close}
      </div>
    );
  }

  if (mode === "ios-other" || mode === "android-inapp") {
    const browser = mode === "ios-other" ? "Safari" : "Chrome";
    return (
      <div class="ig warn" role="region" aria-label="Installer l'appli">
        <p class="ig-title">Ouvre ce lien dans {browser}</p>
        <p class="ig-text">Depuis cette appli (WhatsApp, Messenger…), BetFriends ne peut pas s'installer.</p>
        <ol class="ig-steps">
          {mode === "android-inapp" ? (
            <Step n={1}>
              Touche <Ico><DotsVIcon /></Ico> en haut à droite puis <b>« Ouvrir dans Chrome »</b> — ou copie le lien :
            </Step>
          ) : (
            <Step n={1}>
              Touche <b>Copier le lien</b> ci-dessous
            </Step>
          )}
          <Step n={2}>
            Ouvre <b>{browser}</b> et colle-le dans la barre d'adresse
          </Step>
        </ol>
        <button type="button" class="btn danger" onClick={copy}>
          {copied ? "✓ Lien copié" : "Copier le lien"}
        </button>
        <p class="ig-text">Tu peux aussi jouer ici sans installer, mais il faudra retrouver le lien à chaque fois.</p>
        {close}
      </div>
    );
  }

  if (mode === "ios-safari") {
    return (
      <div class="ig" role="region" aria-label="Installer l'appli">
        <p class="ig-title">Installe l'appli en 3 gestes</p>
        <ol class="ig-steps">
          <Step n={1}>
            Touche <Ico><ShareIcon /></Ico> <b>Partager</b>, en bas de l'écran (sinon dans le menu <b>⋯</b>)
          </Step>
          <Step n={2}>
            Fais défiler et touche <Ico><PlusSquareIcon /></Ico> <b>« Sur l'écran d'accueil »</b>
          </Step>
          <Step n={3}>
            Touche <b>« Ajouter »</b> en haut à droite
          </Step>
        </ol>
        {close}
        {/* flèche vers le bouton Partager de la barre d'outils de Safari */}
        <span class="ig-arrow" aria-hidden="true">
          ↓
        </span>
      </div>
    );
  }

  if (mode === "android") {
    return (
      <div class="ig" role="region" aria-label="Installer l'appli">
        <p class="ig-title">Installe l'appli d'abord</p>
        <p class="ig-text">Elle s'ouvrira comme une vraie appli, depuis ton écran d'accueil, sans chercher le lien.</p>
        <button
          type="button"
          class="btn"
          onClick={async () => {
            if (await promptInstall()) onClose?.();
          }}
        >
          Installer BetFriends
        </button>
        {close}
      </div>
    );
  }

  if (mode === "android-manual") {
    return (
      <div class="ig" role="region" aria-label="Installer l'appli">
        <p class="ig-title">Installe l'appli</p>
        <ol class="ig-steps">
          <Step n={1}>
            Touche <Ico><DotsVIcon /></Ico> en haut à droite du navigateur
          </Step>
          <Step n={2}>
            Touche <b>« Installer l'application »</b> ou <b>« Ajouter à l'écran d'accueil »</b>
          </Step>
          <Step n={3}>
            Confirme avec <b>« Installer »</b>
          </Step>
        </ol>
        {close}
      </div>
    );
  }

  return (
    <div class="ig" role="region" aria-label="Installer l'appli">
      <p class="ig-title">L'appli s'installe sur ton téléphone</p>
      <p class="ig-text">Ouvre ce lien sur ton téléphone (Safari sur iPhone, Chrome sur Android) et suis les indications.</p>
      <button type="button" class="btn secondary" onClick={copy}>
        {copied ? "✓ Lien copié" : "Copier le lien"}
      </button>
      {close}
    </div>
  );
}
