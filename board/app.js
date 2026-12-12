/* ==========================================================================
   Smart Parking — board client
   Data comes from the Node.js server over Server-Sent Events (/events):
   every save of task.md / spec.md (and their -fr versions) is pushed here
   instantly. Board edits are sent with POST /api/tasks/:id and come back
   through the same stream.
   Language: English by default, French on demand. Statuses always come from
   task.md (source of truth); in French, titles and texts come from task-fr.md,
   matched by task ID.
   UI text from the files is inserted with textContent; Markdown documents go
   through markdown.js, which escapes all source text first.
   ========================================================================== */
(() => {
  const { STATUSES, parse, totals } = window.TaskParser;
  const LINKS = { "task.md": "plan", "spec.md": "spec", "task-fr.md": "plan", "spec-fr.md": "spec", "board/index.html": "board" };
  const VIEWS = ["board", "overview", "spec", "plan"];

  /* ---------------- translations ---------------- */
  const I18N = {
    en: {
      subtitle: "From Fetch Polling to MQTT · project board",
      "tab.board": "Board", "tab.overview": "Overview", "tab.spec": "Spec", "tab.plan": "Plan",
      theme: "☾ Theme", sprints: "Sprints", search: "Search tasks (ID or text)…",
      "ov.epics": "Progress by epic", "ov.members": "Workload by member", "ov.activity": "Recent activity",
      "ov.done": "What's done", "ov.left": "What's left",
      "ov.note": "Shared tasks (owned by both) count half their points for each member. The split by layer (devices / server + app) lets both members work in parallel against the agreed MQTT and WebSocket contracts.",
      "dlg.status": "Status", "dlg.owner": "Owner", "dlg.cancel": "Cancel", "dlg.save": "Save",
      "dlg.noteLive": "Saving rewrites this row in task.md and updates every open board.",
      "dlg.noteRO": "Read-only: start node board/server.js to edit.", both: "both",
      "live.connecting": "Connecting…", "live.on": "Live", "live.wait": "Reconnecting…", "live.ro": "Read-only", "live.off": "Offline",
      me: "Who am I?",
      status: { "TODO": "To Do", "IN PROGRESS": "In Progress", "REVIEW": "Review", "DONE": "Done", "BLOCKED": "Blocked" },
      "k.progress": "Overall progress", "k.pointsDone": (a, b) => `${a} of ${b} points done`,
      "k.tasksDone": "Tasks done", "k.tasksLeft": n => `${n} tasks left`,
      "k.current": "Current sprint", "k.wip": "In progress", "k.blocked": n => `${n} blocked`, "k.noBlocked": "nothing blocked",
      "k.final": "Final demo", "k.days": n => `${n} days`, "k.passed": "passed",
      "s.current": "Current", "s.done": "✓ Done", "s.review": "Review", tasks: "tasks", pts: "pts", pt: n => (n > 1 ? "pts" : "pt"),
      "f.current": "Current sprint", "f.all": "All sprints", "f.everyone": "Everyone",
      "hint.live": "Drag a card to change its status · click it to edit", "hint.ro": "Read-only",
      dropHere: "Drop here", "th.epic": "Epic", "th.tasks": "Tasks", "th.points": "Points",
      "th.member": "Member", "th.focus": "Focus", "th.done": "Done", "th.total": "Total",
      nothingDone: "Nothing done yet", allDone: "Everything is done 🎉", left: n => `${n} left`,
      "act.none": "No changes yet — drag a card or edit task.md", "act.noServer": "Start the server to record activity",
      "act.owner": (a, b) => `Owner ${a} → ${b}`, "act.added": "Task added", "act.removed": "Task removed",
      "ago.now": "just now", "ago.min": n => `${n} min ago`, "ago.h": n => `${n} h ago`,
      "toast.ro": "Read-only — start the server: node board/server.js", "toast.saved": id => `${id} saved to task.md`,
      "toast.fail": (id, e) => `Could not save ${id}: ${e}`, "toast.me": k => (k ? `Edits will be logged as ${k}` : "Edits will be logged as 'board'"),
      "toc.spec": "Specification", "toc.plan": "Plan & tasks", loading: "Loading…",
      words: n => `${n} words`, liveDoc: "● updates live when the file is saved", missingFr: "",
      footer: (n, s, t) => `Source: task.md · ${n} tasks in ${s} sprints · updated ${t}`,
      "banner.title": "Live server not running. ", "banner.run": "In the IoT folder run ", "banner.open": " and open ",
      "banner.end": " — changes to task.md and spec.md then appear instantly, and cards can be dragged.",
      clickEdit: "Click to edit", sprintWord: "Sprint",
    },
    fr: {
      subtitle: "Du Fetch Polling à MQTT · tableau de projet",
      "tab.board": "Tableau", "tab.overview": "Vue d'ensemble", "tab.spec": "Spécification", "tab.plan": "Plan",
      theme: "☾ Thème", sprints: "Sprints", search: "Rechercher une tâche (ID ou texte)…",
      "ov.epics": "Avancement par épopée", "ov.members": "Charge par membre", "ov.activity": "Activité récente",
      "ov.done": "Ce qui est fait", "ov.left": "Ce qui reste",
      "ov.note": "Les tâches partagées (des deux membres) comptent pour moitié de leurs points pour chaque membre. Le découpage par couche (objets / serveur + application) permet aux deux membres de travailler en parallèle selon les contrats MQTT et WebSocket convenus.",
      "dlg.status": "Statut", "dlg.owner": "Responsable", "dlg.cancel": "Annuler", "dlg.save": "Enregistrer",
      "dlg.noteLive": "L'enregistrement réécrit cette ligne dans task.md (et task-fr.md) et met à jour tous les tableaux ouverts.",
      "dlg.noteRO": "Lecture seule : lancez node board/server.js pour modifier.", both: "les deux",
      "live.connecting": "Connexion…", "live.on": "En direct", "live.wait": "Reconnexion…", "live.ro": "Lecture seule", "live.off": "Hors ligne",
      me: "Qui suis-je ?",
      status: { "TODO": "À faire", "IN PROGRESS": "En cours", "REVIEW": "En revue", "DONE": "Terminé", "BLOCKED": "Bloqué" },
      "k.progress": "Avancement global", "k.pointsDone": (a, b) => `${a} points sur ${b} réalisés`,
      "k.tasksDone": "Tâches terminées", "k.tasksLeft": n => `${n} tâches restantes`,
      "k.current": "Sprint en cours", "k.wip": "En cours", "k.blocked": n => `${n} bloquée(s)`, "k.noBlocked": "rien de bloqué",
      "k.final": "Démo finale", "k.days": n => `${n} jours`, "k.passed": "passée",
      "s.current": "En cours", "s.done": "✓ Terminé", "s.review": "Revue", tasks: "tâches", pts: "pts", pt: n => (n > 1 ? "pts" : "pt"),
      "f.current": "Sprint en cours", "f.all": "Tous les sprints", "f.everyone": "Tout le monde",
      "hint.live": "Glissez une carte pour changer son statut · cliquez pour la modifier", "hint.ro": "Lecture seule",
      dropHere: "Déposer ici", "th.epic": "Épopée", "th.tasks": "Tâches", "th.points": "Points",
      "th.member": "Membre", "th.focus": "Rôle", "th.done": "Fait", "th.total": "Total",
      nothingDone: "Rien de terminé pour l'instant", allDone: "Tout est terminé 🎉", left: n => `${n} restante(s)`,
      "act.none": "Aucun changement — déplacez une carte ou modifiez task.md", "act.noServer": "Lancez le serveur pour enregistrer l'activité",
      "act.owner": (a, b) => `Responsable ${a} → ${b}`, "act.added": "Tâche ajoutée", "act.removed": "Tâche supprimée",
      "ago.now": "à l'instant", "ago.min": n => `il y a ${n} min`, "ago.h": n => `il y a ${n} h`,
      "toast.ro": "Lecture seule — lancez le serveur : node board/server.js", "toast.saved": id => `${id} enregistrée dans task.md`,
      "toast.fail": (id, e) => `Impossible d'enregistrer ${id} : ${e}`, "toast.me": k => (k ? `Les modifications seront enregistrées au nom de ${k}` : "Les modifications seront enregistrées au nom de 'board'"),
      "toc.spec": "Spécification", "toc.plan": "Plan & tâches", loading: "Chargement…",
      words: n => `${n} mots`, liveDoc: "● mis à jour en direct à chaque enregistrement", missingFr: "Version française introuvable — affichage de la version anglaise.",
      footer: (n, s, t) => `Source : task.md · ${n} tâches sur ${s} sprints · mis à jour à ${t}`,
      "banner.title": "Le serveur n'est pas lancé. ", "banner.run": "Dans le dossier IoT, lancez ", "banner.open": " puis ouvrez ",
      "banner.end": " — les changements de task.md et spec.md apparaissent alors instantanément, et les cartes peuvent être déplacées.",
      clickEdit: "Cliquer pour modifier", sprintWord: "Sprint",
    },
  };

  const state = { model: null, frModel: null, taskText: "", specText: "", taskFrText: "", specFrText: "",
                  history: { events: [], snapshots: {} }, live: false, everConnected: false, readOnly: false,
                  lastLoad: null, liveMode: "", liveKey: "live.connecting" };
  const urlLang = new URLSearchParams(location.search).get("lang");      // ?lang=fr to share a French link
  const ui = { view: "board", sprint: "current", owner: "all", search: "", epicsOff: new Set(),
               lang: (urlLang || localStorage.getItem("sp-lang")) === "fr" ? "fr" : "en" };
  let flashIds = new Set();

  /* ---------------- helpers ---------------- */
  const $ = id => document.getElementById(id);
  const t = (key, ...args) => { const v = I18N[ui.lang][key] ?? I18N.en[key]; return typeof v === "function" ? v(...args) : v; };
  const locale = () => (ui.lang === "fr" ? "fr-FR" : undefined);
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const sum = (arr, f) => arr.reduce((a, x) => a + f(x), 0);
  const pct = (a, b) => b ? Math.round(100 * a / b) : 0;
  const today = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
  const asDate = s => s ? new Date(s + "T00:00:00") : null;
  const fmt = s => s ? asDate(s).toLocaleDateString(locale(), { day: "numeric", month: "short" }) : "…";
  const owners = o => String(o || "").split(/[+,]/).map(s => s.trim()).filter(Boolean);
  const statusOf = k => STATUSES.find(s => s.key === k) || STATUSES[0];
  const statusText = k => t("status")[k] || k;
  const me = () => localStorage.getItem("sp-me") || "";

  /* French texts (titles, sprint goals, epic names, roles) looked up by key; English as fallback. */
  const fr = () => (ui.lang === "fr" && state.frModel) ? state.frModel : null;
  const titleOf = task => fr()?.tasks.find(x => x.id === task.id)?.title || task.title;
  const sprintText = s => { const f = fr()?.sprints.find(x => x.n === s.n); return { title: f?.title || s.title, goal: f?.goal || s.goal, review: f?.review || s.review }; };
  const epicOf = k => {
    const e = state.model.epics.find(x => x.key === k) || { key: k, name: k, color: "#999" };
    const f = fr()?.epics.find(x => x.key === k);
    return f ? { ...e, name: f.name } : e;
  };
  const memberOf = k => {
    const m = state.model.team.find(x => x.key === k); if (!m) return null;
    const f = fr()?.team.find(x => x.key === k);
    return f ? { ...m, focus: f.focus } : m;
  };

  function ago(iso) {
    const s = Math.round((Date.now() - new Date(iso)) / 1000);
    if (s < 45) return t("ago.now");
    if (s < 3600) return t("ago.min", Math.round(s / 60));
    if (s < 86400) return t("ago.h", Math.round(s / 3600));
    return new Date(iso).toLocaleDateString(locale(), { day: "numeric", month: "short" });
  }
  function toast(msg) {
    const n = el("div", "toast", msg); document.body.append(n);
    setTimeout(() => n.remove(), 2600);
  }
  function meter(p) { const m = el("div", "meter"); const s = el("span"); s.style.width = p + "%"; m.append(s); return m; }
  function statusIcon(key) { const s = statusOf(key); return el("span", "icon " + s.icon, s.glyph); }
  function statusLabel(key) { const w = el("span", "status-txt"); w.append(statusIcon(key), document.createTextNode(statusText(key))); return w; }
  function epicTag(key) { const e = epicOf(key); const n = el("span", "tag", e.key); n.style.setProperty("--epic", e.color); n.title = e.name; return n; }
  function avatars(owner) {
    const w = el("span", "avatars");
    owners(owner).forEach(k => {
      const idx = state.model.team.findIndex(x => x.key === k), m = memberOf(k);
      const a = el("span", "av" + (idx === 1 ? " b" : ""), (m ? m.name : k).charAt(0).toUpperCase());
      a.title = m ? `${m.name} — ${m.focus}` : k;
      w.append(a);
    });
    return w;
  }
  function currentSprint() {
    const d = today(), sp = state.model.sprints;
    const started = sp.filter(s => !s.start || asDate(s.start) <= d);
    const active = started.filter(s => !s.end || d <= asDate(s.end));
    return active[active.length - 1] || started[started.length - 1] || sp[0];
  }

  /* ---------------- language ---------------- */
  function applyStaticText() {
    document.documentElement.lang = ui.lang;
    document.querySelectorAll("[data-i18n]").forEach(n => { n.textContent = t(n.dataset.i18n); });
    document.querySelectorAll("[data-i18n-ph]").forEach(n => { n.placeholder = t(n.dataset.i18nPh); });
    document.querySelectorAll("#lang a").forEach(a => a.classList.toggle("on", a.dataset.lang === ui.lang));
    setLive(state.liveMode, state.liveKey);
  }
  function setLang(lang) {
    ui.lang = lang; localStorage.setItem("sp-lang", lang);
    applyStaticText();
    if (!state.model) return;
    renderAll();
    if (!state.live) setBanner(startHint());
  }

  /* ---------------- connection ---------------- */
  function setLive(mode, key) {
    state.liveMode = mode; state.liveKey = key;
    $("live").className = "live " + mode; $("live-txt").textContent = t(key);
  }
  function setBanner(nodes) {
    const b = $("banner");
    if (!nodes) return b.classList.add("hidden");
    b.replaceChildren(...nodes); b.classList.remove("hidden");
  }
  function startHint() {
    const code = s => el("code", null, s);
    return [el("strong", null, t("banner.title")), document.createTextNode(t("banner.run")), code("node board/server.js"),
            document.createTextNode(t("banner.open")), code("http://localhost:4000"), document.createTextNode(t("banner.end"))];
  }

  function connect() {
    if (location.protocol === "file:") { setLive("", "live.off"); setBanner(startHint()); return; }
    const es = new EventSource("/events");
    es.addEventListener("open", () => {
      state.live = true; state.everConnected = true; state.readOnly = false;
      setLive("on", "live.on"); setBanner(null); renderEditHint();
    });
    es.addEventListener("task", e => onTask(JSON.parse(e.data).text));
    es.addEventListener("spec", e => { state.specText = JSON.parse(e.data).text; renderDoc("spec"); });
    es.addEventListener("taskFr", e => { onTaskFr(JSON.parse(e.data).text); });
    es.addEventListener("specFr", e => { state.specFrText = JSON.parse(e.data).text; renderDoc("spec"); });
    es.addEventListener("history", e => { state.history = JSON.parse(e.data); renderActivity(); });
    es.addEventListener("error", () => {
      state.live = false; renderEditHint();
      if (!state.everConnected) { es.close(); fallbackLoad(); }
      else setLive("wait", "live.wait");                   // EventSource retries by itself
    });
  }

  /* Static hosting (e.g. python -m http.server): read-only, no push. */
  async function fallbackLoad() {
    const get = u => fetch(u, { cache: "no-store" }).then(r => (r.ok ? r.text() : ""));
    try {
      const [tk, sp, tkFr, spFr] = await Promise.all(["../task.md", "../spec.md", "../task-fr.md", "../spec-fr.md"].map(get));
      if (!tk) throw new Error("no task.md");
      state.readOnly = true; state.specText = sp; state.specFrText = spFr;
      state.taskFrText = tkFr; state.frModel = tkFr ? parse(tkFr) : null;
      onTask(tk);
      setLive("", "live.ro"); setBanner(startHint());
    } catch { setLive("", "live.off"); setBanner(startHint()); }
  }

  function onTask(text) {
    const prev = state.model ? new Map(state.model.tasks.map(x => [x.id, x.status + "|" + x.owner])) : null;
    state.taskText = text;
    state.model = parse(text);
    state.lastLoad = new Date();
    flashIds = new Set(prev ? state.model.tasks.filter(x => prev.get(x.id) !== x.status + "|" + x.owner).map(x => x.id) : []);
    renderAll();
    flashIds = new Set();
  }
  function onTaskFr(text) {
    state.taskFrText = text;
    state.frModel = text ? parse(text) : null;
    if (ui.lang === "fr" && state.model) renderAll();
  }

  /* ---------------- editing ---------------- */
  async function changeTask(id, changes) {
    if (!state.live) { toast(t("toast.ro")); return; }
    const task = state.model.tasks.find(x => x.id === id);
    if (!task) return;
    Object.assign(task, changes);                          // optimistic update
    flashIds = new Set([id]); renderAll(); flashIds = new Set();
    try {
      const r = await fetch(`/api/tasks/${encodeURIComponent(id)}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...changes, by: me() || undefined }),
      });
      const body = await r.json();
      if (!body.ok) throw new Error(body.error || "HTTP " + r.status);
      toast(t("toast.saved", id));
    } catch (e) {
      toast(t("toast.fail", id, e.message));
      onTask(state.taskText);                              // revert to the last server state
    }
  }

  function openTask(id) {
    const task = state.model.tasks.find(x => x.id === id); if (!task) return;
    $("dlg-sub").replaceChildren(el("strong", null, task.id), epicTag(task.epic),
      el("span", null, `${t("sprintWord")} ${task.sprint} · ${task.pts} ${t("pt", task.pts)}`));
    $("dlg-title").textContent = titleOf(task);
    const st = $("dlg-status");
    st.replaceChildren(...STATUSES.map(s => { const o = el("option", null, statusText(s.key)); o.value = s.key; return o; }));
    st.value = task.status;
    const keys = state.model.team.map(m => m.key);
    const opts = [...keys, keys.join("+")];
    if (!opts.includes(task.owner)) opts.push(task.owner);
    const ow = $("dlg-owner");
    ow.replaceChildren(...opts.map(k => {
      const m = memberOf(k);
      const o = el("option", null, m ? `${k} · ${m.name}` : k === keys.join("+") ? `${k} · ${t("both")}` : k); o.value = k; return o;
    }));
    ow.value = task.owner;
    st.disabled = ow.disabled = $("dlg-save").disabled = !state.live;
    $("dlg-note").textContent = state.live ? t("dlg.noteLive") : t("dlg.noteRO");
    const dlg = $("dlg");
    dlg.onclose = () => {
      if (dlg.returnValue !== "save") return;
      const changes = {};
      if (st.value !== task.status) changes.status = st.value;
      if (ow.value !== task.owner) changes.owner = ow.value;
      if (Object.keys(changes).length) changeTask(task.id, changes);
    };
    dlg.returnValue = "";
    dlg.showModal();
  }

  /* ---------------- render: shell ---------------- */
  function setView(v) {
    ui.view = VIEWS.includes(v) ? v : "board";
    document.querySelectorAll(".tabs a[data-view]").forEach(a => a.classList.toggle("on", a.dataset.view === ui.view));
    VIEWS.forEach(x => $("view-" + x).classList.toggle("hidden", x !== ui.view));
    $("dash").classList.toggle("hidden", ui.view === "spec" || ui.view === "plan");
    window.scrollTo({ top: 0 });
    updateTocActive();
  }

  function renderAll() {
    if (!state.model) return;
    renderMe(); renderKpis(); renderSprints(); renderFilters(); renderBoard(); renderOverview(); renderDoc("plan"); renderDoc("spec");
    $("footer").textContent = t("footer", state.model.tasks.length, state.model.sprints.length, state.lastLoad.toLocaleTimeString(locale()));
  }

  function renderMe() {
    const s = $("me"), cur = me();
    s.replaceChildren(el("option", null, t("me")), ...state.model.team.map(m => { const o = el("option", null, (m.key === m.name ? m.name : `${m.key} · ${m.name}`)); o.value = m.key; return o; }));
    s.firstChild.value = "";
    s.value = state.model.team.some(m => m.key === cur) ? cur : "";
  }
  function renderEditHint() { $("edit-hint").textContent = state.live ? t("hint.live") : t("hint.ro"); }

  /* ---------------- render: dashboard ---------------- */
  function tile(label, value, hint, meterPct) {
    const n = el("div", "tile");
    n.append(el("div", "label", label), el("div", "value", value));
    if (meterPct != null) n.append(meter(meterPct));
    if (hint) n.append(el("div", "hint", hint));
    return n;
  }
  function renderKpis() {
    const m = state.model, all = totals(m.tasks), cur = currentSprint(), cs = totals(cur.tasks);
    const last = m.sprints[m.sprints.length - 1];
    const finalDate = asDate((last.review || "").match(/\d{4}-\d{2}-\d{2}/)?.[0] || last.end);
    const daysLeft = finalDate ? Math.round((finalDate - today()) / 864e5) : null;
    const wip = m.tasks.filter(x => x.status === "IN PROGRESS" || x.status === "REVIEW").length;
    const blocked = m.tasks.filter(x => x.status === "BLOCKED").length;
    $("kpis").replaceChildren(
      tile(t("k.progress"), pct(all.ptsDone, all.pts) + "%", t("k.pointsDone", all.ptsDone, all.pts), pct(all.ptsDone, all.pts)),
      tile(t("k.tasksDone"), `${all.nDone} / ${all.n}`, t("k.tasksLeft", all.n - all.nDone)),
      tile(t("k.current"), cur.name, `${sprintText(cur).title} · ${cs.nDone}/${cs.n} ${t("tasks")}`, pct(cs.ptsDone, cs.pts)),
      tile(t("k.wip"), String(wip), blocked ? t("k.blocked", blocked) : t("k.noBlocked")),
      tile(t("k.final"), daysLeft == null ? "—" : daysLeft >= 0 ? t("k.days", daysLeft) : t("k.passed"),
           finalDate ? finalDate.toLocaleDateString(locale(), { weekday: "short", day: "numeric", month: "short" }) : ""));
  }
  function renderSprints() {
    const cur = currentSprint();
    $("sprints").replaceChildren(...state.model.sprints.map(s => {
      const st = totals(s.tasks), p = pct(st.ptsDone, st.pts), txt = sprintText(s);
      const selected = String(s.n) === ui.sprint || (ui.sprint === "current" && s === cur);
      const c = el("div", "sprint" + (s === cur ? " current" : "") + (selected ? " selected" : ""));
      if (p === 100) c.append(el("span", "badge done", t("s.done")));
      else if (s === cur) c.append(el("span", "badge", t("s.current")));
      const review = txt.review ? txt.review.replace(/\d{4}-\d{2}-\d{2}/, d => fmt(d)) : "";
      c.append(el("div", "name", `${s.name} — ${txt.title}`),
               el("div", "dates", `${s.start ? fmt(s.start) : "…"} → ${fmt(s.end)}${review ? `  ·  ${t("s.review")} ${review}` : ""}`),
               el("div", "goal", txt.goal || ""), meter(p));
      const f = el("div", "foot");
      f.append(el("span", null, `${st.nDone}/${st.n} ${t("tasks")}`), el("span", null, `${st.ptsDone}/${st.pts} ${t("pts")} · ${p}%`));
      c.append(f);
      c.onclick = () => { ui.sprint = String(s.n); location.hash = "#board"; renderAll(); };
      return c;
    }));
  }

  /* ---------------- render: board ---------------- */
  function renderFilters() {
    const opt = (v, s) => { const o = el("option", null, s); o.value = v; return o; };
    const fs = $("f-sprint");
    fs.replaceChildren(opt("current", t("f.current")), opt("all", t("f.all")), ...state.model.sprints.map(s => opt(String(s.n), s.name)));
    fs.value = ui.sprint;
    const fo = $("f-owner");
    fo.replaceChildren(opt("all", t("f.everyone")), ...state.model.team.map(m => opt(m.key, (m.key === m.name ? m.name : `${m.key} · ${m.name}`))));
    fo.value = ui.owner;
    $("f-epics").replaceChildren(...state.model.epics.map(e => {
      const ch = el("button", "chip" + (ui.epicsOff.has(e.key) ? " off" : ""));
      const d = el("span", "dot"); d.style.background = e.color;
      ch.append(d, document.createTextNode(e.key));
      ch.title = epicOf(e.key).name;
      ch.onclick = () => { ui.epicsOff.has(e.key) ? ui.epicsOff.delete(e.key) : ui.epicsOff.add(e.key); renderFilters(); renderBoard(); };
      return ch;
    }));
    renderEditHint();
  }
  function filtered() {
    const cur = currentSprint(), q = ui.search.toLowerCase();
    return state.model.tasks.filter(x =>
      (ui.sprint === "all" || (ui.sprint === "current" ? x.sprint === cur.n : String(x.sprint) === ui.sprint)) &&
      (ui.owner === "all" || owners(x.owner).includes(ui.owner)) &&
      !ui.epicsOff.has(x.epic) &&
      (!q || `${x.id} ${x.title} ${titleOf(x)} ${x.epic}`.toLowerCase().includes(q)));
  }
  function card(task) {
    const c = el("div", "card" + (task.status === "DONE" ? " is-done" : "") + (flashIds.has(task.id) ? " flash" : ""));
    c.style.setProperty("--epic", epicOf(task.epic).color);
    const top = el("div", "top");
    top.append(el("span", "id", task.id));
    if (ui.sprint === "all") top.append(el("span", "sprint-pill", "S" + task.sprint));
    const meta = el("div", "meta");
    meta.append(epicTag(task.epic), avatars(task.owner), el("span", "pts", `${task.pts} ${t("pt", task.pts)}`));
    c.append(top, el("div", "title", titleOf(task)), meta);
    c.onclick = () => openTask(task.id);
    if (state.live) {
      c.draggable = true;
      c.addEventListener("dragstart", e => { e.dataTransfer.setData("text/plain", task.id); e.dataTransfer.effectAllowed = "move"; c.classList.add("dragging"); });
      c.addEventListener("dragend", () => c.classList.remove("dragging"));
    }
    return c;
  }
  function renderBoard() {
    const tasks = filtered();
    $("board").replaceChildren(...STATUSES.map(s => {
      const list = tasks.filter(x => x.status === s.key);
      const col = el("div", "col");
      const h = el("div", "col-head");
      h.append(statusIcon(s.key), el("span", null, statusText(s.key)), el("span", "count", `${list.length} · ${sum(list, x => x.pts)} ${t("pts")}`));
      col.append(h);
      if (!list.length) col.append(el("div", "empty", state.live ? t("dropHere") : "—"));
      list.forEach(x => col.append(card(x)));
      col.addEventListener("dragover", e => { if (!state.live) return; e.preventDefault(); col.classList.add("over"); });
      col.addEventListener("dragleave", e => { if (!col.contains(e.relatedTarget)) col.classList.remove("over"); });
      col.addEventListener("drop", e => {
        e.preventDefault(); col.classList.remove("over");
        const id = e.dataTransfer.getData("text/plain");
        const task = state.model.tasks.find(x => x.id === id);
        if (task && task.status !== s.key) changeTask(id, { status: s.key });
      });
      return col;
    }));
  }

  /* ---------------- render: overview ---------------- */
  function taskItem(task) {
    const li = el("li");
    li.append(el("span", "id", task.id), epicTag(task.epic), el("span", "t", titleOf(task)), avatars(task.owner), statusLabel(task.status));
    li.style.cursor = "pointer"; li.onclick = () => openTask(task.id);
    return li;
  }
  function renderOverview() {
    const m = state.model;
    const te = $("t-epics"), hr = el("tr");
    [t("th.epic"), "", t("th.tasks"), t("th.points")].forEach(x => hr.append(el("th", null, x)));
    te.replaceChildren(hr, ...m.epics.map(e => {
      const st = totals(m.tasks.filter(x => x.epic === e.key)); if (!st.n) return null;
      const r = el("tr"), n = el("td"), b = el("td", "bar-cell");
      n.append(epicTag(e.key), document.createTextNode(" " + epicOf(e.key).name));
      b.append(meter(pct(st.ptsDone, st.pts)));
      r.append(n, b, el("td", "num", `${st.nDone}/${st.n}`), el("td", "num", `${pct(st.ptsDone, st.pts)}%`));
      return r;
    }).filter(Boolean));

    const tm = $("t-members"), h2 = el("tr");
    [t("th.member"), t("th.focus"), t("th.done"), t("th.total")].forEach(x => h2.append(el("th", null, x)));
    tm.replaceChildren(h2, ...m.team.map(mb => {
      const mine = m.tasks.filter(x => owners(x.owner).includes(mb.key));
      const share = x => x.pts / owners(x.owner).length;
      const tot = sum(mine, share), done = sum(mine.filter(x => x.status === "DONE"), share);
      const r = el("tr"), n = el("td"), nm = el("span", "member-name");
      nm.append(avatars(mb.key), document.createTextNode(mb.name)); n.append(nm);
      r.append(n, el("td", null, memberOf(mb.key).focus), el("td", "num", `${+done.toFixed(1)} ${t("pts")}`), el("td", "num", `${+tot.toFixed(1)} ${t("pts")}`));
      return r;
    }));

    const done = m.tasks.filter(x => x.status === "DONE");
    $("l-done").replaceChildren(...(done.length ? done.map(taskItem) : [el("li", "empty", t("nothingDone"))]));

    const left = [];
    m.sprints.forEach(s => {
      const rest = s.tasks.filter(x => x.status !== "DONE"); if (!rest.length) return;
      const head = el("li"); head.style.cssText = "border-bottom:2px solid var(--border);margin-top:8px";
      head.append(el("strong", null, `${s.name} — ${sprintText(s).title}`), el("span", "t"),
                  el("span", "status-txt", `${t("left", rest.length)} · ${sum(rest, x => x.pts)} ${t("pts")}`));
      left.push(head, ...rest.map(taskItem));
    });
    $("l-left").replaceChildren(...(left.length ? left : [el("li", "empty", t("allDone"))]));
    renderActivity();
  }

  function renderActivity() {
    const box = $("l-activity"); if (!state.model) return;
    const evs = (state.history.events || []).slice(-15).reverse();
    if (!evs.length) { box.replaceChildren(el("li", "empty", state.live ? t("act.none") : t("act.noServer"))); return; }
    box.replaceChildren(...evs.map(e => {
      const li = el("li");
      li.append(el("span", "when", ago(e.ts)), el("span", "id", e.id));
      const what = el("span", "t");
      if (e.field === "status") what.append(statusLabel(e.from), document.createTextNode("  →  "), statusLabel(e.to));
      else if (e.field === "owner") what.append(document.createTextNode(t("act.owner", e.from, e.to)));
      else what.append(document.createTextNode(e.field === "added" ? t("act.added") : t("act.removed")));
      const task = state.model.tasks.find(x => x.id === e.id);
      what.title = task ? titleOf(task) : e.title;
      li.append(what);
      li.append(state.model.team.some(m => m.key === e.by) ? avatars(e.by) : el("span", "when", e.by));
      return li;
    }));
  }

  /* ---------------- render: documents ---------------- */
  function docText(name) {
    const enText = name === "spec" ? state.specText : state.taskText;
    if (ui.lang !== "fr") return { text: enText, file: name === "spec" ? "spec.md" : "task.md", fallback: false };
    const frText = name === "spec" ? state.specFrText : state.taskFrText;
    return frText ? { text: frText, file: name === "spec" ? "spec-fr.md" : "task-fr.md", fallback: false }
                  : { text: enText, file: name === "spec" ? "spec.md" : "task.md", fallback: true };
  }
  function renderDoc(name) {
    const { text, file, fallback } = docText(name);
    const art = $("doc-" + name), toc = $("toc-" + name);
    if (!text) { art.replaceChildren(el("p", "empty", t("loading"))); return; }
    const { html, headings } = window.Markdown.render(text, { links: LINKS });
    art.innerHTML = html;                                  // markdown.js escapes all source text
    if (name === "plan" && state.model) decoratePlan(art);

    const items = headings.filter(h => h.lvl === 2 || h.lvl === 3);
    toc.replaceChildren(el("div", "toc-title", name === "spec" ? t("toc.spec") : t("toc.plan")), ...items.map(h => {
      const a = el("a", "l" + h.lvl, h.text); a.href = "#" + name; a.dataset.target = h.id;
      a.onclick = e => { e.preventDefault(); document.getElementById(h.id)?.scrollIntoView({ behavior: "smooth" }); };
      return a;
    }));
    $("meta-" + name).replaceChildren(el("span", null, `${file} · ${t("words", text.split(/\s+/).length)}`),
                                      el("span", null, fallback ? t("missingFr") : state.live ? t("liveDoc") : ""));
    updateTocActive();
  }

  /* Turn the raw task tables into readable rows: status badges, epic tags, avatars, sprint progress.
     Statuses always come from task.md (state.model), whatever the language of the document. */
  function decoratePlan(art) {
    art.querySelectorAll("table").forEach(table => {
      const heads = [...table.querySelectorAll("thead th")].map(th => th.textContent.trim());
      const col = (...names) => heads.findIndex(h => names.includes(h));
      const iS = col("Status", "Statut"), iO = col("Owner", "Resp.", "Responsable"), iE = col("Epic", "Épopée"), iId = col("ID");
      if (iS < 0 || iId < 0) return;
      table.querySelectorAll("tbody tr").forEach(tr => {
        const tds = tr.children, id = tds[iId]?.textContent.trim();
        const task = state.model.tasks.find(x => x.id === id); if (!task) return;
        tds[iS].replaceChildren(statusLabel(task.status));
        if (iO >= 0) tds[iO].replaceChildren(avatars(task.owner));
        if (iE >= 0) tds[iE].replaceChildren(epicTag(task.epic));
        tr.classList.add("task-row"); tr.title = t("clickEdit"); tr.onclick = () => openTask(id);
      });
    });
    art.querySelectorAll("h2").forEach(h => {
      const m = h.textContent.match(/^Sprint\s+(\d+)/); if (!m) return;
      const s = state.model.sprints.find(x => x.n === +m[1]); if (!s) return;
      const st = totals(s.tasks), p = pct(st.ptsDone, st.pts);
      const bar = el("div", "sprint-progress");
      bar.append(meter(p), el("span", null, `${st.nDone}/${st.n} ${t("tasks")} · ${st.ptsDone}/${st.pts} ${t("pts")} · ${p}%`));
      h.after(bar);
    });
  }

  function updateTocActive() {
    if (ui.view !== "spec" && ui.view !== "plan") return;
    const links = [...$("toc-" + ui.view).querySelectorAll("a")];
    let active = links[0];
    for (const a of links) {
      const h = document.getElementById(a.dataset.target);
      if (h && h.getBoundingClientRect().top < 120) active = a;
    }
    links.forEach(a => a.classList.toggle("active", a === active));
  }

  /* ---------------- events ---------------- */
  window.addEventListener("hashchange", () => setView(location.hash.slice(1)));
  window.addEventListener("scroll", updateTocActive, { passive: true });
  $("f-sprint").onchange = e => { ui.sprint = e.target.value; renderSprints(); renderBoard(); };
  $("f-owner").onchange = e => { ui.owner = e.target.value; renderBoard(); };
  $("f-search").oninput = e => { ui.search = e.target.value; renderBoard(); };
  $("me").onchange = e => { localStorage.setItem("sp-me", e.target.value); toast(t("toast.me", e.target.value)); };
  document.querySelectorAll("#lang a").forEach(a => { a.onclick = () => setLang(a.dataset.lang); });
  $("theme").onclick = () => {
    const root = document.documentElement;
    const dark = root.dataset.theme ? root.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
    root.dataset.theme = dark ? "light" : "dark";
    localStorage.setItem("sp-theme", root.dataset.theme);
  };
  if (localStorage.getItem("sp-theme")) document.documentElement.dataset.theme = localStorage.getItem("sp-theme");
  setInterval(renderActivity, 30000);                      // refresh "x min ago" labels

  applyStaticText();
  setView(location.hash.slice(1));
  connect();
})();
