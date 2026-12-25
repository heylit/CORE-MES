import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { yoneticiOlustur } from './disari.ts';
import { kisileriGetir } from './servis.ts';

describe('5047: Personel listesinde açan ve düzenleyen (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let acan = 0;
  let duzenleyen = 0;
  const kisiyle = <T>(kisi: number, is: (db: Db) => Promise<T>): Promise<T> =>
    ortam!.vt.tx(async (db) => {
      await db.sorgu("SELECT set_config('tmiv2.kisi_id', $1, true)", [String(kisi)]);
      return is(db);
    });
  const kisiAc = (ad: string, kullaniciAdi: string) => (db: Db) => yoneticiOlustur(db, { ad, kullaniciAdi, parola: 'dogru-parola-1' });
  const izi = async (id: number) => {
    const iz = (await ortam!.vt.tx((db) => kisileriGetir(db, true, acan))).find((k) => k.id === id)!.iz;
    return [iz?.acan.ad ?? null, iz?.duzenleyen?.ad ?? null];
  };

  before(async () => {
    ortam = await testVeritabaniKur('kisi_liste_izi');
    acan = await ortam.vt.tx(kisiAc('Deneme Açan', 'kisi-acan'));
    duzenleyen = await ortam.vt.tx(kisiAc('Deneme Düzenleyen', 'kisi-duzenleyen'));
  });
  after(async () => { await ortam?.kaldir(); });

  test('açan eklemeden, düzenleyen son güncellemeden gelir', async () => {
    const id = await kisiyle(acan, kisiAc('Deneme Bir', 'kisi-izi-1'));
    assert.deepEqual(await izi(id), ['Deneme Açan', null]);
    await kisiyle(duzenleyen, (db) => db.sorgu("UPDATE kisi SET gorev = 'Deneme görevi' WHERE id = $1", [id]));
    assert.deepEqual(await izi(id), ['Deneme Açan', 'Deneme Düzenleyen']);
  });

  test('kişinin kendi PIN\'ini belirlemesi ve taahhüdü onaylaması düzenleme sayılmaz', async () => {
    const id = await kisiyle(acan, async (db) => {
      const yeni = await kisiAc('Deneme İki', 'kisi-izi-2')(db);
      await db.sorgu("UPDATE kisi SET pin_ozeti = 'deneme-ozet', pin_belirlenecek = true, hesap_turu = 'sinirli', sinirli_bitis = current_date + 30, sinirli_sorumlu_id = $2 WHERE id = $1", [yeni, acan]);
      return yeni;
    });
    await kisiyle(id, (db) => db.sorgu("UPDATE kisi SET pin_ozeti = 'deneme-ozet-2', pin_belirlenecek = false, gizlilik_taahhudu = now() WHERE id = $1", [id]));
    assert.deepEqual(await izi(id), ['Deneme Açan', null]);
  });

  test('defterden önce açılmış kişide açan boş kalır, uydurulmaz', async () => {
    const id = await kisiyle(acan, kisiAc('Deneme Üç', 'kisi-izi-3'));
    await ortam!.sahip.sorgu('ALTER TABLE denetim_degisiklik DISABLE TRIGGER USER');
    await ortam!.sahip.sorgu("DELETE FROM denetim_degisiklik WHERE tablo = 'kisi' AND anahtar = jsonb_build_object('id', $1::int)", [id]);
    assert.deepEqual(await izi(id), [null, null]);
  });
});
