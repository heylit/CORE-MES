import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { before, describe, test } from 'node:test';
import { hataliParcaOrtami } from './hatali-parca-ortak.test.ts';

// 5453 K12: onaylanan rework'te parça yeniden hatalı çıkınca yeni kayıt yeni öneri ister; ilk kayıt değişmez, ana işin malzemesi bir kez düşer.
interface Oneri { id: number; surum: number }
describe('5453 öneriyle açılan reworkte yeniden hatalı parça ve iş malzemesi', () => {
  const { baslat, terminal, hatali, hurda, bekleyenlereMakine, makineEkle, hazirla, isMalzemesi, istek, o } = hataliParcaOrtami();
  before(async () => {
    for (const i of ['kalite-merkezi.yaz', 'kalite-merkezi.onayla', 'uretim-emirleri.adim-yaz'])
      await o().vt.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, $1 FROM rol WHERE kod = 'planlama_proje' ON CONFLICT DO NOTHING", [i]);
  });
  const oner = async (kayit: number): Promise<Oneri> => {
    const c = await istek<{ oneri: Oneri }>('planlama_proje', 'POST', `/kalite-merkezi/hatali/${String(kayit)}/karar`, { karar: 'rework', ncrKimlik: randomUUID(), ciddiyet: 'Minör', not: null });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.oneri;
  };
  const onayla = async (q: Oneri): Promise<void> => {
    const tip = (await o().vt.tek<{ id: number }>('SELECT id FROM istasyonlar_operasyon_tipi WHERE aktif ORDER BY id DESC LIMIT 1'))!.id;
    const c = await istek('planlama_proje', 'POST', `/rework-onerileri/${String(q.id)}/onayla`,
      { surum: q.surum, adim: { ad: 'ORN rework', operasyonTipiId: tip, kaynak: null, ayarSuresiDk: null, birimSureDk: null, terminGun: null } });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };
  const kayitHali = (id: number) => o().vt.tek('SELECT adet, karar, karar_zamani, hedef_emir_id, iptal_zamani FROM uretim_emirleri_hatali_kaydi WHERE id = $1', [id]);

  for (const statulu of [[10, 20, 30], []]) test(`${statulu.length ? 'hâl açan' : 'hâl açmayan'} rota`, async () => {
    const x = await hazirla({ adim: 3, statulu, miktar: '2', stok: '20', teslim: '20' });
    await baslat(x.e);
    const satir = () => isMalzemesi(x.a.id, x.e, 10);
    const ilk = await hatali(x.e, 2);
    const once = await satir();
    const q = await oner(ilk.kayit);
    assert.deepEqual(await satir(), once, 'öneri malzemeye dokunmaz');
    await onayla(q);
    await bekleyenlereMakine(ilk.kol, await makineEkle(x.a.id));
    await baslat(ilk.kol);
    const ilkHal = await kayitHali(ilk.kayit);
    const ikinci = await hatali(ilk.kol, 2);
    assert.notEqual(ikinci.kayit, ilk.kayit);
    const q2 = await oner(ikinci.kayit);
    assert.notEqual(q2.id, q.id);
    assert.deepEqual(await satir(), once);
    await onayla(q2);
    assert.deepEqual(await kayitHali(ilk.kayit), ilkHal);
    await bekleyenlereMakine(ikinci.kol, await makineEkle(x.a.id));
    await baslat(ikinci.kol);
    assert.equal((await hurda(ikinci.kol, 1)).durum, 200);
    assert.deepEqual(await satir(), once);
    await terminal(x.e, { tur: 'saglam', adet: 7 });
    assert.deepEqual(await satir(), [2, 2, 1, false], 'son parçanın malzemesi istasyonda');
  });
});
