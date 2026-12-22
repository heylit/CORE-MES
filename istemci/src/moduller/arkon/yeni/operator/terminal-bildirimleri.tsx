import { createContext, useContext, useState, type ReactNode } from 'react';
import { BildirimSaglayici } from '../../../../ortak/arayuz/index.ts';
import { YUZEN_BILDIRIM_MS } from './kurallar.ts';

// 4485, 4696: Üretim Terminali sayfasının bütün iletileri (terminalin ve sayfanın köprüsünün: işlem iletisi, Geri al, ret, uyarı)
// terminalin yüzen bildirim penceresindedir. Pencereyi çizen ekran bunu bildirir; çizilmeyen görünümde (depo işi, uzak mod) ileti
// kabuğun köşesinde yüzer.
const PencereYeri = createContext<((terminalde: boolean) => void) | null>(null);

export function TerminalBildirimleri({ children }: { children: ReactNode }) {
  const [terminalde, terminaldeYaz] = useState(false);
  return <BildirimSaglayici yerinde={terminalde} yerindeSure={YUZEN_BILDIRIM_MS}><PencereYeri.Provider value={terminaldeYaz}>{children}</PencereYeri.Provider></BildirimSaglayici>;
}

const hicbiri = () => undefined;
export const useTerminalBildirimYeri = (): ((terminalde: boolean) => void) => useContext(PencereYeri) ?? hicbiri;
