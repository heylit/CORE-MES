import { Navigate, useLocation, useParams } from 'react-router-dom';
import type { ModulRotasi } from '../../ortak/rota/kesif.ts';
import { AcilisSayimi } from './AcilisSayimi.tsx';
import { DepoKonumlar } from './DepoKonumlar.tsx';
import { UretimLotlari } from './UretimLotlari.tsx';
import { Isler } from './Isler.tsx';
import { UretimEmriIsleri } from './UretimEmriIsleri.tsx';
import { Fis } from './Fis.tsx';
import { MalzemeFisi } from './MalzemeFisi.tsx';
import { EskiToplamaYolu, Hazirlik } from './Hazirlik.tsx';
import { KonumAyrinti } from './KonumAyrinti.tsx';
import { MalKabulAyrinti } from './MalKabulAyrinti.tsx';
import { kuyrukDinleyicisiKur } from './irsaliye-kuyrugu.ts';
import { MalzemeAyrinti } from './MalzemeAyrinti.tsx';
import { OkutYonlendir } from './OkutYonlendir.tsx';
import { Malzemeler } from './Malzemeler.tsx';
import { Raflar } from './Raflar.tsx';

// 3063 dilim 2: cihazda bekleyen irsaliye, hangi sayfa açık olursa olsun bağlantı gelince gider.
kuyrukDinleyicisiKur();

const SayimYonlendir = () => <OkutYonlendir sabitKip="say" />;
// Menüden kalkan eski adres yeni yerine gider; sorgu ve çapa korunur.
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

// 4470 D7: konum ve raf içi Depo ve konumlar'ın altındadır (ikinci menüde o madde etkin); eski adres kimlik ve sorguyla gider.
const altinaYonlen = (onek: string) => function AltinaYonlen() {
  const { id = '' } = useParams();
  const { search, hash } = useLocation();
  return <Navigate replace to={{ pathname: `${onek}/${id}`, search, hash }} />;
};

// Alt yollar `/stok` sayfasına aittir; ikinci menüyü kabuk `STOK_IKINCI_MENU` verisinden çizer.
export const rotalar: ModulRotasi[] = [
  { yol: '/stok', ekran: Isler },
  { yol: '/stok/okut', ekran: OkutYonlendir },
  { yol: '/stok/acilis-sayimi', ekran: AcilisSayimi },
  { yol: '/stok/sepet', ekran: yonlen('/stok?pencere=transfer') },
  { yol: '/stok/fisler/:id', ekran: Fis },
  { yol: '/stok/hazirlik', ekran: yonlen('/stok?pencere=istekler') },
  { yol: '/stok/hazirlik/:id', ekran: Hazirlik },
  { yol: '/stok/toplama', ekran: EskiToplamaYolu },
  { yol: '/stok/depo', ekran: DepoKonumlar },
  { yol: '/stok/uretim-lotlari', ekran: UretimLotlari },
  { yol: '/stok/uretim-emri-isleri', ekran: UretimEmriIsleri },
  // 4604: eski stok yerleşim düzenleyicisi ve Raflar/Ayarlar sekmeleri kalktı; raf Fabrika Haritası'nda çizilir.
  { yol: '/stok/yerlesim', ekran: yonlen('/stok/depo?bolum=harita') },
  { yol: '/stok/toplama/:id', ekran: EskiToplamaYolu },
  { yol: '/stok/mal-kabul', ekran: yonlen('/stok?pencere=mal-kabul') },
  { yol: '/stok/baslangic-stogu', ekran: yonlen('/stok/malzemeler?pencere=baslangic') },
  { yol: '/stok/depo-sevk', ekran: yonlen('/stok?tur=sevk&pencere=sevk') },
  { yol: '/stok/istekler', ekran: EskiToplamaYolu },
  { yol: '/stok/mal-kabul/:id', ekran: MalKabulAyrinti },
  { yol: '/stok/malzemeler', ekran: Malzemeler },
  // Eski tür sekmesi yolları :id'den önce eşlenir; tür artık Malzemeler'in cipidir.
  { yol: '/stok/malzemeler/kimyasallar', ekran: yonlen('/stok/malzemeler?tur=kimyasal') },
  { yol: '/stok/malzemeler/kesici-takimlar', ekran: yonlen('/stok/malzemeler?tur=takim') },
  { yol: '/stok/malzemeler/aparatlar', ekran: yonlen('/stok/malzemeler?tur=aparat') },
  { yol: '/stok/malzemeler/:id', ekran: MalzemeAyrinti },
  { yol: '/stok/kimyasallar', ekran: yonlen('/stok/malzemeler?tur=kimyasal') },
  { yol: '/stok/kesici-takimlar', ekran: yonlen('/stok/malzemeler?tur=takim') },
  { yol: '/stok/aparatlar', ekran: yonlen('/stok/malzemeler?tur=aparat') },
  { yol: '/stok/kontrol', ekran: yonlen('/stok/malzemeler?bolum=olcu') },
  { yol: '/stok/hareketler', ekran: yonlen('/stok?bolum=yapilanlar') },
  { yol: '/stok/refakat-kartlari', ekran: yonlen('/stok?bolum=yapilanlar&liste=akis') },
  { yol: '/stok/malzeme-fisleri', ekran: yonlen('/stok?bolum=yapilanlar&liste=belgeler') },
  { yol: '/stok/malzeme-fisleri/:id', ekran: MalzemeFisi },
  { yol: '/stok/okutarak-sayim', ekran: SayimYonlendir },
  { yol: '/stok/seri-listeler', ekran: yonlen('/stok?pencere=seri-listeler') },
  { yol: '/stok/komut-karti', ekran: yonlen('/stok?pencere=komut-karti') },
  { yol: '/stok/sayim-onaylari', ekran: yonlen('/stok?pencere=sayim&sekme=onay') },
  { yol: '/stok/sayim-duzeltme', ekran: yonlen('/stok?pencere=sayim') },
  { yol: '/stok/defter-farklari', ekran: yonlen('/stok/malzemeler?gorunum=defter') },
  { yol: '/stok/sahipsiz-statulu', ekran: yonlen('/stok/malzemeler?gorunum=sahipsiz') },
  { yol: '/stok/konumlar', ekran: eskiTurAdresi('/stok/depo') },
  { yol: '/stok/depo/konumlar/:id', ekran: KonumAyrinti },
  { yol: '/stok/konumlar/:id', ekran: altinaYonlen('/stok/depo/konumlar') },
  { yol: '/stok/raflar', ekran: yonlen('/stok/depo?bolum=harita') },
  { yol: '/stok/depo/raflar/:id', ekran: Raflar },
  { yol: '/stok/raflar/:id', ekran: altinaYonlen('/stok/depo/raflar') },
  { yol: '/stok/ayarlar', ekran: yonlen('/ayarlar?sekme=moduller&modul=stok') },
];
