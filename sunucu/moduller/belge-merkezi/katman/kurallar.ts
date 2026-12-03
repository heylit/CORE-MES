import type { KatmanBolumu, KatmanOgesi, KatmanTuru } from '#paylasilan/sozlesme/belge-merkezi-katman.ts';
import { KATMAN_DISA_VEREN_ISLEM, katmanAcabildigiBolumler, katmanDuzenlerMi } from '#paylasilan/sozlesme/belge-merkezi-katman.ts';
import type { RevizyonDurumu } from '#paylasilan/sozlesme/belge-merkezi.ts';

// 4184 katman kuralları (saf). Karar 3 a: görmek çizimi görmektir; düzenlemek katmanın bölümünün işlemidir; örtü yalnız satın almada.

export const KATMAN_ILETILERI = {
  yok: 'Katman bulunamadı.',
  taslak: 'Katman yalnız yayına girmiş revizyona konur.',
  bolumYetkisi: 'Bu bölümün katmanını düzenleme yetkiniz yok.',
  ortuBolum: 'Örtü katmanını yalnız satın alma açar.',
  ortuTur: 'Örtü öğesi yalnız örtü katmanına konur.',
  adTekil: 'Bu bölümde aynı adlı katman var.',
  pdfDegil: 'Katman şimdilik yalnız PDF çizime konur.',
} as const;

// Taslak silinebildiği için katman taşıyamaz (katmanı olan revizyon silinmesin diye yabancı anahtar engeller).
export const katmanKonurMu = (durum: RevizyonDurumu): boolean => durum !== 'taslak';

// 3B model katmanı ayrı dilimdir (4184-4); öğeler PDF sayfasının koordinatındadır.
export function katmanAcmaReddi(
  islemler: readonly string[], r: { durum: RevizyonDurumu; dosyaTuru: string }, bolum: KatmanBolumu, tur: KatmanTuru,
): string | null {
  if (!katmanKonurMu(r.durum)) return KATMAN_ILETILERI.taslak;
  if (r.dosyaTuru !== 'pdf') return KATMAN_ILETILERI.pdfDegil;
  if (!katmanDuzenlerMi(islemler, bolum)) return KATMAN_ILETILERI.bolumYetkisi;
  if (tur === 'ortu' && bolum !== 'satin-alma') return KATMAN_ILETILERI.ortuBolum;
  return null;
}

export const ogelerReddi = (tur: KatmanTuru, ogeler: readonly KatmanOgesi[]): string | null =>
  tur === 'isaret' && ogeler.some((o) => o.oge.tur === 'ortu') ? KATMAN_ILETILERI.ortuTur : null;

export const acabildigiBolumler = (islemler: readonly string[], r: { durum: RevizyonDurumu; dosyaTuru: string }): KatmanBolumu[] =>
  (katmanKonurMu(r.durum) && r.dosyaTuru === 'pdf' ? katmanAcabildigiBolumler(islemler) : []);

export const disaVerirMi = (islemler: readonly string[]): boolean => islemler.includes(KATMAN_DISA_VEREN_ISLEM);
