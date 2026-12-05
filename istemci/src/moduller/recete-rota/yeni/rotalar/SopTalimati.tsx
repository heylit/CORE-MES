import { OperasyonSartnameleri } from './OperasyonSartnameleri.tsx';
import { TalimatDuzenleyici } from './TalimatDuzenleyici.tsx';

// Proses SOP'sinde yerinde talimat yazma (4209 A): yürürlükteki rotanın talimat taslağı ve operasyonun şartnameleri (yalnız okunur).
export function SopTalimati({ malzemeNo, opNo, kapat }: { malzemeNo: number; opNo: number; kapat: () => void }) {
  return <TalimatDuzenleyici urunId={malzemeNo} opNo={opNo} kapat={kapat} ek={<OperasyonSartnameleri urunId={malzemeNo} opNo={opNo} />} />;
}
