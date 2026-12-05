import { GitBaglantisi } from '../../../../ortak/arayuz/index.ts';
import { useYetki } from '../../../../ortak/veri/yetki.ts';
import { OperasyonSartnameleri } from './OperasyonSartnameleri.tsx';
import { TalimatDuzenleyici } from './TalimatDuzenleyici.tsx';

// Proses SOP'sinde yerinde talimat yazma (4209 A): yürürlükteki rotanın talimat taslağı ve operasyonun şartnameleri (yalnız okunur).
// Metin burada, 3B hareket, resim ve video 3D Atölyesi > Talimat'ta (4210 A); ikisi aynı taslağı yazar.
export function SopTalimati({ malzemeNo, opNo, kapat }: { malzemeNo: number; opNo: number; kapat: () => void }) {
  const atolye = useYetki().var('sayfa.geometri');
  return (
    <TalimatDuzenleyici urunId={malzemeNo} opNo={opNo} kapat={kapat} ek={(
      <>
        {atolye && <GitBaglantisi to={`/geometri/talimat?urun=${String(malzemeNo)}&op=${String(opNo)}`}>3D Atölyesi'nde aç</GitBaglantisi>}
        <OperasyonSartnameleri urunId={malzemeNo} opNo={opNo} />
      </>
    )} />
  );
}
