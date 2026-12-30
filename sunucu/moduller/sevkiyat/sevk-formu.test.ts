// 5681: sevk formu. Kâğıdın içeriği saf fonksiyonla, seçim ve okuma gerçek PostgreSQL ile ölçülür. Veriler uydurmadır (ORN- kodlu).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { PDFDocument } from 'pdf-lib';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { FormKagidi } from '#paylasilan/satin-alma-form-pdf.ts';
import type { SevkiyatIsi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { SEVK_FORMU_ADETSIZ, SEVK_FORMU_GELEN, SEVK_FORMU_MALSIZ, sevkFormuGruplari } from './kurallar.ts';
import { IRSALIYE_DEGIL, sevkFormuKagidi, TASLAK_UYARISI, type SevkFormuGirdisi, type SevkFormuSatiri } from './sevk-formu-kagidi.ts';
import { sevkFormuGirdileri } from './sevk-formu.ts';

const BANT = { dokNo: 'ORN-FR', revTarihi: '', revNo: '', gizlilik: '', uyari: '' };
const kagit = (g: SevkFormuGirdisi): FormKagidi => sevkFormuKagidi(g, BANT, null);
const metin = (g: SevkFormuGirdisi): string => JSON.stringify(kagit(g));

describe('sevk formunun kâğıdı', () => {
  const satir = (ek: Partial<SevkFormuSatiri> = {}): SevkFormuSatiri => ({
    kalemId: 7, malzemeKodu: 'ORN-1', malzemeAd: 'ORN Mil', revizyon: 'B', lotlar: ['ORN-L1'], adet: '12.5000', birim: 'kg', emirNo: 'ORN-UE-1',
    siparisNo: 'ORN-SS-1', musteriSiparisNo: 'ORN-PO-1', islem: null, fasonSiparisNo: null, ...ek,
  });
  const girdi = (ek: Partial<SevkFormuGirdisi> = {}): SevkFormuGirdisi => ({
    fason: false, cikti: true, tarih: '2026-12-09', kurum: { unvan: 'ORN Kurum', adres: '', telefon: '', eposta: '' }, alici: { ad: 'ORN Alıcı', adres: null, telefon: null },
    teslimYeri: null, irsaliyeNo: null, tasima: { sekil: null, arac: null, plaka: null, sofor: null, yuk: null }, teslimEden: null, satirlar: [satir()], ...ek,
  });

  test('her formda irsaliye yerine geçmediği yazar; numara yalnız kayıtta varsa basılır', () => {
    for (const g of [girdi(), girdi({ fason: true }), girdi({ cikti: false })]) {
      assert.ok(metin(g).includes(IRSALIYE_DEGIL));
      assert.ok(kagit(g).bant.uyari.includes('İrsaliye yerine geçmez'));
      assert.ok(!kagit(g).kunye.some(([a]) => a === 'İrsaliye no'));
    }
    assert.deepEqual(kagit(girdi({ irsaliyeNo: 'ORN-IRS' })).kunye.at(-1), ['İrsaliye no', 'ORN-IRS']);
  });
  test('depodan çıkmamış sevk taslaktır, çıkan değildir', () => {
    const t = kagit(girdi({ cikti: false }));
    assert.equal(t.baslik, 'SEVK FORMU (TASLAK)');
    assert.ok(JSON.stringify(t.giris).includes(TASLAK_UYARISI));
    assert.deepEqual(t.kunye[1], ['Planlanan gün', '09.12.2026']);
    const c = kagit(girdi({ fason: true }));
    assert.equal(c.baslik, 'FASON SEVK FORMU');
    assert.ok(!JSON.stringify(c).includes('TASLAK'));
    assert.deepEqual(c.kunye[1], ['Sevk tarihi', '09.12.2026']);
  });
  test('toplam yalnız aynı birimde ve birden çok satırda yazılır; kesirli adet yuvarlanmaz', () => {
    assert.deepEqual(kagit(girdi()).toplamlar, []);
    assert.equal(kagit(girdi()).satirlar[0]!.hucreler[4], '12,5');
    assert.deepEqual(kagit(girdi({ satirlar: [satir({ adet: '0.1' }), satir({ adet: '1000.2' })] })).toplamlar[0]!.degerler, ['1.000,3', 'KG', '']);
    assert.deepEqual(kagit(girdi({ satirlar: [satir(), satir({ birim: 'adet' })] })).toplamlar, []);
  });
  test('fason kâğıdı satış siparişini, müşteri kâğıdı fason bilgisini girdide olsa da basmaz', () => {
    const hepsi = satir({ islem: 'OP 40 · Kaplama', fasonSiparisNo: 'ORN-SA-1' });
    const [f, m] = [metin(girdi({ fason: true, satirlar: [hepsi] })), metin(girdi({ satirlar: [hepsi] }))];
    assert.deepEqual(['ORN-SS-1', 'ORN-PO-1', 'OP 40 · Kaplama', 'ORN-SA-1'].map((x) => [f.includes(x), m.includes(x)]), [[false, true], [false, true], [true, false], [true, false]]);
  });
  test('çok kayıtlı formun künyesinde kayıt sayısı, satırlarında kayıt numaraları yazar', () => {
    assert.deepEqual(kagit(girdi()).kunye[0], ['Sevk kaydı', '7']);
    const k = kagit(girdi({ satirlar: [satir(), satir({ kalemId: 8 })] }));
    assert.deepEqual(k.kunye[0], ['Sevk kaydı', '2 kayıt']);
    assert.ok(['Sevk kaydı 7', 'Sevk kaydı 8'].every((x) => JSON.stringify(k.satirlar).includes(x)));
  });
  test('8: teslim yeri, taşıma, araç, sefer, şoför, irsaliye no ya da yazılan yer adı ayrı olan ayrı formdadır; firması bilinmeyen hiç birleşmez', () => {
    const arac = { id: 1, ad: 'ORN Araç', plaka: null, sira: 1, onayli: true, sofor: 'ORN A', yolaCikis: null, seferNo: 1 };
    const yer = { noktaId: 3, ad: 'ORN Kapı', adres: null };
    const is = (n: number, ek: Partial<SevkiyatIsi>) => ({ r: { anahtar: `kalem:${String(n)}`, kaynak: 'urun', elleTuru: null, firmaId: 9, firmaAd: 'ORN', yer, tasima: 'biz', belgeNo: null, arac, depo: null, is: null, ...ek } as SevkiyatIsi, adet: '1' });
    const formSayisi = (a: Partial<SevkiyatIsi>, b: Partial<SevkiyatIsi>) => sevkFormuGruplari([is(1, a), is(2, b)]).length;
    const depo = (ek: { arac?: string; sofor?: string }) => ({ arac: null, depo: { kisiAd: 'ORN', zaman: '2026-12-09T10:00:00+03:00', kabulAdet: null, ...ek } }) as Partial<SevkiyatIsi>;
    assert.equal(formSayisi({}, {}), 1);
    assert.equal(formSayisi(depo({ arac: 'ORN 1' }), depo({ arac: 'ORN 1' })), 1);
    const ayri: [string, Partial<SevkiyatIsi>, Partial<SevkiyatIsi>][] = [
      ['teslim yeri', {}, { yer: { ...yer, noktaId: 4 } }], ['taşıma', {}, { tasima: 'firma' }], ['araç', {}, { arac: { ...arac, id: 2 } }],
      ['sefer', {}, { arac: { ...arac, seferNo: 2 } }], ['şoför', {}, { arac: { ...arac, sofor: 'ORN B' } }], ['irsaliye no', { belgeNo: 'ORN-1' }, { belgeNo: 'ORN-2' }],
      ['firma aracı', depo({ arac: 'ORN 1' }), depo({ arac: 'ORN 2' })], ['firma şoförü', depo({ sofor: 'ORN 1' }), depo({ sofor: 'ORN 2' })],
      ['yazılan yer adı', { firmaId: null, yer: null, firmaAd: 'ORN Yer 1' }, { firmaId: null, yer: null, firmaAd: 'ORN Yer 2' }],
      ['bilinmeyen firma', { firmaId: null, firmaAd: null, yer: null }, { firmaId: null, firmaAd: null, yer: null }],
    ];
    assert.deepEqual(ayri.filter(([, a, b]) => formSayisi(a, b) !== 2).map(([ad]) => ad), []);
  });
  test('çok lotlu satırda kalan lotların sayısı yazılır', () => {
    assert.ok(metin(girdi({ satirlar: [satir({ lotlar: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] })] })).includes('Lot a, b, c, d, e, f ve 2 lot daha'));
  });
});

describe('sevk formu ucu (gerçek PostgreSQL)', () => {
  const PAROLA = 'dogru-parola-1';
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerez = { yonetici: '', operator: '' };
  let kisiId = 0, musteri = 0, oteki = 0, fasoncu = 0, nokta = 0, malzeme = 0, satisSatiri = 0, istasyonId = 0, tipId = 0, konumId = 0, partiId = 0, belge = 0, cizim = 0;
  let sayac = 0;
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı.'); return ortam; };
  const tek = async (sql: string, p: unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, p))!.id;
  const girdiler = (...idler: number[]) => o().vt.tx((db) => sevkFormuGirdileri(db, idler));
  const reddi = async (...idler: number[]): Promise<string> => {
    try { await girdiler(...idler); } catch (h) { if (h instanceof UygulamaHatasi) return h.message; throw h; }
    return 'ret yok';
  };
  const emirAc = async (adet = 40, satis: number | null = satisSatiri): Promise<number> => tek(
    `INSERT INTO uretim_emri (emir_no, parca_no, parca_ad, adet, durum, istasyon_id, acan_id, malzeme_no, siparis_satiri_id, parca_revizyon_kodu, parca_cizim_belge_id, parca_cizim_revizyon_id)
     VALUES ($1, 'ORN-P', 'ORN parça', $2, 'planli', $3, $4, $5, $6, 'C', $7, $8) RETURNING id`,
    [`ORN-SF-${String(sayac += 1)}`, adet, istasyonId, kisiId, malzeme, satis, belge, cizim]);
  // Depodan çıkmış kalemin zamanı ve kişisi; çıkmamışta ikisi de boş.
  const kalem = async (k: { kaynak: string; adet: number | null; emir?: number; isEmri?: number; firma?: number | null; cikti?: string | null; isId?: number; yon?: string; elleTuru?: string; aciklama?: string; malzemeli?: boolean; satis?: number; parti?: number; konum?: number; ust?: number }): Promise<number> => tek(
    `INSERT INTO sevkiyat_bekleyen (kaynak, yon, uretim_emri_id, is_emri_id, firma_id, malzeme_no, adet, serbest_zamani, tasima, depo_zamani, depo_kisi_id, is_id, elle_turu, aciklama, satis_siparis_satiri_id, parti_id, cikis_konum_id, ust_bekleyen_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, now(), 'biz', $8::timestamptz, CASE WHEN $8::timestamptz IS NULL THEN NULL ELSE $9::int END, $10, $11, $12, $13, $14, $15, $16) RETURNING id`,
    [k.kaynak, k.yon ?? 'gidis', k.emir ?? null, k.isEmri ?? null, k.firma ?? null, k.malzemeli === false ? null : malzeme, k.adet, k.cikti ?? null, kisiId, k.isId ?? null, k.elleTuru ?? null, k.aciklama ?? (k.kaynak === 'elle' ? 'ORN iş' : null), k.satis ?? null, k.parti ?? null, k.konum ?? null, k.ust ?? null]);
  const CIKIS = '2026-12-09T10:00:00+03:00';
  const fasonAdimi = (emir: number, durum = 'bekliyor') => tek(
    "INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, fason_firma_id, durum, baslama, bitis, saglam_adet) VALUES ($1, 1, 40, $2, 'ORN Kaplama', $3, $4, CASE WHEN $4 = 'tamam' THEN now() END, CASE WHEN $4 = 'tamam' THEN now() END, CASE WHEN $4 = 'tamam' THEN 30 END) RETURNING id",
    [emir, tipId, fasoncu, durum]);

  before(async () => {
    ortam = await testVeritabaniKur('sevkiyat_sevk_formu');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'ORN Depocu', kullaniciAdi: 'yonetici', parola: PAROLA }));
    const rol = (kod: string) => tek('SELECT id FROM rol WHERE kod = $1', [kod]);
    const [operatorRolu, yoneticiRolu] = [await rol('operator'), await rol('yonetici')];
    await ortam.vt.tx(async (db) => {
      const k = await yoneticiOlustur(db, { ad: 'ORN Operatör', kullaniciAdi: 'operator', parola: PAROLA });
      await rolAta(db, kisiId, k, operatorRolu);
      await rolAl(db, kisiId, k, yoneticiRolu);
    });
    for (const ad of ['yonetici', 'operator'] as const) {
      const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
      cerez[ad] = String(g.headers['set-cookie']).split(';')[0] ?? '';
    }
    const firma = (ad: string, tur: string) => tek("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, adres, ilce, il, telefon) VALUES ($1, $2, $3, 'ORN Cadde 1', 'ORN İlçe', 'ORN İl', '000') RETURNING id", [ad, tur, kisiId]);
    musteri = await firma('ORN Müşteri', 'musteri'); oteki = await firma('ORN Öteki', 'musteri'); fasoncu = await firma('ORN Fasoncu', 'tedarikci');
    nokta = await tek("INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id, adres) VALUES ('ORN Kapı', 'musteri', 39.95, 32.75, $1, 'ORN Yol 9') RETURNING id", [musteri]);
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-', 0) ON CONFLICT (onek) DO NOTHING");
    malzeme = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('ornsf-1', 'ticari_mal', 'ORN-', 1, 'aktif', '{"id": "ornsf-1", "com": {"ad": "ORN Dişli", "birim": "adet"}}', $1, $1) RETURNING no`, [kisiId]))!.no;
    const siparis = await tek(
      `INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id, musteri_siparis_no) VALUES ('ORN-SS-1', 'taslak', $1, '2026-12-01', '2026-12-20', 20, $2, 'ORN-PO-1') RETURNING id`, [musteri, kisiId]);
    satisSatiri = await tek("INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat, karsilama) VALUES ($1, 1, $2, 100, 98765, 'uret') RETURNING id", [siparis, malzeme]);
    const im = await tek("INSERT INTO is_merkezi (kod, ad) VALUES ('ORNSF', 'ORN merkez') RETURNING id");
    istasyonId = await tek("INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ('ORNSFI', 'ORN istasyon', $1) RETURNING id", [im]);
    tipId = await tek('SELECT min(id) AS id FROM istasyonlar_operasyon_tipi');
    konumId = await tek('SELECT min(id) AS id FROM stok_konum');
    belge = await tek("INSERT INTO belge_merkezi_belge (ad, tur, olusturan_id) VALUES ('ORN resim', 'teknik-resim', $1) RETURNING id", [kisiId]);
    await ortam.sahip.sorgu("INSERT INTO dosya (ozet, boyut, tur, ilk_yukleyen_id) VALUES ($1, 1, 'pdf', $2)", ['0'.repeat(64), kisiId]);
    cizim = await tek("INSERT INTO belge_merkezi_revizyon (belge_id, sira, ozet, dosya_turu, yukleyen_id) VALUES ($1, 1, $2, 'pdf', $3) RETURNING id", [belge, '0'.repeat(64), kisiId]);
    partiId = await tek("INSERT INTO stok_parti (malzeme_id, lot_no, acan_kisi_id) VALUES ($1, 'ORN-LOT-9', $2) RETURNING id::int AS id", [malzeme, kisiId]);
  });
  after(async () => { await ortam?.kaldir(); });

  test('1, 3, 5: müşteri sevkinde alıcı, sipariş ve emir yazar; miktar sevkin kendi adedidir, fiyat yoktur', async () => {
    const e = await emirAc(40);
    const a = await kalem({ kaynak: 'urun', emir: e, adet: 15, cikti: CIKIS });
    const b = await kalem({ kaynak: 'urun', emir: e, adet: 25, ust: a });
    const [f, ...baska] = await girdiler(a);
    assert.deepEqual([baska.length, f!.fason, f!.cikti, f!.tarih, f!.alici.ad, f!.alici.adres, f!.teslimEden], [0, false, true, '2026-12-09', 'ORN Müşteri', 'ORN Cadde 1\nORN İlçe / ORN İl', 'ORN Depocu']);
    const s = f!.satirlar[0]!;
    assert.deepEqual([Number(s.adet), s.malzemeAd, s.revizyon, s.siparisNo, s.musteriSiparisNo, s.islem], [15, 'ORN Dişli', 'C', 'ORN-SS-1', 'ORN-PO-1', null]);
    assert.equal(s.emirNo, `ORN-SF-${String(sayac)}`);
    assert.ok(!metin(f!).includes('98765') && !metin(f!).includes('98.765'));
    const [kalan] = await girdiler(b);
    assert.deepEqual([kalan!.cikti, Number(kalan!.satirlar[0]!.adet), kalan!.teslimEden], [false, 25, null]);
  });

  test('2: fason sevkinde işlem yazar; müşterinin adı ve siparişi hiçbir alanda geçmez, bitmiş adımın işlemi de okunur', async () => {
    for (const durum of ['bekliyor', 'tamam']) {
      const e = await emirAc();
      const [f] = await girdiler(await kalem({ kaynak: 'fason', emir: e, isEmri: await fasonAdimi(e, durum), firma: fasoncu, adet: 30, cikti: CIKIS }));
      assert.deepEqual([f!.fason, f!.alici.ad, f!.satirlar[0]!.islem, Number(f!.satirlar[0]!.adet), f!.satirlar[0]!.revizyon], [true, 'ORN Fasoncu', 'OP 40 · ORN Kaplama', 30, 'C']);
      for (const gizli of ['ORN Müşteri', 'ORN-SS-1', 'ORN-PO-1', '98765']) assert.ok(!metin(f!).includes(gizli), `${gizli} fason formunda`);
    }
    const [emirsiz] = await girdiler(await kalem({ kaynak: 'elle', elleTuru: 'fason', firma: fasoncu, adet: 4, aciklama: 'ORN Taşlama', parti: partiId, konum: konumId }));
    assert.deepEqual([emirsiz!.fason, emirsiz!.satirlar[0]!.islem, emirsiz!.satirlar[0]!.lotlar], [true, 'ORN Taşlama', ['ORN-LOT-9']]);
  });

  test('2: fason sevkinde verilmiş fason siparişinin numarası yazar', async () => {
    const e = await emirAc();
    const adim = await fasonAdimi(e);
    const [t, kl, tk] = [randomUUID(), randomUUID(), randomUUID()];
    const yaz = (sql: string, p: unknown[]) => o().sahip.sorgu(sql, p);
    await yaz("INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum) VALUES ($1, 2099, 82001, 'ORN fason talebi', $2, $2, 'siparis_verildi')", [t, kisiId]);
    await yaz("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, miktar, birim, is_emri_id) VALUES ($1, $2, 1, 'ORN kaplama', 10, 'adet', $3)", [t, kl, adim]);
    await yaz("INSERT INTO satin_alma_teklif (talep_id, id, para_birimi, teklif_tarihi) VALUES ($1, $2, 'TRY', '2026-12-01')", [t, tk]);
    await yaz("INSERT INTO satin_alma_karar (talep_id, mod, teklif_id, karar_tarihi) VALUES ($1, 'tek', $2, '2026-12-01')", [t, tk]);
    await yaz("INSERT INTO satin_alma_siparis (talep_id, teklif_id, no) VALUES ($1, $2, 'ORN-SA-9')", [t, tk]);
    await yaz("INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim) VALUES ($1, $2, $3, 10, 'adet')", [t, tk, kl]);
    const [f] = await girdiler(await kalem({ kaynak: 'fason', emir: e, isEmri: adim, firma: fasoncu, adet: 10 }));
    assert.equal(f!.satirlar[0]!.fasonSiparisNo, 'ORN-SA-9');
  });

  test('1, 5: emir bitmeden çıkan üründe miktar ve lot stok hareketinden okunur; hareketi yoksa form yoktur', async () => {
    const e = await emirAc(40);
    const k = await kalem({ kaynak: 'urun', emir: e, adet: null, cikti: CIKIS });
    assert.equal(await reddi(k), SEVK_FORMU_ADETSIZ);
    await o().sahip.sorgu(
      `WITH h AS (INSERT INTO stok_hareketi (tur, malzeme_id, parti_id, parti_secimi, kaynak_konum_id, miktar, kisi_id, cikis_nedeni, uretim_emri_id, aciklama, onayli_eksi, eksi_onay_kaynagi)
                  VALUES ('cikis', $1, $2, 'kisi', $3, 12, $4, 'sevk', $5, $6, true, 'kisi') RETURNING id),
            f AS (INSERT INTO stok_hareket_fisi (tur, islem_kimligi, kisi_id) VALUES ('cikis', pg_current_xact_id(), $4) RETURNING id)
       INSERT INTO stok_hareket_fisi_satiri (hareket_id, fis_id) SELECT h.id, f.id FROM h, f`,
      [malzeme, partiId, konumId, kisiId, e, `Depo çıkışı · kalem ${String(k)} · emir ORN-SF-${String(sayac)}`]);
    const s = (await girdiler(k))[0]!.satirlar[0]!;
    assert.deepEqual([Number(s.adet), s.lotlar], [12, ['ORN-LOT-9']]);
  });

  test('6: çıkış geri alınınca form yeniden taslaktır', async () => {
    const k = await kalem({ kaynak: 'urun', emir: await emirAc(), adet: 5, cikti: CIKIS });
    assert.equal((await girdiler(k))[0]!.cikti, true);
    await o().sahip.sorgu('UPDATE sevkiyat_bekleyen SET depo_zamani = NULL, depo_kisi_id = NULL, cikis_geri_alindi = now() WHERE id = $1', [k]);
    assert.equal((await girdiler(k))[0]!.cikti, false);
  });

  test('7: gelen, malsız, adetsiz, kaldırılan ve işi iptal edilen kalemin formu yoktur', async () => {
    assert.equal(await reddi(await kalem({ kaynak: 'elle', elleTuru: 'numune', yon: 'gelis', firma: musteri, adet: 1 })), SEVK_FORMU_GELEN);
    assert.equal(await reddi(await kalem({ kaynak: 'elle', elleTuru: 'evrak', firma: musteri, adet: 1, malzemeli: false, aciklama: 'ORN evrak' })), SEVK_FORMU_MALSIZ);
    assert.equal(await reddi(await kalem({ kaynak: 'urun', emir: await emirAc(), adet: null })), SEVK_FORMU_ADETSIZ);
    const kalkan = await kalem({ kaynak: 'urun', emir: await emirAc(), adet: 3 });
    await o().sahip.sorgu('UPDATE sevkiyat_bekleyen SET kaldirildi = now(), kaldiran_kisi_id = $2 WHERE id = $1', [kalkan, kisiId]);
    assert.match(await reddi(kalkan), /listeden kaldırılmış ya da işi iptal edilmiş/);
    const is = await tek("INSERT INTO sevkiyat_isi (tarih, istenen_tarih, tur, birakis_noktasi_id, durum) VALUES ('2026-12-10', '2026-12-10', 'teslimat', $1, 'havuzda') RETURNING id", [nokta]);
    const isli = await kalem({ kaynak: 'urun', emir: await emirAc(), adet: 3, isId: is });
    assert.equal((await girdiler(isli)).length, 1);
    await o().sahip.sorgu('UPDATE sevkiyat_isi SET iptal_edildi = now() WHERE id = $1', [is]);
    // Biri geçersizse form eksik basılmaz, bütün istek reddedilir.
    assert.match(await reddi(await kalem({ kaynak: 'urun', emir: await emirAc(), adet: 3 }), isli), /işi iptal edilmiş/);
  });

  test('8: firma, tür, gün ve çıkış durumu ayrı olanlar ayrı formdadır; aynı olanlar tek formda', async () => {
    const e = await emirAc();
    const elle = (firma: number, cikti: string | null) => kalem({ kaynak: 'elle', elleTuru: 'numune', firma, adet: 1, cikti });
    const [a, b, c, d, f, g] = [await elle(musteri, CIKIS), await elle(musteri, CIKIS), await elle(oteki, CIKIS), await elle(musteri, null), await elle(musteri, '2026-12-11T10:00:00+03:00'),
      await kalem({ kaynak: 'fason', emir: e, isEmri: await fasonAdimi(e), firma: musteri, adet: 1, cikti: CIKIS })];
    const l = await girdiler(a, b, c, d, f, g);
    assert.deepEqual(l.map((x) => x.satirlar.map((s) => s.kalemId)), [[a, b], [c], [d], [f], [g]]);
    // Yeri tanımsız iki firma da ayrılır; aynı gün, aynı yer ve aynı firmada çıkmış mal taslakla birleşmez.
    const [h, i] = [await elle(oteki, CIKIS), await elle(fasoncu, CIKIS)];
    assert.deepEqual((await girdiler(h, i)).map((x) => x.alici.ad), ['ORN Öteki', 'ORN Fasoncu']);
    const isAc = () => tek("INSERT INTO sevkiyat_isi (tarih, istenen_tarih, tur, birakis_noktasi_id, durum) VALUES ('2026-12-09', '2026-12-09', 'teslimat', $1, 'havuzda') RETURNING id", [nokta]);
    const isli = async (cikti: string | null) => kalem({ kaynak: 'elle', elleTuru: 'numune', firma: musteri, adet: 1, cikti, isId: await isAc() });
    assert.deepEqual((await girdiler(await isli(CIKIS), await isli(null))).map((x) => [x.cikti, x.tarih, x.satirlar.length]), [[true, '2026-12-09', 1], [false, '2026-12-09', 1]]);
  });

  test('8: siparişi ve firması olmayan iki emrin ürünü aynı formda birleşmez', async () => {
    const [a, b] = [await kalem({ kaynak: 'urun', emir: await emirAc(40, null), adet: 3, cikti: CIKIS }), await kalem({ kaynak: 'urun', emir: await emirAc(40, null), adet: 4, cikti: CIKIS })];
    assert.deepEqual((await girdiler(a, b)).map((x) => [x.alici.ad, x.satirlar.map((s) => s.kalemId)]), [['Firma seçilmedi', [a]], ['Firma seçilmedi', [b]]]);
  });

  test('1: işin irsaliye nosu, teslim yeri ve yükü işten okunur', async () => {
    const is = await tek(
      "INSERT INTO sevkiyat_isi (tarih, istenen_tarih, tur, birakis_noktasi_id, durum, belge_no, agirlik_kilogram, palet_sayisi) VALUES ('2026-12-10', '2026-12-10', 'teslimat', $1, 'havuzda', 'ORN-IRS-1', 12.5, 2) RETURNING id", [nokta]);
    const [f] = await girdiler(await kalem({ kaynak: 'urun', emir: await emirAc(), adet: 3, isId: is }));
    assert.deepEqual([f!.irsaliyeNo, f!.teslimYeri, f!.tasima.yuk, f!.tarih], ['ORN-IRS-1', 'ORN Yol 9', '12,5 kg · 2 palet', '2026-12-10']);
    // Aynı formdaki işlerin yükü toplanır; birininki bilinmiyorsa yük yazılmaz.
    const isli = async (kg: number | null) => kalem({ kaynak: 'elle', elleTuru: 'numune', firma: musteri, adet: 1, isId: await tek(
      "INSERT INTO sevkiyat_isi (tarih, istenen_tarih, tur, birakis_noktasi_id, durum, agirlik_kilogram) VALUES ('2026-12-10', '2026-12-10', 'teslimat', $1, 'havuzda', $2) RETURNING id", [nokta, kg]) });
    const [a, b, c] = [await isli(10), await isli(2.5), await isli(null)];
    const yukler = async (...idler: number[]) => (await girdiler(...idler)).map((x) => [x.satirlar.length, x.tasima.yuk]);
    assert.deepEqual([await yukler(a, b), await yukler(a, c)], [[[2, '12,5 kg']], [[2, null]]]);
  });

  test('9: uç PDF verir, her form ayrı sayfadır, hiçbir şey yazmaz; tabloyu göremeyene kapalıdır', async () => {
    const [a, b] = [await kalem({ kaynak: 'elle', elleTuru: 'numune', firma: musteri, adet: 2 }), await kalem({ kaynak: 'elle', elleTuru: 'numune', firma: oteki, adet: 2 })];
    const al = (kim: keyof typeof cerez, sorgu: string) => app.inject({ method: 'GET', url: `/api/sevkiyat/sevk-formu?kalemler=${sorgu}`, headers: { cookie: cerez[kim] } });
    const once = await o().sahip.tek('SELECT max(son_yazan_zamani) AS z, count(*) AS s FROM sevkiyat_bekleyen');
    const r = await al('yonetici', `${String(a)},${String(b)}`);
    assert.deepEqual([r.statusCode, String(r.headers['content-type']).split(';')[0]], [200, 'application/pdf'], r.body.slice(0, 200));
    assert.equal((await PDFDocument.load(r.rawPayload)).getPageCount(), 2);
    assert.deepEqual(await o().sahip.tek('SELECT max(son_yazan_zamani) AS z, count(*) AS s FROM sevkiyat_bekleyen'), once);
    assert.equal((await al('operator', String(a))).statusCode, 403);
    assert.equal((await al('yonetici', 'x')).statusCode, 400);
    assert.equal((await al('yonetici', '99999999')).statusCode, 404);
  });
});
