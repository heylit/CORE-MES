import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { siralamaSayfalariniDene } from '#cekirdek/test-siralama.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import {
  alarmlarSorgusu, ambarHareketleriSorgusu, duruslarSorgusu, fireHareketleriSorgusu, isEmriDurumlariSorgusu, kaliteOlcumleriSorgusu,
} from '#paylasilan/sozlesme/smartes.ts';
import { alarmlar, ambarHareketleri, duruslar, fireHareketleri, isEmriDurumlari, kaliteOlcumleri } from './servis.ts';

type Oku = (db: Db, sorgu: Record<string, unknown>) => Promise<{ satirlar: { smartesId: number }[] }>;
interface Liste { ad: string; tablo: string; alanlar: readonly string[]; oku: Oku; satirlar: Record<string, unknown>[]; varsayilan: number[]; beklenen: Record<string, number[]> }

// Üçüncü kayıtta her alan boştur (SmartES göndermeyebilir): iki yönde de sondadır. Birinci en yeni okunan ve en yeni başlayandır.
const LISTELER: readonly Liste[] = [
  {
    ad: 'üretim sayıları', tablo: 'smartes_is_emri_durumu', alanlar: isEmriDurumlariSorgusu.shape.sirala.unwrap().options, oku: (db, s) => isEmriDurumlari(db, isEmriDurumlariSorgusu.parse(s)),
    satirlar: [
      { is_emri_no: 'ORN-10', istasyon_kodu: 'IST-2', makine_kodu: 'MK-1', operasyon_kodu: 'Çapak', saglam: 9, red: 1, baslangic: '2026-01-03T00:00:00Z' },
      { is_emri_no: 'ORN-2', istasyon_kodu: 'IST-2', makine_kodu: 'MK-10', operasyon_kodu: 'Delik', saglam: 10, red: 0, baslangic: '2026-01-01T00:00:00Z' },
    ],
    varsayilan: [1, 2, 3], beklenen: { isEmriNo: [2, 1, 3], yer: [1, 2, 3], operasyon: [1, 2, 3], saglam: [1, 2, 3], red: [2, 1, 3], zaman: [2, 1, 3] },
  },
  {
    ad: 'duruşlar', tablo: 'smartes_durus', alanlar: duruslarSorgusu.shape.sirala.unwrap().options, oku: (db, s) => duruslar(db, duruslarSorgusu.parse(s)),
    satirlar: [
      { makine_kodu: 'MK-10', neden_kodu: 'Zımba', is_emri_no: 'ORN-2', baslangic: '2026-01-03T00:00:00Z', bitis: '2026-01-04T00:00:00Z' },
      { makine_kodu: 'MK-2', neden_kodu: 'Çelik', is_emri_no: 'ORN-10', baslangic: '2026-01-01T00:00:00Z', bitis: '2026-01-05T00:00:00Z' },
    ],
    varsayilan: [1, 2, 3], beklenen: { makine: [2, 1, 3], neden: [2, 1, 3], isEmriNo: [1, 2, 3], baslangic: [2, 1, 3], bitis: [1, 2, 3] },
  },
  {
    ad: 'alarmlar', tablo: 'smartes_alarm', alanlar: alarmlarSorgusu.shape.sirala.unwrap().options, oku: (db, s) => alarmlar(db, alarmlarSorgusu.parse(s)),
    satirlar: [
      { makine_kodu: 'MK-10', alarm_kodu: 'A2', aciklama: 'Zımba', baslangic: '2026-01-03T00:00:00Z', bitis: '2026-01-04T00:00:00Z' },
      { makine_kodu: 'MK-2', alarm_kodu: 'A10', aciklama: 'Çelik', baslangic: '2026-01-01T00:00:00Z', bitis: '2026-01-05T00:00:00Z' },
    ],
    varsayilan: [1, 2, 3], beklenen: { makine: [2, 1, 3], kod: [1, 2, 3], aciklama: [2, 1, 3], baslangic: [2, 1, 3], bitis: [1, 2, 3] },
  },
  {
    ad: 'fire', tablo: 'smartes_red', alanlar: fireHareketleriSorgusu.shape.sirala.unwrap().options, oku: (db, s) => fireHareketleri(db, fireHareketleriSorgusu.parse(s)),
    satirlar: [
      { is_emri_no: 'ORN-10', istasyon_kodu: 'IST-10', makine_kodu: 'MK-1', neden: null, neden_kodu: 'Zımba', adet: 9, zaman: '2026-01-03T00:00:00Z' },
      { is_emri_no: 'ORN-2', istasyon_kodu: 'IST-2', makine_kodu: 'MK-1', neden: 'Çapak', neden_kodu: 'Zor', adet: 10, zaman: '2026-01-01T00:00:00Z' },
    ],
    varsayilan: [1, 2, 3], beklenen: { isEmriNo: [2, 1, 3], yer: [2, 1, 3], neden: [2, 1, 3], adet: [1, 2, 3], zaman: [2, 1, 3] },
  },
  {
    ad: 'ambar', tablo: 'smartes_ambar_hareketi', alanlar: ambarHareketleriSorgusu.shape.sirala.unwrap().options, oku: (db, s) => ambarHareketleri(db, ambarHareketleriSorgusu.parse(s)),
    satirlar: [
      { is_emri_no: 'ORN-10', stok_no: 'STK-2', ambar_kodu: 'A10', hareket_turu: 'Çıkış', miktar: '9.5', zaman: '2026-01-03T00:00:00Z' },
      { is_emri_no: 'ORN-2', stok_no: 'STK-10', ambar_kodu: 'A2', hareket_turu: 'Giriş', miktar: '10', zaman: '2026-01-01T00:00:00Z' },
    ],
    varsayilan: [1, 2, 3], beklenen: { isEmriNo: [2, 1, 3], stokNo: [1, 2, 3], ambar: [2, 1, 3], tur: [1, 2, 3], miktar: [1, 2, 3], zaman: [2, 1, 3] },
  },
  {
    ad: 'kalite', tablo: 'smartes_kalite_kontrol', alanlar: kaliteOlcumleriSorgusu.shape.sirala.unwrap().options, oku: (db, s) => kaliteOlcumleri(db, kaliteOlcumleriSorgusu.parse(s)),
    satirlar: [
      { is_emri_no: 'ORN-10', istasyon_kodu: null, makine_kodu: 'MK-1', olcum_adi: 'Çap', sonuc: 'Uygun', zaman: '2026-01-03T00:00:00Z' },
      { is_emri_no: 'ORN-2', istasyon_kodu: 'IST-2', makine_kodu: null, olcum_adi: 'Derinlik', sonuc: 'Şartlı', zaman: '2026-01-01T00:00:00Z' },
    ],
    varsayilan: [1, 2, 3], beklenen: { isEmriNo: [2, 1, 3], yer: [2, 1, 3], olcum: [1, 2, 3], sonuc: [2, 1, 3], zaman: [2, 1, 3] },
  },
];

describe('SmartES listelerinin sıralaması (4814, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı.'); return ortam; };
  before(async () => {
    ortam = await testVeritabaniKur('smartes_siralama');
    for (const l of LISTELER) {
      for (const [i, satir] of [...l.satirlar, {}].entries()) {
        const s = { smartes_id: i + 1, ham: '{}', ilk_okuma: '2026-01-01T00:00:00Z', son_okuma: `2026-02-0${String(5 - i)}T00:00:00Z`, ...satir };
        await o().sahip.sorgu(`INSERT INTO ${l.tablo} (${Object.keys(s).join(', ')}) VALUES (${Object.keys(s).map((_, n) => `$${String(n + 1)}`).join(', ')})`, Object.values(s));
      }
    }
  });
  after(async () => { await ortam?.kaldir(); });

  for (const l of LISTELER) {
    test(`${l.ad}: her sütun kendi türüyle dizilir, boş değer iki yönde de sonda; sıra istenmezse en yeni üstte`, async () => {
      const idler = (s: Record<string, unknown>) => o().vt.tx(async (db) => (await l.oku(db, s)).satirlar.map((x) => x.smartesId));
      assert.deepEqual(await idler({}), l.varsayilan);
      assert.deepEqual(Object.keys(l.beklenen).sort(), [...l.alanlar].sort(), 'beklenen sıra her izinli alan için yazılır');
      for (const [alan, sira] of Object.entries(l.beklenen)) {
        assert.deepEqual(await idler({ sirala: alan }), sira, alan);
        assert.deepEqual(await idler({ sirala: alan, yon: 'azalan' }), [sira[1], sira[0], 3], `${alan} azalan`);
      }
      await siralamaSayfalariniDene(l.alanlar, [1, 2, 3], (s) => o().vt.tx(async (db) => ({ satirlar: (await l.oku(db, s)).satirlar.map((x) => ({ id: x.smartesId })) })));
    });
  }
});
