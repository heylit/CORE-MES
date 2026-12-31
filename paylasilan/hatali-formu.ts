import type { BelgeLogosu } from './pdf/belge-pdf.ts';
import type { FormBandi, FormKagidi, KalemSatiri, KutuOgesi } from './satin-alma-form-pdf.ts';
import { belgeTarihi } from './satin-alma-belgeleri.ts';
import { HATALI_KURUL_BIRIM_ADLARI } from './sozlesme/hatali-kurul-sabitleri.ts';
import type { KmHataliKurulu } from './sozlesme/kalite-merkezi-kurul.ts';
import type { HataliKokNedeni, KmFormOlcumu, KmHataliIncelemeCevabi } from './sozlesme/kalite-merkezi.ts';

// 4694: Hatalı Parça İnceleme Formu. GKK formuyla aynı kâğıt; son kaydedilen inceleme ve varsa karar basılır. Karar verilmemişse karar
// kutusu elle doldurulur. Saf: DOM, ağ ve saat yok.

export const HATALI_FORMU_BASLIGI = 'HATALI PARÇA İNCELEME FORMU';
export const HATALI_KOK_NEDEN_ADLARI: Record<HataliKokNedeni, string> = {
  takim: 'Takım', tezgah: 'Tezgah', program: 'Program', baglama: 'Bağlama', malzeme: 'Malzeme', operasyon: 'Operasyon hatası', olcum: 'Ölçüm hatası',
  belirlenemedi: 'Belirlenemedi',
};
export const HATALI_KARAR_ADLARI: Record<NonNullable<KmHataliIncelemeCevabi['kayit']['karar']>, string> = { rework: 'Rework', kabul: 'Kabul', sartli_kabul: 'Şartlı kabul', hurda: 'Hurda', red: 'Red' };

// 4877: kararın kurulu; geri çekilen ya da reddedilip uygulanmayan kurul basılmaz.
export type FormKurulu = Pick<KmHataliKurulu, 'karar' | 'ciddiyet' | 'gerekce' | 'yazan' | 'zaman' | 'satirlar'>;
export interface HataliFormGirdisi { inceleme: KmHataliIncelemeCevabi; kanit: readonly string[]; kurul?: FormKurulu | null }

const bilgi = (satirlar: readonly (readonly [string, string | null | undefined])[]): KutuOgesi =>
  ({ tur: 'bilgi', satirlar: satirlar.flatMap(([a, d]) => (d == null || d.trim() === '' ? [] : [[a, d] as const])) });
const isaret = (s: KmFormOlcumu['sonuc']): string[] => [s === 'uygun' ? 'X' : '', s === 'uygun_degil' ? 'X' : '', s !== 'uygun' && s !== 'uygun_degil' ? 'X' : ''];

const imzaMetni = ({ hal, imza }: FormKurulu['satirlar'][number]): string => (imza === null ? 'İmzalanmadı'
  : [`${hal === 'uygun' ? 'Uygun' : 'Uygun değil'}, ${imza.kisi}, ${belgeTarihi(imza.zaman)}`, imza.yerine ? 'birimin yerine' : null, imza.aciklama].filter(Boolean).join('; '));

export function hataliFormuKagidi({ inceleme: c, kanit, kurul = null }: HataliFormGirdisi, bant: FormBandi, logo: BelgeLogosu | null): FormKagidi {
  const k = c.kayit;
  const son = c.incelemeler.at(-1);
  const lotNo = k.lot?.karantina ?? null;
  const benzer = [
    [`Bu parça, OP ${k.isEmri.opNo}`, c.benzer.parcaOperasyon] as const,
    ...(c.benzer.makineNeden === null || k.makine === null ? [] : [[`${k.makine.kod}, ${k.hurdaNedeni.ad}`, c.benzer.makineNeden] as const]),
  ].filter(([, b]) => b.kayit > 0);
  const satirlar: KalemSatiri[] = (son?.olcumler ?? []).map((o, i) => ({
    hucreler: [String(i + 1), o.ad, o.istenen ?? '', o.olculen ?? '', ...isaret(o.sonuc)],
    altlar: [null, null, o.alt || o.ust ? `sınır ${o.alt || '—'} / ${o.ust || '—'}` : null, null, null, null, null],
  }));
  return {
    belgeAdi: `${HATALI_FORMU_BASLIGI} ${lotNo ?? k.uretimEmri.emirNo}`,
    baslik: HATALI_FORMU_BASLIGI,
    bant, logo,
    kunye: [['Üretim emri', k.uretimEmri.emirNo], ['Hatalı lot', lotNo ?? 'Yok'], ['Ayrıldığı tarih', belgeTarihi(k.zaman)]],
    giris: [
      { tur: 'kutular', kutular: [
        { baslik: 'Parça ve hata', ogeler: [{ tur: 'ad', metin: `${k.uretimEmri.parcaNo} ${k.uretimEmri.parcaAd}`.trim() },
          bilgi([['Hatalı', `${k.adet} adet`], ['Neden', k.hurdaNedeni.ad], ['Operasyon', `OP ${k.isEmri.opNo} ${k.isEmri.ad}`],
            ['Çıktığı makine', k.makine ? `${k.makine.kod} ${k.makine.ad}` : 'Bilinmiyor'], ['Operatör', k.kisi.ad], ['Operatörün notu', k.aciklama]])] },
        { baslik: 'Lotlar', ogeler: [bilgi([['Geldiği lot', k.lot?.kaynak], ['Kontrol lotu', k.kontrolLotu ? `${k.kontrolLotu.sira} / ${k.kontrolLotu.toplam}` : null], ['Hatalının lotu', lotNo], ['Sağlamların lotu', c.saglam?.lotNo],
          ['Lottaki sağlam', c.saglam?.adet == null ? null : `${c.saglam.adet} adet`], ['Reworkün lotu', k.lot?.dogan]]),
        ...(lotNo === null ? [{ tur: 'satir', metin: 'Lot numarası yok.', soluk: true } as const] : [])] },
      ] },
      { tur: 'kutular', kutular: [
        { baslik: 'Kök neden ve bulgu', ogeler: [bilgi([['Kök neden', son?.kokNeden == null ? '—' : HATALI_KOK_NEDEN_ADLARI[son.kokNeden]], ['Bulgu', son?.bulgu ?? '—'],
          ['İnceleyen', son === undefined ? null : `${son.kisiAd ?? '—'}, ${belgeTarihi(son.zaman)}`]])] },
        { baslik: 'Önceki 90 günde aynı hata', ogeler: benzer.length === 0
          ? [{ tur: 'satir', metin: 'Kayıt yok.', soluk: true }]
          : [bilgi(benzer.map(([ad, b]) => [ad, `${b.kayit} kayıt, ${b.adet} adet${b.sonZaman === null ? '' : `; son ${belgeTarihi(b.sonZaman)}`}`] as const))] },
      ] },
    ],
    sutunlar: [
      { baslik: 'No', genislik: 5, hiza: 'orta' }, { baslik: 'Ölçülen karakteristik', genislik: 38 }, { baslik: 'İstenen', genislik: 14 },
      { baslik: 'Ölçülen', genislik: 13, hiza: 'orta' }, { baslik: 'Uygun', genislik: 10, hiza: 'orta' }, { baslik: 'Uygun değil', genislik: 10, hiza: 'orta' },
      { baslik: 'Bakılmadı', genislik: 10, hiza: 'orta' },
    ],
    satirlar,
    toplamEtiketSutunu: 2,
    toplamlar: [],
    ...(satirlar.length === 0 ? { tabloAlti: 'Ölçüm girilmedi.' } : {}),
    alt: [
      ...(kurul === null ? [] : [{ tur: 'kutular' as const, kutular: [
        { baslik: 'Kurul imzaları', ogeler: [bilgi(kurul.satirlar.map((s) => [`${HATALI_KURUL_BIRIM_ADLARI[s.birim]}${s.onay ? ' (onaylar)' : ''}`, imzaMetni(s)] as const))] },
      ] }]),
      { tur: 'kutular', kutular: [
        { baslik: 'Kanıt', ogeler: kanit.length === 0 ? [{ tur: 'satir', metin: 'Eklenmedi.', soluk: true }] : [{ tur: 'liste', maddeler: kanit, numarali: true }] },
        { baslik: 'Kalite kararı', ogeler: [
          // Beş seçenek yarım sayfalık kutuya tek satırda sığmaz.
          k.karar === null && kurul !== null
            ? bilgi([['Karar', `${HATALI_KARAR_ADLARI[kurul.karar]}; kurul imzasında`], ['Ciddiyet', kurul.ciddiyet], [kurul.karar === 'sartli_kabul' ? 'Şart' : 'Gerekçe', kurul.gerekce],
              ['Kararı yazan', kurul.yazan], ['Yazıldığı tarih', belgeTarihi(kurul.zaman)]])
            : k.karar === null
            ? { tur: 'form', satirlar: [{ etiket: 'Karar', para: [HATALI_KARAR_ADLARI.kabul, HATALI_KARAR_ADLARI.sartli_kabul] }, { etiket: '', para: [HATALI_KARAR_ADLARI.rework, HATALI_KARAR_ADLARI.hurda, HATALI_KARAR_ADLARI.red] }, { etiket: 'Gerekçe' }, { etiket: 'Kararı veren' }, { etiket: 'Tarih' }] }
            : bilgi([['Karar', HATALI_KARAR_ADLARI[k.karar]], [k.karar === 'sartli_kabul' ? 'Şart' : 'Gerekçe', k.kararNotu], ['NCR no', c.ncrNo], ['Kararı veren', k.kararKisi?.ad],
              ['Karar tarihi', k.kararZamani === null ? null : belgeTarihi(k.kararZamani)]]),
          { tur: 'bosluk', yukseklik: 1 }, { tur: 'cerceve', yukseklik: 9, etiket: 'İmza' },
        ] },
      ] },
    ],
    devamAlt: 'Karar sonraki sayfada',
  };
}
