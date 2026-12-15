import { useSearchParams } from 'react-router-dom';
import { Dugme, FiltreCipleri, Sekmeler, type FiltreCipi, type Sekme } from '../../ortak/arayuz/index.ts';
import { Ayarlar } from './Ayarlar.tsx';
import { Depo } from './Depo.tsx';
import { HaritaEsleDugmesi } from './HaritaBagi.tsx';
import { Konumlar, type KonumGorunumu } from './Konumlar.tsx';
import { Raflar } from './Raflar.tsx';
import { YerlesimPenceresi } from './YerlesimDuzenleyici.tsx';
import { SayfaBasi, useIslem } from './ortak.tsx';
import './stok.css';

// 4470: depo, konum ve raf tek sayfada. Şeritte dört sekme (1280'de tek satır); konum ve harita görünümleri sekmenin içinde
// tek seçimli cip. Adresteki `bolum` değeri eski sekmelerle aynıdır: yer imi ve iş satırı bağları bozulmaz.
type Bolum = KonumGorunumu | 'harita' | 'zemin' | 'raflar' | 'ayarlar';
type Sekmesi = 'konumlar' | 'harita' | 'raflar' | 'ayarlar';
const SEKMESI: Record<Bolum, Sekmesi> = { liste: 'konumlar', malzemeler: 'konumlar', fason: 'konumlar', harita: 'harita', zemin: 'harita', raflar: 'raflar', ayarlar: 'ayarlar' };
const ILK: Record<Sekmesi, Bolum> = { konumlar: 'liste', harita: 'harita', raflar: 'raflar', ayarlar: 'ayarlar' };
const SEKMELER: Sekme<Sekmesi>[] = [
  { anahtar: 'konumlar', baslik: 'Konumlar', simge: 'target' },
  { anahtar: 'harita', baslik: 'Depo haritası', simge: 'cube' },
  { anahtar: 'raflar', baslik: 'Raflar', simge: 'grid' },
];
// Ayarlar sekmesi bugünkü /stok/ayarlar maddesinin işlemleriyle görünür (Risk tur 2 U1).
const AYAR_SEKMESI: Sekme<Sekmesi> = { anahtar: 'ayarlar', baslik: 'Ayarlar', simge: 'tool' };
const KONUM_CIPLERI: readonly FiltreCipi<KonumGorunumu>[] = [
  { deger: 'liste', baslik: 'Bütün konumlar', simge: 'target' },
  { deger: 'malzemeler', baslik: 'Konumdaki malzemeler', simge: 'layers' },
  { deger: 'fason', baslik: 'Fason kutuları', simge: 'building' },
];
const HARITA_CIPLERI: readonly FiltreCipi<'harita' | 'zemin'>[] = [
  { deger: 'harita', baslik: 'Raflar ve gözler', simge: 'cube' },
  { deger: 'zemin', baslik: 'Fabrika zemini', simge: 'pin' },
];
const bolumMu = (d: string | null): d is Bolum => d !== null && d in SEKMESI;

export function DepoKonumlar() {
  const [p, setP] = useSearchParams();
  const haritaYazar = useIslem('stok.harita-yaz');
  const ayarlar = [haritaYazar, useIslem('stok.raf-yaz'), useIslem('stok.konum-yaz'), useIslem('stok.malzeme-ayari')].some(Boolean);
  // Sayfa bugün de herkese açıktır (okuyan kodlamayı görür, değiştiremez); sekme yalnız adresle ya da tanım işlemiyle görünür.
  const sekmeler = ayarlar || p.get('bolum') === 'ayarlar' ? [...SEKMELER, AYAR_SEKMESI] : SEKMELER;
  const istenen = p.get('bolum');
  const bolum: Bolum = bolumMu(istenen) && sekmeler.some((s) => s.anahtar === SEKMESI[istenen]) ? istenen : 'liste';
  const sec = (b: Bolum) => { const y = new URLSearchParams(); if (b !== 'liste') y.set('bolum', b); setP(y, { replace: true }); };
  const sekme = SEKMESI[bolum];
  // Yerleşim düzenleyici Raflar sekmesinin penceresidir (eski /stok/yerlesim sayfası buraya yönlenir).
  const yerlesim = sekme === 'raflar' && haritaYazar && p.get('pencere') === 'yerlesim';
  const pencere = (ac: boolean) => { const y = new URLSearchParams(p); if (ac) y.set('pencere', 'yerlesim'); else y.delete('pencere'); setP(y, { replace: true }); };
  return (
    <section className="tc-stok">
      <SayfaBasi baslik="Depo ve konumlar" alt="Depolar, raflar, gözler ve zemin konumları; her konumun içindeki stok."
        sag={<>
          {sekme === 'raflar' && haritaYazar && <Dugme simge="grid" onClick={() => pencere(true)}>Yerleşimi düzenle</Dugme>}
          <HaritaEsleDugmesi />
        </>} />
      <Sekmeler etiket="Depo ve konumlar bölümleri" sekmeler={sekmeler} secili={sekme} sec={(s) => sec(ILK[s])} />
      {sekme === 'konumlar' && <div className="tc-stok-sekmeler-sar"><FiltreCipleri etiket="Konum görünümü" secenekler={KONUM_CIPLERI} secili={bolum as KonumGorunumu} sec={sec} /></div>}
      {sekme === 'harita' && <div className="tc-stok-sekmeler-sar"><FiltreCipleri etiket="Harita görünümü" secenekler={HARITA_CIPLERI} secili={bolum as 'harita' | 'zemin'} sec={sec} /></div>}
      {bolum === 'ayarlar' ? <Ayarlar gomulu /> : bolum === 'harita' ? <Depo gomulu /> : bolum === 'raflar' ? <Raflar gomulu /> : <Konumlar disGorunum={bolum} />}
      {yerlesim && <YerlesimPenceresi kapat={() => pencere(false)} />}
    </section>
  );
}
