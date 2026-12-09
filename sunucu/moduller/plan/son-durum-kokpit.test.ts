import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import { KAYNAK_OKUMA } from '../recete-rota/disari.ts';
import { planTestOrtami } from './plan-ortak.test.ts';
import { kaynakOku, planlamaKaynagi, sonDurumlar } from './planlama-servis.ts';

// 4293-2: Kokpit'in emir notları Adım Durumu'nda yazılan son durumla başlar. Kaynak okuması emir başına güncel notu verir: temizlenmiş
// not ve notu olmayan emir listede yoktur; not yalnız kendi emrinindir; emirleri okuyamayana null. Not motorun okuduğu eke girmez.
// Veriler uydurmadır.
describe('plan kaynak okuması: emirlerin son durum notu (gerçek PostgreSQL, 4293-2)', () => {
  const { yeniAdim, isEmirleriAc, durum } = planTestOrtami();
  let ortam: TestVeritabani | undefined;
  let yoneticiId = 0;
  before(() => { ({ ortam, yoneticiId } = durum()); });
  const kisi = (emir = true): Kullanici => ({
    id: yoneticiId, ad: 'deneme', islemler: [...new Set<Islem>(emir ? Object.values(KAYNAK_OKUMA).flat() : ['sayfa.adim-durumu'])],
  });
  const emirAc = async (): Promise<number> => {
    const [b] = await isEmirleriAc([yeniAdim()], 10, '2030-05-10');
    return ortam!.sahip.tx(async (db) => (await db.tek<{ id: number }>('SELECT uretim_emri_id AS id FROM uretim_emirleri_is_emri WHERE id = $1', [b!]))!.id);
  };
  const notYaz = (emirId: number, metin: string | null, etiket: string | null = null) => ortam!.sahip.sorgu(
    `INSERT INTO uretim_emri_son_durum (emir_id, onceki_id, metin, etiket, kisi_id)
     SELECT $1, (SELECT max(id) FROM uretim_emri_son_durum WHERE emir_id = $1), $2, $3, $4`, [emirId, metin, etiket, yoneticiId]);

  test('emir başına güncel not, neden ve yazanla; temizlenmiş ve notsuz emir yok; emirleri okuyamayana null', async () => {
    const notlu = await emirAc(), temizlenen = await emirAc(), notsuz = await emirAc();
    await notYaz(notlu, 'ORN eski not');
    await notYaz(notlu, 'ORN malzeme yarın gelir', 'malzeme');
    await notYaz(temizlenen, 'ORN silinecek not');
    await notYaz(temizlenen, null);
    const oku = (k: Kullanici, idler: readonly number[] | null) => ortam!.vt.tx((db) => sonDurumlar(db, k, idler));

    const l = await oku(kisi(), [notlu, temizlenen, notsuz]);
    assert.deepEqual(Object.keys(l ?? {}), [String(notlu)]);
    const d = l![String(notlu)]!;
    assert.equal(d.metin, 'ORN malzeme yarın gelir');
    assert.equal(d.etiket, 'malzeme');
    assert.equal(typeof d.kisiAdi, 'string');
    assert.match(d.zaman, /^\d{4}-\d{2}-\d{2}T/);
    // Yalnız istenen emirler: kaynakta olmayan emrin notu gelmez.
    assert.deepEqual(await oku(kisi(), [notsuz]), {});
    // Emir dilimi okunamadıysa (null) ya da kişi emirleri okuyamıyorsa yok.
    assert.equal(await oku(kisi(), null), null);
    assert.equal(await oku({ id: yoneticiId, ad: 'deneme', islemler: ['kisiler.oku'] }, [notlu]), null);
  });

  test('kaynak okuması notu emir kimliğiyle verir; emirleri okuyamayana null; not motorun okuduğu eke girmez', async () => {
    const id = await emirAc();
    await notYaz(id, 'ORN kaynakta görünen not');
    const kaynak = await ortam!.vt.tx((db) => planlamaKaynagi(db, kisi()));
    assert.equal(kaynak.sonDurumlar?.[String(id)]?.metin, 'ORN kaynakta görünen not');
    assert.equal((await ortam!.vt.tx((db) => planlamaKaynagi(db, kisi(false)))).sonDurumlar, null);
    const ek = (await ortam!.vt.tx((db) => kaynakOku(db, kisi()))).ek as Record<string, unknown>;
    assert.equal(JSON.stringify(ek).includes('ORN kaynakta görünen not'), false);
  });
});
