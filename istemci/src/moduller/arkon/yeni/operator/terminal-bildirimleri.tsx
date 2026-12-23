import { createContext, useContext, useState, type ReactNode } from 'react';
import { BildirimSaglayici } from '../../../../ortak/arayuz/index.ts';
import { useEkranGorunur } from '../../../../ortak/rota/kalici.tsx';
import { YUZEN_BILDIRIM_MS } from './kurallar.ts';

// 4485, 4696: Üretim Terminali sayfasının bütün iletileri (terminalin ve sayfanın köprüsünün: işlem iletisi, Geri al, ret, uyarı)
// terminalin yüzen bildirim penceresindedir. Pencereyi çizen ekran bunu bildirir; çizilmeyen görünümde (depo işi, uzak mod) ileti
// kabuğun köşesinde yüzer. 4749: terminal ekrandayken üst çubuktan açılan pencerelerin (Okut, Malzeme teslim) iletisi de buradadır;
// köşede kalsa durum düğmelerini örterdi.
const PencereYeri = createContext<((terminalde: boolean) => void) | null>(null);

export function TerminalBildirimleri({ children }: { children: ReactNode }) {
  const [terminalde, terminaldeYaz] = useState(false);
  const gorunur = useEkranGorunur();
  return <BildirimSaglayici yerinde={terminalde} distakiler={gorunur} yerindeSure={YUZEN_BILDIRIM_MS}><PencereYeri.Provider value={terminaldeYaz}>{children}</PencereYeri.Provider></BildirimSaglayici>;
}

const hicbiri = () => undefined;
export const useTerminalBildirimYeri = (): ((terminalde: boolean) => void) => useContext(PencereYeri) ?? hicbiri;
