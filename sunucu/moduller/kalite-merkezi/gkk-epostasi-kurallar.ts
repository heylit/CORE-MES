import { epostaMiktari } from '#paylasilan/sozlesme/eposta-sabitleri.ts';
import type { KmGirisKaydi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import type { EpostaEki } from '../bildirim/disari.ts';

// KM-EP-1 (4686): giriş kontrolü e-postasının ayrıntısı. Kontrol notu, NCR gerekçesi ve fiyat verilmez.
type Ayrinti = NonNullable<EpostaEki['ayrinti']>;
export type GkkLotu = Pick<KmGirisKaydi, 'gkkNo' | 'malKabulNo' | 'iade' | 'iadeKarari' | 'siparisNo' | 'tedarikciAdi' | 'malzemeKod' | 'malzemeAd' | 'birim' | 'partiEtiketi' | 'durum' | 'kabulMiktar' | 'hataliMiktar' | 'karar' | 'ncrNo'>;

const GKK_KARARI_ADI: Readonly<Record<NonNullable<KmGirisKaydi['karar']>, string>> = {
  kabul: 'Olduğu gibi kabul', sartli_kabul: 'Şartlı kabul', red: 'Ret, tedarikçiye iade',
};
// 4892: müşteri iadesinin kararı adet adettir ("1 adet hurda, 2 adet yeniden işle"); reddi tedarikçiye değil müşteriye gider.
export const gkkKarariAdi = (x: Pick<GkkLotu, 'karar' | 'iade' | 'iadeKarari'>): string | null =>
  x.iadeKarari?.ozet ?? (x.karar === null ? null : x.karar === 'red' && x.iade === true ? 'Ret, müşteriye geri gönderim' : GKK_KARARI_ADI[x.karar]);
const tekil = (l: readonly (string | null)[]): string[] => [...new Set(l.filter((x): x is string => x !== null && x !== ''))];
const hataliMi = (x: Pick<GkkLotu, 'hataliMiktar'>): boolean => Number(x.hataliMiktar ?? '0') > 0;
const kabulluMu = (x: Pick<GkkLotu, 'kabulMiktar'>): boolean => Number(x.kabulMiktar ?? '0') > 0;

const ortak = (lotlar: readonly GkkLotu[], yapan: string | null) => ({
  firma: tekil(lotlar.map((x) => x.tedarikciAdi)).join(', ') || null, islemYapan: yapan,
  kalemler: {
    basliklar: ['Malzeme', 'Kabul', 'Hatalı', 'Lot'],
    satirlar: lotlar.map((x) => ({ kod: x.malzemeKod, ad: x.malzemeAd, hucreler: [epostaMiktari(x.kabulMiktar, x.birim), epostaMiktari(x.hataliMiktar, x.birim), x.partiEtiketi ?? '-'] })),
  },
});
const kayitlar = (lotlar: readonly GkkLotu[], ek: readonly (string | null)[] = []): string | null =>
  tekil([...lotlar.map((x) => x.malKabulNo), ...lotlar.map((x) => x.siparisNo), ...ek]).join(' · ') || null;

export const hataliLotEpostasi = (x: GkkLotu, yapan: string | null): Ayrinti => ({ ...ortak([x], yapan), varyant: 'hatali', bagliKayit: kayitlar([x]), sonuc: 'Hatalı miktar var' });
export const kararBekleyenEpostasi = (x: GkkLotu, yapan: string | null): Ayrinti => ({ ...ortak([x], yapan), bagliKayit: kayitlar([x]) });
export const kararEpostasi = (x: GkkLotu, yapan: string | null): Ayrinti => ({
  ...ortak([x], yapan), varyant: 'karar', bagliKayit: kayitlar([x], [x.ncrNo]), sonuc: gkkKarariAdi(x),
});

// Belgenin kontrolü bitti mi: bekleyen lot yok ve en az bir lottan kabul çıktı. Son biten lot hatalı olsa da kabul edilenler duyurulur.
export const belgeKabulleBittiMi = (lotlar: readonly GkkLotu[]): boolean => lotlar.length > 0 && lotlar.every((x) => x.durum !== 'gkk_bekliyor') && lotlar.some(kabulluMu);
// Tek hatalı lotlu belgede hatalı e-postası kabul edilen miktarı da taşır; ayrıca kabul e-postası gitmez.
export const kabulEpostasiGerekirMi = (lotlar: readonly GkkLotu[]): boolean => belgeKabulleBittiMi(lotlar) && (lotlar.length > 1 || !lotlar.some(hataliMi));
export const kabulEpostasi = (lotlar: readonly GkkLotu[], yapan: string | null): Ayrinti => {
  const kismi = lotlar.some(hataliMi);
  return { ...ortak(lotlar, yapan), varyant: kismi ? 'kismi' : 'kabul', bagliKayit: kayitlar(lotlar), sonuc: kismi ? 'Bir kısmı hatalı' : 'Kabul' };
};
// Tek lotta kaydın numarası GKK'nın, çok lotta mal kabul belgesinindir.
export const kabulKayitNo = (lotlar: readonly GkkLotu[], malKabulNo: string): string => (lotlar.length === 1 ? lotlar[0]?.gkkNo ?? malKabulNo : malKabulNo);

export const fasonGkkEpostasi = (d: {
  opNo: number; adimAdi: string; firma: string | null; parcaNo: string | null; parcaAd: string | null; kabul: number | null; sartli: number | null; red: number | null; yapan: string | null;
}): Ayrinti => {
  const adet = (n: number | null): string => (n === null ? '-' : epostaMiktari(String(n), 'adet'));
  return {
    firma: d.firma, bagliKayit: `OP ${String(d.opNo)} · ${d.adimAdi}`, islemYapan: d.yapan,
    sonuc: d.red === null ? null : d.red === 0 ? 'Ret yok' : `${adet(d.red)} ret`,
    kalemler: { basliklar: ['Parça', 'Kabul', 'Şartlı', 'Ret'], satirlar: [{ kod: d.parcaNo, ad: d.parcaAd, hucreler: [adet(d.kabul), adet(d.sartli), adet(d.red)] }] },
  };
};
