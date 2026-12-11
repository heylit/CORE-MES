import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { PlanCevabi } from '#paylasilan/sozlesme/plan.ts';
import { muayenePlaniOner } from '../kalite-merkezi/disari.ts';
import { calisanAdimlar } from './disari.ts';
import { KAYNAK_OKUMA_ISLEMLERI, kaynakOku, planCozumKaynagi } from './planlama-servis.ts';
import { ileriAn, planTestOrtami } from './plan-ortak.test.ts';

// 4367 a: AQL lot kuralı olan kalite adımında sunucu planının süresi numune başıdır (Kalite Merkezi numune planı). 500 adet, seviye II, majör
// 1,0: normal 50 numune (ISO 2859-1 tablosu). Ayar 20 dk, birim 0,2 dk: kurallı 20 + 50 x 0,2 = 30 dk, kuralsız 20 + 500 x 0,2 = 120 dk.
// Kural yalnız kalite (KAL) grubundaki adımda etkilidir. Veriler uydurmadır.
describe('plan (gerçek PostgreSQL): AQL numunesi plan süresinde (4367 a)', () => {
  const { c, vt, ortamAl, tamam, istek, tip, yeniAdim, mamulAc, yururlugeAlinmisRota, isEmriKomutu, taslaktaOner, yer, tg, durum, planOku } = planTestOrtami();
  let makineA = 0;
  let makineB = 0;
  let istasyonB = 0;
  let operatorId = 0;
  let yoneticiId = 0;
  let denemeProjeId = 0;
  before(() => { ({ makineA, makineB, istasyonB, operatorId, yoneticiId, denemeProjeId } = durum()); });
  const AQL = { seviye: 'II', kr: '%100', mj: '1.0', mn: '2.5' };
  const sure = (y: { baslangic: string; bitis: string }) => (Date.parse(y.bitis) - Date.parse(y.baslangic)) / 60_000;
  const kuralYaz = (malzemeNo: number, opNo: number) => ortamAl().sahip.sorgu(
    `INSERT INTO kalite_merkezi_numune_plani (malzeme_no, op_no, kurallar, guncelleyen_id) VALUES ($1, $2, $3::jsonb, $4)
     ON CONFLICT (malzeme_no, op_no) DO UPDATE SET kurallar = EXCLUDED.kurallar`,
    [malzemeNo, opNo, JSON.stringify([{ kimlik: 'q', ne: 'aql', kim: ['kalite'], balonlar: 'hepsi', aql: AQL }]), yoneticiId]);
  const kuralSil = (malzemeNo: number, opNo: number) =>
    ortamAl().sahip.sorgu('DELETE FROM kalite_merkezi_numune_plani WHERE malzeme_no = $1 AND op_no = $2', [malzemeNo, opNo]);
  // Torna (op 10, makine A) ve boyutsal muayene (op 20, KAL grubu, makine B); kural emir açılmadan önce yazılır.
  const emirAc = async (kurallar: number[], adet = 500, kaliteAdimi: Record<string, unknown> = {}): Promise<{ urun: number; torna: number; muayene: number; emirNo: string }> => {
    const urun = await mamulAc();
    const rota = await yururlugeAlinmisRota(urun, [
      yeniAdim({ kaynak: { tur: 'makine', id: makineA }, ayarSuresiDk: 20, birimSureDk: 0.2 }),
      yeniAdim({ operasyonTipiId: tip('BM'), kaynak: { tur: 'makine', id: makineB }, ayarSuresiDk: 20, birimSureDk: 0.2, bilesenler: [], ...kaliteAdimi }),
    ]);
    for (const op of kurallar) await kuralYaz(urun, op);
    const [torna, muayene] = (await tamam<{ isEmriIdleri: number[] }>(c.planlama, 'POST', `/rota/revizyonlar/${rota}/emre-kopyala`, { projeId: denemeProjeId, adet, teslim: null })).isEmriIdleri;
    const emirNo = (await vt().tx((db) => db.tek<{ n: string }>(
      'SELECT e.emir_no AS n FROM uretim_emirleri_is_emri i JOIN uretim_emri e ON e.id = i.uretim_emri_id WHERE i.id = $1', [muayene])))!.n;
    return { urun, torna: torna!, muayene: muayene!, emirNo };
  };
  const bosTaslak = async (idler: number[]): Promise<PlanCevabi> => {
    let p = await taslaktaOner();
    for (const id of idler) if (p.yerlesimler.some((y) => y.isEmriId === id)) p = (await isEmriKomutu(p, id, 'kaldir')).json<PlanCevabi>();
    return p;
  };
  // Adımın elle yerleşimdeki süresi (dk); taslak sonra bırakılır.
  const yerlestir = (p: PlanCevabi, isEmriId: number, makine: number, an: Date) =>
    istek(c.planlama, 'POST', '/plan/yerlestir', { taslak: tg(p), isEmriId, kaynak: { tur: 'makine', id: makine }, baslangic: an.toISOString() });
  const yerlesimSuresi = async (isEmriId: number, makine: number, idler: number[]): Promise<number> => {
    const r = await yerlestir(await bosTaslak(idler), isEmriId, makine, ileriAn(2, 9));
    assert.equal(r.statusCode, 200, r.body);
    const p = r.json<PlanCevabi>();
    await tamam(c.planlama, 'POST', `/plan/senaryolar/${p.taslak!.id}/vazgec`, { surum: p.taslak!.surum });
    return sure(yer(p, isEmriId));
  };

  test('kurallı kalite adımı 50 numune: 30 dk (kuralsız 120); kural silinince bir sonraki hesapta 120', async () => {
    const e = await emirAc([20]);
    assert.equal(await yerlesimSuresi(e.muayene, makineB, [e.torna, e.muayene]), 30);
    await kuralSil(e.urun, 20);
    assert.equal(await yerlesimSuresi(e.muayene, makineB, [e.torna, e.muayene]), 120);
    const kuralsiz = await emirAc([]);
    assert.equal(await yerlesimSuresi(kuralsiz.muayene, makineB, [kuralsiz.torna, kuralsiz.muayene]), 120);
  });

  test('kalite dışı adımdaki AQL kuralı plana etkisiz (torna 120 dk kalır)', async () => {
    const e = await emirAc([10, 20]);
    assert.equal(await yerlesimSuresi(e.torna, makineA, [e.torna, e.muayene]), 120);
    assert.equal(await yerlesimSuresi(e.muayene, makineB, [e.torna, e.muayene]), 30);
  });

  test('motorun kaynak okuması numuneyi emir no|op anahtarıyla taşır; kuralsız ve kalite dışı adım yok', async () => {
    const e = await emirAc([10, 20]);
    const k = await vt().tx((db) => planCozumKaynagi(db));
    const ek = (k.kaynak as { ek: { numuneAdetleri: Record<string, unknown> | null } }).ek;
    assert.deepEqual(ek.numuneAdetleri?.[`${e.emirNo}|20`], { n: 50, N: 500, siddet: 'Normal', ...AQL, kaynak: 'op' });
    assert.equal(ek.numuneAdetleri?.[`${e.emirNo}|10`], undefined);
  });

  test('emri okuyamayan kişinin kaynak okumasında numune yok (null): sayı ve sıkılık sızmaz', async () => {
    await emirAc([20]);
    const k = await vt().tx((db) => kaynakOku(db, { id: yoneticiId, ad: 'Deneme', islemler: [...KAYNAK_OKUMA_ISLEMLERI] }));
    assert.equal((k as unknown as { ek: { numuneAdetleri: unknown } }).ek.numuneAdetleri, null);
  });

  // Torna 20 + 500 x 0,2 = 120 dk; kalite adımı akışlı, devir 100: son devir partisi 10 numune x 0,2 = 2 dk (doğrusal 20). Ardıl tornanın
  // bitişinden 2 dk sonradan önce biterse uyarı alır: 90. dakikada başlayan (bitiş 120) alır, 92.'de başlayan (bitiş 122) almaz.
  test('akışlı kalite adımının son devir partisi numune başına: torna bitişinden 2 dk sonra biten ardıl uyarısız', async () => {
    const e = await emirAc([20], 500, { bagimlilik: 'akisli', devirAdedi: 100 });
    const t = ileriAn(2, 9);
    const an = (dk: number) => new Date(t.getTime() + dk * 60_000);
    const UYARI = 'Önceki iş emri bitmeden bitiyor (akışlı devir).';
    const ardil = async (dk: number) => {
      let r = await yerlestir(await bosTaslak([e.torna, e.muayene]), e.torna, makineA, t);
      assert.equal(r.statusCode, 200, r.body);
      r = await yerlestir(r.json<PlanCevabi>(), e.muayene, makineB, an(dk));
      assert.equal(r.statusCode, 200, r.body);
      const p = r.json<PlanCevabi>();
      await tamam(c.planlama, 'POST', `/plan/senaryolar/${p.taslak!.id}/vazgec`, { surum: p.taslak!.surum });
      return { sure: sure(yer(p, e.muayene)), uyari: yer(p, e.muayene).uyarilar.includes(UYARI) };
    };
    assert.deepEqual(await ardil(90), { sure: 30, uyari: true });
    assert.deepEqual(await ardil(92), { sure: 30, uyari: false });
  });

  test('çalışan kalite adımının kalanı numuneden: 50 numunenin 20\'si sayıldı -> 30 x 0,2 = 6 dk (doğrusal 96)', async () => {
    const e = await emirAc([20]);
    await vt().tx(async (db) => {
      await db.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = now() - interval '1 hour' WHERE id = $1", [e.muayene]);
      await db.sorgu("INSERT INTO plan_yerlesimi (is_emri_id, makine_id, baslangic, bitis, yazan_kisi_id) VALUES ($1, $2, now() - interval '1 hour', now() + interval '2 hours', $3)", [e.muayene, makineB, yoneticiId]);
      await db.sorgu(
        `INSERT INTO uretim_sayimi (emir_id, is_emri_id, kisi_id, istasyon_id, tur, adet, zaman)
         SELECT uretim_emri_id, id, $2, $3, 'saglam', 20, now() FROM uretim_emirleri_is_emri WHERE id = $1`, [e.muayene, operatorId, istasyonB]);
    });
    try {
      const x = (await vt().tx((db) => calisanAdimlar(db))).find((a) => a.anahtar === `${e.emirNo}|20`);
      assert.equal(x?.kalanDk, 6);
      // Plan cevabı da aynı kalanla: çalışan adımın bitişi son sayımdan 6 dk sonra (doğrusal 96 dk).
      const y = (await planOku()).yerlesimler.find((z) => z.isEmriId === e.muayene);
      assert.ok(y !== undefined, 'çalışan kalite adımı planda');
      assert.ok(Date.parse(y.bitis) - Date.now() < 30 * 60_000, y.bitis);
    } finally {
      await vt().tx(async (db) => {
        await db.sorgu('DELETE FROM plan_yerlesimi WHERE is_emri_id = $1', [e.muayene]);
        await db.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'bekliyor', baslama = NULL WHERE id = $1", [e.muayene]);
      });
    }
  });

  // 4367 D5: müşteriye göre AQL (Kalite Merkezi Ayarlar listesi, majör 0,65: 500 adette 80 numune) opun kuralı yoksa emrin müşterisinde.
  test('müşteri AQL: kuralsız kalite adımı müşterinin listesiyle 80 numune (20 + 80 x 0,2 = 36 dk), terminal planı da 80; listesizde 120', async () => {
    const e = await emirAc([]);
    const tek = async (sql: string, p: unknown[]): Promise<number> => (await ortamAl().sahip.tek<{ id: number }>(sql, p))!.id;
    const firma = await tek("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('ORN Musteri AQL', 'musteri', $1) RETURNING id", [yoneticiId]);
    const siparis = await tek(
      `INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id, onaylayan_id, onay_zamani)
       VALUES ('SS-ORN-4367', 'onayli', $1, current_date, current_date + 30, 20, $2, $2, now()) RETURNING id`, [firma, yoneticiId]);
    const satir = await tek('INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat) VALUES ($1, 1, $2, 500, 1) RETURNING id', [siparis, e.urun]);
    const emirId = await tek('UPDATE uretim_emri SET siparis_satiri_id = $2 WHERE emir_no = $1 RETURNING id', [e.emirNo, satir]);
    const ayar = (liste: unknown[]) => ortamAl().sahip.sorgu(
      `INSERT INTO kalite_merkezi_belge (koleksiyon, kimlik, govde, degistiren_id) VALUES ('settings', 'genel', $1::jsonb, $2)
       ON CONFLICT (koleksiyon, kimlik) DO UPDATE SET govde = EXCLUDED.govde`, [JSON.stringify({ musteriAql: liste }), yoneticiId]);
    try {
      assert.equal(await yerlesimSuresi(e.muayene, makineB, [e.torna, e.muayene]), 120, 'liste yokken kuralsız');
      await ayar([{ firmaId: firma, firma: 'ORN Musteri AQL', seviye: 'II', kritik: '%100', major: '0.65', minor: '2.5' }]);
      assert.equal(await yerlesimSuresi(e.muayene, makineB, [e.torna, e.muayene]), 36);
      const op = { malzemeNo: e.urun, opNo: 20 };
      const terminal = await vt().tx((db) => muayenePlaniOner(db, { parcaNo: 'ORN-P-4367', N: 500, ayar: null, op, uretimEmriId: emirId }));
      const genel = await vt().tx((db) => muayenePlaniOner(db, { parcaNo: 'ORN-P-4367', N: 500, ayar: null, op }));
      assert.deepEqual(['plan' in terminal ? terminal.plan.n : null, 'plan' in genel ? genel.plan.n : null], [80, 50], 'emirsiz istek genel ayarda (II, 1,0)');
      await ayar([]);
      assert.equal(await yerlesimSuresi(e.muayene, makineB, [e.torna, e.muayene]), 120, 'liste boşalınca kuralsız');
    } finally {
      await ortamAl().sahip.sorgu("DELETE FROM kalite_merkezi_belge WHERE koleksiyon = 'settings' AND kimlik = 'genel'");
    }
  });
});
