import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { istekIzi, kapsamaHesapla, kapsamaTablosu } from './kapsama.ts';
import type { HaritaUcu, Yontem } from './harita-uclari.ts';

const u = (modul: string, yontem: Yontem, yol: string): HaritaUcu => ({ modul, yontem, yol, yetki: { tur: 'oturum' } });
const UCLAR = [
  u('stok', 'GET', '/stok/:id'), u('stok', 'GET', '/stok/ozet'), u('stok', 'POST', '/stok/:id/say'), u('stok', 'POST', '/stok/ekle'),
  u('plan', 'GET', '/plan'), u('plan', 'POST', '/plan/yaz'), u('ik', 'GET', '/ik'), u('ik', 'POST', '/ik/ekle'),
];

describe('kapsama', () => {
  it('kayıt numarası ve sorgu izden düşer', () => {
    assert.equal(istekIzi('POST', '/api/stok/482/say?x=1'), 'POST /api/stok/1/say');
    assert.equal(istekIzi('GET', '/api/t/0b0f4a2e-1111-4222-8333-444455556666'), 'GET /api/t/1');
    assert.equal(istekIzi('GET', '/api/stok/ozet'), 'GET /api/stok/ozet');
  });

  it('sabit adlı uç parametreli kardeşi yerine sayılır; yöntemi ayrı istek sayılmaz', () => {
    const [ik, plan, stok] = kapsamaHesapla(UCLAR, ['GET /api/stok/ozet', 'POST /api/stok/1/say', 'GET /api/plan', 'POST /api/plan', 'POST /api/baska']);
    assert.deepEqual(stok, { modul: 'stok', okuma: [1, 2], yazma: [1, 2], denenmeyenYazma: ['POST /stok/ekle'] });
    assert.deepEqual([plan?.okuma, plan?.yazma, ik?.okuma, ik?.yazma], [[1, 1], [0, 1], [0, 1], [0, 1]]);
  });

  it('dokunulmayan modül ve yazma ucu adıyla yazılır (T33)', () => {
    const m = kapsamaTablosu(kapsamaHesapla(UCLAR, ['GET /api/plan', 'POST /api/stok/1/say']));
    assert.match(m, /yazma ucu 1 \/ 4, okuma ucu 1 \/ 4/);
    assert.match(m, /Hiç dokunulmayan modül \(1\): ik\./);
    assert.match(m, /hiç yazılmayan modül \(1\): plan\./);
    assert.match(m, /- stok: `POST \/stok\/ekle`/);
  });
});
