/** Nom d'un parieur côté admin : son pseudo, sinon le nom provisoire saisi par l'admin (en italique), sinon « — ». */
export function PlayerName({ pseudo, label }: { pseudo: string | null; label?: string | null }) {
  if (pseudo) return <strong class="ellipsis">{pseudo}</strong>;
  if (label) {
    return (
      <strong class="ellipsis player-label" title="Nom provisoire">
        {label}
      </strong>
    );
  }
  return <strong class="ellipsis">—</strong>;
}
