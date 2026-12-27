import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import type { KayitIzi } from '#paylasilan/kayit-izi.ts';
import { planliDurusListeSorgusu } from '#paylasilan/sozlesme/vardiya.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { fazlaMesaiListesi, planliDurusListesi } from './servis.ts';

describe('5047: fazla mesai ve planlı duruş listesinde açan ve düzenleyen (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let acan = 0;
  let duzenleyen = 0;
  let merkez = 0;
  const kisiyle = <T>(kisi: number, is: (db: Db) => Promise<T>): Promise<T> =>
    ortam!.vt.tx(async (db) => {
      await db.sorgu("SELECT set_config('tmiv2.kisi_id', $1, true)", [String(kisi)]);
      return is(db);
    });
  const adlar = (iz: KayitIzi | undefined) => [iz?.acan.ad ?? null, iz?.duzenleyen?.ad ?? null];

  before(async () => {
    ortam = await testVeritabaniKur('vardiya_liste_izi');
    acan = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Açan', kullaniciAdi: 'vr-acan', parola: 'dogru-parola-1' }));
    duzenleyen = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Düzenleyen', kullaniciAdi: 'vr-duzenleyen', parola: 'dogru-parola-1' }));
    merkez = (await ortam.sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('VLI', 'Deneme') RETURNING id"))!.id;
  });
  after(async () => { await ortam?.kaldir(); });

  test('fazla mesai: açılınca yalnız açan, iptal edilince iptal eden düzenleyendir', async () => {
    const id = await kisiyle(acan, async (db) => (await db.tek<{ id: number }>(
      `INSERT INTO vardiya_fazla_mesai (tarih, baslangic, bitis, kapsam, is_merkezi_id, yazan_id)
       VALUES ('2026-11-07', '17:00', '20:00', 'is-merkezi', $1, $2) RETURNING id`, [merkez, acan]))!.id);
    const izi = async () => adlar((await ortam!.vt.tx((db) => fazlaMesaiListesi(db, '2026-11-01', '2026-11-30'))).find((f) => f.id === id)!.iz);
    assert.deepEqual(await izi(), ['Deneme Açan', null]);
    await kisiyle(duzenleyen, (db) => db.sorgu('UPDATE vardiya_fazla_mesai SET iptal = true, yazan_id = $2, yazildi = now(), surum = surum + 1 WHERE id = $1', [id, duzenleyen]));
    assert.deepEqual(await izi(), ['Deneme Açan', 'Deneme Düzenleyen']);
  });

  test('planlı duruş: açan defterden; defterden önce açılmış ve düzenlenmiş kayıtta açan boş kalır; düzenlenmemişse yazan açandır', async () => {
    const ekle = (ad: string) => kisiyle(acan, async (db) => (await db.tek<{ id: number }>(
      `INSERT INTO vardiya_planli_durus (baslik, kapsam, is_merkezi_id, baslangic, bitis, yazan_id)
       VALUES ($3, 'is-merkezi', $1, '2026-11-06T08:00:00Z', '2026-11-06T10:00:00Z', $2) RETURNING id`, [merkez, acan, ad]))!.id);
    const yeni = await ekle('Deneme bakım');
    const eski = await ekle('Deneme eski');
    const eskiAcik = await ekle('Deneme eski, düzenlenmemiş');
    const izi = async (id: number) => {
      const liste = await ortam!.vt.tx((db) => planliDurusListesi(db, planliDurusListeSorgusu.parse({})));
      return adlar(liste.satirlar.find((d) => d.id === id)!.iz);
    };
    assert.deepEqual(await izi(yeni), ['Deneme Açan', null]);
    for (const id of [yeni, eski]) {
      await kisiyle(duzenleyen, (db) => db.sorgu('UPDATE vardiya_planli_durus SET aktif = false, yazan_id = $2, yazildi = now(), surum = surum + 1 WHERE id = $1', [id, duzenleyen]));
    }
    await ortam!.sahip.sorgu('ALTER TABLE denetim_degisiklik DISABLE TRIGGER USER');
    await ortam!.sahip.sorgu("DELETE FROM denetim_degisiklik WHERE tablo = 'vardiya_planli_durus' AND anahtar IN (jsonb_build_object('id', $1::int), jsonb_build_object('id', $2::int))", [eski, eskiAcik]);
    assert.deepEqual(await izi(yeni), ['Deneme Açan', 'Deneme Düzenleyen']);
    assert.deepEqual(await izi(eski), [null, 'Deneme Düzenleyen']);
    assert.deepEqual(await izi(eskiAcik), ['Deneme Açan', null]);
  });
});
