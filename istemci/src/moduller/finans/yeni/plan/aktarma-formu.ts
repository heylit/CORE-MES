import type { ButceGiderKalemi } from '#paylasilan/sozlesme/finans.ts';
import type { FormOzetSatiri } from '../../../../ortak/arayuz/index.ts';
import type { AlanHatalari } from '../../../../ortak/veri/form.ts';
import { AYLAR, birimNosu, birimTutarlari, hucreAnahtari, kalemAdi, tutarMetni, tutarOku, uzunAy, type Hucre } from './yil-butcesi.ts';

// "Bütçe aktar" formunun denetimi, özeti ve gövdesi (5502). Asıl denetim sunucudadır.
export interface AktarmaFormu { kaynakBirim: string; kaynakKalem: string; hedefBirim: string; hedefKalem: string; bas: string; bit: string; tutar: string }
export interface Aktarma { kaynak: { birimNo: number | null; kalem: ButceGiderKalemi }; hedef: { birimNo: number | null; kalem: ButceGiderKalemi }; tutar: number; aylar: number[] }

const aylari = (d: AktarmaFormu): number[] => AYLAR.filter((a) => a >= Number(d.bas) && a <= Number(d.bit));
const lira = (kurus: number): string => `₺${tutarMetni(kurus / 100)}`;

/** Kaynağın seçilen aylardaki bütçesi, kuruş; kalem seçilmemişse null. */
export function kaynakKurusu(hucreler: readonly Hucre[], d: AktarmaFormu): number | null {
  if (d.kaynakKalem === '') return null;
  const tutarlar = birimTutarlari(hucreler, d.kaynakBirim);
  return aylari(d).reduce((t, a) => t + Math.round((tutarlar.get(hucreAnahtari(d.kaynakKalem as ButceGiderKalemi, a)) ?? 0) * 100), 0);
}
export const butceMetni = (kurus: number): string => (kurus === 0 ? 'Bu aylarda bütçe yok.' : `Bu aylarda ${lira(kurus)} bütçe var.`);

export function aktarmaHatalari(d: AktarmaFormu, kaynak: number | null): AlanHatalari {
  const h: AlanHatalari = {}, tutar = tutarOku(d.tutar);
  if (d.kaynakKalem === '') h.kaynakKalem = 'Kaynak kalemi seçin.';
  if (d.hedefKalem === '') h.hedefKalem = 'Hedef kalemi seçin.';
  else if (d.hedefKalem === d.kaynakKalem && d.hedefBirim === d.kaynakBirim) h.hedefKalem = 'Aynı birim ve kaleme aktarılmaz.';
  if (tutar === null) h.tutar = 'Tutarı yazın.';
  else if (tutar === undefined) h.tutar = 'Örnek: 12.500,50';
  else if (tutar === 0) h.tutar = 'Tutar sıfırdan büyük olmalı.';
  else if (kaynak !== null && Math.round(tutar * 100) > kaynak) h.tutar = butceMetni(kaynak);
  return h;
}

export const aktarmaGovdesi = (d: AktarmaFormu): Aktarma => ({
  kaynak: { birimNo: birimNosu(d.kaynakBirim), kalem: d.kaynakKalem as ButceGiderKalemi }, hedef: { birimNo: birimNosu(d.hedefBirim), kalem: d.hedefKalem as ButceGiderKalemi },
  tutar: tutarOku(d.tutar)!, aylar: aylari(d),
});

export function aktarmaOzeti(d: AktarmaFormu, h: AlanHatalari, kaynak: number | null, birimAdi: (birim: string) => string): { sonuc: string; satirlar: FormOzetSatiri[] } {
  const tutar = h.tutar === undefined ? Math.round(tutarOku(d.tutar)! * 100) : null;
  const taraf = (birim: string, kalem: string): string => `${birimAdi(birim)}, ${kalemAdi(kalem as ButceGiderKalemi)}`;
  return {
    sonuc: tutar === null ? 'Tutar yazılmadı' : kaynak === null ? lira(tutar) : `${lira(tutar)}, kaynakta ${lira(kaynak - tutar)} kalır`,
    satirlar: [
      { ad: 'Nereden', deger: h.kaynakKalem === undefined ? taraf(d.kaynakBirim, d.kaynakKalem) : null, zorunlu: true, git: 'kaynakKalem' },
      { ad: 'Nereye', deger: h.hedefKalem === undefined ? taraf(d.hedefBirim, d.hedefKalem) : null, zorunlu: true, git: 'hedefKalem' },
      { ad: 'Aylar', deger: d.bas === d.bit ? uzunAy(Number(d.bas)) : `${uzunAy(Number(d.bas))} - ${uzunAy(Number(d.bit))}`, git: 'bas' },
      { ad: 'Tutar', deger: tutar === null ? null : lira(tutar), zorunlu: true, git: 'tutar' },
    ],
  };
}
