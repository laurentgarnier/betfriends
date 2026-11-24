import { Sheet } from "../../components/Sheet";
import { showToast } from "../../components/Toast";

export type VoletData = { phone: string; password?: string; message: string; title?: string; note?: string };

/** onSent : appelé quand le message a été copié ou partagé (l'invitation est considérée envoyée). */
export function Volet({ data, onClose, onSent }: { data: VoletData | null; onClose: () => void; onSent?: () => void }) {
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(data!.message);
      showToast("Message copié");
      onSent?.();
    } catch {
      showToast("Copie impossible", "error");
    }
  };
  const share = async () => {
    try {
      await navigator.share({ text: data!.message });
      onSent?.();
    } catch {
      // partage annulé
    }
  };
  return (
    // un mot de passe à usage unique ne doit pas disparaître sur un toucher involontaire du fond
    <Sheet open={data !== null} onClose={onClose} dismissible={!data?.password}>
      {data && (
        <div class="volet">
          <h2>{data.title ?? (data.password ? "Identifiants à transmettre" : "Parieur ajouté")}</h2>
          <p class="muted">{data.phone}</p>
          {data.note && <p class="muted">{data.note}</p>}
          {data.password && <div class="volet-pw">{data.password}</div>}
          <pre class="volet-msg">{data.message}</pre>
          <button type="button" class="btn" onClick={copy}>
            📋 Copier le message
          </button>
          {canShare && (
            <button type="button" class="btn secondary" onClick={share}>
              Partager
            </button>
          )}
          <button type="button" class="btn secondary" onClick={onClose}>
            Fermer
          </button>
        </div>
      )}
    </Sheet>
  );
}
