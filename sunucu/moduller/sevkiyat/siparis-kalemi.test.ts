import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { TumIsSatiri } from '#paylasilan/sozlesme/sevkiyat.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { sevkIsiOzeti, siparisinSevkleri } from './disari.ts';
import { TESLIM_DEPOSUZ } from './kurallar.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';

// 3429-3 F4: onaylı siparişin emirsiz kalemi ("Stoktan", "Satın al") Tüm işlerde sipariş kalemi adayıdır; bırakılan kalem işe girer,
// sevki siparişin akışında kaleme sayılır, kapanış eksiğinden düşer. Sipariş onaylı değilse işe girmemiş kalem kaldırılır; işe girmiş
// kalem siparişte kilitlidir. Bağlar kablolamadadır (uygulamaKur kurar). Veriler uydurmadır (ORN- kodlu).
const PAROLA = 'dogru-parola-1';
interface Hata { kod: string; mesaj: string }
interface AkisKalemi { id: number; sevkEdilen: number; yolda: number }
interface Akis { kalemler: AkisKalemi[]; kapanisEksikleri: string[]; asama: string }

describe('sevkiyat sipariş kalemi (3429-3 F4, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let cerez = '';
  let yoneticiId = 0;
  let firmaId = 0;
  let noktaId = 0;
  let sayac = 0;
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const tek = async (sql: string, p: unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, p))!.id;
  async function istek<T = unknown>(yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<{ durum: number; govde: T }> {
    const c = await app.inject({
      method: yontem, url: `/api${yol}`, headers: { cookie: cerez, [ISTEK_KIMLIGI_BASLIGI]: randomUUID() },
      ...(govde === undefined ? {} : { payload: govde as object }),
    });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  const malzeme = async (): Promise<number> => {
    sayac += 1;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'ticari_mal', 'ORN-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`ornsvk-${sayac}`, sayac, JSON.stringify({ id: `ornsvk-${sayac}`, com: { ad: 'Deneme sevk', birim: 'adet' } }), yoneticiId]))!.no;
  };
  const siparis = async (kalemler: { malzemeNo: number; miktar: number; karsilama: string }[]): Promise<{ id: number; no: string; satirlar: number[] }> => {
    sayac += 1;
    const no = `ORN-SVK-${String(sayac).padStart(4, '0')}`;
    const id = await tek(
      `INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id)
       VALUES ($1, 'taslak', $2, current_date, current_date + 3, 20, $3) RETURNING id`, [no, firmaId, yoneticiId]);
    const satirlar: number[] = [];
    for (const [i, k] of kalemler.entries()) {
      satirlar.push(await tek('INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat, karsilama) VALUES ($1, $2, $3, $4, 5, $5) RETURNING id',
        [id, i + 1, k.malzemeNo, k.miktar, k.karsilama]));
    }
    return { id, no, satirlar };
  };
  const surum = async (id: number): Promise<number> => (await o().sahip.tek<{ surum: number }>('SELECT surum FROM siparisler_siparis WHERE id = $1', [id]))!.surum;
  const komut = async (id: number, k: 'onayla' | 'onay-geri-al' | 'iptal') =>
    istek<Hata>('POST', `/siparisler/${id}/${k}`, { surum: await surum(id), ...(k === 'onayla' ? {} : { neden: 'Deneme' }) });
  // Depo çıkışı stoktan düşer (3925 karar a): sayım yüklemesiyle depoya serbest stok konur.
  const stokKoy = async (malzemeNo: number, miktar: number): Promise<void> => {
    const kod = (await o().sahip.tek<{ kod: string }>('SELECT stok_kodu AS kod FROM malzeme_katalog_karti WHERE no = $1', [malzemeNo]))!.kod;
    const konum = `ORN-SVK-${String(malzemeNo)}`;
    await o().sahip.sorgu("INSERT INTO stok_konum (depo_id, kod, tur) SELECT depo_id, $1, 'depo_zemini' FROM stok_konum WHERE kod = 'KABUL'", [konum]);
    const satirlar = [{ sira: 2, malzemeKodu: kod, konumKodu: konum, miktar: String(miktar) }];
    const ozet = createHash('sha256').update(randomUUID()).digest('hex');
    const r = await istek('POST', '/stok/baslangic-stogu', { dosyaOzeti: ozet, dosyaAdi: 'ORN-sayim.xlsx', satirlar, duzeltmeler: [] });
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
  };
  const gun = (ek: number): string => tesisGunu(Date.now() + ek * 86_400_000);
  const tumIsler = async (): Promise<TumIsSatiri[]> => {
    const r = await istek<{ satirlar: TumIsSatiri[] }>('GET', `/sevkiyat/tum-isler?baslangic=${gun(-1)}&bitis=${gun(10)}`);
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    return r.govde.satirlar;
  };
  const satir = async (anahtar: string): Promise<TumIsSatiri | undefined> => (await tumIsler()).find((x) => x.anahtar === anahtar);
  const birak = (anahtar: string) => istek<Hata & { kalemIdleri: number[] }>('POST', '/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [anahtar], tasima: 'biz' });
  const iseCevir = async (kalemId: number): Promise<number> => {
    const r = await istek<Hata & { is: { id: number } }>('POST', `/sevkiyat/bekleyenler/${kalemId}/ise-cevir`, {
      tarih: gun(1), tur: 'teslimat', alisNoktasiId: null, birakisNoktasiId: noktaId, agirlikKilogram: 50, paletSayisi: 1, durakSuresiDakika: null,
      alisEnErken: null, alisEnGec: null, birakisEnErken: null, birakisEnGec: null, belgeNo: null, aciklama: null, sabitAracId: null,
    });
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    return r.govde.is.id;
  };
  const akis = async (id: number): Promise<Akis> => {
    const r = await istek<Akis>('GET', `/akis/siparisler/${id}`);
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    return r.govde;
  };
  const sevk = (a: Akis, satirId: number) => { const k = a.kalemler.find((x) => x.id === satirId)!; return [k.sevkEdilen, k.yolda]; };

  before(async () => {
    ortam = await testVeritabaniKur('sevkiyat_siparis_kalemi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: PAROLA } });
    assert.equal(g.statusCode, 200, g.body);
    cerez = String(g.headers['set-cookie']).split(';')[0] ?? '';
    firmaId = await tek("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Deneme Müşteri', 'musteri', $1) RETURNING id", [yoneticiId]);
    noktaId = await tek("INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) VALUES ('Deneme Müşteri Noktası', 'musteri', 39.95, 32.75, $1) RETURNING id", [firmaId]);
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-', 0) ON CONFLICT (onek) DO NOTHING");
  });
  after(async () => { await ortam?.kaldir(); });

  test('onaylı siparişin emirsiz kalemi aday; bırakılan kalem işe girer, sevki akışta kaleme sayılır, kapanış eksiğinden düşer; fatura bağı siparişi bulur', async () => {
    const m = await malzeme();
    const s = await siparis([{ malzemeNo: m, miktar: 5, karsilama: 'stok' }, { malzemeNo: m, miktar: 2, karsilama: 'satin-al' }]);
    const [stoktan, satinAl] = s.satirlar as [number, number];
    assert.equal(await satir(`siparis:${stoktan}`), undefined, 'taslak sipariş aday vermez');
    assert.equal((await komut(s.id, 'onayla')).durum, 200);

    const aday = (await satir(`siparis:${stoktan}`))!;
    assert.deepEqual([aday.kaynak, aday.yon, aday.asama, aday.adet, aday.siparisNo, aday.firmaId, aday.malzemeNo, aday.ilerleme],
      ['siparis', 'gidis', 'hazir', '5', s.no, firmaId, m, 'Stoktan karşılanır']);
    assert.equal(aday.birim, 'adet', '3925: birim malzeme kartından gelir');
    assert.equal((await satir(`siparis:${satinAl}`))?.ilerleme, 'Satın alınır');
    const once = await akis(s.id);
    assert.deepEqual(once.kapanisEksikleri.slice(0, 2), ['Kalem 1: teslim edilen 0 / 5.', 'Kalem 2: teslim edilen 0 / 2.'], 'emirsiz kalemin sevki kapanışta ölçülür');

    const b = await birak(`siparis:${stoktan}`);
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    const [kalemId] = b.govde.kalemIdleri as [number];
    assert.equal(await satir(`siparis:${stoktan}`), undefined, 'bırakılan aday listeden düşer');
    const kalem = (await satir(`kalem:${kalemId}`))!;
    assert.deepEqual([kalem.kaynak, kalem.asama, kalem.adet, kalem.siparisNo, kalem.firmaId], ['siparis', 'havuzda', '5.0000', s.no, firmaId]);
    assert.equal((await birak(`siparis:${stoktan}`)).durum, 409, 'kalanı olmayan kalem ikinci kez açılmaz');

    const isId = await iseCevir(kalemId);
    assert.deepEqual(sevk(await akis(s.id), stoktan), [0, 0], 'havuzdaki iş sevk sayılmaz');
    // 3925 karar a: emirsiz satış kalemi depodan çıkmadan teslim yazılmaz (stoktan yalnız depo çıkışı düşer).
    const erken = await istek<Hata>('POST', `/sevkiyat/isler/${isId}/durum`, { durum: 'tamamlandi', tarih: gun(1), not: null });
    assert.deepEqual([erken.durum, erken.govde.mesaj], [422, TESLIM_DEPOSUZ]);
    assert.deepEqual(sevk(await akis(s.id), stoktan), [0, 0], 'reddedilen teslim sevk sayılmaz');
    assert.equal((await istek('POST', `/sevkiyat/isler/${isId}/tetikle`)).durum, 200);
    await stokKoy(m, 5);
    const cikis = await istek<Hata>('POST', `/stok/depo-sevk/${kalemId}/cikis`);
    assert.equal(cikis.durum, 200, JSON.stringify(cikis.govde));
    assert.equal((await istek('POST', `/sevkiyat/isler/${isId}/durum`, { durum: 'tamamlandi', tarih: gun(1), not: null })).durum, 200);
    const sonra = await akis(s.id);
    assert.deepEqual(sevk(sonra, stoktan), [5, 0]);
    assert.ok(!sonra.kapanisEksikleri.some((e) => e.startsWith('Kalem 1:')), JSON.stringify(sonra.kapanisEksikleri));
    assert.ok(sonra.kapanisEksikleri.includes('Kalem 2: teslim edilen 0 / 2.'));
    assert.equal(sonra.asama, 'kismi-sevk');

    const sevkler = await o().vt.tx((db) => siparisinSevkleri(db, s.id));
    assert.deepEqual(sevkler.map((x) => [x.isId, x.uretimEmriId, x.satisSiparisSatiriId, x.adet, x.durum]), [[isId, null, stoktan, '5.0000', 'tamamlandi']]);
    assert.deepEqual(await o().vt.tx((db) => sevkIsiOzeti(db, isId)), { tur: 'teslimat', firmaId, siparisId: s.id, iptal: false }, 'faturanın bağlanacağı sipariş');

    // İşe girmiş kalem onayı geri alınmış siparişte kilitli (SIP-19); işe girmemiş satın al kalemi değil.
    assert.equal((await birak(`siparis:${satinAl}`)).durum, 200);
    assert.equal((await komut(s.id, 'onay-geri-al')).durum, 200);
    const ayrinti = await istek<{ satirlar: { id: number; emreBagli: boolean }[] }>('GET', `/siparisler/${s.id}`);
    assert.deepEqual(ayrinti.govde.satirlar.map((k) => [k.id, k.emreBagli]), [[stoktan, true], [satinAl, false]]);
    const kaldirildi = await o().sahip.sorgu<{ kaldirildi: boolean }>(
      "SELECT kaldirildi IS NOT NULL AS kaldirildi FROM sevkiyat_bekleyen WHERE satis_siparis_satiri_id = $1", [satinAl]);
    assert.deepEqual(kaldirildi, [{ kaldirildi: true }], 'onay geri alınınca işe girmemiş kalem kaldırılır');
    // Risk D1: onaylı olmayan siparişin işi iptal edilince yük açık kayda dönmez, aday doğmaz.
    assert.equal((await istek('POST', `/sevkiyat/isler/${isId}/durum`, { durum: 'havuzda', tarih: gun(1), not: null })).durum, 200);
    // 4720: depodan çıkmış yükün işi, çıkış depoda geri alınmadan iptal edilmez.
    assert.equal((await istek('POST', `/sevkiyat/isler/${isId}/iptal-et`)).durum, 409);
    assert.equal((await istek('POST', `/stok/depo-sevk/${kalemId}/geri-al`)).durum, 200);
    assert.equal((await istek('POST', `/sevkiyat/isler/${isId}/iptal-et`)).durum, 200);
    const acik = await o().sahip.sorgu<{ n: number }>(
      'SELECT count(*)::int AS n FROM sevkiyat_bekleyen WHERE satis_siparis_satiri_id = $1 AND kaldirildi IS NULL AND is_id IS NULL', [stoktan]);
    assert.deepEqual(acik, [{ n: 0 }]);
    assert.equal((await komut(s.id, 'onayla')).durum, 200);
    assert.equal((await satir(`siparis:${stoktan}`))?.adet, '5', 'yeniden onayda kalan yine aday; iptal edilen sevk sayılmaz');
  });

  test('iptal edilen işin kalemi açık kalır, aday ikinci kez doğmaz; kalan kadar ikinci kalem açılır; sipariş iptalinde işe girmemiş kalem kaldırılır', async () => {
    const m = await malzeme();
    const s = await siparis([{ malzemeNo: m, miktar: 4, karsilama: 'stok' }]);
    const [satirId] = s.satirlar as [number];
    assert.equal((await komut(s.id, 'onayla')).durum, 200);
    const [kalemId] = (await birak(`siparis:${satirId}`)).govde.kalemIdleri as [number];
    const isId = await iseCevir(kalemId);
    assert.equal((await istek('POST', `/sevkiyat/isler/${isId}/iptal-et`)).durum, 200);
    const acik = (await tumIsler()).filter((x) => x.kaynak === 'siparis' && x.siparisNo === s.no);
    assert.deepEqual(acik.map((x) => [x.kalemId !== null, x.asama, x.adet]), [[true, 'havuzda', '4.0000']], 'iptal edilen işin yükü yeni açık kayda geçer, aday yok');
    assert.deepEqual((await o().vt.tx((db) => siparisinSevkleri(db, s.id))).map((x) => [x.isId, x.iptal]), [[isId, true]]);

    // Kısmi: açık kalem miktarı düşürülürse (sevkiyat elle) kalan aday olur ve kalan kadar açılır.
    await o().sahip.sorgu("UPDATE sevkiyat_bekleyen SET adet = 1 WHERE kaynak = 'siparis' AND satis_siparis_satiri_id = $1 AND is_id IS NULL AND kaldirildi IS NULL", [satirId]);
    assert.equal((await satir(`siparis:${satirId}`))?.adet, '3');
    assert.equal((await birak(`siparis:${satirId}`)).durum, 200);
    assert.equal(await satir(`siparis:${satirId}`), undefined);

    assert.equal((await komut(s.id, 'iptal')).durum, 200);
    const kalanlar = await o().sahip.sorgu<{ n: number }>(
      "SELECT count(*)::int AS n FROM sevkiyat_bekleyen WHERE satis_siparis_satiri_id = $1 AND kaldirildi IS NULL", [satirId]);
    assert.deepEqual(kalanlar, [{ n: 1 }], 'iptal edilen işteki geçmiş kalır, açık kalemler kaldırılır');
    assert.equal(await satir(`siparis:${satirId}`), undefined, 'iptal edilen sipariş aday vermez');
  });

  test('kısıt: sipariş kalemi satırsız, müşterisiz ya da adetsiz yazılamaz; satış satırı yalnız sipariş kaleminde', async () => {
    const m = await malzeme();
    const ekle = (kaynak: string, satir: number | null, firma: number | null, adet: number | null) => o().sahip.sorgu(
      `INSERT INTO sevkiyat_bekleyen (kaynak, yon, uretim_emri_id, firma_id, malzeme_no, adet, satis_siparis_satiri_id, aciklama, elle_turu)
       VALUES ($1, 'gidis', NULL, $2, $3, $4, $5, CASE WHEN $1 = 'elle' THEN 'Deneme' END, CASE WHEN $1 = 'elle' THEN 'diger' END)`, [kaynak, firma, m, adet, satir]);
    const s = await siparis([{ malzemeNo: m, miktar: 1, karsilama: 'stok' }]);
    await assert.rejects(ekle('siparis', null, firmaId, 1), /sevkiyat_bekleyen_kaynak_alanlari/);
    await assert.rejects(ekle('siparis', s.satirlar[0]!, null, 1), /sevkiyat_bekleyen_kaynak_alanlari/);
    await assert.rejects(ekle('siparis', s.satirlar[0]!, firmaId, null), /sevkiyat_bekleyen_kaynak_alanlari/);
    await assert.rejects(ekle('elle', s.satirlar[0]!, firmaId, 1), /sevkiyat_bekleyen_satis_siparisinde/);
    await ekle('siparis', s.satirlar[0]!, firmaId, 1);
    await assert.rejects(o().sahip.sorgu(
      "INSERT INTO sevkiyat_bekleyen (kaynak, yon, firma_id, malzeme_no, adet, aciklama, elle_turu, satis_takvim_id) VALUES ('elle', 'gidis', $1, $2, 1, 'Deneme', 'diger', 7)",
      [firmaId, m]), /sevkiyat_bekleyen_satis_takvimi/);
  });

  test('4323 D4a: takvimli kalemde aday satır başına, günü satırın termini; satır bırakılınca öteki kalır; aynı satır ve kalem anahtarı 409; satır adedi düşünce kalan eksiye inmez', async () => {
    const m = await malzeme();
    const s = await siparis([{ malzemeNo: m, miktar: 9, karsilama: 'stok' }]);
    const satirId = s.satirlar[0]!;
    const takvim = async (sira: number, adet: number, termin: string) => tek(
      'INSERT INTO siparisler_teslim_takvimi (satir_id, sira, adet, termin) VALUES ($1, $2, $3, $4) RETURNING id', [satirId, sira, adet, termin]);
    const t1 = await takvim(1, 4, gun(2));
    const t2 = await takvim(2, 5, gun(5));
    assert.equal((await komut(s.id, 'onayla')).durum, 200);
    const ozet = (x: TumIsSatiri | undefined) => (x === undefined ? undefined : [x.adet, x.istenenTarih, x.ilerleme]);
    assert.deepEqual([ozet(await satir(`takvim:${t1}`)), ozet(await satir(`takvim:${t2}`)), await satir(`siparis:${satirId}`)],
      [['4', gun(2), 'Stoktan karşılanır · teslim 1/2'], ['5', gun(5), 'Stoktan karşılanır · teslim 2/2'], undefined]);
    const b = await birak(`takvim:${t2}`);
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    const acilan = await o().sahip.tek<{ adet: string; takvim: number; gun: string }>(
      "SELECT adet::text AS adet, satis_takvim_id AS takvim, to_char(istenen_tarih, 'YYYY-MM-DD') AS gun FROM sevkiyat_bekleyen WHERE id = $1", [b.govde.kalemIdleri[0]]);
    assert.deepEqual([Number(acilan?.adet), acilan?.takvim, acilan?.gun], [5, t2, gun(5)]);
    assert.deepEqual([ozet(await satir(`takvim:${t1}`)), await satir(`takvim:${t2}`)], [['4', gun(2), 'Stoktan karşılanır · teslim 1/2'], undefined]);
    assert.equal((await birak(`takvim:${t2}`)).durum, 409);
    assert.equal((await birak(`siparis:${satirId}`)).durum, 409);
    // Liste açıkken silinmiş teslim satırı: anahtar bulunamaz, 409 ve yenileme iletisi (Test bakışı danışma).
    const yok = await birak(`takvim:${String(t2 + 1000)}`);
    assert.deepEqual([yok.durum, yok.govde.mesaj], [409, 'Bu teslim satırı artık yok; listeyi yenileyin.']);
    // Risk n2: satırın adedi bağlı kalemin altına inerse o satır 0'dır, öteki satırın kalanı değişmez.
    await o().sahip.sorgu('UPDATE siparisler_teslim_takvimi SET adet = 2 WHERE id = $1', [t2]);
    assert.deepEqual([ozet(await satir(`takvim:${t1}`)), await satir(`takvim:${t2}`)], [['4', gun(2), 'Stoktan karşılanır · teslim 1/2'], undefined]);
  });

  test('4323 D4a (4324 D1 ile): iptal edilen işin takvimli kalemi açık kayda satırıyla döner; satır yeniden aday olmaz', async () => {
    const m = await malzeme();
    const s = await siparis([{ malzemeNo: m, miktar: 6, karsilama: 'stok' }]);
    const satirId = s.satirlar[0]!;
    const t1 = await tek('INSERT INTO siparisler_teslim_takvimi (satir_id, sira, adet, termin) VALUES ($1, 1, 2, $2) RETURNING id', [satirId, gun(2)]);
    const t2 = await tek('INSERT INTO siparisler_teslim_takvimi (satir_id, sira, adet, termin) VALUES ($1, 2, 4, $2) RETURNING id', [satirId, gun(5)]);
    assert.equal((await komut(s.id, 'onayla')).durum, 200);
    const [kalemId] = (await birak(`takvim:${t2}`)).govde.kalemIdleri as [number];
    const isId = await iseCevir(kalemId);
    assert.equal((await istek('POST', `/sevkiyat/isler/${isId}/iptal-et`)).durum, 200);
    const acik = await o().sahip.sorgu<{ takvim: number | null }>(
      "SELECT satis_takvim_id AS takvim FROM sevkiyat_bekleyen WHERE satis_siparis_satiri_id = $1 AND is_id IS NULL AND kaldirildi IS NULL", [satirId]);
    assert.deepEqual(acik, [{ takvim: t2 }]);
    assert.equal(await satir(`takvim:${t2}`), undefined, 'satır yeniden aday değil');
    assert.equal((await satir(`takvim:${t1}`))?.adet, '2');
  });
  test('4819: kalemi ya da takvim satırını aşan sevk onaysız yazılmaz, onayla yazılır; iptal edilen işteki kalem sayılmaz; emirli ürün kalemi emrin satırıyla', async () => {
    const m = await malzeme();
    const s = await siparis([{ malzemeNo: m, miktar: 10, karsilama: 'stok' }]);
    const satirId = s.satirlar[0]!;
    assert.equal((await komut(s.id, 'onayla')).durum, 200);
    const [kalemId] = (await birak(`siparis:${satirId}`)).govde.kalemIdleri as [number];
    await o().sahip.sorgu('UPDATE sevkiyat_bekleyen SET adet = 12 WHERE id = $1', [kalemId]);
    const govde = {
      tarih: gun(1), tur: 'teslimat', alisNoktasiId: null, birakisNoktasiId: noktaId, agirlikKilogram: 50, paletSayisi: 1, durakSuresiDakika: null,
      alisEnErken: null, alisEnGec: null, birakisEnErken: null, birakisEnGec: null, belgeNo: null, aciklama: null, sabitAracId: null,
    };
    // Önce onaysız istek: ret iletisi fazlayı yazar, kalem işe girmez; ardından görülen fazla onaylanır.
    const sorVeOnayla = async (yol: string, istekGovdesi: object, kalem: number, ileti: string, onay: object): Promise<{ is?: { id: number }; isIdleri?: number[]; uyarilar?: string[] }> => {
      const once = await istek<Hata>('POST', yol, istekGovdesi);
      assert.deepEqual([once.durum, once.govde.kod, once.govde.mesaj], [409, 'ONAY_GEREKLI', `Siparişten fazla sevk onay ister. ${ileti}.`]);
      assert.equal((await o().sahip.tek<{ id: number | null }>('SELECT is_id AS id FROM sevkiyat_bekleyen WHERE id = $1', [kalem]))?.id, null, 'onaysız fazla yazılmaz');
      const sonra = await istek<{ is?: { id: number }; isIdleri?: number[]; uyarilar?: string[] }>('POST', yol, { ...istekGovdesi, fazlaOnayi: [onay] });
      assert.equal(sonra.durum, 200, JSON.stringify(sonra.govde));
      assert.equal(sonra.govde.uyarilar, undefined);
      return sonra.govde;
    };
    const kalemOnayi = { satirId, takvimId: null, fazla: 2 };
    const r = await sorVeOnayla(`/sevkiyat/bekleyenler/${kalemId}/ise-cevir`, govde, kalemId, `${s.no} kalem 1: sipariş 10, fazla 2 adet`, kalemOnayi);
    // İptal edilen işin kaydı sayılmaz: yükü açık kayda geçer, yeniden işe girince fazla yine 2 (14 değil).
    assert.equal((await istek('POST', `/sevkiyat/isler/${r.is!.id}/iptal-et`)).durum, 200);
    const acik = (await o().sahip.tek<{ id: number }>('SELECT id FROM sevkiyat_bekleyen WHERE satis_siparis_satiri_id = $1 AND is_id IS NULL AND kaldirildi IS NULL', [satirId]))!.id;
    // Test danışması: iptal edilmiş işte kaldırılmamış eski kalem de sayılmaz (yalnız işin iptali yeter).
    await o().sahip.sorgu('UPDATE sevkiyat_bekleyen SET kaldirildi = NULL, kaldiran_kisi_id = NULL WHERE is_id = $1', [r.is!.id]);
    await sorVeOnayla(`/sevkiyat/bekleyenler/${acik}/ise-cevir`, govde, acik, `${s.no} kalem 1: sipariş 10, fazla 2 adet`, kalemOnayi);

    // Takvimli kalem: satır 1 (4) 6 adetle plana alınır -> yalnız satır fazlası; kalem toplamı (9) aşılmadığı için kalem fazlası yok.
    const s2 = await siparis([{ malzemeNo: await malzeme(), miktar: 9, karsilama: 'stok' }]);
    const satir2 = s2.satirlar[0]!;
    const t1 = await tek('INSERT INTO siparisler_teslim_takvimi (satir_id, sira, adet, termin) VALUES ($1, 1, 4, $2) RETURNING id', [satir2, gun(2)]);
    await tek('INSERT INTO siparisler_teslim_takvimi (satir_id, sira, adet, termin) VALUES ($1, 2, 5, $2) RETURNING id', [satir2, gun(5)]);
    assert.equal((await komut(s2.id, 'onayla')).durum, 200);
    const [k2] = (await birak(`takvim:${t1}`)).govde.kalemIdleri as [number];
    await o().sahip.sorgu('UPDATE sevkiyat_bekleyen SET adet = 6 WHERE id = $1', [k2]);
    const p = await sorVeOnayla('/sevkiyat/tum-isler/plana-al', { anahtarlar: [`kalem:${k2}`], tarih: gun(1), erkenGerekce: null }, k2,
      `${s2.no} kalem 1 teslim 1/2: sipariş 4, fazla 2 adet`, { satirId: satir2, takvimId: t1, fazla: 2 });
    assert.equal(p.isIdleri!.length, 1);

    // Emirli ürün kalemi: emir kaleme bağlı (takvimsiz kalem 5), biten emrin sağlamı 7 sevke çıkar -> 2 fazla.
    const s4 = await siparis([{ malzemeNo: await malzeme(), miktar: 5, karsilama: 'uret' }]);
    assert.equal((await komut(s4.id, 'onayla')).durum, 200);
    const emir = await tek(
      `INSERT INTO uretim_emri (parca_no, parca_ad, adet, acan_id, durum, malzeme_no, siparis_satiri_id)
       VALUES ('ORN-P', 'Deneme', 7, $1, 'planli', $2, $3) RETURNING id`, [yoneticiId, m, s4.satirlar[0]!]);
    const urun = await tek(
      `INSERT INTO sevkiyat_bekleyen (kaynak, yon, uretim_emri_id, firma_id, malzeme_no, adet, serbest_zamani, tasima, son_yazan_kisi_id, son_yazan_yer, son_yazan_zamani)
       VALUES ('urun', 'gidis', $1, $2, $3, 7, now(), 'biz', $4, 'tum-isler', now()) RETURNING id`, [emir, firmaId, m, yoneticiId]);
    await sorVeOnayla(`/sevkiyat/bekleyenler/${urun}/ise-cevir`, govde, urun, `${s4.no} kalem 1: sipariş 5, fazla 2 adet`, { satirId: s4.satirlar[0]!, takvimId: null, fazla: 2 });

    // Kalem içinde kalan sevk sorulmaz.
    const s3 = await siparis([{ malzemeNo: await malzeme(), miktar: 10, karsilama: 'stok' }]);
    assert.equal((await komut(s3.id, 'onayla')).durum, 200);
    const [k3] = (await birak(`siparis:${s3.satirlar[0]!}`)).govde.kalemIdleri as [number];
    const r3 = await istek<{ uyarilar?: string[] }>('POST', `/sevkiyat/bekleyenler/${k3}/ise-cevir`, govde);
    assert.deepEqual([r3.durum, r3.govde.uyarilar], [200, undefined]);
  });
});
