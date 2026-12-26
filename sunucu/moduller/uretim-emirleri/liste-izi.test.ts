import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { izlemeEmirSemasi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { bitenEmirler, emirAyrintisi, izlemeListesi } from './servis.ts';

describe('5047: emri açan ve son düzenleyen (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let acan = 0;
  let planlamaci = 0;
  let operator = 0;
  let emir = 0;

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  // Yazma ucu kişiyi transaction başında bu değişkene yazar.
  const yaz = (kisi: number | null, sql: string): Promise<unknown> => o().sahip.tx(async (db) => {
    if (kisi !== null) await db.sorgu("SELECT set_config('tmiv2.kisi_id', $1, true)", [String(kisi)]);
    return db.sorgu(`UPDATE uretim_emri SET ${sql} WHERE id = $1`, [emir]);
  });
  const listedeki = async () => {
    const e = (await o().vt.tx((db) => izlemeListesi(db, undefined, true, true))).emirler.find((x) => x.id === emir);
    assert.ok(e, 'emir listede');
    const iz = izlemeEmirSemasi.parse(e).iz;
    return [iz?.acan.ad, iz?.duzenleyen === null ? null : iz?.duzenleyen?.ad];
  };

  before(async () => {
    ortam = await testVeritabaniKur('uretim_liste_izi');
    [acan, planlamaci, operator] = await ortam.vt.tx(async (db) => [
      await yoneticiOlustur(db, { ad: 'Örnek Açan', kullaniciAdi: 'iz-acan', parola: 'dogru-parola-1' }),
      await yoneticiOlustur(db, { ad: 'Örnek Planlamacı', kullaniciAdi: 'iz-plan', parola: 'dogru-parola-1' }),
      await yoneticiOlustur(db, { ad: 'Örnek Operatör', kullaniciAdi: 'iz-opr', parola: 'dogru-parola-1' }),
    ]);
    const merkez = (await ortam.sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('LIZ', 'Deneme') RETURNING id"))!.id;
    const ist = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ('LIZ', 'Deneme', $1) RETURNING id", [merkez]))!.id;
    emir = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id) VALUES ('ORN-IZ', 'Örnek', 5, $1, $2) RETURNING id", [ist, acan]))!.id;
  });
  after(async () => { await ortam?.kaldir(); });

  test('değişmemiş emirde yalnız açan; planlamacı değiştirince son düzenleyen o', async () => {
    assert.deepEqual(await listedeki(), ['Örnek Açan', null]);
    await yaz(planlamaci, 'oncelik = oncelik + 1, surum = surum + 1');
    assert.deepEqual(await listedeki(), ['Örnek Açan', 'Örnek Planlamacı']);
  });

  test('operatörün başlatması, bitirmesi ve adet yazması düzenleme sayılmaz; biten listesi ve ayrıntı aynı izi verir', async () => {
    await yaz(operator, "durum = 'basladi', baslama = now(), calisma = 'calisiyor'");
    await yaz(operator, "durum = 'bitti', bitis = now(), saglam_adet = 4, calisma = 'durdu'");
    await yaz(operator, 'saglam_adet = 5');
    assert.deepEqual(await listedeki(), ['Örnek Açan', 'Örnek Planlamacı']);
    const biten = await o().vt.tx((db) => bitenEmirler(db, { durum: null, ara: null }, true, { sayfa: 1 }));
    assert.equal(biten.satirlar.find((e) => e.id === emir)?.iz?.duzenleyen?.ad, 'Örnek Planlamacı');
    assert.equal((await o().vt.tx((db) => emirAyrintisi(db, emir))).emir.iz?.duzenleyen?.ad, 'Örnek Planlamacı');
  });

  test('kişisiz (arka iş) değişiklikte düzenleyenin adı yoktur, uydurulmaz', async () => {
    await yaz(null, "aciklama = 'ORN not'");
    assert.deepEqual(await listedeki(), ['Örnek Açan', null]);
    const e = (await o().vt.tx((db) => emirAyrintisi(db, emir))).emir;
    assert.ok(e.iz?.duzenleyen?.zaman, 'zamanı görünür');
  });
});
