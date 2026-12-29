import { OzetSeridi, SayiKarti } from '../../../../ortak/arayuz/index.ts';
import { tarihMetni } from '../../../../ortak/veri/zaman-metni.ts';
import { useAcikSiparisOkumasi, useEmirOkumasi, useIzOkumasi, useStokOkumasi } from './okumalar.ts';
import { ayrilanOzeti, ayrilmamisMetni, birimli, gelecekOzeti, sayi, uretimdekiler } from './sayilar.ts';
import type { KartGorunumu } from './GenelBolumleri.tsx';

const gunlu = (ad: string, gun: string, gecikti: boolean): string => (gecikti ? `gecikti, ${tarihMetni(gun)}` : `${ad} ${tarihMetni(gun)}`);

// Kartı açanın ilk soruları her sekmenin üstünde: ne kadar var, ne kadarı ayrıldı, ne geliyor; üretilen parçada ne kadar üretiliyor
// ve kaç sipariş bekliyor. Sayıya basınca o bilginin sekmesi açılır. Yetkisi olmayan bilginin kutusu çizilmez, isteği atılmaz.
export function SayiSeridi({ g }: { g: KartGorunumu }) {
  const { no, birim, uretilen, bugun, yol } = g;
  const gelecekVar = g.izGorur && !uretilen;
  const uretimVar = g.emirGorur && uretilen;
  const siparisVar = g.siparisGorur && uretilen;
  const stok = useStokOkumasi(no, g.stokGorur);
  const iz = useIzOkumasi(no, gelecekVar);
  const emirler = useEmirOkumasi(no, { acik: uretimVar });
  const siparisler = useAcikSiparisOkumasi(no, siparisVar);
  if (!g.stokGorur && !gelecekVar && !uretimVar && !siparisVar) return null;

  const s = stok.data?.satir;
  const ayrilan = stok.data && ayrilanOzeti(stok.data);
  const gelecek = iz.data && gelecekOzeti(iz.data.gelecek, birim, bugun);
  const uretim = emirler.data && uretimdekiler(emirler.data.emirler);
  const siparis = siparisler.data;
  const ilkTermin = siparis?.satirlar[0]?.termin?.slice(0, 10) ?? null;
  return (
    <div className="tc-ms-ust-sayilar">
      <OzetSeridi etiket="Kısa durum">
        {g.stokGorur && (
          <SayiKarti
            baslik="Stokta serbest" simge="box" hata={stok.isError} yol={yol('stok')}
            {...(s ? {
              metin: birimli(s.serbest, birim),
              altMetin: s.kritikSeviye !== null && (s.durum === 'kritik' || s.durum === 'eksi') ? `kritik seviye ${sayi(s.kritikSeviye)}, altında`
                : Number(s.toplam) !== Number(s.serbest) ? `toplam ${sayi(s.toplam)}`
                : s.kritikSeviye === null ? 'kritik seviye yok' : `kritik seviye ${sayi(s.kritikSeviye)}`,
            } : {})}
          />
        )}
        {g.stokGorur && !uretilen && (
          <SayiKarti
            baslik="İşlere ayrılan" simge="route" hata={stok.isError} yol={`${yol('stok')}#ayrilan`}
            {...(ayrilan ? { metin: birimli(ayrilan.ayrilan, birim), altMetin: ayrilan.isSayisi === 0 ? 'ayrılan iş yok' : `${String(ayrilan.isSayisi)} iş; ${ayrilmamisMetni(ayrilan)}` } : {})}
          />
        )}
        {gelecekVar && (
          <SayiKarti
            baslik="Gelecek" simge="truck" hata={iz.isError} yol={`${yol('stok')}#gelecek`}
            {...(gelecek ? {
              metin: gelecek.toplam === null ? '—' : birimli(gelecek.toplam, birim),
              altMetin: gelecek.siparis === 0 ? 'açık sipariş yok'
                : `${gelecek.ilk === null ? 'tarih yok' : gunlu('ilk teslim', gelecek.ilk, gelecek.gecikti)}${gelecek.digerBirim > 0 ? `; ${String(gelecek.digerBirim)} satır başka birimde` : ''}`,
            } : {})}
          />
        )}
        {uretimVar && (
          <SayiKarti
            baslik="Üretimde" simge="list" hata={emirler.isError} yol={yol('uretim')}
            {...(uretim ? { metin: birimli(uretim.adet, birim), altMetin: uretim.isler.length === 0 ? 'açık iş yok' : `${String(uretim.isler.length)} açık iş` } : {})}
          />
        )}
        {siparisVar && (
          <SayiKarti
            baslik="Açık sipariş" simge="cart" hata={siparisler.isError} yol={yol('satis')}
            {...(siparis ? {
              metin: siparis.toplam === null ? '—' : `${sayi(siparis.toplam)} sipariş`,
              altMetin: siparis.satirlar.length === 0 ? 'bekleyen yok' : ilkTermin === null ? 'termin yok' : gunlu('ilk termin', ilkTermin, ilkTermin < bugun),
            } : {})}
          />
        )}
      </OzetSeridi>
    </div>
  );
}
