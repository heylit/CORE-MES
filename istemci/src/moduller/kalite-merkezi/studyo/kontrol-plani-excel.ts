import type { KmResim } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { dosyaIndir, sablonYaz } from '../../../ortak/excel/kitap.ts';
import type { Deger, ExcelTanimi } from '../../../ortak/excel/kurallar.ts';
import { BIRIMLER, asamaAdi, type KontrolSatiri } from './kontrol-plani.ts';

// 4207 dilim 4: kontrol planı Excel'e verilir. Balonlama_Listesi sayfası kullanıcının Excel'indeki sütun sırasıyla (Balon No ... Ölçüm Notu),
// sonuna tepki planı; proses satırları ayrı sayfada. Yalnız döküm: dosya bu dilimde geri yüklenmez (Excel'den alma dilim 5).
const SINIF_ADI: Readonly<Record<string, string>> = { CC: 'CC', KK: 'KK', SC: 'SC', IC: 'İç önemli' };
const BALON_SUTUNLARI = [
  ['no', 'Balon No', 'sayi'], ['detay', 'Sayfa / Detay', 'metin'], ['sinif', 'Kritiklik Sınıfı', 'metin'], ['musteriKodu', 'Müşteri Kritik Kodu', 'metin'],
  ['tur', 'Tip', 'metin'], ['tanim', 'Teknik Resim Tanımı', 'metin'], ['nominal', 'Nominal', 'metin'], ['alt', 'Alt Limit', 'sayi'], ['ust', 'Üst Limit', 'sayi'],
  ['birim', 'Birim', 'metin'], ['datum', 'Datum', 'metin'], ['adet', 'Adet', 'sayi'], ['operasyon', 'Operasyon', 'metin'], ['alet', 'Ölçüm Ekipmanı', 'metin'],
  ['siklik', 'Kontrol Şartı / Sıklık', 'metin'], ['olcumNotu', 'Ölçüm Notu', 'metin'], ['tepki', 'Tepki Planı', 'metin'],
] as const;
const PROSES_SUTUNLARI = [
  ['opNo', 'Operasyon', 'sayi'], ['karakteristik', 'Karakteristik', 'metin'], ['spesifikasyon', 'Spesifikasyon', 'metin'], ['olcum', 'Ölçüm', 'metin'],
  ['numune', 'Numune', 'metin'], ['siklik', 'Sıklık', 'metin'], ['tepki', 'Tepki Planı', 'metin'], ['zincir', 'PFMEA Zinciri', 'metin'],
] as const;

type Balon = KmResim['balonlar'][number];
type Proses = NonNullable<KmResim['prosesKarakteristikleri']>[number];
// Sınır sayı olarak yazılır (Excel'de hesaplanabilsin); metin olarak saklanan değer olduğu gibi sayıya çevrilir, yuvarlanmaz.
const sayi = (v: string | null): Deger | null => (v === null ? null : Number(v));

export function kontrolPlaniExcel(resim: KmResim, satirlar: readonly KontrolSatiri[]): ExcelTanimi {
  const satir = new Map(satirlar.map((s) => [s.no, s]));
  const balonlar = [...resim.balonlar].sort((a, b) => a.no - b.no);
  return {
    ad: 'kontrol-plani', baslik: 'Kontrol planı',
    kilavuz: [
      `${resim.ad}${resim.revizyon ? ` · Rev ${resim.revizyon}` : ''} · Aşama: ${asamaAdi(resim.kontrolAsamasi)}.`,
      'Kontrol planı dökümü: Balonlama_Listesi her balonun satırı, Proses_Karakteristikleri balonsuz proses parametreleri. Bu dosya bugün geri yüklenmez.',
    ],
    sayfalar: [
      {
        ad: 'Balonlama_Listesi', kayitTuru: 'balon', anahtarSutun: '', kayitlar: balonlar, anahtar: (k) => String((k as Balon).no),
        sutunlar: BALON_SUTUNLARI.map(([anahtar, baslik, tur]) => ({ anahtar, baslik, tur, ...(anahtar === 'tanim' || anahtar === 'olcumNotu' || anahtar === 'tepki' ? { genislik: 40 } : {}) })),
        satir: (k) => {
          const b = k as Balon;
          const s = satir.get(b.no);
          return {
            no: b.no, detay: b.ayrinti?.detay ?? null, sinif: b.sinif ? (SINIF_ADI[b.sinif] ?? b.sinif) : null, musteriKodu: b.ayrinti?.musteriKodu ?? null,
            tur: b.tur, tanim: b.ayrinti?.tanim ?? null, nominal: b.nominal, alt: sayi(b.alt), ust: sayi(b.ust),
            birim: BIRIMLER.find((x) => x.deger === b.ayrinti?.birim)?.ad ?? null, datum: b.ayrinti?.datum ?? null, adet: b.ayrinti?.adet ?? null,
            operasyon: s?.olusturan ?? null, alet: b.alet, siklik: b.siklik, olcumNotu: b.ayrinti?.olcumNotu ?? null, tepki: b.tepkiPlani ?? null,
          };
        },
      },
      {
        ad: 'Proses_Karakteristikleri', kayitTuru: 'proses', anahtarSutun: '', kayitlar: resim.prosesKarakteristikleri ?? [],
        anahtar: (k) => { const p = k as Proses; return `${String(p.opNo)}-${p.karakteristik}`; },
        sutunlar: PROSES_SUTUNLARI.map(([anahtar, baslik, tur]) => ({ anahtar, baslik, tur })),
        satir: (k) => {
          const p = k as Proses;
          return {
            opNo: p.opNo, karakteristik: p.karakteristik, spesifikasyon: p.spesifikasyon, olcum: p.olcum, numune: p.numune, siklik: p.siklik, tepki: p.tepki,
            zincir: p.zincirNo === null ? null : `Z${String(p.zincirNo)}`,
          };
        },
      },
    ],
  };
}

export const kontrolPlaniDosyaAdi = (resim: KmResim): string => `kontrol-plani-${String(resim.id)}${resim.revizyon ? `-rev-${resim.revizyon}` : ''}.xlsx`
  .replace(/[^\p{L}\p{N}._-]/gu, '-');

export async function kontrolPlaniExcelVer(resim: KmResim, satirlar: readonly KontrolSatiri[]): Promise<void> {
  dosyaIndir(kontrolPlaniDosyaAdi(resim), await sablonYaz(kontrolPlaniExcel(resim, satirlar), { dolu: true }));
}
