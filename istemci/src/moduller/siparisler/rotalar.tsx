import { Navigate } from 'react-router-dom';
import type { ModulRotasi } from '../../ortak/rota/kesif.ts';
import { LogoBelgesi } from './LogoBelgesi.tsx';
import { LogodanAl } from './LogodanAl.tsx';
import { RfqKaydi } from './RfqKaydi.tsx';
import { RfqListesi } from './RfqListesi.tsx';
import { SiparisAyrinti } from './SiparisAyrinti.tsx';
import { SiparisFormu } from './SiparisFormu.tsx';
import { SiparisListesi } from './SiparisListesi.tsx';
import { TeklifAyrinti } from './TeklifAyrinti.tsx';
import { TeklifListesi } from './TeklifListesi.tsx';
import { TeklifVer } from './TeklifVer.tsx';
import { TeslimPerformansi } from './TeslimPerformansi.tsx';

// 4423: eski "yeni" adresleri (yer imi, komut) listenin sayfasında formu açar; toplu yükleme kalktı, listeye döner.
const YeniSiparisAdresi = () => <Navigate to="/siparisler?yeni=1" replace />;
const YeniTeklifAdresi = () => <Navigate to="/siparisler/teklifler?yeni=1" replace />;
const YeniRfqAdresi = () => <Navigate to="/siparisler/rfq?yeni=1" replace />;
const TopluYuklemeAdresi = () => <Navigate to="/siparisler" replace />;
const SiparisDuzenle = () => <SiparisFormu duzenle />;
const SiparisYeniSurum = () => <SiparisFormu yeniSurum />;
const YeniTeklif = () => <TeklifVer />;
const TeklifDuzenle = () => <TeklifVer duzenle />;
const LogoTeklifBelgesi = () => <LogoBelgesi tur="satis-teklifi" />;
const RfqDuzenle = () => <RfqKaydi duzenle />;

// İkinci menüdeki her maddenin rotası vardır (testle denetlenir); ayrıntı ve düzenleme yolları menüde durmaz.
export const rotalar: ModulRotasi[] = [
  { yol: '/siparisler', ekran: SiparisListesi },
  { yol: '/siparisler/yeni', ekran: YeniSiparisAdresi },
  { yol: '/siparisler/toplu-yukleme', ekran: TopluYuklemeAdresi },
  { yol: '/siparisler/logodan-al', ekran: LogodanAl },
  { yol: '/siparisler/rfq', ekran: RfqListesi },
  { yol: '/siparisler/rfq/yeni', ekran: YeniRfqAdresi },
  { yol: '/siparisler/rfq/:id', ekran: RfqKaydi },
  { yol: '/siparisler/rfq/:id/duzenle', ekran: RfqDuzenle },
  { yol: '/siparisler/teklifler', ekran: TeklifListesi },
  { yol: '/siparisler/teslim-performansi', ekran: TeslimPerformansi },
  { yol: '/siparisler/teklifler/yeni', ekran: YeniTeklifAdresi },
  { yol: '/siparisler/teklifler/logo/:logoKayitNo', ekran: LogoTeklifBelgesi },
  { yol: '/siparisler/teklifler/:id', ekran: TeklifAyrinti },
  { yol: '/siparisler/teklifler/:id/duzenle', ekran: TeklifDuzenle },
  { yol: '/siparisler/teklifler/:id/teklif-ver', ekran: YeniTeklif },
  { yol: '/siparisler/logo/:logoKayitNo', ekran: LogoBelgesi },
  { yol: '/siparisler/:id', ekran: SiparisAyrinti },
  { yol: '/siparisler/:id/duzenle', ekran: SiparisDuzenle },
  { yol: '/siparisler/:id/yeni-surum', ekran: SiparisYeniSurum },
];
