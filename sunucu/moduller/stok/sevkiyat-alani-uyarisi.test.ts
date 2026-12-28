import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { fasonIsEmirleri } from '../uretim-emirleri/disari.ts';
import { haritaKaydiYansit } from './servis.ts';
import { sevkiyatAlaniUyarisi } from './servis/sevkiyat-alani-uyarisi.ts';
import { sartliFasonOrtami } from './sartli-fason-ortak.test.ts';

// 5415: fason işi varken haritada çizili sevkiyat alanı yoksa haritayı düzenleyebilene tek uyarı. Veriler uydurmadır (ORN-).
describe('sevkiyat alanı çizili değil uyarısı (gerçek PostgreSQL)', () => {
  const { o, ekle, kisiler, uretilen, istasyon, firma } = sartliFasonOrtami('stok_sevkiyat_alani_uyarisi');
  const tur = () => o().vt.tx((db) => sevkiyatAlaniUyarisi(db));
  // Yöneticinin aldığı uyarılar; yönetici, haritayı düzenleyebilen başka rol olmasa da alır.
  const satirlar = async (): Promise<{ toplam: number; acik: number }> => (await o().sahip.tek<{ toplam: number; acik: number }>(
    `SELECT count(*)::int AS toplam, (count(*) FILTER (WHERE yapildi IS NULL))::int AS acik FROM bildirim_kaydi
      WHERE tur = 'stok.sevkiyat-alani-cizili-degil' AND kisi_id = $1`, [kisiler.get('yonetici')]))!;
  const ciz = async (): Promise<void> => {
    const salon = (await o().sahip.tek<{ id: number }>("SELECT id FROM atolye_salon WHERE kod = 'ORN-UYR'"))?.id
      ?? await ekle("INSERT INTO atolye_salon (kod, ad, genislik, derinlik, hucre_boyu, kaydeden_kisi_id) VALUES ('ORN-UYR', 'ORN Salon', 20, 20, 2, $1) RETURNING id", [kisiler.get('yonetici')!]);
    await o().sahip.sorgu("INSERT INTO atolye_alan (salon_id, tur, ad, x, z, donus, genislik, derinlik) VALUES ($1, 'sevkiyat', 'Sevkiyat alanı', 3, 3, 0, 4, 2)", [salon]);
    await o().vt.tx((db) => haritaKaydiYansit(db));
  };
  const sil = async (): Promise<void> => {
    await o().sahip.sorgu("DELETE FROM atolye_alan WHERE tur = 'sevkiyat'");
    await o().vt.tx((db) => haritaKaydiYansit(db));
  };

  test('fason işi yokken uyarı gitmez; açılınca bir kez gider, okunsa da ikinci fason işinde yinelenmez', async () => {
    await tur();
    assert.equal((await satirlar()).toplam, 0);
    await o().sahip.sorgu("DELETE FROM rol_islemi WHERE islem IN ('atolye.salon-yaz', 'atolye.fabrika-yaz')");
    await uretilen({ firma: await firma() }, 7, 0);
    await tur();
    const ilk = await satirlar();
    assert.deepEqual(ilk, { toplam: 1, acik: 1 });
    assert.equal(await o().sahip.tek("SELECT 1 FROM bildirim_kaydi WHERE tur = 'stok.sevkiyat-alani-cizili-degil' AND kisi_id = $1", [kisiler.get('operator')]), null);
    await o().sahip.sorgu('UPDATE bildirim_kaydi SET okundu = now(), arsivlendi = now()');
    await uretilen({ firma: await firma() }, 7, 0);
    await tur();
    await tur();
    assert.deepEqual(await satirlar(), ilk);
  });
  test('harita kaydında alan bulununca kapanır; alan silinince yeni uyarı gelir', async () => {
    await ciz();
    assert.deepEqual([(await satirlar()).toplam, (await satirlar()).acik], [1, 0]);
    await tur();
    assert.equal((await satirlar()).toplam, 1);
    await sil();
    assert.deepEqual([(await satirlar()).toplam, (await satirlar()).acik], [2, 1]);
  });
  test('son açık fason işi kapanınca kapanır', async () => {
    const ic = await istasyon('talasli');
    const iceriAl = (id: number) => o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET fason_firma_id = NULL, makine_id = $2, istasyon_id = $3, ayar_suresi_dk = 0, birim_sure_dk = 1, termin_gun = NULL WHERE id = $1', [id, ic.makine, ic.id]);
    const [ilk, ...oteki] = (await o().vt.okumaTx((db) => fasonIsEmirleri(db))).map((f) => f.isEmriId);
    for (const id of oteki) await iceriAl(id);
    await tur();
    assert.equal((await satirlar()).acik, 1);
    await iceriAl(ilk!);
    await tur();
    assert.deepEqual([(await satirlar()).toplam, (await satirlar()).acik], [2, 0]);
  });
});
