import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { ellePayiOrtami, type Dizi } from './elle-payi-ortak.test.ts';

// 5038: birbirine karışmış sayım sırası ve elle malzeme verilmişken gerçek eksik. T numaraları kabul maddeleridir.
const KESIR = { birAdet: '0.3333', stok: '3' };

describe('5038 aile yuvarlaması: sayım sırası ve elle verilen (gerçek PostgreSQL)', () => {
  const { kur, say, basla, sayimYaz, bitir, dagit, verildi, stok, denkMi } = ellePayiOrtami('aile_yuvarlama_sira');
  const ham = async (k: Dizi): Promise<number> => (await stok(k.ham))['null'] ?? 0;
  const iki = async (k: Dizi, adetler = [5, 4]): Promise<number[]> => dagit(k.id, adetler);

  test('T3: 3+3+3, sırayla birer birer, üç adım boyunca; hammaddede küsurat kalmaz', async () => {
    const k = await kur(KESIR);
    const isler = await iki(k, [3, 3, 3]);
    for (let adim = 0; adim < 3; adim += 1) {
      for (const e of isler) await basla(e);
      for (let n = 0; n < 2; n += 1) for (const e of isler) await sayimYaz(e, 1);
      assert.equal(await ham(k), 0);
      for (const e of isler) await bitir(e);
    }
    await denkMi(k);
  });
  // İşler birbirine karışmış sırayla sayılır: a önce bir, sonra dört; b önce bir, sonra üç parça. Küsurat ilk adımda b'de, sonrakinde a'da kısılabilir.
  for (const [ilk, ikinci] of [['abab', 'baba'], ['abba', 'baab'], ['baab', 'abba'], ['baba', 'abab'], ['abba', 'abba']] as const) for (const stokta of ilk === 'abab' ? [3, 6] : [3]) {
    test(`T14: karışık sıra ${ilk}, ${ikinci}; istasyonda ${String(stokta)} kg`, async () => {
      const k = await kur({ ...KESIR, stok: String(stokta) });
      const [a, b] = await iki(k) as [number, number];
      for (const sira of [ilk, ikinci, 'abab']) {
        const baslayan = new Set<string>();
        for (const c of sira) {
          const e = c === 'a' ? a : b;
          if (baslayan.has(c)) await sayimYaz(e, c === 'a' ? 4 : 3); else await basla(e);
          baslayan.add(c);
        }
        await bitir(a); await bitir(b);
        assert.equal(await ham(k), stokta - 3);
      }
      await denkMi(k, stokta - 3);
    });
  }
  // Hoşgörü sayım başına değil, aile başınadır: iki işte toplam 0,001 kg.
  for (const [birAdet, adet, stokta, elle, sayilan] of [['0.0007', 40, '0.002', '0.001', 5], ['0.0015', 400, '0.001', '0.001', 2], ['0.0015', 20, '0.004', '0.002', 4], ['0.3333', 10, '1.5', '1', 6]] as const) {
    test(`T4: elle malzeme verilmiş bölünmüş işte gerçek eksik durdurur (${birAdet} kg, ${String(adet)} parça)`, async () => {
      const k = await kur({ birAdet, adet, stok: String(Number(stokta) + Number(elle)) });
      await verildi(k, elle);
      let n = 0;
      await assert.rejects(async () => { for (const e of await iki(k, [adet / 2, adet / 2])) { await basla(e); n += 1; for (let i = 1; i < adet / 2; i += 1) { await sayimYaz(e, 1); n += 1; } } }, /yetmiyor/);
      assert.equal(n, sayilan);
    });
  }
  test('T4: elle malzeme verilmişken önceki adımda sayılandan çoğu sonraki adımda sayılamaz', async () => {
    const k = await kur({ birAdet: '0.0007', adet: 40, stok: '1' });
    await verildi(k, '0.001');
    const [a] = await iki(k, [20, 20]) as [number, number];
    await say(a, 4);
    await basla(a);
    let n = 1;
    await assert.rejects(async () => { for (; n < 20; n += 1) await sayimYaz(a, 1); }, /yetmiyor/);
    assert.ok(n <= 5, String(n));
  });
  test('T4: elle malzeme yalnız ötekindeyken bu işin gerçek eksiği gizlenmez', async () => {
    const k = await kur({ birAdet: '0.0007', adet: 40, stok: '1.001' });
    const [a, b] = await iki(k, [20, 20]) as [number, number];
    await verildi(k, '1', a);
    let n = 0;
    await assert.rejects(async () => { await basla(b); for (n = 1; n < 20; n += 1) await sayimYaz(b, 1); }, /yetmiyor/);
    assert.equal(n, 2);
  });
});
