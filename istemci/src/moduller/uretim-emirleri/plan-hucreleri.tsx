import type { ReactNode } from 'react';
import { BOS_ZAMAN, saatMetni, zamanMetni } from '../../ortak/veri/zaman-metni.ts';
import { planlananHucresi, secilenHucresi, type IsEmri } from './is-emri-alt-satirlari.tsx';

// 5657: iş emrinin planlananı ve seçileni ya da gerçekleşeni birlikte. Planlanan salt okunurdur; seçilen üretim emrinde değişir.
// Emir listesi, emir sayfası ve kayıtlar aynı hücreyi çizer.

// Aynı günde biten aralıkta gün bir kez yazılır; başlamamış iş çizgi, bitmemiş iş açık uçtur.
export function aralikMetni(baslangic: string | null, bitis: string | null): string {
  if (baslangic === null && bitis === null) return BOS_ZAMAN;
  const [b, s] = [zamanMetni(baslangic), zamanMetni(bitis)];
  if (bitis === null) return `${b} –`;
  return `${b} – ${b.slice(0, 5) === s.slice(0, 5) ? saatMetni(bitis) : s}`;
}

// Dış iş (fason, dış kontrol) ve iptal edilen iş canlı plana yazılmaz: "Planlanmadı" eksik iş gibi okunurdu.
const disIs = (i: IsEmri): boolean => i.fason !== null || i.kontrolDisi === true;
const plansizTur = (i: IsEmri): boolean => disIs(i) || i.durum === 'iptal';

const DIS_SAATSIZ = 'Planda saati yok';
// Dış işin planlanan gidişi öncüllerinin plandaki bitişidir; dönüşü yalnız emrin sonundaysa bilinir.
function disIsPlani(i: IsEmri): string {
  const l = [...(i.planBaslangic == null ? [] : [`gidiş ${zamanMetni(i.planBaslangic)}`]), ...(i.planBitis == null ? [] : [`dönüş ${zamanMetni(i.planBitis)}`])].join(', ');
  return l === '' ? DIS_SAATSIZ : l;
}

// Plan okunamadıysa çizgi, plana yerleşmemişse "Planlanmadı". Bölünmüş işte ilk payın başlangıcı ile son payın bitişidir.
export function planZamani(i: IsEmri): ReactNode {
  if (i.durum === 'iptal' || i.planBaslangic === undefined || i.planBitis === undefined) return BOS_ZAMAN;
  if (disIs(i)) return disIsPlani(i);
  if (i.planBaslangic === null || i.planBitis === null) return <span className="tc-ie-kaynak-bos">Planlanmadı</span>;
  return aralikMetni(i.planBaslangic, i.planBitis);
}

const planSatiri = (plan: ReactNode): ReactNode => <span className="tc-ie-kaynak-bos">Plan: {plan}</span>;

// Üstte seçilen makine ya da kişi (plandan farklıysa işaretiyle), altta planlanan. `ek`: seçileni değiştiren düğme.
export const kaynakHucresi = (i: IsEmri, ek: ReactNode = null): ReactNode => (
  <span className="tc-emir-yigin">{secilenHucresi(i, ek)}{!plansizTur(i) && planSatiri(planlananHucresi(i))}</span>
);

const zamanPlani = (i: IsEmri): ReactNode => {
  const plan = planZamani(i);
  return i.durum === 'iptal' || (disIs(i) && plan === BOS_ZAMAN) ? null : plan === DIS_SAATSIZ ? <span className="tc-ie-kaynak-bos">{plan}</span> : planSatiri(plan);
};

// Üstte gerçekleşen başlangıç ve bitiş, altta planlanan.
export const zamanHucresi = (i: IsEmri): ReactNode => (
  <span className="tc-emir-yigin"><span>{aralikMetni(i.baslama, i.bitis)}</span>{zamanPlani(i)}</span>
);
