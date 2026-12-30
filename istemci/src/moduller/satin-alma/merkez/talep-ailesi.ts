import { statuKapanisi, TALEP_KAPANIS_ADLARI, type SiparisKapanisi } from '#paylasilan/siparis-kapanisi.ts';
import { approvalState, awardTotals, evaluate, itemLineCost } from './calc.ts';
import { kararTeklifleri } from './teklif-kilidi.ts';
import { digerParcalar } from './aile.ts';
import type { PurchaseRequest } from './tipler.ts';
import { isNum } from './util.ts';

// Kalemleri ayrı ayrı onaya giden talebin parçaları (kök ve ondan ayrılanlar, zincir dahil) ekranda tek tabloda okunur.
export type ParcaDurumu = 'teklif' | 'degerlendirme' | 'onayda' | 'onayli' | 'reddedildi' | 'siparis' | 'teslim' | SiparisKapanisi | 'iptal';
export const PARCA_DURUMU_ADI: Readonly<Record<ParcaDurumu, string>> = {
  teklif: 'Teklif bekliyor', degerlendirme: 'Değerlendirmede', onayda: 'Onayda', onayli: 'Onaylı', reddedildi: 'Reddedildi', siparis: 'Sipariş verildi', teslim: 'Teslim alındı', ...TALEP_KAPANIS_ADLARI, iptal: 'İptal',
};
export function parcaDurumu(r: PurchaseRequest): ParcaDurumu {
  if (r.status === 'cancelled') return 'iptal';
  if (r.status === 'received') return statuKapanisi(r.statu) ?? 'teslim';
  if (r.status === 'ordered') return 'siparis';
  if (r.status === 'approval') return approvalState(r).state === 'approved' ? 'onayli' : 'onayda';
  if (r.status === 'eval') return approvalState(r).state === 'rejected' ? 'reddedildi' : 'degerlendirme';
  return 'teklif';
}
/** Talebin kararlı tutarı; kararı yoksa kalemlerin en düşük teklifi. Onay basamağı ailenin toplamına bakar (sunucudaki kararTlToplami). */
function parcaTutari(r: PurchaseRequest): number {
  const t = r.award ? awardTotals(r) : null;
  if (t) return t.totalTRY;
  const ev = evaluate(r);
  return r.items.reduce((a, it) => { const l = ev.elig.map((x) => itemLineCost(x, it)).filter(isNum); return a + (l.length ? Math.min(...l) : 0); }, 0);
}
export const digerParcaTutari = (r: PurchaseRequest): number => digerParcalar(r).reduce((a, p) => a + (p.status === 'cancelled' ? 0 : parcaTutari(p)), 0);
/** Kararın kalem başına seçtiği teklif; karar yoksa boş. */
export function kararAtamasi(r: PurchaseRequest): Record<string, string> {
  const a = r.award;
  if (!a) return {};
  const idler = new Set(kararTeklifleri(r));
  return Object.fromEntries(r.items.flatMap((it) => {
    const qid = a.mode === 'split' ? a.splits?.[it.id] : a.quoteId, q = r.quotes.find((x) => x.id === qid);
    return q && idler.has(q.id) && isNum(q.prices[it.id]) ? [[it.id, q.id]] : [];
  }));
}
