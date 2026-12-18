import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { SiparisAyrintisi, SiparisDonusumCevabi, TeklifAyrintisi } from '#paylasilan/sozlesme/siparisler.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';

const PAROLA = 'dogru-parola-1';

// 4612 a (D3): sipariş kaydında müşteri projesi açılır; tekliften dönüşte aynı proje sürer; onayda emir kalemin projesiyle açılır.
describe('siparisler sipariş projesi (gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let cerez = '';
  let yy = '';
  let kisiId = 0;
  let sayac = 0;
  let musteri = 0;
  let baska = 0;
  const vt = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const gonder = (yol: string, govde: unknown): Promise<LightMyRequestResponse> =>
    app.inject({ method: 'POST', url: `/api${yol}`, payload: govde as object, headers: { cookie: cerez, 'istek-kimligi': randomUUID() } });
  const oku = (yol: string): Promise<LightMyRequestResponse> => app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: cerez } });
  async function firmaAc(ad: string, kisaltma: string): Promise<number> {
    const c = await gonder('/musteri-tedarikci/firmalar/ekle', { ad, tur: 'musteri', kisaltma });
    assert.equal(c.statusCode, 200, c.body);
    return c.json<{ firma: { id: number } }>().firma.id;
  }
  async function mamul(): Promise<number> {
    sayac += 1;
    return (await vt().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'mamul', 'ORN-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`orn-sp-${String(sayac)}`, sayac, JSON.stringify({ id: `orn-sp-${String(sayac)}`, com: { ad: 'Deneme mamul' } }), kisiId]))!.no;
  }
  const kalem = (malzemeNo: number, ek: Record<string, unknown> = {}) => ({ malzemeNo, miktar: '5', birimFiyat: '10', termin: null, aciklama: null, ...ek });
  const govde = (satirlar: unknown[], ek: Record<string, unknown> = {}) => ({
    firmaId: musteri, musteriSiparisNo: null, siparisTarihi: '2026-12-18', termin: '2027-01-30', kdvOrani: '20', odemeKosulu: null, aciklama: null, satirlar, ...ek,
  });
  async function siparisAc(satirlar: unknown[], ek: Record<string, unknown> = {}): Promise<SiparisAyrintisi> {
    const c = await gonder('/siparisler/ekle', govde(satirlar, ek));
    assert.equal(c.statusCode, 200, c.body);
    return c.json<SiparisAyrintisi>();
  }
  const guncelGovde = (s: SiparisAyrintisi, ek: Record<string, unknown> = {}, kalemEki: (i: number) => Record<string, unknown> = () => ({})) => ({
    ...govde(s.satirlar.map((k, i) => ({ ...kalem(k.malzemeNo), id: k.id, projeId: k.proje?.id ?? null, ...kalemEki(i) }))),
    firmaId: s.firmaId, surum: s.surum, projeId: s.proje?.id ?? null, ...ek,
  });
  const projeSayisi = async (): Promise<number> => (await vt().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM projeler_proje'))!.n;
  const baglar = async (siparisId: number) => (await vt().sahip.sorgu<{ proje_id: number; ana: boolean }>(
    'SELECT proje_id, ana FROM projeler_proje_siparis WHERE siparis_id = $1 ORDER BY proje_id', [siparisId])).map((r) => [r.proje_id, r.ana]);
  const proje = async (id: number) => vt().sahip.tek<{ kod: string; ad: string; kategori: string; firma_id: number; siparis_id: number | null; arsiv: boolean }>(
    'SELECT kod, ad, kategori, firma_id, siparis_id, arsiv FROM projeler_proje WHERE id = $1', [id]);
  const emirProjeleri = async (satirlar: readonly number[]) => (await vt().sahip.sorgu<{ satir: number; proje: number | null }>(
    'SELECT siparis_satiri_id AS satir, proje_id AS proje FROM uretim_emri WHERE siparis_satiri_id = ANY($1::int[]) ORDER BY siparis_satiri_id, id', [[...satirlar]]))
    .map((r) => [r.satir, r.proje]);

  before(async () => {
    ortam = await testVeritabaniKur('siparisprojesi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'sp-yon', parola: PAROLA }));
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'sp-yon', parola: PAROLA } });
    cerez = String(g.headers['set-cookie']).split(';')[0] ?? '';
    yy = (await ortam.vt.tek<{ yy: string }>("SELECT to_char(now() AT TIME ZONE 'Europe/Istanbul', 'YY') AS yy"))?.yy ?? '';
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-', 0) ON CONFLICT (onek) DO NOTHING");
    musteri = await firmaAc('Deneme Siparis Musteri', 'SPA');
    baska = await firmaAc('Deneme Siparis Baska', 'SPB');
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('kayıtta müşteri projesi açılır (adı müşteri sipariş no, yoksa sipariş no); kalemler onda; ayrı proje kalemi kendi projesinde; taslakta bağ ana değil, onayda ana olur', async () => {
    const m = await mamul();
    const s = await siparisAc([kalem(m), kalem(m, { ayriProje: true })]);
    assert.ok(s.proje !== null && s.proje !== undefined);
    assert.equal(s.proje.kod, `${yy}-SPA-001`);
    const p = await proje(s.proje.id);
    assert.deepEqual([p?.ad, p?.kategori, p?.firma_id, p?.siparis_id], [s.no, 'PRJ', musteri, null]);
    const ayri = s.satirlar[1]?.proje;
    assert.ok(ayri !== null && ayri !== undefined && ayri.id !== s.proje.id);
    assert.equal(s.satirlar[0]?.proje?.id, s.proje.id);
    assert.equal(ayri.kod, `${yy}-SPA-002`);
    assert.deepEqual(await baglar(s.id), [[s.proje.id, false], [ayri.id, false]]);
    const o = await gonder(`/siparisler/${s.id}/onayla`, { surum: s.surum });
    assert.equal(o.statusCode, 200, o.body);
    assert.deepEqual(await baglar(s.id), [[s.proje.id, true], [ayri.id, true]]);
    assert.deepEqual([(await proje(s.proje.id))?.siparis_id, (await proje(ayri.id))?.siparis_id], [s.id, s.id]);
    const adli = await siparisAc([kalem(m)], { musteriSiparisNo: 'ORN-MS-1' });
    assert.equal((await proje(adli.proje!.id))?.ad, 'ORN-MS-1');
    const verilen = await siparisAc([kalem(m)], { projeAdi: 'Deneme hat siparişi' });
    assert.equal(verilen.proje?.ad, 'Deneme hat siparişi');
  });

  test('var olan proje seçilir; başka müşterinin projesi reddedilir ve kayıt bırakmaz; düzenlemede kalem başka projeye geçer, bırakılan bağsız proje arşive gider', async () => {
    const m = await mamul();
    const ilk = await siparisAc([kalem(m)]);
    const ikinci = await siparisAc([kalem(m)], { projeId: ilk.proje!.id });
    assert.equal(ikinci.proje?.id, ilk.proje?.id);
    assert.deepEqual(await baglar(ikinci.id), [[ilk.proje!.id, false]], 'ikinci sipariş aynı projeye ana olmadan bağlanır');
    const baskasi = await gonder('/siparisler/ekle', govde([kalem(m)], { firmaId: baska }));
    assert.equal(baskasi.statusCode, 200, baskasi.body);
    const once = await projeSayisi();
    const ret = await gonder('/siparisler/ekle', govde([kalem(m)], { projeId: baskasi.json<SiparisAyrintisi>().proje!.id }));
    assert.deepEqual([ret.statusCode, ret.json().mesaj], [400, 'Proje bu müşterinin değil.']);
    assert.equal(await projeSayisi(), once);
    // Kalem ayrı projeye alınır, sonra başlığın projesine döner: ayrı proje bağsız kaldığı için arşive gider.
    let s = await siparisAc([kalem(m), kalem(m)]);
    let c = await gonder(`/siparisler/${s.id}/guncelle`, guncelGovde(s, {}, (i) => (i === 1 ? { projeId: null, ayriProje: true } : {})));
    assert.equal(c.statusCode, 200, c.body);
    s = c.json<SiparisAyrintisi>();
    const ayri = s.satirlar[1]!.proje!.id;
    assert.notEqual(ayri, s.proje!.id);
    c = await gonder(`/siparisler/${s.id}/guncelle`, guncelGovde(s, {}, (i) => (i === 1 ? { projeId: s.proje!.id } : {})));
    assert.equal(c.statusCode, 200, c.body);
    s = c.json<SiparisAyrintisi>();
    assert.deepEqual(s.satirlar.map((k) => k.proje?.id), [s.proje!.id, s.proje!.id]);
    assert.deepEqual([(await proje(ayri))?.arsiv, await baglar(s.id)], [true, [[s.proje!.id, false]]]);
    // Risk D3 not 1: bu akışın yazmadığı (Projeler'den elle eklenmiş) bağ düzenlemede kalkmaz.
    const elle = (await vt().sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id, kategori, firma_id) VALUES ('ORN-ELLE-1', 'Deneme elle', $1, 'PRJ', $2) RETURNING id", [kisiId, musteri]))!.id;
    await vt().sahip.sorgu('INSERT INTO projeler_proje_siparis (proje_id, siparis_id, ekleyen_id) VALUES ($1, $2, $3)', [elle, s.id, kisiId]);
    c = await gonder(`/siparisler/${s.id}/guncelle`, guncelGovde(s, { projeAdi: 'Deneme ad' }));
    assert.equal(c.statusCode, 200, c.body);
    assert.deepEqual(await baglar(s.id), [[s.proje!.id, false], [elle, false]]);
  });

  test('tekliften dönüşte teklifin başlık ve kalem projeleri sürer; yeni proje açılmaz; sipariş projelere bağlanır', async () => {
    const m = await mamul();
    const tc = await gonder('/siparisler/teklifler/ekle', {
      firmaId: musteri, baslik: 'Deneme dönüşüm talebi', istenenTarih: null, aciklama: null,
      satirlar: [{ malzemeNo: m, tanim: 'Deneme A', miktar: '10' }, { malzemeNo: m, tanim: 'Deneme B', miktar: '5', ayriProje: true }],
    });
    assert.equal(tc.statusCode, 200, tc.body);
    let t = tc.json<TeklifAyrintisi>();
    const komut = async (yol: string, ek: Record<string, unknown>) => {
      const c = await gonder(`/siparisler/teklifler/${t.id}/${yol}`, { surum: t.surum, ...ek });
      assert.equal(c.statusCode, 200, c.body);
      return c.json<TeklifAyrintisi>();
    };
    t = await komut('surum-ver', { fiyatlar: t.satirlar.map((x) => ({ satirId: x.id, birimFiyat: '10' })), kdvOrani: '20' });
    t = await komut('kabul', { surumNo: 1 });
    const once = await projeSayisi();
    const d = await gonder(`/siparisler/teklifler/${t.id}/siparise-donustur`, { surum: t.surum, siparisTarihi: '2026-12-18', termin: '2027-01-30', kdvOrani: '20', musteriSiparisNo: null });
    assert.equal(d.statusCode, 200, d.body);
    const s = (await oku(`/siparisler/${d.json<SiparisDonusumCevabi>().siparisId}`)).json<SiparisAyrintisi>();
    assert.equal(s.proje?.id, t.proje?.id);
    assert.deepEqual(s.satirlar.map((k) => k.proje?.id), t.satirlar.map((k) => k.proje?.id));
    assert.equal(await projeSayisi(), once);
    assert.deepEqual(await baglar(s.id), [[t.proje!.id, false], [t.satirlar[1]!.proje!.id, false]]);
  });

  test('onayda yeni proje açılmaz; emir kalemin projesiyle açılır; emre bağlı kalemin projesi değişmez (Durdur), projesi verilmezse kayıtlı kalır', async () => {
    const m = await mamul();
    let s = await siparisAc([kalem(m), kalem(m, { ayriProje: true })]);
    const [k1, k2] = [s.satirlar[0]!, s.satirlar[1]!];
    const once = await projeSayisi();
    const o = await gonder(`/siparisler/${s.id}/onayla`, { surum: s.surum });
    assert.equal(o.statusCode, 200, o.body);
    assert.equal(await projeSayisi(), once);
    assert.deepEqual(await emirProjeleri([k1.id, k2.id]), [[k1.id, s.proje!.id], [k2.id, k2.proje!.id]]);
    // Emir dokunulmuş sayılsın (siparişten açılmamış): onay geri alınınca kalemde bağlı kalır.
    await vt().sahip.sorgu('UPDATE uretim_emri SET acilis_kaynagi = NULL WHERE siparis_satiri_id = $1', [k2.id]);
    s = o.json<SiparisAyrintisi>();
    const g = await gonder(`/siparisler/${s.id}/onay-geri-al`, { surum: s.surum, neden: 'Deneme geri alma' });
    assert.equal(g.statusCode, 200, g.body);
    s = g.json<SiparisAyrintisi>();
    const ret = await gonder(`/siparisler/${s.id}/guncelle`, guncelGovde(s, {}, (i) => (i === 1 ? { projeId: s.proje!.id } : {})));
    assert.deepEqual([ret.statusCode, ret.json().mesaj, ret.json().alan], [400, 'Üretim emrine bağlı kalemin projesi değişmez.', 'satirlar.1.projeId']);
    const bos = await gonder(`/siparisler/${s.id}/guncelle`, guncelGovde(s, {}, (i) => (i === 1 ? { projeId: null } : {})));
    assert.equal(bos.statusCode, 200, bos.body);
    assert.equal(bos.json<SiparisAyrintisi>().satirlar[1]?.proje?.id, k2.proje!.id);
    // Risk D3 not 3: emre bağlı kalemi olan siparişin müşterisi değişmez (kalem eski müşterinin projesinde kalırdı).
    const s2 = bos.json<SiparisAyrintisi>();
    const musteriRet = await gonder(`/siparisler/${s.id}/guncelle`, { ...guncelGovde(s2, {}, () => ({ projeId: null })), firmaId: baska, projeId: null });
    assert.deepEqual([musteriRet.statusCode, musteriRet.json().mesaj, musteriRet.json().alan], [400, 'Üretim emrine bağlı kalemi olan siparişin müşterisi değişmez.', 'firmaId']);
  });

  test('D3c Sonuç: projenin bütün siparişleri iptalse "Sipariş iptal" ve siparişin numarası; biri açıkken değil', async () => {
    const m = await mamul();
    const s = await siparisAc([kalem(m)]);
    const p = s.proje!.id;
    const sonuc = async () => (await oku(`/projeler/${String(p)}`)).json<{ sonuc: { metin: string; teklifNo: string } | null }>().sonuc;
    assert.equal(await sonuc(), null);
    const ikinci = await siparisAc([kalem(m)], { projeId: p });
    const iptal = async (x: SiparisAyrintisi) => {
      const c = await gonder(`/siparisler/${String(x.id)}/iptal`, { surum: x.surum, neden: 'Deneme iptal' });
      assert.equal(c.statusCode, 200, c.body);
    };
    await iptal(s);
    assert.equal(await sonuc(), null, 'ikinci sipariş açık');
    await iptal(ikinci);
    assert.deepEqual(await sonuc(), { metin: 'Sipariş iptal', teklifNo: ikinci.no });
  });
});
