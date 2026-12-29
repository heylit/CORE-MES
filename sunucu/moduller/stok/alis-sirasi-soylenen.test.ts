// 5511, ham madde: kaynağı yazılmamış eski başlatma söylenmiş sayılır; uyarı yalnız sayan söylemeden sağlam lot düşülünce çıkar.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { alisSirasiOrtami } from './alis-sirasi-ortak.test.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { emirBitir } from '../uretim-emirleri/disari.ts';

describe('5511 söylenen lot ve uyarı (gerçek PostgreSQL)', { timeout: 420_000 }, () => {
  const t = alisSirasiOrtami('stok_alis_sirasi_soylenen');
  const { baslat, hamdanSay, hamsizAc, lotGetir, lotHali, lottaKalan } = t;
  const UYGUNSUZ = /malzemesi var/;
  for (const lotlu of [false, true]) {
    const akis = lotlu ? 'lot akışı açık' : 'lot akışı kapalı';
    test(`S32: başlatmada lotu kimin söylediği yazılmamış eski kayıt okutulmuş sayılır (${akis})`, async () => {
      const e = await hamsizAc(lotlu), a = await lotGetir(20, { verilen: e });
      await baslat(e, a, true);
      await t.o().sahip.sorgu('ALTER TABLE stok_refakat_baslatma DISABLE TRIGGER USER');
      await t.o().sahip.sorgu('UPDATE stok_refakat_baslatma SET kaynak = NULL WHERE refakat_partisi_id = $1', [a.kart]);
      await t.o().sahip.sorgu('ALTER TABLE stok_refakat_baslatma ENABLE TRIGGER USER');
      await lotHali(a, 'red');
      const b = await lotGetir(20, { verilen: e }), ileti = await hamdanSay(e, 15, { kart: a });
      assert.deepEqual([await lottaKalan(a), await lottaKalan(b)], [5, 20]);
      assert.doesNotMatch(ileti ?? '', UYGUNSUZ);
    });
    test(`S38: istasyondaki malzemenin hepsi reddedilmişken söylenmez; okutulacak başka lot yoktur (${akis})`, async () => {
      const e = await hamsizAc(lotlu), a = await lotGetir(20, { verilen: e });
      await baslat(e, null, false);
      await lotHali(a, 'red');
      const ileti = await hamdanSay(e, 5, { kart: a });
      assert.equal(await lottaKalan(a), 15);
      assert.doesNotMatch(ileti ?? '', UYGUNSUZ);
    });
    test(`S38: başlatırken okutulan sağlam lottan sayılırken işin öteki lotu reddedilmişse söylenmez (${akis})`, async () => {
      const e = await hamsizAc(lotlu), a = await lotGetir(20, { verilen: e });
      await baslat(e, a, true);
      const b = await lotGetir(20, { verilen: e, hal: 'red' }), ileti = await hamdanSay(e, 5, { kart: a });
      assert.deepEqual([await lottaKalan(a), await lottaKalan(b)], [15, 20]);
      assert.doesNotMatch(ileti ?? '', UYGUNSUZ);
    });
    test(`S32: bitirirken eklenen adet de sistemin bulduğu reddedilmiş lottan düşmez (${akis})`, async () => {
      const e = await hamsizAc(lotlu), a = await lotGetir(20, { verilen: e });
      await baslat(e, null, false);
      await hamdanSay(e, 5);
      await lotHali(a, 'red');
      const b = await lotGetir(20), op = await t.kisi('operator'), isEmriId = await t.isEmriNo(e.id, 10);
      await t.tx((db) => emirBitir(db, op, e.id, 15, undefined, isEmriId));
      assert.deepEqual([await lottaKalan(a), await lottaKalan(b)], [15, 10]);
    });
  }
  // Lot akışında lotu olan parti işe geri birleştirilemez.
  test('S38: işe geri birleştirilen partinin reddedilmiş lotu da söylenir', async () => {
    const e = await hamsizAc(false), yaz = (yol: string, govde: object) => t.olur(t.istek('yonetici', 'POST', `/adimli-emirler/${String(e.id)}/${yol}`, govde));
    await yaz('partilere-dagit', { surum: await t.surumu(e.id), partiler: [{ adet: 20 }, { adet: 15 }] });
    const parti: Emir = { ...e, id: await t.ekle('SELECT max(id)::int AS id FROM uretim_emri WHERE ust_emir_id = $1', [e.id]) }, a = await lotGetir(20, { verilen: parti });
    await yaz('birlestir', { kaynakEmirId: parti.id, surum: await t.surumu(e.id), kaynakSurum: await t.surumu(parti.id) });
    await lotHali(a, 'red');
    const b = await lotGetir(20, { verilen: e });
    await baslat(e, b, false);
    const ileti = await hamdanSay(e, 5, { kart: b });
    assert.deepEqual([await lottaKalan(a), await lottaKalan(b)], [20, 15]);
    assert.match(ileti ?? '', UYGUNSUZ);
  });
});
