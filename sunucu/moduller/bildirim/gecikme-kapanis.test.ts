import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Islem } from '#paylasilan/islemler.ts';
import type { AcikTakiplerCevabi, KademeAyarlariCevabi } from '#paylasilan/sozlesme/bildirim-kademe.ts';
import { tesisGunBasi } from '#paylasilan/tesis-zamani.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { gecikmeOzeti } from './disari.ts';
import { kademeKaynagiKaydet, kademeleriIlerlet, type KademeKaydi } from './kademe.ts';

// 4319 D3: motor gecikme satırını Gecikti'de (K3) açar, iş takipten düşünce kapanış nedeniyle kapatır, silmez; başka modüle özet.
// Kaynak bekleme sayacıdır (K3 iki iş günü beklemede); gün parametredir, saate bağlı değildir. Veriler uydurmadır.
const KAYNAK = 'malzemeler.kart-onay' as const;
const PAZARTESI = '2030-01-07';
const SALI = '2030-01-08';
const CARSAMBA = '2030-01-09';
const an = (gun: string, saat = 10) => new Date(tesisGunBasi(gun) + saat * 3_600_000);
const kayit = (ad: string, baslangic: string): KademeKaydi =>
  ({ kayit: ad, no: `ORN-MK-${ad}`, baslik: `ORN-Kart ${ad}`, yol: '/malzemeler', baslangic, yapanlar: [], yoneticiler: [] });
// Pazartesi itibarıyla: ESKI Gecikti ve sonrası, YENI henüz bir iş günü bekliyor (takibe girmez).
const ESKI = '2029-12-03';
const YENI = '2030-01-04';

describe('gecikme kaydı doğumu ve kapanışı (4319 D3, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici = { cerez: '', id: 0 };
  let kayitlar: KademeKaydi[] = [];
  const vt = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const ilerlet = (gun: string) => vt().vt.tx((db) => kademeleriIlerlet(db, an(gun)));
  const satir = (k: string) => vt().sahip.tek<{ kapandi: Date | null; kapanis_nedeni: string | null; kok_neden: string | null; surum: number; acildi: Date }>(
    'SELECT kapandi, kapanis_nedeni, kok_neden, surum, acildi FROM bildirim_gecikme WHERE kaynak = $1 AND kayit = $2', [KAYNAK, k]);
  const oku = (yol: string): Promise<LightMyRequestResponse> => app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: yonetici.cerez } });
  const gonder = (yol: string, govde: object): Promise<LightMyRequestResponse> =>
    app.inject({ method: 'POST', url: `/api${yol}`, payload: govde, headers: { cookie: yonetici.cerez, 'istek-kimligi': randomUUID() } });
  const nedenYaz = (k: string, kokNeden: string, surum: number | null) =>
    gonder('/bildirim-kademe/gecikme/neden-yaz', { kaynak: KAYNAK, kayit: k, kokNeden, aciklama: '', surum });
  const ayarla = async (acik: boolean, kaynak: string = KAYNAK) => {
    const a = (await oku('/bildirim-kademe/kaynaklar')).json<KademeAyarlariCevabi>().kaynaklar.find((x) => x.kaynak === kaynak)!;
    const r = await gonder(`/bildirim-kademe/kaynaklar/${kaynak}/ayarla`, {
      acik, k2Gun: a.k2Gun, k3Gun: a.k3Gun, k4Gun: a.k4Gun, k5Gun: a.k5Gun, epostaKademe: a.epostaKademe, serit: a.serit, kapatilamaz: a.kapatilamaz,
      yoneticiRolId: a.yoneticiRolId, k3Birim: a.k3Birim, surum: a.surum,
    });
    assert.equal(r.statusCode, 200, r.body);
  };

  before(async () => {
    ortam = await testVeritabaniKur('bildirim_gecikme_kapanis');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const id = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: 'dogru-parola-1' }));
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: 'dogru-parola-1' } });
    assert.equal(g.statusCode, 200, g.body);
    yonetici = { cerez: String(g.headers['set-cookie']).split(';')[0] ?? '', id };
    kademeKaynagiKaydet(KAYNAK, async () => kayitlar);
    await ayarla(true);
  });
  after(async () => { kademeKaynagiKaydet(KAYNAK, null); await app?.close(); await ortam?.kaldir(); });

  test('Gecikti\'de satır doğar, henüz gecikmeyen doğmaz; nedeni girilmeden biten iş "is-bitti" ile kapanır, silinmez', async () => {
    kayitlar = [kayit('a', ESKI), kayit('b', YENI)];
    await ilerlet(PAZARTESI);
    const a = await satir('a');
    assert.ok(a, 'K3 satırı doğdu');
    assert.equal(a.kapandi, null);
    assert.equal(a.acildi.getTime(), an(PAZARTESI).getTime(), 'doğum anı motorun anı');
    assert.equal(await satir('b'), null, 'gecikmeyen kaydın satırı yok');
    await ilerlet(PAZARTESI);
    assert.equal((await satir('a'))?.surum, 1, 'değişmeyen satır yeniden yazılmaz');
    kayitlar = [];
    await ilerlet(SALI);
    const kapali = await satir('a');
    assert.equal(kapali?.kapanis_nedeni, 'is-bitti');
    assert.equal(kapali?.kapandi?.getTime(), an(SALI).getTime());
    assert.equal(kapali?.kok_neden, null, 'nedensiz kapanan gecikme de iz bırakır');
    const g = (await oku(`/bildirim-kademe/gecikme?kaynak=${KAYNAK}&kayit=a`)).json<{ acik: boolean; kapanisNedeni: string }>();
    assert.deepEqual([g.acik, g.kapanisNedeni], [false, 'is-bitti']);
  });

  test('yeniden geciken iş aynı satırı açar: neden kalır, sürüm artar; süresi uzayan iş "termin-ileri" ile kapanır', async () => {
    kayitlar = [kayit('c', ESKI), kayit('d', ESKI)];
    await ilerlet(PAZARTESI);
    assert.equal((await nedenYaz('c', 'fason', 1)).statusCode, 200);
    kayitlar = [kayit('d', ESKI)];
    await ilerlet(SALI);
    const kapanan = await satir('c');
    assert.equal(kapanan?.kapanis_nedeni, 'is-bitti');
    kayitlar = [kayit('c', ESKI), kayit('d', '2030-01-08')];
    await ilerlet(CARSAMBA);
    const acilan = await satir('c');
    assert.deepEqual([acilan?.kapandi, acilan?.kapanis_nedeni, acilan?.kok_neden], [null, null, 'fason']);
    assert.equal(acilan?.surum, (kapanan?.surum ?? 0) + 1, 'yeniden açılış sürümü artırır (açık penceredeki eski sürüm 409 alır)');
    assert.equal((await satir('d'))?.kapanis_nedeni, 'termin-ileri', 'okuyucu kaydı veriyor ama süresi uzadı');
  });

  test('Gecikti\'den Yaklaşıyor\'a dönen iş takipte kalır ama gecikme satırı "termin-ileri" ile kapanır; yeniden gecikince aynı satır açılır', async () => {
    // Bekleme sayacında K2 yoktur; geri dönüş son gün sayacında görülür (K2 son güne 10 iş günü kala).
    const SON_GUN = 'kalibrasyon.vade' as const;
    const vade = (sonGun: string): KademeKaydi =>
      ({ kayit: 'i', no: 'ORN-KAL-i', baslik: 'ORN-Cihaz i', yol: '/kalibrasyon', sonGun, yapanlar: [yonetici.id], yoneticiler: [] });
    let vadeler: KademeKaydi[] = [vade('2030-01-04')];
    kademeKaynagiKaydet(SON_GUN, async () => vadeler);
    await ayarla(true, SON_GUN);
    const sgSatir = () => vt().sahip.tek<{ kapandi: Date | null; kapanis_nedeni: string | null; surum: number }>(
      'SELECT kapandi, kapanis_nedeni, surum FROM bildirim_gecikme WHERE kaynak = $1 AND kayit = $2', [SON_GUN, 'i']);
    try {
      await ilerlet(PAZARTESI);
      assert.equal((await sgSatir())?.kapandi, null, 'son gün geçti, satır doğdu');
      vadeler = [vade('2030-01-11')];
      await ilerlet(SALI);
      const takip = await vt().sahip.tek<{ kademe: number }>('SELECT kademe FROM bildirim_kademe_takip WHERE kaynak = $1 AND kayit = $2', [SON_GUN, 'i']);
      assert.equal(takip?.kademe, 2, 'iş Yaklaşıyor\'da takipte');
      const donen = await sgSatir();
      assert.deepEqual([donen?.kapanis_nedeni, donen?.kapandi?.getTime()], ['termin-ileri', an(SALI).getTime()]);
      vadeler = [vade('2030-01-04')];
      await ilerlet(CARSAMBA);
      const acilan = await sgSatir();
      assert.deepEqual([acilan?.kapandi, acilan?.kapanis_nedeni], [null, null]);
      assert.equal(acilan?.surum, (donen?.surum ?? 0) + 1, 'aynı satır yeniden açıldı');
    } finally {
      await ayarla(false, SON_GUN);
      kademeKaynagiKaydet(SON_GUN, null);
    }
  });

  test('kaynak kapatılınca açık gecikmeler "kaynak-kapali" ile kapanır; boş Açık takipler kapalı kaynak sayısını verir', async () => {
    kayitlar = [kayit('e', ESKI)];
    await ilerlet(PAZARTESI);
    const once = (await oku('/bildirim-kademe/acik-takipler')).json<AcikTakiplerCevabi>();
    assert.ok(once.kayitlar.some((x) => x.kayit === 'e'));
    await ayarla(false);
    await ilerlet(SALI);
    assert.equal((await satir('e'))?.kapanis_nedeni, 'kaynak-kapali');
    assert.equal((await satir('a'))?.kapanis_nedeni, 'is-bitti', 'önceden kapanmış satırın nedeni değişmez');
    const sonra = (await oku('/bildirim-kademe/acik-takipler')).json<AcikTakiplerCevabi>();
    assert.equal(sonra.kayitlar.length, 0);
    assert.equal(sonra.kapaliKaynak, once.kapaliKaynak + 1);
    await ayarla(true);
  });

  test('gecikmeOzeti: verilen anda açık satırlar ve grup sayıları; kaynağı okuyamayana sayı da satır da yok', async () => {
    await vt().sahip.sorgu('DELETE FROM bildirim_gecikme_aksiyonu');
    await vt().sahip.sorgu('DELETE FROM bildirim_gecikme');
    kayitlar = [kayit('f', ESKI), kayit('g', ESKI)];
    await ilerlet(PAZARTESI);
    assert.equal((await nedenYaz('f', 'malzeme', 1)).statusCode, 200);
    kayitlar = [kayit('g', ESKI)];
    await ilerlet(SALI);
    const okuyan = { id: yonetici.id, ad: 'Deneme', islemler: ['malzemeler.onayla'] as Islem[] } satisfies Kullanici;
    const okumayan = { id: yonetici.id, ad: 'Deneme', islemler: ['bildirim.kademe-yonet'] as Islem[] } satisfies Kullanici;
    const pazartesi = await vt().vt.tx((db) => gecikmeOzeti(db, okuyan, { an: an(PAZARTESI, 12) }));
    assert.deepEqual(pazartesi.satirlar.map((s) => [s.kayit, s.kokNeden]), [['f', 'malzeme'], ['g', null]]);
    assert.deepEqual(pazartesi.gruplar, [{ grup: 'Malzemeler', sayi: 2, nedensiz: 1 }]);
    assert.deepEqual([pazartesi.toplam, pazartesi.nedensiz], [2, 1]);
    const sali = await vt().vt.tx((db) => gecikmeOzeti(db, okuyan, { an: an(SALI, 12) }));
    assert.deepEqual(sali.satirlar.map((s) => s.kayit), ['g'], 'Salı kapanan f o anda açık değil');
    assert.equal(sali.satirlar[0]?.yol, '/malzemeler', 'takip sürerken yol takipten');
    assert.deepEqual((await vt().vt.tx((db) => gecikmeOzeti(db, okuyan, { an: an(SALI, 12), kayitlar: ['f'] }))).toplam, 0);
    assert.equal((await vt().vt.tx((db) => gecikmeOzeti(db, okuyan, { an: an(PAZARTESI, 12), enCok: 1 }))).satirlar.length, 1, 'satır sınırı sayıyı kesmez');
    const gizli = await vt().vt.tx((db) => gecikmeOzeti(db, okumayan, { an: an(PAZARTESI, 12) }));
    assert.deepEqual([gizli.toplam, gizli.gruplar, gizli.satirlar], [0, [], []]);
  });

  test('kilit: motor kapanışı ile neden yazması aynı anda kilitlenmez; yazma ya kapanıştan önce geçer ya 409 alır', async () => {
    for (const k of ['h1', 'h2', 'h3']) {
      kayitlar = [kayit(k, ESKI)];
      await ilerlet(PAZARTESI);
      kayitlar = [];
      const [motor, yazma] = await Promise.all([ilerlet(SALI), nedenYaz(k, 'kalite', 1)]);
      assert.ok(motor.kapanan >= 1);
      assert.ok([200, 409].includes(yazma.statusCode), yazma.body);
      const s = await satir(k);
      assert.equal(s?.kapanis_nedeni, 'is-bitti', 'kapanış her durumda yazıldı');
      assert.equal(s?.kok_neden, yazma.statusCode === 200 ? 'kalite' : null, 'yarım yazma yok');
    }
  });
});
