import { DurumKutusu, Kart } from '../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../ortak/veri/api.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { GecmisDugmesi } from '../denetim/disari.ts';
import { AyarSatiri } from './AyarSatiri.tsx';
import { useAyarKaydi } from './useAyarKaydi.tsx';

// Sistem Ayarları'nın dışındaki sayfada (Bildirim Merkezi) duran ayar listesi: aynı satır, aynı kayıt yolu, aynı onay.
export function AyarListesi({ baslik, sec }: { baslik: string; sec: (anahtar: string) => boolean }) {
  const yazar = useOturum().data?.islemler.includes('ayarlar.yaz') === true;
  const { kayit, liste, pencere } = useAyarKaydi();
  const anahtarlar = [...kayit.ayarlar.keys()].filter(sec);
  return (
    <Kart baslik={baslik} sag={anahtarlar.length > 0 && <GecmisDugmesi kayitlar={anahtarlar.map((a) => ({ tablo: 'ayar', anahtar: { anahtar: a } }))} />}>
      {!yazar && <DurumKutusu durum="bos" mesaj="Bu ayarları yalnız ayar yazma yetkisi olan değiştirir." />}
      {yazar && liste.isPending && <DurumKutusu durum="yukleniyor" />}
      {liste.isError && <DurumKutusu durum="hata" mesaj={hataIletisi(liste.error, 'Ayarlar alınamadı.')} yenile={() => { void liste.refetch(); }} />}
      {anahtarlar.length > 0 && (
        <div className="tc-ayd-kap">
          <ul className="tc-ayd-liste" aria-label={baslik}>{anahtarlar.map((a) => <AyarSatiri key={a} anahtar={a} kayit={kayit} />)}</ul>
        </div>
      )}
      {pencere}
    </Kart>
  );
}
