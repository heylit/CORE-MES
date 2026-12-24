import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { fasonOrtami, type FasonIsi } from './elle-payi-fason-ortak.test.ts';
import { hataliElleOrtami, type Ayrilan } from './hatali-parca-elle-ortak.test.ts';
import { verilenOrtami } from './verilen-ortak.test.ts';

// 5038: kesirli birimde (0,3333 kg, stok 3,000) bölünmüş iş; fasona gidip dönen, hatalı parçası olan, fire payı yazılmış. T numaraları kabul maddeleridir.
const KESIR = { birAdet: '0.3333', stok: '3' };
describe('5038 aile yuvarlaması ve fason (gerçek PostgreSQL)', () => {
  const t = fasonOrtami('aile_yuvarlama_fason');
  const { isKur, say, dagit, adimi, gidis, donusYazildi, tamamla, firmada, denkMi } = t;
  for (const kanal of ['ret', 'terminal'] as const) describe(`${kanal} kanalı`, () => {
    t.kanaliAyarla(kanal);
    for (const once of [true, false]) for (const sira of [[0, 1], [1, 0]] as const) test(`T8: OP10'dan ${once ? 'önce' : 'sonra'} 5+4 bölünmüş, sıra ${sira.join(', ')}; fasonda ve stokta kalan yoktur`, async () => {
      const x = await isKur(KESIR);
      if (!once) await say(x.k.id, 9);
      const isler = await dagit(x.k.id, [5, 4]);
      const adet = [5, 4];
      if (once) for (const i of sira) await say(isler[i]!, adet[i]!);
      const fason: FasonIsi[] = [];
      for (const e of isler) fason.push({ ...x, isEmriId: await adimi(e, 20) });
      for (const i of [...sira].reverse()) assert.equal(await gidis(fason[i]!, adet[i]!), 0);
      for (const i of sira) await donusYazildi(fason[i]!, adet[i]!);
      assert.deepEqual([await tamamla(fason[0]!), await tamamla(fason[1]!), await firmada(x)], [200, 200, []]);
      await t.istasyonaAl(x);
      for (const i of sira) await say(isler[i]!, adet[i]!);
      await denkMi(x.k);
      assert.deepEqual(t.uyarilar.splice(0), []);
    });
  });
});

describe('5038 aile yuvarlaması ve hatalı parça (gerçek PostgreSQL)', () => {
  const { kur, denkMi, karar, kalaniSay, hataliylaBitir, verildi } = hataliElleOrtami('aile_yuvarlama_hatali');
  for (const k of ['kabul', 'rework'] as const) for (const elle of [null, '1']) test(`T16, T20: OP10'da 2 hatalı, karar ${k}, elle ${elle ?? '0'} kg`, async () => {
    const x = await kur(KESIR);
    if (elle !== null) await verildi(x, elle);
    const [h] = await hataliylaBitir(x.id, 7, 2) as [Ayrilan];
    await karar(h, k);
    await kalaniSay(h.kol, 2);
    await kalaniSay(x.id, 9);
    await denkMi(x);
  });
});

describe('5038 aile yuvarlaması: kalan ihtiyaç ve fire (gerçek PostgreSQL)', () => {
  const t = verilenOrtami(hataliElleOrtami('aile_yuvarlama_ihtiyac'));
  const { kur, say, dagit, satirlar, basla, sayimYaz, o, stok } = t;
  test('T15: stok bitmişken kısılan küsurat kalan ihtiyaçta eksik görünmez', async () => {
    const k = await kur(KESIR);
    const [a, b] = await dagit(k.id, [5, 4]) as [number, number];
    await say(a, 5);
    await basla(b); await sayimYaz(b, 3);
    const alinacak = async () => Object.values(await satirlar(k.ham, [k.id, a, b])).map((s) => s[3]);
    assert.ok((await alinacak()).every((m) => m === 0), `sayım bitti, adım açık: ${JSON.stringify(await satirlar(k.ham, [k.id, a, b]))}`);
    await t.bitir(b);
    assert.ok((await alinacak()).every((m) => m === 0), `adım bitti: ${JSON.stringify(await satirlar(k.ham, [k.id, a, b]))}`);
  });
  test('T7: fire payı sayımın çektiğini değiştirmez', async () => {
    const k = await kur({ ...KESIR, stok: '4' });
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri_bileseni SET fire_yuzde = 10 WHERE malzeme_no = $1', [k.ham]);
    const [a, b] = await dagit(k.id, [5, 4]) as [number, number];
    await say(a, 5); await say(b, 4);
    assert.equal((await stok(k.ham))['null'], 1);
  });
});
