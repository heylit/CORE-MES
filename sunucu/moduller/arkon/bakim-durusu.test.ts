import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur, type TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';

const PAROLA = 'dogru-parola-1';

// 5356: Bakım ekranı planlı duruşun nedenini Arkon'a giden neden listesinden anahtarla seçer. Veriler uydurmadır.
describe('bakım için planlı duruşun nedeni (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined, app: FastifyInstance, cerez = '';
  before(async () => {
    ortam = await testVeritabaniKur('arkon_bakim_durusu');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    const giris = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: PAROLA } });
    cerez = String(giris.headers['set-cookie']).split(';')[0] ?? '';
  });
  after(async () => { await app.close(); await ortam?.kaldir(); });

  const nedenler = async () => {
    const c = await app.inject({ method: 'GET', url: '/api/arkon/belgeler/kv/reasons', headers: { cookie: cerez } });
    return (c.json() as { belge: { govde: { v: { code: string; l: string; cat: string; k?: string }[] } } }).belge.govde.v;
  };
  const yaz = (id: string, reason: string) => app.inject({
    method: 'POST', url: `/api/arkon/belgeler/downs/${id}/yaz`, headers: { cookie: cerez },
    payload: { taban: 0, kaynak: 'g1', govde: { id, title: 'Bakım · ORN yağ', reason, scope: 'all', target: '', from: Date.UTC(2099, 9, 7, 5), to: Date.UTC(2099, 9, 7, 6), rep: 'none' } },
  });

  test('listedeki "bakim" anahtarlı nedenle duruş yazılır; plansız neden reddedilir, nedensiz duruş yazılır', async () => {
    const l = await nedenler(), bakim = l.find((n) => n.k === 'bakim'), plansiz = l.find((n) => n.l === 'Operatör Eksikliği');
    assert.deepEqual([bakim?.l, bakim?.cat, plansiz?.cat, plansiz?.k], ['Bakım', 'p', 'u', undefined]);
    assert.equal((await yaz('dn-orn-1', plansiz!.code)).statusCode, 400);
    assert.equal((await yaz('dn-orn-2', bakim!.code)).statusCode, 200);
    assert.equal((await yaz('dn-orn-3', '')).statusCode, 200);
    assert.deepEqual(await ortam!.sahip.sorgu('SELECT p.kaynak_kimligi AS kimlik, n.ad FROM vardiya_planli_durus p LEFT JOIN durus_nedeni n ON n.id = p.durus_nedeni_id ORDER BY 1'),
      [{ kimlik: 'dn-orn-2', ad: 'Bakım' }, { kimlik: 'dn-orn-3', ad: null }]);
  });
});
