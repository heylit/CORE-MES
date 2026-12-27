import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { LISTE_GORUNUMU_BOYUT_SINIRI } from '#paylasilan/liste-gorunumu.ts';
import { listeGorunumleriCevabi, listeGorunumuTasiCevabi } from '#paylasilan/sozlesme/profil.ts';
import type { ListeGorunumuTasiCevabi } from '#paylasilan/sozlesme/profil.ts';
import { kilitteBekleyenler } from '../../test-ortak.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';

const PAROLA = 'dogru-parola-1';
const KARTLAR = 'stok:kartlar';
interface Cevap { durum: number; govde: { mesaj?: string; alan?: string } }

describe('kayıtlı liste görünümü (gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let telefon: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  async function istek(ad: string | null, yontem: 'GET' | 'POST', yol: string, govde?: unknown, uygulama = app): Promise<Cevap> {
    const c = await uygulama.inject({
      method: yontem, url: `/api/profil/${yol}`,
      headers: { ...(ad === null ? {} : { cookie: cerezler.get(ad) ?? '' }), ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) },
      ...(govde === undefined ? {} : { payload: govde as object }),
    });
    return { durum: c.statusCode, govde: c.json() };
  }
  const kaydet = (kisi: string, ad: string, deger: unknown, tablo = KARTLAR) => istek(kisi, 'POST', 'liste-gorunumu-kaydet', { tablo, kisiId: kisiler.get(kisi), ad, deger });
  const sil = (kisi: string, ad: string, tablo = KARTLAR) => istek(kisi, 'POST', 'liste-gorunumu-sil', { tablo, kisiId: kisiler.get(kisi), ad });
  async function tasi(kisi: string, gorunumler: { ad: string; deger: unknown }[], tablo = KARTLAR): Promise<ListeGorunumuTasiCevabi['tasinmayan']> {
    const c = await istek(kisi, 'POST', 'liste-gorunumu-tasi', { tablo, kisiId: kisiler.get(kisi), gorunumler });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return listeGorunumuTasiCevabi.parse(c.govde).tasinmayan;
  }
  const okumaYolu = (kisi: string, tablo = KARTLAR) => `liste-gorunumleri?tablo=${encodeURIComponent(tablo)}&kisiId=${String(kisiler.get(kisi))}`;
  async function oku(kisi: string, tablo = KARTLAR): Promise<[string, unknown][]> {
    const c = await istek(kisi, 'GET', okumaYolu(kisi, tablo));
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return listeGorunumleriCevabi.parse(c.govde).gorunumler.map((g) => [g.ad, g.deger]);
  }
  const adlar = async (kisi: string, tablo = KARTLAR) => (await oku(kisi, tablo)).map(([ad]) => ad);
  const tamam = (c: Cevap) => { assert.deepEqual(c, { durum: 200, govde: { tamam: true } }); };
  // Sınırı dolduran satırlar uçtan geçmeden yazılır.
  const doldur = (kisi: string, tablo: string, adet: number) => o().sahip.sorgu(
    `INSERT INTO profil_liste_gorunumu (kisi_id, tablo, ad, deger) SELECT $1, $2, 'Dolgu ' || n, '{}'::jsonb FROM generate_series(1, $3::int) AS n`,
    [kisiler.get(kisi), tablo, adet],
  );

  before(async () => {
    ortam = await testVeritabaniKur('profil_gorunum');
    const { vt, ayar } = ortam;
    const kimlik = kimlikCozucu(vt);
    app = await uygulamaKur({ vt, ayar, kimlik, denetle: denetimYaz, tekrar: tekrarDeposu });
    telefon = await uygulamaKur({
      vt, ayar, denetle: denetimYaz, tekrar: tekrarDeposu,
      kimlik: async (i) => { const k = await kimlik(i); return k && { ...k, cihazProfili: 'telefon' as const }; },
    });
    for (const ad of ['birinci', 'ikinci']) {
      kisiler.set(ad, await vt.tx((db) => yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA })));
      const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
      assert.equal(c.statusCode, 200, c.body);
      cerezler.set(ad, String(c.headers['set-cookie']).split(';')[0] ?? '');
    }
  });
  after(async () => {
    await telefon?.close();
    await app?.close();
    await ortam?.kaldir();
  });
  beforeEach(async () => { await o().sahip.sorgu('DELETE FROM profil_liste_gorunumu'); });

  test('PRF-14: görünüm kaydedilir, okunur, aynı adla yerinde yenilenir ve silinir; olmayanı silmek hata değildir', async () => {
    assert.deepEqual(await oku('birinci'), []);
    tamam(await kaydet('birinci', 'Eksi kartlar', { ara: 'ORN-1', gizli: ['raf'] }));
    tamam(await kaydet('birinci', '  Bekleyen  ', { ara: '' }));
    assert.deepEqual(await oku('birinci'), [['Eksi kartlar', { ara: 'ORN-1', gizli: ['raf'] }], ['Bekleyen', { ara: '' }]]);
    tamam(await kaydet('birinci', 'Eksi kartlar', { ara: 'ORN-2' }));
    assert.deepEqual(await oku('birinci'), [['Eksi kartlar', { ara: 'ORN-2' }], ['Bekleyen', { ara: '' }]]);
    assert.deepEqual(await oku('birinci', 'stok:raflar'), []);
    tamam(await sil('birinci', 'Eksi kartlar'));
    tamam(await sil('birinci', 'Eksi kartlar'));
    assert.deepEqual(await adlar('birinci'), ['Bekleyen']);
  });

  test('PRF-14: kişi yalnız kendi görünümünü okur, yeniler, siler ve taşır', async () => {
    tamam(await kaydet('birinci', 'Mil', { ara: 'birincinin' }));
    assert.deepEqual(await oku('ikinci'), []);
    tamam(await kaydet('ikinci', 'Mil', { ara: 'ikincinin' }));
    assert.deepEqual(await oku('birinci'), [['Mil', { ara: 'birincinin' }]]);
    // Aynı değer başkasının hesabında durunca taşınmış sayılmaz.
    assert.deepEqual(await tasi('ikinci', [{ ad: 'Mil', deger: { ara: 'birincinin' } }]), []);
    assert.deepEqual(await oku('ikinci'), [['Mil', { ara: 'ikincinin' }], ['Mil (2)', { ara: 'birincinin' }]]);
    tamam(await sil('ikinci', 'Mil'));
    assert.deepEqual(await oku('birinci'), [['Mil', { ara: 'birincinin' }]]);
  });

  test('PRF-15: ekrandaki kişi oturumdakinden ayrıysa dört uç da reddeder, hiçbir hesap değişmez; numara verilmezse istek geçersizdir', async () => {
    tamam(await kaydet('birinci', 'Mil', { ara: 'birincinin' }));
    tamam(await kaydet('ikinci', 'Mil', { ara: 'ikincinin' }));
    // Öteki sekmede ikinci kişi girdi; bu sekme hâlâ birinciyi çiziyor.
    const uclar: ['GET' | 'POST', string, object | undefined][] = [
      ['GET', `liste-gorunumleri?tablo=${KARTLAR}`, undefined],
      ['POST', 'liste-gorunumu-kaydet', { tablo: KARTLAR, ad: 'Mil', deger: { ara: 'yeni' } }],
      ['POST', 'liste-gorunumu-sil', { tablo: KARTLAR, ad: 'Mil' }],
      ['POST', 'liste-gorunumu-tasi', { tablo: KARTLAR, gorunumler: [{ ad: 'Tasinan', deger: {} }] }],
    ];
    for (const [yontem, yol, govde] of uclar) {
      const c = govde ? await istek('ikinci', yontem, yol, { ...govde, kisiId: kisiler.get('birinci') }) : await istek('ikinci', yontem, okumaYolu('birinci'));
      assert.deepEqual([c.durum, c.govde.mesaj], [409, 'Bu tarayıcıda başka biri oturum açmış. Sayfayı yenileyin.'], yol);
      assert.equal((await istek('ikinci', yontem, yol, govde)).durum, 400, yol);
    }
    assert.deepEqual(await oku('birinci'), [['Mil', { ara: 'birincinin' }]]);
    assert.deepEqual(await oku('ikinci'), [['Mil', { ara: 'ikincinin' }]]);
  });

  test('PRF-14, PRF-16: dört uç oturum ister; Telefon profilindeki cihaz yalnız okur', async () => {
    const kisiId = kisiler.get('birinci');
    const uclar: ['GET' | 'POST', string, unknown][] = [
      ['GET', okumaYolu('birinci'), undefined],
      ['POST', 'liste-gorunumu-kaydet', { tablo: KARTLAR, kisiId, ad: 'Mil', deger: {} }],
      ['POST', 'liste-gorunumu-sil', { tablo: KARTLAR, kisiId, ad: 'Mil' }],
      ['POST', 'liste-gorunumu-tasi', { tablo: KARTLAR, kisiId, gorunumler: [{ ad: 'Mil', deger: {} }] }],
    ];
    for (const [yontem, yol, govde] of uclar) {
      assert.equal((await istek(null, yontem, yol, govde)).durum, 401, yol);
      assert.equal((await istek('birinci', yontem, yol, govde, telefon)).durum, yontem === 'GET' ? 200 : 403, yol);
    }
    assert.deepEqual(await oku('birinci'), []);
  });

  test('PRF-16: Telefon profilindeki cihaz yalnız kendi görünümünü, yalnız telefonda açık listeler için alır', async () => {
    const telefondaOku = async (kisi: string, tablo: string) => {
      const c = await istek(kisi, 'GET', okumaYolu(kisi, tablo), undefined, telefon);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return listeGorunumleriCevabi.parse(c.govde).gorunumler.map((g) => [g.ad, g.deger]);
    };
    const acik = [KARTLAR, 'uretim-tablosu-hazirlik'];
    const kapali = ['satin-alma-siparisler', 'yeni-liste'];
    for (const tablo of [...acik, ...kapali]) {
      tamam(await kaydet('birinci', 'Mil', { ara: 'birincinin' }, tablo));
      tamam(await kaydet('ikinci', 'Mil', { ara: 'ikincinin' }, tablo));
    }
    for (const tablo of acik) assert.deepEqual(await telefondaOku('birinci', tablo), [['Mil', { ara: 'birincinin' }]], tablo);
    for (const tablo of kapali) {
      assert.deepEqual(await telefondaOku('birinci', tablo), [], tablo);
      assert.deepEqual(await oku('birinci', tablo), [['Mil', { ara: 'birincinin' }]], tablo);
    }
    assert.equal((await istek('birinci', 'GET', okumaYolu('ikinci'), undefined, telefon)).durum, 409);
  });

  test('PRF-10: listede 13. ve toplamda 301. görünüm ayrı iletiyle reddedilir; var olanı yenilemek sınıra takılmaz', async () => {
    await doldur('birinci', KARTLAR, 11);
    tamam(await kaydet('birinci', 'Onikinci', { ara: 'a' }));
    const fazla = await kaydet('birinci', 'Onucuncu', { ara: 'a' });
    assert.equal(fazla.durum, 422);
    assert.equal(fazla.govde.mesaj, 'Bu listede en çok 12 görünüm saklanır, önce birini silin.');
    tamam(await kaydet('birinci', 'Onikinci', { ara: 'b' }));
    assert.equal((await adlar('birinci')).length, 12);
    tamam(await kaydet('ikinci', 'Onucuncu', { ara: 'a' }));

    for (let i = 1; i <= 24; i += 1) await doldur('birinci', `dolgu:${String(i)}`, 12);
    const bosListe = await kaydet('birinci', 'Ilk', { ara: 'a' }, 'stok:raflar');
    assert.equal(bosListe.durum, 422);
    assert.equal(bosListe.govde.mesaj, 'Bütün listelerde en çok 300 görünüm saklanır, önce birini silin.');
    tamam(await kaydet('birinci', 'Onikinci', { ara: 'c' }));
    assert.deepEqual(await tasi('birinci', [{ ad: 'Ilk', deger: { ara: 'a' } }], 'stok:raflar'), [{ sira: 0, neden: 'toplam-dolu' }]);
    tamam(await sil('birinci', 'Dolgu 1', 'dolgu:1'));
    tamam(await kaydet('birinci', 'Ilk', { ara: 'a' }, 'stok:raflar'));
  });

  test('PRF-10: aynı anda kaydeden ikinci cihaz birincinin bitmesini bekler ve sınırı görür; taşıma da aynı sırada bekler', async () => {
    await doldur('birinci', KARTLAR, 11);
    const bekleyen: Promise<unknown>[] = [];
    await o().vt.tx(async (db) => {
      const { pid } = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!;
      await islemKilidiAl(db, 'profil.liste-gorunumu', kisiler.get('birinci'));
      const ikinciCihaz = kaydet('birinci', 'Ikinci cihaz', { ara: 'a' });
      const ucuncuCihaz = tasi('birinci', [{ ad: 'Ucuncu cihaz', deger: { ara: 'a' } }]);
      bekleyen.push(ikinciCihaz, ucuncuCihaz);
      await kilitteBekleyenler(o().sahip, pid, 2);
      // Başka kişinin kaydı bu sırayı beklemez.
      tamam(await kaydet('ikinci', 'Mil', { ara: 'a' }));
      await db.sorgu("INSERT INTO profil_liste_gorunumu (kisi_id, tablo, ad, deger) VALUES ($1, $2, 'Birinci cihaz', '{}')", [kisiler.get('birinci'), KARTLAR]);
    });
    const [kayit, tasima] = await Promise.all(bekleyen) as [Cevap, ListeGorunumuTasiCevabi['tasinmayan']];
    assert.equal(kayit.durum, 422);
    assert.deepEqual(tasima, [{ sira: 0, neden: 'liste-dolu' }]);
    assert.equal((await adlar('birinci')).length, 12);
  });

  test('PRF-12: taşıma iki kez gönderilince çoğalmaz; dolu ada "(n)" eklenir, uzun ad kısalır, alan sırası fark sayılmaz', async () => {
    const uzun = 'A'.repeat(40);
    const gelen = [{ ad: 'Mil', deger: { ara: 'bu bilgisayar', sirala: ['no', 'artan'] } }, { ad: uzun, deger: { ara: 'u' } }];
    tamam(await kaydet('birinci', 'Mil', { ara: 'oteki' }));
    tamam(await kaydet('birinci', uzun, { ara: 'oteki' }));
    assert.deepEqual(await tasi('birinci', gelen), []);
    const beklenen = [['Mil', { ara: 'oteki' }], [uzun, { ara: 'oteki' }], ['Mil (2)', gelen[0]!.deger], [`${'A'.repeat(36)} (2)`, { ara: 'u' }]];
    assert.deepEqual(await oku('birinci'), beklenen);
    // Cevap yolda kaybolursa aynı taşıma yeniden gelir.
    assert.deepEqual(await tasi('birinci', gelen), []);
    assert.deepEqual(await tasi('birinci', [{ ad: 'Mil', deger: { sirala: ['no', 'artan'], ara: 'bu bilgisayar' } }]), []);
    assert.deepEqual(await oku('birinci'), beklenen);
    // İkinci bilgisayarın ayrı değerli "Mil"i sıradaki boş adı alır.
    assert.deepEqual(await tasi('birinci', [{ ad: 'Mil', deger: { ara: 'ikinci bilgisayar' } }]), []);
    assert.deepEqual((await adlar('birinci')).at(-1), 'Mil (3)');
  });

  test('PRF-13: bozuk, büyük ya da sığmayan görünüm sırası ve nedeniyle döner; ötekiler yazılır', async () => {
    assert.deepEqual(await tasi('birinci', [
      { ad: 'Buyuk', deger: { ara: 'x'.repeat(LISTE_GORUNUMU_BOYUT_SINIRI) } },
      { ad: 'Gecerli', deger: { ara: 'a' } },
      { ad: 'Dizi', deger: ['a'] },
      { ad: 'Bos', deger: null },
      { ad: '   ', deger: {} },
      { ad: 'B'.repeat(41), deger: {} },
      { ad: 'a\nb', deger: {} },
      { ad: '  Ikinci gecerli ', deger: {} },
    ]), [
      { sira: 0, neden: 'buyuk' }, { sira: 2, neden: 'gecersiz' }, { sira: 3, neden: 'gecersiz' },
      { sira: 4, neden: 'gecersiz' }, { sira: 5, neden: 'gecersiz' }, { sira: 6, neden: 'gecersiz' },
    ]);
    assert.deepEqual(await adlar('birinci'), ['Gecerli', 'Ikinci gecerli']);
    // Saklanamayan karakter denetim kaydını da düşüreceği için istek baştan reddedilir, 500 dönmez.
    for (const bozuk of [{ ad: 'Nul', deger: { ara: 'a\u0000b' } }, { ad: 'Nul\u0000', deger: {} }]) {
      const c = await istek('birinci', 'POST', 'liste-gorunumu-tasi', { tablo: KARTLAR, kisiId: kisiler.get('birinci'), gorunumler: [{ ad: 'Ucuncu', deger: {} }, bozuk] });
      assert.deepEqual([c.durum, c.govde.alan], [400, 'gorunumler']);
    }
    assert.deepEqual(await adlar('birinci'), ['Gecerli', 'Ikinci gecerli']);
    await doldur('birinci', KARTLAR, 9);
    assert.deepEqual(await tasi('birinci', ['Son yer', 'Yersiz', 'Yersiz 2'].map((ad) => ({ ad, deger: { ara: ad } }))), [
      { sira: 1, neden: 'liste-dolu' }, { sira: 2, neden: 'liste-dolu' },
    ]);
    assert.equal((await adlar('birinci')).length, 12);
  });

  test('PRF-11: boyut veritabanının saklayacağı metinden ölçülür; sınırın iki yanı uçta ve kısıtta aynıdır', async () => {
    // jsonb metni {"ara": "…"} biçimindedir: çerçeve 11 bayt, istekteki metinden bir boşluk uzun.
    const sigan = { ara: 'x'.repeat(LISTE_GORUNUMU_BOYUT_SINIRI - 11) };
    const tasan = { ara: `${sigan.ara}x` };
    assert.equal(JSON.stringify(tasan).length, LISTE_GORUNUMU_BOYUT_SINIRI);
    tamam(await kaydet('birinci', 'Sigan', sigan));
    const buyuk = await kaydet('birinci', 'Tasan', tasan);
    assert.deepEqual([buyuk.durum, buyuk.govde.alan, buyuk.govde.mesaj], [400, 'deger', 'Görünüm çok büyük; sütun süzgecinde daha az değer seçin.']);
    const dogrudan = (tablo: string, ad: string, deger: string) => o().sahip.sorgu(
      'INSERT INTO profil_liste_gorunumu (kisi_id, tablo, ad, deger) VALUES ($1, $2, $3, $4::jsonb)', [kisiler.get('ikinci'), tablo, ad, deger]);
    await dogrudan(KARTLAR, 'Sigan', JSON.stringify(sigan));
    await assert.rejects(dogrudan(KARTLAR, 'Tasan', JSON.stringify(tasan)), /profil_liste_gorunumu_deger_sinir/);

    for (const deger of [['a'], 'a', 3, null]) assert.equal((await kaydet('birinci', 'Bozuk', deger)).durum, 400, JSON.stringify(deger));
    await assert.rejects(dogrudan(KARTLAR, 'Bozuk', '["a"]'), /profil_liste_gorunumu_deger_sinir/);
    for (const deger of [{ ara: 'a\u0000' }, { suzgec: [{ 'a\u0000': 1 }] }, { ara: '\ud800' }]) {
      const c = await kaydet('birinci', 'Bozuk', deger);
      assert.deepEqual([c.durum, c.govde.alan], [400, 'deger'], JSON.stringify(deger));
    }
    tamam(await kaydet('birinci', 'Emoji', { ara: '\u{1F600} \\u0000' }));

    for (const tablo of ['', 'Stok', 'a b', '-stok', 'a'.repeat(81)]) {
      assert.equal((await kaydet('birinci', 'Mil', {}, tablo)).durum, 400, tablo);
      assert.equal((await istek('birinci', 'GET', okumaYolu('birinci', tablo))).durum, 400, tablo);
      await assert.rejects(dogrudan(tablo, 'Mil', '{}'), /profil_liste_gorunumu_tablo_gecerli/);
    }
    for (const ad of ['', '   ', 'a'.repeat(41), 'a\nb', 'a\u0000b']) assert.equal((await kaydet('birinci', ad, {})).durum, 400, JSON.stringify(ad));
    for (const ad of ['', ' a', 'a'.repeat(41)]) await assert.rejects(dogrudan(KARTLAR, ad, '{}'), /profil_liste_gorunumu_ad_gecerli/);
    await assert.rejects(dogrudan(KARTLAR, 'Sigan', '{}'), /profil_liste_gorunumu_ad_tekil/);
    assert.deepEqual(await adlar('birinci'), ['Sigan', 'Emoji']);
  });
});
