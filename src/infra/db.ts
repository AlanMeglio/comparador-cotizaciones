import { DatabaseSync } from "node:sqlite";
import type { Decision } from "../domain/types.js";
import type { Inquiry } from "../report/inquiry.js";

/** SQLite with Node's built-in driver: no native build step. In production this would be Postgres. */
export function openDb(path: string): DatabaseSync {
  const db = new DatabaseSync(path);
  db.exec(`
    CREATE TABLE IF NOT EXISTS runs (
      id TEXT PRIMARY KEY, started_at TEXT NOT NULL, mode TEXT NOT NULL, approval TEXT NOT NULL,
      report_html TEXT
    );
    CREATE TABLE IF NOT EXISTS decisions (
      run_id TEXT NOT NULL REFERENCES runs(id), seq INTEGER NOT NULL, stage TEXT NOT NULL,
      subject TEXT NOT NULL, decision TEXT NOT NULL, reason TEXT NOT NULL,
      origin TEXT NOT NULL CHECK (origin IN ('rule','ai','human')), rule_id TEXT, actor TEXT, at TEXT,
      evidence TEXT NOT NULL,
      PRIMARY KEY (run_id, seq)
    );
    CREATE TABLE IF NOT EXISTS inquiries (
      run_id TEXT NOT NULL REFERENCES runs(id), supplier_doc TEXT NOT NULL, subject TEXT NOT NULL,
      body TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('draft','approved_not_sent','rejected')),
      PRIMARY KEY (run_id, supplier_doc)
    );
  `);
  // Databases created before the report was stored get the column added in place.
  const columns = db.prepare("PRAGMA table_info(runs)").all() as { name: string }[];
  if (!columns.some((c) => c.name === "report_html")) db.exec("ALTER TABLE runs ADD COLUMN report_html TEXT");
  return db;
}

export type RunRecord = {
  id: string;
  startedAt: string;
  mode: string;
  approval: string;
  decisions: Decision[];
  inquiries: Inquiry[];
  /** The rendered report, so a run can still be read after the server restarts. */
  reportHtml: string;
};

/** Upsert of the whole run in one transaction, so a pending run can be completed later. */
export function saveRun(db: DatabaseSync, run: RunRecord): void {
  db.exec("BEGIN");
  try {
    db.prepare("INSERT OR REPLACE INTO runs (id, started_at, mode, approval, report_html) VALUES (?, ?, ?, ?, ?)").run(
      run.id,
      run.startedAt,
      run.mode,
      run.approval,
      run.reportHtml,
    );
    db.prepare("DELETE FROM decisions WHERE run_id = ?").run(run.id);
    const insDecision = db.prepare("INSERT INTO decisions VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)");
    run.decisions.forEach((d, i) => {
      insDecision.run(
        run.id,
        i + 1,
        d.stage,
        d.subject,
        d.decision,
        d.reason,
        d.origin,
        d.ruleId ?? null,
        d.actor ?? null,
        d.at ?? null,
        JSON.stringify(d.evidence),
      );
    });
    const insInquiry = db.prepare("INSERT OR REPLACE INTO inquiries VALUES (?, ?, ?, ?, ?)");
    for (const q of run.inquiries) insInquiry.run(run.id, q.docId, q.subject, q.body, q.status);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

/** The stored report of a run, or null when the run is unknown. */
export function readReport(db: DatabaseSync, runId: string): string | null {
  const row = db.prepare("SELECT report_html FROM runs WHERE id = ?").get(runId) as
    | { report_html: string | null }
    | undefined;
  return row?.report_html ?? null;
}
