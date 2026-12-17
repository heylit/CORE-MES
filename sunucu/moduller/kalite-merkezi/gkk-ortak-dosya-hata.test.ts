import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { gkkOrtakDosyayaYazmayiDene } from './gkk-ortak-dosya.ts';

// 4589 (Test bakışı notu, D6'da kapandı): kayıt noktası hiç açılamazsa (dış catch kolu) GKK ucu düşmez; form yazılmadı döner, denetim eki
// eklenmez ve açılamayan satırı yazılmaya çalışılmaz (GKK kaydı da okunamaz). Kayıt noktası okuma transaction'ında açılamaz.
describe('4589 GKK formu Ortak Dosyalar: kayıt noktası açılamazsa (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  before(async () => { ortam = await testVeritabaniKur('km_gkk_ortak_dosya_hata'); });
  after(async () => { await ortam?.kaldir(); });

  test('dış catch: hata fırlatmaz, kaydedildi false, denetim eki boş', async () => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).');
    const k = { id: 1, ad: 'ORN Kaliteci', islemler: ['kalite-merkezi.giris'] } as Kullanici;
    const ekler: unknown[] = [];
    const sonuc = await ortam.vt.okumaTx((db) => gkkOrtakDosyayaYazmayiDene(db, k, 1, (s) => { ekler.push(...s); }));
    assert.deepEqual(sonuc, { kaydedildi: false });
    assert.deepEqual(ekler, []);
  });
});
