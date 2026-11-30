import type { BelgeBilgisi, BelgeModeli, BelgeSutunu } from '../../ortak/pdf/index.ts';
import { belirsizSayi, fiyatMetni, miktarMetni, paraMetni, sayiGirdisi, tarihMetni } from './gorunum.ts';
import { kalemTutari, type SiparisOzeti } from './siparis-ozeti.ts';

export interface KagitKalemi { kod: string | null; ad: string; miktar: string; birim: string | null; birimFiyat: string; termin: string | null; aciklama: string }
export interface KagitVerisi {
  no: string | null;
  firma: string | null;
  musteriSiparisNo: string;
  siparisTarihi: string;
  termin: string;
  paraBirimi: string;
  kdvOrani: string;
  odemeKosulu: string;
  odemeVadesiGun: string;
  aciklama: string;
  kalemler: readonly KagitKalemi[];
  ozet: SiparisOzeti;
  fiyatGorur: boolean;
}

const bosIse = (m: string): string => (m.trim() === '' ? '—' : m.trim());
// Miktar ve birim fiyat formdaki metindir ("1234,56" ya da "18.40"); tutarlarla aynı biçimde (binlik ayraçlı) basılır. Okunamayan metin olduğu gibi kalır.
function sayiMetni(m: string, bicim: (s: string) => string): string {
  const t = m.trim();
  if (t === '' || belirsizSayi(t)) return bosIse(t);
  const s = sayiGirdisi(t);
  return /^\d+(\.\d+)?$/.test(s) ? bicim(s) : t;
}
const birimFiyat = (m: string): string => sayiMetni(m, (s) => fiyatMetni(s, '').trim());
const miktar = (m: string): string => sayiMetni(m, miktarMetni);

// Sipariş formunun PDF'i formdaki o anki değerlerden ortak belge parçasıyla basılır; kayıtsız taslakta numara yerine "Taslak" yazar.
// Fiyat yetkisi olmayanın PDF'inde fiyat, tutar ve vade yoktur.
export function siparisBelgesi(veri: KagitVerisi): BelgeModeli {
  const pb = veri.paraBirimi.trim().toUpperCase();
  const no = veri.no ?? 'Taslak';
  const kodlu = veri.kalemler.some((k) => k.kod !== null);
  const sutunlar: BelgeSutunu[] = [
    { baslik: '#', oran: 0.4 }, ...(kodlu ? [{ baslik: 'Kod', oran: 1.7 }] : []), { baslik: 'Açıklama', oran: 2.45 },
    { baslik: 'Miktar', oran: 0.8, hiza: 'sag' }, { baslik: 'Birim', oran: 0.75 }, { baslik: 'Termin', oran: 1.25 },
    ...(veri.fiyatGorur ? [{ baslik: 'Birim fiyat', oran: 1.1, hiza: 'sag' as const }, { baslik: `Tutar (${bosIse(pb)})`, oran: 1.3, hiza: 'sag' as const }] : []),
  ];
  const satirlar = veri.kalemler.map((k, i) => [
    String(i + 1), ...(kodlu ? [k.kod ?? ''] : []), k.aciklama.trim() === '' ? k.ad : `${k.ad} · ${k.aciklama.trim()}`,
    miktar(k.miktar), k.birim ?? '', tarihMetni(k.termin ?? (veri.termin || null)),
    ...(veri.fiyatGorur ? [birimFiyat(k.birimFiyat), paraMetni(kalemTutari(k), '').trim()] : []),
  ]);
  const toplamlar: BelgeBilgisi[] = veri.fiyatGorur
    ? [
        { etiket: 'Ara toplam', deger: paraMetni(veri.ozet.araToplam, pb) },
        { etiket: `KDV %${bosIse(veri.kdvOrani)}`, deger: paraMetni(veri.ozet.kdvTutari, pb) },
        { etiket: 'Genel toplam', deger: paraMetni(veri.ozet.genelToplam, pb) },
      ]
    : [];
  const kosullar = [
    { etiket: 'Ödeme koşulu', deger: bosIse(veri.odemeKosulu) },
    ...(veri.fiyatGorur && veri.odemeVadesiGun.trim() !== '' ? [{ etiket: 'Ödeme vadesi', deger: `${veri.odemeVadesiGun.trim()} gün` }] : []),
    ...(veri.aciklama.trim() === '' ? [] : [{ etiket: 'Açıklama', deger: veri.aciklama.trim() }]),
  ];
  return {
    baslik: 'Satış siparişi',
    altBaslik: `${no} · ${veri.firma ?? 'Müşteri seçilmedi'}`,
    bilgiler: [
      { etiket: 'Sipariş no', deger: no },
      { etiket: 'Müşteri', deger: veri.firma ?? '—' },
      { etiket: 'Müşteri sipariş no', deger: bosIse(veri.musteriSiparisNo) },
      { etiket: 'Sipariş tarihi', deger: tarihMetni(veri.siparisTarihi || null) },
      { etiket: 'Termin', deger: tarihMetni(veri.termin || null) },
      { etiket: 'Para birimi', deger: bosIse(pb) },
    ],
    bolumler: [
      { tur: 'baslik', metin: 'Kalemler' },
      { tur: 'tablo', sutunlar, satirlar, toplamlar },
      // Formdaki özetle aynı uyarı: fiyatsız kalem toplama girmez.
      ...(veri.fiyatGorur && veri.ozet.fiyatsiz > 0
        ? [{ tur: 'paragraf' as const, metin: `${String(veri.ozet.fiyatsiz)} kalem fiyatsız; toplama girmedi.` }]
        : []),
      { tur: 'baslik', metin: 'Koşullar' },
      { tur: 'liste', satirlar: kosullar },
    ],
    imzalar: ['Hazırlayan', 'Onaylayan'],
    altBilgi: `CORE MES · Satış siparişi ${no}`,
  };
}

export const siparisDosyaAdi = (veri: KagitVerisi): string => `Satış siparişi ${veri.no ?? 'taslak'}`;

// PDF parçası (pdf-lib, yazı tipleri) yalnız PDF istenince yüklenir; formun ilk açılışını ağırlaştırmaz.
export async function siparisPdf(veri: KagitVerisi): Promise<Uint8Array> {
  const { belgePdf } = await import('../../ortak/pdf/index.ts');
  return belgePdf(siparisBelgesi(veri));
}

export async function siparisPdfIndir(veri: KagitVerisi): Promise<void> {
  const { pdfDosyaAdi, pdfIndir } = await import('../../ortak/pdf/index.ts');
  pdfIndir(await siparisPdf(veri), pdfDosyaAdi(siparisDosyaAdi(veri)));
}
