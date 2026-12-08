"use strict";
/*
 * Bovenaan elk tabblad: het antwoord op de vraag "wat is vandaag de beste deal?".
 * Drie kaarten: beste deal (met uitleg van de score), prijsverandering bij je favorieten,
 * en nieuwe advertenties die lijken op je favorieten. Plus het weegscherm voor de score.
 */
const Answer = (() => {
  const short = (t, n = 52) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);
  const scoreClass = (v) => (v >= 7 ? "good" : v >= 4 ? "mid" : "low");
  const eur = (n) => fmtEur.format(Math.abs(n));
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

  function scoreBadge(i, big) {
    if (i.dscore == null) return el("span", { class: "muted" }, dash);
    return el("button", { type: "button", class: `dscore ${scoreClass(i.dscore)}${big ? " big" : ""}`, "data-tip": "dscore", "data-id": i.id,
      "aria-label": `Score ${f1(i.dscore)} van 10, uitleg` }, f1(i.dscore));
  }

  function starBtn(i) {
    const fav = UserState.isFav(i.id);
    return el("button", { type: "button", class: "btn small" + (fav ? " on" : ""), "data-star": i.id, "aria-pressed": String(fav) }, btnLabel("star", fav ? "Interessant" : "Markeer als interessant"));
  }

  /* ---- kaart 1: beste deal ---- */
  function heroCard(ctx, cands) {
    const { cat } = ctx;
    const card = el("article", { class: "acard hero" });
    const head = (extra) => el("div", { class: "ahead" }, el("span", { class: "alabel" }, "Beste deal vandaag"), extra ? el("span", { class: "muted small" }, extra) : null);
    if (!cands.length) {
      card.append(head(), el("p", { class: "aempty" }, Score.hardCount(ctx.view.hard)
        ? "Geen advertentie voldoet aan je eisen. Haal een filter weg om meer te zien."
        : "Er zijn nu geen actieve advertenties met een score."),
        Score.hardCount(ctx.view.hard) ? el("button", { type: "button", class: "btn small", onclick: () => ctx.openFilters() }, btnLabel("filter", "Filters aanpassen")) : null);
      return card;
    }
    const i = cands[0];
    const shown = i.dparts.filter((p) => p.w > 0).sort((a, b) => b.w - a.w);
    const main = shown.slice(0, 4), rest = shown.slice(4);
    const diff = i.metric != null && ctx.median ? Math.round((1 - i.metric / ctx.median) * 100) : null;

    card.append(head(plural(cands.length, "advertentie", "advertenties") + " vergeleken"),
      el("h3", { class: "hero-title" }, el("a", { href: i.url, target: "_blank", rel: "noopener" }, i.title)),
      el("div", { class: "hero-main" },
        el("div", { class: "hero-price" },
          el("span", { class: "big-price" }, fmtPrice(i)),
          i.metric != null && cat.metric !== "price" ? el("span", { class: "muted" }, fmtMetric(cat, i.metric)) : null,
          diff != null && Math.abs(diff) >= 3 ? el("span", { class: "badge " + (diff > 0 ? "deal" : "gone") }, `${Math.abs(diff)}% ${diff > 0 ? "onder" : "boven"} de mediaan`) : null,
          i.isNew ? el("span", { class: "badge new" }, "nieuw") : null,
          i.price_drop ? el("span", { class: "badge drop" }, "prijs lager") : null),
        el("div", { class: "hero-score" }, scoreBadge(i, true), el("span", { class: "muted small" }, "van 10"))),
      el("div", { class: "bars", role: "list" }, main.map((p) => el("div", { class: "bar-row", role: "listitem" },
        el("span", { class: "bar-label" }, p.label, el("small", { class: "muted" }, p.guess ? `${p.text} (telt als 5)` : p.text)),
        el("span", { class: "bar-track", role: "img", "aria-label": `${f1(p.pts)} van 10` }, el("i", { style: `width:${Math.max(2, p.pts * 10)}%` })),
        el("span", { class: "bar-val" }, f1(p.pts), el("small", { class: "muted" }, ` ×${p.w}`))))),
      rest.length ? el("p", { class: "muted small also" }, "Daarnaast: " + rest.map((p) => `${p.label} ${f1(p.pts)} ×${p.w}`).join(" · ")) : null);

    /* Is de goedkoopste advertentie niet de winnaar? Zeg dan waarom. */
    const cheap = cands.filter((c) => c.metric != null).sort((a, b) => a.metric - b.metric)[0];
    if (cheap && cheap.id !== i.id && cat.metric !== "price") {
      const place = cands.indexOf(cheap) + 1;
      const worst = cheap.dparts.filter((p) => p.w > 0 && p.id !== "metric").sort((a, b) => a.pts - b.pts)[0];
      card.append(el("p", { class: "note" }, `De goedkoopste (${short(cheap.title, 34)}, ${fmtMetric(cat, cheap.metric)}) staat op plek ${place}`,
        worst ? `, omdat ${worst.label.toLowerCase()} maar ${f1(worst.pts)} scoort (${worst.text}).` : "."));
    }
    card.append(el("div", { class: "hero-btns" },
      el("a", { class: "btn primary small", href: i.url, target: "_blank", rel: "noopener" }, btnLabel("open", "Open op Marktplaats")), starBtn(i)));

    const runners = cands.slice(1, 3);
    if (runners.length) {
      card.append(el("div", { class: "runners" }, el("span", { class: "alabel small" }, "Daarna"),
        runners.map((r) => el("div", { class: "runner" },
          el("a", { href: r.url, target: "_blank", rel: "noopener", title: r.title }, short(r.title, 44)),
          el("span", { class: "runner-r" }, el("span", { class: "muted" }, fmtPrice(r)), scoreBadge(r))))));
    }
    return card;
  }

  /* ---- kaart 2: favorieten en hun prijs ---- */
  function favCard(ctx, favs) {
    const card = el("article", { class: "acard" });
    const rows = favs.map((f) => ({ f, ch: Score.priceChange(f) }))
      .sort((a, b) => (b.ch ? 1 : 0) - (a.ch ? 1 : 0) || (b.ch ? b.ch.when.localeCompare(a.ch ? a.ch.when : "") : 0) || a.f.title.localeCompare(b.f.title));
    const n = rows.filter((r) => r.ch).length;
    card.append(el("div", { class: "ahead" }, el("span", { class: "alabel" }, "Je favorieten"),
      favs.length ? el("span", { class: "muted small" }, n ? plural(n, "prijsverandering", "prijsveranderingen") : "geen prijsveranderingen") : null));
    if (!favs.length) {
      card.append(el("p", { class: "aempty" }, "Je hebt hier nog geen favorieten. Tik op de ster bij een advertentie, dan zie je hier meteen als de prijs omlaag of omhoog gaat."));
      return card;
    }
    card.append(el("ul", { class: "alist" }, rows.slice(0, 5).map(({ f, ch }) => el("li", {},
      el("a", { class: "al-title", href: f.url, target: "_blank", rel: "noopener", title: f.title }, short(f.title, 46)),
      el("span", { class: "al-right" },
        f.active ? el("span", { class: "al-price" }, fmtPrice(f)) : el("span", { class: "badge gone" }, "verdwenen"),
        ch ? el("span", { class: "chg " + (ch.delta < 0 ? "down" : "up"), title: `Was ${eur(ch.from)}, nu ${eur(ch.to)} (sinds ${fmtDay.format(new Date(ch.when))})`,
          "aria-label": `${ch.delta < 0 ? "Prijs lager" : "Prijs hoger"} met ${eur(ch.delta)}` }, `${ch.delta < 0 ? "▼ −" : "▲ +"}${eur(ch.delta)}`)
          : el("span", { class: "muted small" }, "gelijk"),
        f.active && f.reserved ? el("span", { class: "badge gone" }, "gereserveerd") : null)))));
    if (rows.length > 5) card.append(el("button", { type: "button", class: "btn small", onclick: () => ctx.showFavs() }, `Alle ${rows.length} favorieten in de lijst`));
    return card;
  }

  /* ---- kaart 3: nieuw dat past bij je favorieten ---- */
  function similarCard(ctx, favs, pool) {
    const { cat } = ctx;
    const card = el("article", { class: "acard" });
    card.append(el("div", { class: "ahead" }, el("span", { class: "alabel" }, "Nieuw dat bij je favorieten past")));
    if (!favs.length) {
      card.append(el("p", { class: "aempty" }, "Markeer eerst een paar advertenties als interessant. Dan zoek ik nieuwe advertenties die erop lijken."));
      return card;
    }
    const found = pool.filter((i) => (i.isNew || ctx.isUnseen(i)) && !UserState.isFav(i.id))
      .map((i) => ({ i, s: Score.similar(i, favs, cat) })).filter((x) => x.s)
      .sort((a, b) => b.s.same.length - a.s.same.length || (b.i.dscore ?? 0) - (a.i.dscore ?? 0)).slice(0, 3);
    if (!found.length) {
      card.append(el("p", { class: "aempty" }, "Geen nieuwe advertenties die lijken op je favorieten. Kijk later nog eens."));
      return card;
    }
    card.append(el("ul", { class: "alist" }, found.map(({ i, s }) => el("li", { class: "similar" },
      el("div", { class: "sim-top" },
        el("a", { class: "al-title", href: i.url, target: "_blank", rel: "noopener", title: i.title }, short(i.title, 40)),
        el("span", { class: "al-right" }, el("span", { class: "al-price" }, fmtPrice(i)), scoreBadge(i))),
      el("p", { class: "sim-why" }, el("b", {}, `Lijkt op ${short(s.fav.title, 30)}: `), s.same.join(", ")),
      s.diff.length ? el("p", { class: "sim-but" }, el("b", {}, "Maar: "), s.diff.join("; ")) : null))));
    return card;
  }

  function render(host, ctx) {
    const { cat, items, view } = ctx;
    host._ctx = ctx;
    if (!host._wired) {
      host._wired = true;
      Explain.attach(host, (id) => { const c = host._ctx; const item = c.items.find((x) => x.id === id); return item ? { item, cat: c.cat, ctx: { median: c.median } } : null; });
      host.addEventListener("click", (e) => {
        const b = e.target.closest("[data-star]");
        if (b) markInteresting(b.dataset.star);
      });
    }
    const usable = items.filter((i) => i.active && !i.reserved && i.dscore != null && Score.passesHard(i, view.hard));
    const cands = usable.filter((i) => !UserState.isSeen(i.id)).sort((a, b) => b.dscore - a.dscore);
    const favs = items.filter((i) => UserState.isFav(i.id));
    const pool = items.filter((i) => i.active && !i.reserved && !UserState.isSeen(i.id) && Score.passesHard(i, view.hard));
    host.replaceChildren(
      heroCard({ ...ctx, cat }, cands),
      el("div", { class: "acol" }, favCard(ctx, favs), similarCard(ctx, favs, pool)));
  }

  /* ---- weegscherm ---- */
  const HINTS = (cat) => ({
    metric: cat.metric === "price_per_tb" ? "Goedkoper per TB scoort hoger" : cat.metric === "price_per_score" ? "Goedkoper per scorepunt scoort hoger" : "Goedkoper scoort hoger",
    interface: "PCIe 4.0 en 5.0 = 10, PCIe 3.0 = 7, M.2 SATA = 2",
    capacity: cat.kind === "nvme" ? "Meer opslag scoort hoger: 2 TB = 10, 1 TB = 7,5, 500 GB = 5" : "Grotere schijf scoort hoger: 20 TB = 10, 4 TB = 3",
    format: "2280 = 10, 2242 = 6, 2230 / 2260 / 22110 = 5",
    dram: "Met DRAM = 10, zonder = 3",
    new: "Nieuw in de laatste 48 uur = 10",
    price: "Goedkoper scoort hoger, los van de capaciteit",
    score: "De Proxmox- en Jellyfin-score van het model",
    ram: "32 GB of meer = 10",
  });

  function openWeights({ cat, items, view, saved, save }) {
    const crit = Score.criteriaFor(cat), hints = HINTS(cat);
    let cur = Score.weightsFor(cat, saved);
    const dlg = el("dialog", { class: "sheet" });
    const preview = () => {
      const copy = items.map((i) => ({ ...i }));
      Score.annotate(copy, cat, cur);
      return copy.filter((i) => i.active && !i.reserved && i.dscore != null && Score.passesHard(i, view.hard)).sort((a, b) => b.dscore - a.dscore).slice(0, 3);
    };
    const draw = () => {
      const total = crit.reduce((s, c) => s + cur[c.id], 0);
      const top = preview();
      dlg.replaceChildren(el("div", { class: "dlg weights" },
        el("div", { class: "dlg-top" }, el("h2", {}, "Weging van de score"),
          el("button", { type: "button", class: "icon-btn", "data-x": "1", title: "Sluiten", "aria-label": "Sluiten" }, icon("close"))),
        el("p", { class: "muted small" }, "Geef elke kolom een gewicht van 0 (telt niet mee) tot 5 (telt zwaar). De score is het gewogen gemiddelde. Onbekende waarden tellen als 5. Prijsscores gelden ten opzichte van de advertenties van vandaag."),
        el("ul", { class: "wlist" }, crit.map((c) => el("li", {},
          el("div", { class: "w-text" }, el("b", {}, c.label), el("small", { class: "muted" }, hints[c.id] || "")),
          el("div", { class: "stepper", role: "group", "aria-label": `Gewicht ${c.label}` },
            el("button", { type: "button", class: "icon-btn", "data-w": c.id, "data-d": "-1", "aria-label": `${c.label} lager`, disabled: cur[c.id] <= 0 }, "−"),
            el("output", { "aria-live": "polite" }, String(cur[c.id])),
            el("button", { type: "button", class: "icon-btn", "data-w": c.id, "data-d": "1", "aria-label": `${c.label} hoger`, disabled: cur[c.id] >= 5 }, "+")),
          el("span", { class: "w-share" }, total ? `${Math.round(100 * cur[c.id] / total)}%` : "–")))),
        total ? null : el("p", { class: "fld-err", role: "alert" }, "Alle gewichten staan op 0, dus er is geen score. Zet er minstens één hoger."),
        el("div", { class: "wprev" }, el("span", { class: "alabel small" }, "Top 3 met deze weging"),
          top.length ? top.map((i, n) => el("div", { class: "runner" }, el("span", {}, `${n + 1}. ${short(i.title, 44)}`), el("span", { class: "runner-r" }, el("span", { class: "muted" }, fmtPrice(i)), el("span", { class: `dscore ${scoreClass(i.dscore)}` }, f1(i.dscore)))))
            : el("p", { class: "muted small" }, "Geen advertenties om te tonen.")),
        el("div", { class: "dlg-btns" },
          el("button", { type: "button", class: "btn", "data-reset": "1" }, "Standaard terugzetten"),
          el("button", { type: "button", class: "btn primary", "data-x": "1" }, "Klaar"))));
    };
    dlg.addEventListener("click", (e) => {
      if (e.target.closest("[data-x]")) { dlg.close(); return; }
      const b = e.target.closest("[data-w]");
      if (b) {
        const next = Math.min(5, Math.max(0, cur[b.dataset.w] + Number(b.dataset.d)));
        cur = { ...cur, [b.dataset.w]: next };
        save(cur); draw();
        const again = dlg.querySelector(`[data-w="${b.dataset.w}"][data-d="${b.dataset.d}"]`);
        if (again && !again.disabled) again.focus();
      }
      if (e.target.closest("[data-reset]")) { cur = Score.defaults(cat); save(null); draw(); }
    });
    dlg.addEventListener("close", () => dlg.remove());
    draw();
    document.body.append(dlg);
    dlg.showModal();
  }

  return { render, openWeights };
})();
