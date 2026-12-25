import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { SiparisAyrintisi, SiparisDonusumCevabi, TeklifAyrintisi } from '#paylasilan/sozlesme/siparisler.ts';
import { butunOlaylariVeEskiKademeleriAc } from '../bildirim/disari.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { KABUL_KALEMLERI_FARKLI } from './kurallar.ts';
import { kaydir } from './test-tarihi.ts';

const PAROLA = 'dogru-parola-1';

// 5044 D3: teklif kaleminde yazılan açıklama ve müşterinin parça kodu.
describe('teklif kaleminin açıklaması ve müşteri kodu (gerçek PostgreSQL, gerçek giriş)', () => {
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
  async function girisYap(): Promise<{ cerez: string; id: number }> {
    const kullaniciAdi = 'kalem-metni';
    const id = await o().vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme yönetici', kullaniciAdi, parola: PAROLA }));
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    return { cerez: String(c.headers['set-cookie']).split(';')[0] ?? '', id };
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
    const kimlik = `metin-dnm-${sayac}`;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'mamul', 'TKM-DNM-', $2, 'aktif', $3, $4, $4) RETURNING no`,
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
  const kumeSayisi = async (id: number) => (await o().sahip.tek<{ n: number }>(
    'SELECT count(DISTINCT kalem_kumesi)::int AS n FROM siparisler_teklif_satiri WHERE teklif_id = $1', [id]))?.n;
  // Reddin hiçbir iz bırakmadığını göstermek için teklifin bütün kayıtları.
  const dokum = (id: number) => o().sahip.tek<{ d: unknown }>(
    `SELECT jsonb_build_object(
       'teklif', (SELECT to_jsonb(t) FROM siparisler_teklif t WHERE t.id = $1),
       'satir', (SELECT jsonb_agg(to_jsonb(r) ORDER BY r.id) FROM siparisler_teklif_satiri r WHERE r.teklif_id = $1),
       'surum', (SELECT jsonb_agg(to_jsonb(v) ORDER BY v.id) FROM siparisler_teklif_surumu v WHERE v.teklif_id = $1),
       'fiyat', (SELECT jsonb_agg(to_jsonb(f) ORDER BY f.surum_id, f.satir_id) FROM siparisler_teklif_fiyati f JOIN siparisler_teklif_surumu v ON v.id = f.surum_id WHERE v.teklif_id = $1),
       'logo', (SELECT jsonb_agg(to_jsonb(g) ORDER BY g.id) FROM siparisler_logo_gonderim g WHERE g.teklif_id = $1),
       'proje', (SELECT count(*) FROM projeler_proje), 'numara', (SELECT count(*) FROM siparisler_teklif)) AS d`, [id]);
  const donusum = { siparisTarihi: kaydir('2026-10-19'), termin: kaydir('2026-11-20'), kdvOrani: '20', musteriSiparisNo: null };
  const siparisi = (id: number) => oku<SiparisAyrintisi>(`/siparisler/${id}`);

  before(async () => {
    ortam = await testVeritabaniKur('siparisler_kalem_metni');
    await ortam.vt.tx((db) => butunOlaylariVeEskiKademeleriAc(db, null));
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const y = await girisYap();
    yonetici = y.cerez;
    yoneticiId = y.id;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('TKM-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    [a, b] = [await kartAc(), await kartAc()];
    const f = await gonder('/musteri-tedarikci/firmalar/ekle', { ad: 'Deneme Firma TKM', tur: 'musteri', kisaltma: 'TKM' });
    assert.equal(f.statusCode, 200, f.body);
    musteriId = f.json<{ firma: { id: number } }>().firma.id;
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  const metinler = (t: TeklifAyrintisi) => t.satirlar.map((s) => [s.aciklama, s.musteriKodu]);
  const yazili = (): Kalem[] => { const [x, y] = kalemler(); return [{ ...x!, aciklama: ' Sert eloksal ', musteriKodu: ' ORN-MK-1 ' }, y!]; };

  test('T30: yazılan kırpılıp kaydedilir, boş metin yazılmamış sayılır; fazlası kendi alanında 400 verir', async () => {
    const t = await verilmis([yazili()[0]!, { ...yazili()[1]!, aciklama: '  ', musteriKodu: '' }]);
    assert.deepEqual(metinler(t), [['Sert eloksal', 'ORN-MK-1'], [null, null]]);
    assert.deepEqual(metinler(await oku<TeklifAyrintisi>(`/siparisler/teklifler/${t.id}`)), metinler(t));
    for (const [alan, azami] of [['aciklama', 400], ['musteriKodu', 60]] as const) {
      const c = await gonder('/siparisler/teklifler/ekle', {
        firmaId: musteriId, baslik: 'Deneme', istenenTarih: null, aciklama: null, satirlar: [{ malzemeNo: a, tanim: 'Deneme', miktar: '1', [alan]: 'x'.repeat(azami + 1) }],
      });
      assert.equal(c.statusCode, 400, c.body);
      assert.match(c.body, new RegExp(`satirlar\\.0\\.${alan}`));
    }
  });

  test('alanı hiç göndermeyen ekran yazılanı silmez ve yeni kalem kümesi açmaz; null siler; başka karta geçen kalem taşımaz', async () => {
    const t = await verilmis(yazili());
    const ayni = await duzenle(t, kalemler());
    assert.deepEqual(metinler(ayni), [['Sert eloksal', 'ORN-MK-1'], [null, null]]);
    assert.equal(await kumeSayisi(t.id), 1);
    const [x, y] = kalemler();
    const yer = await duzenle(ayni, [y!, x!]);
    assert.deepEqual(metinler(yer), [[null, null], [null, null]]);
    const silen = await duzenle(await verilmis(yazili()), [{ ...yazili()[0]!, aciklama: null }, y!]);
    assert.deepEqual(metinler(silen), [[null, 'ORN-MK-1'], [null, null]]);
  });

  test('henüz verilmemiş talep de alanı göndermeyen ekrandan kaydedilince yazılanı korur; kartsız kalem tanımıyla eşleşir', async () => {
    const satirlar = [{ malzemeNo: null, tanim: 'ORN ara parça', miktar: '2', aciklama: 'Numuneye göre', musteriKodu: 'ORN-MK-2' }];
    const bas = { firmaId: musteriId, baslik: 'Deneme', istenenTarih: null, aciklama: null };
    const c = await gonder('/siparisler/teklifler/ekle', { ...bas, satirlar });
    assert.equal(c.statusCode, 200, c.body);
    const eski = (tanim: string) => ({ ...bas, satirlar: [{ malzemeNo: null, tanim, miktar: '3' }] });
    const t = await komut(c.json<TeklifAyrintisi>(), 'guncelle', eski('ORN ara parça'));
    assert.deepEqual(metinler(t), [['Numuneye göre', 'ORN-MK-2']]);
    assert.deepEqual(metinler(await komut(t, 'guncelle', eski('ORN başka parça'))), [[null, null]]);
  });

  test('açıklaması değişen teklif yeni kalem kümesiyle verilir, önceki sürüm eski açıklamasıyla kalır; boş metin ile null fark değildir', async () => {
    const t = await verilmis(yazili());
    const [x, y] = yazili();
    const iki = await duzenle(t, [{ ...x!, aciklama: 'Doğal eloksal' }, { ...y!, aciklama: '', musteriKodu: null }]);
    assert.equal(await kumeSayisi(t.id), 2);
    assert.deepEqual(metinler(iki), [['Doğal eloksal', 'ORN-MK-1'], [null, null]]);
    assert.deepEqual(iki.eskiSatirlar?.map((s) => s.aciklama), ['Sert eloksal', null]);
    await duzenle(iki, [{ ...x!, aciklama: 'Doğal eloksal ' }, { ...y!, aciklama: null, musteriKodu: '' }]);
    assert.equal(await kumeSayisi(t.id), 2);
  });

  test('siparişe ikisi de tam geçer, müşteri kodu Logo\'nun kestiği 250 karakterin içindedir; yazılmayan kalemin açıklaması boş kalır', async () => {
    const [x, y] = kalemler();
    const [aciklama, kod] = ['ş'.repeat(400), 'K'.repeat(60)];
    const t = await verilmis([{ ...x!, aciklama, musteriKodu: kod }, y!]);
    const d = await komut<SiparisDonusumCevabi>(await komut(t, 'kabul', { surumNo: 1 }), 'siparise-donustur', donusum);
    const satirlar = (await siparisi(d.siparisId)).satirlar;
    assert.deepEqual(satirlar.map((s) => s.aciklama), [`Müşteri kodu: ${kod} · ${aciklama}`, null]);
    assert.ok(satirlar[0]?.aciklama?.slice(0, 250).includes(kod));
  });

  test('siparişe dönmüş teklifte yalnız açıklaması değişen sürüm kabul edilmez, iz bırakmaz', async () => {
    const t = await verilmis(yazili());
    const [x, y] = yazili();
    const iki = await duzenle(t, [{ ...x!, aciklama: 'Doğal eloksal' }, y!]);
    const d = await komut<SiparisDonusumCevabi>(await komut(iki, 'kabul', { surumNo: 1 }), 'siparise-donustur', donusum);
    assert.match((await siparisi(d.siparisId)).satirlar[0]?.aciklama ?? '', /Sert eloksal/);
    const once = await dokum(t.id);
    assert.equal((await komut<{ mesaj: string }>(d.teklif, 'kabul', { surumNo: 2 }, 422)).mesaj, KABUL_KALEMLERI_FARKLI);
    assert.deepEqual(await dokum(t.id), once);
  });
});
