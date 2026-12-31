import { useQuery } from '@tanstack/react-query';
import { MiniPanoIzgarasi, MiniPanoKutucugu, MiniPanoSeridi } from '../../ortak/arayuz/MiniPano.tsx';
import { useOturum } from '../../ortak/veri/oturum.ts';
import type { MiniPano } from '../../ortak/rota/mini-pano.ts';
import { SURE, anahtarlar, cagri } from './talep/ortak.ts';

export { akislar } from './akis.tsx';

// Mini pano istisna gösterir (2425-2 a): her kutucuk sıfıra inmesi gereken bir iştir, tıklanınca o listeyi açar.
// Satın alma ekibi ve yöneticisi aynı panoyu görür; yetkisiz sayı uçta null gelir.

// Özet ucuna eklenecek alanlar (2425 sunucu isteği) gelene kadar null: kutucuk "henüz hesaplanmıyor" der, sıfır uydurmaz.
function alan(veri: object | undefined, ad: string): number | null | undefined {
  if (veri === undefined) return undefined;
  const deger = (veri as Record<string, unknown>)[ad];
  return typeof deger === 'number' ? deger : null;
}

function enEski(veri: object | undefined, ad: string, metin: string): string {
  const gun = alan(veri, ad);
  return typeof gun === 'number' ? `${metin} · en eskisi ${gun.toLocaleString('tr-TR')} gün` : metin;
}

function useOzetVerisi(): object | undefined {
  const o = useQuery({
    queryKey: anahtarlar.ozet,
    queryFn: () => cagri.get('/satin-alma/ozet', SURE),
  });
  return o.isError ? {} : o.data;
}

function SatinAlmaMiniPanosu() {
  const d = useOzetVerisi();
  // Teslim sayıları sipariş sayar, herkese Siparişler'i açar; talep sayıları talep listesini göremeyeni (yalnız okuyan) Siparişler'e götürür.
  const talepGorur = useOturum().data?.islemler.includes('satin-alma.talep-ac') ?? false;
  const liste = talepGorur ? '/satin-alma/talepler' : '/satin-alma/siparisler';
  return (
    <MiniPanoIzgarasi>
      <MiniPanoKutucugu baslik="Geciken teslim" simge="clock" sayi={alan(d, 'gecikenTeslim')} altMetin={enEski(d, 'gecikenEnEskiGun', 'termini geçmiş')} ton="dikkat" yol="/satin-alma/siparisler?durum=geciken" />
      <MiniPanoKutucugu baslik="İhtiyacı geçen talep" simge="calendar" sayi={alan(d, 'ihtiyaciGecen')} altMetin={enEski(d, 'ihtiyaciGecenEnEskiGun', 'sipariş yok')} ton="dikkat" yol={liste} />
      <MiniPanoKutucugu baslik="Onay bekleyen" simge="check" sayi={alan(d, 'onayBekleyen')} altMetin="karar onay bekliyor" ton="uyari" yol="/satin-alma/onaylar" />
      <MiniPanoKutucugu baslik="Sipariş verilecek" simge="cart" sayi={alan(d, 'siparisVerilecek')} altMetin="onaylı, sipariş geçilmemiş" ton="uyari" yol={liste} />
      <MiniPanoKutucugu baslik="Karar verilecek" simge="clipboard-check" sayi={alan(d, 'kararVerilecek')} altMetin="teklif toplandı ya da geri döndü" yol={liste} />
      <MiniPanoKutucugu baslik="Bu hafta gelecek" simge="truck" sayi={alan(d, 'buHaftaGelecekTeslim')} altMetin="termini bu hafta dolan sipariş" yol="/satin-alma/siparisler?durum=hafta" />
    </MiniPanoIzgarasi>
  );
}

function SatinAlmaSeridi() {
  return <MiniPanoSeridi sayi={alan(useOzetVerisi(), 'gecikenTeslim')} birim="geciken" ton="dikkat" />;
}

export const miniPanolar: readonly MiniPano[] = [{
  anahtar: 'satin-alma', sira: 100, baslik: 'Satın alma', simge: 'cart',
  islem: 'satin-alma.oku', veya: ['satin-alma.yaz', 'satin-alma.onayla'],
  masaustu: 'evet', ekran: SatinAlmaMiniPanosu, serit: SatinAlmaSeridi,
}];
