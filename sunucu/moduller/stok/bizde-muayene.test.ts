import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { before, describe, test } from 'node:test';
import type { KmGirisBekleyenCevabi } from '#paylasilan/sozlesme/kalite-merkezi.ts';
import type { MuayeneAyrintisi, MuayeneSatiri } from '#paylasilan/sozlesme/kaynakta-muayene.ts';
import { BIZDE_MUAYENE_TERMINALDE, type TamMuayeneTanimi } from '#paylasilan/kaynakta-muayene.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { emirAyar, emirBitir, emirDuraklat, emirSayim, hataliKarariVer, istasyonlarinAcikIsleri, planlanacakIsEmirleri, smartesHareketi, takipAdimlari } from '../uretim-emirleri/disari.ts';
import { yaristir } from './fason-adet-ortak.test.ts';
import type { Cevap } from './elle-payi-ortak.test.ts';
import { fasonOrtami, type FasonIsi } from './elle-payi-fason-ortak.test.ts';

// 5526: bizdeki kaynağında muayene. Karar Kalite Merkezi'nde verilir; parça yalnız kararla ilerler, ret parça hatalı kaydına ayrılır.
// Her yol üretim lotu akışı kapalı ve açık koşar.
type Ileti = { mesaj?: string };
type Adim = { op: number; ham?: string };
for (const lotlu of [false, true]) describe(`stok: bizdeki kaynağında muayene, üretim lotu akışı ${lotlu ? 'açık' : 'kapalı'} (5526; gerçek PostgreSQL)`, { timeout: 300_000 }, () => {
  const t = fasonOrtami(`stok_bizde_muayene_${lotlu ? 'lot' : 'lotsuz'}`);
  const { o, istek } = t;
  let kym = 0;
  let depo = 0;
  before(async () => {
    await t.karantinaAc();
    await t.kisiEkle('kalite', 'kalite');
    kym = (await o().sahip.tek<{ id: number }>("SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'KYM'"))!.id;
    depo = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, ad, tur) SELECT min(id), 'BM-DEPO', 'Deneme depo', 'depo_zemini' FROM stok_depo RETURNING id"))!.id;
    if (lotlu) await o().sahip.sorgu(
      `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT 'stok.uretim-lotu-akisi', 'true'::jsonb, min(id) FROM kisi
       ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`);
  });
  const tamam = <T>(c: Cevap<T>): T => { assert.equal(c.durum, 200, JSON.stringify(c.govde)); return c.govde; };
  const ret = (c: Cevap<unknown>, durum: number, mesaj: string | RegExp): void => {
    assert.equal(c.durum, durum, JSON.stringify(c.govde));
    const m = (c.govde as Ileti).mesaj ?? '';
    if (typeof mesaj === 'string') assert.equal(m, mesaj); else assert.match(m, mesaj);
  };
  const reddeder = (is: Promise<unknown>, desen: string | RegExp): Promise<void> => assert.rejects(is, (h: Error) => {
    if (typeof desen === 'string') assert.equal(h.message, desen); else assert.match(h.message, desen);
    return true;
  });
  const tanim = (ek: Partial<TamMuayeneTanimi> = {}): TamMuayeneTanimi => ({ yer: 'bizde', yapan: 'musteri', haberGun: 3, belgeler: [], ...ek });

  async function malzemeVer(x: FasonIsi, miktar: string): Promise<void> {
    if (!lotlu) {
      await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, 'serbest', $3, now())", [x.k.ham, x.k.konum, miktar]);
      return;
    }
    tamam(await istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: x.k.ham, miktar, konumId: depo }] }));
    const parti = (await o().sahip.tek<{ id: number }>('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [x.k.ham]))!.id;
    const { teslim } = tamam(await istek<{ teslim: { id: number; surum: number } }>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: x.k.ham, miktar, statuId: null, partiId: parti, kaynak: { konumId: depo }, hedef: { istasyonId: t.istasyon() }, uretimEmriId: x.k.id, kartOnayi: true, not: null, kaynakKimligi: randomUUID(),
    }));
    tamam(await istek('operator', 'POST', `/stok/teslimler/${teslim.id}/teslim-al`, { surum: teslim.surum, alinan: miktar }));
  }
  // OP10 iş, OP20 bizde muayene, OP30 iş; fasonOp verilirse o adım fasondur.
  async function hazirla(g: { muayene?: Partial<TamMuayeneTanimi>; adimlar?: Adim[]; op?: number; fasonOp?: number; adet?: number } = {}): Promise<{ x: FasonIsi; m: number }> {
    const op = g.op ?? 20;
    const adet = g.adet ?? 13;
    const adimlar = g.adimlar ?? [{ op: 10, ham: '5' }, { op: 20 }, { op: 30 }];
    const kurulum = { adet, stok: '0', adimlar, opEk: { [op]: { operasyonTipiId: kym, muayene: tanim(g.muayene) } } };
    const x: FasonIsi = g.fasonOp === undefined ? { k: await t.kur(kurulum), firma: 0, isEmriId: 0 } : await t.isKur({ ...kurulum, kontrol: 'karantina', fasonOp: g.fasonOp });
    await malzemeVer(x, String(adet * 5));
    return { x, m: await t.adimi(x.k.id, op) };
  }
  const ayrinti = async (m: number, kim = 'yonetici'): Promise<MuayeneAyrintisi> => tamam(await istek<MuayeneAyrintisi>(kim, 'GET', `/kaynakta-muayeneler/${m}`));
  const satir = async (m: number): Promise<MuayeneSatiri | undefined> => (tamam(await istek<KmGirisBekleyenCevabi>('yonetici', 'GET', '/kalite-merkezi/giris/bekleyenler')).muayeneler ?? []).find((s) => s.isEmriId === m);
  interface KararEki { bekleyen?: number; kararNo?: number; kurulus?: string | null; hurdaNedeniKodu?: string | null; muayeneTarihi?: string }
  const karar = async (m: number, kabul: number, red: number, ek: KararEki = {}, kim = 'yonetici', kimlik: string = randomUUID()): Promise<Cevap<{ ayrinti: MuayeneAyrintisi; uyari: string | null; mesaj?: string }>> => {
    const a = ek.bekleyen === undefined || ek.kararNo === undefined ? await ayrinti(m) : null;
    return istek(kim, 'POST', `/kaynakta-muayeneler/${m}/karar`, {
      bekleyen: a?.satir.bekleyen, kararNo: a?.kararNo, kabul, red, muayeneEden: 'ORN kişi', kurulus: 'ORN kuruluş', muayeneTarihi: tesisGunu(Date.now()), ...(red > 0 ? { hurdaNedeniKodu: 'EP-H' } : {}), aciklama: null, ...ek, // saat-serbest: sunucu da aynı gerçek günü okur
    }, kimlik);
  };
  const geriAl = (m: number, no: number): Promise<Cevap<{ ayrinti: MuayeneAyrintisi } & Ileti>> => istek('yonetici', 'POST', `/kaynakta-muayeneler/${m}/kararlar/${no}/geri-al`, { neden: 'ORN yanlış adet' });
  const adimlar = async (x: FasonIsi): Promise<string> => (await o().sahip.sorgu<{ op: number; d: string; s: number | null }>(
    'SELECT op_no AS op, durum AS d, saglam_adet AS s FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [x.k.id])).map((a) => `${a.op}:${a.d}:${a.s ?? '-'}`).join(' ');
  const emir = async (id: number): Promise<string> => (await o().sahip.tek<{ d: string }>('SELECT durum AS d FROM uretim_emri WHERE id = $1', [id]))!.d;
  const hatalilar = async (x: FasonIsi): Promise<{ adet: number; iptal: boolean }[]> => o().sahip.sorgu(
    'SELECT adet, iptal_zamani IS NOT NULL AS iptal FROM uretim_emirleri_hatali_kaydi WHERE uretim_emri_id = $1 ORDER BY id', [x.k.id]);
  const basla = (x: FasonIsi, op: number): Promise<void> => t.basla(x.k.id, op);

  test('K1: 13 parça 5 ve 8 olarak iki kararda geçer; ret hatalıya ayrılır, karar gelmeden sonraki adım başlamaz', async () => {
    const { x, m } = await hazirla();
    await reddeder(basla(x, 30), /OP 20 kaynağında muayene kararını bekliyor/);
    ret(await karar(m, 1, 0), 400, /0 adedi aşıyor/);
    await t.say(x.k.id, 13, 0, 10);
    assert.equal((await satir(m))?.bekleyen, 13);
    const bir = tamam(await karar(m, 5, 0));
    assert.equal(bir.ayrinti.satir.bekleyen, 8);
    assert.equal(await adimlar(x), '10:tamam:13 20:calisiyor:- 30:bekliyor:-');
    const iki = tamam(await karar(m, 7, 1));
    assert.equal(iki.ayrinti.satir.bitti, true);
    assert.equal(await satir(m), undefined, 'karara bağlanan satır listeden düşer');
    // Ret edilen parça kalite kararını bekler: kendi işi, karar yeniden işle olana kadar muayene listesine girmez.
    const kolMuayeneleri = async (): Promise<number> => {
      const kollar = (await o().sahip.sorgu<{ id: number }>('SELECT id FROM uretim_emri WHERE ust_emir_id = $1', [x.k.id])).map((e) => e.id);
      return (tamam(await istek<KmGirisBekleyenCevabi>('yonetici', 'GET', '/kalite-merkezi/giris/bekleyenler')).muayeneler ?? []).filter((s) => kollar.includes(s.uretimEmriId)).length;
    };
    assert.equal(await kolMuayeneleri(), 0);
    assert.match(await adimlar(x), /20:tamam:12/);
    assert.deepEqual(await hatalilar(x), [{ adet: 1, iptal: false }]);
    await t.say(x.k.id, 12, 0, 30);
    assert.deepEqual(iki.ayrinti.kararlar.map((k) => [k.kararNo, k.kabul, k.red]), [[1, 5, 0], [2, 7, 1]]);
  });

  test('K2: ilk karardan geçen parça sonraki adımda sayılır, fazlası sayılmaz', async () => {
    const { x, m } = await hazirla();
    await t.say(x.k.id, 13, 0, 10);
    tamam(await karar(m, 5, 0));
    await basla(x, 30);
    await t.sayimYaz(x.k.id, 4);
    await reddeder(t.sayimYaz(x.k.id, 1), /yalnız gelen 5 parça sayılır/);
    ret(await geriAl(m, 1), 409, /OP 30 başladı/);
    tamam(await karar(m, 8, 0));
    await t.sayimYaz(x.k.id, 8);
    await t.bitir(x.k.id);
    assert.equal(await emir(x.k.id), 'bitti');
    ret(await geriAl(m, 2), 409, /Emir bitmiş/);
  });

  test('K3: terminal, elle giriş ve hatalı ayırma muayeneyi başlatamaz, sayamaz, bitiremez', async () => {
    const { x, m } = await hazirla();
    await t.say(x.k.id, 13, 0, 10);
    await reddeder(basla(x, 20), BIZDE_MUAYENE_TERMINALDE);
    tamam(await karar(m, 5, 0));
    const izler: string[] = [];
    const op = t.kim('operator');
    for (const [ad, is] of [
      ['sayım', () => t.tx((db) => emirSayim(db, op, x.k.id, { tur: 'saglam', adet: 1 }, { isEmriId: m }))],
      ['adım verilmeden sayım', () => t.tx((db) => emirSayim(db, op, x.k.id, { tur: 'saglam', adet: 1 }))],
      ['bitir', () => t.tx((db) => emirBitir(db, op, x.k.id, 13, undefined, m))],
      ['duraklat', () => t.tx((db) => emirDuraklat(db, op, x.k.id, undefined, m))],
      ['hazırlık', () => t.tx((db) => emirAyar(db, op, x.k.id, undefined, m))],
    ] as const) await assert.rejects(is(), (h: Error) => { izler.push(`${ad}: ${h.message}`); return true; }, ad);
    assert.deepEqual(izler.filter((i) => !i.endsWith(BIZDE_MUAYENE_TERMINALDE)), []);
    ret(await istek('operator', 'POST', `/uretim-emirleri/${x.k.id}/hatali`, { hurdaNedeniKodu: 'EP-H', adet: 1, isEmriId: m }), 409, BIZDE_MUAYENE_TERMINALDE);
    const simdi = new Date().toISOString(); // saat-serbest: sunucu da aynı gerçek günü okur
    ret(await istek('yonetici', 'POST', `/adimli-emirler/${x.k.id}/elle-hareket`, {
      isEmriId: m, baslangic: null, bitis: simdi, saglam: 1, hurda: 0, hurdaNedeniId: null, operatorId: op.id, makineId: null, not: null }), 409, BIZDE_MUAYENE_TERMINALDE);
    assert.equal((await satir(m))?.bekleyen, 8, 'denemeler bir şey yazmadı');
  });

  test('K4: hepsi ret: adım kapanır, sonraki adım açılmaz', async () => {
    const { x, m } = await hazirla();
    await t.say(x.k.id, 13, 0, 10);
    tamam(await karar(m, 0, 13));
    assert.deepEqual(await hatalilar(x), [{ adet: 13, iptal: false }]);
    assert.match(await adimlar(x), /20:tamam:0/);
    await assert.rejects(basla(x, 30));
  });

  test('K5: önce ret, sonra kabul; ret geri alınınca parça yeniden karar bekler', async () => {
    const { x, m } = await hazirla();
    await t.say(x.k.id, 13, 0, 10);
    const once = await t.stok(x.k.ham);
    tamam(await karar(m, 0, 2));
    tamam(await karar(m, 11, 0));
    assert.match(await adimlar(x), /20:tamam:11/);
    tamam(await geriAl(m, 1));
    assert.equal((await satir(m))?.bekleyen, 2, 'ayrılan 2 parça döner');
    assert.deepEqual(await hatalilar(x), [{ adet: 2, iptal: true }]);
    ret(await geriAl(m, 1), 409, /geri alınmış/);
    tamam(await geriAl(m, 2));
    assert.equal((await satir(m))?.bekleyen, 13);
    assert.deepEqual(await t.stok(x.k.ham), once, 'stok ilk hâline döner');
    tamam(await karar(m, 13, 0));
    await t.say(x.k.id, 13, 0, 30);
    assert.equal(await emir(x.k.id), 'bitti');
  });

  test('K6: istenen belge kararın kendi belgesidir; ret yalnızsa istenmez', async () => {
    const { x, m } = await hazirla({ muayene: { belgeler: ['Muayene raporu'] } });
    await t.say(x.k.id, 13, 0, 10);
    ret(await karar(m, 5, 0), 409, /Eksik: Muayene raporu/);
    assert.equal(await adimlar(x), '10:tamam:13 20:bekliyor:- 30:bekliyor:-', 'reddedilen karar adımı başlatmaz');
    tamam(await karar(m, 0, 1));
    const yukle = async (no: number): Promise<void> => {
      const pdf = Buffer.from(`%PDF-1.4\n% ORN ${randomUUID()}\n%%EOF\n`);
      const ozet = (await import('node:crypto')).createHash('sha256').update(pdf).digest('hex');
      tamam(await istek('yonetici', 'POST', `/dosyalar/${ozet}/parca`, { sira: 0, toplam: 1, veri: pdf.toString('base64') }));
      tamam(await istek('yonetici', 'POST', `/kaynakta-muayeneler/${m}/kararlar/${no}/belgeler`, { ozet, dosyaAdi: 'ORN.pdf', belgeTuru: 'Muayene raporu' }));
    };
    await yukle(2);
    tamam(await karar(m, 5, 0));
    ret(await karar(m, 7, 0), 409, /Eksik: Muayene raporu/);
    const a = await ayrinti(m);
    assert.equal(a.kararlar[1]?.belgeler.length, 1);
    ret(await istek('yonetici', 'POST', `/kaynakta-muayeneler/${m}/kararlar/2/belgeler/${a.kararlar[1]!.belgeler[0]!.ozet}/kaldir`), 409, /kaldırılamaz/);
    await yukle(2);
    assert.equal((await ayrinti(m)).kararlar[1]?.belgeler.length, 2, 'yanına yenisi eklenir');
  });

  test('K7: aynı anda iki karar: biri yazılır, ötekine değişti denir; önceki sayım karar altına inmez', async () => {
    const { x, m } = await hazirla();
    await t.say(x.k.id, 13, 0, 10);
    const c = await Promise.all([karar(m, 5, 0, { bekleyen: 13, kararNo: 1 }), karar(m, 6, 0, { bekleyen: 13, kararNo: 1 }, 'kalite')]);
    assert.deepEqual(c.map((y) => y.durum).sort(), [200, 409], JSON.stringify(c.map((y) => y.govde)));
    ret(c.find((y) => y.durum === 409)!, 409, /muayene bekleyen adet değişti/);
    assert.equal((await ayrinti(m)).kararlar.length, 1);
  });

  test('K8: önceki adım az sayıp bitince muayene kendiliğinden kapanır; sayım kararın altına düzeltilemez', async () => {
    const { x, m } = await hazirla();
    await basla(x, 10);
    await t.sayimYaz(x.k.id, 10);
    tamam(await karar(m, 11, 0));
    assert.match(await adimlar(x), /10:calisiyor:- 20:calisiyor:-/);
    await reddeder(t.sayimYaz(x.k.id, -1), /11 (adet|parça)/);
    await t.bitir(x.k.id);
    assert.match(await adimlar(x), /10:tamam:11 20:tamam:11/);
  });

  test('K9: muayene ilk adım ve son adım', async () => {
    const ilk = await hazirla({ op: 10, adimlar: [{ op: 10 }, { op: 20, ham: '5' }] });
    assert.equal((await satir(ilk.m))?.bekleyen, 13);
    tamam(await karar(ilk.m, 13, 0));
    assert.match(await adimlar(ilk.x), /10:tamam:13/);
    assert.notEqual(await emir(ilk.x.k.id), 'bitti');
    await t.say(ilk.x.k.id, 13, 0, 20);
    const son = await hazirla({ op: 20, adimlar: [{ op: 10, ham: '5' }, { op: 20 }] });
    await t.say(son.x.k.id, 13, 0, 10);
    assert.notEqual(await emir(son.x.k.id), 'bitti');
    tamam(await karar(son.m, 13, 0));
    assert.equal(await emir(son.x.k.id), 'bitti');
  });

  test('K10: muayeneden sonraki fason, karar gelmeden gönderilmez; gelen kadar gönderilir', async () => {
    const { x, m } = await hazirla({ fasonOp: 30, adimlar: [{ op: 10, ham: '5' }, { op: 20 }, { op: 30 }, { op: 40 }] });
    await t.say(x.k.id, 13, 0, 10);
    ret(await t.gidisYaz(x, 5) as never, 409, /OP 20 kaynağında muayene kararını bekliyor/);
    tamam(await karar(m, 5, 0));
    ret(await t.gidisYaz(x, 6) as never, 409, /yalnız gelen 5 parça fasona gönderilir/);
    await t.gidis(x, 5);
    ret(await geriAl(m, 1), 409, /OP 30 başladı ya da parçası gönderildi/);
  });

  test('K14: bizdeki muayene emirde fasona alınmaz; bütünü de bir kısmı da okunur biçimde reddedilir', async () => {
    const { x, m } = await hazirla({ fasonOp: 30, adimlar: [{ op: 10, ham: '5' }, { op: 20 }, { op: 30 }, { op: 40 }] });
    const surum = (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [x.k.id]))!.surum;
    const neden = /Kaynağında muayene adımının yeri rotadan gelir/;
    ret(await istek('yonetici', 'POST', `/adimli-emirler/${x.k.id}/uretim-yeri`, { opNo: 20, yer: 'fason', firmaId: x.firma, terminGun: 3, surum }), 409, neden);
    ret(await istek('yonetici', 'POST', `/adimli-emirler/${x.k.id}/is-emirleri/${m}/kismi-fason`, { adet: 5, firmaId: x.firma, terminGun: 3, surum }), 409, neden);
    assert.match(await adimlar(x), /20:(bekliyor|calisiyor|planli)/);
  });

  test('K11: randevu yazılır, değişir, iptal olur; eski pencere reddedilir, karar randevuyu kapatır', async () => {
    const { x, m } = await hazirla();
    const gun = tesisGunu(Date.now()); // saat-serbest: sunucu da aynı gerçek günü okur
    const yaz = (sonSira: number, an: string, gelecek = 'ORN kişi') => istek<MuayeneAyrintisi & Ileti>('yonetici', 'POST', `/kaynakta-muayeneler/${m}/randevu`, { sonSira, cagri: gun, an, gelecek, aciklama: null });
    ret(await yaz(0, '2020-01-02T10:00:00+03:00'), 400, /geçmişte/);
    tamam(await yaz(0, `${gun}T23:30:00+03:00`));
    ret(await yaz(0, `${gun}T23:40:00+03:00`), 409, /Randevu bu arada değişti/);
    tamam(await yaz(1, `${gun}T23:40:00+03:00`));
    assert.equal((await satir(m))?.randevu?.sira, 2);
    tamam(await istek('yonetici', 'POST', `/kaynakta-muayeneler/${m}/randevu/iptal`, { sonSira: 2, neden: 'ORN ertelendi' }));
    assert.equal((await satir(m))?.randevu, null);
    tamam(await yaz(3, `${gun}T23:45:00+03:00`));
    await t.say(x.k.id, 13, 0, 10);
    const { ayrinti: a } = tamam(await karar(m, 5, 0));
    assert.deepEqual(a.randevular.map((r) => r.hal), ['acik', 'acik', 'iptal', 'acik', 'kapandi']);
    ret(await istek('operator', 'GET', `/kaynakta-muayeneler/${m}`), 403, /./);
  });

  test('K13: iki karar arasında muayene açık iş, duruş ya da çalışma süresi sayılmaz; planda görünür, terminalin iş listesinde görünmez', async () => {
    const { x, m } = await hazirla();
    await t.say(x.k.id, 13, 0, 10);
    tamam(await karar(m, 5, 0));
    const emirNo = (await o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [x.k.id]))!.no;
    await t.tx(async (db) => {
      const takip = (await takipAdimlari(db, [x.k.id])).get(x.k.id)!.find((a) => a.isEmriId === m)!;
      assert.deepEqual([takip.durum, takip.calisma, takip.baslatilabilir, takip.biten], ['bekliyor', null, false, 5]);
      assert.deepEqual((await istasyonlarinAcikIsleri(db, [t.istasyon()])).filter((i) => i.emirNo === emirNo && i.suruyor), []);
      assert.equal((await planlanacakIsEmirleri(db)).some((i) => i.id === m), false);
      assert.equal((await planlanacakIsEmirleri(db, { muayeneDahil: true })).some((i) => i.id === m), true);
      const kayit = await o().sahip.sorgu<{ olay: string }>('SELECT olay FROM uretim_kaydi WHERE is_emri_id = $1', [m]);
      assert.deepEqual(kayit, [], 'başlatma kaydı yazılmaz, süre uydurulmaz');
    });
    const durum = tamam(await istek<{ adimlar: { isEmriId: number; sistemStatusu: string; calisma: string | null; terminal: string | null }[] }>('yonetici', 'GET', `/adimli-emirler/${x.k.id}/adim-durumu`)).adimlar.find((a) => a.isEmriId === m)!;
    assert.deepEqual([durum.sistemStatusu, durum.calisma, durum.terminal], ['beklemede', null, null]);
  });

  test('K12: iş partilere dağıtılınca her partinin muayenesi kendisinindir', async () => {
    const { x } = await hazirla();
    await t.say(x.k.id, 13, 0, 10);
    const kollar = await t.dagit(x.k.id, [6, 7]);
    for (const [i, kol] of kollar.entries()) {
      const m = await t.adimi(kol, 20);
      const n = i === 0 ? 6 : 7;
      assert.equal((await satir(m))?.bekleyen, n);
      tamam(await karar(m, n - i, i));
    }
  });

  const randevuYaz = async (m: number, an = '23:40'): Promise<void> => {
    const gun = tesisGunu(Date.now()); // saat-serbest: sunucu da aynı gerçek günü okur
    tamam(await istek('yonetici', 'POST', `/kaynakta-muayeneler/${m}/randevu`, { sonSira: (await ayrinti(m)).randevular.at(-1)?.sira ?? 0, cagri: gun, an: `${gun}T${an}:00+03:00`, gelecek: 'ORN kişi', aciklama: null }));
  };
  const sonRandevu = async (m: number): Promise<{ hal: string; aciklama: string | null } | undefined> => (await o().sahip.sorgu<{ hal: string; aciklama: string | null }>(
    'SELECT hal, aciklama FROM uretim_emirleri_muayene_randevusu WHERE is_emri_id = $1 ORDER BY sira', [m])).at(-1);

  for (const [buyuk, kucuk] of [[6, 3], [5, 4]] as const) test(`K15: bölme ${buyuk}+${kucuk}: açık randevu kola kopyalanır, karar kendi partisinde kalır, bekleyeni kalmayan ana muayene biter, kol katılınca adet tutar`, async () => {
    const adet = buyuk + kucuk;
    // Randevu varken bölünür; yalnız kola karar verilir, sonra kol katılır.
    const bir = await hazirla({ adet });
    await t.say(bir.x.k.id, adet, 0, 10);
    await randevuYaz(bir.m);
    const kol = await t.kolAyir(bir.x.k.id, 2, kucuk);
    const kolM = await t.adimi(kol, 20);
    assert.deepEqual([(await satir(bir.m))?.bekleyen, (await satir(kolM))?.bekleyen, (await satir(kolM))?.randevu?.gelecek], [buyuk, kucuk, 'ORN kişi']);
    tamam(await karar(kolM, kucuk, 0));
    assert.equal((await satir(bir.m))?.bekleyen, buyuk, 'kolun kararı ana işin bekleyenini değiştirmez');
    assert.equal((await satir(bir.m))?.randevu?.sira, 1, 'ana işin randevusu durur');
    tamam(await karar(bir.m, buyuk, 0));
    await t.say(bir.x.k.id, adet, 0, 30);
    assert.equal(await emir(bir.x.k.id), 'bitti');
    // Bir kısmına karar varken bekleyenin hepsi kola ayrılır: ana işin muayenesi karar beklemeden biter.
    const iki = await hazirla({ adet });
    await t.say(iki.x.k.id, adet, 0, 10);
    tamam(await karar(iki.m, buyuk, 0));
    const kol2 = await t.kolAyir(iki.x.k.id, 2, kucuk);
    assert.match(await adimlar(iki.x), new RegExp(`20:tamam:${buyuk}`));
    const kol2M = await t.adimi(kol2, 20);
    assert.equal((await satir(kol2M))?.bekleyen, kucuk);
    tamam(await karar(kol2M, kucuk, 0));
    await t.say(iki.x.k.id, adet, 0, 30);
    assert.equal(await emir(iki.x.k.id), 'bitti');
  });

  test('K16: randevulu iş dağıtılınca her parti randevuyu alır; muayenesinde karar olan iş dağıtılamaz, karar geri alınınca dağıtılır', async () => {
    const { x, m } = await hazirla();
    await t.say(x.k.id, 13, 0, 10);
    await randevuYaz(m);
    tamam(await karar(m, 5, 0, { muayeneTarihi: '2026-01-05' }));
    const dene = async () => istek<Ileti>('planlama', 'POST', `/adimli-emirler/${x.k.id}/partilere-dagit`, { surum: await t.surum(x.k.id), partiler: [{ adet: 6 }, { adet: 7 }] });
    ret(await dene(), 409, /OP 20 kaynağında muayenesinde karar var; iş partilere dağıtılamaz/);
    tamam(await geriAl(m, 1));
    for (const kol of await t.dagit(x.k.id, [6, 7])) {
      const s = await satir(await t.adimi(kol, 20));
      assert.deepEqual([s?.randevu?.sira, s?.randevu?.gelecek], [1, 'ORN kişi']);
    }
  });

  test('K17: iptal edilen işin randevusu kapanır, satırı listeden düşer; partiye katılan işin randevusu kapanır, kalanınki durur', async () => {
    const { x, m } = await hazirla();
    await randevuYaz(m);
    tamam(await istek('yonetici', 'POST', `/adimli-emirler/${x.k.id}/iptal`, { surum: await t.surum(x.k.id) }));
    assert.deepEqual(await sonRandevu(m), { hal: 'iptal', aciklama: 'Emir iptal edildi.' });
    assert.equal(await satir(m), undefined);
    const iki = await hazirla();
    await randevuYaz(iki.m);
    const [a, b] = await t.dagit(iki.x.k.id, [6, 7]);
    const [aM, bM] = [await t.adimi(a!, 20), await t.adimi(b!, 20)];
    tamam(await istek('planlama', 'POST', `/adimli-emirler/${a}/birlestir`, { kaynakEmirId: b, surum: await t.surum(a!), kaynakSurum: await t.surum(b!) }));
    assert.deepEqual([await sonRandevu(aM), await sonRandevu(bM)], [{ hal: 'acik', aciklama: null }, { hal: 'iptal', aciklama: 'İş başka partiye katıldı.' }]);
  });

  test('K18: geçmiş giriş ve toplu üretim girişi muayeneyi sayamaz', async () => {
    const { x, m } = await hazirla();
    const gun = tesisGunu(Date.now()); // saat-serbest: sunucu da aynı gerçek günü okur
    const g = (opNo: number) => ({ opNo, baslama: null, bitis: gun, saglam: 13, hurda: 0, hurdaNedeniId: null, operatorId: null });
    ret(await istek('yonetici', 'POST', `/adimli-emirler/${x.k.id}/gecmis-giris`, { surum: await t.surum(x.k.id), baslama: gun, bitis: gun, stokaYaz: false, adimlar: [g(10), g(20)] }), 409, BIZDE_MUAYENE_TERMINALDE);
    await t.say(x.k.id, 13, 0, 10);
    const govde = { operasyonlar: [{ isEmriId: m, saglam: { eski: 0, yeni: 13 } }], operatorId: t.kim('operator').id, tarih: null, neden: null, hurdaNedeniId: null };
    ret(await istek('yonetici', 'POST', '/stok/uretim-girisi-tablosu/kontrol', govde), 409, `OP 20: ${BIZDE_MUAYENE_TERMINALDE}`);
    assert.equal((await satir(m))?.bekleyen, 13);
  });

  test('K19: 10 eşzamanlı tur (karar ile önceki sayım, karar ile gönderme, iki karar): kilitlenme yok, adet iki kez sayılmaz', async () => {
    const dene = async (is: Promise<unknown>): Promise<string> => is.then(() => 'tamam', (h: Error & { code?: string }) => {
      if (h.code === '40P01' || /deadlock/i.test(h.message)) return 'KİLİTLENME';
      return 'ret';
    });
    for (let tur = 0; tur < 10; tur += 1) {
      const { x, m } = await hazirla({ adet: 6, fasonOp: 30, adimlar: [{ op: 10, ham: '5' }, { op: 20 }, { op: 30 }, { op: 40 }] });
      await basla(x, 10);
      await t.sayimYaz(x.k.id, 2); // ilk parça başlangıçta sayıldı
      const kararSonucu = (c: Cevap<unknown>): string => { assert.ok(c.durum === 200 || c.durum === 409, JSON.stringify(c.govde)); return c.durum === 200 ? 'tamam' : 'ret'; };
      const [a, b] = await Promise.all([karar(m, 2, 0, { bekleyen: 3, kararNo: 1 }).then(kararSonucu), dene(t.sayimYaz(x.k.id, 1))]);
      assert.deepEqual([b, ['tamam', 'ret'].includes(a)], ['tamam', true]);
      if (a === 'ret') tamam(await karar(m, 2, 0));
      const s1 = (await satir(m))!;
      assert.deepEqual([s1.kabul, s1.bekleyen], [2, 2]);
      const [c, d] = await yaristir(() => [karar(m, 1, 0, { bekleyen: 2, kararNo: 2 }).then(kararSonucu), t.gidisYaz(x, 2).then((y) => kararSonucu(y as unknown as Cevap<unknown>))]);
      assert.deepEqual([c, d], ['tamam', 'tamam']);
      const iki = (await Promise.all([karar(m, 1, 0, { bekleyen: 1, kararNo: 3 }), karar(m, 1, 0, { bekleyen: 1, kararNo: 3 }, 'kalite')])).map(kararSonucu).sort();
      assert.deepEqual(iki, ['ret', 'tamam']);
      const sayac = (await o().sahip.tek<{ n: number }>("SELECT coalesce(sum(adet), 0)::int AS n FROM uretim_sayimi WHERE is_emri_id = $1 AND tur = 'saglam'", [m]))!.n;
      assert.equal(sayac, 4, `tur ${tur}`);
    }
  });

  for (const son of ['rework', 'kabul', 'hurda'] as const) for (const [kabul, red] of [[7, 1], [0, 8]] as const) test(`K20: 5 parça kabul edilip sonraki operasyon başladıktan sonra kalana ${kabul} kabul, ${red} ret yazılır; ret ${son} kararıyla sonuna gider`, async () => {
    const { x, m } = await hazirla();
    await t.say(x.k.id, 13, 0, 10);
    tamam(await karar(m, 5, 0));
    await basla(x, 30);
    await t.sayimYaz(x.k.id, 2);
    tamam(await karar(m, kabul, red));
    assert.equal(await satir(m), undefined);
    await assert.rejects(t.sayimYaz(x.k.id, 3 + kabul), /./, 'ret edilen parça sonraki operasyonda sayılmaz');
    const [kayit] = await o().sahip.sorgu<{ id: number; kol: number }>('SELECT id, hedef_emir_id AS kol FROM uretim_emirleri_hatali_kaydi WHERE uretim_emri_id = $1', [x.k.id]);
    await t.tx((db) => hataliKarariVer(db, t.kim('yonetici'), kayit!.id, { karar: son, not: 'ORN not', ncrKimlik: null }));
    if (son === 'rework') {
      const rw = (await o().sahip.tek<{ id: number; op: number }>("SELECT id, op_no AS op FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND tur = 'rework'", [kayit!.kol]))!;
      await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET istasyon_id = $2 WHERE id = $1', [rw.id, t.istasyon()]);
      await t.say(kayit!.kol, red, 0, rw.op);
      const km = await t.adimi(kayit!.kol, 20);
      assert.equal((await satir(km))?.bekleyen, red, 'yeniden işlenen parça yeniden muayene bekler');
      tamam(await karar(km, red, 0));
    }
    await t.sayimYaz(x.k.id, (son === 'hurda' ? 5 + kabul : 13) - 3);
    await t.bitir(x.k.id).catch(() => null);
    assert.equal(await emir(x.k.id), 'bitti', await adimlar(x));
    const urun = (await o().sahip.tek<{ no: number }>('SELECT malzeme_no AS no FROM uretim_emri WHERE id = $1', [x.k.id]))!.no;
    assert.equal(await t.toplam(urun), son === 'hurda' ? 5 + kabul : 13);
    assert.deepEqual(await t.stok(x.k.ham), {});
  });

  test('K21: ret kola ayrıldıktan sonra önceki sayım azaltılınca ileti karara bağlanan bütün parçayı söyler', async () => {
    const { x, m } = await hazirla({ adet: 9 });
    await basla(x, 10);
    await t.sayimYaz(x.k.id, 5);
    tamam(await karar(m, 0, 4));
    await reddeder(t.sayimYaz(x.k.id, -4), lotlu ? /^OP 10: 4 adet bu istasyondan ayrıldı/ : /muayenede 4 parça karara bağlandı; önceki adımın sağlamı 4 adedin altına inemez/);
    await t.sayimYaz(x.k.id, -2);
    assert.equal((await satir(m))?.bekleyen, 0);
  });

  test('K22: iş merkezi kısıtlı kişi başka merkezin muayenesini göremez, karar yazamaz; muayene tarihi ileri olamaz', async () => {
    const { x, m } = await hazirla();
    await t.say(x.k.id, 13, 0, 10);
    const { id } = t.kim('kalite');
    const im = (await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`BM${m}`, 'Başka Merkez']))!.id;
    // Yetkin olduğu istasyonun merkezi de izinli sayılır; ortak düzenek herkesi yetkin kılar.
    await o().sahip.sorgu('DELETE FROM istasyonlar_yetkinlik WHERE kisi_id = $1', [id]);
    await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2)', [id, im]);
    try {
      ret(await istek('kalite', 'GET', `/kaynakta-muayeneler/${m}`), 403, /./);
      ret(await karar(m, 5, 0, { bekleyen: 13, kararNo: 1 }, 'kalite'), 403, /./);
      const { muayeneler } = tamam(await istek<KmGirisBekleyenCevabi>('kalite', 'GET', '/kalite-merkezi/giris/bekleyenler'));
      assert.deepEqual((muayeneler ?? []).filter((s) => s.isEmriId === m), []);
    } finally {
      await o().sahip.sorgu('DELETE FROM kisi_is_merkezi WHERE kisi_id = $1', [id]);
    }
    ret(await karar(m, 5, 0, { muayeneTarihi: tesisGunu(Date.now() + 86_400_000) }, 'kalite'), 400, 'Muayene tarihi gelecekte olamaz.'); // saat-serbest: sunucu da aynı gerçek günü okur
    tamam(await karar(m, 5, 0, {}, 'kalite'));
  });

  test('K23: işareti sonradan kaldırılan tipte açık emrin muayenesi sürer; göçten önceki KYM ve başka kodlu emir listeye girmez, terminalde kalır', async () => {
    const eskiEmir = async (tip: number | null): Promise<{ x: FasonIsi; m: number }> => {
      const k = await t.kur({ adet: 13, stok: '0', adimlar: [{ op: 10, ham: '5' }, { op: 20 }, { op: 30 }], ...(tip === null ? {} : { opEk: { 20: { operasyonTipiId: tip } } }) });
      const x = { k, firma: 0, isEmriId: 0 };
      await malzemeVer(x, '65');
      return { x, m: await t.adimi(k.id, 20) };
    };
    const emirler = [['KYM eski', await eskiEmir(kym)], ['başka kodlu eski', await eskiEmir(null)], ['yeni', await hazirla()], ['işareti kaldırılmış', await hazirla()]] as const;
    const durumlar: string[] = [];
    for (const [ad, { x, m }] of emirler) {
      await t.say(x.k.id, 13, 0, 10);
      const yeni = ad === 'yeni' || ad === 'işareti kaldırılmış';
      if (yeni) tamam(await karar(m, 5, 0));
      if (ad === 'işareti kaldırılmış') await o().sahip.sorgu('UPDATE istasyonlar_operasyon_tipi SET kaynakta_muayene = false WHERE id = $1', [kym]);
      try {
        const listede = (await satir(m))?.bekleyen ?? 'yok';
        const terminal = await basla(x, 20).then(() => 'başladı', (h: Error) => (h.message === BIZDE_MUAYENE_TERMINALDE ? 'reddetti' : h.message));
        if (yeni) tamam(await karar(m, 8, 0));
        durumlar.push(`${ad}: ${listede}, ${terminal}, ${(await adimlar(x)).split(' ')[1]!}`);
      } finally {
        await o().sahip.sorgu('UPDATE istasyonlar_operasyon_tipi SET kaynakta_muayene = true WHERE id = $1', [kym]);
      }
    }
    assert.deepEqual(durumlar, [
      'KYM eski: yok, başladı, 20:calisiyor:-', 'başka kodlu eski: yok, başladı, 20:calisiyor:-', 'yeni: 8, reddetti, 20:tamam:13', 'işareti kaldırılmış: 8, reddetti, 20:tamam:13',
    ]);
  });

  type HataliKaydi = { id: number; adet: number };
  const hataliKayitlari = (e: number): Promise<HataliKaydi[]> => o().sahip.sorgu('SELECT id, adet FROM uretim_emirleri_hatali_kaydi WHERE uretim_emri_id = $1 ORDER BY id', [e]);
  const kaliteKarari = (id: number, kararAdi: 'kabul' | 'sartli_kabul' | 'hurda'): Promise<unknown> =>
    t.tx((db) => hataliKarariVer(db, t.kim('yonetici'), id, { karar: kararAdi, not: 'ORN not', ncrKimlik: null }));
  const urunAdedi = async (e: number): Promise<number> => t.toplam((await o().sahip.tek<{ m: number }>('SELECT malzeme_no AS m FROM uretim_emri WHERE id = $1', [e]))!.m);
  for (const son of ['kabul', 'sartli_kabul', 'hurda'] as const) for (const sonAdim of [false, true]) test(`K24: hepsi iki kararda ret, önce ikinciye hurda, sonra birinciye ${son}${sonAdim ? ', muayene son operasyon' : ''}: ürün = adet eksi hurda, sahipsiz parça kalmaz`, async () => {
    const { x, m } = await hazirla({ adimlar: [{ op: 10, ham: '5' }, { op: 20 }, ...(sonAdim ? [] : [{ op: 30 }])] });
    await t.say(x.k.id, 13, 0, 10);
    tamam(await karar(m, 0, 8));
    tamam(await karar(m, 0, 5));
    const [ilk, ikinci] = await hataliKayitlari(x.k.id);
    await kaliteKarari(ikinci!.id, 'hurda');
    await kaliteKarari(ilk!.id, son);
    const kalan = son === 'hurda' ? 0 : 8;
    if (kalan > 0 && !sonAdim) await t.say(x.k.id, kalan, 0, 30);
    assert.equal(await urunAdedi(x.k.id), kalan);
    assert.deepEqual(await t.stok(x.k.ham), {});
  });

  for (const [kucuk, kararli] of [[3, false], [5, false], [3, true], [5, true]] as const) test(`K25: 9 parçadan ${kucuk} ayrılır, ${kararli ? 'önce 2 kabul 1 ret' : 'karar yokken'}; kolda da ret: iş hurdalar düşülmüş adetle biter`, async () => {
    const { x, m } = await hazirla({ adet: 9 });
    await t.say(x.k.id, 9, 0, 10);
    if (kararli) {
      tamam(await karar(m, 2, 1));
      await kaliteKarari((await hataliKayitlari(x.k.id))[0]!.id, 'hurda');
    }
    const kalan = kararli ? 6 : 9;
    const kol = await t.kolAyir(x.k.id, 2, kucuk);
    const km = await t.adimi(kol, 20);
    assert.deepEqual([(await satir(m))?.bekleyen, (await satir(km))?.bekleyen], [kalan - kucuk, kucuk]);
    tamam(await karar(km, kucuk - 1, 1));
    await kaliteKarari((await hataliKayitlari(kol))[0]!.id, 'hurda');
    tamam(await karar(m, kalan - kucuk, 0));
    const son = kararli ? 7 : 8;
    await t.say(x.k.id, son, 0, 30);
    assert.deepEqual([await urunAdedi(x.k.id), await emir(x.k.id), await t.stok(x.k.ham)], [son, 'bitti', {}]);
  });

  test('K26: SmartES bizdeki muayeneyi başlatamaz; muayenede sayılan adet elle düzeltilemez, yolu iletide yazar', async () => {
    const { x, m } = await hazirla();
    await t.say(x.k.id, 13, 0, 10);
    const an = new Date().toISOString(); // saat-serbest: hareket sunucu saatiyle aynı ana yazılır
    await reddeder(t.yolla((db) => smartesHareketi(db, t.kim('operator').id, x.k.id, m, { tur: 'baslat', an }, 1)), BIZDE_MUAYENE_TERMINALDE);
    tamam(await karar(m, 5, 0));
    const sayim = (await o().sahip.tek<{ id: number }>("SELECT max(id)::int AS id FROM uretim_sayimi WHERE is_emri_id = $1 AND tur = 'saglam'", [m]))!.id;
    const once = await adimlar(x);
    ret(await istek('yonetici', 'POST', `/adimli-emirler/${x.k.id}/elle-duzeltme`, { sayimId: sayim, adet: 4, hurdaNedeniId: null, neden: 'ORN yanlış adet' }), 409, /Kalite Merkezi'nde kararı geri alıp yeniden yazın/);
    assert.equal(await adimlar(x), once);
  });
});
