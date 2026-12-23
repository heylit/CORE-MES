import { Navigate, useLocation } from 'react-router-dom';
import { SayfaBasligi } from '../../ortak/arayuz/index.ts';
import type { ModulRotasi } from '../../ortak/rota/kesif.ts';
import { PdksDosyaAktar } from '../nizamiye/disari.ts';
import { IkDisSayfa } from './yeni/IkCerceve.tsx';
import { SAYFA_DISI } from './yeni/menu.ts';
import { IkYeniIk, IkYeniIslemlerim } from './yeni/IkYeni.tsx';

// Deneme adresinde (`<kök>/yeni/...`) kalan yer imi aynı görünüme gider; sorgu ve işaret korunur.
export const denemeAdresininYenisi = (adres: string): string => adres.replace(/^\/(ik|ik-islemlerim)\/yeni(?=\/|$)/, '/$1');
function DenemeAdresi() {
  const { pathname, search, hash } = useLocation();
  return <Navigate replace to={{ pathname: denemeAdresininYenisi(pathname), search, hash }} />;
}

// Pano ve Yapılacaklar Bugün'de birleşti (4879 a); yer imi ve eski bildirim bağlantısı oraya gider.
function BugunAdresi() { return <Navigate replace to="/ik" />; }

// Başka modülün ekranı İK'nın gezinmesiyle açılır: kişi alanlar arasında kalır, içerik ve yetki sahibinindir.
// Vardiya düzeninin İK adresi Vardiya'nın rotalarındadır (kat sırası: vardiya İK'yı ithal eder).
function PdksSayfasi() {
  return (
    <IkDisSayfa madde="pdks">
      <SayfaBasligi baslik="PDKS aktar" simge="upload" alt="Giriş ve çıkış dosyasını elle yükler." />
      <PdksDosyaAktar />
    </IkDisSayfa>
  );
}

// Bir sayfanın bütün maddeleri aynı ekrana gider; görünümü adres belirler (paylasilan/sayfalar/ik.ts). İK İşlemlerim ayrı
// ekrandır. Sabit yollar '/ik/:gorunum'dan önce eşleşir.
export const rotalar: ModulRotasi[] = [
  { yol: '/ik', ekran: IkYeniIk },
  { yol: SAYFA_DISI.pdks, ekran: PdksSayfasi },
  { yol: '/ik/pano', ekran: BugunAdresi },
  { yol: '/ik/yapilacaklar', ekran: BugunAdresi },
  { yol: '/ik/yeni', ekran: DenemeAdresi },
  { yol: '/ik/yeni/:gorunum', ekran: DenemeAdresi },
  { yol: '/ik/yeni/:gorunum/:kimlik', ekran: DenemeAdresi },
  { yol: '/ik/:gorunum', ekran: IkYeniIk },
  { yol: '/ik/:gorunum/:kimlik', ekran: IkYeniIk },
  { yol: '/ik-islemlerim', ekran: IkYeniIslemlerim },
  { yol: '/ik-islemlerim/yeni', ekran: DenemeAdresi },
  { yol: '/ik-islemlerim/yeni/:gorunum', ekran: DenemeAdresi },
  { yol: '/ik-islemlerim/yeni/:gorunum/:kimlik', ekran: DenemeAdresi },
  { yol: '/ik-islemlerim/:gorunum', ekran: IkYeniIslemlerim },
  { yol: '/ik-islemlerim/:gorunum/:kimlik', ekran: IkYeniIslemlerim },
];
