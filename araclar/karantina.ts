import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';

// Karantina (3849 a): değişiklikle ilgisiz kararsız bir test, düzeltme kartı açılana dek atlanır; her koşuda 20-30 dakikalık
// yeniden koşuyu önler. Test silinmez: satır, dosyada adı geçen testi gösterir; düzeltme kartı numarası zorunludur.
// Yetki, göç ve para testleri karantinaya giremez: onların kırmızısı ilgisiz sayılmaz. Satırları Birleştirici ekler.
// Kapsam: `npm run test:sunucu`, istemci vitest (test:istemci, test:modul) ve ekran testleri (ekran-testleri/ortak.ts).

export interface KarantinaSatiri {
  dosya: string; // depo köküne göre, '/' ayırıcılı
  test: string; // testin kendi adı (describe adı olmadan), dosyada aynen geçer
  kart: string; // düzeltme kartı
  neden: string;
  eklendi: string; // YYYY-AA-GG
}

// import.meta.url vitest'te kök dışından ithal edilince file: değildir; dirname her iki koşucuda da dosya yoludur.
export const KOK = join(import.meta.dirname, '..');
export const KARANTINA_DOSYASI = join(KOK, 'araclar', 'karantina.json');

const TEST_DOSYASI = /\.(test\.tsx?|spec\.ts)$/;
const KART = /^\d{4,5}(-\d+)?$/;
const TARIH = /^\d{4}-\d{2}-\d{2}$/;
// Ad ya da yol bunlardan birini taşıyorsa test yetki, göç ya da paraya dokunuyor sayılır; karantinaya alınmaz.
export const YASAK = /yetki|izin|\b403\b|goc|göç|\bpara(sal)?\b|para birimi|\btutar[iı]?\b|fiyat|odeme|ödeme|bakiye|finans|maliyet|fatura|kdv|doviz|döviz/i;

export function karantinaCoz(metin: string): KarantinaSatiri[] {
  const veri = JSON.parse(metin) as unknown;
  if (veri === null || typeof veri !== 'object' || !Array.isArray((veri as { satirlar?: unknown }).satirlar)) {
    throw new Error('karantina.json: { "satirlar": [...] } biçiminde olmalı');
  }
  return (veri as { satirlar: KarantinaSatiri[] }).satirlar;
}

export function karantinaOku(yol = KARANTINA_DOSYASI): KarantinaSatiri[] {
  return existsSync(yol) ? karantinaCoz(readFileSync(yol, 'utf8')) : [];
}

// Hata listesi döner; boşsa liste geçerlidir. `dosyaOku` testte sahte dosya verir.
// `sunucuTestleri` adı taşıyan sunucu test dosyalarını verir: node adla atladığı için ad başka dosyada da geçerse o dosyadaki
// (belki yetki ya da para) testi de atlanırdı; satır reddedilir.
export function karantinaDenetle(satirlar: readonly unknown[], dosyaOku: (yol: string) => string | null,
  sunucuTestleri: (ad: string) => string[] = () => []): string[] {
  const hatalar: string[] = [];
  const gorulen = new Set<string>();
  satirlar.forEach((ham, i) => {
    const yer = `satır ${String(i + 1)}`;
    const s = ham as Partial<Record<keyof KarantinaSatiri, unknown>>;
    for (const alan of ['dosya', 'test', 'kart', 'neden', 'eklendi'] as const) {
      if (typeof s[alan] !== 'string' || (s[alan] as string).trim() === '') hatalar.push(`${yer}: "${alan}" boş olamaz`);
    }
    const ek = Object.keys(s).filter((k) => !['dosya', 'test', 'kart', 'neden', 'eklendi'].includes(k));
    if (ek.length > 0) hatalar.push(`${yer}: bilinmeyen alan ${ek.join(', ')}`);
    if (typeof s.dosya !== 'string' || typeof s.test !== 'string' || typeof s.kart !== 'string' || typeof s.eklendi !== 'string') return;
    if (!KART.test(s.kart)) hatalar.push(`${yer}: kart numarası "${s.kart}" geçersiz (ör. 3849 ya da 3849-2)`);
    if (!TARIH.test(s.eklendi)) hatalar.push(`${yer}: eklendi "${s.eklendi}" YYYY-AA-GG olmalı`);
    if (!TEST_DOSYASI.test(s.dosya) || s.dosya.includes('\\') || s.dosya.startsWith('/')) hatalar.push(`${yer}: dosya "${s.dosya}" depo köküne göre test dosyası olmalı`);
    if (YASAK.test(s.dosya) || YASAK.test(s.test)) hatalar.push(`${yer}: yetki, göç ya da para testi karantinaya alınamaz (${s.dosya} · ${s.test})`);
    const anahtar = `${s.dosya}\u0000${s.test}`;
    if (gorulen.has(anahtar)) hatalar.push(`${yer}: aynı test iki kez`);
    gorulen.add(anahtar);
    const icerik = dosyaOku(s.dosya);
    if (icerik === null) hatalar.push(`${yer}: ${s.dosya} yok; test silindiyse satır da kalkar`);
    else if (!icerik.includes(s.test)) hatalar.push(`${yer}: "${s.test}" ${s.dosya} içinde geçmiyor; ad değiştiyse satır güncellenir`);
    if (sunucuTestiMi(s.dosya)) {
      const baska = sunucuTestleri(s.test).filter((d) => d !== s.dosya);
      if (baska.length > 0) hatalar.push(`${yer}: "${s.test}" başka sunucu test dosyasında da geçiyor (${baska.join(', ')}); node adla atlar, tekil ad gerekir`);
    }
  });
  return hatalar;
}

export function sunucuTestiMi(dosya: string): boolean {
  return dosya.endsWith('.test.ts') && !dosya.startsWith('istemci/');
}

const SUNUCU_TEST_KOKLERI = ['sunucu', 'araclar', 'paylasilan', 'ekran-testleri/benzetim'];
let sunucuTestDosyalari: string[] | null = null;

export function depodaAdGecenSunucuTestleri(ad: string): string[] {
  sunucuTestDosyalari ??= SUNUCU_TEST_KOKLERI.flatMap((k) => existsSync(join(KOK, k))
    ? readdirSync(join(KOK, k), { recursive: true, encoding: 'utf8' }).map((d) => `${k}/${d.split(sep).join('/')}`).filter((d) => d.endsWith('.test.ts') && !d.includes('node_modules/'))
    : []);
  return sunucuTestDosyalari.filter((d) => readFileSync(join(KOK, d), 'utf8').includes(ad));
}

export function depoDosyasiOku(yol: string): string | null {
  const tam = join(KOK, yol);
  return existsSync(tam) ? readFileSync(tam, 'utf8') : null;
}

export function depoYolu(mutlak: string): string {
  return relative(KOK, mutlak).split(sep).join('/');
}

// Koşucular satırı dosya ve test adıyla bulur. Geçersiz liste atlamaz, durur: yanlış satır sessizce test kaçırmasın.
export function karantinaBul(satirlar: readonly KarantinaSatiri[], dosya: string, test: string): KarantinaSatiri | null {
  return satirlar.find((s) => s.dosya === dosya && s.test === test) ?? null;
}

export function gecerliKarantina(yol = KARANTINA_DOSYASI): KarantinaSatiri[] {
  const satirlar = karantinaOku(yol);
  const hatalar = satirlar.length === 0 ? [] : karantinaDenetle(satirlar, depoDosyasiOku, depodaAdGecenSunucuTestleri);
  if (hatalar.length > 0) throw new Error(`araclar/karantina.json geçersiz:\n${hatalar.join('\n')}`);
  return satirlar;
}

// node:test dosyaya göre atlayamaz; ad deseni bütün dosyalara uygulanır. Desen testin kendi adını baştan sona tutar (node
// describe içindeki testi de kendi adıyla eşler); adı karantina adıyla biten ya da onu içeren başka test atlanmaz.
export function dugumAtlamaDesenleri(satirlar: readonly KarantinaSatiri[]): RegExp[] {
  return satirlar
    .filter((s) => sunucuTestiMi(s.dosya))
    .map((s) => new RegExp(`^${s.test.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}$`));
}
export const dugumAtlamaArgv = (satirlar: readonly KarantinaSatiri[]): string[] => dugumAtlamaDesenleri(satirlar).map((d) => `--test-skip-pattern=${String(d)}`);

export function karantinaOzeti(satirlar: readonly KarantinaSatiri[]): string {
  return satirlar.map((s) => `Karantina (kart ${s.kart}): ${s.dosya} · ${s.test}`).join('\n');
}

// CI'da node'u doğrudan çağıran adımlar (Windows işi) desenleri buradan alır: satır başına bir argüman, özet stderr'e.
// Geçersiz liste çıkış kodu 1 verir; adım durur.
if (process.argv[1] !== undefined && resolve(process.argv[1]) === resolve(KOK, 'araclar', 'karantina.ts') && process.argv.includes('--dugum-argv')) {
  try {
    const satirlar = gecerliKarantina();
    if (satirlar.length > 0) console.error(karantinaOzeti(satirlar));
    for (const a of dugumAtlamaArgv(satirlar)) console.log(a);
  } catch (hata) {
    console.error((hata as Error).message);
    process.exit(1);
  }
}
