import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { kmGirisBekleyenCevabi, kmGirisKayitlariCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { malzemeOzetleri } from '../malzemeler/disari.ts';
import { sartliFasonOrtami } from './sartli-fason-ortak.test.ts';

// 5676: fason dönüşü GKK listesinde işin parçası, projesi, müşterisi ve son dönüşün irsaliyesiyle görünür. Veriler uydurmadır (ORN-).
describe('stok: fason dönüşünün GKK listesindeki künyesi (gerçek PostgreSQL)', () => {
  const { d, o, istek, uretilen, firma, gonder, olur, hizmetSiparisi } = sartliFasonOrtami('stok_fason_gkk_kunye');

  test('kısım kısım dönüşte son belgenin irsaliyesi, proje, müşteri ve firma; karar satırında aynı künye', async () => {
    const [f, musteri] = [await firma(), await firma()];
    const e = await uretilen({ rota: 'girdisiz', firma: f, model: 'karantina' }, 5, 0);
    await o().sahip.sorgu('UPDATE projeler_proje SET firma_id = $1 WHERE id = (SELECT proje_id FROM uretim_emri WHERE id = $2)', [musteri, e.id]);
    await gonder(e, 5);
    const don = async (adet: string, irsaliyeNo: string | null) => olur(istek('yonetici', 'POST', '/stok/mal-kabul', {
      tur: 'satin_alma', ...(irsaliyeNo === null ? {} : { irsaliyeNo }), satirlar: [{ malzemeId: e.malzeme, miktar: adet, siparisSatirId: await hizmetSiparisi(), fasonIsi: { isEmriId: e.op20 } }],
    }));
    const satir = async () => {
      const x = kmGirisBekleyenCevabi.parse((await istek('kalite', 'GET', '/kalite-merkezi/giris/bekleyenler')).govde).fason?.find((l) => l.fasonIsEmriId === e.op20);
      assert.ok(x);
      return x;
    };
    const ad = async (id: number) => (await o().sahip.tek<{ ad: string }>('SELECT ad FROM musteri_tedarikci_firma WHERE id = $1', [id]))!.ad;
    const kod = (await o().vt.tx((db) => malzemeOzetleri(db, [d.urun]))).get(d.urun)!.kod;

    await don('2', 'ORN-IRS-1');
    await don('1', 'ORN-IRS-2');
    const s = await satir();
    assert.deepEqual([s.irsaliyeNo, s.projeKodu, s.musteriAdi, s.firmaAdi, s.parcaNo, s.gelenAdet, s.bekleyenAdet], ['ORN-IRS-2', 'STOK.SARTLIF', await ad(musteri), await ad(f), kod, 3, 3]);

    await don('1', null);
    const son = await satir();
    assert.deepEqual([son.irsaliyeNo, son.gelenAdet], [null, 4], 'son belgenin irsaliyesi yazılmamışsa öncekininki gösterilmez');

    await olur(istek('kalite', 'POST', `/kalite-merkezi/giris/fason/${String(e.op20)}/karar`, { serbest: 3, sartli: 0, red: 0, not: null }));
    const gun = (await o().sahip.tek<{ g: string }>("SELECT to_char(current_date, 'YYYY-MM-DD') AS g"))!.g;
    const y = kmGirisKayitlariCevabi.parse((await istek('kalite', 'GET', `/kalite-merkezi/giris/kayitlar?baslangic=${gun}&bitis=${gun}`)).govde).fason?.find((k) => k.uretimEmriId === e.id);
    assert.deepEqual([y?.parcaNo, y?.projeKodu, y?.musteriAdi, y?.firmaAdi, Number(y?.miktar), y?.kisiAd], [kod, 'STOK.SARTLIF', await ad(musteri), await ad(f), 3, 'Deneme kalite']);
  });
});
