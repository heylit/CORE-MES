import { HaritaOzeti } from './HaritaBagi.tsx';
import { RafKodlamaKarti } from './RafKodlamaKarti.tsx';
import './stok.css';

// 4604: Stok ayarları yalnız Sistem Ayarları > Modül ayarları > Stok'ta açılır; Depo ve konumlar'daki Ayarlar sekmesi kalktı. Raf gözü
// kodu ve harita eşlemesi özeti burada. Bölüm deposu arkada kendiliğinden açılır; Logo ambar karşılığı Bağlantılar > Logo'dadır.
// Konum açma yoktur: konum Fabrika Haritası'ndan gelir; fason kutusu Konumlar'da açılır.
export function Ayarlar() {
  return (
    <section className="tc-stok">
      <RafKodlamaKarti />
      <HaritaOzeti />
    </section>
  );
}
