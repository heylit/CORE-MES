import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { FiltreCipleri, Sekmeler, type FiltreCipi, type Sekme } from '../../ortak/arayuz/index.ts';
import { Depo } from './Depo.tsx';
import { Konumlar } from './Konumlar.tsx';
import { ZeminIzgarasi } from './ZeminIzgarasi.tsx';
import { SayfaBasi } from './ortak.tsx';
import './stok.css';

// 4604: depo, raf ve konum Fabrika Haritası'ndan gelir; burada ikinci kez tanımlanmaz. İki sekme: Konumlar (tek tablo) ve Depo
// haritası (Raflar ve gözler, Fabrika zemini). Raflar ve Ayarlar sekmeleri kalktı; eski adreslerin `bolum` değerleri yeni yerine
// düşer, yer imi ve iş satırı bağları bozulmaz. Raf gözü kodu Sistem Ayarları > Modül ayarları > Stok'tadır.
type Bolum = 'liste' | 'harita' | 'zemin';
type Sekmesi = 'konumlar' | 'harita';
const ESKI: Record<string, Bolum> = { liste: 'liste', malzemeler: 'liste', fason: 'liste', ayarlar: 'liste', harita: 'harita', raflar: 'harita', zemin: 'zemin' };
const SEKMESI: Record<Bolum, Sekmesi> = { liste: 'konumlar', harita: 'harita', zemin: 'harita' };
const ILK: Record<Sekmesi, Bolum> = { konumlar: 'liste', harita: 'harita' };
const SEKMELER: Sekme<Sekmesi>[] = [
  { anahtar: 'konumlar', baslik: 'Konumlar', simge: 'target' },
  { anahtar: 'harita', baslik: 'Depo haritası', simge: 'cube' },
];
const HARITA_CIPLERI: readonly FiltreCipi<'harita' | 'zemin'>[] = [
  { deger: 'harita', baslik: 'Raflar ve gözler', simge: 'cube' },
  { deger: 'zemin', baslik: 'Fabrika zemini', simge: 'pin' },
];
const sayi = (d: string | null): number | null => (d !== null && /^[0-9]+$/.test(d) ? Number(d) : null);

export function DepoKonumlar() {
  const [p, setP] = useSearchParams();
  const bolum: Bolum = ESKI[p.get('bolum') ?? 'liste'] ?? 'liste';
  const sekme = SEKMESI[bolum];
  const sec = (b: Bolum, ek: Record<string, string> = {}) => {
    const y = new URLSearchParams(ek);
    if (b !== 'liste') y.set('bolum', b);
    setP(y, { replace: true });
  };
  // Eski "Fason kutuları" görünümü (iş satırı bağı ?bolum=fason) tablonun tür süzgecine düşer.
  useEffect(() => { if (p.get('bolum') === 'fason') setP(new URLSearchParams({ tur: 'fason' }), { replace: true }); }, [p, setP]);
  const salonId = sayi(p.get('salon')), rafId = sayi(p.get('raf'));
  return (
    <section className="tc-stok">
      <SayfaBasi baslik="Depo ve konumlar" alt="Fabrika Haritası tek depodur: raf gözleri, alanlar ve kareler konumdur; her konumun içindeki stok." />
      <Sekmeler etiket="Depo ve konumlar bölümleri" sekmeler={SEKMELER} secili={sekme} sec={(s) => sec(ILK[s])} />
      {sekme === 'harita' && <div className="tc-stok-sekmeler-sar"><FiltreCipleri etiket="Harita görünümü" secenekler={HARITA_CIPLERI} secili={bolum as 'harita' | 'zemin'} sec={(b) => sec(b)} /></div>}
      {bolum === 'harita' ? <Depo gomulu ilk={salonId !== null && rafId !== null ? { salonId, rafId } : null} />
        : bolum === 'zemin' ? <ZeminIzgarasi rafAc={(s, r) => sec('harita', { salon: String(s), raf: String(r) })} />
          : <Konumlar />}
    </section>
  );
}
