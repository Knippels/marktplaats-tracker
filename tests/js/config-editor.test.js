"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const vm = require("vm");

function load() {
  const ctx = { document: {}, window: {}, localStorage: { getItem() { return null; }, setItem() {} }, storeJSON: (k, f) => f, storeSet() {},
    UserState: { getToken() { return null; } }, el: () => ({}), icon: () => ({}), btnLabel: () => [], toast() {}, atob, btoa, TextDecoder, TextEncoder, console };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync("docs/config-editor.js", "utf8") + "\nthis.CE = ConfigEditor;", ctx);
  return ctx.CE._internal;
}
const cfg = fs.readFileSync("config.yml", "utf8");

test("archiveren en terugzetten werkt op de tekst van config.yml", () => {
  const I = load();
  assert.ok(!/archived: true/.test(I.mutations.unarchive("mini-pc")(cfg)));
  const t = I.mutations.archive("hdd-sata-4tb-plus")(cfg);
  assert.ok(/id: hdd-sata-4tb-plus[\s\S]*?archived: true/.test(t));
  assert.equal(I.mutations.unarchive("hdd-sata-4tb-plus")(t), cfg);
});

test("het laatste zichtbare tabblad kun je niet archiveren of verwijderen", () => {
  const I = load();
  const two = I.mutations.archive("nvme-m2")(I.mutations.archive("hdd-sata-4tb-plus")(cfg));
  assert.throws(() => I.mutations.archive("ram-ddr4")(two), /laatste zichtbare/);
  assert.throws(() => I.mutations.remove("ram-ddr4")(two), /laatste zichtbare/);
});

test("nieuw NVMe-tabblad krijgt include, min_tb en prijs per TB", () => {
  const I = load();
  const b = I.buildBlock({ id: "x", name: "T", kind: "nvme", queries: ["a"], exclude: [], min_price: "", max_price: "", deal_max: "" }).join("\n");
  assert.ok(/kind: nvme/.test(b) && /min_tb: 0.25/.test(b) && /metric: price_per_tb/.test(b) && /include: /.test(b));
});
