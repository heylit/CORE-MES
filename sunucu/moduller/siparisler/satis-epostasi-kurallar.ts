import type { SiparisAyrintisi, TeklifAyrintisi } from '#paylasilan/sozlesme/siparisler.ts';
import { epostaGunu, epostaMiktari } from '#paylasilan/sozlesme/eposta-sabitleri.ts';
import type { EpostaEki } from '../bildirim/disari.ts';

// SIP-EP-1 (4686): satış teklifi ve siparişi e-postasının ayrıntısı. Fiyat, iskonto oranı, not ve iptal nedeni verilmez. Satış birimli kalem
// girildiği birimle yazılır.
type Ayrinti = NonNullable<EpostaEki['ayrinti']>;
const kalemMiktari = (k: { miktar: string; birim: string | null; siparisBirimi: { ad: string; miktar: string } | null }): string =>
  (k.siparisBirimi === null ? epostaMiktari(k.miktar, k.birim) : epostaMiktari(k.siparisBirimi.miktar, k.siparisBirimi.ad));

export const siparisEpostasi = (
  s: Pick<SiparisAyrintisi, 'firmaAd' | 'termin'> & { satirlar: readonly Pick<SiparisAyrintisi['satirlar'][number], 'malzemeKodu' | 'malzemeAdi' | 'miktar' | 'birim' | 'siparisBirimi' | 'termin'>[] },
  yapan: string | null, bagliKayit: string | null = null,
): Ayrinti => ({
  firma: s.firmaAd, bagliKayit, sonTarih: s.termin, islemYapan: yapan,
  kalemler: {
    basliklar: ['Parça', 'Miktar', 'Termin'],
    satirlar: s.satirlar.map((k) => ({ kod: k.malzemeKodu, ad: k.malzemeAdi, hucreler: [kalemMiktari(k), epostaGunu(k.termin ?? s.termin)] })),
  },
});

// Termin verilen sürümünkidir (termin onayı bekleyen sürümde istenen termindir); sürüm gün sayısıyla verildiyse müşterinin istediği tarih yazılır.
export const teklifEpostasi = (
  t: Pick<TeklifAyrintisi, 'firmaAd' | 'istenenTarih'> & {
    satirlar: readonly Pick<TeklifAyrintisi['satirlar'][number], 'malzemeKodu' | 'malzemeAdi' | 'tanim' | 'miktar' | 'birim' | 'siparisBirimi'>[];
    surumler: readonly Pick<TeklifAyrintisi['surumler'][number], 'surumNo' | 'terminTarihi'>[];
  },
  yapan: string | null,
): Ayrinti => ({
  firma: t.firmaAd, sonTarih: t.surumler.reduce<{ surumNo: number; terminTarihi: string | null } | null>((a, b) => (a === null || b.surumNo > a.surumNo ? b : a), null)?.terminTarihi ?? t.istenenTarih,
  islemYapan: yapan,
  kalemler: { basliklar: ['Parça', 'Miktar'], satirlar: t.satirlar.map((k) => ({ kod: k.malzemeKodu, ad: k.malzemeAdi ?? k.tanim, hucreler: [kalemMiktari(k)] })) },
});
