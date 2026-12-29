import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirBaslat, emirSayim, kararliSayimiSonuclandir, operatorTerminaliyle } from '../uretim-emirleri/disari.ts';
import { op10Bekler } from './gecen-karar-ortak.test.ts';
import { type Emir, sartliFasonOrtami } from './sartli-fason-ortak.test.ts';

// 5401 G31: ilk parça kararını bekleyen parça firmaya gitmez. Firma eksiksiz döndü sayılıp son adım hepsini sayarsa o parça stokta hem OP 10'da durur hem
// üründedir; karar ikisinde de işler. Adetler [serbest, bekleyen, red].
type Hal = readonly [number, number, number];
type Olay = readonly [ne: number | 'onay' | 'ret', ek?: 'bekler' | 'son adım'];
type Akis = readonly [ad: string, olaylar: readonly (readonly [Olay, Hal])[], op10: Hal];
const YOK: Hal = [0, 0, 0];

describe('5401 karar beklediği için firmaya gitmeden son adımda sayılan parça (gerçek PostgreSQL)', { timeout: 300_000 }, () => {
  const { d, denge, donus, eskiEksikGidis, firma, gonder, kisi, o, uretilen, yerde } = sartliFasonOrtami('stok_gecen_fason');
  const dagilim = async (sarti: string, p: readonly unknown[], birim = 1): Promise<number[]> => {
    const l = await o().vt.sorgu<{ q: string; m: number }>(
      `SELECT b.kalite_durumu AS q, sum(b.miktar)::float AS m FROM stok_bakiye b LEFT JOIN stok_parti p ON p.id = b.parti_id WHERE ${sarti} GROUP BY 1`, [...p]);
    return ['serbest', 'karar_bekliyor', 'red'].map((q) => (l.find((x) => x.q === q)?.m ?? 0) / birim);
  };
  const urunu = (e: Emir): Promise<number[]> => dagilim('p.uretim_emri_id = $1 AND b.malzeme_id = $2', [e.id, d.urun]);
  const isEmri = async (e: Emir, op: number): Promise<number> => (await o().vt.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [e.id, op]))!.id;
  // Kararın ekrandaki uyarısı döner.
  const isle = async (e: Emir, [ne, ek]: Olay): Promise<string> => {
    if (typeof ne === 'string') {
      const y = await kisi('yonetici'), isEmriId = ek === 'son adım' ? e.op30 : await isEmri(e, 10);
      return (await o().vt.tx((db) => kararliSayimiSonuclandir(db, y.id, e.id, ne, isEmriId))).uyari ?? '';
    }
    const operator = await kisi('operator'), govde = sayimGovdesi.parse({ tur: 'saglam', adet: ne });
    await o().vt.tx((db) => operatorTerminaliyle(db, () => emirSayim(db, operator, e.id, govde, { ilkParca: 'gerekmez', kararBekliyor: ek === 'bekler', isEmriId: e.op30 })));
    return '';
  };
  const AKISLAR: readonly Akis[] = [
    ['sayım, ret', [[[10], [5, 5, 0]], [['ret'], [5, 0, 5]], [[-10], YOK]], [0, 0, 5]],
    ['sayım, onay', [[[10], [5, 5, 0]], [['onay'], [10, 0, 0]], [[-10], YOK]], [5, 0, 0]],
    ['iki sayım, ret', [[[5], [5, 0, 0]], [[2], [5, 2, 0]], [['ret'], [5, 0, 2]], [[-7], YOK]], [0, 0, 5]],
    ['ret, sayım', [[['ret'], YOK], [[10], [5, 0, 5]], [[-10], YOK]], [0, 0, 5]],
    ['son adım da kararını bekler', [[[10, 'bekler'], [0, 10, 0]], [['ret'], [0, 5, 5]], [['onay', 'son adım'], [5, 0, 5]], [[-10], YOK]], [0, 0, 5]],
  ];
  // Fason parçayı yeni hâle çevirmiyorsa son adım önce OP 10'da duranı alır; giriş kontrolünü bekleyen dönüş ona verilmez.
  const KONTROLDE_AYNI_HAL: readonly Akis[] = [
    ...AKISLAR.filter(([ad]) => ad !== 'iki sayım, ret'),
    ['iki sayım, ret', [[[5], [0, 5, 0]], [[2], [0, 7, 0]], [['ret'], [2, 0, 5]], [[-7], YOK]], [0, 0, 5]],
  ];
  for (const [model, cevrim, ad] of [
    ['rota', 'statu', 'dönen parçanın yeni hâli var'], ['rota', 'cikti', 'dönen parça ayrı kart'], ['rota', 'ayni', 'dönen parçanın hâli değişmez'],
    ['karantina', 'statu', 'dönen parça giriş kontrolünü bekler'], ['karantina', 'ayni', 'dönen parça aynı hâlde giriş kontrolünü bekler'],
  ] as const) test(`${ad}: karar OP 10'da duranı da ürünü de bulur`, async () => {
    d.cevrim = cevrim;
    for (const [akis, olaylar, op10] of model === 'karantina' && cevrim === 'ayni' ? KONTROLDE_AYNI_HAL : AKISLAR) {
      const e = await uretilen({ firma: await firma(), rota: 'girdili', model }, 5, 0, { karar_bekliyor: 5 });
      await op10Bekler(o().sahip, e.id, 5);
      assert.equal((await eskiEksikGidis(e, 10))[0], 5, 'bekleyen gitmez');
      assert.equal((await donus(e, 10, cevrim === 'cikti' ? d.ym : e.malzeme, e.op20, { tasinmamisOnayi: 5 })).durum, 200);
      const operator = await kisi('operator');
      await o().vt.tx((db) => emirBaslat(db, operator, e.id, undefined, undefined, e.op30));
      for (const [olay, urun] of olaylar) {
        assert.ok(!(await isle(e, olay)).includes('bulunamadı'), akis);
        assert.deepEqual(await urunu(e), urun, `${akis}: ${olay.join(' ')}`);
      }
      assert.deepEqual(await dagilim('b.parti_id = $1 AND b.konum_id = $2 AND b.statu_id = $3', [e.parti, e.ist.konum, e.statu], e.birim), op10, `${akis}: OP 10`);
      if (model === 'karantina') assert.deepEqual(await yerde(e, { tur: 'karantina' }, e.parti), { karar_bekliyor: 5 * e.birim }, `${akis}: giriş kontrolü`);
      await denge();
    }
  });
  // Bugün firmaya yalnız sağlam parça gider; son adım yine hepsini sayarsa fason adım o parçalar için sayılmamış olur.
  for (const [cevrim, ad, op10] of [['statu', 'yeni hâli var', 5], ['ayni', 'hâli değişmez', 0]] as const) test(`yalnız sağlam 5 gönderilip dönmüş, son adım 10 saymış (${ad}): karar ürünü bulur`, async () => {
    d.cevrim = cevrim;
    for (const [sira, [olaylar, sonuc]] of ([
      [[[10], ['ret']], [5, 0, 5]], [[['ret'], [10]], [5, 0, 5]], [[[10], ['onay']], [10, 0, 0]],
    ] as const).entries()) {
      const e = await uretilen({ firma: await firma(), rota: 'girdili', model: 'rota' }, 5, 0, { karar_bekliyor: 5 });
      await op10Bekler(o().sahip, e.id, 5);
      assert.equal((await gonder(e, 5))[0], 0);
      assert.equal((await donus(e, 5)).durum, 200);
      const operator = await kisi('operator');
      await o().vt.tx((db) => emirBaslat(db, operator, e.id, undefined, undefined, e.op30));
      for (const olay of olaylar) await isle(e, olay);
      assert.deepEqual(await urunu(e), sonuc, olaylar.join(' '));
      const kalan = await dagilim('b.parti_id = $1 AND b.konum_id = $2 AND b.statu_id = $3', [e.parti, e.ist.konum, e.statu], e.birim);
      assert.deepEqual(kalan, sonuc[2] > 0 ? [0, 0, op10] : [op10, 0, 0], `${olaylar.join(' ')}: OP 10`);
      await denge(sira + 1);
    }
  });
});
