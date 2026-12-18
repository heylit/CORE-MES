import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Proje, ProjeListesiCevabi } from '#paylasilan/sozlesme/projeler.ts';
import type { TeklifAyrintisi, TeklifProjeSecenekleriCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';

const PAROLA = 'dogru-parola-1';

// 4612 a: teklif kaydedilince müşteri projesi kendiliğinden açılır; kalem başka projeye bağlanır; silinen teklifin bağsız projesi arşive gider.
describe('siparisler teklif projesi (gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let cerez = '';
  let yy = '';
  let musteri = { id: 0, kisaltma: '' };
  let baska = { id: 0, kisaltma: '' };
  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  const gonder = (yol: string, govde: unknown): Promise<LightMyRequestResponse> =>
    app.inject({ method: 'POST', url: `/api${yol}`, payload: govde as object, headers: { cookie: cerez, 'istek-kimligi': randomUUID() } });
  const oku = (yol: string): Promise<LightMyRequestResponse> => app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: cerez } });
  async function firmaAc(ad: string, kisaltma: string): Promise<{ id: number; kisaltma: string }> {
    const c = await gonder('/musteri-tedarikci/firmalar/ekle', { ad, tur: 'musteri', kisaltma });
    assert.equal(c.statusCode, 200, c.body);
    return c.json<{ firma: { id: number; kisaltma: string } }>().firma;
  }
  const talep = (degisen: Record<string, unknown> = {}): Record<string, unknown> => ({
    firmaId: musteri.id, baslik: 'Deneme flanş talebi', istenenTarih: null, aciklama: null,
    satirlar: [{ malzemeNo: null, tanim: 'Deneme parça A', miktar: '10' }, { malzemeNo: null, tanim: 'Deneme parça B', miktar: '5' }],
    ...degisen,
  });
  async function teklifAc(degisen: Record<string, unknown> = {}): Promise<TeklifAyrintisi> {
    const c = await gonder('/siparisler/teklifler/ekle', talep(degisen));
    assert.equal(c.statusCode, 200, c.body);
    return c.json<TeklifAyrintisi>();
  }
  async function projeAc(govde: Record<string, unknown>): Promise<Proje> {
    const c = await gonder('/projeler', govde);
    assert.equal(c.statusCode, 200, c.body);
    return c.json<Proje>();
  }
  const proje = async (id: number): Promise<Proje> => (await oku(`/projeler/${id}`)).json<Proje>();

  before(async () => {
    ortam = await testVeritabaniKur('teklifprojesi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    await vt().tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'tp-yon', parola: PAROLA }));
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'tp-yon', parola: PAROLA } });
    cerez = String(g.headers['set-cookie']).split(';')[0] ?? '';
    yy = (await vt().tek<{ yy: string }>("SELECT to_char(now() AT TIME ZONE 'Europe/Istanbul', 'YY') AS yy"))?.yy ?? '';
    musteri = await firmaAc('Deneme Musteri Bir', 'TPA');
    baska = await firmaAc('Deneme Musteri Iki', 'TPB');
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('ilk kayıtta müşteri projesi açılır (adı teklif başlığı ya da verilen ad); kalemler başlığın projesine bağlanır; kod müşteri kısaltmasıyla', async () => {
    const t = await teklifAc();
    assert.ok(t.proje !== null && t.proje !== undefined);
    assert.equal(t.proje.kod, `${yy}-TPA-001`);
    assert.equal(t.proje.ad, 'Deneme flanş talebi');
    assert.deepEqual(t.satirlar.map((s) => s.proje?.id), [t.proje.id, t.proje.id]);
    const p = await proje(t.proje.id);
    assert.deepEqual([p.kategori, p.firmaId, p.siparisId, p.durum, p.arsiv], ['PRJ', musteri.id, null, 'aktif', false]);
    const adli = await teklifAc({ projeAdi: 'Deneme hat projesi' });
    assert.deepEqual([adli.proje?.kod, adli.proje?.ad], [`${yy}-TPA-002`, 'Deneme hat projesi']);
  });

  test('başlık var olan projeye bağlanır, kalem ayrı yeni projeye; seçenekler yalnız müşterinin açık müşteri projeleri', async () => {
    const var1 = await projeAc({ ad: 'Deneme süren iş', kategori: 'PRJ', firmaId: musteri.id });
    const t = await teklifAc({
      projeId: var1.id,
      satirlar: [{ malzemeNo: null, tanim: 'Deneme parça A', miktar: '10' }, { malzemeNo: null, tanim: 'Deneme parça B', miktar: '5', ayriProje: true, projeId: var1.id }],
    });
    assert.equal(t.proje?.id, var1.id);
    assert.equal(t.satirlar[0]?.proje?.id, var1.id);
    const ayri = t.satirlar[1]?.proje;
    assert.ok(ayri !== null && ayri !== undefined && ayri.id !== var1.id);
    assert.equal(ayri.ad, 'Deneme flanş talebi · Deneme parça B');
    const secenekler = (await oku(`/siparisler/teklifler/proje-secenekleri?firmaId=${musteri.id}`)).json<TeklifProjeSecenekleriCevabi>().projeler.map((p) => p.id);
    assert.ok(secenekler.includes(var1.id) && secenekler.includes(ayri.id));
    const baskasi = await projeAc({ ad: 'Deneme başka', kategori: 'PRJ', firmaId: baska.id });
    assert.equal(secenekler.includes(baskasi.id), false);
  });

  test('Risk 4: başka müşterinin, iç kategorinin, kapanmış ya da arşivdeki projesi seçilemez; ret kayıt bırakmaz', async () => {
    const baskasi = await projeAc({ ad: 'Deneme başka 2', kategori: 'PRJ', firmaId: baska.id });
    const ic = await projeAc({ ad: 'Deneme Ar-Ge', kategori: 'ARG' });
    const arsivli = await projeAc({ ad: 'Deneme arşiv', kategori: 'PRJ', firmaId: musteri.id });
    await vt().sorgu('UPDATE projeler_proje SET arsiv = true WHERE id = $1', [arsivli.id]);
    const once = await vt().tek<{ n: number }>('SELECT count(*)::int AS n FROM siparisler_teklif');
    for (const [projeId, ileti] of [[baskasi.id, 'Proje bu müşterinin değil.'], [ic.id, 'Yalnız müşteri projesi seçilir.'],
      [arsivli.id, 'Kapanmış ya da arşivdeki proje seçilemez.'], [999999, 'Proje bulunamadı.']] as const) {
      const c = await gonder('/siparisler/teklifler/ekle', talep({ projeId }));
      assert.deepEqual([c.statusCode, c.json().mesaj], [400, ileti], String(projeId));
    }
    const kalem = await gonder('/siparisler/teklifler/ekle', talep({ satirlar: [{ malzemeNo: null, tanim: 'Deneme', miktar: '1', projeId: baskasi.id }] }));
    assert.deepEqual([kalem.statusCode, kalem.json().alan], [400, 'satirlar.0.projeId']);
    assert.deepEqual(await vt().tek('SELECT count(*)::int AS n FROM siparisler_teklif'), once);
  });

  test('düzenleme: proje adı tekliften değişir; müşteri değişince yeni müşteriye proje açılır; /proje komutu başlık ve kalem projesini değiştirir', async () => {
    let t = await teklifAc();
    const ilk = t.proje!.id;
    let c = await gonder(`/siparisler/teklifler/${t.id}/guncelle`, {
      ...talep(), surum: t.surum, projeAdi: 'Deneme yeni ad', satirlar: t.satirlar.map((s) => ({ malzemeNo: null, tanim: s.tanim, miktar: s.miktar, projeId: s.proje?.id })),
    });
    assert.equal(c.statusCode, 200, c.body);
    t = c.json<TeklifAyrintisi>();
    assert.deepEqual([t.proje?.id, t.proje?.ad, (await proje(ilk)).ad], [ilk, 'Deneme yeni ad', 'Deneme yeni ad']);
    c = await gonder(`/siparisler/teklifler/${t.id}/guncelle`, { ...talep({ firmaId: baska.id }), surum: t.surum });
    assert.equal(c.statusCode, 200, c.body);
    t = c.json<TeklifAyrintisi>();
    assert.ok(t.proje !== null && t.proje !== undefined && t.proje.id !== ilk && t.proje.kod.startsWith(`${yy}-TPB-`));
    assert.equal((await proje(ilk)).arsiv, true, 'Risk D2 not 3: müşteri değişince bırakılan bağsız proje arşive gider');
    const hedef = await projeAc({ ad: 'Deneme hedef', kategori: 'PRJ', firmaId: baska.id });
    c = await gonder(`/siparisler/teklifler/${t.id}/proje`, {
      surum: t.surum, projeId: hedef.id, projeAdi: 'Deneme hedef yeni', satirlar: [{ satirId: t.satirlar[0]!.id, projeId: hedef.id }],
    });
    assert.equal(c.statusCode, 200, c.body);
    const d = c.json<TeklifAyrintisi>();
    assert.deepEqual([d.proje?.id, d.proje?.ad, d.satirlar[0]?.proje?.id, d.satirlar[1]?.proje?.id], [hedef.id, 'Deneme hedef yeni', hedef.id, t.proje.id]);
    assert.equal((await proje(t.proje.id)).arsiv, false, 'ikinci kalem hâlâ bu projede');
    c = await gonder(`/siparisler/teklifler/${t.id}/proje`, { surum: d.surum, projeId: hedef.id, projeAdi: null, satirlar: [{ satirId: t.satirlar[1]!.id, projeId: hedef.id }] });
    assert.equal(c.statusCode, 200, c.body);
    assert.equal((await proje(t.proje.id)).arsiv, true, 'Projeyi değiştir ile bırakılan bağsız proje arşive gider');
    const e = c.json<TeklifAyrintisi>();
    const yanlis = await gonder(`/siparisler/teklifler/${t.id}/proje`, { surum: e.surum, projeId: ilk, satirlar: [] });
    assert.deepEqual([yanlis.statusCode, yanlis.json().mesaj], [400, 'Proje bu müşterinin değil.']);
    assert.equal((await gonder(`/siparisler/teklifler/${t.id}/proje`, { surum: t.surum, projeId: hedef.id, satirlar: [] })).statusCode, 409, 'eski sürüm');
  });

  test('silinen teklifin bağsız projesi arşive gider; başka teklifte kullanılan proje kalır; proje silinmez', async () => {
    const t = await teklifAc();
    const p = t.proje!.id;
    const ikinci = await teklifAc({ projeId: p });
    let c = await gonder(`/siparisler/teklifler/${t.id}/sil`, { surum: t.surum });
    assert.equal(c.statusCode, 200, c.body);
    assert.equal((await proje(p)).arsiv, false, 'ikinci teklif projeyi kullanıyor');
    c = await gonder(`/siparisler/teklifler/${ikinci.id}/sil`, { surum: ikinci.surum });
    assert.equal(c.statusCode, 200, c.body);
    const son = await proje(p);
    assert.deepEqual([son.arsiv, son.durum], [true, 'aktif']);
    assert.equal((await oku(`/projeler?ara=${encodeURIComponent(son.kod)}&durum=aktif`)).json<ProjeListesiCevabi>().toplam, 0, 'arşivdeki proje listede yok');
  });

  test('silinen teklifin projesi satın alma talebine bağlıysa arşive gitmez', async () => {
    const t = await teklifAc();
    const p = t.proje!.id;
    await ortam!.sahip.sorgu(`INSERT INTO satin_alma_talep (id, no, baslik, proje_id, talep_eden_kisi_id, acan_kisi_id)
                               VALUES ($1, 'ST-DNM-1', 'Deneme', $2, (SELECT min(id) FROM kisi), (SELECT min(id) FROM kisi))`, [randomUUID(), p]);
    const c = await gonder(`/siparisler/teklifler/${t.id}/sil`, { surum: t.surum });
    assert.equal(c.statusCode, 200, c.body);
    assert.equal((await proje(p)).arsiv, false, 'bağlı talep varsa arşive gitmez');
  });

  test('Risk D2 not 1: projede görev varsa silinen teklifin projesi arşive gitmez (iç kayıt emek sayılır)', async () => {
    const t = await teklifAc();
    const p = t.proje!.id;
    const kisi = (await vt().tek<{ id: number }>("SELECT id FROM kisi WHERE kullanici_adi = 'tp-yon'"))?.id ?? null;
    const g = await gonder(`/projeler/${p}/gorevler`, {
      kilometreTasiId: null, aciklama: null, planBaslangic: '2027-01-04', planBitis: '2027-01-08', oncekiGorevId: null, asama: null, ad: 'Deneme görev',
      sorumluKisiId: kisi, yapanRolId: null, kontrolKisiId: null, kontrolRolId: null, yedekKontrolKisiId: null, yedekKontrolRolId: null, kanitZorunlu: false,
    });
    assert.equal(g.statusCode, 200, g.body);
    const c = await gonder(`/siparisler/teklifler/${t.id}/sil`, { surum: t.surum });
    assert.equal(c.statusCode, 200, c.body);
    assert.equal((await proje(p)).arsiv, false);
  });

  test('PRJ-54 Sonuç: projeye bağlı en son teklifin durumu; arşivdeki teklif iptal sayılır', async () => {
    const t = await teklifAc({ baslik: 'Deneme sonuç talebi' });
    const sonuc = async () => (await oku(`/projeler?ara=${encodeURIComponent(t.proje!.kod)}`)).json<ProjeListesiCevabi>().satirlar[0]?.sonuc;
    assert.deepEqual(await sonuc(), { metin: 'Teklif hazırlanıyor', teklifNo: t.no });
    let c = await gonder(`/siparisler/teklifler/${t.id}/surum-ver`, { surum: t.surum, iskontoOrani: '0', fiyatlar: t.satirlar.map((s) => ({ satirId: s.id, birimFiyat: '10' })) });
    assert.equal(c.statusCode, 200, c.body);
    let v = c.json<TeklifAyrintisi>();
    assert.equal((await sonuc())?.metin, 'Teklif verildi');
    c = await gonder(`/siparisler/teklifler/${t.id}/reddet`, { surum: v.surum, not: 'Deneme red' });
    assert.equal(c.statusCode, 200, c.body);
    v = c.json<TeklifAyrintisi>();
    assert.equal((await sonuc())?.metin, 'Teklif reddedildi');
    c = await gonder(`/siparisler/teklifler/${t.id}/arsivle`, { surum: v.surum, neden: 'deneme' });
    assert.equal(c.statusCode, 200, c.body);
    assert.equal((await sonuc())?.metin, 'Teklif iptal');
    assert.equal((await proje(t.proje!.id)).durum, 'aktif', 'proje kendiliğinden iptal olmaz');
  });
});
