import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import { ADIMIN_KAYITLARI } from './alt-parca-ekle.ts';
import { verilmisParcaliAdimlar } from '../stok/disari.ts';
import { verilmisParcaOkuyucusuKaydet } from './is-emri-servis.ts';
import { SILINEN_ADIMDA_ENGEL } from './katmanli-yenile.ts';
import { katmanliYenileOrtami } from './katmanli-yenile-ortak.test.ts';

// 5693: uygulanamayan hâllerin her biri ayrı; emir değişmez, pencere ve yazma aynı nedeni söyler (gerçek PostgreSQL).
describe('çok katmanlı emre rota uygulanmayan hâller (gerçek PostgreSQL)', () => {
  const o = katmanliYenileOrtami('katmanli_yenile_ret');
  const { ucKat, ac, pencere, adimlar, emri, degistir, sureEkle, komut, reddedilir } = o;
  const sql = (s: string, p: unknown[] = []) => o.sahip().sorgu<Record<string, number>>(s, p);
  // Bir alt parçasının (B) son adımı yeni rotada olmayan emir: uygulanabilirken başlar.
  async function hazir() {
    const u = await ucKat(), e = await ac(u.m), l = await adimlar(e);
    await degistir(u.b, (x) => [{ ...x[0]!, birimSureDk: 5 }, x[1]!]);
    assert.equal((await pencere(e)).hal, 'uygulanabilir');
    return { ...u, e, l, ilk: l[0]!, cikacak: l.filter((x) => x.malzeme === u.b).at(-1)! };
  }

  test('başlamış adım', async () => {
    const { e, ilk } = await hazir();
    await sql("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = now() WHERE id = $1", [ilk.id]);
    await reddedilir(e, new RegExp(`^OP ${String(ilk.op)} başladığı için rota uygulanmaz\\.$`));
  });
  test('parça girilmiş adım, açık muayene randevusu', async () => {
    const a = await hazir(), b = await hazir(), kisi = o.yoneticiId();
    await sql("INSERT INTO uretim_sayimi (emir_id, is_emri_id, istasyon_id, tur, adet, kisi_id) SELECT $3, $1, min(id), 'saglam', 2, $2 FROM istasyon", [a.ilk.id, kisi, a.e]);
    await reddedilir(a.e, new RegExp(`^OP ${String(a.ilk.op)} adımına parça girildiği için rota uygulanmaz\\.$`));
    await sql("INSERT INTO uretim_emirleri_muayene_randevusu (is_emri_id, sira, hal, an, gelecek, kisi_id) VALUES ($1, 1, 'acik', now() + interval '1 day', 'ORN kişi', $2)", [b.ilk.id, kisi]);
    await reddedilir(b.e, new RegExp(`^OP ${String(b.ilk.op)} adımının muayene randevusu ya da kararı olduğu için rota uygulanmaz\\.$`));
  });
  test('başka işten artan parça verilmiş adım', async () => {
    const { e, ilk } = await hazir();
    verilmisParcaOkuyucusuKaydet((_db, emir) => Promise.resolve(new Map(emir === e ? [[ilk.id, false]] : [])));
    try { await reddedilir(e, new RegExp(`^OP ${String(ilk.op)} adımına başka işten parça verildiği için rota uygulanmaz\\.$`)); } finally { verilmisParcaOkuyucusuKaydet(verilmisParcaliAdimlar); }
    assert.equal((await pencere(e)).hal, 'uygulanabilir');
  });
  test('SmartES emri', async () => {
    const { e } = await hazir();
    await sql('ALTER TABLE uretim_emri DISABLE TRIGGER USER');
    await sql("UPDATE uretim_emri SET acilis_kaynagi = 'smartes', smartes_no = 'ORN-SM-1' WHERE id = $1", [e]);
    await sql('ALTER TABLE uretim_emri ENABLE TRIGGER USER');
    await reddedilir(e, /SmartES/);
  });
  test('teslim takviminin partilerine dağıtılmış emir, ana satırı da partisi de', async () => {
    const { m, b } = await ucKat(), s = await o.siparisOnayla([{ malzemeNo: m, miktar: '9', termin: '2027-02-10', takvim: [['4', '2027-01-10'], ['5', '2027-02-10']] }]);
    await degistir(b, sureEkle(1));
    const l = await o.emirler(s.satirlar[0]!);
    assert.equal(l.length, 3);
    for (const x of l) await reddedilir(x.id, /^Emir bölündüğü ya da partilere dağıtıldığı için rota uygulanmaz\.$/);
  });
  test('alt parçası ayrı emirde üretilen emir; ayrı emir iptal edilmişse engel değildir', async () => {
    const { e } = await hazir(), baska = await ac((await ucKat()).m);
    await sql("UPDATE uretim_emri SET besledigi_emir_id = $1, besledigi_dugum = '0.1' WHERE id = $2", [e, baska]);
    await reddedilir(e, new RegExp(`^Alt parçası ${(await emri(baska)).no.replace(/\./g, '\\.')} emrinde ayrıca üretildiği için`));
    await sql("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [baska]);
    assert.equal((await pencere(e)).hal, 'uygulanabilir');
  });
  test('kapanmış ve iptal edilmiş emir', async () => {
    for (const d of ["durum = 'bitti', baslama = now(), bitis = now(), saglam_adet = 10", "durum = 'iptal', iptal = now()"]) {
      const { e } = await hazir();
      await sql(`UPDATE uretim_emri SET ${d} WHERE id = $1`, [e]);
      await reddedilir(e, /./);
    }
  });
  test('açık fason siparişi, fasona gönderim', async () => {
    const u = await ucKat();
    await degistir(u.b, (x) => [x[0]!, { ...x[1]!, kaynak: { tur: 'fason', id: null }, ayarSuresiDk: null, birimSureDk: null }, x[2]!]);
    const e = await ac(u.m), fason = (await adimlar(e)).find((x) => x.malzeme === u.b && x.kaynakOp === 20)!;
    await degistir(u.b, (x) => [{ ...x[0]!, birimSureDk: 5 }, x[1]!, x[2]!]);
    assert.equal((await pencere(e)).hal, 'uygulanabilir', 'plandan açılan dış işlem belgesi engel değil');
    const [talep, tk, kalem] = [randomUUID(), randomUUID(), randomUUID()], kisi = o.yoneticiId();
    await sql("INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum) VALUES ($1, 2026, 701, 'ORN', $2, $2, 'siparis_verildi')", [talep, kisi]);
    await sql('INSERT INTO satin_alma_tedarikci (firma_id) VALUES ($1)', [o.firmaId()]);
    await sql("INSERT INTO satin_alma_teklif (talep_id, id, firma_id, teklif_tarihi, para_birimi) VALUES ($1, $2, $3, '2026-12-01', 'TRY')", [talep, tk, o.firmaId()]);
    await sql("INSERT INTO satin_alma_karar (talep_id, mod, teklif_id, karar_tarihi) VALUES ($1, 'tek', $2, '2026-12-01')", [talep, tk]);
    await sql("INSERT INTO satin_alma_siparis (talep_id, teklif_id, no, siparis_tarihi) VALUES ($1, $2, 'ORN-SP-1', '2026-12-03')", [talep, tk]);
    await sql("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, miktar, is_emri_id) VALUES ($1, $2, 1, 'ORN', 10, $3)", [talep, kalem, fason.id]);
    const [satir] = await sql("INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim) VALUES ($1, $2, $3, 10, 'adet') RETURNING id", [talep, tk, kalem]);
    await reddedilir(e, new RegExp(`^OP ${String(fason.op)} adımının açık fason siparişi \\(ORN-SP-1\\) olduğu için rota uygulanmaz\\.$`));
    await sql('DELETE FROM satin_alma_siparis_satiri WHERE id = $1', [satir!.id]);
    await sql('DELETE FROM satin_alma_siparis WHERE talep_id = $1', [talep]);
    // Yalnız talebi olan fason adımı kalıyorsa uygulanır ve talep aynı iş emrine bağlı kalır (kabul 8).
    assert.equal((await pencere(e)).hal, 'uygulanabilir');
    await o.uygula(e);
    assert.deepEqual(await sql('SELECT is_emri_id AS i FROM satin_alma_talep_kalemi WHERE talep_id = $1', [talep]), [{ i: fason.id }]);
    // Aynı adım rotadan çıkınca talep bağsız kalırdı: ret.
    await degistir(u.b, (x) => [x[0]!, x[2]!]);
    await reddedilir(e, new RegExp(`^OP ${String(fason.op)} yeni rotada olmadığı ve üstünde kayıt \\(.*\\) bulunduğu için rota uygulanmaz\\.$`));
    const f = await ac(u.m), giden = (await adimlar(f)).find((x) => x.malzeme === u.b)!;
    await sql("UPDATE uretim_emirleri_is_emri SET makine_id = NULL, istasyon_id = NULL, fason_firma_id = $2, ayar_suresi_dk = NULL, birim_sure_dk = NULL WHERE id = $1", [giden.id, o.firmaId()]);
    await degistir(u.k, sureEkle(1));
    assert.equal((await pencere(f)).hal, 'uygulanabilir');
    await sql("INSERT INTO uretim_emirleri_fason_hareketi (is_emri_id, yon, adet, kisi_id, zaman) VALUES ($1, 'gidis', 2, $2, now())", [giden.id, kisi]);
    await reddedilir(f, new RegExp(`^OP ${String(giden.op)} fasona gönderildiği için rota uygulanmaz\\.$`));
  });
  const EKLE: Record<string, [sql: string, kisi: boolean]> = {
    'elle statü': ["INSERT INTO uretim_emirleri_adim_statusu (is_emri_id, olay, statu, sistem_statusu, kisi_id) VALUES ($1, 'yaz', 'x', 'y', $2)", true],
    'hazırlık onayı': ["INSERT INTO uretim_emirleri_hazirlik_onayi (is_emri_id, madde, olay, sistem_hali, kisi_id) VALUES ($1, 'malzeme', 'onay', 'eksik', $2)", true],
    'kontrol lotları': ['INSERT INTO uretim_emirleri_kontrol_lotu (is_emri_id, lot_no, adet, acan_id) VALUES ($1, 1001, 2, $2)', true],
    'elle açılan dış işlem belgesi': ["INSERT INTO uretim_emirleri_dis_islem_emri (no, is_emri_id, acilis, olusturan_kisi_id) VALUES ('ORN-DIS-' || $1::int, $1, 'elle', $2)", true],
  };
  for (const [ad, [ekle]] of Object.entries(EKLE)) test(`${ad}: silinecek adımda engel, kalan adımda değil ve kayıt durur`, async () => {
    const { e, cikacak, ilk } = await hazir();
    await sql(ekle, [ilk.id, o.yoneticiId()]);
    assert.equal((await pencere(e)).hal, 'uygulanabilir');
    await sql(ekle, [cikacak.id, o.yoneticiId()]);
    await reddedilir(e, new RegExp(`^OP ${String(cikacak.op)} yeni rotada olmadığı ve üstünde kayıt \\(.*\\) bulunduğu için rota uygulanmaz\\.$`));
    const tablo = /INTO (\S+)/.exec(ekle)![1]!;
    await sql(`ALTER TABLE ${tablo} DISABLE TRIGGER USER`);
    await sql(`DELETE FROM ${tablo} WHERE is_emri_id = $1`, [cikacak.id]);
    await sql(`ALTER TABLE ${tablo} ENABLE TRIGGER USER`);
    await o.uygula(e);
    assert.equal((await sql(`SELECT 1 FROM ${tablo} WHERE is_emri_id = $1`, [ilk.id])).length, 1);
  });
  test('kalan adımda da engel: işaretli kontrol, elle madde, elle eklenen adım', async () => {
    const kisi = o.yoneticiId();
    for (const [neden, kur] of [
      [/ adımının kontrol listesi işaretlendiği için rota uygulanmaz\.$/, async (e: number, i: number) => {
        await sql("INSERT INTO emir_adimi (emir_id, is_emri_id, sira, ad, asama) VALUES ($1, $2, 91, 'Deneme kontrol', 'uretim')", [e, i]);
        await sql("INSERT INTO emir_adimi_olayi (adim_id, kisi_id, olay) SELECT max(id), $1, 'tamamla' FROM emir_adimi", [kisi]);
      }],
      [/ adımının hazırlık listesine elle madde eklendiği için rota uygulanmaz\.$/, (e: number, i: number) => sql("INSERT INTO emir_adimi (emir_id, is_emri_id, sira, ad, asama, ekleyen_id, eklenme) VALUES ($1, $2, 90, 'Deneme madde', 'hazirlik', $3, now())", [e, i, kisi])],
      [/ emre elle eklendiği için rota uygulanmaz\.$/, (_: number, i: number) => sql("UPDATE uretim_emirleri_is_emri SET tur = 'ek', ek_aciklama = 'x' WHERE id = $1", [i])],
    ] as const) {
      const { e, ilk } = await hazir();
      await kur(e, ilk.id);
      await reddedilir(e, neden);
    }
  });
  test('alt parçanın yeni adedi tam sayı değilse neden parçayı adıyla söyler, düğüm yolunu değil', async () => {
    const { m, b } = await ucKat(), e = await ac(m);
    await degistir(m, (l) => [l[0]!, { ...l[1]!, bilesenler: [{ malzemeId: b, miktar: 1.5, fireYuzde: 0 }] }]);
    await reddedilir(e, /^ORN-\d+ Deneme malzeme parçasının/);
  });
  test('emre uymayan rota: pencere de aynı nedeni söyler, "uygulanabilir" demez', async () => {
    const { m, b } = await ucKat(), e = await ac(m);
    const firma = await o.tek("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('Deneme Fasoncu', 'tedarikci', $1, true) RETURNING id", [o.yoneticiId()]);
    const rev = await degistir(b, (l) => [l[0]!, { ...l[1]!, kaynak: { tur: 'fason', id: firma }, ayarSuresiDk: null, birimSureDk: null, terminGun: 3 }, l[2]!]);
    // Rota ekranı terminsiz fason adımı kaydetmez; eski kayıtta olabilir.
    await sql('ALTER TABLE rota_adimi DISABLE TRIGGER USER');
    await sql('UPDATE rota_adimi SET termin_gun = NULL WHERE revizyon_id = $1', [rev]);
    await sql('ALTER TABLE rota_adimi ENABLE TRIGGER USER');
    await reddedilir(e, / Rota uygulanmaz\.$/);
  });
  test('rotası yürürlükten kalkmış kök', async () => {
    const { m, e } = await hazir();
    await o.rotaKalksin(m);
    await reddedilir(e, /^Emrin rotasının yürürlükte revizyonu yok\.$/);
  });
  test('kabul 16: pencere açıkken rota ya da emir değişirse yazılmaz; gövdesiz istek o anki rotayı uygular', async () => {
    const { m, e, b } = await hazir(), p = await pencere(e);
    await degistir(b, sureEkle(1));
    const r = await o.uygulaYanit(e, { surum: p.surum, ozet: p.ozet });
    assert.deepEqual([r.statusCode, r.body.includes('Rota bu sırada değişti; pencereyi yeniden açın.')], [409, true]);
    const p2 = await pencere(e);
    await komut(e, 'is-emri-duzenle', { opNo: (await adimlar(e)).find((x) => x.malzeme === m)!.op, birimSureDk: '9' });
    assert.equal((await o.uygulaYanit(e, { surum: p2.surum, ozet: p2.ozet })).statusCode, 409);
    assert.equal((await o.uygulaYanit(e)).statusCode, 200);
  });
  test('yetki: rotayı emre kopyalayamayan kişi pencereyi ve yazmayı açamaz', async () => {
    const { e } = await hazir(), cerez = await o.kisi('operator');
    assert.deepEqual([(await o.istek(cerez, 'GET', `/rota/emirler/${String(e)}/yeni-rota`)).statusCode, (await o.uygulaYanit(e, {}, cerez)).statusCode], [403, 403]);
  });
  // İş emrine bağlı yeni tablonun ADIMIN_KAYITLARI'na girmesini siparis-alt-parca-ekle testi tutar; burada engel sayılmayanlar tek tek bellidir.
  test('E6: silinen adımda engel sayılmayan kayıtlar yalnız plan ve plandan açılan dış işlem belgesidir', () => {
    assert.deepEqual(ADIMIN_KAYITLARI.filter((t) => !SILINEN_ADIMDA_ENGEL.includes(t)), ['plan_yerlesimi', 'plan_yerlesim_parcasi', 'plan_fason_donusu', 'plan_senaryo_fason_donusu', 'uretim_emirleri_dis_islem_emri']);
  });
});
