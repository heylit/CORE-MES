import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { islemBul } from './islemler.ts';
import type { Adim } from './uretici.ts';

// Dizinin başladığı fabrika: işleri başlamamış (`acik`: aynısı, üretim lotu akışı açık ve malzemesi işe verilmiş), işleri bitip sevki kalmış, siparişi verilip malı gelmemiş ya da
// planı değişen (`dunyalar.ts`). `lot` üretimle aynı fabrikadır, işlemleri başkadır (`lot-dizisi.ts`).
export const DUNYA_ADLARI = ['uretim', 'acik', 'sevk', 'alis', 'plan', 'finans', 'depo', 'lot'] as const;
export type DunyaAdi = (typeof DUNYA_ADLARI)[number];

// Bir kez yakalanmış en kısa dizi ya da denetçinin sınavı için elle kurulmuş dizi (`sinar`). Klasördeki dosya bulunur, liste yoktur; her koşuda yeni tohumlardan önce koşar.
export interface KayitliDizi {
  ad: string;
  // Dizinin geldiği tohum ve hatayı taşıyan sürüm: nereden çıktığı sonradan da bilinsin.
  tohum: number;
  surum: string;
  kart: string | null;
  kural: string;
  yer: string;
  // İhlal ancak iş sona götürülünce görülüyorsa true.
  bitir: boolean;
  // Son iki adım aynı anda gönderilir (`kesinti.ts`, ayni-anda).
  ayniAnda: boolean;
  dunya: DunyaAdi;
  // Sınavda bu bozmayı yakalaması beklenen dizi: rastgele dizilerde gereken işlem sırası geçmiyor.
  sinar: string | null;
  dizi: Adim[];
}

const KLASOR = new URL('./diziler/', import.meta.url);

export function diziCoz(metin: string, ad: string): KayitliDizi {
  const d = JSON.parse(metin) as Partial<KayitliDizi>;
  if (typeof d.kural !== 'string' || typeof d.yer !== 'string' || typeof d.tohum !== 'number' || !Array.isArray(d.dizi) || d.dizi.length === 0) throw new Error(`${ad}: kural, yer, tohum ve dizi gerekir`);
  if (d.ayniAnda === true && d.dizi.length < 2) throw new Error(`${ad}: aynı anda gidecek iki adım gerekir`);
  const dunya = d.dunya ?? 'uretim';
  if (!DUNYA_ADLARI.includes(dunya)) throw new Error(`${ad}: bilinmeyen dünya ${String(dunya)}`);
  for (const a of d.dizi) {
    islemBul(a.islem);
    if (!Array.isArray(a.secim) || !a.secim.every((x) => Number.isSafeInteger(x) && x >= 0)) throw new Error(`${ad}: ${a.islem} seçimi sayı listesi değil`);
  }
  return { ad, tohum: d.tohum, surum: d.surum ?? '', kart: d.kart ?? null, kural: d.kural, yer: d.yer, bitir: d.bitir === true, ayniAnda: d.ayniAnda === true, dunya, sinar: d.sinar ?? null, dizi: d.dizi };
}

export const kayitliDiziler = (klasor: URL = KLASOR): KayitliDizi[] =>
  readdirSync(fileURLToPath(klasor)).filter((x) => x.endsWith('.json')).sort().map((x) => diziCoz(readFileSync(new URL(x, klasor), 'utf8'), x.replace(/\.json$/, '')));
