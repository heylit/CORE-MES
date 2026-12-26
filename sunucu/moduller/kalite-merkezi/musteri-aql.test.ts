import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { kullaniciYukle, yoneticiOlustur } from '../kisiler/disari.ts';
import { etkinAqlKurallari, numuneAdetleri } from './disari.ts';
import { musteriAqlAyarlari, musteriFirmalari } from './kurallar.ts';
import * as sorgular from './sorgular.ts';

// 4367 D5: müşteriye göre AQL (Ayarlar'daki liste) opun kuralı yoksa o müşterinin emirlerinde geçerlidir. Sayılar ISO 2859-1 tablosundan:
// 500 adet seviye II majör 1,0 normal 50, majör 2,5 normal 50 (kod H), majör 0,65 normal 80. Firma, sipariş ve parça uydurmadır (ORN-).
const OP = { seviye: 'II', kr: '%100', mj: '1.0', mn: '2.5' };
const MUSTERI = { seviye: 'II', kritik: '%100', major: '0.65', minor: '2.5' };

describe('müşteri AQL listesinin okunması (4367 D5, saf)', () => {
  test('geçerli satır kimliğiyle; seçenek dışı değer, kimliksiz ya da yinelenen satır yok sayılır; liste yoksa boş', () => {
    const m = musteriAqlAyarlari({ musteriAql: [
      { firmaId: 7, firma: 'ORN-A', ...MUSTERI },
      { firmaId: 7, firma: 'ORN-A ikinci', ...MUSTERI, major: '4.0' },
      { firmaId: 8, firma: 'ORN-B', ...MUSTERI, major: '0.7' },
      { firmaId: 9, firma: 'ORN-C', ...MUSTERI, seviye: 'IV' },
      { firma: 'ORN-D', ...MUSTERI }, { firmaId: -1, ...MUSTERI }, { firmaId: 1.5, ...MUSTERI }, null, 'metin',
    ] });
    assert.deepEqual([...m], [[7, { seviye: 'II', kr: '%100', mj: '0.65', mn: '2.5' }]]);
    assert.deepEqual([musteriAqlAyarlari(null).size, musteriAqlAyarlari({}).size, musteriAqlAyarlari({ musteriAql: 'x' }).size], [0, 0, 0]);
  });

  test('seçici yalnız aktif müşteri ve ikisi türündeki firmaları ada göre verir', () => {
    assert.deepEqual(musteriFirmalari([
      { id: 3, kod: null, ad: 'Zeta', aktif: true, tur: 'musteri' }, { id: 1, kod: 'K1', ad: 'Alfa', aktif: true, tur: 'ikisi' },
      { id: 2, kod: null, ad: 'Beta', aktif: true, tur: 'tedarikci' }, { id: 4, kod: null, ad: 'Gama', aktif: false, tur: 'musteri' },
    ]), [{ id: 1, kod: 'K1', ad: 'Alfa' }, { id: 3, kod: null, ad: 'Zeta' }]);
  });
});

describe('müşteri AQL önceliği (4367 D5, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let ki: Kullanici;
  let kart = 0;
  let firmaA = 0;
  let firmaB = 0;
  let satirA = 0;
  let satirB = 0;
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const tek = async (sql: string, p: unknown[]): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, p))!.id;
  const satirAc = async (firmaId: number, no: string): Promise<number> => {
    const siparis = await tek(
      `INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id, onaylayan_id, onay_zamani)
       VALUES ($1, 'onayli', $2, current_date, current_date + 30, 20, $3, $3, now()) RETURNING id`, [no, firmaId, ki.id]);
    return tek('INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat) VALUES ($1, 1, $2, 500, 1) RETURNING id', [siparis, kart]);
  };
  const ayarYaz = (liste: unknown) => o().vt.tx((db) => sorgular.yaz(db, 'settings', 'genel', { seviye: 'II', musteriAql: liste }, ki.id));
  const adim = (anahtar: string, opNo: number, siparisSatiriId: number | null) => ({ anahtar, malzemeNo: kart, opNo, siparisSatiriId, parcaNo: 'ORN-P1', N: 500 });

  before(async () => {
    ortam = await testVeritabaniKur('km_musteri_aql');
    ki = (await ortam.vt.tx(async (db) => kullaniciYukle(db, await yoneticiOlustur(db, { ad: 'Deneme Kalite', kullaniciAdi: 'kalite', parola: 'dogru-parola-1' }))))!;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-', 0) ON CONFLICT (onek) DO NOTHING");
    kart = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('orn-maql', 'mamul', 'ORN-', 1, 'aktif', $1, $2, $2) RETURNING no`, [JSON.stringify({ id: 'orn-maql', com: { ad: 'Örnek parça' } }), ki.id],
    ))!.no;
    firmaA = await tek("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('ORN Musteri A', 'musteri', $1) RETURNING id", [ki.id]);
    firmaB = await tek("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('ORN Musteri B', 'musteri', $1) RETURNING id", [ki.id]);
    satirA = await satirAc(firmaA, 'SS-ORN-901');
    satirB = await satirAc(firmaB, 'SS-ORN-902');
    await ortam.sahip.sorgu('INSERT INTO kalite_merkezi_numune_plani (malzeme_no, op_no, kurallar, guncelleyen_id) VALUES ($1, 20, $2::jsonb, $3)',
      [kart, JSON.stringify([{ kimlik: 'q', ne: 'aql', kim: ['kalite'], balonlar: 'hepsi', aql: OP }]), ki.id]);
  });
  after(async () => { await ortam?.kaldir(); });

  test('opun kuralı müşterininkinden önce; kuralsız opta müşterinin kuralı; listede olmayan müşteri ve siparişsiz adım kuralsız', async () => {
    await ayarYaz([{ firmaId: firmaA, firma: 'ORN Musteri A', ...MUSTERI }]);
    const m = await o().vt.tx((db) => etkinAqlKurallari(db, [adim('op', 20, satirA), adim('musteri', 30, satirA), adim('baska', 30, satirB), adim('siparissiz', 30, null)]));
    assert.deepEqual(m.get('op'), { ayar: OP, kaynak: 'op' });
    assert.deepEqual(m.get('musteri'), { ayar: { seviye: 'II', kr: '%100', mj: '0.65', mn: '2.5' }, kaynak: 'musteri' });
    assert.deepEqual([m.has('baska'), m.has('siparissiz')], [false, false]);
  });

  test('plan numunesi müşterinin kuralıyla (majör 0,65: 80 numune) ve kaynağıyla; liste boşalınca kuralsız', async () => {
    await ayarYaz([{ firmaId: firmaA, firma: 'ORN Musteri A', ...MUSTERI }]);
    const n = await o().vt.tx((db) => numuneAdetleri(db, [adim('k', 30, satirA), adim('op', 20, satirA)]));
    assert.deepEqual([n.get('k')?.n, n.get('k')?.kaynak, n.get('op')?.n, n.get('op')?.kaynak], [80, 'musteri', 50, 'op']);
    await ayarYaz([]);
    assert.equal((await o().vt.tx((db) => numuneAdetleri(db, [adim('k', 30, satirA)]))).has('k'), false);
  });

  test('emir kimliğiyle: satırlı emir müşterisinden, satırsız bölünmüş kol üst emrinin satırından; satırsız kök emir kuralsız', async () => {
    await ayarYaz([{ firmaId: firmaA, firma: 'ORN Musteri A', ...MUSTERI }, { firmaId: firmaB, firma: 'ORN Musteri B', ...MUSTERI, major: '1.5' }]);
    const emir = (no: string, satir: number | null, ust: number | null) => tek(
      `INSERT INTO uretim_emri (emir_no, parca_no, parca_ad, adet, malzeme_no, acan_id, durum, siparis_satiri_id, ust_emir_id, bolunme_sira)
       VALUES ($1, 'ORN-P1', 'Örnek parça', 500, $2, $3, 'planli', $4, $5, $6) RETURNING id`, [no, kart, ki.id, satir, ust, ust === null ? null : 1]);
    const ust = await emir('ORN-E-UST', satirA, null);
    const kol = await emir('ORN-E-KOL', null, ust);
    const yalniz = await emir('ORN-E-YALNIZ', null, null);
    const oteki = await emir('ORN-E-OTEKI', satirB, null);
    const otekiKol = await emir('ORN-E-OTEKI-KOL', null, oteki);
    const m = await o().vt.tx((db) => etkinAqlKurallari(db, [
      { anahtar: 'ust', malzemeNo: kart, opNo: 30, uretimEmriId: ust }, { anahtar: 'kol', malzemeNo: kart, opNo: 30, uretimEmriId: kol },
      { anahtar: 'yalniz', malzemeNo: kart, opNo: 30, uretimEmriId: yalniz },
      { anahtar: 'otekiKol', malzemeNo: kart, opNo: 30, uretimEmriId: otekiKol },
    ]));
    assert.deepEqual([m.get('ust')?.kaynak, m.get('kol')?.kaynak, m.get('kol')?.ayar.mj, m.has('yalniz')], ['musteri', 'musteri', '0.65', false]);
    assert.equal(m.get('otekiKol')?.ayar.mj, '1.5', 'aynı okumadaki öteki müşterinin kuralı karışmaz');
  });
});
