/** Requête d'insertion d'une ligne sync_log, à écrire dans un db.batch avec les autres écritures d'une exécution. */
export function logStatement(db: D1Database, job: string, ok: boolean, detail?: string): D1PreparedStatement {
  return db
    .prepare("INSERT INTO sync_log (job, started_at, ok, detail) VALUES (?, ?, ?, ?)")
    .bind(job, new Date().toISOString(), ok ? 1 : 0, detail ?? null);
}

/** Journalise l'exécution d'une tâche de synchronisation (table sync_log). */
export async function logSync(db: D1Database, job: string, ok: boolean, detail?: string): Promise<void> {
  await logStatement(db, job, ok, detail).run();
}
