import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';

// 4277: SmartES sayımının doğrudan yazımı. Kuyruk satırı doğduğu kipi taşır; onay kipinde doğan satır kendiliğinden yazılmaz.
describe('4277 SmartES doğrudan sayım (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let kisiId = 0;
  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };

  before(async () => {
    ortam = await testVeritabaniKur('smdog');
    kisiId = await vt().tx((db) => yoneticiOlustur(db, { ad: 'Deneme Dogrudan', kullaniciAdi: 'sd-yonetici', parola: 'dogru-parola-1' }));
    await vt().sorgu(
      `INSERT INTO smartes_is_emri_durumu (smartes_id, is_emri_no, saglam, red, baslangic, ham, ilk_okuma, son_okuma)
       VALUES (9101, 'ORN-UE-1-10', 10, 0, '2026-12-01T08:00:00Z', '{}', '2026-12-01T08:05:00Z', '2026-12-01T08:05:00Z')`);
  });
  after(async () => { await ortam?.kaldir(); });

  const ekle = (alanlar: Record<string, unknown>) => {
    const tam: Record<string, unknown> = { smartes_id: 9101, tur: 'saglam', adet: 10, duzeltme: false, olusma: '2026-12-01T08:05:00Z', ...alanlar };
    const adlar = Object.keys(tam);
    return vt().tek<{ id: number }>(
      `INSERT INTO smartes_adet_onayi (${adlar.join(', ')}) VALUES (${adlar.map((_, i) => `$${String(i + 1)}`).join(', ')}) RETURNING id::int AS id`,
      Object.values(tam));
  };
  const kisitla = async (alanlar: Record<string, unknown>, kisit: string) => {
    await assert.rejects(ekle(alanlar), (h: { constraint?: string }) => h.constraint === kisit, kisit);
  };

  test('4277 D1: eski satır onay kipinde doğar; doğrudan satır yazılır, hata ve bekleme taşır', async () => {
    const eski = await ekle({});
    assert.deepEqual(
      await vt().tek('SELECT dogrudan, durum, bekleme, hata, kaynak_ani, smartes_kullanici, kisi_kaynagi, deneme_zamani, deneme_sayisi FROM smartes_adet_onayi WHERE id = $1', [eski?.id]),
      { dogrudan: false, durum: 'bekliyor', bekleme: null, hata: null, kaynak_ani: null, smartes_kullanici: null, kisi_kaynagi: null, deneme_zamani: null, deneme_sayisi: 0 });

    const zaman = '2026-12-01T08:06:00Z';
    assert.ok(await ekle({ dogrudan: true, durum: 'yazildi', karar_veren_kisi_id: kisiId, karar_zamani: zaman, kaynak_ani: '2026-12-01T07:59:00Z', smartes_kullanici: 'ORN-OP1' }));
    assert.ok(await ekle({ dogrudan: true, durum: 'hata', hata: 'Adım çalışmıyor.', deneme_zamani: zaman, deneme_sayisi: 3 }));
    assert.ok(await ekle({ dogrudan: true, durum: 'hata', hata: 'x'.repeat(2000) }));
    for (const bekleme of ['kisi-eslenmedi', 'fire-eslenmedi', 'eksi-fark']) assert.ok(await ekle({ dogrudan: true, bekleme }));
    // Doğrudan satır kip değişince elle onaylanabilir ya da reddedilebilir.
    assert.ok(await ekle({ dogrudan: true, durum: 'onaylandi', karar_veren_kisi_id: kisiId, karar_zamani: zaman }));
    assert.ok(await ekle({ dogrudan: true, durum: 'reddedildi', karar_veren_kisi_id: kisiId, karar_zamani: zaman, red_nedeni: 'Sayaç sıfırlandı' }));
  });

  test('4277 D1 (ret): onay kipindeki satır kendiliğinden yazılmaz; hata, bekleme ve kişi bütünlüğü kısıtla tutulur', async () => {
    const zaman = '2026-12-01T08:06:00Z';
    await kisitla({ durum: 'yazildi', karar_veren_kisi_id: kisiId, karar_zamani: zaman }, 'smartes_adet_onayi_dogrudan_durumu');
    await kisitla({ durum: 'hata', hata: 'Adım çalışmıyor.' }, 'smartes_adet_onayi_dogrudan_durumu');
    await kisitla({ dogrudan: true, durum: 'yazildi' }, 'smartes_adet_onayi_karar_butun');
    await kisitla({ dogrudan: true, durum: 'hata', hata: 'X', karar_veren_kisi_id: kisiId, karar_zamani: zaman }, 'smartes_adet_onayi_karar_butun');
    await kisitla({ dogrudan: true, durum: 'hata' }, 'smartes_adet_onayi_hata_butun');
    await kisitla({ dogrudan: true, hata: 'Adım çalışmıyor.' }, 'smartes_adet_onayi_hata_butun');
    await kisitla({ dogrudan: true, hata: ' ' }, 'smartes_adet_onayi_hata');
    await kisitla({ dogrudan: true, durum: 'hata', hata: 'x'.repeat(2001) }, 'smartes_adet_onayi_hata');
    await kisitla({ dogrudan: true, durum: 'yazildi', karar_veren_kisi_id: kisiId }, 'smartes_adet_onayi_karar_butun');
    await kisitla({ dogrudan: true, bekleme: 'baska' }, 'smartes_adet_onayi_bekleme');
    await kisitla({ dogrudan: true, durum: 'hata', hata: 'X', bekleme: 'kisi-eslenmedi' }, 'smartes_adet_onayi_bekleme_durumu');
    await kisitla({ dogrudan: true, durum: 'baska' }, 'smartes_adet_onayi_durum');
    await kisitla({ dogrudan: true, deneme_sayisi: -1 }, 'smartes_adet_onayi_deneme_sayisi');
    await kisitla({ dogrudan: true, kisi_kaynagi: 0 }, 'smartes_adet_onayi_kisi_kaynagi');
    await kisitla({ dogrudan: true, smartes_kullanici: 'x'.repeat(201) }, 'smartes_adet_onayi_smartes_kullanici');
  });
});
