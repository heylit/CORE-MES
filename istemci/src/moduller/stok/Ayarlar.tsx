import { useQuery } from '@tanstack/react-query';
import type { DepolarCevabi } from '#paylasilan/sozlesme/stok.ts';
import { DurumKutusu, Kart, Tablo } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { hataMetni } from './ortak.tsx';
import { HaritaOzeti } from './HaritaBagi.tsx';
import { RafKodlamaKarti } from './RafKodlamaKarti.tsx';
import './stok.css';

// 4604: Stok ayarları yalnız Sistem Ayarları > Modül ayarları > Stok'ta açılır; Depo ve konumlar'daki Ayarlar sekmesi kalktı. Raf gözü
// kodu burada. Bölümün stok deposu olması ve Logo ambar karşılığı, bölüm depoları kendiliğinden açılana kadar (sonraki dilim) burada
// görünür. Konum açma yoktur: konum Fabrika Haritası'ndan gelir; fason kutusu Konumlar'da açılır.
export function Ayarlar() {
  const d = useQuery({ queryKey: anahtarlar.depolar, queryFn: () => api.get<DepolarCevabi>('/stok/depolar') });
  return (
    <section className="tc-stok">
      <RafKodlamaKarti />
      <HaritaOzeti />
      <Kart baslik="Depolar">
        {d.isError ? <DurumKutusu durum="hata" mesaj={hataMetni(d.error)} /> : (
          <Tablo etiket="Depolar" satirlar={d.data?.depolar ?? []} satirAnahtari={(x) => x.id} mesgul={d.isPending}
            sutunlar={[
              { anahtar: 'kod', baslik: 'Kod', mono: true, hucre: (x) => x.kod },
              { anahtar: 'ad', baslik: 'Ad', hucre: (x) => x.ad },
              { anahtar: 'logo', baslik: 'Logo ambar no', hizala: 'sag', hucre: (x) => x.logoAmbarNo ?? 'Karşılık yok' },
            ]} />
        )}
      </Kart>
    </section>
  );
}
