import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { AdetDenemesiCevabi, AtolyeTaslaklariCevabi, PlanTaslaklariCevabi, TeklifAyrintisi, TerminDenemesiCevabi } from '#paylasilan/sozlesme/siparisler.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { satisTaslagiKilitleri, teklifDenemeCozucusu } from './disari.ts';
import type { TeklifDenemeGirdisi, TeklifDenemeSonucu } from './disari.ts';
import { DENENECEK_KALEM_YOK, ONAYLANACAK_SURUM_YOK, TERMIN_DENEMESI_YOK } from './kurallar.ts';
import { ESKI_SURUM_TERMINI_BILINMIYOR, SURUM_ONAYSIZ_GITMEZ } from './teklif-onay-kurallari.ts';
import { butunOlaylariVeEskiKademeleriAc } from '../bildirim/disari.ts';
import { onayKarari } from '../../test-ortak.ts';

const PAROLA = 'dogru-parola-1';
const GECERLILIK = '2099-06-30';
const PLAN_TERMINI = '2099-07-14';

// Motor Reçete ve Rota'dadır; burada sözleşmesine uyan sahte çözücü kaydedilir. Kayıtsız yol ayrıca denenir.
describe('siparisler teklif termin ve fiyat denemesi (gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici = '';
  let yoneticiId = 0;
  let operator = '';
  let planlama = { cerez: '', id: 0 };
  let sayac = 0;
  let musteriId = 0;
  let mamulNo = 0;
  const istekler: TeklifDenemeGirdisi[] = [];
  let geciktirir = false;
  let planVer = false;

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };

  // Motorun (Reçete ve Rota teklifDene) biçimiyle cevap verir: kalemler sırayla, anlar tesis anı.
  function sahteCozucu(_db: unknown, _k: unknown, istek: TeklifDenemeGirdisi): Promise<TeklifDenemeSonucu> {
    istekler.push(istek);
    return Promise.resolve({
      kalemler: istek.kalemler.map((k) => ({
        tamam: true, bitis: '2099-07-10T16:00:00+03:00', planTermini: PLAN_TERMINI, malzemeTl: 100,
        malzeme: [{ gelis: '2099-07-03T08:00:00+03:00' }, { gelis: null }],
        satinalma: [{ kod: 'HM-DENEME', miktar: 12.5, birim: 'kg', gelis: '2099-07-03T08:00:00+03:00' }],
        islemler: [{
          adim: `${k.malzemeNo}.10`, makineId: 'T1', fason: false, baslangic: '2099-07-08T08:00:00+03:00', bitis: '2099-07-10T16:00:00+03:00',
          ayarSaat: 1, islemeSaat: 2, tl: 250,
        }],
        eksik: [],
      })),
      // Arkaya eklemede plan dondurulur, kimse kaymaz (3301).
      kayan: istek.istenenTermin === null || istek.yerlesim === 'arkaya' ? [] : [{
        siparis: 'p-1', emirNo: 'S-DENEME', once: '2099-07-01T10:00:00+03:00', sonra: geciktirir ? '2099-07-04T10:00:00+03:00' : '2099-07-02T10:00:00+03:00',
        termin: '2099-07-02T23:00:00+03:00',
      }],
      // Şerit: plandaki sipariş, yer tutan satış taslakları ve bu teklif aynı tezgâhta.
      plan: !planVer ? null : {
        baslangic: '2099-07-01T08:00:00+03:00', bitis: '2099-08-02T00:00:00+03:00', kapaliGunler: ['2099-07-05'],
        hatlar: [{ makineId: 'T1', ad: 'Tezgah 1', fason: false }],
        bloklar: [
          { makineId: 'T1', tur: 'siparis', is: 'p-1', emirNo: 'S-DENEME', kalem: null, adim: '10', baslangic: '2099-07-01T08:00:00+03:00', bitis: '2099-07-02T08:00:00+03:00', gecikir: false },
          ...istek.taslaklar.map((t) => ({
            makineId: 'T1', tur: 'satis-taslagi' as const, is: t.id, emirNo: null, kalem: 1, adim: '10',
            baslangic: '2099-07-03T08:00:00+03:00', bitis: '2099-07-04T08:00:00+03:00', gecikir: false,
          })),
          ...istek.kalemler.map((_k, i) => ({
            makineId: 'T1', tur: 'teklif' as const, is: 'teklif', emirNo: null, kalem: i + 1, adim: '10',
            baslangic: '2099-07-08T08:00:00+03:00', bitis: '2099-07-10T16:00:00+03:00', gecikir: false,
          })),
        ],
      },
    });
  }

  async function girisYap(rolKodu: string | null): Promise<{ cerez: string; id: number }> {
    const kullaniciAdi = `tdeneme-${(sayac += 1)}`;
    const id = await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      if (rolKodu !== null) {
        const rol = await db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
        const yon = await db.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
        await rolAta(db, yoneticiId, yeni, rol?.id ?? 0);
        await rolAl(db, yoneticiId, yeni, yon?.id ?? 0);
      }
      return yeni;
    });
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    return { cerez: String(c.headers['set-cookie']).split(';')[0] ?? '', id };
  }
  // Onaylı matristen bağımsız: yalnız verilen işlemleri taşıyan deneme rolü.
  async function rolluGiris(islemler: string[]): Promise<string> {
    const kod = `tdeneme_rol_${(sayac += 1)}`;
    await o().sahip.sorgu('INSERT INTO rol (kod, ad) VALUES ($1, $1)', [kod]);
    await o().sahip.sorgu('INSERT INTO rol_islemi (rol_id, islem) SELECT (SELECT id FROM rol WHERE kod = $1), unnest($2::text[])', [kod, islemler]);
    return (await girisYap(kod)).cerez;
  }

  const gonder = (cerez: string, yol: string, govde: unknown): Promise<LightMyRequestResponse> =>
    app.inject({ method: 'POST', url: `/api${yol}`, payload: govde as object, headers: { cookie: cerez, 'istek-kimligi': randomUUID() } });
  const oku = (cerez: string, yol: string): Promise<LightMyRequestResponse> =>
    app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: cerez } });

  async function teklifAc(kartsiz = true): Promise<TeklifAyrintisi> {
    const satirlar = [{ malzemeNo: mamulNo, tanim: 'Deneme parça A', miktar: '10' }];
    if (kartsiz) satirlar.push({ malzemeNo: null as unknown as number, tanim: 'Kartı açılmamış parça', miktar: '5' });
    const c = await gonder(yonetici, '/siparisler/teklifler/ekle', { firmaId: musteriId, baslik: 'Deneme talebi', satirlar });
    assert.equal(c.statusCode, 200, c.body);
    return c.json<TeklifAyrintisi>();
  }
  async function komut(t: Pick<TeklifAyrintisi, 'id' | 'surum'>, yol: string, govde: Record<string, unknown>, beklenen = 200, cerez = yonetici): Promise<TeklifAyrintisi> {
    const c = await gonder(cerez, `/siparisler/teklifler/${t.id}/${yol}`, { surum: t.surum, ...govde });
    assert.equal(c.statusCode, beklenen, c.body);
    return c.json<TeklifAyrintisi>();
  }
  const fiyatlar = (t: TeklifAyrintisi) => t.satirlar.map((s) => ({ satirId: s.id, birimFiyat: '5' }));
  const satisSurumu = (t: TeklifAyrintisi, istenenTermin: string | null = null, ek: Record<string, unknown> = {}) =>
    ({ fiyatlar: fiyatlar(t), gecerlilik: GECERLILIK, planTaslagi: { karOrani: '25', istenenTermin }, ...ek });
  const taslaklar = async (t: { id: number }, cerez = yonetici) => {
    const c = await oku(cerez, `/siparisler/teklifler/${t.id}/plan-taslaklari`);
    assert.equal(c.statusCode, 200, c.body);
    return c.json<PlanTaslaklariCevabi>().taslaklar;
  };
  const kilitli = async (t: { id: number }) => (await o().vt.tx((db) => satisTaslagiKilitleri(db))).filter((k) => k.teklifId === t.id);

  before(async () => {
    ortam = await testVeritabaniKur('siparisler_teklif_deneme');
    // 3478: olaylar varsayılan kapalıdır; bu dosya 3478'den önceki gibi açık olaylarla çalışır.
    await ortam.vt.tx((db) => butunOlaylariVeEskiKademeleriAc(db, null));
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const y = await girisYap(null);
    yonetici = y.cerez;
    yoneticiId = y.id;
    operator = (await girisYap('operator')).cerez;
    planlama = await girisYap('planlama_proje');
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('TDN-', 0) ON CONFLICT (onek) DO NOTHING");
    mamulNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('tdn-1', 'mamul', 'TDN-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'tdn-1', com: { ad: 'Deneme mamul' } }), yoneticiId],
    ))!.no;
    const f = await gonder(yonetici, '/musteri-tedarikci/firmalar/ekle', { ad: 'Deneme Firma TDN', tur: 'musteri' });
    assert.equal(f.statusCode, 200, f.body);
    musteriId = f.json<{ firma: { id: number } }>().firma.id;
    // 1000 TL / 100 saat: makine saatine 10 TL genel gider.
    await ortam.sahip.sorgu(
      "INSERT INTO finans_genel_gider_orani (gecerlilik_baslangic, aylik_genel_gider, aylik_makine_saati, amortisman_dahil, olusturan_id) VALUES ('2000-01-01', 1000, 100, false, $1)",
      [yoneticiId],
    );
  });
  beforeEach(() => { teklifDenemeCozucusu(sahteCozucu); istekler.length = 0; geciktirir = false; planVer = false; });
  after(async () => { teklifDenemeCozucusu(null); await app?.close(); await ortam?.kaldir(); });

  test('motor kayıtsızken: deneme "cozucu-yok" der, plan taslaklı sürüm 422; elle sürüm termin tarihiyle verilir', async () => {
    teklifDenemeCozucusu(null);
    let t = await teklifAc();
    const d = await oku(yonetici, `/siparisler/teklifler/${t.id}/termin-denemesi?gecerlilik=${GECERLILIK}`);
    assert.equal(d.statusCode, 200, d.body);
    assert.deepEqual([d.json<TerminDenemesiCevabi>().durum, d.json<TerminDenemesiCevabi>().termin], ['cozucu-yok', null]);
    const red = await gonder(yonetici, `/siparisler/teklifler/${t.id}/surum-ver`, { surum: t.surum, ...satisSurumu(t) });
    assert.equal(red.statusCode, 422, red.body);
    assert.equal(red.json<{ mesaj: string }>().mesaj, TERMIN_DENEMESI_YOK);
    t = await komut(t, 'surum-ver', { fiyatlar: fiyatlar(t), terminTarihi: '2099-08-01' });
    assert.deepEqual([t.durum, t.surumler[0]?.terminTarihi], ['verildi', '2099-08-01']);
    assert.deepEqual(await taslaklar(t), []);
  });

  test('TKL-13 deneme: kartlı kalemler tek denemede; kartsız plansız; termin, gün, satın alma; maliyet yetkiye göre', async () => {
    const t = await teklifAc();
    const c = await oku(yonetici, `/siparisler/teklifler/${t.id}/termin-denemesi?gecerlilik=${GECERLILIK}`);
    assert.equal(c.statusCode, 200, c.body);
    const d = c.json<TerminDenemesiCevabi>();
    assert.deepEqual(istekler.map((i) => [i.kalemler.length, i.gecerlilik, i.istenenTermin, i.taslakId]), [[1, GECERLILIK, null, null]]);
    assert.deepEqual([d.durum, d.planSurumu, d.termin, d.terminGun, d.satinalmaGerekli, d.onayGerekli], ['hazir', null, PLAN_TERMINI, 14, true, false]);
    assert.deepEqual(d.kalemler.map((k) => [k.plansiz, k.yerlesti]), [[false, true], [true, false]]);
    // 100 malzeme + 250 işlem (ayar dahil) + 3 saat x 10 genel gider; malzeme gelişi en geç bilinen geliştir.
    assert.deepEqual([d.maliyetToplami, d.kalemler[0]?.birimMaliyet, d.genelGiderSaatBasi, d.kalemler[0]?.dokum?.length], ['380.00', '38.0000', '10.00', 3]);
    assert.equal(d.kalemler[0]?.malzemeGelisi, '2099-07-03T08:00:00+03:00');
    const fiyatli = await rolluGiris(['siparisler.oku', 'siparisler.termin-dene', 'siparisler.fiyat-oku']);
    const f = (await oku(fiyatli, `/siparisler/teklifler/${t.id}/termin-denemesi`)).json<TerminDenemesiCevabi>();
    // 3401-1 a: satış fiyatını görmek maliyet toplamını açmaz; toplam finans.maliyet-oku ile gelir.
    assert.deepEqual([f.termin, f.maliyetToplami, f.kalemler[0]?.birimMaliyet, f.kalemler[0]?.dokum, f.genelGiderSaatBasi], [PLAN_TERMINI, null, null, null, null]);
    const maliyetli = await rolluGiris(['siparisler.oku', 'siparisler.termin-dene', 'finans.maliyet-oku']);
    const ml = (await oku(maliyetli, `/siparisler/teklifler/${t.id}/termin-denemesi`)).json<TerminDenemesiCevabi>();
    assert.deepEqual([ml.termin, ml.maliyetToplami, ml.kalemler[0]?.birimMaliyet, ml.kalemler[0]?.dokum, ml.genelGiderSaatBasi], [PLAN_TERMINI, '380.00', '38.0000', null, null]);
    const fiyatsiz = await rolluGiris(['siparisler.oku', 'siparisler.termin-dene']);
    const s = (await oku(fiyatsiz, `/siparisler/teklifler/${t.id}/termin-denemesi`)).json<TerminDenemesiCevabi>();
    assert.deepEqual([s.termin, s.maliyetToplami, s.kalemler[0]?.birimMaliyet, s.kalemler[0]?.dokum], [PLAN_TERMINI, null, null, null]);
    const kartsiz = await gonder(yonetici, '/siparisler/teklifler/ekle', { firmaId: musteriId, baslik: 'Kartsız', satirlar: [{ malzemeNo: null, tanim: 'x', miktar: '1' }] });
    const k = kartsiz.json<TeklifAyrintisi>();
    const kd = (await oku(yonetici, `/siparisler/teklifler/${k.id}/termin-denemesi`)).json<TerminDenemesiCevabi>();
    assert.deepEqual([kd.durum, kd.termin, kd.kalemler[0]?.plansiz], ['hazir', null, true]);
    const kred = await gonder(yonetici, `/siparisler/teklifler/${k.id}/deneme-taslagi`, { karOrani: '20' });
    assert.equal(kred.json<{ mesaj: string }>().mesaj, DENENECEK_KALEM_YOK);
  });

  test('TKL-09 yetki: deneme ve deneme taslağı termin-dene ister (403); plan taslaklı sürüm termin-dene ister; termin onayı siparisler.termin-onayla, plan.yaz yetmez; olmayan teklif 404', async () => {
    const t = await teklifAc();
    for (const cerez of [operator, planlama.cerez]) {
      assert.equal((await oku(cerez, `/siparisler/teklifler/${t.id}/termin-denemesi`)).statusCode, 403);
      assert.equal((await gonder(cerez, `/siparisler/teklifler/${t.id}/deneme-taslagi`, { karOrani: '20' })).statusCode, 403);
    }
    assert.equal((await oku(operator, `/siparisler/teklifler/${t.id}/plan-taslaklari`)).statusCode, 403);
    const fiyatYazar = await rolluGiris(['siparisler.oku', 'siparisler.yaz', 'siparisler.fiyat-oku']);
    const r = await gonder(fiyatYazar, `/siparisler/teklifler/${t.id}/surum-ver`, { surum: t.surum, ...satisSurumu(t) });
    assert.equal(r.statusCode, 403, r.body);
    assert.equal((await gonder(fiyatYazar, `/siparisler/teklifler/${t.id}/termin-onayla`, { surum: t.surum })).statusCode, 403);
    const planci = await rolluGiris(['siparisler.oku', 'plan.yaz']);
    assert.equal((await gonder(planci, `/siparisler/teklifler/${t.id}/termin-onayla`, { surum: t.surum })).statusCode, 403);
    assert.equal(istekler.length, 0);
    assert.equal((await oku(yonetici, '/siparisler/teklifler/2147483000/termin-denemesi')).statusCode, 404);
    assert.equal((await oku(yonetici, '/siparisler/teklifler/2147483000/plan-taslaklari')).statusCode, 404);
    assert.equal((await gonder(yonetici, '/siparisler/teklifler/2147483000/deneme-taslagi', { karOrani: '20' })).statusCode, 404);
    assert.equal((await gonder(planlama.cerez, '/siparisler/teklifler/2147483000/termin-onayla', { surum: 1 })).statusCode, 404);
  });

  test('gövde: plan taslağı geçerlilik ister, termin elle girilmez; kâr yüzdedir (400)', async () => {
    const t = await teklifAc();
    await komut(t, 'surum-ver', satisSurumu(t, null, { gecerlilik: null }), 400);
    await komut(t, 'surum-ver', satisSurumu(t, null, { terminTarihi: '2099-08-01' }), 400);
    await komut(t, 'surum-ver', satisSurumu(t, null, { planTaslagi: { karOrani: '-5' } }), 400);
    assert.equal(istekler.length, 0);
  });

  test('TKL-17 (45 a, 49) arkaya ekleme: satış taslağı planda yer tutar; aynı terminle yeni sürümde yeri sabit, yeniden denenmez', async () => {
    let t = await teklifAc();
    t = await komut(t, 'surum-ver', satisSurumu(t));
    assert.deepEqual([t.durum, t.surumler[0]?.terminTarihi], ['verildi', PLAN_TERMINI]);
    let l = await taslaklar(t);
    assert.deepEqual(l.map((x) => [x.tur, x.gorunum, x.surumNo, x.termin, x.karOrani, x.maliyetToplami]), [['satis', 'satis', 1, PLAN_TERMINI, '25.00', '380.00']]);
    const ilk = l[0]!.id;
    const k = await kilitli(t);
    assert.deepEqual(k.map((x) => [x.taslakId, x.gecerlilik, x.kalemler.map((m) => m.malzemeNo), x.kilitler.map((m) => m.tezgah)]), [[ilk, GECERLILIK, [mamulNo], ['T1']]]);
    t = await komut(t, 'revizyon-iste', { not: 'Fiyat yüksek' });
    t = await komut(t, 'surum-ver', satisSurumu(t, null, { gecerlilik: '2099-07-31', planTaslagi: { karOrani: '20', istenenTermin: null } }));
    assert.equal(istekler.length, 1);
    l = await taslaklar(t);
    assert.deepEqual(l.map((x) => [x.id, x.gorunum, x.surumNo, x.gecerlilik, x.karOrani]), [[ilk, 'satis', 2, '2099-07-31', '20.00']]);
    assert.equal(t.surumler[1]?.terminTarihi, PLAN_TERMINI);
    // Fiyatı görmeyen taslağı görür, kârı ve maliyeti görmez.
    assert.deepEqual((await taslaklar(t, planlama.cerez)).map((x) => [x.gorunum, x.karOrani, x.maliyetToplami]), [['satis', null, null]]);
  });

  test('TKL-15 (48 b, 63 b) başka termin: yeniden yerleşir, eski yer kalkar; geciktiriyorsa plancı onayı bekler, bildirim gider; onaya kadar yer tutar', async () => {
    let t = await teklifAc();
    t = await komut(t, 'surum-ver', satisSurumu(t));
    const ilk = (await taslaklar(t))[0]!.id;
    geciktirir = true;
    t = await komut(t, 'surum-ver', satisSurumu(t, '2099-07-05'));
    assert.deepEqual(istekler.map((i) => [i.istenenTermin, i.taslakId]), [[null, null], ['2099-07-05', String(ilk)]]);
    // 49: yer tutan taslak motora kilitli iş olarak gider: kalem termini ve adım başına makine ile başlangıç.
    const kilitliTaslak = istekler[1]?.taslaklar.find((x) => x.id === String(ilk));
    assert.deepEqual(kilitliTaslak?.kalemler.map((k) => [k.termin, k.yerlesim]), [[PLAN_TERMINI, { [`${mamulNo}.10`]: { makineId: 'T1', baslangic: '2099-07-08T08:00:00+03:00' } }]]);
    assert.deepEqual([t.durum, t.surumler[1]?.terminTarihi], ['onay-bekliyor', '2099-07-05']);
    const l = await taslaklar(t);
    assert.deepEqual(l.map((x) => [x.gorunum, x.onayGerekli, x.gecikenSayisi]), [['onay-bekliyor', true, 1], ['kalkti', false, 0]]);
    assert.equal((await kilitli(t)).length, 1);
    const bildirim = await o().sahip.sorgu<{ baslik: string }>(
      "SELECT baslik FROM bildirim_kaydi WHERE kisi_id = $1 AND tur = 'siparisler.termin-onay-bekliyor' AND yol = $2", [planlama.id, `/siparisler/teklifler/${t.id}`]);
    assert.deepEqual(bildirim, [{ baslik: `Termin onayı bekleyen teklif: ${t.no}` }]);
    await komut(t, 'kabul', { surumNo: 2 }, 422);
    const iskonto = await gonder(yonetici, `/siparisler/teklifler/${t.id}/iskonto-onayla`, { surum: t.surum });
    assert.equal(iskonto.json<{ mesaj: string }>().mesaj, ONAYLANACAK_SURUM_YOK);
    assert.equal((await gonder(operator, `/siparisler/teklifler/${t.id}/termin-onayla`, { surum: t.surum })).statusCode, 403);
    await komut({ ...t, surum: t.surum - 1 }, 'termin-onayla', {}, 409, planlama.cerez);
    t = await komut(t, 'termin-onayla', {}, 200, planlama.cerez);
    assert.equal(t.durum, 'verildi');
    // 3478: onaylanınca bekleyen onay işi kapanır; sürümü veren (onaylayan değilse) sonucu alır.
    const yol = `/siparisler/teklifler/${t.id}`;
    assert.equal((await o().sahip.tek<{ n: number }>(
      "SELECT count(*)::int AS n FROM bildirim_kaydi WHERE tur = 'siparisler.termin-onay-bekliyor' AND yol = $1 AND okundu IS NULL", [yol]))?.n, 0);
    const veren = (await o().sahip.tek<{ id: number }>('SELECT olusturan_id AS id FROM siparisler_teklif_surumu WHERE teklif_id = $1 ORDER BY surum_no DESC LIMIT 1', [t.id]))?.id;
    assert.deepEqual(await o().sahip.sorgu<{ kisi_id: number }>("SELECT kisi_id FROM bildirim_kaydi WHERE tur = 'siparisler.termin-onaylandi' AND yol = $1", [yol]),
      veren === planlama.id ? [] : [{ kisi_id: veren }]);
    const onayli = (await taslaklar(t))[0]!;
    assert.deepEqual([onayli.gorunum, onayli.onaylayan?.startsWith('Deneme tdeneme-'), onayli.onayAni !== null], ['satis', true, true]);
    await komut(t, 'termin-onayla', {}, 422, planlama.cerez);
  });

  test('SIP-EP-1 (4686): termin onayı e-postası onaylanacak tarihi, istenen termini yazar', async () => {
    const eski = { ...process.env };
    const posta = { TMIV2_POSTA_SUNUCUSU: '127.0.0.1:1', TMIV2_POSTA_ALAN_ADI: 'ornek.local', TMIV2_POSTA_GONDEREN: 'mes@ornek.local', TMIV2_POSTA_GUVENLIK: 'yok' };
    const TUR = 'siparisler.termin-onay-bekliyor';
    Object.assign(process.env, posta);
    await o().sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('bildirim.eposta-kipi', '\"kurum-ici\"', $1)", [yoneticiId]);
    await o().sahip.sorgu("INSERT INTO bildirim_eposta_tetikleyici (tur, eposta, zaman, degistiren_kisi_id) VALUES ($2, true, 'hemen', $1)", [yoneticiId, TUR]);
    try {
      geciktirir = true;
      let t = await teklifAc();
      t = await komut(t, 'surum-ver', satisSurumu(t, '2099-07-05'));
      assert.equal(t.durum, 'onay-bekliyor');
      const l = await o().sahip.sorgu<{ baslik: string; no: string; sonTarih: string }>(
        `SELECT baslik, kayit_no AS no, ayrinti->>'sonTarih' AS "sonTarih" FROM bildirim_eposta_kuyrugu WHERE tur = $1 AND kisi_id = $2`, [TUR, planlama.id]);
      assert.deepEqual(l, [{ baslik: 'Satış teklifi termin onayı bekliyor', no: t.no, sonTarih: '2099-07-05' }]);
    } finally {
      for (const d of Object.keys(posta)) { if (eski[d] === undefined) delete process.env[d]; else process.env[d] = eski[d]; }
      await o().sahip.sorgu("DELETE FROM ayar WHERE anahtar = 'bildirim.eposta-kipi'");
      await o().sahip.sorgu('DELETE FROM bildirim_eposta_tetikleyici WHERE tur = $1', [TUR]);
    }
  });

  test('3301 yerleşim: istenen terminle arkaya ekleme onay istemez ve saklanır; yalnız yerleşim değişince yeniden denenir; geriye termin ister', async () => {
    let t = await teklifAc();
    geciktirir = true;
    t = await komut(t, 'surum-ver', satisSurumu(t, null, { planTaslagi: { karOrani: '25', istenenTermin: '2099-07-05', yerlesim: 'arkaya' } }));
    // Plan istenen termine yetişmiyor (plan termini 2099-07-14): sürüme ve müşteriye planın tarihi gider (Risk 3301 K-ek).
    assert.deepEqual([t.durum, t.surumler[0]?.terminTarihi], ['verildi', '2099-07-14']);
    assert.deepEqual(istekler.map((i) => [i.istenenTermin, i.yerlesim]), [['2099-07-05', 'arkaya']]);
    let l = await taslaklar(t);
    assert.deepEqual(l.map((x) => [x.gorunum, x.yerlesim, x.onayGerekli]), [['satis', 'arkaya', false]]);
    t = await komut(t, 'revizyon-iste', { not: 'Fiyat yüksek' });
    t = await komut(t, 'surum-ver', satisSurumu(t, null, { planTaslagi: { karOrani: '20', istenenTermin: '2099-07-05', yerlesim: 'arkaya' } }));
    assert.equal(istekler.length, 1);
    t = await komut(t, 'revizyon-iste', { not: 'Termine göre yerleştir' });
    t = await komut(t, 'surum-ver', satisSurumu(t, null, { planTaslagi: { karOrani: '20', istenenTermin: '2099-07-05', yerlesim: 'geriye' } }));
    assert.deepEqual(istekler.map((i) => i.yerlesim), ['arkaya', 'geriye']);
    assert.equal(t.durum, 'onay-bekliyor');
    l = await taslaklar(t);
    assert.deepEqual(l.map((x) => [x.gorunum, x.yerlesim]), [['onay-bekliyor', 'geriye'], ['kalkti', 'arkaya']]);
    const bos = await oku(yonetici, `/siparisler/teklifler/${t.id}/termin-denemesi?yerlesim=geriye`);
    assert.equal(bos.statusCode, 400);
    const deneme = (await oku(yonetici, `/siparisler/teklifler/${t.id}/termin-denemesi?istenenTermin=2099-07-05&yerlesim=arkaya`)).json<TerminDenemesiCevabi>();
    assert.deepEqual([deneme.yerlesim, deneme.onayGerekli, deneme.yetisir, deneme.termin], ['arkaya', false, false, '2099-07-14']);
  });

  test('3326 seçilen günde başlat: başlangıç günü motora gider ve saklanır; termin planınkidir, onay doğmaz; yalnız gün değişince yeniden denenir', async () => {
    let t = await teklifAc();
    geciktirir = true;
    assert.equal((await oku(yonetici, `/siparisler/teklifler/${t.id}/termin-denemesi?yerlesim=baslat`)).statusCode, 400);
    const d = (await oku(yonetici, `/siparisler/teklifler/${t.id}/termin-denemesi?yerlesim=baslat&baslangic=2099-07-02`)).json<TerminDenemesiCevabi>();
    assert.deepEqual([d.yerlesim, d.baslangic, d.termin, d.onayGerekli], ['baslat', '2099-07-02', '2099-07-14', false]);
    assert.deepEqual(istekler.map((i) => [i.yerlesim, i.baslangic]), [['baslat', '2099-07-02']]);
    t = await komut(t, 'surum-ver', satisSurumu(t, null, { planTaslagi: { karOrani: '25', istenenTermin: null, yerlesim: 'baslat', baslangic: '2099-07-02' } }));
    assert.deepEqual([t.durum, t.surumler[0]?.terminTarihi], ['verildi', '2099-07-14']);
    let l = await taslaklar(t);
    assert.deepEqual(l.map((x) => [x.gorunum, x.yerlesim, x.baslangic]), [['satis', 'baslat', '2099-07-02']]);
    t = await komut(t, 'revizyon-iste', { not: 'Fiyat yüksek' });
    t = await komut(t, 'surum-ver', satisSurumu(t, null, { planTaslagi: { karOrani: '20', istenenTermin: null, yerlesim: 'baslat', baslangic: '2099-07-02' } }));
    assert.equal(istekler.length, 2);
    t = await komut(t, 'revizyon-iste', { not: 'Bir gün sonra başlasın' });
    t = await komut(t, 'surum-ver', satisSurumu(t, null, { planTaslagi: { karOrani: '20', istenenTermin: null, yerlesim: 'baslat', baslangic: '2099-07-03' } }));
    assert.equal(istekler.length, 3);
    l = await taslaklar(t);
    assert.deepEqual(l.map((x) => [x.gorunum, x.baslangic]), [['satis', '2099-07-03'], ['kalkti', '2099-07-02']]);
    // Öteki yerleşimde başlangıç günü yok sayılır.
    const arka = (await oku(yonetici, `/siparisler/teklifler/${t.id}/termin-denemesi?yerlesim=arkaya&baslangic=2099-07-02`)).json<TerminDenemesiCevabi>();
    assert.equal(arka.baslangic, null);
  });

  test('TKL-15 iskonto ve termin onayı birlikte: ikisi de verilmeden teklif müşteriye gitmez', async () => {
    // 3478: iskonto onay işi planlamacıya da düşsün diye bu testte ona iskonto onayı verilir.
    await o().sahip.sorgu("INSERT INTO kisi_islemi (kisi_id, islem, veren_id) VALUES ($1, 'siparisler.iskonto-onayla', $1)", [planlama.id]);
    let t = await teklifAc();
    geciktirir = true;
    t = await komut(t, 'surum-ver', satisSurumu(t, '2099-07-05', { iskontoOrani: '15' }));
    assert.equal(t.durum, 'onay-bekliyor');
    t = await komut(t, 'iskonto-onayla', {});
    assert.equal(t.durum, 'onay-bekliyor');
    t = await komut(t, 'termin-onayla', {}, 200, planlama.cerez);
    assert.equal(t.durum, 'verildi');
    // 3478: iskonto onayında bekleyen iş kapanır; sürümü veren kararı kendisi verdiyse sonucu almaz, termini başkası onaylayınca alır.
    const yol = `/siparisler/teklifler/${t.id}`;
    const veren = (await o().sahip.tek<{ id: number }>('SELECT olusturan_id AS id FROM siparisler_teklif_surumu WHERE teklif_id = $1 ORDER BY surum_no DESC LIMIT 1', [t.id]))?.id;
    const bildirim = (tur: string) => o().sahip.sorgu<{ kisi_id: number; acik: boolean }>(
      'SELECT kisi_id, okundu IS NULL AS acik FROM bildirim_kaydi WHERE NOT kendi_gonderdi AND tur = $1 AND yol = $2 ORDER BY kisi_id', [tur, yol]);
    assert.deepEqual(await bildirim('siparisler.iskonto-onay-bekliyor'), [{ kisi_id: planlama.id, acik: false }], 'iskonto onay işi kapandı');
    assert.deepEqual([(await onayKarari(o().sahip, 'siparisler.iskonto-onay-bekliyor', t.id))?.[0], await onayKarari(o().sahip, 'siparisler.termin-onay-bekliyor', t.id)], ['onaylandi', ['onaylandi', planlama.id, null]]);
    assert.deepEqual(await bildirim('siparisler.iskonto-onaylandi'), [], 'kararı veren sürümü verdiyse sonuç gitmez');
    assert.deepEqual((await bildirim('siparisler.termin-onaylandi')).map((b) => b.kisi_id), [veren]);
    await o().sahip.sorgu("DELETE FROM kisi_islemi WHERE kisi_id = $1 AND islem = 'siparisler.iskonto-onayla'", [planlama.id]);
    let u = await teklifAc();
    u = await komut(u, 'surum-ver', satisSurumu(u, '2099-07-05', { iskontoOrani: '15' }));
    u = await komut(u, 'termin-onayla', {}, 200, planlama.cerez);
    assert.equal(u.durum, 'onay-bekliyor');
    u = await komut(u, 'iskonto-onayla', {});
    assert.equal(u.durum, 'verildi');
  });

  test('TKL-26 tutar ve termin onayı birlikte aranır; termini onaya düşmüş teklifte yalnız son ve kabul edilen sürüm e-postayla gider', async () => {
    const sinir = async (deger: number | null) => assert.equal((await gonder(yonetici, '/ayarlar/siparisler.teklif-onay-siniri/degistir', { deger })).statusCode, 200);
    const engel = async (t: TeklifAyrintisi, surumNo: number) =>
      (await oku(yonetici, `/siparisler/teklifler/${t.id}/eposta?surumNo=${surumNo}`)).json<{ engel: string | null }>().engel;
    let t = await teklifAc();
    geciktirir = true;
    await sinir(1);
    t = await komut(t, 'surum-ver', satisSurumu(t, '2099-07-05'));
    await sinir(null);
    assert.deepEqual([t.durum, t.surumler[0]?.onay?.gerekir, t.surumler[0]?.onay?.tutar?.sinir], ['onay-bekliyor', true, '1.00']);
    t = await komut(t, 'iskonto-onayla', {});
    assert.deepEqual([t.durum, await engel(t, 1)], ['onay-bekliyor', SURUM_ONAYSIZ_GITMEZ]);
    t = await komut(t, 'surum-ver', { fiyatlar: t.surumler[0]?.fiyatlar.map((f) => ({ satirId: f.satirId, birimFiyat: f.birimFiyat })), iskontoOrani: '0' });
    assert.equal(t.durum, 'verildi');
    assert.equal(await engel(t, 1), ESKI_SURUM_TERMINI_BILINMIYOR);
    assert.ok(![SURUM_ONAYSIZ_GITMEZ, ESKI_SURUM_TERMINI_BILINMIYOR].includes(await engel(t, 2) ?? ''));
  });

  test('TKL-22 (273) termin dört göz açıkken sürümü veren kendi terminini onaylayamaz (422); başka yetkili onaylar; kapalıyken veren de onaylar', async () => {
    const ayarla = async (deger: boolean) => {
      const c = await gonder(yonetici, '/ayarlar/siparisler.termin-dort-goz/degistir', { deger });
      assert.equal(c.statusCode, 200, c.body);
    };
    geciktirir = true;
    let t = await teklifAc();
    t = await komut(t, 'surum-ver', satisSurumu(t, '2099-07-05'));
    t = await komut(t, 'termin-onayla', {});
    assert.equal(t.durum, 'verildi');

    await ayarla(true);
    try {
      let u = await teklifAc();
      u = await komut(u, 'surum-ver', satisSurumu(u, '2099-07-05'));
      assert.equal(u.durum, 'onay-bekliyor');
      const ret = await gonder(yonetici, `/siparisler/teklifler/${u.id}/termin-onayla`, { surum: u.surum });
      assert.equal(ret.statusCode, 422, ret.body);
      assert.match(ret.body, /Dört göz kuralı açık: kendi verdiğiniz sürümün terminini/);
      assert.equal((await oku(yonetici, `/siparisler/teklifler/${u.id}`)).json<TeklifAyrintisi>().durum, 'onay-bekliyor');
      u = await komut(u, 'termin-onayla', {}, 200, planlama.cerez);
      assert.equal(u.durum, 'verildi');
    } finally {
      await ayarla(false);
    }
  });

  test('TKL-17 (49) geçerlilik geçince yer kalkar, "satış denemesi" olarak kalır; elle sürüm ve red yeri kaldırır; deneme taslağı yer tutmaz', async () => {
    let t = await teklifAc();
    t = await komut(t, 'surum-ver', satisSurumu(t));
    await o().sahip.sorgu("UPDATE siparisler_teklif_plan_taslagi SET gecerlilik = current_date - 1 WHERE teklif_id = $1", [t.id]);
    assert.deepEqual((await taslaklar(t)).map((x) => x.gorunum), ['satis-deneme']);
    assert.deepEqual(await kilitli(t), []);
    // Geçmiş taslak aynı terminle de yeniden denenir; eskisi satış denemesi olarak kalır.
    t = await komut(t, 'surum-ver', satisSurumu(t));
    assert.equal(istekler.length, 2);
    assert.deepEqual((await taslaklar(t)).map((x) => x.gorunum), ['satis', 'satis-deneme']);
    t = await komut(t, 'surum-ver', { fiyatlar: fiyatlar(t), terminTarihi: '2099-08-01' });
    assert.deepEqual((await taslaklar(t)).map((x) => x.gorunum), ['kalkti', 'satis-deneme']);
    t = await komut(t, 'surum-ver', satisSurumu(t));
    assert.equal((await kilitli(t)).length, 1);
    t = await komut(t, 'reddet', { not: 'Müşteri vazgeçti' });
    assert.deepEqual(await kilitli(t), []);
    const d = await gonder(yonetici, `/siparisler/teklifler/${t.id}/deneme-taslagi`, { karOrani: '30', istenenTermin: '2099-07-20' });
    assert.equal(d.statusCode, 200, d.body);
    assert.deepEqual(d.json<PlanTaslaklariCevabi>().taslaklar.map((x) => [x.tur, x.gorunum, x.karOrani]).slice(0, 1), [['deneme', 'deneme', '30.00']]);
    assert.deepEqual(await kilitli(t), []);
  });

  test('plan taslağı veritabanında da tutarlıdır: deneme yer tutmaz, teklif başına tek yer, bekleyen onaysızdır', async () => {
    const t = await teklifAc(false);
    await komut(t, 'surum-ver', satisSurumu(t));
    const ekle = (tur: string, durum: string, surum: string, ek = '') => o().sahip.sorgu(
      `INSERT INTO siparisler_teklif_plan_taslagi (teklif_id, surum_id, tur, durum, gecerlilik, kar_orani, kalemler, kayanlar, kilitler, olusturan_id${ek ? ', onay_gerekli' : ''})
       VALUES ($1, ${surum}, $2, $3, '2099-06-30', 10, '[]', '[]', '[]', $4${ek})`, [t.id, tur, durum, yoneticiId]);
    const surum = `(SELECT id FROM siparisler_teklif_surumu WHERE teklif_id = ${t.id} LIMIT 1)`;
    await assert.rejects(ekle('deneme', 'kalkti', 'NULL'), (h: { constraint?: string }) => h.constraint === 'siparisler_teklif_plan_taslagi_deneme');
    await assert.rejects(ekle('satis', 'aktif', surum), (h: { constraint?: string }) => h.constraint === 'siparisler_teklif_plan_taslagi_tek_yer');
    await assert.rejects(ekle('satis', 'onay-bekliyor', surum), (h: { constraint?: string }) => h.constraint === 'siparisler_teklif_plan_taslagi_bekleyen');
    // 3326: başlangıç günü yalnız ve her zaman "seçilen günde başlat"ta.
    const yerlesim = (y: string, bas: string) => o().sahip.sorgu(
      `INSERT INTO siparisler_teklif_plan_taslagi (teklif_id, tur, durum, gecerlilik, kar_orani, kalemler, kayanlar, kilitler, olusturan_id, yerlesim, baslangic)
       VALUES ($1, 'deneme', 'aktif', '2099-06-30', 10, '[]', '[]', '[]', $2, $3, ${bas})`, [t.id, yoneticiId, y]);
    const kisit = (h: { constraint?: string }) => h.constraint === 'siparisler_teklif_plan_taslagi_yerlesim';
    await assert.rejects(yerlesim('baslat', 'NULL'), kisit);
    await assert.rejects(yerlesim('arkaya', "'2099-07-01'"), kisit);
    await assert.rejects(o().sahip.sorgu(
      `INSERT INTO siparisler_teklif_plan_taslagi (teklif_id, tur, durum, gecerlilik, kar_orani, kalemler, kayanlar, kilitler, olusturan_id, baslangic)
       VALUES ($1, 'deneme', 'aktif', '2099-06-30', 10, '[]', '[]', '[]', $2, '2099-07-01')`, [t.id, yoneticiId]), kisit);
    await yerlesim('baslat', "'2099-07-01'");
  });
  test('65 a satış rolü: teklifi dener, termin ve maliyet toplamını görür, dökümü görmez; plan taslaklı sürüm verir; müdür dökümü görür', async () => {
    const satis = await girisYap('satis');
    let t = await teklifAc();
    const d = (await oku(satis.cerez, `/siparisler/teklifler/${t.id}/termin-denemesi`)).json<TerminDenemesiCevabi>();
    // 3401-1 a: satış satış fiyatını ve tutarı görür; maliyet toplamı, birim maliyet ve kâr oranı finans.maliyet-oku ister.
    assert.deepEqual([d.termin, d.maliyetToplami, d.kalemler[0]?.birimMaliyet, d.kalemler[0]?.dokum, d.genelGiderSaatBasi], [PLAN_TERMINI, null, null, null, null]);
    t = await komut(t, 'surum-ver', satisSurumu(t), 200, satis.cerez);
    assert.deepEqual([t.durum, t.surumler[0]?.toplam !== null], ['verildi', true]);
    assert.deepEqual((await taslaklar(t, satis.cerez)).map((x) => [x.gorunum, x.karOrani, x.maliyetToplami]), [['satis', null, null]]);
    // 272 1a: satış termin onayı yetkilisidir; onay bekleyen termin yoksa ret geçiştendir (422), yetkiden değil.
    assert.equal((await gonder(satis.cerez, `/siparisler/teklifler/${t.id}/termin-onayla`, { surum: t.surum })).statusCode, 422);
    assert.equal((await oku(satis.cerez, '/musteri-tedarikci/firmalar/secim')).statusCode, 200);
    const mudur = await girisYap('mudur');
    const md = (await oku(mudur.cerez, `/siparisler/teklifler/${t.id}/termin-denemesi`)).json<TerminDenemesiCevabi>();
    assert.deepEqual([md.kalemler[0]?.dokum?.length, md.maliyetToplami, md.kalemler[0]?.birimMaliyet], [3, '380.00', '38.0000']);
    assert.deepEqual((await taslaklar(t, mudur.cerez)).map((x) => [x.karOrani, x.maliyetToplami]), [['25.00', '380.00']]);
  });

  // 3401-1 a: maliyet toplamı, birim maliyet ve kâr oranı yalnız finans.maliyet-oku ile gelir; satış fiyatı ve tutar fiyat-oku ile. Her alan için
  // yetkisizde null ve yetkilide dolu, dört uçta (termin ve adet denemesi, deneme taslağı, plan ve satış taslakları).
  test('3401-1 a: kâr ve maliyet dört uçta yalnız finans.maliyet-oku; satış fiyatı ve tutar fiyat-oku ile ayrı gelir', async () => {
    const satis = await girisYap('satis');
    const muhasebe = await girisYap('muhasebe_finans');
    const mudur = await girisYap('mudur');
    const sadeceFiyat = await rolluGiris(['siparisler.oku', 'siparisler.termin-dene', 'siparisler.fiyat-oku']);
    const sadeceMaliyet = await rolluGiris(['siparisler.oku', 'siparisler.termin-dene', 'finans.maliyet-oku']);
    let t = await teklifAc();
    t = await komut(t, 'surum-ver', satisSurumu(t));
    // Adet denemesi: birim maliyet ve toplam maliyet.
    const adet = async (cerez: string) => (await oku(cerez, `/siparisler/teklifler/${t.id}/adet-denemesi`)).json<AdetDenemesiCevabi>().satirlar[1];
    for (const cerez of [satis.cerez, sadeceFiyat]) assert.deepEqual([(await adet(cerez))?.maliyetToplami, (await adet(cerez))?.kalemler[0]?.birimMaliyet], [null, null]);
    for (const cerez of [sadeceMaliyet, mudur.cerez]) assert.deepEqual([(await adet(cerez))?.maliyetToplami, (await adet(cerez))?.kalemler[0]?.birimMaliyet], ['380.00', '38.0000']);
    // Termin denemesi: toplam ve kalem maliyeti.
    const termin = async (cerez: string) => (await oku(cerez, `/siparisler/teklifler/${t.id}/termin-denemesi`)).json<TerminDenemesiCevabi>();
    for (const cerez of [satis.cerez, sadeceFiyat]) assert.deepEqual([(await termin(cerez)).maliyetToplami, (await termin(cerez)).kalemler[0]?.toplamMaliyet], [null, null]);
    for (const cerez of [sadeceMaliyet, mudur.cerez]) assert.deepEqual([(await termin(cerez)).maliyetToplami, (await termin(cerez)).kalemler[0]?.toplamMaliyet], ['380.00', '380.00']);
    // Plan taslakları (okuma) ve deneme taslağı (yazma cevabı): kâr oranı ve maliyet toplamı.
    const planTaslak = async (cerez: string) => (await taslaklar(t, cerez)).map((x) => [x.karOrani, x.maliyetToplami]);
    for (const cerez of [satis.cerez, sadeceFiyat, planlama.cerez]) assert.deepEqual(await planTaslak(cerez), [[null, null]]);
    for (const cerez of [sadeceMaliyet, mudur.cerez, muhasebe.cerez]) {
      const c = await oku(cerez, `/siparisler/teklifler/${t.id}/plan-taslaklari`);
      if (c.statusCode === 200) assert.deepEqual(c.json<PlanTaslaklariCevabi>().taslaklar.map((x) => [x.karOrani, x.maliyetToplami]), [['25.00', '380.00']]);
    }
    assert.deepEqual(await planTaslak(mudur.cerez), [['25.00', '380.00']]);
    const denemeTaslagi = async (cerez: string) => (await gonder(cerez, `/siparisler/teklifler/${t.id}/deneme-taslagi`, { karOrani: '30', gecerlilik: GECERLILIK })).json<PlanTaslaklariCevabi>().taslaklar.find((x) => x.tur === 'deneme');
    const sd = await denemeTaslagi(satis.cerez);
    assert.deepEqual([sd?.karOrani, sd?.maliyetToplami], [null, null]);
    const md = await denemeTaslagi(mudur.cerez);
    assert.deepEqual([md?.karOrani, md?.maliyetToplami], ['30.00', '380.00']);
    // Satış taslakları: kâr finans.maliyet-oku, tutar fiyat-oku; ikisi birbirini açmaz.
    const atolye = async (cerez: string) => {
      const c = await oku(cerez, '/siparisler/satis-taslaklari');
      assert.equal(c.statusCode, 200, c.body);
      const x = c.json<AtolyeTaslaklariCevabi>().taslaklar.find((y) => y.teklifId === t.id);
      return [x?.karOrani, x?.tutar];
    };
    assert.deepEqual(await atolye(satis.cerez), [null, '75.00']);
    assert.deepEqual(await atolye(sadeceFiyat), [null, '75.00']);
    assert.deepEqual(await atolye(sadeceMaliyet), ['25.00', null]);
    assert.deepEqual(await atolye(mudur.cerez), ['25.00', '75.00']);
    assert.deepEqual(await atolye(planlama.cerez), [null, null]);
    // Satışın gördüğü sürümde satış fiyatı ve tutar dolu kalır (3401-2 a).
    const sv = (await oku(satis.cerez, `/siparisler/teklifler/${t.id}`)).json<TeklifAyrintisi>();
    assert.deepEqual([sv.surumler[0]?.toplam, sv.surumler[0]?.fiyatlar[0]?.birimFiyat], ['75.00', '5.0000']);
  });

  // 3401-1 a (Risk N2): kârı görmeyen satış formdaki varsayılan kârı gönderir; yeni sürümde son satış taslağının kârı ezilmez.
  test('3401-1 a: kârı görmeyenin verdiği sürüm müdürün kâr oranını ezmez (yer sabit de, yeniden yerleşimde de)', async () => {
    const satis = await girisYap('satis');
    const mudur = await girisYap('mudur');
    const sonKar = async (id: number) => (await ortam!.sahip.tek<{ kar_orani: string }>(
      "SELECT kar_orani FROM siparisler_teklif_plan_taslagi WHERE teklif_id = $1 AND tur = 'satis' ORDER BY id DESC LIMIT 1", [id],
    ))?.kar_orani;
    let t = await teklifAc();
    t = await komut(t, 'surum-ver', satisSurumu(t, null, { planTaslagi: { karOrani: '40', istenenTermin: null } }), 200, mudur.cerez);
    assert.equal(await sonKar(t.id), '40.00');
    t = await komut(t, 'surum-ver', satisSurumu(t), 200, satis.cerez);
    assert.equal(await sonKar(t.id), '40.00');
    t = await komut(t, 'surum-ver', satisSurumu(t, '2099-07-05'), 200, satis.cerez);
    assert.equal(await sonKar(t.id), '40.00');
    t = await komut(t, 'surum-ver', satisSurumu(t, null, { planTaslagi: { karOrani: '30', istenenTermin: null } }), 200, mudur.cerez);
    assert.equal(await sonKar(t.id), '30.00');
  });

  test('TKL-19 plan şeridi: motorun plan verisi geçer; sipariş emir noyla, satış taslağı teklif noyla, bu teklif adıyla; motor vermezse null', async () => {
    let a = await teklifAc(false);
    a = await komut(a, 'surum-ver', satisSurumu(a));
    const b = await teklifAc(false);
    assert.equal((await oku(yonetici, `/siparisler/teklifler/${b.id}/termin-denemesi`)).json<TerminDenemesiCevabi>().plan, null);
    planVer = true;
    const d = (await oku(yonetici, `/siparisler/teklifler/${b.id}/termin-denemesi`)).json<TerminDenemesiCevabi>();
    assert.deepEqual([d.plan?.hatlar.map((h) => h.ad), d.plan?.kapaliGunler], [['Tezgah 1'], ['2099-07-05']]);
    const bloklar = d.plan?.bloklar ?? [];
    assert.deepEqual(bloklar.filter((x) => x.tur !== 'satis-taslagi').map((x) => [x.tur, x.etiket, x.kalem]), [['siparis', 'S-DENEME', null], ['teklif', 'Bu teklif', 1]]);
    assert.ok(bloklar.some((x) => x.tur === 'satis-taslagi' && x.etiket === a.no), 'yer tutan taslak teklif noyla');
    assert.ok(bloklar.every((x) => x.tur !== 'satis-taslagi' || x.etiket.startsWith('TK-')), 'taslak kimliği sızmaz');
  });

  test('TKL-20 adet değişirse: yarım, aynı, iki ve dört kat arkaya eklenerek ayrı denenir; aynı adet tekrarlanmaz; maliyet yetkiye göre; motor yoksa cozucu-yok', async () => {
    const t = await teklifAc();
    const c = await oku(yonetici, `/siparisler/teklifler/${t.id}/adet-denemesi?gecerlilik=${GECERLILIK}`);
    assert.equal(c.statusCode, 200, c.body);
    const a = c.json<AdetDenemesiCevabi>();
    assert.deepEqual(istekler.map((i) => [i.kalemler.map((k) => k.adet), i.istenenTermin, i.gecerlilik]), [[[5], null, GECERLILIK], [[10], null, GECERLILIK], [[20], null, GECERLILIK], [[40], null, GECERLILIK]]);
    assert.deepEqual(a.satirlar.map((x) => [x.carpan, x.kalemler.map((k) => k.adet), x.termin]), [
      ['0.5', ['5.000'], PLAN_TERMINI], ['1', ['10.000'], PLAN_TERMINI], ['2', ['20.000'], PLAN_TERMINI], ['4', ['40.000'], PLAN_TERMINI],
    ]);
    // Sahte motor her adette aynı tutarı verir: birim maliyet adetle düşer (380 / adet).
    assert.deepEqual(a.satirlar.map((x) => x.kalemler[0]?.birimMaliyet), ['76.0000', '38.0000', '19.0000', '9.5000']);
    const tek = await gonder(yonetici, '/siparisler/teklifler/ekle', { firmaId: musteriId, baslik: 'Tek adet', satirlar: [{ malzemeNo: mamulNo, tanim: 'Tek parça', miktar: '1' }] });
    const tekId = tek.json<TeklifAyrintisi>().id;
    assert.deepEqual((await oku(yonetici, `/siparisler/teklifler/${tekId}/adet-denemesi`)).json<AdetDenemesiCevabi>().satirlar.map((x) => x.carpan), ['1', '2', '4']);
    const maliyetsiz = await rolluGiris(['siparisler.oku', 'siparisler.termin-dene']);
    const m = (await oku(maliyetsiz, `/siparisler/teklifler/${t.id}/adet-denemesi`)).json<AdetDenemesiCevabi>();
    assert.deepEqual([m.satirlar[1]?.termin, m.satirlar[1]?.maliyetToplami, m.satirlar[1]?.kalemler[0]?.birimMaliyet], [PLAN_TERMINI, null, null]);
    assert.equal((await oku(planlama.cerez, `/siparisler/teklifler/${t.id}/adet-denemesi`)).statusCode, 403);
    teklifDenemeCozucusu(null);
    assert.deepEqual((await oku(yonetici, `/siparisler/teklifler/${t.id}/adet-denemesi`)).json<AdetDenemesiCevabi>(), { durum: 'cozucu-yok', satirlar: [], genelGiderGizli: false });
  });

  test('TKL-21 atölyedeki satış taslakları: yer tutan, onay bekleyen ve son 30 günde süresi dolan; kalkan ve eskisi yok; tutar ve kâr fiyat görene', async () => {
    const atolye = async (cerez = yonetici) => {
      const c = await oku(cerez, '/siparisler/satis-taslaklari');
      assert.equal(c.statusCode, 200, c.body);
      return c.json<AtolyeTaslaklariCevabi>().taslaklar;
    };
    let a = await teklifAc();
    a = await komut(a, 'surum-ver', satisSurumu(a));
    const sat = (await atolye()).find((x) => x.teklifId === a.id);
    // 5 TL x (10 + 5) adet, iskontosuz.
    assert.deepEqual([sat?.teklifNo, sat?.firmaAd, sat?.gorunum, sat?.kalemler, sat?.termin, sat?.karOrani, sat?.tutar], [
      a.no, 'Deneme Firma TDN', 'satis', [{ tanim: 'Deneme parça A', adet: '10.000' }, { tanim: 'Kartı açılmamış parça', adet: '5.000' }], PLAN_TERMINI, '25.00', '75.00',
    ]);
    const fiyatsiz = (await atolye(planlama.cerez)).find((x) => x.teklifId === a.id);
    assert.deepEqual([fiyatsiz?.teklifNo, fiyatsiz?.karOrani, fiyatsiz?.tutar], [a.no, null, null]);
    await o().sahip.sorgu('UPDATE siparisler_teklif_plan_taslagi SET gecerlilik = current_date - 10 WHERE teklif_id = $1', [a.id]);
    assert.equal((await atolye()).find((x) => x.teklifId === a.id)?.gorunum, 'satis-deneme');
    await o().sahip.sorgu('UPDATE siparisler_teklif_plan_taslagi SET gecerlilik = current_date - 31 WHERE teklif_id = $1', [a.id]);
    assert.equal((await atolye()).find((x) => x.teklifId === a.id), undefined);
    let b = await teklifAc(false);
    b = await komut(b, 'surum-ver', satisSurumu(b));
    b = await komut(b, 'surum-ver', { fiyatlar: fiyatlar(b), terminTarihi: '2099-08-01' });
    assert.equal((await atolye()).find((x) => x.teklifId === b.id), undefined, 'kalkan taslak listede yok');
    assert.equal((await oku(operator, '/siparisler/satis-taslaklari')).statusCode, 403);
  });
  test('3419 a: taslak teklif deneme taslağıyla silinir; arşivlenen teklif plandaki yerini bırakır, deneme almaz; çıkınca yeniden denenir', async () => {
    const t = await teklifAc();
    const d = await gonder(yonetici, `/siparisler/teklifler/${t.id}/deneme-taslagi`, { karOrani: '30', istenenTermin: '2099-07-20' });
    assert.equal(d.statusCode, 200, d.body);
    const sil = await gonder(yonetici, `/siparisler/teklifler/${t.id}/sil`, { surum: t.surum });
    assert.equal(sil.statusCode, 200, sil.body);
    assert.equal((await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM siparisler_teklif_plan_taslagi WHERE teklif_id = $1', [t.id]))?.n, 0);
    const ek = await o().sahip.tek<{ taslak: number }>(
      "SELECT (govde->'_ek'->0->>'taslak')::int AS taslak FROM denetim_kaydi WHERE yol = '/siparisler/teklifler/:id/sil' AND parametre->>'id' = $1", [String(t.id)]);
    assert.equal(ek?.taslak, 1);

    let u = await teklifAc();
    u = await komut(u, 'surum-ver', satisSurumu(u));
    assert.equal((await kilitli(u)).length, 1);
    u = await komut(u, 'arsivle', { neden: 'deneme' });
    assert.deepEqual(await kilitli(u), []);
    assert.equal((await gonder(yonetici, `/siparisler/teklifler/${u.id}/deneme-taslagi`, { karOrani: '30' })).statusCode, 422);
    u = await komut(u, 'arsivden-cikar', {});
    assert.deepEqual(await kilitli(u), []);
    u = await komut(u, 'surum-ver', satisSurumu(u));
    assert.equal((await kilitli(u)).length, 1);
  });
  test('3419 a (K3): termin onayı bekleyen teklif arşivlenince bildirim kapanır, termin onaylanamaz', async () => {
    let t = await teklifAc();
    t = await komut(t, 'surum-ver', satisSurumu(t));
    geciktirir = true;
    t = await komut(t, 'surum-ver', satisSurumu(t, '2099-07-05'));
    assert.equal(t.durum, 'onay-bekliyor');
    const acik = async () => (await o().sahip.tek<{ n: number }>(
      "SELECT count(*)::int AS n FROM bildirim_kaydi WHERE kisi_id = $1 AND tur = 'siparisler.termin-onay-bekliyor' AND yol = $2 AND okundu IS NULL",
      [planlama.id, `/siparisler/teklifler/${t.id}`]))?.n;
    assert.equal(await acik(), 1);
    t = await komut(t, 'arsivle', { neden: 'diger' });
    assert.equal(await acik(), 0);
    assert.equal((await onayKarari(o().sahip, 'siparisler.termin-onay-bekliyor', t.id))?.[0], 'geri-cekildi');
    await komut(t, 'termin-onayla', {}, 422, planlama.cerez);
  });
});
