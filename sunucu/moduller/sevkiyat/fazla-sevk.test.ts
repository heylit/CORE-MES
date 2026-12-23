import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { fazlaSevkAyrintisi } from '#paylasilan/sozlesme/sevkiyat.ts';
import type { FazlaSevkOnayi, FazlaSevkSatiri, TumIsSatiri } from '#paylasilan/sozlesme/sevkiyat.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';

// 4819: satış kalemini ya da teslim satırını aşan sevk yazılmadan önce sorulur; onay görülen fazlaya bağlıdır ve kaydı kalır. Bağlar
// kablolamadadır (uygulamaKur kurar). Veriler uydurmadır (ORN- kodlu).
const PAROLA = 'dogru-parola-1';
interface Cevap { kod?: string; mesaj?: string; ayrinti?: unknown; uyarilar?: string[]; is?: { id: number }; isIdleri?: number[]; kalemIdleri?: number[] }
interface Yanit { durum: number; govde: Cevap }

describe('sevkiyat: siparişten fazla sevkin onayı (4819, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let cerez = '';
  let operatorCerezi = '';
  let yoneticiId = 0;
  let firmaId = 0;
  let noktaId = 0;
  let sayac = 0;
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const tek = async (sql: string, p: unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, p))!.id;
  async function istek<T = Cevap>(yontem: 'GET' | 'POST', yol: string, govde?: unknown, kimlik: string = randomUUID()): Promise<{ durum: number; govde: T }> {
    const c = await app.inject({
      method: yontem, url: `/api${yol}`, headers: { cookie: cerez, [ISTEK_KIMLIGI_BASLIGI]: kimlik }, ...(govde === undefined ? {} : { payload: govde as object }),
    });
    return { durum: c.statusCode, govde: (c.body ? c.json() : {}) as T };
  }
  const gun = (ek: number): string => tesisGunu(Date.now() + ek * 86_400_000); // saat-serbest: geçmiş güne iş açılmaz, sunucu günü kendi saatinden okur; ölçülen değer gün değildir
  const malzeme = async (birim = 'adet'): Promise<number> => {
    sayac += 1;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'ticari_mal', 'ORN-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`ornfs-${sayac}`, sayac, JSON.stringify({ id: `ornfs-${sayac}`, com: { ad: 'Deneme sevk', birim } }), yoneticiId]))!.no;
  };
  interface Siparis { id: number; no: string; satirId: number; takvim: number[] }
  // Onaylı, tek kalemli sipariş; takvim verilirse kalem o teslim satırlarına bölünür.
  const siparis = async (miktar: number, takvim: number[] = [], ek: { birim?: string; karsilama?: string } = {}): Promise<Siparis> => {
    const m = await malzeme(ek.birim);
    const no = `ORN-FS-${String(sayac).padStart(4, '0')}`;
    const id = await tek(
      `INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id)
       VALUES ($1, 'taslak', $2, current_date, current_date + 3, 20, $3) RETURNING id`, [no, firmaId, yoneticiId]);
    const satirId = await tek('INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat, karsilama) VALUES ($1, 1, $2, $3, 5, $4) RETURNING id',
      [id, m, miktar, ek.karsilama ?? 'stok']);
    const idler: number[] = [];
    for (const [i, adet] of takvim.entries()) {
      idler.push(await tek('INSERT INTO siparisler_teslim_takvimi (satir_id, sira, adet, termin) VALUES ($1, $2, $3, $4) RETURNING id', [satirId, i + 1, adet, gun(2 + i)]));
    }
    const surum = await o().sahip.tek<{ surum: number }>('SELECT surum FROM siparisler_siparis WHERE id = $1', [id]);
    const r = await istek('POST', `/siparisler/${id}/onayla`, { surum: surum!.surum });
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    return { id, no, satirId, takvim: idler };
  };
  // Sevke bırakılmış, işe girmemiş kalem. Ekranda kalem adedi kalanla sınırlıdır; fazlayı kuran durumlar (değişen sipariş, el ile girilen adet) doğrudan yazılır.
  const kalem = async (s: Siparis, adet: number, ek: { takvimId?: number; tasima?: 'biz' | 'firma'; serbest?: boolean } = {}): Promise<number> => tek(
    `INSERT INTO sevkiyat_bekleyen (kaynak, yon, firma_id, malzeme_no, adet, satis_siparis_satiri_id, satis_takvim_id, istenen_tarih, serbest_zamani, tasima, son_yazan_kisi_id, son_yazan_yer, son_yazan_zamani)
     SELECT 'siparis', 'gidis', $1, malzeme_no, $2, id, $3, $4, now(), $5, $6, 'tum-isler', now() FROM siparisler_siparis_satiri WHERE id = $7 RETURNING id`,
    [firmaId, adet, ek.takvimId ?? null, gun(1), ek.tasima ?? 'biz', yoneticiId, s.satirId]);
  const isGovdesi = {
    tur: 'teslimat', alisNoktasiId: null, agirlikKilogram: 50, paletSayisi: 1, durakSuresiDakika: null,
    alisEnErken: null, alisEnGec: null, birakisEnErken: null, birakisEnGec: null, belgeNo: null, aciklama: null, sabitAracId: null,
  };
  const iseCevir = (id: number, fazlaOnayi?: FazlaSevkOnayi, kimlik?: string, gunEki = 1): Promise<Yanit> =>
    istek('POST', `/sevkiyat/bekleyenler/${id}/ise-cevir`, { ...isGovdesi, tarih: gun(gunEki), birakisNoktasiId: noktaId, ...(fazlaOnayi ? { fazlaOnayi } : {}) }, kimlik);
  const planaAl = (idler: number[], fazlaOnayi?: FazlaSevkOnayi): Promise<Yanit> =>
    istek('POST', '/sevkiyat/tum-isler/plana-al', { anahtarlar: idler.map((i) => `kalem:${i}`), tarih: gun(1), erkenGerekce: null, ...(fazlaOnayi ? { fazlaOnayi } : {}) });
  const tamam = (r: Yanit): Cevap => { assert.equal(r.durum, 200, JSON.stringify(r.govde)); return r.govde; };
  const sorulan = (r: Yanit): FazlaSevkSatiri[] => {
    assert.deepEqual([r.durum, r.govde.kod], [409, 'ONAY_GEREKLI'], JSON.stringify(r.govde));
    return fazlaSevkAyrintisi.parse(r.govde.ayrinti).fazlaSevk;
  };
  const onay = (l: readonly FazlaSevkSatiri[]): FazlaSevkOnayi => l.map((f) => ({ satirId: f.satirId, takvimId: f.takvimId, fazla: f.fazla }));
  const ozet = (l: readonly FazlaSevkSatiri[]) => l.map((f) => [f.teslimSira, f.siparis, f.onceki, f.simdiki, f.fazla]);
  const isteMi = async (id: number): Promise<boolean> => (await o().sahip.tek<{ v: boolean }>('SELECT is_id IS NOT NULL AS v FROM sevkiyat_bekleyen WHERE id = $1', [id]))!.v;
  const kayitlar = (s: Siparis) => o().sahip.sorgu<{ kalem: number; takvim: number | null; siparis: number; onceki: number; simdiki: number; fazla: number; kisi: number }>(
    `SELECT bekleyen_id AS kalem, satis_takvim_id AS takvim, siparis_adedi::float AS siparis, onceki_adet::float AS onceki, simdiki_adet::float AS simdiki, fazla_adet::float AS fazla, kisi_id AS kisi
       FROM sevkiyat_fazla_onayi WHERE satis_siparis_satiri_id = $1 ORDER BY id`, [s.satirId]);
  // Komutun dokunabileceği her tablo: onaysız istekte biri bile değişmez.
  const sayilar = () => o().sahip.tek<Record<string, number>>(
    `SELECT (SELECT count(*)::int FROM sevkiyat_isi) AS isler, (SELECT count(*)::int FROM sevkiyat_bekleyen) AS kalemler, (SELECT count(*)::int FROM sevkiyat_bekleyen WHERE is_id IS NOT NULL) AS bagli,
       (SELECT count(*)::int FROM sevkiyat_bekleyen WHERE serbest_zamani IS NOT NULL) AS serbest, (SELECT count(*)::int FROM sevkiyat_bekleyen WHERE erken_zamani IS NOT NULL) AS erken,
       (SELECT count(*)::int FROM sevkiyat_fazla_onayi) AS onaylar, (SELECT count(*)::int FROM sevkiyat_plani) AS planlar, (SELECT count(*)::int FROM stok_hareketi) AS hareketler`);

  before(async () => {
    ortam = await testVeritabaniKur('sevkiyat_fazla_sevk');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    const rolId = (kod: string) => tek('SELECT id FROM rol WHERE kod = $1', [kod]);
    const [operatorRolu, yoneticiRolu] = [await rolId('operator'), await rolId('yonetici')];
    await ortam.vt.tx(async (db) => {
      const kisi = await yoneticiOlustur(db, { ad: 'Deneme Operatör', kullaniciAdi: 'operator', parola: PAROLA });
      await rolAta(db, yoneticiId, kisi, operatorRolu);
      await rolAl(db, yoneticiId, kisi, yoneticiRolu);
    });
    const giris = async (kullaniciAdi: string): Promise<string> => {
      const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
      assert.equal(g.statusCode, 200, g.body);
      return String(g.headers['set-cookie']).split(';')[0] ?? '';
    };
    operatorCerezi = await giris('operator');
    cerez = await giris('yonetici');
    firmaId = await tek("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Deneme Müşteri', 'musteri', $1) RETURNING id", [yoneticiId]);
    noktaId = await tek("INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) VALUES ('Deneme Müşteri Noktası', 'musteri', 39.95, 32.75, $1) RETURNING id", [firmaId]);
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-', 0) ON CONFLICT (onek) DO NOTHING");
  });
  after(async () => { await ortam?.kaldir(); });

  test('K1, K2, T1, T2: tam sipariş sormaz; fazlada istek hiçbir şey yazmadan reddedilir, onayla yazılır ve kaydı kalır; sonraki fazla yeniden sorulur', async () => {
    const s = await siparis(10);
    const [a, b, c, d] = [await kalem(s, 6), await kalem(s, 4), await kalem(s, 1), await kalem(s, 1)];
    tamam(await iseCevir(a));
    tamam(await iseCevir(b));
    const once = await sayilar();
    const r = await iseCevir(c);
    assert.deepEqual(sorulan(r), [{
      satirId: s.satirId, takvimId: null, siparisNo: s.no, kalemSira: 1, teslimSira: null, teslimSayisi: 0, birim: 'adet', siparis: 10, onceki: 10, simdiki: 1, satirdaSayilan: 0, fazla: 1,
    }]);
    assert.equal(r.govde.mesaj, `Siparişten fazla sevk onay ister. ${s.no} kalem 1: sipariş 10, fazla 1 adet.`);
    assert.deepEqual(await sayilar(), once, 'onaysız istek hiçbir şey yazmaz');
    const cevap = tamam(await iseCevir(c, onay(sorulan(r))));
    assert.equal(cevap.uyarilar, undefined, 'kayıttan sonra ayrıca uyarı yok');
    assert.deepEqual(await kayitlar(s), [{ kalem: c, takvim: null, siparis: 10, onceki: 10, simdiki: 1, fazla: 1, kisi: yoneticiId }]);
    assert.deepEqual(ozet(sorulan(await iseCevir(d))), [[null, 10, 11, 1, 2]], 'onaylı fazlanın üstüne gelen fazla');
    const tekSefer = await siparis(10);
    assert.deepEqual(ozet(sorulan(await iseCevir(await kalem(tekSefer, 13)))), [[null, 10, 0, 13, 3]]);
  });

  test('K3, T3, K12, T13: teslim satırı kendi adediyle ölçülür, satır fazlası kalemde yeniden sayılmaz; eski fazla başka teslimde sorulmaz', async () => {
    const s = await siparis(9, [4, 5]);
    const [t1, t2] = s.takvim as [number, number];
    const [bir, iki] = [await kalem(s, 6, { takvimId: t1 }), await kalem(s, 5, { takvimId: t2 })];
    const f = sorulan(await planaAl([bir, iki]));
    assert.deepEqual(ozet(f), [[1, 4, 0, 6, 2]]);
    assert.deepEqual([f[0]!.takvimId, f[0]!.teslimSayisi], [t1, 2]);
    tamam(await planaAl([bir], onay(f)));
    tamam(await planaAl([iki]));

    // Göçten önce onaysız yazılmış fazla: ilgisiz teslim satırında sorulmaz.
    const eski = await siparis(9, [4, 5]);
    const e1 = await kalem(eski, 6, { takvimId: eski.takvim[0]! });
    tamam(await iseCevir(e1, onay(sorulan(await iseCevir(e1)))));
    await o().sahip.sorgu('ALTER TABLE sevkiyat_fazla_onayi DISABLE TRIGGER USER');
    await o().sahip.sorgu('DELETE FROM sevkiyat_fazla_onayi WHERE satis_siparis_satiri_id = $1', [eski.satirId]);
    await o().sahip.sorgu('ALTER TABLE sevkiyat_fazla_onayi ENABLE TRIGGER USER');
    tamam(await iseCevir(await kalem(eski, 5, { takvimId: eski.takvim[1]! })));
    assert.deepEqual(await kayitlar(eski), []);

    // Silinmiş teslim satırına bağlı kalem, kalem toplamıyla ölçülür.
    const silinen = await siparis(9, [4, 5]);
    assert.deepEqual(ozet(sorulan(await iseCevir(await kalem(silinen, 10, { takvimId: silinen.takvim[1]! + 1000 })))), [[null, 9, 0, 10, 1]]);
  });

  test('K4, T4, T18: iptal edilen işin yükü yeni kalemdir ve sayılmaz; yeniden işe girince yeniden sorulur, eski onay taşınmaz', async () => {
    const s = await siparis(10);
    const a = await kalem(s, 13);
    const f = sorulan(await iseCevir(a));
    const isId = tamam(await iseCevir(a, onay(f))).is!.id;
    assert.equal((await istek('POST', `/sevkiyat/isler/${isId}/iptal-et`)).durum, 200);
    // İptal edilmiş işte kaldırılmamış eski kalem de sayılmaz; yalnız işin iptali yeter.
    await o().sahip.sorgu('UPDATE sevkiyat_bekleyen SET kaldirildi = NULL, kaldiran_kisi_id = NULL WHERE is_id = $1', [isId]);
    const yeni = await tek('SELECT id FROM sevkiyat_bekleyen WHERE satis_siparis_satiri_id = $1 AND is_id IS NULL AND kaldirildi IS NULL', [s.satirId]);
    assert.deepEqual(ozet(sorulan(await iseCevir(yeni))), [[null, 10, 0, 13, 3]]);
  });

  test('K5, T5: Plana al tek soruda sorar; vazgeçilince fazla olmayan kalemler de, serbest bırakma ve erken izi de yazılmaz', async () => {
    const [a, b, c] = [await siparis(5), await siparis(5), await siparis(5)];
    const [ka, kb] = [await kalem(a, 5), await kalem(b, 7)];
    const kc = await kalem(c, 5);
    await o().sahip.sorgu('UPDATE sevkiyat_bekleyen SET serbest_zamani = NULL, tasima = NULL, son_yazan_yer = NULL, son_yazan_kisi_id = NULL, son_yazan_zamani = NULL WHERE id = $1', [kc]);
    const once = await sayilar();
    const f = sorulan(await planaAl([ka, kb, kc]));
    assert.deepEqual(f.map((x) => [x.siparisNo, x.fazla]), [[b.no, 2]]);
    assert.deepEqual(await sayilar(), once);
    assert.deepEqual(await Promise.all([ka, kb, kc].map(isteMi)), [false, false, false]);
    assert.equal(tamam(await planaAl([ka, kb, kc], onay(f))).isIdleri!.length, 3);
    assert.deepEqual((await kayitlar(b)).map((k) => [k.kalem, k.fazla]), [[kb, 2]]);
  });

  test('T6, T16: aynı satırın iki kalemi birlikte aşarsa tek satırda sorulur ve onay ikisinin de ayrıntısındadır; iki siparişin fazlası iki satırdır', async () => {
    const s = await siparis(10);
    const [a, b] = [await kalem(s, 6), await kalem(s, 7)];
    const f = sorulan(await planaAl([a, b]));
    assert.deepEqual(ozet(f), [[null, 10, 0, 13, 3]]);
    tamam(await planaAl([a, b], onay(f)));
    assert.deepEqual((await kayitlar(s)).map((k) => [k.kalem, k.fazla]), [[a, 3], [b, 3]]);

    const [x, y] = [await siparis(1), await siparis(2)];
    const [kx, ky] = [await kalem(x, 2), await kalem(y, 4)];
    const iki = sorulan(await planaAl([ky, kx]));
    assert.deepEqual(iki.map((g) => [g.siparisNo, g.fazla]), [[x.no, 1], [y.no, 2]]);
    assert.deepEqual(ozet(sorulan(await planaAl([ky, kx], onay(iki.slice(0, 1))))), ozet(iki), 'biri onaysızsa hepsi yeniden görünür');

    // Güne ekle kalemleri tek tek yollar ve penceredeki birikmiş toplamı her istekte taşır: ikinci istek yeniden sormaz.
    const g = await siparis(10);
    const [g1, g2] = [await kalem(g, 11), await kalem(g, 5)];
    const toplam = [{ satirId: g.satirId, takvimId: null, fazla: 6 }];
    tamam(await iseCevir(g1, toplam));
    tamam(await iseCevir(g2, toplam));
    assert.deepEqual((await kayitlar(g)).map((k) => [k.kalem, k.fazla]), [[g1, 1], [g2, 6]], 'kayda görülen değil sunucunun saydığı fazla girer');
  });

  test('K6, T7: aynı anda gelen iki komuttan yalnız biri sorulmadan yazar; ters sıradaki iki Plana al çift iş açmaz', async () => {
    // Ayrı günler: iki iş ortak gün planı kilidinde sıraya girmez, sırayı yalnız satış satırının kilidi kurar.
    for (let tur = 0; tur < 3; tur += 1) {
      const s = await siparis(10);
      const [a, b] = [await kalem(s, 6), await kalem(s, 6)];
      let bekleyen: Promise<Yanit[]> | undefined;
      await o().sahip.tx(async (db) => {
        const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid FROM siparisler_siparis_satiri WHERE id = $1 FOR UPDATE', [s.satirId]))!.pid;
        await db.sorgu('SELECT id FROM sevkiyat_bekleyen WHERE id = ANY($1::int[]) FOR UPDATE', [[a, b]]);
        bekleyen = Promise.all([iseCevir(a, undefined, undefined, 1), iseCevir(b, undefined, undefined, 2)]);
        const n = async () => (await o().sahip.tek<{ n: number }>(
          `WITH RECURSIVE z(pid) AS (SELECT $1::int UNION SELECT a.pid FROM pg_stat_activity a JOIN z ON z.pid = ANY(pg_blocking_pids(a.pid))) SELECT count(*)::int - 1 AS n FROM z`, [pid]))!.n;
        for (let i = 0; i < 400 && await n() < 2; i += 1) await new Promise((r) => { setTimeout(r, 25); });
        assert.equal(await n(), 2, 'iki istek de kilitte beklemeli');
      });
      const iki = await bekleyen!;
      assert.deepEqual(iki.map((r) => r.durum).sort(), [200, 409], JSON.stringify(iki.map((r) => r.govde)));
      assert.deepEqual(ozet(sorulan(iki.find((r) => r.durum === 409)!)), [[null, 10, 6, 6, 2]]);
    }

    const [x, y] = [await siparis(3), await siparis(3)];
    const [x1, x2, y1, y2] = [await kalem(x, 2), await kalem(x, 2), await kalem(y, 2), await kalem(y, 2)];
    const ters = await Promise.all([planaAl([x1, y1]), planaAl([y2, x2])]);
    assert.deepEqual(ters.map((r) => r.durum).sort(), [200, 409], JSON.stringify(ters.map((r) => r.govde)));
    assert.equal(sorulan(ters.find((r) => r.durum === 409)!).length, 2);
    assert.deepEqual((await Promise.all([x1, x2, y1, y2].map(isteMi))).filter(Boolean).length, 2);
  });

  // Satış satırının kilidini tutar, istekleri sırayla kuyruğa sokar, sonra bırakır: önce giren istek ötekinin elindeki kilidi isterken
  // öteki de onunkini bekler, PostgreSQL birini keser. Kesilen komut yinelenmezse 503 döner.
  const kilitlenmeKur = async (satirId: number, istekler: readonly (() => Promise<Yanit>)[]): Promise<Yanit[]> => {
    const giden: Promise<Yanit>[] = [];
    await o().sahip.tx(async (db) => {
      await islemKilidiAl(db, 'sevkiyat-siparis-kalemi', satirId);
      const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
      const n = async () => (await o().sahip.tek<{ n: number }>(
        `WITH RECURSIVE z(pid) AS (SELECT $1::int UNION SELECT a.pid FROM pg_stat_activity a JOIN z ON z.pid = ANY(pg_blocking_pids(a.pid))) SELECT count(*)::int - 1 AS n FROM z`, [pid]))!.n;
      for (const g of istekler) {
        giden.push(g());
        for (let i = 0; i < 400 && await n() < giden.length; i += 1) await new Promise((r) => { setTimeout(r, 25); });
        assert.equal(await n(), giden.length, 'istek kilitte beklemeli');
      }
    });
    return Promise.all(giden);
  };

  test('Risk K2: kalemi satış satırından önce kilitleyen serbest bırakma ve iş iptali, fazla sevk denetimiyle kilitlenince yinelenir', async () => {
    const [s, ikinci] = [await siparis(10), await siparis(10)];
    const a = await kalem(s, 4);
    await o().sahip.sorgu('UPDATE sevkiyat_bekleyen SET serbest_zamani = NULL, tasima = NULL WHERE id = $1', [a]);
    const anahtarlar = [`kalem:${a}`, `siparis:${ikinci.satirId}`];
    const [plan, birak] = await kilitlenmeKur(ikinci.satirId, [
      () => istek('POST', '/sevkiyat/tum-isler/plana-al', { anahtarlar, tarih: gun(1), erkenGerekce: null }),
      () => istek('POST', '/sevkiyat/tum-isler/serbest-birak', { anahtarlar, tasima: 'biz', erkenGerekce: null }),
    ]);
    assert.equal(tamam(plan!).isIdleri?.length, 2);
    assert.equal(birak!.durum, 409, JSON.stringify(birak!.govde));

    const t = await siparis(10);
    const k = await kalem(t, 4);
    const isId = tamam(await iseCevir(k)).is!.id;
    const [cevir, iptal] = await kilitlenmeKur(t.satirId, [() => iseCevir(k), () => istek('POST', `/sevkiyat/isler/${isId}/iptal-et`)]);
    tamam(iptal!);
    assert.equal(cevir!.durum, 409, JSON.stringify(cevir!.govde));
    // İptal edilen işin yükü tek yeni açık kalemdir.
    const acik = await o().sahip.sorgu('SELECT id FROM sevkiyat_bekleyen WHERE satis_siparis_satiri_id = $1 AND is_id IS NULL AND kaldirildi IS NULL', [t.satirId]);
    assert.equal(acik.length, 1);
  });

  test('K10, T11: firmanın aldığı ve firmaya bırakılmış kalem araç yolunda sayılır; bırakılmamış ya da kaldırılmış kalem sayılmaz', async () => {
    const s = await siparis(10);
    const firma = await kalem(s, 8, { tasima: 'firma' });
    assert.deepEqual(ozet(sorulan(await iseCevir(await kalem(s, 5)))), [[null, 10, 8, 5, 3]], 'firmaya bırakılmış');
    await o().sahip.sorgu('UPDATE sevkiyat_bekleyen SET depo_zamani = now(), depo_kisi_id = $2 WHERE id = $1', [firma, yoneticiId]);
    const arac = await kalem(s, 5);
    assert.deepEqual(ozet(sorulan(await iseCevir(arac))), [[null, 10, 8, 5, 3]], 'firma almış');

    const t = await siparis(10);
    const kaldirilan = await kalem(t, 8, { tasima: 'firma' });
    await o().sahip.sorgu('UPDATE sevkiyat_bekleyen SET kaldirildi = now(), kaldiran_kisi_id = $2 WHERE id = $1', [kaldirilan, yoneticiId]);
    await kalem(t, 8);
    tamam(await iseCevir(await kalem(t, 10)));
  });

  test('K13, T14: pencere açıkken büyüyen fazla yeniden sorulur, küçülen yazılır ve kayda yazma anındaki sayı girer', async () => {
    const s = await siparis(10);
    const a = await kalem(s, 13);
    const gorulen = onay(sorulan(await iseCevir(a)));
    tamam(await iseCevir(await kalem(s, 2)));
    assert.deepEqual(ozet(sorulan(await iseCevir(a, gorulen))), [[null, 10, 2, 13, 5]]);
    assert.equal(await isteMi(a), false);

    const k = await siparis(10);
    const b = await kalem(k, 13);
    const eski = onay(sorulan(await iseCevir(b)));
    await o().sahip.sorgu('UPDATE sevkiyat_bekleyen SET adet = 11 WHERE id = $1', [b]);
    tamam(await iseCevir(b, eski));
    assert.deepEqual((await kayitlar(k)).map((x) => [x.simdiki, x.fazla]), [[11, 1]]);
  });

  test('K18, T20: sipariş adedi azalınca var olan sevk sorulmaz; aynı satırdan yeni kalem bütün fazlayı gösterir', async () => {
    const s = await siparis(10);
    tamam(await iseCevir(await kalem(s, 10)));
    await o().sahip.sorgu('ALTER TABLE siparisler_siparis_satiri DISABLE TRIGGER USER');
    await o().sahip.sorgu('UPDATE siparisler_siparis_satiri SET miktar = 8 WHERE id = $1', [s.satirId]);
    await o().sahip.sorgu('ALTER TABLE siparisler_siparis_satiri ENABLE TRIGGER USER');
    const baska = await siparis(4);
    tamam(await iseCevir(await kalem(baska, 4)));
    assert.deepEqual(ozet(sorulan(await iseCevir(await kalem(s, 1)))), [[null, 8, 10, 1, 3]]);
  });

  test('K19, T21: aynı istek kimliği: onaylı istek yinelenince tek iş ve tek onay kaydı; onay yeni kimlikle gider', async () => {
    const s = await siparis(10);
    const a = await kalem(s, 13);
    const f = onay(sorulan(await iseCevir(a, undefined, randomUUID())));
    const kimlik = randomUUID();
    const [ilk, ikinci] = [tamam(await iseCevir(a, f, kimlik)), tamam(await iseCevir(a, f, kimlik))];
    assert.equal(ilk.is!.id, ikinci.is!.id);
    assert.equal((await kayitlar(s)).length, 1);
  });

  test('K20, T22: onay başka satırı, eksi ya da sıfır fazlayı kapsamaz; istemcinin büyük sayısı kayda girmez', async () => {
    const [s, baska] = [await siparis(10), await siparis(10)];
    const a = await kalem(s, 13);
    assert.equal(sorulan(await iseCevir(a, [{ satirId: baska.satirId, takvimId: null, fazla: 99 }])).length, 1);
    assert.equal(sorulan(await iseCevir(a, [{ satirId: s.satirId, takvimId: 7, fazla: 99 }])).length, 1, 'başka teslim satırı');
    for (const fazla of [0, -3]) assert.equal((await iseCevir(a, [{ satirId: s.satirId, takvimId: null, fazla }])).durum, 400);
    assert.equal((await iseCevir(a, Array.from({ length: 5000 }, () => ({ satirId: s.satirId, takvimId: null, fazla: 3 })))).durum, 400, 'sınırsız dizi yok');
    tamam(await iseCevir(a, [{ satirId: s.satirId, takvimId: null, fazla: 99 }, { satirId: s.satirId, takvimId: null, fazla: 3 }]));
    assert.deepEqual((await kayitlar(s)).map((x) => x.fazla), [3]);
  });

  test('K21, T23: yetkisiz kişi fazlayı onaylayamaz ve ayrıntıyı görmez', async () => {
    const s = await siparis(10);
    const a = await kalem(s, 13);
    const eskiCerez = cerez;
    cerez = operatorCerezi;
    const r = await iseCevir(a, [{ satirId: s.satirId, takvimId: null, fazla: 3 }]);
    cerez = eskiCerez;
    assert.deepEqual([r.durum, r.govde.ayrinti], [403, undefined]);
    assert.equal(await isteMi(a), false);
  });

  test('K22, T24: ondalıklı miktar dört hanede ölçülür, soru malzemenin birimiyle yazılır', async () => {
    const s = await siparis(10.5, [], { birim: 'kg' });
    tamam(await iseCevir(await kalem(s, 10.5)));
    const f = sorulan(await iseCevir(await kalem(s, 0.0001)));
    assert.deepEqual([ozet(f), f[0]!.birim], [[[null, 10.5, 10.5, 0.0001, 0.0001]], 'kg']);
  });

  test('K1, T27: emirli ürün kalemi emrinin satırıyla ölçülür; siparişsiz emir ve elle iş sorulmaz', async () => {
    const s = await siparis(5, [], { karsilama: 'uret' });
    const m = await malzeme();
    const emir = (satirId: number | null) => tek(
      "INSERT INTO uretim_emri (parca_no, parca_ad, adet, acan_id, durum, malzeme_no, siparis_satiri_id) VALUES ('ORN-P', 'Deneme', 7, $1, 'planli', $2, $3) RETURNING id", [yoneticiId, m, satirId]);
    const urun = async (emirId: number) => tek(
      `INSERT INTO sevkiyat_bekleyen (kaynak, yon, uretim_emri_id, firma_id, malzeme_no, adet, serbest_zamani, tasima, son_yazan_kisi_id, son_yazan_yer, son_yazan_zamani)
       VALUES ('urun', 'gidis', $1, $2, $3, 7, now(), 'biz', $4, 'tum-isler', now()) RETURNING id`, [emirId, firmaId, m, yoneticiId]);
    const f = sorulan(await iseCevir(await urun(await emir(s.satirId))));
    assert.deepEqual([f[0]!.siparisNo, ozet(f)], [s.no, [[null, 5, 0, 7, 2]]]);
    tamam(await iseCevir(await urun(await emir(null))));
    const elle = await tek(
      `INSERT INTO sevkiyat_bekleyen (kaynak, yon, firma_id, malzeme_no, adet, aciklama, elle_turu, serbest_zamani, tasima, son_yazan_kisi_id, son_yazan_yer, son_yazan_zamani)
       VALUES ('elle', 'gidis', $1, $2, 999, 'Deneme', 'diger', now(), 'biz', $3, 'tum-isler', now()) RETURNING id`, [firmaId, m, yoneticiId]);
    tamam(await iseCevir(elle));
  });

  test('K8, T17: onaylanan fazla iş ayrıntısında adet, sipariş, onaylayan ve zamanla görünür; onaysız kalemde alan yok', async () => {
    const s = await siparis(10);
    const [a, b] = [await kalem(s, 10), await kalem(s, 3)];
    tamam(await iseCevir(a));
    tamam(await iseCevir(b, onay(sorulan(await iseCevir(b)))));
    const r = await istek<{ satirlar: TumIsSatiri[] }>('GET', `/sevkiyat/tum-isler?baslangic=${gun(-1)}&bitis=${gun(10)}`);
    const satir = (id: number) => r.govde.satirlar.find((x) => x.anahtar === `kalem:${id}`);
    const l = satir(b)?.fazlaOnaylari ?? [];
    assert.deepEqual(l.map((x) => [Number(x.fazla), Number(x.siparisAdedi), x.kisiAd]), [[3, 10, 'Deneme Yönetici']]);
    assert.ok(Math.abs(Date.parse(l[0]!.zaman) - Date.now()) < 60_000, l[0]!.zaman);
    assert.equal(satir(a)?.fazlaOnaylari, undefined);
  });

  test('göç: onay kaydı değiştirilemez, silinemez; fazlasız ya da kendi kalemini saymayan kayıt yazılamaz', async () => {
    const s = await siparis(10);
    const a = await kalem(s, 13);
    tamam(await iseCevir(a, onay(sorulan(await iseCevir(a)))));
    await assert.rejects(o().sahip.sorgu('UPDATE sevkiyat_fazla_onayi SET fazla_adet = 1 WHERE bekleyen_id = $1', [a]));
    await assert.rejects(o().sahip.sorgu('DELETE FROM sevkiyat_fazla_onayi WHERE bekleyen_id = $1', [a]));
    await assert.rejects(o().sahip.sorgu('TRUNCATE sevkiyat_fazla_onayi'));
    const ekle = (fazla: number, kapsanan: number[]) => o().sahip.sorgu(
      `INSERT INTO sevkiyat_fazla_onayi (bekleyen_id, satis_siparis_satiri_id, siparis_adedi, onceki_adet, simdiki_adet, fazla_adet, kapsanan_kalemler, kisi_id) VALUES ($1, $2, 10, 0, 13, $3, $4, $5)`,
      [a, s.satirId, fazla, kapsanan, yoneticiId]);
    await assert.rejects(ekle(0, [a]), /sevkiyat_fazla_onayi_fazla/);
    await assert.rejects(ekle(3, [a + 1000]), /sevkiyat_fazla_onayi_kapsam/);
  });
});
