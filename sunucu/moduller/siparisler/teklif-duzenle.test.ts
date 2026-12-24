import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Proje } from '#paylasilan/sozlesme/projeler.ts';
import type { SiparisAyrintisi, SiparisBirimleriCevabi, SiparisDonusumCevabi, TeklifAyrintisi } from '#paylasilan/sozlesme/siparisler.ts';
import { butunOlaylariVeEskiKademeleriAc } from '../bildirim/disari.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { ARSIVDE, KABUL_KALEMLERI_FARKLI, KABUL_ONAYSIZ_ESKI_SURUM } from './kurallar.ts';
import { logoyaGidecekSatisSiparisleri, logoyaGidecekSatisTeklifleri } from './logo-gonderim.ts';
import * as sorgular from './sorgular.ts';
import { kaydir } from './test-tarihi.ts';

const PAROLA = 'dogru-parola-1';

// 4687 D2: verilmiş teklif düzenlenir, sonuç yeni sürümdür; verilmiş sürümün kalemi, miktarı ve tutarı değişmez.
describe('verilmiş teklifi düzenleme (gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici = '';
  let yoneticiId = 0;
  let sayac = 0;
  let musteriId = 0;
  let a = 0;
  let b = 0;

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  async function girisYap(rolKodu: string | null): Promise<{ cerez: string; id: number }> {
    const kullaniciAdi = `duzenle-${(sayac += 1)}`;
    const id = await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      if (rolKodu !== null) {
        const rol = await db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
        const yon = await db.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
        await rolAta(db, yoneticiId, yeni, rol?.id ?? 0);
        await rolAl(db, yoneticiId, yeni, yon?.id ?? 0);
      }
      return yeni;
    });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    return { cerez: String(c.headers['set-cookie']).split(';')[0] ?? '', id };
  }
  // Onaylı matristen bağımsız: yalnız verilen işlemleri taşıyan deneme rolü.
  async function rolluGiris(islemler: string[]): Promise<{ cerez: string; id: number }> {
    const kod = `duzenle_rol_${(sayac += 1)}`;
    await o().sahip.sorgu('INSERT INTO rol (kod, ad) VALUES ($1, $1)', [kod]);
    await o().sahip.sorgu('INSERT INTO rol_islemi (rol_id, islem) SELECT (SELECT id FROM rol WHERE kod = $1), unnest($2::text[])', [kod, islemler]);
    return girisYap(kod);
  }
  const gonder = (yol: string, govde: unknown, cerez = yonetici, kimlik: string = randomUUID()): Promise<LightMyRequestResponse> =>
    app.inject({ method: 'POST', url: `/api${yol}`, payload: govde as object, headers: { cookie: cerez, 'istek-kimligi': kimlik } });
  async function oku<T>(yol: string): Promise<T> {
    const c = await app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: yonetici } });
    assert.equal(c.statusCode, 200, c.body);
    return c.json<T>();
  }
  async function komut<T = TeklifAyrintisi>(t: { id: number; surum: number }, yol: string, govde: Record<string, unknown>, beklenen = 200, cerez = yonetici): Promise<T> {
    const c = await gonder(`/siparisler/teklifler/${t.id}/${yol}`, { surum: t.surum, ...govde }, cerez);
    assert.equal(c.statusCode, beklenen, c.body);
    return c.json<T>();
  }
  async function kartAc(birim = 'adet'): Promise<number> {
    sayac += 1;
    const kimlik = `duzenle-dnm-${sayac}`;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'mamul', 'TDZ-DNM-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [kimlik, sayac, JSON.stringify({ id: kimlik, com: { ad: `Deneme mamul ${sayac}`, birim } }), yoneticiId],
    ))!.no;
  }

  interface Kalem { malzemeNo: number | null; tanim: string; miktar: string; birimFiyat?: string; [ek: string]: unknown }
  const KOSUL = { kdvOrani: '20', gecerlilik: kaydir('2026-12-31') };
  const kalemler = (): Kalem[] => [
    { malzemeNo: a, tanim: 'Deneme parça A', miktar: '40', birimFiyat: '10' }, { malzemeNo: b, tanim: 'Deneme parça B', miktar: '5', birimFiyat: '20' },
  ];
  // Sürüm 1: 40 x 10 + 5 x 20 = 500.
  async function verilmis(satirlar = kalemler(), kosul: Record<string, unknown> = {}): Promise<TeklifAyrintisi> {
    const c = await gonder('/siparisler/teklifler/ekle', {
      firmaId: musteriId, baslik: 'Deneme talebi', istenenTarih: null, aciklama: null, satirlar: satirlar.map(({ birimFiyat: _f, ...s }) => s),
    });
    assert.equal(c.statusCode, 200, c.body);
    const t = c.json<TeklifAyrintisi>();
    return komut(t, 'surum-ver', { fiyatlar: t.satirlar.map((s, i) => ({ satirId: s.id, birimFiyat: satirlar[i]?.birimFiyat })), ...KOSUL, ...kosul });
  }
  const govde = (satirlar: Kalem[], kosul: Record<string, unknown> = {}, ek: Record<string, unknown> = {}) =>
    ({ istenenTarih: null, aciklama: null, satirlar, kosullar: { ...KOSUL, ...kosul }, ...ek });
  const duzenle = (t: { id: number; surum: number }, satirlar: Kalem[], kosul: Record<string, unknown> = {}, beklenen = 200, cerez = yonetici) =>
    komut(t, 'duzenle', govde(satirlar, kosul), beklenen, cerez);
  const miktari = (miktar: string): Kalem[] => kalemler().map((k, i) => (i === 0 ? { ...k, miktar } : k));
  const kumeler = async (id: number) => (await o().sahip.sorgu<{ k: number }>(
    'SELECT kalem_kumesi AS k FROM siparisler_teklif_surumu WHERE teklif_id = $1 ORDER BY surum_no', [id])).map((r) => r.k);
  const kumeSayisi = async (id: number) => (await o().sahip.tek<{ n: number }>(
    'SELECT count(DISTINCT kalem_kumesi)::int AS n FROM siparisler_teklif_satiri WHERE teklif_id = $1', [id]))?.n;
  const logoSirasi = async (id: number) => (await o().sahip.sorgu<{ s: number }>(
    "SELECT surum_no AS s FROM siparisler_logo_gonderim WHERE tur = 'teklif' AND teklif_id = $1 ORDER BY surum_no", [id])).map((r) => r.s);
  // Reddin hiçbir iz bırakmadığını göstermek için teklifin bütün kayıtları.
  const dokum = (id: number) => o().sahip.tek<{ d: unknown }>(
    `SELECT jsonb_build_object(
       'teklif', (SELECT to_jsonb(t) FROM siparisler_teklif t WHERE t.id = $1),
       'satir', (SELECT jsonb_agg(to_jsonb(r) ORDER BY r.id) FROM siparisler_teklif_satiri r WHERE r.teklif_id = $1),
       'surum', (SELECT jsonb_agg(to_jsonb(v) ORDER BY v.id) FROM siparisler_teklif_surumu v WHERE v.teklif_id = $1),
       'fiyat', (SELECT jsonb_agg(to_jsonb(f) ORDER BY f.surum_id, f.satir_id) FROM siparisler_teklif_fiyati f JOIN siparisler_teklif_surumu v ON v.id = f.surum_id WHERE v.teklif_id = $1),
       'logo', (SELECT jsonb_agg(to_jsonb(g) ORDER BY g.id) FROM siparisler_logo_gonderim g WHERE g.teklif_id = $1),
       'proje', (SELECT count(*) FROM projeler_proje), 'numara', (SELECT count(*) FROM siparisler_teklif)) AS d`, [id]);
  // Verilmiş sürüm ve formu: düzenlemeden önce ve sonra birebir aynı olmalı.
  const surumKaydi = async (t: TeklifAyrintisi, surumNo: number) => {
    const y = await oku<TeklifAyrintisi>(`/siparisler/teklifler/${t.id}`);
    const v = y.surumler.find((x) => x.surumNo === surumNo);
    const satir = new Map([...y.satirlar, ...(y.eskiSatirlar ?? [])].map((s) => [s.id, s]));
    return { v, kalem: v?.fiyatlar.map((f) => satir.get(f.satirId)), form: await o().vt.tx((db) => sorgular.teklifFormuToplamlari(db, t.id, surumNo, '20')) };
  };
  const donusum = { siparisTarihi: kaydir('2026-10-19'), termin: kaydir('2026-11-20'), kdvOrani: '20', musteriSiparisNo: null };
  const siparisi = (id: number) => oku<SiparisAyrintisi>(`/siparisler/${id}`);

  before(async () => {
    ortam = await testVeritabaniKur('siparisler_duzenle');
    await ortam.vt.tx((db) => butunOlaylariVeEskiKademeleriAc(db, null));
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const y = await girisYap(null);
    yonetici = y.cerez;
    yoneticiId = y.id;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('TDZ-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    [a, b] = [await kartAc(), await kartAc()];
    const f = await gonder('/musteri-tedarikci/firmalar/ekle', { ad: 'Deneme Firma TDZ', tur: 'musteri', kisaltma: 'TDZ' });
    assert.equal(f.statusCode, 200, f.body);
    musteriId = f.json<{ firma: { id: number } }>().firma.id;
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('T11, T14: miktar değişince yeni sürüm yeni kalemlerle verilir; önceki sürümler kalemi, tutarı ve formuyla aynı kalır; geri dönülen miktar da yeni kayıttır', async () => {
    const t = await verilmis();
    const s1 = await surumKaydi(t, 1);
    const iki = await duzenle(t, miktari('60'));
    assert.deepEqual([iki.durum, iki.sonSurumNo, iki.surumler.map((v) => v.toplam)], ['verildi', 2, ['500.00', '700.00']]);
    assert.deepEqual(iki.satirlar.map((s) => s.miktar), ['60.000', '5.000']);
    assert.deepEqual(iki.eskiSatirlar?.map((s) => [s.id, s.miktar]), t.satirlar.map((s) => [s.id, s.miktar]));
    assert.deepEqual(await surumKaydi(t, 1), s1);
    const s2 = await surumKaydi(t, 2);
    const uc = await duzenle(iki, miktari('40'));
    assert.deepEqual([await kumeler(t.id), uc.surumler.map((v) => v.toplam)], [[1, 2, 3], ['500.00', '700.00', '500.00']]);
    assert.deepEqual([await surumKaydi(t, 1), await surumKaydi(t, 2)], [s1, s2]);
    assert.deepEqual(await logoSirasi(t.id), [1, 2, 3]);
  });

  test('T12: yalnız fiyat, yalnız koşul ya da hiçbir şey değişmediyse sürüm var olan kalemlere bağlanır', async () => {
    let t = await verilmis();
    const idler = t.satirlar.map((s) => s.id);
    t = await duzenle(t, kalemler().map((k) => ({ ...k, birimFiyat: '9' })));
    t = await duzenle(t, kalemler().map((k) => ({ ...k, birimFiyat: '9' })), { odemeKosulu: '45 gün', aciklama: 'Deneme notu' });
    t = await duzenle(t, kalemler().map((k) => ({ ...k, birimFiyat: '9', miktar: `${k.miktar}.000` })), { odemeKosulu: '45 gün' });
    assert.deepEqual([await kumeler(t.id), await kumeSayisi(t.id), t.eskiSatirlar], [[1, 1, 1, 1], 1, undefined]);
    assert.deepEqual(t.satirlar.map((s) => s.id), idler);
    assert.deepEqual(t.surumler.map((v) => [v.toplam, v.odemeKosulu, v.aciklama]), [['500.00', null, null], ['405.00', null, null], ['405.00', '45 gün', 'Deneme notu'], ['405.00', '45 gün', null]]);
  });

  test('kalem eklenir, çıkar ve sırası değişir; istenen tarih ve açıklama yazılır', async () => {
    const t = await verilmis();
    const [k1, k2] = kalemler() as [Kalem, Kalem];
    const y = await komut(t, 'duzenle', govde([k2, { malzemeNo: null, tanim: 'Deneme kartsız', miktar: '3', birimFiyat: '7' }, k1], {}, { istenenTarih: kaydir('2026-12-01'), aciklama: 'Deneme açıklama' }));
    assert.deepEqual(y.satirlar.map((s) => [s.sira, s.tanim]), [[1, 'Deneme parça B'], [2, 'Deneme kartsız'], [3, 'Deneme parça A']]);
    assert.deepEqual([y.istenenTarih, y.aciklama, y.surumler[1]?.toplam], [kaydir('2026-12-01'), 'Deneme açıklama', '521.00']);
    const z = await duzenle(y, [k1]);
    assert.deepEqual([z.satirlar.length, z.surumler[2]?.toplam, z.eskiSatirlar?.length, z.aciklama], [1, '400.00', 5, null]);
  });

  test('T15, T16: fiyatsız kalem, bilinmeyen kart, boş ve 201 kalemli gövde ile kalemler yazıldıktan sonra düşen fiyat 400 verir; hiçbir kayıt değişmez', async () => {
    const t = await verilmis();
    const once = await dokum(t.id);
    const [k1, k2] = kalemler() as [Kalem, Kalem];
    const { birimFiyat: _f, ...fiyatsiz } = k2;
    for (const satirlar of [[k1, fiyatsiz], [k1, { ...k2, malzemeNo: 999_999_999 }], [], Array.from({ length: 201 }, () => k1)]) {
      await duzenle(t, satirlar, {}, 400);
      assert.deepEqual(await dokum(t.id), once);
    }
    // Satış biriminde tam bölünmeyen fiyat, kalemler ve kalemin ayrı projesi yazıldıktan sonra anlaşılır.
    const c = await gonder('/siparisler/siparis-birimleri/ekle', { ad: 'ORN Set (12)', katsayi: '12', temelBirim: 'adet' });
    const set12 = c.json<SiparisBirimleriCevabi>().birimler.find((x) => x.ad === 'ORN Set (12)')?.id;
    const r = await komut<{ alan?: string }>(t, 'duzenle', govde([k1, { ...k2, miktar: '1000', birimFiyat: '1250', siparisBirimiId: set12, ayriProje: true }]), 400);
    assert.equal(r.alan, 'satirlar.1.birimFiyat');
    assert.deepEqual(await dokum(t.id), once);
  });

  test('T17: onay bekleyen, verilmiş ve revizyondaki teklif düzenlenir; yeni, kabul, sipariş, red ve arşivdeki reddedilir', async () => {
    const onayda = await verilmis(kalemler(), { iskontoOrani: '15' });
    assert.equal(onayda.durum, 'onay-bekliyor');
    assert.equal((await duzenle(onayda, miktari('60'))).durum, 'verildi');
    const revizyonda = await komut(await verilmis(), 'revizyon-iste', { not: 'Deneme' });
    assert.equal((await duzenle(revizyonda, miktari('60'))).durum, 'verildi');

    const ac = await gonder('/siparisler/teklifler/ekle', { firmaId: musteriId, baslik: 'Deneme yeni', satirlar: [{ malzemeNo: a, tanim: 'Deneme', miktar: '1' }] });
    const kabul = await komut(await verilmis(), 'kabul', { surumNo: 1 });
    const donen = (await komut<SiparisDonusumCevabi>(await komut(await verilmis(), 'kabul', { surumNo: 1 }), 'siparise-donustur', donusum)).teklif;
    const red = await komut(await verilmis(), 'reddet', { not: 'Deneme' });
    const arsiv = await komut(await verilmis(), 'arsivle', { neden: 'deneme', not: null });
    for (const [t, ileti] of [[ac.json<TeklifAyrintisi>(), /"yeni"; düzenlenemez/], [kabul, /"kabul edildi"; düzenlenemez/], [donen, /"siparişe dönüştü"; düzenlenemez/],
      [red, /"reddedildi"; düzenlenemez/], [arsiv, new RegExp(ARSIVDE)]] as const) {
      const once = await dokum(t.id);
      const r = await komut<{ mesaj: string }>(t, 'duzenle', govde(miktari('60')), 422);
      assert.match(r.mesaj, ileti);
      assert.deepEqual(await dokum(t.id), once);
    }
  });

  test('T18, T19: yalnız okuyan ve fiyat görmeyen 403; gövdede müşteri, konu, para birimi, firma kodu ya da plan taslağı reddedilir', async () => {
    const t = await verilmis();
    const once = await dokum(t.id);
    const okuyan = await rolluGiris(['siparisler.oku', 'siparisler.fiyat-oku']);
    const fiyatsiz = await rolluGiris(['siparisler.oku', 'siparisler.yaz']);
    for (const k of [okuyan, fiyatsiz]) await duzenle(t, miktari('60'), {}, 403, k.cerez);
    for (const ek of [{ firmaId: musteriId }, { baslik: 'Başka konu' }, { paraBirimi: 'EUR' }, { firmaKodu: 'ORN' }, { planTaslagi: null }]) {
      await komut(t, 'duzenle', govde(miktari('60'), {}, ek), 400);
    }
    assert.deepEqual(await dokum(t.id), once);
  });

  test('T20, T33: aynı anda iki düzenlemeden biri yazar, öteki 409 alır; aynı istek kimliğiyle yinelenen istek ikinci sürüm açmaz', async () => {
    const t = await verilmis();
    const yol = `/siparisler/teklifler/${t.id}/duzenle`;
    const c = await Promise.all(['60', '70'].map((m) => gonder(yol, { surum: t.surum, ...govde(miktari(m)) })));
    assert.deepEqual(c.map((x) => x.statusCode).sort(), [200, 409]);
    assert.deepEqual([await kumeler(t.id), await kumeSayisi(t.id)], [[1, 2], 2]);
    const son = await oku<TeklifAyrintisi>(`/siparisler/teklifler/${t.id}`);
    const kimlik = randomUUID();
    const tekrar = [];
    for (let i = 0; i < 2; i += 1) tekrar.push(await gonder(yol, { surum: son.surum, ...govde(miktari('80')) }, yonetici, kimlik));
    assert.deepEqual(tekrar.map((x) => x.statusCode), [200, 200]);
    assert.deepEqual(await kumeler(t.id), [1, 2, 3]);
  });

  test('T21, T22: eşikteki iskonto onaysız verilir; üstündeki onay bekler, Logo sırasına onaydan sonra girer; onaysız eski sürüm sonradan kabul edilemez', async () => {
    const mudur = await rolluGiris(['siparisler.oku', 'siparisler.fiyat-oku', 'siparisler.iskonto-onayla']);
    const bildirimler = async (id: number) => (await o().sahip.tek<{ n: number }>(
      "SELECT count(*)::int AS n FROM bildirim_kaydi WHERE kisi_id = $1 AND tur = 'siparisler.iskonto-onay-bekliyor' AND yol = $2", [mudur.id, `/siparisler/teklifler/${id}`]))?.n;
    let t = await verilmis();
    t = await duzenle(t, miktari('50'), { iskontoOrani: '10' });
    assert.deepEqual([t.durum, await logoSirasi(t.id), await bildirimler(t.id)], ['verildi', [1, 2], 0]);
    t = await duzenle(t, miktari('60'), { iskontoOrani: '10.5' });
    assert.deepEqual([t.durum, await logoSirasi(t.id), await bildirimler(t.id)], ['onay-bekliyor', [1, 2], 1]);
    t = await komut(t, 'iskonto-onayla', {}, 200, mudur.cerez);
    assert.deepEqual([t.durum, await logoSirasi(t.id)], ['verildi', [1, 2, 3]]);

    let y = await verilmis(kalemler(), { iskontoOrani: '15' });
    y = await duzenle(y, miktari('60'), { iskontoOrani: '5' });
    assert.deepEqual([y.durum, await logoSirasi(y.id)], ['verildi', [2]]);
    assert.equal((await komut<{ mesaj: string }>(y, 'kabul', { surumNo: 1 }, 422)).mesaj, KABUL_ONAYSIZ_ESKI_SURUM);
  });

  test('T23-T25: eski sürüm kabul edilince teklif o sürümün kalemlerine döner; kabulden sonraki fiyat sürümü ve geri alma da onun kalemleriyle sürer', async () => {
    const t = await duzenle(await verilmis(), miktari('60'));
    let k = await komut(t, 'kabul', { surumNo: 1 });
    const ilk = k.satirlar.map((s) => s.id);
    assert.deepEqual(k.satirlar.map((s) => s.miktar), ['40.000', '5.000']);
    k = await komut(k, 'surum-ver', { fiyatlar: ilk.map((satirId) => ({ satirId, birimFiyat: '9' })), ...KOSUL });
    assert.deepEqual([await kumeler(t.id), k.surumler[2]?.toplam], [[1, 2, 1], '405.00']);
    let g = await komut(k, 'kabul-geri-al', { not: 'Deneme' });
    assert.deepEqual(g.satirlar.map((s) => s.id), ilk);
    // Geri alındıktan sonra aynı kalemlerle düzenleme küme açmaz; değişen kalem en yeni kümeden sonraki numarayı alır.
    g = await duzenle(g, kalemler());
    g = await duzenle(g, miktari('70'));
    assert.deepEqual(await kumeler(t.id), [1, 2, 1, 1, 3]);

    const iki = await duzenle(await verilmis(), miktari('60'));
    const d = await komut<SiparisDonusumCevabi>(await komut(iki, 'kabul', { surumNo: 1 }), 'siparise-donustur', donusum);
    const s = await siparisi(d.siparisId);
    assert.deepEqual(s.satirlar.map((x) => [x.malzemeNo, x.miktar, x.birimFiyat]), [[a, '40.000', '10.0000'], [b, '5.000', '20.0000']]);
  });

  test('T26: siparişe dönmüş teklifte kalemleri farklı sürüm kabul edilmez; aynı kalemli sürüm kabul edilir ve siparişe uygulanır', async () => {
    const iki = await duzenle(await verilmis(), miktari('60'));
    const d = await komut<SiparisDonusumCevabi>(await komut(iki, 'kabul', { surumNo: 1 }), 'siparise-donustur', donusum);
    let t = d.teklif;
    const once = await dokum(t.id);
    assert.equal((await komut<{ mesaj: string }>(t, 'kabul', { surumNo: 2 }, 422)).mesaj, KABUL_KALEMLERI_FARKLI);
    assert.deepEqual(await dokum(t.id), once);
    t = await komut(t, 'surum-ver', { fiyatlar: t.satirlar.map((s) => ({ satirId: s.id, birimFiyat: '9' })), ...KOSUL });
    t = await komut(await komut(t, 'iskonto-onayla', {}), 'kabul', { surumNo: 3 });
    const s = await siparisi(d.siparisId);
    assert.equal((await gonder(`/siparisler/${d.siparisId}/onayla`, { surum: s.surum })).statusCode, 200);
    const u = await komut<SiparisDonusumCevabi>(t, 'siparise-uygula', { siparisSurum: (await siparisi(d.siparisId)).surum, surumNo: 3, gerekce: 'Deneme fiyatı' });
    assert.deepEqual((await siparisi(u.siparisId)).satirlar.map((x) => [x.miktar, x.birimFiyat]), [['40.000', '9.0000'], ['5.000', '9.0000']]);
  });

  test('T27: sipariş iptal, kabul geri alınıp düzenlenince yeni sipariş yeni kalemlerle açılır; iptal edilen sipariş aynı kalır', async () => {
    const d = await komut<SiparisDonusumCevabi>(await komut(await verilmis(), 'kabul', { surumNo: 1 }), 'siparise-donustur', donusum);
    const i = await gonder(`/siparisler/${d.siparisId}/iptal`, { surum: (await siparisi(d.siparisId)).surum, neden: 'Deneme iptal' });
    assert.equal(i.statusCode, 200, i.body);
    const iptal = await siparisi(d.siparisId);
    let t = await oku<TeklifAyrintisi>(`/siparisler/teklifler/${d.teklif.id}`);
    t = await komut(t, 'kabul-geri-al', { not: 'Deneme' });
    t = await duzenle(t, miktari('60'));
    const y = await komut<SiparisDonusumCevabi>(await komut(t, 'kabul', { surumNo: 2 }), 'siparise-donustur', donusum);
    assert.notEqual(y.siparisId, d.siparisId);
    assert.deepEqual((await siparisi(y.siparisId)).satirlar.map((x) => x.miktar), ['60.000', '5.000']);
    assert.deepEqual(await siparisi(d.siparisId), iptal);
  });

  test('T28: sürüm 1 Logo sırasında beklerken düzenlenen teklif iki belge olur, her biri kendi kalemleriyle; siparişin satırı iki kez gitmez', async () => {
    const t = await duzenle(await verilmis(), miktari('60'));
    const belgeler = (await o().vt.tx((db) => logoyaGidecekSatisTeklifleri(db, 500))).filter((x) => x.no === t.no || x.no === `${t.no}-R2`);
    assert.deepEqual(belgeler.map((x) => [x.no, x.satirlar.map((s) => s.miktar)]), [[t.no, ['40.000', '5.000']], [`${t.no}-R2`, ['60.000', '5.000']]]);
    const d = await komut<SiparisDonusumCevabi>(await komut(t, 'kabul', { surumNo: 2 }), 'siparise-donustur', donusum);
    const s = await siparisi(d.siparisId);
    assert.equal((await gonder(`/siparisler/${d.siparisId}/onayla`, { surum: s.surum })).statusCode, 200);
    await o().sahip.sorgu("UPDATE siparisler_logo_gonderim SET durum = 'gonderilmeyecek' WHERE tur = 'teklif' AND teklif_id = $1", [t.id]);
    const giden = (await o().vt.tx((db) => logoyaGidecekSatisSiparisleri(db, 500))).find((x) => x.no === s.no);
    assert.deepEqual(giden?.satirlar.map((x) => x.miktar), ['60.000', '5.000']);
  });

  test('T29: plandaki yer düzenlenen sürümle kalkar', async () => {
    const t = await verilmis();
    await o().sahip.sorgu(
      `INSERT INTO siparisler_teklif_plan_taslagi (teklif_id, surum_id, tur, durum, plan_surumu, gecerlilik, kar_orani, kalemler, kayanlar, kilitler, olusturan_id, yerlesim)
       SELECT $1, v.id, 'satis', 'aktif', 'deneme', current_date + 30, 10, '[]'::jsonb, '[]'::jsonb, '[]'::jsonb, $2, 'arkaya' FROM siparisler_teklif_surumu v WHERE v.teklif_id = $1`, [t.id, yoneticiId]);
    await duzenle(t, miktari('60'));
    assert.deepEqual(await o().sahip.sorgu('SELECT durum FROM siparisler_teklif_plan_taslagi WHERE teklif_id = $1', [t.id]), [{ durum: 'kalkti' }]);
  });

  test('T30: kalemi çıkan proje eski sürümde bağlı kaldığı için arşive gitmez; kalemler aynıyken bırakılan bağsız proje gider', async () => {
    const [k1, k2] = kalemler() as [Kalem, Kalem];
    const arsivde = async (id: number) => (await oku<Proje>(`/projeler/${id}`)).arsiv;
    const t = await verilmis([k1, { ...k2, ayriProje: true }]);
    const ayri = t.satirlar[1]!.proje!.id;
    assert.notEqual(ayri, t.proje!.id);
    const cikti = await duzenle(t, [{ ...k1, projeId: t.proje!.id }]);
    assert.deepEqual([cikti.eskiSatirlar?.[1]?.proje?.id, await arsivde(ayri)], [ayri, false]);
    // Sürüm 2 verildikten sonra da eski sürümün bağı sayılır: proje başka bir işlemde de boşta sanılıp arşive alınmaz.
    assert.equal(await o().vt.tx((db) => sorgular.projeyeBagliTeklifVarMi(db, ayri)), true);

    const y = await verilmis([k1, { ...k2, ayriProje: true }]);
    const bagsiz = y.satirlar[1]!.proje!.id;
    const d = await duzenle(y, kalemler().map((k) => ({ ...k, projeId: y.proje!.id })));
    assert.deepEqual([await kumeler(y.id), d.satirlar.map((s) => s.proje?.id), await arsivde(bagsiz)], [[1, 1], [y.proje!.id, y.proje!.id], true]);
  });

  test('projesiz eski teklif düzenlenince açılan proje teklife yazılır, ikinci düzenleme yenisini açmaz; arşivdeki projedeki kalem düzenlemeyi engellemez', async () => {
    const t = await verilmis();
    await o().sahip.sorgu('UPDATE siparisler_teklif_satiri SET proje_id = NULL WHERE teklif_id = $1', [t.id]);
    await o().sahip.sorgu('UPDATE siparisler_teklif SET proje_id = NULL WHERE id = $1', [t.id]);
    const iki = await duzenle(t, miktari('60'));
    assert.ok(iki.proje);
    assert.deepEqual(iki.satirlar.map((s) => s.proje?.id), [iki.proje.id, iki.proje.id]);
    const uc = await duzenle(iki, miktari('70'));
    assert.equal(uc.proje?.id, iki.proje.id);

    const [k1, k2] = kalemler() as [Kalem, Kalem];
    const y = await verilmis([k1, { ...k2, ayriProje: true }]);
    const ayri = y.satirlar[1]!.proje!.id;
    await o().sahip.sorgu('UPDATE projeler_proje SET arsiv = true WHERE id = $1', [ayri]);
    const d = await duzenle(y, [{ ...k1, miktar: '41' }, { ...k2, projeId: ayri }]);
    assert.deepEqual([d.sonSurumNo, d.satirlar[1]?.proje?.id], [2, ayri]);
  });

  test('koşullardaki termin tarihi yalnız yeni sürüme yazılır', async () => {
    const termin = kaydir('2026-11-20');
    const y = await duzenle(await verilmis(), kalemler(), { terminTarihi: termin });
    assert.deepEqual(y.surumler.map((v) => v.terminTarihi), [null, termin]);
  });

  test('T31: pasife alınmış satış birimi ve eskiyen kart revizyonu olan kalem aynen kalır, başka kalemin değişmesini engellemez', async () => {
    const c = await gonder('/siparisler/siparis-birimleri/ekle', { ad: 'ORN Koli (4)', katsayi: '4', temelBirim: 'adet' });
    const birim = c.json<SiparisBirimleriCevabi>().birimler.find((x) => x.ad === 'ORN Koli (4)');
    assert.ok(birim);
    const eskiKart = await kartAc();
    const satirlar = (miktar: string): Kalem[] => [
      { malzemeNo: a, tanim: 'Deneme koli', miktar: '3', birimFiyat: '8', siparisBirimiId: birim.id }, { malzemeNo: eskiKart, tanim: 'Deneme eski', miktar: '1', birimFiyat: '5' },
      { malzemeNo: b, tanim: 'Deneme parça B', miktar, birimFiyat: '20' },
    ];
    const t = await verilmis(satirlar('5'));
    const p = await gonder(`/siparisler/siparis-birimleri/${birim.id}/guncelle`, { ad: birim.ad, katsayi: '4', temelBirim: 'adet', aktif: false, surum: birim.surum });
    assert.equal(p.statusCode, 200, p.body);
    await o().sahip.sorgu("UPDATE malzeme_katalog_karti SET rev_durumu = 'eski' WHERE no = $1", [eskiKart]);
    const ayni = await duzenle(t, satirlar('5'));
    assert.deepEqual(await kumeler(t.id), [1, 1]);
    const y = await duzenle(ayni, satirlar('6'));
    assert.deepEqual([await kumeler(t.id), y.satirlar.map((s) => [s.miktar, s.siparisBirimi?.miktar ?? null])], [[1, 1, 2], [['12.000', '3.000'], ['1.000', null], ['6.000', null]]]);
    assert.deepEqual(y.surumler[2]?.fiyatlar.map((f) => [f.birimFiyat, f.birimFiyati, f.tutar]), [['2.0000', '8.0000', '24.00'], ['5.0000', null, '5.00'], ['20.0000', null, '120.00']]);
  });
});
