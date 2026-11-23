import { useEffect, useRef } from "preact/hooks";
import { useOnline } from "../lib/hooks";

export function OfflineBanner() {
  const online = useOnline();
  const was = useRef(online);
  useEffect(() => {
    if (online && !was.current) window.dispatchEvent(new Event("bf:online"));
    was.current = online;
  }, [online]);
  if (online) return null;
  return (
    <div class="offline-banner" role="status">
      Hors ligne — les données affichées peuvent ne pas être à jour
    </div>
  );
}
