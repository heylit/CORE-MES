import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { istekBoyutlari } from '#cekirdek/istek-olcumu.ts';
import { yineDeKaydet } from '../../test-ortak.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { siparisAkisiCevabi } from '#paylasilan/sozlesme/akis.ts';
import { belgeCevabi, satisSevkleriCevabi } from '#paylasilan/sozlesme/finans.ts';
import { depoSevkCevabi, partiIziCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { IslerCevabi, UretimEmriIsleriCevabi } from '#paylasilan/sozlesme/stok.ts';
import { bekleyenlerCevabi, haftaCevabi, tumIslerCevabi, urunSevkleriCevabi } from '#paylasilan/sozlesme/sevkiyat.ts';
import { eskiKayitlarCevabi } from '#paylasilan/sozlesme/stok-eski-kayit.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { emirBittiYansit, emirlerinSevkDurumu, emirlerinSevkleri, siparisinSevkleri } from '../sevkiyat/disari.ts';
import { emirBaslat, emirBitir, emirSayim, kararliSayimiSonuclandir, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import { oturumlariTazele } from '../../test-ortak.ts';

const PAROLA = 'dogru-parola-1';
interface Hata { mesaj?: string; alan?: string }
interface Cevap<T = unknown> { durum: number; govde: T & Hata }

// 4720: firma taşımasında (Firma alır) sevkiyat işi açılmaz, kalemi depo çıkışı kapatır. Çıkan ürün siparişte sevk edilmiş sayılır, faturaya
// bağlanır; aynı ürün ne iki kez sevk edilir ne iki kez faturalanır. Araçla giden ürün aynı sorularla sınanır. Veriler uydurmadır (ORN-).
describe('firma alır sevki: sipariş, depo satırı, fatura (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let cerez = '';
  let yonetici: Kullanici;
  let projeId = 0;
  let tipId = 0;
  let urunNo = 0;
  let revizyonId = 0;
  let firmaId = 0;
  let noktaId = 0;
  let sayac = 0;

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const tek = async (sql: string, p: unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, p))!.id;
  async function istek<T = unknown>(yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap<T>> {
    const c = await app.inject({
      method: yontem, url: `/api${yol}`, headers: { cookie: cerez, [ISTEK_KIMLIGI_BASLIGI]: randomUUID() }, ...(govde === undefined ? {} : { payload: govde as object }),
    });
    return { durum: c.statusCode, govde: (c.body ? c.json() : {}) as T & Hata };
  }
  const tamam = <T>(c: Cevap<T>): T => { assert.equal(c.durum, 200, JSON.stringify(c.govde)); return c.govde; };
  const red = (c: Cevap, durum: number, ileti: RegExp): void => { assert.equal(c.durum, durum, JSON.stringify(c.govde)); assert.match(c.govde.mesaj ?? '', ileti); };

  const kart = async (tur: 'mamul' | 'ticari_mal'): Promise<number> => {
    sayac += 1;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'ORN-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`ornfa-${String(sayac)}`, tur, sayac, JSON.stringify({ id: `ornfa-${String(sayac)}`, com: { ad: 'Deneme ürün', birim: 'adet' } }), yonetici.id]))!.no;
  };
  async function siparisAc(malzemeNo: number, miktar: number, karsilama: 'uret' | 'stok', firma = firmaId): Promise<{ id: number; satirId: number }> {
    sayac += 1;
    const id = await tek(
      `INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id, onaylayan_id, onay_zamani)
       VALUES ($1, 'onayli', $2, current_date, current_date + 3, 20, $3, $3, now()) RETURNING id`, [`ORN-FA-${String(sayac)}`, firma, yonetici.id]);
    const satirId = await tek('INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat, karsilama) VALUES ($1, 1, $2, $3, 100, $4) RETURNING id',
      [id, malzemeNo, miktar, karsilama]);
    return { id, satirId };
  }
  async function emirAc(satirId: number | null, adet: number): Promise<number> {
    sayac += 1;
    const im = await tek('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`FAM${String(sayac)}`, 'Deneme Merkezi']);
    const ist = await tek('INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ($1, $2, $3) RETURNING id', [`FAI${String(sayac)}`, `Deneme İstasyonu ${String(sayac)}`, im]);
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi', [ist]);
    const makine = await tek('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`FAK${String(sayac)}`, 'Tezgah', ist]);
    const { uretimEmriId } = await o().vt.tx((db) => uretimEmriAc(db, yonetici, {
      projeId, malzemeNo: urunNo, adet, teslim: null, kaynakRotaRevizyonId: revizyonId, isEmirleri: [{
        bilesenler: [], sira: 1, opNo: 10, ad: 'Adım 1', operasyonTipiId: tipId, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
        terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
      }],
    }));
    await o().sahip.sorgu('UPDATE uretim_emri SET siparis_satiri_id = $2 WHERE id = $1', [uretimEmriId, satirId]);
    return uretimEmriId;
  }
  async function say(id: number, adet: number): Promise<void> {
    await o().vt.tx((db) => emirBaslat(db, yonetici, id));
    await o().vt.tx((db) => emirSayim(db, yonetici, id, sayimGovdesi.parse({ tur: 'saglam', adet })));
    await o().vt.tx((db) => kararliSayimiSonuclandir(db, yonetici.id, id, 'onay'));
  }
  const bitir = (id: number) => o().vt.tx((db) => emirBitir(db, yonetici, id));
  // Siparişli, bitmiş ve ürünü istasyonda duran emir.
  async function bitenEmir(adet = 4): Promise<{ siparisId: number; satirId: number; emirId: number }> {
    const s = await siparisAc(urunNo, adet, 'uret');
    const emirId = await emirAc(s.satirId, adet);
    await say(emirId, adet);
    await bitir(emirId);
    return { siparisId: s.id, satirId: s.satirId, emirId };
  }
  const birak = async (anahtar: string, tasima: 'biz' | 'firma', ek: object = {}): Promise<number> =>
    tamam(await istek<{ kalemIdleri: number[] }>('POST', '/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [anahtar], tasima, ...ek })).kalemIdleri[0]!;
  const cikis = (kalemId: number, adet?: number) => istek('POST', `/stok/depo-sevk/${String(kalemId)}/cikis`, adet === undefined ? undefined : { adet });
  const geriAl = (kalemId: number) => istek('POST', `/stok/depo-sevk/${String(kalemId)}/geri-al`);
  const bugun = (): string => tesisGunu(Date.now()); // saat-serbest: iş ve belge tarihi sunucunun gerçek gününe göre denetlenir; ölçülen gün cikisGunu'dur
  const cikisGunu = async (kalemId: number): Promise<string> => (await o().sahip.tek<{ g: string }>(
    "SELECT (depo_zamani AT TIME ZONE 'Europe/Istanbul')::date::text AS g FROM sevkiyat_bekleyen WHERE id = $1", [kalemId]))!.g;
  const isGovdesi = () => ({
    tarih: bugun(), tur: 'teslimat', alisNoktasiId: null, birakisNoktasiId: noktaId, agirlikKilogram: 50, paletSayisi: 1, durakSuresiDakika: null,
    alisEnErken: null, alisEnGec: null, birakisEnErken: null, birakisEnGec: null, belgeNo: null, aciklama: null, sabitAracId: null,
  });
  const iseCevir = (kalemId: number) => istek<{ is: { id: number } }>('POST', `/sevkiyat/bekleyenler/${String(kalemId)}/ise-cevir`, isGovdesi());
  const isDurumu = (isId: number, durum: 'tamamlandi' | 'havuzda') => istek('POST', `/sevkiyat/isler/${String(isId)}/durum`, { durum, tarih: bugun(), not: null });

  const akis = async (siparisId: number) => {
    const a = siparisAkisiCevabi.parse(tamam(await istek('GET', `/akis/siparisler/${String(siparisId)}`)));
    return { asama: a.asama, sevk: [a.kalemler[0]!.sevkEdilen, a.kalemler[0]!.yolda], eksik: a.kapanisEksikleri.filter((e) => e.startsWith('Kalem')) };
  };
  const secim = async (siparisId: number) => satisSevkleriCevabi.parse(tamam(await istek('GET', `/finans/satis-sevkleri?siparisId=${String(siparisId)}`))).sevkler;
  const faturala = (siparisId: number, bag: object) => {
    sayac += 1;
    return yineDeKaydet((g) => istek<{ belge: unknown }>('POST', '/finans/belgeler/ekle', g), {
      yon: 'gelir', tur: 'fatura', kategori: 'urun_satisi', firmaId, belgeNo: `ORN-SF-${String(sayac)}`, aciklama: null, belgeTarihi: bugun(), vade: bugun(),
      paraBirimi: 'TRY', kur: 1, tutar: 100, kdvOrani: 20, siparisId, ...bag,
    });
  };
  const iadeEt = async (asilId: number, tutar: number): Promise<void> => {
    sayac += 1;
    const b = belgeCevabi.parse(tamam(await istek('POST', '/finans/belgeler/ekle', {
      yon: 'gider', tur: 'iade', iadeBelgeId: asilId, kategori: 'satis_iadesi', firmaId, belgeNo: `ORN-IF-${String(sayac)}`, aciklama: null, belgeTarihi: bugun(), vade: bugun(),
      paraBirimi: 'TRY', kur: 1, tutar, kdvOrani: 20,
    }))).belge;
    assert.equal(b.iadeBelgeId, asilId);
  };
  const tasima = (kalemId: number, t: 'biz' | 'firma') => istek('POST', `/sevkiyat/kalemler/${String(kalemId)}/tasima`, { tasima: t });
  // Kalemi dışarıdan kilitler, verilen istekler o kilitte beklerken bırakır; istekler gerçekten yarışır.
  async function kilitliyken(kalemId: number, istekler: readonly (() => Promise<Cevap>)[], beklerken?: () => Promise<void>): Promise<Cevap[]> {
    let bekleyen: Promise<Cevap[]> | undefined;
    await o().sahip.tx(async (db) => {
      const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid FROM sevkiyat_bekleyen WHERE id = $1 FOR UPDATE', [kalemId]))!.pid;
      bekleyen = Promise.all(istekler.map((i) => i()));
      const say2 = async () => (await o().sahip.tek<{ n: number }>(
        `WITH RECURSIVE z(pid) AS (SELECT $1::int UNION SELECT a.pid FROM pg_stat_activity a JOIN z ON z.pid = ANY(pg_blocking_pids(a.pid)))
         SELECT count(*)::int - 1 AS n FROM z`, [pid]))!.n;
      for (let i = 0; i < 400 && await say2() < istekler.length; i += 1) await new Promise((r) => { setTimeout(r, 25); });
      assert.equal(await say2(), istekler.length, 'istekler kalemin kilidinde beklemeli');
      await beklerken?.();
    });
    return bekleyen!;
  }
  const faturaIptal = async (id: number, surum: number) => tamam(await istek('POST', `/finans/belgeler/${String(id)}/iptal`, { surum, neden: 'Deneme' }));
  const emirSatiri = async (emirId: number) => tamam(await istek<UretimEmriIsleriCevabi>('GET', '/stok/uretim-emri-isleri')).satirlar.find((x) => x.emirId === emirId);
  const sevkCikisi = async (emirId: number): Promise<number> => Number((await o().sahip.tek<{ m: string }>(
    `SELECT COALESCE(sum(h.miktar), 0)::text AS m FROM stok_hareketi h
      WHERE h.cikis_nedeni = 'sevk' AND h.uretim_emri_id = $1 AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)`, [emirId]))!.m);

  before(async () => {
    ortam = await testVeritabaniKur('akis_firma_alir_sevk');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    yonetici = (await ortam.vt.tx((db) => kullaniciYukle(db, yoneticiId)))!;
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: PAROLA } });
    assert.equal(g.statusCode, 200, g.body);
    cerez = String(g.headers['set-cookie']).split(';')[0] ?? '';
    projeId = await tek("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORN.FA', 'Deneme proje', $1) RETURNING id", [yoneticiId]);
    tipId = await tek("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('FA-T', 'Deneme tipi', 'TAL') RETURNING id");
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-', 0) ON CONFLICT (onek) DO NOTHING");
    urunNo = await kart('mamul');
    revizyonId = await tek(
      `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme)
       VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id`, [urunNo, yoneticiId]);
    firmaId = await tek("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Deneme Müşteri', 'musteri', $1) RETURNING id", [yoneticiId]);
    noktaId = await tek("INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) VALUES ('Deneme Nokta', 'musteri', 39.95, 32.75, $1) RETURNING id", [firmaId]);
  });
  after(async () => { await ortam?.kaldir(); });

  test('emirli ürün: çıkışla sipariş sevk tamam, depo satırı düşer, fatura kaleme bağlanır; faturalı çıkış geri alınmaz, iptalden sonra alınır', async () => {
    const { siparisId, emirId } = await bitenEmir();
    const kalemId = await birak(`urun:${String(emirId)}`, 'firma');
    assert.deepEqual(await akis(siparisId), { asama: 'uretildi', sevk: [0, 0], eksik: ['Kalem 1: teslim edilen 0 / 4.'] }, 'bırakmak sevk değildir');
    assert.equal((await emirSatiri(emirId))?.sevk?.durum, 'Sevk bekliyor');
    assert.deepEqual(await secim(siparisId), []);
    red(await faturala(siparisId, { sevkKalemiId: kalemId }), 400, /depodan çıkmamış/);

    tamam(await cikis(kalemId));
    assert.deepEqual(await akis(siparisId), { asama: 'sevk-tamam', sevk: [4, 0], eksik: [] });
    assert.equal(await emirSatiri(emirId), undefined, 'biten ve firmanın aldığı emrin satırı düşer');
    assert.deepEqual(await secim(siparisId), [{ id: null, kalemId, tarih: await cikisGunu(kalemId), belgeNo: null, durum: 'tamamlandi', adet: '4.0000', malzemeAd: 'Deneme ürün', birim: 'adet' }]);

    const f = belgeCevabi.parse(tamam(await faturala(siparisId, { sevkKalemiId: kalemId }))).belge;
    assert.deepEqual([f.sevkKalemiId, f.sevkiyatIsiId, f.siparisId], [kalemId, null, siparisId]);
    red(await faturala(siparisId, { sevkKalemiId: kalemId }), 400, /zaten faturalandı/);
    red(await geriAl(kalemId), 409, /Sevk faturalandı/);
    assert.equal(await sevkCikisi(emirId), 4, 'reddedilen geri alma stoğa dokunmaz');
    await faturaIptal(f.id, f.surum);

    tamam(await geriAl(kalemId));
    assert.deepEqual([(await akis(siparisId)).sevk, await secim(siparisId), await sevkCikisi(emirId)], [[0, 0], [], 0]);
    assert.equal((await emirSatiri(emirId))?.sevk?.durum, 'Sevk bekliyor', 'geri alınan çıkış yeniden bekler');
    red(await faturala(siparisId, { sevkKalemiId: kalemId }), 400, /depodan çıkmamış/);
    tamam(await cikis(kalemId));
    const iki = await kilitliyken(kalemId, [() => faturala(siparisId, { sevkKalemiId: kalemId }), () => faturala(siparisId, { sevkKalemiId: kalemId })]);
    assert.deepEqual(iki.map((x) => x.durum).sort(), [200, 400], 'aynı anda iki fatura: biri geçer');
  });

  test('4935 T6, E20: firmasız kargo noktasında ürünün müşterisi siparişindendir; aynı müşterinin iki ürünü ortak irsaliyeye girer, başka müşterininki ve siparişsiz ürün girmez', async () => {
    const kargo = await tek("INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam) VALUES ('ORN Kargo', 'kargo', 39.96, 32.76) RETURNING id");
    const baska = await tek("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Deneme Müşteri 9', 'musteri', $1) RETURNING id", [yonetici.id]);
    const is = async (satirId: number | null) => {
      const emirId = await emirAc(satirId, 4);
      await say(emirId, 4);
      await bitir(emirId);
      const kalemId = await birak(`urun:${String(emirId)}`, 'biz');
      return tamam(await istek<{ is: { id: number; surum: number } }>('POST', `/sevkiyat/bekleyenler/${String(kalemId)}/ise-cevir`, { ...isGovdesi(), birakisNoktasiId: kargo })).is;
    };
    const satir = async (firma: number) => (await siparisAc(urunNo, 4, 'uret', firma)).satirId;
    const [a, b, c, siparissiz] = [await is(await satir(firmaId)), await is(await satir(firmaId)), await is(await satir(baska)), await is(null)];
    const yaz = (...isler: { id: number; surum: number }[]) => istek('POST', '/sevkiyat/isler/belge-no', { isler: isler.map((i) => ({ id: i.id, surum: i.surum, belgeNo: 'ORN-IRS-1' })) });
    red(await yaz(a, c), 400, /ortak olamaz/);
    red(await yaz(a, siparissiz), 400, /ortak olamaz/);
    tamam(await yaz(a, b));
  });

  test('fatura yalnız kalemin kendi müşterisine ve siparişine bağlanır; ürün olmayan kaleme bağlanmaz', async () => {
    const { siparisId, emirId } = await bitenEmir();
    const kalemId = await birak(`urun:${String(emirId)}`, 'firma');
    tamam(await cikis(kalemId));
    const baskaFirma = await tek("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Deneme Müşteri 2', 'musteri', $1) RETURNING id", [yonetici.id]);
    const baskaninki = await siparisAc(urunNo, 4, 'uret', baskaFirma);
    red(await faturala(baskaninki.id, { sevkKalemiId: kalemId, firmaId: baskaFirma }), 400, /sevkin müşterisi değil/);
    const digeri = await siparisAc(urunNo, 4, 'uret');
    red(await faturala(digeri.id, { sevkKalemiId: kalemId }), 400, /Sevk başka bir siparişin/);

    const elle = tamam(await istek<{ kalemIdleri: number[] }>('POST', '/sevkiyat/tum-isler/elle', {
      tur: 'kalibrasyon', yon: 'gidis', firmaId, malzemeNo: null, adet: '1', istenenTarih: bugun(), aciklama: 'Kalibrasyona gidiş', tasima: 'firma', donusTarihi: null,
    })).kalemIdleri[0]!;
    tamam(await cikis(elle));
    red(await faturala(siparisId, { sevkKalemiId: elle }), 400, /depodan çıkmamış/);
    tamam(await faturala(siparisId, { sevkKalemiId: kalemId }));
  });

  test('aynı anda fatura ve geri alma: yalnız biri geçer, faturalı ürün stoğa dönmez', async () => {
    const { siparisId, emirId } = await bitenEmir();
    const kalemId = await birak(`urun:${String(emirId)}`, 'firma');
    tamam(await cikis(kalemId));
    const [f, g] = await kilitliyken(kalemId, [() => faturala(siparisId, { sevkKalemiId: kalemId }), () => geriAl(kalemId)]) as [Cevap, Cevap];
    const faturaGecti = f.durum === 200;
    assert.deepEqual([f.durum, g.durum], faturaGecti ? [200, 409] : [400, 200]);
    assert.equal(await sevkCikisi(emirId), faturaGecti ? 4 : 0);
  });

  test('araçla giden üründe aynı anda fatura ve geri alma sıraya girer: faturadan sonra geri alma geçmez', async () => {
    const { siparisId, emirId } = await bitenEmir();
    const kalemId = await birak(`urun:${String(emirId)}`, 'biz');
    const isId = tamam(await iseCevir(kalemId)).is.id;
    tamam(await istek('POST', `/sevkiyat/isler/${String(isId)}/tetikle`));
    tamam(await cikis(kalemId));
    const [f, g] = await kilitliyken(kalemId, [() => faturala(siparisId, { sevkiyatIsiId: isId }), () => geriAl(kalemId)]) as [Cevap, Cevap];
    // Yoldaki iş önceden de faturalanabilir; bu yüzden geri alma önce girerse fatura yine kesilir, faturadan sonra geri alma geçmez.
    assert.equal(f.durum, 200, JSON.stringify(f.govde));
    assert.equal(await sevkCikisi(emirId), g.durum === 200 ? 0 : 4);
    assert.ok(g.durum === 200 || g.durum === 409, JSON.stringify(g.govde));
  });

  test('5416: araç planı olmadan bizim araçla giden ürün, firmanın aldığı gibi sevk sayılır, kaleminden faturalanır; ekranlara bizim araç diye gelir', async () => {
    const { siparisId, emirId } = await bitenEmir();
    const { kalemId: urun } = (await o().sahip.tek<{ kalemId: number }>(`SELECT id AS "kalemId" FROM sevkiyat_bekleyen WHERE uretim_emri_id = $1`, [emirId]))!;
    const { kalemId } = tamam(await istek<{ kalemId: number }>('POST', '/stok/depo-gonderim', { birak: `kalem:${String(urun)}`, tasima: 'biz', eylem: 'gonder', adet: 4 }));
    assert.deepEqual(await akis(siparisId), { asama: 'sevk-tamam', sevk: [4, 0], eksik: [] });
    assert.equal(await emirSatiri(emirId), undefined);
    assert.deepEqual((await secim(siparisId)).map((x) => [x.id, x.kalemId, x.durum, x.adet, x.bizimArac]), [[null, kalemId, 'tamamlandi', '4.0000', true]]);
    const parti = await tek('SELECT id FROM stok_parti WHERE uretim_emri_id = $1 ORDER BY id LIMIT 1', [emirId]);
    assert.deepEqual(partiIziCevabi.parse(tamam(await istek('GET', `/stok/partiler/${String(parti)}/iz`))).sevkler.map((x) => [x.isId, x.firmaAdi, x.bizimArac]), [[null, 'Deneme Müşteri', true]]);
    const f = belgeCevabi.parse(tamam(await faturala(siparisId, { sevkKalemiId: kalemId }))).belge;
    red(await geriAl(kalemId), 409, /Sevk faturalandı/);
    await iadeEt(f.id, 100);
    tamam(await geriAl(kalemId));
    assert.deepEqual([(await akis(siparisId)).sevk, await secim(siparisId), await sevkCikisi(emirId)], [[0, 0], [], 0]);
    // Firma aldığında aynı alan gelmez.
    tamam(await istek('POST', '/stok/depo-gonderim', { kalemId, tasima: 'firma', eylem: 'gonder', adet: 4 }));
    assert.deepEqual((await secim(siparisId)).map((x) => [x.kalemId, x.bizimArac]), [[kalemId, undefined]]);
  });

  test('iade: kısmi iade çıkışı geri aldırmaz, tamamı iade edilince geri alınır', async () => {
    const { siparisId, emirId } = await bitenEmir();
    const kalemId = await birak(`urun:${String(emirId)}`, 'firma');
    tamam(await cikis(kalemId));
    const f = belgeCevabi.parse(tamam(await faturala(siparisId, { sevkKalemiId: kalemId }))).belge;
    await iadeEt(f.id, 40);
    red(await geriAl(kalemId), 409, /Sevk faturalandı/);
    await iadeEt(f.id, 60);
    tamam(await geriAl(kalemId));
    assert.deepEqual([(await akis(siparisId)).sevk, await sevkCikisi(emirId)], [[0, 0], 0]);
  });

  test('faturalı iş: iptal edilmez, kalemi firma taşımasına geçmez; fatura iptalinden sonra ikisi de olur, iptal edilen işin eski kaleminden çıkış yapılmaz', async () => {
    const { siparisId, emirId } = await bitenEmir();
    const kalemId = await birak(`urun:${String(emirId)}`, 'biz');
    const isId = tamam(await iseCevir(kalemId)).is.id;
    const f = belgeCevabi.parse(tamam(await faturala(siparisId, { sevkiyatIsiId: isId }))).belge;
    red(await istek('POST', `/sevkiyat/isler/${String(isId)}/iptal-et`), 409, /Sevk işi faturalandı/);
    red(await tasima(kalemId, 'firma'), 409, /Sevk işi faturalandı/);
    await faturaIptal(f.id, f.surum);

    tamam(await istek('POST', `/sevkiyat/isler/${String(isId)}/tetikle`));
    const [fatura, iptal] = await kilitliyken(kalemId, [
      () => faturala(siparisId, { sevkiyatIsiId: isId }), () => istek('POST', `/sevkiyat/isler/${String(isId)}/iptal-et`),
    ]) as [Cevap<{ belge: { id: number; surum: number } }>, Cevap];
    if (fatura.durum === 200) {
      assert.equal(iptal.durum, 409);
      await faturaIptal(fatura.govde.belge.id, fatura.govde.belge.surum);
      tamam(await istek('POST', `/sevkiyat/isler/${String(isId)}/iptal-et`));
    } else assert.deepEqual([fatura.durum, iptal.durum], [400, 200]);
    red(await cikis(kalemId), 409, /işi iptal edildi/);
    assert.equal(await sevkCikisi(emirId), 0);
  });

  test('firma taşımasındaki kalem araçlı işe çevrilmez; taşıması değişince çevrilir', async () => {
    const { emirId } = await bitenEmir();
    const kalemId = await birak(`urun:${String(emirId)}`, 'firma');
    red(await iseCevir(kalemId), 409, /firma taşıyor/);
    tamam(await tasima(kalemId, 'biz'));
    tamam(await iseCevir(kalemId));
  });

  test('çıkmış kalem yeniden sevke açılmaz: işe çevrilmez, bölünmez, kaldırılmaz, ikinci kez çıkmaz', async () => {
    const { siparisId, emirId } = await bitenEmir();
    const kalemId = await birak(`urun:${String(emirId)}`, 'firma');
    tamam(await cikis(kalemId));
    assert.equal((await iseCevir(kalemId)).durum, 409);
    assert.equal((await istek('POST', `/sevkiyat/bekleyenler/${String(kalemId)}/bol`, { adet: '1' })).durum, 409);
    assert.equal((await istek('POST', `/sevkiyat/bekleyenler/${String(kalemId)}/kaldir`)).durum, 409);
    assert.equal((await cikis(kalemId)).durum, 409);
    assert.deepEqual([(await akis(siparisId)).sevk, await sevkCikisi(emirId)], [[4, 0], 4]);
  });

  test('kısmi: bölünen kalemin yalnız firmanın aldığı parçası sevk sayılır, kalan bekler', async () => {
    const { siparisId, emirId } = await bitenEmir();
    const kalemId = await birak(`urun:${String(emirId)}`, 'firma');
    const parca = tamam(await istek<{ yeniId: number }>('POST', `/sevkiyat/bekleyenler/${String(kalemId)}/bol`, { adet: '1' })).yeniId;
    tamam(await cikis(parca));
    assert.deepEqual(await akis(siparisId), { asama: 'kismi-sevk', sevk: [1, 0], eksik: ['Kalem 1: teslim edilen 1 / 4.'] });
    assert.equal((await emirSatiri(emirId))?.sevk?.durum, 'Sevk bekliyor');
    assert.deepEqual((await secim(siparisId)).map((x) => [x.kalemId, x.adet]), [[parca, '1.0000']]);
  });

  test('araçla giden ürün: teslim edilince bir kez sevk sayılır, işiyle bir kez faturalanır; faturalı çıkış geri alınmaz, çıkışı yapılmış iş iptal edilmez', async () => {
    const { siparisId, emirId } = await bitenEmir();
    const kalemId = await birak(`urun:${String(emirId)}`, 'biz');
    const isId = tamam(await iseCevir(kalemId)).is.id;
    tamam(await istek('POST', `/sevkiyat/isler/${String(isId)}/tetikle`));
    tamam(await cikis(kalemId));
    assert.deepEqual((await akis(siparisId)).sevk, [0, 4], 'depodan çıkan ama teslim edilmemiş iş yoldadır, sevk edilmiş sayılmaz');
    red(await faturala(siparisId, { sevkKalemiId: kalemId }), 400, /depodan çıkmamış|sevk işi/);
    tamam(await isDurumu(isId, 'tamamlandi'));
    assert.deepEqual(await akis(siparisId), { asama: 'sevk-tamam', sevk: [4, 0], eksik: [] });
    assert.equal(await emirSatiri(emirId), undefined);
    assert.deepEqual((await secim(siparisId)).map((x) => [x.id, x.kalemId, x.durum]), [[isId, null, 'tamamlandi']], 'aynı çıkış iki satır olmaz');
    const f = belgeCevabi.parse(tamam(await faturala(siparisId, { sevkiyatIsiId: isId }))).belge;
    red(await faturala(siparisId, { sevkiyatIsiId: isId }), 400, /zaten faturalandı/);
    red(await faturala(siparisId, { sevkiyatIsiId: isId, sevkKalemiId: kalemId }), 400, /./);
    red(await geriAl(kalemId), 409, /Sevk faturalandı/);
    await faturaIptal(f.id, f.surum);

    tamam(await isDurumu(isId, 'havuzda'));
    assert.deepEqual((await akis(siparisId)).sevk, [0, 4], 'teslim geri alınınca sevk sayılmaz, depodan çıkmış ürün yoldadır');
    assert.equal((await cikis(kalemId)).durum, 409, 'havuza dönen işin ürünü ikinci kez çıkmaz');
    red(await istek('POST', `/sevkiyat/isler/${String(isId)}/iptal-et`), 409, /önce depoda geri alın/);
    assert.equal(await sevkCikisi(emirId), 4);
    tamam(await geriAl(kalemId));
    tamam(await istek('POST', `/sevkiyat/isler/${String(isId)}/iptal-et`));
    assert.equal((await emirSatiri(emirId))?.sevk?.durum, 'Sevk bekliyor', 'geri alınan ve işi iptal edilen ürün yeniden bekler');
  });

  // Stokta 9 adedi olan ticari mal.
  async function stokluTicari(): Promise<number> {
    const m = await kart('ticari_mal');
    const kod = (await o().sahip.tek<{ kod: string }>('SELECT stok_kodu AS kod FROM malzeme_katalog_karti WHERE no = $1', [m]))!.kod;
    await o().sahip.sorgu("INSERT INTO stok_konum (depo_id, kod, tur) SELECT depo_id, 'ORN-FA-Z', 'depo_zemini' FROM stok_konum k WHERE kod = 'KABUL' AND NOT EXISTS (SELECT 1 FROM stok_konum WHERE kod = 'ORN-FA-Z')");
    tamam(await istek('POST', '/stok/baslangic-stogu', {
      dosyaOzeti: createHash('sha256').update(randomUUID()).digest('hex'), dosyaAdi: 'ORN-sayim.xlsx', satirlar: [{ sira: 2, malzemeKodu: kod, konumKodu: 'ORN-FA-Z', miktar: '9' }], duzeltmeler: [],
    }));
    return m;
  }
  // 4934: plan onayı işi yolda yapar, ürün depo çıkışına kadar içeridedir. Onayın yazdığı doğrudan yazılır (tetik ve iş durumu); rota hesabı burada sınanmaz.
  const planOnayla = async (isId: number): Promise<void> => {
    tamam(await istek('POST', `/sevkiyat/isler/${String(isId)}/tetikle`));
    await o().sahip.sorgu("UPDATE sevkiyat_isi SET durum = 'yolda', durum_zamani = now() - interval '1 hour' WHERE id = $1", [isId]);
  };
  for (const kalemi of ['emirli', 'emirsiz'] as const) {
    test(`4934 (${kalemi}): onaylı planın ürünü depodan çıkana kadar yolda sayılmaz; yalnız çıkan adet yoldadır, geri alınınca düşer, teslimde sevk olur`, async () => {
      const { siparisId, emirId, anahtar } = await (async () => {
        if (kalemi === 'emirli') { const b = await bitenEmir(); return { ...b, anahtar: `urun:${String(b.emirId)}` }; }
        const s = await siparisAc(await stokluTicari(), 4, 'stok');
        return { siparisId: s.id, emirId: null, anahtar: `siparis:${String(s.satirId)}` };
      })();
      const kalemId = await birak(anahtar, 'biz');
      const isId = tamam(await iseCevir(kalemId)).is.id;
      const emirSevki = async () => (emirId === null ? null : (await o().vt.tx((db) => emirlerinSevkDurumu(db, [emirId]))).get(emirId)?.isDurumu);
      const bos = await akis(siparisId);
      assert.deepEqual(bos.sevk, [0, 0]);
      await planOnayla(isId);
      assert.deepEqual([(await akis(siparisId)), await emirSevki(), (await secim(siparisId)).map((x) => x.durum)], [bos, emirId === null ? null : 'planlandi', ['planlandi']], 'onay siparişin aşamasını değiştirmez');
      // Emirsiz kalem bölünmez, hepsi birden çıkar.
      const ilk = emirId === null ? 4 : 3;
      tamam(await cikis(kalemId, ilk));
      const cikan = await akis(siparisId);
      assert.deepEqual([cikan.asama, cikan.sevk], ['kismi-sevk', [0, ilk]]);
      tamam(await geriAl(kalemId));
      assert.deepEqual((await akis(siparisId)).sevk, [0, 0]);
      const tam = await o().sahip.tek<{ id: number; adet: string }>('SELECT id, adet::text AS adet FROM sevkiyat_bekleyen WHERE is_id = $1 AND kaldirildi IS NULL', [isId]);
      tamam(await cikis(tam!.id));
      const giden = Number(tam!.adet);
      assert.deepEqual((await akis(siparisId)).sevk, [0, giden]);
      if (emirId !== null) {
        const giden = (await o().vt.tx((db) => emirlerinSevkleri(db, [emirId]))).get(emirId)!.find((x) => x.kalemId === tam!.id)!;
        const c = await o().sahip.tek<{ fark: number }>('SELECT abs(extract(epoch FROM depo_zamani - $2::timestamptz))::float AS fark FROM sevkiyat_bekleyen WHERE id = $1', [tam!.id, giden.durumZamani]);
        assert.deepEqual([giden.durum, c!.fark < 1], ['yolda', true], 'yola çıkış anı plan onayı değil depo çıkışıdır');
      }
      // Plan onayının kalkması ya da teslimin yapılamaması ürünü depoya döndürmez.
      for (const durum of ['planlandi', 'havuzda', 'yolda']) {
        await o().sahip.sorgu('UPDATE sevkiyat_isi SET durum = $2 WHERE id = $1', [isId, durum]);
        assert.deepEqual((await akis(siparisId)).sevk, [0, giden], durum);
      }
      await o().sahip.sorgu("UPDATE sevkiyat_bekleyen SET depo_zamani = depo_zamani - interval '1 hour' WHERE id = $1", [tam!.id]);
      tamam(await isDurumu(isId, 'tamamlandi'));
      assert.deepEqual((await akis(siparisId)).sevk, [giden, 0]);
      const teslim = await o().sahip.tek<{ z: string }>('SELECT durum_zamani AS z FROM sevkiyat_isi WHERE id = $1', [isId]);
      const teslimler = (await o().vt.tx((db) => siparisinSevkleri(db, siparisId))).filter((x) => x.durum === 'tamamlandi');
      assert.deepEqual(teslimler.map((x) => Math.abs(Date.parse(x.durumZamani) - Date.parse(teslim!.z)) < 1000), [true], 'teslim edilen sevkin zamanı teslim anıdır');
    });
  }

  test('4934: plan onayından önce depodan çıkan ürün yoldadır; tetiksiz işte bırakılmış kalem plan onayıyla yola çıkmaz, eski otomatik kalem çıkar', async () => {
    const erken = await siparisAc(await stokluTicari(), 4, 'stok');
    const erkenKalem = await birak(`siparis:${String(erken.satirId)}`, 'biz');
    tamam(await istek('POST', `/sevkiyat/isler/${String(tamam(await iseCevir(erkenKalem)).is.id)}/tetikle`));
    assert.deepEqual((await akis(erken.id)).sevk, [0, 0]);
    tamam(await cikis(erkenKalem));
    assert.deepEqual((await akis(erken.id)).sevk, [0, 4], 'iş planlanmamış olsa da ürün depodan çıkmıştır');
    tamam(await geriAl(erkenKalem));
    assert.deepEqual((await akis(erken.id)).sevk, [0, 0]);

    const { siparisId, emirId } = await bitenEmir();
    const kalemId = await birak(`urun:${String(emirId)}`, 'biz');
    const isId = tamam(await iseCevir(kalemId)).is.id;
    await o().sahip.sorgu("UPDATE sevkiyat_isi SET durum = 'yolda', durum_zamani = now() WHERE id = $1", [isId]);
    assert.deepEqual((await akis(siparisId)).sevk, [0, 0], 'bırakılmış kalemin stoğunu plan onayı oynatmaz');
    await o().sahip.sorgu("UPDATE sevkiyat_bekleyen SET son_yazan_yer = 'otomatik' WHERE id = $1", [kalemId]);
    assert.deepEqual((await akis(siparisId)).sevk, [0, 4], 'eski otomatik kalemde plan onayı çıkıştır');
  });

  // SIP-78 (4929): sayı plan onayından değil depo çıkışından okunur.
  const siparisKomutu = async (id: number, k: 'onay-geri-al' | 'onayla' | 'iptal' | 'kapat') => {
    const surum = (await o().sahip.tek<{ surum: number }>('SELECT surum FROM siparisler_siparis WHERE id = $1', [id]))!.surum;
    return istek('POST', `/siparisler/${String(id)}/${k}`, { surum, ...(k === 'onayla' ? {} : { neden: 'Deneme' }) });
  };
  const siparisDurumu = async (id: number) => (await o().sahip.tek<{ durum: string }>('SELECT durum FROM siparisler_siparis WHERE id = $1', [id]))!.durum;
  const iptalAkisi = async (id: number) => siparisAkisiCevabi.parse(tamam(await istek('GET', `/akis/siparisler/${String(id)}`)));
  const iptalEngeli = async (id: number) => (await iptalAkisi(id)).iptalEngeli;
  for (const kalemi of ['emirli', 'emirsiz'] as const) {
    test(`SIP-78 (${kalemi}): ürünü sevk işindeki sipariş iş iptal edilene, sevk edilmiş sipariş çıkış geri alınana kadar iptal edilmez; gerekçeyle kapanır`, async () => {
      const m = kalemi === 'emirli' ? urunNo : await stokluTicari();
      const s = await siparisAc(m, 8, kalemi === 'emirli' ? 'uret' : 'stok');
      let anahtar = `siparis:${String(s.satirId)}`;
      if (kalemi === 'emirli') {
        const emirId = await emirAc(s.satirId, 8);
        await say(emirId, 8);
        await bitir(emirId);
        anahtar = `urun:${String(emirId)}`;
      }
      const kalemId = await birak(anahtar, 'biz');
      assert.equal(await iptalEngeli(s.id), null, 'yalnız bekleme listesindeki kalem engel değildir');
      const isId = tamam(await iseCevir(kalemId)).is.id;
      const isEngeli = new RegExp(`sevk işinde; önce Sevkiyat ekranında işi iptal edin: #${String(isId)}\\.`);
      assert.equal(await iptalEngeli(s.id), 'sevk-isi');
      assert.deepEqual((await iptalAkisi(s.id)).iptalSevkIsleri.map((i) => i.isId), [isId], 'pencere engelleyen işi numarasıyla gösterir');
      red(await siparisKomutu(s.id, 'iptal'), 409, isEngeli);
      await planOnayla(isId);
      assert.equal(await iptalEngeli(s.id), 'sevk-isi', 'plan onayı sevk değildir');
      red(await siparisKomutu(s.id, 'iptal'), 409, isEngeli);

      tamam(await cikis(kalemId, kalemi === 'emirli' ? 3 : 8));
      const cikmis = await iptalAkisi(s.id);
      assert.equal(cikmis.iptalEngeli, 'sevk');
      assert.deepEqual(cikmis.iptalSevkIsleri, []);
      assert.equal(cikmis.kapanisEksikleri[0], kalemi === 'emirli' ? 'Kalem 1: teslim edilen 0 / 8, 3 yolda.' : 'Kalem 1: teslim edilen 0 / 8, 8 yolda.', 'kapatma penceresi yoldakini de söyler');
      red(await siparisKomutu(s.id, 'iptal'), 409, /sevk edildi; iptal edilemez.*tamamlandı olarak kapatın\.$/);
      tamam(await siparisKomutu(s.id, 'onay-geri-al'));
      red(await siparisKomutu(s.id, 'iptal'), 409, /önce yeniden onaylayın/);
      tamam(await siparisKomutu(s.id, 'onayla'));
      tamam(await siparisKomutu(s.id, 'kapat'));
      assert.equal(await siparisDurumu(s.id), 'kapandi');
      assert.equal((await secim(s.id)).length > 0, true, 'kapanan siparişin gideni faturaya seçilir');
    });
  }

  test('SIP-78: iş iptal edilince ve firmanın aldığı kalemin çıkışı geri alınınca sipariş iptal edilir', async () => {
    const m = await stokluTicari();
    const isli = await siparisAc(m, 2, 'stok');
    const isId = tamam(await iseCevir(await birak(`siparis:${String(isli.satirId)}`, 'biz'))).is.id;
    red(await siparisKomutu(isli.id, 'iptal'), 409, /sevk işinde/);
    tamam(await istek('POST', `/sevkiyat/isler/${String(isId)}/iptal-et`));
    assert.equal(await iptalEngeli(isli.id), null);
    tamam(await siparisKomutu(isli.id, 'iptal'));

    const alan = await siparisAc(m, 2, 'stok');
    const kalemId = await birak(`siparis:${String(alan.satirId)}`, 'firma');
    tamam(await cikis(kalemId));
    red(await siparisKomutu(alan.id, 'iptal'), 409, /sevk edildi/);
    tamam(await geriAl(kalemId));
    tamam(await siparisKomutu(alan.id, 'iptal'));
    assert.deepEqual([await siparisDurumu(isli.id), await siparisDurumu(alan.id)], ['iptal', 'iptal']);
  });

  // Kalem emirliyse sipariş iptal olunca da bekleme listesinde durur (ürün bitmiştir); emirsizde iptal kalemi kaldırır.
  const bekleyenKalem = async (kalemi: 'emirli' | 'emirsiz', tasima: 'firma' | 'biz') => {
    const s = await siparisAc(kalemi === 'emirli' ? urunNo : await stokluTicari(), 1, kalemi === 'emirli' ? 'uret' : 'stok');
    let anahtar = `siparis:${String(s.satirId)}`;
    if (kalemi === 'emirli') {
      const emirId = await emirAc(s.satirId, 1);
      await say(emirId, 1);
      await bitir(emirId);
      anahtar = `urun:${String(emirId)}`;
    }
    return { siparisId: s.id, kalemId: await birak(anahtar, tasima) };
  };
  const kalemHali = async (kalemId: number) => (await o().sahip.tek<{ cikti: boolean; iste: boolean }>('SELECT depo_zamani IS NOT NULL AS cikti, is_id IS NOT NULL AS iste FROM sevkiyat_bekleyen WHERE id = $1', [kalemId]))!;

  test('SIP-78: iptal edilmiş siparişin bitmiş ürünü işe girmez, plana alınmaz, depodan çıkmaz', async () => {
    for (const tasima of ['firma', 'biz'] as const) {
      const { siparisId, kalemId } = await bekleyenKalem('emirli', tasima);
      tamam(await siparisKomutu(siparisId, 'iptal'));
      if (tasima === 'firma') red(await cikis(kalemId), 409, /sipariş iptal edildi; ürünü sevk edilemez/);
      else {
        red(await iseCevir(kalemId), 409, /sipariş iptal edildi; ürünü sevk edilemez/);
        red(await istek('POST', '/sevkiyat/tum-isler/plana-al', { anahtarlar: [`kalem:${String(kalemId)}`], tarih: bugun() }), 409, /sipariş iptal edildi; ürünü sevk edilemez/);
      }
      assert.deepEqual(await kalemHali(kalemId), { cikti: false, iste: false });
    }
  });

  for (const kalemi of ['emirli', 'emirsiz'] as const) {
    for (const tasima of ['firma', 'biz'] as const) {
      test(`SIP-78 (${kalemi}): iptal ile ${tasima === 'firma' ? 'depo çıkışı' : 'işe çevirme'} aynı anda gelince yalnız biri olur, hangisi önce gelirse gelsin`, async () => {
        for (const gecikme of [0, 15, -15, 40, -40]) {
          const { siparisId, kalemId } = await bekleyenKalem(kalemi, tasima);
          const sonra = async <T>(ms: number, is: () => Promise<T>): Promise<T> => { if (ms > 0) await new Promise((r) => { setTimeout(r, ms); }); return is(); };
          const [sevk, iptal] = await Promise.all([
            sonra(gecikme, () => (tasima === 'firma' ? cikis(kalemId) : iseCevir(kalemId))), sonra(-gecikme, () => siparisKomutu(siparisId, 'iptal')),
          ]);
          const { cikti, iste } = await kalemHali(kalemId);
          assert.deepEqual([sevk.durum < 300, cikti || iste, await siparisDurumu(siparisId)], iptal.durum < 300 ? [false, false, 'iptal'] : [true, true, 'onayli'],
            `gecikme ${String(gecikme)}: sevk ${String(sevk.durum)}, iptal ${String(iptal.durum)}`);
        }
      });
    }
  }

  test('emirsiz satış kalemi: firma alınca sevk sayılır ve faturaya bağlanır; onay geri alınıp verilince kalem kalkmaz, ikinci kez aday olmaz', async () => {
    const m = await stokluTicari();
    const s = await siparisAc(m, 5, 'stok');
    const kalemId = await birak(`siparis:${String(s.satirId)}`, 'firma');
    tamam(await cikis(kalemId));
    assert.deepEqual(await akis(s.id), { asama: 'sevk-tamam', sevk: [5, 0], eksik: [] });
    assert.deepEqual((await secim(s.id)).map((x) => [x.kalemId, x.adet]), [[kalemId, '5.0000']]);
    const f = belgeCevabi.parse(tamam(await faturala(s.id, { sevkKalemiId: kalemId }))).belge;
    red(await geriAl(kalemId), 409, /Sevk faturalandı/);
    await faturaIptal(f.id, f.surum);

    const komut = async (k: 'onay-geri-al' | 'onayla') => {
      const surum = (await o().sahip.tek<{ surum: number }>('SELECT surum FROM siparisler_siparis WHERE id = $1', [s.id]))!.surum;
      tamam(await istek('POST', `/siparisler/${String(s.id)}/${k}`, { surum, ...(k === 'onayla' ? {} : { neden: 'Deneme' }) }));
    };
    await komut('onay-geri-al');
    const satirlar = tamam(await istek<{ satirlar: { emreBagli: boolean }[] }>('GET', `/siparisler/${String(s.id)}`)).satirlar;
    assert.deepEqual(satirlar.map((x) => x.emreBagli), [true], 'çıkmış kalem satırı kilitler (SIP-19)');
    await komut('onayla');
    assert.deepEqual((await akis(s.id)).sevk, [5, 0]);
    const yeniden = await istek('POST', '/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [`siparis:${String(s.satirId)}`], tasima: 'firma' });
    assert.equal(yeniden.durum, 409, 'çıkmış satır ikinci kez bırakılmaz');
  });

  // 4734: ürün kaleminin firması kayıtta boştur; her ekran müşteriyi ve noktasını emrin siparişinden okur.
  const gun = () => `baslangic=${bugun()}&bitis=${bugun()}`;
  const gorunen = async (emirId: number) => {
    const t = tumIslerCevabi.parse(tamam(await istek('GET', `/sevkiyat/tum-isler?${gun()}`))).satirlar.find((x) => x.uretimEmriId === emirId);
    const h = haftaCevabi.parse(tamam(await istek('GET', `/sevkiyat/hafta?baslangic=${bugun()}`))).ogeler.find((x) => x.kalemId === t?.kalemId);
    const b = bekleyenlerCevabi.parse(tamam(await istek('GET', '/sevkiyat/bekleyenler'))).bekleyenler.find((x) => x.uretimEmriId === emirId);
    const o2 = urunSevkleriCevabi.parse(tamam(await istek('GET', `/sevkiyat/urun-sevkleri?uretimEmriId=${String(emirId)}`))).sevkler[0];
    const d = depoSevkCevabi.parse(tamam(await istek('GET', '/stok/depo-sevk'))).satirlar.find((x) => x.uretimEmriId === emirId);
    return {
      tumIsler: t && [t.firmaAd, t.noktaId, t.siparisNo], hafta: h?.firmaAd, bekleyen: b && [b.firmaId, b.firmaAd, b.noktaId], okutma: o2?.firmaAd, depo: d && [d.firmaId, d.firmaAd],
    };
  };
  const planaAl = async (kalemId: number) => tamam(await istek<{ isIdleri: number[]; noktasiz: number[] }>('POST', '/sevkiyat/tum-isler/plana-al', { anahtarlar: [`kalem:${String(kalemId)}`], tarih: bugun() }));
  const urunKalemi = async (emirId: number): Promise<number> => tek("SELECT id FROM sevkiyat_bekleyen WHERE uretim_emri_id = $1 AND kaynak = 'urun'", [emirId]);

  test('araçla sevkte müşteri siparişten gelir: sevk talebi, hafta, bekleme listesi, okutma ve depo; plana alınca iş müşterinin noktasına açılır', async () => {
    const { siparisId, emirId } = await bitenEmir();
    const siparisNo = (await o().sahip.tek<{ no: string }>('SELECT no FROM siparisler_siparis WHERE id = $1', [siparisId]))!.no;
    const ad = 'Deneme Müşteri';
    assert.deepEqual(await gorunen(emirId), { tumIsler: [ad, noktaId, siparisNo], hafta: ad, bekleyen: undefined, okutma: ad, depo: undefined });
    const kalemId = await birak(`urun:${String(emirId)}`, 'biz');
    assert.deepEqual(await gorunen(emirId), { tumIsler: [ad, noktaId, siparisNo], hafta: ad, bekleyen: [firmaId, ad, noktaId], okutma: ad, depo: [firmaId, ad] }, 'araç beklerken de depodan gönderilir (5416)');
    const { isIdleri, noktasiz } = await planaAl(kalemId);
    assert.deepEqual([isIdleri.length, noktasiz], [1, []]);
    assert.deepEqual(await o().sahip.tek('SELECT tur, birakis_noktasi_id AS nokta FROM sevkiyat_isi WHERE id = $1', [isIdleri[0]]), { tur: 'teslimat', nokta: noktaId });
    assert.deepEqual((await gorunen(emirId)).tumIsler, [ad, noktaId, siparisNo]);
  });

  test('firma alırsa depo listesi siparişin müşterisini gösterir; işin noktası başka firmanınsa o firma görünür', async () => {
    const alan = await bitenEmir();
    await birak(`urun:${String(alan.emirId)}`, 'firma');
    assert.deepEqual((await gorunen(alan.emirId)).depo, [firmaId, 'Deneme Müşteri']);

    const baskaFirma = await tek("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Deneme Alıcı', 'musteri', $1) RETURNING id", [yonetici.id]);
    const baskaNokta = await tek("INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) VALUES ('Deneme Alıcı Nokta', 'musteri', 39.95, 32.75, $1) RETURNING id", [baskaFirma]);
    const { emirId } = await bitenEmir();
    const kalemId = await birak(`urun:${String(emirId)}`, 'biz');
    const isId = tamam(await istek<{ is: { id: number } }>('POST', `/sevkiyat/bekleyenler/${String(kalemId)}/ise-cevir`, { ...isGovdesi(), birakisNoktasiId: baskaNokta })).is.id;
    tamam(await istek('POST', `/sevkiyat/isler/${String(isId)}/tetikle`));
    const g = await gorunen(emirId);
    assert.deepEqual([g.tumIsler?.slice(0, 2), g.hafta, g.okutma, g.depo], [['Deneme Alıcı', baskaNokta], 'Deneme Alıcı', 'Deneme Alıcı', [baskaFirma, 'Deneme Alıcı']]);
  });

  test('müşterinin sevk noktası yoksa firma yine görünür, iş açılmaz; siparişsiz emirde firma uydurulmaz', async () => {
    const noktasizFirma = await tek("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Deneme Noktasız', 'musteri', $1) RETURNING id", [yonetici.id]);
    for (const [satirId, beklenen] of [[(await siparisAc(urunNo, 4, 'uret', noktasizFirma)).satirId, [noktasizFirma, 'Deneme Noktasız', null]], [null, [null, null, null]]] as const) {
      const emirId = await emirAc(satirId, 4);
      await say(emirId, 4);
      await bitir(emirId);
      const kalemId = await urunKalemi(emirId);
      assert.deepEqual(await planaAl(kalemId), { isIdleri: [], noktasiz: [kalemId] });
      const g = await gorunen(emirId);
      assert.deepEqual([g.bekleyen, g.tumIsler?.slice(0, 2), g.hafta, g.okutma], [beklenen, [beklenen[1], null], beklenen[1], beklenen[1]]);
    }
  });

  // 4726: emir bitmeden çıkan kalem çıkan adediyle sayılır; emir bitince kalan parça kendi kalemiyle yeniden sevke çıkar.
  const ERKEN = { erkenGerekce: 'Müşteri eldekini bugün istedi' };
  const saglamEkle = async (emirId: number, adet: number): Promise<void> => {
    await o().vt.tx((db) => emirSayim(db, yonetici, emirId, sayimGovdesi.parse({ tur: 'saglam', adet })));
    await o().vt.tx((db) => kararliSayimiSonuclandir(db, yonetici.id, emirId, 'onay'));
  };
  const kalemler = (emirId: number) => o().sahip.sorgu<{ id: number; adet: string | null; cikti: boolean; serbest: boolean }>(
    `SELECT id, adet::float8::text AS adet, depo_zamani IS NOT NULL AS cikti, serbest_zamani IS NOT NULL AS serbest
       FROM sevkiyat_bekleyen WHERE uretim_emri_id = $1 AND kaynak = 'urun' ORDER BY id`, [emirId]);
  const birakilacak = async (emirId: number): Promise<string[]> =>
    tumIslerCevabi.parse(tamam(await istek('GET', `/sevkiyat/tum-isler?${gun()}`))).satirlar.filter((x) => x.uretimEmriId === emirId && x.asama === 'hazir').map((x) => x.anahtar);
  const ozet = async (emirId: number) => (await kalemler(emirId)).map((k) => [k.adet, k.cikti]);
  // Emrin serbest stoğundan bir parçanın kalite durumunu değiştirir.
  const birParcayiAyir = (emirId: number, kalite: 'karar_bekliyor' | 'red') => o().sahip.tx(async (db) => {
    const b = (await db.tek<{ id: number }>(
      `UPDATE stok_bakiye b SET miktar = b.miktar - 1 FROM stok_parti p WHERE p.id = b.parti_id AND p.uretim_emri_id = $1 AND b.miktar > 1 AND b.kalite_durumu = 'serbest'
       RETURNING b.id`, [emirId]))!;
    await db.sorgu(
      `INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, kalite_durumu, miktar, ilk_giris)
       SELECT malzeme_id, konum_id, parti_id, $2, 1, ilk_giris FROM stok_bakiye WHERE id = $1`, [b.id, kalite]);
  });
  // Bu kuraldan önce çıkmış kalem: çıkış hareketi vardır, adedi yazılmamıştır.
  const eskiHal = (kalemId: number) => o().sahip.sorgu('UPDATE sevkiyat_bekleyen SET adet = NULL WHERE id = $1', [kalemId]);
  // 4 adetlik emrin 2 sağlamı varken erken bırakılmış kalem.
  async function erkenKalem(tasimasi: 'biz' | 'firma'): Promise<{ siparisId: number; emirId: number; kalemId: number }> {
    const s = await siparisAc(urunNo, 4, 'uret');
    const emirId = await emirAc(s.satirId, 4);
    await say(emirId, 2);
    return { siparisId: s.id, emirId, kalemId: await birak(`urun:${String(emirId)}`, tasimasi, ERKEN) };
  }

  for (const yol of ['firma', 'biz'] as const) {
    test(`erken çıkış (${yol === 'firma' ? 'firma alır' : 'araçla'}): 2 çıkınca 2 sevk sayılır; emir bitince kalan 2 yeniden çıkar, iki çıkış ayrı faturalanır`, async () => {
      const cikar = async (kalemId: number): Promise<object> => {
        if (yol === 'firma') { tamam(await cikis(kalemId)); return { sevkKalemiId: kalemId }; }
        const isId = tamam(await iseCevir(kalemId)).is.id;
        tamam(await istek('POST', `/sevkiyat/isler/${String(isId)}/tetikle`));
        tamam(await cikis(kalemId));
        tamam(await isDurumu(isId, 'tamamlandi'));
        return { sevkiyatIsiId: isId };
      };
      const { siparisId, emirId, kalemId } = await erkenKalem(yol);
      const ilkBag = await cikar(kalemId);
      const kismi = { asama: 'kismi-sevk', sevk: [2, 0], eksik: ['Kalem 1: teslim edilen 2 / 4.'] };
      assert.deepEqual([(await akis(siparisId)).sevk, (await secim(siparisId)).map((x) => x.adet), await sevkCikisi(emirId)], [[2, 0], ['2.0000'], 2]);
      tamam(await faturala(siparisId, ilkBag));

      await saglamEkle(emirId, 2);
      await bitir(emirId);
      assert.deepEqual(await akis(siparisId), kismi, 'emrin bitmesi çıkan adedi büyütmez');
      assert.deepEqual((await kalemler(emirId)).map((k) => [k.adet, k.cikti, k.serbest]), [['2', true, true], ['2', false, false]], 'kalan parça sevkiyatın bırakmasını bekler');
      assert.equal((await cikis(kalemId)).durum, 409);

      const [anahtar, ...baska] = await birakilacak(emirId);
      assert.deepEqual([anahtar, baska], [`kalem:${String((await kalemler(emirId))[1]!.id)}`, []], 'Tüm işler yalnız kalan parçayı bekletir');
      const kalan = await birak(anahtar!, yol);
      const ikinciBag = await cikar(kalan);
      assert.deepEqual(await akis(siparisId), { asama: 'sevk-tamam', sevk: [4, 0], eksik: [] });
      assert.deepEqual([(await secim(siparisId)).map((x) => x.adet), await sevkCikisi(emirId), await ozet(emirId)], [['2.0000', '2.0000'], 4, [['2', true], ['2', true]]]);
      tamam(await faturala(siparisId, ikinciBag));
      red(await faturala(siparisId, ilkBag), 400, /zaten faturalandı/);
      assert.deepEqual(await birakilacak(emirId), [], 'gidecek parça kalmadı');
    });
  }

  // 4726 eski kayıtları: kuraldan önce emir bitince çıkan kaleme bütün sağlam yazılmış, kalan için kalem açılmamıştı.
  const eskiYanlis = async (emirId: number, kalemId: number, adet: number): Promise<void> => {
    await o().sahip.sorgu("DELETE FROM sevkiyat_bekleyen WHERE uretim_emri_id = $1 AND kaynak = 'urun' AND id <> $2", [emirId, kalemId]);
    await o().sahip.sorgu('UPDATE sevkiyat_bekleyen SET adet = $2 WHERE id = $1', [kalemId, adet]);
  };
  const eskiListe = async () => eskiKayitlarCevabi.parse(tamam(await istek('GET', '/stok/eski-kayitlar')));
  const eskisi = async (kalemId: number) => (await eskiListe()).kayitlar.find((x) => x.tur === 'urun' && x.kimlik === kalemId);
  const duzelt = (...satirlar: { kimlik: number; simdi: string; dogru: string }[]) =>
    istek<{ duzelen?: number; ayrinti?: unknown }>('POST', '/stok/eski-kayitlar/duzelt', { satirlar: satirlar.map((x) => ({ tur: 'urun', ...x })) });
  async function yanlisKalem(cikan = 2): Promise<{ siparisId: number; emirId: number; kalemId: number }> {
    const e = await erkenKalem('firma');
    if (cikan > 0) tamam(await cikis(e.kalemId));
    await saglamEkle(e.emirId, 2);
    await bitir(e.emirId);
    await eskiYanlis(e.emirId, e.kalemId, 4);
    return e;
  }

  test('eski kayıtlar (4726): bütün adediyle yazılmış erken çıkış listelenir, onaylayınca çıkan adede iner, kalan yeniden sevke çıkar', async () => {
    const e = await yanlisKalem();
    const dogruCikan = await bitenEmir();
    const dogruKalem = await birak(`urun:${String(dogruCikan.emirId)}`, 'firma');
    tamam(await cikis(dogruKalem));
    assert.deepEqual([(await akis(e.siparisId)).sevk, await birakilacak(e.emirId)], [[4, 0], []], 'yanlış kayıt: 2 parça sevke bırakılamıyor');
    const x = await eskisi(e.kalemId);
    assert.deepEqual([x?.simdi, x?.dogru, x?.kalan, x?.birim, x?.faturali, x?.elleNedeni, x?.firma], ['4', '2', '2', 'adet', false, null, 'Deneme Müşteri']);
    assert.equal(await eskisi(dogruKalem), undefined, 'olağan çıkış listede değil');
    const hareketSayisi = async () => (await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi'))!.n;
    const once = await hareketSayisi();

    const bayat = await duzelt({ kimlik: e.kalemId, simdi: '3', dogru: '2' });
    assert.deepEqual([bayat.durum, bayat.govde.ayrinti], [409, { degisen: [{ tur: 'urun', kimlik: e.kalemId, no: x!.no, dogru: '2' }] }]);
    assert.equal((await duzelt({ kimlik: dogruKalem, simdi: '4', dogru: '2' }, { kimlik: e.kalemId, simdi: '4', dogru: '2' })).durum, 409);
    assert.deepEqual(await ozet(e.emirId), [['4', true]], 'biri uyuşmazsa hiçbiri yazılmaz');
    for (const satirlar of [[], [{ kimlik: e.kalemId, simdi: '4', dogru: '2' }, { kimlik: e.kalemId, simdi: '4', dogru: '2' }]]) assert.equal((await duzelt(...satirlar)).durum, 400);

    const yaris = await kilitliyken(e.kalemId, [() => duzelt({ kimlik: e.kalemId, simdi: '4', dogru: '2' }), () => duzelt({ kimlik: e.kalemId, simdi: '4.0', dogru: '2' })]);
    assert.deepEqual(yaris.map((r) => r.durum).sort(), [200, 409], 'aynı anda iki düzeltme: biri yazar');
    assert.deepEqual([await ozet(e.emirId), await hareketSayisi(), await eskisi(e.kalemId)], [[['2', true], ['2', false]], once, undefined]);
    const [anahtar] = await birakilacak(e.emirId);
    tamam(await cikis(await birak(anahtar!, 'firma')));
    assert.deepEqual((await akis(e.siparisId)).sevk, [4, 0]);
    const iz = await o().sahip.sorgu<{ ayrinti: string }>("SELECT d::text AS ayrinti FROM denetim_kaydi d WHERE d::text LIKE '%eskiMiktar%' ORDER BY id DESC LIMIT 1");
    assert.match(iz[0]?.ayrinti ?? '', /eskiMiktar\W+4/);
  });

  test('eski kayıtlar (4726): açık kalemde bekleyen kalan ikinci kez açılmaz; hareketsiz, faturalı ve yeniden açılmış emir elle bakılır', async () => {
    const e = await yanlisKalem();
    await o().sahip.sorgu(`INSERT INTO sevkiyat_bekleyen (kaynak, yon, uretim_emri_id, malzeme_no, adet, ust_bekleyen_id)
      SELECT kaynak, yon, uretim_emri_id, malzeme_no, 2, id FROM sevkiyat_bekleyen WHERE id = $1`, [e.kalemId]);
    assert.equal((await eskisi(e.kalemId))?.kalan, null);
    tamam(await duzelt({ kimlik: e.kalemId, simdi: '4', dogru: '2' }));
    assert.deepEqual(await ozet(e.emirId), [['2', true], ['2', false]]);

    const nedeni = async (kalemId: number) => { const x = await eskisi(kalemId); return x === undefined ? undefined : [x.dogru, x.elleNedeni]; };
    const faturali = await yanlisKalem();
    const f = belgeCevabi.parse(tamam(await faturala(faturali.siparisId, { sevkKalemiId: faturali.kalemId }))).belge;
    assert.deepEqual(await nedeni(faturali.kalemId), ['2', `Sevk faturalanmış (${f.belgeNo!}); önce faturayı iptal edin ya da iade kesin.`]);
    assert.equal((await duzelt({ kimlik: faturali.kalemId, simdi: '4', dogru: '2' })).durum, 409, 'elle satırı seçilse de yazılmaz');
    await faturaIptal(f.id, f.surum);
    assert.deepEqual(await nedeni(faturali.kalemId), ['2', null]);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'basladi', saglam_adet = NULL, bitis = NULL WHERE id = $1", [faturali.emirId]);
    assert.deepEqual(await nedeni(faturali.kalemId), ['2', 'Emir yeniden açılmış; bitince kendiliğinden düzelir.']);

    const hareketsiz = await yanlisKalem();
    await o().sahip.sorgu("UPDATE uretim_emri SET emir_no = emir_no || '-E' WHERE id = $1", [hareketsiz.emirId]);
    assert.deepEqual(await nedeni(hareketsiz.kalemId), [null, 'Çıkışın stok hareketi yok; kaç adet çıktığı bilinmiyor.']);
  });

  test('eski kayıtlar (4726): geri alınmış çıkış doğru adede sayılmaz, red parça sayılır; işiyle faturalanan araçlı sevk elle bakılır', async () => {
    const eskit = async (e: { emirId: number; kalemId: number }) => { await saglamEkle(e.emirId, 2); await bitir(e.emirId); await eskiYanlis(e.emirId, e.kalemId, 4); return eskisi(e.kalemId); };
    const donen = await erkenKalem('firma');
    tamam(await cikis(donen.kalemId));
    tamam(await geriAl(donen.kalemId));
    tamam(await cikis(donen.kalemId));
    assert.deepEqual([(await eskit(donen))?.dogru, (await eskisi(donen.kalemId))?.elleNedeni], ['2', null]);

    const redli = await erkenKalem('firma');
    tamam(await cikis(redli.kalemId));
    await o().sahip.tx(async (db) => {
      await db.sorgu('ALTER TABLE stok_hareketi DISABLE TRIGGER USER');
      await db.sorgu("UPDATE stok_hareketi SET aciklama = aciklama || ' · red parça' WHERE uretim_emri_id = $1 AND cikis_nedeni = 'sevk'", [redli.emirId]);
      await db.sorgu('ALTER TABLE stok_hareketi ENABLE TRIGGER USER');
    });
    assert.deepEqual([(await eskit(redli))?.dogru, (await eskisi(redli.kalemId))?.elleNedeni], ['2', null]);

    const aracli = await erkenKalem('biz');
    const isId = tamam(await iseCevir(aracli.kalemId)).is.id;
    tamam(await istek('POST', `/sevkiyat/isler/${String(isId)}/tetikle`));
    tamam(await cikis(aracli.kalemId));
    tamam(await isDurumu(isId, 'tamamlandi'));
    assert.equal((await eskit(aracli))?.elleNedeni, null);
    const f = belgeCevabi.parse(tamam(await faturala(aracli.siparisId, { sevkiyatIsiId: isId }))).belge;
    const x = await eskisi(aracli.kalemId);
    assert.deepEqual([x?.faturali, x?.elleNedeni], [true, `Sevk faturalanmış (${f.belgeNo!}); önce faturayı iptal edin ya da iade kesin.`]);
    assert.equal((await duzelt({ kimlik: aracli.kalemId, simdi: '4', dogru: '2' })).durum, 409);
  });

  test('eski kayıtlar (4726): siparişsiz emirde yalnız kalem düzelir; çıkışı geri alma ile yarışta kalemler sağlamı aşmaz; liste satır başına sorgu açmaz', async () => {
    const sorgular = async (): Promise<number> => {
      const say = () => istekBoyutlari().filter((b) => b.yontem === 'GET' && b.yol === '/api/stok/eski-kayitlar').reduce((t, b) => t + b.toplamSorgu, 0);
      await oturumlariTazele(o().vt);
      const once = say();
      await eskiListe();
      return say() - once;
    };
    const siparissiz = await yanlisKalem();
    await o().sahip.sorgu('UPDATE uretim_emri SET siparis_satiri_id = NULL WHERE id = $1', [siparissiz.emirId]);
    const x = await eskisi(siparissiz.kalemId);
    assert.deepEqual([x?.simdi, x?.dogru, x?.siparisNo, x?.firma, x?.elleNedeni], ['4', '2', null, null, null]);
    const az = await sorgular();
    const yarislar = [await yanlisKalem(), await yanlisKalem()];
    assert.equal(await sorgular(), az);
    tamam(await duzelt({ kimlik: siparissiz.kalemId, simdi: '4', dogru: '2' }));
    assert.deepEqual(await ozet(siparissiz.emirId), [['2', true], ['2', false]]);

    for (const [i, e] of yarislar.entries()) {
      const isler = [() => duzelt({ kimlik: e.kalemId, simdi: '4', dogru: '2' }), () => geriAl(e.kalemId)];
      const r = await kilitliyken(e.kalemId, i === 0 ? isler : isler.reverse());
      const [duzeltme, geri] = (i === 0 ? r : [...r].reverse()).map((c) => c.durum);
      assert.ok([200, 409].includes(duzeltme!) && [200, 409].includes(geri!) && (duzeltme === 200 || geri === 200), JSON.stringify(r));
      assert.equal(await eskisi(e.kalemId), undefined);
      const kalemler = await ozet(e.emirId);
      assert.equal(kalemler.reduce((t, k) => t + Number(k[0]), 0), 4, JSON.stringify([duzeltme, geri, kalemler]));
    }
  });

  // 4746: biten ürünün bir kısmı çıkar; sipariş ve fatura yalnız çıkan kalemi görür, kalan ayrı kalemde sevke hazır bekler.
  for (const yol of ['firma', 'biz'] as const) {
    test(`4746 Risk K3: 10 adetten 6 çıkar (${yol === 'firma' ? 'firma alır' : 'araçla'}): sevk ve fatura 6, kalan 4 iki listede bırakılmayı bekler; sonra çıkınca toplam 10`, async () => {
      const { siparisId, emirId } = await bitenEmir(10);
      const depoda = async (): Promise<number> => Number((await o().sahip.tek<{ m: string }>(
        'SELECT COALESCE(sum(b.miktar), 0)::text AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE p.uretim_emri_id = $1', [emirId]))!.m);
      const cikar = async (kalemId: number, adet: number): Promise<object> => {
        if (yol === 'firma') { tamam(await cikis(kalemId, adet)); return { sevkKalemiId: kalemId }; }
        const isId = tamam(await iseCevir(kalemId)).is.id;
        tamam(await istek('POST', `/sevkiyat/isler/${String(isId)}/tetikle`));
        tamam(await cikis(kalemId, adet));
        tamam(await isDurumu(isId, 'tamamlandi'));
        return { sevkiyatIsiId: isId };
      };
      const ilk = await birak(`urun:${String(emirId)}`, yol);
      const bag = await cikar(ilk, 6);
      const kalan = (await kalemler(emirId))[1]!;
      assert.deepEqual((await kalemler(emirId)).map((k) => [k.adet, k.cikti, k.serbest]), [['6', true, true], ['4', false, false]]);
      assert.deepEqual([(await akis(siparisId)).sevk, await sevkCikisi(emirId), await depoda()], [[6, 0], 6, 4]);
      assert.deepEqual((await secim(siparisId)).map((x) => x.adet), ['6.0000'], 'kalan faturaya girmez');
      tamam(await faturala(siparisId, bag));
      const depo = tamam(await istek<IslerCevabi>('GET', '/stok/isler')).satirlar.filter((s) => s.emir?.id === emirId);
      const emir = tamam(await istek<UretimEmriIsleriCevabi>('GET', '/stok/uretim-emri-isleri')).satirlar.find((s) => s.emirId === emirId);
      const satir = [[`urun-sevki:${String(kalan.id)}`, '4', ['sevkiyata-birak']]];
      assert.deepEqual([depo, emir!.isler].map((l) => l.map((s) => [s.anahtar, s.miktar, s.eylemler.map((x) => x.anahtar)])), [satir, satir]);

      const ikinci = await cikar(await birak(`kalem:${String(kalan.id)}`, yol), 4);
      assert.deepEqual([(await akis(siparisId)).sevk, await sevkCikisi(emirId), await ozet(emirId), await depoda()], [[10, 0], 10, [['6', true], ['4', true]], 0]);
      tamam(await faturala(siparisId, ikinci));
    });
  }

  test('4935 D7: siparişin ürünü kapıdan parça parça verilir; firma siparişten bulunur, kalan parçanın listesi kendi çıkışında sorulur', async () => {
    const { emirId } = await bitenEmir(10);
    const m = tamam(await istek<{ maddeler: { id: number }[] }>('POST', '/sevkiyat/kontrol-maddeleri', { onceki: [], maddeler: ['ORN madde'] })).maddeler;
    const durumlar = async () => {
      const l = tamam(await istek<{ durumlar: { kalemId: number | null; durum: string; anahtar: string }[] }>('GET', `/sevkiyat/kontrol-listesi?baslangic=${bugun()}&bitis=${bugun()}`)).durumlar;
      const idler = (await kalemler(emirId)).map((k) => k.id);
      return idler.map((id) => { const d = l.find((x) => x.kalemId === id); return d === undefined ? null : [d.durum, d.anahtar]; });
    };
    try {
      const ilk = await birak(`urun:${String(emirId)}`, 'firma');
      tamam(await istek('POST', `/stok/depo-sevk/${String(ilk)}/cikis`, { adet: 6, kontrol: { isaretler: [{ maddeId: m[0]!.id, isaretli: true }], not: null } }));
      const anahtar = `kapi:${await cikisGunu(ilk)}:${String(firmaId)}`;
      assert.deepEqual(await durumlar(), [['tam', anahtar], null]);
      const kalan = await birak(`kalem:${String((await kalemler(emirId))[1]!.id)}`, 'firma');
      assert.equal(tamam(await istek<{ maddeler: unknown[] }>('GET', `/sevkiyat/kontrol-maddeleri?kalemId=${String(kalan)}`)).maddeler.length, 1);
      tamam(await cikis(kalan, 4));
      assert.deepEqual(await durumlar(), [['tam', anahtar], ['listesiz', anahtar]]);
    } finally {
      tamam(await istek('POST', '/sevkiyat/kontrol-maddeleri', { onceki: m.map((x) => x.id), maddeler: [] }));
    }
  });

  test('4746: ürün çıkışında gidecekten fazlası yazılamaz; aynı kaleme eşzamanlı iki çıkışın biri yazılır; geri alınan kısmi çıkışta toplam değişmez', async () => {
    const { siparisId, emirId } = await bitenEmir(5);
    const kalemId = await birak(`urun:${String(emirId)}`, 'firma');
    red(await cikis(kalemId, 6), 409, /ekranda 6, şimdi 5/);
    assert.deepEqual([await ozet(emirId), await sevkCikisi(emirId)], [[['5', false]], 0], 'reddedilen çıkış hiçbir şey yazmaz');
    assert.deepEqual((await Promise.all([cikis(kalemId, 3), cikis(kalemId, 3)])).map((c) => c.durum).sort(), [200, 409]);
    assert.deepEqual([await ozet(emirId), await sevkCikisi(emirId), (await akis(siparisId)).sevk], [[['3', true], ['2', false]], 3, [3, 0]]);
    tamam(await geriAl(kalemId));
    assert.deepEqual([await ozet(emirId), await sevkCikisi(emirId)], [[['3', false], ['2', false]], 0]);
  });

  test('4746: bitmemiş emrin erken çıkışında da adet yazılır; eldekinden fazlası reddedilir, emir bitince kalanın hepsi yeni kalemdedir', async () => {
    const { emirId, kalemId } = await erkenKalem('firma');
    red(await cikis(kalemId, 3), 409, /ekranda 3, şimdi 2/);
    tamam(await cikis(kalemId, 1));
    assert.deepEqual([await ozet(emirId), await sevkCikisi(emirId)], [[['1', true]], 1]);
    await saglamEkle(emirId, 2);
    await bitir(emirId);
    assert.deepEqual(await ozet(emirId), [['1', true], ['3', false]]);
  });

  test('erken çıkış emir sürerken geri alınır: adet yeniden boşalır, emir bitince bütün sağlam tek kalemde bekler', async () => {
    const { siparisId, emirId, kalemId } = await erkenKalem('firma');
    tamam(await cikis(kalemId));
    tamam(await geriAl(kalemId));
    assert.deepEqual([await ozet(emirId), (await akis(siparisId)).sevk, await sevkCikisi(emirId)], [[[null, false]], [0, 0], 0]);
    await saglamEkle(emirId, 2);
    await bitir(emirId);
    assert.deepEqual(await ozet(emirId), [['4', false]]);
    tamam(await cikis(kalemId));
    assert.deepEqual([(await akis(siparisId)).sevk, await sevkCikisi(emirId)], [[4, 0], 4]);
  });

  test('çıkış, bitiş, geri alma ve yeniden çıkıştan sonra toplam sağlam adede eşittir; bitişin ikinci kez işlenmesi kalem eklemez', async () => {
    const { siparisId, emirId, kalemId } = await erkenKalem('firma');
    const yenidenBitti = () => o().vt.tx((db) => emirBittiYansit(db, { uretimEmriId: emirId, saglamAdet: 4, kisiId: yonetici.id }));
    tamam(await cikis(kalemId));
    await saglamEkle(emirId, 2);
    await bitir(emirId);
    await yenidenBitti();
    assert.deepEqual(await ozet(emirId), [['2', true], ['2', false]]);
    tamam(await geriAl(kalemId));
    assert.deepEqual([await ozet(emirId), await sevkCikisi(emirId)], [[['2', false], ['2', false]], 0], 'biten emrin kalemi çıkan adediyle bekler');
    await yenidenBitti();
    assert.deepEqual(await ozet(emirId), [['2', false], ['2', false]]);
    tamam(await cikis(kalemId));
    tamam(await cikis(await birak((await birakilacak(emirId))[0]!, 'firma')));
    await yenidenBitti();
    assert.deepEqual([await ozet(emirId), (await akis(siparisId)).sevk, await sevkCikisi(emirId)], [[['2', true], ['2', true]], [4, 0], 4]);
  });

  test('bütün sağlam erken çıkmışsa emir bitince kalan kalem açılmaz', async () => {
    const s = await siparisAc(urunNo, 4, 'uret');
    const emirId = await emirAc(s.satirId, 4);
    await say(emirId, 4);
    tamam(await cikis(await birak(`urun:${String(emirId)}`, 'firma', ERKEN)));
    await bitir(emirId);
    assert.deepEqual([await ozet(emirId), (await akis(s.id)).sevk, await emirSatiri(emirId)], [[['4', true]], [4, 0], undefined]);
  });

  test('bu kuraldan önce çıkmış, adedi boş kalem: emir bitince çıkan adet yalnız kendi geri alınmamış çıkışından okunur; çıkışı yoksa bütün sağlam onundur', async () => {
    const { emirId, kalemId } = await erkenKalem('firma');
    tamam(await cikis(kalemId));
    tamam(await geriAl(kalemId));
    tamam(await cikis(kalemId));
    await eskiHal(kalemId);
    // Emrin başka çıkışı (sarf) kalemin çıkışına karışmaz.
    await o().sahip.sorgu(
      `WITH h AS (INSERT INTO stok_hareketi (zaman, tur, malzeme_id, parti_id, parti_secimi, kaynak_konum_id, miktar, kisi_id, cikis_nedeni, uretim_emri_id, aciklama)
                  SELECT now(), 'cikis', malzeme_id, parti_id, parti_secimi, kaynak_konum_id, 1, kisi_id, 'uretime_sarf', uretim_emri_id, 'Deneme sarf' FROM stok_hareketi
                   WHERE uretim_emri_id = $1 AND cikis_nedeni = 'sevk' ORDER BY id DESC LIMIT 1 RETURNING id, kisi_id),
            f AS (INSERT INTO stok_hareket_fisi (tur, islem_kimligi, kisi_id) SELECT 'cikis', pg_current_xact_id(), kisi_id FROM h RETURNING id)
       INSERT INTO stok_hareket_fisi_satiri (hareket_id, fis_id) SELECT h.id, f.id FROM h, f`, [emirId]);
    await saglamEkle(emirId, 2);
    await bitir(emirId);
    assert.deepEqual(await ozet(emirId), [['2', true], ['2', false]]);

    const h = await erkenKalem('firma');
    await o().sahip.sorgu('UPDATE sevkiyat_bekleyen SET depo_zamani = now(), depo_kisi_id = $2 WHERE id = $1', [h.kalemId, yonetici.id]);
    await saglamEkle(h.emirId, 2);
    await bitir(h.emirId);
    assert.deepEqual(await ozet(h.emirId), [['4', true]]);
  });

  for (const eski of [false, true]) {
    test(`erken çıkışta giden red parça da gönderilmiş sayılır; emir bitince kalan buna göre azalır${eski ? ' (adedi boş eski kalem)' : ''}`, async () => {
      const { emirId, kalemId } = await erkenKalem('firma');
      await birParcayiAyir(emirId, 'red');
      const c = tamam(await cikis(kalemId)) as { uyarilar?: string[] };
      assert.match(c.uyarilar?.join(' ') ?? '', /1 adet red parça sevk edildi/);
      assert.deepEqual([await ozet(emirId), await sevkCikisi(emirId)], [[['2', true]], 2]);
      if (eski) await eskiHal(kalemId);
      await saglamEkle(emirId, 2);
      await bitir(emirId);
      assert.deepEqual(await ozet(emirId), [['2', true], ['2', false]]);
    });
  }

  test('erken bırakılmış kalem emir bittikten sonra eksik çıkarsa çıkan adet yazılır, eksik kalan yeni kalemde bekler', async () => {
    const { siparisId, emirId, kalemId } = await erkenKalem('firma');
    await saglamEkle(emirId, 2);
    await bitir(emirId);
    await birParcayiAyir(emirId, 'karar_bekliyor'); // erken çıkış eldeki üçü çıkarır
    const c = tamam(await cikis(kalemId)) as { uyarilar?: string[] };
    assert.match(c.uyarilar?.join(' ') ?? '', /eldeki kadarı çıktı/);
    assert.deepEqual([await ozet(emirId), (await akis(siparisId)).sevk, await sevkCikisi(emirId)], [[['3', true], ['1', false]], [3, 0], 3]);
  });

  test('erken bırakılmış kalemin işi iptal edilince emir biterken adet işteki eski kayda değil, bekleyen kayda yazılır', async () => {
    const { emirId, kalemId } = await erkenKalem('biz');
    const isId = tamam(await iseCevir(kalemId)).is.id;
    tamam(await istek('POST', `/sevkiyat/isler/${String(isId)}/iptal-et`));
    await saglamEkle(emirId, 2);
    await bitir(emirId);
    assert.deepEqual(await ozet(emirId), [[null, false], ['4', false]]);
  });

  test('emir biterken aynı anda çıkış: sıra emir, sonra kalem; hangisi önce girerse girsin toplam 4 kalır', async () => {
    const { siparisId, emirId, kalemId } = await erkenKalem('firma');
    await saglamEkle(emirId, 2);
    const bitis = async (): Promise<Cevap> => { await bitir(emirId); return { durum: 200, govde: {} }; };
    assert.deepEqual((await kilitliyken(kalemId, [() => cikis(kalemId), bitis])).map((x) => x.durum), [200, 200]);
    const k = await kalemler(emirId);
    assert.equal(k.reduce((t, x) => t + Number(x.adet), 0), 4);
    assert.equal((await akis(siparisId)).sevk[0], await sevkCikisi(emirId), 'siparişteki sevk depodan çıkanla aynıdır');
  });

  test('çıkış ve geri alma kalemi beklerken emri kilitli tutar (emrin bitişiyle ters sıraya girmez)', async () => {
    const { emirId, kalemId } = await erkenKalem('firma');
    for (const komut of [cikis, geriAl]) {
      let bostaki: number | undefined;
      const [c] = await kilitliyken(kalemId, [() => komut(kalemId)], async () => {
        bostaki = (await o().sahip.sorgu('SELECT id FROM uretim_emri WHERE id = $1 FOR UPDATE SKIP LOCKED', [emirId])).length;
      });
      assert.deepEqual([c!.durum, bostaki], [200, 0]);
    }
  });

  test('ileri iz: firma alınca parti izinde işsiz sevk satırı ve siparişin müşterisi görünür; geri alınınca kalkar', async () => {
    const { emirId } = await bitenEmir();
    const kalemId = await birak(`urun:${String(emirId)}`, 'firma');
    const izle = async () => (await o().vt.tx((db) => emirlerinSevkleri(db, [emirId]))).get(emirId) ?? [];
    assert.deepEqual(await izle(), []);
    tamam(await cikis(kalemId));
    assert.deepEqual((await izle()).map((x) => [x.isId, x.kalemId, x.tarih, x.durum, x.adet, x.firmaId, x.firmaAdi]), [[null, kalemId, await cikisGunu(kalemId), 'tamamlandi', '4.0000', firmaId, 'Deneme Müşteri']]);
    const yer = (await o().vt.tx((db) => emirlerinSevkDurumu(db, [emirId]))).get(emirId);
    assert.deepEqual([yer?.isDurumu, yer?.isDurumZamani !== null], ['tamamlandi', true], 'emir yolculuğunda sevk, depodan çıkışla biter');
    const parti = await tek('SELECT id FROM stok_parti WHERE uretim_emri_id = $1 ORDER BY id LIMIT 1', [emirId]);
    const iz = partiIziCevabi.parse(tamam(await istek('GET', `/stok/partiler/${String(parti)}/iz`)));
    assert.deepEqual(iz.sevkler.map((x) => [x.isId, x.firmaAdi]), [[null, 'Deneme Müşteri']]);
    tamam(await geriAl(kalemId));
    assert.deepEqual(await izle(), []);
  });

  test('kısıt: kaleme bağlı belge siparişsiz ya da işle birlikte yazılamaz', async () => {
    const { siparisId, emirId } = await bitenEmir();
    const kalemId = await birak(`urun:${String(emirId)}`, 'firma');
    const isId = await tek("INSERT INTO sevkiyat_isi (tarih, istenen_tarih, tur, birakis_noktasi_id, agirlik_kilogram, palet_sayisi) VALUES (current_date, current_date, 'teslimat', $1, 10, 1) RETURNING id", [noktaId]);
    const ekle = (siparis: number | null, is: number | null) => o().sahip.sorgu(
      `INSERT INTO finans_belge (yon, tur, kategori, firma_id, belge_tarihi, vade, para_birimi, kur, tutar, kdv_orani, siparis_id, sevkiyat_isi_id, sevk_kalemi_id, olusturan_id)
       VALUES ('gelir', 'fatura', 'urun_satisi', $1, current_date, current_date, 'TRY', 1, 10, 20, $2, $3, $4, $5)`, [firmaId, siparis, is, kalemId, yonetici.id]);
    await assert.rejects(ekle(null, null), /finans_belge_sevk_kalemi_siparisli/);
    await assert.rejects(ekle(siparisId, isId), /finans_belge_sevk_tek_bag/);
    await ekle(siparisId, null);
  });
});
