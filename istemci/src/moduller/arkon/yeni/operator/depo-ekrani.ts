import type { IsEkraniDuzeni } from './is-ekrani.ts';
import { DEVAM_ET, HEDEF_DOLDU_BITIR, ISI_BITIR, type DurumDugmesi, type TekTusOgesi } from './kurallar.ts';

// Depo işinin tuş düzeni ortak iş ekranınınkiyle aynıdır: bir büyük tuş, yanında en çok iki sık tuş, altında seyrek olanlar. Pencereyle alınan işte (satın alma) "İşi bitir" yoktur:
// bitirecek sayım tutulmaz, kalanı kabul edilen iş listeden düşer. Duruşun tek yolu
// Durdur'dur; önceki sürümde duraklatılmış iş "Devam et" ile sürer.
export interface DepoDuzenGirdisi {
  durum: string; basla: string; pencereli: boolean; yan: boolean; toplu: boolean; eksi: boolean; hedefDolu: boolean; fazla: boolean; sonraki: boolean;
}
export function depoEkraniDuzeni(g: DepoDuzenGirdisi): IsEkraniDuzeni {
  const BOS: IsEkraniDuzeni = { buyuk: null, sik: [], bitir: null, siradaki: null, toplu: false, duzelt: false, fazla: false };
  const d = (x: DurumDugmesi): TekTusOgesi => ({ tur: 'durum', d: x });
  const bitir: DurumDugmesi = { key: 'f', eylem: 'finish', simge: 'flag', etiket: ISI_BITIR, ton: 'done', tut: true };
  const durdur = d({ key: 'x', eylem: 'stop', simge: 'stop', etiket: 'Durdur', ton: 'stop' });
  if (g.durum === 'queued') return { ...BOS, buyuk: d({ key: 's', eylem: 'start', simge: 'play', etiket: g.basla, ton: 'run', ana: true }) };
  if (g.durum === 'done') return g.sonraki ? { ...BOS, buyuk: d({ key: 'n', eylem: 'next', simge: 'next', etiket: 'Sıradaki işi aç', ton: 'run', ana: true }) } : BOS;
  if (g.durum !== 'running') return { ...BOS, buyuk: d({ key: 'r', eylem: 'resume', simge: 'play', etiket: DEVAM_ET, ton: 'run', ana: true }), bitir: g.pencereli ? null : bitir };
  if (g.pencereli) return { ...BOS, buyuk: { tur: 'iyi' }, sik: [durdur] };
  if (g.hedefDolu) return { ...BOS, buyuk: d({ ...bitir, etiket: g.yan ? ISI_BITIR : HEDEF_DOLDU_BITIR }), sik: [durdur], toplu: g.toplu && g.fazla, duzelt: g.eksi, fazla: g.fazla };
  return { ...BOS, buyuk: { tur: 'iyi' }, sik: [...(g.yan ? [{ tur: 'hurda' } as const] : []), durdur], bitir, toplu: g.toplu, duzelt: g.eksi };
}
