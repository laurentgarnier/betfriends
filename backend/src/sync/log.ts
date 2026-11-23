/** Journalise l'exécution d'une tâche de synchronisation (table sync_log). */
export async function logSync(db: D1Database, job: string, ok: boolean, detail?: string): Promise<void> {
  await db
    .prepare("INSERT INTO sync_log (job, started_at, ok, detail) VALUES (?, ?, ?, ?)")
    .bind(job, new Date().toISOString(), ok ? 1 : 0, detail ?? null)
    .run();
}
