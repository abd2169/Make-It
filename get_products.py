"""Download Open Food Facts products for your country into products.js, so the app can search them offline.
Put this file in your app folder and run:  python get_products.py   (Mac: python3 get_products.py)
It reads about 1 GB or more, so use Wi-Fi. Run it again whenever you want newer data.
Data: Open Food Facts (openfoodfacts.org), Open Database License."""
import csv, gzip, io, json, os, sys, urllib.request

# add more if you like, e.g. "en:saudi-arabia", "en:united-kingdom", "en:india"
COUNTRIES = {"en:united-arab-emirates"}
URL = "https://static.openfoodfacts.org/data/en.openfoodfacts.org.products.csv.gz"

def num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None

def convert(row):
    if not COUNTRIES & set((row.get("countries_tags") or "").split(",")):
        return None
    name = (row.get("product_name") or "").strip()
    brand = (row.get("brands") or "").split(",")[0].strip()
    c = num(row.get("energy-kcal_100g"))
    if c is None and num(row.get("energy_100g")) is not None:
        c = num(row.get("energy_100g")) / 4.184
    if not name or c is None:
        return None
    p, cb, f = (num(row.get(k)) or 0 for k in ("proteins_100g", "carbohydrates_100g", "fat_100g"))
    # same sanity check as the app: drop numbers that don't add up
    if not (0 <= c <= 950 and min(p, cb, f) >= 0 and p + cb + f <= 105 and abs(4*p + 4*cb + 9*f - c) <= 0.35*c + 25):
        return None
    g = num(row.get("serving_quantity"))
    g = round(g) if g and 1 <= g <= 1000 else 100
    full = name if not brand or name.lower().startswith(brand.lower()) else brand + " " + name
    return [row.get("code", ""), full, round(c), round(p, 1), round(cb, 1), round(f, 1), g]

def main(source=URL):
    req = urllib.request.Request(source, headers={"User-Agent": "MakeItApp/1.0 (personal use)"})
    csv.field_size_limit(10**8)
    found = []
    print("Downloading and filtering. This can take a long while...")
    with urllib.request.urlopen(req, timeout=120) as resp:
        text = io.TextIOWrapper(gzip.GzipFile(fileobj=resp), encoding="utf-8", errors="replace", newline="")
        rows = csv.DictReader(text, delimiter="\t", quoting=csv.QUOTE_NONE)
        missing = {"code", "product_name", "countries_tags", "energy-kcal_100g"} - set(rows.fieldnames or [])
        if missing:
            sys.exit("The download format has changed, missing columns: " + ", ".join(sorted(missing)))
        for i, row in enumerate(rows, 1):
            item = convert(row)
            if item:
                found.append((num(row.get("unique_scans_n")) or 0, item))
            if i % 100000 == 0:
                print(f"  checked {i:,} products, kept {len(found):,}")
    if not found:
        sys.exit("No products found. Check the country names at the top of this file.")
    found.sort(key=lambda x: -x[0])  # most-scanned first
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "products.js")
    with open(out + ".part", "w", encoding="utf-8") as fh:
        fh.write("window.OFF_LOCAL=")
        json.dump([x[1] for x in found], fh, ensure_ascii=False, separators=(",", ":"))
        fh.write(";\n")
    os.replace(out + ".part", out)
    print(f"Done: {len(found):,} products saved to {out}")

if __name__ == "__main__":
    main(*sys.argv[1:])