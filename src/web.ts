// Web entry point: starts the local server and opens the start screen in the default browser.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { defaultPaths } from "./app/run.js";
import { createApp } from "./app/server.js";

const root = process.cwd();
if (existsSync(join(root, ".env"))) process.loadEnvFile(join(root, ".env"));
const port = Number(process.env.PORT ?? 3000);
const url = `http://localhost:${port}`;

createApp(defaultPaths(root), process.env).listen(port, "127.0.0.1", () => {
  console.log(`Comparador en ${url} · Ctrl+C para cerrar.`);
  if (!process.argv.includes("--no-open")) openBrowser(url);
});

function openBrowser(target: string): void {
  const [cmd, args] =
    process.platform === "win32"
      ? ["cmd", ["/c", "start", "", target]]
      : process.platform === "darwin"
        ? ["open", [target]]
        : ["xdg-open", [target]];
  // Opening the browser is a convenience: if it fails, the URL is already printed.
  spawn(cmd, args, { stdio: "ignore", detached: true })
    .on("error", () => {})
    .unref();
}
