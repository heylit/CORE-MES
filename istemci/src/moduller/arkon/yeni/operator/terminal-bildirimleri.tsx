import { createContext, useContext, useState, type ReactNode } from 'react';
import { BildirimSaglayici } from '../../../../ortak/arayuz/index.ts';

// 4485: Üretim Terminali sayfasının bütün iletileri (terminalin ve sayfanın köprüsünün: işlem iletisi, Geri al, ret, uyarı) geniş ekranda
// üstteki Bildirimler satırındadır; sayım alanının üstünde yüzen bildirim çıkmaz. Satırı çizen ekran kipini bildirir; satır çizilmeyen
// görünümde (telefon, depo işi, uzak mod) ileti eskisi gibi köşede yüzer.
const SatirYeri = createContext<((satirda: boolean) => void) | null>(null);

export function TerminalBildirimleri({ children }: { children: ReactNode }) {
  const [satirda, satirdaYaz] = useState(false);
  return <BildirimSaglayici yerinde={satirda}><SatirYeri.Provider value={satirdaYaz}>{children}</SatirYeri.Provider></BildirimSaglayici>;
}

const hicbiri = () => undefined;
export const useBildirimSatiriYeri = (): ((satirda: boolean) => void) => useContext(SatirYeri) ?? hicbiri;
