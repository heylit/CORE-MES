import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import type { KayitIzi } from '#paylasilan/kayit-izi.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { araclar, demirbaslar, kontroller } from './servis.ts';

// 5047: filo, zimmet ve periyodik kontrol listelerinde açan satırdan, son düzenleyen değişiklik defterinden gelir. Kayıtlar uydurmadır.
describe('5047: idari işler listelerinde açan ve düzenleyen (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let acan = 0;
  let ikinci = 0;
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı.');
    return ortam;
  };
  const yaz = <T>(kisi: number, is: (db: Db) => Promise<T>): Promise<T> => o().vt.tx(async (db) => {
    await db.sorgu("SELECT set_config('tmiv2.kisi_id', $1, true)", [String(kisi)]);
    return is(db);
  });
  const LISTELER = {
    idari_isler_arac: { oku: araclar as (db: Db) => Promise<{ id: number; iz?: KayitIzi | undefined }[]>, ekle: "INSERT INTO idari_isler_arac (plaka, tur, sahiplik, olusturan_kisi_id) VALUES ('00 ORN 01', 'binek', 'sirket', $1) RETURNING id",
      sistem: "UPDATE idari_isler_arac SET km = 100, durum = 'gorevde' WHERE id = $1" },
    idari_isler_demirbas: { oku: demirbaslar as (db: Db) => Promise<{ id: number; iz?: KayitIzi | undefined }[]>, ekle: "INSERT INTO idari_isler_demirbas (tur, marka_model, olusturan_kisi_id) VALUES ('dizustu', 'ORN', $1) RETURNING id",
      sistem: "UPDATE idari_isler_demirbas SET durum = 'bakimda' WHERE id = $1" },
    idari_isler_kontrol: { oku: kontroller as (db: Db) => Promise<{ id: number; iz?: KayitIzi | undefined }[]>, ekle: "INSERT INTO idari_isler_kontrol (ad, tur, siklik_deger, siklik_birim, sonraki_tarih, olusturan_kisi_id) VALUES ('ORN kontrol', 'yasal', 1, 'ay', '2027-01-01', $1) RETURNING id",
      sistem: null },
  } as const;

  before(async () => {
    ortam = await testVeritabaniKur('idari_liste_izi');
    [acan, ikinci] = await ortam.vt.tx(async (db) => [
      await yoneticiOlustur(db, { ad: 'Örnek Açan', kullaniciAdi: 'idari-acan', parola: 'dogru-parola-1' }),
      await yoneticiOlustur(db, { ad: 'Örnek İkinci', kullaniciAdi: 'idari-ikinci', parola: 'dogru-parola-1' }),
    ]);
  });
  after(async () => { await ortam?.kaldir(); });

  for (const [tablo, l] of Object.entries(LISTELER)) {
    test(`${tablo}: elle düzenleyen yazılır; görev ya da zimmetin kendiliğinden değiştirdiği alan düzenleme sayılmaz`, async () => {
      const { id } = (await yaz(acan, (db) => db.tek<{ id: number }>(l.ekle, [acan])))!;
      const izi = async () => { const iz = (await o().vt.tx((db) => l.oku(db))).find((s) => s.id === id)?.iz; return [iz?.acan.ad, iz?.duzenleyen?.ad ?? null]; };
      assert.deepEqual(await izi(), ['Örnek Açan', null]);
      const { sistem } = l;
      if (sistem !== null) {
        await yaz(ikinci, (db) => db.sorgu(sistem, [id]));
        assert.deepEqual(await izi(), ['Örnek Açan', null]);
      }
      await yaz(ikinci, (db) => db.sorgu(`UPDATE ${tablo} SET aciklama = 'ORN' WHERE id = $1`, [id]));
      assert.deepEqual(await izi(), ['Örnek Açan', 'Örnek İkinci']);
    });
  }
});
