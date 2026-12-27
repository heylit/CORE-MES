import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { ISSIZ_YOLLAR, YOLLAR, baskaIsOrtami, onayi, type Istek, type Yol } from './baska-is-hammaddesi-ortak.test.ts';

// 5279 (kullanıcı 26.12, "Sorsun, onaylanınca gitsin"): bir iş için istasyona getirilen hammadde başka işe verilirken ya da işi yazılmadan başka
// istasyona giderken sorulur; onaylanınca bugünkü gibi gider ve teslimin notunda kimin için getirildiği yazar.
describe('stok: başka iş için getirilen hammaddenin gönderimi (gerçek PostgreSQL)', { timeout: 180_000 }, () => {
  const { basla, denge, elleGonder, getir, gitti, ham, hepsiAlindi, isler, istasyon, istegiAc, kabulEt, kapat, kolAyir, lotsuzGiris, malzemesi, no, o, payi, say, sonNot, sorulan, yol } = baskaIsOrtami('stok_baska_is');
  const NOT: Readonly<Record<Yol, RegExp>> = { kabul: /^(\S+) için getirilmişti · İstek \S+$/, gonder: /^(\S+) için getirilmişti$/, lotlarla: /^(\S+) için getirilmişti$/, okut: /^(\S+) için getirilmişti · Okutarak alındı/, sepet: /^(\S+) için getirilmişti · Sepet$/ };

  for (const lot of ['lotlu', 'lotsuz'] as const) {
    for (const ad of YOLLAR) {
      for (const adina of [...(ad === 'sepet' ? [] : ['B adına'] as const), ...(ISSIZ_YOLLAR.includes(ad) ? ['işi yazılmadan'] as const : [])]) {
        test(`${lot}, ${ad}, ${adina}: önce sorar, hiçbir şey yazılmaz; onaylanınca gider ve kimin için getirildiği yazar`, async () => {
          const [a, b] = await isler([4, 4]) as [Emir, Emir];
          if (lot === 'lotsuz') await lotsuzGiris();
          const parti = lot === 'lotlu' ? a.parti : null;
          await getir(a.ist, a, parti, 4);
          const dene = yol(ad);
          const x: Istek = { kaynak: a.ist, hedef: b.ist, parti, miktar: '4', is: adina === 'B adına' ? b : null };
          const s = await dene(x);
          await sorulan(s, [a, 4]);
          assert.equal(s.mesaj, `Bu malzemenin 4'ü ${await no(a)} için getirildi. ${ad === 'okut' ? 'Alırsanız' : 'Gönderirseniz'} o iş eksik kalır.`);
          assert.deepEqual([await ham(a.ist), await ham(b.ist)], [[4], []]);
          gitti(await dene({ ...x, onay: onayi(s) }));
          assert.equal(NOT[ad].exec((await sonNot())!)?.[1], await no(a), String(await sonNot()));
          await hepsiAlindi();
          assert.deepEqual([await ham(a.ist), await ham(b.ist)], [[], [4]]);
          await denge();
        });
      }
    }
  }
  test('onaysız Kabul et isteği değiştirmez: durumu ve sürümü aynı kalır, onayla aynı istek karşılanır', async () => {
    const [a, b] = await isler([4, 4]) as [Emir, Emir];
    await getir(a.ist, a, a.parti, 4);
    const x: Istek = { kaynak: a.ist, hedef: b.ist, parti: a.parti, miktar: '4', is: b };
    const i = await istegiAc(x);
    const s = await kabulEt(i, x);
    await sorulan(s, [a, 4]);
    const oku = () => o().sahip.tek('SELECT durum, surum FROM stok_malzeme_istegi WHERE id = $1', [i.id]);
    assert.deepEqual(await oku(), { durum: 'acik', surum: i.surum });
    gitti(await kabulEt(i, { ...x, onay: onayi(s) }));
    await hepsiAlindi();
    assert.equal(((await oku()) as { durum: string }).durum, 'teslim');
  });
  test('ortak kalan sorulmadan gider; yalnız aşan kadarı sorulur', async () => {
    const [a, b] = await isler([4, 9]) as [Emir, Emir];
    await getir(a.ist, a, a.parti, 4);
    await getir(a.ist, null, a.parti, 5);
    const x: Istek = { kaynak: a.ist, hedef: b.ist, parti: a.parti, miktar: '6', is: b };
    const s = await elleGonder(x);
    await sorulan(s, [a, 1]);
    assert.match(s.mesaj, /malzemenin 1'i /);
    gitti(await elleGonder({ ...x, miktar: '5' }));
    // Ortak beşin hepsi yolda: kalan dördün hepsi A'nındır.
    await sorulan(await elleGonder({ ...x, miktar: '1' }), [a, 1]);
    await hepsiAlindi();
    assert.deepEqual(await ham(a.ist), [4]);
  });
  test('yoldaki ortak malzeme gitmiştir: beşin üçü yoldayken üç istenirse biri sorulur', async () => {
    const [a, b, c] = await isler([4, 9, 9]) as [Emir, Emir, Emir];
    await getir(a.ist, a, a.parti, 4);
    await getir(a.ist, null, a.parti, 5);
    gitti(await elleGonder({ kaynak: a.ist, hedef: b.ist, parti: a.parti, miktar: '3', is: b }));
    await sorulan(await elleGonder({ kaynak: a.ist, hedef: c.ist, parti: a.parti, miktar: '3', is: c }), [a, 1]);
    gitti(await elleGonder({ kaynak: a.ist, hedef: c.ist, parti: a.parti, miktar: '2', is: c }));
  });
  test('ihtiyaçtan fazlası sorulmaz; ihtiyaca inince sorulur; iş kapandıysa hiç sorulmaz', async () => {
    const [a, b] = await isler([4, 20]) as [Emir, Emir];
    await getir(a.ist, a, a.parti, 10);
    const x: Istek = { kaynak: a.ist, hedef: b.ist, parti: a.parti, miktar: '7', is: b };
    await sorulan(await elleGonder(x), [a, 1]);
    gitti(await elleGonder({ ...x, miktar: '6' }));
    await sorulan(await elleGonder({ ...x, miktar: '4' }), [a, 4]);
    await kapat(a);
    gitti(await elleGonder({ ...x, miktar: '4' }));
  });
  test('iki işin payı birden aşılıyorsa ikisi de miktarıyla yazar; bir kısmı aşılıyorsa yalnız o kadar, malzemesi önce gelen işten', async () => {
    const [a, d] = await isler([4, 3], { ayni: true }) as [Emir, Emir];
    // D'nin malzemesi önce geldi; pay hesabı önce onunkini eksiltir.
    await getir(a.ist, d, a.parti, 3);
    await getir(a.ist, a, a.parti, 4);
    const x: Istek = { kaynak: a.ist, hedef: await istasyon('talasli'), parti: a.parti, miktar: '7', is: null };
    const hepsi = await elleGonder(x);
    await sorulan(hepsi, [a, 4], [d, 3]);
    assert.match(hepsi.mesaj, /bu işler eksik kalır\.$/);
    const bes = await elleGonder({ ...x, miktar: '5' });
    await sorulan(bes, [d, 3], [a, 2]);
    gitti(await elleGonder({ ...x, miktar: '5', onay: onayi(bes) }));
    assert.deepEqual([await payi(a.ist, a, a.parti), await payi(a.ist, d, a.parti)], [2, 0], 'sorulan, payından gerçekten eksilendir');
  });
  test('A kendi adına ya da bölünmüş kolu adına gönderirse sorulmaz', async () => {
    const [a, b] = await isler([8, 4]) as [Emir, Emir];
    const kol = await kolAyir(a.id, 4, 30, 1, a.ist);
    await getir(a.ist, a, a.parti, 4);
    await getir(a.ist, { ...a, id: kol }, a.parti, 4);
    const x: Istek = { kaynak: a.ist, hedef: b.ist, parti: a.parti, miktar: '4', is: a };
    await sorulan(await elleGonder({ ...x, is: b }), [a, 4]);
    gitti(await elleGonder({ ...x, is: { ...a, id: kol } }));
    gitti(await elleGonder(x));
  });
  test('B nin kendi payı önce gider: payı üç, A nın dört, B beş isterse ikisi sorulur', async () => {
    const [a, b] = await isler([4, 9], { ayni: true }) as [Emir, Emir];
    await getir(a.ist, a, a.parti, 4);
    await getir(a.ist, b, a.parti, 3);
    const x: Istek = { kaynak: a.ist, hedef: await istasyon('talasli'), parti: a.parti, miktar: '5', is: b };
    await sorulan(await elleGonder(x), [a, 2]);
    gitti(await elleGonder({ ...x, miktar: '3' }));
    // Aynı istasyondaki başka iş de A'nın malzemesini alamaz.
    await sorulan(await elleGonder({ ...x, miktar: '4' }), [a, 4]);
  });
  test('onaydan sonra A nın işi eksik görünür ve A sayınca bugünkü eksiye düşer; toplam doğru kalır', async () => {
    const [a, b] = await isler([4, 4]) as [Emir, Emir];
    await getir(a.ist, a, a.parti, 4);
    const x: Istek = { kaynak: a.ist, hedef: b.ist, parti: a.parti, miktar: '4', is: b };
    const s = await elleGonder(x);
    gitti(await elleGonder({ ...x, onay: onayi(s) }));
    assert.deepEqual(await malzemesi(a), { eksik: true, istenen: 4 });
    // Yoldayken A sayar, sonra B teslim alır.
    await basla(a.id);
    await say(a.id, 4);
    assert.deepEqual(await ham(a.ist), [-4, 4]);
    const { toplam } = await denge();
    await hepsiAlindi();
    assert.deepEqual([await ham(a.ist), await ham(b.ist)], [[-4], [4]]);
    assert.equal((await denge()).toplam, toplam);
  });
});
