import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { z } from 'zod';
import { firmaListeSorgusu } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import { siralamaSayfalariniDene } from '#cekirdek/test-siralama.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { firmaAdSirasi } from './disari.ts';
import { firmalariListele } from './servis.ts';

// 4814 D2a: firma listesi her izinli sütunda sunucuda sıralanır; öteki modüller firma adının sırasını buradan alır.
describe('firma listesinin sıralaması (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  const idler: number[] = [];
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı.'); return ortam; };

  before(async () => {
    ortam = await testVeritabaniKur('mt_siralama');
    const kisi = await o().vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yazan', kullaniciAdi: 'firma-siralama', parola: 'dogru-parola-1' }));
    for (const [kod, ad, il, aktif, tur] of [['ORN-10', 'ORN Zımba', 'ORN Şehir', true, 'musteri'], ['ORN-2', 'ORN Çelik', null, false, 'ikisi'], ['ORN-1', 'ORN Cam', 'ORN Sahil', true, 'tedarikci']] as const) {
      idler.push((await o().sahip.tek<{ id: number }>(
        "INSERT INTO musteri_tedarikci_firma (kod, ad, tur, il, aktif, olusturan_id) VALUES ($1, $2, $6, $3, $4, $5) RETURNING id", [kod, ad, il, aktif, kisi, tur]))!.id);
    }
  });
  after(async () => { await ortam?.kaldir(); });

  const adlar = (s: z.input<typeof firmaListeSorgusu>) => o().vt.tx(async (db) => (await firmalariListele(db, firmaListeSorgusu.parse(s))).satirlar.map((f) => f.ad));

  test('ad Türkçe harf (sıralama verilmese de), kod doğal sayı sırasıyla; ili yazılmamış firma iki yönde de sonda', async () => {
    assert.deepEqual(await adlar({}), ['ORN Cam', 'ORN Çelik', 'ORN Zımba']);
    assert.deepEqual(await adlar({ sirala: 'kod' }), ['ORN Cam', 'ORN Çelik', 'ORN Zımba'], 'ORN-1, ORN-2, ORN-10');
    assert.deepEqual(await adlar({ sirala: 'tur' }), ['ORN Zımba', 'ORN Cam', 'ORN Çelik'], 'müşteri, tedarikçi, ikisi');
    assert.deepEqual(await adlar({ sirala: 'il' }), ['ORN Cam', 'ORN Zımba', 'ORN Çelik']);
    assert.deepEqual(await adlar({ sirala: 'il', yon: 'azalan' }), ['ORN Zımba', 'ORN Cam', 'ORN Çelik']);
  });

  test('MT-IZ-1 (5047): liste kaydı açanı ve son düzenleyeni verir; dokunulmamış firmada düzenleyen yoktur', async () => {
    const [zimba] = idler;
    const duzenleyen = await o().vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Düzenleyen', kullaniciAdi: 'firma-duzenleyen', parola: 'dogru-parola-1' }));
    await o().sahip.sorgu("UPDATE musteri_tedarikci_firma SET guncelleyen_id = $2, guncelleme = '2026-12-02T11:30:00+03:00' WHERE id = $1", [zimba, duzenleyen]);
    const satirlar = (await o().vt.tx((db) => firmalariListele(db, firmaListeSorgusu.parse({})))).satirlar;
    assert.deepEqual(satirlar.map((f) => [f.ad, f.iz?.acan.ad, f.iz?.duzenleyen]), [
      ['ORN Cam', 'Deneme Yazan', null], ['ORN Çelik', 'Deneme Yazan', null],
      ['ORN Zımba', 'Deneme Yazan', { ad: 'Deneme Düzenleyen', zaman: '2026-12-02T11:30:00+03:00' }],
    ]);
  });

  test('firma adı sırası pasif firmayı da taşır', async () => {
    const [zimba, celik, cam] = idler;
    assert.deepEqual(await o().vt.tx((db) => firmaAdSirasi(db)), [cam, celik, zimba]);
  });

  test('her izinli alan iki yönde sayfalanınca satır yinelenmez ve kaybolmaz', async () => {
    await siralamaSayfalariniDene(firmaListeSorgusu.shape.sirala.unwrap().options, idler,
      (s) => o().vt.tx((db) => firmalariListele(db, firmaListeSorgusu.parse(s))));
  });
});
