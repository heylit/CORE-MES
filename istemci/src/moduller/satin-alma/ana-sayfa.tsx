import { useQuery } from '@tanstack/react-query';
import { AkisKarti } from '../../ortak/arayuz/PanoGrafikleri.tsx';
import { SayiKarti } from '../../ortak/arayuz/SayiKarti.tsx';
import { useOturum } from '../../ortak/veri/oturum.ts';
import type { AnaSayfaKarti } from '../../ortak/rota/ana-sayfa.ts';
import { SURE, anahtarlar, cagri } from './talep/ortak.ts';

export { anaSayfaKaynaklari } from './pano-kaynaklari.tsx';

// Pano kartları tek özet ucunu paylaşır (aynı sorgu anahtarı, tek istek); yetkisiz sayı uçta null gelir (kart #489).
function useOzet() {
  return useQuery({ queryKey: anahtarlar.ozet, queryFn: () => cagri.get('/satin-alma/ozet', SURE) });
}

function OnayBekleyen() {
  const o = useOzet();
  return <SayiKarti baslik="Onay bekleyen satın alma talepleri" simge="check" ton="uyari" sayi={o.data?.onayBekleyen} altMetin="Kararı verilmiş, onayınızı bekliyor" yol="/satin-alma/onaylar" hata={o.isError} />;
}
function AcikTalepler() {
  const o = useOzet();
  return <SayiKarti baslik="Açık satın alma talepleri" simge="list" sayi={o.data?.acikTalep} altMetin="Sipariş verilmemiş" yol="/satin-alma/talepler" hata={o.isError} />;
}
function TeslimBekleyen() {
  const o = useOzet();
  return <SayiKarti baslik="Teslim beklenen sipariş satırı" simge="truck" sayi={o.data?.teslimBekleyenSatir} altMetin="Tamamı teslim alınmamış" yol="/satin-alma/siparisler" hata={o.isError} />;
}
// Depo için aynı sayı mal kabule götürür; depo satın alma sayfasını görmez.
function MalKabulBekleyen() {
  const o = useOzet();
  return <SayiKarti baslik="Mal kabul bekleyen sipariş satırı" simge="truck" sayi={o.data?.teslimBekleyenSatir} altMetin="Satın alma siparişi, tamamı gelmemiş" yol="/stok/mal-kabul" hata={o.isError} />;
}
function AcikSiparisler() {
  const o = useOzet();
  return <SayiKarti baslik="Açık sipariş" simge="tag" sayi={o.data?.acikSiparis} altMetin="Teslimi tamamlanmamış" yol="/satin-alma/siparisler" hata={o.isError} />;
}

// Şirket özeti (yönetici): onay bekleyen sayısı Onaylar'da da durduğundan burada alt metinde kalır. 4417: sipariş kartları Siparişler'e,
// talepten başlayan akış Talepler'e gider ("Bugün" kalktı).
// Sayı kartı yalnız sayı gösterir: tutar tam TL'ye yuvarlanır; kurlardan biri eksikse uç null verir.
function SirketOzeti() {
  const o = useOzet();
  const d = o.data;
  const sayi = d === undefined ? undefined : d.acikSiparisTutari === null ? null : Math.round(Number(d.acikSiparisTutari));
  const alt = `TL, açık siparişler${d?.onayBekleyen ? ` · ${d.onayBekleyen} talep onay bekliyor` : ''}`;
  return <SayiKarti baslik="Açık satın alma siparişi tutarı" simge="tag" sayi={sayi} altMetin={alt} yol="/satin-alma/siparisler" hata={o.isError} />;
}

// Şirket özeti: tedarik akışı talepten teslime; kişinin göremediği sayı uçta null gelir ve adımda "–" yazar.
function TedarikAkisi() {
  const o = useOzet();
  const d = o.data;
  const talepGorur = useOturum().data?.islemler.includes('satin-alma.talep-ac') ?? false;
  return (
    <AkisKarti
      baslik="Tedarik akışı" simge="truck" yol={talepGorur ? '/satin-alma/talepler' : '/satin-alma/siparisler'} hata={o.isError}
      adimlar={[
        { etiket: 'Açık talep', sayi: d?.acikTalep, altMetin: 'Sipariş verilmemiş' },
        { etiket: 'Onay bekleyen', sayi: d?.onayBekleyen, dikkat: true },
        { etiket: 'Açık sipariş', sayi: d?.acikSiparis },
        { etiket: 'Teslim bekleyen satır', sayi: d?.teslimBekleyenSatir, altMetin: 'Mal kabulde' },
      ]}
    />
  );
}

// Talep ana sayfa kartı değildir (1841, kullanıcı kararı 02.11): menüdeki Taleplerim sayfasından açılır.
export const anaSayfaKartlari: AnaSayfaKarti[] = [
  // Şirket özeti kartlarını satın almayı okuyan görür (kart #1085). Özet açık sipariş tutarıdır: 3401-1 a, fiyat görmeyen (yalnız oku) bu kartı görmez.
  { anahtar: 'satin-alma-yonetim-ozet', sira: 150, bolum: 'yonetim', islem: 'satin-alma.fiyat-oku', veya: ['satin-alma.yaz', 'satin-alma.onayla'], ekran: SirketOzeti },
  { anahtar: 'satin-alma-yonetim-akis', sira: 510, bolum: 'yonetim', genis: true, islem: 'satin-alma.oku', veya: ['satin-alma.yaz'], ekran: TedarikAkisi },
  { anahtar: 'satin-alma-onay-bekleyen', sira: 300, bolum: 'is', islem: 'satin-alma.onayla', ekran: OnayBekleyen },
  { anahtar: 'satin-alma-acik-talep', sira: 310, bolum: 'is', islem: 'satin-alma.yaz', ekran: AcikTalepler },
  { anahtar: 'satin-alma-teslim-bekleyen', sira: 320, bolum: 'is', islem: 'satin-alma.yaz', ekran: TeslimBekleyen },
  { anahtar: 'satin-alma-mal-kabul-bekleyen', sira: 330, bolum: 'is', islem: 'stok.giris', ekran: MalKabulBekleyen },
  { anahtar: 'satin-alma-acik-siparis', sira: 300, bolum: 'ozet', islem: 'satin-alma.oku', veya: ['satin-alma.yaz'], ekran: AcikSiparisler },
];
