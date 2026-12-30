import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import type { UygulamaHatasi } from '#cekirdek/hata.ts';
import { modulOrnekVerileriniKesfet, ornekVeriYukle } from '#cekirdek/ornek-veri.ts';
import type { OrnekVeriTanimi } from '#cekirdek/ornek-veri.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type {
  KmIlkParcaKaynagiCevabi, KmMerkezBelgeleriCevabi, KmNumune, KmNumunePlani, KmNumunePlaniGecmisiCevabi, KmOlcum, KmResim, KmStudyoOzetleriCevabi, KmStudyoParcaCevabi,
} from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { kaydaBagla } from '../belge-merkezi/disari.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { ornekMalzemeNo } from '../malzemeler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { aqlKurallari, lotKarariYaz, muayenePlaniOner, numuneIste, olcumYaz, studyoParcasi } from './disari.ts';
import {
  STUDYO_ILETILER, balonPlaniReddi, numuneKarariReddi, numunePlaniReddi, olcumSonucu, ondalikKarsilastir, studyoResimTuru,
} from './kurallar.ts';
import * as kmSorgular from './sorgular.ts';
import { balonYeriYaz, numuneKarari, resimMerkezdenEkle } from './studyo.ts';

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

describe('Kalite Merkezi stüdyo kuralları (saf)', () => {
  test('KM-S20 ondalık karşılaştırma basamakla yapılır; sınırdaki değer uygundur', () => {
    assert.equal(ondalikKarsilastir('10.05', '10.050'), 0);
    assert.equal(ondalikKarsilastir('-0', '0.000'), 0);
    assert.equal(ondalikKarsilastir('9.949999', '9.95'), -1);
    assert.equal(ondalikKarsilastir('-1.5', '-1.25'), -1);
    assert.equal(ondalikKarsilastir('100', '99.999999'), 1);
    assert.equal(ondalikKarsilastir('0.1', '-0.1'), 1);
    const b = { alt: '9.95', ust: '10.05' };
    assert.deepEqual([olcumSonucu(b, { deger: '9.95' }), olcumSonucu(b, { deger: '10.05' }), olcumSonucu(b, { deger: '10.050001' })],
      [{ uygun: true }, { uygun: true }, { uygun: false }]);
    assert.deepEqual(olcumSonucu(b, { nitel: 'gecer' }), { ret: 'olcumSayisal' });
    assert.deepEqual(olcumSonucu({ alt: null, ust: null }, { deger: '1' }), { ret: 'olcumNitel' });
    assert.deepEqual(olcumSonucu({ alt: null, ust: null }, { nitel: 'gecmez' }), { uygun: false });
    // 4207 3b: tek taraflı sınır sayısal ölçülür, boş taraf karşılaştırılmaz (null 0 sayılmaz); sınır dahildir.
    const ust = { alt: null, ust: '1.6' }, alt = { alt: '7', ust: null };
    assert.deepEqual([olcumSonucu(ust, { deger: '1.2' }), olcumSonucu(ust, { deger: '1.6' }), olcumSonucu(ust, { deger: '1.600001' }), olcumSonucu(ust, { deger: '-5' })],
      [{ uygun: true }, { uygun: true }, { uygun: false }, { uygun: true }]);
    assert.deepEqual([olcumSonucu(alt, { deger: '7' }), olcumSonucu(alt, { deger: '6.999' }), olcumSonucu(alt, { deger: '1000' })],
      [{ uygun: true }, { uygun: false }, { uygun: true }]);
    assert.deepEqual([olcumSonucu(ust, { nitel: 'gecer' }), olcumSonucu(alt, { nitel: 'gecer' })], [{ ret: 'olcumSayisal' }, { ret: 'olcumSayisal' }]);
  });

  test('KM-S21 numune kararı: red ölçü ve gerekçe ister; onay ve sapma bütün balonların son ölçüsüne bakar', () => {
    const o = (balonId: number, id: number, uygun: boolean, parcaSirasi: number | null = null) => ({ balonId, id, uygun, parcaSirasi, parti: null, zaman: '2026-10-26T08:00:00.000Z' });
    assert.equal(numuneKarariReddi('ret', 'gerekçe', [1], []), 'redOlcusuz');
    assert.equal(numuneKarariReddi('ret', '  ', [1], [o(1, 1, false)]), 'redGerekcesiz');
    assert.equal(numuneKarariReddi('ret', 'çapak', [1, 2], [o(1, 1, false)]), null);
    assert.equal(numuneKarariReddi('onay', null, [1, 2], [o(1, 1, true)]), 'kararEksikOlcum');
    assert.equal(numuneKarariReddi('onay', null, [1, 2], [o(1, 1, true), o(2, 2, false)]), 'onayUygunsuz');
    // Düzeltme yeni ölçümdür: son ölçü uygunsa onay verilir.
    assert.equal(numuneKarariReddi('onay', null, [1, 2], [o(1, 1, true), o(2, 2, false), o(2, 3, true)]), null);
    assert.equal(numuneKarariReddi('sapma', null, [1, 2], [o(1, 1, true), o(2, 2, true)]), 'sapmaGereksiz');
    assert.equal(numuneKarariReddi('sapma', null, [1, 2], [o(1, 1, true), o(2, 2, false)]), null);
    // 5682: iyi parça bozuk parçayı örtmez; aynı parça yeniden ölçülünce örtülür. Sırası yazılmamış eski ölçüm sonraki her ölçüme yerini bırakır.
    assert.equal(numuneKarariReddi('onay', null, [1], [o(1, 1, false, 1), o(1, 2, true, 2)]), 'onayUygunsuz');
    assert.equal(numuneKarariReddi('sapma', null, [1], [o(1, 1, false, 1), o(1, 2, true, 2)]), null);
    assert.equal(numuneKarariReddi('onay', null, [1], [o(1, 1, false, 1), o(1, 2, true, 2), o(1, 3, true, 1)]), null);
    assert.equal(numuneKarariReddi('onay', null, [1], [o(1, 1, false), o(1, 2, true, 1)]), null);
    assert.deepEqual(['pdf', 'step', 'stl', 'iges', 'png', 'dxf', 'glb'].map(studyoResimTuru), ['resim', 'model', 'model', 'model', null, null, null]);
  });

  test('KM-S22 kontrol planı ve numune planı kuralları', () => {
    const p = (girdiler: Parameters<typeof balonPlaniReddi>[0]['girdiler'], acik: number[] = []) =>
      balonPlaniReddi({ girdiler, etkinler: [1, 2], acikNumunedekiler: new Set(acik) });
    assert.equal(p([{ id: 1, no: 2 }, { id: 2, no: 1 }, { no: 3, alt: '1', ust: '1', x: 1, y: 2 }]), null);
    assert.equal(p([{ id: 1, no: 1 }, { no: 1 }]), 'balonNoTekrar');
    assert.equal(p([{ id: 3, no: 1 }]), 'balonResimDisi');
    assert.equal(p([{ id: 1, no: 1 }, { id: 1, no: 2 }]), 'balonResimDisi');
    assert.deepEqual([p([{ no: 1, alt: '1' }]), p([{ no: 1, ust: '1' }])], [null, null], 'tek taraflı sınır (4207 3b)');
    assert.equal(p([{ no: 1, alt: '10.1', ust: '10.05' }]), 'balonSinirTers');
    assert.equal(p([{ no: 1, x: 5 }]), 'balonKonumEksik');
    assert.equal(p([{ id: 1, no: 1 }], [2]), 'balonAcikNumunede');
    assert.equal(p([{ id: 1, no: 1 }], [1]), null);
    const k = (kimlik: string, balonlar: 'hepsi' | 'kritik' | number[]) => ({ kimlik, balonlar });
    assert.equal(numunePlaniReddi([k('a', 'hepsi'), k('b', [1, 2])], new Set([1, 2])), null);
    assert.equal(numunePlaniReddi([k('a', 'hepsi'), k('a', 'kritik')], new Set([1])), 'kuralKimlikTekrar');
    assert.equal(numunePlaniReddi([k('a', [3])], new Set([1, 2])), 'kuralBalonYok');
  });
});

// 595 1 b, 597 a, 600 a: resim, balon, numune planı, numune ve ölçümün sahibi Kalite Merkezi'dir; Arkon disari.ts ile okur ve yazar.
describe('Kalite Merkezi stüdyo (gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonId = 0;
  let yonetici = '';
  let kalite = '';
  let kaliteId = 0;
  let mudur = '';
  let operator = '';
  let yazar = '';
  let flans = 0;
  let mil = 0;
  let flansEmri = 0;
  let resimId = 0;
  let baskaBalon = 0;
  const balon: Record<'olcu' | 'mastar', number> = { olcu: 0, mastar: 0 };
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const oku = (cerez: string | null, url: string): Promise<LightMyRequestResponse> =>
    app.inject({ method: 'GET', url: `/api${url}`, headers: cerez === null ? {} : { cookie: cerez } });
  const yaz = (cerez: string, url: string, govde: unknown, kimlik: string | null = randomUUID()): Promise<LightMyRequestResponse> => app.inject({
    method: 'POST', url: `/api${url}`, payload: govde as object, headers: { cookie: cerez, ...(kimlik === null ? {} : { [ISTEK_KIMLIGI_BASLIGI]: kimlik }) },
  });

  async function girisYap(kullaniciAdi: string, rolKodu: string | null): Promise<{ id: number; cerez: string }> {
    const rol = async (kod: string) => (await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [kod]))!.id;
    const id = rolKodu === null ? yonId : await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yonId, yeni, await rol(rolKodu));
      await rolAl(db, yonId, yeni, await rol('yonetici'));
      return yeni;
    });
    const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(r.statusCode, 200, r.body);
    return { id, cerez: String(r.headers['set-cookie']).split(';')[0] ?? '' };
  }

  async function merkez<T>(yol: string, govde: unknown): Promise<T> {
    const c = await yaz(yonetici, yol, govde);
    assert.equal(c.statusCode, 200, c.body);
    return c.json() as T;
  }
  async function merkezDosyasi(icerik: Buffer): Promise<string> {
    const ozet = createHash('sha256').update(icerik).digest('hex');
    await merkez(`/dosyalar/${ozet}/parca`, { sira: 0, toplam: 1, veri: icerik.toString('base64') });
    return ozet;
  }
  interface MerkezBelgesi { id: number; surum: number; revizyonlar: { id: number; harf: string }[] }
  async function belgeAc(ad: string, icerik: Buffer, dosyaAdi: string, yayinla = true, tur = 'teknik-resim', antetRev?: string): Promise<number> {
    const b = await merkez<MerkezBelgesi>('/cizimler', { ad, tur, ozet: await merkezDosyasi(icerik), dosyaAdi, ...(antetRev ? { antetRev } : {}) });
    if (yayinla) await merkez(`/cizimler/${b.id}/revizyonlar/${b.revizyonlar[0]?.id}/yayinla`, { surum: b.surum });
    return b.id;
  }
  const pdf = (not: string): Buffer => Buffer.from(`%PDF-1.4\n% ${not}\n%%EOF\n`);
  const png = (not: string): Buffer => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(not)]);

  async function balonEkle(resim: number, no: number, sinir: [string, string] | null, kritik = false): Promise<number> {
    return (await o().sahip.tek<{ id: number }>(
      `INSERT INTO kalite_merkezi_balon (resim_id, no, nominal, alt, ust, kritik, guncelleyen_id) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [resim, no, sinir === null ? 'Mastar' : `Ø${sinir[0]}`, sinir?.[0] ?? null, sinir?.[1] ?? null, kritik, yonId],
    ))!.id;
  }
  const hataKodu = (r: LightMyRequestResponse): unknown => (r.json() as { kod?: unknown }).kod;
  const ileti = (r: LightMyRequestResponse): unknown => (r.json() as { mesaj?: unknown }).mesaj;

  before(async () => {
    ortam = await testVeritabaniKur('km_studyo');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yonId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'kms-yon', parola: PAROLA }));
    const yukle = await ornekVeriYukle(ortam.vt, await zincir('uretim-emirleri'), { ortam: 'test', bildir: () => undefined });
    assert.equal(yukle.durum, 'yuklendi');
    yonetici = (await girisYap('kms-yon', null)).cerez;
    const k = await girisYap('kms-kalite', 'kalite');
    kalite = k.cerez;
    kaliteId = k.id;
    mudur = (await girisYap('kms-mudur', 'mudur')).cerez;
    operator = (await girisYap('kms-operator', 'operator')).cerez;
    // Yazar: kalite kaydı girer ama onaylamaz (603 a: plan, balon ve resim alma onaydır).
    const yazarRolu = (await o().vt.tek<{ id: number }>("INSERT INTO rol (kod, ad) VALUES ('kms_yazar', 'Deneme yazar') RETURNING id"))!.id;
    for (const islem of ['sayfa.kalite-merkezi', 'kalite-merkezi.oku', 'kalite-merkezi.yaz']) {
      await o().vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [yazarRolu, islem]);
    }
    yazar = (await girisYap('kms-yazar', 'kms_yazar')).cerez;

    await o().vt.tx(async (db) => {
      flans = (await ornekMalzemeNo(db, 'flans'))!;
      mil = (await ornekMalzemeNo(db, 'mil'))!;
      flansEmri = (await db.tek<{ id: number }>('SELECT id FROM uretim_emri WHERE malzeme_no = $1', [flans]))!.id;
    });
    const belge = await belgeAc('Flanş resmi', pdf('flans'), 'flans.pdf', true, 'teknik-resim', '03');
    resimId = (await o().vt.tx((db) => resimMerkezdenEkle(db, yonId, { malzemeNo: flans, merkezBelgeId: belge, revizyon: 'C' }))).id;
    balon.olcu = await balonEkle(resimId, 1, ['9.95', '10.05'], true);
    balon.mastar = await balonEkle(resimId, 2, null);
    const milResmi = (await o().vt.tx(async (db) => resimMerkezdenEkle(db, yonId, { malzemeNo: mil, merkezBelgeId: await belgeAc('Mil resmi', pdf('mil'), 'mil.pdf') }))).id;
    baskaBalon = await balonEkle(milResmi, 1, ['1', '2']);
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('KM-S10 parça okuma: resim, balonlar ve plan gelir; okuma yetkisi olmayan 403, oturumsuz 401', async () => {
    const r = await oku(kalite, `/kalite-merkezi/studyo/parcalar/${flans}`);
    assert.equal(r.statusCode, 200, r.body);
    const cevap = r.json() as KmStudyoParcaCevabi;
    assert.deepEqual(cevap.resimler.map((x) => ({ id: x.id, tur: x.tur, ad: x.ad, revizyon: x.revizyon, balonlar: x.balonlar.map((b) => [b.no, b.alt, b.ust, b.kritik]) })), [
      { id: resimId, tur: 'resim', ad: 'Flanş resmi', revizyon: '03', balonlar: [[1, '9.95', '10.05', true], [2, null, null, false]] },
    ]);
    assert.deepEqual(cevap.numunePlanlari, []);
    assert.equal((await oku(operator, `/kalite-merkezi/studyo/parcalar/${flans}`)).statusCode, 403);
    assert.equal((await oku(null, `/kalite-merkezi/studyo/parcalar/${flans}`)).statusCode, 401);
    // Arkon aynı okumayı disari.ts ile yapar.
    assert.deepEqual((await o().vt.tx((db) => studyoParcasi(db, flans))).resimler.map((x) => x.id), [resimId]);
  });

  test('KM-S10 3895 a dar yol: Hazırlık\'ı açan planlama ve CAM parçanın planını okur; Kalite Merkezi\'nin geri kalanı kapalı kalır', async () => {
    for (const rol of ['planlama_proje', 'planlama_muduru', 'cam']) {
      const c = (await girisYap(`kms-${rol.replaceAll('_', '-')}`, rol)).cerez;
      const r = await oku(c, `/kalite-merkezi/studyo/parcalar/${flans}`);
      assert.equal(r.statusCode, 200, `${rol}: ${r.body}`);
      assert.deepEqual((r.json() as KmStudyoParcaCevabi).resimler.map((x) => x.id), [resimId], rol);
      for (const yol of ['/kalite-merkezi/degisiklikler?sonra=0', '/kalite-merkezi/studyo/parcalar']) {
        assert.equal((await oku(c, yol)).statusCode, 403, `${rol} ${yol}`);
      }
    }
  });

  test('KM-S24 resim listesi (799): parça başına resim, model, balon ve kuralı olan numune planı sayılır; operatör 403, oturumsuz 401', async () => {
    // Kuralı boş plan plan sayılmaz.
    await o().sahip.sorgu('INSERT INTO kalite_merkezi_numune_plani (malzeme_no, op_no, kurallar, guncelleyen_id) VALUES ($1, 99, $2, $3)', [mil, '[]', yonId]);
    const r = await oku(kalite, '/kalite-merkezi/studyo/parcalar');
    assert.equal(r.statusCode, 200, r.body);
    const { parcalar } = r.json() as KmStudyoOzetleriCevabi;
    assert.deepEqual(parcalar.filter((p) => p.malzemeNo === flans || p.malzemeNo === mil), [
      { malzemeNo: flans, resim: 1, model: 0, balon: 2, numunePlani: 0, merkezde: 0 },
      { malzemeNo: mil, resim: 1, model: 0, balon: 1, numunePlani: 0, merkezde: 0 }].sort((a, b) => a.malzemeNo - b.malzemeNo));
    assert.equal((await oku(yazar, '/kalite-merkezi/studyo/parcalar')).statusCode, 200);
    assert.equal((await oku(operator, '/kalite-merkezi/studyo/parcalar')).statusCode, 403);
    assert.equal((await oku(null, '/kalite-merkezi/studyo/parcalar')).statusCode, 401);
    await o().sahip.sorgu('DELETE FROM kalite_merkezi_numune_plani WHERE malzeme_no = $1 AND op_no = 99', [mil]);
  });

  test('KM-S25 (1306) malzeme kartına Çizim Merkezi\'nde PDF ya da 3B model bağlı parça Kalite kaydı olmadan listelenir; okuma bir şey yazmaz', async () => {
    const burc = (await o().vt.tx((db) => ornekMalzemeNo(db, 'burc')))!;
    const kisi = { id: yonId, ad: 'Deneme Yönetici', islemler: [] };
    const resim = await belgeAc('Burç resmi', pdf('burc'), 'burc.pdf');
    const taslak = await belgeAc('Burç taslak', pdf('burc-taslak'), 'burc-taslak.pdf', false);
    const foto = await belgeAc('Burç fotoğraf', png('burc'), 'burc.png', true, 'fotograf');
    await o().vt.tx(async (db) => { for (const b of [resim, taslak, foto]) await kaydaBagla(db, kisi, b, 'malzemeler', burc); });
    const oncekiResim = await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM kalite_merkezi_resim');

    const { parcalar } = (await oku(kalite, '/kalite-merkezi/studyo/parcalar')).json() as KmStudyoOzetleriCevabi;
    assert.deepEqual(parcalar.find((p) => p.malzemeNo === burc), { malzemeNo: burc, resim: 0, model: 0, balon: 0, numunePlani: 0, merkezde: 1 });
    assert.equal((await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM kalite_merkezi_resim'))?.n, oncekiResim?.n, 'liste resim almaz');

    // Alınınca resim sayılır; Çizim Merkezi'ndeki sayı değişmez.
    await o().vt.tx((db) => resimMerkezdenEkle(db, yonId, { malzemeNo: burc, merkezBelgeId: resim }));
    const sonra = ((await oku(kalite, '/kalite-merkezi/studyo/parcalar')).json() as KmStudyoOzetleriCevabi).parcalar.find((p) => p.malzemeNo === burc);
    assert.deepEqual(sonra, { malzemeNo: burc, resim: 1, model: 0, balon: 0, numunePlani: 0, merkezde: 1 });
  });

  test('KM-S26 (1306) seçicide parçanın kartına bağlı belgeler başta ve işaretli gelir; aynı belge iki kez gelmez; arama bağlıları da süzer', async () => {
    const kisi = { id: yonId, ad: 'Deneme Yönetici', islemler: [] };
    const bagli = await belgeAc('Bağ mil resmi', pdf('bag-mil'), 'bag-mil.pdf');
    const bagsiz = await belgeAc('Bağ başka resim', pdf('bag-baska'), 'bag-baska.pdf');
    await o().vt.tx((db) => kaydaBagla(db, kisi, bagli, 'malzemeler', mil));
    const ara = (q: string, no?: number) =>
      oku(kalite, `/kalite-merkezi/studyo/merkez-belgeleri?ara=${encodeURIComponent(q)}${no === undefined ? '' : `&malzemeNo=${String(no)}`}`);

    const r = await ara('Bağ', mil);
    assert.equal(r.statusCode, 200, r.body);
    const belgeler = (r.json() as KmMerkezBelgeleriCevabi).belgeler;
    assert.deepEqual(belgeler.map((b) => [b.id, b.bagli]), [[bagli, true], [bagsiz, false]]);
    assert.deepEqual(((await ara('Bağ')).json() as KmMerkezBelgeleriCevabi).belgeler.map((b) => b.bagli), [false, false], 'parça yoksa işaret yok');
    assert.deepEqual(((await ara('başka', mil)).json() as KmMerkezBelgeleriCevabi).belgeler.map((b) => b.id), [bagsiz], 'arama bağlıları süzer');
    assert.equal((await ara('Bağ', -1)).statusCode, 400);
    assert.equal((await oku(yazar, `/kalite-merkezi/studyo/merkez-belgeleri?malzemeNo=${String(mil)}`)).statusCode, 403);
  });

  test('KM-S27 (1993 a) kartına bağlı yayındaki resim eşitlemeyle parçaya kendiliğinden alınır; kaldırılan geri gelmez; yeni revizyon ayrı satırdır', async () => {
    const cubuk = (await o().vt.tx((db) => ornekMalzemeNo(db, 'cubuk')))!;
    const kisi = { id: yonId, ad: 'Deneme Yönetici', islemler: [] };
    const birinci = await belgeAc('Çubuk resmi', pdf('cubuk'), 'cubuk.pdf', true, 'teknik-resim', '00');
    const ikinci = await belgeAc('Çubuk ek resmi', pdf('cubuk-ek'), 'cubuk-ek.pdf');
    const taslak = await belgeAc('Çubuk taslak', pdf('cubuk-taslak'), 'cubuk-taslak.pdf', false);
    await o().vt.tx(async (db) => { for (const b of [birinci, ikinci, taslak]) await kaydaBagla(db, kisi, b, 'malzemeler', cubuk); });
    const parca = async () => (await oku(kalite, `/kalite-merkezi/studyo/parcalar/${cubuk}`)).json() as KmStudyoParcaCevabi;
    const esitle = (c: string) => yaz(c, `/kalite-merkezi/studyo/parcalar/${cubuk}/esitle`, {});

    assert.deepEqual([(await parca()).resimler.length, (await parca()).alinmamis], [0, 2], 'okuma almaz; taslak sayılmaz');
    assert.equal((await esitle(yazar)).statusCode, 403);
    assert.equal((await esitle(operator)).statusCode, 403);
    assert.equal((await esitle('')).statusCode, 401);
    assert.equal((await yaz(kalite, '/kalite-merkezi/studyo/parcalar/2147480000/esitle', {})).statusCode, 400);
    const ilk = await esitle(kalite);
    assert.equal(ilk.statusCode, 200, ilk.body);
    assert.deepEqual(ilk.json(), { eklenen: 2 });
    const sonra = await parca();
    // 2138-2: gösterilen ve yazılan revizyon merkezin kodudur; kodu olmayan belgede merkezin harfi yerine boş gelir.
    assert.deepEqual(sonra.resimler.map((r) => [r.merkezBelgeId, r.revizyon]).sort(), [[birinci, '00'], [ikinci, null]].sort());
    assert.equal(sonra.alinmamis, 0);
    const satir = await o().sahip.tek<{ ekleyen: number; revizyon: string | null }>('SELECT ekleyen_id AS ekleyen, revizyon FROM kalite_merkezi_resim WHERE merkez_belge_id = $1', [birinci]);
    assert.deepEqual([satir?.ekleyen, satir?.revizyon], [kaliteId, '00'], 'alan kişi eşitleyen; yazılan revizyon kodu');
    // Eski satır tabloda merkezin harfini taşıyabilir; ekranda harf değil güncel kod görünür.
    await o().sahip.sorgu("UPDATE kalite_merkezi_resim SET revizyon = 'A' WHERE merkez_belge_id = ANY($1)", [[birinci, ikinci]]);
    assert.deepEqual((await parca()).resimler.map((r) => [r.merkezBelgeId, r.revizyon]).sort(), [[birinci, '00'], [ikinci, null]].sort());
    assert.deepEqual((await esitle(kalite)).json(), { eklenen: 0 }, 'ikinci eşitleme yinelenen satır açmaz');

    // Kaldırılan resim eşitlemeyle geri gelmez; elle alma geri getirir (603 a).
    const kaldirilan = sonra.resimler.find((r) => r.merkezBelgeId === ikinci)!;
    assert.equal((await yaz(kalite, `/kalite-merkezi/studyo/resimler/${kaldirilan.id}/kaldir`, { surum: kaldirilan.surum })).statusCode, 200);
    assert.deepEqual((await esitle(kalite)).json(), { eklenen: 0 });
    assert.deepEqual((await parca()).resimler.map((r) => r.merkezBelgeId), [birinci]);

    // Yeni revizyon yayınlanınca ayrı satır olarak alınır; eskinin balon planına bu iş dokunmaz (1995 ayrı karar).
    const b = (await oku(yonetici, `/cizimler/${birinci}`)).json() as MerkezBelgesi;
    const r = await merkez<MerkezBelgesi>(`/cizimler/${birinci}/revizyon-ekle`, { ozet: await merkezDosyasi(pdf('cubuk-b')), dosyaAdi: 'cubuk.pdf', antetRev: '01', surum: b.surum });
    await merkez(`/cizimler/${birinci}/revizyonlar/${r.revizyonlar.find((x) => x.harf === 'B')?.id}/yayinla`, { surum: r.surum });
    assert.equal((await parca()).alinmamis, 1);
    assert.deepEqual((await esitle(kalite)).json(), { eklenen: 1 });
    assert.deepEqual((await parca()).resimler.map((x) => x.revizyon).sort(), ['00', '01']);
  });

  test('KM-S28 (1995 a) yeni revizyon boş başlar; eski revizyon salt okunur görünür; plan tek komutla yeniye kopyalanır, yeri olan balon kontrol bekler', async () => {
    const levha = (await o().vt.tx((db) => ornekMalzemeNo(db, 'levha')))!;
    const kisi = { id: yonId, ad: 'Deneme Yönetici', islemler: [] };
    const icerikA = pdf('levha-a');
    const belge = await belgeAc('Levha resmi', icerikA, 'levha.pdf');
    await o().vt.tx((db) => kaydaBagla(db, kisi, belge, 'malzemeler', levha));
    assert.deepEqual((await yaz(kalite, `/kalite-merkezi/studyo/parcalar/${levha}/esitle`, {})).json(), { eklenen: 1 });
    const parca = async () => (await oku(kalite, `/kalite-merkezi/studyo/parcalar/${levha}`)).json() as KmStudyoParcaCevabi;
    const eskiId = (await parca()).resimler[0]!.id;
    await balonEkle(eskiId, 1, ['4.9', '5.1'], true);
    await o().sahip.sorgu('UPDATE kalite_merkezi_balon SET x = 10, y = 20 WHERE resim_id = $1', [eskiId]);
    await balonEkle(eskiId, 2, null);

    const b = (await oku(yonetici, `/cizimler/${belge}`)).json() as MerkezBelgesi;
    const r = await merkez<MerkezBelgesi>(`/cizimler/${belge}/revizyon-ekle`, { ozet: await merkezDosyasi(pdf('levha-b')), dosyaAdi: 'levha.pdf', antetRev: '01', surum: b.surum });
    await merkez(`/cizimler/${belge}/revizyonlar/${r.revizyonlar.find((x) => x.harf === 'B')?.id}/yayinla`, { surum: r.surum });
    assert.deepEqual((await yaz(kalite, `/kalite-merkezi/studyo/parcalar/${levha}/esitle`, {})).json(), { eklenen: 1 });
    const iki = await parca();
    const eski = iki.resimler.find((x) => x.id === eskiId)!;
    const yeni = iki.resimler.find((x) => x.id !== eskiId)!;
    assert.deepEqual([eski.eski, eski.balonlar.length, yeni.eski, yeni.revizyon, yeni.balonlar.length], [true, 2, false, '01', 0], 'yeni revizyon boş başlar');

    // Eski resim alınan revizyonun dosyasıyla görünür; planı ve balon yeri değiştirilmez.
    const dosya = await oku(kalite, `/kalite-merkezi/studyo/resimler/${eskiId}/dosya`);
    assert.equal(dosya.statusCode, 200, dosya.body);
    assert.equal(dosya.rawPayload.equals(icerikA), true);
    const plan = await yaz(kalite, `/kalite-merkezi/studyo/resimler/${eskiId}/balonlar`, { surum: eski.surum, balonlar: [] });
    assert.deepEqual([plan.statusCode, ileti(plan)], [400, STUDYO_ILETILER.resimEski]);
    const yer = await o().vt.tx((db) => balonYeriYaz(db, yonId, eski.balonlar[0]!.id, { surum: eski.balonlar[0]!.surum, yer: [1, 2], yerKipi: null }).then(() => null, (h: unknown) => h));
    assert.equal((yer as UygulamaHatasi | null)?.message, STUDYO_ILETILER.resimEski);

    const kopyala = (c: string, hedef: number, govde: unknown) => yaz(c, `/kalite-merkezi/studyo/resimler/${hedef}/plani-kopyala`, govde);
    assert.equal((await kopyala(yazar, yeni.id, { kaynakResimId: eskiId, surum: yeni.surum })).statusCode, 403);
    assert.equal((await kopyala('', yeni.id, { kaynakResimId: eskiId, surum: yeni.surum })).statusCode, 401);
    const tersine = await kopyala(kalite, eskiId, { kaynakResimId: yeni.id, surum: eski.surum });
    assert.deepEqual([tersine.statusCode, ileti(tersine)], [400, STUDYO_ILETILER.resimEski]);
    const baskaKaynak = await kopyala(kalite, yeni.id, { kaynakResimId: resimId, surum: yeni.surum });
    assert.deepEqual([baskaKaynak.statusCode, ileti(baskaKaynak)], [400, STUDYO_ILETILER.kopyaKaynakUygunsuz]);
    // 3693: revizyon kopyası grupları, üyeliği ve operasyon atamasını da taşır (balon numarasıyla eşlenir).
    const grupId = (await o().sahip.tek<{ id: number }>("INSERT INTO kalite_merkezi_balon_grubu (resim_id, ad, guncelleyen_id) VALUES ($1, 'Çaplar', $2) RETURNING id", [eskiId, yonId]))!.id;
    await o().sahip.sorgu('INSERT INTO kalite_merkezi_balon_grubu_uye (grup_id, balon_id) SELECT $1, id FROM kalite_merkezi_balon WHERE resim_id = $2 AND no = 2', [grupId, eskiId]);
    const opId = (await o().sahip.tek<{ id: number }>('SELECT id FROM rota_op_numarasi ORDER BY id LIMIT 1'))!.id;
    await o().sahip.sorgu('INSERT INTO kalite_merkezi_balon_grubu_operasyon (resim_id, operasyon_id, grup_id) VALUES ($1, $2, $3)', [eskiId, opId, grupId]);
    // 3848-1: karakteristik sınıfı ve oluşturan operasyon da numarayla kopyalanır; eski revizyonun matrisi yazılmaz.
    await o().sahip.sorgu(
      `INSERT INTO kalite_merkezi_karakteristik (balon_id, sinif, olusturan_operasyon_id, guncelleyen_id)
       SELECT id, 'CC', $2, $3 FROM kalite_merkezi_balon WHERE resim_id = $1 AND no = 1`, [eskiId, opId, yonId]);
    const eskiMatris = await yaz(kalite, `/kalite-merkezi/studyo/resimler/${eskiId}/karakteristikler`, { surum: 1, planSurum: 1, karakteristikler: [] });
    assert.deepEqual([eskiMatris.statusCode, ileti(eskiMatris)], [400, STUDYO_ILETILER.resimEski]);
    // 3848-3: kontrol planı aşaması ve tepki planı da numarayla kopyalanır; eski revizyonun tablosu yazılmaz.
    await o().sahip.sorgu("UPDATE kalite_merkezi_resim SET kontrol_asamasi = 'on_seri' WHERE id = $1", [eskiId]);
    await o().sahip.sorgu(
      `INSERT INTO kalite_merkezi_tepki_plani (balon_id, tepki, guncelleyen_id)
       SELECT id, 'ORN- tezgahi durdur, son parcalari ayir', $2 FROM kalite_merkezi_balon WHERE resim_id = $1 AND no = 2`, [eskiId, yonId]);
    // 3970 a: proses karakteristiği satırları da sırasıyla taşınır.
    await o().sahip.sorgu(
      `INSERT INTO kalite_merkezi_proses_karakteristigi (resim_id, sira, operasyon_id, op_no, karakteristik, numune, zincir_no, guncelleyen_id)
       VALUES ($1, 1, $3, 10, 'ORN- takim omru', '1', 4, $2), ($1, 2, NULL, 20, 'ORN- sogutma', NULL, NULL, $2)`, [eskiId, yonId, opId]);
    const eskiTablo = await yaz(kalite, `/kalite-merkezi/studyo/resimler/${eskiId}/kontrol-tablosu`, { surum: 1, planSurum: 1, asama: 'seri', tepkiler: [] });
    assert.deepEqual([eskiTablo.statusCode, ileti(eskiTablo)], [400, STUDYO_ILETILER.resimEski]);
    // 3693: hedefte plan kopyalanmadan açılmış grup varsa kopya sessizce bozulmaz, açık hata verir.
    await o().sahip.sorgu("INSERT INTO kalite_merkezi_balon_grubu (resim_id, ad, guncelleyen_id) VALUES ($1, 'Önceden', $2)", [yeni.id, yonId]);
    const grupluHedef = await kopyala(kalite, yeni.id, { kaynakResimId: eskiId, surum: yeni.surum });
    assert.deepEqual([grupluHedef.statusCode, ileti(grupluHedef)], [400, STUDYO_ILETILER.kopyaHedefGrupVar]);
    await o().sahip.sorgu('DELETE FROM kalite_merkezi_balon_grubu WHERE resim_id = $1', [yeni.id]);
    const k = await kopyala(kalite, yeni.id, { kaynakResimId: eskiId, surum: yeni.surum });
    assert.equal(k.statusCode, 200, k.body);
    const kopya = (k.json() as { resim: KmResim }).resim;
    assert.deepEqual(kopya.balonlar.map((x) => [x.no, x.alt, x.ust, x.kritik, x.x, x.yerKontrol]), [[1, '4.9', '5.1', true, 10, true], [2, null, null, false, null, false]]);
    assert.equal((await parca()).resimler.find((x) => x.id === eskiId)?.balonlar.length, 2, 'eski plan yerinde kalır');
    assert.deepEqual(kopya.balonlar.map((x) => [x.no, x.sinif, x.olusturanOperasyonId]), [[1, 'CC', opId], [2, null, null]], 'karakteristik tanımı taşınır');
    assert.deepEqual([kopya.kontrolAsamasi, ...kopya.balonlar.map((x) => x.tepkiPlani)], ['on_seri', null, 'ORN- tezgahi durdur, son parcalari ayir'], 'kontrol tablosu taşınır');
    assert.deepEqual(kopya.prosesKarakteristikleri?.map((x) => [x.operasyonId, x.kayitliOpNo, x.opNo, x.karakteristik, x.numune, x.zincirNo]),
      [[opId, 10, null, 'ORN- takim omru', '1', 4], [null, 20, null, 'ORN- sogutma', null, null]], 'operasyon kimliği ve kayıtlı numara taşınır; bu parçanın rotası yoktur');
    const kopyaGrup = await o().sahip.sorgu<{ ad: string; no: number; operasyon_id: number }>(
      `SELECT g.ad, b.no, go.operasyon_id FROM kalite_merkezi_balon_grubu g
         JOIN kalite_merkezi_balon_grubu_uye u ON u.grup_id = g.id JOIN kalite_merkezi_balon b ON b.id = u.balon_id
         JOIN kalite_merkezi_balon_grubu_operasyon go ON go.grup_id = g.id AND go.resim_id = g.resim_id
        WHERE g.resim_id = $1`, [yeni.id]);
    assert.deepEqual(kopyaGrup.map((x) => [x.ad, x.no, x.operasyon_id]), [['Çaplar', 2, opId]], 'grup, üyelik ve atama yeni revizyona taşınır');
    assert.equal((await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM kalite_merkezi_balon_grubu WHERE resim_id = $1', [eskiId]))!.n, 1, 'eski revizyonun grubu yerinde kalır');
    const dolu = await kopyala(kalite, yeni.id, { kaynakResimId: eskiId, surum: kopya.surum });
    assert.deepEqual([dolu.statusCode, ileti(dolu)], [400, STUDYO_ILETILER.kopyaHedefDolu]);
    assert.equal((await kopyala(kalite, yeni.id, { kaynakResimId: eskiId, surum: yeni.surum })).statusCode, 409, 'eski sürümle kopya ezmez');

    // Plan kaydedilince yer kontrolü kalkar.
    const girdi = kopya.balonlar.map((x) => ({ id: x.id, no: x.no, nominal: x.nominal, alt: x.alt, ust: x.ust, kritik: x.kritik, olcuAletiGerekir: x.olcuAletiGerekir, x: x.x, y: x.y }));
    const kayit = await yaz(kalite, `/kalite-merkezi/studyo/resimler/${yeni.id}/balonlar`, { surum: kopya.surum, balonlar: girdi });
    assert.equal(kayit.statusCode, 200, kayit.body);
    assert.deepEqual((kayit.json() as { resim: KmResim }).resim.balonlar.map((x) => x.yerKontrol), [false, false]);
  });

  test('KM-S11 resim dosyası belge merkezinden akar; belge yeni revizyona geçince alınan revizyon 409 olur; yetkisiz 403', async () => {
    const icerik = pdf('revizyon-a');
    const belge = await belgeAc('Revizyonlu resim', icerik, 'rev.pdf');
    const id = (await o().vt.tx((db) => resimMerkezdenEkle(db, yonId, { malzemeNo: flans, merkezBelgeId: belge }))).id;
    const dosya = await oku(kalite, `/kalite-merkezi/studyo/resimler/${id}/dosya`);
    assert.equal(dosya.statusCode, 200, dosya.body);
    assert.equal(dosya.rawPayload.equals(icerik), true);
    assert.equal((await oku(operator, `/kalite-merkezi/studyo/resimler/${id}/dosya`)).statusCode, 403);

    const b = (await oku(yonetici, `/cizimler/${belge}`)).json() as MerkezBelgesi;
    const r = await merkez<MerkezBelgesi>(`/cizimler/${belge}/revizyon-ekle`, { ozet: await merkezDosyasi(pdf('revizyon-b')), dosyaAdi: 'rev.pdf', surum: b.surum });
    await merkez(`/cizimler/${belge}/revizyonlar/${r.revizyonlar.find((x) => x.harf === 'B')?.id}/yayinla`, { surum: r.surum });
    const eski = await oku(kalite, `/kalite-merkezi/studyo/resimler/${id}/dosya`);
    assert.deepEqual([eski.statusCode, ileti(eski)], [409, STUDYO_ILETILER.revizyonDegisti]);
    assert.equal((await oku(kalite, '/kalite-merkezi/studyo/resimler/999999/dosya')).statusCode, 404);
  });

  test('KM-S12 resim alma: aynı revizyon ikinci satır açmaz; kartsız parça, taslak belge ve stüdyonun açmadığı tür reddedilir', async () => {
    const belge = await belgeAc('İkinci alım', pdf('iki'), 'iki.pdf');
    const ilk = await o().vt.tx((db) => resimMerkezdenEkle(db, yonId, { malzemeNo: flans, merkezBelgeId: belge }));
    const ikinci = await o().vt.tx((db) => resimMerkezdenEkle(db, yonId, { malzemeNo: flans, merkezBelgeId: belge }));
    assert.equal(ikinci.id, ilk.id);
    const red = async (g: { malzemeNo: number; merkezBelgeId: number }, ileti: string) => assert.rejects(
      o().vt.tx((db) => resimMerkezdenEkle(db, yonId, g)), (h: UygulamaHatasi) => h.kod === 'DOGRULAMA' && h.message === ileti,
    );
    await red({ malzemeNo: 999999, merkezBelgeId: belge }, STUDYO_ILETILER.parcaYok);
    await red({ malzemeNo: flans, merkezBelgeId: await belgeAc('Taslak', pdf('taslak'), 'taslak.pdf', false) }, STUDYO_ILETILER.belgeYok);
    await red({ malzemeNo: flans, merkezBelgeId: await belgeAc('Fotoğraf', png('foto'), 'foto.png') }, STUDYO_ILETILER.belgeTuru);
  });

  test('KM-S13 numune isteği: kalite yazar; yazma yetkisi olmayan 403; başka parçanın balonu ve yinelenen balon 400; kimliksiz istek 400', async () => {
    const govde = { uretimEmriId: flansEmri, opNo: 10, balonlar: [balon.olcu, balon.mastar], neden: 'İlk parça' };
    assert.equal((await yaz(mudur, '/kalite-merkezi/studyo/numuneler/iste', govde)).statusCode, 403);
    assert.equal((await yaz(operator, '/kalite-merkezi/studyo/numuneler/iste', govde)).statusCode, 403);
    assert.equal((await yaz(kalite, '/kalite-merkezi/studyo/numuneler/iste', govde, null)).statusCode, 400);
    const baska = await yaz(kalite, '/kalite-merkezi/studyo/numuneler/iste', { ...govde, balonlar: [balon.olcu, baskaBalon] });
    assert.deepEqual([baska.statusCode, ileti(baska)], [400, STUDYO_ILETILER.balonEmirDisi]);
    const yinelenen = await yaz(kalite, '/kalite-merkezi/studyo/numuneler/iste', { ...govde, balonlar: [balon.olcu, balon.olcu] });
    assert.deepEqual([yinelenen.statusCode, ileti(yinelenen)], [400, STUDYO_ILETILER.numuneBalonYinelenen]);

    const kimlik = randomUUID();
    const r = await yaz(kalite, '/kalite-merkezi/studyo/numuneler/iste', govde, kimlik);
    assert.equal(r.statusCode, 200, r.body);
    const n = (r.json() as { numune: KmNumune }).numune;
    assert.deepEqual({ durum: n.durum, kritik: n.kritik, isteyen: n.isteyen, karar: n.karar, balonlar: n.balonlar }, {
      durum: 'bekliyor', kritik: true, isteyen: 'Deneme kms-kalite', karar: null, balonlar: [balon.olcu, balon.mastar],
    });
    const yineleme = await yaz(kalite, '/kalite-merkezi/studyo/numuneler/iste', govde, kimlik);
    assert.equal((yineleme.json() as { numune: KmNumune }).numune.id, n.id, 'yineleme ikinci numune açmaz');
    const acik = await oku(kalite, '/kalite-merkezi/studyo/numuneler');
    assert.equal(acik.statusCode, 200, acik.body);
    assert.deepEqual((acik.json() as { numuneler: KmNumune[] }).numuneler.filter((x) => x.id === n.id).length, 1);
    assert.equal((await oku(operator, '/kalite-merkezi/studyo/numuneler')).statusCode, 403);
  });

  test('KM-S14 ölçüm ve karar: uygunluk sunucuda; onay uygunsuzla verilmez, sapma verilir; ikinci karar 409; kararlı numuneye ölçüm girilmez', async () => {
    const n = await o().vt.tx((db) => numuneIste(db, yonId, { uretimEmriId: flansEmri, opNo: 20, balonlar: [balon.olcu, balon.mastar], neden: 'Her 20 parça' }));
    const olcumYolu = '/kalite-merkezi/studyo/olcumler/yaz';
    const tersNitel = await yaz(kalite, olcumYolu, { uretimEmriId: flansEmri, numuneId: n.id, olcumler: [{ balonId: balon.olcu, nitel: 'gecer' }] });
    assert.deepEqual([tersNitel.statusCode, ileti(tersNitel)], [400, STUDYO_ILETILER.olcumSayisal]);
    assert.equal((await yaz(mudur, olcumYolu, { uretimEmriId: flansEmri, olcumler: [{ balonId: balon.olcu, deger: '10' }] })).statusCode, 403);
    const numunedeYok = await yaz(kalite, olcumYolu, { uretimEmriId: flansEmri, numuneId: n.id, olcumler: [{ balonId: baskaBalon, deger: '1.5' }] });
    assert.deepEqual([numunedeYok.statusCode, ileti(numunedeYok)], [400, STUDYO_ILETILER.balonEmirDisi]);

    const r = await yaz(kalite, olcumYolu, {
      uretimEmriId: flansEmri, numuneId: n.id, parcaSayisi: 20, olcumler: [{ balonId: balon.olcu, deger: '10,06' }, { balonId: balon.mastar, nitel: 'gecer' }],
    });
    assert.equal(r.statusCode, 200, r.body);
    assert.deepEqual((r.json() as { olcumler: KmOlcum[] }).olcumler.map((x) => [x.balonId, x.deger, x.nitel, x.uygun, x.kaynak, x.kisi]).sort(), [
      [balon.olcu, '10.06', null, false, 'kalite', 'Deneme kms-kalite'], [balon.mastar, null, 'gecer', true, 'kalite', 'Deneme kms-kalite'],
    ].sort());
    // Arkon operatör ölçümünü disari.ts ile yazar; numunesiz ölçüm emre bağlıdır.
    await o().vt.tx((db) => olcumYaz(db, kaliteId, 'operator', { uretimEmriId: flansEmri, olcumler: [{ balonId: balon.olcu, deger: '10.01' }] }));

    const kararYolu = `/kalite-merkezi/studyo/numuneler/${n.id}/karar`;
    const onay = await yaz(kalite, kararYolu, { karar: 'onay' });
    assert.deepEqual([onay.statusCode, ileti(onay)], [400, STUDYO_ILETILER.onayUygunsuz]);
    const gerekcesiz = await yaz(kalite, kararYolu, { karar: 'ret' });
    assert.deepEqual([gerekcesiz.statusCode, ileti(gerekcesiz)], [400, STUDYO_ILETILER.redGerekcesiz]);
    assert.equal((await yaz(operator, kararYolu, { karar: 'sapma' })).statusCode, 403);
    const sapma = await yaz(mudur, kararYolu, { karar: 'sapma', not: 'Müşteri sapma izni' });
    assert.equal(sapma.statusCode, 200, sapma.body);
    const karar = (sapma.json() as { numune: KmNumune }).numune;
    assert.deepEqual([karar.durum, karar.karar?.karar, karar.karar?.kisi, karar.olcumler.length], ['sapma', 'sapma', 'Deneme kms-mudur', 2]);
    const ikinci = await yaz(kalite, kararYolu, { karar: 'ret', not: 'geç kaldı' });
    assert.deepEqual([ikinci.statusCode, hataKodu(ikinci)], [409, 'CAKISMA']);
    const kararli = await yaz(kalite, olcumYolu, { uretimEmriId: flansEmri, numuneId: n.id, olcumler: [{ balonId: balon.olcu, deger: '10' }] });
    assert.deepEqual([kararli.statusCode, ileti(kararli)], [400, STUDYO_ILETILER.numuneKararli]);

    const emirOlcumleri = await oku(kalite, `/kalite-merkezi/studyo/emirler/${flansEmri}/olcumler`);
    assert.equal(emirOlcumleri.statusCode, 200, emirOlcumleri.body);
    assert.equal((emirOlcumleri.json() as { olcumler: KmOlcum[] }).olcumler.some((x) => x.kaynak === 'operator' && x.numuneId === null && x.uygun), true);
    const emirNumuneleri = await oku(kalite, `/kalite-merkezi/studyo/emirler/${flansEmri}/numuneler`);
    assert.equal((emirNumuneleri.json() as { numuneler: KmNumune[] }).numuneler.find((x) => x.id === n.id)?.durum, 'sapma');
    assert.equal((await oku(kalite, `/kalite-merkezi/studyo/numuneler/${n.id}`)).statusCode, 200);
    assert.equal((await oku(operator, `/kalite-merkezi/studyo/emirler/${flansEmri}/olcumler`)).statusCode, 403);
    assert.equal((await oku(kalite, '/kalite-merkezi/studyo/emirler/999999/olcumler')).statusCode, 404);
  });

  test('KM-S23 resim alma seçicisi yalnız yayındaki PDF ve 3B modeli verir, adla arar; yazar ve operatör 403', async () => {
    const yayinda = await belgeAc('Seçici flanş', pdf('secici'), 'secici.pdf');
    const model = await belgeAc('Seçici mil', Buffer.from('ISO-10303-21;\nHEADER;\nENDSEC;\nEND-ISO-10303-21;\n'), 'secici.step', true, '3b-model');
    const taslak = await belgeAc('Seçici taslak', pdf('secici-taslak'), 'secici-taslak.pdf', false);
    const foto = await belgeAc('Seçici fotoğraf', png('secici'), 'secici.png');
    const yol = `/kalite-merkezi/studyo/merkez-belgeleri?ara=${encodeURIComponent('Seçici')}`;
    assert.equal((await oku(yazar, yol)).statusCode, 403);
    assert.equal((await oku(operator, yol)).statusCode, 403);
    const r = await oku(kalite, yol);
    assert.equal(r.statusCode, 200, r.body);
    const belgeler = (r.json() as KmMerkezBelgeleriCevabi).belgeler;
    assert.deepEqual(belgeler.map((b) => [b.id, b.tur, b.bicim]).sort(), [[yayinda, 'resim', 'pdf'], [model, 'model', 'step']].sort());
    assert.equal(belgeler.some((b) => b.id === taslak || b.id === foto), false);
    const tek = (await oku(kalite, `/kalite-merkezi/studyo/merkez-belgeleri?ara=${encodeURIComponent('Seçici mil')}`)).json() as KmMerkezBelgeleriCevabi;
    assert.deepEqual(tek.belgeler.map((b) => b.id), [model]);
  });

  test('KM-S16 resim alma ve kaldırma kalite onayıdır; yazar ve operatör 403; eski sürüm 409; kaldırılan resim yeniden alınınca balonlarıyla döner', async () => {
    const belge = await belgeAc('Alınacak resim', pdf('al'), 'al.pdf');
    const govde = { malzemeNo: flans, merkezBelgeId: belge, revizyon: 'A' };
    assert.equal((await yaz(yazar, '/kalite-merkezi/studyo/resimler/al', govde)).statusCode, 403);
    assert.equal((await yaz(operator, '/kalite-merkezi/studyo/resimler/al', govde)).statusCode, 403);
    assert.equal((await yaz(kalite, '/kalite-merkezi/studyo/resimler/al', govde, null)).statusCode, 400);
    const r = await yaz(kalite, '/kalite-merkezi/studyo/resimler/al', govde);
    assert.equal(r.statusCode, 200, r.body);
    const resim = (r.json() as { resim: KmResim }).resim;
    // İstemcinin gönderdiği revizyon gösterilmez; gösterilen merkezin kodudur, bu belgede kod yok.
    assert.deepEqual([resim.ad, resim.revizyon, resim.aktif, resim.tur], ['Alınacak resim', null, true, 'resim']);
    const b = await balonEkle(resim.id, 1, ['1', '2']);

    const kaldirYolu = `/kalite-merkezi/studyo/resimler/${resim.id}/kaldir`;
    assert.equal((await yaz(yazar, kaldirYolu, { surum: resim.surum })).statusCode, 403);
    const eski = await yaz(mudur, kaldirYolu, { surum: resim.surum + 5 });
    assert.deepEqual([eski.statusCode, ileti(eski)], [409, STUDYO_ILETILER.surumDegisti]);
    const k = await yaz(mudur, kaldirYolu, { surum: resim.surum });
    assert.equal(k.statusCode, 200, k.body);
    const kaldirilan = (k.json() as { resim: KmResim }).resim;
    assert.equal(kaldirilan.aktif, false);
    const parca = (await oku(kalite, `/kalite-merkezi/studyo/parcalar/${flans}`)).json() as KmStudyoParcaCevabi;
    assert.equal(parca.resimler.some((x) => x.id === resim.id), false);
    const ikinci = await yaz(mudur, kaldirYolu, { surum: kaldirilan.surum });
    assert.deepEqual([ikinci.statusCode, ileti(ikinci)], [409, STUDYO_ILETILER.resimPasif]);
    assert.equal((await yaz(mudur, '/kalite-merkezi/studyo/resimler/999999/kaldir', { surum: 1 })).statusCode, 404);

    const geri = await yaz(kalite, '/kalite-merkezi/studyo/resimler/al', govde);
    const donen = (geri.json() as { resim: KmResim }).resim;
    assert.deepEqual([donen.id, donen.aktif, donen.balonlar.map((x) => x.id)], [resim.id, true, [b]]);
  });

  test('KM-S17 kontrol planı bütün yazılır: güncelle, numara değiş, ekle, kaldır; yazar 403; eski sürüm 409; kuralsız plan 400; açık numunedeki balon kaldırılmaz', async () => {
    const id = (await o().vt.tx(async (db) => resimMerkezdenEkle(db, yonId, { malzemeNo: flans, merkezBelgeId: await belgeAc('Plan resmi', pdf('plan'), 'plan.pdf') }))).id;
    const b1 = await balonEkle(id, 1, ['9.9', '10.1']);
    const b2 = await balonEkle(id, 2, null);
    const b3 = await balonEkle(id, 3, ['5', '6']);
    const yol = `/kalite-merkezi/studyo/resimler/${id}/balonlar`;
    const okuResim = async () => ((await oku(kalite, `/kalite-merkezi/studyo/parcalar/${flans}`)).json() as KmStudyoParcaCevabi).resimler.find((x) => x.id === id)!;
    const tam = (o_: { id?: number; no: number; nominal: string; alt?: string | null; ust?: string | null }) => ({
      kritik: false, olcuAletiGerekir: false, ...o_,
    });
    const ilk = await okuResim();
    const govde = {
      surum: ilk.surum,
      balonlar: [
        tam({ id: b1, no: 2, nominal: 'Ø10', alt: '9,95', ust: '10.05' }),
        tam({ id: b2, no: 1, nominal: 'Mastar' }),
        tam({ no: 3, nominal: 'Ø6', alt: '5.9', ust: '6.1' }),
      ],
    };
    assert.equal((await yaz(yazar, yol, govde)).statusCode, 403);
    assert.equal((await yaz(operator, yol, govde)).statusCode, 403);
    const r = await yaz(kalite, yol, govde);
    assert.equal(r.statusCode, 200, r.body);
    const yeni = (r.json() as { resim: KmResim }).resim;
    assert.equal(yeni.surum, ilk.surum + 1);
    assert.deepEqual(yeni.balonlar.map((x) => [x.no, x.nominal, x.alt, x.ust]), [[1, 'Mastar', null, null], [2, 'Ø10', '9.95', '10.05'], [3, 'Ø6', '5.9', '6.1']]);
    assert.equal(yeni.balonlar.some((x) => x.id === b3), false, 'listede olmayan balon kaldırıldı');
    assert.equal((await o().vt.tek<{ aktif: boolean }>('SELECT aktif FROM kalite_merkezi_balon WHERE id = $1', [b3]))?.aktif, false);
    const eski = await yaz(kalite, yol, govde);
    assert.deepEqual([eski.statusCode, ileti(eski)], [409, STUDYO_ILETILER.surumDegisti]);

    const red = async (balonlar: unknown[], beklenen: string) => {
      const c = await yaz(kalite, yol, { surum: (await okuResim()).surum, balonlar });
      assert.deepEqual([c.statusCode, ileti(c)], [400, beklenen]);
    };
    await red([tam({ no: 1, nominal: 'a' }), tam({ no: 1, nominal: 'b' })], STUDYO_ILETILER.balonNoTekrar);
    await red([tam({ id: baskaBalon, no: 1, nominal: 'a' })], STUDYO_ILETILER.balonResimDisi);
    await red([tam({ no: 1, nominal: 'a', alt: '2', ust: '1' })], STUDYO_ILETILER.balonSinirTers);

    const kalanlar = yeni.balonlar.map((x) => x.id);
    await o().vt.tx((db) => numuneIste(db, yonId, { uretimEmriId: flansEmri, opNo: 30, balonlar: [kalanlar[0]!], neden: 'Plan denemesi' }));
    await red(yeni.balonlar.slice(1).map((x) => tam({ id: x.id, no: x.no, nominal: x.nominal, alt: x.alt, ust: x.ust })), STUDYO_ILETILER.balonAcikNumunede);
  });

  test('KM-S18 numune planı kalite onayıdır; yeni plan sürümsüz, ikinci yeni 409; güncelleme sürümle; bilinmeyen balon ve yinelenen kural 400', async () => {
    const yol = `/kalite-merkezi/studyo/parcalar/${flans}/numune-planlari/40`;
    const kurallar = [{ kimlik: 'ilk', ne: 'ilk', kim: ['kalite'], balonlar: 'hepsi', kapi: true }];
    assert.equal((await yaz(yazar, yol, { surum: null, kurallar })).statusCode, 403);
    assert.equal((await yaz(operator, yol, { surum: null, kurallar })).statusCode, 403);
    const r = await yaz(kalite, yol, { surum: null, kurallar });
    assert.equal(r.statusCode, 200, r.body);
    const plan = (r.json() as { plan: KmNumunePlani }).plan;
    assert.deepEqual([plan.opNo, plan.surum, plan.kurallar.length], [40, 1, 1]);
    const ikinciYeni = await yaz(kalite, yol, { surum: null, kurallar });
    assert.deepEqual([ikinciYeni.statusCode, ileti(ikinciYeni)], [409, STUDYO_ILETILER.surumDegisti]);
    const g = await yaz(mudur, yol, { surum: 1, kurallar: [...kurallar, { kimlik: 'her', ne: 'her', n: 20, kim: ['operator'], balonlar: [1] }] });
    assert.equal(g.statusCode, 200, g.body);
    assert.equal((g.json() as { plan: KmNumunePlani }).plan.surum, 2);
    const parca = (await oku(kalite, `/kalite-merkezi/studyo/parcalar/${flans}`)).json() as KmStudyoParcaCevabi;
    assert.deepEqual(parca.numunePlanlari.find((p) => p.opNo === 40)?.kurallar.map((k) => k.kimlik), ['ilk', 'her']);

    const yok = await yaz(kalite, yol, { surum: 2, kurallar: [{ kimlik: 'x', ne: 'son', kim: ['kalite'], balonlar: [999] }] });
    assert.deepEqual([yok.statusCode, ileti(yok)], [400, STUDYO_ILETILER.kuralBalonYok]);
    const tekrar = await yaz(kalite, yol, { surum: 2, kurallar: [...kurallar, ...kurallar] });
    assert.deepEqual([tekrar.statusCode, ileti(tekrar)], [400, STUDYO_ILETILER.kuralKimlikTekrar]);
    const kartsiz = await yaz(kalite, '/kalite-merkezi/studyo/parcalar/999999/numune-planlari/10', { surum: null, kurallar });
    assert.deepEqual([kartsiz.statusCode, ileti(kartsiz)], [400, STUDYO_ILETILER.parcaYok]);
  });

  test('3689-2: kapı yalnız ilk parça kuralında, plan yalnız rotadaki opa; geçmiş denetim kaydından yeniden eskiye; ilk parça kaynağı op başına', async () => {
    const yol = `/kalite-merkezi/studyo/parcalar/${flans}/numune-planlari/30`;
    const kapiliSon = await yaz(kalite, yol, { surum: null, kurallar: [{ kimlik: 's', ne: 'son', kim: ['kalite'], balonlar: 'hepsi', kapi: true }] });
    assert.deepEqual([kapiliSon.statusCode, ileti(kapiliSon)], [400, STUDYO_ILETILER.kapiYalnizIlk]);
    const rotadaYok = await yaz(kalite, `/kalite-merkezi/studyo/parcalar/${flans}/numune-planlari/990`, { surum: null, kurallar: [] });
    assert.deepEqual([rotadaYok.statusCode, ileti(rotadaYok)], [400, STUDYO_ILETILER.opRotadaYok]);
    const ilk = await yaz(kalite, yol, { surum: null, kurallar: [{ kimlik: 'i', ne: 'ilk', kim: ['kalite'], balonlar: 'hepsi', kapi: true }] });
    assert.equal(ilk.statusCode, 200, ilk.body);
    const kaynak = async () => ((await oku(kalite, `/kalite-merkezi/ilk-parca/${flans}`)).json() as KmIlkParcaKaynagiCevabi).operasyonlar.find((x) => x.opNo === 30)?.plan;
    assert.deepEqual(await kaynak(), { ilkParca: true, surum: 1, aql: false });
    const kapisiz = await yaz(kalite, yol, { surum: 1, kurallar: [{ kimlik: 'h', ne: 'her', n: 50, kim: ['operator'], balonlar: 'kritik' }] });
    assert.equal(kapisiz.statusCode, 200, kapisiz.body);
    assert.deepEqual(await kaynak(), { ilkParca: null, surum: 2, aql: false }, 'R1 geçiş: kapılı ilk parça yoksa karar rotadaki seçimde kalır');
    const bos = await yaz(kalite, yol, { surum: 2, kurallar: [] });
    assert.equal(bos.statusCode, 200, bos.body);
    assert.deepEqual(await kaynak(), { ilkParca: false, surum: 3, aql: false }, 'kuralsız plan: plan var, ilk parça yok');
    assert.equal((await oku(operator, `/kalite-merkezi/ilk-parca/${flans}`)).statusCode, 403, 'Kalite Merkezi ve rota okuma yetkisi olmayan');
    assert.equal((await oku(null, `/kalite-merkezi/ilk-parca/${flans}`)).statusCode, 401);
    const gecmis = (await oku(kalite, `${yol}/gecmis`)).json() as KmNumunePlaniGecmisiCevabi;
    assert.deepEqual(gecmis.kayitlar.map((k) => k.kurallar?.map((x) => x.ne) ?? null).slice(0, 3), [[], ['her'], ['ilk']], 'yeniden eskiye, reddedilen yazım yok');
    assert.ok(gecmis.kayitlar.every((k) => typeof k.kisiAd === 'string' || k.kisiAd === null));
    assert.equal((await oku(operator, `${yol}/gecmis`)).statusCode, 403);
  });

  // 4367: AQL lot kuralı numune planında; terminalin lot planı ve lot kararı opun kuralını kullanır, kuralsız op genel ayarda kalır.
  // Sayılar sabit (ISO 2859-1 tablosu, 500 adet seviye II): majör 1,0 normal 50 / sıkı 80; majör 0,65 normal 80.
  test('4367: AQL lot kuralı yazılır ve denetlenir; lot planı opun kuralından, kuralsız opta genel ayardan', async () => {
    const yol = `/kalite-merkezi/studyo/parcalar/${mil}/numune-planlari/20`;
    const aql = { seviye: 'II', kr: '%100', mj: '1.0', mn: '2.5' };
    const kural = { kimlik: 'q', ne: 'aql', kim: ['kalite'], balonlar: 'hepsi', aql };
    assert.equal((await yaz(yazar, yol, { surum: null, kurallar: [kural] })).statusCode, 403, 'onay yetkisi olmayan yazamaz');
    for (const bozuk of [{ ...kural, aql: undefined }, { ...kural, ne: 'son' }, { ...kural, aql: { ...aql, seviye: 'IV' } }, { ...kural, aql: { ...aql, mj: '3.0' } }, { ...kural, n: 50 }]) {
      assert.equal((await yaz(kalite, yol, { surum: null, kurallar: [bozuk] })).statusCode, 400, JSON.stringify(bozuk));
    }
    const iki = await yaz(kalite, yol, { surum: null, kurallar: [kural, { ...kural, kimlik: 'q2' }] });
    assert.deepEqual([iki.statusCode, ileti(iki)], [400, STUDYO_ILETILER.aqlTekrar]);
    const r = await yaz(kalite, yol, { surum: null, kurallar: [kural] });
    assert.equal(r.statusCode, 200, r.body);
    // 4367 D4: rota adımının bilgi satırı için ilk parça özeti opun AQL kuralını söyler; rota okuyan da görür.
    const ozet = ((await oku(kalite, `/kalite-merkezi/ilk-parca/${mil}`)).json() as KmIlkParcaKaynagiCevabi).operasyonlar;
    assert.deepEqual([ozet.find((x) => x.opNo === 20)?.plan?.aql, ozet.find((x) => x.opNo === 10)?.plan?.aql ?? null], [true, null]);

    const ki = (await o().vt.tx((db) => kullaniciYukle(db, yonId)))!;
    await o().vt.tx((db) => kmSorgular.yaz(db, 'settings', 'genel', { seviye: 'II', kritik: '%100', major: '0.65', minor: '2.5' }, yonId));
    const plan = (parcaNo: string, opNo: number) => o().vt.tx((db) => muayenePlaniOner(db, { parcaNo, N: 500, ayar: null, op: { malzemeNo: mil, opNo } }));
    const n = (s: Awaited<ReturnType<typeof plan>>) => ('plan' in s ? s.plan.n : null);
    assert.equal(n(await plan('ORN-AQL-1', 20)), 50, 'kurallı op: majör 1,0');
    assert.equal(n(await plan('ORN-AQL-1', 10)), 80, 'kuralsız op: genel ayar (majör 0,65)');
    assert.deepEqual((await o().vt.tx((db) => aqlKurallari(db, [mil]))).get(mil)?.get(20), aql);
    assert.equal((await o().vt.tx((db) => aqlKurallari(db, [mil]))).get(mil)?.get(10), undefined);

    // İki ret lot geçmişi sıkılaştırır: kurallı opun numunesi sıkı tablodan; karar opun kuralıyla hesaplanır.
    const lot = (anahtar: string, majör: number) => o().vt.tx((db) => lotKarariYaz(db, ki, {
      kaynak: 'arkon', kaynakAnahtari: anahtar, uretimEmriId: 999999, parcaNo: 'ORN-AQL-2', parcaAdi: null, N: 500, ayar: null,
      bulunan: { Kritik: null, Majör: majör, Minör: null }, not: null, op: { malzemeNo: mil, opNo: 20 },
    }));
    const ilk = await lot('aql:1', 2);
    assert.equal(ilk.karar, 'Ret', 'majör 1,0 normal: Ac 1, Re 2');
    assert.equal(ilk.plan.siniflar.find((x) => x.sinif === 'Majör')?.aql, '1.0', 'genel ayar (0,65) değil opun kuralı');
    await lot('aql:2', 2);
    assert.equal(n(await plan('ORN-AQL-2', 20)), 80, 'sıkılaştırılmış: 50 -> 80');

    // Risk k2: verilmiş karar lot kaydında sabittir; kural sonradan değişse de yeniden gönderim aynı kaydı ve kararı döner.
    const g = await yaz(kalite, yol, { surum: 1, kurallar: [{ ...kural, aql: { ...aql, mj: '6.5' } }] });
    assert.equal(g.statusCode, 200, g.body);
    const yeniden = await lot('aql:1', 2);
    assert.deepEqual([yeniden.kimlik, yeniden.karar, yeniden.yeni], [ilk.kimlik, 'Ret', false]);
    const govde = await o().vt.tx((db) => kmSorgular.kayitGovdesi(db, 'lot', ilk.kimlik));
    assert.equal((govde?.['plan'] as Record<string, { aql: string }>)['Majör']?.aql, '1.0');

    // Kural silinince op bugünkü (genel) hesaba döner.
    assert.equal((await yaz(kalite, yol, { surum: 2, kurallar: [] })).statusCode, 200);
    assert.equal(n(await plan('ORN-AQL-1', 20)), 80);
    await o().vt.tx((db) => kmSorgular.yaz(db, 'settings', 'genel', {}, yonId));
  });

  // Risk K3: aşama 2 OP numarasını rotada yeniden dizer; numune planı numarayı değil operasyonu izlemeli.
  test('3250 1b-2: rotada OP numaraları yer değiştirse de numune planı aynı operasyonda kalır ve aynı plan güncellenir', async () => {
    const kurallar = [{ kimlik: 'k3', ne: 'ilk', kim: ['kalite'], balonlar: 'hepsi', kapi: true }];
    const rev = (await o().sahip.tek<{ id: number }>("SELECT id FROM rota_revizyonu WHERE malzeme_id = $1 AND durum = 'yururlukte'", [flans]))!.id;
    const ilk = await yaz(kalite, `/kalite-merkezi/studyo/parcalar/${flans}/numune-planlari/20`, { surum: null, kurallar });
    assert.equal(ilk.statusCode, 200, ilk.body);
    const takas = async (a: number, b: number) => {
      await o().sahip.sorgu('ALTER TABLE rota_adimi DISABLE TRIGGER USER');
      await o().sahip.sorgu('UPDATE rota_adimi SET op_no = op_no + 1000 WHERE revizyon_id = $1 AND op_no IN ($2, $3)', [rev, a, b]);
      await o().sahip.sorgu('UPDATE rota_adimi SET op_no = CASE op_no WHEN $2::int + 1000 THEN $3::int ELSE $2::int END WHERE revizyon_id = $1 AND op_no IN ($2::int + 1000, $3::int + 1000)', [rev, a, b]);
      await o().sahip.sorgu('ALTER TABLE rota_adimi ENABLE TRIGGER USER');
    };
    await o().sahip.sorgu(
      'INSERT INTO rota_op_numarasi (malzeme_id, op_no, ilk_revizyon_id) VALUES ($1, 1010, $2), ($1, 1020, $2) ON CONFLICT DO NOTHING', [flans, rev]);
    await takas(10, 20);
    try {
      const parca = (await oku(kalite, `/kalite-merkezi/studyo/parcalar/${flans}`)).json() as KmStudyoParcaCevabi;
      assert.deepEqual(parca.numunePlanlari.find((p) => p.opNo === 10)?.kurallar.map((k) => k.kimlik), ['k3'], 'plan operasyonla OP 10 oldu');
      assert.equal(parca.numunePlanlari.find((p) => p.opNo === 20), undefined);
      const g = await yaz(kalite, `/kalite-merkezi/studyo/parcalar/${flans}/numune-planlari/10`, { surum: 1, kurallar: [...kurallar, { kimlik: 'k4', ne: 'son', kim: ['kalite'], balonlar: 'hepsi' }] });
      assert.equal(g.statusCode, 200, g.body);
      assert.deepEqual([(g.json() as { plan: KmNumunePlani }).plan.opNo, (g.json() as { plan: KmNumunePlani }).plan.surum], [10, 2]);
      const yeniYanlis = await yaz(kalite, `/kalite-merkezi/studyo/parcalar/${flans}/numune-planlari/10`, { surum: null, kurallar });
      assert.equal(yeniYanlis.statusCode, 409, 'aynı operasyona ikinci yeni plan yazılmaz');
      // 4367 (Test danışma 1): opun AQL lot kuralı da operasyonu izler; terminal ve plan yeni OP numarasıyla bulur.
      const aql = { seviye: 'II', kr: '%100', mj: '1.0', mn: '2.5' };
      const a = await yaz(kalite, `/kalite-merkezi/studyo/parcalar/${flans}/numune-planlari/10`, { surum: 2, kurallar: [...kurallar, { kimlik: 'k5', ne: 'aql', kim: ['kalite'], balonlar: 'hepsi', aql }] });
      assert.equal(a.statusCode, 200, a.body);
      const harita = (await o().vt.tx((db) => aqlKurallari(db, [flans]))).get(flans);
      assert.deepEqual([harita?.get(10), harita?.get(20)], [aql, undefined]);
    } finally {
      await takas(10, 20);
    }
  });

  test('KM-S15 numune, karar ve ölçüm yalnız eklenir; sonsuz ya da NaN sınır yazılamaz', async () => {
    await assert.rejects(o().sahip.sorgu('UPDATE kalite_merkezi_olcum SET uygun = NOT uygun'));
    await assert.rejects(o().sahip.sorgu('DELETE FROM kalite_merkezi_numune_karari'));
    await assert.rejects(o().sahip.sorgu('DELETE FROM kalite_merkezi_numune'));
    await assert.rejects(o().sahip.sorgu(
      "INSERT INTO kalite_merkezi_balon (resim_id, no, nominal, alt, ust, guncelleyen_id) VALUES ($1, 90, 'x', 'NaN', 'NaN', $2)", [resimId, yonId],
    ));
    await assert.rejects(o().sahip.sorgu(
      "INSERT INTO kalite_merkezi_balon (resim_id, no, nominal, alt, ust, guncelleyen_id) VALUES ($1, 91, 'x', '1', 'Infinity', $2)", [resimId, yonId],
    ));
  });

  test('KM-S49 tek taraflı sınır (4207 3b): veritabanı yalnız alt ya da yalnız üstü kabul eder, ters, NaN ve sonsuzu reddeder; ölçüm sayısal ve tek taraflı; mastar sonradan tek taraflı olunca eski nitel ölçüm kalır', async () => {
    const ekle = (no: number, alt: string | null, ust: string | null) => o().sahip.tek<{ id: number }>(
      "INSERT INTO kalite_merkezi_balon (resim_id, no, nominal, alt, ust, guncelleyen_id) VALUES ($1, $2, 'ORN', $3, $4, $5) RETURNING id", [resimId, no, alt, ust, yonId]);
    const enAz = (await ekle(92, '7', null))!.id;
    const enCok = (await ekle(93, null, '1.6'))!.id;
    for (const [no, alt, ust] of [[95, 'NaN', null], [96, null, 'Infinity'], [97, '-Infinity', null], [98, '2', '1']] as const) {
      await assert.rejects(ekle(no, alt, ust), `${String(alt)} / ${String(ust)}`);
    }
    const yazilan = await o().vt.tx((db) => olcumYaz(db, kaliteId, 'operator', {
      uretimEmriId: flansEmri, olcumler: [{ balonId: enAz, deger: '6.99' }, { balonId: enCok, deger: '1.6' }],
    }));
    assert.deepEqual(yazilan.map((x) => [x.balonId, x.deger, x.uygun]).sort(), [[enAz, '6.99', false], [enCok, '1.6', true]].sort());
    await assert.rejects(o().vt.tx((db) => olcumYaz(db, kaliteId, 'operator', { uretimEmriId: flansEmri, olcumler: [{ balonId: enCok, nitel: 'gecer' }] })),
      (h: UygulamaHatasi) => h.message === STUDYO_ILETILER.olcumSayisal);
    // Mastar balon nitel ölçülür; sınırı sonradan tek taraflı olunca eski nitel ölçüm ölçüldüğü andaki sonuçla kalır, yenisi sayısaldır.
    const mastar = (await ekle(94, null, null))!.id;
    await o().vt.tx((db) => olcumYaz(db, kaliteId, 'operator', { uretimEmriId: flansEmri, olcumler: [{ balonId: mastar, nitel: 'gecer' }] }));
    await o().sahip.sorgu("UPDATE kalite_merkezi_balon SET ust = '1.6' WHERE id = $1", [mastar]);
    await o().vt.tx((db) => olcumYaz(db, kaliteId, 'operator', { uretimEmriId: flansEmri, olcumler: [{ balonId: mastar, deger: '1.7' }] }));
    const kayit = await o().sahip.sorgu<{ deger: string | null; nitel: string | null; uygun: boolean }>(
      'SELECT deger::text, nitel, uygun FROM kalite_merkezi_olcum WHERE balon_id = $1 ORDER BY id', [mastar]);
    assert.deepEqual(kayit.map((x) => [x.deger, x.nitel, x.uygun]), [[null, 'gecer', true], ['1.7', null, false]]);
    await o().sahip.sorgu('UPDATE kalite_merkezi_balon SET aktif = false WHERE id = ANY($1)', [[enAz, enCok, mastar]]);
  });

  test('2037 (1080 a): kapanışı onaylanmış emre ölçüm, numune isteği ve numune kararı yazılmaz; kapanış açıkken yazılır', async () => {
    const olcumYolu = '/kalite-merkezi/studyo/olcumler/yaz';
    const n = await o().vt.tx((db) => numuneIste(db, yonId, { uretimEmriId: flansEmri, opNo: 40, balonlar: [balon.mastar], neden: 'Kapanış denemesi' }));
    await o().sahip.sorgu('INSERT INTO uretim_emirleri_kapanis (uretim_emri_id) VALUES ($1)', [flansEmri]);
    try {
      const acik = await yaz(kalite, olcumYolu, { uretimEmriId: flansEmri, olcumler: [{ balonId: balon.mastar, nitel: 'gecer' }] });
      assert.equal(acik.statusCode, 200, 'kapanış onay beklerken ölçüm yazılır');
      await o().sahip.sorgu("UPDATE uretim_emirleri_kapanis SET durum = 'tamam', eski = true, tamamlanma = now() WHERE uretim_emri_id = $1", [flansEmri]);
      const sayi = async () => (await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM kalite_merkezi_olcum WHERE uretim_emri_id = $1', [flansEmri]))!.n;
      const once = await sayi();
      const red = await yaz(kalite, olcumYolu, { uretimEmriId: flansEmri, olcumler: [{ balonId: balon.mastar, nitel: 'gecer' }] });
      assert.deepEqual([red.statusCode, ileti(red)], [409, STUDYO_ILETILER.emirKapandi]);
      await assert.rejects(o().vt.tx((db) => numuneIste(db, yonId, { uretimEmriId: flansEmri, opNo: 40, balonlar: [balon.mastar], neden: 'Kapanış sonrası' })),
        (h: UygulamaHatasi) => h.message === STUDYO_ILETILER.emirKapandi);
      await assert.rejects(o().vt.tx((db) => olcumYaz(db, kaliteId, 'operator', { uretimEmriId: flansEmri, numuneId: n.id, olcumler: [{ balonId: balon.mastar, nitel: 'gecer' }] })),
        (h: UygulamaHatasi) => h.message === STUDYO_ILETILER.emirKapandi);
      await assert.rejects(o().vt.tx((db) => numuneKarari(db, yonId, n.id, 'onay', null)), (h: UygulamaHatasi) => h.message === STUDYO_ILETILER.emirKapandi);
      assert.equal(await sayi(), once, 'reddedilen yazma ölçüm eklemez');
    } finally {
      await o().sahip.sorgu('DELETE FROM uretim_emirleri_kapanis WHERE uretim_emri_id = $1', [flansEmri]);
    }
  });
});
