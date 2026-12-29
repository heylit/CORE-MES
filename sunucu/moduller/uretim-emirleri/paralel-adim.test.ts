import assert from 'node:assert/strict';
import { OPERATOR_UYARILARI } from '#paylasilan/sozlesme/operator-uyarilari.ts';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { adimliEmirCevabi, asimlarCevabi, emirCevabi, katilimCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { AdimliEmirAyrintisi, AsimlarCevabi, Emir } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { acikEmir, baslatmaDenetle, emirBaslat, emirBitir, emirDevam, emirDilimi, emirDuraklat, emirSayim, geridekiOnculler, katil, kararliSayimiSonuclandir, uretimEmriAc } from './disari.ts';
import type { BaslatmaKarti, IsEmriGirdisi } from './disari.ts';
import { hazirlikCozucusuKaydet, operasyonaOzguCozuculeriKaldir } from './hazirlik.ts';
import type { HazirlikCozucusu } from './hazirlik.ts';
import { ADIM_ACIK_DEGIL, ADIM_BASLAMIS, ADIM_SECILMELI, IS_EMRI_YOK, MAKINE_DOLU } from './kurallar.ts';

const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T }

describe('uretim-emirleri paralel adım (kart 639, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let projeId = 0;
  let tipId = 0;
  let urunNo = 0;
  let rev = 0;
  let sayac = 0;
  const cerezler = new Map<string, string>();
  const kullanicilar = new Map<string, Kullanici>();

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const kim = (ad: string): Kullanici => {
    const k = kullanicilar.get(ad);
    if (k === undefined) throw new Error(`kişi yok: ${ad}`);
    return k;
  };
  const tx = <T>(is: (db: Db) => Promise<T>): Promise<T> => o().vt.tx(is);
  const red = async (is: Promise<unknown>, ileti: string): Promise<void> => {
    await assert.rejects(is, (h: unknown) => h instanceof UygulamaHatasi && h.message === ileti);
  };

  async function istek<T = unknown>(ad: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap<T>> {
    const basliklar: Record<string, string> = { cookie: cerezler.get(ad) ?? '', [ISTEK_KIMLIGI_BASLIGI]: randomUUID() };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: basliklar, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }

  async function kisiEkle(kullaniciAdi: string, rolKodu: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    const yoneticiRolu = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    if (!rol || !yoneticiRolu) throw new Error('rol yok');
    const k = await tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, yeni, rol.id);
      await rolAl(db, yoneticiId, yeni, yoneticiRolu.id);
      return kullaniciYukle(db, yeni);
    });
    if (k === null) throw new Error('kullanıcı yüklenemedi');
    kullanicilar.set(kullaniciAdi, k);
    const giris = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(giris.statusCode, 200);
    cerezler.set(kullaniciAdi, String(giris.headers['set-cookie']).split(';')[0] ?? '');
  }

  async function makineliIstasyon(): Promise<{ ist: number; makine: number }> {
    sayac += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`PAM${sayac}`, 'Deneme Merkezi']);
    const ist = (await o().sahip.tek<{ id: number }>(
      'INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ($1, $2, $3) RETURNING id', [`PAI${sayac}`, `Deneme İstasyonu ${sayac}`, im?.id]))!.id;
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi', [ist]);
    const makine = (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`PAMK${sayac}`, 'Tezgah', ist]))!.id;
    return { ist, makine };
  }

  const adim = (sira: number, makine: number, ek: Partial<IsEmriGirdisi> = {}): IsEmriGirdisi => ({
    sira, opNo: sira * 10, ad: `Adım ${sira}`, operasyonTipiId: tipId, kaynak: { tur: 'makine', id: makine },
    ayarSuresiDk: '10', birimSureDk: '1.5', terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], ...ek,
  });
  const ac = async (isEmirleri: IsEmriGirdisi[]): Promise<{ id: number; adimlar: number[] }> => {
    const r = await tx((db) => uretimEmriAc(db, kim('planlama_proje'), {
      malzemeNo: urunNo, adet: 10, teslim: null, kaynakRotaRevizyonId: rev, isEmirleri, projeId,
    }));
    return { id: r.uretimEmriId, adimlar: r.isEmriIdleri };
  };
  const ayrinti = async (id: number): Promise<AdimliEmirAyrintisi> => {
    const c = await istek<{ emir: AdimliEmirAyrintisi }>('planlama_proje', 'GET', `/adimli-emirler/${id}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return adimliEmirCevabi.parse(c.govde).emir as AdimliEmirAyrintisi;
  };
  const op = kim.bind(null, 'operator');
  const sayim = (id: number, adet: number, isEmriId?: number) =>
    tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet }, isEmriId === undefined ? {} : { isEmriId }));
  // 327 a: ilk sağlam sayım kalite kararını bekler; akışı ölçen test ilk parçayı onaylar.
  const ilkParcaOnay = (id: number) => tx((db) => kararliSayimiSonuclandir(db, yoneticiId, id, 'onay'));
  const adimYolu = (id: number, isEmriId: number, komut: string) => `/adimli-emirler/${id}/is-emirleri/${isEmriId}/${komut}`;

  // Sabit eski rota revizyonunda; rota hazırlık uyarısı (UE-B13) bu dosyanın ölçtüğü sıra uyarısını örtmesin.
  let rotaCozucusu: HazirlikCozucusu | null = null;
  // 3948: operasyona özgü maddeler bu dosyanın ölçtüğü uyarıya karışmaz (kendi testi hazirlik-onerisi.test.ts).
  let ozguGeri: (() => void) | undefined;
  before(async () => {
    ozguGeri = operasyonaOzguCozuculeriKaldir();
    rotaCozucusu = hazirlikCozucusuKaydet('rota', null);
    ortam = await testVeritabaniKur('uretim_paralel_adim');
    // 4672: bilgi uyarıları kurulumda kapalı; bu dosya uyarı metinlerini sınar, hepsi açık.
    await ortam.sahip.sorgu(`WITH k AS (INSERT INTO kisi (ad) VALUES ('Deneme uyarı ayarı') RETURNING id)
      INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT 'uretim-emirleri.uyari-' || u, 'true', id FROM k, unnest($1::text[]) u`, [OPERATOR_UYARILARI]);
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    projeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('UE.PARALEL', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    for (const [ad, rol] of [['planlama_proje', 'planlama_proje'], ['operator', 'operator'], ['operator2', 'operator']] as const) await kisiEkle(ad, rol);
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('PA-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('PA-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    urunNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('pa-dnm-1', 'mamul', 'PA-DNM-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'pa-dnm-1', com: { ad: 'Deneme mamul' } }), yoneticiId]))!.no;
    rev = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id",
      [urunNo, yoneticiId]))!.id;
  });
  after(async () => { hazirlikCozucusuKaydet('rota', rotaCozucusu); ozguGeri?.(); await ortam?.kaldir(); });

  test('akışlı adım önceki sürerken başlar; komut adımı yoldan ya da gövdeden alır; aşım uyarır ve iz bırakır; önceki bitmeden sonraki bitmez', async () => {
    const a = await makineliIstasyon();
    const b = await makineliIstasyon();
    const { id, adimlar: [ie1, ie2] } = await ac([adim(1, a.makine), adim(2, b.makine, { bagimlilik: 'akisli', devirAdedi: 2 })]) as { id: number; adimlar: [number, number] };

    assert.equal((await tx((db) => emirBaslat(db, op(), id))).uyari, null, 'eski yol: sıradaki adım başlar');
    await sayim(id, 1);
    await ilkParcaOnay(id);
    await sayim(id, 2);
    let e = (await tx((db) => acikEmir(db, id)))!;
    assert.deepEqual(e.baslatilabilirAdimlar, [ie2], 'devir adedi (2) geldi: akışlı adım kuralı tutuyor');

    const ikinci = await tx((db) => emirBaslat(db, kim('operator2'), id, undefined, undefined, ie2));
    assert.equal(ikinci.uyari, null);
    e = (await tx((db) => acikEmir(db, id)))!;
    assert.deepEqual(e.acikAdimlar?.map((x) => [x.isEmriId, x.istasyon?.id, x.calisma, x.eksik]), [[ie1, a.ist, 'calisiyor', null], [ie2, b.ist, 'calisiyor', 3]]);
    assert.equal(e.istasyon.id, a.ist, 'emrin istasyonu öncü adımda kalır');
    assert.deepEqual(e.baslatilabilirAdimlar, []);

    await red(tx((db) => emirDuraklat(db, op(), id)), ADIM_SECILMELI);
    await red(tx((db) => emirBaslat(db, op(), id, undefined, undefined, ie2)), ADIM_BASLAMIS);
    const durak = await istek<Emir>('operator', 'POST', adimYolu(id, ie1, 'duraklat'));
    assert.equal(durak.durum, 200, JSON.stringify(durak.govde));
    emirCevabi.parse(durak.govde);
    e = (await tx((db) => acikEmir(db, id)))!;
    assert.deepEqual(e.acikAdimlar?.map((x) => x.calisma), ['durakli', 'calisiyor']);
    assert.equal((await o().sahip.tek<{ calisma: string }>('SELECT calisma FROM uretim_emri WHERE id = $1', [id]))?.calisma, 'calisiyor', 'bir adım sürüyor');
    assert.equal((await istek('operator', 'POST', adimYolu(id, ie1, 'duraklat'))).durum, 409, 'duraklamış adım yeniden duraklamaz');

    // İkinci adım ilk adımın teslim ettiğinden fazla sayar: reddedilmez, uyarır; eksi önceki adımda kalır.
    const asim = await sayim(id, 5, ie2);
    assert.match(asim.uyari ?? '', /sayılan 5, önceki adımdan gelen 3; 2 fazla \(OP 20\)/);
    assert.equal((await ayrinti(id)).isEmirleri.find((i) => i.id === ie2)?.eksik, -2);
    const iz = await istek<AsimlarCevabi>('operator', 'GET', adimYolu(id, ie2, 'asimlar'));
    assert.equal(iz.durum, 200, JSON.stringify(iz.govde));
    assert.deepEqual(asimlarCevabi.parse(iz.govde).asimlar.map((x) => [x.isEmriId, x.opNo, x.kisi.id, x.adet, x.oncekiSaglam]), [[ie2, 20, op().id, 2, 3]]);
    assert.deepEqual((await istek<AsimlarCevabi>('operator', 'GET', adimYolu(id, ie1, 'asimlar'))).govde.asimlar, [], 'ilk adımda aşım yok');
    assert.equal((await istek('operator', 'GET', `/adimli-emirler/${id}/is-emirleri/2147483647/asimlar`)).durum, 404);

    await red(tx((db) => emirBitir(db, kim('operator2'), id, undefined, undefined, ie2)), 'OP 10 bitmeden OP 20 bitirilemez; önce OP 10 bitirilmeli.');
    await red(tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: 1 }, { isEmriId: 2147483647 })), IS_EMRI_YOK);

    // İlk adım saydıkça eksi kapanır; ilk adım bitince emir sürer ve istasyonu sürene geçer.
    await tx((db) => emirDevam(db, op(), id, undefined, undefined, ie1));
    await sayim(id, 3, ie1);
    assert.equal((await ayrinti(id)).isEmirleri.find((i) => i.id === ie2)?.eksik, 1);
    const ilk = await tx((db) => emirBitir(db, op(), id, undefined, undefined, ie1));
    assert.equal(ilk.uyari, null);
    assert.equal(ilk.emir.durum, 'basladi');
    e = (await tx((db) => acikEmir(db, id)))!;
    assert.equal(e.istasyon.id, b.ist, 'emir öncü adımın istasyonuna geçti');
    assert.deepEqual(e.acikAdimlar?.map((x) => x.isEmriId), [ie2]);

    const son = await tx((db) => emirBitir(db, kim('operator2'), id, 6));
    assert.equal(son.emir.durum, 'bitti');
    assert.equal(son.emir.saglamAdet, 6);
    assert.equal(son.uyari, null);
  });

  const siraDisiKayitlari = (id: number) => o().sahip.sorgu<Record<string, unknown>>(
    `SELECT is_emri_id, oncul_is_emri_id, oncul_turu, devir_adedi, hazir_adet, oncul_sayilan, kisi_id
       FROM uretim_emirleri_sira_disi_baslatma WHERE uretim_emri_id = $1 ORDER BY id`, [id]);

  test('2768: akışlı öncülde devir adedi gelmeden başlatma iz bırakır, gelince bırakmaz; duraklamadan dönüş yeniden yazmaz', async () => {
    const a = await makineliIstasyon();
    const b = await makineliIstasyon();
    const { id, adimlar: [ie1, ie2] } = await ac([adim(1, a.makine), adim(2, b.makine, { bagimlilik: 'akisli', devirAdedi: 2 })]) as { id: number; adimlar: [number, number] };
    await tx((db) => emirBaslat(db, op(), id));
    await sayim(id, 1, ie1);
    await ilkParcaOnay(id);
    const r = await tx((db) => emirBaslat(db, op(), id, undefined, undefined, ie2));
    assert.match(r.uyari ?? '', /devir adedi \(2\) gelmeden OP 20 başlatıldı; gelen 1/);
    const beklenen = [{ is_emri_id: ie2, oncul_is_emri_id: ie1, oncul_turu: 'akisli', devir_adedi: 2, hazir_adet: 1, oncul_sayilan: 1, kisi_id: op().id }];
    assert.deepEqual(await siraDisiKayitlari(id), beklenen);
    await tx((db) => emirDuraklat(db, op(), id, undefined, ie2));
    await tx((db) => emirDevam(db, op(), id, undefined, undefined, ie2));
    assert.deepEqual(await siraDisiKayitlari(id), beklenen, 'duraklamadan dönüş ilk başlatma değildir');
    const geride = async () => (await tx((db) => geridekiOnculler(db, [ie1, ie2]))).map((g) => [g.isEmriId, g.onculIsEmriId, g.tur, g.devirAdedi, g.onculBitti, g.gelen, g.girdi]);
    assert.deepEqual(await geride(), [[ie2, ie1, 'akisli', 2, false, 1, 0]], '2769: arkon eksik işi öncülün güncel sayımını okur');
    await sayim(id, 1, ie1);
    assert.deepEqual(await geride(), [[ie2, ie1, 'akisli', 2, false, 2, 0]], 'sayım yetişince gelen artar; iz kalır, olayı arkon kapatır');
    const c = await makineliIstasyon();
    const d = await makineliIstasyon();
    const tam = await ac([adim(1, c.makine), adim(2, d.makine, { bagimlilik: 'akisli', devirAdedi: 1 })]) as { id: number; adimlar: [number, number] };
    await tx((db) => emirBaslat(db, op(), tam.id));
    await sayim(tam.id, 1, tam.adimlar[0]);
    await ilkParcaOnay(tam.id);
    assert.equal((await tx((db) => emirBaslat(db, op(), tam.id, undefined, undefined, tam.adimlar[1]))).uyari, null);
    assert.deepEqual(await siraDisiKayitlari(tam.id), [], 'devir adedi gelmişse iz yok');
    await assert.rejects(o().sahip.sorgu('UPDATE uretim_emirleri_sira_disi_baslatma SET hazir_adet = 9 WHERE uretim_emri_id = $1', [id]), 'yalnız eklenir');
  });

  test('2768: hazır adet öncülden gelendir (çarpanlı öncülde sayılandan ayrı); başlamış adım yeniden başlatılamaz, ikinci kişinin katılımı yeni iz yazmaz', async () => {
    const a = await makineliIstasyon();
    const b = await makineliIstasyon();
    const { id, adimlar: [ie1, ie2] } = await ac([adim(1, a.makine), adim(2, b.makine, { bagimlilik: 'akisli', devirAdedi: 2 })]) as { id: number; adimlar: [number, number] };
    // Dallı rota: öncül A dalında mamul başına 2 parça işler; 3 sağlam ana hattaki adıma 1 adet verir.
    await o().sahip.sorgu("INSERT INTO uretim_emirleri_is_emri_dali (is_emri_id, dal, adet_carpani) VALUES ($1, 'A', 2), ($2, NULL, NULL)", [ie1, ie2]);
    await o().sahip.sorgu("INSERT INTO uretim_emirleri_is_emri_onculu (is_emri_id, oncul_is_emri_id, tur, devir_adedi) VALUES ($1, $2, 'akisli', 2)", [ie2, ie1]);
    await tx((db) => emirBaslat(db, op(), id));
    await sayim(id, 1, ie1);
    await ilkParcaOnay(id);
    await sayim(id, 2, ie1);
    const r = await tx((db) => emirBaslat(db, op(), id, undefined, undefined, ie2));
    assert.match(r.uyari ?? '', /devir adedi \(2\) gelmeden OP 20 başlatıldı; gelen 1/);
    const beklenen = [{ is_emri_id: ie2, oncul_is_emri_id: ie1, oncul_turu: 'akisli', devir_adedi: 2, hazir_adet: 1, oncul_sayilan: 3, kisi_id: op().id }];
    assert.deepEqual(await siraDisiKayitlari(id), beklenen, 'hazır adet gelen (1), öncül sayılan (3)');
    await red(tx((db) => emirBaslat(db, kim('operator2'), id, undefined, undefined, ie2)), ADIM_BASLAMIS);
    const ekip = (await o().sahip.tek<{ id: number }>("INSERT INTO ekip (kod, ad, istasyon_id) VALUES ('PAEK1', 'Deneme ekibi', $1) RETURNING id", [b.ist]))!.id;
    await o().sahip.sorgu('INSERT INTO ekip_uye (ekip_id, kisi_id, baslangic, yuzde) VALUES ($1, $2, current_date, 10)', [ekip, kim('operator2').id]);
    await tx((db) => katil(db, kim('operator2'), id, undefined, ie2));
    const katilim = await o().sahip.sorgu<{ kisi_id: number }>('SELECT kisi_id FROM uretim_emirleri_katilim WHERE is_emri_id = $1 AND cikis IS NULL ORDER BY kisi_id', [ie2]);
    assert.deepEqual(katilim.map((k) => k.kisi_id), [op().id, kim('operator2').id].sort((x, y) => x - y), 'ikinci kişi adıma katıldı');
    assert.deepEqual(await siraDisiKayitlari(id), beklenen, 'başlamış adıma katılım ilk başlatma değildir');
  });

  // 5530: önceki adım ayrılan adet kadar saymadan kalan iş başlayabilir; hazır adet eksiye düşmez.
  for (const { sayilan, hazir } of [{ sayilan: 0, hazir: 0 }, { sayilan: 2, hazir: 0 }, { sayilan: 5, hazir: 1 }]) {
    test(`5530: OP 20'de 4 parça kola ayrıldı, OP 10'da ${String(sayilan)} sayıldı: OP 20 başlar, hazır adet ${String(hazir)}`, async () => {
      const [a, b, c] = [await makineliIstasyon(), await makineliIstasyon(), await makineliIstasyon()];
      const { id, adimlar: [ie1, ie2] } = await ac([adim(1, a.makine), adim(2, b.makine), adim(3, c.makine)]) as { id: number; adimlar: [number, number, number] };
      await tx((db) => emirBaslat(db, op(), id));
      if (sayilan > 0) {
        await sayim(id, 1, ie1);
        await ilkParcaOnay(id);
        await sayim(id, sayilan - 1, ie1);
      }
      const { surum } = (await tx((db) => acikEmir(db, id)))!;
      const bolme = await istek('planlama_proje', 'POST', `/adimli-emirler/${String(id)}/bol`, { adimSira: 2, adet: 4, birlesmeOpNo: 30, surum });
      assert.equal(bolme.durum, 200, JSON.stringify(bolme.govde));
      await tx((db) => emirBaslat(db, op(), id, undefined, undefined, ie2));
      assert.deepEqual((await siraDisiKayitlari(id)).map((k) => [k['is_emri_id'], k['oncul_turu'], k['hazir_adet'], k['oncul_sayilan']]), [[ie2, 'bekleyen', hazir, sayilan]]);
    });
  }

  test('bekleyen adım sıra dışı uyarıyla başlar; aynı kişi iki adımda katılımlıdır; adım verilen komut çalışmayan adımda reddedilir', async () => {
    const a = await makineliIstasyon();
    const b = await makineliIstasyon();
    const { id, adimlar: [ie1, ie2] } = await ac([adim(1, a.makine), adim(2, b.makine)]) as { id: number; adimlar: [number, number] };
    await red(tx((db) => emirDuraklat(db, op(), id, undefined, ie2)), ADIM_ACIK_DEGIL);
    await tx((db) => emirBaslat(db, op(), id));
    assert.deepEqual((await tx((db) => acikEmir(db, id)))!.baslatilabilirAdimlar, [], 'bekleyen adım önceki bitmeden kuralı tutmaz');
    const ikinci = await tx((db) => emirBaslat(db, op(), id, undefined, undefined, ie2));
    assert.equal(ikinci.uyari, 'OP 10 bitmeden OP 20 başlatıldı.');
    assert.deepEqual(await siraDisiKayitlari(id), [{ is_emri_id: ie2, oncul_is_emri_id: ie1, oncul_turu: 'bekleyen', devir_adedi: null, hazir_adet: 0, oncul_sayilan: 0, kisi_id: op().id }],
      '2768: sıra dışı başlatma öncül başına iz bırakır');
    const acik = await o().sahip.sorgu<{ is_emri_id: number }>('SELECT is_emri_id FROM uretim_emirleri_katilim WHERE emir_id = $1 AND cikis IS NULL ORDER BY is_emri_id', [id]);
    assert.deepEqual(acik.map((k) => k.is_emri_id), [ie1, ie2], '648 a: kişi iki adımda açık katılımlı');
    assert.equal((await istek('planlama_proje', 'POST', adimYolu(id, ie2, 'katilim/ayril'))).durum, 403, 'terminal işlemi olmayan kişi');
    const ayril = await istek('operator', 'POST', adimYolu(id, ie2, 'katilim/ayril'));
    assert.equal(ayril.durum, 200, JSON.stringify(ayril.govde));
    katilimCevabi.parse(ayril.govde);
    const kalan = await o().sahip.sorgu<{ is_emri_id: number }>('SELECT is_emri_id FROM uretim_emirleri_katilim WHERE emir_id = $1 AND cikis IS NULL', [id]);
    assert.deepEqual(kalan.map((k) => k.is_emri_id), [ie1], 'yalnız o adımın katılımı kapandı');
    const baska = await ac([adim(1, a.makine)]);
    assert.equal((await istek('operator', 'POST', adimYolu(baska.id, ie1, 'duraklat'))).durum, 404, 'adım başka emrin');
  });

  test('aynı makinede emrin öteki adımı yeri doldurur; devralma öteki adımı nedenli durdurur (4649 a)', async () => {
    const a = await makineliIstasyon();
    const { id, adimlar: [ie1, ie2] } = await ac([adim(1, a.makine), adim(2, a.makine, { bagimlilik: 'bagimsiz' })]) as { id: number; adimlar: [number, number] };
    await tx((db) => emirBaslat(db, op(), id));
    await red(tx((db) => emirBaslat(db, op(), id, undefined, undefined, ie2)), MAKINE_DOLU);
    const kullanim = (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_makine_kullanimi WHERE emir_id = $1 AND bitis IS NULL', [id]))!.id;
    const devral = await istek<Emir>('operator', 'POST', adimYolu(id, ie2, 'makine-devral'), { kullanimId: kullanim });
    assert.equal(devral.durum, 200, JSON.stringify(devral.govde));
    const e = (await tx((db) => acikEmir(db, id)))!;
    assert.deepEqual(e.acikAdimlar?.map((x) => [x.isEmriId, x.calisma, x.eksik]), [[ie1, 'durdu', null], [ie2, 'calisiyor', null]], 'bağımsız adımda eksik yok');
    // 4649 Risk 1: durdurma yalnız devredilen adımdadır. Emir özeti bugünkü kuralla sırası küçük açık adımı (OP 10) okur: önce "durakli",
    // şimdi nedenli "durdu". Yeni adımın sayımı geçer (aşağıda). Devredilen adıma geç sayım katı kipte 409'dur (uretim-emirleri.test
    // "makine devralma"); bu dosyanın alışma kipinde 4271 gereği izle yazılır, kaybolmaz.
    assert.deepEqual([e.canli?.calisma, e.canli?.durusNedeni?.ad], ['durdu', 'Başka cihaza devredildi']);

    // Bağımsız adım önce biter; emrin sağlamı en büyük sıralı adımın sağlamıdır.
    await sayim(id, 1, ie2);
    await ilkParcaOnay(id);
    await sayim(id, 3, ie2);
    assert.equal((await tx((db) => emirBitir(db, op(), id, undefined, undefined, ie2))).emir.durum, 'basladi');
    await tx((db) => emirDevam(db, op(), id, undefined, undefined, ie1));
    await sayim(id, 6, ie1);
    const son = await tx((db) => emirBitir(db, op(), id));
    assert.equal(son.emir.durum, 'bitti');
    assert.equal(son.emir.saglamAdet, 4, 'OP 20 (en büyük sıra) 4 sağlam verdi');
  });

  // 4672 (karar 21.12 madde 3 a): uyarı ayardan kapanır; iz ve bitiş aynı yazılır.
  const uyariKapaliyken = async <T>(u: string, govde: () => Promise<T>): Promise<T> => {
    const yaz = (d: boolean) => o().sahip.sorgu('UPDATE ayar SET deger = $2 WHERE anahtar = $1', [`uretim-emirleri.uyari-${u}`, JSON.stringify(d)]);
    await yaz(false);
    try { return await govde(); } finally { await yaz(true); }
  };
  test('4672 D2: sıra dışı başlatma uyarısı kapalıyken dönmez, iz yine yazılır', async () => {
    const a = await makineliIstasyon();
    const b = await makineliIstasyon();
    const { id, adimlar: [ie1, ie2] } = await ac([adim(1, a.makine), adim(2, b.makine)]) as { id: number; adimlar: [number, number] };
    await tx((db) => emirBaslat(db, op(), id));
    const ikinci = await uyariKapaliyken('sira-disi-baslatma', () => tx((db) => emirBaslat(db, op(), id, undefined, undefined, ie2)));
    assert.equal(ikinci.uyari ?? null, null);
    assert.deepEqual((await siraDisiKayitlari(id)).map((k) => [k.is_emri_id, k.oncul_is_emri_id]), [[ie2, ie1]], 'iz aynı');
  });
  test('4672 D2: eksi bakiye uyarıları kapalıyken dönmez, adım ve emir aynı biter', async () => {
    const a = await makineliIstasyon();
    const b = await makineliIstasyon();
    const { id, adimlar: [ie1, ie2] } = await ac([adim(1, a.makine), adim(2, b.makine, { bagimlilik: 'akisli', devirAdedi: 1 })]) as { id: number; adimlar: [number, number] };
    await tx((db) => emirBaslat(db, op(), id));
    await sayim(id, 1);
    await ilkParcaOnay(id);
    await tx((db) => emirBaslat(db, op(), id, undefined, undefined, ie2));
    await sayim(id, 4, ie2);
    await uyariKapaliyken('eksi-bakiye', async () => {
      const bitis = await tx((db) => emirBitir(db, op(), id, 2, undefined, ie1));
      assert.equal(bitis.uyari ?? null, null, 'adım eksi bakiye uyarısı kapalı');
      const son = await tx((db) => emirBitir(db, op(), id, undefined, undefined, ie2));
      assert.equal(son.emir.durum, 'bitti');
      assert.equal(son.uyari ?? null, null, 'emir eksi bakiye uyarısı kapalı');
    });
  });

  test('654 a: önceki adım sonrakinin saydığından az sağlamla biterse uyarır, reddetmez', async () => {
    const a = await makineliIstasyon();
    const b = await makineliIstasyon();
    const { id, adimlar: [ie1, ie2] } = await ac([adim(1, a.makine), adim(2, b.makine, { bagimlilik: 'akisli', devirAdedi: 1 })]) as { id: number; adimlar: [number, number] };
    await tx((db) => emirBaslat(db, op(), id));
    await sayim(id, 1);
    await ilkParcaOnay(id);
    await tx((db) => emirBaslat(db, op(), id, undefined, undefined, ie2));
    await sayim(id, 4, ie2);
    const bitis = await tx((db) => emirBitir(db, op(), id, 2, undefined, ie1));
    assert.equal(bitis.uyari, "OP 20'de bu adımdan 2 fazla parça sayıldı; eksi 2 kaldı.");
    const son = await tx((db) => emirBitir(db, op(), id, undefined, undefined, ie2));
    assert.equal(son.emir.durum, 'bitti');
    assert.equal(son.uyari, 'Emir eksi bakiyeyle bitti: OP 20 için OP 10 sayımında yok: 2 adet.');
  });

  test('1566: emir diliminde canlı adet her çalışan adımın kendi sağlam sayacıdır; bekleyen adımda yoktur', async () => {
    const a = await makineliIstasyon();
    const b = await makineliIstasyon();
    const c = await makineliIstasyon();
    const { id, adimlar: [, ie2] } = await ac([
      adim(1, a.makine), adim(2, b.makine, { bagimlilik: 'akisli', devirAdedi: 1 }), adim(3, c.makine, { bagimlilik: 'akisli', devirAdedi: 1 }),
    ]) as { id: number; adimlar: [number, number, number] };
    const canli = async (): Promise<(number | null)[]> =>
      (await tx((db) => emirDilimi(db))).find((e) => e.id === id)!.isEmirleri.map((i) => i.canliAdet);
    assert.deepEqual(await canli(), [null, null, null], 'çalışan adım yok');
    await tx((db) => emirBaslat(db, op(), id));
    assert.deepEqual(await canli(), [0, null, null], 'sayımsız çalışan adım 0');
    await sayim(id, 1);
    await ilkParcaOnay(id);
    await sayim(id, 2);
    await tx((db) => emirBaslat(db, kim('operator2'), id, undefined, undefined, ie2));
    await sayim(id, 2, ie2);
    assert.deepEqual(await canli(), [3, 2, null], 'iki adım birlikte çalışırken her biri kendi sayısını taşır');
  });

  // 3337-2 a: iki makine devralma ucu başlatmaya kart alanını taşır (iç çağrı taşımaz); başlatma denetçisi bunu görür.
  test('3337-2 a: makine devralma uçları kartı başlatma denetimine verir', async () => {
    const gelen: (BaslatmaKarti | undefined)[] = [];
    const birak = baslatmaDenetle(async (_db, olay) => { gelen.push(olay.kart); return null; });
    try {
      const a = await makineliIstasyon();
      const { id, adimlar: [, ie2] } = await ac([adim(1, a.makine), adim(2, a.makine, { bagimlilik: 'bagimsiz' })]) as { id: number; adimlar: [number, number] };
      await tx((db) => emirBaslat(db, op(), id));
      assert.deepEqual(gelen, [undefined], 'iç çağrı kart taşımaz');
      const kullanim = (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_makine_kullanimi WHERE emir_id = $1 AND bitis IS NULL', [id]))!.id;
      const devral = await istek<Emir>('operator', 'POST', adimYolu(id, ie2, 'makine-devral'), { kullanimId: kullanim });
      assert.equal(devral.durum, 200, JSON.stringify(devral.govde));
      assert.deepEqual(gelen.at(-1), { refakatPartisiId: null, gerekce: null }, 'adımlı uç kartsızı da taşır');
      // Emir ucu: aynı makinedeki öteki emir duraklar, bu emrin ilk adımı devralınır.
      const ikinci = await ac([adim(1, a.makine)]);
      const kullanim2 = (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_makine_kullanimi WHERE emir_id = $1 AND bitis IS NULL', [id]))!.id;
      await o().sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT 'uretim-emirleri.terminal-kartsiz-baslatma', '\"durdur\"'::jsonb, min(id) FROM kisi");
      const yetkisiz = await istek<{ mesaj: string }>('operator', 'POST', `/uretim-emirleri/${ikinci.id}/makine-devral`, { kullanimId: kullanim2, kartsizGerekce: 'Kart basılamadı' });
      assert.equal(yetkisiz.durum, 403, 'Durdurur iken gerekçe yetki ister');
      const emirUcu = await istek<Emir>('operator', 'POST', `/uretim-emirleri/${ikinci.id}/makine-devral`, { kullanimId: kullanim2 });
      assert.equal(emirUcu.durum, 200, JSON.stringify(emirUcu.govde));
      assert.deepEqual(gelen.at(-1), { refakatPartisiId: null, gerekce: null }, 'emir ucu kartı taşır');
    } finally {
      await o().sahip.sorgu("DELETE FROM ayar WHERE anahtar = 'uretim-emirleri.terminal-kartsiz-baslatma'");
      birak();
    }
  });
});
