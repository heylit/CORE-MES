import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { PlanCevabi } from '#paylasilan/sozlesme/plan.ts';
import { calisanAdimlar } from './disari.ts';
import { planCozumKaynagi } from './planlama-servis.ts';
import { ileriAn, planTestOrtami } from './plan-ortak.test.ts';

// 4367 a: AQL lot kuralı olan kalite adımında sunucu planının süresi numune başıdır (Kalite Merkezi numune planı). 500 adet, seviye II, majör
// 1,0: normal 50 numune (ISO 2859-1 tablosu). Ayar 20 dk, birim 0,2 dk: kurallı 20 + 50 x 0,2 = 30 dk, kuralsız 20 + 500 x 0,2 = 120 dk.
// Kural yalnız kalite (KAL) grubundaki adımda etkilidir. Veriler uydurmadır.
describe('plan (gerçek PostgreSQL): AQL numunesi plan süresinde (4367 a)', () => {
  const { c, vt, ortamAl, tamam, istek, tip, yeniAdim, mamulAc, yururlugeAlinmisRota, isEmriKomutu, taslaktaOner, yer, tg, durum } = planTestOrtami();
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
  const emirAc = async (kurallar: number[], adet = 500): Promise<{ urun: number; torna: number; muayene: number; emirNo: string }> => {
    const urun = await mamulAc();
    const rota = await yururlugeAlinmisRota(urun, [
      yeniAdim({ kaynak: { tur: 'makine', id: makineA }, ayarSuresiDk: 20, birimSureDk: 0.2 }),
      yeniAdim({ operasyonTipiId: tip('BM'), kaynak: { tur: 'makine', id: makineB }, ayarSuresiDk: 20, birimSureDk: 0.2, bilesenler: [] }),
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
  const yerlesimSuresi = async (isEmriId: number, makine: number, idler: number[]): Promise<number> => {
    const r = await istek(c.planlama, 'POST', '/plan/yerlestir', { taslak: tg(await bosTaslak(idler)), isEmriId, kaynak: { tur: 'makine', id: makine }, baslangic: ileriAn(2, 9).toISOString() });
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
    assert.deepEqual(ek.numuneAdetleri?.[`${e.emirNo}|20`], { n: 50, N: 500, siddet: 'Normal', ...AQL });
    assert.equal(ek.numuneAdetleri?.[`${e.emirNo}|10`], undefined);
  });

  test('çalışan kalite adımının kalanı numuneden: 50 numunenin 20\'si sayıldı -> 30 x 0,2 = 6 dk (doğrusal 96)', async () => {
    const e = await emirAc([20]);
    await vt().tx(async (db) => {
      await db.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = now() - interval '1 hour' WHERE id = $1", [e.muayene]);
      await db.sorgu(
        `INSERT INTO uretim_sayimi (emir_id, is_emri_id, kisi_id, istasyon_id, tur, adet, zaman)
         SELECT uretim_emri_id, id, $2, $3, 'saglam', 20, now() FROM uretim_emirleri_is_emri WHERE id = $1`, [e.muayene, operatorId, istasyonB]);
    });
    try {
      const x = (await vt().tx((db) => calisanAdimlar(db))).find((a) => a.anahtar === `${e.emirNo}|20`);
      assert.equal(x?.kalanDk, 6);
    } finally {
      await vt().tx((db) => db.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'bekliyor', baslama = NULL WHERE id = $1", [e.muayene]));
    }
  });
});
