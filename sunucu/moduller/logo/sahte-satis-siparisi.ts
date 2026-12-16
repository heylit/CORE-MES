import type { SahteKopru } from './sahte-kopru.ts';

// 4172-1: sahte köprüde satış siparişi okuma uçları (YALNIZ test). Veri yardımcının cevap biçimindedir (EkSatisSiparisi.cs):
// başlıklar `logicalRef, number, date, arpCode, ...`, içerikte `lines[].dispatches[]`. Liste from, arp ve since'e göre süzülür.
export interface SahteSatisVerisi {
  siparisler: Record<string, unknown>[];
  // malzeme kodu -> açık satırlar
  acikSatirlar: Map<string, Record<string, unknown>[]>;
  // 4428: liste zarfının firma ve dönemi (yardımcı ayarı); dönem değişince test listeyi yeni dönemin siparişleriyle değiştirir.
  firma: number;
  donem: number;
  // 4515: liste her sayfada "devamı var" der (sayfa sınırına takılan, eksik okunan liste).
  hepDevam?: boolean;
}

export function sahteSatisSiparisiKur(s: SahteKopru): SahteSatisVerisi {
  const veri: SahteSatisVerisi = { siparisler: [], acikSatirlar: new Map(), firma: 1, donem: 1 };
  s.ekUclar.push((i, yanit) => {
    if (i.yontem !== 'GET') return false;
    if (i.yol === '/api/SalesOrder/list') {
      const from = i.sorgu.get('from');
      if (from === null || !/^\d{4}-\d{2}-\d{2}$/.test(from)) { yanit(400, { success: false, logicalRef: 0, error: 'from yyyy-MM-dd olmalı.', validate: null }); return true; }
      const since = Number(i.sorgu.get('since') ?? '0');
      const arp = i.sorgu.get('arp');
      const data = veri.siparisler
        .filter((o) => (o['logicalRef'] as number) > since && String(o['date']) >= from && (arp === null || o['arpCode'] === arp))
        .sort((a, b) => (a['logicalRef'] as number) - (b['logicalRef'] as number))
        .map(({ lines: _l, ...b }) => b);
      const next = veri.hepDevam === true ? ((data.at(-1)?.['logicalRef'] as number | undefined) ?? since) : null;
      yanit(200, { data, next, firm: veri.firma, period: veri.donem });
      return true;
    }
    const icerik = /^\/api\/SalesOrder\/([^/]+)\/content$/.exec(i.yol);
    if (icerik) {
      const o = veri.siparisler.filter((x) => x['number'] === icerik[1]);
      if (o.length === 0) yanit(404, { success: false, logicalRef: 0, error: 'Order not found', validate: null });
      else if (o.length > 1) yanit(409, { success: false, logicalRef: 0, error: 'birden çok satış siparişi', validate: null });
      else yanit(200, o[0]);
      return true;
    }
    const malzeme = /^\/api\/SalesOrder\/byItem\/([^/]+)$/.exec(i.yol);
    if (malzeme) { yanit(200, veri.acikSatirlar.get(malzeme[1] ?? '') ?? []); return true; }
    return false;
  });
  return veri;
}
