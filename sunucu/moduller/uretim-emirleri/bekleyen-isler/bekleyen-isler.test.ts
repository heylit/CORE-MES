import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { before, describe, test } from 'node:test';
import { bekleyenIslerCevabi, type BekleyenIs } from '#paylasilan/sozlesme/bekleyen-isler.ts';
import type { IsAcmaCevabi } from '#paylasilan/sozlesme/is-acma.ts';
import type { ReworkOnerisi } from '#paylasilan/sozlesme/rework-onerisi.ts';
import { arsiveAl } from '../arsiv.ts';
import { elleDuzelt } from '../elle-hareket.ts';
import { hataliOrtami } from '../hatali-ortak.test.ts';
import { hataliKarariVer } from '../hatali-parca.ts';
import { emirSayim } from '../disari.ts';
import { bekleyenIsSirasi, kayiptanFazlaVazgecis, telafiBekler, telafiKalani, TELAFI_EKSIK_DEGISTI, vazgecistenDusen } from '../kurallar.ts';

// Veriler uydurmadır.
describe('bekleyen işlerin kuralları (saf)', () => {
  test('sıra: emri bitmiş ve müşterisi bekleyen, geciken, eski', () => {
    const is = (ad: string, bitti: boolean, termin: string | null, gecikti: boolean, bekliyor: string) => ({ ad, emir: { bitti }, musteriTermini: termin, gecikti, bekliyor });
    const isler = [
      is('yeni', false, null, false, '2026-12-28T10:00:00Z'), is('eski', false, '2026-12-29', false, '2026-12-28T08:00:00Z'), is('geciken', false, null, true, '2026-12-20T08:00:00Z'),
      is('biten ama müşterisiz', true, null, false, '2026-12-28T07:00:00Z'), is('müşterisi bekleyen', true, '2027-01-05', false, '2026-12-28T11:00:00Z'),
    ];
    assert.deepEqual(isler.sort(bekleyenIsSirasi).map((i) => i.ad), ['müşterisi bekleyen', 'geciken', 'biten ama müşterisiz', 'eski', 'yeni']);
  });
  test('vazgeçilen düşer; vazgeçilenin telafisi açılırsa sonraki hurda örtülmez', () => {
    assert.deepEqual([telafiKalani(5, 0), telafiKalani(5, 3), telafiKalani(3, 3), telafiKalani(0, 3)], [5, 2, 0, 0]);
    // 5 eksiğin 3'ünden vazgeçilmiş: ilk 2 kalan eksiktir, fazlası vazgeçilenden düşer.
    assert.deepEqual([vazgecistenDusen(2, 5, 3), vazgecistenDusen(4, 5, 3), vazgecistenDusen(9, 5, 3), vazgecistenDusen(4, 5, 0)], [0, 2, 3, 0]);
  });
  test('5453: azalan hurdanın vazgeçileni düşer; kaybı aşmayan durur', () => {
    const f = (vazgecilen: number, hurda: number, red = 0, onceki = 0) => kayiptanFazlaVazgecis(vazgecilen, { hurda, red, onceki });
    assert.deepEqual([f(2, 0), f(2, 1), f(2, 2), f(2, 5), f(2, 1, 1), f(2, 3, 0, 2), f(0, 0)], [2, 1, 0, 0, 0, 1, 0]);
  });
  test('biten emrin eksiği yalnız onaylı siparişin sevk edilmemiş kalanı varken bekler', () => {
    assert.deepEqual([['onayli', 9], ['onayli', 10], ['kapandi', 0], ['iptal', 0]].map(([siparis, sevk]) => telafiBekler({ siparis: siparis as string, miktar: 10, sevk: sevk as number })),
      [true, false, false, false]);
  });
});

describe('bekleyen işler (gerçek PostgreSQL)', () => {
  const { hatali, ikinciAdimda, istek, kim, kisiEkle, o, op, tx, yonetici } = hataliOrtami('uretim_bekleyen_isler');
  let tipId = 0;
  before(async () => {
    await kisiEkle('kalite', 'kalite');
    tipId = (await o().sahip.tek<{ id: number }>("SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'HI-T'"))!.id;
  });
  const liste = async (kisi = 'planlama_proje'): Promise<BekleyenIs[]> => {
    const c = await istek(kisi, 'GET', '/adimli-emirler/bekleyen-isler');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return bekleyenIslerCevabi.parse(c.govde).isler;
  };
  const emrin = async (id: number) => (await liste()).filter((i) => i.emir.id === id);
  const tamam = async <T>(kisi: string, yol: string, govde: unknown): Promise<T> => {
    const c = await istek<T>(kisi, 'POST', yol, govde);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde;
  };
  const oner = async (kayit: number) => (await tamam<{ oneri: ReworkOnerisi }>('kalite', `/kalite-merkezi/hatali/${kayit}/karar`,
    { karar: 'rework', ncrKimlik: randomUUID(), ciddiyet: 'Minör', not: null, onerilenIs: { aciklama: 'ORN çapak' } })).oneri;
  const karar = (kayit: number, k: 'rework' | 'hurda') => tx((db) => hataliKarariVer(db, yonetici(), kayit, { karar: k, not: null, ncrKimlik: null }));
  const surum = async (emir: number) => (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [emir]))!.surum;
  const adim = { ad: 'ORN rework', operasyonTipiId: 0, kaynak: null, ayarSuresiDk: null, birimSureDk: '2', terminGun: null, aciklama: null };
  const bildirimler = (tur: string, oneri: number) => o().sahip.sorgu<{ kim: string; acik: boolean }>(
    `SELECT k.kullanici_adi AS kim, b.yapildi IS NULL AS acik FROM bildirim_kaydi b JOIN kisi k ON k.id = b.kisi_id WHERE b.tur = $1 AND b.tekil_anahtar LIKE $2 AND k.kullanici_adi <> 'yonetici' ORDER BY b.id`, [tur, `%:${String(oneri)}%`]);

  test('K37: öneri düşünce planlamanın listesine ve bildirimine gelir; onaylanınca ikisinden de kalkar', async () => {
    const { id } = await ikinciAdimda();
    const h = await hatali(id, 2, { aciklama: 'ORN operatör notu' });
    assert.deepEqual(await emrin(id), []);
    const oneri = await oner(h.kayitId);
    const [is] = await emrin(id);
    assert.deepEqual([is?.tur, is?.adet, is?.emir.bitti, is?.kisi, is?.gecikti, is?.rework?.opNo, is?.rework?.neden, is?.rework?.aciklama, is?.rework?.oneri?.id, is?.rework?.oneri?.aciklama, is?.rework?.hedefEmir.id, is?.rework?.oncekiGeriVerme],
      ['oneri', 2, false, 'Deneme kalite', false, 20, 'Deneme takım kırılması', 'ORN operatör notu', oneri.id, 'ORN çapak', h.hedefEmir.id, null]);
    assert.deepEqual(await bildirimler('uretim-emirleri.rework-onay-bekliyor', oneri.id), [{ kim: 'planlama_proje', acik: true }]);
    const pencerede = async () => (await istek<IsAcmaCevabi>('planlama_proje', 'GET', `/adimli-emirler/${id}/is-acma`)).govde.rework.kayitlar.map((k) => [k.id, k.karar, k.oneri]);
    assert.deepEqual(await pencerede(), [[h.kayitId, null, 'bekliyor']], 'iş açma penceresi öneriyi söyler');
    await tamam('planlama_proje', `/rework-onerileri/${oneri.id}/onayla`, { surum: oneri.surum, adim: { ...adim, operasyonTipiId: tipId } });
    assert.deepEqual(await emrin(id), []);
    assert.deepEqual(await pencerede(), [[h.kayitId, 'rework', null]]);
    assert.deepEqual(await bildirimler('uretim-emirleri.rework-onay-bekliyor', oneri.id), [{ kim: 'planlama_proje', acik: false }]);
  });

  test('K38: geri verilen öneri listeden düşer, önerene nedeniyle bir kez döner; yeniden önerilince önceki neden görünür. Geri çekilen de düşer', async () => {
    const { id } = await ikinciAdimda();
    const h = await hatali(id, 1);
    const ilk = await oner(h.kayitId);
    await tamam('planlama_proje', `/rework-onerileri/${ilk.id}/geri-ver`, { surum: ilk.surum, neden: 'ORN ölçü yok' });
    assert.deepEqual(await emrin(id), []);
    assert.deepEqual(await bildirimler('uretim-emirleri.rework-onerisi-dondu', ilk.id), [{ kim: 'kalite', acik: true }]);
    assert.deepEqual((await bildirimler('uretim-emirleri.rework-onay-bekliyor', ilk.id)).map((b) => b.acik), [false]);
    const yeni = await oner(h.kayitId);
    assert.deepEqual((await emrin(id)).map((i) => [i.rework?.oneri?.id, i.rework?.oncekiGeriVerme]), [[yeni.id, 'ORN ölçü yok']]);
    await tamam('kalite', `/rework-onerileri/${yeni.id}/geri-cek`, { surum: yeni.surum });
    assert.deepEqual(await emrin(id), []);
    assert.deepEqual((await bildirimler('uretim-emirleri.rework-onay-bekliyor', yeni.id)).map((b) => b.acik), [false]);
    assert.deepEqual(await bildirimler('uretim-emirleri.rework-onerisi-dondu', yeni.id), []);
  });

  test('emir arşivlenince bekleyen öneri düşer ve önerene haber gider', async () => {
    const { id } = await ikinciAdimda();
    const oneri = await oner((await hatali(id, 1)).kayitId);
    await tx(async (db) => arsiveAl(db, kim('planlama_proje'), id, await surum(id)));
    assert.deepEqual(await emrin(id), []);
    assert.deepEqual((await bildirimler('uretim-emirleri.rework-onerisi-dondu', oneri.id)).map((b) => b.kim), ['kalite']);
    assert.deepEqual((await bildirimler('uretim-emirleri.rework-onay-bekliyor', oneri.id)).map((b) => b.acik), [false]);
  });

  test('K25, K26: öneriden önce karar verilmiş boş adım listededir; doldurulunca ve emri durunca düşer', async () => {
    const [a, b] = [await ikinciAdimda(), await ikinciAdimda()];
    const [ha, hb] = [await hatali(a.id, 2), await hatali(b.id, 2)];
    await karar(ha.kayitId, 'rework');
    await karar(hb.kayitId, 'rework');
    const [is] = await emrin(a.id);
    assert.deepEqual([is?.tur, is?.kisi, is?.rework?.oneri, is?.rework?.hataliKaydiId], ['doldur', 'Deneme Yönetici', null, ha.kayitId]);
    const yol = `/adimli-emirler/${String(ha.hedefEmir.id)}/is-emirleri/${String(is!.rework!.reworkIsEmriId)}/rework-adimi`;
    await tamam('planlama_proje', yol, { ...adim, operasyonTipiId: tipId, surum: is!.rework!.hedefEmir.surum });
    assert.deepEqual(await emrin(a.id), []);
    assert.equal((await emrin(b.id)).length, 1);
    await tx(async (db) => arsiveAl(db, kim('planlama_proje'), hb.hedefEmir.id, await surum(hb.hedefEmir.id)));
    assert.deepEqual(await emrin(b.id), []);
  });

  test('K37: hurdayla eksilen adet telafi işidir; nedenle kapanır, yeni hurdada yalnız yenisi döner, vazgeçilenin telafisi açılınca sonraki hurda örtülmez', async () => {
    const { id } = await ikinciAdimda(20, 3);
    await karar((await hatali(id, 2)).kayitId, 'hurda');
    const [is] = await emrin(id);
    assert.deepEqual([is?.tur, is?.adet, is?.rework, is?.telafi, is?.kisi], ['telafi', 2, null, { hurda: 2, red: 0, onceki: 0, vazgecilen: 0 }, null]);
    const yol = `/adimli-emirler/${String(id)}/telafi-gerekmiyor`;
    assert.equal((await istek('kalite', 'POST', yol, { adet: 2, neden: 'ORN' })).durum, 403);
    assert.equal((await istek('planlama_proje', 'POST', yol, { adet: 2, neden: ' ' })).durum, 400);
    const eski = await istek<{ mesaj: string }>('planlama_proje', 'POST', yol, { adet: 1, neden: 'ORN stoktan verildi' });
    assert.deepEqual([eski.durum, eski.govde.mesaj], [409, TELAFI_EKSIK_DEGISTI]);
    await tamam('planlama_proje', yol, { adet: 2, neden: 'ORN stoktan verildi' });
    assert.deepEqual(await emrin(id), []);
    assert.equal((await istek('planlama_proje', 'POST', yol, { adet: 2, neden: 'ORN ikinci' })).durum, 409);
    await karar((await hatali(id, 1)).kayitId, 'hurda');
    assert.deepEqual((await emrin(id)).map((i) => [i.adet, i.telafi?.vazgecilen]), [[1, 2]]);
    // Vazgeçilen 2 ile kalan 1 için birlikte 3 adet telafi açılmış sayılır; ardından gelen hurda görünür.
    await o().sahip.sorgu("INSERT INTO uretim_emirleri_telafi_vazgecisi (kaynak_emir_id, adet, neden, kisi_id) VALUES ($1, -2, 'ORN telafi açıldı', $2)", [id, yonetici().id]);
    assert.deepEqual((await emrin(id)).map((i) => [i.adet, i.telafi?.vazgecilen]), [[3, 0]]);
    await assert.rejects(o().sahip.sorgu('DELETE FROM uretim_emirleri_telafi_vazgecisi WHERE kaynak_emir_id = $1', [id]));
  });

  test('5453: vazgeçilen hurda sonradan azaltılınca vazgeçilen de düşer, sonraki hurda görünür', async () => {
    for (const yol of ['terminal', 'elle'] as const) {
      const { id } = await ikinciAdimda(20, 3);
      const nedeni = (await o().sahip.tek<{ id: number }>("SELECT id FROM hurda_nedeni WHERE kod = 'HI-TK'"))!.id;
      const hurda = (adet: number) => tx((db) => emirSayim(db, op(), id, { tur: 'hurda', adet, hurdaNedeniId: nedeni }));
      const kalan = async () => (await emrin(id)).map((i) => [i.adet, i.telafi?.vazgecilen]);
      await hurda(2);
      await tamam('planlama_proje', `/adimli-emirler/${String(id)}/telafi-gerekmiyor`, { adet: 2, neden: 'ORN stoktan verildi' });
      assert.deepEqual(await kalan(), []);
      if (yol === 'terminal') await hurda(-2);
      else {
        const sayimId = (await o().sahip.tek<{ id: number }>("SELECT max(id)::int AS id FROM uretim_sayimi WHERE emir_id = $1 AND tur = 'hurda'", [id]))!.id;
        const duzelt = (adet: number, hurdaNedeniId: number | null) => tx((db) => elleDuzelt(db, yonetici(), id, { sayimId, adet, hurdaNedeniId, neden: 'ORN yanlış girildi' }));
        const baska = (await o().sahip.tek<{ id: number }>("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('HI-5453', 'ORN başka neden', 9453) RETURNING id"))!.id;
        await duzelt(2, baska);
        assert.deepEqual(await kalan(), [], 'yalnız nedeni değişen hurdanın vazgeçileni durur');
        await duzelt(0, null);
      }
      await hurda(1);
      assert.deepEqual(await kalan(), [[1, 0]], yol);
      await hurda(-1);
      assert.deepEqual(await kalan(), [], `${yol}: vazgeçilmemiş hurda azalınca vazgeçilen eksiye inmez`);
      await hurda(3);
      assert.deepEqual(await kalan(), [[3, 0]], yol);
    }
  });

  test('K37: biten emrin eksiği yalnız siparişi hâlâ eksikken listededir; müşterisi bekleyen iş en başa geçer', async () => {
    const { id, ie2 } = await ikinciAdimda(20, 3);
    await karar((await hatali(id, 2)).kayitId, 'hurda');
    const s = o().sahip;
    const tek = async (sql: string, p: unknown[]): Promise<number> => (await s.tek<{ id: number }>(sql, p))!.id;
    const bitir = (emir: number) => s.tx(async (db) => {
      await db.sorgu('ALTER TABLE uretim_emri DISABLE TRIGGER USER');
      await db.sorgu("UPDATE uretim_emri SET durum = 'bitti', bitis = now(), saglam_adet = 18 WHERE id = $1", [emir]);
      await db.sorgu('ALTER TABLE uretim_emri ENABLE TRIGGER USER');
    });
    assert.ok(ie2 > 0);
    await bitir(id);
    assert.deepEqual(await emrin(id), [], 'siparişsiz biten emir');
    const kisi = yonetici().id;
    const urun = (await s.tek<{ no: number }>('SELECT malzeme_no AS no FROM uretim_emri WHERE id = $1', [id]))!.no;
    const firma = await tek("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('ORN Firma', 'musteri', $1) RETURNING id", [kisi]);
    const siparis = await tek(
      `INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id, onaylayan_id, onay_zamani)
       VALUES ('ORN-SS-BI', 'onayli', $1, '2026-12-01', '2027-03-10', 20, $2, $2, '2026-12-01T08:00:00Z') RETURNING id`, [firma, kisi]);
    const satir = await tek('INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat) VALUES ($1, 1, $2, 20, 5) RETURNING id', [siparis, urun]);
    const proje = await tek("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORN.BI', 'Deneme proje', $1) RETURNING id", [kisi]);
    await s.sorgu('INSERT INTO projeler_proje_siparis (proje_id, siparis_id, ana, ekleyen_id) VALUES ($1, $2, true, $3)', [proje, siparis, kisi]);
    await s.sorgu('UPDATE uretim_emri SET siparis_satiri_id = $2, proje_id = $3 WHERE id = $1', [id, satir, proje]);
    const [ilk] = await liste();
    assert.deepEqual([ilk?.emir.id, ilk?.tur, ilk?.emir.bitti, ilk?.musteriTermini], [id, 'telafi', true, '2027-03-10']);
    // Bitmiş emir açık listede yoktur; satırı bu cevapla gelir. Hiçbir işin emri satırsız, hiçbir satır işsiz kalmaz.
    const c = bekleyenIslerCevabi.parse((await istek('planlama_proje', 'GET', '/adimli-emirler/bekleyen-isler')).govde);
    assert.deepEqual(new Set(c.emirler?.map((e) => e.id)), new Set(c.isler.map((i) => i.emir.id)));
    const satiri = c.emirler?.find((e) => e.id === id);
    assert.deepEqual([satiri?.durum, satiri?.adet, satiri?.sonDurum], ['bitti', 20, null]);
    await s.sorgu("UPDATE siparisler_siparis SET durum = 'kapandi' WHERE id = $1", [siparis]);
    assert.deepEqual(await emrin(id), [], 'siparişi kapanmış emir');
  });

  test('1 iş gününü geçen iş gecikmiştir; kişi yalnız yapabileceği işi görür', async () => {
    const { id } = await ikinciAdimda();
    const oneri = await oner((await hatali(id, 1)).kayitId);
    await o().sahip.tx(async (db) => {
      await db.sorgu('ALTER TABLE uretim_emirleri_rework_onerisi DISABLE TRIGGER USER');
      await db.sorgu("UPDATE uretim_emirleri_rework_onerisi SET onerildi = now() - interval '10 days', onaya_dustu = now() - interval '10 days' WHERE id = $1", [oneri.id]);
      await db.sorgu('ALTER TABLE uretim_emirleri_rework_onerisi ENABLE TRIGGER USER');
    });
    assert.deepEqual((await emrin(id)).map((i) => i.gecikti), [true]);
    assert.equal((await istek('operator', 'GET', '/adimli-emirler/bekleyen-isler')).durum, 403);
    assert.equal((await istek('kalite', 'GET', '/adimli-emirler/bekleyen-isler')).durum, 403);
  });
});
