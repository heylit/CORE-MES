import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { AcilisCevabi, Talebim, Talep, Tedarikci } from '#paylasilan/sozlesme/satin-alma.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { kablola } from '../../kablolama.ts';
import { siparisSatirlarininRezerveSecimi } from './disari.ts';
import * as sorgu from './sorgular.ts';
import { FIRMALAR_ONAYLI_BASLAR, KALITE_KATEGORISI_HERKESE } from './test-ortak.ts';

// 4680: talep kaleminin "Emre rezerve et" işareti yazılır ve satın almanın hiçbir adımında kaybolmaz. Veriler uydurmadır.
const PAROLA = 'dogru-parola-1';
type Cevap = Awaited<ReturnType<FastifyInstance['inject']>>;
describe('4680: talep kaleminde emre rezerve işareti (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  const c = { yonetici: '', sa: '', mudur: '', talep: '' };
  const kisi: Record<string, number> = {};
  let firmaA = 0;
  let firmaB = 0;
  let kartNo = 0;
  let e1 = 0;
  let e2 = 0;

  const vt = () => ortam!.vt;
  const giris = async (k: string) => {
    const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: k, parola: PAROLA } });
    assert.equal(r.statusCode, 200, r.body);
    return String(r.headers['set-cookie']).split(';')[0] ?? '';
  };
  const istek = (cerez: string, yontem: 'GET' | 'POST', url: string, payload?: unknown): Promise<Cevap> =>
    app.inject({ method: yontem, url: `/api${url}`, payload: payload as object | undefined, headers: yontem === 'POST' ? { cookie: cerez, 'istek-kimligi': randomUUID() } : { cookie: cerez } });
  const tamam = <T>(r: Cevap): T => { assert.equal(r.statusCode, 200, r.body); return r.json() as T; };
  async function rolluKisi(kullaniciAdi: string, rolKodu: string): Promise<string> {
    const rol = (await vt().tx((db) => db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu])))!;
    kisi[kullaniciAdi] = await vt().tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      const k = await rolAta(db, yoneticiId, id, rol.id);
      for (const r of k.roller) if (r.id !== rol.id) await rolAl(db, yoneticiId, id, r.id);
      return id;
    });
    return giris(kullaniciAdi);
  }
  async function emirAc(): Promise<number> {
    const n = randomUUID().slice(0, 8).toUpperCase();
    const im = await ortam!.sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`TRM${n}`, 'Deneme Merkezi']);
    const ist = await ortam!.sahip.tek<{ id: number }>('INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ($1, $2, $3, true) RETURNING id', [`TRI${n}`, 'Deneme istasyon', im!.id]);
    return (await ortam!.sahip.tek<{ id: number }>(
      "INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, durum) VALUES ('ORN-P-1', 'Deneme', 1, $1, $2, 'planli') RETURNING id", [ist!.id, yoneticiId]))!.id;
  }
  // Kalem 1 işaretli, kalem 2 işareti kaldırılmış; ikisi e1'e bağlı.
  const kalem = (ek: Record<string, unknown> = {}) => ({ malzemeNo: kartNo, miktar: '4', ...ek });
  const hizliAc = async (kalemler: unknown[], uretimEmriId: number | null = null): Promise<Talebim> =>
    tamam<Talebim>(await istek(c.talep, 'POST', '/satin-alma-talepleri/hizli-ac', { kategori: 'Kalite', id: randomUUID(), aciklama: '', uretimEmriId, kalemler }));
  const ikili = () => hizliAc([kalem(), kalem({ emreRezerve: false })], e1);
  const isaretler = async (talepId: string): Promise<boolean[]> =>
    (await ortam!.sahip.sorgu<{ r: boolean }>('SELECT emre_rezerve AS r FROM satin_alma_talep_kalemi WHERE talep_id = $1 ORDER BY sira', [talepId])).map((x) => x.r);
  const duzenle = (t: Talebim, kalemler: unknown[]) => istek(c.talep, 'POST', `/satin-alma-talepleri/${t.id}/talebimi-duzenle`, { surum: t.surum, ihtiyacTarihi: null, aciklama: '', kalemler });
  const acilistaki = async (id: string): Promise<Talep> => tamam<AcilisCevabi>(await istek(c.sa, 'GET', '/satin-alma-acilis')).talepler.find((x) => x.id === id)!;
  const govde = (t: Talep) => {
    const { no: _n, talepEdenAdi: _a, acanKisiId: _k, olusturma: _o, guncelleme: _g, ...g } = t;
    return g;
  };
  const kaydet = (cerez: string, t: Record<string, unknown> & { id: string }) => istek(cerez, 'POST', `/satin-alma-talepleri/${t.id}/kaydet`, t);
  const teklif = (firmaId: number, fiyatlar: [string, string][]) => ({
    id: randomUUID(), firmaId, tedarikciAdi: firmaId === firmaA ? 'ORN Tedarik A' : 'ORN Tedarik B', teklifTarihi: '2026-11-05', gecerlilik: null, paraBirimi: 'TRY' as const, kur: null, iskontoYuzdesi: '0',
    nakliye: '0', digerMasraf: '0', teslimSekli: '', nakliyeDahil: true, terminGun: 7, vadeGun: 30, avansYuzdesi: '0', garantiAy: null, teknikUygun: true,
    notlar: '', ilkToplam: null, revizyon: 0, fiyatlar: fiyatlar.map(([kalemId, birimFiyat]) => ({ kalemId, birimFiyat })),
  });
  const karar = (teklifId: string) =>
    ({ mod: 'tek', teklifId, bolunme: [], gerekce: '', kararVerenKisiId: kisi.satinalma!, kararTarihi: '2026-11-24', ogrenilenler: '', sabitKurlar: [], siparisler: [] });

  before(async () => {
    kablola();
    ortam = await testVeritabaniKur('sa_talep_rezerve');
    await ortam.sahip.sorgu(KALITE_KATEGORISI_HERKESE);
    await ortam.sahip.sorgu(FIRMALAR_ONAYLI_BASLAR);
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    // 4542 a: talep onayı varsayılan açıktır; bu dosya talebin doğrudan satın almaya düştüğü akışı sınar.
    await ortam.sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('satin-alma.talep-onayi', 'false', $1)", [yoneticiId]);
    c.yonetici = await giris('yonetici');
    c.sa = await rolluKisi('satinalma', 'satin_alma');
    c.mudur = await rolluKisi('mudur', 'mudur');
    c.talep = await rolluKisi('cam', 'cam');
    const firmaAc = async (ad: string): Promise<number> => {
      const f = tamam<{ firma: { id: number } }>(await istek(c.yonetici, 'POST', '/musteri-tedarikci/firmalar/ekle', { ad, tur: 'tedarikci' })).firma;
      tamam<Tedarikci>(await istek(c.sa, 'POST', '/satin-alma-tedarikcileri/kaydet', { firmaId: f.id, puan: 4, notlar: '', kategoriler: [], degerlendirmeler: [], surum: null }));
      return f.id;
    };
    firmaA = await firmaAc('ORN Tedarik A');
    firmaB = await firmaAc('ORN Tedarik B');
    tamam(await istek(c.yonetici, 'POST', '/malzeme-katalogu-ayarlari/genel/kaydet', { deger: { onayAkisi: false } }));
    tamam(await istek(c.yonetici, 'POST', '/malzeme-katalogu-kartlari/tr-kart-1/kaydet', {
      kayit: { id: 'tr-kart-1', tur: 'hammadde', fam: 'metal', grade: 'S235', form: 'cubuk', dims: { d: 20, l: 1001 }, com: { kod: 'HM-TRZ-00001', ad: 'ORN çubuk', birim: 'adet' }, onay: { durum: 'aktif' } },
      ozet: { benzersiz_anahtar: 'hammadde|talep-rezerve|tr-kart-1', mukerrer_gerekcesi: null }, surum: null,
    }));
    kartNo = (await ortam.sahip.tek<{ no: number }>("SELECT no FROM malzeme_katalog_karti WHERE kayit->'com'->>'kod' = 'HM-TRZ-00001'"))!.no;
    e1 = await emirAc();
    e2 = await emirAc();
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('açılış: gelmeyen işaret dolu; kaldırılan yazılır ve cevapta yalnız o kalemde görünür; emirsiz kalemde kaldırma yazılmaz', async () => {
    const t = await hizliAc([kalem({ uretimEmriId: e1 }), kalem({ uretimEmriId: e2, emreRezerve: false }), kalem({ emreRezerve: false })]);
    assert.deepEqual(await isaretler(t.id), [true, false, true]);
    assert.deepEqual(t.kalemler.map((k) => k.emreRezerve), [undefined, false, undefined]);
    // Emir talebin başlığından da gelebilir.
    assert.deepEqual(await isaretler((await ikili()).id), [true, false]);
  });

  test('düzenleme: gelmeyen işaret korunur, gelen yazılır, eklenen kalem işaretlidir', async () => {
    const t = await ikili();
    const [a, b] = t.kalemler.map((k) => k.id!);
    const d = tamam<Talebim>(await duzenle(t, [{ id: a, miktar: '4' }, { id: b, miktar: '5' }, kalem()]));
    assert.deepEqual(await isaretler(t.id), [true, false, true]);
    tamam(await duzenle(d, [{ id: a, miktar: '4', emreRezerve: false }, { id: b, miktar: '5', emreRezerve: true }, { id: d.kalemler[2]!.id, miktar: '4' }]));
    assert.deepEqual(await isaretler(t.id), [false, true, true]);
    const emirsiz = await hizliAc([kalem()]);
    tamam(await duzenle(emirsiz, [{ id: emirsiz.kalemler[0]!.id, miktar: '4', emreRezerve: false }]));
    assert.deepEqual(await isaretler(emirsiz.id), [true], 'emirsiz kalemde kaldırma yazılmaz');
  });

  test('güncelleme talebi eski kalemin işaretini taşır; eski talep değişmez', async () => {
    const t = await ikili();
    const istenen = tamam<Talep>(await kaydet(c.sa, { ...govde(await acilistaki(t.id)), durum: 'teklif_isteniyor' }));
    const yeni = tamam<Talebim>(await istek(c.talep, 'POST', `/satin-alma-talepleri/${t.id}/guncelleme-ac`, {
      id: randomUUID(), surum: istenen.surum, ihtiyacTarihi: null, aciklama: '', kalemler: t.kalemler.map((k) => ({ id: k.id, miktar: '6' })) }));
    assert.notEqual(yeni.id, t.id);
    assert.deepEqual([await isaretler(yeni.id), await isaretler(t.id)], [[true, false], [true, false]]);
  });

  test('satın almanın kaydı, birleştirme ve ayırma işareti korur', async () => {
    const [a, b] = [await ikili(), await ikili()];
    tamam(await kaydet(c.sa, { ...govde(await acilistaki(a.id)), baslik: 'ORN satın alma düzenledi' }));
    assert.deepEqual(await isaretler(a.id), [true, false]);
    const m = tamam<Talep>(await istek(c.sa, 'POST', '/satin-alma-talepleri/birlestir', { id: randomUUID(), talepIdleri: [a.id, b.id] }));
    assert.deepEqual(await isaretler(m.id), [true, false, true, false]);
    tamam(await istek(c.sa, 'POST', `/satin-alma-talepleri/${m.id}/ayir`, { surum: m.surum }));
    assert.deepEqual([await isaretler(a.id), await isaretler(b.id)], [[true, false], [true, false]]);
  });

  test('parçalı onay ve firmalara bölünen sipariş: ayrılan kalem ve yeni pay işareti taşır; mal kabul satırın emrini ve işaretini okur', async () => {
    const t = await hizliAc([kalem(), kalem({ emreRezerve: false }), kalem({ emreRezerve: false })], e1);
    const [k1, k2, k3] = t.kalemler.map((k) => k.id!) as [string, string, string];
    const a = teklif(firmaA, [[k1, '10'], [k2, '5'], [k3, '3']]);
    const b = teklif(firmaB, [[k1, '12'], [k2, '5'], [k3, '3']]);
    const deg = tamam<Talep>(await kaydet(c.sa, { ...govde(await acilistaki(t.id)), durum: 'degerlendirme', teklifler: [a, b] }));
    const p = tamam<{ kaynak: Talep; ayrilan: Talep }>(await istek(c.sa, 'POST', `/satin-alma-talepleri/${t.id}/parcali-onaya-gonder`,
      { ayrilanTalepId: randomUUID(), kalanKalemIdleri: [k3], karar: karar(a.id), surum: deg.surum }));
    assert.deepEqual([await isaretler(t.id), await isaretler(p.ayrilan.id)], [[true, false], [false]]);

    const onayli = tamam<Talep>(await kaydet(c.mudur, { ...govde(p.kaynak), onaylar: [{ id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, sonuc: 'onay', dortGozsuz: false, notlar: '' }] }));
    const baslik = (teklifId: string) => ({ teklifId, yeniFirma: null, siparisNo: '', siparisTarihi: '2026-11-22', beklenenTeslim: '2026-12-05', vadeBaslangici: 'teslim', teslimYeri: '', tedarikciNotu: '', icNot: '' });
    const pay = (kalemId: string, teklifId: string, miktar: string, birimFiyat: string) => ({ kalemId, teklifId, miktar, birimFiyat, beklenenTeslim: null, notlar: '' });
    const oneri = tamam<Talep>(await istek(c.sa, 'POST', `/satin-alma-talepleri/${t.id}/siparis-ver`, {
      siparisler: [baslik(a.id), baslik(b.id)], paylar: [pay(k1, a.id, '4', '10'), pay(k2, a.id, '3', '5'), pay(k2, b.id, '1', '5')], gerekce: 'ORN B stoktan veriyor', surum: onayli.surum }));
    const son = oneri.durum === 'siparis_verildi' ? oneri
      : tamam<Talep>(await istek(c.mudur, 'POST', `/satin-alma-talepleri/${t.id}/siparis-onerisi-karari`, { sonuc: 'onay', notlar: '', surum: oneri.surum }));
    assert.equal(son.durum, 'siparis_verildi');
    assert.deepEqual((await isaretler(t.id)).sort(), [false, false, true], 'bölünen kalemin yeni payı da işaretsizdir');
    const satirlar = son.karar!.siparisler.flatMap((x) => x.satirlar);
    const secim = await vt().tx((db) => siparisSatirlarininRezerveSecimi(db, [...satirlar.map((x) => x.id!), 2147483000]));
    assert.equal(secim.size, 3);
    for (const x of satirlar) assert.deepEqual(secim.get(x.id!), { uretimEmriId: e1, emreRezerve: x.kalemId === k1 });
    assert.equal((await vt().tx((db) => siparisSatirlarininRezerveSecimi(db, []))).size, 0);
  });

  test('stoktan karşılanıp geri alınan kalem işaretiyle döner; işareti olmayan eski görüntü işaretli döner', async () => {
    const t = await ikili();
    const id = t.kalemler[1]!.id!;
    await vt().tx(async (db) => {
      const silinen = (await sorgu.stoktanKalemAzalt(db, t.id, id, '1000000')) as Record<string, unknown>;
      assert.equal(await sorgu.stoktanKalemGeriAl(db, t.id, id, '4', silinen), true);
    });
    assert.deepEqual(await isaretler(t.id), [true, false]);
    await vt().tx(async (db) => {
      const { emre_rezerve: _, ...eski } = (await sorgu.stoktanKalemAzalt(db, t.id, id, '1000000')) as Record<string, unknown>;
      assert.equal(await sorgu.stoktanKalemGeriAl(db, t.id, id, '4', eski), true);
    });
    assert.deepEqual(await isaretler(t.id), [true, true]);
  });
});
