import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, test } from 'node:test';
import type { Db } from '#cekirdek/db.ts';
import { islemKilidiAl, islemKilidiDene } from '#cekirdek/kilit.ts';
import { kullaniciYukle } from '../kisiler/disari.ts';
import { adimUretimBilgileri, adimUretimBilgisi, emirBitir, hataliKarariVer } from '../uretim-emirleri/disari.ts';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import { emirIptalYansit } from './disari.ts';
import { adimCiktisiCozucusuKaydet, istasyonKonumuBul, teslimGonder } from './servis.ts';
import { hataliParcaOrtami } from './hatali-parca-ortak.test.ts';
import type { Hata, HataliParcaOrtami } from './hatali-parca-ortak.test.ts';

type Kurulum = Awaited<ReturnType<HataliParcaOrtami['hazirla']>>;

describe('stok: hatalı parça ara adımda, bölünen ve geri alınan kolda (gerçek PostgreSQL)', () => {
  const {
    kisiler, o, istek, kart, istasyon, makineEkle, malKabul, terminal, yonetici, bitir, baslat, karar, hatali, bekleyenlereMakine, istasyonaVer, hazirla, sonuc, ayrilan,
    toplamAyrilan, nedenler, statuOf, surum, bol, ayriKur,
  } = hataliParcaOrtami();

  // 4743: hâl değiştirmeyen adım stokta hareket yazmaz; parça ondan önceki adımın istasyonunda kalır ve sonraki adım oradan düşer.
  test('4743 emre eklenen ara adımdan sonra parça gerçekten durduğu istasyondan düşer; başka emrin parçası yerinde kalır, fazlası eksiye düşer', async () => {
    const x = await ayriKur(3, { statulu: [10], ekAdim: true });
    await x.yap(x.e, 10);
    await x.yap(x.e, 10);
    await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = miktar + 5 WHERE malzeme_id = $1 AND statu_id = $2', [x.hm, x.statu.get(10)]);
    assert.deepEqual(await x.yerler(), ['A OP10 15'], 'ara adım parçayı taşımaz');
    assert.deepEqual(await x.hazirMi(x.e, x.c.id), { hazir: true, eksikler: [] });
    await x.basla(x.e);
    assert.equal(await x.say(x.e, 10), null, 'eksik uyarısı yok');
    assert.deepEqual(await x.yerler(), ['A OP10 5']);
    assert.match(String(await x.say(x.e, 1)), /1 eksik; eksiye düştü/);
    assert.deepEqual(await x.yerler(), ['A OP10 5', 'C OP10 -1']);
  });

  test('4743 ara adımın istasyonunda teslim alınan parça oradan, kalanı önceki istasyondan düşer', async () => {
    const x = await ayriKur(3, { statulu: [10], ekAdim: true });
    await x.yap(x.e, 10);
    const t = await istek<{ teslim: { id: number; surum: number } } & Hata>('depo', 'POST', '/stok/teslimler/gonder', {
      malzemeId: x.hm, miktar: '4', statuId: x.statu.get(10), kaynak: { istasyonId: x.a.id }, hedef: { istasyonId: x.b.id }, uretimEmriId: x.e, kartOnayi: true, kaynakKimligi: randomUUID(),
    });
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
    assert.equal((await istek('operator', 'POST', `/stok/teslimler/${t.govde.teslim.id}/teslim-al`, { surum: t.govde.teslim.surum, alinan: '4' })).durum, 200);
    await x.yap(x.e, 10);
    assert.deepEqual(await x.yerler(), ['A OP10 6', 'B OP10 4']);
    await x.basla(x.e);
    assert.equal(await x.say(x.e, 4), null);
    assert.deepEqual(await x.yerler(), ['A OP10 6'], 'en yakın istasyon önce');
    assert.equal(await x.say(x.e, 6), null);
    assert.deepEqual(await x.yerler(), []);
  });

  test('4743 önceki istasyonların kilidi kimlik sırasıyla alınır: ilkini bekleyen sayım ötekini tutmaz', async () => {
    const KILIT = 'stok.oncul-istasyon-neti';
    const x = await ayriKur(3, { statulu: [10], ekAdim: true });
    await x.yap(x.e, 10); await x.yap(x.e, 10);
    await x.basla(x.e);
    const [ak, bk] = await o().vt.tx(async (db) => [await istasyonKonumuBul(db, x.a.id, 'istasyonId'), await istasyonKonumuBul(db, x.b.id, 'istasyonId')] as const);
    assert.ok(ak < bk, 'ön koşul: uzaktaki istasyonun kimliği küçük');
    let sayim: Promise<unknown> | undefined;
    await o().vt.tx(async (db) => {
      await islemKilidiAl(db, KILIT, ak);
      sayim = x.say(x.e, 10);
      await kilitteBekleyenler(o().sahip, (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid, 1);
      assert.equal(await islemKilidiDene(db, KILIT, bk), true);
    });
    assert.equal(await sayim, null);
    assert.deepEqual(await x.yerler(), []);
  });

  test('4743 arka arkaya hâlsiz adımlar: hammadde ilk istasyondan bir kez düşer', async () => {
    const x = await ayriKur(4, { statulu: [] });
    for (let i = 0; i < 3; i += 1) assert.equal(await x.yap(x.e, 10), null);
    assert.deepEqual(await x.yerler(), ['A HM 10']);
    await bekleyenlereMakine(x.e, x.b.makine);
    assert.equal(await x.yap(x.e, 10), null);
    assert.deepEqual(await sonuc(x, [x.e]), { sarf: ['10.000'], istasyonda: [], mamul: '10.000' });
  });

  test('4743 kendi çıktı kartını giren adımın gerisine bakılmaz: ilk istasyona emre verilmiş aynı parça sonraki adımın girdisi sayılmaz', async () => {
    const x = await ayriKur(3, { statulu: [10] });
    const cikti = await kart('yarimamul');
    adimCiktisiCozucusuKaydet(async (_db, g) => (g.malzemeNo === x.mm && g.opNo === 20 ? cikti : null));
    try {
      await malKabul(cikti, '3');
      await istasyonaVer({ hm: cikti, a: x.a, e: x.e }, '3');
      await x.yap(x.e, 10); await x.yap(x.e, 10);
      const ciktilar = async () => (await o().vt.sorgu<{ i: number; m: string }>(
        `SELECT k.istasyon_id AS i, sum(b.miktar)::text AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id
          WHERE b.malzeme_id = $1 AND b.miktar <> 0 GROUP BY 1`, [cikti])).map((r) => [r.i, Number(r.m)]).sort((p, q) => p[0]! - q[0]!);
      assert.deepEqual(await ciktilar(), [[x.a.id, 3], [x.b.id, 10]]);
      await x.basla(x.e);
      assert.equal(await x.say(x.e, 10), null);
      assert.match(String(await x.say(x.e, 1)), /1 eksik; eksiye düştü/);
      assert.deepEqual(await ciktilar(), [[x.a.id, 3], [x.c.id, -1]]);
    } finally { adimCiktisiCozucusuKaydet(async () => null); }
  });

  test('4743 kolun kendi ara adımından sonraki adımı da parçayı ana emrin bıraktığı istasyondan çeker', async () => {
    const x = await ayriKur(4, { statulu: [10, 30], ekAdim: true });
    await x.yap(x.e, 10);
    const kol = await bol(x.e, 2, 2, 40);
    assert.deepEqual((await ayrilan(x, [x.e, kol])).map((r) => [r.e, Number(r.m)]), [[x.e, 8], [kol, 2]], 'ayrılan kola bir kez geçer');
    await bekleyenlereMakine(kol, x.b.makine);
    await x.yap(kol, 2);
    assert.deepEqual(await x.yerler(), ['A OP10 10']);
    await bekleyenlereMakine(kol, x.c.makine);
    assert.equal(await x.yap(kol, 2), null);
    assert.deepEqual(await x.yerler(), ['A OP10 8', 'C OP30 2']);
  });

  test('4743 ilk adımın giriş yerinde duran hammadde, hâlsiz ilk adımdan sonraki adımın parçası sayılmaz', async () => {
    const x = await ayriKur(3, { statulu: [] });
    const ara = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO stok_konum (depo_id, kod, tur, ad) SELECT depo_id, 'ORN-4743', 'ara_alan', 'ORN ara' FROM stok_konum WHERE istasyon_id = $1 AND tur = 'istasyon' RETURNING id", [x.a.id]))!.id;
    await o().sahip.sorgu(
      'INSERT INTO rota_is_emri_yeri (is_emri_id, giris_konum_id, cikis_konum_id) SELECT id, $2, NULL FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 10', [x.e, ara]);
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, statu_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, NULL, 'serbest', '5', now())", [x.hm, ara]);
    await x.yap(x.e, 10);
    await x.basla(x.e);
    await x.say(x.e, 10); await x.kapat(x.e);
    await x.basla(x.e);
    assert.equal(await x.say(x.e, 10), null);
    assert.match(String(await x.say(x.e, 1)), /1 eksik; eksiye düştü/);
    assert.deepEqual(await x.yerler(), ['? HM 5', 'C HM -1']);
  });

  test('4743 hâl değiştiren adımın gerisine bakılmaz: ilk istasyonda artan hammadde sonraki adımın parçası sayılmaz', async () => {
    const x = await ayriKur(3, { statulu: [10], hammadde: '12' });
    await x.yap(x.e, 10); await x.yap(x.e, 10);
    assert.deepEqual(await x.yerler(), ['A HM 2', 'B HM 10']);
    await x.basla(x.e); await x.say(x.e, 10);
    assert.match(String(await x.say(x.e, 1)), /1 eksik; eksiye düştü/);
    assert.deepEqual(await x.yerler(), ['A HM 2', 'C HM -1']);
  });

  test('4743 adımın giriş yeri seçiliyse parça orada beklenir, önceki istasyonlara bakılmaz', async () => {
    const x = await ayriKur(3, { statulu: [10], ekAdim: true });
    await x.yap(x.e, 10); await x.yap(x.e, 10);
    const ck = await o().vt.tx((db) => istasyonKonumuBul(db, x.c.id, 'istasyonId'));
    await o().sahip.sorgu(
      'INSERT INTO rota_is_emri_yeri (is_emri_id, giris_konum_id, cikis_konum_id) SELECT id, $2, NULL FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 30', [x.e, ck]);
    await x.basla(x.e);
    assert.match(String(await x.say(x.e, 10)), /10 eksik; eksiye düştü/);
    assert.deepEqual(await x.yerler(), ['A OP10 10', 'C OP10 -10']);
  });

  test('4743 ara adımdan sonra bölünen kol da parçayı ana emrin bıraktığı istasyondan çeker', async () => {
    const x = await ayriKur(4, { statulu: [10, 30], ekAdim: true });
    await x.yap(x.e, 10); await x.yap(x.e, 10);
    const kol = await bol(x.e, 3, 2, 40);
    await bekleyenlereMakine(kol, x.c.makine);
    assert.equal(await x.yap(kol, 2), null);
    assert.deepEqual(await x.yerler(), ['A OP10 8', 'C OP30 2']);
    assert.equal(await x.yap(x.e, 8), null);
    assert.deepEqual(await x.yerler(), ['C OP30 10']);
  });

  // 4694: emre ayrılı hammaddede hatalı parçanın payı kaydıyla kola geçer. Adıma girenden fazla sayım onu yiyemez: fark lotsuz eksiye düşer,
  // lotta hatalı parçanın hammaddesi kalır. Fazlası geri alınınca eksi kapanır, lot değişmez.
  test('4694 girenden fazla sayım, hatalı parçaya ayrılan hammaddeyi lottan düşmez; sayım düzeltilince lotsuz eksi kapanır', async () => {
    const x = await hazirla({ adim: 2, statulu: [10], stok: '11', teslim: '11' });
    await o().sahip.sorgu('INSERT INTO stok_rezerve (malzeme_id, statu_id, uretim_emri_id, miktar) VALUES ($1, NULL, $2, 11)', [x.hm, x.e]);
    const kalan = async () => (await o().vt.sorgu<{ lotlu: boolean; m: string }>(
      `SELECT parti_id IS NOT NULL AS lotlu, sum(miktar)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id IS NULL
        GROUP BY 1 HAVING sum(miktar) <> 0 ORDER BY 1 DESC`, [x.hm])).map((r) => [r.lotlu ? 'lot' : 'lotsuz', r.m]);
    await baslat(x.e);
    const h = await hatali(x.e, 2);
    assert.deepEqual((await ayrilan(x, [x.e, h.kol])).map((r) => [r.e, r.m]), [[x.e, '9.000'], [h.kol, '2.000']]);
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: 9 })).durum, 200);
    assert.deepEqual(await kalan(), [['lot', '2.000']], 'ön koşul: girenin hepsi sayıldı ya da hatalıda');
    const fazla = await terminal(x.e, { tur: 'saglam', adet: 3 });
    assert.equal(fazla.durum, 200, String(fazla.mesaj));
    assert.match(fazla.uyari ?? '', /istasyonda 3 eksik; eksiye düştü, stok düzeltecek\./);
    assert.deepEqual(await kalan(), [['lot', '2.000'], ['lotsuz', '-3.000']]);
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: -1 }, false)).durum, 200);
    assert.deepEqual(await kalan(), [['lot', '2.000'], ['lotsuz', '-2.000']]);
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: -2 }, false)).durum, 200);
    assert.deepEqual(await kalan(), [['lot', '2.000']]);
  });

  // 4694-1 a: karar beklerken OP30 eldeki 8 ile yürür (akışlı); bitince birleşme OP40'a kayar ve kol OP30'u kendi yapar.
  async function karariBeklerkenOp30(): Promise<{ x: Kurulum; kayit: number; kol: number }> {
    const x = await hazirla({ adim: 4, statulu: [10, 20, 30] });
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET bagimlilik = 'akisli', devir_adedi = 1 WHERE uretim_emri_id = $1 AND op_no = 30", [x.e]);
    await baslat(x.e); await bitir(x.e, 10);
    await baslat(x.e);
    const h = await hatali(x.e, 2);
    await bitir(x.e, 8);
    await baslat(x.e);
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: 8 })).durum, 200);
    return { x, kayit: h.kayit, kol: h.kol };
  }
  const emirResmi = async (x: Kurulum, kol: number) => ({
    adet: (await o().vt.tek<{ a: number }>("SELECT sum(adet)::int AS a FROM uretim_emri WHERE id = ANY($1::int[]) AND durum <> 'iptal'", [[x.e, kol]]))!.a,
    adimlar: (await o().vt.sorgu<{ e: number; op: number; d: string; s: number | null }>(
      'SELECT uretim_emri_id AS e, op_no AS op, durum AS d, saglam_adet AS s FROM uretim_emirleri_is_emri WHERE uretim_emri_id = ANY($1::int[]) AND op_no >= 30 ORDER BY 1, 2', [[x.e, kol]]))
      .map((r) => [r.e === kol ? 'kol' : 'ana', r.op, r.d, r.s]),
  });

  test('4694-1 a karar beklerken OP30 8 ile biter: kabul edilen 2 parça OP30\'u kolda yapıp OP40\'ta katılır; hammadde 10, mamul 10, statüde kalan yok', async () => {
    const { x, kayit, kol } = await karariBeklerkenOp30();
    await bitir(x.e, 8);
    assert.deepEqual(await emirResmi(x, kol), { adet: 10, adimlar: [['ana', 30, 'tamam', 8], ['ana', 40, 'bekliyor', null], ['kol', 30, 'bekliyor', null]] });
    await karar(kayit, 'kabul');
    const kolOp30 = (await o().vt.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 30', [kol]))!.id;
    const tek = (await o().vt.tx((db) => adimUretimBilgisi(db, kolOp30)))?.oncekiOpNolari;
    assert.equal(tek?.at(-1), 20, 'kabul edilen parçanın son geçtiği adım hatalı adımdır');
    assert.deepEqual((await o().vt.tx((db) => adimUretimBilgileri(db, [kolOp30]))).get(kolOp30)?.oncekiOpNolari, tek, 'toplu okuma aynı');
    await bekleyenlereMakine(kol, x.a.makine);
    await baslat(kol); await bitir(kol, 2);
    await baslat(x.e); await bitir(x.e, 10);
    assert.deepEqual(await sonuc(x, [x.e, kol]), { sarf: ['10.000', '0'], istasyonda: [{ statu: null, m: '2.000' }], mamul: '10.000' });
    assert.deepEqual(await ayrilan(x, [x.e, kol]), []);
  });

  test('4694-1 a OP30 bitişi ile kalite kararı aynı anda: iki sırada da emir ve kol toplamı 10, parça iki kez sayılmaz, stok aynı', async () => {
    // Önce giren işlemini, öbürü emrin kilidinde beklemeye başlayınca bitirir: sıra kesindir.
    const kilitBekleyen = async (): Promise<void> => {
      for (let n = 0; n < 200; n += 1) {
        const r = await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND cardinality(pg_blocking_pids(pid)) > 0');
        if (r!.n > 0) return;
        await new Promise((c) => { setTimeout(c, 25); });
      }
      throw new Error('ikinci işlem kilitte beklemedi');
    };
    const stok = [];
    for (const once of ['bitir', 'kabul'] as const) {
      const { x, kayit, kol } = await karariBeklerkenOp30();
      const y = await yonetici();
      const isler = {
        bitir: async (db: Db) => { await emirBitir(db, y, x.e, 8); },
        kabul: async (db: Db) => { await hataliKarariVer(db, y, kayit, { karar: 'kabul', not: null, ncrKimlik: null }); },
      };
      let girdi: () => void = () => undefined;
      const ilkGirdi = new Promise<void>((c) => { girdi = c; });
      const ilk = o().vt.tx(async (db) => { await isler[once](db); girdi(); await kilitBekleyen(); });
      await Promise.race([ilkGirdi, ilk]);
      const ikinci = o().vt.tx(isler[once === 'bitir' ? 'kabul' : 'bitir']);
      await Promise.all([ilk, ikinci]);
      const resim = await emirResmi(x, kol);
      assert.equal(resim.adet, 10, `${once} önce: emir ve açık kolun toplamı`);
      assert.deepEqual(resim.adimlar, once === 'bitir'
        ? [['ana', 30, 'tamam', 8], ['ana', 40, 'bekliyor', null], ['kol', 30, 'bekliyor', null]]
        : [['ana', 30, 'tamam', 8], ['ana', 40, 'bekliyor', null]], `${once} önce`);
      const s = await sonuc(x, [x.e, kol]);
      const op = new Map([...x.statu].map(([opNo, id]) => [id, opNo]));
      stok.push({ ...s, istasyonda: s.istasyonda.map((r) => [r.statu === null ? null : op.get(r.statu), r.m]) });
    }
    // Kabul edilen 2 parça hatalı adımı (OP20) geçmiştir; kolun OP30'unu o statüde bekler.
    assert.deepEqual(stok[0], { sarf: ['0', '0'], istasyonda: [[null, '2.000'], [20, '2.000'], [30, '8.000']], mamul: '0' });
    assert.deepEqual(stok[1], stok[0]);
  });

  test('D2 ortadan açılan kol (OP20\'de hatalı, OP10 ve OP20 statülü): hatalı parçanın OP10 parçası bölmede kola geçer, kopya OP20 onu çevirir; hayali parça kalmaz', async () => {
    const x = await hazirla({ adim: 3, statulu: [10, 20] });
    const s10 = await statuOf(10);
    await baslat(x.e); await bitir(x.e, 10);
    await baslat(x.e);
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: 5 })).durum, 200);
    const once = await toplamAyrilan(x, [x.e], s10);
    const h = await hatali(x.e, 1);
    assert.deepEqual((await ayrilan(x, [h.kol])).map((r) => [r.s, r.m]), [[s10, '1.000']], 'kolun payı: 1 OP10 parçası');
    assert.equal(await toplamAyrilan(x, [x.e, h.kol], s10), once, 'üst ve kolun toplamı korunur (Risk D2 koşul 1)');
    assert.deepEqual(await nedenler(x, h.kol), ['ayir Kola ayrıldı']);
    const kopya = (await o().vt.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [h.kol]))!.id;
    assert.deepEqual((await o().vt.tx((db) => adimUretimBilgisi(db, kopya)))?.oncekiOpNolari, [10], 'kopyanın öncesi üst emrin OP10\'u');
    assert.deepEqual((await o().vt.tx((db) => adimUretimBilgileri(db, [kopya]))).get(kopya)?.oncekiOpNolari, [10], 'toplu okuma aynı');
    await karar(h.kayit, 'rework');
    await bitir(x.e, 9);
    await bekleyenlereMakine(h.kol, x.a.makine);
    await baslat(h.kol); await bitir(h.kol, 1);
    await baslat(h.kol); await bitir(h.kol, 1);
    await baslat(x.e); await bitir(x.e, 10);
    assert.deepEqual(await sonuc(x, [x.e, h.kol]), { sarf: ['10.000', '0'], istasyonda: [{ statu: null, m: '2.000' }], mamul: '10.000' }, 'statüde parça kalmaz');
    assert.deepEqual(await ayrilan(x, [x.e, h.kol]), []);
  });

  test('4742 kilit sırası: birleşmeyen kolun son bitişi stoğu beklerken üst emrin sayımı gelir; ikisi de yazılır, hammadde bir kez düşer', async () => {
    const x = await hazirla({ adim: 1 });
    await baslat(x.e);
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: 5 })).durum, 200);
    const h = await hatali(x.e, 1);
    await karar(h.kayit, 'rework');
    await bekleyenlereMakine(h.kol, await makineEkle(x.a.id));
    await baslat(h.kol); await bitir(h.kol, 1);
    await baslat(h.kol);
    let bitis: Promise<unknown> | undefined;
    let sayim: ReturnType<typeof terminal> | undefined;
    await o().vt.tx(async (db) => {
      await db.sorgu('SELECT id FROM stok_bakiye WHERE malzeme_id = $1 FOR UPDATE', [x.hm]);
      const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
      bitis = bitir(h.kol, 1).then(() => 'bitti', String);
      await kilitteBekleyenler(o().sahip, pid, 1);
      sayim = terminal(x.e, { tur: 'saglam', adet: 1 }).catch((n: unknown) => ({ durum: 0, mesaj: String(n), uyari: null }));
      await kilitteBekleyenler(o().sahip, pid, 2);
    });
    assert.deepEqual([await bitis, (await sayim!).durum, (await sayim!).mesaj], ['bitti', 200, null]);
    assert.deepEqual(await sonuc(x, [x.e, h.kol]), { sarf: ['6.000', '1.000'], istasyonda: [{ statu: null, m: '5.000' }], mamul: '7.000' });
  });

  test('4742 kilit sırası: emre kartsız gönderme stoğu beklerken emrin sayımı gelir; ikisi de yazılır', async () => {
    const x = await hazirla({ adim: 1 });
    await baslat(x.e);
    const b = await istasyon();
    const depo = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('depo')!)))!;
    let gonderme: Promise<unknown> | undefined;
    let sayim: ReturnType<typeof terminal> | undefined;
    await o().vt.tx(async (db) => {
      await db.sorgu('SELECT id FROM stok_bakiye WHERE malzeme_id = $1 FOR UPDATE', [x.hm]);
      const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
      gonderme = o().vt.tx((t) => teslimGonder(t, depo, {
        malzemeId: x.hm, miktar: '2', statuId: null, kaynak: { istasyonId: x.a.id }, hedef: { istasyonId: b.id }, uretimEmriId: x.e, kaynakKimligi: randomUUID(),
      })).then(() => 'gönderildi', String);
      await kilitteBekleyenler(o().sahip, pid, 1);
      sayim = terminal(x.e, { tur: 'saglam', adet: 3 }).catch((n: unknown) => ({ durum: 0, mesaj: String(n), uyari: null }));
      await kilitteBekleyenler(o().sahip, pid, 2);
    });
    assert.deepEqual([await gonderme, (await sayim!).durum, (await sayim!).mesaj], ['gönderildi', 200, null]);
    assert.deepEqual(await sonuc(x, [x.e]), { sarf: ['3.000'], istasyonda: [{ statu: null, m: '9.000' }], mamul: '3.000' });
  });

  test('D2 planlama bölmesi (OP20\'de 3, OP30\'da birleşir, statülü): OP10 parçası kola geçer, kol çevirir, birleşmede üste döner; ana OP30 durmaz', async () => {
    const x = await hazirla({ adim: 3, statulu: [10, 20] });
    const s10 = await statuOf(10);
    await baslat(x.e); await bitir(x.e, 10);
    const kol = await bol(x.e, 2, 3, 30);
    assert.deepEqual((await ayrilan(x, [x.e, kol])).filter((r) => r.s === s10).map((r) => [r.e, r.m]), [[x.e, '7.000'], [kol, '3.000']]);
    await baslat(x.e); await bitir(x.e, 7);
    await bekleyenlereMakine(kol, x.a.makine);
    await baslat(kol); await bitir(kol, 3);
    await baslat(x.e); await bitir(x.e, 10);
    assert.deepEqual(await sonuc(x, [x.e, kol]), { sarf: ['10.000', '0'], istasyonda: [{ statu: null, m: '2.000' }], mamul: '10.000' });
  });

  test('4673 kolu geri al: kola geçen ayrılan üste bölmeden önceki gibi döner; kolda iş başladıysa reddedilir ve ayrılan değişmez', async () => {
    const x = await hazirla({ adim: 3, statulu: [10, 20] });
    const s10 = await statuOf(10);
    await baslat(x.e); await bitir(x.e, 10);
    const bastaki = await ayrilan(x, [x.e]);
    const kol = await bol(x.e, 2, 4, 30);
    assert.equal(await toplamAyrilan(x, [kol], s10), 4, 'ön koşul: devir yapıldı');
    const g = await geriAl(x.e, kol);
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.deepEqual(await ayrilan(x, [x.e, kol]), bastaki, 'üstün ayrılanı bölmeden önceki gibi, kolda 0');
    assert.deepEqual(await nedenler(x, kol), ['ayir Kola ayrıldı', 'kaldir Parti birleşti']);
    // Üst OP20'de çalışırken ayrılan kol da döner; üst kalan işi tek emir olarak bitirir, sarf bölünmemiş emirle aynıdır.
    await baslat(x.e);
    const kol2 = await bol(x.e, 2, 3, 30);
    const g2 = await geriAl(x.e, kol2);
    assert.equal(g2.durum, 200, JSON.stringify(g2.govde));
    assert.deepEqual(await ayrilan(x, [x.e, kol2]), bastaki);
    const kol3 = await bol(x.e, 2, 3, 30);
    const bolunmus = await ayrilan(x, [x.e, kol3]);
    await bekleyenlereMakine(kol3, x.a.makine);
    await bitir(x.e, 7);
    await baslat(kol3);
    const red = await geriAl(x.e, kol3);
    assert.equal(red.durum, 409, 'kolda iş başladı');
    assert.equal(await toplamAyrilan(x, [kol3], s10), 3);
    assert.deepEqual((await ayrilan(x, [kol3])), bolunmus.filter((r) => r.e === kol3), 'ret ayrılanı değiştirmez');
    await bitir(kol3, 3);
    await baslat(x.e); await bitir(x.e, 10);
    assert.deepEqual(await sonuc(x, [x.e, kol, kol2, kol3]), { sarf: ['10.000', '0', '0', '0'], istasyonda: [{ statu: null, m: '2.000' }], mamul: '10.000' });
  });

  // Kolun malzeme isteği ve hazırlık listesi (4673): istek operatörün, liste deponundur.
  const istekAc = async (x: Kurulum, uretimEmriId: number, miktar: string, malzemeId = x.hm): Promise<number> => {
    const c = await istek<{ istek: { id: number } } & Hata>('operator', 'POST', '/stok/malzeme-istekleri/ac', { malzemeId, miktar, istasyonId: x.a.id, uretimEmriId, not: null, kaynakKimligi: randomUUID() });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.istek.id;
  };
  const istekDurumu = async (id: number) => (await o().vt.tek<{ d: string }>('SELECT durum AS d FROM stok_malzeme_istegi WHERE id = $1', [id]))!.d;
  const listeAc = async (istekIdler: number[], hedef: Record<string, number>) => {
    const c = await istek<{ toplama: { id: number; surum: number }; adimlar: { id: number }[] } & Hata>('depo', 'POST', '/stok/toplamalar', { ad: 'ORN hazirlik', kalemler: [], istekIdler, hedef });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde;
  };
  const geriAl = async (e: number, kol: number, kimlik?: string) => istek<Hata>('planlama_proje', 'POST', `/adimli-emirler/${String(e)}/birlestir`,
    { kaynakEmirId: kol, surum: await surum(e), kaynakSurum: await surum(kol) }, kimlik);

  test('4673 kolu geri al: ana emrin adedi, sayımları ve ayrılanı bölmeden önceki gibi (OP20\'de sayım varken); kolun açık isteği iptal, listedeki listeye kalır; yinelenen istek tek yazar', async () => {
    const x = await hazirla({ adim: 3, statulu: [10, 20] });
    await baslat(x.e); await bitir(x.e, 10);
    await baslat(x.e);
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: 4 })).durum, 200);
    const hurdaNedeniId = (await o().vt.tek<{ id: number }>("SELECT id FROM hurda_nedeni WHERE kod = 'HPS-HN'"))!.id;
    assert.equal((await terminal(x.e, { tur: 'hurda', adet: 1, hurdaNedeniId })).durum, 200);
    const resim = async () => ({
      adet: (await o().vt.tek<{ a: number }>('SELECT adet AS a FROM uretim_emri WHERE id = $1', [x.e]))!.a,
      sayim: await o().vt.sorgu('SELECT i.op_no, i.durum, s.tur, sum(s.adet)::int AS adet FROM uretim_emirleri_is_emri i LEFT JOIN uretim_sayimi s ON s.is_emri_id = i.id WHERE i.uretim_emri_id = $1 GROUP BY 1, 2, 3 ORDER BY 1, 3', [x.e]),
      ayrilan: await ayrilan(x, [x.e]),
    });
    const once = await resim();
    const kol = await bol(x.e, 2, 3, 30);
    assert.equal((await resim()).adet, 7);
    const [acik, listede, ustun] = [await istekAc(x, kol, '1'), await istekAc(x, kol, '2'), await istekAc(x, x.e, '1')];
    await listeAc([listede], { istasyonId: x.a.id });
    const [kimlik, govde] = [randomUUID(), { kaynakEmirId: kol, surum: await surum(x.e), kaynakSurum: await surum(kol) }];
    const gonder = () => istek<Hata>('planlama_proje', 'POST', `/adimli-emirler/${String(x.e)}/birlestir`, govde, kimlik);
    const ilk = await gonder();
    assert.equal(ilk.durum, 200, JSON.stringify(ilk.govde));
    assert.deepEqual(await resim(), once);
    assert.deepEqual([await istekDurumu(acik), await istekDurumu(listede), await istekDurumu(ustun)], ['iptal', 'hazirlaniyor', 'acik']);
    const iz = await nedenler(x, kol);
    const ikinci = await gonder();
    assert.deepEqual([ikinci.durum, ikinci.govde], [200, ilk.govde], 'aynı istek kimliği ilk cevabı döner');
    assert.equal((await geriAl(x.e, kol)).durum, 409, 'kapanan kol yeniden geri alınmaz');
    assert.deepEqual([await resim(), await nedenler(x, kol)], [once, iz], 'ikinci istek yazmaz');
  });

  const akis = (acik: boolean) => o().sahip.sorgu(
    `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT 'stok.uretim-lotu-akisi', $1::jsonb, min(id) FROM kisi
     ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger`, [JSON.stringify(acik)]);
  test('4673 kolu geri al: kola üretim lotu hazırlanıyorken ve hazırlanmışken reddedilir, hiçbir şey yazılmaz', async () => {
    const x = await hazirla({ adim: 3, statulu: [10, 20] });
    await baslat(x.e); await bitir(x.e, 10);
    const kol = await bol(x.e, 2, 3, 30);
    const hazirlikYeri = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO stok_konum (depo_id, kod, ad, tur) SELECT depo_id, 'ORN-HPS-HZR', 'ORN hazirlik', 'depo_zemini' FROM stok_konum WHERE kod = 'KABUL' RETURNING id"))!.id;
    await akis(true);
    try {
      const [listede, acik] = [await istekAc(x, kol, '2'), await istekAc(x, kol, '1')];
      const t = await listeAc([listede], { konumId: hazirlikYeri });
      const resim = async () => [await surum(x.e), await surum(kol), await ayrilan(x, [x.e, kol]), await istekDurumu(acik)];
      const reddedilir = async (neden: string) => {
        const once = await resim();
        const g = await geriAl(x.e, kol);
        assert.equal(g.durum, 409, neden);
        assert.match(g.govde.mesaj, /^Partiye üretim lotu hazırlandı/, neden);
        assert.deepEqual(await resim(), once);
      };
      await reddedilir('liste sürüyor');
      let s = t.toplama.surum;
      for (const a of t.adimlar) {
        const c = await istek<{ toplama: { surum: number } } & Hata>('depo', 'POST', `/stok/toplamalar/${String(t.toplama.id)}/adimlar/${String(a.id)}/topla`, { surum: s });
        assert.equal(c.durum, 200, JSON.stringify(c.govde));
        s = c.govde.toplama.surum;
      }
      assert.equal((await istek('depo', 'POST', `/stok/toplamalar/${String(t.toplama.id)}/kapat`, { surum: s, durum: 'bitti' })).durum, 200);
      assert.equal(await istekDurumu(listede), 'hazirlandi');
      await reddedilir('lot hazır');
    } finally { await akis(false); }
  });

  test('4673 kolu geri al: lot akışındaki kolun lot doğurmayan (sarf) isteği süren listedeyken geri alınır, istek listede kalır', async () => {
    const x = await hazirla({ adim: 3, statulu: [10, 20] });
    const sarf = await kart('sarf');
    await malKabul(sarf, '5');
    await baslat(x.e); await bitir(x.e, 10);
    const kol = await bol(x.e, 2, 3, 30);
    const hazirlikYeri = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO stok_konum (depo_id, kod, ad, tur) SELECT depo_id, 'ORN-HPS-HZR2', 'ORN hazirlik 2', 'depo_zemini' FROM stok_konum WHERE kod = 'KABUL' RETURNING id"))!.id;
    await akis(true);
    try {
      // Kol ilk hammadde hazırlığında lot akışına girer; liste iptal edilince lot doğmaz, emir akışta kalır.
      const hammadde = await listeAc([await istekAc(x, kol, '1')], { konumId: hazirlikYeri });
      assert.equal((await istek('depo', 'POST', `/stok/toplamalar/${String(hammadde.toplama.id)}/kapat`, { surum: hammadde.toplama.surum, durum: 'iptal' })).durum, 200);
      assert.ok(await o().vt.tek('SELECT 1 AS v FROM stok_uretim_lotu_emri WHERE uretim_emri_id = $1', [kol]), 'ön koşul: kol lot akışında');
      const listede = await istekAc(x, kol, '2', sarf);
      const liste = await listeAc([listede], { istasyonId: x.a.id });
      const g = await geriAl(x.e, kol);
      assert.equal(g.durum, 200, JSON.stringify(g.govde));
      assert.equal(await istekDurumu(listede), 'hazirlaniyor');
      // 4927: parti elle üstüne döndü; listeden çıkan isteği açık kalmaz.
      assert.equal((await istek('depo', 'POST', `/stok/toplamalar/${String(liste.toplama.id)}/kapat`, { surum: liste.toplama.surum, durum: 'iptal' })).durum, 200);
      assert.equal(await istekDurumu(listede), 'iptal');
    } finally { await akis(false); }
  });

  test('D2 kol iptal edilince kola geçen ayrılan açık üste döner (Risk D2 koşul 5, soru 1)', async () => {
    const x = await hazirla({ adim: 3, statulu: [10, 20] });
    const s10 = await statuOf(10);
    await baslat(x.e); await bitir(x.e, 10);
    const bastaki = await ayrilan(x, [x.e]);
    const kol = await bol(x.e, 2, 4, 30);
    assert.equal(await toplamAyrilan(x, [kol], s10), 4);
    const i = await istek<Hata>('planlama_proje', 'POST', `/adimli-emirler/${String(kol)}/iptal`, { surum: await surum(kol) });
    assert.equal(i.durum, 200, JSON.stringify(i.govde));
    assert.deepEqual(await ayrilan(x, [x.e, kol]), bastaki, 'iptal edilen kolun ayrılanı açık üste döner');
    assert.deepEqual(await nedenler(x, kol), ['ayir Kola ayrıldı', 'kaldir Kol iptal']);
  });

  test('D2 Hatalı -1: hatalı kayıt geri alınınca kola geçen ayrılan üste döner; toplam aynı, kolda 0 (Risk D2 kod)', async () => {
    const x = await hazirla({ adim: 3, statulu: [10, 20] });
    const s10 = await statuOf(10);
    await baslat(x.e); await bitir(x.e, 10);
    await baslat(x.e);
    assert.equal((await terminal(x.e, { tur: 'saglam', adet: 5 })).durum, 200);
    const once = await ayrilan(x, [x.e]);
    const h = await hatali(x.e, 1);
    assert.equal(await toplamAyrilan(x, [h.kol], s10), 1, 'ön koşul: devir yapıldı');
    const i = await istek<Hata>('operator', 'POST', `/uretim-emirleri/${String(x.e)}/hatali-kayitlari/${String(h.kayit)}/iptal`);
    assert.equal(i.durum, 200, JSON.stringify(i.govde));
    assert.deepEqual(await ayrilan(x, [h.kol]), [], 'kolda ayrılan kalmaz');
    assert.deepEqual(await ayrilan(x, [x.e]), once, 'üstün ayrılanı hatalı kayıttan önceki gibi');
    assert.deepEqual(await nedenler(x, h.kol), ['ayir Kola ayrıldı', 'kaldir Kol iptal']);
  });

  test('D2 üst emir kapalıyken (iptal ya da bitti) kol iptal olursa ayrılan üste geçmez; kolun ayrılanı bugünkü gibi bırakılır (Risk D2 soru 1)', async () => {
    for (const kapat of ["durum = 'iptal', iptal = now()", "durum = 'bitti', baslama = now(), bitis = now(), saglam_adet = 7"]) {
      const x = await hazirla({ adim: 3, statulu: [10, 20] });
      const s10 = await statuOf(10);
      await baslat(x.e); await bitir(x.e, 10);
      const kol = await bol(x.e, 2, 3, 30);
      const ustOnce = await ayrilan(x, [x.e]);
      assert.equal(await toplamAyrilan(x, [kol], s10), 3);
      // Üstün kolu açıkken kapanması uygulamada yoktur; stok kuralı doğrudan sınanır.
      await o().sahip.sorgu(`UPDATE uretim_emri SET ${kapat} WHERE id = $1`, [x.e]);
      await o().vt.tx((db) => emirIptalYansit(db, { uretimEmriId: kol, kisiId: kisiler.get('yonetici')! }));
      assert.deepEqual(await ayrilan(x, [x.e]), ustOnce, `${kapat}: üstün ayrılanı artmaz`);
      assert.deepEqual(await ayrilan(x, [kol]), [], `${kapat}: kolun ayrılanı bırakılır`);
      assert.deepEqual(await nedenler(x, kol), ['ayir Kola ayrıldı', 'kaldir Emir iptal edildi'], `${kapat}: "Kol iptal" kaydı yok`);
    }
  });

  test('D2 eşzamanlı sayım ve bölme: ikisi de biter, OP10 parçasının ayrılanı korunur (Risk D2 koşul 2)', async () => {
    const x = await hazirla({ adim: 3, statulu: [10, 20] });
    const s10 = await statuOf(10);
    const s20 = await statuOf(20);
    await baslat(x.e); await bitir(x.e, 10);
    await baslat(x.e);
    const sonucu = await Promise.allSettled([
      terminal(x.e, { tur: 'saglam', adet: 2 }).then((c) => { if (c.durum !== 200) throw new Error(c.mesaj ?? String(c.durum)); }),
      bol(x.e, 2, 3, 30),
    ]);
    assert.ok(sonucu.every((r) => r.status === 'fulfilled'), JSON.stringify(sonucu.map((r) => (r.status === 'rejected' ? String(r.reason) : 'ok'))));
    const hepsi = (await o().vt.sorgu<{ id: number }>('SELECT id FROM uretim_emri WHERE id = $1 OR ust_emir_id = $1', [x.e])).map((r) => r.id);
    assert.equal(await toplamAyrilan(x, hepsi, s10) + await toplamAyrilan(x, hepsi, s20), 10, 'OP10 parçası ya statüsünde ya OP20\'ye çevrilmiş, toplam 10');
    assert.equal(await toplamAyrilan(x, hepsi.filter((e) => e !== x.e), s10), 3, 'kolun payı 3');
  });

  test('D3 kök yolunda statülü adımın bütünü hatalı: rework kararı geçer; kalite ve rework sağlamı stok yazmaz, tekrar adımı OP10 gibi çevirir; 10 HM, 10 mamul', async () => {
    for (const [adim, hataliOp] of [[2, 10], [3, 20]] as const) {
      const x = await hazirla({ adim, statulu: adim === 2 ? [10] : [10, 20] });
      for (let op = 10; op < hataliOp; op += 10) { await baslat(x.e); await bitir(x.e, 10); }
      await baslat(x.e);
      const h = await hatali(x.e, 10);
      assert.equal(h.kolAcildi, false);
      const once = await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi WHERE malzeme_id = $1', [x.hm]);
      await karar(h.kayit, 'rework');
      await bekleyenlereMakine(x.e, x.a.makine);
      await baslat(x.e);
      assert.equal((await terminal(x.e, { tur: 'saglam', adet: 10 }, false)).durum, 200);
      assert.deepEqual(await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi WHERE malzeme_id = $1', [x.hm]), once, 'kalite ve rework sağlamı hareket yazmaz');
      assert.equal((await terminal(x.e, { tur: 'saglam', adet: -10 }, false)).durum, 200);
      assert.deepEqual(await o().vt.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi WHERE malzeme_id = $1', [x.hm]), once, 'rework geri alması hareket yazmaz (Risk D3 koşul 2)');
      assert.equal((await terminal(x.e, { tur: 'saglam', adet: 10 }, false)).durum, 200);
      await bitir(x.e, 10);
      for (let op = hataliOp; op <= adim * 10; op += 10) { await baslat(x.e); await bitir(x.e, 10); }
      assert.deepEqual(await sonuc(x, [x.e]), { sarf: ['10.000'], istasyonda: [{ statu: null, m: '2.000' }], mamul: '10.000' }, `${String(adim)} adım, OP${String(hataliOp)}`);
    }
  });
});
