import { raporDegeri, raporSiniri, raporSonucu } from './olcum-raporu.ts';
import type { BelgeLogosu } from './pdf/belge-pdf.ts';
import { belgeTarihi } from './satin-alma-belgeleri.ts';
import type { FormBandi, FormBlogu, FormKagidi, KalemSatiri } from './satin-alma-form-pdf.ts';
import type { KmFaiIcerigi, KmFaiSecimi } from './sozlesme/kalite-merkezi-belge-kaydi.ts';

// 4877 D4a: ilk parça muayene raporunun (AS9102) üç formu. Kaydı olmayan alan "Yok" basılır. Saf: DOM, ağ ve saat yok.
export const FAI_BASLIGI = 'İLK PARÇA MUAYENE RAPORU';
export const FAI_NEDEN_ADLARI: Record<KmFaiSecimi['faiNedeni'], string> = {
  'yeni-parca': 'Yeni parça', tasarim: 'Tasarım ya da revizyon değişti', proses: 'Proses, yer ya da program değişti', tedarikci: 'Tedarikçi ya da malzeme değişti',
  takim: 'Takım ya da fikstür değişti', 'uzun-ara': 'Üretime iki yıl ya da daha uzun ara verildi',
};
export const FAI_KAPSAM_ADLARI: Record<KmFaiSecimi['kapsam'], string> = { tam: 'Tam FAI', kismi: 'Kısmi FAI' };
export const OZEL_PROSES_BELGESI = 'Özel proses sertifikası';
// Kısmi raporda ölçülmeyen ölçü beklenir; uygun olmayan her ikisinde de raporu açık bırakır.
export const FAI_ACIK = 'FAI tamamlanmadı';
export const faiAcikMi = (r: Pick<KmFaiIcerigi['rapor'], 'sinirDisi' | 'olculmemis'>, kapsam: KmFaiSecimi['kapsam']): boolean => r.sinirDisi > 0 || (kapsam === 'tam' && r.olculmemis > 0);
// Parçaya bağlı sertifika başka işin olabilir; bu emrin dış işlemini yalnız emre bağlı olan karşılar. Sertifika op'a bağlı değildir,
// satır onu tek tek göstermez, belge satırlarına yollar.
export const emreBagliOzelProses = (f: Pick<KmFaiIcerigi, 'belgeler'>): boolean => f.belgeler.some((b) => b.tur === OZEL_PROSES_BELGESI && !b.parcadan);
export const disIslemSertifikasi = (f: Pick<KmFaiIcerigi, 'belgeler'>): string => (emreBagliOzelProses(f) ? 'Belge satırlarında' : YOK);
const YOK = 'Yok';
const dolu = (v: string | null | undefined): string => (v === null || v === undefined || v.trim() === '' ? YOK : v.trim());
const parcadan = (b: KmFaiIcerigi['belgeler'][number]): string | null => (b.parcadan ? 'Parçaya bağlı' : null);
const liste = (l: readonly string[]): string => dolu([...new Set(l)].join(', '));

export function faiKagitlari(f: KmFaiIcerigi, secim: KmFaiSecimi, belge: { no: string; tarih: string; kisi: string }, bant: FormBandi, logo: BelgeLogosu | null): FormKagidi[] {
  const r = f.rapor;
  const resimler = [...new Set(r.satirlar.map((s) => `${s.resim}, Rev ${dolu(s.revizyon)}`))];
  const parca = `${r.parcaNo} ${r.parcaAd}`.trim();
  const ortak = (form: string): Pick<FormKagidi, 'belgeAdi' | 'baslik' | 'bant' | 'logo' | 'kunye' | 'toplamEtiketSutunu' | 'toplamlar' | 'devamAlt'> => ({
    belgeAdi: `${FAI_BASLIGI} ${belge.no}`, baslik: `${FAI_BASLIGI}, ${form}`, bant, logo,
    kunye: [['FAI no', belge.no], ['Parça no', r.parcaNo], ['Üretim emri', r.emirNo], ['Tarih', belgeTarihi(belge.tarih)]],
    toplamEtiketSutunu: 1, toplamlar: [], devamAlt: 'Devamı sonraki sayfada',
  });
  const imza: FormBlogu[] = [{ tur: 'kutular', kutular: [
    { baslik: 'Hazırlayan', ogeler: [{ tur: 'bilgi', satirlar: [['Ad', belge.kisi], ['Tarih', belgeTarihi(belge.tarih)]] }] },
    { baslik: 'Kalite onayı', ogeler: [{ tur: 'cerceve', yukseklik: 12, etiket: 'Ad, imza' }] },
  ] }];
  const belgeler = f.belgeler.map((b): KalemSatiri => ({ hucreler: [b.tur, b.no, dolu(b.gecerlilik).replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$3.$2.$1')], altlar: [parcadan(b), null, null] }));
  const form1: FormKagidi = {
    ...ortak('FORM 1'),
    giris: [{ tur: 'kutular', kutular: [
      { baslik: 'Parça', ogeler: [{ tur: 'ad', metin: parca }, { tur: 'bilgi', satirlar: [['Teknik resim', liste(resimler)], ['Seri ya da lot no', liste(f.lotlar)], ['Emir adedi', String(r.emirAdedi)]] }] },
      { baslik: 'Muayene', ogeler: [{ tur: 'bilgi', satirlar: [['Kapsam', FAI_KAPSAM_ADLARI[secim.kapsam]], ['Neden', FAI_NEDEN_ADLARI[secim.faiNedeni]], ['Firma', dolu(f.kurum)], ['Müşteri', dolu(f.musteri)], ['Sipariş no', dolu(f.siparisNo)]] }] },
    ] }],
    sutunlar: [{ baslik: 'Belge türü', genislik: 34 }, { baslik: 'Belge no', genislik: 40 }, { baslik: 'Geçerlilik', genislik: 26 }],
    satirlar: belgeler.length > 0 ? belgeler : [{ hucreler: ['Sertifika ve test raporu', YOK, YOK] }],
    alt: [
      { tur: 'kutular', kutular: [{ baslik: 'Sonuç', ogeler: [{ tur: 'bilgi', satirlar: [
        ...(faiAcikMi(r, secim.kapsam) ? [['Durum', FAI_ACIK] as const] : []), ['Ölçü sayısı', String(r.satirlar.length)], ['Ölçülmedi', String(r.olculmemis)], ['Uygun değil', String(r.sinirDisi)], ['Uygunsuzluk kayıtları', liste(f.ncrler)],
      ] }] }] },
      ...imza,
    ],
  };
  const malzeme = f.malzemeler.map((m): KalemSatiri => ({
    hucreler: ['Malzeme', { ad: `${m.kod} ${m.ad}`.trim() }, liste([m.lotNo ?? '', m.partiNo === null ? '' : `Parti ${m.partiNo}`, m.dokumNo === null ? '' : `Döküm ${m.dokumNo}`].filter(Boolean)), liste([m.sertifikaNo ?? '', ...m.belgeler].filter(Boolean))],
  }));
  const proses = f.ozelProsesler.map((p): KalemSatiri => ({ hucreler: ['Dış işlem', { ad: `Op ${String(p.opNo)} ${p.ad}` }, liste([p.firma ?? '', p.siparisNo ?? ''].filter(Boolean)), disIslemSertifikasi(f)] }));
  const form2: FormKagidi = {
    ...ortak('FORM 2'),
    giris: [{ tur: 'kutular', kutular: [{ baslik: 'Emre çıkılan malzeme, dış işlem ve sertifikalar', ogeler: [{ tur: 'ad', metin: parca }] }] }],
    sutunlar: [{ baslik: 'Tür', genislik: 13 }, { baslik: 'Malzeme ya da işlem', genislik: 35 }, { baslik: 'Lot ya da firma', genislik: 27 }, { baslik: 'Sertifika', genislik: 25 }],
    satirlar: [
      ...(malzeme.length > 0 ? malzeme : [{ hucreler: ['Malzeme', { ad: YOK }, '', ''] }]),
      ...(f.lotsuzMalzeme > 0 ? [{ hucreler: ['Malzeme', { ad: `Lotu yazılmamış ${String(f.lotsuzMalzeme)} çıkış` }, YOK, YOK] }] : []),
      ...(proses.length > 0 ? proses : [{ hucreler: ['Dış işlem', { ad: YOK }, '', ''] }]),
      ...f.belgeler.map((b): KalemSatiri => ({ hucreler: ['Belge', { ad: b.tur }, parcadan(b) ?? '', b.no] })),
    ],
    alt: imza,
  };
  const form3: FormKagidi = {
    ...ortak('FORM 3'),
    giris: [{ tur: 'kutular', kutular: [
      { baslik: 'Ölçüler', ogeler: [{ tur: 'ad', metin: parca }, { tur: 'bilgi', satirlar: [['Teknik resim', liste(resimler)]] }] },
      { baslik: 'Özet', ogeler: [{ tur: 'bilgi', satirlar: [['Ölçü sayısı', String(r.satirlar.length)], ['Ölçülmedi', String(r.olculmemis)], ['Uygun değil', String(r.sinirDisi)]] }] },
    ] }],
    sutunlar: [
      { baslik: 'No', genislik: 7, hiza: 'orta' }, { baslik: 'Ölçü', genislik: 28 }, { baslik: 'Sınır', genislik: 19 }, { baslik: 'Ölçülen', genislik: 13, hiza: 'orta' },
      { baslik: 'Alet ve ölçen', genislik: 20 }, { baslik: 'Sonuç', genislik: 13, hiza: 'orta' },
    ],
    satirlar: r.satirlar.map((s) => ({
      hucreler: [String(s.no), s.nominal, raporSiniri(s), raporDegeri(s), s.son?.alet ?? '', raporSonucu(s)],
      altlar: [null, [s.kritik ? 'Kritik' : '', s.kaldirildi ? 'Resimden kaldırıldı' : '', resimler.length > 1 ? `${s.resim}, Rev ${dolu(s.revizyon)}` : ''].filter(Boolean).join(' · ') || null, null, s.son === null ? null : belgeTarihi(s.son.zaman), s.son?.kisi ?? null, null],
    })),
    alt: imza,
  };
  return [form1, form2, form3];
}
