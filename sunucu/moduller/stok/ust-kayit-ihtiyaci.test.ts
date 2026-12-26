import assert from 'node:assert/strict';
import { describe, mock, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import type { MrpIhtiyaciCevabi } from '#paylasilan/sozlesme/plan.ts';
import { canliPlanIhtiyaclari } from '../plan/disari.ts';
import { emirBaslat, hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { ellePayiOrtami } from './elle-payi-ortak.test.ts';
import { verilenOrtami } from './verilen-ortak.test.ts';

// 5138: işlenen adedin hepsi partilere dağıtılınca malzeme ihtiyacı ana işte kalır; karşılanmamış kısmı MRP'de de görünür.
// 9 adet x 5 kg. `satirlar` her okumada MRP netini Reçete ve Rota'nın alınacağıyla karşılaştırır. Veriler uydurmadır.
describe('5138 dağıtılmış ana işin malzemesi MRP\'de (gerçek PostgreSQL)', { timeout: 180_000 }, () => {
  const { kur, say, basla, sayimYaz, dagit, istek, o, oku, satirlar, surum, tx, kim, bitir, makineVer } = verilenOrtami(ellePayiOrtami('ust_kayit_ihtiyaci'));
  const emirNo = async (id: number): Promise<string> => (await o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [id]))!.no;
  const mrp = async (malzemeId: number, yol = '/plan/mrp-ihtiyaci', kisi = 'yonetici') => (await oku<MrpIhtiyaciCevabi>(yol, kisi)).satirlar.find((x) => x.malzeme.id === malzemeId);
  const kaldir = async (malzemeId: number, uretimEmriId: number): Promise<number> => {
    const statuId = (await o().sahip.tek<{ id: number }>('SELECT statu_id AS id FROM stok_rezerve WHERE uretim_emri_id = $1 AND malzeme_id = $2', [uretimEmriId, malzemeId]))!.id;
    const c = await istek('yonetici', 'POST', '/stok/rezerve-kaldir', { malzemeId, statuId, uretimEmriId, neden: 'Deneme' });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return statuId;
  };
  const iptal = async (id: number): Promise<void> => {
    const c = await istek('yonetici', 'POST', `/adimli-emirler/${id}/iptal`, { surum: await surum(id) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };

  test('ayrılanı elle kaldırılan partinin malzemesi ana işin numarasıyla istenir; yeniden ayrılınca satır kalkar', async () => {
    const k = await kur();
    await say(k.id, 9);
    const [a, b] = await dagit(k.id, [6, 3]) as [number, number];
    assert.equal(await mrp(k.ham), undefined, 'hiçbiri kaldırılmadan satır yok');
    const once = (await oku<MrpIhtiyaciCevabi>('/plan/mrp-ihtiyaci')).urunsuzEmir;
    const statuId = await kaldir(k.ham, b);
    assert.deepEqual(await satirlar(k.ham, [k.id, a, b]), { [k.id]: [45, 30, 0, 15] });
    const s = (await mrp(k.ham))!;
    assert.deepEqual([s.brut, s.net, s.emirler, s.ihtiyacTarihi, s.eksikTarihi], [15, 15, [await emirNo(k.id)], null, null]);
    assert.equal((await oku<MrpIhtiyaciCevabi>('/plan/mrp-ihtiyaci')).urunsuzEmir, once);
    assert.equal((await tx((db) => canliPlanIhtiyaclari(db))).some((x) => x.malzemeNo === k.ham), false, 'ana işin planda yeri yok');
    const rol = (await o().sahip.tek<{ id: number }>("INSERT INTO rol (kod, ad) VALUES ('test_mrp_okur', 'test_mrp_okur') RETURNING id"))!.id;
    await o().sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, 'plan.planlama-oku')", [rol]);
    await o().sahip.sorgu("INSERT INTO kisi_rolu (kisi_id, rol_id) SELECT id, $1 FROM kisi WHERE kullanici_adi = 'operator'", [rol]);
    const y = (await mrp(k.ham, '/plan/mrp-ihtiyaci', 'operator'))!;
    assert.deepEqual([y.brut, y.serbest, y.net], [15, null, null], 'stok görmeyende brüt aynı');
    assert.equal((await mrp(k.ham, `/plan/uretim-emirleri/${k.id}/mrp`))?.net, 15, 'ana işin fişinde');
    assert.equal(await mrp(k.ham, `/plan/uretim-emirleri/${b}/mrp`), undefined, 'partinin fişinde değil');
    await o().sahip.sorgu(`INSERT INTO plan_yerlesimi (is_emri_id, makine_id, baslangic, bitis, yazan_kisi_id)
      SELECT i.id, (SELECT min(id) FROM makine), now(), now() + interval '1 hour', (SELECT min(id) FROM kisi) FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = $1`, [k.id]);
    assert.deepEqual([(await mrp(k.ham))!.net, (await mrp(k.ham))!.ihtiyacTarihi], [15, null], 'biten adımın planda kalmış yeri gün vermez');
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, $2, $3, 15)', [k.ham, statuId, b]);
    assert.equal(await mrp(k.ham), undefined, 'yeniden ayrıldı');
  });
  test('boştaki ham malzeme önce düşer; iptal edilen partinin malzemesi istenmez', async () => {
    const k = await kur({ stok: '55' });
    await say(k.id, 9);
    const [, b] = await dagit(k.id, [6, 3]) as [number, number];
    await kaldir(k.ham, b);
    assert.deepEqual([(await mrp(k.ham))!.brut, (await mrp(k.ham))!.net], [15, 5]);
    await iptal(b);
    assert.deepEqual(await satirlar(k.ham, [k.id]), { [k.id]: [30, 30, 0, 0] });
    assert.equal(await mrp(k.ham), undefined);
    const e = await kur();
    await say(e.id, 9);
    await iptal((await dagit(e.id, [6, 3]))[1]!);
    assert.equal(await mrp(e.ham), undefined, 'ayrılanı kaldırılmadan iptal');
  });
  test('ilk adım yarımken dağıtılan işte ihtiyaç bir kez sayılır; ikinci malzeme yalnız partilerdedir', async () => {
    const k = await kur({ ikinciOp: 20 });
    await basla(k.id); await sayimYaz(k.id, 3);
    await dagit(k.id, [2, 3]);
    assert.equal((await mrp(k.ham))!.brut, 25);
    const e = await kur({ ikinciOp: 20 });
    await say(e.id, 9);
    const once = (await mrp(e.ikinci))!.brut;
    await dagit(e.id, [6, 3]);
    assert.deepEqual([once, (await mrp(e.ikinci))!.brut], [18, 18]);
    const h = await kur();
    const bas = (await mrp(h.ham))!.brut;
    await dagit(h.id, [6, 3]);
    assert.deepEqual([bas, (await mrp(h.ham))!.brut], [45, 45], 'hiç işlenmeden dağıtıldı');
  });
  for (const op of [20, 30]) test(`önceki adımın hurdası için OP ${String(op)} malzemesi istenmez`, async () => {
    for (const yol of ['hurda', 'hatalı kararı', 'başlamış adım'] as const) {
      const k = await kur({ ikinciOp: op });
      await basla(k.id); await sayimYaz(k.id, 7);
      if (yol === 'hatalı kararı') {
        const h = await istek<{ kayitId: number }>('operator', 'POST', `/uretim-emirleri/${k.id}/hatali`, { hurdaNedeniKodu: 'EP-H', adet: 1 });
        assert.equal(h.durum, 200, JSON.stringify(h.govde));
        await tx((db) => hataliKarariVer(db, kim('yonetici'), h.govde.kayitId, { karar: 'hurda', not: 'ORN not', ncrKimlik: null }));
      } else await sayimYaz(k.id, 1, 'hurda');
      await bitir(k.id);
      if (yol === 'başlamış adım') { await makineVer(k.id); await tx((db) => emirBaslat(db, kim('operator'), k.id)); }
      const [, b] = await dagit(k.id, [5, 3]) as [number, number];
      const e = (await o().sahip.tek<{ adet: number; ust: boolean }>('SELECT adet, ust_kayit AS ust FROM uretim_emri WHERE id = $1', [k.id]))!;
      assert.deepEqual([e, (await mrp(k.ikinci))!.brut, await mrp(k.ham)], [{ adet: 1, ust: true }, 16, undefined], yol);
      if (yol === 'hatalı kararı') continue;
      await kaldir(k.ham, b);
      assert.equal((await mrp(k.ham))!.net, 15, yol);
    }
  });
  test('partinin partisi dağıtılınca da kaldırılan istenir', async () => {
    const k = await kur();
    await say(k.id, 9);
    const [a] = await dagit(k.id, [6, 3]) as [number, number];
    const [c] = await dagit(a, [2, 4]) as [number, number];
    await kaldir(k.ham, c);
    assert.equal((await mrp(k.ham))!.net, 10);
  });
  test('kaldırılan işlenmiş parça lotluyken de malzeme istenir; dağıtılmış iş arttıkça sorgu sayısı artmaz', async () => {
    const lotlu = async (): Promise<number> => {
      const k = await kur();
      await say(k.id, 9);
      const [, b] = await dagit(k.id, [6, 3]) as [number, number];
      const statuId = await kaldir(k.ham, b);
      const kisi = (await o().sahip.tek<{ id: number }>('SELECT id FROM kisi ORDER BY id LIMIT 1'))!.id;
      const lot = (await o().sahip.tek<{ id: number }>('INSERT INTO stok_parti (malzeme_id, uretim_emri_id, acan_kisi_id, lot_no) VALUES ($1, $2, $3, $4) RETURNING id', [k.ham, b, kisi, `ORN-UL-${String(k.id)}`]))!.id;
      await o().sahip.sorgu(`INSERT INTO stok_bakiye (malzeme_id, konum_id, kalite_durumu, miktar, ilk_giris, statu_id, parti_id)
        SELECT malzeme_id, konum_id, kalite_durumu, 15, now(), statu_id, $3 FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2`, [k.ham, statuId, lot]);
      await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = 30 WHERE malzeme_id = $1 AND parti_id IS NULL', [k.ham]);
      return k.ham;
    };
    const sorgular = async (): Promise<number> => {
      const vt = o().vt;
      const asil = vt.okumaTx.bind(vt);
      let n = 0;
      const gozcu = mock.method(vt, 'okumaTx', (is: (db: Db) => Promise<unknown>) => asil((db) => is(new Proxy(db, { get: (h, ad, alici): unknown => {
        const d: unknown = Reflect.get(h, ad, alici);
        return typeof d !== 'function' ? d : (...a: unknown[]): unknown => { if (ad === 'sorgu' || ad === 'tek') n += 1; return (d as (...x: unknown[]) => unknown).apply(h, a); };
      } }))));
      try { await oku('/plan/mrp-ihtiyaci'); } finally { gozcu.mock.restore(); }
      assert.ok(n > 5, `sorgular sayıldı: ${String(n)}`);
      return n;
    };
    const ham = await lotlu();
    const once = await sorgular();
    assert.equal((await mrp(ham))!.net, 15);
    await lotlu();
    assert.equal(await sorgular(), once);
  });
  test('kesirli kiloda dağıtımın gram farkı satır açmaz', async () => {
    const k = await kur({ adet: 7, birAdet: '0.333', stok: '2.331' });
    await say(k.id, 7);
    await dagit(k.id, [2, 2, 3]);
    assert.equal(await mrp(k.ham), undefined);
    const e = await kur({ adet: 3, birAdet: '3.3333', stok: '10' });
    await say(e.id, 3);
    await dagit(e.id, [1, 1, 1]);
    assert.equal(await mrp(e.ham), undefined);
  });
});
