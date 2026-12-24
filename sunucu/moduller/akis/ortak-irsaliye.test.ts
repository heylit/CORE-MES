import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { Is } from '#paylasilan/sozlesme/sevkiyat.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';

// 4935 (SVK-2): aynı durağın işlerine tek irsaliye no tek istekte yazılır. Veriler uydurmadır (ORN- kodlu).
const PAROLA = 'dogru-parola-1';
interface Hata { kod: string; mesaj: string }

describe('sevkiyat: ortak irsaliye no (4935, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let cerez = '';
  let yoneticiId = 0;
  let firma = 0, baskaFirma = 0, nokta = 0, kargo = 0, malzemeNo = 0, raf = 0, sayac = 0;
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const tek = async (sql: string, p: unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, p))!.id;
  async function istek<T = unknown>(yontem: 'GET' | 'POST', yol: string, govde?: unknown, ek: { cerez?: string; kimlik?: string } = {}): Promise<{ durum: number; govde: T }> {
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: { cookie: ek.cerez ?? cerez, [ISTEK_KIMLIGI_BASLIGI]: ek.kimlik ?? randomUUID() }, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  const tamam = <T>(r: { durum: number; govde: T }): T => { assert.equal(r.durum, 200, JSON.stringify(r.govde)); return r.govde; };
  const bugun = (): string => tesisGunu(Date.now()); // saat-serbest: iş ve belge günü sunucunun gerçek gününe göre denetlenir
  const isAc = async (noktaId: number, aciklama: string | null = null): Promise<Is> => tamam(await istek<{ is: Is }>('POST', '/sevkiyat/isler/ekle', {
    tarih: bugun(), tur: 'teslimat', alisNoktasiId: null, birakisNoktasiId: noktaId, agirlikKilogram: 10, paletSayisi: 1, durakSuresiDakika: null,
    alisEnErken: null, alisEnGec: null, birakisEnErken: null, birakisEnGec: null, belgeNo: null, aciklama, sabitAracId: null,
  })).is;
  // Onaylı siparişin kalemini taşıyan iş; kalem depoda bekler.
  const satisIsi = async (noktaId = nokta, f = firma, aciklama: string | null = null): Promise<{ is: Is; kalem: number; siparis: number }> => {
    sayac += 1;
    const siparis = await tek(
      `INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id, onaylayan_id, onay_zamani)
       VALUES ($1, 'onayli', $2, current_date, current_date + 3, 20, $3, $3, now()) RETURNING id`, [`ORN-OI-${String(sayac)}`, f, yoneticiId]);
    const satir = await tek("INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat, karsilama) VALUES ($1, 1, $2, 4, 5, 'stok') RETURNING id", [siparis, malzemeNo]);
    const is = await isAc(noktaId, aciklama);
    const kalem = await tek(
      `INSERT INTO sevkiyat_bekleyen (kaynak, yon, firma_id, malzeme_no, adet, satis_siparis_satiri_id, is_id, serbest_zamani, tasima, son_yazan_kisi_id, son_yazan_yer, son_yazan_zamani)
       VALUES ('siparis', 'gidis', $1, $2, 4, $3, $4, now(), 'biz', $5, 'tum-isler', now()) RETURNING id`, [f, malzemeNo, satir, is.id, yoneticiId]);
    return { is, kalem, siparis };
  };
  const elleIs = async (): Promise<Is> => {
    const is = await isAc(nokta);
    await tek("INSERT INTO sevkiyat_bekleyen (kaynak, yon, firma_id, aciklama, elle_turu, is_id) VALUES ('elle', 'gidis', $1, 'Deneme', 'diger', $2) RETURNING id", [firma, is.id]);
    return is;
  };
  const yaz = (isler: readonly { id: number; surum: number; belgeNo: string | null }[], ek: { cerez?: string; kimlik?: string } = {}) =>
    istek<Hata & { isler: Is[] }>('POST', '/sevkiyat/isler/belge-no', { isler }, ek);
  const no = (is: Is, belgeNo: string | null, surum = is.surum) => ({ id: is.id, surum, belgeNo });
  const oku = async (...isler: Is[]): Promise<[string | null, number][]> => (await o().sahip.sorgu<{ b: string | null; s: number }>(
    'SELECT belge_no AS b, surum AS s FROM sevkiyat_isi WHERE id = ANY($1::int[]) ORDER BY id', [isler.map((i) => i.id)])).map((x) => [x.b, x.s]);

  before(async () => {
    ortam = await testVeritabaniKur('sevkiyat_ortak_irsaliye');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: PAROLA } });
    cerez = String(g.headers['set-cookie']).split(';')[0] ?? '';
    const firmaAc = (ad: string) => tek("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ($1, 'musteri', $2) RETURNING id", [ad, yoneticiId]);
    firma = await firmaAc('ORN Müşteri A'); baskaFirma = await firmaAc('ORN Müşteri B');
    nokta = await tek("INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) VALUES ('ORN Müşteri A', 'musteri', 39.95, 32.75, $1) RETURNING id", [firma]);
    kargo = await tek("INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam) VALUES ('ORN Kargo', 'kargo', 39.96, 32.76) RETURNING id");
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-', 0) ON CONFLICT (onek) DO NOTHING");
    malzemeNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('ornoi-1', 'ticari_mal', 'ORN-', 1, 'aktif', $1, $2, $2) RETURNING no`, [JSON.stringify({ id: 'ornoi-1', com: { ad: 'ORN Flanş', birim: 'adet' } }), yoneticiId]))!.no;
    raf = await tek("INSERT INTO stok_konum (depo_id, kod, tur, ad) VALUES ((SELECT depo_id FROM stok_konum WHERE kod = 'KABUL'), 'ORN-OI1', 'depo_zemini', 'Deneme zemini') RETURNING id");
  });
  after(async () => { await ortam?.kaldir(); });

  test('T2, E15, E16: numara iki işe birden yazılır; değişmeyen işin sürümü artmaz, ortak numara birlikte düzeltilir ve boşaltılır', async () => {
    const [a, b, c] = [(await satisIsi()).is, (await satisIsi()).is, (await satisIsi()).is];
    const r = tamam(await yaz([no(b, ' IRS-1 '), no(a, 'IRS-1')]));
    assert.deepEqual(r.isler.map((i) => [i.id, i.belgeNo]), [[b.id, 'IRS-1'], [a.id, 'IRS-1']]);
    const [, [, sb]] = await oku(a, b) as [[string, number], [string, number]];
    tamam(await yaz([no(a, 'IRS-1', a.surum + 1), no(b, 'IRS-1', sb), no(c, 'IRS-1')]));
    assert.deepEqual(await oku(a, b, c), [['IRS-1', a.surum + 1], ['IRS-1', b.surum + 1], ['IRS-1', c.surum + 1]]);
    tamam(await yaz([no(a, 'IRS-2', a.surum + 1), no(b, 'IRS-2', b.surum + 1)]));
    tamam(await yaz([no(a, null, a.surum + 2), no(b, '', b.surum + 2)]));
    assert.deepEqual(await oku(a, b, c), [[null, a.surum + 3], [null, b.surum + 3], ['IRS-1', c.surum + 1]]);
  });

  test('T2, T12: işlerden biri değişmiş, tamamlanmış ya da iptalse hiçbirine yazılmaz ve hangisi olduğu söylenir', async () => {
    const [a, b] = [(await satisIsi()).is, (await satisIsi(nokta, firma, 'ORN ikinci kalem')).is];
    const eski = await yaz([no(a, 'IRS-3'), no(b, 'IRS-3', b.surum + 5)]);
    assert.equal(eski.durum, 409);
    assert.match(eski.govde.mesaj, /ORN ikinci kalem bu sırada değişti.*yenileyip/);
    await o().sahip.sorgu("UPDATE sevkiyat_isi SET durum = 'tamamlandi', durum_zamani = now() WHERE id = $1", [b.id]);
    const biten = await yaz([no(a, 'IRS-3'), no(b, 'IRS-3')]);
    assert.equal(biten.durum, 422);
    assert.match(biten.govde.mesaj, /ORN ikinci kalem tamamlanmış/);
    const d = await isAc(nokta);
    tamam(await istek('POST', `/sevkiyat/isler/${String(d.id)}/iptal-et`));
    assert.equal((await yaz([no(a, 'IRS-3'), no(d, 'IRS-4', d.surum + 1)])).durum, 404);
    assert.equal((await yaz([no(a, 'IRS-3'), { id: 2147483000, surum: 1, belgeNo: 'IRS-4' }])).durum, 404);
    assert.deepEqual(await oku(a, b), [[null, a.surum], [null, b.surum]]);
  });

  test('T14, T6, E19, R5, R6: aynı numara başka firmaya ya da elle açılmış işe yazılmaz; ayrı numaralar aynı istekte yazılır; yinelenen iş ve sınır aşımı 400', async () => {
    const [a, b] = [(await satisIsi(kargo)).is, (await satisIsi(kargo, baskaFirma)).is];
    const elle = await elleIs(), kalemsiz = await isAc(nokta), kendi = (await satisIsi()).is;
    for (const digeri of [b, elle, kalemsiz]) {
      const r = await yaz([no(a, 'IRS-5'), no(digeri, 'IRS-5')]);
      assert.equal(r.durum, 400, JSON.stringify(r.govde));
      assert.match(r.govde.mesaj, /IRS-5 numarası bu işlerde ortak olamaz/);
    }
    assert.equal((await yaz([no(elle, 'IRS-5'), no(kalemsiz, 'IRS-5')])).durum, 400);
    assert.equal((await yaz([no(a, 'IRS-5'), no(a, 'IRS-5')])).durum, 400);
    assert.equal((await yaz([])).durum, 400);
    assert.equal((await yaz(Array.from({ length: 201 }, (_, i) => ({ id: i + 1, surum: 1, belgeNo: null })))).durum, 400);
    assert.deepEqual(await oku(a, b, elle, kalemsiz), [a, b, elle, kalemsiz].map((i) => [null, i.surum]));
    // Kargoda duran iş ile müşterinin kendi noktasındaki iş aynı firmanındır.
    tamam(await yaz([no(a, 'IRS-5'), no(kendi, 'IRS-5'), no(b, 'IRS-6'), no(elle, 'IRS-7'), no(kalemsiz, null)]));
    assert.deepEqual((await oku(a, b, elle, kalemsiz, kendi)).map(([x]) => x), ['IRS-5', 'IRS-6', 'IRS-7', null, 'IRS-5']);
  });

  test('kimliksiz istek yazamaz; aynı isteğin yinelenmesi ikinci kez yazmaz', async () => {
    const a = (await satisIsi()).is;
    assert.equal((await yaz([no(a, 'IRS-8')], { cerez: '' })).durum, 401);
    assert.deepEqual(await oku(a), [[null, a.surum]]);
    const kimlik = randomUUID();
    tamam(await yaz([no(a, 'IRS-8')], { kimlik }));
    tamam(await yaz([no(a, 'IRS-8')], { kimlik }));
    assert.deepEqual(await oku(a), [['IRS-8', a.surum + 1]]);
  });

  test('eşzamanlı 5-6: aynı işlere ters sırayla iki toplu yazımdan yalnız biri yazar, iki numara karışmaz', async () => {
    for (let tur = 0; tur < 5; tur += 1) {
      const [a, b] = [(await satisIsi()).is, (await satisIsi()).is];
      const r = await Promise.all([yaz([no(a, 'IRS-A'), no(b, 'IRS-A')]), yaz([no(b, 'IRS-B'), no(a, 'IRS-B')])]);
      assert.deepEqual(r.map((x) => x.durum).sort(), [200, 409]);
      const [x, y] = await oku(a, b);
      assert.equal(x![0], y![0]);
    }
  });

  test('T16, T17: aynı irsaliyenin bir işi faturalıysa ötekinin iptali ve çıkışının geri alınması durmaz, uyarır; faturada sevk kalemiyle ayırt edilir', async () => {
    const a = await satisIsi(), b = await satisIsi(), c = await satisIsi(), yalniz = await satisIsi(kargo);
    tamam(await yaz([no(a.is, 'IRS-9'), no(b.is, 'IRS-9'), no(c.is, 'IRS-9')]));
    tamam(await yaz([no(yalniz.is, 'IRS-9')]));
    for (const x of [a, b, c]) tamam(await istek('POST', `/sevkiyat/isler/${String(x.is.id)}/tetikle`));
    await o().vt.tx(async (db) => {
      await db.sorgu(
        `WITH f AS (INSERT INTO stok_hareket_fisi (tur, islem_kimligi, kisi_id) VALUES ('giris', pg_current_xact_id(), $3) RETURNING id),
           h AS (INSERT INTO stok_hareketi (zaman, tur, malzeme_id, hedef_konum_id, miktar, kisi_id, giris_kaynagi) VALUES (now(), 'giris', $1, $2, 20, $3, 'mal_kabul') RETURNING id)
         INSERT INTO stok_hareket_fisi_satiri (hareket_id, fis_id) SELECT h.id, f.id FROM h, f`, [malzemeNo, raf, yoneticiId]);
      await db.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, miktar, ilk_giris) VALUES ($1, $2, '20', now())", [malzemeNo, raf]);
    });
    tamam(await istek('POST', `/stok/depo-sevk/${String(b.kalem)}/cikis`));
    const sevkler = tamam(await istek<{ sevkler: { id: number; adet: string; malzemeAd: string; birim: string }[] }>('GET', `/finans/satis-sevkleri?siparisId=${String(a.siparis)}`)).sevkler;
    assert.deepEqual(sevkler.map((s) => [s.id, Number(s.adet), s.malzemeAd, s.birim]), [[a.is.id, 4, 'ORN Flanş', 'adet']]);
    assert.equal(tamam(await istek<{ uyarilar?: string[] }>('POST', `/stok/depo-sevk/${String(b.kalem)}/geri-al`)).uyarilar, undefined, 'fatura yokken uyarı yok');
    tamam(await istek('POST', `/stok/depo-sevk/${String(b.kalem)}/cikis`));
    tamam(await istek('POST', '/finans/belgeler/ekle', {
      yon: 'gelir', tur: 'fatura', kategori: 'urun_satisi', firmaId: firma, belgeNo: 'ORN-SF-1', aciklama: null, belgeTarihi: bugun(), vade: bugun(),
      paraBirimi: 'TRY', kur: 1, tutar: 100, kdvOrani: 20, siparisId: a.siparis, sevkiyatIsiId: a.is.id,
    }));
    const uyari = ["Aynı irsaliye (IRS-9) ORN-SF-1 numarayla faturalandı; faturayı Finans'ta kontrol edin."];
    assert.deepEqual(tamam(await istek<{ uyarilar?: string[] }>('POST', `/stok/depo-sevk/${String(b.kalem)}/geri-al`)).uyarilar, uyari);
    assert.deepEqual(tamam(await istek<{ uyarilar?: string[] }>('POST', `/sevkiyat/isler/${String(c.is.id)}/iptal-et`)).uyarilar, uyari);
    // Aynı numara başka adrese yazılmışsa başka irsaliyedir.
    assert.equal(tamam(await istek<{ uyarilar?: string[] }>('POST', `/sevkiyat/isler/${String(yalniz.is.id)}/iptal-et`)).uyarilar, undefined);
    assert.equal((await istek<Hata>('POST', `/sevkiyat/isler/${String(a.is.id)}/iptal-et`)).durum, 409, 'faturanın kendi işi kilitlidir');
  });
});
