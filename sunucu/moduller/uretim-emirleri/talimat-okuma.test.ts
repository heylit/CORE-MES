import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { TALIMAT_OKUNDU, hazirlikUyarirMi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { uretimEmriAc } from './disari.ts';
import type { IsEmriGirdisi } from './disari.ts';
import { hazirlikCozucusuKaydet, hazirlikDenetimi, isEmriHazirliklari, operasyonaOzguCozuculeriKaldir } from './hazirlik.ts';
import { durduranMaddeKodlari, hazirlikMaddeTanimlari, hazirlikMaddesiDegistir, kapaliSistemMaddeleri } from './hazirlik-maddeleri.ts';
import { ELLE_DEGISMEZ, ISTASYONSUZ_ADIM, KAPSAM_DISI, TALIMAT_OKUNMADI, hazirlikEngeli, hazirlikOnayiReddi, talimatOkumaHazirligi } from './kurallar.ts';
import { hazirlikElleEksik } from './adim-durumu.ts';
import { talimatOkunduKomutu } from './servis.ts';
import { talimatOkumalari, talimatOkumaOkuyucusuKaydet, talimatOkumaYazicisiKaydet, talimatOkunduYaz } from './talimat-okuma.ts';
import type { TalimatOkumaIstegi, TalimatOkumaOkuyucusu, TalimatOkumaYazicisi } from './talimat-okuma.ts';

// 3968 a: "Talimat okundu" ayarla açılır (varsayılan kapalı). Açıkken iş emrinin sabitlenen talimat sürümü okunmadan iş başlamaz; onay iş emri
// başına bir kezdir, yeni sürümde yeniden istenir. Defter Reçete ve Rota'dadır; burada sahte defter künyeyi olduğu gibi saklar.
describe('3968 talimat okundu (saf kural)', () => {
  test('talimatsız iş emri gerekmez; okunmamış eksik; okunmuş tamam', () => {
    assert.deepEqual(talimatOkumaHazirligi(undefined), { durum: 'yok', secildi: false });
    assert.deepEqual(talimatOkumaHazirligi({ tamam: false }), { durum: 'yok', secildi: true });
    assert.deepEqual(talimatOkumaHazirligi({ tamam: true }), { durum: 'tamam', secildi: true });
  });
  test('madde durdurur, elle onaylanmaz; yalnız okuma eksikse engel terminalin tanıdığı iletidir', () => {
    assert.equal(hazirlikUyarirMi(TALIMAT_OKUNDU), false);
    assert.equal(hazirlikOnayiReddi(TALIMAT_OKUNDU, 'eksik', 'gerekçe yeterince uzun'), ELLE_DEGISMEZ);
    assert.equal(hazirlikEngeli([TALIMAT_OKUNDU]), TALIMAT_OKUNMADI);
    assert.match(hazirlikEngeli([TALIMAT_OKUNDU, 'cnc']) ?? '', /Talimat okundu/);
  });
});

describe('3968 talimat okundu (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let yoneticiId = 0;
  let projeId = 0;
  let tipId = 0;
  let urunNo = 0;
  let rev = 0;
  let makineId = 0;
  let istasyonId = 0;
  let planlamaci: Kullanici;
  let operator: Kullanici;
  const defter: { kisiId: number; istek: TalimatOkumaIstegi }[] = [];
  const geriler: (() => void)[] = [];

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  async function kisiEkle(kullaniciAdi: string, rolKodu: string): Promise<Kullanici> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    const yoneticiRolu = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    if (!rol || !yoneticiRolu) throw new Error('rol yok');
    const k = await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: 'dogru-parola-1' });
      await rolAta(db, yoneticiId, yeni, rol.id);
      await rolAl(db, yoneticiId, yeni, yoneticiRolu.id);
      return kullaniciYukle(db, yeni);
    });
    if (k === null) throw new Error('kullanıcı yüklenemedi');
    return k;
  }
  const adim = (sira: number, talimatSurumu: number | null): IsEmriGirdisi => ({
    sira, opNo: sira * 10, ad: `Adım ${sira}`, operasyonTipiId: tipId, kaynak: { tur: 'makine', id: makineId },
    ayarSuresiDk: '10', birimSureDk: '1.5', terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu, kontrolListesi: [],
  });
  const emirAc = (adimlar: IsEmriGirdisi[]) => o().vt.tx((db) => uretimEmriAc(db, planlamaci, {
    malzemeNo: urunNo, adet: 5, teslim: null, kaynakRotaRevizyonId: rev, projeId, isEmirleri: adimlar,
  }));
  const ayar = (acik: boolean) => o().sahip.sorgu('UPDATE uretim_emirleri_hazirlik_maddesi SET acik = $1 WHERE kod = $2', [acik, TALIMAT_OKUNDU]);
  const hal = async (uretimEmriId: number, isEmriId: number) =>
    (await o().vt.okumaTx((db) => isEmriHazirliklari(db, uretimEmriId, [isEmriId]))).get(isEmriId)?.get(TALIMAT_OKUNDU)?.hal;
  const engel = (uretimEmriId: number, isEmriId: number) =>
    o().vt.okumaTx((db) => hazirlikDenetimi(db, { uretimEmriId, isEmriId, istasyonId, kisiId: operator.id }));

  // Sahte defter: (kişi, künye, iş emri) tek kayıt; okuma yalnız aynı künyede (sürüm dahil) tamamdır.
  const okuyucu: TalimatOkumaOkuyucusu = async (_db, istek) => new Map(istek.map((x) => {
    const k = defter.find((d) => d.istek.isEmriId === x.isEmriId && JSON.stringify(d.istek.talimat) === JSON.stringify(x.talimat));
    return [x.isEmriId, { tamam: k !== undefined, kisiId: k?.kisiId ?? null, an: k === undefined ? null : '2026-11-30T06:00:00.000Z' }];
  }));
  const yazici: TalimatOkumaYazicisi = async (_db, kullanici, istek) => { defter.push({ kisiId: kullanici.id, istek }); };

  before(async () => {
    geriler.push(operasyonaOzguCozuculeriKaldir());
    for (const m of ['cnc', 'cizim', 'yayin', 'makine', 'malzeme', 'rota', 'takim-omru', 'takim-hazirla', 'aparat', 'olcu-aleti', 'talimat'] as const) {
      const onceki = hazirlikCozucusuKaydet(m, null);
      geriler.push(() => { hazirlikCozucusuKaydet(m, onceki); });
    }
    geriler.push(talimatOkumaOkuyucusuKaydet(okuyucu), talimatOkumaYazicisiKaydet(yazici));
    ortam = await testVeritabaniKur('uretim_talimat_okuma');
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: 'dogru-parola-1' }));
    projeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('UE.TOK', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    planlamaci = await kisiEkle('planlama_proje', 'planlama_proje');
    operator = await kisiEkle('operator_a', 'operator');
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('TOK-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    await ortam.sahip.sorgu("UPDATE istasyonlar_operasyon_tipi SET aktif = false WHERE kod = 'GKK'");
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('TOK-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    urunNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('tok-dnm-1', 'mamul', 'TOK-DNM-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'tok-dnm-1', com: { ad: 'Deneme mamul' } }), yoneticiId]))!.no;
    rev = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id",
      [urunNo, yoneticiId]))!.id;
    const im = await ortam.sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('TOKM', 'Deneme Merkezi') RETURNING id");
    istasyonId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ('TOKI', 'Deneme İstasyonu', $1) RETURNING id", [im?.id]))!.id;
    makineId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO makine (kod, ad, istasyon_id) VALUES ('TOK1', 'Tezgah', $1) RETURNING id", [istasyonId]))!.id;
  });
  after(async () => { for (const g of geriler.reverse()) g(); await ortam?.kaldir(); });

  test('göç: madde varsayılan kapalı, kapatılabilir, elle değişmez; emirde "gerekmez" yazılamaz', async () => {
    const t = (await o().vt.okumaTx((db) => hazirlikMaddeTanimlari(db))).find((x) => x.kod === TALIMAT_OKUNDU);
    assert.deepEqual(t && { ad: t.ad, acik: t.acik, sistem: t.sistem, durduran: t.durduran, elle: t.elle }, { ad: 'Talimat okundu', acik: false, sistem: true, durduran: false, elle: false });
    assert.equal((await o().vt.okumaTx((db) => kapaliSistemMaddeleri(db))).has(TALIMAT_OKUNDU), true);
    assert.equal((await o().vt.okumaTx((db) => durduranMaddeKodlari(db))).has(TALIMAT_OKUNDU), true);
    const yonetici = (await o().vt.okumaTx((db) => kullaniciYukle(db, yoneticiId)))!;
    const acildi = await o().vt.tx((db) => hazirlikMaddesiDegistir(db, yonetici, TALIMAT_OKUNDU, { ad: t!.ad, kisa: t!.kisa, sira: t!.sira, acik: true, surum: t!.surum }));
    assert.equal(acildi.maddeler.find((x) => x.kod === TALIMAT_OKUNDU)?.acik, true);
    const t2 = acildi.maddeler.find((x) => x.kod === TALIMAT_OKUNDU)!;
    await o().vt.tx((db) => hazirlikMaddesiDegistir(db, yonetici, TALIMAT_OKUNDU, { ad: t2.ad, kisa: t2.kisa, sira: t2.sira, acik: false, surum: t2.surum }));
  });

  test('ayar kapalıyken okunmamış talimat başlatmayı durdurmaz ve madde gerekmez', async () => {
    await ayar(false);
    const { uretimEmriId: id, isEmriIdleri: [ie] } = await emirAc([adim(1, 3)]);
    assert.equal(await hal(id, ie!), 'gerekmez');
    assert.equal(await engel(id, ie!), null);
  });

  test('ayar açık: okunmadan başlamaz; okununca tamam ve kişi, an görünür; talimat yeni sürüme geçince yeniden istenir', async () => {
    await ayar(true);
    try {
      const { uretimEmriId: id, isEmriIdleri: [ie] } = await emirAc([adim(1, 3)]);
      assert.equal(await hal(id, ie!), 'eksik');
      assert.equal(await engel(id, ie!), TALIMAT_OKUNMADI);
      const cevap = await o().vt.tx((db) => talimatOkunduYaz(db, operator, ie!));
      assert.deepEqual(cevap, { isEmriId: ie, surum: 3 });
      const son = defter.at(-1);
      assert.deepEqual(son && { kisiId: son.kisiId, isEmriId: son.istek.isEmriId, malzemeNo: son.istek.talimat.malzemeNo, opNo: son.istek.talimat.opNo, surum: son.istek.talimat.surum }, { kisiId: operator.id, isEmriId: ie, malzemeNo: urunNo, opNo: 10, surum: 3 });
      assert.equal(await hal(id, ie!), 'tamam');
      assert.equal(await engel(id, ie!), null, 'duraklat ve devamda yeniden sorulmaz: okuma iş emrinde kalır');
      assert.deepEqual((await o().vt.okumaTx((db) => talimatOkumalari(db, [ie!]))).get(ie!), { tamam: true, kisiId: operator.id, an: '2026-11-30T06:00:00.000Z' });
      await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET talimat_surumu = 4 WHERE id = $1', [ie]);
      assert.equal(await hal(id, ie!), 'eksik', 'yeni sürüm okunmadı');
      assert.equal(await engel(id, ie!), TALIMAT_OKUNMADI);
    } finally { await ayar(false); }
  });

  test('komut: iş emri emrin iş emirlerinden olmalı; doğru iş emrinde okuma yazılır', async () => {
    const a = await emirAc([adim(1, 2)]);
    const b = await emirAc([adim(1, 2)]);
    await assert.rejects(o().vt.tx((db) => talimatOkunduKomutu(db, operator, a.uretimEmriId, b.isEmriIdleri[0]!)), /İş emri|bulunamadı/i);
    const once = defter.length;
    assert.deepEqual(await o().vt.tx((db) => talimatOkunduKomutu(db, operator, a.uretimEmriId, a.isEmriIdleri[0]!)), { isEmriId: a.isEmriIdleri[0], surum: 2 });
    assert.equal(defter.length, once + 1);
  });

  test('komut: istasyonsuz iş emrinde kapsam emrin istasyonundan denetlenir; ikisi de yoksa reddedilir', async () => {
    const { uretimEmriId: id, isEmriIdleri: [ie] } = await emirAc([adim(1, 2)]);
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET istasyon_id = NULL WHERE id = $1', [ie]);
    await o().sahip.sorgu('UPDATE uretim_emri SET istasyon_id = NULL WHERE id = $1', [id]);
    const once = defter.length;
    await assert.rejects(o().vt.tx((db) => talimatOkunduKomutu(db, operator, id, ie!)), (e: Error) => e.message === ISTASYONSUZ_ADIM);
    await o().sahip.sorgu('UPDATE uretim_emri SET istasyon_id = $2 WHERE id = $1', [id, istasyonId]);
    const kisitli = await kisiEkle('operator_kisitli', 'operator');
    const baska = await o().sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('TOKB', 'Başka Merkez') RETURNING id");
    await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2)', [kisitli.id, baska?.id]);
    await assert.rejects(o().vt.tx((db) => talimatOkunduKomutu(db, kisitli, id, ie!)), (e: Error & { kod?: string }) => e.message === KAPSAM_DISI && e.kod === 'YETKI_YOK');
    assert.equal(defter.length, once, 'reddedilen onay deftere yazılmaz');
    await o().vt.tx((db) => talimatOkunduKomutu(db, operator, id, ie!));
    assert.equal(defter.length, once + 1);
  });

  test('komut: okunmuş talimat elle "hazır değil" yapılamaz (madde elle değişmez)', async () => {
    await ayar(true);
    try {
      const { uretimEmriId: id, isEmriIdleri: [ie] } = await emirAc([adim(1, 3)]);
      await o().vt.tx((db) => talimatOkunduKomutu(db, operator, id, ie!));
      assert.equal(await hal(id, ie!), 'tamam');
      await assert.rejects(
        o().vt.tx((db) => hazirlikElleEksik(db, planlamaci, id, ie!, { madde: TALIMAT_OKUNDU, sistemHali: 'tamam', gerekce: 'elle eksik denemesi' })),
        (e: Error) => e.message === ELLE_DEGISMEZ,
      );
      assert.equal(await hal(id, ie!), 'tamam');
    } finally { await ayar(false); }
  });

  test('ayar açık: talimatı sabitlenmemiş iş emrinde madde gerekmez ve onay yazılamaz', async () => {
    await ayar(true);
    try {
      const { uretimEmriId: id, isEmriIdleri: [ie] } = await emirAc([adim(1, null)]);
      assert.equal(await hal(id, ie!), 'gerekmez');
      assert.equal(await engel(id, ie!), null);
      assert.equal((await o().vt.okumaTx((db) => talimatOkumalari(db, [ie!]))).has(ie!), false);
      await assert.rejects(o().vt.tx((db) => talimatOkunduYaz(db, operator, ie!)), /sabitlenmiş talimat yok/);
    } finally { await ayar(false); }
  });
});
