import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import type { KayitIzi } from '#paylasilan/kayit-izi.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { aracEkle, aracGuncelle, araclariListele, noktaEkle, noktaGuncelle, noktalariListele } from './servis.ts';

// 5047: nokta ve araç listesinde açan ve son düzenleyen değişiklik defterinden gelir. Kayıtlar uydurmadır.
describe('5047: sevkiyat nokta ve araç listesinin izi (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let acan = 0;
  let ikinci = 0;
  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı.');
    return ortam.vt;
  };
  const yaz = <T>(kisi: number, is: (db: Db) => Promise<T>): Promise<T> => vt().tx(async (db) => {
    await db.sorgu("SELECT set_config('tmiv2.kisi_id', $1, true)", [String(kisi)]);
    return is(db);
  });
  const adlar = (iz: KayitIzi | undefined) => [iz?.acan.ad ?? null, iz?.duzenleyen?.ad ?? null];

  before(async () => {
    ortam = await testVeritabaniKur('sevkiyat_liste_izi');
    [acan, ikinci] = await ortam.vt.tx(async (db) => [
      await yoneticiOlustur(db, { ad: 'Örnek Açan', kullaniciAdi: 'svk-acan', parola: 'dogru-parola-1' }),
      await yoneticiOlustur(db, { ad: 'Örnek İkinci', kullaniciAdi: 'svk-ikinci', parola: 'dogru-parola-1' }),
    ]);
  });
  after(async () => { await ortam?.kaldir(); });

  test('nokta: açan ve düzenleyen; deftere bağlanmadan önceki noktada açan boş', async () => {
    const govde = { ad: 'ORN Nokta', tur: 'diger' as const, enlem: 39.95, boylam: 32.8, adres: null, durakSuresiDakika: 10, firmaId: null, adresId: null };
    const n = await yaz(acan, (db) => noktaEkle(db, govde));
    const izi = async (id: number) => adlar((await vt().tx((db) => noktalariListele(db))).noktalar.find((x) => x.id === id)?.iz);
    assert.deepEqual(await izi(n.id), ['Örnek Açan', null]);
    await yaz(ikinci, (db) => noktaGuncelle(db, n.id, { ...govde, durakSuresiDakika: 15, surum: n.surum }));
    assert.deepEqual(await izi(n.id), ['Örnek Açan', 'Örnek İkinci']);
    await ortam!.sahip.sorgu('ALTER TABLE sevkiyat_noktasi DISABLE TRIGGER sevkiyat_noktasi_degisiklik');
    const eski = await yaz(acan, (db) => noktaEkle(db, { ...govde, ad: 'ORN Eski nokta' }));
    await ortam!.sahip.sorgu('ALTER TABLE sevkiyat_noktasi ENABLE TRIGGER sevkiyat_noktasi_degisiklik');
    assert.deepEqual(await izi(eski.id), [null, null]);
  });

  test('araç: yalnız maliyet oranı değişse de düzenleyen yazılır, rakam deftere girmez', async () => {
    const govde = {
      ad: 'ORN Araç', tur: 'kamyonet' as const, plaka: null, kapasiteKilogram: 1000, kapasitePalet: 2, musaitBaslangic: '08:00', musaitBitis: '17:00',
      kilometreMaliyeti: 5, saatMaliyeti: null, gunlukMaliyet: null,
    };
    const a = await yaz(acan, (db) => aracEkle(db, govde));
    const izi = async () => adlar((await vt().tx((db) => araclariListele(db))).find((x) => x.id === a.id)?.iz);
    assert.deepEqual(await izi(), ['Örnek Açan', null]);
    await yaz(ikinci, (db) => aracGuncelle(db, a.id, { ...govde, kilometreMaliyeti: 7, surum: a.surum }));
    assert.deepEqual(await izi(), ['Örnek Açan', 'Örnek İkinci']);
    const defter = await ortam!.sahip.sorgu<{ alanlar: Record<string, unknown> }>("SELECT alanlar FROM denetim_degisiklik WHERE tablo = 'sevkiyat_araci'");
    assert.equal(defter.length, 2);
    assert.deepEqual(defter.flatMap((d) => Object.keys(d.alanlar)).filter((k) => k.includes('maliyet')), []);
  });
});
