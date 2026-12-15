import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { posix } from 'node:path';

// Teslim kapısının üç ek maddesi (3041 a). Üçü de bir teslimin Test'ten geri döndüğü eksiği teslimden önce arar:
// D1 değişen dosyayı ithal eden başka modülün testi koşulmamıştı (3035), D2 yetkiye bağlı düğme değişti ama yetkisiz
// hesapla ekran testi yoktu (3030), D3 onaylanan ön izlemeden ayrılan madde yazılmamıştı (3029).
// Yanlış alarm veren madde DEVIR.md'deki gerekçe satırıyla uyarıya iner; teslimi yine Test görür.

// Bu andan önce yazılmış yamalar (karar 3041 a) geçiştedir: kırmızı yerine uyarı alır, yürüyen teslim geri düşmez.
export const GECIS_ANI = Date.parse('2026-11-11T21:08:26Z');

const MODUL_YOLU = /^(?:sunucu\/moduller|istemci\/src\/moduller)\/([a-z][a-z0-9-]*)\//;
export const modulAdi = (f: string): string | null => MODUL_YOLU.exec(f)?.[1] ?? null;
const testDosyasiMi = (f: string): boolean => /\.(test|spec)\.tsx?$/.test(f);
const SOZLESME = /^paylasilan\/sozlesme\//;

// Yetkiye göre gösterip gizleyen istemci çağrıları (istemci/src/ortak/veri/yetki.ts ve modüllerin kendi sarmalayıcıları).
export const YETKI_KAPISI = /\buseYetki\(|<Yetkili\b|\byetkiVar\(|\bizinli\(|\byetkili\(|\byetkiyse\(|\.var\(\s*['"][a-z-]+\.[a-z-]+['"]|\.herhangi\(/;
// Ekran testlerinde oturum `test.use({ hesap: 'ornek.<rol>' })` ile seçilir (ekran-testleri/ortak.ts); yönetici her şeyi görür.
export const YETKISIZ_HESAP = /hesap:\s*['"]ornek\.(?!yonetici['"])[a-z0-9]+['"]/;

export interface YamaAyrintisi {
  // format-patch "Date:" satırı (yazarın tarihi); okunamazsa null.
  tarih: number | null;
  // Dosya başına eklenen ve silinen satırlar.
  satirlar: Map<string, { eklenen: string[]; silinen: string[] }>;
}

export function yamaAyrintisi(yama: string): YamaAyrintisi {
  const tarihMetni = /^Date:\s*(.+)$/m.exec(yama)?.[1];
  const t = tarihMetni ? Date.parse(tarihMetni) : NaN;
  const satirlar = new Map<string, { eklenen: string[]; silinen: string[] }>();
  let dosya: { eklenen: string[]; silinen: string[] } | null = null;
  for (const s of yama.split('\n')) {
    const d = /^diff --git a\/\S+ b\/(\S+)$/.exec(s);
    if (d?.[1]) {
      dosya = satirlar.get(d[1]) ?? { eklenen: [], silinen: [] };
      satirlar.set(d[1], dosya);
      continue;
    }
    if (!dosya || s.startsWith('+++ ') || s.startsWith('--- ')) continue;
    if (s.startsWith('+')) dosya.eklenen.push(s.slice(1));
    else if (s.startsWith('-')) dosya.silinen.push(s.slice(1));
  }
  return { tarih: Number.isNaN(t) ? null : t, satirlar };
}

// D2 girdisi: yetki kapısı satırı değişen istemci dosyaları ve yetkisiz hesapla koşan ekran testi değişikliği.
export function yetkiDegisimi(ayrintilar: readonly YamaAyrintisi[], dosyaOku: (yol: string) => string | null): { kapilar: string[]; yetkisizTestler: string[] } {
  const kapilar = new Set<string>();
  const yetkisizTestler = new Set<string>();
  for (const a of ayrintilar) {
    for (const [f, { eklenen, silinen }] of a.satirlar) {
      if (f.startsWith('istemci/src/') && !testDosyasiMi(f) && [...eklenen, ...silinen].some((s) => YETKI_KAPISI.test(s))) kapilar.add(f);
      // Yeni test aynı dosyadaki var olan yetkisiz `test.use` bloğuna da eklenebilir; o zaman hesap satırı farkta görünmez.
      if (/^ekran-testleri\/.*\.spec\.ts$/.test(f) && eklenen.length > 0 && (eklenen.some((s) => YETKISIZ_HESAP.test(s)) || YETKISIZ_HESAP.test(dosyaOku(f) ?? ''))) {
        yetkisizTestler.add(f);
      }
    }
  }
  return { kapilar: [...kapilar].sort(), yetkisizTestler: [...yetkisizTestler].sort() };
}

const ITHAL = /(?:\bfrom\s+|\bimport\s*\(\s*|^\s*import\s+)['"]([^'"]+)['"]/gm;

// İthal yolunu depo köküne göre çözer; paket ithali ya da bulunamayan yol null.
export function ithalCoz(kaynak: string, belirtec: string, varMi: (yol: string) => boolean): string | null {
  let yol: string;
  if (belirtec.startsWith('#paylasilan/')) yol = `paylasilan/${belirtec.slice('#paylasilan/'.length)}`;
  else if (belirtec.startsWith('#cekirdek/')) yol = `sunucu/cekirdek/${belirtec.slice('#cekirdek/'.length)}`;
  else if (belirtec.startsWith('.')) yol = posix.normalize(posix.join(posix.dirname(kaynak), belirtec));
  else return null;
  for (const aday of [yol, `${yol}.ts`, `${yol}.tsx`, `${yol}/index.ts`, `${yol}/index.tsx`]) if (varMi(aday)) return aday;
  return null;
}

export interface Komsu { modul: string; neden: string }

// D1: değişen dosyayı (dolaylı da olsa) ithal eden başka modüller. Değişen modülün içinde ithal zinciri sonuna kadar izlenir;
// başka modüle geçince durulur, çünkü kırılacak test o modülün kendi testidir. Ortak yerlerden (çekirdek, paylaşılan, ortak
// arayüz) yalnız sözleşme dosyası izlenir: öteki ortak dosyaların tüketicisi bütün depodur ve tam test CI'dadır.
export function komsuModuller(degisen: readonly string[], dosyalar: ReadonlyMap<string, string>): Komsu[] {
  const varMi = (y: string) => dosyalar.has(y);
  const ithalEdenler = new Map<string, string[]>();
  for (const [f, icerik] of dosyalar) {
    for (const m of icerik.matchAll(ITHAL)) {
      const hedef = m[1] ? ithalCoz(f, m[1], varMi) : null;
      if (!hedef || hedef === f) continue;
      const liste = ithalEdenler.get(hedef) ?? [];
      liste.push(f);
      ithalEdenler.set(hedef, liste);
    }
  }
  const kaynaklar = degisen.filter((f) => !testDosyasiMi(f) && (modulAdi(f) !== null || SOZLESME.test(f)));
  const degisenModuller = new Set(kaynaklar.map(modulAdi).filter((m): m is string => m !== null));
  const komsular = new Map<string, string>();
  // Yama birden çok modüle doğrudan dokunuyorsa hangisinin kartın modülü olduğu yoldan bilinmez; her birinin testi istenir.
  if (degisenModuller.size > 1) {
    for (const m of degisenModuller) komsular.set(m, `yama doğrudan dokunuyor: ${kaynaklar.find((f) => modulAdi(f) === m) ?? m}`);
  }
  const gorulen = new Set(kaynaklar);
  const kuyruk = [...kaynaklar];
  for (let f = kuyruk.shift(); f !== undefined; f = kuyruk.shift()) {
    for (const i of ithalEdenler.get(f) ?? []) {
      const m = modulAdi(i);
      if (m !== null && !degisenModuller.has(m)) {
        if (!komsular.has(m)) komsular.set(m, `${i} -> ${f}`);
        continue;
      }
      if ((m !== null || SOZLESME.test(i)) && !gorulen.has(i)) {
        gorulen.add(i);
        kuyruk.push(i);
      }
    }
  }
  return [...komsular].map(([modul, neden]) => ({ modul, neden })).sort((a, b) => a.modul.localeCompare(b.modul));
}

// Depodaki kaynak dosyalar (yalnız ithal grafiği için okunur).
export function depoKaynaklari(kok: string): Map<string, string> {
  const dosyalar = new Map<string, string>();
  let liste = '';
  try {
    liste = execFileSync('git', ['-c', 'core.quotePath=false', 'ls-files', '--', 'sunucu', 'istemci/src', 'paylasilan'], { cwd: kok, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return dosyalar;
  }
  for (const f of liste.split('\n')) {
    if (!/\.tsx?$/.test(f)) continue;
    const yol = posix.join(kok.replace(/\\/g, '/'), f);
    if (existsSync(yol)) dosyalar.set(f, readFileSync(yol, 'utf8'));
  }
  return dosyalar;
}

const MODUL_KELIMESI = (m: string) => new RegExp(`(?<![a-z0-9-])${m.replace(/[-]/g, '\\-')}(?![a-z0-9-])`);
const OLUMSUZ = /ko[sş]ulmad|[cç]al[iı][sş]t[iı]r[iı]lmad|yap[iı]lmad/i;
// Koşu sayılan satır yeşil sonucu yazar; kırmızı ya da sıfırdan büyük "fail" yazan satır koşu sayılmaz.
const KIRMIZI_SONUC = /K[Iİ]RMIZI|\bnot ok\b|\bfail(?:ed|ures?)?\s*[:=]?\s*[1-9]|\b[1-9]\d*\s+(?:fail|failed)\b(?!\s*[:=]?\s*\d)/i;
// Türkçe sonuç: "118 geçti, 2 kaldı", "başarısız: 1", "3 hata". "0 kaldı" ve "hatasız" kırmızı değildir.
const KIRMIZI_TURKCE = /(?<![\d.,])[1-9]\d*\s+(?:kald[ıi]|ba[sş]ar[ıi]s[ıi]z|hata(?:l[ıi])?)(?![a-zçğıöşü])|(?:kald[ıi]|ba[sş]ar[ıi]s[ıi]z|hata(?:l[ıi])?)\s*[:=]\s*[1-9]/i;
const YESIL_SONUC = /GE[CÇ]T[Iİ]|\bfail(?:ed)?\s*[:=]?\s*0\b|\b\d+\s+passed\b|\bpass(?:ed)?\s*[:=]?\s*\d+|\b\d+\s+pass\b|\b(\d+)\/\1\b/i;

export function modulKosuldu(modul: string, testSatirlari: readonly string[], vtModuller: readonly string[]): boolean {
  if (vtModuller.includes(modul)) return true;
  return testSatirlari.some((s) => !OLUMSUZ.test(s) && !KIRMIZI_SONUC.test(s) && !KIRMIZI_TURKCE.test(s) && YESIL_SONUC.test(s) && MODUL_KELIMESI(modul).test(s.slice(s.indexOf('test:modul'))));
}

export const muafMi = (modul: string, muafSatirlari: readonly string[]): boolean => muafSatirlari.some((s) => MODUL_KELIMESI(modul).test(s));

// VT-SONUC.md'de geçen modül testleri (teslim-vt.ts "GEÇTİ   test:modul <ad> (taraf)" satırı).
export function vtModulleri(metin: string | null): string[] {
  if (!metin) return [];
  // Bir tarafı (sunucu ya da istemci) kırmızı olan modül koşmuş sayılmaz.
  const kirmizi = new Set([...metin.matchAll(/^(?!GEÇTİ)\S+\s+test:modul ([a-z0-9-]+)\b/gm)].map((m) => m[1] ?? ''));
  return [...new Set([...metin.matchAll(/^GEÇTİ\s+test:modul ([a-z0-9-]+)\b/gm)].map((m) => m[1] ?? ''))].filter((m) => m && !kirmizi.has(m));
}

export type FarkSinifi = 'kartta-var' | '3020a' | 'kart-ister' | null;
export interface OnizlemeFarki { yok: boolean; maddeler: { metin: string; sinif: FarkSinifi }[] }

const sade = (s: string) => s.toLocaleLowerCase('tr').replace(/ı/g, 'i').replace(/ö/g, 'o').replace(/ü/g, 'u').replace(/ş/g, 's').replace(/ç/g, 'c').replace(/ğ/g, 'g');

export function farkSinifi(madde: string): FarkSinifi {
  const s = sade(madde);
  if (/kart ister/.test(s)) return 'kart-ister';
  if (/kartta var/.test(s)) return 'kartta-var';
  if (/\b3020 a\b/.test(s)) return '3020a';
  return null;
}

// "Ön izlemeden fark: yok" ya da başlığın altında madde listesi; liste boş satırda ya da yeni başlıkta biter.
export function onizlemeFarkiOku(metin: string): OnizlemeFarki | null {
  const satirlar = metin.split('\n');
  const i = satirlar.findIndex((s) => /^[#\s*-]*on ?izlemeden fark\b/.test(sade(s)));
  if (i < 0) return null;
  const ilk = (satirlar[i] ?? '').replace(/^[^:]*:?/, '').replace(/\*/g, '').trim();
  if (/^yok\.?$/i.test(ilk)) return { yok: true, maddeler: [] };
  const maddeler: string[] = ilk ? [ilk] : [];
  for (const s of satirlar.slice(i + 1)) {
    if (!s.trim() || /^#/.test(s)) break;
    if (/^\s*[-*]|^\s*\d+[.)]/.test(s)) maddeler.push(s.replace(/^\s*(?:[-*]|\d+[.)])\s*/, '').trim());
  }
  return { yok: false, maddeler: maddeler.map((m) => ({ metin: m, sinif: farkSinifi(m) })) };
}

// D3 yalnız görünür değişiklikte: istemci ekranı ya da stil dosyası (test dışı).
export const arayuzDosyasiMi = (f: string): boolean => /^istemci\/src\/.*\.(tsx|css)$/.test(f) && !testDosyasiMi(f);

// 4252: ekranı değişen dilimin ön izlemesi çalışan uygulamadan çekilir (ekran-testleri/gercek-onizleme.spec.ts);
// DEVIR.md'de "Ön izleme kaynağı: gercek <main sha> ..." ya da ön izlemesi olmayan iş için "Ön izleme kaynağı: yok (<neden>)".
export const ONIZLEME_KAYNAGI_ANI = Date.parse('2026-12-07T05:35:00Z');

export type OnizlemeKaynagi = { tur: 'gercek'; main: string } | { tur: 'yok'; neden: string } | { tur: 'gecersiz'; metin: string };

export function onizlemeKaynagiOku(metin: string): OnizlemeKaynagi | null {
  const satir = metin.split('\n').find((s) => /^[#\s*-]*on ?izleme kayna[gk]i\s*:/.test(sade(s)));
  if (satir === undefined) return null;
  const deger = satir.slice(satir.indexOf(':') + 1).replace(/\*/g, '').trim();
  const gercek = /^ger[cç]ek\s+([0-9a-f]{7,40})\b/i.exec(deger);
  if (gercek?.[1] !== undefined) return { tur: 'gercek', main: gercek[1].toLowerCase() };
  const yok = /^yok\s*\((.*\S.*)\)\s*$/i.exec(deger);
  if (yok?.[1] !== undefined) return { tur: 'yok', neden: yok[1].trim() };
  return { tur: 'gecersiz', metin: deger };
}

// KURGU.md "Testler" bölümündeki test dosyaları (Test'in plan bakışı listesi, 4252); yalnız depo yoluyla yazılanlar (klasörsüz ad aranamaz).
export function planTestleriOku(kurgu: string): string[] {
  const satirlar = kurgu.split('\n');
  const i = satirlar.findIndex((s) => /^#+\s*testler\b/i.test(sade(s)));
  if (i < 0) return [];
  const bolum: string[] = [];
  for (const s of satirlar.slice(i + 1)) { if (/^#/.test(s)) break; bolum.push(s); }
  return [...new Set(bolum.join('\n').match(/[\w.-]+(?:\/[\w.-]+)+\.(?:test|spec)\.(?:tsx?|mjs)\b/g) ?? [])];
}

// İlk tur kapısı (14.12 kullanıcı yazısı): ilk turda resimsiz ya da bozmasız dönen dilimler bakışa gitmeden durur.
// Bu andan önce yazılmış yamalar uyarı alır; yürüyen teslim geri düşmez.
export const ILK_TUR_ANI = Date.parse('2026-12-14T18:00:00Z');

// Arayüz rol kartındaki beş ölçü (ekran-testleri/onizleme/adim.ts OLCULER, resim.spec.ts); dosya adı "<ölçü>-<adım>.png".
export const BES_OLCU = ['1280x1000', '1280x800', '768', '360', '360-130'] as const;

// Yazarlar ölçüyü adın başına, sonuna ya da klasör adına yazıyor ("360x740-130-x.png", "rol-768-a.png", "1280x800/x.png");
// yükseklikli dar ölçü (768x1000, 360x740) aynı genişlik sayılır. Rakam ya da x'e yapışık sayı ölçü değildir (kart no, 4360).
export function resimOlcusu(yol: string): (typeof BES_OLCU)[number] | null {
  const s = yol.toLowerCase();
  if (/(?<![\dx])360(?:x\d+)?-130(?!\d)/.test(s)) return '360-130';
  if (/(?<![\dx])1280x1000(?!\d)/.test(s)) return '1280x1000';
  if (/(?<![\dx])1280x800(?!\d)/.test(s)) return '1280x800';
  if (/(?<![\dx])768(?:x\d+)?(?![\dx])/.test(s)) return '768';
  if (/(?<![\dx])360(?:x\d+)?(?![\dx]|-130)/.test(s)) return '360';
  return null;
}

export const eksikOlculer = (resimler: readonly string[]): string[] => {
  const bulunan = new Set(resimler.map(resimOlcusu));
  return BES_OLCU.filter((o) => !bulunan.has(o));
};

// Dilim klasörünün adı: "D2", "d1", "4471-D1b".
export const dilimAdi = (klasorAdi: string): string | null => /(?:^|-)(d\d+[a-z]?)$/i.exec(klasorAdi)?.[1]?.toLowerCase() ?? null;

// KURGU "Testler" tablolarındaki T satırları: dilim sütunundan (yoksa üstteki başlıktaki D<n>) bu dilime düşenler.
// "D2" klasörü D2a..D2d satırlarını da taşır. "Bozunca düşmeli" sütunu "-" olan satır bozma beklemez.
export function kurguTestSatirlari(kurgu: string, dilim: string): string[] {
  const hedef = dilim.toLowerCase();
  const tutar = (d: string) => d === hedef || (d.startsWith(hedef) && /^[a-z]$/.test(d.slice(hedef.length)));
  const hucreler = (s: string) => s.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((h) => h.trim());
  const sonuc: string[] = [];
  let baslikDilimi: string | null = null;
  let dilimSutunu = -1;
  let bozmaSutunu = -1;
  for (const s of kurgu.split('\n')) {
    if (/^#/.test(s)) { baslikDilimi = /\b(D\d+[a-z]?)\b/i.exec(s)?.[1]?.toLowerCase() ?? null; continue; }
    if (!/^\s*\|/.test(s)) continue;
    const h = hucreler(s);
    if (/^no$/i.test(h[0] ?? '')) {
      dilimSutunu = h.findIndex((x) => /^dilim$/i.test(x));
      bozmaSutunu = h.findIndex((x) => /boz|d[uü][sş]me/i.test(x));
      continue;
    }
    const no = /^(T\d+[a-z]?)$/i.exec(h[0] ?? '')?.[1];
    if (no === undefined) continue;
    const dilimler = dilimSutunu >= 0 ? (h[dilimSutunu] ?? '').toLowerCase().match(/d\d+[a-z]?/g) ?? [] : baslikDilimi ? [baslikDilimi] : [];
    if (!dilimler.some(tutar)) continue;
    if (bozmaSutunu >= 0 && /^[-—–]?$/.test(h[bozmaSutunu] ?? '')) continue;
    sonuc.push(no.toUpperCase());
  }
  return [...new Set(sonuc)];
}

// DEVIR.md'de bozma kaydı: T numarasını ve "bozma" (bozuldu, bozunca) ya da "kapsam dışı: <neden>" sözünü taşıyan satır.
// "T4-T8" aralığı açılır. Örnek: "- Bozma T4: <ne bozuldu> -> <düşen test>", "- T15 kapsam dışı: D7'de".
export function bozmaKayitlari(devir: string): Set<string> {
  const kayit = new Set<string>();
  for (const s of devir.split('\n')) {
    const d = sade(s);
    if (!/boz(?:ma|ul|un)|kapsam disi\s*:\s*\S/.test(d)) continue;
    for (const m of s.matchAll(/\bT(\d+)\s*[-–]\s*T?(\d+)\b/gi)) {
      for (let i = Number(m[1]); i <= Number(m[2]) && i - Number(m[1]) < 100; i++) kayit.add(`T${String(i)}`);
    }
    for (const m of s.matchAll(/\bT(\d+[a-z]?)\b/gi)) kayit.add(`T${(m[1] ?? '').toUpperCase()}`);
  }
  return kayit;
}

// Hızlı şerit (4505 P6): veriye, yetkiye, göçe, sorguya, paylaşılana ve ortak noktaya dokunmayan küçük iş tek bakışla
// (Test) trene gider. Sınıf yamadan çıkar, yazarın beyanından değil: beyan "hızlı" araç "tam" derse kapı kırmızıdır.
export const HIZLI_SERIT_SATIR = 300;

export type Serit = { tur: 'hizli' } | { tur: 'tam'; nedenler: string[] };

// Test, ekran testi ve belge satırı iş büyüklüğüne sayılmaz.
const uruneSayilmaz = (f: string): boolean => testDosyasiMi(f) || /^ekran-testleri\//.test(f) || /\.md$/.test(f);

export function seritSinifi(g: { dosyalar: readonly string[]; ayrintilar: readonly YamaAyrintisi[]; yetkiKapilari: readonly string[]; ortak: readonly string[]; yeniEkran?: readonly string[] }): Serit {
  const n: string[] = [];
  const ekle = (ad: string, liste: readonly string[]) => { if (liste.length) n.push(`${ad}: ${liste.slice(0, 3).join(', ')}${liste.length > 3 ? ' …' : ''}`); };
  const urun = g.dosyalar.filter((f) => !uruneSayilmaz(f));
  const goc = urun.filter((f) => /^sunucu\/gocler\//.test(f));
  const sorgu = urun.filter((f) => /(^|\/)sorgular\.ts$/.test(f));
  ekle('göç', goc);
  ekle('sorgu', sorgu);
  ekle('veri', urun.filter((f) => /^sunucu\//.test(f) && !goc.includes(f) && !sorgu.includes(f)));
  ekle('yetki', [...new Set([...urun.filter((f) => /islem|yetki/.test(f)), ...g.yetkiKapilari])].sort());
  ekle('paylaşılan', urun.filter((f) => /^paylasilan\//.test(f)));
  ekle('ortak nokta', g.ortak.filter((f) => !/^paylasilan\//.test(f) && !/^sunucu\/gocler\//.test(f)));
  ekle('yeni ekran', g.yeniEkran ?? []);
  let satir = 0;
  for (const a of g.ayrintilar) for (const [f, d] of a.satirlar) if (!uruneSayilmaz(f)) satir += d.eklenen.length + d.silinen.length;
  if (satir > HIZLI_SERIT_SATIR) n.push(`büyük: test dışı ${String(satir)} satır > ${String(HIZLI_SERIT_SATIR)}`);
  return n.length ? { tur: 'tam', nedenler: n } : { tur: 'hizli' };
}

// DEVIR.md "Serit: hizli" ya da "Şerit: tam" satırı; yoksa null.
export function seritBeyaniOku(metin: string): 'hizli' | 'tam' | null {
  for (const s of metin.split('\n')) {
    const m = /^[#\s*-]*serit\s*:\s*(hizli|tam)\b/.exec(sade(s).replace(/ı/g, 'i'));
    if (m?.[1] === 'hizli' || m?.[1] === 'tam') return m[1];
  }
  return null;
}

export interface KontrolGirdisi {
  dosyalar: string[];
  yamaTarihi: number | null;
  komsular: Komsu[];
  testSatirlari: string[];
  vtModuller: string[];
  komsuMuafSatirlari: string[];
  yetkiKapilari: string[];
  yetkisizTestler: string[];
  yetkiMuaf: boolean;
  onizlemeFarki: OnizlemeFarki | null;
  // Verilmezse koşmaz (eski birim testleri); null: DEVIR.md'de satır yok.
  onizlemeKaynagi?: OnizlemeKaynagi | null;
  // KURGU "Testler"de olup ne yamada ne ana dalda bulunan test dosyaları; verilmezse koşmaz.
  planTestiEksik?: string[];
  // Ekran değişen dilimde teslim resminde bulunmayan ölçüler; verilmezse koşmaz.
  resimEksik?: string[];
  // KURGU "Testler"de bu dilime düşüp DEVIR.md'de bozma kaydı olmayan T satırları; verilmezse koşmaz.
  bozmaEksik?: string[];
}

export interface KontrolBulgusu { duzey: 'kirmizi' | 'uyari'; etiket: string; mesaj: string }

export function kontrolEt(g: KontrolGirdisi): KontrolBulgusu[] {
  const b: KontrolBulgusu[] = [];
  const gecis = g.yamaTarihi !== null && g.yamaTarihi < GECIS_ANI;
  const kirmizi = (etiket: string, mesaj: string) => b.push(gecis
    ? { duzey: 'uyari', etiket, mesaj: `${mesaj} (geçiş: yama 3041 a'dan önce yazılmış, uyarı)` }
    : { duzey: 'kirmizi', etiket, mesaj });

  for (const k of g.komsular) {
    if (modulKosuldu(k.modul, g.testSatirlari, g.vtModuller)) continue;
    // 4243: komşunun testi kapı değildir; PR'da CI ithal grafiğiyle etkilenen testleri koşar. Uyarı bakışa bilgi verir.
    if (muafMi(k.modul, g.komsuMuafSatirlari)) b.push({ duzey: 'uyari', etiket: 'komsu-test', mesaj: `${k.modul} testi koşulmadı, DEVIR.md'de gerekçesi var (${k.neden})` });
    else b.push({ duzey: 'uyari', etiket: 'komsu-test', mesaj: `${k.modul} modülü değişen dosyayı ithal ediyor (${k.neden}); testi PR'da CI'da koşar (yerelde: npm run test:modul -- ${k.modul})` });
  }

  if (g.yetkiKapilari.length && !g.yetkisizTestler.length) {
    const mesaj = `yetkiye bağlı gösterim değişti (${g.yetkiKapilari.join(', ')}), yetkisiz hesapla (test.use({ hesap: 'ornek.<yönetici olmayan>' })) ekran testi değişikliği yok`;
    if (g.yetkiMuaf) b.push({ duzey: 'uyari', etiket: 'yetkisiz-test', mesaj: `${mesaj}; DEVIR.md'de "Yetki düğmesi değişmedi:" gerekçesi var` });
    else kirmizi('yetkisiz-test', mesaj);
  }

  if (g.dosyalar.some(arayuzDosyasiMi)) {
    const f = g.onizlemeFarki;
    if (!f) kirmizi('onizleme-farki', 'ekran değişiyor ama DEVIR.md\'de "Ön izlemeden fark:" satırı yok (fark yoksa "Ön izlemeden fark: yok")');
    else if (!f.yok && f.maddeler.length === 0) kirmizi('onizleme-farki', '"Ön izlemeden fark:" altında madde yok; fark yoksa "yok" yazılır');
    else {
      const sinifsiz = f.maddeler.filter((m) => m.sinif === null);
      if (sinifsiz.length) kirmizi('onizleme-farki', `sınıfsız fark (sonuna "kartta var", "3020 a" ya da "kart ister"): ${sinifsiz.map((m) => m.metin).join(' | ')}`);
      const kartIster = f.maddeler.filter((m) => m.sinif === 'kart-ister');
      if (kartIster.length) kirmizi('onizleme-farki', `yeni kart gelmeden birleşmez: ${kartIster.map((m) => m.metin).join(' | ')}`);
    }
    if (g.onizlemeKaynagi !== undefined) {
      const once = g.yamaTarihi !== null && g.yamaTarihi < ONIZLEME_KAYNAGI_ANI;
      const kaynakBulgusu = (mesaj: string) => b.push(once
        ? { duzey: 'uyari', etiket: 'onizleme-kaynagi', mesaj: `${mesaj} (geçiş: yama 4252 a'dan önce yazılmış, uyarı)` }
        : { duzey: 'kirmizi', etiket: 'onizleme-kaynagi', mesaj });
      const s = g.onizlemeKaynagi;
      if (s === null) kaynakBulgusu('ekran değişiyor ama DEVIR.md\'de "Ön izleme kaynağı: gercek <main sha> prototip.diff <sha256>" satırı yok (ön izlemesi olmayan işte "Ön izleme kaynağı: yok (<neden>)")');
      else if (s.tur === 'gecersiz') kaynakBulgusu(`"Ön izleme kaynağı:" "gercek <main sha>" ya da "yok (<neden>)" olmalı: ${s.metin}`);
    }
  }
  const ilkTur = (etiket: string, mesaj: string) => b.push(g.yamaTarihi !== null && g.yamaTarihi < ILK_TUR_ANI
    ? { duzey: 'uyari', etiket, mesaj: `${mesaj} (geçiş: yama ilk tur kapısından önce yazılmış, uyarı)` }
    : { duzey: 'kirmizi', etiket, mesaj });
  if (g.resimEksik?.length && g.dosyalar.some(arayuzDosyasiMi)) {
    ilkTur('resim', `ekran değişiyor, teslim resminde ölçü eksik: ${g.resimEksik.join(', ')} (klasörde resim/ altında "<ölçü>-<adım>.png"; ölçüler ${BES_OLCU.join(', ')})`);
  }
  if (g.bozmaEksik?.length) {
    ilkTur('bozma', `KURGU "Testler"deki satırın DEVIR.md'de bozma kaydı yok: ${g.bozmaEksik.join(', ')} (satır başına "- Bozma T<n>: <ne bozuldu> -> <düşen test>" ya da "- T<n> kapsam dışı: <neden>")`);
  }
  // Test'in planda beklediği test henüz yoksa bakışa bilgi: dilim dağılımı bilinmediği için kırmızı değil (4252).
  if (g.planTestiEksik?.length) b.push({ duzey: 'uyari', etiket: 'plan-testi', mesaj: `KURGU "Testler"deki test ne bu yamada ne ana dalda: ${g.planTestiEksik.join(', ')}` });
  return b;
}
