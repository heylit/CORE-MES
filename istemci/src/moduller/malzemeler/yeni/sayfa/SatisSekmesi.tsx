import { useQuery } from '@tanstack/react-query';
import type { Siparis, SiparisListesiCevabi, Teklif, TeklifListesiCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import { DurumKutusu, GitBaglantisi, Kart, Rozet, Tablo, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../../../ortak/veri/api.ts';
import { useYetki } from '../../../../ortak/veri/yetki.ts';
import { SIPARIS_DURUMU, TEKLIF_DURUMU } from '../../../siparisler/disari.ts';

// Sekmede en son açılan kayıtlar görünür; tamamı satış ekranlarındadır.
const SATIR_SAYISI = 20;

// Tarih alanı gün metnidir (saat dilimiyle kaymasın diye öğlene kurulur); açılış zamanı tam zamandır.
const gun = (t: string | null): string => (t === null ? '—' : new Date(`${t.slice(0, 10)}T12:00:00`).toLocaleDateString('tr-TR'));
const zamanGunu = (z: string): string => new Date(z).toLocaleDateString('tr-TR');
// Fiyatı görmeyene ya da fiyatsız kalemi olan kayıtta sunucu null döner; sıfır yazılmaz.
const tutar = (t: string | null, para: string): string => (t === null ? '—' : `${Number(t).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${para}`);
const firma = (ad: string | null, kod: string | null): string => ad ?? kod ?? '—';

const TEKLIF_SUTUNLARI: readonly Sutun<Teklif>[] = [
  { anahtar: 'no', baslik: 'Teklif', mono: true, kirilmaz: true, hucre: (t) => <GitBaglantisi to={`/siparisler/teklifler/${String(t.id)}`}>{t.no}</GitBaglantisi> },
  { anahtar: 'firma', baslik: 'Müşteri', kes: true, hucre: (t) => firma(t.firmaAd, t.firmaKodu) },
  { anahtar: 'baslik', baslik: 'Konu', kes: true, kartta: true, hucre: (t) => t.baslik },
  { anahtar: 'tarih', baslik: 'Açılış', kirilmaz: true, hucre: (t) => zamanGunu(t.olusturma) },
  { anahtar: 'durum', baslik: 'Durum', hucre: (t) => <Rozet ton={TEKLIF_DURUMU[t.durum].ton}>{TEKLIF_DURUMU[t.durum].etiket}</Rozet> },
];
const SIPARIS_SUTUNLARI: readonly Sutun<Siparis>[] = [
  { anahtar: 'no', baslik: 'Sipariş', mono: true, kirilmaz: true, hucre: (s) => <GitBaglantisi to={`/siparisler/${String(s.id)}`}>{s.no}</GitBaglantisi> },
  { anahtar: 'firma', baslik: 'Müşteri', kes: true, hucre: (s) => firma(s.firmaAd, s.firmaKodu) },
  { anahtar: 'tarih', baslik: 'Sipariş tarihi', kirilmaz: true, kartta: true, hucre: (s) => gun(s.siparisTarihi) },
  { anahtar: 'termin', baslik: 'Termin', kirilmaz: true, hucre: (s) => gun(s.termin) },
  { anahtar: 'tutar', baslik: 'Tutar', hizala: 'sag', kartta: true, hucre: (s) => tutar(s.genelToplam, s.paraBirimi) },
  { anahtar: 'durum', baslik: 'Durum', hucre: (s) => <Rozet ton={SIPARIS_DURUMU[s.durum].ton}>{SIPARIS_DURUMU[s.durum].etiket}</Rozet> },
];

// Sekmeyi satış siparişlerini okuyan görür (siparisler modülünün okuma işlemi; ekran gizler, uç kendi işlemiyle denetler).
export function useSatisOkur(): boolean {
  return useYetki().var('siparisler.oku');
}

const sorgu = (malzemeNo: number): string => `malzemeNo=${String(malzemeNo)}&sayfaBoyu=${String(SATIR_SAYISI)}`;
const fazlasi = (toplam: number | null, gorunen: number): string | null =>
  toplam !== null && toplam > gorunen ? `Son ${String(gorunen)} kayıt; toplam ${String(toplam)}.` : null;

// Malzeme sayfasının Satış sekmesi (3854): bu kartı kaleminde taşıyan teklifler ve satış siparişleri, satış ucunun kendi süzgeciyle.
// Ekran burada durur (modül kat kuralı), veri ve fiyat görünürlüğü siparisler ucundadır; işlemler satış ekranlarında.
export function SatisSekmesi({ malzemeNo }: { malzemeNo: number }) {
  const teklifler = useQuery({
    queryKey: ['malzemeler', 'sayfa', 'teklifler', malzemeNo],
    queryFn: () => api.get<TeklifListesiCevabi>(`/siparisler/teklifler?${sorgu(malzemeNo)}`),
  });
  const siparisler = useQuery({
    queryKey: ['malzemeler', 'sayfa', 'siparisler', malzemeNo],
    queryFn: () => api.get<SiparisListesiCevabi>(`/siparisler?${sorgu(malzemeNo)}`),
  });
  return (
    <>
      <Kart baslik="Satış siparişleri" simge="list" sag={<GitBaglantisi to="/siparisler">Satış siparişleri'nde aç</GitBaglantisi>}>
        {siparisler.isPending ? <DurumKutusu durum="yukleniyor" />
          : siparisler.isError ? <DurumKutusu durum="hata" mesaj={hataIletisi(siparisler.error, 'Siparişler alınamadı')} yenile={() => { void siparisler.refetch(); }} />
          : (
            <>
              <Tablo etiket="Satış siparişleri" sutunlar={SIPARIS_SUTUNLARI} satirlar={siparisler.data.satirlar} satirAnahtari={(s) => s.id} bosMesaj="Bu malzemenin satış siparişi yok." />
              {fazlasi(siparisler.data.toplam, siparisler.data.satirlar.length) && <p className="tc-ms-not">{fazlasi(siparisler.data.toplam, siparisler.data.satirlar.length)}</p>}
            </>
          )}
      </Kart>
      <Kart baslik="Teklifler" simge="edit" sag={<GitBaglantisi to="/siparisler/teklifler">Teklifler'de aç</GitBaglantisi>}>
        {teklifler.isPending ? <DurumKutusu durum="yukleniyor" />
          : teklifler.isError ? <DurumKutusu durum="hata" mesaj={hataIletisi(teklifler.error, 'Teklifler alınamadı')} yenile={() => { void teklifler.refetch(); }} />
          : (
            <>
              <Tablo etiket="Teklifler" sutunlar={TEKLIF_SUTUNLARI} satirlar={teklifler.data.satirlar} satirAnahtari={(t) => t.id} bosMesaj="Bu malzemenin açık teklifi yok." />
              {fazlasi(teklifler.data.toplam, teklifler.data.satirlar.length) && <p className="tc-ms-not">{fazlasi(teklifler.data.toplam, teklifler.data.satirlar.length)}</p>}
            </>
          )}
      </Kart>
    </>
  );
}
