/**
 * Test de bout en bout du litige, dans un vrai navigateur (Chrome installé).
 *
 * Prérequis : un nœud local lancé (`npx hardhat node`, dans un autre terminal).
 * Puis : npm run test:e2e
 *
 * Le script déploie la démo (5 primes) sur ce nœud, lance le frontend sur le
 * port 5174 en pointant sur ce contrat, puis
 * simule deux sponsors dans l'interface : le premier vote ne suffit pas, le
 * second fait gagner la solution. Les captures sont dans e2e/screenshots/.
 */
import { execFile, spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { promisify } from "node:util";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const ROOT = new URL("..", import.meta.url).pathname.slice(1);
const RPC = "http://127.0.0.1:8545";
const APP_PORT = 5174;
const APP = `http://localhost:${APP_PORT}`;
const VITE_BIN = `${ROOT}frontend/node_modules/vite/bin/vite.js`;
const CHROME = process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const SHOTS = new URL("./screenshots/", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");

const run = promisify(execFile);

mkdirSync(SHOTS, { recursive: true });

async function rpc(method, params = []) {
  const res = await fetch(RPC, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const json = await res.json();
  if (json.error) throw new Error(JSON.stringify(json.error));
  return json.result;
}

async function ensureNode() {
  try {
    await rpc("eth_chainId");
  } catch {
    throw new Error("Nœud local absent : lance `npx hardhat node` dans un autre terminal.");
  }
}

/** Déploie une démo fraîche et renvoie l'adresse du contrat. */
async function seedDemo() {
  const { stdout } = await run("npm", ["run", "seed:local"], { shell: true, cwd: ROOT });
  const match = stdout.match(/OpenBounty \(local\) : (0x[0-9a-fA-F]{40})/);
  assert.ok(match, "adresse du contrat introuvable dans la sortie du seed");
  return match[1];
}

/** Lance le frontend en mode local, branché sur ce contrat. */
async function startApp(address) {
  const child = spawn(process.execPath, [VITE_BIN, "--port", String(APP_PORT), "--strictPort"], {
    cwd: `${ROOT}frontend`,
    env: { ...process.env, VITE_NETWORK: "local", VITE_OPENBOUNTY_ADDRESS: address },
    stdio: "ignore",
  });
  for (let i = 0; i < 60; i++) {
    try {
      await fetch(APP);
      return child;
    } catch {
      await new Promise((r) => setTimeout(r, 1000));
    }
  }
  child.kill();
  throw new Error("le serveur de développement ne répond pas");
}

/** Ouvre la page en tant que le compte de test N (mode local, sans MetaMask). */
async function openAs(browser, account, path, errors) {
  const page = await browser.newPage();
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("response", (r) => {
    if (r.status() >= 400) errors.push(`HTTP ${r.status()} ${r.url()}`);
  });
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`console: ${m.text()}`);
  });
  await page.goto(`${APP}${path}?account=${account}`);
  const connect = page.getByRole("button", { name: "Connecter MetaMask" });
  if (await connect.isVisible({ timeout: 5000 }).catch(() => false)) {
    await connect.click();
  }
  await page.getByText("Chain").or(page.getByText("Hardhat local")).first().waitFor({ timeout: 20000 });
  return page;
}

async function main() {
  await ensureNode();
  console.log("Déploiement de la démo sur le nœud local…");
  const address = await seedDemo();
  console.log(`Contrat : ${address}`);
  const app = await startApp(address);

  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const errors = [];
  try {
    // 1. Sponsor A (compte 4) vote pour la solution #0 : pas de majorité
    const a = await openAs(browser, 4, "/bounty/4", errors);
    await a.getByText("En litige", { exact: true }).first().waitFor({ timeout: 20000 });
    await a.getByText("Litige : les validateurs ne sont pas d'accord").waitFor();
    await a.screenshot({ path: `${SHOTS}/01-litige-avant-vote.png`, fullPage: true });
    await a.getByRole("button", { name: "Voter pour la solution #0" }).click();
    await a.locator(".tx-banner.success").waitFor({ timeout: 60000 });
    await a.getByText("Tu as déjà voté dans ce litige.").waitFor({ timeout: 30000 });
    await a.screenshot({ path: `${SHOTS}/02-apres-premier-vote.png`, fullPage: true });
    console.log("OK : premier vote enregistré, la prime reste en litige.");

    // 2. Sponsor B (compte 5) vote pour la même solution : majorité
    const b = await openAs(browser, 5, "/bounty/4", errors);
    await b.getByRole("button", { name: "Voter pour la solution #0" }).click();
    await b.locator(".tx-banner.success").waitFor({ timeout: 60000 });
    await b.locator(".badge.awarded").waitFor({ timeout: 30000 });
    await b.getByText("Gagnant : solution #0").or(b.getByText("🏆 Gagnant")).first().waitFor({ timeout: 30000 });
    await b.screenshot({ path: `${SHOTS}/03-attribuee.png`, fullPage: true });
    console.log("OK : deux sponsors d'accord, la solution #0 est attribuée.");

    // 3. Explorateur : la prime apparaît avec son statut
    const home = await openAs(browser, 0, "/", errors);
    await home.getByText("Régression d'affichage sur mobile").waitFor({ timeout: 20000 });
    await home.screenshot({ path: `${SHOTS}/04-explorateur.png`, fullPage: true });
    console.log("OK : l'explorateur affiche la prime.");

    // 4. Aucune erreur JavaScript pendant le parcours
    assert.deepEqual(errors, [], `erreurs dans le navigateur :\n${errors.join("\n")}`);
    console.log("OK : aucune erreur dans la console.");
  } finally {
    await browser.close();
    app.kill();
  }
}

main().then(
  () => console.log("\nTest de bout en bout : RÉUSSI"),
  (error) => {
    console.error("\nTest de bout en bout : ÉCHEC\n", error.message);
    process.exitCode = 1;
  },
);
