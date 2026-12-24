import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { TumIsSatiri } from '#paylasilan/sozlesme/sevkiyat.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { binde } from './kurallar.ts';
import { bakiyeDegistir } from './servis/ortak.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';

// 4935 (SVK-4): stoktan giden sipariş kalemi kısmi çıkar; kalan yeniden talep olur, ayırma isteği çıkan kadar teslim olur, çıkışın geri
// alınması ikisini de geri getirir. Bağlar kablolamadadır (uygulamaKur kurar). Veriler uydurmadır (ORN- kodlu).
const PAROLA = 'dogru-parola-1';
interface Hata { kod: string; mesaj: string }

describe('stok: satış siparişi kaleminin kısmi çıkışı (4935, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let cerez = '';
  let yoneticiId = 0;
  let firmaId = 0;
  let noktaId = 0;
  let raf = 0;
  let sayac = 0;
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const tek = async (sql: string, p: unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, p))!.id;
  async function istek<T = unknown>(yontem: 'GET' | 'POST', yol: string, govde?: unknown, kimlik: string = randomUUID()): Promise<{ durum: number; govde: T }> {
    const c = await app.inject({
      method: yontem, url: `/api${yol}`, headers: { cookie: cerez, [ISTEK_KIMLIGI_BASLIGI]: kimlik },
      ...(govde === undefined ? {} : { payload: govde as object }),
    });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  const malzeme = async (birim = 'adet'): Promise<number> => {
    sayac += 1;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'ticari_mal', 'ORN-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`ornkc-${sayac}`, sayac, JSON.stringify({ id: `ornkc-${sayac}`, com: { ad: 'Deneme ticari', birim } }), yoneticiId]))!.no;
  };
  async function giris(m: number, miktar: string, partiId: number | null = null): Promise<void> {
    await o().vt.tx(async (db: Db) => {
      await db.sorgu(
        `WITH f AS (INSERT INTO stok_hareket_fisi (tur, islem_kimligi, kisi_id) VALUES ('giris', pg_current_xact_id(), $4) RETURNING id),
           h AS (INSERT INTO stok_hareketi (zaman, tur, malzeme_id, hedef_konum_id, miktar, kisi_id, giris_kaynagi, parti_id, parti_secimi)
                 VALUES (now(), 'giris', $1, $2, $3, $4, 'mal_kabul', $5, CASE WHEN $5::bigint IS NULL THEN NULL ELSE 'kisi' END) RETURNING id)
         INSERT INTO stok_hareket_fisi_satiri (hareket_id, fis_id) SELECT h.id, f.id FROM h, f`, [m, raf, miktar, yoneticiId, partiId]);
      await bakiyeDegistir(db, { malzemeId: m, konumId: raf, partiId, kaliteDurumu: 'serbest', fark: binde(miktar) });
    });
  }
  const stok = async (m: number): Promise<number> =>
    Number((await o().sahip.tek<{ m: string }>('SELECT COALESCE(sum(miktar), 0)::text AS m FROM stok_bakiye WHERE malzeme_id = $1', [m]))!.m);
  const sevkCikisi = async (m: number): Promise<number> => Number((await o().sahip.tek<{ m: string }>(
    `SELECT COALESCE(sum(h.miktar), 0)::text AS m FROM stok_hareketi h
      WHERE h.malzeme_id = $1 AND h.tur = 'cikis' AND h.cikis_nedeni = 'sevk' AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)`, [m]))!.m);
  // İstek: [miktar, durum, tutulan stok]; tutulan, miktarla birlikte değişmek zorundadır.
  const istekler = async (satirId: number): Promise<[number, string][]> => {
    const r = await o().sahip.sorgu<{ miktar: string; durum: string; tutulan: string; karsilanan: string }>(
      `SELECT miktar::text AS miktar, durum, (SELECT sum((k->>'stokMiktari')::numeric)::text FROM jsonb_array_elements(kaynaklar) k) AS tutulan,
              (SELECT sum((k->>'karsilanan')::numeric)::text FROM jsonb_array_elements(kaynaklar) k) AS karsilanan
         FROM stok_ayirma_istegi WHERE kaynak = 'siparis' AND siparis_satiri_id = $1 AND durum <> 'iptal' ORDER BY durum, miktar`, [satirId]);
    for (const x of r) assert.deepEqual([Number(x.tutulan), Number(x.karsilanan)], [Number(x.miktar), Number(x.miktar)], 'R1: tutulan stok istekle birlikte bölünür');
    return r.map((x) => [Number(x.miktar), x.durum]);
  };
  const acikIstek = async (satirId: number): Promise<number> => (await istekler(satirId)).filter(([, d]) => d === 'bekliyor' || d === 'ayrildi').reduce((t, [m]) => t + m, 0);
  const teslimIstek = async (satirId: number): Promise<number> => (await istekler(satirId)).filter(([, d]) => d === 'teslim').reduce((t, [m]) => t + m, 0);
  const siparis = async (malzemeNo: number, miktar: number, ek: { karsilama?: 'stok' | 'satin-al'; ikinci?: number; takvim?: number[] } = {}): Promise<{ id: number; satir: number; ikinci: number; takvim: number[] }> => {
    sayac += 1;
    const id = await tek(
      `INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id)
       VALUES ($1, 'taslak', $2, current_date, current_date + 3, 20, $3) RETURNING id`, [`ORN-KC-${String(sayac).padStart(4, '0')}`, firmaId, yoneticiId]);
    const satir = await tek("INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat, karsilama) VALUES ($1, 1, $2, $3, 5, $4) RETURNING id",
      [id, malzemeNo, miktar, ek.karsilama ?? 'stok']);
    const ikinci = ek.ikinci === undefined ? 0 : await tek("INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat, karsilama) VALUES ($1, 2, $2, $3, 5, 'stok') RETURNING id", [id, malzemeNo, ek.ikinci]);
    const takvim: number[] = [];
    for (const [n, adet] of (ek.takvim ?? []).entries()) takvim.push(await tek('INSERT INTO siparisler_teslim_takvimi (satir_id, sira, adet, termin) VALUES ($1, $2, $3, $4) RETURNING id', [satir, n + 1, adet, gun(n + 2)]));
    const surum = (await o().sahip.tek<{ surum: number }>('SELECT surum FROM siparisler_siparis WHERE id = $1', [id]))!.surum;
    const r = await istek<Hata>('POST', `/siparisler/${id}/onayla`, { surum });
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    return { id, satir, ikinci, takvim };
  };
  const gun = (ek: number): string => tesisGunu(Date.now() + ek * 86_400_000); // saat-serbest: günler yalnız bugüne göre sıralanır, plan ve depo çıkışı aynı saati okur
  const siparisKomutu = async (id: number, k: 'onayla' | 'onay-geri-al' | 'kapat' | 'iptal') => {
    const surum = (await o().sahip.tek<{ surum: number }>('SELECT surum FROM siparisler_siparis WHERE id = $1', [id]))!.surum;
    return istek<Hata>('POST', `/siparisler/${id}/${k}`, { surum, ...(k === 'onayla' ? {} : { neden: 'Deneme' }) });
  };
  const tamam = async (soz: Promise<{ durum: number; govde: unknown }>): Promise<void> => { const r = await soz; assert.equal(r.durum, 200, JSON.stringify(r.govde)); };
  const birak = (anahtar: string, tasima: 'biz' | 'firma' = 'firma') => istek<Hata & { kalemIdleri: number[] }>('POST', '/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [anahtar], tasima });
  // Firmanın aldığı kalem bırakılınca depoya düşer.
  const depoya = async (anahtar: string): Promise<number> => {
    const b = await birak(anahtar);
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    return b.govde.kalemIdleri[0]!;
  };
  const cikis = (kalemId: number, adet?: number, kimlik?: string) => istek<Hata & { hareketIdler: number[]; uyarilar?: string[] }>('POST', `/stok/depo-sevk/${kalemId}/cikis`, adet === undefined ? undefined : { adet }, kimlik);
  const geriAl = (kalemId: number) => istek<Hata>('POST', `/stok/depo-sevk/${kalemId}/geri-al`);
  const tumIsler = async (): Promise<TumIsSatiri[]> => {
    const r = await istek<{ satirlar: TumIsSatiri[] }>('GET', `/sevkiyat/tum-isler?baslangic=${gun(-1)}&bitis=${gun(10)}`);
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    return r.govde.satirlar;
  };
  const hazir = async (anahtar: string): Promise<number> => Number((await tumIsler()).find((x) => x.anahtar === anahtar)?.adet ?? 0);
  const kalem = async (id: number): Promise<[number, boolean]> => {
    const k = (await o().sahip.tek<{ adet: string; cikti: boolean }>('SELECT adet::text AS adet, depo_zamani IS NOT NULL AS cikti FROM sevkiyat_bekleyen WHERE id = $1', [id]))!;
    return [Number(k.adet), k.cikti];
  };
  // E13: çıkan + açık kalem + hazır kalan = sipariş miktarı; açık ayırma çıkmamış miktarı aşmaz; satırda en çok bir açık istek.
  const dengeli = async (s: { satir: number }, miktar: number): Promise<void> => {
    const k = await o().sahip.sorgu<{ adet: string; cikti: boolean }>(
      `SELECT b.adet::text AS adet, b.depo_zamani IS NOT NULL AS cikti FROM sevkiyat_bekleyen b LEFT JOIN sevkiyat_isi i ON i.id = b.is_id
        WHERE b.satis_siparis_satiri_id = $1 AND b.kaldirildi IS NULL AND i.iptal_edildi IS NULL`, [s.satir]);
    const cikan = k.filter((x) => x.cikti).reduce((t, x) => t + Number(x.adet), 0);
    const acik = k.filter((x) => !x.cikti).reduce((t, x) => t + Number(x.adet), 0);
    assert.equal(Number((cikan + acik + await hazir(`siparis:${s.satir}`)).toFixed(4)), miktar, 'E13: toplam sipariş miktarıdır');
    assert.ok(await acikIstek(s.satir) <= miktar - cikan + 1e-9, 'E13: açık ayırma çıkmamış miktarı aşmaz');
    assert.ok((await istekler(s.satir)).filter(([, d]) => d !== 'teslim').length <= 1, 'satırda tek açık istek');
  };
  before(async () => {
    ortam = await testVeritabaniKur('stok_kismi_cikis');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: PAROLA } });
    assert.equal(g.statusCode, 200, g.body);
    cerez = String(g.headers['set-cookie']).split(';')[0] ?? '';
    firmaId = await tek("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Deneme Müşteri', 'musteri', $1) RETURNING id", [yoneticiId]);
    noktaId = await tek("INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) VALUES ('Deneme Müşteri Noktası', 'musteri', 39.95, 32.75, $1) RETURNING id", [firmaId]);
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-', 0) ON CONFLICT (onek) DO NOTHING");
    raf = await tek("INSERT INTO stok_konum (depo_id, kod, tur, ad) VALUES ((SELECT depo_id FROM stok_konum WHERE kod = 'KABUL'), 'ORN-KC1', 'depo_zemini', 'Deneme zemini') RETURNING id");
  });
  after(async () => { await ortam?.kaldir(); });

  test('S1-S4, S7, E2, E8, E12, E13: 10 adetlik kalemden 4 çıkar, kalan 6 yeniden talep olur ve ayrılmış kalır; 6 da çıkınca biter', async () => {
    const m = await malzeme();
    await giris(m, '20');
    const s = await siparis(m, 10);
    const k1 = await depoya(`siparis:${s.satir}`);
    for (const [adet, durum] of [[11, 409], [0, 400], [-1, 400], [2.5, 400]] as const) {
      const r = await cikis(k1, adet);
      assert.equal(r.durum, durum, `${String(adet)}: ${JSON.stringify(r.govde)}`);
    }
    assert.deepEqual([await stok(m), await kalem(k1), await istekler(s.satir)], [20, [10, false], [[10, 'bekliyor']]], 'reddedilen çıkış hiçbir şey yazmaz');
    const zaman = () => o().sahip.sorgu("SELECT istek_zamani::text AS z, isteyen_kisi_id AS k FROM stok_ayirma_istegi WHERE siparis_satiri_id = $1 AND durum = 'bekliyor'", [s.satir]);
    const once = await zaman();

    const c = await cikis(k1, 4);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal(c.govde.uyarilar, undefined);
    assert.deepEqual([await stok(m), await sevkCikisi(m), await kalem(k1), await hazir(`siparis:${s.satir}`)], [16, 4, [4, true], 6]);
    assert.deepEqual(await istekler(s.satir), [[6, 'bekliyor'], [4, 'teslim']]);
    assert.deepEqual(await zaman(), once, 'R1: kalan istek isteyenini ve istek zamanını korur');
    await dengeli(s, 10);
    const fatura = await istek<{ sevkler: { kalemId: number; adet: string }[] }>('GET', `/finans/satis-sevkleri?siparisId=${s.id}`);
    assert.deepEqual(fatura.govde.sevkler.map((x) => [x.kalemId, Number(x.adet)]), [[k1, 4]], 'E8: firmanın aldığı kalemin sevk satırı çıkan kadardır');
    const yine = await cikis(k1, 4);
    assert.equal(yine.durum, 409, 'E2: cevabı ulaşmayan çıkışın yinelenmesi kalandan düşmez');
    assert.equal(await stok(m), 16);
    const akis = await istek<{ kalemler: { id: number; sevkEdilen: string }[] }>('GET', `/akis/siparisler/${s.id}`);
    assert.equal(Number(akis.govde.kalemler.find((x) => x.id === s.satir)?.sevkEdilen), 4, 'E12: sipariş ekranı çıkanı sayar');

    const k2 = await depoya(`siparis:${s.satir}`);
    assert.deepEqual(await kalem(k2), [6, false]);
    assert.equal((await cikis(k2, 7)).durum, 409);
    await tamam(cikis(k2));
    assert.deepEqual([await stok(m), await hazir(`siparis:${s.satir}`), await istekler(s.satir)], [10, 0, [[4, 'teslim'], [6, 'teslim']]]);
    assert.equal((await birak(`siparis:${s.satir}`)).durum, 409, 'S2: 11. adet için talep açılmaz');
    await dengeli(s, 10);
  });

  test('S5, E9: kg kaleminde en çok üç ondalık; 33,333 ve 66,667 küsurat bırakmadan biter', async () => {
    const m = await malzeme('kg');
    await giris(m, '150');
    const s = await siparis(m, 100);
    const k1 = await depoya(`siparis:${s.satir}`);
    assert.equal((await cikis(k1, 33.3333)).durum, 400);
    await tamam(cikis(k1, 33.333));
    assert.deepEqual([await stok(m), await hazir(`siparis:${s.satir}`), await istekler(s.satir)], [116.667, 66.667, [[66.667, 'bekliyor'], [33.333, 'teslim']]]);
    const k2 = await depoya(`siparis:${s.satir}`);
    await tamam(cikis(k2, 66.667));
    assert.deepEqual([await stok(m), await hazir(`siparis:${s.satir}`), await acikIstek(s.satir)], [50, 0, 0]);
    await dengeli(s, 100);
  });

  test('S6, S7, S8: stokta 4 varken 4 uyarısız çıkar; istek 3 iken 4 çıkarsa bütünüyle teslim, geri alınınca yeniden 3', async () => {
    const m = await malzeme();
    await giris(m, '4');
    const s = await siparis(m, 10);
    assert.deepEqual(await istekler(s.satir), [[4, 'bekliyor']]);
    const k = await depoya(`siparis:${s.satir}`);
    const c = await cikis(k, 4);
    assert.deepEqual([c.durum, c.govde.uyarilar, await stok(m)], [200, undefined, 0]);

    const m2 = await malzeme();
    await giris(m2, '3');
    const s2 = await siparis(m2, 10);
    await giris(m2, '7');
    const k2 = await depoya(`siparis:${s2.satir}`);
    await tamam(cikis(k2, 4));
    assert.deepEqual(await istekler(s2.satir), [[3, 'teslim']]);
    await tamam(geriAl(k2));
    assert.deepEqual([await stok(m2), await istekler(s2.satir)], [10, [[3, 'ayrildi']]]);
    await dengeli(s2, 10);
  });

  test('S8, E3, E4: iki kısmi çıkışın hangisi geri alınırsa alınsın ayrılan toplam ve tek açık istek doğrudur; geri alınan kalem daha az çıkabilir', async () => {
    for (const sira of ['ilk', 'ikinci'] as const) {
      const m = await malzeme();
      await giris(m, '10');
      const s = await siparis(m, 10);
      const k1 = await depoya(`siparis:${s.satir}`);
      await tamam(cikis(k1, 4));
      const k2 = await depoya(`siparis:${s.satir}`);
      await tamam(cikis(k2, 6));
      const [a, b, adetA, adetB] = sira === 'ilk' ? [k1, k2, 4, 6] : [k2, k1, 6, 4];
      await tamam(geriAl(a));
      assert.deepEqual([await stok(m), await acikIstek(s.satir), await teslimIstek(s.satir), await kalem(a)], [adetA, adetA, adetB, [adetA, false]], sira);
      await dengeli(s, 10);
      await tamam(geriAl(b));
      assert.deepEqual([await stok(m), await acikIstek(s.satir), await teslimIstek(s.satir)], [10, 10, 0], sira);
      await dengeli(s, 10);
      if (sira === 'ikinci') continue;
      const cok = await cikis(k1, 10);
      assert.deepEqual([cok.durum, cok.govde.mesaj], [409, 'Bu kalemde 4 var. Kalan ayrı talep olarak durur.']);
      await tamam(cikis(k1, 2));
      assert.deepEqual([await stok(m), await kalem(k1), await hazir(`siparis:${s.satir}`), await istekler(s.satir)], [8, [2, true], 2, [[8, 'ayrildi'], [2, 'teslim']]]);
      await dengeli(s, 10);
    }
    // Kısmi çıkış, geri al, 2 çıkar: kalan 8 bütün olarak yeniden talep.
    const m = await malzeme();
    await giris(m, '10');
    const s = await siparis(m, 10);
    const k = await depoya(`siparis:${s.satir}`);
    await tamam(cikis(k, 4));
    await tamam(geriAl(k));
    await tamam(cikis(k, 2));
    assert.deepEqual([await stok(m), await hazir(`siparis:${s.satir}`)], [8, 8]);
    await dengeli(s, 10);
  });

  test('S9, S18, R3, R4: onay geri alınıp yeniden onaylanınca yalnız çıkmamış miktar ayrılır; taslaktaki siparişte geri alınan çıkış stoğu ayırmaz', async () => {
    const m = await malzeme();
    await giris(m, '20');
    const s = await siparis(m, 10);
    const k = await depoya(`siparis:${s.satir}`);
    await tamam(cikis(k, 4));
    await tamam(siparisKomutu(s.id, 'onay-geri-al'));
    assert.equal(await acikIstek(s.satir), 0);
    await tamam(siparisKomutu(s.id, 'onayla'));
    assert.deepEqual([await acikIstek(s.satir), await teslimIstek(s.satir)], [6, 4]);
    // S18: yeniden taslak; çıkış geri alınınca stok döner, sipariş onaysızken ayrılmaz.
    await tamam(siparisKomutu(s.id, 'onay-geri-al'));
    await tamam(geriAl(k));
    assert.deepEqual([await stok(m), await istekler(s.satir)], [20, []]);
    await tamam(siparisKomutu(s.id, 'onayla'));
    assert.deepEqual(await istekler(s.satir), [[10, 'bekliyor']], 'geri dönen 4 de yeniden ayrılır');

    // R4: istek eldekiyle sınırlı 3 iken 4 çıktı; onayda hiç stok yokken istek açılmadı ama 4 çıktı. İkisinde de yeniden onay 6 ayırır.
    for (const eldeki of [3, 0]) {
      const m2 = await malzeme();
      if (eldeki > 0) await giris(m2, String(eldeki));
      const s2 = await siparis(m2, 10);
      await giris(m2, '30');
      await tamam(cikis(await depoya(`siparis:${s2.satir}`), 4));
      await tamam(siparisKomutu(s2.id, 'onay-geri-al'));
      await tamam(siparisKomutu(s2.id, 'onayla'));
      assert.equal(await acikIstek(s2.satir), 6, `istek ${String(eldeki)}`);
    }
  });

  test('S19: kapanmış ya da iptal edilmiş siparişin çıkışı geri alınınca stok döner, ayrılmaz', async () => {
    const m = await malzeme();
    await giris(m, '10');
    const s = await siparis(m, 4);
    const k = await depoya(`siparis:${s.satir}`);
    await tamam(cikis(k));
    await tamam(siparisKomutu(s.id, 'kapat'));
    await tamam(geriAl(k));
    assert.deepEqual([await stok(m), await istekler(s.satir)], [10, []]);

    const m2 = await malzeme();
    await giris(m2, '10');
    const s2 = await siparis(m2, 4);
    const k2 = await depoya(`siparis:${s2.satir}`);
    await tamam(cikis(k2, 1));
    await o().sahip.sorgu("UPDATE siparisler_siparis SET durum = 'iptal', iptal_nedeni = 'Deneme' WHERE id = $1", [s2.id]);
    await tamam(geriAl(k2));
    assert.deepEqual([await stok(m2), await teslimIstek(s2.satir), (await istekler(s2.satir)).some(([, d]) => d === 'ayrildi')], [10, 0, false]);
  });

  test('S10: takvimli kalemde kalan aynı teslim satırında durur; ayırmanın gerisi açık kalır', async () => {
    const m = await malzeme();
    await giris(m, '10');
    const s = await siparis(m, 10, { takvim: [4, 6] });
    const [t1, t2] = s.takvim as [number, number];
    const k = await depoya(`takvim:${t1}`);
    await tamam(cikis(k, 3));
    assert.deepEqual([await hazir(`takvim:${t1}`), await hazir(`takvim:${t2}`), await istekler(s.satir)], [1, 6, [[7, 'bekliyor'], [3, 'teslim']]]);
    assert.deepEqual(await kalem(await depoya(`takvim:${t1}`)), [1, false]);
  });

  test('S11, E11: araçtaki işten kısmi çıkış; kalan işe bağlı değil; geri alınıp iş iptal edilince bekleme listesinde 4, talepte 6', async () => {
    const m = await malzeme();
    await giris(m, '10');
    const s = await siparis(m, 10);
    const b = await birak(`siparis:${s.satir}`, 'biz');
    const k = b.govde.kalemIdleri[0]!;
    const c = await istek<Hata & { is: { id: number } }>('POST', `/sevkiyat/bekleyenler/${k}/ise-cevir`, {
      tarih: gun(0), tur: 'teslimat', alisNoktasiId: null, birakisNoktasiId: noktaId, agirlikKilogram: 50, paletSayisi: 1, durakSuresiDakika: null,
      alisEnErken: null, alisEnGec: null, birakisEnErken: null, birakisEnGec: null, belgeNo: null, aciklama: null, sabitAracId: null,
    });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const isId = c.govde.is.id;
    await tamam(istek('POST', `/sevkiyat/isler/${isId}/tetikle`));
    await tamam(cikis(k, 4));
    const bagli = () => o().sahip.sorgu<{ adet: number }>("SELECT adet::float AS adet FROM sevkiyat_bekleyen WHERE is_id = $1 AND kaldirildi IS NULL", [isId]);
    assert.deepEqual([await bagli(), await hazir(`siparis:${s.satir}`)], [[{ adet: 4 }], 6]);
    await dengeli(s, 10);
    await tamam(geriAl(k));
    await tamam(istek('POST', `/sevkiyat/isler/${isId}/iptal-et`));
    const acik = await o().sahip.sorgu<{ adet: number }>(
      'SELECT adet::float AS adet FROM sevkiyat_bekleyen WHERE satis_siparis_satiri_id = $1 AND is_id IS NULL AND kaldirildi IS NULL', [s.satir]);
    assert.deepEqual([acik, await hazir(`siparis:${s.satir}`)], [[{ adet: 4 }], 6]);
    await dengeli(s, 10);
  });

  test('S14, S20: Böl sipariş kaydında iki parçayı da aynı satıra bağlı bırakır; adette tam sayı, öteki birimde üç ondalık; elle kalem bölünmez', async () => {
    const m = await malzeme();
    await giris(m, '10');
    const s = await siparis(m, 10, { takvim: [10] });
    const b = await birak(`takvim:${s.takvim[0]!}`, 'biz');
    const k = b.govde.kalemIdleri[0]!;
    const bol = (id: number, adet: string) => istek<Hata & { yeniId: number }>('POST', `/sevkiyat/bekleyenler/${id}/bol`, { adet });
    for (const adet of ['2.5', '10', '0']) assert.ok([400, 409, 422].includes((await bol(k, adet)).durum), adet);
    const r = await bol(k, '4');
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    const satirlar = await o().sahip.sorgu(
      `SELECT adet::float AS adet, satis_siparis_satiri_id AS satir, satis_takvim_id AS takvim, firma_id AS firma, ust_bekleyen_id AS ust, tasima, serbest_zamani IS NOT NULL AS serbest
         FROM sevkiyat_bekleyen WHERE id = ANY($1::int[]) ORDER BY adet`, [[k, r.govde.yeniId]]);
    const ortak = { satir: s.satir, takvim: s.takvim[0], firma: firmaId, ust: null, tasima: 'biz', serbest: true };
    assert.deepEqual(satirlar, [{ adet: 4, ...ortak }, { adet: 6, ...ortak }]);
    assert.deepEqual([await hazir(`takvim:${s.takvim[0]!}`), await acikIstek(s.satir)], [0, 10]);

    const kg = await malzeme('kg');
    await giris(kg, '10');
    const s2 = await siparis(kg, 10);
    const k2 = (await birak(`siparis:${s2.satir}`, 'biz')).govde.kalemIdleri[0]!;
    assert.notEqual((await bol(k2, '0.0005')).durum, 200);
    await tamam(bol(k2, '2.125'));

    const elle = await tek("INSERT INTO sevkiyat_bekleyen (kaynak, yon, firma_id, malzeme_no, adet, aciklama, elle_turu) VALUES ('elle', 'gidis', $1, $2, 10, 'Deneme', 'diger') RETURNING id", [firmaId, m]);
    assert.notEqual((await bol(elle, '4')).durum, 200, 'S13');
  });

  test('birimi adede çevrilen kartın kesirli kalemi bütünüyle çıkar, kesirli bölünmez', async () => {
    const m = await malzeme('kg');
    await giris(m, '5');
    const s = await siparis(m, 2.5);
    const k = await depoya(`siparis:${s.satir}`);
    await o().sahip.sorgu(`UPDATE malzeme_katalog_karti SET kayit = jsonb_set(kayit, '{com,birim}', '"adet"') WHERE no = $1`, [m]);
    assert.equal((await cikis(k, 1.5)).durum, 400);
    await tamam(cikis(k, 2.5));
    assert.deepEqual([await stok(m), await kalem(k)], [2.5, [2.5, true]]);
  });

  test('S13, S17: elle kalem kısmi çıkmaz; stokta izlenmeyen hizmet kaleminde yazılan miktar kaleme yazılır', async () => {
    sayac += 1;
    const hizmet = (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, hizmet_yonu, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'hizmet', 'verilen', 'ORN-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`ornkc-${sayac}`, sayac, JSON.stringify({ id: `ornkc-${sayac}`, com: { ad: 'Deneme hizmet', birim: 'adet' } }), yoneticiId]))!.no;
    const s = await siparis(hizmet, 10);
    const k = await depoya(`siparis:${s.satir}`);
    assert.equal((await cikis(k, 1.5)).durum, 400);
    await tamam(cikis(k, 4));
    assert.deepEqual([await kalem(k), await hazir(`siparis:${s.satir}`)], [[4, true], 6]);
    await tamam(geriAl(k));
    await dengeli(s, 10);

    const m = await malzeme();
    const elle = await tek(
      `INSERT INTO sevkiyat_bekleyen (kaynak, yon, firma_id, malzeme_no, adet, aciklama, elle_turu, serbest_zamani, tasima, son_yazan_kisi_id, son_yazan_yer, son_yazan_zamani)
       VALUES ('elle', 'gidis', $1, $2, 10, 'Deneme', 'diger', now(), 'firma', $3, 'sevkiyat', now()) RETURNING id`, [firmaId, m, yoneticiId]);
    const r = await cikis(elle, 4);
    assert.deepEqual([r.durum, r.govde.mesaj], [409, 'Bu kalem bölünmez; 10 adedin hepsi çıkar.']);
  });

  test('E1: aynı istek kimliğiyle gelen ikinci çıkış tek harekettir', async () => {
    const m = await malzeme();
    await giris(m, '10');
    const s = await siparis(m, 10);
    const k = await depoya(`siparis:${s.satir}`);
    const kimlik = randomUUID();
    const a = await cikis(k, 4, kimlik);
    const b = await cikis(k, 4, kimlik);
    assert.deepEqual([a.durum, b.durum, b.govde.hareketIdler], [200, 200, a.govde.hareketIdler]);
    assert.deepEqual([await stok(m), await sevkCikisi(m)], [6, 4]);
  });

  test('E5, E6, E7, E10: iki lottan düşen çıkış iki lota döner; elle iptal edilen kalan açılmaz; satın alınan kalemde istek oluşmaz; öteki satır etkilenmez', async () => {
    const m = await malzeme();
    const lot = async (no: string) => tek("INSERT INTO stok_parti (malzeme_id, tedarikci_parti_no, acan_kisi_id, lot_no) VALUES ($1, $2, $3, $4) RETURNING id", [m, `ORN-TP-${no}`, yoneticiId, `ORN-LOT-${no}`]);
    const [l1, l2] = [await lot('K1'), await lot('K2')];
    await giris(m, '3', l1);
    await giris(m, '7', l2);
    const bakiye = () => o().sahip.sorgu<{ p: number; m: number }>('SELECT parti_id AS p, miktar::float AS m FROM stok_bakiye WHERE malzeme_id = $1 AND miktar <> 0 ORDER BY parti_id', [m]);
    const once = await bakiye();
    const s = await siparis(m, 10);
    const k = await depoya(`siparis:${s.satir}`);
    const c = await cikis(k, 4);
    assert.equal(c.govde.hareketIdler.length, 2, JSON.stringify(c.govde));
    // E6: depo kalan 6'nın ayırmasını iptal eder; geri almada yalnız çıkan 4 ayrılır.
    const acik = (await o().sahip.tek<{ id: number; surum: number }>("SELECT id, surum FROM stok_ayirma_istegi WHERE siparis_satiri_id = $1 AND durum = 'bekliyor'", [s.satir]))!;
    await tamam(istek('POST', `/stok/ayirma-istekleri/${acik.id}/iptal`, { surum: acik.surum, neden: 'Deneme' }));
    await tamam(geriAl(k));
    assert.deepEqual([await bakiye(), await istekler(s.satir)], [once, [[4, 'ayrildi']]]);

    const m2 = await malzeme();
    await giris(m2, '10');
    const s2 = await siparis(m2, 10, { karsilama: 'satin-al' });
    const k2 = await depoya(`siparis:${s2.satir}`);
    await tamam(cikis(k2, 4));
    assert.equal(await hazir(`siparis:${s2.satir}`), 6);
    await tamam(geriAl(k2));
    assert.deepEqual([await stok(m2), await istekler(s2.satir)], [10, []]);

    const m3 = await malzeme();
    await giris(m3, '20');
    const s3 = await siparis(m3, 10, { ikinci: 5 });
    await tamam(cikis(await depoya(`siparis:${s3.satir}`), 4));
    assert.deepEqual([await hazir(`siparis:${s3.ikinci}`), await istekler(s3.ikinci), await istekler(s3.satir)], [5, [[5, 'bekliyor']], [[6, 'bekliyor'], [4, 'teslim']]]);
  });

  test('S16: siparişi aşan kısmi çıkışta fazla, çıkan miktarla sorulur', async () => {
    const m = await malzeme();
    await giris(m, '20');
    const s = await siparis(m, 10);
    const k = await depoya(`siparis:${s.satir}`);
    await o().sahip.sorgu('UPDATE siparisler_siparis_satiri SET miktar = 3 WHERE id = $1', [s.satir]);
    const r = await istek<Hata & { ayrinti?: { fazlaSevk: { fazla: number }[] } }>('POST', `/stok/depo-sevk/${k}/cikis`, { adet: 4 });
    assert.equal(r.durum, 409, JSON.stringify(r.govde));
    assert.equal(r.govde.kod, 'ONAY_GEREKLI');
    assert.equal(Number(r.govde.ayrinti?.fazlaSevk[0]?.fazla), 1);
    assert.deepEqual([await stok(m), await kalem(k)], [20, [10, false]]);
    await tamam(cikis(k, 3));
  });

  test('S12 ve eşzamanlılık 1-4: aynı anda gelen komutlardan sonra toplam ve tek açık istek doğrudur', async () => {
    const ikisi = async (a: Promise<{ durum: number; govde: unknown }>, b: Promise<{ durum: number; govde: unknown }>): Promise<number[]> => {
      const r = await Promise.all([a, b]);
      for (const x of r) assert.ok(x.durum < 500, JSON.stringify(x.govde));
      return r.map((x) => x.durum);
    };
    for (let tur = 0; tur < 5; tur += 1) {
      const m = await malzeme();
      await giris(m, '10');
      const s = await siparis(m, 10);
      const k1 = await depoya(`siparis:${s.satir}`);
      assert.deepEqual((await ikisi(cikis(k1, 4), cikis(k1, 6))).sort(), [200, 409], 'S12');
      const [cikan] = await kalem(k1);
      assert.deepEqual([await stok(m), await acikIstek(s.satir)], [10 - cikan, 10 - cikan]);
      // 4: kalanı iki kişi aynı anda bırakır.
      const b = await Promise.all([birak(`siparis:${s.satir}`), birak(`siparis:${s.satir}`)]);
      assert.deepEqual(b.map((x) => x.durum).sort(), [200, 409]);
      const k2 = b.find((x) => x.durum === 200)!.govde.kalemIdleri[0]!;
      // 3: birinin geri alınması ile ötekinin çıkışı.
      assert.deepEqual(await ikisi(geriAl(k1), cikis(k2)), [200, 200]);
      assert.deepEqual([await stok(m), await acikIstek(s.satir), await teslimIstek(s.satir)], [cikan, cikan, 10 - cikan]);
      await dengeli(s, 10);
      // 2: kısmi çıkış ile onayın geri alınması.
      const [c] = await ikisi(cikis(k1, 1), siparisKomutu(s.id, 'onay-geri-al'));
      assert.equal(await acikIstek(s.satir), 0, `çıkış ${String(c)}: onaysız siparişte açık ayırma kalmaz`);
      await tamam(siparisKomutu(s.id, 'onayla'));
      assert.equal(await acikIstek(s.satir), c === 200 ? cikan - 1 : cikan);
    }
    // 1: Böl ile kısmi çıkış aynı kalemde.
    const m = await malzeme();
    await giris(m, '10');
    const s = await siparis(m, 10);
    const k = await depoya(`siparis:${s.satir}`);
    await ikisi(cikis(k, 4), istek('POST', `/sevkiyat/bekleyenler/${k}/bol`, { adet: '7' }));
    await dengeli(s, 10);
  });
});
