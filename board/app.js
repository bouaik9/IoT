/* ==========================================================================
   Smart Parking — board client
   Data comes from the Node.js server over Server-Sent Events (/events):
   every save of task.md / spec.md is pushed here instantly. Board edits are
   sent with POST /api/tasks/:id and come back through the same stream.
   UI text from task.md is inserted with textContent; Markdown documents go
   through markdown.js, which escapes all source text first.
   ========================================================================== */
(() => {
  const { STATUSES, parse, totals } = window.TaskParser;
  const LINKS = { "task.md": "plan", "spec.md": "spec", "board/index.html": "board" };
  const VIEWS = ["board", "overview", "spec", "plan"];

  const state = { model: null, taskText: "", specText: "", history: { events: [], snapshots: {} },
                  live: false, everConnected: false, readOnly: false, lastLoad: null };
  const ui = { view: "board", sprint: "current", owner: "all", search: "", epicsOff: new Set() };
  let flashIds = new Set();

  /* ---------------- helpers ---------------- */
  const $ = id => document.getElementById(id);
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const sum = (arr, f) => arr.reduce((a, x) => a + f(x), 0);
  const pct = (a, b) => b ? Math.round(100 * a / b) : 0;
  const today = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
  const asDate = s => s ? new Date(s + "T00:00:00") : null;
  const fmt = s => s ? asDate(s).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : "…";
  const owners = o => String(o || "").split(/[+,]/).map(s => s.trim()).filter(Boolean);
  const statusOf = k => STATUSES.find(s => s.key === k) || STATUSES[0];
  const epicOf = k => state.model.epics.find(e => e.key === k) || { key: k, name: k, color: "#999" };
  const me = () => localStorage.getItem("sp-me") || "";

  function ago(iso) {
    const s = Math.round((Date.now() - new Date(iso)) / 1000);
    if (s < 45) return "just now";
    if (s < 3600) return Math.round(s / 60) + " min ago";
    if (s < 86400) return Math.round(s / 3600) + " h ago";
    return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });
  }
  function toast(msg) {
    const t = el("div", "toast", msg); document.body.append(t);
    setTimeout(() => t.remove(), 2600);
  }
  function meter(p) { const m = el("div", "meter"); const s = el("span"); s.style.width = p + "%"; m.append(s); return m; }
  function statusIcon(key) { const s = statusOf(key); return el("span", "icon " + s.icon, s.glyph); }
  function statusLabel(key) { const w = el("span", "status-txt"); w.append(statusIcon(key), document.createTextNode(statusOf(key).label)); return w; }
  function epicTag(key) { const e = epicOf(key); const t = el("span", "tag", e.key); t.style.setProperty("--epic", e.color); t.title = e.name; return t; }
  function avatars(owner) {
    const w = el("span", "avatars");
    owners(owner).forEach(k => {
      const idx = state.model.team.findIndex(x => x.key === k), m = state.model.team[idx];
      const a = el("span", "av" + (idx === 1 ? " b" : ""), k);
      a.title = m ? `${m.name} — ${m.focus}` : k;
      w.append(a);
    });
    return w;
  }
  function currentSprint() {
    const t = today(), sp = state.model.sprints;
    const started = sp.filter(s => !s.start || asDate(s.start) <= t);
    const active = started.filter(s => !s.end || t <= asDate(s.end));
    return active[active.length - 1] || started[started.length - 1] || sp[0];
  }

  /* ---------------- connection ---------------- */
  function setLive(mode, text) {
    const l = $("live"); l.className = "live " + mode; $("live-txt").textContent = text;
  }
  function setBanner(nodes) {
    const b = $("banner");
    if (!nodes) return b.classList.add("hidden");
    b.replaceChildren(...nodes); b.classList.remove("hidden");
  }
  function startHint() {
    const code = t => el("code", null, t);
    return [el("strong", null, "Live server not running. "),
      document.createTextNode("In the IoT folder run "), code("node board/server.js"),
      document.createTextNode(" and open "), code("http://localhost:4000"),
      document.createTextNode(" — changes to task.md and spec.md then appear instantly, and cards can be dragged.")];
  }

  function connect() {
    if (location.protocol === "file:") { setLive("", "Offline"); setBanner(startHint()); return; }
    const es = new EventSource("/events");
    es.addEventListener("open", () => {
      state.live = true; state.everConnected = true; state.readOnly = false;
      setLive("on", "Live"); setBanner(null); renderEditHint();
    });
    es.addEventListener("task", e => onTask(JSON.parse(e.data).text));
    es.addEventListener("spec", e => { state.specText = JSON.parse(e.data).text; renderDoc("spec"); });
    es.addEventListener("history", e => { state.history = JSON.parse(e.data); renderActivity(); });
    es.addEventListener("error", () => {
      state.live = false; renderEditHint();
      if (!state.everConnected) { es.close(); fallbackLoad(); }
      else setLive("wait", "Reconnecting…");               // EventSource retries by itself
    });
  }

  /* Static hosting (e.g. python -m http.server): read-only, no push. */
  async function fallbackLoad() {
    try {
      const [t, s] = await Promise.all(["../task.md", "../spec.md"].map(u => fetch(u, { cache: "no-store" }).then(r => { if (!r.ok) throw 0; return r.text(); })));
      state.readOnly = true; state.specText = s; onTask(t);
      setLive("", "Read-only"); setBanner(startHint());
    } catch { setLive("", "Offline"); setBanner(startHint()); }
  }

  function onTask(text) {
    const prev = state.model ? new Map(state.model.tasks.map(t => [t.id, t.status + "|" + t.owner])) : null;
    state.taskText = text;
    state.model = parse(text);
    state.lastLoad = new Date();
    flashIds = new Set(prev ? state.model.tasks.filter(t => prev.get(t.id) !== t.status + "|" + t.owner).map(t => t.id) : []);
    renderAll();
    flashIds = new Set();
  }

  /* ---------------- editing ---------------- */
  async function changeTask(id, changes) {
    if (!state.live) { toast("Read-only — start the server: node board/server.js"); return; }
    const task = state.model.tasks.find(t => t.id === id);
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
      toast(`${id} saved to task.md`);
    } catch (e) {
      toast(`Could not save ${id}: ${e.message}`);
      onTask(state.taskText);                              // revert to the last server state
    }
  }

  function openTask(id) {
    const t = state.model.tasks.find(x => x.id === id); if (!t) return;
    const sub = $("dlg-sub"); sub.replaceChildren(el("strong", null, t.id), epicTag(t.epic),
      el("span", null, `Sprint ${t.sprint} · ${t.pts} pt${t.pts > 1 ? "s" : ""}`));
    $("dlg-title").textContent = t.title;
    const st = $("dlg-status"); st.replaceChildren(...STATUSES.map(s => { const o = el("option", null, s.label); o.value = s.key; return o; }));
    st.value = t.status;
    const keys = state.model.team.map(m => m.key);
    const opts = [...keys, keys.join("+")];
    if (!opts.includes(t.owner)) opts.push(t.owner);
    const ow = $("dlg-owner");
    ow.replaceChildren(...opts.map(k => {
      const m = state.model.team.find(x => x.key === k);
      const o = el("option", null, m ? `${k} · ${m.name}` : k === keys.join("+") ? `${k} · both` : k); o.value = k; return o;
    }));
    ow.value = t.owner;
    st.disabled = ow.disabled = $("dlg-save").disabled = !state.live;
    $("dlg-note").textContent = state.live ? "Saving rewrites this row in task.md and updates every open board."
                                           : "Read-only: start node board/server.js to edit.";
    const dlg = $("dlg");
    dlg.onclose = () => {
      if (dlg.returnValue !== "save") return;
      const changes = {};
      if (st.value !== t.status) changes.status = st.value;
      if (ow.value !== t.owner) changes.owner = ow.value;
      if (Object.keys(changes).length) changeTask(t.id, changes);
    };
    dlg.returnValue = "";
    dlg.showModal();
  }

  /* ---------------- render: shell ---------------- */
  function setView(v) {
    ui.view = VIEWS.includes(v) ? v : "board";
    document.querySelectorAll(".tabs a").forEach(a => a.classList.toggle("on", a.dataset.view === ui.view));
    VIEWS.forEach(x => $("view-" + x).classList.toggle("hidden", x !== ui.view));
    $("dash").classList.toggle("hidden", ui.view === "spec" || ui.view === "plan");
    window.scrollTo({ top: 0 });
    updateTocActive();
  }

  function renderAll() {
    if (!state.model) return;
    renderMe(); renderKpis(); renderSprints(); renderFilters(); renderBoard(); renderOverview(); renderDoc("plan"); renderDoc("spec");
    $("footer").textContent = `Source: task.md · ${state.model.tasks.length} tasks in ${state.model.sprints.length} sprints · updated ${state.lastLoad.toLocaleTimeString()}`;
  }

  function renderMe() {
    const s = $("me"), cur = me();
    s.replaceChildren(el("option", null, "Who am I?"), ...state.model.team.map(m => { const o = el("option", null, `${m.key} · ${m.name}`); o.value = m.key; return o; }));
    s.firstChild.value = "";
    s.value = state.model.team.some(m => m.key === cur) ? cur : "";
  }
  function renderEditHint() {
    $("edit-hint").textContent = state.live ? "Drag a card to change its status · click it to edit" : "Read-only";
  }

  /* ---------------- render: dashboard ---------------- */
  function tile(label, value, hint, meterPct) {
    const t = el("div", "tile");
    t.append(el("div", "label", label), el("div", "value", value));
    if (meterPct != null) t.append(meter(meterPct));
    if (hint) t.append(el("div", "hint", hint));
    return t;
  }
  function renderKpis() {
    const m = state.model, all = totals(m.tasks), cur = currentSprint(), cs = totals(cur.tasks);
    const last = m.sprints[m.sprints.length - 1];
    const finalDate = asDate((last.review || "").match(/\d{4}-\d{2}-\d{2}/)?.[0] || last.end);
    const daysLeft = finalDate ? Math.round((finalDate - today()) / 864e5) : null;
    const wip = m.tasks.filter(t => t.status === "IN PROGRESS" || t.status === "REVIEW").length;
    const blocked = m.tasks.filter(t => t.status === "BLOCKED").length;
    $("kpis").replaceChildren(
      tile("Overall progress", pct(all.ptsDone, all.pts) + "%", `${all.ptsDone} of ${all.pts} points done`, pct(all.ptsDone, all.pts)),
      tile("Tasks done", `${all.nDone} / ${all.n}`, `${all.n - all.nDone} tasks left`),
      tile("Current sprint", cur.name, `${cur.title} · ${cs.nDone}/${cs.n} tasks`, pct(cs.ptsDone, cs.pts)),
      tile("In progress", String(wip), blocked ? `${blocked} blocked` : "nothing blocked"),
      tile("Final demo", daysLeft == null ? "—" : daysLeft >= 0 ? daysLeft + " days" : "passed",
           finalDate ? finalDate.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" }) : ""));
  }
  function renderSprints() {
    const cur = currentSprint();
    $("sprints").replaceChildren(...state.model.sprints.map(s => {
      const st = totals(s.tasks), p = pct(st.ptsDone, st.pts);
      const selected = String(s.n) === ui.sprint || (ui.sprint === "current" && s === cur);
      const c = el("div", "sprint" + (s === cur ? " current" : "") + (selected ? " selected" : ""));
      if (p === 100) c.append(el("span", "badge done", "✓ Done"));
      else if (s === cur) c.append(el("span", "badge", "Current"));
      const review = s.review ? s.review.replace(/\d{4}-\d{2}-\d{2}/, d => fmt(d)) : "";
      c.append(el("div", "name", `${s.name} — ${s.title}`),
               el("div", "dates", `${s.start ? fmt(s.start) : "…"} → ${fmt(s.end)}${review ? "  ·  Review " + review : ""}`),
               el("div", "goal", s.goal || ""), meter(p));
      const f = el("div", "foot");
      f.append(el("span", null, `${st.nDone}/${st.n} tasks`), el("span", null, `${st.ptsDone}/${st.pts} pts · ${p}%`));
      c.append(f);
      c.onclick = () => { ui.sprint = String(s.n); location.hash = "#board"; renderAll(); };
      return c;
    }));
  }

  /* ---------------- render: board ---------------- */
  function renderFilters() {
    const opt = (v, t) => { const o = el("option", null, t); o.value = v; return o; };
    const fs = $("f-sprint");
    fs.replaceChildren(opt("current", "Current sprint"), opt("all", "All sprints"), ...state.model.sprints.map(s => opt(String(s.n), s.name)));
    fs.value = ui.sprint;
    const fo = $("f-owner");
    fo.replaceChildren(opt("all", "Everyone"), ...state.model.team.map(m => opt(m.key, `${m.key} · ${m.name}`)));
    fo.value = ui.owner;
    $("f-epics").replaceChildren(...state.model.epics.map(e => {
      const ch = el("button", "chip" + (ui.epicsOff.has(e.key) ? " off" : ""));
      const d = el("span", "dot"); d.style.background = e.color;
      ch.append(d, document.createTextNode(e.key));
      ch.title = e.name + " (click to toggle)";
      ch.onclick = () => { ui.epicsOff.has(e.key) ? ui.epicsOff.delete(e.key) : ui.epicsOff.add(e.key); renderFilters(); renderBoard(); };
      return ch;
    }));
    renderEditHint();
  }
  function filtered() {
    const cur = currentSprint(), q = ui.search.toLowerCase();
    return state.model.tasks.filter(t =>
      (ui.sprint === "all" || (ui.sprint === "current" ? t.sprint === cur.n : String(t.sprint) === ui.sprint)) &&
      (ui.owner === "all" || owners(t.owner).includes(ui.owner)) &&
      !ui.epicsOff.has(t.epic) &&
      (!q || `${t.id} ${t.title} ${t.epic}`.toLowerCase().includes(q)));
  }
  function card(t) {
    const c = el("div", "card" + (t.status === "DONE" ? " is-done" : "") + (flashIds.has(t.id) ? " flash" : ""));
    c.style.setProperty("--epic", epicOf(t.epic).color);
    const top = el("div", "top");
    top.append(el("span", "id", t.id));
    if (ui.sprint === "all") top.append(el("span", "sprint-pill", "S" + t.sprint));
    const meta = el("div", "meta");
    meta.append(epicTag(t.epic), avatars(t.owner), el("span", "pts", `${t.pts} pt${t.pts > 1 ? "s" : ""}`));
    c.append(top, el("div", "title", t.title), meta);
    c.onclick = () => openTask(t.id);
    if (state.live) {
      c.draggable = true;
      c.addEventListener("dragstart", e => { e.dataTransfer.setData("text/plain", t.id); e.dataTransfer.effectAllowed = "move"; c.classList.add("dragging"); });
      c.addEventListener("dragend", () => c.classList.remove("dragging"));
    }
    return c;
  }
  function renderBoard() {
    const tasks = filtered();
    $("board").replaceChildren(...STATUSES.map(s => {
      const list = tasks.filter(t => t.status === s.key);
      const col = el("div", "col");
      const h = el("div", "col-head");
      h.append(statusIcon(s.key), el("span", null, s.label), el("span", "count", `${list.length} · ${sum(list, t => t.pts)} pts`));
      col.append(h);
      if (!list.length) col.append(el("div", "empty", state.live ? "Drop here" : "—"));
      list.forEach(t => col.append(card(t)));
      col.addEventListener("dragover", e => { if (!state.live) return; e.preventDefault(); col.classList.add("over"); });
      col.addEventListener("dragleave", e => { if (!col.contains(e.relatedTarget)) col.classList.remove("over"); });
      col.addEventListener("drop", e => {
        e.preventDefault(); col.classList.remove("over");
        const id = e.dataTransfer.getData("text/plain");
        const t = state.model.tasks.find(x => x.id === id);
        if (t && t.status !== s.key) changeTask(id, { status: s.key });
      });
      return col;
    }));
  }

  /* ---------------- render: overview ---------------- */
  function taskItem(t) {
    const li = el("li");
    li.append(el("span", "id", t.id), epicTag(t.epic), el("span", "t", t.title), avatars(t.owner), statusLabel(t.status));
    li.style.cursor = "pointer"; li.onclick = () => openTask(t.id);
    return li;
  }
  function renderOverview() {
    const m = state.model;
    const te = $("t-epics"), hr = el("tr");
    ["Epic", "", "Tasks", "Points"].forEach(x => hr.append(el("th", null, x)));
    te.replaceChildren(hr, ...m.epics.map(e => {
      const st = totals(m.tasks.filter(t => t.epic === e.key)); if (!st.n) return null;
      const r = el("tr"), n = el("td"), b = el("td", "bar-cell");
      n.append(epicTag(e.key), document.createTextNode(" " + e.name));
      b.append(meter(pct(st.ptsDone, st.pts)));
      r.append(n, b, el("td", "num", `${st.nDone}/${st.n}`), el("td", "num", `${pct(st.ptsDone, st.pts)}%`));
      return r;
    }).filter(Boolean));

    const tm = $("t-members"), h2 = el("tr");
    ["Member", "Focus", "Done", "Total"].forEach(x => h2.append(el("th", null, x)));
    tm.replaceChildren(h2, ...m.team.map(mb => {
      const mine = m.tasks.filter(t => owners(t.owner).includes(mb.key));
      const share = t => t.pts / owners(t.owner).length;
      const tot = sum(mine, share), done = sum(mine.filter(t => t.status === "DONE"), share);
      const r = el("tr"), n = el("td"), nm = el("span", "member-name");
      nm.append(avatars(mb.key), document.createTextNode(mb.name)); n.append(nm);
      r.append(n, el("td", null, mb.focus), el("td", "num", `${+done.toFixed(1)} pts`), el("td", "num", `${+tot.toFixed(1)} pts`));
      return r;
    }));

    const done = m.tasks.filter(t => t.status === "DONE");
    $("l-done").replaceChildren(...(done.length ? done.map(taskItem) : [el("li", "empty", "Nothing done yet")]));

    const left = [];
    m.sprints.forEach(s => {
      const rest = s.tasks.filter(t => t.status !== "DONE"); if (!rest.length) return;
      const head = el("li"); head.style.cssText = "border-bottom:2px solid var(--border);margin-top:8px";
      head.append(el("strong", null, `${s.name} — ${s.title}`), el("span", "t"), el("span", "status-txt", `${rest.length} left · ${sum(rest, t => t.pts)} pts`));
      left.push(head, ...rest.map(taskItem));
    });
    $("l-left").replaceChildren(...(left.length ? left : [el("li", "empty", "Everything is done 🎉")]));
    renderActivity();
  }

  function renderActivity() {
    const box = $("l-activity"); if (!state.model) return;
    const evs = (state.history.events || []).slice(-15).reverse();
    if (!evs.length) { box.replaceChildren(el("li", "empty", state.live ? "No changes yet — drag a card or edit task.md" : "Start the server to record activity")); return; }
    box.replaceChildren(...evs.map(e => {
      const li = el("li");
      li.append(el("span", "when", ago(e.ts)), el("span", "id", e.id));
      const what = el("span", "t");
      if (e.field === "status") what.append(statusLabel(e.from), document.createTextNode("  →  "), statusLabel(e.to));
      else if (e.field === "owner") what.append(document.createTextNode(`Owner ${e.from} → ${e.to}`));
      else what.append(document.createTextNode(e.field === "added" ? "Task added" : "Task removed"));
      what.title = e.title;
      li.append(what);
      li.append(state.model.team.some(m => m.key === e.by) ? avatars(e.by) : el("span", "when", e.by));
      return li;
    }));
  }

  /* ---------------- render: documents ---------------- */
  function renderDoc(name) {
    const text = name === "spec" ? state.specText : state.taskText;
    const art = $("doc-" + name), toc = $("toc-" + name);
    if (!text) { art.replaceChildren(el("p", "empty", "Loading…")); return; }
    const { html, headings } = window.Markdown.render(text, { links: LINKS });
    art.innerHTML = html;                                  // markdown.js escapes all source text
    if (name === "plan" && state.model) decoratePlan(art);

    const items = headings.filter(h => h.lvl === 2 || h.lvl === 3);
    toc.replaceChildren(el("div", "toc-title", name === "spec" ? "Specification" : "Plan & tasks"), ...items.map(h => {
      const a = el("a", "l" + h.lvl, h.text); a.href = "#" + name; a.dataset.target = h.id;
      a.onclick = e => { e.preventDefault(); document.getElementById(h.id)?.scrollIntoView({ behavior: "smooth" }); };
      return a;
    }));
    const meta = $("meta-" + name);
    meta.replaceChildren(el("span", null, `${name === "spec" ? "spec.md" : "task.md"} · ${text.split(/\s+/).length} words`),
                         el("span", null, state.live ? "● updates live when the file is saved" : ""));
    updateTocActive();
  }

  /* Turn the raw task tables into readable rows: status badges, epic tags, avatars, sprint progress. */
  function decoratePlan(art) {
    art.querySelectorAll("table").forEach(table => {
      const heads = [...table.querySelectorAll("thead th")].map(th => th.textContent.trim());
      const col = name => heads.indexOf(name);
      const iS = col("Status"), iO = col("Owner"), iE = col("Epic"), iId = col("ID");
      if (iS < 0 || iId < 0) return;
      table.querySelectorAll("tbody tr").forEach(tr => {
        const tds = tr.children, id = tds[iId]?.textContent.trim();
        const t = state.model.tasks.find(x => x.id === id); if (!t) return;
        tds[iS].replaceChildren(statusLabel(t.status));
        if (iO >= 0) tds[iO].replaceChildren(avatars(t.owner));
        if (iE >= 0) tds[iE].replaceChildren(epicTag(t.epic));
        tr.classList.add("task-row"); tr.title = "Click to edit"; tr.onclick = () => openTask(id);
      });
    });
    art.querySelectorAll("h2").forEach(h => {
      const m = h.textContent.match(/^Sprint\s+(\d+)/); if (!m) return;
      const s = state.model.sprints.find(x => x.n === +m[1]); if (!s) return;
      const st = totals(s.tasks), p = pct(st.ptsDone, st.pts);
      const bar = el("div", "sprint-progress");
      bar.append(meter(p), el("span", null, `${st.nDone}/${st.n} tasks · ${st.ptsDone}/${st.pts} pts · ${p}%`));
      h.after(bar);
    });
  }

  function updateTocActive() {
    if (ui.view !== "spec" && ui.view !== "plan") return;
    const toc = $("toc-" + ui.view), links = [...toc.querySelectorAll("a")];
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
  $("me").onchange = e => { localStorage.setItem("sp-me", e.target.value); toast(e.target.value ? `Edits will be logged as ${e.target.value}` : "Edits will be logged as 'board'"); };
  $("theme").onclick = () => {
    const root = document.documentElement;
    const dark = root.dataset.theme ? root.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
    root.dataset.theme = dark ? "light" : "dark";
    localStorage.setItem("sp-theme", root.dataset.theme);
  };
  if (localStorage.getItem("sp-theme")) document.documentElement.dataset.theme = localStorage.getItem("sp-theme");
  setInterval(renderActivity, 30000);                      // refresh "x min ago" labels

  setView(location.hash.slice(1));
  connect();
})();
