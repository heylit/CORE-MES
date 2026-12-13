import type { SahteKopru } from './sahte-kopru.ts';
import { DEGISEN_TURLERI } from './degisen-sozlesmesi.ts';
import type { DegisenTuru } from './degisen-sozlesmesi.ts';

// 4419 S5: yardımcının değişen belge ve satış teklifi listesi uçları gibi (EkDegisenler.cs). Başlıklar türe göre `basliklar`dan okunur
// (yardımcının gönderdiği JSON biçiminde: logicalRef, number, date, arpCode, arpName, currencyType, netAmount, status, cancelled, modifiedAt).
// Her istek `istekler`e yazılır (bir turdaki istek sayısını saymak için).
export interface SahteDegisenler {
  basliklar: Record<DegisenTuru, Record<string, unknown>[]>;
  sayfa: number;
  istekler: { yol: string; sorgu: Record<string, string> }[];
  // 4428: zarfın firması (teklif firma tablosundadır). 4429: dönemi (satın alma listeleri yerini bu zarftan alır).
  firma: number;
  donem: number;
}

const KOKLER: Readonly<Record<string, DegisenTuru>> = {
  '/api/DemandFiche/changed': 'satin-alma-talebi',
  '/api/PurchaseOrder/changed': 'satin-alma-siparisi',
  '/api/SalesOrder/changed': 'satis-siparisi',
  '/api/SalesOffer/changed': 'satis-teklifi',
};

export function sahteDegisenlerKur(s: SahteKopru): SahteDegisenler {
  const t: SahteDegisenler = {
    basliklar: Object.fromEntries(DEGISEN_TURLERI.map((x) => [x, []])) as unknown as Record<DegisenTuru, Record<string, unknown>[]>,
    sayfa: 200,
    istekler: [],
    firma: 1,
    donem: 1,
  };
  const zarf = (data: Record<string, unknown>[]) => ({ firm: t.firma, period: t.donem, data, next: data.length >= t.sayfa ? data[data.length - 1]?.['logicalRef'] : null });
  s.ekUclar.push((i, yanit) => {
    if (i.yontem !== 'GET') return false;
    const tur = KOKLER[i.yol];
    if (tur === undefined && i.yol !== '/api/SalesOffer/list') return false;
    t.istekler.push({ yol: i.yol, sorgu: Object.fromEntries(i.sorgu) });
    const from = i.sorgu.get('from') ?? '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) { yanit(400, { success: false, logicalRef: 0, error: 'from yyyy-MM-dd olmalı.', validate: null }); return true; }
    const son = Number(i.sorgu.get('since') ?? '0');
    if (tur === undefined) {
      yanit(200, zarf(t.basliklar['satis-teklifi'].filter((b) => Number(b['logicalRef']) > son && String(b['date']) >= from)
        .sort((a, b) => Number(a['logicalRef']) - Number(b['logicalRef'])).slice(0, t.sayfa)));
      return true;
    }
    const after = i.sorgu.get('after') ?? '';
    const sonra = Date.parse(after);
    if (!after.includes('T') || Number.isNaN(sonra)) { yanit(400, { success: false, logicalRef: 0, error: 'after ISO zaman olmalı.', validate: null }); return true; }
    const an = (b: Record<string, unknown>) => Date.parse(String(b['modifiedAt']));
    yanit(200, zarf(t.basliklar[tur].filter((b) => typeof b['modifiedAt'] === 'string' && String(b['date']) >= from
      && (an(b) > sonra || (an(b) === sonra && Number(b['logicalRef']) > son)))
      .sort((a, b) => an(a) - an(b) || Number(a['logicalRef']) - Number(b['logicalRef'])).slice(0, t.sayfa)));
    return true;
  });
  return t;
}
