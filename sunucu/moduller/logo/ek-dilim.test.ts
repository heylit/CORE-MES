import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { kopruIstemcisiKur } from './kopru.ts';
import { sahteKopruAc } from './sahte-kopru.ts';
import type { SahteKopru } from './sahte-kopru.ts';

// 4172 iskeleti: dilim dosyaları köprüye ekOku/ekYaz ile, sahte köprüye ekUclar ile bağlanır. Sahte köprü DELETE'i hiçbir dilime vermez
// (yardımcı gibi 404). Ağ yalnız 127.0.0.1'deki sahte köprüdür.

describe('4172: dilim kayıt noktası', () => {
  let sahte: SahteKopru;
  before(async () => { sahte = await sahteKopruAc(); });
  after(async () => { await sahte.kapat(); });

  const kopru = () => kopruIstemcisiKur({ adres: sahte.adres, anahtar: sahte.anahtar }, { yardimciSurumDurumu: () => 'ayni' });

  test('ekOku dilimin sahte ucunu okur, sorgu dizgesi işleyiciye gelir', async () => {
    sahte.ekUclar = [(i, yanit) => {
      if (i.yontem !== 'GET' || i.yol !== '/api/SalesOrder/list') return false;
      yanit(200, { data: [{ number: 'ORN-S1', since: i.sorgu.get('since') }], next: null });
      return true;
    }];
    const r = await kopru().ekOku('/api/SalesOrder/list?since=5', (g) => (g !== null && typeof g === 'object' && 'data' in g ? (g as { data: unknown[] }).data : null));
    assert.deepEqual(r, { tur: 'basarili', veri: [{ number: 'ORN-S1', since: '5' }] });
  });

  test('ekOku: dilimin ucu yoksa 404 bos değerle boş veri olur', async () => {
    sahte.ekUclar = [];
    assert.deepEqual(await kopru().ekOku('/api/SalesOrder/ORN-YOK/content', () => 1, null), { tur: 'basarili', veri: null });
  });

  test('ekYaz PUT gönderir, sonucu yorumlar ve ham gövdeyi verir', async () => {
    sahte.ekUclar = [(i, yanit) => {
      if (i.yontem !== 'PUT' || i.yol !== '/api/SalesOrder/7') return false;
      yanit(200, { success: true, logicalRef: 7, error: null, validate: null, order: { lines: [{ logicalRef: 8 }] } });
      return true;
    }];
    const r = await kopru().ekYaz('PUT', '/api/SalesOrder/7', { lines: [] });
    assert.equal(r.sonuc.tur, 'basarili');
    assert.deepEqual((r.govde as { order: unknown }).order, { lines: [{ logicalRef: 8 }] });
  });

  test('dilim ucu yerleşik yolu gölgelemez: yardımcıdaki gibi önce yerleşik yol cevaplar', async () => {
    let gelen = 0;
    sahte.kartlar.set('ORN-X', 41);
    sahte.ekUclar = [(i, yanit) => {
      if (i.yontem !== 'GET' || !i.yol.startsWith('/api/Material/exists/')) return false;
      gelen += 1;
      yanit(200, { golge: true });
      return true;
    }];
    const c = await fetch(`${sahte.adres}/api/Material/exists/ORN-X`, { headers: { 'X-Api-Key': sahte.anahtar } });
    assert.equal(((await c.json()) as { logicalRef: number }).logicalRef, 41);
    assert.equal(gelen, 0, 'yerleşik yol varken dilim çağrılmaz');
    sahte.kartlar.delete('ORN-X');
  });

  test('DELETE hiçbir dilim ucuna ulaşmaz: talep, teklif ve sipariş silme yolları 404', async () => {
    let gelen = 0;
    sahte.ekUclar = [(_i, yanit) => { gelen += 1; yanit(200, { success: true, logicalRef: 1, error: null, validate: null }); return true; }];
    for (const yol of ['/api/DemandFiche/ORN-T1', '/api/SalesOffer/12', '/api/SalesOrder/12', '/api/PurchaseOrder/ORN-P1']) {
      const c = await fetch(`${sahte.adres}${yol}`, { method: 'DELETE', headers: { 'X-Api-Key': sahte.anahtar } });
      assert.equal(c.status, 404, yol);
      await c.body?.cancel();
    }
    assert.equal(gelen, 0, 'DELETE dilime gelmez');
  });
});
