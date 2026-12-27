// 5104 D6: aracın verilen gün başka işe verilip verilemeyeceği. Gün ve bugün elle verilir; gerçek saat kullanılmaz.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { aracSecenekleri, aracUygunluklari } from './disari.ts';
import { aracEngeli } from './kurallar.ts';

const BUGUN = '2026-05-10';
let ortam: TestVeritabani, kisi = 0;
before(async () => {
  ortam = await testVeritabaniKur('idari_arac_uygunlugu');
  kisi = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN Kişi', kullaniciAdi: 'orn-uygunluk', parola: 'dogru-parola-1' }));
});
after(() => ortam.kaldir());

const aracAc = async (plaka: string, ek: { muayene?: string; km?: number; bakim?: number } = {}) => (await ortam.sahip.tek<{ id: number }>(
  `INSERT INTO idari_isler_arac (plaka, tur, sahiplik, marka_model, km, sonraki_bakim_km, muayene_tarihi, olusturan_kisi_id) VALUES ($1, 'kamyonet', 'sirket', 'ORN marka', $3, $4, $5, $2) RETURNING id`,
  [plaka, kisi, ek.km ?? null, ek.bakim ?? null, ek.muayene ?? null]))!.id;
const gorevAc = (aracId: number, durum: string, tarih: string, donus: string) => {
  const cikti = ['yolda', 'tamamlandi'].includes(durum), kapali = durum === 'tamamlandi';
  return ortam.sahip.sorgu(
    `INSERT INTO idari_isler_arac_gorevi (talep_eden_kisi_id, amac, varis, tarih, donus_tarihi, durum, arac_id, onaylayan_kisi_id, onay, cikis_km, cikis, donus_km, donus, kapatan_kisi_id, kapanma)
     VALUES ($1, 'ORN amaç', 'ORN yer', $3, $4, $5, $2, $1, '2026-05-01T06:00:00Z', $6, $7, $8, $9, $10, $9)`,
    [kisi, aracId, tarih, donus, durum, cikti ? 10 : null, cikti ? '2026-05-01T06:00:00Z' : null, kapali ? 20 : null, kapali ? '2026-05-02T06:00:00Z' : null, kapali ? kisi : null]);
};
const engel = async (aracId: number, gun: string) => (await ortam.vt.tx((db) => aracUygunluklari(db, [aracId], gun, BUGUN))).get(aracId)?.engel;

test('araç engeli: hâl başına bir satır; geçmiş gün engel taşımaz', () => {
  const satirlar: [Parameters<typeof aracEngeli>, ReturnType<typeof aracEngeli>][] = [
    [['musait', false, BUGUN, BUGUN], null], [['musait', true, BUGUN, BUGUN], 'gorevde'],
    [['serviste', false, BUGUN, BUGUN], 'serviste'], [['serviste', false, '2026-05-20', BUGUN], 'serviste'], [['serviste', true, '2026-05-09', BUGUN], null],
    [['pasif', false, '2026-05-20', BUGUN], 'pasif'], [['pasif', false, '2026-05-09', BUGUN], null],
    [['gorevde', false, BUGUN, BUGUN], 'gorevde'], [['gorevde', false, '2026-05-11', BUGUN], null], [['gorevde', true, '2026-05-11', BUGUN], 'gorevde'],
  ];
  for (const [girdi, beklenen] of satirlar) assert.equal(aracEngeli(...girdi), beklenen, JSON.stringify(girdi));
});

test('görev günleri: iki ucu da tutar; bitmiş ve bekleyen görev tutmaz; dönmeyen araç bugüne kadar tutulur', async () => {
  const onayli = await aracAc('00 ORN 11'), yolda = await aracAc('00 ORN 12'), bitmis = await aracAc('00 ORN 13'), gecikmisOnay = await aracAc('00 ORN 14');
  await gorevAc(onayli, 'onaylandi', '2026-05-12', '2026-05-13');
  await gorevAc(yolda, 'yolda', '2026-05-07', '2026-05-08');
  await gorevAc(bitmis, 'tamamlandi', '2026-05-10', '2026-05-12');
  await gorevAc(gecikmisOnay, 'onaylandi', '2026-05-07', '2026-05-08');
  assert.deepEqual(await Promise.all(['2026-05-11', '2026-05-12', '2026-05-13', '2026-05-14'].map((g) => engel(onayli, g))), [null, 'gorevde', 'gorevde', null]);
  assert.deepEqual(await Promise.all([BUGUN, '2026-05-11'].map((g) => engel(yolda, g))), ['gorevde', null]);
  assert.deepEqual([await engel(bitmis, BUGUN), await engel(gecikmisOnay, BUGUN)], [null, null]);
});

test('uyarılar sefer gününe göredir; olmayan araç haritada yoktur; seçeneklerde yalnız plaka, marka ve pasiflik vardır', async () => {
  const a = await aracAc('00 ORN 21', { muayene: '2026-05-15', km: 1000, bakim: 900 });
  const uyari = async (gun: string) => (await ortam.vt.tx((db) => aracUygunluklari(db, [a, 999_999], gun, BUGUN)));
  assert.deepEqual([...(await uyari('2026-05-14')).entries()], [[a, { engel: null, uyarilar: [{ tur: 'muayene', gecti: false, kalanGun: 1, kalanKm: null }, { tur: 'bakim', gecti: true, kalanGun: null, kalanKm: -100 }] }]]);
  assert.equal((await uyari('2026-05-16')).get(a)?.uyarilar[0]?.gecti, true);
  assert.deepEqual((await ortam.vt.tx((db) => aracSecenekleri(db))).find((x) => x.id === a), { id: a, plaka: '00 ORN 21', markaModel: 'ORN marka', pasif: false });
});
