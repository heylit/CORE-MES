import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { LogoGelenCevabi } from '#paylasilan/sozlesme/malzemeler.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { logoEslemeYaziciCozucusu, logoKartAynasiCozucusu, logoKodCozucusu, logoTmiKodCozucusu, malzemeAra, malzemeNoKoddan } from './disari.ts';
import type { LogoAynaKarti } from './disari.ts';
import { logoGelenDurumu, logoKartFarklari, logoKodBicimi, logoKoduTureUyar } from './kurallar.ts';
import { tamGovde } from './test-kart.ts';

const PAROLA = 'dogru-parola-1';

describe('Logo\'dan gelen kart kuralları (2116-2 a, 2116-3 c)', () => {
  test('LMA-1 kod biçimi: standart ve firma önekli kod sırasıyla okunur; baştaki sıfırı farklı, boşluklu ya da uzun kod uymaz', () => {
    assert.deepEqual(logoKodBicimi('HM-PAS-00012', null), { onek: 'HM-PAS-', sira: 12 });
    assert.deepEqual(logoKodBicimi('HM-PAS-123456', null), { onek: 'HM-PAS-', sira: 123456 });
    assert.deepEqual(logoKodBicimi('ABC-MM-00003', 'ABC'), { onek: 'ABC-MM-', sira: 3 });
    for (const kod of ['ABC-MM-00003', 'HM-PAS-0012', 'HM-PAS-00000', ' HM-PAS-00012', 'hm-pas-00012', '1500.01', 'HM-PASTA-00001', 'HM-PAS-00000000000000000001']) {
      assert.equal(logoKodBicimi(kod, null), null, kod);
    }
    assert.equal(logoKoduTureUyar({ onek: 'HM-PAS-' }, 'hammadde', null), true);
    assert.equal(logoKoduTureUyar({ onek: 'HM-PAS-' }, 'sarf', null), false);
    assert.equal(logoKoduTureUyar({ onek: 'ABC-MM-' }, 'mamul', 'ABC-MM-'), true);
    assert.equal(logoKoduTureUyar({ onek: 'MM-PAS-' }, 'mamul', 'ABC-MM-'), false, 'firma kodlu türde yalnız ayarın öneki');
  });

  test('LMA-2 durum: kayıt no, sonra eşleme, sonra aynı kod; fark yalnız dolu değerler arasında, Açıklama 1 boşsa TMI adı', () => {
    type K = { kimlik: string; stokKodu: string; logoKayitNo: string | null };
    const a: K = { kimlik: 'a', stokKodu: 'HM-AAA-00001', logoKayitNo: '7' };
    const b: K = { kimlik: 'b', stokKodu: 'HM-BBB-00001', logoKayitNo: null };
    const refle = new Map<string, K>([['7', a]]);
    const kodla = new Map<string, K>([[a.stokKodu, a], [b.stokKodu, b]]);
    assert.deepEqual(logoGelenDurumu({ logoKayitNo: 7, kod: 'X' }, refle, kodla, new Map()), { durum: 'bagli', tmi: a });
    assert.deepEqual(logoGelenDurumu({ logoKayitNo: 8, kod: 'LG.1' }, refle, kodla, new Map([['LG.1', 'HM-BBB-00001']])), { durum: 'bagli', tmi: b });
    assert.deepEqual(logoGelenDurumu({ logoKayitNo: 9, kod: 'HM-BBB-00001' }, refle, kodla, new Map()), { durum: 'bagsiz', tmi: b });
    assert.deepEqual(logoGelenDurumu({ logoKayitNo: 9, kod: 'YOK' }, refle, kodla, new Map()), { durum: 'yeni', tmi: null });
    // 3629: aynı kodlu kart başka bir Logo kaydına (7) bağlıysa bu Logo kaydının (9) karşılığı değildir.
    assert.deepEqual(logoGelenDurumu({ logoKayitNo: 9, kod: 'HM-AAA-00001' }, refle, kodla, new Map()), { durum: 'kod-cakismasi', tmi: a });
    assert.deepEqual(logoGelenDurumu({ logoKayitNo: 7, kod: 'HM-AAA-00001' }, refle, kodla, new Map()), { durum: 'bagli', tmi: a }, 'kendi kaydıysa bağlı');
    assert.deepEqual(
      logoKartFarklari({ ad: ' Mil ', aciklama2: null, aciklama3: 'Uc' }, { ad: 'Mil', aciklama1: null, aciklama2: ' ', aciklama3: 'Baska' }),
      [{ alan: 'aciklama_3', logo: 'Uc', tmi: 'Baska' }],
    );
    assert.deepEqual(logoKartFarklari({ ad: 'Logo adi', aciklama2: null, aciklama3: null }, { ad: 'TMI', aciklama1: 'Aciklama', aciklama2: 'Iki', aciklama3: null }), [
      { alan: 'aciklama_1', logo: 'Logo adi', tmi: 'Aciklama' }, { alan: 'aciklama_2', logo: null, tmi: 'Iki' },
    ]);
  });
});

describe('Logo\'dan gelen kartlar: liste, alma, bağlama, Logo\'dakini alma (2116; gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let cerez = '';
  let okuyucuCerezi = '';
  const ayna: LogoAynaKarti[] = [];
  const eslemeler = new Map<string, string>();
  const yazilanEslemeler: { stokKodu: string; logoKodu: string; logoKayitNo: number }[] = [];

  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  const istek = (yontem: 'GET' | 'POST', yol: string, govde?: unknown, c = cerez) =>
    app.inject({ method: yontem, url: `/api${yol}`, headers: { cookie: c, 'istek-kimligi': randomUUID() }, ...(govde === undefined ? {} : { payload: govde as object }) });
  const liste = async (sorgu = ''): Promise<LogoGelenCevabi> => {
    const c = await istek('GET', `/malzeme-logo-kartlari${sorgu}`);
    assert.equal(c.statusCode, 200, c.body);
    return c.json() as LogoGelenCevabi;
  };
  const kart = (ref: number, kod: string, ek: Partial<LogoAynaKarti> = {}): LogoAynaKarti => ({
    logoKayitNo: ref, kod, ad: `Logo ${kod}`, aciklama2: null, aciklama3: null, kartTuru: 10, birimSeti: '06', aktif: true, sonOkuma: '2026-11-05T08:00:00.000Z', ...ek,
  });
  const kartSatiri = (kimlik: string) => vt().tek<{ kod: string; durum: string; logo: string | null; gonderim: string | null; tur: string | null; set: string | null; a1: string | null; a2: string | null; guncelleme: string | null; surum: number }>(
    `SELECT stok_kodu AS kod, onay_durumu AS durum, logo_kayit_no AS logo, logo_gonderim_durumu AS gonderim, logo_kart_turu AS tur, logo_birim_seti AS set,
            aciklama_1 AS a1, aciklama_2 AS a2, logo_guncelleme_durumu AS guncelleme, surum FROM malzeme_katalog_karti WHERE kimlik = $1`, [kimlik]);
  let sayac = 0;
  async function taslakAc(kod: string): Promise<{ kimlik: string; kod: string; surum: number }> {
    const kimlik = `lma${++sayac}`;
    const url = `/malzeme-katalogu-kartlari/${kimlik}/kaydet`;
    const govde = {
      kayit: { id: kimlik, tur: 'hammadde', fam: 'metal', com: { kod, ad: `TMI ${kimlik}`, birim: 'kg' }, onay: { durum: 'taslak' } },
      ozet: { benzersiz_anahtar: `hammadde|metal|${kimlik}`, mukerrer_gerekcesi: null }, surum: null,
    };
    const c = await istek('POST', url, tamGovde(url, govde));
    assert.equal(c.statusCode, 200, c.body);
    const r = c.json() as { stok_kodu: string; surum: number };
    return { kimlik, kod: r.stok_kodu, surum: r.surum };
  }

  before(async () => {
    ortam = await testVeritabaniKur('malzemelogoalma');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz });
    await vt().tx((db) => yoneticiOlustur(db, { ad: 'Deneme Alma', kullaniciAdi: 'lma-yonetici', parola: PAROLA }));
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'lma-yonetici', parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    cerez = String(c.headers['set-cookie']).split(';')[0] ?? '';
    const opId = await vt().tx((db) => yoneticiOlustur(db, { ad: 'Deneme Okuyucu', kullaniciAdi: 'lma-okuyucu', parola: PAROLA }));
    await vt().sorgu("INSERT INTO rol (kod, ad) VALUES ('lmaokuyucu', 'Okuyucu')");
    await vt().sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'sayfa.malzemeler' FROM rol WHERE kod = 'lmaokuyucu'");
    await vt().sorgu("UPDATE kisi_rolu SET rol_id = (SELECT id FROM rol WHERE kod = 'lmaokuyucu') WHERE kisi_id = $1", [opId]);
    const o = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'lma-okuyucu', parola: PAROLA } });
    assert.equal(o.statusCode, 200, o.body);
    okuyucuCerezi = String(o.headers['set-cookie']).split(';')[0] ?? '';
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  // LMA-3 kablolamanın bağladığı gerçek logo aynasıyla (boş) önce koşar; sonra sahte ayna bağlanır.
  const baglaCozuculeri = (): void => {
    logoKartAynasiCozucusu(async (_db, o) => ayna
      .filter((k) => k.logoKayitNo > o.sonra && (o.kodlar === undefined || o.kodlar.includes(k.kod))
        && (o.ara === undefined || [k.kod, k.ad, k.aciklama2, k.aciklama3].some((v) => v?.toLowerCase().includes(o.ara!.toLowerCase()))))
      .sort((a, b) => a.logoKayitNo - b.logoKayitNo).slice(0, o.sinir));
    logoEslemeYaziciCozucusu(async (_db, e) => { yazilanEslemeler.push(e); eslemeler.set(e.logoKodu, e.stokKodu); });
    logoTmiKodCozucusu(async (_db, kodlar) => new Map([...eslemeler].filter(([l]) => kodlar.includes(l))));
  };

  test('LMA-3 logo aynası boşken liste boş; alma 404 alır, kart açılmaz', async () => {
    assert.deepEqual(await liste(), { baglanti: true, kartlar: [], sonraki: null });
    const c = await istek('POST', '/malzeme-logo-kartlari/1/al', { tur: 'hammadde', birim: 'kg', onek: null });
    assert.equal(c.statusCode, 404, c.body);
    assert.equal(await vt().tek("SELECT 1 FROM malzeme_katalog_karti WHERE kimlik LIKE 'logo-%'"), null);
  });

  test('LMA-4 (3316 a) uyan kod: kart aynı önekten CORE\'un kendi koduyla, Logo kartının sırasından sonra açılır (Risk K1), Logo kodu eşlemede kalır; Logo\'da gönderilmiş sayılır, aktif olunca kuyruğa girmez', async () => {
    baglaCozuculeri();
    ayna.push(kart(101, 'HM-LGA-00007', { ad: 'Logo mil', aciklama2: 'Iki', aciklama3: 'Uc' }));
    const l = await liste();
    assert.equal(l.baglanti, true);
    assert.deepEqual(l.kartlar.map((k) => [k.kod, k.durum, k.koduUyar, k.kartTuru]), [['HM-LGA-00007', 'yeni', true, '10']]);
    const c = await istek('POST', '/malzeme-logo-kartlari/101/al', { tur: 'hammadde', birim: 'kg', onek: null });
    assert.equal(c.statusCode, 200, c.body);
    assert.deepEqual(c.json(), { id: 'logo-101', stok_kodu: 'HM-LGA-00008', eslendi: true });
    const s = await kartSatiri('logo-101');
    assert.deepEqual({ ...s, surum: undefined }, {
      kod: 'HM-LGA-00008', durum: 'taslak', logo: '101', gonderim: 'gonderildi', tur: '10', set: '06', a1: 'Logo mil', a2: 'Iki', guncelleme: null, surum: undefined,
    });
    assert.deepEqual(yazilanEslemeler, [{ stokKodu: 'HM-LGA-00008', logoKodu: 'HM-LGA-00007', logoKayitNo: 101 }]);
    assert.equal((await taslakAc('HM-LGA-00008')).kod, 'HM-LGA-00009', 'sayaç Logo kartının sırasını geçti, kendi kodundan ilerler');
    // Döngü önlemi: kart aktif olunca gönderim durumu "gonderildi" kalır (tetikleyici "bekliyor" yapmaz).
    await vt().sorgu("UPDATE malzeme_katalog_karti SET onay_durumu = 'aktif' WHERE kimlik = 'logo-101'");
    assert.equal((await kartSatiri('logo-101'))?.gonderim, 'gonderildi');
    assert.equal((await liste()).kartlar[0]?.durum, 'bagli');
    const ikinci = await istek('POST', '/malzeme-logo-kartlari/101/al', { tur: 'hammadde', birim: 'kg', onek: null });
    assert.equal(ikinci.statusCode, 409, 'aynı Logo kartı iki kez alınmaz');
  });

  test('LMA-5 uymayan kod: önek isteğe bağlı; önekle yeni TMI kodu ve eşleme yazılır; türe uymayan önek ve listede olmayan birim reddedilir', async () => {
    ayna.push(kart(102, '150.01.0003', { ad: null }));
    assert.equal((await liste('?ara=150.01.0003')).kartlar[0]?.koduUyar, false);
    assert.equal((await istek('POST', '/malzeme-logo-kartlari/102/al', { tur: 'sarf', birim: 'kg', onek: 'HM-GEN-' })).statusCode, 400, 'türe uymayan önek');
    assert.equal((await istek('POST', '/malzeme-logo-kartlari/102/al', { tur: 'sarf', birim: 'yok-birim', onek: 'SF-GEN-' })).statusCode, 400, 'birim listede yok');
    const c = await istek('POST', '/malzeme-logo-kartlari/102/al', { tur: 'sarf', birim: 'kg', onek: 'SF-GEN-' });
    assert.equal(c.statusCode, 200, c.body);
    assert.deepEqual(c.json(), { id: 'logo-102', stok_kodu: 'SF-GEN-00001', eslendi: true });
    assert.deepEqual(yazilanEslemeler.at(-1), { stokKodu: 'SF-GEN-00001', logoKodu: '150.01.0003', logoKayitNo: 102 });
    // 3631: önek verilmezse türün genel grubu kullanılır; ekran taslakta önek sormaz.
    ayna.push(kart(112, '150.01.0004', { ad: null }));
    const varsayilan = await istek('POST', '/malzeme-logo-kartlari/112/al', { tur: 'sarf', birim: 'kg', onek: null });
    assert.equal(varsayilan.statusCode, 200, varsayilan.body);
    assert.equal((varsayilan.json() as { stok_kodu: string }).stok_kodu, 'SF-GEN-00002');
    // 3631 (Test B1): boş metin önek de varsayılan gruba düşer.
    ayna.push(kart(113, '150.01.0005', { ad: null }));
    const bos = await istek('POST', '/malzeme-logo-kartlari/113/al', { tur: 'sarf', birim: 'kg', onek: '' });
    assert.equal(bos.statusCode, 200, bos.body);
    assert.equal((bos.json() as { stok_kodu: string }).stok_kodu, 'SF-GEN-00003');
    // 3631 (Risk S1): Logo'dan alınan taslak Katalog'da başka önek ya da türle kaydedilince kod değişmez (eşleme eski kodda kalmasın).
    const kaydet = async (kayit: Record<string, unknown>) => {
      const url = '/malzeme-katalogu-kartlari/logo-112/kaydet';
      const sv = (await kartSatiri('logo-112'))!.surum;
      return istek('POST', url, tamGovde(url, { kayit: { id: 'logo-112', com: { kod: 'SF-KAY-00001', ad: 'x', birim: 'kg' }, onay: { durum: 'taslak' }, ...kayit }, ozet: { benzersiz_anahtar: null, mukerrer_gerekcesi: null }, surum: sv }));
    };
    const onekDeg = await kaydet({ tur: 'sarf' });
    assert.equal(onekDeg.statusCode, 200, onekDeg.body);
    assert.equal((onekDeg.json() as { stok_kodu: string }).stok_kodu, 'SF-GEN-00002', 'önek değişse de kod kalır');
    const turDeg = await kaydet({ tur: 'hammadde', fam: 'metal', com: { kod: 'HM-YAP-00001', ad: 'x', birim: 'kg' } });
    assert.equal(turDeg.statusCode, 422, 'Logo kartının türü değişmez');
    // 3631 (Test B3): 422 başka bir doğrulamadan da gelebilir; iletiyi denetle.
    assert.match(String((turDeg.json() as { ileti?: string; mesaj?: string }).ileti ?? (turDeg.json() as { mesaj?: string }).mesaj ?? turDeg.body), /Logo'dan alınan kartın türü değişmez/);
    assert.equal((await kartSatiri('logo-112'))?.kod, 'SF-GEN-00002');
    // Adı olmayan Logo kartı koduyla adlanır; liste eşleme üzerinden bağlı gösterir.
    assert.equal((await vt().tek<{ ad: string }>("SELECT kayit -> 'com' ->> 'ad' AS ad FROM malzeme_katalog_karti WHERE kimlik = 'logo-102'"))?.ad, '150.01.0003');
    assert.equal((await liste('?ara=150.01.0003')).kartlar[0]?.durum, 'bagli');
  });

  test('LMA-6 aynı kodlu bağsız kart bağlanır (yeni kart açılmaz, sürüm denetlenir); bağlı kartta fark listelenir, Logo\'dakini almak açıklamaları yazar, ad güncellemesi kuyruğa girmez', async () => {
    const t = await taslakAc('HM-BAG-00001');
    ayna.push(kart(103, t.kod, { ad: 'Logo adi', aciklama2: 'Logo iki' }));
    const once = (await liste(`?ara=${t.kod}`)).kartlar[0]!;
    assert.equal(once.durum, 'bagsiz');
    assert.equal(once.tmi?.kimlik, t.kimlik);
    assert.equal((await istek('POST', '/malzeme-logo-kartlari/103/al', { tur: 'hammadde', birim: 'kg', onek: null })).statusCode, 409, 'yeni kart açılmaz, bağlanır');
    assert.equal((await istek('POST', '/malzeme-logo-kartlari/103/bagla', { surum: t.surum + 5 })).statusCode, 409, 'eski sürüm');
    const b = await istek('POST', '/malzeme-logo-kartlari/103/bagla', { surum: t.surum });
    assert.equal(b.statusCode, 200, b.body);
    const s = await kartSatiri(t.kimlik);
    assert.equal(s?.logo, '103');
    assert.equal(s?.gonderim, 'gonderildi');
    assert.equal((await istek('POST', '/malzeme-logo-kartlari/103/bagla', { surum: s!.surum })).statusCode, 409, 'ikinci bağlama yok');
    const sonra = (await liste(`?ara=${t.kod}`)).kartlar[0]!;
    assert.equal(sonra.durum, 'bagli');
    assert.deepEqual(sonra.farklar.map((f) => [f.alan, f.logo]), [['aciklama_1', 'Logo adi'], ['aciklama_2', 'Logo iki']]);
    const f = await istek('POST', '/malzeme-logo-kartlari/103/farki-al', { surum: s!.surum });
    assert.equal(f.statusCode, 200, f.body);
    const son = await kartSatiri(t.kimlik);
    assert.deepEqual([son?.a1, son?.a2, son?.guncelleme], ['Logo adi', 'Logo iki', null]);
    assert.deepEqual((await liste(`?ara=${t.kod}`)).kartlar[0]?.farklar, []);
  });

  test('LMA-7 Logo\'da kullanım dışı kart alınmaz; aynada olmayan kart 404; okuyucu listeyi görür ama alamaz, bağlayamaz', async () => {
    ayna.push(kart(104, 'HM-PSF-00001', { aktif: false }));
    assert.equal((await istek('POST', '/malzeme-logo-kartlari/104/al', { tur: 'hammadde', birim: 'kg', onek: null })).statusCode, 422);
    assert.equal((await istek('POST', '/malzeme-logo-kartlari/999/al', { tur: 'hammadde', birim: 'kg', onek: null })).statusCode, 404);
    ayna.push(kart(105, 'HM-OKU-00001'));
    assert.equal((await istek('GET', '/malzeme-logo-kartlari', undefined, okuyucuCerezi)).statusCode, 200);
    assert.equal((await istek('POST', '/malzeme-logo-kartlari/105/al', { tur: 'hammadde', birim: 'kg', onek: null }, okuyucuCerezi)).statusCode, 403);
    assert.equal((await istek('POST', '/malzeme-logo-kartlari/105/bagla', { surum: 1 }, okuyucuCerezi)).statusCode, 403);
    assert.equal(await vt().tek("SELECT 1 FROM malzeme_katalog_karti WHERE kimlik IN ('logo-104', 'logo-105', 'logo-999')"), null);
  });

  test('LMA-8 arama (2116g): ad ya da açıklama parçası listeyi süzer ve aynaya iletilir; tek karakter 400 alır', async () => {
    ayna.push(kart(106, 'HM-ARA-00001', { ad: 'Arama deneme mili', aciklama3: 'Ozel yuzey' }));
    assert.deepEqual((await liste('?ara=deneme%20mil')).kartlar.map((k) => k.kod), ['HM-ARA-00001']);
    assert.deepEqual((await liste('?ara=ozel')).kartlar.map((k) => k.kod), ['HM-ARA-00001']);
    assert.equal((await istek('GET', '/malzeme-logo-kartlari?ara=x')).statusCode, 400);
  });

  test('LMA-9 farklı malzeme (2116h): aktif kart aynı önekte Logo\'da boş sıradaki koda geçer, eski kod önceki kod olarak aranır ve çözülür; Logo kaydı olan kart, eski sürüm ve okuyucu reddedilir; tetikleyici elle değişimi engeller', async () => {
    logoKodCozucusu(async (_db, kodlar) => ayna.filter((k) => kodlar.includes(k.kod)).map((k) => k.kod));
    const t = await taslakAc('HM-YKG-00001');
    assert.equal(t.kod, 'HM-YKG-00001');
    await vt().sorgu("UPDATE malzeme_katalog_karti SET onay_durumu = 'aktif' WHERE kimlik = $1", [t.kimlik]);
    const surum = (await kartSatiri(t.kimlik))!.surum;
    const no = await vt().tx((db) => malzemeNoKoddan(db, t.kod));
    ayna.push(kart(107, t.kod, { ad: 'Baska malzeme' }), kart(108, 'HM-YKG-00002'));
    assert.equal((await liste(`?ara=${t.kod}`)).kartlar[0]?.tmi?.logoKayitli, false);
    assert.equal((await istek('POST', '/malzeme-logo-kartlari/107/yeni-koda-gec', { surum }, okuyucuCerezi)).statusCode, 403);
    assert.equal((await istek('POST', '/malzeme-logo-kartlari/107/yeni-koda-gec', { surum: surum + 5 })).statusCode, 409, 'eski sürüm');
    const c = await istek('POST', '/malzeme-logo-kartlari/107/yeni-koda-gec', { surum });
    assert.equal(c.statusCode, 200, c.body);
    assert.deepEqual(c.json(), { id: t.kimlik, stok_kodu: 'HM-YKG-00003', eski_kod: 'HM-YKG-00001', surum: surum + 1 }, "Logo'da kullanılan 00002 atlanır");
    const s = await vt().tek<{ kod: string; onceki: string[]; durum: string; no: number }>(
      'SELECT stok_kodu AS kod, onceki_kodlar AS onceki, onay_durumu AS durum, no FROM malzeme_katalog_karti WHERE kimlik = $1', [t.kimlik]);
    assert.deepEqual({ ...s }, { kod: 'HM-YKG-00003', onceki: ['HM-YKG-00001'], durum: 'aktif', no });
    assert.equal((await liste(`?ara=${t.kod}`)).kartlar[0]?.durum, 'yeni', 'Logo kartı artık TMI\'de yok sayılır, alınabilir');
    assert.equal(await vt().tx((db) => malzemeNoKoddan(db, 'hm-ykg-00001')), no, 'eski kodla yazılmış bağ çözülmeye devam eder');
    assert.deepEqual((await vt().tx((db) => malzemeAra(db, { metin: 'YKG-00001', sayfa: 1 }))).satirlar.map((k) => k.kod), ['HM-YKG-00003']);
    assert.equal((await istek('POST', '/malzeme-logo-kartlari/107/yeni-koda-gec', { surum: surum + 1 })).statusCode, 404, 'aynı kodlu kart kalmadı');

    const g = await taslakAc('HM-YKG-00001');
    assert.equal(g.kod, 'HM-YKG-00004');
    await vt().sorgu("UPDATE malzeme_katalog_karti SET logo_kayit_no = '9999', logo_gonderim_durumu = 'gonderildi', logo_gonderim_zamani = now() WHERE kimlik = $1", [g.kimlik]);
    ayna.push(kart(109, g.kod));
    assert.equal((await liste(`?ara=${g.kod}`)).kartlar[0]?.tmi?.logoKayitli, true);
    assert.equal((await istek('POST', '/malzeme-logo-kartlari/109/yeni-koda-gec', { surum: (await kartSatiri(g.kimlik))!.surum })).statusCode, 422);
    assert.equal((await istek('POST', '/malzeme-logo-kartlari/103/yeni-koda-gec', { surum: 1 })).statusCode, 409, 'bağlı kart aynı malzemedir');

    await assert.rejects(vt().sorgu("UPDATE malzeme_katalog_karti SET onceki_kodlar = '{}' WHERE kimlik = $1", [t.kimlik]), /Önceki kodlar/);
    await assert.rejects(vt().sorgu('UPDATE malzeme_katalog_karti SET sira_no = 50 WHERE kimlik = $1', [t.kimlik]), (e: { constraint?: string }) => e.constraint === 'malzeme_katalog_karti_degismez');
  });

  test('LMA-10 (3070) "Al" ya da "Bağla" ile Logo\'dan gelen kart silinince yalnız TMI\'de iptal olur; Logo bağlantısı açık da kapalı da olsa pasife alma isteği yazılmaz', async () => {
    const satir = (kimlik: string) => vt().tek<{ durum: string; pasif: string | null; logo: string | null; gonderim: string | null }>(
      'SELECT onay_durumu AS durum, logo_pasif_durumu AS pasif, logo_kayit_no AS logo, logo_gonderim_durumu AS gonderim FROM malzeme_katalog_karti WHERE kimlik = $1', [kimlik]);
    const sil = async (kimlik: string) => {
      const c = await istek('POST', `/malzeme-katalogu-kartlari/${kimlik}/iptal`);
      assert.equal(c.statusCode, 200, c.body);
      return c.json() as { id: string; logodaPasifeAliniyor: boolean };
    };
    const baglanti = async (deger: boolean) => assert.equal((await istek('POST', '/ayarlar/logo.baglanti/degistir', { deger })).statusCode, 200);
    ayna.push(kart(110, 'HM-SIL-00001'));
    assert.equal((await istek('POST', '/malzeme-logo-kartlari/110/al', { tur: 'hammadde', birim: 'kg', onek: null })).statusCode, 200);
    const t = await taslakAc('HM-SIB-00001');
    ayna.push(kart(111, t.kod));
    assert.equal((await istek('POST', '/malzeme-logo-kartlari/111/bagla', { surum: t.surum })).statusCode, 200);
    await baglanti(true);
    try {
      assert.deepEqual(await sil('logo-110'), { id: 'logo-110', logodaPasifeAliniyor: false }, 'alınan kart');
      assert.deepEqual(await satir('logo-110'), { durum: 'iptal', pasif: null, logo: '110', gonderim: 'gonderildi' });
    } finally {
      await baglanti(false);
    }
    assert.deepEqual(await sil(t.kimlik), { id: t.kimlik, logodaPasifeAliniyor: false }, 'bağlanan kart, bağlantı kapalıyken de silinir');
    assert.deepEqual(await satir(t.kimlik), { durum: 'iptal', pasif: null, logo: '111', gonderim: 'gonderildi' });
    assert.equal(await vt().tek('SELECT 1 FROM malzeme_katalog_karti WHERE logo_pasif_durumu IS NOT NULL'), null, 'kuyrukta pasife alma isteği yok');
  });

  test('LMA-11 (3629) aynı kodlu kart başka Logo kaydına bağlıysa durum "kod-cakismasi": bağlama ve alma anlaşılır hatayla reddedilir, kart değişmez; bağlı olmayan aynı kodlu kart bağlanmaya devam eder', async () => {
    const t = await taslakAc('HM-CKS-00001');
    await vt().sorgu("UPDATE malzeme_katalog_karti SET logo_kayit_no = '9100', logo_gonderim_durumu = 'gonderildi', logo_gonderim_zamani = now() WHERE kimlik = $1", [t.kimlik]);
    ayna.push(kart(9101, t.kod, { ad: 'Baska malzeme' }));
    const l = (await liste(`?ara=${t.kod}`)).kartlar[0]!;
    assert.equal(l.durum, 'kod-cakismasi');
    assert.equal(l.tmi?.kimlik, t.kimlik);
    const once = await kartSatiri(t.kimlik);
    const b = await istek('POST', '/malzeme-logo-kartlari/9101/bagla', { surum: once!.surum });
    assert.equal(b.statusCode, 409, b.body);
    assert.match(String((b.json() as { ileti?: string; mesaj?: string }).ileti ?? (b.json() as { mesaj?: string }).mesaj ?? b.body), /Kart zaten Logo kaydı 9100'ya bağlı/);
    assert.equal((await istek('POST', '/malzeme-logo-kartlari/9101/al', { tur: 'hammadde', birim: 'kg', onek: null })).statusCode, 409);
    assert.equal(await kartSatiri('logo-9101'), null, 'yeni kart açılmadı');
    assert.deepEqual(await kartSatiri(t.kimlik), once, 'kart değişmedi');
    // Bağlı olmayan aynı kodlu kart: bugünkü bağsız davranış.
    const u = await taslakAc('HM-CKS-00002');
    ayna.push(kart(9102, u.kod));
    assert.equal((await liste(`?ara=${u.kod}`)).kartlar[0]?.durum, 'bagsiz');
    assert.equal((await istek('POST', '/malzeme-logo-kartlari/9102/bagla', { surum: u.surum })).statusCode, 200);
  });

  test('LMA-12 (3629) Logo\'da dolu kod yeni karta verilmez: kod listesi boşken bile kart aynası dolu kodu gösterir; eşlemedeki kod Logo\'da başka kayıtta doluysa alma durur', async () => {
    logoKodCozucusu(async () => []);
    ayna.push(kart(9110, 'HM-DUP-00001', { ad: 'Logo\'da baska malzeme' }), kart(9111, '150.01.0111'));
    const c = await istek('POST', '/malzeme-logo-kartlari/9111/al', { tur: 'hammadde', birim: 'kg', onek: 'HM-DUP-' });
    assert.equal(c.statusCode, 200, c.body);
    assert.equal((c.json() as { stok_kodu: string }).stok_kodu, 'HM-DUP-00002', 'dolu 00001 atlandı');
    await vt().sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('HM-DUQ-', 1)");
    eslemeler.set('150.01.0112', 'HM-DUQ-00001');
    ayna.push(kart(9112, '150.01.0112'), kart(9113, 'HM-DUQ-00001'));
    const d = await istek('POST', '/malzeme-logo-kartlari/9112/al', { tur: 'hammadde', birim: 'kg', onek: null });
    assert.equal(d.statusCode, 409, d.body);
    assert.match(d.body, /eşlemedeki kodu HM-DUQ-00001 Logo'da başka bir kayıtta kullanılıyor/);
    assert.equal(await kartSatiri('logo-9112'), null, 'kopya kodlu kart açılmadı');
    // Eşlemedeki kod Logo'da boşsa bugünkü davranış: kod korunur.
    await vt().sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('HM-DUR-', 1)");
    eslemeler.set('150.01.0114', 'HM-DUR-00001');
    ayna.push(kart(9114, '150.01.0114'));
    const e = await istek('POST', '/malzeme-logo-kartlari/9114/al', { tur: 'hammadde', birim: 'kg', onek: null });
    assert.equal(e.statusCode, 200, e.body);
    assert.equal((e.json() as { stok_kodu: string }).stok_kodu, 'HM-DUR-00001');
  });

  test('LMA-13 (3629) bağlama okuduktan sonra başkası kartı bağlarsa kaybeden "Kart zaten Logo kaydı <no>\'ya bağlı" iletisini alır, sürüm hatası görmez', async () => {
    const t = await taslakAc('HM-YRS-00001');
    ayna.push(kart(9120, t.kod));
    // Satır kilidi: istek kartı bağsız okur, yazma kilidi bekler; kilit tutan işlem kartı başka kayda bağlayıp bırakır.
    let kilitliOldu!: () => void;
    const kilitli = new Promise<void>((r) => { kilitliOldu = r; });
    let birak!: () => void;
    const bekle = new Promise<void>((r) => { birak = r; });
    const tutan = vt().tx(async (db) => {
      await db.sorgu('SELECT 1 FROM malzeme_katalog_karti WHERE kimlik = $1 FOR UPDATE', [t.kimlik]);
      kilitliOldu();
      await bekle;
      await db.sorgu("UPDATE malzeme_katalog_karti SET logo_kayit_no = '9998', logo_gonderim_durumu = 'gonderildi', logo_gonderim_zamani = now() WHERE kimlik = $1", [t.kimlik]);
    });
    await kilitli;
    const istekSonucu = istek('POST', '/malzeme-logo-kartlari/9120/bagla', { surum: t.surum });
    await new Promise((r) => setTimeout(r, 500));
    birak();
    await tutan;
    const c = await istekSonucu;
    assert.equal(c.statusCode, 409, c.body);
    assert.match(c.body, /Kart zaten Logo kaydı 9998'ya bağlı/);
  });

  test('LMA-14 (4540 a) Eşleştir: Logo kartı başka kodlu taslak CORE kartına bağlanır, eşleme ve ERP kodu yazılır; ikinci eşleştirme, Logo kaydı olan kart, aynı kodlu kart, pasif Logo kartı ve okuyucu reddedilir', async () => {
    baglaCozuculeri();
    const t = await taslakAc('HM-ESL-00001');
    ayna.push(kart(4540, 'ORN.ESL.1'));
    assert.equal((await istek('POST', '/malzeme-logo-kartlari/4540/eslestir', { stokKodu: t.kod }, okuyucuCerezi)).statusCode, 403);
    assert.equal((await istek('POST', '/malzeme-logo-kartlari/4540/eslestir', { stokKodu: 'HM-YOK-99999' })).statusCode, 404);
    const c = await istek('POST', '/malzeme-logo-kartlari/4540/eslestir', { stokKodu: t.kod });
    assert.equal(c.statusCode, 200, c.body);
    assert.deepEqual((c.json() as { stok_kodu: string; logo_kodu: string }).logo_kodu, 'ORN.ESL.1');
    const s = await kartSatiri(t.kimlik);
    assert.deepEqual([s?.kod, s?.logo, s?.gonderim], [t.kod, '4540', 'gonderildi'], 'kod değişmez; Logo\'da sayılır, yeniden gönderilmez');
    assert.deepEqual(yazilanEslemeler.at(-1), { stokKodu: t.kod, logoKodu: 'ORN.ESL.1', logoKayitNo: 4540 });
    // Test 4540-2: boş ERP kodu Logo koduyla dolar (Logo'dan gelen belge bu karta çevrilir).
    const erp = await vt().tek<{ erp: string | null }>("SELECT kayit->'com'->>'eskiKod' AS erp FROM malzeme_katalog_karti WHERE kimlik = $1", [t.kimlik]);
    assert.equal(erp?.erp, 'ORN.ESL.1');
    assert.equal((await liste('?ara=ORN.ESL.1')).kartlar[0]?.durum, 'bagli');
    const ikinci = await istek('POST', '/malzeme-logo-kartlari/4540/eslestir', { stokKodu: t.kod });
    assert.equal(ikinci.statusCode, 409);
    assert.match(ikinci.body, /zaten .* kartına bağlı/);
    ayna.push(kart(4541, 'ORN.ESL.2'));
    const baskasi = await istek('POST', '/malzeme-logo-kartlari/4541/eslestir', { stokKodu: t.kod });
    assert.equal(baskasi.statusCode, 409);
    assert.match(baskasi.body, /zaten Logo'da bir karta bağlı/);
    const ayniKod = await taslakAc('HM-ESL-00002');
    ayna.push(kart(4542, ayniKod.kod));
    const ak = await istek('POST', '/malzeme-logo-kartlari/4542/eslestir', { stokKodu: t.kod });
    assert.equal(ak.statusCode, 409);
    assert.match(ak.body, /aynı kodlu .* kartı var/);
    ayna.push(kart(4543, 'ORN.ESL.3', { aktif: false }));
    const diger = await taslakAc('HM-ESL-00003');
    const pasif = await istek('POST', '/malzeme-logo-kartlari/4543/eslestir', { stokKodu: diger.kod });
    assert.equal(pasif.statusCode, 409);
    assert.equal((await kartSatiri(diger.kimlik))?.logo, null);
    // Test 4540-1: CORE kartı pasif, silinmiş ya da onaydaysa eşleştirilmez; Logo kaydı ve eşleme yazılmaz.
    ayna.push(kart(4544, 'ORN.ESL.4'));
    const esleme = yazilanEslemeler.length;
    for (const durum of ['pasif', 'iptal', 'onayda'] as const) {
      const k = await taslakAc(`HM-ESL-0001${String(['pasif', 'iptal', 'onayda'].indexOf(durum))}`);
      await vt().sorgu('UPDATE malzeme_katalog_karti SET onay_durumu = $2 WHERE kimlik = $1', [k.kimlik, durum]);
      const r = await istek('POST', '/malzeme-logo-kartlari/4544/eslestir', { stokKodu: k.kod });
      assert.equal(r.statusCode, 409, `${durum}: ${r.body}`);
      assert.match(r.body, /yalnız aktif ya da taslak kart eşleştirilir/);
      assert.equal((await kartSatiri(k.kimlik))?.logo, null, `${durum} kartına Logo kaydı yazılmaz`);
    }
    assert.equal(yazilanEslemeler.length, esleme, 'eşleme yazılmaz');
  });
});
