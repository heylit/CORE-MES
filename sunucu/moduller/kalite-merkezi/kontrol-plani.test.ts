import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { modulOrnekVerileriniKesfet, ornekVeriYukle } from '#cekirdek/ornek-veri.ts';
import type { OrnekVeriTanimi } from '#cekirdek/ornek-veri.ts';
import { cakisma } from '#cekirdek/hata.ts';
import type { BelgeKapisiGirdisi } from '#paylasilan/yururluk-kapisi.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { KmPfmeaCevabi, KmResim, KmStudyoParcaCevabi } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { ornekMalzemeNo } from '../malzemeler/disari.ts';
import { yururlukteOperasyonlar } from '../rota/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { STUDYO_ILETILER, type KontrolPlaniKaynagi, icerikMetni, kontrolPlaniIcerigi, prosesKarakteristigiReddi, tepkiPlaniReddi } from './kurallar.ts';
import { kontrolPlaniKapisiKaydet, parcaninKontrolPlaniSurumleri, pfmeaKaynagiCozucusuKaydet, resimMerkezdenEkle } from './studyo.ts';

// Kontrol planı tablosu (3848-3): resmin aşaması (prototip, ön seri, seri) ve balon başına tepki planı resim başına bütün yazılır;
// öteki sütunlar balon, grup ve numune planından okunur.
const PAROLA = 'dogru-parola-1';

async function zincir(modul: string): Promise<OrnekVeriTanimi[]> {
  const hepsi = new Map((await modulOrnekVerileriniKesfet()).map((t) => [t.modul, t]));
  const secilen = new Map<string, OrnekVeriTanimi>();
  const ekle = (ad: string): void => {
    const t = hepsi.get(ad);
    if (!t || secilen.has(ad)) return;
    secilen.set(ad, t);
    t.gerekir.forEach(ekle);
  };
  ekle(modul);
  return [...secilen.values()];
}

describe('Tepki planı kuralı (saf)', () => {
  test('KM-S47 tepki planı resmin etkin balonuna ve balon başına bir kez yazılır', () => {
    const balonNolari = new Set([1, 2, 3]);
    assert.equal(tepkiPlaniReddi({ balonNolari, girdiler: [{ no: 1 }, { no: 3 }] }), null);
    assert.equal(tepkiPlaniReddi({ balonNolari, girdiler: [] }), null);
    assert.equal(tepkiPlaniReddi({ balonNolari, girdiler: [{ no: 1 }, { no: 1 }] }), 'tepkiNoTekrar');
    assert.equal(tepkiPlaniReddi({ balonNolari, girdiler: [{ no: 4 }] }), 'tepkiBalonYok');
  });

  test('KM-S50 (3970 a) proses karakteristiği rotadaki operasyona yazılır; aynı operasyonda aynı ad ve aynı zincir bir kez', () => {
    const rota = new Set([101, 102]);
    const s = (operasyonId: number | null, karakteristik: string, zincirNo: number | null = null) => ({ operasyonId, kayitliOpNo: 10, karakteristik, zincirNo });
    assert.equal(prosesKarakteristigiReddi([], rota, []), null);
    assert.equal(prosesKarakteristigiReddi([s(101, 'Takım ömrü', 1), s(102, 'Takım ömrü', 2), s(101, 'Soğutma', null), s(101, 'Basınç', null)], rota, []), null);
    assert.equal(prosesKarakteristigiReddi([s(103, 'Takım ömrü')], rota, []), 'prosesOpRotadaYok');
    assert.equal(prosesKarakteristigiReddi([s(101, 'Takım ömrü'), s(101, '  TAKIM   ömrü ')], rota, []), 'prosesTekrar');
    assert.equal(prosesKarakteristigiReddi([s(101, 'İç çap'), s(101, 'iç çap')], rota, []), 'prosesTekrar', 'Türkçe büyük İ');
    assert.equal(prosesKarakteristigiReddi([s(101, 'Takım ömrü', 3), s(102, 'Basınç', 3)], rota, []), 'prosesZincirTekrar');
    // 4999: operasyonu belirsiz ya da rotadan kalkmış satır yalnız kayıtlıysa korunur; yenisi yazılamaz.
    assert.equal(prosesKarakteristigiReddi([s(null, 'Takım ömrü'), s(103, 'Basınç'), s(101, 'Takım ömrü')], rota, [s(null, 'Takım ömrü'), s(103, 'Basınç')]), null);
    assert.equal(prosesKarakteristigiReddi([s(null, 'Takım ömrü')], rota, [s(101, 'Takım ömrü')]), 'prosesOpRotadaYok');
    assert.equal(prosesKarakteristigiReddi([{ ...s(null, 'Takım ömrü'), kayitliOpNo: 20 }], rota, [s(null, 'Takım ömrü')]), 'prosesOpRotadaYok', 'başka numaranın belirsiz satırı');
  });
});

describe('Kontrol planı yayın içeriği (saf, 3998-4)', () => {
  const b = (no: number, o: Record<string, unknown> = {}) => ({
    no, nominal: `Ø${String(no)}`, tolerans: null, alt: '9.9', ust: '10.1', alet: null, siklik: null, kritik: false, yontem: null, tur: null, x: 10, y: 20, surum: 1, ...o,
  });
  const r = { ad: 'ORN- resim', revizyon: 'B', kontrolAsamasi: 'seri', balonlar: [b(2), b(1, { tepkiPlani: 'ORN- durdur' })], gruplar: [], prosesKarakteristikleri: [] };
  test('KM-S54 içerik plan verisidir; balon yeri, sürüm sayaçları ve anahtar sırası farkı içerik farkı değildir', () => {
    const ic = kontrolPlaniIcerigi(r, [{ opNo: 10, kurallar: [{ kimlik: 'a' }] }], [{ operasyonId: 1, opNo: 10, ad: 'ORN- torna' }]);
    assert.deepEqual(ic.balonlar.map((x) => [x.no, x.tepki]), [[1, 'ORN- durdur'], [2, null]]);
    const yerDegisti = kontrolPlaniIcerigi({ ...r, balonlar: [b(2, { x: 99, surum: 5 }), b(1, { tepkiPlani: 'ORN- durdur', y: 1 })] }, [{ opNo: 10, kurallar: [{ kimlik: 'a' }] }], [{ operasyonId: 1, opNo: 10, ad: 'ORN- torna' }]);
    assert.equal(icerikMetni(yerDegisti), icerikMetni(ic));
    assert.equal(icerikMetni({ b: 1, a: { d: 2, c: [3, { f: 1, e: 2 }] } }), icerikMetni({ a: { c: [3, { e: 2, f: 1 }], d: 2 }, b: 1 }));
    for (const degisen of [
      kontrolPlaniIcerigi({ ...r, kontrolAsamasi: 'on_seri' }, [{ opNo: 10, kurallar: [{ kimlik: 'a' }] }], [{ operasyonId: 1, opNo: 10, ad: 'ORN- torna' }]),
      kontrolPlaniIcerigi({ ...r, balonlar: [b(2, { ust: '10.2' }), b(1, { tepkiPlani: 'ORN- durdur' })] }, [{ opNo: 10, kurallar: [{ kimlik: 'a' }] }], [{ operasyonId: 1, opNo: 10, ad: 'ORN- torna' }]),
      kontrolPlaniIcerigi(r, [{ opNo: 10, kurallar: [{ kimlik: 'b' }] }], [{ operasyonId: 1, opNo: 10, ad: 'ORN- torna' }]),
      kontrolPlaniIcerigi({ ...r, prosesKarakteristikleri: [{ opNo: 10, operasyonId: 1, kayitliOpNo: 10 }] }, [{ opNo: 10, kurallar: [{ kimlik: 'a' }] }], [{ operasyonId: 1, opNo: 10, ad: 'ORN- torna' }]),
    ]) assert.notEqual(icerikMetni(degisen), icerikMetni(ic));
    // 4999: bağlı satırın içeriği eski yayınlarla aynı biçimdedir (kimlik ve kayıtlı numara içerik değildir); belirsiz satır görünür biçimde ayrılır.
    const satir = { karakteristik: 'ORN- takım ömrü', zincirNo: null };
    const prosesIcerigi = (x: { opNo: number | null; operasyonId: number | null; kayitliOpNo: number }) => kontrolPlaniIcerigi({ ...r, prosesKarakteristikleri: [{ ...satir, ...x }] }, [], []).proses;
    assert.deepEqual(prosesIcerigi({ opNo: 20, operasyonId: 1, kayitliOpNo: 10 }), [{ opNo: 20, ...satir }]);
    assert.notDeepEqual(prosesIcerigi({ opNo: null, operasyonId: null, kayitliOpNo: 20 }), [{ opNo: 20, ...satir }]);
    // Plan tablosunda görünen her balon alanı, grup, resim adı ve revizyonu, rota operasyonunun adı içeriktir.
    const ic2 = (rr: KontrolPlaniKaynagi, ops = [{ operasyonId: 1, opNo: 10, ad: 'ORN- torna' }]) => icerikMetni(kontrolPlaniIcerigi(rr, [{ opNo: 10, kurallar: [{ kimlik: 'a' }] }], ops));
    const alanlar: [string, unknown][] = [['nominal', 'Ø9'], ['tolerans', '±0.1'], ['alt', '9.8'], ['alet', 'ORN- mikrometre'], ['siklik', 'ORN- 5 parçada 1'],
      ['kritik', true], ['yontem', 'cmm'], ['tur', 'cap'], ['sinif', 'CC'], ['olusturanOperasyonId', 1]];
    for (const [alan, deger] of alanlar) {
      assert.notEqual(ic2({ ...r, balonlar: [b(2, { [alan]: deger }), b(1, { tepkiPlani: 'ORN- durdur' })] }), icerikMetni(ic), alan);
    }
    for (const [ad, rr] of [
      ['gruplar', { ...r, gruplar: [{ ad: 'ORN- grup', balonlar: [1], operasyonlar: [{ opNo: 10 }] }] }],
      ['resim adı', { ...r, ad: 'ORN- başka resim' }],
      ['resim revizyonu', { ...r, revizyon: 'C' }],
    ] as const) assert.notEqual(ic2(rr), icerikMetni(ic), ad);
    assert.notEqual(ic2(r, [{ operasyonId: 1, opNo: 10, ad: 'ORN- freze' }]), icerikMetni(ic), 'operasyon adı');
  });
});

describe('Kontrol planı tablosu (gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonId = 0;
  let yonetici = '';
  let kalite = '';
  let yazar = '';
  let operator = '';
  let flans = 0;
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const oku = (cerez: string, url: string): Promise<LightMyRequestResponse> => app.inject({ method: 'GET', url: `/api${url}`, headers: { cookie: cerez } });
  const yaz = (cerez: string | null, url: string, govde: unknown, kimlik: string | null = randomUUID()): Promise<LightMyRequestResponse> => app.inject({
    method: 'POST', url: `/api${url}`, payload: govde as object,
    headers: { ...(cerez === null ? {} : { cookie: cerez }), ...(kimlik === null ? {} : { [ISTEK_KIMLIGI_BASLIGI]: kimlik }) },
  });
  const ileti = (r: LightMyRequestResponse): unknown => (r.json() as { mesaj?: unknown }).mesaj;

  async function girisYap(kullaniciAdi: string, rolKodu: string | null): Promise<string> {
    const rol = async (kod: string) => (await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [kod]))!.id;
    if (rolKodu !== null) {
      await o().vt.tx(async (db) => {
        const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
        await rolAta(db, yonId, yeni, await rol(rolKodu));
        await rolAl(db, yonId, yeni, await rol('yonetici'));
      });
    }
    const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(r.statusCode, 200, r.body);
    return String(r.headers['set-cookie']).split(';')[0] ?? '';
  }
  async function merkez<T>(yol: string, govde: unknown): Promise<T> {
    const c = await yaz(yonetici, yol, govde);
    assert.equal(c.statusCode, 200, c.body);
    return c.json() as T;
  }
  async function belgeAc(ad: string): Promise<number> {
    const icerik = Buffer.from(`%PDF-1.4\n% ${ad}\n%%EOF\n`), ozet = createHash('sha256').update(icerik).digest('hex');
    await merkez(`/dosyalar/${ozet}/parca`, { sira: 0, toplam: 1, veri: icerik.toString('base64') });
    const b = await merkez<{ id: number; surum: number; revizyonlar: { id: number }[] }>('/cizimler', { ad, tur: 'teknik-resim', ozet, dosyaAdi: `${ad}.pdf` });
    await merkez(`/cizimler/${b.id}/revizyonlar/${b.revizyonlar[0]?.id}/yayinla`, { surum: b.surum });
    return b.id;
  }
  async function resimAc(ad: string, malzemeNo = flans): Promise<KmResim> {
    const id = (await o().vt.tx(async (db) => resimMerkezdenEkle(db, yonId, { malzemeNo, merkezBelgeId: await belgeAc(ad) }))).id;
    for (const no of [1, 2]) {
      await o().sahip.sorgu('INSERT INTO kalite_merkezi_balon (resim_id, no, nominal, alt, ust, guncelleyen_id) VALUES ($1, $2, $3, $4, $5, $6)',
        [id, no, `Ø${String(no)}0`, '9.9', '10.1', yonId]);
    }
    return resimOku(id, malzemeNo);
  }
  async function resimOku(id: number, malzemeNo = flans): Promise<KmResim> {
    const r = await oku(kalite, `/kalite-merkezi/studyo/parcalar/${String(malzemeNo)}`);
    assert.equal(r.statusCode, 200, r.body);
    return (r.json() as KmStudyoParcaCevabi).resimler.find((x) => x.id === id)!;
  }

  before(async () => {
    ortam = await testVeritabaniKur('km_kontrol_plani');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yonId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'kkp-yon', parola: PAROLA }));
    const yukle = await ornekVeriYukle(ortam.vt, await zincir('uretim-emirleri'), { ortam: 'test', bildir: () => undefined });
    assert.equal(yukle.durum, 'yuklendi');
    yonetici = await girisYap('kkp-yon', null);
    kalite = await girisYap('kkp-kalite', 'kalite');
    operator = await girisYap('kkp-operator', 'operator');
    // Yazar kalite kaydı girer ama planı ve balonu değiştirmez (603 a).
    const yazarRolu = (await o().vt.tek<{ id: number }>("INSERT INTO rol (kod, ad) VALUES ('kkp_yazar', 'Deneme yazar') RETURNING id"))!.id;
    for (const islem of ['sayfa.kalite-merkezi', 'kalite-merkezi.oku', 'kalite-merkezi.yaz']) {
      await o().vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [yazarRolu, islem]);
    }
    yazar = await girisYap('kkp-yazar', 'kkp_yazar');
    flans = (await o().vt.tx((db) => ornekMalzemeNo(db, 'flans')))!;
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  const yol = (id: number): string => `/kalite-merkezi/studyo/resimler/${String(id)}/kontrol-tablosu`;
  const tepkiler = (r: KmResim) => r.balonlar.map((b) => [b.no, b.tepkiPlani]);
  const TEPKI = 'ORN- tezgâhı durdur, son parçaları ayır, sorumluya haber ver';

  test('KM-S48 aşama ve tepki planı yazılır, okunur ve temizlenir; yalnız kontrol tablosu sürümü artar; yazar ve operatör 403, oturumsuz 401', async () => {
    const r0 = await resimAc('Kontrol plani resmi');
    assert.deepEqual([r0.kontrolAsamasi, r0.kontrolTablosuSurum], [null, 1], 'yeni resim aşamasız başlar');
    assert.deepEqual(tepkiler(r0), [[1, null], [2, null]]);
    const govde = { surum: 1, planSurum: r0.surum, asama: 'on_seri', tepkiler: [{ no: 1, tepki: TEPKI }] };
    assert.equal((await yaz(yazar, yol(r0.id), govde)).statusCode, 403);
    assert.equal((await yaz(operator, yol(r0.id), govde)).statusCode, 403);
    assert.equal((await yaz(null, yol(r0.id), govde)).statusCode, 401);
    const c = await yaz(kalite, yol(r0.id), govde);
    assert.equal(c.statusCode, 200, c.body);
    const r1 = (c.json() as { resim: KmResim }).resim;
    assert.deepEqual([r1.kontrolAsamasi, ...tepkiler(r1)], ['on_seri', [1, TEPKI], [2, null]]);
    assert.deepEqual([r1.surum, r1.gruplarSurum, r1.karakteristikSurum, r1.kontrolTablosuSurum], [r0.surum, r0.gruplarSurum, r0.karakteristikSurum, 2], 'yalnız tablo sürümü artar');
    const okunan = await resimOku(r0.id);
    assert.deepEqual([okunan.kontrolAsamasi, ...tepkiler(okunan)], [r1.kontrolAsamasi, ...tepkiler(r1)], 'parça okumasında da görünür');
    // Liste resmin bütün tanımıdır: verilmeyen balonun tepkisi kalkar; aşama boşa da çekilebilir.
    const d = await yaz(kalite, yol(r0.id), { surum: 2, planSurum: r0.surum, asama: 'seri', tepkiler: [{ no: 2, tepki: `  ${TEPKI}  ` }] });
    assert.equal(d.statusCode, 200, d.body);
    const r2 = (d.json() as { resim: KmResim }).resim;
    assert.deepEqual([r2.kontrolAsamasi, ...tepkiler(r2)], ['seri', [1, null], [2, TEPKI]], 'boşluk kırpılır');
    const bos = await yaz(kalite, yol(r0.id), { surum: 3, planSurum: r0.surum, asama: null, tepkiler: [] });
    assert.equal(bos.statusCode, 200, bos.body);
    assert.equal((bos.json() as { resim: KmResim }).resim.kontrolAsamasi, null);
    const n = await o().sahip.tek<{ n: number }>(
      'SELECT count(*)::int AS n FROM kalite_merkezi_tepki_plani t JOIN kalite_merkezi_balon b ON b.id = t.balon_id WHERE b.resim_id = $1', [r0.id]);
    assert.equal(n!.n, 0, 'boş listede satır kalmaz');
  });

  test('KM-S49 eski sürüm 409; geçersiz gövde 400 ve sürümü artırmaz; plan değiştiyse 409; kaldırılan balonun tepkisi görünmez; kısıtlar', async () => {
    const r0 = await resimAc('Kontrol plani ret resmi');
    const g1 = { surum: 1, planSurum: r0.surum, asama: 'prototip', tepkiler: [{ no: 1, tepki: TEPKI }] };
    assert.equal((await yaz(kalite, yol(r0.id), g1)).statusCode, 200);
    const eski = await yaz(kalite, yol(r0.id), g1);
    assert.deepEqual([eski.statusCode, ileti(eski)], [409, STUDYO_ILETILER.surumDegisti]);
    const gecersiz = [
      { tepkiler: [{ no: 1, tepki: 'a' }, { no: 1, tepki: 'b' }], ileti: STUDYO_ILETILER.tepkiNoTekrar },
      { tepkiler: [{ no: 9, tepki: 'a' }], ileti: STUDYO_ILETILER.tepkiBalonYok },
    ];
    for (const g of gecersiz) {
      const r = await yaz(kalite, yol(r0.id), { surum: 2, planSurum: r0.surum, asama: 'seri', tepkiler: g.tepkiler });
      assert.deepEqual([r.statusCode, ileti(r)], [400, g.ileti]);
    }
    for (const g of [{ asama: 'canli', tepkiler: [] }, { asama: 'seri', tepkiler: [{ no: 1, tepki: '   ' }] }, { asama: 'seri', tepkiler: [{ no: 1, tepki: 'x'.repeat(301) }] }]) {
      assert.equal((await yaz(kalite, yol(r0.id), { surum: 2, planSurum: r0.surum, ...g })).statusCode, 400, JSON.stringify(g).slice(0, 60));
    }
    // Taslak açıldıktan sonra plan (numaralar) değiştiyse tepki başka ölçüye yazılmaz.
    await o().sahip.sorgu('UPDATE kalite_merkezi_resim SET surum = surum + 1 WHERE id = $1', [r0.id]);
    const planEski = await yaz(kalite, yol(r0.id), { surum: 2, planSurum: r0.surum, asama: 'seri', tepkiler: [] });
    assert.deepEqual([planEski.statusCode, ileti(planEski)], [409, STUDYO_ILETILER.surumDegisti]);
    const sonra = await resimOku(r0.id);
    assert.deepEqual([sonra.kontrolTablosuSurum, sonra.kontrolAsamasi, ...tepkiler(sonra)], [2, 'prototip', [1, TEPKI], [2, null]], 'red sürümü ve tabloyu değiştirmez');
    await o().sahip.sorgu('UPDATE kalite_merkezi_balon SET aktif = false WHERE resim_id = $1 AND no = 1', [r0.id]);
    assert.deepEqual(tepkiler(await resimOku(r0.id)), [[2, null]]);
    const b2 = (await o().sahip.tek<{ id: number }>('SELECT id FROM kalite_merkezi_balon WHERE resim_id = $1 AND no = 2', [r0.id]))!.id;
    await assert.rejects(o().sahip.sorgu("INSERT INTO kalite_merkezi_tepki_plani (balon_id, tepki, guncelleyen_id) VALUES ($1, '  ', $2)", [b2, yonId]));
    await assert.rejects(o().sahip.sorgu("UPDATE kalite_merkezi_resim SET kontrol_asamasi = 'canli' WHERE id = $1", [r0.id]));
  });

  // Örnek rotanın kimlikleri kurulumda bilinir; okunan satır bugünkü numarayı da taşır, yazılan gövde taşımaz.
  let op10 = 0, op20 = 0;
  const prosesler = () => [
    { operasyonId: op10, kayitliOpNo: 10, opNo: 10, karakteristik: 'ORN- takım ömrü', spesifikasyon: 'En çok 400 parça', olcum: 'Sayaç', numune: '1', siklik: 'Her takım değişimi', tepki: TEPKI, zincirNo: 4 },
    { operasyonId: op20, kayitliOpNo: 20, opNo: 20, karakteristik: 'ORN- soğutma basıncı', spesifikasyon: null, olcum: null, numune: null, siklik: null, tepki: null, zincirNo: null },
  ];
  const prosesleriKur = async () => {
    const rota = await o().vt.tx((db) => yururlukteOperasyonlar(db, [flans]));
    const kimlik = (opNo: number): number => { const x = rota.find((y) => y.opNo === opNo); assert.ok(x, `örnek rota OP ${String(opNo)} taşır`); return x.operasyonId; };
    op10 = kimlik(10); op20 = kimlik(20);
    return prosesler();
  };

  test('KM-S51 (3970 a) proses karakteristikleri tabloyla bütün yazılır, sırayla okunur; verilmezse dokunulmaz; boş liste temizler; yazar 403', async () => {
    const PROSES = await prosesleriKur();
    const r0 = await resimAc('Proses karakteristigi resmi');
    assert.deepEqual(r0.prosesKarakteristikleri, []);
    const govde = { surum: 1, planSurum: r0.surum, asama: 'seri', tepkiler: [], prosesKarakteristikleri: PROSES };
    assert.equal((await yaz(yazar, yol(r0.id), govde)).statusCode, 403);
    assert.equal((await yaz(null, yol(r0.id), govde)).statusCode, 401);
    const c = await yaz(kalite, yol(r0.id), { ...govde, prosesKarakteristikleri: [{ ...PROSES[0], karakteristik: `  ${PROSES[0]!.karakteristik}  ` }, PROSES[1]] });
    assert.equal(c.statusCode, 200, c.body);
    assert.deepEqual((c.json() as { resim: KmResim }).resim.prosesKarakteristikleri, PROSES, 'boşluk kırpılır, sıra korunur');
    assert.deepEqual((await resimOku(r0.id)).prosesKarakteristikleri, PROSES, 'parça okumasında da görünür');
    // Alan verilmeyen eski istemci satırları silmez; yalnız aşama ve tepki yazar.
    const eskiIstemci = await yaz(kalite, yol(r0.id), { surum: 2, planSurum: r0.surum, asama: 'on_seri', tepkiler: [] });
    assert.equal(eskiIstemci.statusCode, 200, eskiIstemci.body);
    assert.deepEqual((eskiIstemci.json() as { resim: KmResim }).resim.prosesKarakteristikleri, PROSES);
    const ters = await yaz(kalite, yol(r0.id), { surum: 3, planSurum: r0.surum, asama: 'seri', tepkiler: [], prosesKarakteristikleri: [PROSES[1], PROSES[0]] });
    assert.deepEqual((ters.json() as { resim: KmResim }).resim.prosesKarakteristikleri, [PROSES[1], PROSES[0]], 'yeni sıra yazılır');
    const bos = await yaz(kalite, yol(r0.id), { surum: 4, planSurum: r0.surum, asama: 'seri', tepkiler: [], prosesKarakteristikleri: [] });
    assert.equal(bos.statusCode, 200, bos.body);
    const n = await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM kalite_merkezi_proses_karakteristigi WHERE resim_id = $1', [r0.id]);
    assert.equal(n!.n, 0);
  });

  test('KM-S52 (3970 a) rotada olmayan operasyon, tekrar ad ve tekrar zincir 400; geçersiz gövde 400; eski sürüm 409; red tabloyu değiştirmez; kısıtlar', async () => {
    const PROSES = await prosesleriKur();
    const r0 = await resimAc('Proses ret resmi');
    assert.equal((await yaz(kalite, yol(r0.id), { surum: 1, planSurum: r0.surum, asama: null, tepkiler: [], prosesKarakteristikleri: [PROSES[0]] })).statusCode, 200);
    const baskaParcanin = (await o().sahip.tek<{ id: number }>('SELECT min(id) AS id FROM rota_op_numarasi WHERE malzeme_id <> $1', [flans]))!.id;
    const gecersiz = [
      { satirlar: [{ ...PROSES[1], operasyonId: baskaParcanin }], ileti: STUDYO_ILETILER.prosesOpRotadaYok },
      { satirlar: [{ ...PROSES[1], operasyonId: null }], ileti: STUDYO_ILETILER.prosesOpRotadaYok },
      { satirlar: [PROSES[0], { ...PROSES[0], zincirNo: null, karakteristik: 'orn- TAKIM ömrü' }], ileti: STUDYO_ILETILER.prosesTekrar },
      { satirlar: [PROSES[0], { ...PROSES[1], zincirNo: 4 }], ileti: STUDYO_ILETILER.prosesZincirTekrar },
    ];
    for (const g of gecersiz) {
      const r = await yaz(kalite, yol(r0.id), { surum: 2, planSurum: r0.surum, asama: null, tepkiler: [], prosesKarakteristikleri: g.satirlar });
      assert.deepEqual([r.statusCode, ileti(r)], [400, g.ileti]);
    }
    for (const satir of [{ karakteristik: '   ' }, { karakteristik: 'x'.repeat(121) }, { numune: 'x'.repeat(61) }, { tepki: 'x'.repeat(301) }, { operasyonId: 0 }, { operasyonId: undefined }, { zincirNo: 0 }]) {
      const r = await yaz(kalite, yol(r0.id), { surum: 2, planSurum: r0.surum, asama: null, tepkiler: [], prosesKarakteristikleri: [{ ...PROSES[1], ...satir }] });
      assert.equal(r.statusCode, 400, JSON.stringify(satir).slice(0, 60));
    }
    const fazla = Array.from({ length: 501 }, (_, i) => ({ ...PROSES[1], karakteristik: `ORN- satır ${String(i)}` }));
    assert.equal((await yaz(kalite, yol(r0.id), { surum: 2, planSurum: r0.surum, asama: null, tepkiler: [], prosesKarakteristikleri: fazla })).statusCode, 400);
    const eski = await yaz(kalite, yol(r0.id), { surum: 1, planSurum: r0.surum, asama: null, tepkiler: [], prosesKarakteristikleri: [] });
    assert.deepEqual([eski.statusCode, ileti(eski)], [409, STUDYO_ILETILER.surumDegisti]);
    const sonra = await resimOku(r0.id);
    assert.deepEqual([sonra.kontrolTablosuSurum, sonra.prosesKarakteristikleri], [2, [PROSES[0]]], 'red sürümü ve satırları değiştirmez');
    const ekle = (sira: number, alan: string, deger: unknown) => o().sahip.sorgu(
      `INSERT INTO kalite_merkezi_proses_karakteristigi (resim_id, sira, op_no, karakteristik, ${alan}, guncelleyen_id) VALUES ($1, $2, 10, 'ORN- k', $3, $4)`,
      [r0.id, sira, deger, yonId]);
    await assert.rejects(ekle(1, 'numune', '1'), 'aynı sıra iki kez');
    await assert.rejects(ekle(501, 'numune', '1'));
    await assert.rejects(ekle(2, 'siklik', ' '));
    await assert.rejects(ekle(3, 'zincir_no', -1));
    await assert.rejects(o().sahip.sorgu(
      "INSERT INTO kalite_merkezi_proses_karakteristigi (resim_id, sira, op_no, karakteristik, guncelleyen_id) VALUES ($1, 4, 0, 'ORN- k', $2)", [r0.id, yonId]));
  });

  test('KM-S53 (3970 a) parça PFMEA kaynağı: bağ yoksa bagli false; bağ varsa okuyucunun cevabı; okuma yetkisi ister', async () => {
    const url = `/kalite-merkezi/studyo/parcalar/${String(flans)}/pfmea`;
    pfmeaKaynagiCozucusuKaydet(null);
    const bagsiz = await oku(kalite, url);
    assert.equal(bagsiz.statusCode, 200, bagsiz.body);
    assert.deepEqual(bagsiz.json(), { pfmea: null, bagli: false });
    assert.equal((await oku(operator, url)).statusCode, 403);
    assert.equal((await app.inject({ method: 'GET', url: `/api${url}` })).statusCode, 401);
    const kaynak: KmPfmeaCevabi = {
      bagli: true,
      pfmea: {
        surum: 3, yayinliRevizyon: 1,
        zincirler: [{ zincirNo: 4, opNo: 10, balonNo: null, hataTuru: 'ORN- takım kırılması', etki: 'ORN- çap dışı', siddet: 8, neden: 'ORN- takım ömrü aşımı', onleme: 'ORN- ömür sayacı', tespit: 'ORN- ilk parça ölçümü', oncelik: 'yuksek' }],
      },
    };
    const istenen: number[] = [];
    pfmeaKaynagiCozucusuKaydet(async (_db, malzemeNo) => { istenen.push(malzemeNo); return malzemeNo === flans ? kaynak.pfmea : null; });
    try {
      const bagli = await oku(yazar, url);
      assert.equal(bagli.statusCode, 200, bagli.body);
      assert.deepEqual(bagli.json(), kaynak);
      assert.deepEqual(istenen, [flans]);
      const baska = await oku(kalite, `/kalite-merkezi/studyo/parcalar/${String(flans + 100000)}/pfmea`);
      assert.deepEqual([baska.statusCode, baska.json()], [200, { pfmea: null, bagli: true }], 'PFMEA olmayan parça');
    } finally {
      pfmeaKaynagiCozucusuKaydet(null);
    }
  });

  const yayinYolu = (id: number): string => `/kalite-merkezi/studyo/resimler/${String(id)}/kontrol-plani/yayinla`;

  test('KM-S55 (3998-4) kontrol planı yayınlanır: parça başına revizyon, donmuş içerik; değişmeyen plan ikinci kez yayınlanmaz; değişince güncel değil; 409, 403, 401', async () => {
    const r0 = await resimAc('Yayin resmi');
    assert.equal(r0.kontrolPlaniYayini, null, 'yeni resim yayınsız');
    const g = { kontrolTablosuSurum: r0.kontrolTablosuSurum, planSurum: r0.surum };
    assert.equal((await yaz(yazar, yayinYolu(r0.id), g)).statusCode, 403);
    assert.equal((await yaz(operator, yayinYolu(r0.id), g)).statusCode, 403);
    assert.equal((await yaz(null, yayinYolu(r0.id), g)).statusCode, 401);
    const eski = await yaz(kalite, yayinYolu(r0.id), { ...g, kontrolTablosuSurum: g.kontrolTablosuSurum! + 1 });
    assert.deepEqual([eski.statusCode, ileti(eski)], [409, STUDYO_ILETILER.surumDegisti]);
    const bas = await o().sahip.tek<{ n: number }>('SELECT coalesce(max(revizyon), 0)::int AS n FROM kalite_merkezi_kontrol_plani_yayin WHERE malzeme_no = $1', [flans]);
    const c = await yaz(kalite, yayinYolu(r0.id), g);
    assert.equal(c.statusCode, 200, c.body);
    const r1 = (c.json() as { resim: KmResim }).resim;
    assert.equal(r1.kontrolPlaniYayini?.revizyon, bas!.n + 1);
    assert.equal(r1.kontrolPlaniYayini?.guncel, true);
    assert.equal(r1.kontrolTablosuSurum, r0.kontrolTablosuSurum, 'yayın tablo sürümünü artırmaz');
    const ikinci = await yaz(kalite, yayinYolu(r0.id), g);
    assert.deepEqual([ikinci.statusCode, ileti(ikinci)], [400, STUDYO_ILETILER.kontrolPlaniDegismedi]);
    // Tepki yazılınca plan yayındakinden ayrılır; yeniden yayın yeni revizyon açar, eski revizyon yerinde kalır.
    const t = await yaz(kalite, yol(r0.id), { surum: r0.kontrolTablosuSurum, planSurum: r0.surum, asama: 'seri', tepkiler: [{ no: 1, tepki: TEPKI }] });
    assert.equal(t.statusCode, 200, t.body);
    const r2 = (t.json() as { resim: KmResim }).resim;
    assert.deepEqual([r2.kontrolPlaniYayini?.revizyon, r2.kontrolPlaniYayini?.guncel], [bas!.n + 1, false]);
    const c2 = await yaz(kalite, yayinYolu(r0.id), { kontrolTablosuSurum: r2.kontrolTablosuSurum, planSurum: r2.surum });
    assert.equal(c2.statusCode, 200, c2.body);
    assert.deepEqual((c2.json() as { resim: KmResim }).resim.kontrolPlaniYayini?.revizyon, bas!.n + 2);
    const defter = await o().sahip.sorgu<{ revizyon: number; asama: string | null; tepki: string | null; yayinlayan_kisi_id: number }>(
      `SELECT revizyon, icerik->>'asama' AS asama, icerik->'balonlar'->0->>'tepki' AS tepki, yayinlayan_kisi_id FROM kalite_merkezi_kontrol_plani_yayin
        WHERE resim_id = $1 ORDER BY revizyon`, [r0.id]);
    assert.deepEqual(defter.map((d) => [d.revizyon - bas!.n, d.asama, d.tepki]), [[1, null, null], [2, 'seri', TEPKI]], 'eski revizyon donmuş kalır');
    // Balonun yalnız yeri değişirse plan güncel kalır.
    await o().sahip.sorgu('UPDATE kalite_merkezi_balon SET x = x + 5 WHERE resim_id = $1', [r0.id]);
    assert.equal((await resimOku(r0.id)).kontrolPlaniYayini?.guncel, true);
    // Defter yalnız eklenir.
    await assert.rejects(o().sahip.sorgu('UPDATE kalite_merkezi_kontrol_plani_yayin SET icerik = \'{}\' WHERE resim_id = $1', [r0.id]));
    await assert.rejects(o().sahip.sorgu('DELETE FROM kalite_merkezi_kontrol_plani_yayin WHERE resim_id = $1', [r0.id]));
  });

  test('KM-S56 (3998-4) kapı: bağlıysa yayından önce sorulur (ilk yayın işaretli), reddederse defter yazılmaz; dışarı okuma yayınları ve bekleyen değişikliği verir', async () => {
    const r0 = await resimAc('Kapi resmi');
    const sorulan: BelgeKapisiGirdisi[] = [];
    let izin = false;
    kontrolPlaniKapisiKaydet(async (_db, g) => { sorulan.push(g); if (!izin) throw cakisma('ORN durduran kapı'); });
    try {
      const g = { kontrolTablosuSurum: r0.kontrolTablosuSurum, planSurum: r0.surum };
      const red = await yaz(kalite, yayinYolu(r0.id), g);
      assert.deepEqual([red.statusCode, ileti(red)], [409, 'ORN durduran kapı']);
      assert.equal((await resimOku(r0.id)).kontrolPlaniYayini, null, 'red defter yazmaz');
      izin = true;
      assert.equal((await yaz(kalite, yayinYolu(r0.id), g)).statusCode, 200);
      const son = sorulan.at(-1)!;
      assert.deepEqual([son.tur, son.malzemeId, son.surum, son.etiket], ['kontrol-plani', flans, null, `Rev ${String(son.revizyonId)}`]);
    } finally {
      kontrolPlaniKapisiKaydet(null);
    }
    const okuma = await o().vt.tx((db) => parcaninKontrolPlaniSurumleri(db, flans));
    const bu = okuma.surumler.find((x) => x.resimId === r0.id);
    assert.equal(bu?.resimAdi, 'Kapi resmi');
    assert.deepEqual(okuma.surumler.map((x) => x.revizyon), [...okuma.surumler.map((x) => x.revizyon)].sort((a, b) => b - a), 'yeni önce');
    // Öteki testlerin resimlerinden yayınsız balonlu olan varsa bekleyen değişiklik vardır; hepsi yayınlanınca yoktur.
    for (const r of (await oku(kalite, `/kalite-merkezi/studyo/parcalar/${String(flans)}`)).json().resimler as KmResim[]) {
      if (r.eski !== true && r.balonlar.length > 0 && r.kontrolPlaniYayini?.guncel !== true) {
        assert.equal(okuma.yayinlanmamisDegisiklik, true);
        assert.equal((await yaz(kalite, yayinYolu(r.id), { kontrolTablosuSurum: r.kontrolTablosuSurum, planSurum: r.surum })).statusCode, 200);
      }
    }
    assert.equal((await o().vt.tx((db) => parcaninKontrolPlaniSurumleri(db, flans))).yayinlanmamisDegisiklik, false);
    assert.deepEqual(await o().vt.tx((db) => parcaninKontrolPlaniSurumleri(db, 999999999)), { surumler: [], yayinlanmamisDegisiklik: false });
  });

  test('KM-S57 (3998-4) yayınsız parçada ilk yayın kapıya ilk diye sorulur; eski revizyon ve kaldırılmış resim yayınlanmaz; eski resmin farkı bekleyen değişiklik sayılmaz', async () => {
    const burc = (await o().vt.tx((db) => ornekMalzemeNo(db, 'burc')))!;
    const a = await resimAc('Burc resmi', burc);
    const sorulan: BelgeKapisiGirdisi[] = [];
    kontrolPlaniKapisiKaydet(async (_db, g) => { sorulan.push(g); });
    try {
      assert.equal((await yaz(kalite, yayinYolu(a.id), { kontrolTablosuSurum: a.kontrolTablosuSurum, planSurum: a.surum })).statusCode, 200);
    } finally {
      kontrolPlaniKapisiKaydet(null);
    }
    assert.deepEqual(sorulan.map((g) => [g.malzemeId, g.revizyonId, g.eskiEtiket, g.inenIdler]), [[burc, 1, null, []]]);
    const surumler = () => o().vt.tx((db) => parcaninKontrolPlaniSurumleri(db, burc));
    await o().sahip.sorgu("UPDATE kalite_merkezi_balon SET nominal = 'Ø99' WHERE resim_id = $1 AND no = 1", [a.id]);
    assert.equal((await surumler()).yayinlanmamisDegisiklik, true, 'güncel resmin farkı bekler');
    // Aynı çizimin yeni revizyonu gelince eski resmin farkı beklemez, eski resim yayınlanmaz.
    const icerik = Buffer.from('%PDF-1.4\n% ORN- burc B\n%%EOF\n'), ozet = createHash('sha256').update(icerik).digest('hex');
    await merkez(`/dosyalar/${ozet}/parca`, { sira: 0, toplam: 1, veri: icerik.toString('base64') });
    await o().sahip.sorgu(`INSERT INTO kalite_merkezi_resim (malzeme_no, tur, merkez_belge_id, ozet, ad, ekleyen_id, guncelleyen_id)
      SELECT malzeme_no, tur, merkez_belge_id, $2, ad, ekleyen_id, guncelleyen_id FROM kalite_merkezi_resim WHERE id = $1`, [a.id, ozet]);
    const eski = await resimOku(a.id, burc);
    assert.equal(eski.eski, true);
    assert.equal((await surumler()).yayinlanmamisDegisiklik, false, 'eski resmin farkı beklemez');
    const g = { kontrolTablosuSurum: eski.kontrolTablosuSurum, planSurum: eski.surum };
    const red = await yaz(kalite, yayinYolu(a.id), g);
    assert.deepEqual([red.statusCode, ileti(red)], [400, STUDYO_ILETILER.resimEski]);
    await o().sahip.sorgu('UPDATE kalite_merkezi_resim SET aktif = false WHERE id = $1', [a.id]);
    const pasif = await yaz(kalite, yayinYolu(a.id), g);
    assert.deepEqual([pasif.statusCode, ileti(pasif)], [400, STUDYO_ILETILER.resimPasif]);
    assert.deepEqual((await surumler()).surumler.map((x) => x.revizyon), [1], 'reddedilen yayın defter yazmaz');
  });
});
