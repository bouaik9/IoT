/* ==========================================================================
   Smart Parking — live project board server (Node.js, zero dependencies)

   • Serves the board UI.
   • Watches task.md and spec.md and PUSHES every change to all open boards
     over Server-Sent Events (no polling — same idea as the project itself).
   • Lets the board change a task's status / owner (POST /api/tasks/:id):
     the server rewrites the row in task.md, which stays the source of truth.
   • Keeps an activity log + daily progress snapshots in board/history.json.
   • French versions (task-fr.md, spec-fr.md) are served too; every status /
     owner change in task.md is copied into task-fr.md, so both stay in sync.

   Run:   node board/server.js            → http://localhost:4000
          HOST=0.0.0.0 node board/server.js  (share with your teammate on the LAN)
   ========================================================================== */
const http = require("http");
const fs = require("fs");
const path = require("path");
const { parse, updateTask, totals, STATUSES } = require("./parser.js");

const PORT = Number(process.env.PORT) || 4000;
const HOST = process.env.HOST || "127.0.0.1";
const ROOT = path.resolve(__dirname, "..");
const DOCS = {
  task:   path.join(ROOT, "task.md"),
  spec:   path.join(ROOT, "spec.md"),
  taskFr: path.join(ROOT, "task-fr.md"),
  specFr: path.join(ROOT, "spec-fr.md"),
};
const FILE_TO_DOC = { "task.md": "task", "spec.md": "spec", "task-fr.md": "taskFr", "spec-fr.md": "specFr" };
const HISTORY_FILE = path.join(__dirname, "history.json");
const MAX_EVENTS = 500;

const STATIC = {
  "/":            ["index.html",  "text/html; charset=utf-8"],
  "/index.html":  ["index.html",  "text/html; charset=utf-8"],
  "/app.js":      ["app.js",      "text/javascript; charset=utf-8"],
  "/parser.js":   ["parser.js",   "text/javascript; charset=utf-8"],
  "/markdown.js": ["markdown.js", "text/javascript; charset=utf-8"],
};

/* ---------------- state ---------------- */
const text = { task: "", spec: "", taskFr: "", specFr: "" };
let snapshot = new Map();                 // task id -> { status, owner, title }
const pendingBy = new Map();              // task id -> who changed it from the board
const clients = new Set();                // open SSE responses
let history = { events: [], snapshots: {} };

const localDay = () => new Date().toLocaleDateString("sv");   // YYYY-MM-DD in local time
const readSafe = f => { try { return fs.readFileSync(f, "utf8"); } catch { return ""; } };

function loadHistory() {
  try { history = JSON.parse(fs.readFileSync(HISTORY_FILE, "utf8")); } catch { /* first run */ }
  history.events ||= []; history.snapshots ||= {};
}
function saveHistory() {
  history.events = history.events.slice(-MAX_EVENTS);
  fs.writeFileSync(HISTORY_FILE, JSON.stringify(history, null, 2));
}

function snapshotOf(md) {
  return new Map(parse(md).tasks.map(t => [t.id, { status: t.status, owner: t.owner, title: t.title }]));
}

/* Compare the previous and new task.md and log what changed. */
function recordChanges(md) {
  const next = snapshotOf(md);
  const ts = new Date().toISOString();
  const events = [];
  for (const [id, t] of next) {
    const prev = snapshot.get(id);
    const by = pendingBy.get(id) || "task.md";
    if (!prev) { if (snapshot.size) events.push({ ts, id, title: t.title, field: "added", from: null, to: t.status, by }); continue; }
    if (prev.status !== t.status) events.push({ ts, id, title: t.title, field: "status", from: prev.status, to: t.status, by });
    if (prev.owner !== t.owner)   events.push({ ts, id, title: t.title, field: "owner",  from: prev.owner,  to: t.owner,  by });
  }
  for (const [id, t] of snapshot) if (!next.has(id)) events.push({ ts, id, title: t.title, field: "removed", from: t.status, to: null, by: "task.md" });
  pendingBy.clear();
  snapshot = next;

  history.events.push(...events);
  history.snapshots[localDay()] = totals(parse(md).tasks);
  saveHistory();
  return events;
}

/* ---------------- push (Server-Sent Events) ---------------- */
function send(res, event, data) { res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); }
function broadcast(event, data) { for (const res of clients) send(res, event, data); }

/* Copy status / owner of every task from task.md into task-fr.md (matched by ID). */
function syncFrench() {
  if (!text.taskFr) return;
  const fr = new Map(parse(text.taskFr).tasks.map(t => [t.id, t]));
  let md = text.taskFr;
  for (const t of parse(text.task).tasks) {
    const f = fr.get(t.id);
    if (f && (f.status !== t.status || f.owner !== t.owner)) md = updateTask(md, t.id, { status: t.status, owner: t.owner }) ?? md;
  }
  if (md === text.taskFr) return;
  fs.writeFileSync(DOCS.taskFr, md);
  console.log("[task-fr.md] synced statuses from task.md");
  reload("taskFr");
}

function reload(name) {
  const md = readSafe(DOCS[name]);
  if (md === text[name]) return;          // editors often fire several events per save
  text[name] = md;
  if (name === "task") {
    const events = recordChanges(md);
    broadcast("task", { text: md });
    if (events.length) broadcast("history", history);
    console.log(`[task.md] reloaded${events.length ? " — " + events.map(e => `${e.id} ${e.field} ${e.from ?? ""}→${e.to ?? ""}`).join(", ") : ""}`);
    syncFrench();
  } else {
    broadcast(name, { text: md });
    console.log(`[${path.basename(DOCS[name])}] reloaded`);
    if (name === "taskFr") syncFrench();  // a hand edit of task-fr.md cannot change statuses
  }
}

/* Watch the folder (not the file): editors save by rename, which breaks file watchers. */
const timers = {};
fs.watch(ROOT, (_, filename) => {
  const name = FILE_TO_DOC[filename];
  if (!name) return;
  clearTimeout(timers[name]);
  timers[name] = setTimeout(() => reload(name), 120);
});
setInterval(() => { for (const res of clients) res.write(": ping\n\n"); }, 25000);   // keep proxies from closing idle streams

/* ---------------- HTTP ---------------- */
function json(res, code, body) {
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body));
}
function readBody(req, limit = 10_000) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", c => { data += c; if (data.length > limit) { reject(new Error("body too large")); req.destroy(); } });
    req.on("end", () => { try { resolve(JSON.parse(data || "{}")); } catch { reject(new Error("invalid JSON")); } });
  });
}

async function changeTask(req, res, id) {
  let body;
  try { body = await readBody(req); } catch (e) { return json(res, 400, { ok: false, error: e.message }); }
  const model = parse(text.task);
  const task = model.tasks.find(t => t.id === id);
  if (!task) return json(res, 404, { ok: false, error: "unknown task " + id });

  const changes = {};
  if (body.status != null) {
    if (!STATUSES.some(s => s.key === body.status)) return json(res, 400, { ok: false, error: "invalid status" });
    changes.status = body.status;
  }
  if (body.owner != null) {
    const keys = String(body.owner).split("+");
    if (!keys.length || !keys.every(k => model.team.some(m => m.key === k))) return json(res, 400, { ok: false, error: "invalid owner" });
    changes.owner = keys.join("+");
  }
  if (!Object.keys(changes).length) return json(res, 400, { ok: false, error: "nothing to change" });

  const md = updateTask(text.task, id, changes);
  if (md == null) return json(res, 404, { ok: false, error: "row not found" });
  const by = model.team.some(m => m.key === body.by) ? body.by : "board";
  pendingBy.set(id, by);
  fs.writeFileSync(DOCS.task, md);
  reload("task");                         // push right away; the watcher event that follows is a no-op
  json(res, 200, { ok: true });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  const p = url.pathname;

  if (req.method === "GET" && STATIC[p]) {
    const [file, type] = STATIC[p];
    res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-store" });
    return res.end(fs.readFileSync(path.join(__dirname, file)));
  }
  if (req.method === "GET" && FILE_TO_DOC[p.slice(1)]) {
    res.writeHead(200, { "Content-Type": "text/markdown; charset=utf-8", "Cache-Control": "no-store" });
    return res.end(text[FILE_TO_DOC[p.slice(1)]]);
  }
  if (req.method === "GET" && p === "/events") {
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", Connection: "keep-alive" });
    res.write("retry: 2000\n\n");
    send(res, "task", { text: text.task });
    send(res, "spec", { text: text.spec });
    send(res, "taskFr", { text: text.taskFr });
    send(res, "specFr", { text: text.specFr });
    send(res, "history", history);
    clients.add(res);
    req.on("close", () => clients.delete(res));
    return;
  }
  if (req.method === "GET" && p === "/api/history") return json(res, 200, history);
  const m = p.match(/^\/api\/tasks\/([A-Z]+-\d+)$/);
  if (req.method === "POST" && m) return changeTask(req, res, m[1]);

  json(res, 404, { ok: false, error: "not found" });
});

/* ---------------- start ---------------- */
loadHistory();
for (const name of Object.keys(DOCS)) text[name] = readSafe(DOCS[name]);
snapshot = snapshotOf(text.task);
history.snapshots[localDay()] = totals(parse(text.task).tasks);
saveHistory();
syncFrench();

server.listen(PORT, HOST, () => {
  console.log(`Smart Parking board → http://${HOST === "0.0.0.0" ? "localhost" : HOST}:${PORT}`);
  console.log(`Watching task.md, spec.md, task-fr.md, spec-fr.md in ${ROOT}`);
});
