import { Navigate, useLocation } from 'react-router-dom';
import type { ModulRotasi } from '../../ortak/rota/kesif.ts';
import { BaslangicStogu } from './BaslangicStogu.tsx';
import { DepoKonumlar } from './DepoKonumlar.tsx';
import { Isler } from './Isler.tsx';
import { Fis } from './Fis.tsx';
import { Hareketler } from './Hareketler.tsx';
import { MalzemeFisi } from './MalzemeFisi.tsx';
import { MalzemeFisleri } from './MalzemeFisleri.tsx';
import { EskiToplamaYolu, Hazirlik } from './Hazirlik.tsx';
import { KomutKarti } from './KomutKarti.tsx';
import { KonumAyrinti } from './KonumAyrinti.tsx';
import { MalKabulAyrinti } from './MalKabulAyrinti.tsx';
import { kuyrukDinleyicisiKur } from './irsaliye-kuyrugu.ts';
import { MalzemeAyrinti } from './MalzemeAyrinti.tsx';
import { OkutYonlendir } from './OkutYonlendir.tsx';
import { Malzemeler } from './Malzemeler.tsx';
import { MALZEME_SEKME_YOLLARI } from './MalzemeSekmeleri.tsx';
import { Aparatlar, KesiciTakimlar, Kimyasallar } from './TurListesi.tsx';
import { Raflar } from './Raflar.tsx';
import { RefakatKartlari } from './RefakatKartlari.tsx';
import { SayimOnaylari } from './SayimOnaylari.tsx';
import { SayimDuzeltme } from './SayimDuzeltme.tsx';
import { DefterFarklari } from './DefterFarklari.tsx';
import { SahipsizStatulu } from './SahipsizStatulu.tsx';
import { SeriListeler } from './SeriListeler.tsx';
import { YerlesimDuzenleyici } from './YerlesimDuzenleyici.tsx';

// 3063 dilim 2: cihazda bekleyen irsaliye, hangi sayfa açık olursa olsun bağlantı gelince gider.
kuyrukDinleyicisiKur();

const SayimYonlendir = () => <OkutYonlendir sabitKip="say" />;
// Tür listelerinin eski adresleri (ikinci menü maddeleriydi, 2896'da Malzemeler sekmesi oldu): yer imi yeni adrese gider, sorgu korunur.
const eskiTurAdresi = (yol: string) => function EskiTurAdresi() {
  const { search, hash } = useLocation();
  return <Navigate replace to={{ pathname: yol, search, hash }} />;
};

// 4470: menüden kalkan sayfanın adresi yeni yerine gider; adresteki sorgu korunur, hedefin kendi sorgusu önce gelir.
// İş listesi satırları bağlanana dek (D2, D3) istek, sayım, defter farkı ve belge listeleri kendi adresinde kalır; Depo işleri
// sayfasının "Diğer işlemler" menüsünden açılır.
const yonlen = (hedef: string) => function Yonlen() {
  const { search, hash } = useLocation();
  const [yol, ek = ''] = hedef.split('?');
  const q = new URLSearchParams(ek);
  new URLSearchParams(search).forEach((v, k) => { if (!q.has(k)) q.set(k, v); });
  const metin = q.toString();
  return <Navigate replace to={{ pathname: yol, search: metin ? `?${metin}` : '', hash }} />;
};

// Alt yollar `/stok` sayfasına aittir; ikinci menüyü kabuk `STOK_IKINCI_MENU` verisinden çizer.
export const rotalar: ModulRotasi[] = [
  { yol: '/stok', ekran: Isler },
  { yol: '/stok/okut', ekran: OkutYonlendir },
  { yol: '/stok/sepet', ekran: yonlen('/stok?pencere=transfer') },
  { yol: '/stok/fisler/:id', ekran: Fis },
  { yol: '/stok/hazirlik', ekran: Hazirlik },
  { yol: '/stok/hazirlik/:id', ekran: Hazirlik },
  { yol: '/stok/toplama', ekran: EskiToplamaYolu },
  { yol: '/stok/depo', ekran: DepoKonumlar },
  { yol: '/stok/yerlesim', ekran: YerlesimDuzenleyici },
  { yol: '/stok/toplama/:id', ekran: EskiToplamaYolu },
  { yol: '/stok/mal-kabul', ekran: yonlen('/stok?pencere=mal-kabul') },
  { yol: '/stok/baslangic-stogu', ekran: BaslangicStogu },
  { yol: '/stok/depo-sevk', ekran: yonlen('/stok?tur=sevk&pencere=sevk') },
  { yol: '/stok/istekler', ekran: EskiToplamaYolu },
  { yol: '/stok/mal-kabul/:id', ekran: MalKabulAyrinti },
  { yol: '/stok/malzemeler', ekran: Malzemeler },
  // Sabit sekme yolları :id'den önce eşlenir.
  { yol: MALZEME_SEKME_YOLLARI.kimyasallar, ekran: Kimyasallar },
  { yol: MALZEME_SEKME_YOLLARI['kesici-takimlar'], ekran: KesiciTakimlar },
  { yol: MALZEME_SEKME_YOLLARI.aparatlar, ekran: Aparatlar },
  { yol: '/stok/malzemeler/:id', ekran: MalzemeAyrinti },
  { yol: '/stok/kimyasallar', ekran: eskiTurAdresi(MALZEME_SEKME_YOLLARI.kimyasallar) },
  { yol: '/stok/kesici-takimlar', ekran: eskiTurAdresi(MALZEME_SEKME_YOLLARI['kesici-takimlar']) },
  { yol: '/stok/aparatlar', ekran: eskiTurAdresi(MALZEME_SEKME_YOLLARI.aparatlar) },
  { yol: '/stok/kontrol', ekran: yonlen('/stok/malzemeler?bolum=olcu') },
  { yol: '/stok/hareketler', ekran: Hareketler },
  { yol: '/stok/refakat-kartlari', ekran: RefakatKartlari },
  { yol: '/stok/malzeme-fisleri', ekran: MalzemeFisleri },
  { yol: '/stok/malzeme-fisleri/:id', ekran: MalzemeFisi },
  { yol: '/stok/okutarak-sayim', ekran: SayimYonlendir },
  { yol: '/stok/seri-listeler', ekran: SeriListeler },
  { yol: '/stok/komut-karti', ekran: KomutKarti },
  { yol: '/stok/sayim-onaylari', ekran: SayimOnaylari },
  { yol: '/stok/sayim-duzeltme', ekran: SayimDuzeltme },
  { yol: '/stok/defter-farklari', ekran: DefterFarklari },
  { yol: '/stok/sahipsiz-statulu', ekran: SahipsizStatulu },
  { yol: '/stok/konumlar', ekran: eskiTurAdresi('/stok/depo') },
  { yol: '/stok/konumlar/:id', ekran: KonumAyrinti },
  { yol: '/stok/raflar', ekran: yonlen('/stok/depo?bolum=raflar') },
  { yol: '/stok/raflar/:id', ekran: Raflar },
  { yol: '/stok/ayarlar', ekran: yonlen('/stok/depo?bolum=ayarlar') },
];
