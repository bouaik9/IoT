/* ==========================================================================
   task.md parser — shared by the browser (board) and Node.js (server.js).
   task.md stays the single source of truth; this only reads / patches it.
   ========================================================================== */
(function (root) {
  const STATUSES = [
    { key: "TODO",        label: "To Do",       icon: "i-todo",    glyph: "" },
    { key: "IN PROGRESS", label: "In Progress", icon: "i-prog",    glyph: "▶" },
    { key: "REVIEW",      label: "Review",      icon: "i-review",  glyph: "?" },
    { key: "DONE",        label: "Done",        icon: "i-done",    glyph: "✓" },
    { key: "BLOCKED",     label: "Blocked",     icon: "i-blocked", glyph: "!" },
  ];
  const TASK_ID = /^[A-Z]+-\d+$/;
  // Column order of a task row: | ID | Task | Epic | Owner | Pts | Status |
  const COL = { id: 0, title: 1, epic: 2, owner: 3, pts: 4, status: 5 };

  function cells(line) {
    return line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map(c => c.trim());
  }

  function parse(md) {
    const team = [], epics = [], sprints = [];
    let section = null, sprint = null;
    for (const raw of md.split(/\r?\n/)) {
      const line = raw.trim();
      const h2 = line.match(/^##\s+(.*)$/);
      if (h2) {
        const title = h2[1];
        const sm = title.match(/^Sprint\s+(\d+)\s*[—–-]\s*(.*)$/i);
        if (sm) { sprint = { n: +sm[1], name: "Sprint " + sm[1], title: sm[2], tasks: [] }; sprints.push(sprint); section = "sprint"; }
        else if (/^(team|[ée]quipe)/i.test(title)) { section = "team"; sprint = null; }
        else if (/^(epics|[ée]pop[ée]es)/i.test(title)) { section = "epics"; sprint = null; }
        else { section = null; sprint = null; }
        continue;
      }
      if (section === "sprint") {
        // English "**Goal:**" or French "**Objectif :**"
        const kv = line.match(/^\*\*(Dates|Goal|Review|Objectif|Revue)\s*:\*\*\s*(.*)$/i);
        if (kv) {
          const k = { objectif: "goal", revue: "review" }[kv[1].toLowerCase()] || kv[1].toLowerCase(), v = kv[2];
          if (k === "dates") {
            const d = v.match(/\d{4}-\d{2}-\d{2}/g) || [];
            if (d.length === 2) { sprint.start = d[0]; sprint.end = d[1]; } else if (d.length === 1) { sprint.end = d[0]; }
          } else sprint[k] = v;
          continue;
        }
      }
      if (!line.startsWith("|") || /^\|\s*:?-/.test(line)) continue;
      const c = cells(line);
      const isHeader = ["Key", "Clé", "Member", "Membre"].includes(c[0]);
      // Team table: "| Member | Focus |" (key = name) or the older "| Key | Name | Focus |".
      if (section === "team" && c[0] && !isHeader)
        team.push(c.length >= 3 ? { key: c[0], name: c[1], focus: c[2] } : { key: c[0], name: c[0], focus: c[1] || "" });
      if (section === "epics" && c[0] && !isHeader) epics.push({ key: c[0], name: c[1] });
      if (section === "sprint" && TASK_ID.test(c[COL.id])) {
        const status = (c[COL.status] || "TODO").toUpperCase();
        sprint.tasks.push({
          id: c[COL.id], title: c[COL.title], epic: c[COL.epic], owner: c[COL.owner],
          pts: parseFloat(c[COL.pts]) || 0,
          status: STATUSES.some(s => s.key === status) ? status : "TODO",
          sprint: sprint.n,
        });
      }
    }
    const tasks = sprints.flatMap(s => s.tasks);
    epics.forEach((e, i) => e.color = `var(--c${(i % 8) + 1})`);
    return { team, epics, sprints, tasks };
  }

  /* Rewrite one task row. Returns the new markdown, or null if the id is unknown. */
  function updateTask(md, id, changes) {
    const eol = md.includes("\r\n") ? "\r\n" : "\n";
    const lines = md.split(/\r?\n/);
    let found = false;
    for (let i = 0; i < lines.length; i++) {
      const t = lines[i].trim();
      if (!t.startsWith("|")) continue;
      const c = cells(t);
      if (c[COL.id] !== id) continue;
      if (changes.status) c[COL.status] = changes.status;
      if (changes.owner) c[COL.owner] = changes.owner;
      lines[i] = "| " + c.join(" | ") + " |";
      found = true;
      break;
    }
    return found ? lines.join(eol) : null;
  }

  function totals(tasks) {
    const done = tasks.filter(t => t.status === "DONE");
    return { n: tasks.length, nDone: done.length,
             pts: tasks.reduce((a, t) => a + t.pts, 0), ptsDone: done.reduce((a, t) => a + t.pts, 0) };
  }

  const api = { STATUSES, parse, updateTask, totals, cells };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.TaskParser = api;
})(this);
