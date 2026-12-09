import { ACIKLAMA_ISTEYEN_NEDENLER, beklemedenGecikmeNedeni, type GecikmeNedeni } from '#paylasilan/sozlesme/gecikme-nedenleri.ts';
import { BEKLEME_NEDENLERI, type BeklemeNedeni } from '#paylasilan/sozlesme/uretim-emirleri.ts';

// 4319: gecikme tablosunun saf kuralları.

const BEKLEME_ONEKI = 'uretim-emirleri.bekleme-';

// Emir bekleme kaynağında kök neden önerisi bekleme nedeninden gelir; başka kaynakta öneri yoktur.
export function gecikmeOnerisi(kaynak: string): GecikmeNedeni | null {
  if (!kaynak.startsWith(BEKLEME_ONEKI)) return null;
  const neden = kaynak.slice(BEKLEME_ONEKI.length);
  return (BEKLEME_NEDENLERI as readonly string[]).includes(neden) ? beklemedenGecikmeNedeni(neden as BeklemeNedeni) : null;
}

export interface GorunurlukGirdisi { yonetici: boolean; kaynagiOkur: boolean; kisiId: number; takip: { kademe: number; yapanlar: readonly number[]; ustler: readonly number[] } | null }

// Satırı gören: kaynağı okuyabilen ve ya kademe yöneticisi (Açık takipler) ya da Gecikenlerim'deki gibi Gecikti ve sonrasında işi yapan,
// Yöneticide ve sonrasında üstü olan. İş kapanınca (takip yok) yalnız kademe yöneticisi görür.
export function gecikmeyiGorebilir(g: GorunurlukGirdisi): boolean {
  if (!g.kaynagiOkur) return false;
  if (g.yonetici) return true;
  const t = g.takip;
  if (t === null || t.kademe < 3) return false;
  return t.yapanlar.includes(g.kisiId) || (t.kademe >= 4 && t.ustler.includes(g.kisiId));
}

// "Diğer" kök neden açıklamasız kaydedilmez (veritabanı kısıtı da aynıdır; ileti burada).
export function gecikmeNedenHatasi(kokNeden: GecikmeNedeni | null, aciklama: string): { mesaj: string; alan: string } | null {
  if (kokNeden !== null && ACIKLAMA_ISTEYEN_NEDENLER.includes(kokNeden) && aciklama.trim() === '') return { mesaj: '"Diğer" nedeninde açıklama yazılmalı.', alan: 'aciklama' };
  return null;
}

// Açık aksiyonun hedef günü geçti mi (tesis günü dışarıdan).
export const hedefGecti = (hedef: string | null, yapildi: string | null, bugun: string): boolean => hedef !== null && yapildi === null && hedef < bugun;
