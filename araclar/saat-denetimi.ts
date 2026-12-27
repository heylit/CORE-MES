import { readFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type ts from 'typescript';

// Saate bağlı test yasağı (02.12 kullanıcı kararı, kart 4155): test, gerçek saatten bir iş anı ya da takvim değeri türetmez.
// Gece yarısı, mesai sınırı ya da hafta sonu geçince kırılan testler ana dalı tıkıyordu. Bu denetim saatin bir iş değerine
// dönüştüğü kalıpları yakalar; benzersiz ad, geçen süre ve "önce/sonra" aralığı gibi saatten bağımsız kullanımlara karışmaz.
//
// Yakalanan kalıplar (yorum dışı satırda):
//   - argümansız `new Date()` (o anın kendisi bir iş değeri olur: olay zamanı, kayıt anı)
//   - `new Date(Date.now() ...)` ve `new Date(<Date.now()'tan atanan ad> ...)` (şimdiye göre an)
//   - `Temporal.Now`
//   - `Date.now()` ile birlikte takvim işlemi: toISOString, getHours/getDay..., setHours..., toLocale*, tesisGunu/tesisSaati
// Geçerli sayılan:
//   - satırın testinde, grubunun hazırlığında ya da dosya düzeyinde saat bir ana sabitleniyorsa (vi.setSystemTime, useFakeTimers({ now }), mock.timers.enable({ now }),
//     page.clock.install({ time }) / setFixedTime / setSystemTime, planlama saatiSabitle); sabitleme argümanı gerçek saatse sayılmaz
//   - an gelecek bir tesis gününün belirli saatine bağlanıyorsa (tesisGunBasi(tesisGunu(Date.now() + n gün)) + saat): sunucu saati
//     sabitlenemeyen ekran testinde yol budur; bugüne bağlanan an (ofsetsiz) yakalanır
//   - satırda ya da hemen üstünde `saat-serbest: <neden>` yorumu (neden boş olamaz)

export interface SaatIhlali { dosya: string; satir: number; mesaj: string }

export const SAAT_TEST_KLASORLERI = ['sunucu', 'paylasilan', 'istemci', 'araclar', 'ekran-testleri'];
export const saatTestDosyasiMi = (dosya: string): boolean => /\.(test|spec)\.tsx?$/.test(dosya) && !dosya.split('/').includes('node_modules');

const GERCEK_AN = /\bnew\s+Date\s*\(\s*\)|\bDate\.now\s*\(\s*\)|\bTemporal\.Now\b/;
const ARGUMANSIZ_DATE = /\bnew\s+Date\s*\(\s*\)/;
const SIMDIYE_GORE_DATE = /\bnew\s+Date\s*\(\s*Date\.now\s*\(\s*\)/;
const TEMPORAL = /\bTemporal\.Now\b/;
const TAKVIM_ISLEMI = /\.(?:toISOString|toJSON|toDateString|toTimeString|toLocale\w*|get(?:UTC)?(?:FullYear|Month|Date|Day|Hours|Minutes)|set(?:UTC)?(?:FullYear|Month|Date|Hours|Minutes))\s*\(|\btesis(?:Gunu|Saati)\s*\(/;
// "Şimdi" adı: `const an = Date.now()` ya da ofsetli `const an = Date.now() + 3_600_000` (yeniden atama da sayılır).
const SIMDI_ATAMASI = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*Date\.now\s*\(\s*\)\s*(?:[-+][^;]*)?;?\s*$|^\s*([A-Za-z_$][\w$]*)\s*=\s*Date\.now\s*\(\s*\)\s*(?:[-+][^;]*)?;?\s*$/;
// Gelecek güne bağlanan an: tesisGunBasi(tesisGunu(<şimdi> + n gün)) + saat. Bugüne bağlanan (ofsetsiz) an akşam geçmişte kalır, sayılmaz.
const GELECEK_GUNE_BAGLI = /\btesisGunBasi\s*\(\s*tesisGunu\s*\(\s*(?:Date\.now\s*\(\s*\)|[A-Za-z_$][\w$]*)\s*\+\s*(?:\d+\s*\*\s*)?(?:86_?400_?000|GUN\b|24\s*\*\s*(?:60\s*\*\s*60\s*\*\s*1000|3_?600_?000))/;
// Sabitleme: saat belirli bir ana kurulur; hangi satırları kapsadığına sabitKapsam bakar.
const SABITLEME = /\bvi\.setSystemTime\s*\(|useFakeTimers\s*\(\s*\{[^}]*\bnow\s*:|mock\.timers\.(?:enable\s*\(\s*\{[^}]*\bnow\s*:|setTime\s*\()|\.clock\.(?:install\s*\(\s*\{[^}]*\btime\s*:|setFixedTime\s*\(|setSystemTime\s*\()|\bsaatiSabitle\s*\(/;
const SABITLEME_SATIRI = /\bvi\.setSystemTime\s*\(|useFakeTimers\s*\(|mock\.timers\.(?:enable|setTime)\s*\(|\.clock\.(?:install|setFixedTime|setSystemTime)\s*\(/;
const SABITLEYEN_CAGRI = /\b(?:setSystemTime|useFakeTimers|timers\.enable|timers\.setTime|clock\.install|setFixedTime|saatiSabitle)$/;
const SERBEST = /saat-serbest\s*:\s*\S/;

const yorumMu = (satir: string): boolean => /^\s*(?:\/\/|\/\*|\*)/.test(satir);

export const SAAT_IHLALI_ACIKLAMASI = 'test gerçek saatten iş anı ya da takvim değeri türetiyor; saati sabitle (vi.setSystemTime, mock.timers.enable({ now }), page.clock) ya da sabit tarih kullan; saatten bağımsızsa satıra "// saat-serbest: <neden>" yaz';

interface DosyaBilgisi { sabit: boolean; sabitAn: boolean; adDeseni: RegExp | null; adTakvim: RegExp | null }

function dosyaBilgisi(satirlar: readonly string[]): DosyaBilgisi {
  const sabit = satirlar.some((s) => !yorumMu(s) && SABITLEME.test(s));
  // Gerçek saat okumadan sabit bir ana kurulum var mı: varsa sonraki `setSystemTime(Date.now() + n)` sahte saati ilerletir.
  const sabitAn = satirlar.some((s) => {
    const yer = s.search(SABITLEME_SATIRI);
    return !yorumMu(s) && SABITLEME.test(s) && yer >= 0 && !GERCEK_AN.test(s.slice(yer));
  });
  const adlar = new Set<string>();
  for (const s of satirlar) {
    const m = SIMDI_ATAMASI.exec(s);
    const ad = m?.[1] ?? m?.[2];
    if (ad) adlar.add(ad);
  }
  const adGrubu = [...adlar].map((a) => a.replace(/\$/g, '\\$')).join('|');
  const adDeseni = adlar.size ? new RegExp(`\\bnew\\s+Date\\s*\\(\\s*(?:${adGrubu})\\b`) : null;
  // Ad takvim işlemine verilir: tesisGunu(simdi), tesisSaati(an + 60_000).
  const adTakvim = adlar.size ? new RegExp(`\\btesis(?:Gunu|Saati)\\s*\\(\\s*(?:${adGrubu})\\b`) : null;
  return { sabit, sabitAn, adDeseni, adTakvim };
}

function satirIhlali(satir: string, onceki: string, b: DosyaBilgisi): string | null {
  if (yorumMu(satir) || SERBEST.test(satir) || SERBEST.test(onceki)) return null;
  // Tek ve çift tırnaklı metin boşaltılır (SQL, örnek metin); şablon metni kalır, `${Date.now()}` kodu taşır.
  const kod = satir.replace(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"/g, "''").replace(/\/\/.*$/, '');
  // Sabitleme satırının kendisi gerçek saatle kuruluyorsa saat sabitlenmiş sayılmaz (gün yine değişir).
  const yer = kod.search(SABITLEME_SATIRI);
  if (yer >= 0 && !b.sabitAn && GERCEK_AN.test(kod.slice(yer))) return 'saat gerçek saatten sabitleniyor; sabit bir an ver (ör. Date.parse(\'2026-03-04T10:00:00+03:00\'))';
  if (b.sabit) return null;
  // Tesis gününün belirli saatine bağlanan an (ör. yarın 10:00) gece yarısı ya da mesai sınırına düşmez.
  if (GELECEK_GUNE_BAGLI.test(kod)) return null;
  const riskli = ARGUMANSIZ_DATE.test(kod) || SIMDIYE_GORE_DATE.test(kod) || TEMPORAL.test(kod) ||
    (/\bDate\.now\s*\(\s*\)/.test(kod) && TAKVIM_ISLEMI.test(kod)) || (b.adDeseni !== null && b.adDeseni.test(kod)) ||
    (b.adTakvim !== null && b.adTakvim.test(kod));
  return riskli ? SAAT_IHLALI_ACIKLAMASI : null;
}

interface SabitKapsam { araliklar: [number, number][]; kod: string[] }

// Sabitlemenin geçerli olduğu satırlar: test içindeyse o test, hazırlık bloğundaysa saran grup, grup yoksa bütün dosya.
// Şablon metni boşaltılır, `${...}` içi kalır: örnek kod taşıyan metin saat okumaz.
// `typescript` yalnız sabit saatli dosyada açıkta satır varsa yüklenir; denetim onsuz kopyalanan depoda da koşar.
function sabitKapsam(dosya: string, icerik: string, sabitAn: boolean): SabitKapsam {
  const derleyici = createRequire(import.meta.url)('typescript') as typeof ts;
  const kaynak = derleyici.createSourceFile(dosya, icerik, derleyici.ScriptTarget.Latest, true, dosya.endsWith('x') ? derleyici.ScriptKind.TSX : derleyici.ScriptKind.TS);
  const satirNo = (yer: number): number => kaynak.getLineAndCharacterOfPosition(yer).line + 1;
  const araliklar: [number, number][] = [];
  const metinler: [number, number][] = [];
  const gez = (dugum: ts.Node, saran: ts.Node | null): void => {
    let ic = saran;
    if (derleyici.isCallExpression(dugum)) {
      const ad = dugum.expression.getText(kaynak);
      if (/^(?:test|it|describe)\b/.test(ad) && !/\.(?:before|after)(?:Each|All)?$/.test(ad)) ic = dugum;
      if (SABITLEYEN_CAGRI.test(ad)) {
        const metin = dugum.getText(kaynak);
        // Gerçek saatle kurulum kapsam saymaz; dosyada başka kurulum yoksa kendi satırı zaten ihlaldir, altındakiler yinelenmez.
        if (SABITLEME.test(metin) && !(sabitAn && GERCEK_AN.test(metin))) araliklar.push(saran ? [satirNo(saran.getStart(kaynak)), satirNo(saran.end)] : [1, Number.POSITIVE_INFINITY]);
      }
    }
    if (derleyici.isTemplateLiteralToken(dugum)) metinler.push([dugum.getStart(kaynak), dugum.end]);
    derleyici.forEachChild(dugum, (c) => { gez(c, ic); });
  };
  gez(kaynak, null);
  let kod = '';
  let yer = 0;
  for (const [bas, son] of metinler) {
    kod += icerik.slice(yer, bas) + icerik.slice(bas, son).replace(/[^\r\n]/g, ' ');
    yer = son;
  }
  return { araliklar, kod: (kod + icerik.slice(yer)).split(/\r?\n/) };
}

export function saatIhlalleri(dosya: string, icerik: string): SaatIhlali[] {
  if (!saatTestDosyasiMi(dosya)) return [];
  const satirlar = icerik.split(/\r?\n/);
  const b = dosyaBilgisi(satirlar);
  const acikBilgi = { ...b, sabit: false };
  const ihlaller: SaatIhlali[] = [];
  let kapsam: SabitKapsam | null = null;
  satirlar.forEach((satir, i) => {
    const no = i + 1;
    const onceki = satirlar[i - 1] ?? '';
    let mesaj = satirIhlali(satir, onceki, b);
    if (!mesaj && b.sabit && satirIhlali(satir, onceki, acikBilgi)) {
      kapsam ??= sabitKapsam(dosya, icerik, b.sabitAn);
      if (!kapsam.araliklar.some(([bas, son]) => no >= bas && no <= son)) mesaj = satirIhlali(kapsam.kod[i] ?? '', onceki, acikBilgi);
    }
    if (mesaj) ihlaller.push({ dosya, satir: no, mesaj });
  });
  return ihlaller;
}

export interface YamaSatiri { no: number; metin: string; eklendi: boolean }

// Yamanın her dosyası için görünen satırlar (bağlam ve eklenen), yeni dosyadaki numarasıyla.
export function yamaSatirlari(yama: string): Map<string, YamaSatiri[]> {
  const sonuc = new Map<string, YamaSatiri[]>();
  let dosya: string | null = null;
  let no = 0;
  for (const satir of yama.split('\n')) {
    if (satir.startsWith('diff --git ')) { dosya = null; continue; }
    const d = /^\+\+\+ (?:b\/(.+)|\/dev\/null)$/.exec(satir);
    if (d) { dosya = d[1] ?? null; continue; }
    if (satir.startsWith('--- ')) continue;
    const h = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(satir);
    if (h) { no = Number(h[1]); continue; }
    if (!dosya || !(satir.startsWith('+') || satir.startsWith(' '))) continue;
    const liste = sonuc.get(dosya) ?? [];
    liste.push({ no, metin: satir.slice(1), eklendi: satir.startsWith('+') });
    sonuc.set(dosya, liste);
    no += 1;
  }
  return sonuc;
}

// Yamadan sonra dosyanın bütün hali; bağlam ana daldaki halle uyuşmuyorsa null.
function yamaliHal(hal: string | null, yama: string, dosya: string): string | null {
  const eski = hal === null ? [] : hal.split(/\r?\n/);
  const yeni: string[] = [];
  let sira = 0;
  let bu = false;
  // Parçada kalan eski ve yeni satır sayısı: `git format-patch` imzası ("-- ") son parçanın silinen satırı sanılmasın.
  let kalanEski = 0;
  let kalanYeni = 0;
  for (const ham of yama.split('\n')) {
    const satir = ham.replace(/\r$/, '');
    const parcada = kalanEski > 0 || kalanYeni > 0;
    if (!parcada && satir.startsWith('diff --git ')) { bu = false; continue; }
    if (!parcada && satir.startsWith('+++ ')) { bu = satir === `+++ b/${dosya}`; continue; }
    const h = parcada ? null : /^@@ -(\d+)(?:,(\d+))? \+\d+(?:,(\d+))? @@/.exec(satir);
    if (h && bu) {
      kalanEski = Number(h[2] ?? 1);
      kalanYeni = Number(h[3] ?? 1);
      // `-n,0`: satır silinmez, n. satırdan sonraya eklenir.
      const bas = kalanEski === 0 ? Number(h[1]) : Number(h[1]) - 1;
      yeni.push(...eski.slice(sira, bas));
      sira = bas;
      continue;
    }
    if (!parcada) continue;
    if (satir.startsWith('+')) { yeni.push(satir.slice(1)); kalanYeni -= 1; }
    else if (satir.startsWith(' ') || satir.startsWith('-')) {
      if (eski[sira] !== satir.slice(1)) return null;
      if (satir.startsWith(' ')) { yeni.push(satir.slice(1)); kalanYeni -= 1; }
      sira += 1;
      kalanEski -= 1;
    }
  }
  return [...yeni, ...eski.slice(sira)].join('\n');
}

// Teslimde yalnız yamanın eklediği satırlar denetlenir; saat sabitlemesinin kapsamı yamadan sonraki bütün dosyadan okunur.
// Yama ana daldaki hale oturmuyorsa (taban geride, dosya taşınmış) dosya düzeyindeki bilgi ana daldaki hal ile yamanın eklediği
// satırların birleşimidir: bu yol iyimser kalır, kalanı CI'daki depo denetimi yakalar.
export function yamaSaatIhlalleri(yamalar: readonly string[], anaDalHali: (dosya: string) => string | null): SaatIhlali[] {
  const ihlaller: SaatIhlali[] = [];
  const haller = new Map<string, string | null>();
  for (const yama of yamalar) {
    for (const [dosya, satirlar] of yamaSatirlari(yama)) {
      if (!saatTestDosyasiMi(dosya)) continue;
      const onceki = haller.has(dosya) ? haller.get(dosya) ?? null : anaDalHali(dosya);
      const hal = yamaliHal(onceki, yama, dosya);
      if (hal !== null) {
        haller.set(dosya, hal);
        const eklenen = new Set(satirlar.filter((s) => s.eklendi).map((s) => s.no));
        ihlaller.push(...saatIhlalleri(dosya, hal).filter((i) => eklenen.has(i.satir)));
        continue;
      }
      const b = dosyaBilgisi([...(onceki ?? '').split(/\r?\n/), ...satirlar.map((s) => s.metin)]);
      satirlar.forEach((s, i) => {
        if (!s.eklendi) return;
        const ust = satirlar[i - 1];
        const mesaj = satirIhlali(s.metin, ust && ust.no === s.no - 1 ? ust.metin : '', b);
        if (mesaj) ihlaller.push({ dosya, satir: s.no, mesaj });
      });
    }
  }
  return ihlaller;
}

async function topla(kok: string, goreli: string, dosyalar: string[]): Promise<void> {
  const { readdir } = await import('node:fs/promises');
  for (const g of await readdir(join(kok, goreli), { withFileTypes: true })) {
    if (g.name === 'node_modules' || g.name === 'dist' || g.name.startsWith('.')) continue;
    const yol = `${goreli}/${g.name}`;
    if (g.isDirectory()) await topla(kok, yol, dosyalar);
    else if (saatTestDosyasiMi(yol)) dosyalar.push(yol);
  }
}

export async function depoSaatDenetimi(kok: string): Promise<{ dosyaSayisi: number; ihlaller: SaatIhlali[] }> {
  const dosyalar: string[] = [];
  for (const k of SAAT_TEST_KLASORLERI) if (existsSync(join(kok, k))) await topla(kok, k, dosyalar);
  dosyalar.sort();
  const ihlaller: SaatIhlali[] = [];
  for (const d of dosyalar) ihlaller.push(...saatIhlalleri(d, await readFile(join(kok, d), 'utf8')));
  return { dosyaSayisi: dosyalar.length, ihlaller };
}

// Ana daldaki eski ihlaller (4155 öncesi) dosya başına sayıyla borçtur: CI yeni ihlali ve borcu aşan dosyayı durdurur.
// Borç yalnız azalır; düzeltilen dosya listede kalsa bile kırmızı değildir (liste araclar/ altındadır, her düzeltmede onay istemesin).
export const SAAT_BORCU_DOSYASI = 'araclar/saat-borcu.json';

export function borcaGore(ihlaller: readonly SaatIhlali[], borc: Readonly<Record<string, number>>): { yeni: SaatIhlali[]; borclu: number; azalan: string[] } {
  const dosyaBasina = new Map<string, SaatIhlali[]>();
  for (const i of ihlaller) dosyaBasina.set(i.dosya, [...(dosyaBasina.get(i.dosya) ?? []), i]);
  const yeni: SaatIhlali[] = [];
  let borclu = 0;
  for (const [dosya, liste] of dosyaBasina) {
    const izin = borc[dosya] ?? 0;
    if (liste.length > izin) yeni.push(...liste.map((i) => ({ ...i, mesaj: `${i.mesaj}${izin ? ` (dosyanın borcu ${String(izin)}, şimdi ${String(liste.length)})` : ''}` })));
    else borclu += liste.length;
  }
  const azalan = Object.entries(borc).filter(([d, n]) => (dosyaBasina.get(d)?.length ?? 0) < n).map(([d]) => d).sort();
  return { yeni, borclu, azalan };
}

export function borcOku(kok: string): Record<string, number> {
  const yol = join(kok, SAAT_BORCU_DOSYASI);
  if (!existsSync(yol)) return {};
  const veri = JSON.parse(readFileSync(yol, 'utf8')) as unknown;
  if (typeof veri !== 'object' || veri === null || Array.isArray(veri)) throw new Error(`${SAAT_BORCU_DOSYASI} nesne olmalı`);
  const borc: Record<string, number> = {};
  for (const [d, n] of Object.entries(veri)) {
    if (d.startsWith('$')) continue;
    if (!Number.isInteger(n) || (n as number) < 1) throw new Error(`${SAAT_BORCU_DOSYASI}: ${d} için pozitif tam sayı olmalı`);
    borc[d] = n as number;
  }
  return borc;
}
