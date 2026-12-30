import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { emirBaslat, hataliKarariVer, kararliSayimiSonuclandir } from '../uretim-emirleri/disari.ts';
import { fasonOrtami } from './elle-payi-fason-ortak.test.ts';
import type { DalAdimi } from './elle-payi-ortak.test.ts';

// 5602: partinin kalan adımında sipariş ya da kayıt varken hepsi hurda olur. Karar reddedilmez, belge kaybolmaz. Veriler uydurmadır.
const ADIMLAR: DalAdimi[] = [{ op: 100, ham: '5', oncul: [] }, { op: 200, oncul: [100] }, { op: 300, oncul: [200] }, { op: 400, oncul: [300] }];
describe('5602 karar partiyi kapatır, partinin adımı fasonda (gerçek PostgreSQL)', () => {
  const t = fasonOrtami('stok_karar_kapanis_fason');
  t.kanaliAyarla('ret');
  const karar = (kayit: number, k: 'rework' | 'hurda') => t.tx((db) => hataliKarariVer(db, t.kim('yonetici'), kayit, { karar: k, not: 'ORN', ncrKimlik: null }));
  const ayir = async (emir: number, adet: number): Promise<{ kayit: number; kol: number }> => {
    await t.makineVer(emir);
    await t.tx((db) => emirBaslat(db, t.kim('operator'), emir));
    const h = await t.istek<{ kayitId: number; hedefEmir: { id: number } }>('operator', 'POST', `/uretim-emirleri/${String(emir)}/hatali`, { hurdaNedeniKodu: 'EP-H', adet });
    assert.equal(h.durum, 200, JSON.stringify(h.govde));
    return { kayit: h.govde.kayitId, kol: h.govde.hedefEmir.id };
  };
  const adimlar = (emir: number) => t.o().sahip.sorgu<{ id: number; op: number; durum: string; fason: boolean }>(
    'SELECT i.id, i.op_no AS op, i.durum, i.fason_firma_id IS NOT NULL AS fason FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = $1 ORDER BY i.sira', [emir]);
  // Asıl iş fason dönüşüne kadar ilerler; parti o yüzden fason adımını kendi üstünde taşır ve hepsini yine hatalı ayırır.
  const reworktekiHatali = async () => {
    const x = await t.isKur({ adimlar: ADIMLAR, fasonOp: 300 });
    const h = await ayir(x.k.id, 2);
    await t.sayimYaz(x.k.id, 1);
    await t.tx((db) => kararliSayimiSonuclandir(db, t.yonetici(), x.k.id, 'onay'));
    await t.sayimYaz(x.k.id, 6); await t.bitir(x.k.id);
    await t.say(x.k.id, 7, 0, 200);
    await t.gidis(x, 7); await t.donusYazildi(x, 7);
    assert.equal(await t.tamamla(x), 200);
    await karar(h.kayit, 'rework');
    const c = await ayir(h.kol, 2);
    const kalan = (await adimlar(h.kol)).filter((i) => i.durum !== 'tamam');
    return { x, kol: h.kol, kayit: c.kayit, kalan, fason: kalan.find((i) => i.fason)! };
  };
  const acik = async (emir: number): Promise<number[]> => (await adimlar(emir)).filter((i) => i.durum !== 'tamam').map((i) => i.op);
  const durum = async (emir: number): Promise<string> => (await t.o().sahip.tek<{ d: string }>('SELECT durum AS d FROM uretim_emri WHERE id = $1', [emir]))!.d;
  const hurdada = async (kayit: number): Promise<string | null> => (await t.o().sahip.tek<{ k: string | null }>('SELECT karar AS k FROM uretim_emirleri_hatali_kaydi WHERE id = $1', [kayit]))!.k;
  for (const bag of ['siparis', 'talep'] as const) test(`fason adımının açık ${bag === 'siparis' ? 'siparişi' : 'talebi'} var: karar yazılır, parti açık, bağ yerinde kalır`, async () => {
    const { x, kol, kayit, fason } = await reworktekiHatali();
    const satir = await t.hizmetSiparisi(x.firma);
    await t.o().sahip.sorgu(bag === 'siparis'
      ? 'UPDATE satin_alma_siparis_satiri SET is_emri_id = $1 WHERE id = $2'
      : 'UPDATE satin_alma_talep_kalemi SET is_emri_id = $1 WHERE id = (SELECT kalem_id FROM satin_alma_siparis_satiri WHERE id = $2)', [fason.id, satir]);
    await karar(kayit, 'hurda');
    assert.equal(await hurdada(kayit), 'hurda');
    assert.deepEqual([await durum(kol), await acik(kol)], ['planli', [100, 200, 300]]);
    assert.equal(await t.toplam(x.k.ham), 35);
  });
  test('siparişi olmayan fason ve planlı adım: parti kapanır, planda satırı kalmaz', async () => {
    const { x, kol, kayit, kalan, fason } = await reworktekiHatali();
    const planli = kalan.find((i) => !i.fason && i.op === 200)!;
    await t.o().sahip.sorgu(`INSERT INTO plan_yerlesimi (is_emri_id, makine_id, baslangic, bitis, yazan_kisi_id)
      VALUES ($1, (SELECT min(makine_id) FROM uretim_emirleri_is_emri), now(), now() + interval '1 hour', $2)`, [planli.id, t.yonetici()]);
    await karar(kayit, 'hurda');
    assert.deepEqual([await durum(kol), await acik(kol)], ['iptal', []]);
    assert.equal((await adimlar(kol)).find((i) => i.id === fason.id)?.durum, 'tamam', 'fason adımının kaydı silinmez');
    assert.equal((await t.o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM plan_yerlesimi WHERE is_emri_id = $1', [planli.id]))!.n, 0);
    assert.equal(await t.toplam(x.k.ham), 35);
    await t.istasyonaAl(x);
    await t.say(x.k.id, 7, 0, 400);
    await t.denkMi(x.k);
    assert.equal(await durum(x.k.id), 'bitti');
  });
});
