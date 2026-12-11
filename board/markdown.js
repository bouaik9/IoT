/* ==========================================================================
   Minimal Markdown → HTML renderer for spec.md / task.md (no dependency).
   Supports: headings, paragraphs, blockquotes, hr, tables, fenced code,
   nested lists, inline code / bold / italic / links.
   Safety: every piece of source text is HTML-escaped before markup is added,
   and only http(s) links or known internal pages become <a> elements.
   ========================================================================== */
(function (root) {
  const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const indentOf = l => l.match(/^\s*/)[0].length;
  const ITEM = /^\s*([-*]|\d+\.)\s+(.*)$/;

  function slug(s) {
    return s.toLowerCase().replace(/[`*]/g, "").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "") || "section";
  }
  function plain(s) { return s.replace(/`([^`]+)`/g, "$1").replace(/\*\*([^*]+)\*\*/g, "$1").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1"); }

  function inline(text, opts) {
    const codes = [];
    let s = text.replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return "\u0000" + (codes.length - 1) + "\u0000"; });
    s = esc(s);
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, url) => {
      const raw = url.replace(/&amp;/g, "&");
      const page = opts.links && opts.links[raw.split("#")[0]];
      if (page) return `<a href="#${page}" data-nav="${page}">${label}</a>`;
      if (/^https?:\/\//i.test(raw)) return `<a href="${url}" target="_blank" rel="noopener">${label}</a>`;
      return label;
    });
    s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?!\w)/g, "$1<em>$2</em>");
    s = s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${esc(codes[+i])}</code>`);
    return s;
  }

  const isTableSep = l => /^\|?\s*:?-{2,}/.test(l.trim());
  function isBlockStart(line, next) {
    const t = line.trim();
    return t.startsWith("```") || /^#{1,6}\s/.test(t) || t.startsWith(">") || /^(-{3,}|\*{3,})$/.test(t) ||
           ITEM.test(line) || (t.startsWith("|") && next != null && isTableSep(next));
  }
  function cells(line) { return line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map(c => c.trim()); }

  function parseList(lines, i, opts) {
    const base = indentOf(lines[i]);
    const ordered = /^\s*\d+\./.test(lines[i]);
    const start = ordered ? parseInt(lines[i].trim(), 10) : 1;
    const items = [];
    while (i < lines.length) {
      const line = lines[i];
      if (!line.trim()) {
        if (i + 1 < lines.length && ITEM.test(lines[i + 1]) && indentOf(lines[i + 1]) >= base && items.length) { i++; continue; }
        break;
      }
      const ind = indentOf(line), m = line.match(ITEM);
      if (m && ind === base && /\d/.test(m[1]) === ordered) { items.push({ text: m[2], sub: [] }); i++; continue; }
      if (m && ind > base && items.length) { const r = parseList(lines, i, opts); items[items.length - 1].sub.push(r.html); i = r.next; continue; }
      if (!m && ind > base && items.length && !line.trim().startsWith("```")) { items[items.length - 1].text += " " + line.trim(); i++; continue; }
      break;
    }
    const tag = ordered ? "ol" : "ul";
    const html = `<${tag}${ordered && start !== 1 ? ` start="${start}"` : ""}>` +
      items.map(it => `<li>${inline(it.text, opts)}${it.sub.join("")}</li>`).join("") + `</${tag}>`;
    return { html, next: i };
  }

  function render(md, opts = {}) {
    const lines = md.replace(/\r/g, "").split("\n");
    const out = [], headings = [], used = new Set();
    let i = 0;
    while (i < lines.length) {
      const line = lines[i], t = line.trim();
      if (!t) { i++; continue; }

      if (t.startsWith("```")) {                                   // fenced code
        const lang = t.slice(3).trim(), ind = indentOf(line), buf = [];
        i++;
        while (i < lines.length && !lines[i].trim().startsWith("```")) { buf.push(lines[i].slice(Math.min(ind, indentOf(lines[i])))); i++; }
        i++;
        out.push(`<pre data-lang="${esc(lang)}"><code>${esc(buf.join("\n"))}</code></pre>`);
        continue;
      }
      const h = t.match(/^(#{1,6})\s+(.*)$/);                       // heading
      if (h) {
        const lvl = h[1].length; let id = slug(plain(h[2])), k = 2;
        while (used.has(id)) id = slug(plain(h[2])) + "-" + k++;
        used.add(id);
        headings.push({ lvl, id, text: plain(h[2]) });
        out.push(`<h${lvl} id="${id}">${inline(h[2], opts)}</h${lvl}>`);
        i++; continue;
      }
      if (/^(-{3,}|\*{3,})$/.test(t)) { out.push("<hr>"); i++; continue; }
      if (t.startsWith(">")) {                                      // blockquote
        const buf = [];
        while (i < lines.length && lines[i].trim().startsWith(">")) { buf.push(lines[i].trim().replace(/^>\s?/, "")); i++; }
        out.push(`<blockquote>${render(buf.join("\n"), opts).html}</blockquote>`);
        continue;
      }
      if (t.startsWith("|") && i + 1 < lines.length && isTableSep(lines[i + 1])) {   // table
        const head = cells(t); i += 2;
        const rows = [];
        while (i < lines.length && lines[i].trim().startsWith("|")) { rows.push(cells(lines[i])); i++; }
        out.push(`<div class="table-wrap"><table><thead><tr>${head.map(c => `<th>${inline(c, opts)}</th>`).join("")}</tr></thead><tbody>` +
          rows.map(r => `<tr>${r.map(c => `<td>${inline(c, opts)}</td>`).join("")}</tr>`).join("") + `</tbody></table></div>`);
        continue;
      }
      if (ITEM.test(line)) { const r = parseList(lines, i, opts); out.push(r.html); i = r.next; continue; }

      const buf = [];                                               // paragraph
      while (i < lines.length && lines[i].trim() && !(buf.length && isBlockStart(lines[i], lines[i + 1]))) { buf.push(lines[i].trim()); i++; }
      out.push(`<p>${buf.map(l => inline(l, opts)).join("<br>")}</p>`);
    }
    return { html: out.join("\n"), headings };
  }

  root.Markdown = { render };
})(this);
