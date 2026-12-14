import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { IS_TURLERI, islerCevabi } from '#paylasilan/sozlesme/stok.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';

// 4470 D1: depo işleri ucu stok okuma kümesiyle açılır; iskelette liste boş ve her türün sayısı 0'dır. Veriler uydurmadır.
const PAROLA = 'dogru-parola-1';

describe('stok depo işleri ucu (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const iste = async (kim: string | null): Promise<{ durum: number; govde: unknown }> => {
    const c = await app.inject({ method: 'GET', url: '/api/stok/isler', headers: kim === null ? {} : { cookie: cerezler.get(kim) ?? '' } });
    return { durum: c.statusCode, govde: c.json() as unknown };
  };

  before(async () => {
    ortam = await testVeritabaniKur('stok_depo_isleri');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const yonetici = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    const yon = (await ortam.vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'"))!.id;
    for (const rol of ['depo', 'operator']) {
      const r = (await ortam.vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rol]))!.id;
      await ortam.vt.tx(async (db) => {
        const k = await yoneticiOlustur(db, { ad: `Deneme ${rol}`, kullaniciAdi: rol, parola: PAROLA });
        await rolAta(db, yonetici, k, r);
        await rolAl(db, yonetici, k, yon);
      });
      const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: rol, parola: PAROLA } });
      assert.equal(g.statusCode, 200);
      cerezler.set(rol, String(g.headers['set-cookie']).split(';')[0] ?? '');
    }
  });
  after(async () => { await ortam?.kaldir(); });

  test('yetki: girişsiz 401, stok okuması olmayan 403, depo 200', async () => {
    assert.equal((await iste(null)).durum, 401);
    assert.equal((await iste('operator')).durum, 403);
    assert.equal((await iste('depo')).durum, 200);
  });

  test('iskelet: liste boş, her tür sayısı 0, okunamayan yok', async () => {
    const c = await iste('depo');
    const g = islerCevabi.parse(c.govde);
    assert.deepEqual(g.satirlar, []);
    assert.deepEqual(Object.keys(g.sayilar).sort(), [...IS_TURLERI].sort());
    assert.ok(Object.values(g.sayilar).every((n) => n === 0));
    assert.deepEqual(g.okunamayanlar, []);
  });
});
