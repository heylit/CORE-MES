// PDF düzenleyicisinin saf modeli (kart 2123). Sayfa koordinatı ve geri al/ileri al ortak çizimdedir (toplantı işaretleri de kullanır).
import type { Kutu } from '../../../ortak/cizim/isaret/sayfa.ts';
import * as gecmis from '../../../ortak/cizim/isaret/gecmis.ts';

export type { Kutu, SayfaKutusu } from '../../../ortak/cizim/isaret/sayfa.ts';
export { gorunumOlcusu, gorunumNoktasi, kutuNormalle, pdfKutusu, pdfNoktasi, resimYerlesimi } from '../../../ortak/cizim/isaret/sayfa.ts';

export type OgeTuru = 'dolgu' | 'cizgi' | 'logo' | 'yazi';

export type Oge =
  | ({ tur: 'dolgu'; renk: string } & Kutu)
  | { tur: 'cizgi'; x0: number; y0: number; x1: number; y1: number; renk: string; kalin: number }
  | ({ tur: 'logo' } & Kutu)
  | { tur: 'yazi'; x: number; y: number; metin: string; boy: number; renk: string };

export const VARSAYILAN_DOLGU = '#ffffff';
export const VARSAYILAN_CIZGI = '#111111';
export const YAZI_BOYLARI = [10, 12, 14, 16, 20, 24, 32] as const;
export const CIZGI_KALINLIKLARI = [0.7, 1, 1.4, 2, 3] as const;
export const EN_KUCUK_OLCU = 4;
export const YAZI_EN_UZUN = 200;

const RENK = /^#[0-9a-f]{6}$/i;
export const renkGecerliMi = (r: string): boolean => RENK.test(r);

export function renkBilesenleri(r: string): [number, number, number] {
  if (!renkGecerliMi(r)) throw new Error(`Geçersiz renk: ${r}`);
  const n = Number.parseInt(r.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

// Kaydetmeden önce öğeler denetlenir: ölçüsüz kutu, boş yazı, bozuk renk PDF'e girmez.
export function ogeReddi(o: Oge): string | null {
  if (o.tur === 'dolgu' || o.tur === 'logo') {
    if (!(o.g >= EN_KUCUK_OLCU && o.y2 >= EN_KUCUK_OLCU)) return 'Alan çok küçük.';
  }
  if (o.tur === 'cizgi' && Math.hypot(o.x1 - o.x0, o.y1 - o.y0) < EN_KUCUK_OLCU) return 'Çizgi çok kısa.';
  if (o.tur === 'cizgi' && !(o.kalin > 0)) return 'Çizgi kalınlığı geçersiz.';
  if (o.tur === 'yazi') {
    if (o.metin.trim() === '') return 'Yazı boş.';
    if (o.metin.length > YAZI_EN_UZUN) return `Yazı en çok ${String(YAZI_EN_UZUN)} karakter olabilir.`;
    if (!(o.boy > 0)) return 'Yazı boyu geçersiz.';
  }
  if ((o.tur === 'dolgu' || o.tur === 'cizgi' || o.tur === 'yazi') && !renkGecerliMi(o.renk)) return 'Renk geçersiz.';
  return null;
}

// Geri al / ileri al: sayfa başına öğe listelerinin anlık görüntüleri.
export type Gecmis = gecmis.Gecmis<Oge>;
export const gecmisBaslat = (sayfaSayisi: number): Gecmis => gecmis.gecmisBaslat<Oge>(sayfaSayisi);
export const degistir = (g: Gecmis, sayfa: number, yeni: Oge[]): Gecmis => gecmis.degistir(g, sayfa, yeni);
export const geriAl = (g: Gecmis): Gecmis => gecmis.geriAl(g);
export const ileriAl = (g: Gecmis): Gecmis => gecmis.ileriAl(g);
export const degisiklikVarMi = (g: Gecmis): boolean => gecmis.degisiklikVarMi(g);

// Kaynak belge ve gerekçe yeni belgenin ilk revizyon notuna yazılır (not alanı en çok 300 karakter).
export const NOT_EN_UZUN = 300;
export interface SilinenSayilari { yazi: number; resim: number; cizim: number; ortulenResim: number; not: number }

// Ayıklamanın (2123b) özeti; revizyon notuna ve kaydet penceresine yazılır.
export function silinenOzeti(s: SilinenSayilari): string {
  const parca = ([[s.yazi, 'yazı'], [s.resim, 'resim'], [s.cizim, 'çizim'], [s.not, 'not']] as const)
    .filter(([n]) => n > 0).map(([n, ad]) => `${String(n)} ${ad}`);
  const bas = parca.length > 0 ? `PDF'ten silinen: ${parca.join(', ')}.` : "PDF'ten silinen nesne yok.";
  return s.ortulenResim > 0 ? `${bas} Alanın dışına taşan ${String(s.ortulenResim)} resim yalnız örtüldü.` : bas;
}

export function duzenlemeNotu(kaynakAd: string, kaynakHarf: string, gerekce: string, silinen?: SilinenSayilari | null): string {
  const bas = `Düzenlendi: ${kaynakAd} Rev ${kaynakHarf}. ${silinen ? `${silinenOzeti(silinen)} ` : ''}Gerekçe: `;
  const metin = bas + gerekce.trim();
  return metin.length <= NOT_EN_UZUN ? metin : `${metin.slice(0, NOT_EN_UZUN - 1)}…`;
}

// Yakınlık sütun genişliğine göredir (1 = sütuna sığar). A1/A0 paftada 7 nokta ölçü yazısının okunması için %800'e çıkar.
export const EN_AZ_YAKINLIK = 0.25;
export const EN_COK_YAKINLIK = 8;
export const YAKINLIKLAR = [EN_AZ_YAKINLIK, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, EN_COK_YAKINLIK] as const;
export const yakinlikSinirla = (y: number): number => Math.min(EN_COK_YAKINLIK, Math.max(EN_AZ_YAKINLIK, y));
export const sonrakiYakinlik = (y: number, yon: 1 | -1): number => {
  const adim = yon > 0 ? YAKINLIKLAR.find((a) => a > y + 1e-6) : [...YAKINLIKLAR].reverse().find((a) => a < y - 1e-6);
  return adim ?? y;
};
