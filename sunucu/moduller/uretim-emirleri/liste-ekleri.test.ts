import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { izlemeEmirSemasi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { planBitisiCozucusu, planZamaniCozucusu, uretimEmriAc } from './disari.ts';
import type { IsEmriGirdisi } from './disari.ts';
import { bitenEmirler, emirAc, emirAyrintisi, izlemeListesi } from './servis.ts';
import { HATALI_LISTE_SINIRI } from './sorgular.ts';

// 4081: izleme listesi planlanan başlangıç ve bitişi (canlı plan, çözücüyle), termini, kapanış anını ve hatalı adedi taşır; olmayan değer null.
describe('uretim-emirleri liste ekleri (4081, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let yoneticiId = 0;
  let projeId = 0;
  let tipId = 0;
  let urunNo = 0;
  let revId = 0;
  let istasyonId = 0;
  let makineId = 0;
  let planlamaci: Kullanici;

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const adim = (sira: number): IsEmriGirdisi => ({
    sira, opNo: sira * 10, ad: `Adım ${sira}`, operasyonTipiId: tipId, kaynak: { tur: 'makine', id: makineId },
    ayarSuresiDk: '10', birimSureDk: '1.5', terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
  });
  const listedeki = async (id: number) => {
    const { emirler } = await o().vt.tx((db) => izlemeListesi(db, undefined, true, true));
    const e = emirler.find((x) => x.id === id);
    assert.ok(e, 'emir listede');
    return izlemeEmirSemasi.parse(e);
  };

  before(async () => {
    ortam = await testVeritabaniKur('uretim_liste_ekleri');
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: 'dogru-parola-1' }));
    projeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('UE.LEK', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    const rol = await ortam.vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'planlama_proje'");
    const yoneticiRolu = await ortam.vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    planlamaci = (await ortam.vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: 'Deneme Planlamacı', kullaniciAdi: 'planlama', parola: 'dogru-parola-1' });
      await rolAta(db, yoneticiId, yeni, rol!.id);
      await rolAl(db, yoneticiId, yeni, yoneticiRolu!.id);
      return kullaniciYukle(db, yeni);
    }))!;
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('LEK-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('LEK-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    urunNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('lek-dnm-1', 'mamul', 'LEK-DNM-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'lek-dnm-1', com: { ad: 'Deneme mamul' } }), yoneticiId]))!.no;
    revId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id",
      [urunNo, yoneticiId]))!.id;
    const im = await ortam.sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('LEKM', 'Deneme Merkezi') RETURNING id");
    istasyonId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ('LEKI', 'Deneme İstasyonu', $1) RETURNING id", [im?.id]))!.id;
    makineId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO makine (kod, ad, istasyon_id) VALUES ('LEKMK', 'Tezgah', $1) RETURNING id", [istasyonId]))!.id;
    await ortam.sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi', [istasyonId]);
  });
  after(async () => { planZamaniCozucusu(null); planBitisiCozucusu(null); await ortam?.kaldir(); });

  test('iş emirli emir: planlanan zaman adımların canlı plandaki ilk başlangıcı ve planın verdiği emir bitişidir; termin teslim günüdür; hatalı kaydı yoksa 0', async () => {
    const { uretimEmriId: id } = await o().vt.tx((db) => uretimEmriAc(db, planlamaci, {
      malzemeNo: urunNo, adet: 10, teslim: '2026-12-20', kaynakRotaRevizyonId: revId, projeId, isEmirleri: [1, 2, 3, 4, 5].map(adim),
    }));
    const [ie1, ie2, ...kaliteAdimlari] = (await o().sahip.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [id])).map((r) => r.id);
    const istenen: number[][] = [];
    planZamaniCozucusu(async (_db, idler) => {
      istenen.push([...idler]);
      // İlk satır en erken başlangıç değil: karşılaştırmayla bulunmalı.
      return [
        { isEmriId: ie2!, baslangic: '2026-12-05T10:00:00.000Z', bitis: '2026-12-05T12:00:00.000Z' },
        { isEmriId: ie1!, baslangic: '2026-12-04T06:00:00.000Z', bitis: '2026-12-05T11:00:00.000Z' },
        { isEmriId: ie2!, baslangic: '2026-12-05T08:00:00.000Z', bitis: '2026-12-06T15:00:00.000Z' },
        { isEmriId: 999_999, baslangic: '2026-01-01T00:00:00.000Z', bitis: '2027-01-01T00:00:00.000Z' },
      ];
    });
    // 5657: bitiş plan modülünün hesabıdır; adımların en geç yeri bitiş diye yazılmaz.
    let bitis: string | null = null;
    planBitisiCozucusu(async (_db, idler) => new Map(idler.map((x) => [x, { bitis, enAz: '2026-12-06T15:00:00.000Z', eksikAdim: bitis === null ? 3 : 0, donusBilinmiyor: bitis === null }])));
    const bos = await listedeki(id);
    assert.deepEqual([bos.planBaslangic, bos.planBitis, bos.planEksikAdim, bos.planDonusuBilinmiyor], ['2026-12-04T06:00:00.000Z', null, 3, true]);
    bitis = '2026-12-07T09:00:00.000Z';
    const e = await listedeki(id);
    assert.deepEqual([e.planBitis, e.planEksikAdim, e.planDonusuBilinmiyor], [bitis, 0, false]);
    assert.equal(e.termin, '2026-12-20');
    assert.equal(e.kapanis, null);
    assert.equal(e.hataliAdet, 0);
    assert.ok(istenen.some((l) => l.includes(ie1!) && l.includes(ie2!)), 'çözücüye emrin iş emirleri gider');
    // Hatalı adet adımlar boyunca adetlerin toplamıdır (kayıt sayısı ya da tek adımın adedi değil): 2 + 1 + 2 = 5, 3 kayıt.
    const neden = (await o().sahip.tek<{ id: number }>("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('LEK-H1', 'Ölçü dışı', 961) RETURNING id"))!.id;
    for (const [i, [ie, adet]] of ([[ie1!, 2], [ie1!, 1], [ie2!, 2]] as const).entries()) {
      // Her kaydın kendi kalite adımı vardır (kalite_is_emri_id tekil).
      await o().sahip.sorgu(
        `INSERT INTO uretim_emirleri_hatali_kaydi (uretim_emri_id, is_emri_id, hedef_emir_id, kalite_is_emri_id, hurda_nedeni_id, adet, kisi_id)
         VALUES ($1, $2, $1, $3, $4, $5, $6)`, [id, ie, kaliteAdimlari[i]!, neden, adet, yoneticiId]);
    }
    assert.equal((await listedeki(id)).hataliAdet, 5);
    planZamaniCozucusu(null); planBitisiCozucusu(null);
    const kayitsiz = await listedeki(id);
    assert.deepEqual([kayitsiz.planBaslangic, kayitsiz.planBitis, kayitsiz.planEksikAdim], [null, null, undefined], 'çözücü kayıtsızken planlanan yok');
  });

  test('hatalı kayıt sayısı liste sınırına ulaşınca hatalı adet null (eksik toplam gösterilmez)', async () => {
    const { uretimEmriId: id } = await o().vt.tx((db) => uretimEmriAc(db, planlamaci, {
      malzemeNo: urunNo, adet: 10, teslim: null, kaynakRotaRevizyonId: revId, projeId,
      isEmirleri: Array.from({ length: HATALI_LISTE_SINIRI + 1 }, (_, i) => adim(i + 1)),
    }));
    // İlk adım hatalının adımı; kalanlar kayıt başına bir kalite adımı (kalite_is_emri_id tekil).
    const [ie1, ...kaliteAdimlari] = (await o().sahip.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [id])).map((r) => r.id);
    const neden = (await o().sahip.tek<{ id: number }>("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('LEK-H2', 'Çapak', 962) RETURNING id"))!.id;
    const ekle = (kalite: readonly number[]) => o().sahip.sorgu(
      `INSERT INTO uretim_emirleri_hatali_kaydi (uretim_emri_id, is_emri_id, hedef_emir_id, kalite_is_emri_id, hurda_nedeni_id, adet, kisi_id)
       SELECT $1, $2, $1, k, $3, 1, $4 FROM unnest($5::int[]) AS k`, [id, ie1!, neden, yoneticiId, [...kalite]]);
    await ekle(kaliteAdimlari.slice(0, HATALI_LISTE_SINIRI - 1));
    assert.equal((await listedeki(id)).hataliAdet, HATALI_LISTE_SINIRI - 1, 'sınırın altında toplam');
    await ekle(kaliteAdimlari.slice(HATALI_LISTE_SINIRI - 1));
    assert.equal((await listedeki(id)).hataliAdet, null, 'sınıra ulaşınca null');
  });

  test('4922: listedeki biten adet emir sayfasıyla aynıdır: ilk adımda 14 sayılan 12 adetlik emirde 0, son adımdan 5 çıkınca 5', async () => {
    const { uretimEmriId: id } = await o().vt.tx((db) => uretimEmriAc(db, planlamaci, {
      malzemeNo: urunNo, adet: 12, teslim: null, kaynakRotaRevizyonId: revId, projeId, isEmirleri: [adim(1), adim(2)],
    }));
    const [ilk, son] = (await o().sahip.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [id])).map((r) => r.id);
    const say = (isEmriId: number, adet: number) => o().sahip.sorgu(
      "INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, duzeltme, zaman, is_emri_id) VALUES ($1, $2, $3, 'saglam', $4, false, '2026-12-05T08:00:00Z', $5)",
      [id, yoneticiId, istasyonId, adet, isEmriId]);
    const ayni = async () => {
      const liste = await listedeki(id);
      const sayfa = (await o().vt.tx((db) => emirAyrintisi(db, id))).emir;
      assert.deepEqual(liste.bitenUrun, sayfa.bitenUrun);
      return liste;
    };
    assert.deepEqual((await ayni()).bitenUrun, { adet: 0, opNo: 20 }, 'sayım yok');
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'basladi', baslama = '2026-12-05T06:00:00Z', istasyon_id = $2 WHERE id = $1", [id, istasyonId]);
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = '2026-12-05T06:00:00Z' WHERE id = $1", [ilk!]);
    await say(ilk!, 14);
    const l = await ayni();
    assert.deepEqual([l.canli?.saglam, l.bitenUrun], [14, { adet: 0, opNo: 20 }], 'o anki adımın sayacı biten ürün değildir');
    await say(son!, 5);
    assert.deepEqual((await ayni()).bitenUrun, { adet: 5, opNo: 20 });
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'bitti', bitis = '2026-12-05T10:00:00Z', saglam_adet = 11 WHERE id = $1", [id]);
    const { satirlar } = await o().vt.tx((db) => bitenEmirler(db, { durum: null, ara: null }, true, { sayfa: 1 }));
    assert.deepEqual(satirlar.find((x) => x.id === id)?.bitenUrun, { adet: 11, opNo: null }, 'biten emirde kapanış adedi');
  });

  test('4990: üretimi başlamış emir iptal edilince Bitenler listesinde ve emir sayfasında biten ürün boştur', async () => {
    const { uretimEmriId: id } = await o().vt.tx((db) => uretimEmriAc(db, planlamaci, {
      malzemeNo: urunNo, adet: 12, teslim: null, kaynakRotaRevizyonId: revId, projeId, isEmirleri: [adim(1), adim(2)],
    }));
    await o().sahip.sorgu(
      `INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, duzeltme, zaman, is_emri_id)
       SELECT $1, $2, $3, 'saglam', 7, false, '2026-12-05T08:00:00Z', min(id) FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1`, [id, yoneticiId, istasyonId]);
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'iptal', baslama = now(), bitis = now() WHERE uretim_emri_id = $1 AND id <> (SELECT min(id) FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1)", [id]);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [id]);
    const { satirlar } = await o().vt.tx((db) => bitenEmirler(db, { durum: null, ara: null }, true, { sayfa: 1 }));
    const sayfa = (await o().vt.tx((db) => emirAyrintisi(db, id))).emir;
    assert.deepEqual([satirlar.find((x) => x.id === id)?.bitenUrun, sayfa.bitenUrun], [{ adet: null, opNo: null }, { adet: null, opNo: null }]);
  });

  test('iş emirsiz emir: hatalı adet, termin ve plan null; tamamlanmış kapanışın anı gelir, açık kapanışta null', async () => {
    const { emir } = await o().vt.tx((db) => emirAc(db, yoneticiId, { parcaNo: 'ORN-1', parcaAd: 'Deneme Parçası', adet: 5, istasyonId }));
    let e = await listedeki(emir.id);
    assert.deepEqual([e.hataliAdet, e.termin, e.planBaslangic, e.kapanis], [null, null, null, null]);
    await o().sahip.sorgu("INSERT INTO uretim_emirleri_kapanis (uretim_emri_id, durum) VALUES ($1, 'acik')", [emir.id]);
    assert.equal((await listedeki(emir.id)).kapanis, null, 'açık kapanış');
    await o().sahip.sorgu("UPDATE uretim_emirleri_kapanis SET durum = 'tamam', eski = true, tamamlanma = '2026-11-30T14:00:00Z' WHERE uretim_emri_id = $1", [emir.id]);
    e = await listedeki(emir.id);
    assert.equal(e.kapanis !== null && e.kapanis !== undefined ? new Date(e.kapanis).toISOString() : null, '2026-11-30T14:00:00.000Z');
  });
});
