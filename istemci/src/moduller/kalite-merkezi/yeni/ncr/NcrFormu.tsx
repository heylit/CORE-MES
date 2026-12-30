import { useBildirim } from '../../../../ortak/arayuz/Bildirim.tsx';
import { KaydaBagliFormlar } from '../../../formlar/disari.ts';
import { AcikKayit, type AcikKayitDegeri } from '../AcikKayit.tsx';
import { AdimliForm, type FormVerisi, type KmAdim, type KmAlan } from '../AdimliForm.tsx';
import { Ekler } from '../Ekler.tsx';
import { useKararEtiketi } from '../karar-etiketi.tsx';
import { bugun } from '../kurallar.ts';
import { CIDDIYET, HATA, KAYNAK } from '../sabitler.ts';
import type { Ncr } from '../tipler.ts';
import { siradakiNo, useKmKomutu, type KmVerisi } from '../veri.ts';
import type { KmYetkisi } from '../yetki.ts';
import { useKarantinaSorulari } from './KarantinaSorulari.tsx';
import { NcrBelgesi } from './NcrBelgesi.tsx';
import { etkilenenMiktarHatasi } from './ncr-kurallari.ts';

// Stoktan ne ayrıldığını söyleyen yeşil bildirim okunacak kadar kalır; sorun söyleyen kırmızı bildirim kapatılana dek durur.
const AYIRMA_BILGISI_MS = 8000;

// Karar ve durum bu formda yoktur: kayıt penceresinin adımları yazar (5365).
export function ncrAlanlari(veri: KmVerisi, rec: Ncr | null): KmAlan[] {
  return [
    { k: 'no', etiket: 'NCR no', zorunlu: true, varsayilan: () => siradakiNo(veri.ncr, 'NCR') },
    { k: 'tarih', etiket: 'Tespit tarihi', tur: 'tarih', zorunlu: true, varsayilan: bugun },
    { k: 'kaynak', etiket: 'Tespit yeri', tur: 'secim', secenekler: KAYNAK, varsayilan: KAYNAK[0] },
    { k: 'ciddiyet', etiket: 'Ciddiyet', tur: 'secim', secenekler: CIDDIYET, varsayilan: 'Majör' },
    { k: 'parcaNo', etiket: 'Parça no', zorunlu: true, liste: 'parca' },
    { k: 'parcaAdi', etiket: 'Parça adı' },
    { k: 'rev', etiket: 'Revizyon' },
    { k: 'lot', etiket: 'Lot / seri no' },
    { k: 'proje', etiket: 'Proje', genis: 'yarim' },
    { k: 'emir', etiket: 'İş emri / sipariş', liste: 'emir' },
    { k: 'miktar', etiket: 'Etkilenen miktar', tur: 'sayi', enAz: 0, gecersiz: (d) => etkilenenMiktarHatasi(d as Partial<Ncr>, rec) },
    { k: 'hataTipi', etiket: 'Hata tipi', tur: 'secim', secenekler: rec !== null && !rec.hataTipi ? [['', '—'], ...HATA] : HATA },
    { k: 'tedarikci', etiket: 'İlgili tedarikçi', tur: 'secim', genis: 'yarim', secenekler: [['', '—'], ...veri.sup.map((s) => [s._id, `${s.kod ?? ''} ${s.ad ?? ''}`] as const)] },
    { k: 'sorumlu', etiket: 'Sorumlu', liste: 'kisi' },
    { k: 'tanim', etiket: 'Uygunsuzluk tanımı: gereksinim ne, mevcut durum ne', tur: 'cokSatir', zorunlu: true, genis: 'tam' },
  ];
}

interface Ozellikler {
  veri: KmVerisi;
  yetki: KmYetkisi;
  rec: Ncr;
  kapat: () => void;
}

// Uygunsuzluğun bütün alanlarıyla düzeltilmesi; yeni kayıt BildirimFormu ile açılır.
export function NcrFormu(p: Ozellikler) {
  return <AcikKayit veri={p.veri} kol="ncr" acilan={p.rec}>{(a) => <NcrIcerigi {...p} acik={a} />}</AcikKayit>;
}

function NcrIcerigi({ veri, yetki, acik, kapat }: Omit<Ozellikler, 'rec'> & { acik: AcikKayitDegeri<Ncr> }) {
  const komut = useKmKomutu();
  const { bildir } = useBildirim();
  const { bildirimle: etiketle } = useKararEtiketi();
  const sorular = useKarantinaSorulari();
  const { kayit: rec, kimlik: rid } = acik;

  const adimlar: KmAdim[] = [
    { baslik: 'Tespit', alanlar: ['no', 'tarih', 'kaynak', 'ciddiyet', 'sorumlu'], ipucu: 'Uygunsuzluğun nerede, ne zaman bulunduğu ve ne kadar ciddi olduğu.' },
    { baslik: 'Ürün', alanlar: ['parcaNo', 'parcaAdi', 'rev', 'lot', 'emir', 'proje', 'miktar', 'tedarikci'], ipucu: 'Parça no yazmaya başlayınca önceki kayıtlardan öneri gelir; bilinen parçada ad kendiliğinden dolar.' },
    {
      baslik: 'Uygunsuzluk', alanlar: ['hataTipi', 'tanim'], ipucu: 'Gereksinim ne (resim, spesifikasyon maddesi), mevcut durum ne (ölçülen değer, görülen hata)?',
      icerik: (d) => (
        <>
          <Ekler veri={veri} yetki={yetki} kol="ncr" kimlik={rid} no={String(d.no ?? rec?.no ?? '')} parcaNo={String(d.parcaNo ?? '')} />
          {rec !== null && <KaydaBagliFormlar sayfadaKal baglam={{ tur: 'ncr', kimlik: rid, ad: rec.no?.trim() || 'Uygunsuzluk' }} />}
        </>
      ),
    },
  ];

  const kaydet = async (d: FormVerisi) => {
    const kayit = { ...(rec ?? {}), ...d, _id: rid } as Ncr;
    const sonuc = await sorular.sor(kayit.mrb, (cevap) => komut.kaydet('ncr', kayit, cevap));
    if (sonuc === null) {
      bildir('bilgi', 'Kaydedilmedi; yazdıklarınız formda duruyor.');
      return false;
    }
    if (sonuc.uyari) bildir('hata', sonuc.uyari);
    const yazildi = 'Uygunsuzluk güncellendi';
    if (sonuc.bilgi) bildir('tamam', `${yazildi}. ${sonuc.bilgi}`, { sure: AYIRMA_BILGISI_MS });
    else bildir('tamam', yazildi);
    etiketle(sonuc.etiketler);
    kapat();
    return true;
  };

  return (
    <>
      <AdimliForm
        baslik={`${rec?.no ?? ''} düzenle`}
        alanlar={ncrAlanlari(veri, rec)}
        ilk={rec}
        adimlar={adimlar}
        kaydet={kaydet}
        denetle={(d) => [
          ...(etkilenenMiktarHatasi(d as Partial<Ncr>, rec) === undefined ? [] : [{ metin: 'Etkilenen miktar geçersiz', adim: 1, alan: 'miktar' }]),
        ]}
        onizleme={(d) => <NcrBelgesi veri={veri} n={d as Partial<Ncr>} />}
        gecmis={rec ? { kol: 'ncr', kimlik: rec._id } : null}
        kapat={kapat}
        yenile={acik.yenile}
      />
      {sorular.pencere}
    </>
  );
}
