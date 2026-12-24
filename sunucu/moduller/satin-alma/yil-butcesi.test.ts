import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { islemKilidiAl, ortakIslemKilidiAl } from '#cekirdek/kilit.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { AcilisCevabi, Ayarlar, ButceKullanimiCevabi } from '#paylasilan/sozlesme/satin-alma.ts';
import type { IkDepartmanButceleriCevabi, IkVeriCevabi } from '#paylasilan/sozlesme/ik.ts';
import type { GecerliButce, YilButcesiCevabi } from '#paylasilan/sozlesme/yil-butcesi.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { butceKaydiAl } from './disari.ts';
import { kablola } from '../../kablolama.ts';

const PAROLA = 'dogru-parola-1';
type Cevap = Awaited<ReturnType<FastifyInstance['inject']>>;
// Sunucu saatinden bağımsız: bu yıldan sonraki her onaylı yıl eski tutarı kapatır.
const YIL = 2099;

// Kişiler, birimler ve tutarlar uydurmadır.
describe('4947 madde 22: onaylı yıl bütçesini Finans, Satın Alma ve İK aynı yerden okur (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici = 0;
  const cerez: Record<string, string> = {};
  const departman: Record<string, number> = {};
  const vt = () => ortam!.vt;
  const istek = (kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap> => app.inject({
    method: yontem, url: `/api${yol}`, headers: { cookie: cerez[kim]!, ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) }, ...(govde === undefined ? {} : { payload: govde as object }),
  });
  const tamam = <T>(r: Cevap): T => { assert.equal(r.statusCode, 200, r.body); return r.json() as T; };
  const giris = async (k: string) => { cerez[k] = String((await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: k, parola: PAROLA } })).headers['set-cookie']).split(';')[0]!; };
  async function kisi(ad: string, islemler: string[]): Promise<void> {
    const rol = (await vt().tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`gecici_${ad}`]))!.id;
    const yr = (await vt().tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'"))!.id;
    for (const i of islemler) await vt().sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol, i]);
    await vt().tx(async (db) => { const k = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA }); await rolAta(db, yonetici, k, rol); await rolAl(db, yonetici, k, yr); });
    await giris(ad);
  }
  const ayar = async (kim = 'yonetici') => tamam<AcilisCevabi>(await istek(kim, 'GET', '/satin-alma-acilis')).ayarlar;
  type Birim = { ad: string; yillikButce: string; departmanNo?: number | null };
  const ayarGovdesi = (a: Ayarlar, birimler: Birim[], ek: object = {}) => ({
    agirliklar: a.agirliklar, gecerlilikGun: a.gecerlilikGun, enAzTeklif: a.enAzTeklif, fiyatUyariYuzdesi: '10', kurlar: [{ paraBirimi: 'TRY' }], kategoriler: a.kategoriler, birimler,
    onayLimitleri: a.onayLimitleri.map((l) => ({ azamiTutar: l.azamiTutar, seviye: l.seviye })), surum: a.surum, ...ek,
  });
  const ayarYaz = async (birimler: Birim[], ek: object = {}, kim = 'yonetici') => istek(kim, 'POST', '/satin-alma-ayarlari/kaydet', ayarGovdesi(await ayar(kim), birimler, ek));
  const kullanim = async (yil: number) => tamam<ButceKullanimiCevabi>(await istek('yonetici', 'GET', `/satin-alma-butce-kullanimi?yil=${yil}`));
  const butceleri = async (yil: number) => (await kullanim(yil)).birimler.map((b) => [b.birim, b.butce]);
  const butce = async (yil = YIL) => tamam<YilButcesiCevabi>(await istek('onaylayan', 'GET', `/finans/yil-butcesi?yil=${yil}`)).butce!;
  const finans = async (yol: string, ek: object = {}, kim = 'giren', yil = YIL): Promise<Cevap> => { const b = await butce(yil); return istek(kim, 'POST', `/finans/yil-butcesi/${b.id}/${yol}`, { surum: b.surum, ...ek }); };
  const tutar = (birimNo: number | null, hucreler: [string, number, number][], yil = YIL) => finans('tutarlar', { birimNo, hucreler: hucreler.map(([kalem, ay, t]) => ({ kalem, ay, tutar: t })) }, 'giren', yil);
  const ikDepartman = async (kimlik: string) => tamam<IkVeriCevabi>(await istek('yonetici', 'GET', '/ik/veri')).kayitlar.find((k) => k.kimlik === kimlik)!;
  const ikYaz = async (kimlik: string, degisen: object) => { const k = await ikDepartman(kimlik); return istek('yonetici', 'POST', `/ik/departmanlar/${kimlik}/kaydet`, { govde: { ...k.govde, ...degisen }, surum: k.surum }); };
  const ikButceleri = async () => tamam<IkDepartmanButceleriCevabi>(await istek('yonetici', 'GET', '/ik/departman-butceleri'));
  const onayla = () => finans('onayla', { not: null }, 'onaylayan');
  const geriAl = () => finans('onay-geri-al', { neden: 'Deneme neden' }, 'onaylayan');
  const ESKI: Birim[] = [{ ad: 'Deneme Bakım', yillikButce: '5000' }, { ad: 'Deneme Ofis', yillikButce: '700' }, { ad: 'Deneme Tek', yillikButce: '0' }];

  before(async () => {
    kablola();
    ortam = await testVeritabaniKur('satin_alma_yil_butcesi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yonetici = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    await giris('yonetici');
    await kisi('giren', ['sayfa.finans', 'finans.butce-yaz']);
    await kisi('onaylayan', ['sayfa.finans', 'finans.butce-onayla']);
    for (const [kimlik, ad] of [['dept_a', 'Deneme BAKIM'], ['dept_b', 'Deneme İdare'], ['dept_c', 'Deneme Boş']] as const) {
      tamam(await istek('yonetici', 'POST', `/ik/departmanlar/${kimlik}/kaydet`, { govde: { id: kimlik, kind: 'dept', ad, butce: 100 }, surum: null }));
      departman[kimlik] = (await vt().tek<{ no: number }>('SELECT no FROM ik_departman WHERE kimlik = $1', [kimlik]))!.no;
    }
    tamam(await ayarYaz(ESKI));
    tamam(await istek('giren', 'POST', '/finans/yil-butcesi/ac', { yil: YIL }));
    tamam(await tutar(departman.dept_a!, [['bakim_kalibrasyon', 1, 100.1], ['yatirim', 12, 50], ['personel', 1, 9000], ['gelir', 1, 77]]));
    tamam(await tutar(departman.dept_b!, [['egitim', 3, 0], ['personel', 2, 40]]));
    tamam(await tutar(departman.dept_c!, [['egitim', 5, 333.33], ['personel', 5, 8]]));
    tamam(await tutar(null, [['genel_yonetim', 6, 12.5], ['personel', 6, 1]]));
  });
  after(async () => { await ortam?.kaldir(); });

  test('onaysız yılda bugünkü tutar okunur; aynı adlı departman kendiliğinden eşlenir, aynı departman iki birime yazılmaz', async () => {
    assert.deepEqual((await kullanim(YIL)).kaynak, { tur: 'eski', onay: null });
    assert.deepEqual(await butceleri(YIL), [['Deneme Bakım', '5000.00'], ['Deneme Ofis', '700.00'], ['Deneme Tek', '0.00']]);
    const a = await ayar();
    assert.deepEqual(a.birimler.map((b) => [b.ad, b.departmanNo, b.gecerliButce]), [['Deneme Bakım', departman.dept_a, '5000.00'], ['Deneme Ofis', null, '700.00'], ['Deneme Tek', null, '0.00']]);
    assert.deepEqual([a.butceDurumu?.kaynak.tur, a.butceDurumu?.kapaliYil, a.butceDurumu?.sirketGeneli], ['eski', null, null]);
    const [bakim, ofis, tek] = ESKI as [Birim, Birim, Birim];
    assert.equal((await ayarYaz([bakim, { ...ofis, departmanNo: departman.dept_b! }, { ...tek, departmanNo: departman.dept_b! }])).statusCode, 400);
    assert.equal((await ayarYaz([bakim, { ...ofis, departmanNo: 999_999 }, tek])).statusCode, 400);
    tamam(await ayarYaz([{ ...bakim, departmanNo: departman.dept_a! }, { ...ofis, departmanNo: departman.dept_b! }, tek]));
    // İki birimin departmanı tek kayıtta yer değiştirir; departmanı göndermeyen kayıt eşlemeyi korur.
    tamam(await ayarYaz([{ ...bakim, departmanNo: departman.dept_b! }, { ...ofis, departmanNo: departman.dept_a! }, tek]));
    tamam(await ayarYaz([{ ...bakim, departmanNo: departman.dept_a! }, { ...ofis, departmanNo: departman.dept_b! }, tek]));
    tamam(await ayarYaz(ESKI));
    assert.deepEqual((await ayar()).birimler.map((b) => b.departmanNo), [departman.dept_a, departman.dept_b, null]);
  });

  test('onay: giren onaylayamaz, onaylayan nota yazarak onaylar; üç ekran aynı bütçeyi okur, personel ve gelir satın almaya girmez', async () => {
    assert.equal((await onayla()).statusCode, 422, 'gönderilmemiş bütçe');
    tamam(await finans('gonder'));
    assert.equal((await finans('onayla', { not: null }, 'giren')).statusCode, 403);
    assert.equal((await finans('onayla', { not: 'x' }, 'onaylayan')).statusCode, 400);
    const eskiSurum = await butce();
    assert.equal((await istek('onaylayan', 'POST', `/finans/yil-butcesi/${eskiSurum.id}/onayla`, { surum: eskiSurum.surum - 1, not: null })).statusCode, 409);
    tamam(await finans('onayla', { not: 'Deneme not' }, 'onaylayan'));
    const b = await butce();
    assert.deepEqual([b.durum, b.olaylar[0]?.islem, b.olaylar[0]?.neden, b.olaylar[0]?.kisi.ad], ['onayli', 'onayla', 'Deneme not', 'Deneme onaylayan']);

    const sa = await kullanim(YIL);
    assert.deepEqual(sa.birimler.map((x) => [x.birim, x.butce]), [['Deneme Bakım', '150.10'], ['Deneme Ofis', '0.00'], ['Deneme Tek', null]], 'sıfır girilmiş, eşlenmemiş boş');
    const gecerli = tamam<GecerliButce>(await istek('yonetici', 'GET', '/finans/gecerli-butce')).yillar.find((y) => y.yil === YIL)!;
    assert.deepEqual(sa.kaynak, { tur: 'yil', onay: gecerli.onay });
    assert.deepEqual([sa.sirketGeneli, sa.birimsizDepartman], ['12.50', '333.33'], 'personelin tutarı girmez; birimi olmayan departman ayrı yazar');
    assert.equal((await kullanim(YIL - 1)).birimsizDepartman, null);
    const alim = gecerli.satirlar.filter((s) => s.kalem !== 'gelir' && s.kalem !== 'personel').reduce((t, s) => t + Number(s.tutar), 0);
    assert.equal(alim, 150.1 + 0 + 12.5 + 333.33, 'finansın gösterdiği = birimler + şirket geneli + birimsiz departmanlar');
  });

  test('onaylı yılda eski tutar değişmez, tutarı değişmeyen kayıt geçer; önceki yıl kendi kaydını gösterir', async () => {
    const [bakim, ofis, tek] = ESKI as [Birim, Birim, Birim];
    const red = await ayarYaz([{ ...bakim, yillikButce: '5001' }, ofis, tek]);
    assert.deepEqual([red.statusCode, red.body.includes(`${YIL} bütçesi onaylandı`)], [409, true]);
    assert.equal((await ayarYaz([bakim, ofis, tek, { ad: 'Deneme Yeni', yillikButce: '1' }])).statusCode, 409, 'yeni birim tutarla eklenmez');
    tamam(await ayarYaz([bakim, ofis, tek, { ad: 'Deneme Yeni', yillikButce: '0' }], { kategoriler: ['Deneme kategori'] }));
    assert.equal((await ayar()).butceDurumu?.kapaliYil, YIL);
    assert.deepEqual(await butceleri(YIL - 1), [['Deneme Bakım', '5000.00'], ['Deneme Ofis', '700.00'], ['Deneme Tek', '0.00']]);
    assert.equal((await kullanim(YIL - 1)).kaynak.tur, 'kayit');
    const aylik = (baslangicAyi: string) => istek('yonetici', 'POST', '/finans/butce/belirle', { kategori: 'kira', baslangicAyi, aylikTutar: 5 });
    assert.deepEqual([(await aylik(`${YIL}-03-01`)).statusCode, (await aylik(`${YIL - 1}-12-01`)).statusCode], [409, 200], 'aylık eski tutar yalnız onaylı yılda kapalıdır');
  });

  test('İK: departmanın eski bütçesi onaylı yılda değişmez, öteki alanları değişir', async () => {
    assert.equal((await ikYaz('dept_a', { butce: 200 })).statusCode, 409);
    tamam(await ikYaz('dept_a', { aciklama: 'Deneme açıklama' }));
    assert.equal((await ikDepartman('dept_a')).govde['butce'], 100);
    assert.equal((await istek('yonetici', 'POST', '/ik/departmanlar/dept_d/kaydet', { govde: { id: 'dept_d', kind: 'dept', ad: 'Deneme Yeni', butce: 5 }, surum: null })).statusCode, 409);
    tamam(await istek('yonetici', 'POST', '/ik/departmanlar/dept_d/kaydet', { govde: { id: 'dept_d', kind: 'dept', ad: 'Deneme Yeni' }, surum: null }));
    assert.equal((await ikButceleri()).kapaliYil, YIL);
    assert.equal((await istek('giren', 'GET', '/ik/departman-butceleri')).statusCode, 403);
  });

  test('onay geri alınınca iki modül eski tutara döner, tutarlar yeniden yazılır ve bitmemiş önceki yıl da yazılanı okur; yeni sürüm tutarlarla açılır', async () => {
    assert.equal((await finans('onay-geri-al', { neden: 'Deneme neden' })).statusCode, 403);
    assert.equal((await finans('onay-geri-al', { neden: ' x ' }, 'onaylayan')).statusCode, 400);
    tamam(await geriAl());
    assert.equal((await butce()).durum, 'geri_alindi');
    assert.equal((await kullanim(YIL)).kaynak.tur, 'eski');
    tamam(await ayarYaz([{ ad: 'Deneme Bakım', yillikButce: '6000' }, ...ESKI.slice(1)]));
    tamam(await ikYaz('dept_a', { butce: 300 }));
    assert.deepEqual((await butceleri(YIL))[0], ['Deneme Bakım', '6000.00']);
    assert.deepEqual([(await kullanim(YIL - 1)).kaynak.tur, (await butceleri(YIL - 1))[0]], ['eski', ['Deneme Bakım', '6000.00']], 'giriş açıkken yazılan tutar geçerlidir');
    assert.deepEqual((await ayar()).birimler.find((b) => b.ad === 'Deneme Bakım')?.gecerliButce, '6000.00', 'alım onayı da aynı tutarı okur');
    assert.deepEqual(await kayitlar(), [5000, 6000], 'yeniden onaylanmadan yıl biterse kayıt son yazılandır');

    const ilk = await butce();
    tamam(await istek('giren', 'POST', '/finans/yil-butcesi/ac', { yil: YIL }));
    const yeni = await butce();
    assert.deepEqual([yeni.surumNo, yeni.durum, yeni.hucreler], [2, 'taslak', ilk.hucreler]);
    assert.equal((await istek('giren', 'POST', '/finans/yil-butcesi/ac', { yil: YIL })).statusCode, 409, 'taslak varken yenisi açılmaz');
    tamam(await finans('gonder'));
    tamam(await onayla());
    assert.deepEqual([(await butceleri(YIL))[0], (await butceleri(YIL - 1))[0]], [['Deneme Bakım', '150.10'], ['Deneme Bakım', '6000.00']]);
    assert.equal((await kullanim(YIL - 1)).kaynak.tur, 'kayit');
    assert.equal((await ayarYaz([{ ad: 'Deneme Bakım', yillikButce: '6001' }, ...ESKI.slice(1)])).statusCode, 409);
    // Önceki yıl bittikten sonraki onay onun kaydını değiştirmez; bitmeden gelen yenisini ekler.
    const al = async (bugun: string) => { await vt().tx((db) => butceKaydiAl(db, YIL, bugun)); return (await kayitlar()).length; };
    const n = (await kayitlar()).length;
    assert.deepEqual([await al(`${YIL}-01-02`), await al(`${YIL - 1}-12-31`)], [n, n + 1]);
  });

  const kayitlar = async () => (await vt().sorgu<{ t: number }>("SELECT yillik_butce::float8 AS t FROM satin_alma_birim_butce_kaydi WHERE yil = $1 AND birim = 'Deneme Bakım' ORDER BY kayit_no", [YIL - 1])).map((x) => x.t);

  test('tutarı giren kişi, bütçeyi başkası yeniden açıp gönderse de onaylayamaz', async () => {
    const yil = YIL - 3;
    await kisi('ikisi', ['sayfa.finans', 'finans.butce-yaz', 'finans.butce-onayla']);
    tamam(await istek('giren', 'POST', '/finans/yil-butcesi/ac', { yil }));
    const b = await butce(yil);
    tamam(await istek('ikisi', 'POST', `/finans/yil-butcesi/${b.id}/tutarlar`, { surum: b.surum, birimNo: null, hucreler: [{ kalem: 'egitim', ay: 1, tutar: 5 }] }));
    tamam(await finans('gonder', {}, 'giren', yil));
    const kendi = await finans('onayla', { not: null }, 'ikisi', yil);
    assert.deepEqual([kendi.statusCode >= 400, kendi.body.includes('onaylayamaz')], [true, true]);
    tamam(await finans('onayla', { not: null }, 'onaylayan', yil));
    tamam(await finans('onay-geri-al', { neden: 'Deneme neden' }, 'onaylayan', yil));
    tamam(await istek('giren', 'POST', '/finans/yil-butcesi/ac', { yil }));
    tamam(await finans('gonder', {}, 'giren', yil));
    assert.equal((await finans('onayla', { not: null }, 'ikisi', yil)).body.includes('onaylayamaz'), true, 'kopyalanan tutarın sahibi değişmez');
  });

  // Kilidi elinde tutan işlem: `is` bittikten sonra bırakılana dek açık kalır.
  async function tutanIslem(is: (db: Db) => Promise<unknown>): Promise<() => Promise<void>> {
    let birak = (): void => undefined, basladi = (): void => undefined;
    const bitir = new Promise<void>((r) => { birak = r; }), hazir = new Promise<void>((r) => { basladi = r; });
    const islem = vt().tx(async (db) => { await is(db); basladi(); await bitir; });
    await Promise.race([hazir, islem]);
    return () => { birak(); return islem; };
  }
  // Kilit hiç istenmezse sonsuza dek beklemez, düşer.
  const bekleyenKilit = async (n: number) => {
    for (let deneme = 0; deneme < 200; deneme += 1) {
      if ((await ortam!.sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM pg_locks WHERE locktype = 'advisory' AND NOT granted AND database = (SELECT oid FROM pg_database WHERE datname = current_database())"))!.n >= n) return;
      await new Promise((r) => { setTimeout(r, 25); });
    }
    assert.fail(`${String(n)} yazım kilidi beklemedi`);
  };

  test('onay sürerken gelen eski tutar yazımı bekler ve reddedilir; yazım sürerken gelen onay bekler', async () => {
    tamam(await geriAl());
    tamam(await istek('giren', 'POST', '/finans/yil-butcesi/ac', { yil: YIL }));
    tamam(await finans('gonder'));
    const onaylayan = (await vt().tek<{ id: number }>("SELECT id FROM kisi WHERE kullanici_adi = 'onaylayan'"))!.id;
    const b = await butce();
    const bitir = await tutanIslem(async (db) => {
      await islemKilidiAl(db, 'finans-yil-butcesi-onayi');
      await db.sorgu("INSERT INTO finans_yil_butcesi_olayi (butce_id, islem, kisi_id) VALUES ($1, 'onayla', $2)", [b.id, onaylayan]);
    });
    const yazimlar = Promise.all([
      ayarYaz([{ ad: 'Deneme Bakım', yillikButce: '6500' }, ...ESKI.slice(1)]), ikYaz('dept_a', { butce: 400 }), istek('yonetici', 'POST', '/finans/butce/belirle', { kategori: 'kira', baslangicAyi: `${YIL}-01-01`, aylikTutar: 6 }),
    ]);
    try { await bekleyenKilit(3); } finally { await bitir(); }
    assert.deepEqual((await yazimlar).map((r) => r.statusCode), [409, 409, 409]);

    // Geri alma sürerken gelen yazım bekler, sonra geçer ve okunur.
    const geriAlan = await tutanIslem(async (db) => {
      await islemKilidiAl(db, 'finans-yil-butcesi-onayi');
      await db.sorgu("INSERT INTO finans_yil_butcesi_olayi (butce_id, islem, kisi_id, neden) VALUES ($1, 'onay_geri_al', $2, 'Deneme neden')", [b.id, onaylayan]);
    });
    const yazim = ayarYaz([{ ad: 'Deneme Bakım', yillikButce: '6500' }, ...ESKI.slice(1)]);
    try { await bekleyenKilit(1); } finally { await geriAlan(); }
    tamam(await yazim);
    assert.deepEqual((await butceleri(YIL - 1))[0], ['Deneme Bakım', '6500.00']);
    tamam(await istek('giren', 'POST', '/finans/yil-butcesi/ac', { yil: YIL }));
    tamam(await finans('gonder'));
    for (const komut of [onayla, geriAl]) {
      const birak = await tutanIslem((db) => ortakIslemKilidiAl(db, 'finans-yil-butcesi-onayi'));
      let bitti = false;
      const sonuc = komut().then((r) => { bitti = true; return r; });
      try {
        await bekleyenKilit(1);
        assert.equal(bitti, false);
      } finally { await birak(); }
      tamam(await sonuc);
    }
  });

  test('fiyat görmeyen ayar sahibinin kaydı birimin departmanını korur', async () => {
    await kisi('ayarci', ['sayfa.satin-alma', 'satin-alma.oku', 'satin-alma.ayar']);
    const onceki = (await ayar()).birimler;
    tamam(await ayarYaz(onceki.map((b) => ({ ad: b.ad, yillikButce: '0' })), {}, 'ayarci'));
    const sonra = (await ayar()).birimler;
    assert.deepEqual(sonra, onceki);
    assert.ok(sonra.some((b) => b.departmanNo !== null));
  });

  test('K12: gelecek yılın onayı geri alınınca bu yılın tutarı yazılır ve okunur; yeniden onay son tutarı saklar', async () => {
    const bu = Number((await ortam!.sahip.tek<{ yil: string }>("SELECT to_char(now() AT TIME ZONE 'Europe/Istanbul', 'YYYY') AS yil"))!.yil), gelecek = bu + 1;
    const yazVeOku = async (t: string) => {
      tamam(await ayarYaz([{ ad: 'Deneme Bakım', yillikButce: t }, ...ESKI.slice(1)]));
      return [(await butceleri(bu))[0]![1], (await ayar()).birimler[0]!.gecerliButce];
    };
    const gonderOnayla = async () => {
      tamam(await istek('giren', 'POST', '/finans/yil-butcesi/ac', { yil: gelecek }));
      if ((await butce(gelecek)).hucreler.length === 0) tamam(await tutar(departman.dept_a!, [['egitim', 1, 333]], gelecek));
      tamam(await finans('gonder', {}, 'giren', gelecek));
      tamam(await finans('onayla', { not: null }, 'onaylayan', gelecek));
    };
    for (const y of [YIL, YIL - 3]) if ((await butce(y)).durum === 'onayli') tamam(await finans('onay-geri-al', { neden: 'Deneme neden' }, 'onaylayan', y));
    assert.deepEqual(await yazVeOku('1000'), ['1000.00', '1000.00']);
    await gonderOnayla();
    tamam(await finans('onay-geri-al', { neden: 'Deneme neden' }, 'onaylayan', gelecek));
    assert.deepEqual(await yazVeOku('2000'), ['2000.00', '2000.00'], 'yazılan tutar okunur');
    await gonderOnayla();
    assert.equal((await butceleri(bu))[0]![1], '2000.00', 'yeniden onayda bu yılın son tutarı kalır');
  });
});
