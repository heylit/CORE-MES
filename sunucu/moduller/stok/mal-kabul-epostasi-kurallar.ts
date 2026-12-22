import type { EpostaEki } from '../bildirim/disari.ts';

// DEP-EP-1 (4686): mal kabul, GKK bekliyor ve fason dönüşü e-postasının ayrıntısı. Fiyat ve not verilmez.
type Ayrinti = NonNullable<EpostaEki['ayrinti']>;
const SAYI = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 6 });
export const miktarMetni = (miktar: string | null, birim: string | null): string =>
  (miktar === null ? '-' : [SAYI.format(Number(miktar)), birim].filter(Boolean).join(' '));
// Belgede birden çok sipariş ya da tedarikçi olabilir: her biri bir kez, yan yana.
export const tekilMetin = (l: readonly (string | null)[]): string | null => [...new Set(l.filter((x) => x !== null && x !== ''))].join(', ') || null;

export interface GirenKalem {
  kod: string | null; ad: string | null; birim: string | null; miktar: string; gkk: boolean; tedarikci: string | null;
  siparisNo: string | null; siparisMiktari: string | null; siparisBirimi: string | null;
}
export const malKabulEpostasi = (kalemler: readonly GirenKalem[], yapan: string | null): Ayrinti => ({
  firma: tekilMetin(kalemler.map((x) => x.tedarikci)), bagliKayit: tekilMetin(kalemler.map((x) => x.siparisNo)), islemYapan: yapan,
  kalemler: {
    basliklar: ['Malzeme', 'Gelen', 'Sipariş', 'Giriş kontrolü'],
    satirlar: kalemler.map((x) => ({ kod: x.kod, ad: x.ad, hucreler: [miktarMetni(x.miktar, x.birim), miktarMetni(x.siparisMiktari, x.siparisBirimi), x.gkk ? 'Bekliyor' : 'Gerekmez'] })),
  },
});

export interface BekleyenLot { kod: string | null; ad: string | null; birim: string | null; miktar: string; lot: string | null; tedarikci: string | null; siparisNo: string | null }
export const gkkBekleyenEpostasi = (lotlar: readonly BekleyenLot[], yapan: string | null): Ayrinti => ({
  firma: tekilMetin(lotlar.map((x) => x.tedarikci)), bagliKayit: tekilMetin(lotlar.map((x) => x.siparisNo)), islemYapan: yapan,
  kalemler: { basliklar: ['Malzeme', 'Miktar', 'Lot'], satirlar: lotlar.map((x) => ({ kod: x.kod, ad: x.ad, hucreler: [miktarMetni(x.miktar, x.birim), x.lot ?? '-'] })) },
});

// Giden ve dönen adımın toplamıdır; bu dönüş ayrı sütundadır (kısmi dönüşte eksik kalan görünür).
export const fasonDonusEpostasi = (d: {
  opNo: number; adimAdi: string; firma: string | null; yapan: string | null; parca: { kod: string | null; ad: string | null }; adet: number; giden: number; donen: number;
}): Ayrinti => ({
  firma: d.firma, bagliKayit: `OP ${String(d.opNo)} · ${d.adimAdi}`, islemYapan: d.yapan,
  kalemler: { basliklar: ['Parça', 'Bu dönüş', 'Firmaya giden', 'Toplam dönen'], satirlar: [{ ...d.parca, hucreler: [d.adet, d.giden, d.donen].map((n) => miktarMetni(String(n), 'adet')) }] },
});
