import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import { gocleriUygula } from '#cekirdek/goc.ts';
import { testSemasiAc, testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { SiparisAkisiCevabi, SiparisAsamalariCevabi } from '#paylasilan/sozlesme/akis.ts';
import { fazlaAyrintisiCevabi, type FazlaAyrintisiCevabi } from '#paylasilan/sozlesme/fazla.ts';
import { fazlaSevkAyrintisi } from '#paylasilan/sozlesme/sevkiyat.ts';
import type { FazlaSevkSatiri, TumIsSatiri } from '#paylasilan/sozlesme/sevkiyat.ts';
import type { BirlesikSiparisCevabi } from '#paylasilan/sozlesme/siparisler-birlesik.ts';
import type { SiparisListesiCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { DUZENLENEMEZ_IS, sevkDuzeltmeEngeli } from './kurallar.ts';
import { siparisKalemiKilidi } from './sorgular.ts';

// 4827: siparişten fazla sevke alınan satış kaleminde, siparişte, süzgeçte ve sevk işinde aynı sayıyla görünür; "Fazla doğru" kapatır.
// Fazlayı kuran sevkler gerçek uçla, sorulan soru onaylanarak ya da (eski kayıt) onay satırı silinerek yazılır. Veriler uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';
const GOC_KLASORU = fileURLToPath(new URL('../../gocler/', import.meta.url));
const GOC = '20261225090503_sevkiyat_fazla_onayi_aciklama.sql';
interface Cevap { kod?: string; mesaj?: string; ayrinti?: unknown; is?: { id: number } }
interface Yanit<T = Cevap> { durum: number; govde: T }

describe('fazlayı yazan sevkin düzeltme engeli (4827)', () => {
  test('işi iptal edilebilen kalemde engel yok; depodan çıkmış, faturalı ve yoldaki işte neden yazar', () => {
    const k = { kaynak: 'siparis', depoZamani: null, isDurumu: 'planlandi' as const };
    assert.equal(sevkDuzeltmeEngeli(k, []), null);
    assert.equal(sevkDuzeltmeEngeli({ ...k, isDurumu: null }, []), null);
    assert.match(sevkDuzeltmeEngeli({ ...k, depoZamani: '2026-10-01T08:00:00Z' }, [])!, /önce depoda geri alın/);
    assert.match(sevkDuzeltmeEngeli(k, ['ORN-F1'])!, /faturalandı \(ORN-F1\)/);
    assert.equal(sevkDuzeltmeEngeli({ ...k, isDurumu: 'yolda' }, []), DUZENLENEMEZ_IS);
  });
});

describe('satış siparişinden fazla sevk (4827, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici = '';
  let satis = '';
  let operator = '';
  let yoneticiId = 0;
  let firmaId = 0;
  let noktaId = 0;
  let sayac = 0;
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const tek = async (sql: string, p: unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, p))!.id;
  async function istek<T = Cevap>(yontem: 'GET' | 'POST', yol: string, govde?: unknown, cerez = yonetici): Promise<Yanit<T>> {
    const c = await app.inject({
      method: yontem, url: `/api${yol}`, headers: { cookie: cerez, [ISTEK_KIMLIGI_BASLIGI]: randomUUID() }, ...(govde === undefined ? {} : { payload: govde as object }),
    });
    return { durum: c.statusCode, govde: (c.body ? c.json() : {}) as T };
  }
  const gun = (ek: number): string => tesisGunu(Date.now() + ek * 86_400_000); // saat-serbest: geçmiş güne iş açılmaz, sunucu günü kendi saatinden okur; ölçülen değer gün değildir
  interface Siparis { id: number; no: string; satirId: number; takvim: number[] }
  const siparis = async (miktar: number, takvim: number[] = [], karsilama = 'stok'): Promise<Siparis> => {
    sayac += 1;
    const m = (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'ticari_mal', 'ORN-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`ornsf-${sayac}`, sayac, JSON.stringify({ id: `ornsf-${sayac}`, com: { ad: 'Deneme parça', birim: 'adet' } }), yoneticiId]))!.no;
    const no = `ORN-SF-${String(sayac).padStart(4, '0')}`;
    const id = await tek(
      `INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id)
       VALUES ($1, 'taslak', $2, current_date, current_date + 3, 20, $3) RETURNING id`, [no, firmaId, yoneticiId]);
    const satirId = await tek('INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat, karsilama) VALUES ($1, 1, $2, $3, 5, $4) RETURNING id', [id, m, miktar, karsilama]);
    const idler: number[] = [];
    for (const [i, adet] of takvim.entries()) {
      idler.push(await tek('INSERT INTO siparisler_teslim_takvimi (satir_id, sira, adet, termin) VALUES ($1, $2, $3, $4) RETURNING id', [satirId, i + 1, adet, gun(2 + i)]));
    }
    const { surum } = (await o().sahip.tek<{ surum: number }>('SELECT surum FROM siparisler_siparis WHERE id = $1', [id]))!;
    const r = await istek('POST', `/siparisler/${id}/onayla`, { surum });
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    return { id, no, satirId, takvim: idler };
  };
  const kalem = (s: Siparis, adet: number, takvimId: number | null = null): Promise<number> => tek(
    `INSERT INTO sevkiyat_bekleyen (kaynak, yon, firma_id, malzeme_no, adet, satis_siparis_satiri_id, satis_takvim_id, istenen_tarih, serbest_zamani, tasima, son_yazan_kisi_id, son_yazan_yer, son_yazan_zamani)
     SELECT 'siparis', 'gidis', $1, malzeme_no, $2, id, $3, $4, now(), 'biz', $5, 'tum-isler', now() FROM siparisler_siparis_satiri WHERE id = $6 RETURNING id`,
    [firmaId, adet, takvimId, gun(1), yoneticiId, s.satirId]);
  const iseCevir = (id: number, fazlaOnayi?: unknown): Promise<Yanit> => istek('POST', `/sevkiyat/bekleyenler/${id}/ise-cevir`, {
    tur: 'teslimat', alisNoktasiId: null, agirlikKilogram: 50, paletSayisi: 1, durakSuresiDakika: null, alisEnErken: null, alisEnGec: null, birakisEnErken: null, birakisEnGec: null,
    belgeNo: null, aciklama: null, sabitAracId: null, tarih: gun(1), birakisNoktasiId: noktaId, ...(fazlaOnayi === undefined ? {} : { fazlaOnayi }),
  });
  const sorulan = (r: Yanit): FazlaSevkSatiri[] => {
    assert.deepEqual([r.durum, r.govde.kod], [409, 'ONAY_GEREKLI'], JSON.stringify(r.govde));
    return fazlaSevkAyrintisi.parse(r.govde.ayrinti).fazlaSevk;
  };
  // Kaydederken sorulana "Yine de sevk et" denerek yazılan iş; iş kimliği döner.
  const sevkEt = async (kalemId: number): Promise<number> => {
    let r = await iseCevir(kalemId);
    if (r.durum === 409) r = await iseCevir(kalemId, sorulan(r).map((f) => ({ satirId: f.satirId, takvimId: f.takvimId, fazla: f.fazla })));
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    return r.govde.is!.id;
  };
  // 4819'dan önce sorulmadan yazılmış fazla.
  const onaysiz = async (s: Siparis): Promise<void> => {
    await o().sahip.sorgu('ALTER TABLE sevkiyat_fazla_onayi DISABLE TRIGGER USER');
    await o().sahip.sorgu('DELETE FROM sevkiyat_fazla_onayi WHERE satis_siparis_satiri_id = $1', [s.satirId]);
    await o().sahip.sorgu('ALTER TABLE sevkiyat_fazla_onayi ENABLE TRIGGER USER');
  };
  const ayrinti = async (s: Siparis, cerez = yonetici): Promise<FazlaAyrintisiCevabi> => {
    const r = await istek<unknown>('GET', `/sevkiyat/fazla?satisSatirId=${s.satirId}`, undefined, cerez);
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    return fazlaAyrintisiCevabi.parse(r.govde);
  };
  const dogru = (s: Siparis, a: FazlaAyrintisiCevabi, ek: object = {}, cerez = yonetici): Promise<Yanit> =>
    istek('POST', '/sevkiyat/fazla/dogru', { satisSatirId: s.satirId, fazla: a.ozet?.fazla ?? null, bildirimIdler: a.bildirimIdler, ...ek }, cerez);
  const akis = async (s: Siparis) => (await istek<SiparisAkisiCevabi>('GET', `/akis/siparisler/${s.id}`)).govde.kalemler[0]!.fazla;
  const asama = async (idler: number[]) => new Map((await istek<SiparisAsamalariCevabi>('GET', `/akis/siparis-asamalari?idler=${idler.join(',')}`)).govde.asamalar.map((a) => [a.siparisId, a.kalemler![0]!.fazla]));
  // Ekranın birleşik listesi ile modüllerin okuduğu düz liste aynı siparişleri süzer.
  const suzgecte = async (): Promise<number[]> => {
    const duz = (await istek<SiparisListesiCevabi>('GET', '/siparisler?fazla=evet&sayfaBoyu=200')).govde.satirlar.map((x) => x.id);
    const birlesik = (await istek<BirlesikSiparisCevabi>('GET', '/siparisler/birlesik?fazla=evet&sayfaBoyu=200')).govde;
    assert.deepEqual([birlesik.satirlar.map((x) => (x.kaynak === 'core' ? x.id : null)), birlesik.toplam], [duz, duz.length]);
    // Fazla süzgeci kaynak, arama ve sıralamayla birlikte de aynı siparişleri verir.
    for (const [ek, beklenen] of [['kaynak=core&sirala=tutar&yon=azalan', duz], ['sirala=firma', duz], ['kaynak=logo', []], ['ara=orn-yok-boyle', []]] as const) {
      const r = await istek<BirlesikSiparisCevabi>('GET', `/siparisler/birlesik?fazla=evet&sayfaBoyu=200&${ek}`);
      assert.equal(r.durum, 200, JSON.stringify(r.govde));
      assert.deepEqual(r.govde.satirlar.map((x) => (x.kaynak === 'core' ? x.id : null)).sort(), [...beklenen].sort(), ek);
    }
    const siraliDuz = (await istek<SiparisListesiCevabi>('GET', '/siparisler?fazla=evet&sayfaBoyu=200&sirala=firma')).govde.satirlar.map((x) => x.id);
    assert.deepEqual(siraliDuz.sort(), [...duz].sort());
    return duz;
  };
  const isler = async (): Promise<Map<number, TumIsSatiri>> => new Map((await istek<{ satirlar: TumIsSatiri[] }>('GET', `/sevkiyat/tum-isler?baslangic=${gun(-1)}&bitis=${gun(10)}`)).govde.satirlar
    .flatMap((x) => (x.kalemId === null ? [] : [[x.kalemId, x] as const])));
  const kisa = (f: { istenen: string | null; gerceklesen: string | null; fazla: string | null; durum: string } | null | undefined) => (f == null ? f : [f.istenen, f.gerceklesen, f.fazla, f.durum]);

  before(async () => {
    ortam = await testVeritabaniKur('sevkiyat_satis_fazlasi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    const rolId = (kod: string) => tek('SELECT id FROM rol WHERE kod = $1', [kod]);
    const yoneticiRolu = await rolId('yonetici');
    for (const [kullaniciAdi, rol] of [['satis', 'satis'], ['operator', 'operator']] as const) {
      const r = await rolId(rol);
      await ortam.vt.tx(async (db) => {
        const kisi = await yoneticiOlustur(db, { ad: `Deneme ${rol}`, kullaniciAdi, parola: PAROLA });
        await rolAta(db, yoneticiId, kisi, r);
        await rolAl(db, yoneticiId, kisi, yoneticiRolu);
      });
    }
    const giris = async (kullaniciAdi: string): Promise<string> => {
      const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
      assert.equal(g.statusCode, 200, g.body);
      return String(g.headers['set-cookie']).split(';')[0] ?? '';
    };
    [yonetici, satis, operator] = [await giris('yonetici'), await giris('satis'), await giris('operator')];
    firmaId = await tek("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Deneme Müşteri', 'musteri', $1) RETURNING id", [yoneticiId]);
    noktaId = await tek("INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) VALUES ('Deneme Müşteri Noktası', 'musteri', 39.95, 32.75, $1) RETURNING id", [firmaId]);
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-', 0) ON CONFLICT (onek) DO NOTHING");
  });
  after(async () => { await ortam?.kaldir(); });

  test('T33, K2, K7: 10 siparişe 12 sevk akışta, listede, süzgeçte ve sevk işinde aynı +2; tam ve eksik sevkte hiçbirinde yok', async () => {
    const [s, tam, eksik] = [await siparis(10), await siparis(10), await siparis(10)];
    const [a, b, c, d] = [await kalem(s, 10), await kalem(s, 2), await kalem(tam, 10), await kalem(eksik, 4)];
    const bekleyen = await kalem(s, 5);
    for (const k of [a, b, c, d]) await sevkEt(k);
    await onaysiz(s);
    const beklenen = ['10', '12', '2', 'acik'];
    assert.deepEqual(kisa(await akis(s)), beklenen);
    const l = await asama([s.id, tam.id, eksik.id]);
    assert.deepEqual([kisa(l.get(s.id)), l.get(tam.id), l.get(eksik.id)], [beklenen, null, null]);
    const suz = await suzgecte();
    assert.deepEqual([s, tam, eksik].map((x) => suz.includes(x.id)), [true, false, false]);
    const i = await isler();
    assert.deepEqual([a, b].map((k) => [kisa(i.get(k)!.fazla), i.get(k)!.satisSatirId]), [[beklenen, s.satirId], [beklenen, s.satirId]]);
    assert.deepEqual([bekleyen, c, d].map((k) => [i.get(k)!.fazla, i.get(k)!.satisSatirId]), [[undefined, undefined], [undefined, undefined], [undefined, undefined]], 'sevke alınmamış kalem fazlaya sayılmaz');
    const x = await ayrinti(s);
    assert.deepEqual([x.belgeNo, x.kalemAdi, x.firmaAd, kisa(x.ozet)], [s.no, 'Deneme parça', 'Deneme Müşteri', beklenen]);
    assert.deepEqual(x.hareketler.map((h) => [h.anahtar, h.tur, h.miktar, h.kisiAd, h.engel, h.sevk!.is!.durum, h.sevk!.cikti]).sort((p, q) => String(p[0]).localeCompare(String(q[0]))),
      [[`sevk:${a}`, 'sevk', '10', 'Deneme Yönetici', null, 'havuzda', false], [`sevk:${b}`, 'sevk', '2', 'Deneme Yönetici', null, 'havuzda', false]]);
    assert.equal(kisa(await ayrinti(tam).then((y) => y.ozet)), null);
  });

  test('T33: kaydederken onaylanan fazla ve göçten önceki notsuz onay "kabul edildi" görünür, süzgeçte kalır', async () => {
    const s = await siparis(10);
    const k = await kalem(s, 12);
    await sevkEt(k);
    const f = await akis(s);
    assert.deepEqual(kisa(f), ['10', '12', '2', 'kabul']);
    assert.deepEqual([f!.kabul!.kisiAd, f!.kabul!.aciklama], ['Deneme Yönetici', null]);
    assert.ok((await suzgecte()).includes(s.id));
    assert.deepEqual([(await isler()).get(k)!.fazla!.durum, (await isler()).get(k)!.fazlaOnaylari!.length], ['kabul', 1]);
    assert.equal((await dogru(s, await ayrinti(s))).durum, 409, 'kabul edilmiş fazla ikinci kez kabul edilmez');
  });

  test('K9: "Fazla doğru" notuyla son sevke yazılır ve kapatır; iş iptal olunca fazla kalkar, aynı yük yeniden sevk edilirken yine sorulur', async () => {
    const s = await siparis(10);
    const [a, b] = [await kalem(s, 10), await kalem(s, 2)];
    await sevkEt(a);
    const isId = await sevkEt(b);
    await onaysiz(s);
    const r = await dogru(s, await ayrinti(s), { aciklama: '  Müşteri istedi ' });
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    const cevap = fazlaAyrintisiCevabi.parse(r.govde);
    assert.deepEqual([kisa(cevap.ozet), cevap.ozet!.kabul!.aciklama], [['10', '12', '2', 'kabul'], 'Müşteri istedi']);
    assert.deepEqual(await o().sahip.sorgu(
      `SELECT bekleyen_id AS kalem, siparis_adedi::float AS siparis, onceki_adet::float AS onceki, simdiki_adet::float AS simdiki, fazla_adet::float AS fazla, kapsanan_kalemler AS kapsanan, aciklama
         FROM sevkiyat_fazla_onayi WHERE satis_siparis_satiri_id = $1`, [s.satirId]), [{ kalem: b, siparis: 10, onceki: 10, simdiki: 2, fazla: 2, kapsanan: [a, b], aciklama: 'Müşteri istedi' }]);
    assert.deepEqual([kisa(await akis(s))?.[3], (await isler()).get(b)!.fazlaOnaylari![0]!.aciklama], ['kabul', 'Müşteri istedi']);

    assert.equal((await istek('POST', `/sevkiyat/isler/${isId}/iptal-et`)).durum, 200);
    assert.equal(await akis(s), null);
    const yeni = await tek('SELECT id FROM sevkiyat_bekleyen WHERE satis_siparis_satiri_id = $1 AND is_id IS NULL AND kaldirildi IS NULL', [s.satirId]);
    assert.deepEqual(sorulan(await iseCevir(yeni)).map((f) => [f.onceki, f.simdiki, f.fazla]), [[10, 2, 2]]);
  });

  test('pencere en yeni sevki üstte, çıkışı yapanı, kartın birimini ve faturalı işin engelini söyler; yeniden açılan fazlada eski kabul görünmez, son kabul kalır', async () => {
    const s = await siparis(10);
    const [a, b] = [await kalem(s, 10), await kalem(s, 2)];
    await sevkEt(a);
    const isId = await sevkEt(b);
    await onaysiz(s);
    const depocu = await tek("SELECT id FROM kisi WHERE ad = 'Deneme operator'");
    await o().sahip.sorgu("UPDATE malzeme_katalog_karti SET kayit = jsonb_set(kayit::jsonb, '{com,birim}', '\"kg\"') WHERE no = (SELECT malzeme_no FROM siparisler_siparis_satiri WHERE id = $1)", [s.satirId]);
    await o().sahip.sorgu("UPDATE sevkiyat_bekleyen SET son_yazan_zamani = now() - interval '2 days' WHERE id = $1", [a]);
    await o().sahip.sorgu("UPDATE sevkiyat_bekleyen SET depo_zamani = now() - interval '1 day', depo_kisi_id = $2 WHERE id = $1", [a, depocu]);
    await o().sahip.sorgu(
      `INSERT INTO finans_belge (yon, tur, kategori, firma_id, belge_no, belge_tarihi, vade, para_birimi, kur, tutar, kdv_orani, siparis_id, sevkiyat_isi_id, olusturan_id)
       VALUES ('gelir', 'fatura', 'urun_satisi', $1, 'ORN-SF-F1', current_date, current_date, 'TRY', 1, 10, 0, $2, $3, $4)`, [firmaId, s.id, isId, yoneticiId]);
    const x = await ayrinti(s);
    assert.deepEqual(x.hareketler.map((h) => [h.anahtar, h.kisiAd, h.birim]), [[`sevk:${b}`, 'Deneme Yönetici', 'kg'], [`sevk:${a}`, 'Deneme operator', 'kg']]);
    assert.match(x.hareketler[0]!.engel ?? '', /ORN-SF-F1/);
    assert.equal((await dogru(s, x, { aciklama: 'ilk' })).durum, 200);
    await o().sahip.sorgu('UPDATE siparisler_siparis_satiri SET miktar = 9 WHERE id = $1', [s.satirId]);
    const y = await ayrinti(s);
    assert.deepEqual([y.ozet!.durum, y.ozet!.kabul], ['acik', null]);
    assert.equal((await dogru(s, y, { aciklama: 'ikinci' })).durum, 200);
    assert.equal((await akis(s))!.kabul!.aciklama, 'ikinci');
  });

  test('K6, K15: kabulden sonra fazla artınca ya da sipariş adedi değişince fazla yeniden açık olur', async () => {
    const s = await siparis(10);
    await sevkEt(await kalem(s, 12));
    assert.equal((await akis(s))!.durum, 'kabul');
    await o().sahip.sorgu('UPDATE siparisler_siparis_satiri SET miktar = 9 WHERE id = $1', [s.satirId]);
    assert.deepEqual(kisa(await akis(s)), ['9', '12', '3', 'acik']);
    assert.equal((await dogru(s, await ayrinti(s))).durum, 200);
    assert.equal((await akis(s))!.durum, 'kabul');
    // Onayı alınmadan yazılmış ek sevk: kabul yalnız gördüğü kalemleri kapsar.
    await o().sahip.sorgu("UPDATE sevkiyat_bekleyen SET tasima = 'firma' WHERE id = $1", [await kalem(s, 1)]);
    assert.deepEqual(kisa(await akis(s)), ['9', '13', '4', 'acik']);
  });

  test('görülen sayı ya da sevk değiştiyse kabul reddedilir ve kayıt yazılmaz; açık fazla yokken de', async () => {
    const s = await siparis(10);
    await sevkEt(await kalem(s, 12));
    await onaysiz(s);
    const a = await ayrinti(s);
    const n = async () => (await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM sevkiyat_fazla_onayi WHERE satis_siparis_satiri_id = $1', [s.satirId]))!.n;
    for (const ek of [{ fazla: '1' }, { fazla: null }, { bildirimIdler: [] }, { bildirimIdler: [...a.bildirimIdler, 999_999] }]) {
      const r = await dogru(s, a, ek);
      assert.deepEqual([r.durum, /değişti/.test(r.govde.mesaj ?? '')], [409, true], JSON.stringify([ek, r.govde]));
    }
    assert.equal(await n(), 0);
    const bos = await siparis(10);
    assert.match((await dogru(bos, { ...a, bildirimIdler: [] })).govde.mesaj!, /açık fazla yok/);
  });

  test('sevk o anda yazılıyorsa "Fazla doğru" satır kilidinde bekler ve yeni sevki görür', async () => {
    const s = await siparis(10);
    await sevkEt(await kalem(s, 12));
    await onaysiz(s);
    const a = await ayrinti(s);
    let bekleyen: Promise<Yanit> | undefined;
    await o().sahip.tx(async (db) => {
      const { pid } = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!;
      await siparisKalemiKilidi(db, s.satirId);
      bekleyen = dogru(s, a);
      const bekliyor = async () => (await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM pg_stat_activity WHERE $1::int = ANY(pg_blocking_pids(pid))', [pid]))!.n;
      for (let i = 0; i < 400 && await bekliyor() < 1; i += 1) await new Promise((r) => { setTimeout(r, 25); });
      assert.equal(await bekliyor(), 1);
      await db.sorgu(
        `INSERT INTO sevkiyat_bekleyen (kaynak, yon, firma_id, malzeme_no, adet, satis_siparis_satiri_id, istenen_tarih, serbest_zamani, tasima, son_yazan_kisi_id, son_yazan_yer, son_yazan_zamani)
         SELECT 'siparis', 'gidis', $1, malzeme_no, 1, id, $2, now(), 'firma', $3, 'tum-isler', now() FROM siparisler_siparis_satiri WHERE id = $4`, [firmaId, gun(1), yoneticiId, s.satirId]);
    });
    const r = await bekleyen!;
    assert.deepEqual([r.durum, /değişti/.test(r.govde.mesaj ?? '')], [409, true], JSON.stringify(r.govde));
  });

  test('teslim takvimli kalemde fazla teslim başınadır: toplam aşılmadan +2 görünür, hangi teslim olduğu yazar, her aşan teslim kendi onayını alır', async () => {
    const s = await siparis(9, [4, 5]);
    const [t1, t2] = s.takvim as [number, number];
    const a = await kalem(s, 6, t1);
    await sevkEt(a);
    await onaysiz(s);
    const x = await ayrinti(s);
    assert.deepEqual(kisa(x.ozet), ['9', '6', '2', 'acik']);
    assert.deepEqual(x.teslimler, [{ teslim: '1/2', istenen: '4', gerceklesen: '6', fazla: '2' }]);
    assert.equal(x.hareketler[0]!.sevk!.teslim, '1/2');
    await sevkEt(await kalem(s, 8, t2));
    assert.deepEqual([kisa(await akis(s)), (await ayrinti(s)).teslimler!.map((t) => [t.teslim, t.fazla])], [['9', '14', '5', 'acik'], [['1/2', '2'], ['2/2', '3']]], 'bir teslim onaylı, öteki değilse kalem açıktır');
    assert.equal((await dogru(s, await ayrinti(s))).durum, 200);
    const onaylar = await o().sahip.sorgu<{ takvim: number; fazla: number }>('SELECT satis_takvim_id AS takvim, fazla_adet::float AS fazla FROM sevkiyat_fazla_onayi WHERE satis_siparis_satiri_id = $1 ORDER BY id', [s.satirId]);
    assert.deepEqual(onaylar, [{ takvim: t2, fazla: 3 }, { takvim: t1, fazla: 2 }], 'onaylı teslime ikinci onay yazılmaz');
    assert.equal((await akis(s))!.durum, 'kabul');
  });

  test('emirli ürün kalemi emrinin siparişine sayılır, süzgeçte çıkar; pencere emrin numarasını taşır', async () => {
    const s = await siparis(5, [], 'uret');
    const m = (await o().sahip.tek<{ m: number }>('SELECT malzeme_no AS m FROM siparisler_siparis_satiri WHERE id = $1', [s.satirId]))!.m;
    const emir = await tek("INSERT INTO uretim_emri (parca_no, parca_ad, adet, acan_id, durum, malzeme_no, siparis_satiri_id) VALUES ('ORN-P', 'Deneme', 7, $1, 'planli', $2, $3) RETURNING id", [yoneticiId, m, s.satirId]);
    const urun = await tek(
      `INSERT INTO sevkiyat_bekleyen (kaynak, yon, uretim_emri_id, firma_id, malzeme_no, adet, serbest_zamani, tasima, son_yazan_kisi_id, son_yazan_yer, son_yazan_zamani)
       VALUES ('urun', 'gidis', $1, $2, $3, 7, now(), 'biz', $4, 'tum-isler', now()) RETURNING id`, [emir, firmaId, m, yoneticiId]);
    await sevkEt(urun);
    assert.ok((await suzgecte()).includes(s.id));
    assert.deepEqual([kisa((await isler()).get(urun)!.fazla), (await isler()).get(urun)!.satisSatirId], [['5', '7', '2', 'kabul'], s.satirId]);
    assert.ok((await ayrinti(s)).hareketler[0]!.sevk!.emirNo);
  });

  test('yetki: siparişi okuyan görür ama kabul edemez; ikisi de olmayan hiçbirini yapamaz', async () => {
    const s = await siparis(10);
    await sevkEt(await kalem(s, 12));
    await onaysiz(s);
    const a = await ayrinti(s, satis);
    assert.equal(a.ozet!.fazla, '2');
    assert.equal((await dogru(s, a, {}, satis)).durum, 403);
    assert.equal((await istek('GET', `/sevkiyat/fazla?satisSatirId=${s.satirId}`, undefined, operator)).durum, 403);
    assert.equal((await dogru(s, a, {}, operator)).durum, 403);
  });

  test('sorgu sayısı sipariş sayısıyla artmaz: 1 ve 6 fazlalı sipariş aynı sayıda fazla sorgusu', async () => {
    const { satisFazlaOzetleri } = await import('./fazla.ts');
    const hepsi: number[] = [];
    for (let i = 0; i < 6; i += 1) { const s = await siparis(1); await sevkEt(await kalem(s, 2)); hepsi.push(s.satirId); }
    const say = (idler: number[]) => o().vt.tx(async (db) => {
      let n = 0;
      const sayan = new Proxy(db, { get: (h, ad, al) => { const x = Reflect.get(h, ad, al) as unknown; return typeof x === 'function' ? (...p: unknown[]) => { n += 1; return (x as (...q: unknown[]) => unknown).apply(h, p); } : x; } });
      return [(await satisFazlaOzetleri(sayan, idler)).size, n] as const;
    });
    const [bir, alti] = [await say(hepsi.slice(0, 1)), await say(hepsi)];
    assert.deepEqual([bir[0], alti[0], alti[1]], [1, 6, bir[1]]);
  });
});

describe('göç: onay notu (4827 T34)', () => {
  let ortam: TestVeritabani | undefined;
  let klasor = '';
  before(async () => { ortam = await testSemasiAc('sfgoc'); klasor = await mkdtemp(join(tmpdir(), 'satis-fazla-goc-')); });
  after(async () => { if (klasor) await rm(klasor, { recursive: true, force: true }); await ortam?.kaldir(); });

  test('dolu onay tablosunda satırlar değişmez, not boş kalır; yalnız ekleme sürer, boşluklu ya da boş not yazılamaz', async () => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    const { ayar, sema, vt, sahip } = ortam;
    const hepsi = (await readdir(GOC_KLASORU)).filter((ad) => ad.endsWith('.sql')).sort();
    assert.ok(hepsi.includes(GOC), 'göç bulunamadı');
    for (const ad of hepsi.filter((a) => a < GOC)) await copyFile(join(GOC_KLASORU, ad), join(klasor, ad));
    await gocleriUygula(ayar, klasor, { sema });
    const kisi = await vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'sfgoc', parola: PAROLA }));
    const firma = (await sahip.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Deneme Müşteri', 'musteri', $1) RETURNING id", [kisi]))!.id;
    const kalem = (await sahip.tek<{ id: number }>(
      "INSERT INTO sevkiyat_bekleyen (kaynak, yon, firma_id, adet, aciklama, elle_turu, serbest_zamani, tasima, son_yazan_kisi_id, son_yazan_yer, son_yazan_zamani) VALUES ('elle', 'gidis', $2, 3, 'Deneme', 'diger', now(), 'biz', $1, 'tum-isler', now()) RETURNING id", [kisi, firma]))!.id;
    const ekle = (sutun = '', deger = '') => sahip.sorgu(
      `INSERT INTO sevkiyat_fazla_onayi (bekleyen_id, satis_siparis_satiri_id, siparis_adedi, onceki_adet, simdiki_adet, fazla_adet, kapsanan_kalemler, kisi_id${sutun}) VALUES ($1, 7, 10, 0, 13, 3, ARRAY[$1::int], $2${deger})`, [kalem, kisi]);
    await ekle();
    const oku = () => sahip.sorgu<Record<string, unknown>>("SELECT to_jsonb(f) - 'aciklama' AS f FROM sevkiyat_fazla_onayi f ORDER BY id");
    const once = await oku();
    await copyFile(join(GOC_KLASORU, GOC), join(klasor, GOC));
    await gocleriUygula(ayar, klasor, { sema });
    assert.deepEqual(await oku(), once);
    assert.deepEqual(await sahip.sorgu('SELECT aciklama FROM sevkiyat_fazla_onayi'), [{ aciklama: null }]);
    await assert.rejects(sahip.sorgu("UPDATE sevkiyat_fazla_onayi SET aciklama = 'x'"));
    await assert.rejects(sahip.sorgu('DELETE FROM sevkiyat_fazla_onayi'));
    for (const not of ["''", "' x'"]) await assert.rejects(ekle(', aciklama', `, ${not}`), /sevkiyat_fazla_onayi_aciklama/);
    await ekle(', aciklama', ", 'Müşteri istedi'");
  });
});
