import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { degerlendirmeBaslat, type DegerlendirmeGirdisi } from './degerlendirme.ts';
import { HESAP_SURESI_MS, hesapSuresiMs, KUYRUK_DOLU, sureDoldu } from './hesap-suresi.ts';
import { sunucuPlanCozucusu } from './plan-cozucusu.ts';
import type { PlanMotoruIstegi, PlanMotoruOturumu } from './servis.ts';

// 4299 a: plan hesaplarının süre sınırı Sistem Ayarları'ndan (plan.hesap-suresi-sn) okunur; satır yoksa 120 sn. Veritabanı yerine yalnız
// ayar satırını veren sahte bağlantı; hesap iş parçacığı açılmaz. Veriler uydurmadır.
const ayarli = (deger: number | null): Db & { okunan: unknown[] } => {
  const okunan: unknown[] = [];
  return {
    okunan,
    tek: (async (sql: string, p?: unknown[]) => {
      okunan.push(p?.[0]);
      if (!sql.includes('FROM ayar')) throw new Error(`beklenmeyen sorgu: ${sql}`);
      return deger === null ? null : { deger };
    }) as Db['tek'],
    sorgu: (async (sql: string) => { throw new Error(`beklenmeyen sorgu: ${sql}`); }) as Db['sorgu'],
  };
};
const kullanici: Kullanici = { id: 42990, ad: 'Deneme', islemler: ['plan.planlama-oku'] };

describe('4299 plan hesap süresi (birim)', () => {
  test('HY-01: ayar satırı yoksa süre 120 sn; satır varsa onun saniyesi', async () => {
    assert.equal(HESAP_SURESI_MS, 120_000);
    const bos = ayarli(null);
    assert.equal(await hesapSuresiMs(bos), 120_000);
    assert.deepEqual(bos.okunan, ['plan.hesap-suresi-sn']);
    assert.equal(await hesapSuresiMs(ayarli(300)), 300_000);
  });

  test('HY-02: değerlendirme ayarın süresiyle başlar; başlatma cevabı süreyi ekrana verir', async () => {
    let giden: number | undefined;
    const yap = (_g: DegerlendirmeGirdisi, _s?: number, sureMs?: number) => { giden = sureMs; return Promise.resolve(null); };
    const okunmus = { surum: 3, girdi: { calisma: {}, kayit: null, kaynak: null as never } };
    const r = await degerlendirmeBaslat(ayarli(45), kullanici, { surum: 3, istek: { tur: 'plan-kur' } }, Date.now(), yap, null, okunmus);
    assert.equal(giden, 45_000);
    assert.equal(r.sureSn, 45);
    // Aynı kişinin işi sonuçlanınca ikinci başlatma varsayılan süreyle koşar.
    await new Promise((coz) => setImmediate(coz));
    const r2 = await degerlendirmeBaslat(ayarli(null), kullanici, { surum: 3, istek: { tur: 'plan-kur' } }, Date.now(), yap, null, okunmus);
    assert.deepEqual([giden, r2.sureSn], [120_000, 120]);
  });

  test('HY-03: sunucunun kuyruk turu ayarı oturumda bir kez okur ve sınırı ayarın süresinden kurar', async () => {
    const db = ayarli(200);
    const oturum: PlanMotoruOturumu = { girdi: { anahtar: '0|null', deger: { calisma: null, kayit: null, kaynak: null } } };
    const istek: PlanMotoruIstegi = { kip: 'sabit', simdi: new Date(0), kuyruklar: [], sabitler: [], calisanlar: [], taslakId: null, oturum };
    const once = Date.now();
    await sunucuPlanCozucusu(db, istek).catch(() => undefined);
    const sonra = Date.now();
    assert.ok(oturum.sonAn! >= once + 200_000 && oturum.sonAn! <= sonra + 200_000, String(oturum.sonAn));
    await sunucuPlanCozucusu(db, istek).catch(() => undefined);
    assert.deepEqual(db.okunan, ['plan.hesap-suresi-sn'], 'ikinci tur ayarı yeniden okumaz');
  });

  test('HY-04: iletiler ayarın saniyesini ve ne yapılacağını söyler', () => {
    assert.equal(sureDoldu(30_000), "Plan hesabı 30 sn'de bitmedi. Kısıtları azaltın ya da Sistem Ayarları'nda Plan hesap süresini artırın.");
    assert.equal(KUYRUK_DOLU, 'Başka bir plan hesabı sürüyor; o bitince yeniden deneyin.');
  });
});
