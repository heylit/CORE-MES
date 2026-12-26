import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { belgeCevabi } from '#paylasilan/sozlesme/finans.ts';
import { adetEtkisiSemasi, type SiparisAyrintisi } from '#paylasilan/sozlesme/siparisler.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { emirBaslat, emirBitir, emirSayim, kararliSayimiSonuclandir, uretimEmriAc } from '../uretim-emirleri/disari.ts';

const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T & { mesaj?: string; alan?: string; kod?: string; ayrinti?: { adetEtkisi?: unknown } } }

// 4895: sipariş adedi azalırken gerçek depo çıkışı, bırakma, işe başlama ve fatura. Çıkmış ya da faturalanmış adedin altına inilmez. Veriler uydurmadır (ORN-).
describe('sipariş adedi ile sevk, üretim ve faturanın yarışı (4895, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let cerez = '';
  let yonetici: Kullanici;
  let projeId = 0;
  let tipId = 0;
  let urunNo = 0;
  let revizyonId = 0;
  let firmaId = 0;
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
    return { durum: c.statusCode, govde: (c.body ? c.json() : {}) as Cevap<T>['govde'] };
  }
  const tamam = <T>(c: Cevap<T>): T => { assert.equal(c.durum, 200, JSON.stringify(c.govde)); return c.govde; };

  interface Kalem { satirId: number; emirId: number }
  async function siparisAc(adetler: readonly number[], kdvOrani = 20): Promise<{ id: number; kalemler: Kalem[] }> {
    sayac += 1;
    const id = await tek(
      `INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id, onaylayan_id, onay_zamani)
       VALUES ($1, 'onayli', $2, current_date, current_date + 3, $4, $3, $3, now()) RETURNING id`, [`ORN-YR-${String(sayac)}`, firmaId, yonetici.id, kdvOrani]);
    const kalemler: Kalem[] = [];
    for (const [i, adet] of adetler.entries()) {
      const satirId = await tek("INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat, karsilama) VALUES ($1, $2, $3, $4, 100, 'uret') RETURNING id", [id, i + 1, urunNo, adet]);
      kalemler.push({ satirId, emirId: await emirAc(satirId, adet) });
    }
    return { id, kalemler };
  }
  async function emirAc(satirId: number, adet: number): Promise<number> {
    sayac += 1;
    const im = await tek('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`YRM${String(sayac)}`, 'Deneme Merkezi']);
    const ist = await tek('INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ($1, $2, $3) RETURNING id', [`YRI${String(sayac)}`, `Deneme İstasyonu ${String(sayac)}`, im]);
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi', [ist]);
    const makine = await tek('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`YRK${String(sayac)}`, 'Tezgah', ist]);
    const { uretimEmriId } = await o().vt.tx((db) => uretimEmriAc(db, yonetici, {
      projeId, malzemeNo: urunNo, adet, teslim: null, kaynakRotaRevizyonId: revizyonId, isEmirleri: [{
        bilesenler: [], sira: 1, opNo: 10, ad: 'Adım 1', operasyonTipiId: tipId, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: '10', birimSureDk: '1',
        terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
      }],
    }));
    await o().sahip.sorgu('UPDATE uretim_emri SET siparis_satiri_id = $2 WHERE id = $1', [uretimEmriId, satirId]);
    return uretimEmriId;
  }
  const uret = async (emirId: number, adet: number): Promise<void> => {
    await o().vt.tx((db) => emirBaslat(db, yonetici, emirId));
    await o().vt.tx((db) => emirSayim(db, yonetici, emirId, sayimGovdesi.parse({ tur: 'saglam', adet })));
    await o().vt.tx((db) => kararliSayimiSonuclandir(db, yonetici.id, emirId, 'onay'));
    await o().vt.tx((db) => emirBitir(db, yonetici, emirId));
  };
  const birak = (emirId: number) => istek<{ kalemIdleri: number[] }>('POST', '/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [`urun:${String(emirId)}`], tasima: 'firma' });
  const cikis = (kalemId: number) => istek('POST', `/stok/depo-sevk/${String(kalemId)}/cikis`);
  // Etkiyi okur, onaylı gövdeyi hazırlar; dönen işlev isteği gönderir.
  async function azalt(siparisId: number, adetler: readonly number[]): Promise<() => Promise<Cevap>> {
    const s = tamam(await istek<SiparisAyrintisi>('GET', `/siparisler/${String(siparisId)}`));
    const govde = {
      firmaId: s.firmaId, musteriSiparisNo: s.musteriSiparisNo, siparisTarihi: s.siparisTarihi, termin: s.termin, paraBirimi: s.paraBirimi, kdvOrani: s.kdvOrani,
      odemeKosulu: s.odemeKosulu, aciklama: s.aciklama, cezaOraniGun: s.cezaOraniGun, cezaTavaniOrani: s.cezaTavaniOrani, odemeVadesiGun: s.odemeVadesiGun,
      satirlar: s.satirlar.map((k, i) => ({
        id: k.id, malzemeNo: k.malzemeNo, miktar: String(adetler[i]), birimFiyat: k.birimFiyat, termin: null, aciklama: k.aciklama, karsilama: k.karsilama, siparisBirimiId: null, partiler: [],
      })),
      surum: s.surum, gerekce: 'Müşteri azalttı',
    };
    const soru = await istek('POST', `/siparisler/${String(siparisId)}/yeni-surum`, govde);
    if (soru.govde.kod !== 'ONAY_GEREKLI') return () => Promise.resolve(soru);
    const { ozet } = adetEtkisiSemasi.parse(soru.govde.ayrinti?.adetEtkisi);
    return () => istek('POST', `/siparisler/${String(siparisId)}/yeni-surum`, { ...govde, adetOnayi: ozet });
  }
  const hal = async (k: Kalem) => (await o().sahip.tek<{ siparis: number; emir: number; durum: string; cikan: number }>(
    `SELECT s.miktar::float8 AS siparis, e.adet AS emir, e.durum,
            COALESCE((SELECT sum(b.adet) FROM sevkiyat_bekleyen b WHERE b.uretim_emri_id = e.id AND b.depo_zamani IS NOT NULL), 0)::float8 AS cikan
       FROM siparisler_siparis_satiri s, uretim_emri e WHERE s.id = $1 AND e.id = $2`, [k.satirId, k.emirId]))!;
  // Depo çıkışı ve azaltma satış satırının işlem kilidinde, işe başlama ve azaltma emrin satırında sıraya girer. Kilit dışarıdan alınır; istekler verilen sırayla o kilide dizilir, sonra kilit bırakılır.
  async function sirayla(kilit: 'satis-satiri' | 'emir', id: number, istekler: readonly (() => Promise<unknown>)[]): Promise<unknown[]> {
    const bekleyen: Promise<unknown>[] = [];
    await o().sahip.tx(async (db) => {
      if (kilit === 'satis-satiri') await islemKilidiAl(db, 'sevkiyat-siparis-kalemi', id);
      else await db.sorgu('SELECT id FROM uretim_emri WHERE id = $1 FOR UPDATE', [id]);
      const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
      const kac = async () => (await o().sahip.tek<{ n: number }>(
        `WITH RECURSIVE z(pid) AS (SELECT $1::int UNION SELECT a.pid FROM pg_stat_activity a JOIN z ON z.pid = ANY(pg_blocking_pids(a.pid)))
         SELECT count(*)::int - 1 AS n FROM z`, [pid]))!.n;
      for (const [i, g] of istekler.entries()) {
        bekleyen.push(g());
        for (let t = 0; t < 400 && await kac() < i + 1; t += 1) await new Promise((r) => { setTimeout(r, 25); });
        assert.equal(await kac(), i + 1, `${String(i + 1)}. istek kilitte beklemeli`);
      }
    });
    return Promise.all(bekleyen);
  }

  before(async () => {
    ortam = await testVeritabaniKur('akis_siparis_adedi_yarisi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    yonetici = (await ortam.vt.tx((db) => kullaniciYukle(db, yoneticiId)))!;
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: PAROLA } });
    assert.equal(g.statusCode, 200, g.body);
    cerez = String(g.headers['set-cookie']).split(';')[0] ?? '';
    projeId = await tek("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORN.YR', 'Deneme proje', $1) RETURNING id", [yoneticiId]);
    tipId = await tek("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('YR-T', 'Deneme tipi', 'TAL') RETURNING id");
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-', 0) ON CONFLICT (onek) DO NOTHING");
    urunNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('ornyr-1', 'mamul', 'ORN-', 1, 'aktif', $1, $2, $2) RETURNING no`, [JSON.stringify({ id: 'ornyr-1', com: { ad: 'Deneme ürün', birim: 'adet' } }), yoneticiId]))!.no;
    revizyonId = await tek(
      `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme)
       VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id`, [urunNo, yoneticiId]);
    firmaId = await tek("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Deneme Müşteri', 'musteri', $1) RETURNING id", [yoneticiId]);
  });
  after(async () => { await ortam?.kaldir(); });

  for (const once of ['çıkış', 'azaltma'] as const) {
    test(`A20: depo çıkışı ile azaltma yarışır, önce ${once}: sipariş çıkmış adedin altında kalmaz`, async () => {
      const s = await siparisAc([20, 5]);
      const kalem = s.kalemler[0]!;
      await uret(kalem.emirId, 20);
      const kalemId = tamam(await birak(kalem.emirId)).kalemIdleri[0]!;
      const azaltma = await azalt(s.id, [12, 5]);
      const istekler = [() => cikis(kalemId), azaltma];
      const cevaplar = await sirayla('satis-satiri', kalem.satirId, once === 'çıkış' ? istekler : istekler.reverse()) as Cevap[];
      const [c, a] = once === 'çıkış' ? [cevaplar[0]!, cevaplar[1]!] : [cevaplar[1]!, cevaplar[0]!];
      const h = await hal(kalem);
      assert.ok(h.cikan <= h.siparis, JSON.stringify(h));
      if (once === 'çıkış') {
        assert.deepEqual([c.durum, a.durum, h.siparis, h.cikan], [200, 409, 20, 20], JSON.stringify([c.govde, a.govde]));
        assert.match(a.govde.mesaj ?? '', /En az 20 olabilir/);
      } else {
        assert.deepEqual([a.durum, h.siparis], [200, 12], JSON.stringify(a.govde));
        assert.equal(c.govde.kod, 'ONAY_GEREKLI', 'çıkış artık siparişi aşar: fazla sevk onayı istenir');
        assert.equal(h.cikan, 0);
      }
    });
  }

  test('A20b: iki kalemli siparişte azaltma ile depo çıkışı ve serbest bırakma aynı anda; hepsi biter, kilitlenme hatası dönmez', async () => {
    for (let tur = 0; tur < 6; tur += 1) {
      const s = await siparisAc([20, 20]);
      const [a, b] = s.kalemler as [Kalem, Kalem];
      await uret(a.emirId, 20);
      await uret(b.emirId, 10);
      const kalemId = tamam(await birak(a.emirId)).kalemIdleri[0]!;
      const azaltma = await azalt(s.id, [20, 15]);
      const isler = [azaltma, () => cikis(kalemId), () => birak(b.emirId)];
      const cevaplar = await Promise.all([...isler.slice(tur % 3), ...isler.slice(0, tur % 3)].map((i) => i()));
      for (const c of cevaplar) assert.ok(c.durum === 200 || (c.durum === 409 && c.govde.kod === 'ONAY_GEREKLI'), JSON.stringify(c));
      const [ha, hb] = [await hal(a), await hal(b)];
      assert.ok(ha.cikan <= ha.siparis && hb.cikan <= hb.siparis, JSON.stringify([ha, hb]));
    }
  });

  for (const once of ['işe başlama', 'azaltma'] as const) {
    test(`A21: işe başlama ile azaltma yarışır, önce ${once}: başlamış emrin adedi değişmez`, async () => {
      const s = await siparisAc([20]);
      const kalem = s.kalemler[0]!;
      const azaltma = await azalt(s.id, [12]);
      const baslat = () => o().vt.tx((db) => emirBaslat(db, yonetici, kalem.emirId));
      const cevaplar = await sirayla('emir', kalem.emirId, once === 'azaltma' ? [azaltma, baslat] : [baslat, azaltma]);
      const h = await hal(kalem);
      if (once === 'azaltma') {
        assert.deepEqual([(cevaplar[0] as Cevap).durum, h.siparis, h.emir, h.durum], [200, 12, 12, 'basladi'], JSON.stringify(cevaplar[0]));
      } else {
        // Karar değişti: kişi yeni etkiyi görmeden yazılmaz.
        assert.deepEqual([(cevaplar[1] as Cevap).govde.kod, h.siparis, h.emir, h.durum], ['ONAY_GEREKLI', 20, 20, 'basladi']);
        tamam(await (await azalt(s.id, [12]))());
        assert.deepEqual(await hal(kalem), { siparis: 12, emir: 20, durum: 'basladi', cikan: 0 });
      }
    });
  }

  test('A20 emirsiz kalem: alt sınır satış satırının kilidinden sonra okunur; kilidi tutan çıkış yazınca azaltma reddedilir', async () => {
    const s = await siparisAc([20]);
    const { satirId, emirId } = s.kalemler[0]!;
    await o().sahip.sorgu('UPDATE uretim_emri SET siparis_satiri_id = NULL WHERE id = $1', [emirId]);
    await o().sahip.sorgu("UPDATE siparisler_siparis_satiri SET karsilama = 'stok' WHERE id = $1", [satirId]);
    const azaltma = await azalt(s.id, [12]);
    let cevap: Promise<Cevap> | undefined;
    await o().sahip.tx(async (db) => {
      await islemKilidiAl(db, 'sevkiyat-siparis-kalemi', satirId);
      const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
      cevap = azaltma();
      const bekliyor = async () => (await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM pg_stat_activity WHERE $1::int = ANY(pg_blocking_pids(pid))', [pid]))!.n;
      for (let t = 0; t < 400 && await bekliyor() === 0; t += 1) await new Promise((r) => { setTimeout(r, 25); });
      assert.equal(await bekliyor(), 1, 'azaltma satış satırının kilidinde beklemeli');
      await db.sorgu(
        `INSERT INTO sevkiyat_bekleyen (kaynak, yon, satis_siparis_satiri_id, firma_id, malzeme_no, adet, serbest_zamani, tasima, depo_zamani, depo_kisi_id, son_yazan_kisi_id, son_yazan_yer, son_yazan_zamani)
         VALUES ('siparis', 'gidis', $1, $2, $3, 15, now(), 'firma', now(), $4, $4, 'tum-isler', now())`, [satirId, firmaId, urunNo, yonetici.id]);
    });
    const c = await cevap!;
    assert.deepEqual([c.durum, (await hal({ satirId, emirId })).siparis], [409, 20], JSON.stringify(c.govde));
    assert.match(c.govde.mesaj ?? '', /En az 15 olabilir/);
  });

  test('A22: gerçek fatura ve iade: net faturalanan 15 adetten 12ye inilmez, iadeden sonra ve fatura iptal edilince inilir; KDV oranı sınırı değiştirmez', async () => {
    const bugun = tesisGunu(Date.now()); // saat-serbest: belge tarihi sunucunun gerçek gününe göre denetlenir
    const belge = async (siparisId: number | null, kdvOrani: number, tutar: number, ek: object) => {
      sayac += 1;
      return belgeCevabi.parse(tamam(await istek('POST', '/finans/belgeler/ekle', {
        yon: 'gelir', tur: 'fatura', kategori: 'urun_satisi', firmaId, belgeNo: `ORN-YF-${String(sayac)}`, aciklama: null, belgeTarihi: bugun, vade: bugun,
        paraBirimi: 'TRY', kur: 1, tutar, kdvOrani, ...(siparisId === null ? {} : { siparisId }), ...ek,
      }))).belge;
    };
    // Aynı firmaya aynı gün aynı tutarda ikinci fatura uyarı verir; kullanıcı gibi onaylanır.
    let onaylananUyarilar: string[] = [];
    for (const [kdv, yol] of [[20, 'iade'], [0, 'iptal']] as const) {
      const s = await siparisAc([20], kdv);
      const f = await belge(s.id, kdv, 1500, { onaylananUyarilar });
      onaylananUyarilar = [`ayni-fatura:${String(f.id)}`];
      const ret = await (await azalt(s.id, [12]))();
      assert.deepEqual([ret.durum, ret.govde.alan], [409, 'satirlar.0.miktar'], JSON.stringify(ret.govde));
      assert.match(ret.govde.mesaj ?? '', /iade faturası kesin ya da faturayı iptal edin/);
      if (yol === 'iade') await belge(null, kdv, 300, { yon: 'gider', tur: 'iade', iadeBelgeId: f.id, kategori: 'satis_iadesi' });
      else tamam(await istek('POST', `/finans/belgeler/${String(f.id)}/iptal`, { surum: f.surum, neden: 'Deneme' }));
      tamam(await (await azalt(s.id, [12]))());
      assert.equal((await hal(s.kalemler[0]!)).siparis, 12);
    }
  });
});
