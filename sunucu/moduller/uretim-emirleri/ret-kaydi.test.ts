import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { KAYDEDILEN_RET_KODLARI } from '#cekirdek/uc.ts';
import type { RetGirdisi } from '#cekirdek/uc.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { retKancasi } from './disari.ts';
import { retKaydiSatiri, retKaynagi } from './ret-kaydi-kurallar.ts';

const girdi = (ek: Partial<RetGirdisi>): RetGirdisi => ({
  kisiId: 5, modul: 'uretim-emirleri', yontem: 'POST', yol: '/adimli-emirler/:id/kapat', parametre: { id: 12 }, govde: {},
  kod: 'CAKISMA', ileti: 'Emir kapatılamaz.', alan: null, ...ek,
});

describe('ret kaydı satırı (4218, saf)', () => {
  test('emir yolunda emir parametreden, iş emri ve makine gövdeden alınır; reddedilen değer satıra girmez', () => {
    const s = retKaydiSatiri(girdi({
      yol: '/adimli-emirler/:id/is-emirleri/:isEmriId/makine-ekle', parametre: { id: 12, isEmriId: 34 },
      govde: { makineId: 9, adet: 777, gerekce: 'gizli kalmalı' },
    }));
    assert.deepEqual(s, {
      kisiId: 5, modul: 'uretim-emirleri', yontem: 'POST', yol: '/adimli-emirler/:id/is-emirleri/:isEmriId/makine-ekle', kod: 'CAKISMA',
      neden: 'Emir kapatılamaz.', alan: null, kaynak: 'elle', emirId: 12, isEmriId: 34, istasyonId: null, makineId: 9, girilen: null,
    });
  });

  test('4274: elle girişin reddinde yalnız zaman ve adet alanları, geçerli biçimde saklanır; not ve öteki gövde alanları girmez', () => {
    const yol = '/adimli-emirler/:id/elle-hareket';
    const s = retKaydiSatiri(girdi({
      yol, parametre: { id: 12 },
      govde: { isEmriId: 34, baslangic: '2026-12-01T08:00:00+03:00', bitis: '2026-12-01T09:30:00.000Z', saglam: 40, hurda: 2, makineId: 9, operatorId: 7, not: 'ORN- gizli not', fazla: 'x' },
    }));
    assert.deepEqual(s?.girilen, { baslangic: '2026-12-01T05:00:00.000Z', bitis: '2026-12-01T09:30:00.000Z', saglam: 40, hurda: 2 });
    assert.equal(s?.makineId, 9);
    const bozuk = retKaydiSatiri(girdi({ yol, govde: { baslangic: 'dün', bitis: 'x'.repeat(41), saglam: -1, hurda: 1.5 } }));
    assert.equal(bozuk?.girilen, null, 'geçersiz değerler alınmaz, hiçbiri kalmazsa boş');
    assert.deepEqual(retKaydiSatiri(girdi({ yol, govde: { saglam: 2 ** 31, hurda: 0 } }))?.girilen, { hurda: 0 });
    assert.equal(retKaydiSatiri(girdi({ yol: '/adimli-emirler/:id/elle-duzeltme', govde: { adet: 5, saglam: 5 } }))?.girilen, null, 'yalnız elle giriş ucu');
    assert.deepEqual(retKaydiSatiri(girdi({ yol, govde: { baslangic: null, bitis: '2026-12-01', saglam: 3 } }))?.girilen, { bitis: '2026-12-01', saglam: 3 }, '4275: yalnız tarih metin kalır');
    assert.equal(retKaydiSatiri(girdi({ yol, govde: { bitis: '2026-02-31' } }))?.girilen ?? null, null, 'olmayan gün alınmaz');
  });

  test('emir yolu dışındaki :id emir sayılmaz; sığmayan ya da sayı olmayan kimlik boş kalır', () => {
    const s = retKaydiSatiri(girdi({ modul: 'stok', yol: '/stok/fisler/:id/onayla', parametre: { id: 3 }, govde: { istasyonId: 2 ** 31, isEmriId: 'x' } }));
    assert.equal(s?.emirId, null);
    assert.equal(s?.istasyonId, null);
    assert.equal(s?.isEmriId, null);
    assert.equal(retKaydiSatiri(girdi({ govde: { uretimEmriId: '44' } , yol: '/stok/cikis' }))?.emirId, 44);
  });

  test('listede olmayan modülün reddi yazılmaz; uzun neden ve alan kısaltılır, boş neden koda düşer', () => {
    assert.equal(retKaydiSatiri(girdi({ modul: 'finans' })), null);
    assert.equal(retKaydiSatiri(girdi({ modul: undefined } as Partial<RetGirdisi>)), null);
    assert.equal(retKaydiSatiri(girdi({ ileti: 'a'.repeat(900) }))?.neden.length, 500);
    assert.equal(retKaydiSatiri(girdi({ alan: 'b'.repeat(900) }))?.alan?.length, 200);
    assert.equal(retKaydiSatiri(girdi({ ileti: '  ' }))?.neden, 'CAKISMA');
  });

  test('kaynak: Arkon ve /terminal ucu terminal, SmartES kendisi, gerisi elle', () => {
    assert.equal(retKaynagi('arkon', '/arkon/esitle'), 'terminal');
    assert.equal(retKaynagi('uretim-emirleri', '/adimli-emirler/:id/adim-durumu/terminal'), 'terminal');
    assert.equal(retKaynagi('smartes', '/smartes/esle'), 'smartes');
    assert.equal(retKaynagi('uretim-emirleri', '/adimli-emirler/:id/kapat'), 'elle');
  });
});

describe('ret kaydı (4218 madde 2 a, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yalnizArkon: FastifyInstance;
  let yoneticiId = 0;
  let cerez = '';
  const PAROLA = 'dogru-parola-1';

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const satirlar = async (): Promise<Record<string, unknown>[]> =>
    o().sahip.sorgu('SELECT kisi_id, modul, yontem, yol, kod, kaynak, emir_id, is_emri_id, alan FROM uretim_emirleri_ret_kaydi ORDER BY id');
  const kapat = (hedef: FastifyInstance, id: number) =>
    hedef.inject({ method: 'POST', url: `/api/adimli-emirler/${id}/kapat`, headers: { cookie: cerez }, payload: { surum: 1 } });

  before(async () => {
    ortam = await testVeritabaniKur('uretim_ret_kaydi');
    const temel = { vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu };
    app = await uygulamaKur({ ...temel, retKancasi });
    yalnizArkon = await uygulamaKur({ ...temel, retKancasi: { ...retKancasi, moduller: ['arkon'] } });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    const giris = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: PAROLA } });
    assert.equal(giris.statusCode, 200);
    cerez = String(giris.headers['set-cookie']).split(';')[0] ?? '';
  });
  after(async () => {
    await app.close();
    await yalnizArkon.close();
    await ortam?.kaldir();
  });

  test('reddedilen elle komut geri alınsa da ret satırı kişi, yol kalıbı, kod ve emirle kalır', async () => {
    const cevap = await kapat(app, 987654);
    assert.equal(cevap.statusCode, 404, cevap.body);
    assert.equal((cevap.json() as { kod: string }).kod, 'BULUNAMADI');
    assert.deepEqual(await satirlar(), [{
      kisi_id: yoneticiId, modul: 'uretim-emirleri', yontem: 'POST', yol: '/adimli-emirler/:id/kapat', kod: 'BULUNAMADI', kaynak: 'elle',
      emir_id: 987654, is_emri_id: null, alan: null,
    }]);
  });

  test('4274: reddedilen elle girişin zaman ve adetleri ret satırında kalır, not saklanmaz', async () => {
    const cevap = await app.inject({
      method: 'POST', url: '/api/adimli-emirler/987656/elle-hareket', headers: { cookie: cerez, [ISTEK_KIMLIGI_BASLIGI]: randomUUID() },
      payload: { isEmriId: 5, baslangic: '2026-12-01T08:00:00.000Z', bitis: '2026-12-01T09:00:00.000Z', saglam: 12, hurda: 1, hurdaNedeniId: 3, operatorId: 4, makineId: 6, not: 'ORN- not' },
    });
    assert.equal(cevap.statusCode, 404, cevap.body);
    const r = await o().sahip.tek<{ girilen: unknown; makine: number | null }>(
      'SELECT girilen, makine_id AS makine FROM uretim_emirleri_ret_kaydi WHERE emir_id = 987656');
    assert.deepEqual(r, { girilen: { baslangic: '2026-12-01T08:00:00.000Z', bitis: '2026-12-01T09:00:00.000Z', saglam: 12, hurda: 1 }, makine: 6 });
    await assert.rejects(o().vt.sorgu(
      `INSERT INTO uretim_emirleri_ret_kaydi (modul, yontem, yol, kod, neden, kaynak, girilen) VALUES ('arkon', 'POST', '/arkon/x', 'CAKISMA', 'neden', 'elle', '[1]')`,
    ), /uretim_emirleri_ret_kaydi_girilen/);
  });

  test('kancanın modül listesinde olmayan modülün reddi yazılmaz', async () => {
    const once = (await satirlar()).length;
    const cevap = await kapat(yalnizArkon, 987655);
    assert.ok(cevap.statusCode >= 400 && cevap.statusCode < 500, cevap.body);
    assert.equal((await satirlar()).length, once);
  });

  test('ret kaydı yalnız eklenir; kaynak ve kod kısıtı dışı satır reddedilir', async () => {
    await assert.rejects(o().vt.sorgu("UPDATE uretim_emirleri_ret_kaydi SET neden = 'x'"));
    await assert.rejects(o().vt.sorgu('DELETE FROM uretim_emirleri_ret_kaydi'));
    const ekle = (kaynak: string, kod: string) => o().vt.sorgu(
      `INSERT INTO uretim_emirleri_ret_kaydi (modul, yontem, yol, kod, neden, kaynak) VALUES ('arkon', 'POST', '/arkon/x', $1, 'neden', $2)`, [kod, kaynak]);
    await assert.rejects(ekle('baska', 'CAKISMA'), /uretim_emirleri_ret_kaydi_kaynak/);
    await assert.rejects(ekle('terminal', 'MESGUL'), /uretim_emirleri_ret_kaydi_kod/);
    // Çekirdeğin kancaya verdiği her kod tabloya girer: liste kısıttan kayarsa ret sessizce kaybolmaz, bu test kırılır.
    for (const kod of KAYDEDILEN_RET_KODLARI) await ekle('terminal', kod);
  });
});
