import type { ComponentType } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Sekmeler } from '../../../ortak/arayuz/index.ts';
import { PlanAnalizi } from '../analiz/PlanAnalizi.tsx';
import { PlanSagligi } from '../plan-sagligi/PlanSagligi.tsx';
import { ONERILEN_IKINCI_MENU } from '../planlama-menusu.ts';
import { VeriSagligi } from '../veri-sagligi/VeriSagligi.tsx';

// Raporlar (4246): Veri sağlığı (782), Plan sağlığı (1478) ve Planlama analizi (2151) tek menü maddesinin sekmeleridir. Raporlar olduğu
// gibi açılır; Planlama iskeletinin dışında kendi rotalarıdır (plan çalışmasını yüklemezler). Sekme adresin sorgusundadır; eski rapor
// adresleri (`/plan/veri-sagligi`) sekmesine yönlenir, böylece başka modüllerden gelen bağlantılar değişmez.
export const RAPORLAR_YOLU = '/plan/raporlar';

type Madde = (typeof ONERILEN_IKINCI_MENU.gruplar)[number]['maddeler'][number];
const madde = ONERILEN_IKINCI_MENU.gruplar.flatMap((g): readonly Madde[] => g.maddeler).find((m): m is Extract<Madde, { anahtar: 'raporlar' }> => m.anahtar === 'raporlar');
if (madde === undefined) throw new Error('Planlama ikinci menüsünde Raporlar maddesi yok (paylasilan/sayfalar/plan.ts).');
export const RAPOR_SEKMELERI = madde.bolumler;
export type RaporSekmesi = (typeof RAPOR_SEKMELERI)[number]['anahtar'];

const EKRAN: Record<RaporSekmesi, ComponentType> = { 'veri-sagligi': VeriSagligi, 'plan-sagligi': PlanSagligi, analiz: PlanAnalizi };
const sekmeMi = (x: string | null): x is RaporSekmesi => RAPOR_SEKMELERI.some((s) => s.anahtar === x);

export const raporAdresi = (s: RaporSekmesi): string =>
  s === RAPOR_SEKMELERI[0].anahtar ? RAPORLAR_YOLU : `${RAPORLAR_YOLU}?${new URLSearchParams({ bolum: s }).toString()}`;

export function Raporlar() {
  const [sorgu, sorguYaz] = useSearchParams();
  const b = sorgu.get('bolum');
  const sekme = sekmeMi(b) ? b : RAPOR_SEKMELERI[0].anahtar;
  const Ekran = EKRAN[sekme];
  return (
    <div data-bolum={sekme}>
      <Sekmeler<RaporSekmesi> etiket="Rapor bölümleri" secili={sekme}
        sec={(s) => { sorguYaz((q) => { const y = new URLSearchParams(q); if (s === RAPOR_SEKMELERI[0].anahtar) y.delete('bolum'); else y.set('bolum', s); return y; }); }}
        sekmeler={RAPOR_SEKMELERI.map(({ anahtar, baslik, simge }) => ({ anahtar, baslik, simge }))} />
      <Ekran />
    </div>
  );
}
