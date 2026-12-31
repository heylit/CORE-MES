import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { emirBitir, operatorTerminaliyle } from '../uretim-emirleri/disari.ts';
import { gecenKararOrtami } from './gecen-karar-ortak.test.ts';

// 5624: OP 30, OP 20'den önce sayılmış; ikisi de ilk parça kararını beklerken OP 30'da bir parça hurdaya çıkmış, ikisi OP 40'a geçmiştir. Stok, hurdaya
// işin parçasının çıkmadığını söyler. Karar verilebilir, sayım ve hurda geri alınabilir. Veriler uydurmadır.
describe('5624 sıra dışı sayımda hurda ve ilk parça kararı (gerçek PostgreSQL)', { timeout: 240_000 }, () => {
  const { adimaBasla, adimaSay, ayarla, defter, emirAc, gecir, hurdaSay, isEmriNo, kararVer, kisi, makineEkle, o, tx, urunu, yeniFreze, yer, yerdeki } = gecenKararOrtami('stok_gecen_atlanan_hurda');
  const SAYIM = '30?3 30+3 30+2 20?4 30h1 20?3 30?2 40+2';
  // Döner: istasyondaki OP 20 ve OP 30 parçası, bir de ürün; her biri [serbest, bekleyen, red]. OP 20'nin eksisi, sayılmadan geçendir.
  const kos = async (devami: string): Promise<number[][]> => {
    await yeniFreze();
    const e = await emirAc(20, { adimlar: 4 });
    await adimaBasla(e, 10);
    await adimaSay(e, 10, 20);
    await ayarla('uretim-emirleri.terminal-ilk-parca-bitirme', 'gec');
    const operator = await kisi('operator'), op10 = await isEmriNo(e.id, 10);
    await tx((db) => operatorTerminaliyle(db, () => emirBitir(db, operator, e.id, undefined, undefined, op10)));
    await gecir(e, 20);
    for (const op of [20, 30, 40]) {
      await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $3, istasyon_id = $4 WHERE uretim_emri_id = $1 AND op_no = $2', [e.id, op, await makineEkle(yer.freze.id), yer.freze.id]);
      await adimaBasla(e, op);
    }
    for (const olay of `${SAYIM} ${devami}`.split(' ')) {
      const op = Number(olay.slice(0, 2)), ne = olay.slice(2), n = Number(/-?\d+$/.exec(ne)?.[0]);
      if (ne === 'onay' || ne === 'ret') await kararVer(e, op, ne);
      else if (ne.startsWith('h')) await hurdaSay(e, op, n);
      else await adimaSay(e, op, n, ne.startsWith('?'));
      await defter();
    }
    return [await yerdeki([yer.freze.konum], 20), await yerdeki([yer.freze.konum], 30), await urunu(e)];
  };
  // 5612: OP 30'dan geçen on bir parçanın yedisi OP 20'nin kararını bekler: beşi istasyonda, ikisi üründe. Sayılmamış dördünün üçü istasyonda serbest, biri hurdadır.
  const BEKLENEN: Readonly<Record<string, number[][]>> = {
    '30onay': [[-4, 0, 0], [3, 5, 0], [0, 2, 0]],
    '30ret': [[-4, 0, 0], [3, 2, 3], [0, 0, 2]],
    '20onay 30onay': [[-4, 0, 0], [8, 0, 0], [2, 0, 0]],
    '30onay 20onay': [[-4, 0, 0], [8, 0, 0], [2, 0, 0]],
    '20ret 30ret': [[-4, 0, 0], [3, 0, 5], [0, 0, 2]],
    '30ret 20ret': [[-4, 0, 0], [3, 0, 5], [0, 0, 2]],
    '30onay 20ret': [[-4, 0, 0], [3, 0, 5], [0, 0, 2]],
    '30ret 20onay': [[-4, 0, 0], [5, 0, 3], [0, 0, 2]],
    '30h-1': [[-8, 5, 0], [3, 5, 0], [0, 2, 0]],
    '30h-1 30ret 20onay': [[-3, 0, 0], [5, 0, 3], [0, 0, 2]],
    '40-2': [[-8, 4, 0], [5, 5, 0], [0, 0, 0]],
    '40-2 30ret 20onay': [[-4, 0, 0], [6, 0, 4], [0, 0, 0]],
    '30-1': [[-7, 4, 0], [2, 5, 0], [0, 2, 0]],
    '30-1 30ret 20ret': [[-3, 0, 0], [2, 0, 5], [0, 0, 2]],
  };
  for (const [devami, beklenen] of Object.entries(BEKLENEN)) test(`${SAYIM}, sonra ${devami}`, async () => { assert.deepEqual(await kos(devami), beklenen); });
  // Bilinen sınır (5697): reddedilen 7 iken 8 kırmızı çıkar, bir sağlam fazladan kırmızıdır; kabul edilerek düzelir. Sayım stokla uzlaştırılmış hesaba geçerse 7 olur.
  test('bilinen sınır 5697: hurdadan sonra kalan sağlamın hepsi ilerletilmişse ret bir sağlamı fazladan kırmızı yapar', async () => {
    assert.deepEqual(await kos('30onay 40+3 20ret'), [[-4, 0, 0], [0, 0, 5], [2, 0, 3]]);
  });
});
