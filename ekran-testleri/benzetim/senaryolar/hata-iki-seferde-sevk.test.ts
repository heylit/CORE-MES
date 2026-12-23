import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import senaryo from './hata-iki-seferde-sevk.ts';
import { sahteKos, tamam } from '../hata/sahte-sunucu.ts';
import type { Kurulum, Sahte } from '../hata/sahte-sunucu.ts';

const sunucu = (ek: { kalemKaldi?: boolean; faturasiz?: number; kdvsiz?: boolean } = {}): Sahte => {
  const cikis = (k: Kurulum): number => k.cagrilar.filter((c) => c.yol.endsWith('/cikis')).length;
  const sevk = (k: Kurulum): number => [0, 5, 9][cikis(k)] ?? 9;
  return {
    yuruyen: true, toplam: (k) => 9 - sevk(k),
    yanit: (c, _, k) => {
      if (c.yol.endsWith('/finans/belgeler/ekle')) return tamam({ belge: { toplam: String(Number(c.govde?.['tutar']) * (ek.kdvsiz === true ? 1 : 1.2)) } });
      if (c.yol.startsWith('/api/akis/siparisler/')) return tamam({ kalemler: [{ sevkEdilen: String(sevk(k)) }] });
      if (c.yol.startsWith('/api/finans/satis-siparisleri')) return tamam({ siparisler: [{ id: Number(k.cagrilar.find((x) => /siparisler\/\d+\/onayla$/.test(x.yol))?.yol.split('/')[3]), faturaKalani: { kalan: String(ek.faturasiz ?? 1200 - sevk(k) * 120) } }] });
      if (c.yol.startsWith('/api/sevkiyat/tum-isler?')) return tamam({ satirlar: [{ uretimEmriId: k.emirler[0]?.id, asama: 'hazir', anahtar: 'kalem:5' }] });
      if (c.yol === '/api/stok/depo-sevk') return tamam({ satirlar: ek.kalemKaldi === true && cikis(k) === 2 ? [{ uretimEmriId: k.emirler[0]?.id }] : [] });
      if (c.yol.endsWith('/noktalar/ekle')) return tamam({ nokta: { id: 1 } });
      if (c.yol.endsWith('/ise-cevir')) return tamam({ is: { id: 44 } });
      return undefined;
    },
  };
};

describe('Z13: iki seferde sevk', () => {
  it('sevk 5 ve 9, fatura 600 ve 1.080 olursa geçer; fatura sevkine bağlanır', async () => {
    const s = await sahteKos(senaryo, sunucu());
    assert.deepEqual(s.dusen, []);
    const f = s.cagrilar.filter((c) => c.yol.endsWith('/belgeler/ekle')).map((c) => c.govde);
    assert.deepEqual(f.map((g) => [g?.['tutar'], typeof g?.['sevkKalemiId'], g?.['sevkiyatIsiId']]), [[500, 'number', undefined], [400, 'undefined', 44]]);
  });
  it('fatura KDVsiz çıkarsa ya da siparişten düşmezse düşer', async () => {
    assert.match((await sahteKos(senaryo, sunucu({ kdvsiz: true }))).dusen.join(), /fatura 500/);
    assert.match((await sahteKos(senaryo, sunucu({ faturasiz: 1200 }))).dusen.join(), /faturasiz 1200/);
  });
  it('çıkan mal yeniden sevk beklerse düşer (4720)', async () => { assert.match((await sahteKos(senaryo, sunucu({ kalemKaldi: true }))).dusen.join(), /^Z13: sevk 9.*bekleyen 1/); });
});
