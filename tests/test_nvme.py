"""NVMe-extractie en filters, plus het archiveren van een tabblad."""
import json
from datetime import datetime, timezone

import yaml

from scraper import extract, run


def cats():
    return {c["id"]: c for c in yaml.safe_load(open("config.yml", encoding="utf-8"))["categories"]}


def ex(title, price=100, desc=""):
    return extract.extract_nvme(title, desc, price)


def test_capacity_and_price_per_tb():
    r = ex("Samsung 980 Pro 1TB NVMe M.2", 80)
    assert r["size_tb"] == 1.0 and r["price_per_tb"] == 80.0
    assert ex("WD Black SN850X 2 TB", 125)["price_per_tb"] == 62.5
    assert ex("Kingston NV2 500GB", 30)["size_tb"] == 0.5
    assert ex("NVMe 512 GB M.2 2280", 25)["size_tb"] == 0.512
    assert ex("NVMe ssd", 25)["size_tb"] is None          # niets te raden
    assert ex("Laptop met 16GB RAM en 1TB nvme", 25)["size_tb"] == 1.0   # 16GB telt niet als opslag


def test_interface():
    assert ex("Samsung 980 Pro 1TB")["interface"] == "PCIe 4.0"       # model bekend
    assert ex("Samsung 970 Evo Plus 1TB")["interface"] == "PCIe 3.0"
    assert ex("SSD 1TB NVMe PCIe Gen4 x4")["interface"] == "PCIe 4.0"  # tekst wint
    assert ex("Onbekende 1TB NVMe")["interface"] == "NVMe"
    assert ex("Crucial MX500 1TB M.2 SATA")["interface"] == "M.2 SATA"
    assert ex("SSD 1TB M.2")["interface"] is None


def test_format_and_dram():
    assert ex("Samsung 980 Pro 1TB M.2 2280")["form_factor"] == "2280"
    assert ex("WD SN740 1TB 2230 voor Steam Deck")["form_factor"] == "2230"
    assert ex("Seagate FireCuda 530 4TB 22110")["form_factor"] == "22110"
    assert ex("Kingston NV2 1TB")["dram"] is False
    assert ex("Samsung 980 Pro 1TB")["dram"] is True
    assert ex("Onbekende 1TB NVMe")["dram"] is None
    assert ex("Onbekende 1TB NVMe DRAM-less")["dram"] is False


def test_brand():
    assert ex("WD Black SN850X 1TB")["brand"] == "WD"
    assert ex("Kingston NV2 1TB")["brand"] == "Kingston"
    assert ex("Samsung 990 Pro 2TB")["brand"] == "Samsung"


def _item(title, price):
    it = {"id": "x", "title": title, "description": "", "price": price}
    return run.enrich(it, cats()["nvme-m2"])


def test_nvme_filters():
    cat = cats()["nvme-m2"]
    assert run.matches(_item("Samsung 980 Pro 1TB NVMe", 80), cat)
    assert run.matches(_item("WD SN770 500GB M.2 SSD voor PC", 30), cat)
    assert not run.matches(_item("M.2 NVMe behuizing USB-C", 20), cat)
    assert not run.matches(_item("Externe SSD 1TB USB", 60), cat)
    assert not run.matches(_item("Samsung 980 Pro 1TB gezocht", 80), cat)
    assert not run.matches(_item("NVMe 128GB", 15), cat)        # onder 250 GB
    assert not run.matches(_item("NVMe SSD", 40), cat)          # capaciteit onbekend: zou de vergelijking vervuilen


def test_archived_category_is_skipped_but_kept(tmp_path):
    cfg = cats()
    mini = cfg["mini-pc"]
    assert mini.get("archived") is True
    (tmp_path / "mini-pc.json").write_text(json.dumps({"listings": {
        "a": {"active": True}, "b": {"active": False}}}), encoding="utf-8")
    entry = run.archived_entry(mini, tmp_path)
    assert entry["archived"] is True and entry["id"] == "mini-pc" and entry["active"] == 1
    # geen bestand: ook geen fout
    assert run.archived_entry(mini, tmp_path / "leeg")["active"] == 0


def test_main_does_not_scrape_archived(tmp_path, monkeypatch):
    cfg = tmp_path / "c.yml"
    cfg.write_text("categories:\n  - id: oud\n    name: Oud\n    kind: minipc\n    archived: true\n    queries: [x]\n"
                   "  - id: nieuw\n    name: Nieuw\n    kind: algemeen\n    queries: [y]\n", encoding="utf-8")
    called = []

    def fake(cat, cfg, session):
        called.append(cat["id"])
        return [], True

    monkeypatch.setattr(run, "scrape_category", fake)
    out = tmp_path / "data"
    assert run.main(["--config", str(cfg), "--out", str(out)]) == 0
    assert called == ["nieuw"]
    index = json.loads((out / "index.json").read_text(encoding="utf-8"))
    by_id = {c["id"]: c for c in index["categories"]}
    assert by_id["oud"]["archived"] is True and "archived" not in by_id["nieuw"]
