import { ilkMetin, kayitMi } from '../kurallar.ts';

// 4172-7: yardımcının tek kart birim ve stok cevabı. Geçersiz satır atlanır; miktar metin kalır (kayan noktaya düşmez).
const MIKTAR = /^-?\d{1,15}(\.\d{1,10})?$/;
const miktarMetni = (d: unknown): string | null => {
  const m = typeof d === 'number' && Number.isFinite(d) ? String(d) : typeof d === 'string' ? d.trim() : '';
  return MIKTAR.test(m) ? m : null;
};

export interface BirimSatiri { kod: string; ad: string | null; ana: boolean; carpan1: string; carpan2: string; sira: number }
export interface AmbarStogu { ambarNo: number; miktar: string }

export function birimleriAyikla(g: unknown): BirimSatiri[] | null {
  if (!Array.isArray(g)) return null;
  return g.filter(kayitMi).flatMap((o): BirimSatiri[] => {
    const kod = ilkMetin(o, ['code'], 40);
    const c1 = miktarMetni(o.convFact1);
    const c2 = miktarMetni(o.convFact2);
    const sira = typeof o.lineNr === 'number' && Number.isSafeInteger(o.lineNr) ? o.lineNr : 0;
    return kod === null || c1 === null || c2 === null ? [] : [{ kod, ad: ilkMetin(o, ['name'], 100), ana: o.mainUnit === true, carpan1: c1, carpan2: c2, sira }];
  }).sort((a, b) => a.sira - b.sira);
}

// LOGO-MA1: yalnız 0 ve üstü ambar (INVENNO -1 bütün ambarların toplamıdır; yardımcı vermez, gelirse de atlanır).
export function ambarStoklariniAyikla(g: unknown): AmbarStogu[] | null {
  if (!Array.isArray(g)) return null;
  return g.filter(kayitMi).flatMap((o): AmbarStogu[] => {
    const no = o.warehouseNr;
    const miktar = miktarMetni(o.onHand);
    return typeof no === 'number' && Number.isSafeInteger(no) && no >= 0 && miktar !== null ? [{ ambarNo: no, miktar }] : [];
  });
}
