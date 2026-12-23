// 4886: form paketinden alma, form içinde arama, müdür ve kalitenin yayımlaması gerçek giriş, gerçek roller ve gerçek PostgreSQL ile.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { rolluGiris } from '#cekirdek/test-yetki.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { SablonAlCevabi, SablonListesiCevabi, SablonTasarimCevabi } from '#paylasilan/sozlesme/formlar.ts';
import { rolunIslemleri } from '../../../araclar/yetki-beklentisi.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';

const izgara = (metin: string, satir = 2) => ({ ogeler: [{ anahtar: 'cizelge', baslik: 'Çizelge', tur: 'izgara', satir, sutun: 2, hucreler: [{ s: 0, k: 0, ks: 2, rol: 'baslik', metin }] }] });
const paket = (kod: string, ek: Record<string, unknown> = {}) => ({
  kod, ad: `ORN-Form ${kod}`, bolumKodu: 'URT', bolumAdi: 'ORN-Üretim', yon: 'dikey', revNo: '03', revTarihi: '2024-05-06', icerik: izgara('ORN-Isıtma çizelgesi'), ...ek,
});

describe('form kütüphanesi (gerçek giriş, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani;
  let app: FastifyInstance;
  let yonetici = '';
  let mudur = '';
  let kalite = '';
  let operator = '';
  let roller = new Map<string, number>();

  before(async () => {
    ortam = await testVeritabaniKur('frmkut');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const cerez = rolluGiris({ giris: app, vt: ortam.vt, kisiOlustur: yoneticiOlustur });
    yonetici = await cerez(['formlar.oku', 'formlar.sablon-yaz', 'formlar.ayar-yaz']);
    mudur = await cerez(rolunIslemleri('uretim_muduru'));
    kalite = await cerez(rolunIslemleri('kalite'));
    operator = await cerez(rolunIslemleri('operator'));
    const satirlar = await ortam.vt.tx((db) => db.sorgu<{ id: number; kod: string }>('SELECT id, kod FROM rol'));
    roller = new Map(satirlar.map((r) => [r.kod, r.id]));
  });
  after(async () => {
    await app.close();
    await ortam.kaldir();
  });

  const istek = (cerez: string, method: 'GET' | 'POST', url: string, payload?: Record<string, unknown>, kimlik: string = randomUUID()) => {
    const headers = { cookie: cerez, [ISTEK_KIMLIGI_BASLIGI]: kimlik };
    return payload === undefined ? app.inject({ method, url: `/api${url}`, headers }) : app.inject({ method, url: `/api${url}`, headers, payload });
  };
  const rol = (kod: string): number => { const id = roller.get(kod); assert.ok(id, kod); return id; };
  const al = async (cerez: string, govde: Record<string, unknown>): Promise<SablonAlCevabi> => {
    const r = await istek(cerez, 'POST', '/formlar/tasarim/al', govde);
    assert.equal(r.statusCode, 200, r.body);
    return r.json() as SablonAlCevabi;
  };
  const oku = async (id: number): Promise<SablonTasarimCevabi> => (await istek(yonetici, 'GET', `/formlar/tasarim/${id}`)).json() as SablonTasarimCevabi;
  const kaydet = (cerez: string, f: SablonTasarimCevabi, bilgi: Partial<SablonTasarimCevabi['bilgi']>) =>
    istek(cerez, 'POST', `/formlar/tasarim/${f.id}/kaydet`, { bilgi: { ...f.bilgi, ...bilgi }, icerik: f.icerik, surum: f.surum });
  const yayimla = (cerez: string, f: { id: number; surum: number }, revNo = '03') =>
    istek(cerez, 'POST', `/formlar/tasarim/${f.id}/yayinla`, { revNo, revTarihi: '2024-05-06', ozet: 'ORN-Kâğıttaki', surum: f.surum });
  const eslesenler = async (cerez: string, q: string) => ((await istek(cerez, 'GET', `/formlar/ara?q=${encodeURIComponent(q)}`)).json() as { eslesenler: { id: number; yazi: string }[] }).eslesenler;

  test('alınan form taslaktır, kâğıttaki revizyonu taşır; aynı numara yeniden alınınca var olan değişmez', async () => {
    const ilk = await al(mudur, paket('ORN.URT.FR.001'));
    assert.deepEqual([ilk.durum, ilk.not], ['alindi', null]);
    const f = await oku(ilk.id);
    assert.deepEqual([f.durum, f.revizyonlar.length, f.asil], ['taslak', 0, { asilRevNo: '03', asilRevTarihi: '2024-05-06' }]);
    const tekrar = await al(kalite, paket('ORN.URT.FR.001', { ad: 'ORN-Başka ad' }));
    assert.deepEqual([tekrar.durum, tekrar.id], ['vardi', ilk.id]);
    assert.equal((await oku(ilk.id)).bilgi.ad, f.bilgi.ad);
    assert.equal((await oku(ilk.id)).surum, f.surum);

    // Numarası sonradan değişen form ikinci kez alınmaz.
    assert.equal((await kaydet(mudur, f, { kod: 'ORN.URT.FR.777' })).statusCode, 200);
    const yine = await al(mudur, paket('ORN.URT.FR.001'));
    assert.deepEqual([yine.durum, yine.id], ['vardi', ilk.id]);
    assert.match(yine.not ?? '', /ORN\.URT\.FR\.777/);
  });

  test('cevabı kaybolan istek aynı kimlikle yeniden gidince ikinci form açılmaz ve sonuç yine "alındı"dır', async () => {
    const kimlik = randomUUID();
    const a = await istek(mudur, 'POST', '/formlar/tasarim/al', paket('ORN.URT.FR.002'), kimlik);
    const b = await istek(mudur, 'POST', '/formlar/tasarim/al', paket('ORN.URT.FR.002'), kimlik);
    assert.deepEqual([a.json(), b.statusCode], [b.json(), 200]);
    assert.equal((b.json() as SablonAlCevabi).durum, 'alindi');
  });

  test('bölüm: aynı kod ya da aynı ad varsa var olan kullanılır ve söylenir; yoksa açılır, adı değişmez', async () => {
    const adFarkli = await al(mudur, paket('ORN.URT.FR.010', { bolumAdi: 'ORN-Üretim Müdürlüğü' }));
    const kodFarkli = await al(mudur, paket('ORN.URT.FR.011', { bolumKodu: 'UYS' }));
    for (const r of [adFarkli, kodFarkli]) assert.equal(r.not, 'Var olan URT ORN-Üretim bölümüne alındı.');
    assert.equal((await al(mudur, paket('ORN.DEP.FR.001', { bolumKodu: 'DEP', bolumAdi: 'ORN-Depo' }))).not, null);
    const bolumler = (await istek(yonetici, 'GET', '/formlar/kategoriler')).json() as { kategoriler: { kod: string; ad: string }[] };
    assert.deepEqual(bolumler.kategoriler.map((k) => [k.kod, k.ad]), [['DEP', 'ORN-Depo'], ['URT', 'ORN-Üretim']]);
  });

  test('iki kişi aynı paketi aynı anda alınca her numara ve bölüm bir kez açılır, kaybeden "vardı" alır', async () => {
    const kodlar = Array.from({ length: 6 }, (_, i) => `ORN.YRS.FR.00${i}`);
    const cevaplar = await Promise.all(kodlar.flatMap((k) => [mudur, kalite].map((c) => al(c, paket(k, { bolumKodu: 'YRS', bolumAdi: 'ORN-Yarış' })))));
    for (let i = 0; i < kodlar.length; i += 1) {
      const [a, b] = cevaplar.slice(2 * i, 2 * i + 2);
      assert.deepEqual([a?.durum, b?.durum].toSorted(), ['alindi', 'vardi'], kodlar[i]);
      assert.equal(a?.id, b?.id);
    }
    const n = await ortam.vt.tx((db) => db.tek<{ n: number }>(`SELECT count(*)::int AS n FROM formlar_kategori WHERE kod = 'YRS'`));
    assert.equal(n?.n, 1);
  });

  test('sözleşmeye uymayan form alınmaz; bölümü de açılmaz', async () => {
    const tasan = { ogeler: [{ anahtar: 'c', baslik: 'C', tur: 'izgara', satir: 1, sutun: 1, hucreler: [{ s: 0, k: 0, ks: 2, rol: 'baslik', metin: 'ORN' }] }] };
    const r = await istek(mudur, 'POST', '/formlar/tasarim/al', paket('ORN.BZK.FR.001', { bolumKodu: 'BZK', bolumAdi: 'ORN-Bozuk', icerik: tasan }));
    assert.equal(r.statusCode, 400);
    assert.match(r.body, /dışına taşıyor/);
    const ikiAnahtar = { ogeler: [...izgara('ORN').ogeler, ...izgara('ORN').ogeler] };
    assert.equal((await istek(mudur, 'POST', '/formlar/tasarim/al', paket('ORN.BZK.FR.002', { bolumKodu: 'BZK', bolumAdi: 'ORN-Bozuk', icerik: ikiAnahtar }))).statusCode, 400);
    assert.equal(await ortam.vt.tx((db) => db.tek(`SELECT 1 AS var FROM formlar_kategori WHERE kod = 'BZK'`)), null);
  });

  test('taslak operatöre hiçbir yoldan görünmez: liste, bölüm sayısı, arama, adres, doldurma; yayımlanınca yayımlanan hâli görünür', async () => {
    const { id } = await al(kalite, paket('ORN.GZL.FR.001', { bolumKodu: 'GZL', bolumAdi: 'ORN-Gizli', icerik: izgara('ORN-Şifalı çizelge') }));
    const liste = async () => ((await istek(operator, 'GET', '/formlar/sablonlar')).json() as SablonListesiCevabi).sablonlar.find((s) => s.id === id);
    const bolum = async () => ((await istek(operator, 'GET', '/formlar/kategoriler')).json() as { kategoriler: { kod: string; sablonSayisi: number }[] }).kategoriler.find((k) => k.kod === 'GZL');
    assert.equal(await liste(), undefined);
    assert.equal(await bolum(), undefined);
    assert.deepEqual(await eslesenler(operator, 'sifali'), []);
    // Türkçe harf ve büyük küçük farkı aranırken sayılmaz; hücredeki yazı bulunur.
    assert.deepEqual(await eslesenler(kalite, 'ŞİFALI'), [{ id, yazi: 'ORN-Şifalı çizelge' }]);
    assert.equal((await istek(operator, 'GET', `/formlar/sablonlar/${id}`)).statusCode, 404);
    assert.notEqual((await istek(operator, 'POST', `/formlar/sablonlar/${id}/kayit-ac`, {})).statusCode, 200);
    assert.equal((await istek(operator, 'GET', `/formlar/tasarim/${id}`)).statusCode, 403);

    const yayin = await yayimla(kalite, await oku(id));
    assert.equal(yayin.statusCode, 200, yayin.body);
    assert.equal((await liste())?.tasarim, undefined, 'tasarım bilgisi doldurana gitmez');
    assert.equal((await bolum())?.sablonSayisi, 1);
    assert.deepEqual((await eslesenler(operator, 'sifali')).map((e) => e.id), [id]);

    // Yayındaki formun bekleyen değişikliği de görünmez.
    const f = yayin.json() as SablonTasarimCevabi;
    const k = await istek(kalite, 'POST', `/formlar/tasarim/${id}/kaydet`, { bilgi: { ...f.bilgi, ad: 'ORN-Bekleyen ad' }, icerik: izgara('ORN-Zümrüt çizelge'), surum: f.surum });
    assert.equal(k.statusCode, 200, k.body);
    assert.equal((await liste())?.ad, 'ORN-Form ORN.GZL.FR.001');
    assert.deepEqual(await eslesenler(operator, 'zümrüt'), []);
    assert.deepEqual((await eslesenler(kalite, 'zümrüt')).map((e) => e.id), [id]);
    assert.equal((await istek(operator, 'GET', '/formlar/ara?q=%25%25')).json().eslesenler.length, 0, 'joker karakter her formu getirmez');
  });

  test('müdür ve kalite yayımlar, kim ne zaman yayımladı görünür; operatör yazamaz; bölüm, önek ve Ortak Dosyalar yalnız yöneticide', async () => {
    const { id } = await al(mudur, paket('ORN.URT.FR.020'));
    const f = await oku(id);
    for (const [url, govde] of [
      ['/formlar/tasarim/al', paket('ORN.URT.FR.021')], [`/formlar/tasarim/${id}/kaydet`, { bilgi: f.bilgi, icerik: f.icerik, surum: f.surum }],
      [`/formlar/tasarim/${id}/yayinla`, { revNo: '03', revTarihi: '2024-05-06', ozet: 'ORN', surum: f.surum }], [`/formlar/tasarim/${id}/arsivle`, { surum: f.surum }],
    ] as const) assert.equal((await istek(operator, 'POST', url, govde)).statusCode, 403, url);
    const y = (await yayimla(mudur, f)).json() as SablonTasarimCevabi;
    assert.deepEqual([y.durum, y.revizyonlar.length], ['yayinda', 1]);
    assert.ok(y.revizyonlar[0]?.yayinlayan && y.revizyonlar[0].zaman);
    // Eski ekranla ikinci yayımlama ikinci revizyon açmaz; aynı revizyon no iki kez kullanılmaz.
    assert.equal((await yayimla(kalite, f, '04')).statusCode, 409);
    assert.equal((await yayimla(kalite, y)).statusCode, 409);
    assert.equal((await yayimla(kalite, y, '04')).statusCode, 200);

    const bolum = ((await istek(mudur, 'GET', '/formlar/kategoriler')).json() as { kategoriler: { id: number; surum: number }[] }).kategoriler[0];
    for (const c of [mudur, kalite]) {
      assert.equal((await istek(c, 'POST', '/formlar/tasarim/kategoriler/ekle', { kod: 'YENI', ad: 'ORN-Yeni' })).statusCode, 403);
      assert.equal((await istek(c, 'POST', `/formlar/tasarim/kategoriler/${bolum?.id}/kaydet`, { kod: 'XX', ad: 'ORN-X', surum: bolum?.surum })).statusCode, 403);
      assert.equal((await istek(c, 'POST', '/formlar/tasarim/ayar', { numaraOneki: 'X', surum: 1 })).statusCode, 403);
      assert.equal((await istek(c, 'POST', `/formlar/tasarim/${id}/revizyonlar/${y.revizyonlar[0]?.id}/ortak-dosya`, { ozet: 'a'.repeat(64) })).statusCode, 403);
      assert.equal((await istek(c, 'GET', '/formlar/tasarim/roller')).statusCode, 200, 'kişi listesini okuyamayan kalite de rol seçer');
    }
  });

  test('yayımlanmış formu okuyanları müdür genişletemez, daraltabilir; arşivde de aynı; yönetici genişletir', async () => {
    const [a, b] = [rol('kalite'), rol('uretim_muduru')];
    const { id } = await al(mudur, paket('ORN.URT.FR.030'));
    const ilk = await kaydet(mudur, await oku(id), { onaylayanRoller: [a], gorenRoller: [b] });
    assert.equal(ilk.statusCode, 200, 'ilk yayımdan önce seçmek serbest');
    assert.equal((await yayimla(mudur, await oku(id))).statusCode, 200);
    const genisleten = [{ onaylayanRoller: [] }, { onaylayanRoller: [rol('planlama_muduru')] }, { onaylayanRoller: [a, rol('mudur')] }, { gorenRoller: [b, rol('depo')] }, { herkesGorur: true }];
    const dene = async (nerede: string) => {
      for (const g of genisleten) {
        const r = await kaydet(mudur, await oku(id), g);
        assert.equal(r.statusCode, 403, `${nerede}: ${JSON.stringify(g)}`);
      }
    };
    await dene('yayında');
    const f = await oku(id);
    assert.equal((await istek(mudur, 'POST', `/formlar/tasarim/${id}/arsivle`, { surum: f.surum })).statusCode, 200);
    await dene('arşivde');
    assert.equal((await kaydet(mudur, await oku(id), { gorenRoller: [] })).statusCode, 200, 'daraltma');
    assert.equal((await kaydet(mudur, await oku(id), { gorenRoller: [b] })).statusCode, 403, 'daralttığını geri açamaz');
    assert.equal((await kaydet(yonetici, await oku(id), { herkesGorur: true })).statusCode, 200);
  });

  test('kişisel bilgili form onaylayansız yayımlanmaz; bölümü değişse de işaret kalır, işareti yalnız yönetici kaldırır', async () => {
    const { id } = await al(mudur, paket('ORN.İKY.FR.001', { bolumKodu: 'İKY', bolumAdi: 'ORN-İnsan Kaynakları' }));
    const f = await oku(id);
    assert.equal(f.bilgi.kisisel, true);
    const red = await yayimla(mudur, f);
    assert.equal(red.statusCode, 400);
    assert.match(red.body, /Kim onaylar/);
    const baskaBolum = (await al(mudur, paket('ORN.URT.FR.040'))).id;
    const tasinan = await kaydet(mudur, f, { kategoriId: (await oku(baskaBolum)).bilgi.kategoriId });
    assert.equal(tasinan.statusCode, 200);
    assert.equal((await yayimla(mudur, await oku(id))).statusCode, 400);
    assert.equal((await kaydet(mudur, await oku(id), { kisisel: false })).statusCode, 403);
    assert.equal((await kaydet(mudur, await oku(id), { onaylayanRoller: [rol('mudur')] })).statusCode, 200);
    const y = await yayimla(mudur, await oku(id));
    assert.equal(y.statusCode, 200, y.body);
    // Kopyası da işaretli açılır; yayımlanmış formda yönetici de onaylayanı boşaltamaz.
    const kopya = await istek(mudur, 'POST', '/formlar/tasarim/ekle', { bilgi: { ...f.bilgi, kod: 'ORN.KOPYA', kategoriId: (await oku(baskaBolum)).bilgi.kategoriId, kisisel: false }, kaynak: { tur: 'sablon', sablonId: id } });
    assert.equal((kopya.json() as SablonTasarimCevabi).bilgi.kisisel, true);
    assert.equal((await kaydet(yonetici, await oku(id), { onaylayanRoller: [] })).statusCode, 400);
    assert.equal((await kaydet(yonetici, await oku(id), { onaylayanRoller: [], kisisel: false })).statusCode, 200);
  });

  test('paketin bölümü adıyla insan kaynakları bölümüne denk gelirse form kişisel işaretli açılır; görenden onaylayana geçen rol genişletme sayılmaz', async () => {
    await al(mudur, paket('ORN.İKY.FR.002', { bolumKodu: 'İKY', bolumAdi: 'ORN-İnsan Kaynakları' }));
    const { id } = await al(mudur, paket('ORN.PER.FR.001', { bolumKodu: 'PER', bolumAdi: 'ORN-İnsan Kaynakları' }));
    assert.equal((await oku(id)).bilgi.kisisel, true);
    const [a, b] = [rol('kalite'), rol('uretim_muduru')];
    assert.equal((await kaydet(mudur, await oku(id), { onaylayanRoller: [a], gorenRoller: [b] })).statusCode, 200);
    assert.equal((await yayimla(mudur, await oku(id))).statusCode, 200);
    assert.equal((await kaydet(mudur, await oku(id), { onaylayanRoller: [a, b] })).statusCode, 200);
  });
  test('insan kaynakları bölümüne taşınan form ve orada eskiden duran işaretsiz form da onaylayansız yayımlanmaz; orada işaret kalkmaz', async () => {
    const ik = (await oku((await al(mudur, paket('ORN.İKY.FR.003', { bolumKodu: 'İKY', bolumAdi: 'ORN-İnsan Kaynakları' }))).id)).bilgi.kategoriId;
    const tasinan = (await al(mudur, paket('ORN.URT.FR.060'))).id;
    assert.equal((await kaydet(mudur, await oku(tasinan), { kategoriId: ik, kisisel: false })).statusCode, 200);
    assert.equal((await oku(tasinan)).bilgi.kisisel, true);
    assert.equal((await yayimla(mudur, await oku(tasinan))).statusCode, 400);
    assert.equal((await kaydet(yonetici, await oku(tasinan), { kisisel: false })).statusCode, 200);
    assert.equal((await oku(tasinan)).bilgi.kisisel, true);

    const eski = (await al(mudur, paket('ORN.İKY.FR.004', { bolumKodu: 'İKY', bolumAdi: 'ORN-İnsan Kaynakları' }))).id;
    await ortam.vt.tx((db) => db.sorgu(`UPDATE formlar_sablon SET kisisel = false WHERE id = $1`, [eski]));
    const f = await oku(eski);
    assert.equal(f.bilgi.kisisel, true);
    const liste = (await istek(mudur, 'GET', '/formlar/tasarim')).json() as SablonListesiCevabi;
    assert.equal(liste.sablonlar.find((s) => s.id === eski)?.tasarim?.kisisel, true);
    assert.equal((await yayimla(mudur, f)).statusCode, 400);
    const uretim = (await oku((await al(mudur, paket('ORN.URT.FR.061'))).id)).bilgi.kategoriId;
    assert.equal((await kaydet(mudur, f, { kategoriId: uretim, kisisel: false })).statusCode, 403);
    assert.equal((await kaydet(mudur, f, { kategoriId: uretim })).statusCode, 200);
    assert.equal((await yayimla(mudur, await oku(eski))).statusCode, 400);
  });

  test('tasarım listesi topluca yayımlamanın bilgisini taşır; boş hücre sayısı taslakla birlikte değişir', async () => {
    const { id } = await al(mudur, paket('ORN.URT.FR.050', { icerik: izgara('ORN', 151), revTarihi: null }));
    const satir = async () => ((await istek(mudur, 'GET', '/formlar/tasarim')).json() as SablonListesiCevabi).sablonlar.find((s) => s.id === id);
    assert.deepEqual((await satir())?.tasarim, { kisisel: false, onaylayanVar: false, bosHucre: 300, asilRevNo: '03', asilRevTarihi: null });
    const f = await oku(id);
    assert.equal((await istek(mudur, 'POST', `/formlar/tasarim/${id}/kaydet`, { bilgi: f.bilgi, icerik: izgara('ORN', 3), surum: f.surum })).statusCode, 200);
    assert.equal((await satir())?.tasarim?.bosHucre, 4);
  });
});
