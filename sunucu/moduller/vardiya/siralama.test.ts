import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { siralamaSayfalariniDene } from '#cekirdek/test-siralama.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { planliDurusListeSorgusu } from '#paylasilan/sozlesme/vardiya.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { planliDurusListesi } from './servis.ts';

describe('planlı duruş listesinin sıralaması (4814, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı.'); return ortam; };
  before(async () => { ortam = await testVeritabaniKur('vardiya_siralama'); });
  after(async () => { await ortam?.kaldir(); });

  test('başlık Türkçe, neden ekrandaki kod ve adıyla, tekrar ve durum tanım sırasıyla; nedeni olmayan sonda', async () => {
    const kisi = await o().vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yazan', kullaniciAdi: 'vs-yazan', parola: 'dogru-parola-1' }));
    const neden = async (kod: string, sira: number) => (await o().sahip.tek<{ id: number }>(
      "INSERT INTO durus_nedeni (kod, ad, kategori, sira) VALUES ($1, 'Deneme nedeni', 'planli', $2) RETURNING id", [kod, sira]))!.id;
    // Nedenin kendi sırası (sira) koddan farklıdır: dizilen ekrandaki yazıdır.
    const [on, iki] = [await neden('ORN-10', 901), await neden('ORN-2', 902)];
    const id: number[] = [];
    for (const [baslik, nedenId, gun, tekrar, gunler, aktif] of [
      ['Zemin temizliği', on, '02', 'haftalik', [1], true], ['Çay molası', iki, '03', 'yok', [], false], ['Isınma', null, '01', 'gunluk', [], true],
    ] as const) {
      id.push((await o().sahip.tek<{ id: number }>(
        `INSERT INTO vardiya_planli_durus (baslik, durus_nedeni_id, kapsam, baslangic, bitis, tekrar, gunler, aktif, yazan_id)
         VALUES ($1, $2, 'tesis', $3::timestamptz, $3::timestamptz + interval '1 hour', $4, $5, $6, $7) RETURNING id`,
        [baslik, nedenId, `2026-01-${gun}T08:00:00Z`, tekrar, gunler, aktif, kisi]))!.id);
    }
    const oku = (s: Record<string, unknown>) => o().vt.tx((db) => planliDurusListesi(db, planliDurusListeSorgusu.parse(s)));
    const sira = async (s: Record<string, unknown>) => (await oku(s)).satirlar.map((x) => id.indexOf(x.id));
    assert.deepEqual(await sira({}), [1, 0, 2]);
    assert.deepEqual(await sira({ sirala: 'baslangic' }), [2, 0, 1]);
    assert.deepEqual(await sira({ sirala: 'baslik' }), [1, 2, 0]);
    assert.deepEqual(await sira({ sirala: 'neden' }), [1, 0, 2]);
    assert.deepEqual(await sira({ sirala: 'neden', yon: 'azalan' }), [0, 1, 2]);
    assert.deepEqual(await sira({ sirala: 'tekrar' }), [1, 2, 0]);
    assert.deepEqual(await sira({ sirala: 'durum' }), [0, 2, 1]);
    assert.deepEqual(await sira({ sirala: 'neden', yalnizAktif: 'true' }), [0, 2]);
    await siralamaSayfalariniDene(planliDurusListeSorgusu.shape.sirala.unwrap().options, id, oku);
  });
});
