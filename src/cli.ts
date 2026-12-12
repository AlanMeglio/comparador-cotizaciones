// Command-line entry point: runs the flow and asks for approval in the terminal.
import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { tokensText, usdText } from "./app/cost.js";
import { defaultPaths, type RunSession, saveOutputs, sessionCost, startRun } from "./app/run.js";
import type { ApprovalAnswer } from "./graph/graph.js";
import { loadConfig } from "./infra/env.js";
import { ORIGIN_LABEL } from "./report/html.js";
import { renderRunScreen } from "./report/run-screen.js";

const ROOT = process.cwd();

async function main(): Promise<number> {
  if (existsSync(join(ROOT, ".env"))) process.loadEnvFile(join(ROOT, ".env"));
  const config = loadConfig(process.env);
  if (!config.ok) {
    console.error(`Error de configuración: ${config.error}`);
    return 1;
  }
  const paths = defaultPaths(ROOT);
  const args = process.argv.slice(2);
  const actor = args.find((a) => a.startsWith("--actor="))?.slice("--actor=".length) ?? "operador";

  const session = await startRun(config.value, paths);
  const dir = await write(session, paths.outDir);
  const cost = sessionCost(session);
  console.log(`Corrida ${session.id} · Modelo: ${cost.modelLabel}`);
  console.log(
    `Costo: ${usdText(cost.total.usd)} · ${tokensText(cost.total.inputTokens)} tokens de entrada, ${tokensText(cost.total.outputTokens)} de salida`,
  );
  for (const d of session.state.decisions) console.log(`  [${ORIGIN_LABEL[d.origin]}] ${d.subject}: ${d.decision}`);
  console.log(`\nDetenido en aprobación humana. Pantalla: ${join(dir, "index.html")}`);

  const answer = await askApproval(args, actor, session);
  if (!answer) {
    console.log("Queda pendiente. Los borradores no se enviaron.");
    return 0;
  }
  await session.resume(answer);
  await write(session, paths.outDir);
  const verb = answer.action === "approve" ? "Aprobado" : "Rechazado";
  console.log(`${verb} por ${answer.actor}. Nada se envió. Informe: ${join(dir, "informe.html")}`);
  return 0;
}

/** Saves the run in out/<run id>/ and returns that folder. */
async function write(s: RunSession, outDir: string): Promise<string> {
  const dir = await saveOutputs(s, outDir);
  const screen = renderRunScreen(s.state, { runId: s.id, cost: sessionCost(s), trace: s.trace.steps });
  await writeFile(join(dir, "index.html"), screen);
  return dir;
}

async function askApproval(args: string[], actor: string, s: RunSession): Promise<ApprovalAnswer | null> {
  if (args.includes("--approve")) return { action: "approve", actor };
  if (args.includes("--reject")) return { action: "reject", actor };
  if (!process.stdin.isTTY) return null;
  for (const q of s.state.inquiries) console.log(`\n--- ${q.supplier} · ${q.subject}\n${q.body}`);
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const reply = (await rl.question("\n¿Aprueba los borradores? [a] aprobar · [r] rechazar · [Enter] dejar pendiente: "))
    .trim()
    .toLowerCase();
  rl.close();
  if (reply === "a") return { action: "approve", actor };
  if (reply === "r") return { action: "reject", actor };
  return null;
}

main().then(
  (code) => process.exit(code),
  (e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  },
);
