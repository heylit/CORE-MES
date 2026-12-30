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

// Fason adım ve iptal edilen iş canlı plana yazılmaz: "Planlanmadı" eksik iş gibi okunurdu.
const plansizTur = (i: IsEmri): boolean => i.fason !== null || i.durum === 'iptal';

// Plan okunamadıysa çizgi, plana yerleşmemişse "Planlanmadı". Bölünmüş işte ilk payın başlangıcı ile son payın bitişidir.
export function planZamani(i: IsEmri): ReactNode {
  if (plansizTur(i) || i.planBaslangic === undefined || i.planBitis === undefined) return BOS_ZAMAN;
  if (i.planBaslangic === null || i.planBitis === null) return <span className="tc-ie-kaynak-bos">Planlanmadı</span>;
  return aralikMetni(i.planBaslangic, i.planBitis);
}

const planSatiri = (i: IsEmri, plan: ReactNode): ReactNode => !plansizTur(i) && <span className="tc-ie-kaynak-bos">Plan: {plan}</span>;

// Üstte seçilen makine ya da kişi (plandan farklıysa işaretiyle), altta planlanan. `ek`: seçileni değiştiren düğme.
export const kaynakHucresi = (i: IsEmri, ek: ReactNode = null): ReactNode => (
  <span className="tc-emir-yigin">{secilenHucresi(i, ek)}{planSatiri(i, planlananHucresi(i))}</span>
);

// Üstte gerçekleşen başlangıç ve bitiş, altta planlanan.
export const zamanHucresi = (i: IsEmri): ReactNode => (
  <span className="tc-emir-yigin"><span>{aralikMetni(i.baslama, i.bitis)}</span>{planSatiri(i, planZamani(i))}</span>
);
