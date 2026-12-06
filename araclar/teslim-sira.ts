import { globSync } from 'node:fs';

// Sıra bağımlılığı denemesi (4156, 02.12 kullanıcı kararı): teslim `--vt` denemesinde değişen yerin testleri düz sırada
// geçtikten sonra iki kez daha rastgele sırayla koşar. Bir test başka testin bıraktığı veriye ya da sıraya dayanıyorsa
// CI'da parça ve eşzamanlılık değişince kırılıyordu; burada teslimde görünür. Teslimde `--tam` ile, CI'da çekme isteğinde koşar (araclar/ci-sira.ts, 4237).
// Vitest dosya ve test sırasını karıştırır (--sequence.shuffle, tohumlu). Node test koşucusu verilen dosya listesini kendisi
// sıralar (argv sırası uygulanmaz); bu yüzden her dosya ayrı `node --test <dosya>` çağrısıyla, karışık sırayla koşar. Aynı
// veritabanını paylaşan dosyalar birbirinin ardından gelir; dosya içi test sırası Node'da karışmaz (seçenek yok).

export const SIRA_TOHUMU_DEGISKENI = 'TMIV2_TESLIM_SIRA_TOHUMU';
export const SIRA_KOSU_SAYISI = 2;

export interface SiraAdimi { ad: string; argv: string[] }
// Bir rastgele sıra adımı: sırayla koşan bir ya da daha çok çağrı (Node'da dosya başına bir çağrı), sonuç tek satır.
export interface KarisikAdim { ad: string; cagrilar: string[][] }

// Kosu tekrarlanabilsin diye tohum yazılır; ortamda verilirse (virgüllü) onlar kullanılır.
export function siraTohumlari(ortamDegeri: string | undefined, uret: () => number = () => Math.floor(Math.random() * 2 ** 31)): number[] {
  const verilen = (ortamDegeri ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (verilen.length) {
    const sayilar = verilen.map(Number);
    if (sayilar.some((n) => !Number.isInteger(n) || n < 0)) throw new Error(`${SIRA_TOHUMU_DEGISKENI} virgülle ayrılmış negatif olmayan tam sayılar olmalı: "${ortamDegeri ?? ''}"`);
    return sayilar;
  }
  return Array.from({ length: SIRA_KOSU_SAYISI }, uret);
}

// mulberry32: aynı tohum aynı sırayı verir.
export function karistir<T>(dizi: readonly T[], tohum: number): T[] {
  let a = tohum >>> 0;
  const rastgele = (): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const s = [...dizi];
  for (let i = s.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rastgele() * (i + 1));
    [s[i], s[j]] = [s[j] as T, s[i] as T];
  }
  return s;
}

// Test adımının karışık sıralı karşılığı: vitest tek çağrı, Node testi dosya başına bir çağrı (karışık sırayla). Test olmayan
// adım (tip, stylelint) ya da dosya bulunamayan desen için null.
export function karisikAdim(adim: SiraAdimi, tohum: number, dosyaBul: (desen: string) => string[]): KarisikAdim | null {
  const ad = `${adim.ad} · rastgele sıra (tohum ${String(tohum)})`;
  if (adim.argv.includes('vitest')) return { ad, cagrilar: [[...adim.argv, '--sequence.shuffle', `--sequence.seed=${String(tohum)}`]] };
  const yer = adim.argv.indexOf('--test');
  if (yer < 0) return null;
  const desenler = adim.argv.slice(yer + 1).filter((a) => !a.startsWith('--'));
  const dosyalar = [...new Set(desenler.flatMap(dosyaBul))].sort();
  if (dosyalar.length === 0) return null;
  return { ad, cagrilar: karistir(dosyalar, tohum).map((d) => [...adim.argv.slice(0, yer + 1), d]) };
}

export interface CagriSonucu { tamam: boolean; cikti: string }

// Adımlar sırayla, her adımın çağrıları sırayla koşar; ilk kırmızıda durur. Satırlar sonuç dosyasına gider: adım başına bir
// satır, düşen adımda düşen çağrının dosyası ve çıktının son satırları.
export function karisikKos(adimlar: readonly KarisikAdim[], calistir: (argv: string[]) => CagriSonucu, sonSatirlar: (cikti: string) => string[]): { gecti: boolean; satirlar: string[] } {
  const satirlar: string[] = [];
  for (const a of adimlar) {
    let dusen: { cagri: string[]; cikti: string } | null = null;
    for (const c of a.cagrilar) {
      const r = calistir(c);
      if (!r.tamam) { dusen = { cagri: c, cikti: r.cikti }; break; }
    }
    satirlar.push(`${dusen ? 'KIRMIZI' : 'GEÇTİ  '} ${a.ad}${a.cagrilar.length > 1 ? ` (${String(a.cagrilar.length)} dosya sırayla)` : ''}`);
    if (dusen) {
      satirlar.push(`    düşen çağrı: ${dusen.cagri.at(-1) ?? ''}`);
      for (const s of sonSatirlar(dusen.cikti)) satirlar.push(`    ${s.length > 600 ? `${s.slice(0, 600)} …` : s}`);
      return { gecti: false, satirlar };
    }
  }
  return { gecti: true, satirlar };
}

export const dosyaBulucu = (kok: string) => (desen: string): string[] => globSync(desen, { cwd: kok });
