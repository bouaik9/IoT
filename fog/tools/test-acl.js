// npm run test:acl — automatic tests of the broker security (spec §15.1, §19 S1–S2).
//
//   1. AUTH: who may log in?   anonymous, unknown user, wrong passwords, real passwords (fog/.env)
//   2. ACL:  for each account × topic: can it READ? can it WRITE?  compared with EXPECTED below
//
// It starts its OWN throwaway broker (Docker, port 18830) with the REAL files
// mosquitto/mosquitto.conf, mosquitto/acl and mosquitto/passwd, then removes it.
// So: the running system (Fog, PC 1, PC 2, audit) is never touched, and every run
// uses the acl file as it is NOW — change a rule, run again, see the difference.
//
// How each check is done:
//   WRITE  the account publishes with QoS 1 (MQTT 5): the broker answers "Not authorized" if the ACL refuses.
//   READ   the account subscribes, then a test-only sender ("acl-tester", added to the throwaway broker
//          only) publishes on the topic: did the message arrive? (Mosquitto accepts every subscription
//          and silently holds back what the account may not read, so delivery is the only real proof.)

import mqtt from "mqtt";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { config } from "../src/config.js";

// ---------- What we expect (spec §15.1) ----------
// R = can read · W = can write · RW = both · - = nothing
const ACCOUNTS = ["pc1", "pc2", "fog", "observer", "cloud"];
const EXPECTED = [
  //  topic                          pc1   pc2   fog    observer  cloud
  ["parking/spaces/P01/state",       "W",  "R",  "R",   "R",      "-"],
  ["parking/barrier/state",          "-",  "W",  "R",   "R",      "-"],
  ["parking/barrier/cmd",            "-",  "R",  "RW",  "R",      "-"],
  ["parking/devices/pc1/status",     "W",  "-",  "R",   "R",      "-"],
  ["parking/devices/pc2/status",     "-",  "W",  "R",   "R",      "-"],
  ["parking/devices/fog/status",     "-",  "-",  "RW",  "R",      "-"],
  ["parking/logs/pc1",               "W",  "-",  "R",   "R",      "-"],
  ["parking/logs/pc2",               "-",  "W",  "R",   "R",      "-"],
  ["parking/history",                "-",  "-",  "RW",  "R",      "R"],   // Challenge III: Fog → Cloud
  ["parking/audit",                  "-",  "-",  "RW",  "R",      "R"],   // Challenge III: Fog → Cloud
  ["parking/autre/topic",            "-",  "-",  "R",   "R",      "-"],   // not in the acl → nobody may write
];

const PORT = 18830;
const BROKER_URL = `mqtt://localhost:${PORT}`;
const CONTAINER = "sp-acl-test";
const TESTER = { user: "acl-tester", password: crypto.randomBytes(12).toString("hex") };
const MOSQUITTO_DIR = new URL("../mosquitto/", import.meta.url).pathname;

const green = s => `\x1b[32m${s}\x1b[0m`;
const red = s => `\x1b[31m${s}\x1b[0m`;
const bold = s => `\x1b[1m${s}\x1b[0m`;
const sleep = ms => new Promise(r => setTimeout(r, ms));
let passed = 0, failed = 0;

// ---------- Throwaway broker ----------
// Same "$7$" hash as tools/make-users.js (PBKDF2-SHA512)
function passwdLine(user, password) {
  const salt = crypto.randomBytes(12);
  const hash = crypto.pbkdf2Sync(password, salt, 101, 64, "sha512");
  return `${user}:$7$101$${salt.toString("base64")}$${hash.toString("base64")}`;
}

function startBroker() {
  for (const f of ["mosquitto.conf", "acl", "passwd"])
    if (!fs.existsSync(MOSQUITTO_DIR + f)) {
      console.error(`fog/mosquitto/${f} is missing${f === "passwd" ? " — run: npm run users" : ""}`);
      process.exit(1);
    }

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sp-acl-"));
  fs.mkdirSync(path.join(dir, "config"));
  fs.mkdirSync(path.join(dir, "log"));
  fs.copyFileSync(MOSQUITTO_DIR + "mosquitto.conf", path.join(dir, "config/mosquitto.conf"));
  // The real acl and passwd, plus the test-only sender (only in this throwaway broker).
  fs.writeFileSync(path.join(dir, "config/acl"),
    fs.readFileSync(MOSQUITTO_DIR + "acl", "utf8") + `\n\nuser ${TESTER.user}\ntopic write parking/#\n`);
  fs.writeFileSync(path.join(dir, "config/passwd"),
    fs.readFileSync(MOSQUITTO_DIR + "passwd", "utf8").trim() + "\n" + passwdLine(TESTER.user, TESTER.password) + "\n",
    { mode: 0o600 });

  stopBroker();
  execFileSync("docker", ["run", "-d", "--rm", "--name", CONTAINER,
    "--user", `${process.getuid()}:${process.getgid()}`, "-p", `${PORT}:1883`,
    "-v", `${dir}/config:/mosquitto/config:ro`, "-v", `${dir}/log:/mosquitto/log`,
    "eclipse-mosquitto:2", "mosquitto", "-c", "/mosquitto/config/mosquitto.conf"], { stdio: "ignore" });
  return dir;
}

function stopBroker() {
  try { execFileSync("docker", ["rm", "-f", CONTAINER], { stdio: "ignore" }); } catch { /* not running */ }
}

// ---------- MQTT helpers ----------
// Resolves { client } when connected, or { error } when the broker refuses.
function connect(username, password) {
  return new Promise(resolve => {
    const options = { protocolVersion: 5, reconnectPeriod: 0, connectTimeout: 3000,
                      clientId: `acl-test-${username || "anonyme"}-${crypto.randomBytes(3).toString("hex")}` };
    if (username) Object.assign(options, { username, password });
    const client = mqtt.connect(BROKER_URL, options);
    client.on("connect", () => resolve({ client }));
    client.on("error", err => { client.end(true); resolve({ error: err.message }); });
  });
}

async function waitForBroker() {
  for (let i = 0; i < 20; i++) {
    const r = await connect(TESTER.user, TESTER.password);
    if (r.client) return r.client;
    await sleep(400);
  }
  throw new Error("the test broker did not start (is Docker running?)");
}

// Publish QoS 1: allowed = the broker acknowledged without "Not authorized"
function canWrite(client, topic) {
  return new Promise(resolve => {
    const timer = setTimeout(() => resolve(false), 2000);
    client.publish(topic, "acl-test", { qos: 1 }, err => { clearTimeout(timer); resolve(!err); });
  });
}

// Subscribe to every topic, let the tester publish one message on each, see which ones arrive.
async function topicsReadable(client, sender, topics) {
  const received = new Set();
  client.on("message", topic => received.add(topic));
  await new Promise(resolve => client.subscribe(topics, { qos: 0 }, resolve));
  for (const t of topics) await canWrite(sender, t);
  await sleep(500);
  return received;
}

function check(label, ok, detail) {
  ok ? passed++ : failed++;
  console.log(`  ${ok ? green("✓") : red("✗")} ${label.padEnd(42)} ${ok ? detail : red(detail)}`);
}

// ---------- Tests ----------
async function testAuth() {
  console.log(bold("\n1. AUTHENTIFICATION — qui peut se connecter au broker ?\n"));
  const cases = [
    ["client anonyme (sans compte)", null, null, false],
    ["utilisateur inconnu « intrus »", "intrus", "intrus", false],
    ...ACCOUNTS.map(u => [`${u} avec un mauvais mot de passe`, u, "mauvais-mot-de-passe", false]),
    ...ACCOUNTS.map(u => [`${u} avec son mot de passe (fog/.env)`, u, config.mqttPasswords[u], true]),
  ];
  for (const [label, user, password, shouldConnect] of cases) {
    const r = await connect(user, password);
    if (r.client) r.client.end(true);
    const connected = !!r.client;
    const got = connected ? "accepté" : "refusé";
    const expected = shouldConnect ? "accepté" : "refusé";
    let detail = got === expected ? got : `${got} (attendu : ${expected})`;
    if (shouldConnect && !connected) detail += " → mot de passe .env ≠ mosquitto/passwd : lancez npm run users";
    check(label, connected === shouldConnect, detail);
  }
}

async function testAcl(sender) {
  console.log(bold("\n2. ACL — qui peut lire (R) / écrire (W) sur quel topic ?\n"));
  const topics = EXPECTED.map(row => row[0]);
  const results = {};                       // results[account][topic] = "R" | "W" | "RW" | "-"

  for (const account of ACCOUNTS) {
    const r = await connect(account, config.mqttPasswords[account]);
    if (!r.client) {
      console.log(red(`  ${account} ne peut pas se connecter (${r.error}) : ses lignes ne sont pas testées`));
      continue;
    }
    const readable = await topicsReadable(r.client, sender, topics);
    results[account] = {};
    for (const t of topics) {
      const w = await canWrite(r.client, t);
      const rd = readable.has(t);
      results[account][t] = rd && w ? "RW" : rd ? "R" : w ? "W" : "-";
    }
    r.client.end(true);
  }

  // Table: one row per topic, one column per account. ✓ = as expected, ✗ = different (expected shown)
  console.log("  " + "topic".padEnd(30) + ACCOUNTS.map(a => a.padEnd(14)).join(""));
  for (const [topic, ...expected] of EXPECTED) {
    let line = "  " + topic.padEnd(30);
    ACCOUNTS.forEach((account, i) => {
      const got = results[account]?.[topic];
      if (got === undefined) { line += "?".padEnd(14); failed++; return; }
      const ok = got === expected[i];
      ok ? passed++ : failed++;
      const cell = ok ? `${got} ✓` : `${got} ✗ (≠${expected[i]})`;
      line += ok ? green(cell.padEnd(14)) : red(cell.padEnd(14));
    });
    console.log(line);
  }
  console.log("\n  R = peut lire · W = peut écrire · RW = les deux · - = rien      attendu : spec §15.1 (tableau EXPECTED)");
}

// ---------- Main ----------
let dir;
const cleanup = () => { stopBroker(); if (dir) fs.rmSync(dir, { recursive: true, force: true }); };
process.on("SIGINT", () => { cleanup(); process.exit(130); });

try {
  console.log(bold("Tests de sécurité du broker MQTT") + `  (broker de test jetable, port ${PORT}, fichiers fog/mosquitto/)`);
  dir = startBroker();
  const sender = await waitForBroker();

  await testAuth();
  await testAcl(sender);
  sender.end(true);

  // Proof from the broker itself: what it wrote in its log during the tests
  await sleep(300);
  const log = fs.readFileSync(path.join(dir, "log/mosquitto.log"), "utf8");
  const refusedLogins = (log.match(/not authori[sz]ed/g) || []).length;
  const deniedPublish = (log.match(/Denied PUBLISH/g) || []).length;
  console.log(`\n  Log du broker : ${refusedLogins} connexions refusées, ${deniedPublish} publications refusées (« Denied PUBLISH »)`);

  const total = passed + failed;
  console.log("\n" + bold(failed === 0 ? green(`RÉSULTAT : ${passed}/${total} tests réussis ✓`)
                                       : red(`RÉSULTAT : ${failed}/${total} tests en échec ✗`)));
  process.exitCode = failed === 0 ? 0 : 1;
} catch (err) {
  console.error(red(`\nErreur : ${err.message}`));
  process.exitCode = 1;
} finally {
  cleanup();
}
