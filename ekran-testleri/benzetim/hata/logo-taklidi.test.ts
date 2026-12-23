import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { logoTaklidiAc } from './logo-taklidi.ts';
import type { LogoSiparisi } from './logo-taklidi.ts';

const siparis = (ref: number, adet: number): LogoSiparisi => ({ ref, no: `BNZ/${String(ref)}`, cari: 'BNZ-C', malzeme: 'BNZ-M', adet, fiyat: 100 });

describe('Logo taklidi', () => {
  it('siparişleri verilen sırayla ve yinelenerek listeler, içeriği numarasıyla verir; yazma isteğini kaydeder; kapanınca kapıyı bırakır', async () => {
    const t = await logoTaklidiAc(0, '2026-12-23');
    const al = async (yol: string, secenek?: RequestInit): Promise<{ durum: number; g: Record<string, unknown> }> => {
      const c = await fetch(`http://127.0.0.1:${String(t.kapi)}${yol}`, secenek);
      return { durum: c.status, g: await c.json() as Record<string, unknown> };
    };
    t.liste = [siparis(7, 4), siparis(5, 6), siparis(7, 4)];
    const l = await al('/api/SalesOrder/list?since=0&from=2026-12-23');
    assert.deepEqual((l.g['data'] as { logicalRef: number }[]).map((x) => x.logicalRef), [7, 5, 7]);
    assert.equal(((await al('/api/SalesOrder/list?since=5&from=2026-12-23')).g['data'] as unknown[]).length, 2);
    const i = await al('/api/SalesOrder/BNZ%2F5/content');
    assert.deepEqual([(i.g['lines'] as { quantity: number }[])[0]?.quantity, i.g['netTotal']], [6, 600]);
    assert.deepEqual([(await al('/api/SalesOrder/yok/content')).durum, (await al('/api/baska')).durum], [404, 404]);
    assert.deepEqual(t.yazmalar, []);
    await al('/api/SalesOrder/AddRich', { method: 'POST', body: '{}' });
    assert.deepEqual(t.yazmalar, ['POST /api/SalesOrder/AddRich']);
    await t.kapat();
    await assert.rejects(al('/api/SalesOrder/list'));
  });
});
