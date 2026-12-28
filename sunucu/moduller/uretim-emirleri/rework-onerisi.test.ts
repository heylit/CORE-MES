import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { before, describe, test } from 'node:test';
import type { ReworkOnerisi } from '#paylasilan/sozlesme/rework-onerisi.ts';
import { kmHataliIncelemeCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import { hataliListeCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { HataliKaydiOzeti, HataliKarari } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { emirBaslat, emirBitir, emirSayim } from './disari.ts';
import { hataliOrtami } from './hatali-ortak.test.ts';
import { hataliKarariVer } from './hatali-parca.ts';
import { reworkAdimiYaz } from './is-emri-servis.ts';
import { HATALI_ONERIDE, ONERI_DEGISTI, ONERI_KAPANDI, REWORK_ONCEDEN_BASLAMIS } from './kurallar.ts';

// 5453: kalitenin rework kararı öneridir, planlama onaylayınca uygulanır. Kurul imzalı yolun denemeleri kurul.test.ts'tedir.
interface Hata { mesaj: string }
describe('rework önerisi ve planlama onayı (gerçek PostgreSQL)', () => {
  const { hatali, ikinciAdimda, istasyon, istek, kim, kisiEkle, o, op, tx, yonetici } = hataliOrtami('uretim_rework_onerisi');
  let tipId = 0;
  before(async () => {
    await kisiEkle('kalite', 'kalite');
    tipId = (await o().sahip.tek<{ id: number }>("SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'HI-T'"))!.id;
  });

  const karar = (kayit: number, k: HataliKarari, ek: Record<string, unknown> = {}, kisi = 'kalite') =>
    istek<{ kayit: HataliKaydiOzeti; oneri?: ReworkOnerisi; ncrNo: string | null; kalan: { kayitId: number; adet: number } | null } & Hata>(kisi, 'POST', `/kalite-merkezi/hatali/${kayit}/karar`,
      { karar: k, ncrKimlik: randomUUID(), ciddiyet: 'Minör', not: null, ...ek });
  const oner = async (kayit: number, ek: Record<string, unknown> = {}): Promise<ReworkOnerisi> => {
    const c = await karar(kayit, 'rework', ek);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.oneri!;
  };
  const komut = (kisi: string, oneri: { id: number }, ad: string, govde: Record<string, unknown>) =>
    istek<{ oneri: ReworkOnerisi; isYazildi?: boolean; uyari?: string | null } & Hata>(kisi, 'POST', `/rework-onerileri/${oneri.id}/${ad}`, govde);
  const adim = (makine: number | null = null) => ({
    ad: 'ORN rework', operasyonTipiId: tipId, kaynak: makine === null ? null : { tur: 'makine' as const, id: makine }, ayarSuresiDk: '5', birimSureDk: '2', terminGun: null, aciklama: 'ORN çapak',
  });
  const onayla = (oneri: { id: number; surum: number }, makine: number | null = null, kisi = 'planlama_proje') =>
    komut(kisi, oneri, 'onayla', { surum: oneri.surum, adim: adim(makine) });
  const kayitlar = async (emir: number): Promise<HataliKaydiOzeti[]> =>
    hataliListeCevabi.parse((await istek('planlama_proje', 'GET', `/hatali-parcalar?emirId=${emir}`)).govde).kayitlar.sort((a, b) => a.id - b.id);
  const surum = async (emir: number) => (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [emir]))!.surum;
  // Emir ve kollarının kimliksiz hâli: iki yolun aynı işi yazdığı bununla ölçülür.
  const hal = async (emir: number): Promise<unknown> => ({
    emirler: await o().sahip.sorgu(
      `SELECT e.id = $1 AS kok, e.adet, e.durum, e.surum, e.birlesme_op_no,
              (SELECT json_agg(json_build_array(i.sira, i.op_no, i.ad, i.tur, i.durum, i.operasyon_tipi_id, i.makine_id IS NOT NULL, i.ayar_suresi_dk, i.birim_sure_dk, i.ek_aciklama, i.saglam_adet) ORDER BY i.sira)
                 FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = e.id) AS adimlar,
              (SELECT json_agg(json_build_array(s.tur, s.adet) ORDER BY s.id) FROM uretim_sayimi s WHERE s.emir_id = e.id) AS sayimlar
         FROM uretim_emri e WHERE e.id = $1 OR e.ust_emir_id = $1 ORDER BY e.id`, [emir]),
    kayitlar: (await kayitlar(emir)).map((k) => [k.adet, k.karar, k.kararNotu]),
  });
  const kisiAdi = async (kayit: number) => (await o().sahip.tek<{ ad: string | null }>(
    'SELECT k.kullanici_adi AS ad FROM uretim_emirleri_hatali_kaydi h LEFT JOIN kisi k ON k.id = h.karar_kisi_id WHERE h.id = $1', [kayit]))!.ad;
  const oneriler = (kayit: number) => o().sahip.sorgu<{ durum: string; neden: string | null }>(
    'SELECT durum, kapanis_nedeni AS neden FROM uretim_emirleri_rework_onerisi WHERE hatali_kaydi_id = $1 ORDER BY id', [kayit]);

  test('K3, K17: öneri hiçbir şey değiştirmez, kayıtta görünür; kalite onaylayamaz, planlama öneremez ve geri çekemez, operatör hiçbirini yapamaz', async () => {
    const { id } = await ikinciAdimda();
    const h = await hatali(id, 2);
    const once = await hal(id);
    assert.equal((await karar(h.kayitId, 'rework', {}, 'planlama_proje')).durum, 403);
    const c = await karar(h.kayitId, 'rework', { not: 'ORN not', onerilenIs: { operasyonTipiId: tipId, aciklama: 'ORN çapak' } });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const oneri = c.govde.oneri!;
    assert.deepEqual([c.govde.ncrNo, oneri.durum, oneri.surum, oneri.not, oneri.operasyonTipiId, oneri.aciklama, oneri.oneren.ad, oneri.kapanis],
      [null, 'bekliyor', 1, 'ORN not', tipId, 'ORN çapak', 'Deneme kalite', null]);
    assert.deepEqual(await hal(id), once);
    assert.deepEqual((await kayitlar(id)).map((k) => [k.karar, k.oneri?.id]), [[null, oneri.id]]);
    for (const [kisi, ad, govde] of [
      ['kalite', 'onayla', { surum: 1, adim: adim() }], ['kalite', 'geri-ver', { surum: 1, neden: 'ORN' }], ['planlama_proje', 'geri-cek', { surum: 1 }], ['planlama_proje', 'duzelt', { surum: 1 }],
      ['operator', 'onayla', { surum: 1, adim: adim() }], ['operator', 'geri-ver', { surum: 1, neden: 'ORN' }], ['operator', 'geri-cek', { surum: 1 }],
    ] as const) assert.equal((await komut(kisi, oneri, ad, govde)).durum, 403, `${kisi} ${ad}`);
    assert.equal((await istek('operator', 'GET', `/rework-onerileri/${oneri.id}`)).durum, 403);
    assert.deepEqual(await oneriler(h.kayitId), [{ durum: 'bekliyor', neden: null }]);
  });

  test('K4: onay kararı öneren adına, adımı ve uygunsuzluğu tek işlemde yazar; sonuç karar ve ayrı doldurmayla aynıdır', async () => {
    const m = (await istasyon()).makine;
    for (const adet of [2, 7]) {
      // 10 adetin 3'ü sağlam: 7 kalanın hepsidir, iş bölünmez.
      const r = await ikinciAdimda(10, adet === 7 ? 0 : 3);
      const rh = await hatali(r.id, adet === 7 ? 10 : 2);
      const s = await tx((db) => hataliKarariVer(db, yonetici(), rh.kayitId, { karar: 'rework', not: 'ORN not', ncrKimlik: null }));
      await tx(async (db) => reworkAdimiYaz(db, kim('planlama_proje'), s.kayit.hedefEmir.id, s.kayit.reworkIsEmriId!, { ...adim(m), kaynak: { tur: 'makine', id: m }, surum: await surum(s.kayit.hedefEmir.id) }));

      const x = await ikinciAdimda(10, adet === 7 ? 0 : 3);
      const h = await hatali(x.id, adet === 7 ? 10 : 2);
      const oneri = await oner(h.kayitId, { not: 'ORN not' });
      const c = await onayla(oneri, m);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.deepEqual([c.govde.oneri.durum, c.govde.oneri.kapanis?.kisi.ad], ['acildi', 'Deneme planlama_proje']);
      assert.deepEqual(await hal(x.id), await hal(r.id));
      const acilan = await o().sahip.tek<{ ek_aciklama: string | null }>('SELECT ek_aciklama FROM uretim_emirleri_is_emri WHERE id = (SELECT rework_is_emri_id FROM uretim_emirleri_hatali_kaydi WHERE id = $1)', [h.kayitId]);
      assert.equal(acilan!.ek_aciklama, 'ORN çapak', 'planlamanın açıklaması adımda durur');
      assert.equal(await kisiAdi(h.kayitId), 'kalite', 'karar önerenindir');
      const ncr = await o().sahip.tek<{ n: number }>(
        "SELECT count(*)::int AS n FROM kalite_merkezi_belge WHERE koleksiyon = 'ncr' AND kimlik = (SELECT ncr_kimlik FROM uretim_emirleri_hatali_kaydi WHERE id = $1)", [h.kayitId]);
      assert.equal(ncr!.n, 1);
      assert.deepEqual([(await onayla(oneri, m)).durum, (await onayla(oneri, m)).govde.mesaj], [409, ONERI_KAPANDI]);
    }
  });

  test('K5, K31: onayda bir parça düşerse hiçbiri yazılmaz; kalite öneriyi değiştirdiyse eski pencere onaylayamaz', async () => {
    const { id } = await ikinciAdimda();
    const h = await hatali(id, 2);
    const oneri = await oner(h.kayitId);
    const once = await hal(id);
    assert.ok((await onayla(oneri, 999_999)).durum >= 400);
    assert.deepEqual([await hal(id), await oneriler(h.kayitId)], [once, [{ durum: 'bekliyor', neden: null }]]);
    const yeni = await komut('kalite', oneri, 'duzelt', { surum: 1, operasyonTipiId: tipId, aciklama: 'ORN yeni' });
    assert.deepEqual([yeni.durum, yeni.govde.oneri.surum, yeni.govde.oneri.aciklama], [200, 2, 'ORN yeni']);
    const eski = await onayla(oneri);
    assert.deepEqual([eski.durum, eski.govde.mesaj, await hal(id)], [409, ONERI_DEGISTI, once]);
    assert.equal((await onayla(yeni.govde.oneri)).durum, 200);
  });

  test('K6, K38: nedenle geri verilen parça kalite kararına döner; başka karar da yeniden öneri de verilir, geçmiş kalır', async () => {
    const { id } = await ikinciAdimda();
    const [a, b] = [await hatali(id, 2), await hatali(id, 1)];
    const oa = await oner(a.kayitId);
    const ob = await oner(b.kayitId);
    const once = await hal(id);
    assert.equal((await komut('planlama_proje', oa, 'geri-ver', { surum: 1, neden: ' ' })).durum, 400);
    for (const x of [oa, ob]) assert.equal((await komut('planlama_proje', x, 'geri-ver', { surum: 1, neden: 'ORN makine yok' })).durum, 200);
    assert.deepEqual(await hal(id), once);
    assert.deepEqual((await kayitlar(id)).map((k) => [k.oneri?.durum, k.oneri?.kapanis?.neden, k.oneri?.kapanis?.kisi.ad]), Array.from({ length: 2 }, () => ['geri_verildi', 'ORN makine yok', 'Deneme planlama_proje']));
    // Kalite kararının penceresi: geçmiş öneriler ve seçebileceği işler; karar yazılınca seçenek kalmaz.
    const inceleme = async (kayit: number) => kmHataliIncelemeCevabi.parse((await istek('kalite', 'GET', `/kalite-merkezi/hatali/${kayit}`)).govde);
    const once2 = await inceleme(a.kayitId);
    assert.deepEqual(once2.oneriler?.map((x) => x.durum), ['geri_verildi']);
    assert.ok(once2.reworkSecenekleri?.operasyonlar.some((x) => x.id === tipId));
    assert.deepEqual(once2.reworkSecenekleri?.sablonlar.map((x) => x.ad.split(' ')[0]).sort(), (await o().sahip.sorgu<{ kod: string }>(
      `SELECT s.kod FROM rota_islem_sartnamesi s JOIN rota_islem_kategorisi k ON k.id = s.kategori_id AND k.kod = 'TKR'
        WHERE s.aktif AND EXISTS (SELECT 1 FROM rota_islem_sartnamesi_surumu y WHERE y.sartname_id = s.id AND y.durum = 'yururlukte')`)).map((x) => x.kod).sort());
    assert.equal((await karar(a.kayitId, 'hurda')).govde.kayit.karar, 'hurda');
    assert.equal((await inceleme(a.kayitId)).reworkSecenekleri, null);
    assert.equal((await onayla(await oner(b.kayitId))).durum, 200);
    assert.deepEqual((await inceleme(b.kayitId)).oneriler?.map((x) => x.durum), ['geri_verildi', 'acildi']);
    assert.deepEqual(await oneriler(b.kayitId), [{ durum: 'geri_verildi', neden: 'ORN makine yok' }, { durum: 'acildi', neden: null }]);
  });

  test('K7, K18: geri çekme ile onay ya da iki onay aynı anda gelirse biri geçer', async () => {
    for (const ikinci of ['geri-cek', 'onayla'] as const) {
      const { id } = await ikinciAdimda();
      const h = await hatali(id, 2);
      const oneri = await oner(h.kayitId);
      const c = await Promise.all([onayla(oneri), ikinci === 'onayla' ? onayla(oneri) : komut('kalite', oneri, 'geri-cek', { surum: 1 })]);
      assert.deepEqual(c.map((x) => x.durum).sort(), [200, 409], ikinci);
      const onaylandi = c[0]!.durum === 200 || ikinci === 'onayla';
      assert.deepEqual([(await kayitlar(id))[0]!.karar, (await oneriler(h.kayitId)).map((x) => x.durum)], onaylandi ? ['rework', ['acildi']] : [null, ['geri_cekildi']]);
    }
  });

  test('K8, K29, K32: kısmi öneri kaydı hemen böler; kalan ayrı karar alır, aynı emrin iki önerisi ters sırayla onaylanır', async () => {
    const { id } = await ikinciAdimda(10, 3);
    const bes = await hatali(id, 5);
    const c = await karar(bes.kayitId, 'rework', { adet: 3, beklenenAdet: 5 });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual([c.govde.kayit.adet, c.govde.kalan], [3, { kayitId: bes.kayitId, adet: 2 }]);
    const [uc, iki] = [c.govde.oneri!, await oner(bes.kayitId, { beklenenAdet: 2 })];
    for (const x of [iki, uc]) assert.equal((await onayla(x)).durum, 200);
    assert.deepEqual((await kayitlar(id)).map((k) => [k.adet, k.karar]), [[2, 'rework'], [3, 'rework']]);
    const adimNo = await o().sahip.tek<{ cift: number }>(
      `SELECT count(*)::int AS cift FROM (SELECT uretim_emri_id, op_no FROM uretim_emirleri_is_emri i JOIN uretim_emri e ON e.id = i.uretim_emri_id
        WHERE e.id = $1 OR e.ust_emir_id = $1 GROUP BY 1, 2 HAVING count(*) > 1) x`, [id]);
    assert.equal(adimNo!.cift, 0);

    const y = await ikinciAdimda(10, 3);
    const h = await hatali(y.id, 5);
    const k = await karar(h.kayitId, 'rework', { adet: 3, beklenenAdet: 5 });
    assert.equal((await karar(h.kayitId, 'hurda', { beklenenAdet: 2 })).durum, 200, 'kalan önerinin onayını beklemez');
    assert.equal((await onayla(k.govde.oneri!)).durum, 200);
    const son = await kayitlar(y.id);
    assert.deepEqual([son.map((x) => [x.adet, x.karar]), son.reduce((n, x) => n + x.adet, 0)], [[[2, 'hurda'], [3, 'rework']], 5]);
  });

  test('K10, K21: arşive alınan ya da kolu iptal edilen emirde öneri nedeniyle düşer, ön izleme söyler, parça başka karar alır', async () => {
    const { id } = await ikinciAdimda();
    const h = await hatali(id, 2);
    const oneri = await oner(h.kayitId);
    const on = await istek<{ uyarilar: string[] }>('planlama_proje', 'GET', `/adimli-emirler/${id}/arsiv-onizleme`);
    assert.ok(on.govde.uyarilar.includes('1 rework önerisi düşecek; parça kalite kararına döner.'), JSON.stringify(on.govde));
    const a = await istek('planlama_proje', 'POST', `/adimli-emirler/${id}/arsive-al`, { surum: await surum(id), onay: true });
    assert.equal(a.durum, 200, JSON.stringify(a.govde));
    assert.deepEqual(await oneriler(h.kayitId), [{ durum: 'dustu', neden: 'Emir arşivlendi.' }]);
    assert.deepEqual([(await onayla(oneri)).durum, (await karar(h.kayitId, 'hurda')).govde.kayit.karar], [409, 'hurda']);

    const y = await ikinciAdimda();
    const kol = await hatali(y.id, 2);
    await oner(kol.kayitId);
    const i = await istek('planlama_proje', 'POST', `/adimli-emirler/${kol.hedefEmir.id}/iptal`, { surum: await surum(kol.hedefEmir.id) });
    assert.equal(i.durum, 200, JSON.stringify(i.govde));
    assert.deepEqual(await oneriler(kol.kayitId), [{ durum: 'dustu', neden: 'Emir iptal edildi.' }]);
  });

  test('K21: alt emirleriyle iptalde de öneri düşer, onay bildirimi kapanır', async () => {
    const { id } = await ikinciAdimda();
    const h = await hatali(id, 2);
    const oneri = await oner(h.kayitId);
    const c = await istek<Hata>('planlama_proje', 'POST', `/adimli-emirler/${h.hedefEmir.id}/iptal`, { surum: await surum(h.hedefEmir.id), altlariyla: true, altEmirIdleri: [] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(await oneriler(h.kayitId), [{ durum: 'dustu', neden: 'Emir iptal edildi.' }]);
    const acik = await o().sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM bildirim_kaydi WHERE tur = 'uretim-emirleri.rework-onay-bekliyor' AND yapildi IS NULL AND tekil_anahtar LIKE $1", [`%:${String(oneri.id)}%`]);
    assert.equal(acik!.n, 0);
  });

  test('K22, K23: öneri beklerken kayıt geri alınmaz ve başka karar yazılmaz; geri çekilince ikisi de açılır', async () => {
    const { id } = await ikinciAdimda();
    const h = await hatali(id, 2);
    const oneri = await oner(h.kayitId);
    const iptal = () => istek<Hata>('operator', 'POST', `/uretim-emirleri/${id}/hatali-kayitlari/${h.kayitId}/iptal`);
    for (const c of [await iptal(), await karar(h.kayitId, 'hurda'), await karar(h.kayitId, 'rework')]) assert.deepEqual([c.durum, c.govde.mesaj], [409, HATALI_ONERIDE]);
    assert.equal((await komut('kalite', oneri, 'geri-cek', { surum: 1, neden: null })).durum, 200);
    assert.equal((await iptal()).durum, 200);
    assert.deepEqual(await kayitlar(id), []);
    const yeni = await hatali(id, 2);
    assert.equal((await oner(yeni.kayitId)).durum, 'bekliyor');
  });

  // 5458 öncesinden kalmış iş: tekrar operasyonu karar gelmeden başlamış ve sayılmış. Bugünkü komut bunu reddettiği için satır doğrudan yazılır.
  test('K28: başlamış ve sayılmış tekrar operasyonu öneri beklerken sayılmaz; onayla karar ve ayrı doldurma aynı sonucu verir', async () => {
    const sayilmis = async () => {
      const { id } = await ikinciAdimda();
      const h = await hatali(id, 2);
      await o().sahip.sorgu(
        `INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, is_emri_id)
         SELECT i.uretim_emri_id, $2, i.istasyon_id, 'saglam', 1, i.id FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = $1 AND i.istasyon_id IS NOT NULL ORDER BY i.sira DESC LIMIT 1`, [h.hedefEmir.id, kim('operator').id]);
      return { id, h };
    };
    const tekrarSayimi = async (kol: number) => (await o().sahip.tek<{ n: number }>(
      `SELECT COALESCE(sum(s.adet), 0)::int AS n FROM uretim_emirleri_is_emri i JOIN uretim_sayimi s ON s.is_emri_id = i.id AND s.tur = 'saglam'
        WHERE i.id = (SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND istasyon_id IS NOT NULL ORDER BY sira DESC LIMIT 1)`, [kol]))!.n;
    const r = await sayilmis();
    const eski = await tx((db) => hataliKarariVer(db, yonetici(), r.h.kayitId, { karar: 'rework', not: null, ncrKimlik: null }));
    await tx(async (db) => reworkAdimiYaz(db, kim('planlama_proje'), eski.kayit.hedefEmir.id, eski.kayit.reworkIsEmriId!, { ...adim(), surum: await surum(eski.kayit.hedefEmir.id) }));
    const x = await sayilmis();
    const oneri = await oner(x.h.kayitId);
    await assert.rejects(tx((db) => emirBaslat(db, op(), x.h.hedefEmir.id)), /kalite kararı/);
    assert.equal(await tekrarSayimi(x.h.hedefEmir.id), 1);
    const c = await onayla(oneri);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual([await tekrarSayimi(x.h.hedefEmir.id), await hal(x.id)], [1, await hal(r.id)]);
  });

  for (const yol of ['kol', 'kok'] as const) for (const kalan of ['başlamış', 'sayılmış', 'fasona gitmiş', 'bitmiş'] as const) {
    test(`K28 (${yol}): karar gelmeden ${kalan} rework adımı onayı engellemez, adım olduğu gibi kalır`, async () => {
      const adet = yol === 'kol' ? 2 : 10;
      const { id } = await ikinciAdimda(10, yol === 'kol' ? 3 : 0);
      const h = await hatali(id, adet);
      const yer = await istasyon();
      const isEmri = (await o().sahip.tek<{ id: number }>('SELECT rework_is_emri_id AS id FROM uretim_emirleri_hatali_kaydi WHERE id = $1', [h.kayitId]))!.id;
      if (kalan === 'fasona gitmiş') await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = now(), fason_firmasiz = true WHERE id = $1", [isEmri]);
      else {
        await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = now(), istasyon_id = $2, makine_id = $3 WHERE id = $1", [isEmri, yer.ist, yer.makine]);
        if (kalan !== 'başlamış') {
          await o().sahip.sorgu("INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, is_emri_id) VALUES ($1, $2, $3, 'saglam', $4, $5)",
            [h.hedefEmir.id, kim('operator').id, yer.ist, kalan === 'bitmiş' ? adet : 1, isEmri]);
        }
        if (kalan === 'bitmiş') await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', bitis = now(), saglam_adet = $2 WHERE id = $1", [isEmri, adet]);
      }
      const adimi = () => o().sahip.tek('SELECT ad, durum, baslama, bitis, istasyon_id, makine_id, fason_firmasiz, saglam_adet, birim_sure_dk FROM uretim_emirleri_is_emri WHERE id = $1', [isEmri]);
      const once = await adimi();
      const c = await onayla(await oner(h.kayitId));
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.deepEqual([c.govde.isYazildi, c.govde.uyari?.startsWith(REWORK_ONCEDEN_BASLAMIS), await adimi()], [false, true, once]);
      assert.deepEqual([(await kayitlar(id)).map((k) => [k.adet, k.karar]), (await oneriler(h.kayitId)).map((x) => x.durum)], [[[adet, 'rework']], ['acildi']]);
    });
  }

  test('K24: öneri bekleyen kol bölünmez; ana emrin bölünmesi öneriye dokunmaz, onay yalnız kendi parçasını açar', async () => {
    const { id } = await ikinciAdimda();
    const h = await hatali(id, 4);
    const oneri = await oner(h.kayitId);
    const bol = async (emir: number, adet: number) => istek<Hata>('planlama_proje', 'POST', `/adimli-emirler/${emir}/bol`, { adimSira: 2, adet, birlesmeOpNo: 30, surum: await surum(emir) });
    const kol = await bol(h.hedefEmir.id, 2);
    assert.equal(kol.durum, 409, JSON.stringify(kol.govde));
    const ana = await bol(id, 2);
    assert.equal(ana.durum, 200, JSON.stringify(ana.govde));
    assert.deepEqual(await oneriler(h.kayitId), [{ durum: 'bekliyor', neden: null }]);
    assert.equal((await onayla(oneri)).durum, 200);
    assert.deepEqual((await kayitlar(id)).map((k) => [k.adet, k.karar]), [[4, 'rework']]);
  });

  test('K20: son adımı hatalıları beklemeden biten emirde öneri beklemeye devam eder; onaydan sonra parça kendi kolunda biter, emrin sayımı değişmez', async () => {
    const { id } = await ikinciAdimda(10, 8);
    const h = await hatali(id, 2);
    const oneri = await oner(h.kayitId);
    const say = async (emir: number, adet: number) => {
      await tx((db) => emirBaslat(db, op(), emir));
      await tx((db) => emirSayim(db, op(), emir, { tur: 'saglam', adet }));
      await tx((db) => emirBitir(db, op(), emir));
    };
    await tx((db) => emirBitir(db, op(), id));
    await say(id, 8);
    const ana = () => o().sahip.tek<{ durum: string; saglam: number }>('SELECT durum, saglam_adet AS saglam FROM uretim_emri WHERE id = $1', [id]);
    assert.deepEqual(await ana(), { durum: 'bitti', saglam: 8 });
    assert.deepEqual(await oneriler(h.kayitId), [{ durum: 'bekliyor', neden: null }]);
    await assert.rejects(say(h.hedefEmir.id, 2), /kalite kararı/);
    const c = await onayla(oneri, (await istasyon()).makine);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const kalan = () => o().sahip.sorgu<{ op: number }>("SELECT op_no AS op FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND durum = 'bekliyor' ORDER BY sira", [h.hedefEmir.id]);
    const adimlar = await kalan();
    assert.deepEqual(adimlar.map((a) => a.op).slice(-2), [20, 30], 'parça tekrar adımından ve emrin kalan adımından geçer');
    for (let i = 0; i < adimlar.length; i += 1) await say(h.hedefEmir.id, 2);
    assert.deepEqual(await kalan(), []);
    assert.deepEqual(await o().sahip.tek('SELECT durum, saglam_adet AS saglam FROM uretim_emri WHERE id = $1', [h.hedefEmir.id]), { durum: 'bitti', saglam: 2 });
    assert.deepEqual(await ana(), { durum: 'bitti', saglam: 8 });
  });

  test('tablo: kayıt başına tek bekleyen, kapanan öneri değişmez, neden ve kapatan zorunlu, satır silinmez', async () => {
    const { id } = await ikinciAdimda();
    const h = await hatali(id, 2);
    const oneri = await oner(h.kayitId);
    const sql = (metin: string, p: unknown[] = [oneri.id]) => o().sahip.sorgu(metin, p);
    await assert.rejects(sql(`INSERT INTO uretim_emirleri_rework_onerisi (hatali_kaydi_id, ciddiyet, ncr_kimlik, oneren_kisi_id, durum, onaya_dustu)
      SELECT hatali_kaydi_id, 'Minör', 'x', oneren_kisi_id, 'bekliyor', now() FROM uretim_emirleri_rework_onerisi WHERE id = $1`), /bekleyen_tek/);
    await assert.rejects(sql("UPDATE uretim_emirleri_rework_onerisi SET durum = 'geri_verildi', kapandi = now(), kapatan_kisi_id = oneren_kisi_id WHERE id = $1"), /kapanis/);
    await assert.rejects(sql("UPDATE uretim_emirleri_rework_onerisi SET durum = 'acildi' WHERE id = $1"), /kapanis/);
    await assert.rejects(sql("UPDATE uretim_emirleri_rework_onerisi SET aciklama = 'ORN' WHERE id = $1"), /sürümü artar/);
    await assert.rejects(sql("UPDATE uretim_emirleri_rework_onerisi SET karar_notu = 'ORN' WHERE id = $1"), /önerilen karar değişmez/);
    await assert.rejects(sql('DELETE FROM uretim_emirleri_rework_onerisi WHERE id = $1'), /silinmez/);
    assert.equal((await komut('kalite', oneri, 'geri-cek', { surum: 1 })).durum, 200);
    await assert.rejects(sql("UPDATE uretim_emirleri_rework_onerisi SET durum = 'bekliyor', kapandi = NULL, kapatan_kisi_id = NULL WHERE id = $1"), /geri gitmez/);
  });
});
