import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { KapanisCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { kolKarariOrtami } from './gecen-karar-kol-ortak.test.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';

// 5386: sınır dışı ölçümle ayrılan parça adımın bitmesini durdurmaz; kol 8'i de kalite kararı beklerken işe katılır. Adetler [serbest, bekleyen, kırmızı].
describe('5386 ölçümle ayrılmış kol parçasının kararı (gerçek PostgreSQL)', () => {
  const {
    adimiBitir, ayarla, bitir, denge, dogru, ekle, halleri, istek, karar, katildigi, kolu, liste, olc, olur, op10Bitmis, ret, sayim, urunu, yurut,
  } = kolKarariOrtami('stok_gecen_kol_ayrilan');
  // Kol OP 20'de 8 saydı, ölçüm 8'ini de ayırdı; iş kendi 12'sini sayıp OP 30'da `son` adet saydı.
  const ayrilmis = async (son: number): Promise<{ e: Emir; k: Emir; ayirma: number }> => {
    const e = await op10Bitmis(), k = await kolu(e, 8), kim = { e, k };
    await ayarla('uretim-emirleri.terminal-ilk-parca-bitirme', null);
    await yurut(kim, 'k20bas k20+8');
    const { id } = await dogru(await olc(k, false, { op: 20, makine: await ekle('SELECT makine_id::int AS id FROM uretim_sayimi WHERE emir_id = $1 ORDER BY id DESC LIMIT 1', [k.id]) }));
    assert.deepEqual(await sayim(k, 20), [0, 0, 8, 0, 0]);
    await bitir(k.id);
    assert.equal(await katildigi(k), e.id);
    await yurut(kim, `e20bas e20+12 e20bit e30bas e30+${String(son)}`);
    return { e, k, ayirma: id };
  };
  const saglam = async (ayirma: number, adet: number): Promise<void> => { await olur(karar(ayirma, { karar: 'saglam', adet })); };

  test("K8: OP 30 20'sini saydıktan sonra ayrılanın 5'ine, sonra 3'üne sağlam denince üründe o kadarı serbest kalır", async () => {
    const { e, k, ayirma } = await ayrilmis(20);
    assert.deepEqual([(await liste(k)).length, await urunu(e)], [1, [12, 8, 0]]);
    await saglam(ayirma, 5);
    assert.deepEqual([await urunu(e), await sayim(k, 20)], [[17, 3, 0], [5, 0, 3, 0, 0]]);
    await saglam(ayirma, 3);
    assert.deepEqual([await urunu(e), await sayim(k, 20)], [[20, 0, 0], [8, 0, 0, 0, 0]]);
    await denge();
  });
  test("K8b: OP 30 15'ini saydıysa sağlam denen önce OP 20'de duranı serbest bırakır", async () => {
    const { e, ayirma } = await ayrilmis(15);
    assert.deepEqual(await halleri(e), [[0, 5, 0], [12, 3, 0]]);
    await saglam(ayirma, 5);
    assert.deepEqual(await halleri(e), [[5, 0, 0], [12, 3, 0]]);
    await saglam(ayirma, 3);
    assert.deepEqual(await halleri(e), [[5, 0, 0], [15, 0, 0]]);
    await denge();
  });
  test("K8c, K18b: ilerlemiş parçaya hatalı denmez, ileti çıkışı söyler; iş kolun 8'i karar beklerken kapanmaz, sağlam denince kapanır", async () => {
    const { e, ayirma } = await ayrilmis(20);
    await adimiBitir(e, 30);
    const ilkParca = async () => (await olur(istek<KapanisCevabi>('yonetici', 'GET', `/adimli-emirler/${String(e.id)}/kapanis`))).maddeler.find((m) => m.madde === 'ilk-parca');
    assert.deepEqual(await ilkParca(), { madde: 'ilk-parca', durum: 'eksik', ayrinti: '8 parça kalite kararı bekliyor' });
    await ret(karar(ayirma, { karar: 'hatali', adet: 3, hurdaNedeniKodu: 'ORN-HN' }), 409,
      /^Yerinde 0 parça var; kalanı ilerlemiş\. İlerlemiş parçanın hatası bulunduğu adımda yazılır; sonra burada "sağlam" denip karar kapatılır\.$/);
    assert.deepEqual(await urunu(e), [12, 8, 0]);
    await saglam(ayirma, 8);
    assert.deepEqual([await urunu(e), await ilkParca()], [[20, 0, 0], { madde: 'ilk-parca', durum: 'tamam', ayrinti: null }]);
    await denge();
  });
});
