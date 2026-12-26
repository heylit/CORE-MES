import type { ReactNode } from 'react';
import { Dugme } from '../../../ortak/arayuz/index.ts';
import './rapor-ustu.css';

// Raporun ilk satırı: neyi ölçtüğü ve yeniden okuma. Adını açıldığı yer (Ayarlar ve raporlar) yazar.
export function RaporUstu({ children, yenile, okunuyor }: { children: ReactNode; yenile: () => void; okunuyor: boolean }) {
  return <div className="tc-plan-rapor-ust"><p>{children}</p><Dugme simge="rotate" yukleniyor={okunuyor} onClick={yenile}>Yenile</Dugme></div>;
}
