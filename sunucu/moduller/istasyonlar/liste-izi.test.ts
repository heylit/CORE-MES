import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import type { KayitIzi } from '#paylasilan/kayit-izi.ts';
import { ekipKayitlari, isMerkeziKayitlari, istasyonKayitlari, makineKayitlari, operasyonTipiKayitlari } from './servis.ts';
import { makineDurumuYaz, planAyariYaz } from './sorgular.ts';

describe('5047: istasyon listesinde açan ve düzenleyen (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let acan = 0;
  let duzenleyen = 0;
  let planci = 0;
  let merkez = 0;
  const kisiyle = <T>(kisi: number, is: (db: Db) => Promise<T>): Promise<T> =>
    ortam!.vt.tx(async (db) => {
      await db.sorgu("SELECT set_config('tmiv2.kisi_id', $1, true)", [String(kisi)]);
      return is(db);
    });
  const ekle = (kod: string) => kisiyle(acan, async (db) =>
    (await db.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ($1, 'Deneme', $2) RETURNING id", [kod, merkez]))!.id);
  const adlandir = (kisi: number, id: number, ad: string) => kisiyle(kisi, (db) => db.sorgu('UPDATE istasyon SET ad = $2 WHERE id = $1', [id, ad]));
  const planla = (id: number, verimYuzde: number) => kisiyle(planci, (db) => planAyariYaz(db, id, { verimYuzde, operatorIhtiyaci: 1, surum: null }, planci));
  const izi = async (id: number) => {
    const iz = (await ortam!.vt.tx((db) => istasyonKayitlari(db, true))).find((i) => i.id === id)!.iz;
    return [iz?.acan.ad ?? null, iz?.duzenleyen?.ad ?? null];
  };

  before(async () => {
    ortam = await testVeritabaniKur('istasyon_liste_izi');
    const kisi = (ad: string, kullaniciAdi: string) => ortam!.vt.tx((db) => yoneticiOlustur(db, { ad, kullaniciAdi, parola: 'dogru-parola-1' }));
    acan = await kisi('Deneme Açan', 'ist-acan');
    duzenleyen = await kisi('Deneme Düzenleyen', 'ist-duzenleyen');
    planci = await kisi('Deneme Plancı', 'ist-planci');
    merkez = (await ortam.sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('ILI', 'Deneme') RETURNING id"))!.id;
  });
  after(async () => { await ortam?.kaldir(); });

  test('açan ve son düzenleyen defterden gelir; dokunulmamış istasyonda düzenleyen boştur', async () => {
    const id = await ekle('ORN-I1');
    assert.deepEqual(await izi(id), ['Deneme Açan', null]);
    await adlandir(duzenleyen, id, 'Deneme iki');
    assert.deepEqual(await izi(id), ['Deneme Açan', 'Deneme Düzenleyen']);
  });

  test('verim ya da operatör ihtiyacını değiştiren de düzenleyendir; hangisi daha yeniyse o yazar', async () => {
    const id = await ekle('ORN-I2');
    await planla(id, 90);
    assert.deepEqual(await izi(id), ['Deneme Açan', 'Deneme Plancı']);
    await adlandir(duzenleyen, id, 'Deneme iki');
    assert.deepEqual(await izi(id), ['Deneme Açan', 'Deneme Düzenleyen']);
    await planla(id, 80);
    assert.deepEqual(await izi(id), ['Deneme Açan', 'Deneme Plancı']);
  });

  test('defterden önce açılmış istasyonda açan boş kalır, uydurulmaz', async () => {
    const id = await ekle('ORN-I3');
    await ortam!.sahip.sorgu('ALTER TABLE denetim_degisiklik DISABLE TRIGGER USER');
    await ortam!.sahip.sorgu("DELETE FROM denetim_degisiklik WHERE tablo = 'istasyon' AND anahtar = jsonb_build_object('id', $1::int)", [id]);
    assert.deepEqual(await izi(id), [null, null]);
  });

  // Dördünde de satır kişi tutmaz; göç 20261225014500 eklemeyi ve güncellemeyi deftere bağlar.
  const listeler: Record<string, { tablo: string; kayitlar: (db: Db) => Promise<{ id: number; iz?: KayitIzi | undefined }[]>; sutunlar?: string; degerler?: string }> = {
    'iş merkezi': { tablo: 'is_merkezi', kayitlar: (db) => isMerkeziKayitlari(db, true) },
    makine: { tablo: 'makine', kayitlar: (db) => makineKayitlari(db, { pasiflerDahil: true, istasyonId: null }) },
    ekip: { tablo: 'ekip', kayitlar: (db) => ekipKayitlari(db, true) },
    'operasyon tipi': { tablo: 'istasyonlar_operasyon_tipi', kayitlar: (db) => operasyonTipiKayitlari(db, true), sutunlar: ', grup', degerler: ", 'TAL'" },
  };
  const listeIzi = async (liste: (typeof listeler)[string], id: number) => {
    const iz = (await ortam!.vt.tx(liste.kayitlar)).find((k) => k.id === id)!.iz;
    return [iz?.acan.ad ?? null, iz?.duzenleyen?.ad ?? null];
  };
  const listeyeEkle = ({ tablo, sutunlar = '', degerler = '' }: (typeof listeler)[string], kod: string) => kisiyle(acan, async (db) =>
    (await db.tek<{ id: number }>(`INSERT INTO ${tablo} (kod, ad${sutunlar}) VALUES ($1, 'Deneme'${degerler}) RETURNING id`, [kod]))!.id);

  for (const [ad, liste] of Object.entries(listeler)) {
    test(`${ad} listesinde açan eklemeden, düzenleyen son güncellemeden gelir`, async () => {
      const id = await listeyeEkle(liste, 'ORN-L1');
      assert.deepEqual(await listeIzi(liste, id), ['Deneme Açan', null]);
      await kisiyle(duzenleyen, (db) => db.sorgu(`UPDATE ${liste.tablo} SET ad = 'Deneme iki' WHERE id = $1`, [id]));
      assert.deepEqual(await listeIzi(liste, id), ['Deneme Açan', 'Deneme Düzenleyen']);
    });
  }

  test('makineyi arızaya almak düzenleme sayılmaz', async () => {
    const id = await listeyeEkle(listeler.makine!, 'ORN-L2');
    await kisiyle(planci, (db) => makineDurumuYaz(db, id, { durum: 'ariza', aciklama: null, surum: null }, planci));
    assert.deepEqual(await listeIzi(listeler.makine!, id), ['Deneme Açan', null]);
  });
});
