import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { kullaniciYukle, yoneticiOlustur } from '../kisiler/disari.ts';
import { lotKarariYaz, numuneAdetleri } from './disari.ts';

// 4367 (D2): plan süresinin lot numunesi. Sayılar sabit (ISO 2859-1 tablosu, seviye II): 500 adette majör 1,0 normal 50, sıkı 80.
// Parça ve malzeme kartı uydurmadır (ORN-).
describe('Kalite Merkezi plan numune adetleri (4367 D2, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let ki: Kullanici;
  let kart = 0;
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const AQL = { seviye: 'II', kr: '%100', mj: '1.0', mn: '2.5' };
  const kuralYaz = async (opNo: number, aql: typeof AQL | null) => {
    const kurallar = aql === null ? [{ kimlik: 's', ne: 'son', kim: ['kalite'], balonlar: 'hepsi' }] : [{ kimlik: 'q', ne: 'aql', kim: ['kalite'], balonlar: 'hepsi', aql }];
    await o().sahip.sorgu('INSERT INTO kalite_merkezi_numune_plani (malzeme_no, op_no, kurallar, guncelleyen_id) VALUES ($1, $2, $3::jsonb, $4)', [kart, opNo, JSON.stringify(kurallar), ki.id]);
  };
  const adetler = (adimlar: { anahtar: string; opNo: number; parcaNo: string; N: number }[]) =>
    o().vt.tx((db) => numuneAdetleri(db, adimlar.map((a) => ({ ...a, malzemeNo: kart }))));

  before(async () => {
    ortam = await testVeritabaniKur('km_numune_adet');
    ki = (await ortam.vt.tx(async (db) => kullaniciYukle(db, await yoneticiOlustur(db, { ad: 'Deneme Kalite', kullaniciAdi: 'kalite', parola: 'dogru-parola-1' }))))!;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-', 0) ON CONFLICT (onek) DO NOTHING");
    kart = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('orn-aql', 'mamul', 'ORN-', 1, 'aktif', $1, $2, $2) RETURNING no`, [JSON.stringify({ id: 'orn-aql', com: { ad: 'Örnek parça' } }), ki.id],
    ))!.no;
    await kuralYaz(20, AQL);
    await kuralYaz(30, null);
  });
  after(async () => { await ortam?.kaldir(); });

  test('kurallı op lot numunesi, kuralsız op ve AQL dışı kurallı op haritada yok; lot geçmişi yoksa Normal', async () => {
    const m = await adetler([
      { anahtar: 'a', opNo: 20, parcaNo: 'ORN-P1', N: 500 }, { anahtar: 'b', opNo: 30, parcaNo: 'ORN-P1', N: 500 }, { anahtar: 'c', opNo: 40, parcaNo: 'ORN-P1', N: 500 },
    ]);
    assert.deepEqual(m.get('a'), { n: 50, N: 500, siddet: 'Normal', ayar: AQL, kaynak: 'op', basamaklar: [[0, null], [6, 5], [14, 13], [51, 20], [151, 50]] });
    assert.deepEqual([m.has('b'), m.has('c')], [false, false], 'genel ayar plana etki etmez');
  });

  test('küçük lot ve hurda: N düşünce numune yeniden; N < 2 ya da numune N\'yi aşarsa N', async () => {
    const m = await adetler([
      { anahtar: 'hurdali', opNo: 20, parcaNo: 'ORN-P1', N: 120 }, { anahtar: 'tek', opNo: 20, parcaNo: 'ORN-P1', N: 1 },
      { anahtar: 'kucuk', opNo: 20, parcaNo: 'ORN-P1', N: 5 }, { anahtar: 'sifir', opNo: 20, parcaNo: 'ORN-P1', N: 0 },
    ]);
    assert.equal(m.get('hurdali')?.n, 20);
    assert.equal(m.get('tek')?.n, 1);
    assert.ok((m.get('kucuk')?.n ?? 99) <= 5);
    assert.equal(m.get('sifir')?.n, 0, 'sıfır adet sıfır numune, negatif yok');
  });

  test('sıkılık parçanın lot geçmişinden: iki ret sıkılaştırır (50 -> 80), sıkıda beş ret durdurur (N)', async () => {
    const lot = (i: number, majör: number) => o().vt.tx((db) => lotKarariYaz(db, ki, {
      kaynak: 'arkon', kaynakAnahtari: `adet:${String(i)}`, uretimEmriId: 999999, parcaNo: 'ORN-P2', parcaAdi: null, N: 500, ayar: null,
      bulunan: { Kritik: null, Majör: majör, Minör: null }, not: null, op: { malzemeNo: kart, opNo: 20 },
    }));
    const n = async () => (await adetler([{ anahtar: 'x', opNo: 20, parcaNo: 'ORN-P2', N: 500 }])).get('x');
    await lot(1, 5);
    await lot(2, 5);
    assert.deepEqual([(await n())?.n, (await n())?.siddet], [80, 'Sıkılaştırılmış']);
    for (let i = 3; i < 8; i++) await lot(i, 50);
    assert.deepEqual([(await n())?.n, (await n())?.siddet], [500, 'Durduruldu']);
  });
});
