import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { KmIlkParcaBekleyenCevabi, KmIlkParcaCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import type { ArsivOnizlemeCevabi, KapanisCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { kararBekleyenBitmisEmirler } from '../uretim-emirleri/disari.ts';
import { kolKarariOrtami } from './gecen-karar-kol-ortak.test.ts';
import type { Emir } from './karar-eksisi-ortak.test.ts';
import { ilkParcaKararIzleri } from './karar-izi.ts';

// 5386: katılmış kolun bekleyeni listede, kapanışta, arşiv ön izlemesinde ve uygunsuzlukta işin bekleyeni gibi görünür. Adetler [serbest, bekleyen, kırmızı].
describe('5386 katılmış kolun bekleyeni: liste, kapanış, uygunsuzluk (gerçek PostgreSQL)', () => {
  const {
    adimaSay, adimiBitir, denge, emirNo, halleri, isEmriNo, istek, kararVer, katilmis, o, olur, tamir, tx, urunLotu, urunu, uygunsuzlukAc, yer, yurut,
  } = kolKarariOrtami('stok_gecen_kol_kapanis');
  const bekleyenler = async (kim: Emir): Promise<unknown[]> => (await olur(istek<KmIlkParcaBekleyenCevabi>('yonetici', 'GET', '/kalite-merkezi/ilk-parca/bekleyenler'))).emirler
    .filter((x) => x.uretimEmriId === kim.id).map((x) => [x.emirNo, x.opNo, x.kararBekleyenAdet]);
  const ilkParcaMaddesi = async (e: Emir): Promise<unknown[]> => {
    const m = (await olur(istek<KapanisCevabi>('yonetici', 'GET', `/adimli-emirler/${String(e.id)}/kapanis`))).maddeler.find((x) => x.madde === 'ilk-parca')!;
    return [m.durum, m.ayrinti];
  };

  test("K1: kolun 3'ü ilk parça bekleyenler listesinde kolun numarası, OP 20 ve saydığı istasyonla durur; kararı verilince çıkar", async () => {
    const { e, kol } = await katilmis(), kolunKarti = async () => (await tx((db) => kararBekleyenBitmisEmirler(db))).find((x) => x.id === kol.id);
    assert.deepEqual([await bekleyenler(kol), await bekleyenler(e)], [[[await emirNo(kol.id), 20, 3]], []]);
    assert.equal((await kolunKarti())?.istasyon.id, yer.freze.id);
    const c = await olur(istek<KmIlkParcaCevabi>('yonetici', 'POST', `/kalite-merkezi/ilk-parca/${String(kol.id)}/karar`, { isEmriId: await isEmriNo(kol.id, 20), karar: 'onay', gerekce: 'ORN gerekçe' }));
    assert.deepEqual([c.adet, c.uyari, await bekleyenler(kol), await kolunKarti()], [3, undefined, [], undefined]);
  });
  test("K18: iş, katılmış kolunun 3 parçası karar beklerken kapanışta eksik görünür; karardan sonra tamamdır", async () => {
    const { e, kol } = await katilmis();
    await adimaSay(e, 30, 20);
    await adimiBitir(e, 30);
    assert.deepEqual(await ilkParcaMaddesi(e), ['eksik', '3 parça kalite kararı bekliyor']);
    await kararVer(kol, 20, 'ret');
    assert.deepEqual([await ilkParcaMaddesi(e), await urunu(e)], [['tamam', null], [17, 0, 3]]);
  });
  test('K18: iş iki onayla kapandıysa kolun bekleyeni listeden düşer, kararı kapanışın geri açılmasını ister; geri açılınca verilir', async () => {
    const { e, kol } = await katilmis();
    await adimaSay(e, 30, 20);
    await adimiBitir(e, 30);
    await o().sahip.sorgu("UPDATE uretim_emirleri_kapanis SET durum = 'tamam', eski = true, tamamlanma = now() WHERE uretim_emri_id = $1", [e.id]);
    assert.deepEqual(await bekleyenler(kol), []);
    await assert.rejects(kararVer(kol, 20, 'ret'), /geri aç/);
    assert.deepEqual(await urunu(e), [17, 3, 0]);
    await o().sahip.sorgu("UPDATE uretim_emirleri_kapanis SET durum = 'acik', eski = false, tamamlanma = NULL WHERE uretim_emri_id = $1", [e.id]);
    await kararVer(kol, 20, 'ret');
    assert.deepEqual(await urunu(e), [17, 0, 3]);
  });
  test("K27: arşiv ön izlemesi kolun 3'ünü söyler; kolun kararından sonra \"Karara uymayan parçalar\" boştur", async () => {
    const { e, kol } = await katilmis();
    await adimaSay(e, 30, 19);
    const onizleme = await olur(istek<ArsivOnizlemeCevabi>('yonetici', 'GET', `/adimli-emirler/${String(e.id)}/arsiv-onizleme`));
    assert.deepEqual([onizleme.kararBekleyen, onizleme.uyarilar.filter((u) => u.includes('kalite kararı'))], [3, ['3 parça kalite kararı bekliyor; karar arşivde de verilir.']]);
    await kararVer(kol, 20, 'ret');
    assert.deepEqual((await tx((db) => ilkParcaKararIzleri(db))).filter((i) => i.malzemeId === yer.hm), []);
  });
  test('K20: ürün lotu uygunsuzluktayken kolun kararı: kapanınca onaylanan serbest, reddedilen kırmızı, kararsız kalan yine bekler', async () => {
    for (const [ne, sonuc] of [['onay', [20, 0, 0]], ['ret', [17, 0, 3]], [null, [17, 3, 0]]] as const) {
      const { e, kol: k } = await katilmis(), no = `NCR-ORN-KOL-${ne ?? 'yok'}`;
      await yurut({ e, k }, 'e30+20');
      await uygunsuzlukAc(no, await urunLotu(e));
      assert.deepEqual(await urunu(e), [0, 0, 20]);
      if (ne !== null) await kararVer(k, 20, ne);
      await tamir(no);
      assert.deepEqual(await urunu(e), sonuc, String(ne));
      if (ne === null) {
        await kararVer(k, 20, 'ret');
        assert.deepEqual(await halleri(e), [[0, 0, 0], [17, 0, 3]]);
      }
      await denge();
    }
  });
});
