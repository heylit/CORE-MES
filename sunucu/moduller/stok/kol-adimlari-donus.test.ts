import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { kolAdimlariOrtami } from './kol-adimlari-ortak.test.ts';

// 5022: "Ayrı ilerler" deyince ana işin kalan adımları kola kopyalanır; o adımların malzemesi de (ayrılan ve elle verilen) kola geçer. 9 adet;
// OP10 hammadde (5 kg), OP30 ikinci malzeme (2 kg, stok 18). Kol 5 adetle OP20'de ayrılır, OP30'da katılacaktır. K numaraları kabul maddeleridir.
describe('ayrı ilerleyen kolun sonraki adımlarının malzemesi: yeniden katılma ve sınırlar (gerçek PostgreSQL)', () => {
  const t = kolAdimlariOrtami('stok_kol_adimlari_donus');
  const { kanalSec, kur, kolAyir, say, verildi, denkMi, plan, planla, ayir, ayrili, kayitSayisi, kalanlariSay, hazirla, ikisiDenk } = t;

  for (const kanal of ['ret', 'terminal'] as const) describe(`${kanal} kanalı`, () => {
    before(() => { kanalSec(kanal); });

    test('K5: yeniden katılacak denince ayrılan ve pay eski hâline döner; iki kez yinelenir, kol katılır', async () => {
      for (const nasil of ['ayrili', 'elle', 'karisik'] as const) {
        const k = await kur({ ikinciOp: 30 });
        await hazirla(k, nasil);
        const kol = await kolAyir(k.id, 1, 5);
        const once = [await ayrili(k.ikinci, k.id, kol), await t.pay(kol, k.ikinci), await ayrili(k.ham, k.id, kol), await t.pay(kol, k.ham)];
        for (let i = 0; i < 2; i += 1) {
          await planla(kol, null);
          await planla(kol, 30);
          assert.deepEqual([await ayrili(k.ikinci, k.id, kol), await t.pay(kol, k.ikinci), await ayrili(k.ham, k.id, kol), await t.pay(kol, k.ham)], once, nasil);
        }
        await kalanlariSay(k.id, 4, 2);
        await kalanlariSay(kol, 5, 2);
        await say(k.id, 9);
        await ikisiDenk(k);
      }
    });

    test('K5a: aynı malzeme kolda kalan OP20 adımında da girer; geri dönüşte o adımın payı kolda kalır', async () => {
      for (const elle of [false, true]) {
        const k = await kur({ adimlar: [{ op: 10, ham: '5' }, { op: 20, ikinci: '1' }, { op: 30, ikinci: '1' }] });
        await (elle ? verildi(k, '18', k.id, k.ikinci) : ayir(k.id, k.ikinci, '18'));
        await say(k.id, 9);
        const kol = await kolAyir(k.id, 2, 5);
        const oku = async () => (elle ? t.pay(kol, k.ikinci) : (await ayrili(k.ikinci, kol))[0]);
        assert.equal(await oku(), 5);
        await planla(kol, null);
        assert.equal(await oku(), 10);
        await planla(kol, 30);
        assert.equal(await oku(), 5);
        await say(kol, 5); await say(k.id, 4); await say(k.id, 9);
        await ikisiDenk(k);
      }
    });

    test('K5b: kola doğrudan verilen ve ayrılan, geri dönüşte kolda kalır', async () => {
      for (const elle of [false, true]) {
        const k = await kur({ ikinciOp: 30 });
        const kol = await kolAyir(k.id, 1, 5);
        await planla(kol, null);
        await (elle ? verildi(k, '10', kol, k.ikinci) : ayir(kol, k.ikinci, '10'));
        const once = await kayitSayisi(k.ikinci);
        await planla(kol, 30);
        assert.deepEqual([await ayrili(k.ikinci, k.id, kol), await kayitSayisi(k.ikinci)], [[0, elle ? 0 : 10], once]);
      }
    });

    test('K5c: elle verilende dönen, üstten geçen kadardır; kola doğrudan verilen kolda kalır', async () => {
      const k = await kur({ ikinciOp: 30 });
      await verildi(k, '14', k.id, k.ikinci);
      const kol = await kolAyir(k.id, 1, 5);
      await planla(kol, null);
      assert.equal(await t.pay(kol, k.ikinci), 6);
      await verildi(k, '4', kol, k.ikinci);
      await planla(kol, 30);
      assert.equal(await t.pay(kol, k.ikinci), 0);
      await planla(kol, null);
      assert.equal(await t.pay(kol, k.ikinci), 6);
      await kalanlariSay(kol, 5); await kalanlariSay(k.id, 4);
      await ikisiDenk(k);
    });

    test('K6: yetmeyen malzeme: kola payı, ana işe kalanı; toplam değişmez', async () => {
      const k = await kur({ ikinciOp: 30 });
      await ayir(k.id, k.ikinci, '12');
      const kol = await kolAyir(k.id, 1, 5);
      await planla(kol, null);
      assert.deepEqual(await ayrili(k.ikinci, k.id, kol), [2, 10]);
      await planla(kol, 30);
      assert.deepEqual(await ayrili(k.ikinci, k.id, kol), [12, 0]);
    });

    test('K7: aynı malzeme iki devam adımında; ikisinin toplamı geçer, bir adım bırakılınca yalnız onunki döner', async () => {
      for (const elle of [false, true]) {
        const k = await kur({ adimlar: [{ op: 10, ham: '5' }, { op: 20 }, { op: 30, ikinci: '1' }, { op: 40, ikinci: '1' }] });
        await (elle ? verildi(k, '18', k.id, k.ikinci) : ayir(k.id, k.ikinci, '18'));
        const kol = await kolAyir(k.id, 1, 5);
        const oku = async () => (elle ? t.pay(kol, k.ikinci) : (await ayrili(k.ikinci, kol))[0]);
        await planla(kol, null);
        assert.equal(await oku(), 10);
        await planla(kol, 40);
        assert.equal(await oku(), 5);
        await planla(kol, null);
        assert.equal(await oku(), 10);
        await kalanlariSay(kol, 5, 4); await kalanlariSay(k.id, 4, 4);
        await ikisiDenk(k);
      }
    });

    for (const statusuz of [false, true]) test(`K8, K8a: hammaddenin payı ikinci kez geçmez (${statusuz ? 'adım hâli açılmamış' : 'hâlli'} rota)`, async () => {
      const k = await kur({ ikinciOp: 30, statusuz });
      await verildi(k, '45');
      await ayir(k.id, k.ikinci, '18');
      const kol = await kolAyir(k.id, 1, 5);
      assert.equal(await t.pay(kol, k.ham), 25);
      await planla(kol, null);
      assert.equal(await t.pay(kol, k.ham), 25);
      await kalanlariSay(kol, 5); await kalanlariSay(k.id, 4);
      await ikisiDenk(k);
    });

    test('K8b: hammadde OP30 adımında ikinci kez girer; yalnız o adımın girdisi geçer', async () => {
      const k = await kur({ adimlar: [{ op: 10, ham: '3' }, { op: 20 }, { op: 30, ham: '2' }] });
      await verildi(k, '45');
      const kol = await kolAyir(k.id, 1, 5);
      assert.equal(await t.pay(kol, k.ham), 15);
      await planla(kol, null);
      assert.equal(await t.pay(kol, k.ham), 25);
      await planla(kol, 30);
      assert.equal(await t.pay(kol, k.ham), 15);
      await planla(kol, null);
      await kalanlariSay(k.id, 4); await kalanlariSay(kol, 5);
      await denkMi(k);
    });

    test('K12: devam adımında malzeme yoksa kayıt yazılmaz', async () => {
      const k = await kur();
      await ayir(k.id, k.ham, '45');
      const kol = await kolAyir(k.id, 1, 5);
      const once = await kayitSayisi(k.ham);
      await planla(kol, null); await planla(kol, 30);
      assert.deepEqual(await kayitSayisi(k.ham), once);
    });

    test('K18: iki kol ve kolun kolu; her birine kendi adedi kadar, toplam değişmez', async () => {
      const k = await kur({ ikinciOp: 30 });
      await ayir(k.id, k.ikinci, '18');
      const a = await kolAyir(k.id, 1, 4);
      const b = await kolAyir(k.id, 1, 2);
      await planla(a, null); await planla(b, null);
      assert.deepEqual(await ayrili(k.ikinci, k.id, a, b), [6, 8, 4]);
      const c = await kolAyir(a, 1, 1);
      assert.deepEqual(await ayrili(k.ikinci, k.id, a, b, c), [6, 8, 4, 0], 'kolun kolu katılacak: malzemesi onu bekleyen koldadır');
      await planla(c, null);
      assert.deepEqual(await ayrili(k.ikinci, k.id, a, b, c), [6, 6, 4, 2]);
      await kalanlariSay(c, 1); await kalanlariSay(k.id, 3); await kalanlariSay(a, 3); await kalanlariSay(b, 2);
      await ikisiDenk(k);
    });

    test('K18: kendi kolu katılmayı bekleyen kol ayrı ilerlemez; ayrılan değişmez', async () => {
      const k = await kur({ ikinciOp: 30 });
      await ayir(k.id, k.ikinci, '18');
      const a = await kolAyir(k.id, 1, 5);
      await kolAyir(a, 1, 2, 20);
      assert.equal((await plan(a, null)).durum, 409);
      assert.deepEqual(await ayrili(k.ikinci, k.id, a), [18, 0]);
    });
  });
});
