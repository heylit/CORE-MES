import type { ModulRotasi } from '../../ortak/rota/kesif.ts';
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
import { TopluYukleme } from './TopluYukleme.tsx';

const YeniSiparis = () => <SiparisFormu />;
const SiparisDuzenle = () => <SiparisFormu duzenle />;
const SiparisYeniSurum = () => <SiparisFormu yeniSurum />;
const YeniTeklif = () => <TeklifVer />;
const TeklifDuzenle = () => <TeklifVer duzenle />;
const RfqDuzenle = () => <RfqKaydi duzenle />;

// İkinci menüdeki her maddenin rotası vardır (testle denetlenir); ayrıntı ve düzenleme yolları menüde durmaz.
export const rotalar: ModulRotasi[] = [
  { yol: '/siparisler', ekran: SiparisListesi },
  { yol: '/siparisler/yeni', ekran: YeniSiparis },
  { yol: '/siparisler/toplu-yukleme', ekran: TopluYukleme },
  { yol: '/siparisler/logodan-al', ekran: LogodanAl },
  { yol: '/siparisler/rfq', ekran: RfqListesi },
  { yol: '/siparisler/rfq/yeni', ekran: RfqKaydi },
  { yol: '/siparisler/rfq/:id', ekran: RfqKaydi },
  { yol: '/siparisler/rfq/:id/duzenle', ekran: RfqDuzenle },
  { yol: '/siparisler/teklifler', ekran: TeklifListesi },
  { yol: '/siparisler/teslim-performansi', ekran: TeslimPerformansi },
  { yol: '/siparisler/teklifler/yeni', ekran: YeniTeklif },
  { yol: '/siparisler/teklifler/:id', ekran: TeklifAyrinti },
  { yol: '/siparisler/teklifler/:id/duzenle', ekran: TeklifDuzenle },
  { yol: '/siparisler/teklifler/:id/teklif-ver', ekran: YeniTeklif },
  { yol: '/siparisler/:id', ekran: SiparisAyrinti },
  { yol: '/siparisler/:id/duzenle', ekran: SiparisDuzenle },
  { yol: '/siparisler/:id/yeni-surum', ekran: SiparisYeniSurum },
];
