import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { modulOrnekVerileriniKesfet, ornekVeriYukle } from '#cekirdek/ornek-veri.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { ornekMalzemeNo } from '../malzemeler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { malzemeOzellikOzeti } from './disari.ts';
import { cepSayimi, islemeYonuSayisi, ozellikGruplari, ozellikSayimi, parcaTipi, serbestYuzeyYuzdesi, YERLESIK_DIS_TABLOSU } from './kurallar.ts';
import type { GrupOzelligi, OzellikGrubu } from './kurallar.ts';
import { geometriTuru, kuyrugaTara } from './servis.ts';
import { geometriSureci, geometriSureciKur } from './surec.ts';
import type { GeometriSureci } from './surec.ts';
import { delikliKutuStep, kutuStep } from './test-ortak.ts';

// Özellik özeti (4406, CAPP K2): proses ön rotaya operasyon önerirken parçanın tipini ve tanınan özelliklerini buradan okur.
// Risk k1: tanıma yapılmadıysa özet null ("değerlendirilmedi"); tanındı ve özellik yoksa sayılar 0 ve delik listesi boş.

const oz = (sira: number, x: Partial<GrupOzelligi> & Pick<GrupOzelligi, 'tur'>): GrupOzelligi => ({
  sira, ust: null, capMm: null, yaricapMm: null, derinlikMm: null, aciDerece: null, genislikMm: null, boyMm: null, gecis: null, dip: null, ic: null, keskin: null,
  eksen: null, konum: null, ...x,
});
const grup = (siralar: number[], x: Partial<OzellikGrubu> = {}): OzellikGrubu => ({
  tur: 'delik', adet: siralar.length, siralar, desen: null, disAdayi: null, ldOrani: null, ...x,
});

describe('geometri: özellik özeti saf kuralları (4406)', () => {
  test('parça tipi süre katsayısıyla aynı ayrım: dönel eksen > uygun levha > prizmatik', () => {
    assert.equal(parcaTipi({ donel: { capMm: 20 }, formlar: [{ form: 'levha', neden: null }] }), 'donel');
    assert.equal(parcaTipi({ donel: null, formlar: [{ form: 'cubuk', neden: null }, { form: 'levha', neden: null }] }), 'plaka');
    assert.equal(parcaTipi({ donel: null, formlar: [{ form: 'levha', neden: 'kalin' }] }), 'prizmatik');
    assert.equal(parcaTipi({ donel: null, formlar: [] }), 'prizmatik');
  });

  test('delikler gruptan: ölçü temsilciden, L/D ve diş adayı gruptan; ölçüsü bilinmeyen null kalır (0 sayılmaz)', () => {
    const s = ozellikSayimi(
      [oz(1, { tur: 'delik', capMm: 8, derinlikMm: 50, gecis: false }), oz(2, { tur: 'delik', capMm: 8, derinlikMm: 50, gecis: false }),
        oz(3, { tur: 'delik', capMm: null, derinlikMm: 12, gecis: null }), oz(4, { tur: 'pah' })],
      [grup([1, 2], { ldOrani: 6.25, disAdayi: 'M10' }), grup([3]), grup([4], { tur: 'pah' })],
    );
    assert.deepEqual(s.delikler, [
      { capMm: 8, derinlikMm: 50, gecis: false, ldOrani: 6.25, disAdayi: 'M10', adet: 2 },
      { capMm: null, derinlikMm: 12, gecis: null, ldOrani: null, disAdayi: null, adet: 1 },
    ]);
  });

  test('iç radyüs yalnız içbükey köşeden en küçüğü; pah ve havşa (kademe dahil) sayılır; özellik yoksa 0 ve boş', () => {
    const s = ozellikSayimi([
      oz(1, { tur: 'radyus', yaricapMm: 0.5, ic: false }), oz(2, { tur: 'radyus', yaricapMm: 2, ic: true }), oz(3, { tur: 'radyus', yaricapMm: 1.2, ic: true }),
      oz(4, { tur: 'pah' }), oz(5, { tur: 'pah' }), oz(6, { tur: 'delik', capMm: 6 }), oz(7, { tur: 'havsa', ust: 6 }), oz(8, { tur: 'kademe', ust: 6 }),
    ], []);
    assert.deepEqual([s.icRadyusEnKucukMm, s.pahSayisi, s.havsaSayisi], [1.2, 2, 2]);
    assert.deepEqual(ozellikSayimi([], []), { delikler: [], icRadyusEnKucukMm: null, pahSayisi: 0, havsaSayisi: 0 });
    assert.equal(ozellikSayimi([oz(1, { tur: 'radyus', yaricapMm: 3, ic: false })], []).icRadyusEnKucukMm, null, 'dış radyüs iç köşe değildir');
  });

  test('GEO-YN1 işleme yönü: delik, cep ve kanaldan; zıt yön ayrı, 1 dereceden yakın aynı; basamak, çevresel kanal ve radyüs sayılmaz', () => {
    const egik = (d: number): number[] => { const a = (d * Math.PI) / 180; return [Math.sin(a), 0, -Math.cos(a)]; };
    const y = (...e: Parameters<typeof oz>[1][]): number => islemeYonuSayisi(e.map((x, i) => oz(i + 1, x)));
    assert.equal(y(), 0);
    assert.equal(y({ tur: 'cep', eksen: [0, 0, -1] }, { tur: 'kanal', eksen: [0, 0, -1] }, { tur: 'acik-cep', eksen: [0, 0, 1] }, { tur: 'delik', gecis: false, eksen: [1, 0, 0] }), 3);
    assert.equal(y({ tur: 'delik', gecis: false, eksen: egik(0) }, { tur: 'delik', gecis: false, eksen: egik(0.9) }), 1);
    assert.equal(y({ tur: 'delik', gecis: false, eksen: egik(0) }, { tur: 'delik', gecis: false, eksen: egik(5) }), 2);
    assert.equal(y({ tur: 'delik', gecis: false, eksen: [0, 0, 1] }, { tur: 'kanal', ic: true, eksen: [1, 0, 0] }, { tur: 'cep', ic: true, eksen: [0, 1, 0] }), 1, 'delik içindeki kanal ve cep');
    assert.equal(y({ tur: 'basamak', eksen: [0, 0, -1] }, { tur: 'cevresel-kanal', eksen: [1, 0, 0] }, { tur: 'radyus', eksen: [0, 1, 0] }, { tur: 'cep', eksen: null }), 0);
  });

  test('GEO-YN2 düz geçiş deliği iki yandan delinir: sırası ne olursa olsun yeni yön eklemez; kademeli olan ekler', () => {
    const gecis = oz(1, { tur: 'delik', gecis: true, eksen: [0, 0, 1] }), kor = oz(2, { tur: 'delik', gecis: false, eksen: [0, 0, -1] });
    assert.equal(islemeYonuSayisi([gecis]), 1);
    assert.equal(islemeYonuSayisi([gecis, kor]), 1);
    assert.equal(islemeYonuSayisi([kor, gecis]), 1);
    assert.equal(islemeYonuSayisi([gecis, kor, oz(3, { tur: 'kademe', ust: 1 })]), 2);
    assert.equal(islemeYonuSayisi([kor, oz(4, { tur: 'delik', gecis: true, eksen: [1, 0, 0] }), oz(5, { tur: 'delik', gecis: true, eksen: [-1, 0, 0] })]), 2);
  });

  test('GEO-SY1 serbest yüzey payı alandan; dönel ve ekstrüzyon yüz sayılmaz; IGES\'te ve yüzsüz modelde bilinmez', () => {
    const y = [{ tur: 'duzlem' as const, alanMm2: 700 }, { tur: 'bspline' as const, alanMm2: 150 }, { tur: 'bezier' as const, alanMm2: 50 }, { tur: 'ekstruzyon' as const, alanMm2: 100 }];
    assert.equal(serbestYuzeyYuzdesi(y, 'step'), 20);
    assert.equal(serbestYuzeyYuzdesi(y.slice(0, 1), 'step'), 0);
    assert.equal(serbestYuzeyYuzdesi(y, 'iges'), null);
    assert.equal(serbestYuzeyYuzdesi([], 'step'), null);
  });

  test('GEO-CP-OZ1 cep özeti: ölçüsü okunamayan null kalır; keskin köşe ve kapalı olma taşınır; aynı ölçüdeki cepler tek grup', () => {
    const liste = [
      oz(1, { tur: 'cep', derinlikMm: 20, yaricapMm: 4, genislikMm: 30, keskin: false, eksen: [0, 0, -1] }),
      oz(2, { tur: 'cep', derinlikMm: 20, yaricapMm: 4, genislikMm: 30, keskin: false, eksen: [0, 0, -1] }),
      oz(3, { tur: 'acik-cep', derinlikMm: null, keskin: true, eksen: [0, 0, -1] }), oz(4, { tur: 'kanal', genislikMm: 8, derinlikMm: 4, eksen: [0, 0, 1] }),
      oz(5, { tur: 'cevresel-kanal', genislikMm: 2, derinlikMm: 1, ic: true }), oz(6, { tur: 'basamak', derinlikMm: 3 }),
    ];
    assert.deepEqual(cepSayimi(liste), {
      cepler: [
        { derinlikMm: 20, koseRadyusuMm: 4, keskin: false, kapali: true, delikIcinde: false },
        { derinlikMm: 20, koseRadyusuMm: 4, keskin: false, kapali: true, delikIcinde: false },
        { derinlikMm: null, koseRadyusuMm: null, keskin: true, kapali: false, delikIcinde: false },
      ],
      kanallar: [{ genislikMm: 8, derinlikMm: 4, delikIcinde: false }], cevreselKanallar: [{ genislikMm: 2, derinlikMm: 1, delikIcinde: true }], islemeYonu: 2,
    });
    assert.deepEqual(ozellikGruplari(liste, YERLESIK_DIS_TABLOSU).map((g) => [g.tur, g.adet]).sort(),
      [['acik-cep', 1], ['basamak', 1], ['cep', 2], ['cevresel-kanal', 1], ['kanal', 1]]);
  });
});

describe('geometri: malzemenin özellik özeti (4406; gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let surec: GeometriSureci;
  let cerez = '';
  let mil = 0, flans = 0, burc = 0, levha = 0;
  const sessiz = { uyar: () => undefined, hata: () => undefined };

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const istek = (yol: string, govde: unknown): Promise<LightMyRequestResponse> =>
    app.inject({ method: 'POST', url: `/api${yol}`, headers: { cookie: cerez, [ISTEK_KIMLIGI_BASLIGI]: randomUUID() }, payload: govde as object });
  const tamam = (r: LightMyRequestResponse): unknown => { assert.equal(r.statusCode, 200, r.body); return r.json(); };
  const ozet = (malzemeNo: number) => o().vt.tx((db) => malzemeOzellikOzeti(db, malzemeNo));

  // Model Çizim Merkezi'nin kendi uçlarıyla eklenip yayınlanır (bu test merkezin tablolarına yazmaz).
  async function modelEkle(malzemeNo: number, icerik: Buffer, dosyaAdi: string): Promise<void> {
    const ozetSha = createHash('sha256').update(icerik).digest('hex');
    tamam(await istek(`/dosyalar/${ozetSha}/parca`, { sira: 0, toplam: 1, veri: icerik.toString('base64') }));
    const ad = `Model ${dosyaAdi}`;
    const c = tamam(await istek(`/cizimler/malzemeler/${String(malzemeNo)}/belge-ekle`, { ad, tur: '3b-model', ozet: ozetSha, dosyaAdi })) as
      { belgeler: { id: number; ad: string; surum: number; revizyonlar: { id: number }[] }[] };
    const b = c.belgeler.find((x) => x.ad === ad);
    assert.ok(b);
    tamam(await istek(`/cizimler/${String(b.id)}/revizyonlar/${String(b.revizyonlar[0]?.id)}/yayinla`, { surum: b.surum }));
  }

  before(async () => {
    ortam = await testVeritabaniKur('geometri_ozet');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    const secilen = (await modulOrnekVerileriniKesfet()).filter((t) => t.modul === 'malzemeler' || t.modul === 'kisiler');
    assert.equal((await ornekVeriYukle(ortam.vt, secilen, { ortam: 'test', bildir: () => undefined })).durum, 'yuklendi');
    const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: PAROLA } });
    assert.equal(r.statusCode, 200, r.body);
    cerez = String(r.headers['set-cookie']).split(';')[0] ?? '';
    await o().vt.tx(async (db) => {
      mil = (await ornekMalzemeNo(db, 'mil'))!;
      flans = (await ornekMalzemeNo(db, 'flans'))!;
      burc = (await ornekMalzemeNo(db, 'burc'))!;
      levha = (await ornekMalzemeNo(db, 'levha'))!;
    });
    surec = geometriSureciKur();
  });

  after(async () => {
    surec?.kapat();
    geometriSureci().kapat();
    await app?.close();
    await ortam?.kaldir();
  });

  test('model yok, analiz bekliyor ve analiz hatalı ayrı durumlardır; özet ve tip null', async () => {
    assert.deepEqual(await ozet(flans), {
      durum: 'model-yok', revizyonId: null, tip: null, ozellik: null, tanima: null, cep: null, serbestYuzeyYuzde: null,
    });
    await modelEkle(mil, Buffer.from(await delikliKutuStep()), 'delikli.step');
    await modelEkle(levha, Buffer.from(kutuStep(30, 30, 30)), 'kup.step');
    const bekliyor = await ozet(mil);
    assert.deepEqual([bekliyor.durum, bekliyor.tip, bekliyor.ozellik], ['analiz-bekliyor', null, null]);
    assert.notEqual(bekliyor.revizyonId, null);
    const k = await ozet(levha);
    await o().vt.tx((db) => kuyrugaTara(db));
    const satir = await o().sahip.sorgu("UPDATE geometri_is SET durum = 'hata', hata_metni = 'ORN bozuk dosya' WHERE revizyon_id = $1 RETURNING revizyon_id", [k.revizyonId]);
    assert.equal(satir.length, 1, 'kuyruk satırı');
    assert.equal((await ozet(levha)).durum, 'analiz-hatali');
  });

  test('analizli delikli kutu: tip, delik ölçüsü, geçiş ve L/D; özelliksiz kutuda 0 ve boş liste (tanındı)', async () => {
    await modelEkle(burc, Buffer.from(kutuStep(40, 20, 10)), 'duz.step');
    await geometriTuru(o().vt, surec, sessiz);
    const d = await ozet(mil);
    assert.equal(d.durum, 'tamam');
    assert.equal(d.tip, 'prizmatik');
    assert.ok(d.ozellik);
    assert.equal(d.ozellik.delikler.length, 1);
    const [delik] = d.ozellik.delikler;
    assert.deepEqual([delik?.capMm, delik?.derinlikMm, delik?.gecis, delik?.ldOrani, delik?.adet], [10, 10, true, 1, 1]);
    const duz = await ozet(burc);
    assert.equal(duz.durum, 'tamam');
    assert.deepEqual(duz.ozellik, { delikler: [], icRadyusEnKucukMm: null, pahSayisi: 0, havsaSayisi: 0 });
    assert.deepEqual([duz.tanima, duz.serbestYuzeyYuzde, duz.cep], ['guncel', 0, { cepler: [], kanallar: [], cevreselKanallar: [], islemeYonu: 0 }]);
    assert.equal(d.cep?.islemeYonu, 1, 'tek geçiş deliği bir yön');
  });

  test('4408: eski tanıma sürümünde cep özeti null ("cep yok" değil), delik özeti ve serbest yüzey durur', async () => {
    const d = await ozet(burc);
    await o().sahip.sorgu('UPDATE geometri_analiz SET tanima_surumu = 1 WHERE revizyon_id = $1', [d.revizyonId]);
    const e = await ozet(burc);
    assert.deepEqual([e.durum, e.tanima, e.cep, e.serbestYuzeyYuzde], ['tamam', 'bekliyor', null, 0]);
    assert.notEqual(e.ozellik, null);
    await o().sahip.sorgu('UPDATE geometri_analiz SET tanima_surumu = 2 WHERE revizyon_id = $1', [d.revizyonId]);
    await o().sahip.sorgu("UPDATE geometri_yuz SET tur = 'bspline' WHERE revizyon_id = $1", [d.revizyonId]);
    const s = await ozet(burc);
    assert.deepEqual([s.tanima, s.cep, s.serbestYuzeyYuzde], ['guncel', null, 100], 'düzlem yüzü hiç olmayan dosyada da "cep yok" denmez');
    await o().sahip.sorgu("UPDATE geometri_yuz SET tur = 'duzlem' WHERE revizyon_id = $1", [d.revizyonId]);
  });

  test('Risk k1: yüz özeti olmayan analizde tanıma yok sayılır; tip var, özet null (0 adet değil)', async () => {
    const d = await ozet(burc);
    await o().sahip.sorgu('DELETE FROM geometri_yuz WHERE revizyon_id = $1', [d.revizyonId]);
    const y = await ozet(burc);
    assert.deepEqual([y.durum, y.revizyonId, y.tip, y.ozellik], ['ozellik-yok', d.revizyonId, 'prizmatik', null]);
  });

  test('model seçimi: son yayına giren okunur; kartta kapak seçilen öne geçer', async () => {
    const ilk = await ozet(mil);
    await modelEkle(mil, Buffer.from(kutuStep(60, 30, 15)), 'buyuk.step');
    await geometriTuru(o().vt, surec, sessiz);
    const yeni = await ozet(mil);
    assert.ok((yeni.revizyonId ?? 0) > (ilk.revizyonId ?? 0));
    assert.deepEqual(yeni.ozellik?.delikler, []);
    const c = tamam(await app.inject({ method: 'GET', url: `/api/cizimler/malzemeler/${String(mil)}/belgeler`, headers: { cookie: cerez } })) as { belgeler: { id: number; ad: string; surum: number }[] };
    const delikli = c.belgeler.find((x) => x.ad === 'Model delikli.step');
    assert.ok(delikli);
    tamam(await istek(`/cizimler/malzemeler/${String(mil)}/belgeler/${String(delikli.id)}/kapak`, { surum: delikli.surum }));
    const kapak = await ozet(mil);
    assert.equal(kapak.revizyonId, ilk.revizyonId);
    assert.equal(kapak.ozellik?.delikler.length, 1);
  });
});

const PAROLA = 'dogru-parola-1';
