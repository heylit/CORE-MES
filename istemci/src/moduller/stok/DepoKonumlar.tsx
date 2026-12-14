import { useSearchParams } from 'react-router-dom';
import { Sekmeler, type Sekme } from '../../ortak/arayuz/index.ts';
import { Ayarlar } from './Ayarlar.tsx';
import { Depo } from './Depo.tsx';
import { HaritaEsleDugmesi } from './HaritaBagi.tsx';
import { Konumlar, type KonumGorunumu } from './Konumlar.tsx';
import { Raflar } from './Raflar.tsx';
import { SayfaBasi, useIslem } from './ortak.tsx';
import './stok.css';

// 4470: depo, konum ve raf tek sayfada; her biri bir sekme. Konum içi ve raf içi adresleri yerinde kalır.
type Bolum = KonumGorunumu | 'harita' | 'raflar' | 'ayarlar';
const SEKMELER: Sekme<Bolum>[] = [
  { anahtar: 'liste', baslik: 'Konumlar', simge: 'target' },
  { anahtar: 'malzemeler', baslik: 'Konumdaki malzemeler', simge: 'layers' },
  { anahtar: 'harita', baslik: 'Depo haritası', simge: 'cube' },
  { anahtar: 'raflar', baslik: 'Raflar', simge: 'grid' },
  { anahtar: 'zemin', baslik: 'Fabrika zemini', simge: 'pin' },
  { anahtar: 'fason', baslik: 'Fason kutuları', simge: 'building' },
];
// Ayarlar sekmesi bugünkü /stok/ayarlar maddesinin işlemleriyle görünür (Risk tur 2 U1).
const AYAR_SEKMESI: Sekme<Bolum> = { anahtar: 'ayarlar', baslik: 'Ayarlar', simge: 'tool' };

export function DepoKonumlar() {
  const [p, setP] = useSearchParams();
  const ayarlar = [useIslem('stok.harita-yaz'), useIslem('stok.raf-yaz'), useIslem('stok.konum-yaz'), useIslem('stok.malzeme-ayari')].some(Boolean);
  // Sayfa bugün de herkese açıktır (okuyan kodlamayı görür, değiştiremez); sekme yalnız adresle ya da tanım işlemiyle görünür.
  const sekmeler = ayarlar || p.get('bolum') === 'ayarlar' ? [...SEKMELER, AYAR_SEKMESI] : SEKMELER;
  const bolum = (sekmeler.find((s) => s.anahtar === p.get('bolum'))?.anahtar ?? 'liste');
  const sec = (b: Bolum) => { const y = new URLSearchParams(); if (b !== 'liste') y.set('bolum', b); setP(y, { replace: true }); };
  return (
    <section className="tc-stok">
      <SayfaBasi baslik="Depo ve konumlar" alt="Depolar, raflar, gözler ve zemin konumları; her konumun içindeki stok."
        sag={<HaritaEsleDugmesi />} />
      <Sekmeler etiket="Depo ve konumlar bölümleri" sekmeler={sekmeler} secili={bolum} sec={sec} />
      {bolum === 'ayarlar' ? <Ayarlar gomulu /> : bolum === 'harita' ? <Depo gomulu /> : bolum === 'raflar' ? <Raflar gomulu /> : <Konumlar disGorunum={bolum} />}
    </section>
  );
}
