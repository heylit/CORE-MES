import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { emirBaslat, hataliKarariVer, kararliSayimiSonuclandir } from '../uretim-emirleri/disari.ts';
import { fasonOrtami, type FasonIsi } from './elle-payi-fason-ortak.test.ts';
import type { DalAdimi } from './elle-payi-ortak.test.ts';

// 5068: dalda bir adımın parçalarının hepsi (ya da bir kısmı) hatalı ayrılıp tekrar işlendi, malzemenin hepsi ya da bir kısmı elle verilmiş; dalın
// sonraki fason adımına ve birleşmenin fasonuna parçanın hepsi gider, döner. Veriler uydurmadır.
const rota = (birlesme: boolean): DalAdimi[] => [
  { op: 100, dal: 'A', oncul: [], ham: '5' }, { op: 200, dal: 'A', oncul: [100] }, ...(birlesme ? [] : [{ op: 300, dal: 'A', oncul: [200] }]),
  { op: 400, dal: 'B', oncul: [], ikinci: '2' }, { op: 600, oncul: [birlesme ? 200 : 300, 400] },
];

describe('5068 dallı işte tekrar işlenen parça fasonda (gerçek PostgreSQL)', () => {
  const t = fasonOrtami('stok_dalli_rework_fason');
  const { o, verildi, say, isKur, gidis, donusYazildi, tamamla, firmada, istasyonaAl, elleKalan, denkMi, toplam } = t;
  t.kanaliAyarla('ret');
  // Bekleyen adımın parçaları hatalı ayrılır, tekrar işleme kararı verilir; tekrar işlemenin iki adımı sayılır. Döner: parçaların süreceği iş.
  const ayir = async (emir: number, adet: number): Promise<void> => {
    await t.makineVer(emir);
    await t.tx((db) => emirBaslat(db, t.kim('operator'), emir));
    const h = await t.istek<{ kayitId: number }>('operator', 'POST', `/uretim-emirleri/${emir}/hatali`, { hurdaNedeniKodu: 'EP-H', adet });
    assert.equal(h.durum, 200, JSON.stringify(h.govde));
    await t.tx((db) => hataliKarariVer(db, t.kim('yonetici'), h.govde.kayitId, { karar: 'rework', not: 'ORN', ncrKimlik: null }));
  };
  const tekrarla = async (emir: number, adet: number): Promise<number> => {
    await ayir(emir, adet);
    const is = (await o().sahip.tek<{ e: number }>("SELECT uretim_emri_id AS e FROM uretim_emirleri_is_emri WHERE tur = 'rework' ORDER BY id DESC LIMIT 1"))!.e;
    await say(is, adet); await say(is, adet);
    return is;
  };
  const gonder = async (x: FasonIsi, birlesme: boolean): Promise<void> => {
    assert.equal(await gidis(x, 4), 0);
    assert.equal(await gidis(x, 5), 0);
    assert.deepEqual((await firmada(x)).map((r) => r[1]), [45]);
    const urun = (await o().sahip.tek<{ no: number }>('SELECT malzeme_no AS no FROM uretim_emri WHERE id = $1', [x.k.id]))!.no;
    await donusYazildi(birlesme ? { ...x, k: { ...x.k, ham: urun } } : x, 9);
    assert.deepEqual([await tamamla(x), await firmada(x), await elleKalan(x)], [200, [], 0]);
    if (birlesme) { assert.deepEqual([await toplam(x.k.ham), await toplam(x.k.ikinci)], [0, 0]); return; }
    await istasyonaAl(x);
    await say(x.k.id, 9, 0, 400); await say(x.k.id, 9, 0, 600);
    await denkMi(x.k);
  };
  for (const birlesme of [false, true]) for (const elle of ['45', '10']) {
    const yer = birlesme ? 'birleşme fasonda' : 'dalın içi fasonda';
    for (const op of [100, 200]) test(`${yer}, OP ${String(op)} parçalarının hepsi tekrar işlendi, elle ${elle} kg`, async () => {
      const x = await isKur({ adimlar: rota(birlesme), fasonOp: birlesme ? 600 : 300 });
      await verildi(x.k, elle);
      if (op === 200) await say(x.k.id, 9, 0, 100);
      assert.equal(await tekrarla(x.k.id, 9), x.k.id);
      if (op === 100) await say(x.k.id, 9, 0, 200);
      if (birlesme) await say(x.k.id, 9, 0, 400);
      await gonder(x, birlesme);
    });
    test(`${yer}, OP 100 parçalarının hepsi iki kez tekrar işlendi, elle ${elle} kg`, async () => {
      const x = await isKur({ adimlar: rota(birlesme), fasonOp: birlesme ? 600 : 300 });
      await verildi(x.k, elle);
      await ayir(x.k.id, 9);
      await say(x.k.id, 9);
      assert.equal(await tekrarla(x.k.id, 9), x.k.id);
      await say(x.k.id, 9, 0, 200);
      if (birlesme) await say(x.k.id, 9, 0, 400);
      await gonder(x, birlesme);
    });
    test(`${yer}, OP 100 parçalarının üçü ayrı kolda tekrar işlendi, elle ${elle} kg: kol katılınca parçanın hepsi gider`, async () => {
      const fasonOp = birlesme ? 600 : 300;
      const x = await isKur({ adimlar: rota(birlesme), fasonOp });
      await verildi(x.k, elle);
      const kol = await tekrarla(x.k.id, 3);
      assert.notEqual(kol, x.k.id);
      await t.sayimYaz(x.k.id, 1);
      await t.tx((db) => kararliSayimiSonuclandir(db, t.yonetici(), x.k.id, 'onay'));
      await t.sayimYaz(x.k.id, 5); await t.bitir(x.k.id);
      await say(x.k.id, 9, 0, 200);
      if (birlesme) { await say(x.k.id, 9, 0, 400); }
      await gonder(x, birlesme);
    });
  }
});
