"use strict";
const test = require("node:test");
const assert = require("node:assert");
const Score = require("../../docs/score.js");

const cat = { kind: "nvme", metric: "price_per_tb" };
const mk = (id, o) => ({ id, active: true, reserved: false, isNew: false, price_history: [], ...o });

function list() {
  return [
    mk("a", { title: "SN850X 2TB", price: 125, price_each: 125, size_tb: 2, metric: 62.5, interface: "PCIe 4.0", form_factor: "2280", dram: true }),
    mk("b", { title: "NV2 500GB", price: 28, price_each: 28, size_tb: 0.5, metric: 56, interface: "PCIe 4.0", form_factor: "2280", dram: false }),
    mk("c", { title: "SATA 1TB", price: 40, price_each: 40, size_tb: 1, metric: 40, interface: "M.2 SATA", form_factor: "2280", dram: null }),
    mk("d", { title: "970 Evo 1TB", price: 70, price_each: 70, size_tb: 1, metric: 70, interface: "PCIe 3.0", form_factor: "2280", dram: true }),
    mk("e", { title: "onbekend", price: 50, price_each: 50, size_tb: null, metric: null, interface: null, form_factor: null, dram: null }),
  ];
}

test("score ligt tussen 0 en 10 en delen is gewogen gemiddelde", () => {
  const items = list();
  const res = Score.annotate(items, cat, null);
  assert.equal(res.total, 16);                      // 5+4+3+2+1+1+0
  for (const i of items) {
    assert.ok(i.dscore >= 0 && i.dscore <= 10, `${i.id}: ${i.dscore}`);
    const sum = i.dparts.reduce((s, p) => s + p.contrib, 0);
    assert.ok(Math.abs(sum - i.dscore) < 1e-9);
  }
});

test("gewicht 0 telt niet mee, alles 0 geeft geen score", () => {
  const items = list();
  Score.annotate(items, cat, { metric: 0, interface: 5, capacity: 0, format: 0, dram: 0, new: 0, price: 0 });
  assert.equal(items.find((i) => i.id === "a").dscore, 10);            // PCIe 4.0 = 10
  assert.equal(items.find((i) => i.id === "c").dscore, 2);             // M.2 SATA = 2
  Score.annotate(items, cat, { metric: 0, interface: 0, capacity: 0, format: 0, dram: 0, new: 0, price: 0 });
  assert.equal(items[0].dscore, null);
});

test("goedkoper per TB scoort hoger als alleen prijs telt", () => {
  const items = list();
  Score.annotate(items, cat, { metric: 5, interface: 0, capacity: 0, format: 0, dram: 0, new: 0, price: 0 });
  const by = Object.fromEntries(items.map((i) => [i.id, i.dscore]));
  assert.ok(by.c > by.b && by.b > by.a && by.a > by.d);
});

test("onbekende waarde krijgt neutraal 5 en is gemarkeerd als gok", () => {
  const items = list();
  Score.annotate(items, cat, { metric: 0, interface: 5, capacity: 0, format: 0, dram: 0, new: 0, price: 0 });
  const e = items.find((i) => i.id === "e");
  assert.equal(e.dscore, 5);
  assert.equal(e.dparts.find((p) => p.id === "interface").guess, true);
});

test("ongeldige opgeslagen gewichten vallen terug op de standaard", () => {
  const w = Score.weightsFor(cat, { metric: 9, interface: "x", capacity: 2.5, format: -1, dram: 3 });
  assert.deepEqual(w, { metric: 5, interface: 4, capacity: 3, format: 2, dram: 3, new: 1, price: 0 });
});

test("harde filters", () => {
  const items = list();
  const h = (o) => Score.normHard(o);
  assert.deepEqual(items.filter((i) => Score.passesHard(i, h({ maxPrice: 50 }))).map((i) => i.id), ["b", "c", "e"]);
  assert.deepEqual(items.filter((i) => Score.passesHard(i, h({ minTb: 1 }))).map((i) => i.id), ["a", "c", "d"]);
  assert.deepEqual(items.filter((i) => Score.passesHard(i, h({ iface: ["PCIe 4.0", "PCIe 3.0"] }))).map((i) => i.id), ["a", "b", "d"]);
  assert.deepEqual(items.filter((i) => Score.passesHard(i, h({ fmt: ["2230"] }))).map((i) => i.id), []);
  assert.equal(Score.hardCount(h({ maxPrice: 50, iface: ["PCIe 4.0"] })), 2);
  assert.equal(Score.hardCount(h({})), 0);
  assert.equal(Score.normHard({ maxPrice: "" }).maxPrice, null);
});

test("prijsverandering uit de historie", () => {
  assert.equal(Score.priceChange(mk("x", { price_history: [["2026-12-01T10:00:00Z", 100]] })), null);
  assert.equal(Score.priceChange(mk("x", { price_history: [["2026-12-01T10:00:00Z", 100], ["2026-12-02T10:00:00Z", 100]] })), null);
  const c = Score.priceChange(mk("x", { price_history: [["2026-12-01T10:00:00Z", 100], ["2026-12-03T10:00:00Z", 85]] }));
  assert.equal(c.delta, -15);
  assert.equal(c.when, "2026-12-03T10:00:00Z");
});

test("lijkt op een favoriet: minstens twee gelijke kenmerken, met verschillen erbij", () => {
  const fav = mk("f", { brand: "WD", interface: "PCIe 4.0", form_factor: "2280", size_tb: 1, metric: 60, dram: true });
  const cand = mk("n", { brand: "WD", interface: "PCIe 3.0", form_factor: "2280", size_tb: 2, metric: 80, dram: false });
  const s = Score.similar(cand, [fav], cat);
  assert.deepEqual(s.same, ["zelfde merk", "zelfde formaat"]);
  assert.equal(s.diff.length, 3);
  const other = mk("o", { brand: "Kingston", interface: "NVMe", form_factor: "2230", size_tb: 4 });
  assert.equal(Score.similar(other, [fav], cat), null);
  assert.equal(Score.similar(fav, [fav], cat), null);       // niet met zichzelf vergelijken
});

test("andere soorten hebben ook een standaard", () => {
  for (const kind of ["hdd", "minipc", "algemeen", "enclosure", "onbekend"]) {
    const items = [mk("a", { price: 10, price_each: 10, metric: 10, size_tb: 8 }), mk("b", { price: 20, price_each: 20, metric: 20, size_tb: 4 })];
    const res = Score.annotate(items, { kind }, null);
    assert.ok(res.total > 0, kind);
    assert.ok(items[0].dscore >= items[1].dscore, kind);
  }
});
