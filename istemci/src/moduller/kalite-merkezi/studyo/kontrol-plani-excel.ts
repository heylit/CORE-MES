import type { KmResim } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { dosyaIndir, sablonYaz } from '../../../ortak/excel/kitap.ts';
import { YazimReddi, type Deger, type ExcelSayfasi, type ExcelTanimi, type PlanSatiri } from '../../../ortak/excel/kurallar.ts';
import { BALON_ALAN_SINIRI, BIRIMLER, asamaAdi, balonHatalari, kontrolTaslagiKur, type BalonAlani, type KontrolSatiri, type KontrolTaslagi } from './kontrol-plani.ts';

// 4207 dilim 4-5: kontrol planı Excel'e verilir ve Balonlama_Listesi geri alınır. Sayfa kullanıcının Excel'indeki sütun sırasıyla (Balon No ... Ölçüm Notu),
// sonuna tepki planı; proses satırları ayrı sayfada ve yalnız döküm (anahtarı yok). Geri almada satır Balon No ile bulunur; yeni balon açılmaz (resimde yeri yok).
const SINIF_ADI: Readonly<Record<string, string>> = { CC: 'CC', KK: 'KK', SC: 'SC', IC: 'İç önemli' };
const BALON_SUTUNLARI = [
  ['no', 'Balon No', 'kod'], ['detay', 'Sayfa / Detay', 'metin'], ['sinif', 'Kritiklik Sınıfı', 'metin'], ['musteriKodu', 'Müşteri Kritik Kodu', 'metin'],
  ['tur', 'Tip', 'metin'], ['tanim', 'Teknik Resim Tanımı', 'metin'], ['nominal', 'Nominal', 'metin'], ['alt', 'Alt Limit', 'sayi'], ['ust', 'Üst Limit', 'sayi'],
  ['birim', 'Birim', 'liste'], ['datum', 'Datum', 'metin'], ['adet', 'Adet', 'sayi'], ['operasyon', 'Operasyon', 'metin'], ['alet', 'Ölçüm Ekipmanı', 'metin'],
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

// Sınıf ve oluşturan op karakteristik matrisinde yazılır (dilim 6); dosyada değiştirilen hücre satırı hatalı yapar.
const SALT = new Set<string>(['sinif', 'operasyon']);
const TASLAK_ALANLARI = new Set<string>(Object.keys(BALON_ALAN_SINIRI));
const BIRIM_LISTESI = BIRIMLER.map((b) => ({ kod: b.deger, ad: b.ad }));

function balonSayfasi(resim: KmResim, satirlar: readonly KontrolSatiri[]): ExcelSayfasi<Balon> {
  const satir = new Map(satirlar.map((s) => [s.no, s]));
  return {
    ad: 'Balonlama_Listesi', kayitTuru: 'balon', anahtarSutun: 'no', ekleme: false, kayitlar: [...resim.balonlar].sort((a, b) => a.no - b.no), anahtar: (b) => String(b.no),
    sutunlar: BALON_SUTUNLARI.map(([anahtar, baslik, tur]) => ({
      anahtar, baslik, tur,
      ...(anahtar === 'tanim' || anahtar === 'olcumNotu' || anahtar === 'tepki' ? { genislik: 40 } : {}),
      ...(SALT.has(anahtar) ? { salt: true as const } : {}),
      ...(anahtar === 'birim' ? { liste: BIRIM_LISTESI } : {}),
      ...(TASLAK_ALANLARI.has(anahtar) && tur === 'metin' ? { enUzun: BALON_ALAN_SINIRI[anahtar as BalonAlani] } : anahtar === 'tepki' ? { enUzun: 300 } : {}),
    })),
    satir: (b) => {
      const s = satir.get(b.no);
      return {
        no: b.no, detay: b.ayrinti?.detay ?? null, sinif: b.sinif ? (SINIF_ADI[b.sinif] ?? b.sinif) : null, musteriKodu: b.ayrinti?.musteriKodu ?? null,
        tur: b.tur, tanim: b.ayrinti?.tanim ?? null, nominal: b.nominal, alt: sayi(b.alt), ust: sayi(b.ust),
        birim: b.ayrinti?.birim ?? null, datum: b.ayrinti?.datum ?? null, adet: b.ayrinti?.adet ?? null,
        operasyon: s?.olusturan ?? null, alet: b.alet, siklik: b.siklik, olcumNotu: b.ayrinti?.olcumNotu ?? null, tepki: b.tepkiPlani ?? null,
      };
    },
  };
}

const KILAVUZ_BASI = (resim: KmResim): string => `${resim.ad}${resim.revizyon ? ` · Rev ${resim.revizyon}` : ''} · Aşama: ${asamaAdi(resim.kontrolAsamasi)}.`;

export function kontrolPlaniExcel(resim: KmResim, satirlar: readonly KontrolSatiri[]): ExcelTanimi {
  return {
    ad: 'kontrol-plani', baslik: 'Kontrol planı',
    kilavuz: [
      KILAVUZ_BASI(resim),
      'Balonlama_Listesi her balonun satırıdır ve "Excel\'den al" ile geri yüklenir (Balon No ile eşleşir; Sınıf ve Operasyon burada değişmez). Proses_Karakteristikleri yalnız dökümdür.',
    ],
    sayfalar: [
      balonSayfasi(resim, satirlar) as unknown as ExcelSayfasi,
      {
        ad: 'Proses_Karakteristikleri', kayitTuru: 'proses', anahtarSutun: '', kayitlar: resim.prosesKarakteristikleri ?? [],
        anahtar: (k) => { const p = k as Proses; return `${String(p.opNo ?? p.kayitliOpNo)}-${p.karakteristik}`; },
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

// Geri alma tanımı: aynı damga ("kontrol-plani"), yalnız balon sayfası okunur; Excel'e ver dosyası da, pencereden indirilen de yüklenir.
export function kontrolPlaniAlimi(resim: KmResim, satirlar: readonly KontrolSatiri[]): ExcelTanimi {
  return {
    ad: 'kontrol-plani', baslik: 'Kontrol planı',
    kilavuz: [KILAVUZ_BASI(resim), 'Balon No ile eşleşir; yeni balon açılmaz, balonu resimde koyun. Sınıf ve Operasyon burada değişmez.'],
    sayfalar: [balonSayfasi(resim, satirlar) as unknown as ExcelSayfasi],
  };
}

// Önizlemede onaylanan satırlar kayıtlı plandan kurulan taslağa işlenir; balon kuralı (alt ≤ üst, sayı, adet) burada da denetlenir,
// hatalıysa istek gitmez. Boş hücre ortak kuralla değerler'e girmez, alan değişmez.
export function excelTaslagi(resim: KmResim, gidecek: readonly PlanSatiri[]): KontrolTaslagi {
  const t = kontrolTaslagiKur(resim);
  for (const p of gidecek) {
    const no = Number(p.kod);
    const b = t.balonlar[no];
    if (b === undefined) throw new YazimReddi(`Balon ${p.kod ?? ''} resimde yok.`);
    for (const [alan, deger] of Object.entries(p.degerler)) {
      if (alan === 'tepki') t.tepkiler[no] = String(deger);
      else if (TASLAK_ALANLARI.has(alan)) b[alan as BalonAlani] = String(deger);
    }
    const hata = Object.values(balonHatalari(b))[0];
    if (hata !== undefined) throw new YazimReddi(`Balon ${String(no)}: ${hata}`);
  }
  return t;
}

export const kontrolPlaniDosyaAdi = (resim: KmResim): string => `kontrol-plani-${String(resim.id)}${resim.revizyon ? `-rev-${resim.revizyon}` : ''}.xlsx`
  .replace(/[^\p{L}\p{N}._-]/gu, '-');

export async function kontrolPlaniExcelVer(resim: KmResim, satirlar: readonly KontrolSatiri[]): Promise<void> {
  dosyaIndir(kontrolPlaniDosyaAdi(resim), await sablonYaz(kontrolPlaniExcel(resim, satirlar), { dolu: true }));
}
