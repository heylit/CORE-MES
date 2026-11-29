import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';

// Koruma kuralları (3851 a): CLAUDE.md'deki kırmızı çizgilerin araçla denetlenebilen kısmı. Aynı kurallar iki yerde koşar:
// Claude Code PreToolUse kancası (araclar/koruma-kancasi.ts; yalnız depoda açılan yerel oturum yükler, bulut oturumu yüklemez)
// ve çekme isteği denetimi (araclar/koruma-denetimi.ts). Kanca kartı bilemez: korumalı yolda sorar, kart CI'da aranır.
// Müşteri, tedarikçi, kişi adı ve parça no desenle ayrılamaz; onlar denetçide kalır.

export type Sonuc = 'izin' | 'sor' | 'engel';
export type Kural = 'K1' | 'K2' | 'K3' | 'K4';
export interface Karar { sonuc: Sonuc; kural?: Kural; gerekce?: string }
export interface KancaGirdisi { hook_event_name?: string; tool_name?: string; tool_input?: Record<string, unknown>; cwd?: string; dal?: string }
export interface IzinSatiri { dosya: string; kural: 'K4'; kart: string; neden: string }
export interface Bulgu { tur: string; deger: string }

export const KOK = join(import.meta.dirname, '..');
export const IZIN_DOSYASI = join(KOK, 'araclar', 'koruma-izin.json');

const IZIN: Karar = { sonuc: 'izin' };

// --- K3: korumalı yollar ---------------------------------------------------------------------------------------------

const KORUMALI = [/^CLAUDE\.md$/, /^\.claude\//, /^\.github\//, /^araclar\//, /^belgeler\/adr\//];

export function korumaliMi(yol: string): boolean {
  return KORUMALI.some((d) => d.test(yol));
}

// Araç yolu mutlak gelebilir; proje kökü biliniyorsa ona göre, bilinmiyorsa yoldaki bölümlere bakılır (şüphede korunur).
export function projeYolu(yol: string, kok?: string): string | null {
  const duz = yol.replace(/\\/g, '/');
  if (kok !== undefined && isAbsolute(yol)) {
    const goreli = relative(kok, yol).replace(/\\/g, '/');
    return goreli.startsWith('../') || goreli === '..' || isAbsolute(goreli) ? null : goreli;
  }
  if (!duz.startsWith('/') && !/^[A-Za-z]:\//.test(duz)) return duz.replace(/^\.\//, '');
  const parca = /\/(CLAUDE\.md|\.claude\/.*|\.github\/.*|araclar\/.*|belgeler\/adr\/.*)$/.exec(duz);
  return parca?.[1] ?? duz;
}

// --- K4: gerçek veri desenleri ---------------------------------------------------------------------------------------

const EPOSTA = /[A-Za-z0-9._%+-]+@((?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,})(?![A-Za-z0-9-])/g;
const IBAN = /\bTR\d{2}(?:[ ]?\d{4}){5}[ ]?\d{2}\b/g;
const TCKN = /(?<![\d.])[1-9]\d{10}(?![\d.])/g;
const TELEFON = /(?<![\d+])(?:\+90[ -]?|0)5\d{2}[ -]?\d{3}[ -]?\d{2}[ -]?\d{2}(?!\d)/g;
const IPV4 = /(?<![\d.])(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?![\d.])/g;
const OZEL_ANAHTAR = /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----/g;
const PAROLA = /\b(?:parola|sifre|şifre|password|passwd|secret|api[_-]?key)\b["']?\s*[:=]\s*(["'`])([^"'`\s]{8,})\1/gi;

// Uydurma ve belge alan adları (RFC 2606, 6761) ile ORN- örnekleri.
const ORNEK_ALAN = /(^|\.)(example\.(com|org|net)|[a-z0-9-]*\.?(example|test|invalid|local|localhost))$|^orn-|\.orn-/i;
const ORNEK_KISI = /^(noreply|no-reply|git)$/i;
const ORNEK_DEGER = /test|deneme|ornek|örnek|orn-|sahte|example|placeholder|degistir|xxxx|parola|sifre|şifre|password|^\$\{|^<|process\.env/i;

// Testlerin yerleşik uydurma değerleri (10000000146, 0500 000 00 00, TR20 0000 ...) sıfırla dolu ya da sıralıdır; gerçek
// numara böyle değildir. Sıfır sayısı eşiği bu kalıpları ayırır, gerçeğe benzeyen değeri geçirmez.
const sifir = (s: string): number => (s.match(/0/g) ?? []).length;
const uydurmaTckn = (s: string): boolean => sifir(s) >= 6 || s.startsWith('123456789');
const uydurmaTelefon = (s: string): boolean => sifir(s.replace(/\D/g, '').slice(-7)) >= 4;
const uydurmaIban = (s: string): boolean => sifir(s.replace(/\D/g, '').slice(2)) >= 16;

function tcknMi(s: string): boolean {
  const r = [...s].map(Number);
  const h = (i: number): number => r[i] ?? 0;
  const tek = h(0) + h(2) + h(4) + h(6) + h(8);
  const cift = h(1) + h(3) + h(5) + h(7);
  return (((tek * 7 - cift) % 10) + 10) % 10 === h(9) && r.slice(0, 10).reduce((a, b) => a + b, 0) % 10 === h(10);
}

function ibanMi(s: string): boolean {
  const d = s.replace(/ /g, '');
  const tasinmis = `${d.slice(4)}2927${d.slice(2, 4)}`; // T=29, R=27
  let kalan = 0;
  for (const c of tasinmis) kalan = (kalan * 10 + Number(c)) % 97;
  return kalan === 1;
}

// Kurum içi, döngü, belge ve özel kullanım aralıkları gerçek dış adres sayılmaz.
function disIpMi(o: number[]): boolean {
  if (o.some((x) => x > 255)) return false;
  // Madde ve sürüm numarası (8.5.1.2, 6.4.2.2) adres değildir; tek haneli dörtlü adres olarak kullanılmaz.
  if (o.every((x) => x < 10)) return false;
  const [a = 0, b = 0, c = 0] = o;
  if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
  if (a === 169 && b === 254) return false;
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 168) return false;
  if (a === 100 && b >= 64 && b <= 127) return false;
  if ((a === 192 && b === 0 && c === 2) || (a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113)) return false;
  if (a === 198 && (b === 18 || b === 19)) return false;
  return true;
}

export function gercekVeriBul(metin: string): Bulgu[] {
  const bulgular: Bulgu[] = [];
  for (const m of metin.matchAll(EPOSTA)) {
    const [kisi] = m[0].split('@');
    if (!ORNEK_KISI.test(kisi ?? '') && !ORNEK_ALAN.test(m[1] ?? '')) bulgular.push({ tur: 'e-posta', deger: m[0] });
  }
  for (const m of metin.matchAll(IBAN)) if (ibanMi(m[0]) && !uydurmaIban(m[0])) bulgular.push({ tur: 'IBAN', deger: m[0] });
  for (const m of metin.matchAll(TCKN)) if (tcknMi(m[0]) && !uydurmaTckn(m[0])) bulgular.push({ tur: 'TC kimlik no', deger: m[0] });
  for (const m of metin.matchAll(TELEFON)) if (!uydurmaTelefon(m[0])) bulgular.push({ tur: 'cep telefonu', deger: m[0] });
  for (const m of metin.matchAll(IPV4)) if (disIpMi(m.slice(1, 5).map(Number))) bulgular.push({ tur: 'dış IP adresi', deger: m[0] });
  for (const m of metin.matchAll(OZEL_ANAHTAR)) bulgular.push({ tur: 'özel anahtar', deger: m[0] });
  for (const m of metin.matchAll(PAROLA)) if (!ORNEK_DEGER.test(m[2] ?? '')) bulgular.push({ tur: 'parola sabiti', deger: m[0] });
  return bulgular;
}

export function izinCoz(metin: string): IzinSatiri[] {
  const veri = JSON.parse(metin) as { satirlar?: unknown };
  if (!Array.isArray(veri.satirlar)) throw new Error('koruma-izin.json: { "satirlar": [...] } biçiminde olmalı');
  for (const s of veri.satirlar as IzinSatiri[]) {
    if (typeof s.dosya !== 'string' || s.kural !== 'K4' || !/^\d{4,5}(-\d+)?$/.test(String(s.kart)) || typeof s.neden !== 'string' || s.neden.trim() === '') {
      throw new Error(`koruma-izin.json: satırda dosya, kural "K4", kart no ve neden zorunlu: ${JSON.stringify(s)}`);
    }
  }
  return veri.satirlar as IzinSatiri[];
}

export function izinOku(yol = IZIN_DOSYASI): IzinSatiri[] {
  return existsSync(yol) ? izinCoz(readFileSync(yol, 'utf8')) : [];
}

export function izinliMi(yol: string, izinler: readonly IzinSatiri[]): boolean {
  return izinler.some((s) => s.dosya === yol);
}

function veriKarari(metin: string, yol: string | null, izinler: readonly IzinSatiri[]): Karar | null {
  if (yol !== null && izinliMi(yol, izinler)) return null;
  const b = gercekVeriBul(metin);
  if (b.length === 0) return null;
  const ozet = b.slice(0, 3).map((x) => x.tur).join(', ');
  return { sonuc: 'engel', kural: 'K4', gerekce: `K4 gerçek veri deseni (${ozet})${yol ? ` ${yol}` : ''}: depoya gerçek veri girmez; ORN- uydurma veri kullan. Kasıtlı test verisiyse araclar/koruma-izin.json'a kartlı satır.` };
}

// --- Kabuk komutları (K1, K2, K3) ------------------------------------------------------------------------------------

// Tırnaklar ve `bash -c "..."` sarmalı düzleştirilir; komut ayırıcılarda parçalanır. Amaç kaçağı yakalamak; kusursuz kabuk
// çözümlemesi değil. Şüphede engel ya da soru, izin değil.
function parcalar(komut: string): string[][] {
  const duz = komut.replace(/["'`]/g, ' ').replace(/\$\(|\)/g, ' ; ');
  return duz.split(/&&|\|\||[;|\n&]/).map((p) => p.trim().split(/\s+/).filter((t) => t !== '')).filter((p) => p.length > 0);
}

const GIT_DEGERLI_SECENEK = new Set(['-c', '-C', '--git-dir', '--work-tree', '--namespace', '--exec-path', '--config-env']);

// git ve alt komutun yeri; `git -c a=b -C x reset` gibi genel seçenekler atlanır.
function gitAltKomutu(p: string[]): { alt: string; argv: string[] } | null {
  const i = p.findIndex((t) => /(^|[\\/])git(\.exe)?$/i.test(t));
  if (i < 0) return null;
  let j = i + 1;
  while (p[j]?.startsWith('-') === true) j += GIT_DEGERLI_SECENEK.has(p[j] ?? '') ? 2 : 1;
  const alt = p[j];
  return alt === undefined ? null : { alt, argv: p.slice(j + 1) };
}

const ANA = /^(?:refs\/heads\/)?(main|master)$/;

const K2_GEREKCE = "K2 main'e zorla gönderme ve main'i silme yok (CLAUDE.md kırmızı çizgi). İş dalı yalnız `git push --force-with-lease origin <dal>` ile güncellenir.";

// `dal`: oturumun bulunduğu dal (kanca betiği git'ten okur). HEAD ya da @ hedefi bununla çözülür; bilinmiyorsa main sayılır.
function zorlaGonderme(argv: string[], dal?: string): Karar | null {
  const secenekler = argv.filter((t) => t.startsWith('-'));
  const konumlar = argv.filter((t) => !t.startsWith('-'));
  const refspecler = konumlar.slice(1);
  const coz = (h: string): string => (h === 'HEAD' || h === '@' ? (dal ?? 'main') : h);
  const hedefler = refspecler.map((r) => coz((r.includes(':') ? r.slice(r.lastIndexOf(':') + 1) : r).replace(/^\+/, '')));
  // Silme zorla gönderme değildir ama main'i aynı biçimde yok eder: `:main`, `--delete origin main`.
  const silme = secenekler.some((t) => t === '--delete' || (/^-[a-zA-Z]+$/.test(t) && t.includes('d')));
  if ((silme && hedefler.some((h) => ANA.test(h))) || refspecler.some((r) => /^:/.test(r) && ANA.test(r.slice(1)))) return { sonuc: 'engel', kural: 'K2', gerekce: K2_GEREKCE };
  const zorlaSecenek = secenekler.some((t) => t === '--force' || /^--force-with-lease/.test(t) || (/^-[a-zA-Z]+$/.test(t) && t.includes('f')));
  const leaseAna = secenekler.some((t) => /^--force-with-lease=(?:refs\/heads\/)?(main|master)(:|$)/.test(t));
  const artiVar = refspecler.some((r) => r.startsWith('+'));
  if (!zorlaSecenek && !artiVar) return null;
  const ana = leaseAna || hedefler.some((h) => ANA.test(h)) || secenekler.some((t) => t === '--all' || t === '--mirror');
  if (ana) return { sonuc: 'engel', kural: 'K2', gerekce: K2_GEREKCE };
  if (hedefler.length === 0 && zorlaSecenek) return { sonuc: 'engel', kural: 'K2', gerekce: 'K2 hedefsiz zorla gönderme: hangi dalın ezildiği görünmüyor; dal adını yaz (`git push --force-with-lease origin <dal>`).' };
  return null;
}

const YAZAN = /^(sed|perl|rm|mv|cp|tee|touch|truncate|chmod|ln|install|dd|patch|Set-Content|Add-Content|Out-File|Remove-Item|Move-Item|Copy-Item|New-Item|Rename-Item|del|erase|move|copy|ren)$/i;

function kabukYolSorusu(komut: string, kok?: string): Karar | null {
  const hedefler: string[] = [];
  for (const m of komut.matchAll(/>{1,2}\s*["']?([^\s"';|&]+)/g)) hedefler.push(m[1] ?? '');
  for (const p of parcalar(komut)) {
    const i = p.findIndex((t) => YAZAN.test(t.replace(/^.*[\\/]/, '')));
    if (i < 0) continue;
    const ad = (p[i] ?? '').replace(/^.*[\\/]/, '');
    if (/^(sed|perl)$/i.test(ad) && !p.some((t) => /^-[a-zA-Z]*i/.test(t) || t.startsWith('--in-place'))) continue;
    hedefler.push(...p.slice(i + 1).filter((t) => !t.startsWith('-')));
  }
  for (const p of parcalar(komut)) {
    const git = gitAltKomutu(p);
    if (git && ['checkout', 'restore', 'rm', 'mv'].includes(git.alt)) hedefler.push(...git.argv.filter((t) => !t.startsWith('-')));
  }
  const korunan = hedefler.map((h) => projeYolu(h, kok)).find((y) => y !== null && korumaliMi(y));
  return korunan ? sorKarari(korunan) : null;
}

function sorKarari(yol: string): Karar {
  return { sonuc: 'sor', kural: 'K3', gerekce: `K3 korumalı dosya: ${yol}. CLAUDE.md, .claude, .github, araclar ve ADR yalnız bunu açıkça anan kartla değişir (çekme isteğinde "Korumali-onay: <kart>"). Kart yoksa reddet.` };
}

export function komutKarari(komut: string, kok?: string, izinler: readonly IzinSatiri[] = [], dal?: string): Karar {
  for (const p of parcalar(komut)) {
    const git = gitAltKomutu(p);
    if (git?.alt === 'reset' && git.argv.includes('--hard')) {
      return { sonuc: 'engel', kural: 'K1', gerekce: 'K1 `git reset --hard` yok (CLAUDE.md kırmızı çizgi): yerel iş geri gelmez. `git stash`, `git reset --soft` ya da yeni dal kullan.' };
    }
    if (git?.alt === 'push') {
      const k = zorlaGonderme(git.argv, dal);
      if (k) return k;
    }
  }
  // İçerik yalnız dosyaya yazan komutta taranır; okuma komutunun argümanı veri değildir.
  if (/>|<<|\btee\b|Set-Content|Out-File|Add-Content/.test(komut)) {
    const k = veriKarari(komut, null, izinler);
    if (k) return k;
  }
  return kabukYolSorusu(komut, kok) ?? IZIN;
}

// --- Dosya araçları (K3, K4) -----------------------------------------------------------------------------------------

function dosyaIcerigi(arac: string, g: Record<string, unknown>): { yol: string | undefined; metin: string } {
  const s = (x: unknown): string => (typeof x === 'string' ? x : '');
  if (arac === 'Write') return { yol: s(g.file_path) || undefined, metin: s(g.content) };
  if (arac === 'Edit') return { yol: s(g.file_path) || undefined, metin: s(g.new_string) };
  if (arac === 'MultiEdit') {
    const duzeltmeler = Array.isArray(g.edits) ? (g.edits as Record<string, unknown>[]) : [];
    return { yol: s(g.file_path) || undefined, metin: duzeltmeler.map((d) => s(d.new_string)).join('\n') };
  }
  return { yol: s(g.notebook_path) || undefined, metin: s(g.new_source) };
}

export function karar(girdi: KancaGirdisi, izinler: readonly IzinSatiri[] = []): Karar {
  const arac = girdi.tool_name ?? '';
  const g = girdi.tool_input ?? {};
  const kok = girdi.cwd;
  if (arac === 'Bash' || arac === 'PowerShell') return komutKarari(typeof g.command === 'string' ? g.command : '', kok, izinler, girdi.dal);
  if (!['Write', 'Edit', 'MultiEdit', 'NotebookEdit'].includes(arac)) return IZIN;
  const { yol, metin } = dosyaIcerigi(arac, g);
  const proje = yol === undefined ? null : projeYolu(yol, kok);
  return veriKarari(metin, proje, izinler) ?? (proje !== null && korumaliMi(proje) ? sorKarari(proje) : IZIN);
}
