import { KOD_ONEKI } from '#paylasilan/kod-sozlugu.ts';
import type { Sablon, SablonTuru } from '#paylasilan/sozlesme/etiket-merkezi.ts';
import { FORM_SABLONLARI } from './form-sablonlari.ts';
import { ORTAK_CIZIMLER } from './tablo-cizimleri.ts';
import { adliKunye, hataliKunyesi, koliKunyesi, malzemeKunyesi, rafKunyesi, refakatKunyesi, uretimKunyesi, type KaynakGirdisi } from './kunye-kurallar.ts';
import { cm1Yaz } from './kod-yaz.ts';
import { yerlesimleriUret } from './yerlesimler.ts';
import { altSatir, ana, baslik as govdeBasligi, bant, kareSablonu, ozel, satir, seritSablonu, yanSatir, type SeritGirdisi } from './serit.ts';
import { REFAKAT_ADIM_SAYISI, REFAKAT_ALT_CIZGI, REFAKAT_SATIR_ARALIGI, SATIR_BASI, refakatAdimlari, type AlanDegerleri } from './kurallar.ts';

// Hazır şablonlar kodda durur: kullanıcı şablonu gelince bunlar kopyalanıp değiştirilecek. Ölçüler mm.
// Piktogram alanı "<karo>:<piktogram>" (paylasilan/etiket-piktogramlari.ts).
// Alan "=" ile başlarsa sabit metindir. Konum kodu 20 karaktere kadar kesilmeden sığar (stok_konum_kod_bicimi, EM-13). Raf etiketi Fabrika Haritası rafından (#116). Bugünkü baskılarla aynı içerik: konum ve malzeme (stok/Etiketler.tsx),
// lot (stok/LotEtiketi.tsx), refakat kartı (stok/RefakatKarti.tsx).

const KOD_ALANLARI = [
  { anahtar: 'kodBaslik', ad: 'Kod başlığı (tür ve etiketi tanıtan değer)' }, { anahtar: 'kodBilgi', ad: 'Kod bilgi yazısı (tür, alanlar, basım)' },
  { anahtar: 'kodBilgiKisa', ad: 'Kod bilgi yazısı, kısa (tür ve basım)' }, { anahtar: 'kodBasim', ad: 'Kod basım tarihi (Basım GG.AA.YYYY)' },
];
const ALANLAR_TEMEL: Record<SablonTuru, { anahtar: string; ad: string }[]> = {
  konum: [{ anahtar: 'qr', ad: 'Kod (LOC)' }, { anahtar: 'kod', ad: 'Konum kodu' }, { anahtar: 'ad', ad: 'Konum adı' }, { anahtar: 'yer', ad: 'Salon ve kutu türü' }],
  raf: [{ anahtar: 'qr', ad: 'Kod (RAF)' }, { anahtar: 'kod', ad: 'Raf kodu' }, { anahtar: 'ad', ad: 'Raf adı' }, { anahtar: 'yer', ad: 'Bölüm, bölme ve kat' }, { anahtar: 'depo', ad: 'Depo (bölüm adı)' }, { anahtar: 'bolmeKatKisa', ad: 'Bölme × kat' }],
  malzeme: [{ anahtar: 'qr', ad: 'Kod (MLZ)' }, { anahtar: 'ad', ad: 'Malzeme adı' }, { anahtar: 'kod', ad: 'Stok kodu' }, { anahtar: 'kart', ad: 'Kart no' }],
  lot: [
    { anahtar: 'qr', ad: 'Kod (LOT)' }, { anahtar: 'lotNo', ad: 'Lot no' }, { anahtar: 'malzeme', ad: 'Malzeme' }, { anahtar: 'kart', ad: 'Kart ve tür' },
    { anahtar: 'parti', ad: 'Parti, döküm, sertifika' }, { anahtar: 'giris', ad: 'Giriş, miktar, belge' },
    { anahtar: 'durumBant', ad: 'Durum (Mal kabul, Serbest, Hatalı, Şartlı kabul, Red)' }, { anahtar: 'durumAlt', ad: 'Durum açıklaması' }, { anahtar: 'bantSimge', ad: 'Durum piktogramı' },
    { anahtar: 'bakiye', ad: 'Bu etiketin miktarı ve konumu' }, { anahtar: 'basimZamani', ad: 'Basım zamanı' }, { anahtar: 'tur', ad: 'Malzeme türü' },
    { anahtar: 'olcu', ad: 'Ölçü' }, { anahtar: 'kalite', ad: 'Kalite' }, { anahtar: 'temper', ad: 'Durum (ısıl işlem / temper)' }, { anahtar: 'islem', ad: 'İşlem' },
    { anahtar: 'tedarikci', ad: 'Tedarikçi' }, { anahtar: 'girisKaynagi', ad: 'Giriş günü, mal kabul ve sipariş no' }, { anahtar: 'sertifika', ad: 'Sertifika, döküm, parti' }, { anahtar: 'girisSatiri', ad: 'Giriş, miktar, mal kabul' }, { anahtar: 'gkk', ad: 'GKK no ve sonucu' }, { anahtar: 'gkkOzet', ad: 'GKK tarihi ve sonucu' },
    { anahtar: 'turEtiketi', ad: 'Tür (MAL KABUL, GKK, DEPO)' }, { anahtar: 'yapildigi', ad: 'Çıktığı yer (mal kabul, GKK)' }, { anahtar: 'sonraki', ad: 'Sonraki yer (GKK, depo kabul, depo konumu)' },
    { anahtar: 'adet', ad: 'Bu etiketin miktarı' }, { anahtar: 'statu', ad: 'Kalite durumu (statü)' }, { anahtar: 'olcuKalite', ad: 'Ölçü, kalite, durum' },
  ],
  refakat: [
    { anahtar: 'qr', ad: 'Kod (UE ya da RP)' }, { anahtar: 'emirNo', ad: 'Emir no' }, { anahtar: 'urunAd', ad: 'Ürün adı' }, { anahtar: 'urunKod', ad: 'Parça no' }, { anahtar: 'revizyon', ad: 'Revizyon kodu (Rev …)' },
    { anahtar: 'adetTermin', ad: 'Adet ve termin' }, { anahtar: 'parti', ad: 'Parti' }, { anahtar: 'basim', ad: 'Basım tarihi' },
    { anahtar: 'adimlar', ad: 'İşlem sırası' }, { anahtar: 'rota', ad: 'Rota (adım başına satır)' }, { anahtar: 'lot', ad: 'Lot, parti, döküm, sertifika' },
    { anahtar: 'adet', ad: 'Adet' }, { anahtar: 'termin', ad: 'Termin' }, { anahtar: 'adim1Ad', ad: 'İşlem satırları (no, ad, yer, piktogram)' },
    { anahtar: 'lotNo', ad: 'Lot no' }, { anahtar: 'lotEk', ad: 'Döküm, sertifika, tedarikçi partisi' }, { anahtar: 'kopya', ad: 'Kopya sırası (n/N)' },
    { anahtar: 'kartKodu', ad: 'Refakat kodu (elle yazılacak, RP …)' }, { anahtar: 'adetBaslik', ad: 'Adet başlığı (kart ya da emir)' },
    { anahtar: 'adetEmir', ad: 'Emir adedi (kartta küçük)' }, { anahtar: 'lotMalzeme', ad: 'Hammadde adı (lot bandında)' },
  ],
  istasyon: [{ anahtar: 'qr', ad: 'Kod (LOC)' }, { anahtar: 'kod', ad: 'İstasyon kodu' }, { anahtar: 'ad', ad: 'İstasyon adı' }],
  'kalite-durum': [
    { anahtar: 'qr', ad: 'Kod (LOT)' }, { anahtar: 'durum', ad: 'Kalite durumu' }, { anahtar: 'lotNo', ad: 'Lot no' }, { anahtar: 'malzeme', ad: 'Malzeme adı ve kodu' },
    { anahtar: 'miktar', ad: 'Miktar, birim ve konum' }, { anahtar: 'kararSimge', ad: 'Karar piktogramı' },
    { anahtar: 'kart', ad: 'Kart ve tür' }, { anahtar: 'parti', ad: 'Parti, döküm, sertifika' }, { anahtar: 'giris', ad: 'Giriş, miktar, belge' },
    { anahtar: 'durumBant', ad: 'Durum (Mal kabul, Serbest, Hatalı, Şartlı kabul, Red)' }, { anahtar: 'durumAlt', ad: 'Durum açıklaması' }, { anahtar: 'bantSimge', ad: 'Durum piktogramı' },
    { anahtar: 'bakiye', ad: 'Bu etiketin miktarı ve konumu' }, { anahtar: 'basimZamani', ad: 'Basım zamanı' }, { anahtar: 'tur', ad: 'Malzeme türü' },
    { anahtar: 'olcu', ad: 'Ölçü' }, { anahtar: 'kalite', ad: 'Kalite' }, { anahtar: 'temper', ad: 'Durum (ısıl işlem / temper)' }, { anahtar: 'islem', ad: 'İşlem' },
    { anahtar: 'tedarikci', ad: 'Tedarikçi' }, { anahtar: 'girisKaynagi', ad: 'Giriş günü, mal kabul ve sipariş no' }, { anahtar: 'sertifika', ad: 'Sertifika, döküm, parti' }, { anahtar: 'girisSatiri', ad: 'Giriş, miktar, mal kabul' }, { anahtar: 'gkk', ad: 'GKK no ve sonucu' }, { anahtar: 'gkkOzet', ad: 'GKK tarihi ve sonucu' },
    { anahtar: 'turEtiketi', ad: 'Tür (MAL KABUL, GKK, DEPO)' }, { anahtar: 'yapildigi', ad: 'Çıktığı yer (mal kabul, GKK)' }, { anahtar: 'sonraki', ad: 'Sonraki yer (GKK, depo kabul, depo konumu)' },
    { anahtar: 'adet', ad: 'Bu etiketin miktarı' }, { anahtar: 'statu', ad: 'Kalite durumu (statü)' }, { anahtar: 'olcuKalite', ad: 'Ölçü, kalite, durum' },
  ],
  'hatali-parca': [
    { anahtar: 'qr', ad: 'Kod (UE, parçanın emri)' }, { anahtar: 'durum', ad: 'Durum (karar)' }, { anahtar: 'emirNo', ad: 'Emir no' }, { anahtar: 'parca', ad: 'Parça no ve adı' },
    { anahtar: 'islem', ad: 'İşlem no ve adı' }, { anahtar: 'lot', ad: 'Hatalı parçanın lotu' }, { anahtar: 'adetNeden', ad: 'Adet ve hurda nedeni' }, { anahtar: 'ayiran', ad: 'Ayıran ve zaman' },
    { anahtar: 'karar', ad: 'Karar veren, zaman, NCR no, not' }, { anahtar: 'kararSimge', ad: 'Karar piktogramı' },
  ],
  'sevk-koli': [
    { anahtar: 'qr', ad: 'Kod (UE, kalemin emri)' }, { anahtar: 'musteri', ad: 'Müşteri' }, { anahtar: 'musteriSiparisNo', ad: 'Müşteri sipariş no' }, { anahtar: 'parca', ad: 'Parça no ve adı' },
    { anahtar: 'revizyon', ad: 'Revizyon (emre seçilen)' }, { anahtar: 'lot', ad: 'Sevkin lotu ya da "Birden çok lot"' },
    { anahtar: 'adet', ad: 'Koli içi adet' }, { anahtar: 'koli', ad: 'Koli sırası (n/N)' }, { anahtar: 'koliSira', ad: 'Koli sırası, kısa' }, { anahtar: 'adetSayi', ad: 'Koli içi adet, sayı' }, { anahtar: 'adetBaslik', ad: 'Adet başlığı (koli içi ya da kalem toplamı)' }, { anahtar: 'emirNo', ad: 'Emir no' }, { anahtar: 'sevk', ad: 'Sevk tarihi ve belge no' },
  ],
  // Teslimde basılan malzeme etiketi (4404): değerler teslim kaydından; yapıldığı kaynak, sonraki seçilen hedef yer.
  teslim: [
    { anahtar: 'qr', ad: 'Kod (TS)' }, { anahtar: 'turEtiketi', ad: 'Tür (DEPO, OP ÇIKIŞI)' }, { anahtar: 'tsNo', ad: 'Teslim no' }, { anahtar: 'parca', ad: 'Parça no ve adı' }, { anahtar: 'adet', ad: 'Adet' },
    { anahtar: 'statu', ad: 'Statü (adım sonrası)' }, { anahtar: 'yapildigi', ad: 'Çıktığı yer ve adım' }, { anahtar: 'sonraki', ad: 'Sonraki adım' },
    { anahtar: 'emirNo', ad: 'Emir no' }, { anahtar: 'lot', ad: 'Lot' }, { anahtar: 'gonderen', ad: 'Gönderen ve zaman' },
    { anahtar: 'kartAdi', ad: 'Etiketin adı (malzeme kartı ya da etiketi)' }, { anahtar: 'kartNo', ad: 'Üretim lotu no, yoksa teslim no' }, { anahtar: 'altNo', ad: 'Teslim no ya da lot, küçük' },
    { anahtar: 'cikanOp', ad: 'Çıktığı adım (OP) ya da DEPO' }, { anahtar: 'cikanYer', ad: 'Çıktığı yerin adı' }, { anahtar: 'sonrakiOp', ad: 'Sonraki adım (OP) ya da DEPO, SEVK' }, { anahtar: 'sonrakiYer', ad: 'Sonraki yerin adı' },
    { anahtar: 'statuUst', ad: 'Statü, ilk satır' }, { anahtar: 'statuAlt', ad: 'Statü, ikinci satır (sonrası)' }, { anahtar: 'gonderenKisi', ad: 'Gönderen' }, { anahtar: 'gonderenZaman', ad: 'Gönderme zamanı' },
  ],
  deneme: [{ anahtar: 'qr', ad: 'Kod (DataMatrix)' }, { anahtar: 'kimlik', ad: 'Kod (QR, yalnız kimlik)' }, { anahtar: 'yazici', ad: 'Dil ve çözünürlük' }],
};
// Ortak künyenin gözleri (kunye-cizimi.ts); küçük etiketin aynı gözleri K ile biter.
const KUNYELI_TURLER: ReadonlySet<SablonTuru> = new Set(['teslim', 'lot', 'kalite-durum', 'hatali-parca']);
const BASIM_ALANI = { anahtar: 'basimYazi', ad: 'Basım günü ya da kaçıncı basım' };
const KUNYE_ALANLARI = [
  { anahtar: 'kParca', ad: 'Parça ya da malzeme' }, { anahtar: 'kParcaAlt', ad: 'Ölçü ve kalite' }, { anahtar: 'kParcaUzun', ad: 'Uzun parça adı, altındakiyle' }, { anahtar: 'kEmir', ad: 'Emir no' }, { anahtar: 'kEmirUzun', ad: 'Emir no, iki satır' }, { anahtar: 'kProje', ad: 'Proje' },
  { anahtar: 'kCikisUst', ad: 'Çıktığı' }, { anahtar: 'kCikisAlt', ad: 'Çıktığı yer' }, { anahtar: 'kCikisTek', ad: 'Çıktığı, tek parça' },
  { anahtar: 'kSonucUst', ad: 'Sonraki ya da karar' }, { anahtar: 'kSonucAlt', ad: 'Sonraki yer ya da karar notu' }, { anahtar: 'kSonucTek', ad: 'Sonraki ya da karar, tek parça' }, { anahtar: 'kSimge', ad: 'Hâl piktogramı' },
  { anahtar: 'kAdet', ad: 'Adet' }, { anahtar: 'kStatu', ad: 'Statü' }, { anahtar: 'kStatuAlt', ad: 'Statü açıklaması ya da neden' }, { anahtar: 'kGkk', ad: 'GKK no' }, { anahtar: 'kGkkAlt', ad: 'GKK tarihi ve sonucu' },
  { anahtar: 'kKim', ad: 'Gönderen, ayıran ya da giriş' }, { anahtar: 'kKimAlt', ad: 'Zamanı ya da belgesi' }, { anahtar: 'kKaynak', ad: 'Ham madde lotu ya da tedarikçi' }, { anahtar: 'kKaynakAlt', ad: 'Ham madde ya da sertifika' },
  { anahtar: 'kSonAdi', ad: 'Son gözün adı' }, { anahtar: 'kSon', ad: 'Teslim no, ayrılan ya da karar veren' }, { anahtar: 'kSonAlt', ad: 'Ayrıldığı işler ya da karar zamanı' },
  ...['Parca', 'ParcaAlt', 'ParcaUzun', 'Emir', 'Statu', 'Gkk', 'Kim', 'Kaynak', 'Son'].map((g) => ({ anahtar: `k${g}K`, ad: `Küçük etikette ${g}` })), BASIM_ALANI,
];
// Künyesi olmayan türlerin ortak ızgaradaki gözleri (tablo-cizimleri.ts).
const KIMLIK_ALANLARI = KUNYE_ALANLARI.filter((a) => ['kParca', 'kParcaAlt', 'kParcaUzun', 'kEmir', 'kEmirUzun', 'kProje', 'kSimge', 'basimYazi'].includes(a.anahtar));
const AD_ALANI = { anahtar: 'yAd', ad: 'Adı ya da neden olmadığı' };
const GOZ_ALANLARI: Partial<Record<SablonTuru, { anahtar: string; ad: string }[]>> = {
  konum: [BASIM_ALANI], istasyon: [AD_ALANI, BASIM_ALANI], malzeme: [AD_ALANI, BASIM_ALANI],
  raf: [{ anahtar: 'salon', ad: 'Salon' }, { anahtar: 'ySalon', ad: 'Salon ya da neden olmadığı' }, { anahtar: 'yDepo', ad: 'Depo ya da neden olmadığı' }, { anahtar: 'yBolmeKat', ad: 'Bölme × kat ya da neden olmadığı' }, AD_ALANI, BASIM_ALANI],
  'sevk-koli': [
    ...KIMLIK_ALANLARI, { anahtar: 'kBelge', ad: 'Sevk belge no' }, { anahtar: 'kMusteri', ad: 'Müşteri' }, { anahtar: 'kKoliAdetAdi', ad: 'Adet başlığı (koli içi ya da kalem toplamı)' }, { anahtar: 'kKoliAdet', ad: 'Adet' },
    { anahtar: 'kMusteriSiparisNo', ad: 'Müşteri sipariş no' }, { anahtar: 'kSevkTarihi', ad: 'Sevk tarihi' }, { anahtar: 'kLot', ad: 'Lot no' }, { anahtar: 'kKodYok', ad: 'Karekodun neden olmadığı' },
  ],
  refakat: [
    ...KIMLIK_ALANLARI, { anahtar: 'kAdet', ad: 'Kart adedi' }, { anahtar: 'kAdetAlt', ad: 'Emir adedi' }, { anahtar: 'kKaynak', ad: 'Ham madde lotu' }, { anahtar: 'kKaynakAlt', ad: 'Ham madde, döküm ve sertifika' },
    { anahtar: 'kTermin', ad: 'Termin' }, { anahtar: 'kRota', ad: 'Rota revizyonu' }, { anahtar: 'kGkk', ad: 'Ham madde GKK no' }, { anahtar: 'kKartKodu', ad: 'Refakat kodu (elle yazılacak)' },
  ],
};
export const ALANLAR: Record<SablonTuru, { anahtar: string; ad: string }[]> = Object.fromEntries(
  Object.entries(ALANLAR_TEMEL).map(([tur, liste]) => [tur, tur === 'deneme' ? liste : [...liste, ...(KUNYELI_TURLER.has(tur as SablonTuru) ? KUNYE_ALANLARI : GOZ_ALANLARI[tur as SablonTuru] ?? []), ...KOD_ALANLARI]]),
) as Record<SablonTuru, { anahtar: string; ad: string }[]>;

type Ek = { ters?: boolean; kosul?: string; mono?: boolean; ortala?: boolean; saga?: boolean };
// Kod yeri: DataMatrix (varsayılan) ya da QR; alan özet kodu (CM1) taşır, yazıcı denemesinde ikinci kod yalnız kimliği.
const kodOge = (x: number, y: number, boyut: number, alan = 'qr', simge?: 'dm' | 'qr') => ({ tur: 'kod' as const, x, y, boyut, alan, ...(simge === undefined ? {} : { simge }) });
const metin = (x: number, y: number, genislik: number, yukseklik: number, yaziMm: number, alan: string, kalin = false, ek: Ek = {}) =>
  ({ tur: 'metin' as const, x, y, genislik, yukseklik, yaziMm, kalin, alan, ...ek });
const kutu = (x: number, y: number, genislik: number, yukseklik: number, kalinlik = 0.3, kosul?: string) =>
  ({ tur: 'kutu' as const, x, y, genislik, yukseklik, kalinlik, ...(kosul === undefined ? {} : { kosul }) });
const simge = (x: number, y: number, boyut: number, alan: string, kosul?: string) =>
  ({ tur: 'simge' as const, x, y, boyut, alan, ...(kosul === undefined ? {} : { kosul }) });
// Alan başlığı: 1,9 mm büyük harf; değeri olmayan satırın başlığı basılmaz.
const baslik = (x: number, y: number, genislik: number, metni: string, kosul?: string) => metin(x, y, genislik, 2.2, 1.9, `=${metni}`, false, kosul === undefined ? {} : { kosul });

// Refakat kartında işlem satırı (EM-27, 2907): no, ad, yer ve işaret (fason ya da çıkış); satır altında ince çizgi. İmza kutusu yok
// (2907-1 a), elle kayıt kutusu da yok (2932: kullanıcı kaldırdı). Satır aralığı REFAKAT_SATIR_ARALIGI: on beş satır işlem başlığından alt çizgiye yayılır.
const refakatAdimi = (i: number) => {
  const y = 65 + (i - 1) * REFAKAT_SATIR_ARALIGI;
  const ad = `adim${i}Ad`;
  return [
    metin(4, y, 9, 3.6, 3.2, `adim${i}No`, true), metin(14, y, 37, 3.6, 3.2, ad, true), metin(52, y + 0.4, 36, 3, 2.4, `adim${i}Yer`),
    simge(90.8, y + 0.1, 3.8, `adim${i}Isaret`), kutu(4, y + 4.4, 92, 0.2, 0.2, ad),
  ];
};
// 3758 b: kamera kullanmayan operatör kodu terminale elle yazar. Kartın sağ altında, işlem tablosunun boş köşesinde çerçeveli
// "REFAKAT KODU" kutusu; kod kalın, eşit aralıklı, kutuya sığana kadar küçülür. Değer (kartKodu) uzun rotada boştur (kurallar.ts).
const refakatKodKutusu = [
  kutu(55.5, 132.9, 42, 9.6, 0.5, 'kartKodu'),
  metin(57.3, 133.4, 38, 2.6, 2.2, '=REFAKAT KODU:', true, { kosul: 'kartKodu' }),
  metin(57.3, 135.6, 38.4, 6.4, 5.3, 'kartKodu', true, { mono: true }),
];
const DENEME_SIMGELERI = ['konum', 'raf', 'malzeme', 'lot', 'refakat', 'tezgah', 'kalite', 'hatali', 'koli', 'kumpas'];

// Kart 3562 (A, kod şeridi): her şablon şerit ve gövdedir (serit.ts). Gövde sırası: tür başlığı, durum bandı, ana değer, satırlar; sığmayan satır
// düşer ve şablonun uyarısına yazılır. Kalite durumu ve Hatalı parça başlığı ters yazıdır (Z1), şeritteki piktogram kararın piktogramıdır.
const bandKutusu = (x: number, y: number, genislik: number, yukseklik: number, kosul?: string) => kutu(x, y, genislik, yukseklik, yukseklik, kosul);
type GirdiEki = Omit<SeritGirdisi, 'anahtar' | 'ad' | 'tur' | 'genislik' | 'yukseklik'>;
const dene = (anahtar: string, ad: string, tur: SablonTuru, genislik: number, yukseklik: number, o: GirdiEki): Sablon =>
  seritSablonu({ anahtar, ad, tur, genislik, yukseklik, ...o });
// 4602: 100x100 standart; aynı gövde blokları üst bantlı kare yerleşimde.
const kare = (anahtar: string, ad: string, tur: SablonTuru, o: GirdiEki): Sablon => kareSablonu({ anahtar, ad, tur, genislik: 100, yukseklik: 100, ...o });
// 4602: yer etiketleri uzaktan okutulur: ana değer büyük, kod 56 mm.
const buyukKodKare = (anahtar: string, ad: string, tur: SablonTuru, turAdi: string, pikto: string, anaAlan: string, anaYazi: number, altAlan: string): Sablon => ({
  anahtar, ad, tur, genislik: 100, yukseklik: 100, ogeler: [
    simge(2, 2, 9, `=siyah:${pikto}`), metin(12.5, 3, 84, 6, 4.8, `=${turAdi}`, true),
    kutu(2, 11.8, 96, 0.5, 0.5),
    metin(2, 12.8, 96, anaYazi * 1.25, anaYazi, anaAlan, true, { ortala: true }),
    metin(2, 13.4 + anaYazi * 1.25, 96, 4.6, 3.6, altAlan, true, { ortala: true }),
    kodOge(23, 36, 54),
  ],
});

// Malzeme etiketi: etiket ve değer aynı satırda (yükseklik dar); durum bandı, çerçeve ve piktogram malzeme durumundan gelir.
// 4475 D6 (kart a, 3A): lot (mal kabul) ve kalite durumu (GKK) etiketi ortak malzeme etiketidir: teslim etiketiyle aynı yerleşim,
// üst köşede tür ve lot; kalite durumu STATÜ'de, piktogram başlıkta, hatalı ve redde kalın çerçeve kalır.
const rotaBandi = ozel('rota', 9.6, (y, yer) => {
  const yarim = (yer.bw - 2) / 2;
  return [
    kutu(yer.bx, y, yer.bw, 9, 0.4), kutu(yer.bx + yarim, y, 0.4, 9, 0.4),
    baslik(yer.bx + 1.2, y + 0.6, yarim - 2, 'ÇIKTIĞI'), metin(yer.bx + 1.2, y + 3.2, yarim - 2, 5.4, 3, 'yapildigi', true),
    bandKutusu(yer.bx + yarim + 0.4, y, yer.bw - yarim - 0.4, 9),
    metin(yer.bx + yarim + 1.6, y + 0.6, yarim - 2, 2.2, 1.9, '=SONRAKİ →', false, { ters: true }),
    metin(yer.bx + yarim + 1.6, y + 3.2, yarim - 2, 5.4, 3, 'sonraki', true, { ters: true }),
  ];
});
const ortakBaslik = (kod: string) => govdeBasligi('MALZEME ETİKETİ', false, false, [{ alan: 'turEtiketi', genislik: 16, yazi: 1.9, kalin: true }, { alan: kod, genislik: 'kalan', yazi: 2.4, kalin: true }]);
const malzemeUstu = [ortakBaslik('lotNo'), ana('malzeme', 4.4), rotaBandi, yanSatir([['ADET', 'adet', 0.35], ['STATÜ', 'statu', 0.65]], 2.8), yanSatir([['DURUM', 'durumAlt', 1]])];
const malzemeBloklari = [
  ...malzemeUstu, yanSatir([['GKK', 'gkkOzet', 1]]), yanSatir([['ÖLÇÜ · KALİTE', 'olcuKalite', 1]]), yanSatir([['SERTİFİKA', 'sertifika', 1]]), yanSatir([['TEDARİKÇİ', 'tedarikci', 1]]),
];
// 4647: 100x100 rafta duran malzemenin ne zaman ve kimden geldiğini (giriş günü, mal kabul ve sipariş no, tedarikçi) yazar; GKK no ÇIKTIĞI'ndadır.
// 100x50'ye bir satır daha sığmaz, orada içerik aynı kalır.
const malzemeKareBloklari = [
  ...malzemeUstu, yanSatir([['GİRİŞ', 'girisKaynagi', 1]]), yanSatir([['TEDARİKÇİ', 'tedarikci', 1]]), yanSatir([['GKK', 'gkkOzet', 1]]),
  yanSatir([['ÖLÇÜ · KALİTE', 'olcuKalite', 1]]), yanSatir([['SERTİFİKA', 'sertifika', 1]]),
];

// Refakat kartı: şerit ve gövde ilk 60 mm; işlem tablosu ve basım satırı bugünkü gibi tam enle (EM-27, 2907).
const refakatGovdesi = [
  govdeBasligi('REFAKAT KARTI'),
  ozel('kopya', 3.2, (y, yer) => [metin(yer.bx, y, 20, 2.6, 2.2, 'kopya', true), metin(yer.bx + 21, y, 25, 2.6, 2.2, 'revizyon', true)]),
  ana('emirNo', 7.4),
  ozel('urunAd', 4.8, (y, yer) => [metin(yer.bx, y, yer.bw, 4.2, 3.6, 'urunAd', true)]),
  altSatir('urunKod', 2.6),
  ozel('adet ve termin', 14, (y, yer) => {
    const yarim = yer.bw * 0.45;
    return [
      kutu(yer.bx, y, yer.bw, 12.5, 0.4), kutu(yer.bx + yarim, y, 0.4, 12.5, 0.4),
      metin(yer.bx + 1.5, y + 1.2, yarim - 2, 2.2, 1.9, 'adetBaslik'), metin(yer.bx + 1.5, y + 3.4, yarim - 2, 6.2, 5.8, 'adet', true),
      metin(yer.bx + 1.5, y + 9.7, yarim - 3, 2.6, 2.3, 'adetEmir', true),
      baslik(yer.bx + yarim + 1.8, y + 1.2, yer.bw - yarim - 3, 'TERMİN'), metin(yer.bx + yarim + 1.8, y + 4.8, yer.bw - yarim - 3, 4.6, 4, 'termin', true),
    ];
  }),
  ozel('lot', 12.3, (y, yer) => [
    bandKutusu(yer.bx, y, yer.bw, 11.5, 'lotNo'),
    metin(yer.bx + 1.5, y + 1.2, 28, 2.2, 1.9, '=LOT', false, { ters: true, kosul: 'lotNo' }), metin(yer.bx + 1.5, y + 3.6, 28, 6, 5, 'lotNo', true, { ters: true }),
    metin(yer.bx + 31, y + 1.2, yer.bw - 32.5, 3.4, 2.8, 'lotMalzeme', true, { ters: true }), metin(yer.bx + 31, y + 5, yer.bw - 32.5, 6, 2.1, 'lotEk', false, { ters: true }),
  ]),
];

// Sevk kolisi: koli içi adet çerçevede, koli sırası siyah kutuda; müşteri uzaktan okunur.
const sevkKutulari = ozel('koli kutuları', 13.2, (y, yer) => {
  const w = (yer.bw - 1.5) / 2;
  const x2 = yer.bx + w + 1.5;
  return [
    kutu(yer.bx, y, w, 12.4, 0.4), metin(yer.bx + 1.2, y + 0.6, w - 2, 2.2, 1.9, 'adetBaslik', false, { kosul: 'adetSayi' }),
    metin(yer.bx + 1.2, y + 2.8, w - 2, 6.6, 5.2, 'adetSayi', true), metin(yer.bx + 1.2, y + 9.4, w - 2, 3, 2.4, '=adet', false, { kosul: 'adetSayi' }),
    bandKutusu(x2, y, w, 12.4), metin(x2 + 1.2, y + 0.6, w - 2, 2.2, 1.9, '=KOLİ', false, { ters: true }), metin(x2 + 1.2, y + 2.8, w - 2, 7, 5.6, 'koliSira', true, { ters: true }),
  ];
});
// Uzun müşteri adı kesilmesin diye kutu iki küçük satır alır; kısa ad tek satırda büyük kalır. Parça adında da öyledir.
const sevkMusterisi = ozel('MÜŞTERİ', 11.25, (y, yer) => [
  metin(yer.bx, y, yer.bw, 2.2, 1.8, '=MÜŞTERİ', false, { kosul: 'musteri' }), metin(yer.bx, y + 2.3, yer.bw, 8.75, 6, 'musteri', true),
]);
const sevkParcasi = ozel('PARÇA · REV', 6.7, (y, yer) => {
  const w = yer.bw * 0.8;
  return [
    metin(yer.bx, y, w - 1, 2.2, 1.8, '=PARÇA', false, { kosul: 'parca' }), metin(yer.bx, y + 2.3, w - 1, 4.15, 2.8, 'parca'),
    metin(yer.bx + w, y, yer.bw - w, 2.2, 1.8, '=REV', false, { kosul: 'revizyon' }), metin(yer.bx + w, y + 2.3, yer.bw - w, 4.15, 2.8, 'revizyon', true),
  ];
});
// Emir no parça numarasını da taşır, uzundur: başlıklar dar tutulur, genişliğin çoğu emre kalır.
const sevkLotuVeEmri = ozel('LOT · EMİR', 3.5, (y, yer) => {
  const w = yer.bw * 0.38;
  return [
    metin(yer.bx, y + 0.45, 5.4, 2.2, 1.8, '=LOT', false, { kosul: 'lot' }), metin(yer.bx + 5.4, y, w - 6, 3, 2.5, 'lot', true),
    metin(yer.bx + w, y + 0.45, 5.8, 2.2, 1.8, '=EMİR', false, { kosul: 'emirNo' }), metin(yer.bx + w + 5.8, y, yer.bw - w - 6.4, 3, 2.5, 'emirNo', true),
  ];
}, true);
const sevkBloklari = [
  sevkMusterisi, satir('MÜŞTERİ SİPARİŞ NO', 'musteriSiparisNo', 2.8), sevkParcasi, sevkKutulari,
  sevkLotuVeEmri, yanSatir([['SEVK · BELGE', 'sevk', 1]]),
];
const sevkYukari = ozel('yön oku', 10, (y, yer) => [simge(yer.bx, y, 9, '=yok:yukari'), metin(yer.bx + 11, y + 2.8, yer.bw - 11, 3.4, 2.8, '=Bu yüz yukarı', true)]);

// Yazıcı denemesi: Türkçe harf, ters yazı ve piktogramlar; yazıcının bunları basabildiği burada görülür. İkinci kod eski QR'dır (yalnız kimlik).
const DENEME_ADIM = 6.6;
const denemeBloklari = [
  govdeBasligi('YAZICI DENEMESİ'),
  ozel('harf', 4.4, (y, yer) => [metin(yer.bx, y, yer.bw - 12, 3.8, 3, '=ÇĞİÖŞÜ çğıöşü', true)]),
  ozel('yazı', 3.2, (y, yer) => [metin(yer.bx, y, yer.bw - 12, 2.6, 2, '=Yazı 2 mm: 0123456789')]),
  ozel('ters', 5.6, (y, yer) => [bandKutusu(yer.bx, y, 32, 4.6), metin(yer.bx + 1.4, y + 0.7, 30, 3.2, 2.6, '=TERS YAZI', true, { ters: true })]),
  ozel('dil', 8, (y, yer) => [metin(yer.bx, y, yer.bw, 7, 2.6, 'yazici')]),
  ozel('piktogram', 6.8, (y, yer) => DENEME_SIMGELERI.map((p, i) => simge(yer.bx + i * DENEME_ADIM, y, 5.6, `=siyah:${p}`))),
  ozel('piktogram yazısı', 3.2, (y, yer) => [metin(yer.bx, y, yer.bw, 2.8, 2.2, '=Piktogram 5,6 mm')]),
];

// 4706 (karar A): malzeme kartı ve teslim etiketi çizgili form tablosudur. Hücrede küçük başlık üstte, değer altta; sonraki adım
// siyah zeminde uzaktan okunur, kod sağ üstte kendi hücresindedir.
const formHucresi = (x: number, y: number, genislik: number, yukseklik: number, ad: string, alan: string, yaziMm: number) =>
  [metin(x + 2, y + 1.6, genislik - 4, 2.8, 2.3, `=${ad}`), metin(x + 2, y + 5.2, genislik - 3, yukseklik - 5.8, yaziMm, alan, true)];
const malzemeFormu = [
  kutu(3, 3, 94, 94, 0.6),
  bandKutusu(3, 3, 94, 12), metin(5, 6.1, 48, 7, 4.8, 'kartAdi', true, { ters: true }), metin(53, 6.1, 42, 7, 4.8, 'kartNo', true, { ters: true, saga: true }),
  ...formHucresi(3, 15, 62, 19, 'PARÇA', 'parca', 5), kutu(3, 34, 62, 0.3),
  ...formHucresi(3, 34, 62, 15, 'EMİR NO', 'emirNo', 5), metin(20, 35.2, 43.5, 3.6, 2.8, 'altNo', true, { saga: true }),
  kutu(65, 15, 0.3, 34), kodOge(67.5, 17, 27),
  kutu(3, 49, 94, 0.6, 0.6),
  metin(5, 50.6, 30, 2.8, 2.3, '=ÇIKTIĞI'), metin(5, 54.4, 31, 7, 5.8, 'cikanOp', true), metin(5, 63, 31, 15, 3.6, 'cikanYer', true),
  bandKutusu(37, 49, 60, 31), metin(40, 50.6, 40, 2.8, 2.3, '=SONRAKİ', false, { ters: true }),
  metin(40, 54, 55, 13, 10.6, 'sonrakiOp', true, { ters: true }), metin(40, 68, 55, 11.4, 5, 'sonrakiYer', true, { ters: true }),
  kutu(3, 80, 94, 0.6, 0.6),
  ...formHucresi(3, 80, 34, 17, 'ADET', 'adet', 6), kutu(37, 80, 0.3, 17), ...formHucresi(37, 80, 28, 17, 'STATÜ', 'statuUst', 3.8), metin(39, 89.9, 25, 4.8, 3.8, 'statuAlt', true), kutu(65, 80, 0.3, 17),
  metin(67, 81.6, 28, 2.8, 2.3, '=GÖNDEREN'), metin(67, 85.2, 29, 7.3, 3, 'gonderenKisi', true), metin(67, 92.7, 29, 3.8, 2.8, 'gonderenZaman', true),
];

// 4602 (kullanıcı 18.12: bütün etiketler standart 100x100): her türün ilk şablonu 100x100'dür, böylece türün varsayılanı olur.
// Refakat kartı (15 satırlık işlem tablosu) kendi ölçüsünde kalır.
const KARE_SABLONLARI = (): Sablon[] => [
  ...FORM_SABLONLARI,
  buyukKodKare('konum-100x100', 'Yer 100x100', 'konum', 'KONUM', 'konum', 'kod', 12, 'ad'),
  buyukKodKare('malzeme-100x100', 'Malzeme 100x100', 'malzeme', 'MALZEME', 'malzeme', 'kod', 10, 'kart'),
  buyukKodKare('istasyon-100x100', 'Yer 100x100 · Teslim yeri', 'istasyon', 'TESLİM YERİ', 'tezgah', 'kod', 12, 'ad'),
  kare('malzeme-etiketi-100x100', 'Lot etiketi 100x100', 'lot', { turAdi: 'MALZEME', simge: 'bantSimge', simgeAlani: true, cerceve: 'cerceve', bloklar: malzemeKareBloklari }),
  { anahtar: 'teslim-100x100', ad: 'Malzeme kartı ve etiketi 100x100', tur: 'teslim', genislik: 100, yukseklik: 100, ogeler: malzemeFormu },
  kare('malzeme-durum-100x100', 'Malzeme etiketi 100x100', 'kalite-durum', { turAdi: 'MALZEME', simge: 'bantSimge', simgeAlani: true, cerceve: 'cerceve', bloklar: malzemeKareBloklari }),
  kare('hatali-parca-100x100', 'Hatalı parça 100x100', 'hatali-parca', {
    turAdi: 'HATALI PARÇA', simge: 'kararSimge', simgeAlani: true, cerceve: 'redCerceve',
    bloklar: [
      bant('durum', { buyuk: true }), ana('emirNo', 4.6, { baslik: 'EMİR', kosul: 'emirNo' }),
      yanSatir([['PARÇA', 'parca', 1]]), yanSatir([['İŞLEM', 'islem', 1]]), yanSatir([['LOT', 'lot', 1]]), yanSatir([['ADET', 'adetNeden', 1]]), yanSatir([['AYIRAN', 'ayiran', 1]]), yanSatir([['KARAR', 'karar', 1]], 2.5, 10.4),
    ],
  }),
  kare('sevk-koli-100x100', 'Sevk kolisi 100x100', 'sevk-koli', {
    turAdi: 'SEVK KOLİSİ', simge: 'siyah:koli',
    bloklar: sevkBloklari,
  }),
];

export const SERIT_SABLONLARI: readonly Sablon[] = [
  ...KARE_SABLONLARI(),
  dene('konum-50x25', 'Yer 50x25', 'konum', 50, 25, {
    turAdi: 'KONUM', simge: 'siyah:konum', bloklar: [ana('kod', 3.8, { satir: 2 }), satir('', 'yer', 2.2), satir('', 'ad', 2.2)],
  }),
  dene('konum-100x50', 'Yer 100x50', 'konum', 100, 50, {
    turAdi: 'KONUM', simge: 'siyah:konum', bloklar: [govdeBasligi('KONUM'), ana('kod', 7), satir('AD', 'ad', 3.2), satir('YER', 'yer')],
  }),
  // Raf etiketi rafta uzaktan okutulur (3336 b): kare etikette kod büyük (72 mm) ve üstte, ad ve yer altta; kullanıcı kararı (3563 sonrası): Raf 100x100 büyük kodda kalır, kod şeridi seçilebilir yerleşimdir.
  // Kodun çevresinde kendi iki modülüne ek 3 mm boşluk kalır (#707). Raf türünde ilk sıradadır (varsayılan).
  // 4602: raf numarası en büyük (24 mm), üstte depo; büyük QR (60 mm) uzaktan okunur (kullanıcı QR istedi; öteki etiketler DataMatrix). Bölme ve kat küçük, RAF yazısının altında.
  { anahtar: 'raf-100x100', ad: 'Raf 100x100', tur: 'raf', genislik: 100, yukseklik: 100, ogeler: [
    simge(2, 2, 9, '=siyah:raf'), metin(12.5, 1.8, 14, 5.6, 4.6, '=RAF', true), metin(12.5, 7.6, 14, 2.6, 2.2, 'bolmeKatKisa'),
    metin(28, 1.6, 70, 2.4, 2, '=DEPO', false, { kosul: 'depo' }), metin(28, 4, 70, 6.6, 5.2, 'depo', true),
    kutu(2, 11.8, 96, 0.5, 0.5),
    metin(2, 12.6, 96, 30, 24, 'kod', true, { ortala: true }),
    kodOge(20, 39, 60, 'qr', 'qr'),
  ] },
  dene('raf-100x50', 'Raf 100x50', 'raf', 100, 50, {
    turAdi: 'RAF', simge: 'siyah:raf', bloklar: [govdeBasligi('RAF'), ana('kod', 9), satir('AD', 'ad', 3.2), satir('YER', 'yer')],
  }),
  dene('raf-50x25', 'Raf 50x25', 'raf', 50, 25, {
    turAdi: 'RAF', simge: 'siyah:raf', bloklar: [ana('kod', 3.8, { satir: 2 }), satir('', 'yer', 2.2)],
  }),
  dene('malzeme-50x25', 'Malzeme 50x25', 'malzeme', 50, 25, {
    turAdi: 'MALZEME', simge: 'siyah:malzeme', bloklar: [ana('kod', 3.8, { satir: 2 }), satir('', 'kart', 2.2), satir('', 'ad', 2.2)],
  }),
  dene('malzeme-etiketi-100x50', 'Lot etiketi 100x50', 'lot', 100, 50, {
    turAdi: 'LOT', simge: 'bantSimge', simgeAlani: true, cerceve: 'cerceve', bloklar: malzemeBloklari,
  }),
  dene('lot-100x50', 'Lot 100x50', 'lot', 100, 50, {
    turAdi: 'LOT', simge: 'siyah:lot', bloklar: [govdeBasligi('LOT', false, false, [{ alan: 'kart', genislik: 'kalan', yazi: 2.2 }]), ana('lotNo', 6.2), satir('MALZEME', 'malzeme', 2.8), satir('PARTİ · DÖKÜM · SERTİFİKA', 'parti'), satir('GİRİŞ', 'giris')],
  }),
  // 2907 (2912 a): şerit ve gövde ilk 60 mm; işlem sırası adım başına tek satır, on beş satır; elle kayıt kutusu yok (2932).
  dene('refakat-100x150', 'Refakat kartı 100x150', 'refakat', 100, 150, {
    turAdi: 'REFAKAT', simge: 'siyah:refakat', bloklar: refakatGovdesi,
    ek: [
      kutu(1, 60, 98, 0.4), baslik(4, 61.6, 60, 'İŞLEM SIRASI', 'adim1Ad'),
      ...Array.from({ length: REFAKAT_ADIM_SAYISI }, (_, i) => refakatAdimi(i + 1)).flat(),
      kutu(1.5, REFAKAT_ALT_CIZGI, 97, 0.3), metin(4, REFAKAT_ALT_CIZGI + 1.4, 58, 3, 2.4, 'parti'),
      ...refakatKodKutusu,
    ],
  }),
  // 2922 a: istasyon etiketi yer etiketinin bir boyudur; kod aynı konum kodudur (LOC), başlıkta "Teslim yeri" yazar.
  dene('istasyon-100x50', 'Yer 100x50 · Teslim yeri', 'istasyon', 100, 50, {
    turAdi: 'TESLİM YERİ', simge: 'siyah:tezgah', bloklar: [govdeBasligi('TESLİM YERİ'), ana('kod', 7), satir('AD', 'ad', 4)],
  }),
  // 4475 ortak malzeme etiketi (kart a, düzen A): depo teslimi, adım çıkışı ve (D6) mal kabul ile GKK aynı yerleşimdir. Üst köşede tür,
  // alan istasyon uzaktan "SONRAKİ"yi ve adedi okur. Kod teslimin kendisidir (TS); okutma değişmez.
  dene('teslim-100x50', 'Malzeme etiketi · teslim 100x50', 'teslim', 100, 50, {
    turAdi: 'MALZEME', simge: 'siyah:refakat', bloklar: [
      ortakBaslik('tsNo'), ana('parca', 4.4), rotaBandi,
      yanSatir([['ADET', 'adet', 0.35], ['STATÜ', 'statu', 0.65]], 2.8),
      yanSatir([['EMİR', 'emirNo', 0.5], ['LOT', 'lot', 0.5]]),
      yanSatir([['GÖNDEREN', 'gonderen', 1]]),
    ],
  }),
  dene('malzeme-durum-100x50', 'Malzeme etiketi 100x50', 'kalite-durum', 100, 50, {
    turAdi: 'LOT', simge: 'bantSimge', simgeAlani: true, cerceve: 'cerceve', bloklar: malzemeBloklari,
  }),
  dene('kalite-durum-100x50', 'Kalite durumu 100x50', 'kalite-durum', 100, 50, {
    turAdi: 'KALİTE · LOT', simge: 'kararSimge', simgeAlani: true, cerceve: 'redCerceve',
    bloklar: [govdeBasligi('KALİTE · LOT', true), bant('durum', { buyuk: true }), ana('lotNo', 5.4), satir('MALZEME', 'malzeme', 2.8), satir('MİKTAR · KONUM', 'miktar', 2.8)],
  }),
  dene('sevk-koli-100x75', 'Sevk kolisi 100x75', 'sevk-koli', 100, 75, {
    turAdi: 'SEVK KOLİSİ', simge: 'siyah:koli',
    bloklar: [govdeBasligi('SEVK KOLİSİ'), ...sevkBloklari, sevkYukari],
  }),
  dene('hatali-parca-100x50', 'Hatalı parça 100x50', 'hatali-parca', 100, 50, {
    turAdi: 'HATALI PARÇA', simge: 'kararSimge', simgeAlani: true, cerceve: 'redCerceve',
    bloklar: [
      govdeBasligi('HATALI PARÇA', true), bant('durum', { buyuk: true }), ana('emirNo', 4.6, { baslik: 'EMİR', kosul: 'emirNo' }),
      yanSatir([['PARÇA', 'parca', 1]]), yanSatir([['İŞLEM', 'islem', 0.55], ['LOT', 'lot', 0.45]]), yanSatir([['ADET', 'adetNeden', 1]]), yanSatir([['AYIRAN', 'ayiran', 1]]), yanSatir([['KARAR', 'karar', 1]], 1.8, 6.5),
    ],
  }),
  dene('deneme-100x50', 'Yazıcı denemesi 100x50', 'deneme', 100, 50, {
    turAdi: 'DENEME', simge: 'siyah:yazici', bloklar: denemeBloklari, govdeSimgesi: 0,
    ek: [kutu(0.5, 0.5, 99, 49, 0.4), kodOge(89, 1.5, 9.5, 'kimlik', 'qr')],
  }),
  dene('deneme-50x25', 'Yazıcı denemesi 50x25', 'deneme', 50, 25, {
    turAdi: 'DENEME', simge: 'siyah:yazici',
    bloklar: [
      ozel('harf', 3.4, (y, yer) => [metin(yer.bx, y, yer.en(y), 3, 2.6, '=ÇĞİÖŞÜ çğıöşü', true)]),
      ozel('piktogram', 5.6, (y, yer) => [simge(yer.bx, y, 5, '=siyah:lot'), simge(yer.bx + 5.6, y, 5, '=beyaz:onay'), simge(yer.bx + 11.2, y, 5, '=cizgili:bekliyor'), simge(yer.bx + 16.8, y, 5, '=siyah:red')]),
      ozel('dil', 7, (y, yer) => [metin(yer.bx, y, yer.bw, 6.4, 2, 'yazici')]),
    ],
    ek: [kutu(0.5, 0.5, 49, 24, 0.4)],
  }),
];

// Kod şeridi seçilebilir yerleşimdir: Raf 100x100'ün tabanı büyük kodlu düzendir (kullanıcı kararı), şerit düzeni yanında sunulur.
const KOD_SERIDI_EKLERI: readonly Sablon[] = [
  { ...dene('raf-100x100-kod-seridi', 'Raf 100x100 · Kod şeridi', 'raf', 100, 100, {
    turAdi: 'RAF', simge: 'siyah:raf', bloklar: [ana('kod', 12), satir('AD', 'ad', 3.6), satir('YER', 'yer', 3.2)],
  }), yerlesim: 'kod-seridi', taban: 'raf-100x100' },
];

// 5702: çizimleri tablo-cizimleri.ts'tedir; buradaki eski gövdeleri yalnız seçmeli yerleşimlerin kaynağıdır.
// Şerit hazır şablonun kendisidir; öteki yerleşimler sonda gelir, böylece türün ilk şablonu (varsayılan seçim) değişmez.
export const HAZIR_SABLONLAR: readonly Sablon[] = [
  ...SERIT_SABLONLARI.map((s): Sablon => ({ ...s, ogeler: ORTAK_CIZIMLER.get(s.anahtar) ?? s.ogeler, yerlesim: 'serit', taban: s.anahtar })),
  ...yerlesimleriUret(SERIT_SABLONLARI),
  ...KOD_SERIDI_EKLERI,
];

const ozetOrnegi = (kimlik: string, alanlar: Record<string, string>, sira?: readonly string[]): string => {
  const i = kimlik.indexOf(':');
  return cm1Yaz({ anahtar: kimlik.slice(0, i), deger: kimlik.slice(i + 1) }, alanlar, new Date('2026-11-22T09:00:00Z'), sira);
};
const MALZEME_ORNEGI = {
  durumBant: 'MAL KABUL', durumAlt: 'GKK bekliyor · kullanılamaz', bantSimge: 'cizgili:bekliyor', cerceve: null, bakiye: '120 kg · ORN-KRN-01', basimZamani: '18.10.2026 09:15',
  tur: 'HAMMADDE', olcu: 'Ø50×3000 mm', kalite: '42CrMo4', temper: 'Islah (+QT)', islem: 'Gerilim giderme', tedarikci: 'Örnek Çelik A.Ş.', girisKaynagi: '18.10.2026 · MK-000045 · Sip. ORN-SA-000123',
  sertifika: 'S-01 · Döküm D-01 · Parti P-01', girisSatiri: '18.10.2026 · 120 kg · MK-000045', gkk: 'Bekliyor', gkkOzet: 'Bekliyor',
  turEtiketi: 'MAL KABUL', yapildigi: 'MAL KABUL · MK-000045', sonraki: 'GKK', adet: '120 kg', statu: 'MAL KABUL', olcuKalite: 'Ø50×3000 mm · 42CrMo4 · Islah (+QT)',
};
// Önizleme ve deneme için uydurma örnek değerler; gerçek kayıt değildir.
const ORNEK_TEMEL: Record<SablonTuru, AlanDegerleri> = {
  konum: { qr: ozetOrnegi('LOC:A01-02-3', { AD: 'Örnek raf gözü' }), kod: 'A01-02-3', ad: 'Örnek raf gözü', yer: 'Salon 1 · Raf gözü' },
  raf: { qr: ozetOrnegi('RAF:A12', { AD: 'Örnek palet rafı', YER: 'SALON1 6x4' }), kod: 'A12', ad: 'Örnek palet rafı', yer: 'SALON1 · 6 bölme × 4 kat', salon: 'SALON1', depo: 'Örnek hammadde deposu', bolmeKatKisa: '6×4' },
  malzeme: { qr: ozetOrnegi('MLZ:1001', { SK: 'ORN-0001' }), ad: 'Örnek çelik mil Ø20', kod: 'ORN-0001', kart: 'Kart 1001' },
  lot: {
    qr: ozetOrnegi('LOT:LT-000123', { TPN: 'ORN-P-01', DKM: 'ORN-D-01', SRT: 'ORN-S-01', MK: 'MK-000045', GT: '261018' }), lotNo: 'LT-000123', malzeme: 'Örnek çelik mil Ø20 · ORN-0001', kart: 'Kart 1001 · Hammadde',
    parti: 'Parti P-01 · Döküm D-01', giris: '18.10.2026 · 12 adet · MK-000045', ...MALZEME_ORNEGI,
  },
  refakat: {
    qr: ozetOrnegi('UE:4512', { PRC: 'ORN-FL-01', REV: 'C', ADT: '40', TRM: '301026', OPS: '10+20+30' }), emirNo: 'UE-004512', urunAd: 'Örnek flanş', urunKod: 'Parça no: ORN-FL-01', revizyon: 'Rev C',
    adetTermin: 'Adet 40 · Termin 30.10.2026', parti: null, basim: 'Basım 18.10.2026',
    adimlar: '10 Torna (Örnek tezgâh) · 20 Kaplama (Örnek fason, fason) · 30 Son kontrol',
    rota: ['10 Torna (Örnek tezgâh)', '20 Kaplama (Örnek fason, fason)', '30 Son kontrol'].join(SATIR_BASI), lot: 'Lot LT-000123 · Döküm D-01 · Sertifika S-01',
    lotNo: 'LT-000123', lotEk: 'Döküm D-01 · Sertifika S-01',
    adet: '40', adetBaslik: 'KART ADEDİ', adetEmir: 'Emir adedi 40', lotMalzeme: 'Örnek çelik mil Ø20', termin: '30.10.2026', kopya: 'Kopya 1/2', kartKodu: 'RP 1234',
    ...refakatAdimlari([{ opNo: 10, ad: 'Torna', yer: 'Örnek tezgâh', fason: false }, { opNo: 20, ad: 'Kaplama', yer: 'Örnek fason', fason: true }, { opNo: 30, ad: 'Son kontrol', yer: null, fason: false }]),
  },
  istasyon: { qr: ozetOrnegi('LOC:IST-CNC-01', { AD: 'Örnek CNC tezgâhı' }), kod: 'IST-CNC-01', ad: 'Örnek CNC tezgâhı' },
  'kalite-durum': {
    qr: ozetOrnegi('LOT:LT-000123', { DRM: 'KBK' }), durum: 'KARAR BEKLİYOR', lotNo: 'LT-000123', malzeme: 'Örnek çubuk Ø40 · ORN-HM-01', miktar: '120 kg · Konum ORN-A01',
    kararSimge: 'cizgili:bekliyor', redCerceve: null, kart: 'Kart 1001 · Hammadde', parti: 'Parti P-01 · Döküm D-01', giris: '18.10.2026 · 120 kg · MK-000045',
    ...MALZEME_ORNEGI,
  },
  'sevk-koli': {
    qr: ozetOrnegi('UE:4512', { NN: '1-4', SVK: 'ORN-1', PRC: 'ORN-FL-01', ADT: '50' }, ['UE', 'NN', 'SVK', 'PRC', 'ADT', 'BT']), musteri: 'Örnek Müşteri', parca: 'ORN-FL-01 · Örnek flanş', adet: 'Koli içi 50 adet', koli: 'Koli 1/4', koliSira: '1/4', adetSayi: '50', adetBaslik: 'KOLİ İÇİ',
    emirNo: 'UE-004512', sevk: '30.10.2026 · Belge ORN-1', musteriSiparisNo: 'ORN-PO-2026-118', revizyon: 'B', lot: 'UL-2600001',
  },
  'hatali-parca': {
    qr: ozetOrnegi('UE:4513', { HP: '7', OP: '20', ADT: '2', KRR: 'BEKLIYOR' }, ['UE', 'HP', 'OP', 'ADT', 'KRR', 'BT']), durum: 'KARAR BEKLİYOR', emirNo: 'UE-004512 · kol UE-004513', parca: 'ORN-FL-01 · Örnek flanş', islem: 'OP 20 Örnek frezeleme',
    lot: 'UL-2600001-H', adetNeden: '2 adet · Örnek ölçü dışı', ayiran: 'Ayıran Örnek Operatör · 18.10.2026 10:42', karar: null,
    kararSimge: 'cizgili:bekliyor', redCerceve: null,
  },
  teslim: {
    qr: ozetOrnegi('TS:124', { UE: '4512', ADT: '40', OP: '30', LOT: 'UL-2600001' }), tsNo: 'TS-000124', parca: 'ORN-FL-01 · Örnek flanş',
    adet: '40 adet', statu: 'OP 20 sonrası', yapildigi: 'OP 20 Örnek Freze 1', sonraki: 'OP 30 Örnek Kontrol', emirNo: 'UE-004512',
    lot: 'UL-2600001', gonderen: 'Örnek Operatör · 11.12.2026 14:05', turEtiketi: 'OP ÇIKIŞI',
    kartAdi: 'MALZEME KARTI', kartNo: 'UL-2600001', altNo: 'Teslim TS-000124', cikanOp: 'OP 20', cikanYer: 'Örnek Freze 1', sonrakiOp: 'OP 30', sonrakiYer: 'Örnek Kontrol',
    statuUst: 'OP 20', statuAlt: 'sonrası', gonderenKisi: 'Örnek Operatör', gonderenZaman: '11.12.2026 14:05',
  },
  // Deneme kodu genişletilmiş setin en uzunu kadardır (ORN- veri): yazıcı ve okuyucu en kötü durumda sınanır; ikinci kod eski QR'dır.
  deneme: {
    qr: ozetOrnegi('LOT:ORN-LT-2041', { TPN: 'ORN-TPN-77812', DKM: 'ORN-DKM-5531', SRT: 'ORN-SRT-310', SKT: '270526', MK: 'ORN-MK-0045', GT: '261118', TDR: 'ORN-TD-07', DRM: 'SRB' }),
    kimlik: `${KOD_ONEKI.konum}:DENEME`, yazici: null,
  },
};
const ORNEK_ISI = { emirNo: 'UE-004512', proje: 'ORN-PRJ-07 · Örnek pompa' };
const ORNEK_GKK = { gkkNo: 'GKK-000031', gkkZaman: '2026-10-18T09:30:00Z', kabulMiktar: '120', hataliMiktar: '0', karar: null, ncrNo: null, not: null };
const ORNEK_KAYNAK: KaynakGirdisi = { lotlar: [{ sertifikaNo: null, dokumNo: null, tedarikciPartiNo: null, lotNo: 'LT-000123', ad: 'Örnek çelik mil Ø50', birim: 'kg', gkkyeGirdi: true, gkk: ORNEK_GKK }], lotsuz: false, altParcali: false, isiBilinmiyor: false };
const ORNEK_MALZEME: Parameters<typeof malzemeKunyesi>[1] = {
  malzemeKod: 'ORN-0001', malzemeAd: 'Örnek çelik mil Ø50', birim: 'kg', giris: '2026-10-18T06:15:00Z', belgeNo: 'MK-000045', siparisNo: 'ORN-SA-000123', tedarikci: 'Örnek Çelik A.Ş.',
  sertifikaNo: 'ORN-S-01', dokumNo: 'ORN-D-01', tedarikciPartiNo: 'ORN-P-01', gkk: null, gkkyeGirdi: true,
};
const ornekMalzeme = (d: AlanDegerleri): AlanDegerleri =>
  ({ ...d, ...malzemeKunyesi(d, ORNEK_MALZEME, { isler: [ORNEK_ISI], ayrilanlar: [{ emirNo: ORNEK_ISI.emirNo, miktar: '80' }], asilLot: null }, new Date('2026-10-18T06:15:00Z')), basimYazi: 'Basım 18.10.2026' });
const ORNEK_HATALI: Parameters<typeof hataliKunyesi>[1] = {
  id: 7, uretimEmri: { id: 4512, emirNo: 'UE-004512', parcaNo: 'ORN-FL-01', parcaAd: 'Örnek flanş' }, isEmri: { id: 1, opNo: 20, ad: 'Örnek frezeleme' }, hedefEmir: { id: 4513, emirNo: 'UE-004513' },
  kaliteIsEmriId: 1, reworkIsEmriId: null, hurdaNedeni: { id: 1, kod: 'ORN', ad: 'Örnek ölçü dışı' }, adet: 2, aciklama: null, kisi: { id: 1, ad: 'Örnek Operatör' }, makine: null,
  zaman: '2026-10-18T07:42:00Z', karar: null, kararKisi: null, kararZamani: null, kararNotu: null, ncrKimlik: null, arsivde: false,
};
export const ORNEK_DEGERLER: Record<SablonTuru, AlanDegerleri> = {
  ...ORNEK_TEMEL,
  konum: { ...ORNEK_TEMEL.konum, basimYazi: 'Basım 22.11.2026' },
  raf: { ...ORNEK_TEMEL.raf, ...rafKunyesi(ORNEK_TEMEL.raf), basimYazi: 'Basım 22.11.2026' },
  istasyon: { ...ORNEK_TEMEL.istasyon, ...adliKunye(ORNEK_TEMEL.istasyon), basimYazi: 'Basım 22.11.2026' },
  malzeme: { ...ORNEK_TEMEL.malzeme, ...adliKunye(ORNEK_TEMEL.malzeme), basimYazi: 'Basım 22.11.2026' },
  'sevk-koli': { ...ORNEK_TEMEL['sevk-koli'], ...koliKunyesi(ORNEK_TEMEL['sevk-koli'], { is: ORNEK_ISI, belgeNo: 'ORN-1', tarih: '2026-10-30' }), basimYazi: 'Basım 30.10.2026' },
  refakat: {
    ...ORNEK_TEMEL.refakat, ...refakatKunyesi(ORNEK_TEMEL.refakat, { is: ORNEK_ISI, urunKod: 'ORN-FL-01', kod: 'RP:1234', emirAdedi: 40, rotaRevizyonu: 'B', kaynak: ORNEK_KAYNAK }), basimYazi: 'Basım 18.10.2026',
  },
  lot: ornekMalzeme(ORNEK_TEMEL.lot),
  'kalite-durum': ornekMalzeme(ORNEK_TEMEL['kalite-durum']),
  'hatali-parca': { ...ORNEK_TEMEL['hatali-parca'], ...hataliKunyesi(ORNEK_TEMEL['hatali-parca'], ORNEK_HATALI, { is: { ...ORNEK_ISI, emirNo: 'UE-004512 · kol UE-004513' }, kaynak: ORNEK_KAYNAK }), basimYazi: 'Basım 18.10.2026' },
  teslim: { ...ORNEK_TEMEL.teslim, ...uretimKunyesi(ORNEK_TEMEL.teslim, { is: ORNEK_ISI, kaynak: ORNEK_KAYNAK, son: { ad: 'TESLİM NO', deger: 'TS-000124' } }), basimYazi: 'Basım 11.12.2026' },
};
