import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { konumlarSorgusu } from '#paylasilan/sozlesme/stok.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { konumListesi } from './servis/depo.ts';
import { konumSayildi } from './sorgular.ts';

describe('5047: Konumlar listesinde açan ve düzenleyen (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let acan = 0;
  let duzenleyen = 0;
  let sayan = 0;
  let depo = 0;
  const kisiyle = <T>(kisi: number, is: (db: Db) => Promise<T>): Promise<T> =>
    ortam!.vt.tx(async (db) => {
      await db.sorgu("SELECT set_config('tmiv2.kisi_id', $1, true)", [String(kisi)]);
      return is(db);
    });
  const konumEkle = (kod: string) => kisiyle(acan, async (db) =>
    (await db.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur, ad) VALUES ($1, $2, 'depo_zemini', 'Deneme') RETURNING id", [depo, kod]))!.id);
  const izi = async (kod: string) => {
    const iz = (await ortam!.vt.tx((db) => konumListesi(db, konumlarSorgusu.parse({ metin: kod })))).satirlar[0]?.iz;
    return [iz?.acan.ad ?? null, iz?.duzenleyen?.ad ?? null];
  };

  before(async () => {
    ortam = await testVeritabaniKur('stok_konum_izi');
    const kisi = (ad: string, kullaniciAdi: string) => ortam!.vt.tx((db) => yoneticiOlustur(db, { ad, kullaniciAdi, parola: 'dogru-parola-1' }));
    acan = await kisi('Deneme Açan', 'konum-acan');
    duzenleyen = await kisi('Deneme Düzenleyen', 'konum-duzenleyen');
    sayan = await kisi('Deneme Sayan', 'konum-sayan');
    depo = (await ortam.sahip.tek<{ id: number }>("INSERT INTO stok_depo (kod, ad) VALUES ('ORNI', 'Deneme depo') RETURNING id"))!.id;
  });
  after(async () => { await ortam?.kaldir(); });

  test('açan eklemeden, düzenleyen son güncellemeden gelir; sayım düzenleyeni değiştirmez', async () => {
    const id = await konumEkle('ORNI-1');
    assert.deepEqual(await izi('ORNI-1'), ['Deneme Açan', null]);
    await kisiyle(sayan, (db) => konumSayildi(db, id));
    assert.deepEqual(await izi('ORNI-1'), ['Deneme Açan', null]);
    await kisiyle(duzenleyen, (db) => db.sorgu("UPDATE stok_konum SET ad = 'Deneme iki' WHERE id = $1", [id]));
    await kisiyle(sayan, (db) => konumSayildi(db, id));
    assert.deepEqual(await izi('ORNI-1'), ['Deneme Açan', 'Deneme Düzenleyen']);
  });

  test('defterden önce açılmış konumda açan boş kalır, uydurulmaz', async () => {
    const id = await konumEkle('ORNI-2');
    await ortam!.sahip.sorgu('ALTER TABLE denetim_degisiklik DISABLE TRIGGER USER');
    await ortam!.sahip.sorgu("DELETE FROM denetim_degisiklik WHERE tablo = 'stok_konum' AND anahtar = jsonb_build_object('id', $1::int)", [id]);
    assert.deepEqual(await izi('ORNI-2'), [null, null]);
  });
});
