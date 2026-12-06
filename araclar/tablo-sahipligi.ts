import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Göçlerden ve sorgular.ts dosyalarından tablo sahipliği. Harita (`npm run harita`) ve sınır kuralı m aynı hesabı okur. Sınır
// aracını ithal etmez: sınır aracı bu dosyayı kendi üst düzey beklemesinin içinde yükler, geri ithal döngüde kilitlenirdi.

const KOK = fileURLToPath(new URL('../', import.meta.url));

export interface GocOzeti {
  ad: string;
  kurar: string[];
  degistirir: string[];
  siler: string[];
  adlandirir: Array<{ eski: string; yeni: string }>;
}

// sorgu: tabloya yalnız bu modülün sorgular.ts dosyası yazıyor. goc-adi: yazan yok, kuran göç modülün adını taşıyor.
// goc-yazan: ikisi de yok; tabloya satır yazan adlı göçlerin hepsi bu modülün adını taşıyor (ör. rol_islemi: rol x işlem
// satırları yalnız kisiler göçleriyle girer).
export interface ModulTablosu {
  ad: string;
  kaynak: 'sorgu' | 'goc-adi' | 'goc-yazan';
}

export interface BelirsizTablo {
  ad: string;
  goc: string;
  yazanlar: string[];
  okuyanlar: string[];
}

export async function altKlasorler(yol: string): Promise<string[]> {
  if (!existsSync(yol)) return [];
  return (await readdir(yol, { withFileTypes: true })).filter((g) => g.isDirectory()).map((g) => g.name).sort();
}

export async function dosyaAdlari(yol: string, uzanti: string): Promise<string[]> {
  if (!existsSync(yol)) return [];
  return (await readdir(yol)).filter((ad) => ad.endsWith(uzanti) && !/\.test\.tsx?$/.test(ad)).sort();
}

export const sirali = (kume: Iterable<string>): string[] => [...new Set(kume)].sort();

export const adlar = (metin: string, desenler: readonly RegExp[]): string[] =>
  desenler.flatMap((desen) => [...metin.matchAll(desen)].map((e) => (e[1] ?? '').toLowerCase()));

// <ad>: tablo adı; şema öneki (`public.t`) ve tırnak atılır, yakalanan yalnız tablodur.
const desen = (kalip: string): RegExp =>
  new RegExp(kalip.replaceAll('<ad>', String.raw`(?:"?\w+"?\s*\.\s*)?"?(\w+)"?`), 'gi');

const KURAR = desen(String.raw`\bCREATE\s+(?:UNLOGGED\s+)?TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?<ad>`);
const SILER = /\bDROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?([^;]+)/gi;
const ADLANDIRIR = desen(String.raw`\bALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?<ad>\s+RENAME\s+TO\s+"?(\w+)"?`);
const YAZAR = [
  desen(String.raw`\bINSERT\s+INTO\s+<ad>`),
  // Takma adlı yazım da yazmadır: `UPDATE t x SET`, `UPDATE t AS x SET`.
  desen(String.raw`\bUPDATE\s+(?:ONLY\s+)?<ad>(?:\s+(?:AS\s+)?\w+)?\s+SET\b`),
  desen(String.raw`\bDELETE\s+FROM\s+(?:ONLY\s+)?<ad>`),
];
export const OKUR = [desen(String.raw`\b(?:FROM|JOIN)\s+(?:ONLY\s+)?<ad>`)];
// Dizin ve tetikleyici tabloyu `ON <tablo>` ile anar; çıplak `ON` birleştirme koşulunu da yakalardı.
const DEGISTIRIR = [
  ...YAZAR,
  desen(String.raw`\bALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?<ad>`),
  desen(String.raw`\bTRUNCATE\s+(?:TABLE\s+)?(?:ONLY\s+)?<ad>`),
  desen(String.raw`\bCREATE\s+(?:UNIQUE\s+)?INDEX\s+(?:CONCURRENTLY\s+)?(?:IF\s+NOT\s+EXISTS\s+)?\w+\s+ON\s+(?:ONLY\s+)?<ad>`),
  desen(String.raw`\bCREATE\s+(?:OR\s+REPLACE\s+)?(?:CONSTRAINT\s+)?TRIGGER\s+\w+\s+(?:BEFORE|AFTER|INSTEAD\s+OF)\s+[\w\s,]+?\s+ON\s+<ad>`),
  desen(String.raw`\bDROP\s+TRIGGER\s+(?:IF\s+EXISTS\s+)?\w+\s+ON\s+<ad>`),
];

// Yorum ve dizge içeriği komut değildir: `COMMENT ON TABLE t IS 'DROP TABLE t'` tabloyu silmez.
// Dolar tırnaklı gövde korunur; DO bloğundaki komut gerçekten koşar.
export function sqlAyikla(metin: string): string {
  let sonuc = '';
  let i = 0;
  while (i < metin.length) {
    if (metin.startsWith('--', i)) {
      const son = metin.indexOf('\n', i);
      i = son < 0 ? metin.length : son;
    } else if (metin.startsWith('/*', i)) {
      const son = metin.indexOf('*/', i + 2);
      i = son < 0 ? metin.length : son + 2;
      sonuc += ' ';
    } else if (metin[i] === "'") {
      i += 1;
      while (i < metin.length && (metin[i] !== "'" || metin[i + 1] === "'")) i += metin[i] === "'" ? 2 : 1;
      i += 1;
      sonuc += "''";
    } else {
      sonuc += metin[i];
      i += 1;
    }
  }
  return sonuc;
}

// Kaynak dosyada yorum atılır, dizgeler koddan ayrılır: kodda `"<sıra>"` kalır, içerik ayrı listede.
// disari.ts için kod, sorgular.ts için dizgeler (SQL orada) okunur.
export function tsAyir(metin: string): { kod: string; dizgeler: string[] } {
  const dizgeler: string[] = [];
  let kod = '';
  let i = 0;
  while (i < metin.length) {
    const c = metin[i] ?? '';
    if (metin.startsWith('//', i)) {
      const son = metin.indexOf('\n', i);
      i = son < 0 ? metin.length : son;
    } else if (metin.startsWith('/*', i)) {
      const son = metin.indexOf('*/', i + 2);
      i = son < 0 ? metin.length : son + 2;
      kod += ' ';
    } else if (c === "'" || c === '"' || c === '`') {
      let son = i + 1;
      while (son < metin.length && metin[son] !== c) son += metin[son] === '\\' ? 2 : 1;
      kod += `"${dizgeler.length}"`;
      dizgeler.push(metin.slice(i + 1, son));
      i = son + 1;
    } else {
      kod += c;
      i += 1;
    }
  }
  return { kod, dizgeler };
}

const sorguSqli = (icerik: string): string => tsAyir(icerik).dizgeler.map(sqlAyikla).join('\n');

export type Olay =
  | { yer: number; tur: 'kur'; tablo: string }
  | { yer: number; tur: 'sil'; tablo: string }
  | { yer: number; tur: 'adlandir'; tablo: string; yeni: string };

export interface GocAyrintisi extends GocOzeti {
  sql: string;
  // Kurma, silme ve yeniden adlandırma dosyadaki sırasıyla: canlı tablo kümesi bu sırayla yürütülür.
  olaylar: Olay[];
}

export function gocOzeti(ad: string, icerik: string): GocAyrintisi {
  const sql = sqlAyikla(icerik);
  const olaylar: Olay[] = [];
  for (const e of sql.matchAll(KURAR)) olaylar.push({ yer: e.index, tur: 'kur', tablo: (e[1] ?? '').toLowerCase() });
  for (const e of sql.matchAll(SILER)) {
    for (const parca of (e[1] ?? '').split(',')) {
      const tablo = ((parca.trim().split(/\s+/)[0] ?? '').replace(/"/g, '').split('.').pop() ?? '').toLowerCase();
      if (tablo !== '') olaylar.push({ yer: e.index, tur: 'sil', tablo });
    }
  }
  for (const e of sql.matchAll(ADLANDIRIR)) {
    olaylar.push({ yer: e.index, tur: 'adlandir', tablo: (e[1] ?? '').toLowerCase(), yeni: (e[2] ?? '').toLowerCase() });
  }
  olaylar.sort((a, b) => a.yer - b.yer);
  const kurar = sirali(olaylar.filter((o) => o.tur === 'kur').map((o) => o.tablo));
  const siler = sirali(olaylar.filter((o) => o.tur === 'sil').map((o) => o.tablo));
  const adlandirir = olaylar.flatMap((o) => (o.tur === 'adlandir' ? [{ eski: o.tablo, yeni: o.yeni }] : []));
  const anilan = new Set([...kurar, ...siler, ...adlandirir.flatMap((a) => [a.eski, a.yeni])]);
  const degistirir = sirali(adlar(sql, DEGISTIRIR)).filter((t) => !anilan.has(t));
  return { ad, kurar, degistirir, siler, adlandirir, olaylar, sql };
}

// Göç adı `<damga>_<modül>[_konu].sql` ise modülü verir; konu adı taşıyan göçte null.
export function gocAdindakiModul(goc: string, moduller: readonly string[]): string | null {
  const govde = goc.replace(/^\d+_/, '').replace(/\.sql$/, '');
  return moduller.filter((m) => govde === m || govde.startsWith(`${m}_`)).sort((a, b) => b.length - a.length)[0] ?? null;
}

export interface Sahiplik {
  sahip: Map<string, ModulTablosu & { modul: string }>;
  belirsiz: BelirsizTablo[];
  canli: Set<string>;
}

// Sahip, tabloya gerçekten yazan modüldür; göç adı yalnız yazan yokken sözü alır, önce kuran göçün adı, o da
// modül adı taşımıyorsa tabloya satır yazan adlı göçlerin adı. İki modül yazıyorsa ya da hiçbiri bir şey
// söylemiyorsa sahip uydurulmaz.
export function sahipligiCoz(gocler: readonly GocAyrintisi[], sorgular: ReadonlyMap<string, string>, moduller: readonly string[]): Sahiplik {
  const kuran = new Map<string, string>();
  const canli = new Set<string>();
  // Yeniden adlandırılan tablonun eski adı yeni adın sahibine bağlanır; eski adı anan göç o modülde görünür.
  const ardil = new Map<string, string>();
  for (const goc of gocler) {
    for (const olay of goc.olaylar) {
      if (olay.tur === 'kur') {
        if (!kuran.has(olay.tablo)) kuran.set(olay.tablo, goc.ad);
        canli.add(olay.tablo);
        ardil.delete(olay.tablo);
      } else if (olay.tur === 'sil') {
        canli.delete(olay.tablo);
      } else {
        canli.delete(olay.tablo);
        canli.add(olay.yeni);
        kuran.set(olay.yeni, kuran.get(olay.tablo) ?? goc.ad);
        ardil.delete(olay.yeni);
        ardil.set(olay.tablo, olay.yeni);
      }
    }
  }
  const kullanan = (tablo: string, desenler: readonly RegExp[]): string[] =>
    [...sorgular].filter(([, icerik]) => adlar(icerik, desenler).includes(tablo)).map(([modul]) => modul).sort();

  // Adsız göçün yazması bir şey söylemez; yalnız modül adı taşıyan göçler sayılır. Tek modül çıkmazsa null.
  const gocYazani = (tablo: string): string | null => {
    const adlilar = sirali(gocler.filter((g) => adlar(g.sql, YAZAR).includes(tablo)).flatMap((g) => gocAdindakiModul(g.ad, moduller) ?? []));
    return adlilar.length === 1 ? adlilar[0] ?? null : null;
  };

  const sahip: Sahiplik['sahip'] = new Map();
  const belirsiz: BelirsizTablo[] = [];
  for (const [tablo, goc] of kuran) {
    if (ardil.has(tablo)) continue;
    const yazanlar = kullanan(tablo, YAZAR);
    const addan = gocAdindakiModul(goc, moduller);
    const gocYazan = yazanlar.length === 0 && addan === null ? gocYazani(tablo) : null;
    if (yazanlar.length === 1 && yazanlar[0] !== undefined) sahip.set(tablo, { ad: tablo, kaynak: 'sorgu', modul: yazanlar[0] });
    else if (yazanlar.length === 0 && addan !== null) sahip.set(tablo, { ad: tablo, kaynak: 'goc-adi', modul: addan });
    else if (gocYazan !== null) sahip.set(tablo, { ad: tablo, kaynak: 'goc-yazan', modul: gocYazan });
    else belirsiz.push({ ad: tablo, goc, yazanlar, okuyanlar: kullanan(tablo, OKUR).filter((m) => !yazanlar.includes(m)) });
  }
  for (const eski of ardil.keys()) {
    let son = eski;
    for (let adim = 0; adim < ardil.size && ardil.has(son); adim += 1) son = ardil.get(son) ?? son;
    const bulunan = sahip.get(son);
    if (bulunan) sahip.set(eski, { ...bulunan, ad: eski });
  }
  return { sahip, belirsiz: belirsiz.filter((b) => canli.has(b.ad)).sort((a, b) => a.ad.localeCompare(b.ad)), canli };
}

export async function sahiplikTopla(kok: string, sunucuAdlari: readonly string[]): Promise<Sahiplik & { gocler: GocAyrintisi[] }> {
  const sunucuKlasoru = join(kok, 'sunucu/moduller');
  const gocKlasoru = join(kok, 'sunucu/gocler');
  const gocler: GocAyrintisi[] = [];
  for (const ad of await dosyaAdlari(gocKlasoru, '.sql')) gocler.push(gocOzeti(ad, await readFile(join(gocKlasoru, ad), 'utf8')));

  const sorgular = new Map<string, string>();
  for (const ad of sunucuAdlari) {
    // Büyük modülün sorguları alt klasörlerdeki sorgular.ts dosyalarına bölünebilir (sınır kuralı e yalnız dosya adına bakar);
    // tablo sahipliği bunların hepsinden okunur, yoksa bölünen modülün tabloları sahipsiz görünür.
    const dosyalar = (await readdir(join(sunucuKlasoru, ad), { recursive: true }))
      .filter((yol) => basename(yol) === 'sorgular.ts').sort();
    if (dosyalar.length > 0) {
      const sqller = await Promise.all(dosyalar.map(async (yol) => sorguSqli(await readFile(join(sunucuKlasoru, ad, yol), 'utf8'))));
      sorgular.set(ad, sqller.join('\n'));
    }
  }
  return { gocler, ...sahipligiCoz(gocler, sorgular, sunucuAdlari) };
}

// Yaşayan tabloların sahibi (haritadaki "Tablolar" ile aynı hesap); sahibi belirsiz tablo haritada yoktur. Sınır kuralı m bunu okur.
export async function tabloSahipleri(kok: string = KOK): Promise<Map<string, string>> {
  const { sahip, canli } = await sahiplikTopla(kok, await altKlasorler(join(kok, 'sunucu/moduller')));
  return new Map([...sahip].filter(([tablo]) => canli.has(tablo)).map(([tablo, t]) => [tablo, t.modul]));
}
