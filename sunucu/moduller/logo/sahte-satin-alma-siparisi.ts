import type { SahteKopru } from './sahte-kopru.ts';

// 4172-5: yardımcının satın alma siparişi okuma ve durum uçları gibi (EkSatinAlmaSiparisi.cs). Başlıklar `basliklar`dan, geçmiş satırları
// `gecmis`ten okunur; durum yazması `durumlar`a gider (yalnız 1 ve 4; iptal edilmiş siparişe yazılmaz).
export interface SahteSatinAlma {
  basliklar: Record<string, unknown>[];
  gecmis: Record<string, unknown>[];
  durumlar: Map<string, number>;
}

export function sahteSatinAlmaSiparisiKur(s: SahteKopru): SahteSatinAlma {
  const t: SahteSatinAlma = { basliklar: [], gecmis: [], durumlar: new Map() };
  const ret = (yanit: (d: number, g: unknown) => void, d: number, ileti: string) => yanit(d, { success: false, logicalRef: 0, error: ileti, validate: null });
  s.ekUclar.push((i, yanit) => {
    const cari = /^\/api\/PurchaseOrder\/byArp\/([^/]+)$/.exec(i.yol);
    if (i.yontem === 'GET' && (i.yol === '/api/PurchaseOrder/list' || cari)) {
      if (!i.sorgu.get('from')) { ret(yanit, 400, 'from zorunlu'); return true; }
      const son = Number(i.sorgu.get('since') ?? '0');
      const data = t.basliklar.filter((b) => Number(b['logicalRef']) > son && (!cari || b['arpCode'] === cari[1]));
      yanit(200, { data, next: null });
      return true;
    }
    if (i.yontem === 'GET' && i.yol === '/api/PurchaseOrder/history') {
      if (!i.sorgu.get('item') || !i.sorgu.get('from')) { ret(yanit, 400, 'item ve from zorunlu'); return true; }
      yanit(200, t.gecmis.filter((x) => x['itemCode'] === undefined || x['itemCode'] === i.sorgu.get('item')));
      return true;
    }
    const durum = /^\/api\/PurchaseOrder\/([^/]+)\/status$/.exec(i.yol);
    if (i.yontem === 'POST' && durum) {
      const no = durum[1] ?? '';
      const b = t.basliklar.find((x) => x['number'] === no);
      const deger = (i.govde as Record<string, unknown> | null)?.['status'];
      if (deger !== 1 && deger !== 4) { ret(yanit, 400, 'status 1 ya da 4 olmalı'); return true; }
      if (!b) { ret(yanit, 200, 'Order not found'); return true; }
      if (b['cancelled'] === true) { ret(yanit, 200, 'Sipariş Logo\'da iptal edilmiş; durumu değiştirilmez.'); return true; }
      t.durumlar.set(no, deger);
      yanit(200, { success: true, logicalRef: b['logicalRef'], error: null, validate: null });
      return true;
    }
    return false;
  });
  return t;
}
