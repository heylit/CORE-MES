import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kararliSayimiSonuclandir } from '../uretim-emirleri/disari.ts';
import type { DalAdimi } from './elle-payi-ortak.test.ts';
import { kararBekleyenOrtami } from './karar-bekleyen-ortak.test.ts';

const IKI_DAL: DalAdimi[] = [
  { op: 10, dal: 'A', oncul: [], ham: '5' }, { op: 20, dal: 'A', oncul: [10] }, { op: 40, dal: 'B', oncul: [], ikinci: '2' }, { op: 60, oncul: [20, 40] },
];
describe('5458 dallı rota, fason ve ilk parça (gerçek PostgreSQL)', () => {
  const t = kararBekleyenOrtami('stok_karar_bekleyen_dal_fason');
  const { o, tx } = t;

  test('K15: hatalı dala bağlı olmayan dal başlar ve sayılır; hatalı daldan parça bekleyen birleşme operasyonu durur', async () => {
    const k = await t.kur({ adimlar: IKI_DAL });
    await t.say(k.id, 9);
    const h = await t.hataliylaKolsuz(k.id, 9);
    await t.makineVer(k.id);
    const [op40, op60] = [await t.adim(k.id, (a) => a.op === 40), await t.adim(k.id, (a) => a.op === 60)];
    await t.reddeder(k, () => t.baslat(k.id, op60.id), /Bütün parça kalite kararı bekliyor; karar gelmeden OP 60 başlamaz/);
    await t.baslat(k.id, op40.id);
    await t.sayAdim(k.id, op40.id, 9);
    await t.karar(h, 'kabul');
    await t.sonunaKadar(k.id, 9);
    t.uyarilar.splice(0);
    await t.denkMi(k); await t.denkMi(k, 0, k.ikinci);
    assert.equal(await t.urun(k), 9);
  });

  test('K15: bağımsız operasyon hatalı parçayı beklemez', async () => {
    const { k, sonraki } = await t.hepsi();
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET bagimlilik = 'bagimsiz' WHERE id = $1", [sonraki.id]);
    await t.baslat(k.id, sonraki.id);
  });

  // Tekrar operasyonu fasona çevrilir (planlama her an çevirebilir).
  const fasona = async (isEmriId: number): Promise<number> => {
    const firma = (await o().sahip.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('Deneme Fason ' || $1::int, 'tedarikci', $2, true) RETURNING id", [isEmriId, t.yonetici()]))!.id;
    await o().sahip.sorgu("INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) VALUES ('Deneme Nokta ' || $1::int, 'fason', 40.1, 29.1, $1)", [firma]);
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET fason_firma_id = $2, makine_id = NULL, istasyon_id = NULL, ayar_suresi_dk = NULL, birim_sure_dk = NULL, termin_gun = 5 WHERE id = $1', [isEmriId, firma]);
    return firma;
  };
  test('K17: tekrar operasyonu fasonsa gidiş durur; önceden gitmiş parçanın dönüşü yazılır, kararı yalnız Rework olur', async () => {
    const { k, h, tekrar } = await t.kismi(), rework = await t.adim(h.kol, (a) => a.op === 16);
    await o().sahip.sorgu("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'ORN-KRN', 'karantina' FROM stok_depo WHERE NOT EXISTS (SELECT 1 FROM stok_konum WHERE tur = 'karantina' AND aktif) ORDER BY id LIMIT 1");
    const firma = await fasona(tekrar.id);
    const gidis = (adet: number) => t.istek<{ mesaj?: string }>('yonetici', 'POST', `/adimli-emirler/${h.kol}/is-emirleri/${tekrar.id}/fason-gidis`, { adet, engelOnayi: true });
    const GITMEZ = /2 parça kalite kararı bekliyor; karar gelmeden OP 20 fasona gönderilmez/;
    await t.reddeder(k, () => gidis(1), GITMEZ);
    await t.eskiden(h, async () => { await t.makineliBaslat(h.kol, rework.id); const c = await gidis(1); assert.equal(c.durum, 200, JSON.stringify(c.govde)); });
    await t.reddeder(k, () => gidis(1), GITMEZ);
    const GITMIS = /OP 20 için 1 parça kalite kararı gelmeden fasona gönderilmiş\. Bu kararı Rework verin/;
    for (const karar of ['hurda', 'kabul'] as const) await t.reddeder(k, () => t.karar(h, karar), GITMIS);
    const c = await t.istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'satin_alma', satirlar: [{ malzemeId: k.ham, miktar: '1', fasonIsi: { isEmriId: tekrar.id }, siparisSatirId: await t.hizmetSiparisi(firma) }] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    await t.reddeder(k, () => t.karar(h, 'hurda'), GITMIS);
    await t.karar(h, 'rework');
    const s = await gidis(1);
    assert.equal(s.durum, 200, JSON.stringify(s.govde));
  });

  test('K6: tekrarda ilk parçası reddedilmiş işte yalnız Rework geçer', async () => {
    const { k, h, tekrar } = await t.kismi();
    await t.eskiden(h, async () => {
      await t.baslat(h.kol, tekrar.id);
      await t.yolla((db) => t.sayBekler(db, h.kol, tekrar.id, 1));
      await tx((db) => kararliSayimiSonuclandir(db, t.yonetici(), h.kol, 'ret', tekrar.id));
    });
    await t.reddeder(k, () => t.karar(h, 'hurda'), /OP 20 üzerinde 1 parça karar gelmeden sayılıp ilk parçada reddedilmiş\. Bu kararı Rework verin/);
    await t.karar(h, 'rework');
  });
});
