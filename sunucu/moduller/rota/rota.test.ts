import type { Db } from '#cekirdek/db.ts';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { isiBirKezCalistir } from '#cekirdek/zamanlayici.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import {
  BIZDE_MUAYENE_ISTASYONSUZ, FIRMADA_MUAYENE_YERI, MUAYENE_TIPI_DEGIL, MUAYENE_YAPAN_BOS, MUAYENE_YERI_BOS, MUAYENE_YERI_UYUMSUZ,
} from '#paylasilan/kaynakta-muayene.ts';
import { OPERASYON_GRUP_ADLARI } from '#paylasilan/sozlesme/istasyonlar.ts';
import { ELLE_SECILEN_TURLER } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type {
  AdimGirdisi, AgacCevabi, PatlatmaCevabi, PatlatmaOnizlemeCevabi, GerceklesenKabulCevabi, KomutCevabi, SurelerCevabi, KullanimCevabi, RevizyonAyrintisi, RotaListesiCevabi, SablonCevabi, SablonlarCevabi, SeceneklerCevabi, TalimatlarCevabi, UrunRevizyonlariCevabi,
} from '#paylasilan/sozlesme/rota.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { adimliEmirAyrintisi, isEmriOperasyonKimlikleri, operasyonKoduCozucusu as uretimEmirleriOperasyonKoduCozucusu, emirAyar, emirBaslat, emirBitir, emirBittiDinle, emirlerinMalzemeIhtiyaci, adimBittiDinle, emirSayim, kararliSayimiSonuclandir, planlanacakIsEmirleri, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import { adimBilesenleri, adimEtkinSureleri, araHalCozucusuKaydet, adimIlkParcaSecimleri, adimEtkinSureleriToplu, emirBittiYansit, adimBittiYansit, gecerliTalimatlarToplu, olcumAtlamalari, isEmriOperasyonKodlari, revizyonGetir, revizyonOperasyonKimlikleri, revizyonlar, talimatSurumuAdimlari, urunAgaci, yururluktekiRevizyon } from './disari.ts';
import { FASON_KAYNAGI } from './kurallar.ts';
import { isler } from './isler.ts';
import { adimAraHalleri, adimStatusu } from '../recete-rota/disari.ts';

const PAROLA = 'dogru-parola-1';

interface Rol { id: number; ad: string }
type Cerez = string;

describe('rotalar (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let denemeProjeId = 0;
  const c: Record<'yonetici' | 'kartOnaycisi' | 'planlama' | 'mudur' | 'kalite' | 'cam' | 'operator', Cerez> = {
    yonetici: '', kartOnaycisi: '', planlama: '', mudur: '', kalite: '', cam: '', operator: '',
  };
  let tipler: SeceneklerCevabi['operasyonTipleri'] = [];
  let istasyonA = 0;
  let istasyonB = 0;
  let makineA = 0;
  let makineB = 0;
  let operatorId = 0;
  // Onaya giden rotanın ilk adımında giren olmalı (#1372): örnek adımlar bu hammaddeyi tüketir.
  let ortakHammadde = 0;
  let sayac = 0;

  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };

  async function girisCerezi(kullaniciAdi: string): Promise<string> {
    const cevap = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(cevap.statusCode, 200, cevap.body);
    return String(cevap.headers['set-cookie']).split(';')[0] ?? '';
  }

  // Her yazma isteği yeni bir istek kimliği taşır (tekrar korumalı uçlar onu ister); tekrar testi kimliği kendisi verir.
  const istek = (cerez: string, yontem: 'GET' | 'POST', url: string, payload?: unknown, kimlik: string | null = randomUUID()) =>
    app.inject({
      method: yontem, url: `/api${url}`, payload: payload as object | undefined,
      headers: { cookie: cerez, ...(yontem === 'POST' && kimlik !== null ? { [ISTEK_KIMLIGI_BASLIGI]: kimlik } : {}) },
    });

  async function tamam<T>(cerez: string, yontem: 'GET' | 'POST', url: string, payload?: unknown): Promise<T> {
    const cevap = await istek(cerez, yontem, url, payload);
    assert.equal(cevap.statusCode, 200, `${yontem} ${url}: ${cevap.body}`);
    return cevap.json();
  }

  async function kisiEkle(kullaniciAdi: string, rolId: number): Promise<void> {
    await vt().tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      const kisi = await rolAta(db, yoneticiId, id, rolId);
      for (const rol of kisi.roller) if (rol.id !== rolId) await rolAl(db, yoneticiId, id, rol.id);
    });
  }

  // Kart malzemeler modülünün kendi uçlarıyla açılır ve onaylanır (dört göz ayarı testte kapalı). Kartın sayı kimliği (`no`)
  // test kurulumunda veritabanından okunur: malzemeler modülü bugün onu uçta vermiyor.
  const kartZorunlulari = (tur: string, sira: number): Record<string, unknown> => ({
    hammadde: { grade: 'S235', form: 'cubuk', dims: { d: 20, l: 1000 + sira } },
    mamul: { g: { ad: `Deneme mamul ${sira}` } },
    yarimamul: { g: { ad: `Deneme yarimamul ${sira}`, tip: 'Talaşlı işlenmiş parça' } },
    ticari_mal: { g: { ad: `Deneme ticari_mal ${sira}` } },
    hizmet: { g: { kat: 'fason', yon: 'Alınan', cesit: 'Talaşlı imalat' } },
  } as Record<string, Record<string, unknown>>)[tur] ?? {};
  async function kartAc(tur: 'mamul' | 'yarimamul' | 'hammadde' | 'ticari_mal' | 'hizmet', durum: 'aktif' | 'taslak' = 'aktif', ops: { no: number; kod: string; ad: string }[] = []): Promise<number> {
    const kimlik = `rt${++sayac}`;
    // Kart, malzeme sihirbazının zorunlu alanlarıyla açılır (malzemeler B11): hammaddede aile, kalite ve kart başına ayrı ölçü.
    const zorunlu = kartZorunlulari(tur, sayac);
    const kod = `${{ hammadde: 'HM', mamul: 'MM', yarimamul: 'YM', ticari_mal: 'TM', hizmet: 'HZ' }[tur]}-RTA-00001`;
    const govde = (d: string, surum: number | null) => ({
      kayit: { id: kimlik, tur, fam: 'metal', com: { kod, ad: `Deneme ${tur} ${sayac}`, birim: 'adet' }, ...(ops.length > 0 ? { ops } : {}), onay: { durum: d }, ...zorunlu },
      ozet: { stok_kodu: kod, tur, onay_durumu: d, benzersiz_anahtar: `${tur}|${kimlik}`, mukerrer_gerekcesi: null },
      surum,
    });
    const r = await tamam<{ surum: number }>(c.yonetici, 'POST', `/malzeme-katalogu-kartlari/${kimlik}/kaydet`, govde('taslak', null));
    if (durum === 'aktif') {
      const g = await tamam<{ surum: number }>(c.yonetici, 'POST', `/malzeme-katalogu-kartlari/${kimlik}/kaydet`, govde('onayda', r.surum));
      await tamam(c.kartOnaycisi, 'POST', `/malzeme-katalogu-kartlari/${kimlik}/kaydet`, govde('aktif', g.surum));
    }
    const satir = await vt().tx((db) => db.tek<{ no: number }>('SELECT no FROM malzeme_katalog_karti WHERE kimlik = $1', [kimlik]));
    return satir!.no;
  }
  const mamulAc = (): Promise<number> => kartAc('mamul');
  const hammaddeAc = (): Promise<number> => kartAc('hammadde');

  const tip = (kod: string): number => {
    const t = tipler.find((x) => x.kod === kod);
    if (!t) throw new Error(`Operasyon tipi yok: ${kod}`);
    return t.id;
  };

  const yeniAdim = (p: Partial<AdimGirdisi> = {}): AdimGirdisi => ({
    opNo: null, operasyonTipiId: tip('TRN'), ad: 'Deneme adım', kaynak: { tur: 'makine', id: makineA }, ayarSuresiDk: 30, birimSureDk: 2,
    bagimlilik: 'bekleyen', devirAdedi: null, firePayiYuzde: 0, makineKullanimi: 'tek', enKucukParca: null, yenidenAyar: true,
    adaylar: [], bilesenler: ortakHammadde ? [{ malzemeId: ortakHammadde, miktar: 1, fireYuzde: 0 }] : [], yanUrunler: [], ...p,
  });

  // Ayrıntıdan kaydet gövdesine: ekran da aynı dönüşümü yapar.
  const govdeye = (a: RevizyonAyrintisi['adimlar'][number]): AdimGirdisi => ({
    opNo: a.opNo, operasyonTipiId: a.operasyonTipi.id, ad: a.ad, kaynak: a.kaynak === null ? null : a.kaynak.id === null ? { tur: 'fason', id: null } : { tur: a.kaynak.tur, id: a.kaynak.id },
    ayarSuresiDk: a.ayarSuresiDk === null ? null : Number(a.ayarSuresiDk), birimSureDk: a.birimSureDk === null ? null : Number(a.birimSureDk),
    terminGun: a.terminGun, bagimlilik: a.bagimlilik, devirAdedi: a.devirAdedi, firePayiYuzde: Number(a.firePayiYuzde), makineKullanimi: a.makineKullanimi,
    enKucukParca: a.enKucukParca, yenidenAyar: a.yenidenAyar, ilkParca: a.ilkParca,
    adaylar: a.adaylar.map((x) => ({ kaynak: { tur: x.kaynak.tur, id: x.kaynak.id }, ayarSuresiDk: x.ayarSuresiDk === null ? null : Number(x.ayarSuresiDk), birimSureDk: x.birimSureDk === null ? null : Number(x.birimSureDk) })),
    bilesenler: a.bilesenler.map((b) => ({ malzemeId: b.malzeme.id, miktar: Number(b.miktar), fireYuzde: Number(b.fireYuzde) })),
    yanUrunler: a.yanUrunler.map((y) => ({ malzemeId: y.malzeme.id, miktar: Number(y.miktar) })),
  });

  const ayrinti = (id: number, cerez = c.planlama) => tamam<RevizyonAyrintisi>(cerez, 'GET', `/rota/revizyonlar/${id}`);
  const taslakAc = (urun: number, kaynak: Record<string, unknown> = { tur: 'bos' }, cerez = c.planlama) =>
    istek(cerez, 'POST', `/rota/urunler/${urun}/taslak-ac`, { kaynak });
  const kaydet = (id: number, surum: number, adimlar: AdimGirdisi[], cerez = c.planlama, aciklama: string | null = null) =>
    istek(cerez, 'POST', `/rota/revizyonlar/${id}/kaydet`, { surum, aciklama, adimlar });
  const komut = (id: number, ad: string, govde: Record<string, unknown>, cerez: Cerez) => istek(cerez, 'POST', `/rota/revizyonlar/${id}/${ad}`, govde);

  // Taslak açar, adımları kaydeder, onaya gönderir, müdüre onaylatıp yürürlüğe alır.
  async function yururlugeAlinmisRota(urun: number, adimlar: AdimGirdisi[]): Promise<number> {
    const ac = await taslakAc(urun);
    assert.equal(ac.statusCode, 200, ac.body);
    const { id } = ac.json<KomutCevabi>();
    const k = await kaydet(id, 1, adimlar);
    assert.equal(k.statusCode, 200, k.body);
    const g = await komut(id, 'onaya-gonder', { surum: k.json<KomutCevabi>().surum }, c.planlama);
    assert.equal(g.statusCode, 200, g.body);
    const o = await komut(id, 'onayla', { surum: g.json<KomutCevabi>().surum, yururlugeAl: true }, c.mudur);
    assert.equal(o.statusCode, 200, o.body);
    return id;
  }

  before(async () => {
    ortam = await testVeritabaniKur('rotalar');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    denemeProjeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ROTA.DENEME', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    c.yonetici = await girisCerezi('yonetici');
    // Rol x işlem satırları teslimle girmez (şartname): önerilen dağılım test veritabanına burada yazılır (UYGULA.md'deki öneri göçüyle aynı).
    await ortam.vt.tx((db) => db.sorgu(
      `INSERT INTO rol_islemi (rol_id, islem)
       SELECT (SELECT id FROM rol WHERE kod = m.kod), m.islem FROM (VALUES
         ('planlama_proje', 'rota.yaz'), ('planlama_proje', 'rota.revizyon-yaz'), ('planlama_proje', 'rota.onaya-gonder'),
         ('planlama_proje', 'rota.sablon-yaz'), ('planlama_proje', 'rota.taslak-ac'), ('planlama_proje', 'rota.sure-kabul'), ('planlama_proje', 'rota.talimat-yaz'), ('planlama_proje', 'rota.emre-kopyala'),
         ('mudur', 'rota.onayla'), ('cam', 'rota.talimat-yaz')) AS m (kod, islem)
       ON CONFLICT DO NOTHING`,
    ));
    // Malzeme kartını açan onaylayamaz (malzemeler modülünün kuralı): kartı ikinci bir yönetici onaylar.
    await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Kart Onaycısı', kullaniciAdi: 'kartonay', parola: PAROLA }));
    c.kartOnaycisi = await girisCerezi('kartonay');
    const roller = ((await istek(c.yonetici, 'GET', '/roller')).json() as { roller: Rol[] }).roller;
    const rol = (ad: string): number => {
      const r = roller.find((x) => x.ad === ad);
      if (!r) throw new Error(`Rol yok: ${ad}`);
      return r.id;
    };
    const kullanicilar = [['planlama', 'Planlama ve Proje'], ['mudur', 'Müdür'], ['kalite', 'Kalite'], ['cam', 'CAM'], ['operator', 'Operatör']] as const;
    for (const [ad, rolAdi] of kullanicilar) {
      await kisiEkle(ad, rol(rolAdi));
      c[ad] = await girisCerezi(ad);
    }
    tipler = (await tamam<SeceneklerCevabi>(c.kalite, 'GET', '/rota/secenekler')).operasyonTipleri;
    assert.ok(tipler.length > 0 && tipler.every((t) => t.grupAdi === OPERASYON_GRUP_ADLARI[t.grup]), 'tip listesi grubu ve grup adıyla gelir (#544)');
    const merkez = await tamam<{ id: number }>(c.yonetici, 'POST', '/is-merkezleri', { kod: 'RT-IM', ad: 'Deneme merkez', aciklama: null });
    istasyonA = (await tamam<{ id: number }>(c.yonetici, 'POST', '/istasyonlar', { kod: 'RT-A', ad: 'Deneme A', isMerkeziId: merkez.id })).id;
    istasyonB = (await tamam<{ id: number }>(c.yonetici, 'POST', '/istasyonlar', { kod: 'RT-B', ad: 'Deneme B', isMerkeziId: merkez.id })).id;
    makineA = (await tamam<{ id: number }>(c.yonetici, 'POST', '/makineler', { kod: 'RT-MA', ad: 'Deneme makine A', istasyonId: istasyonA })).id;
    makineB = (await tamam<{ id: number }>(c.yonetici, 'POST', '/makineler', { kod: 'RT-MB', ad: 'Deneme makine B', istasyonId: istasyonB })).id;
    operatorId = (await vt().tx((db) => db.tek<{ id: number }>("SELECT id FROM kisi WHERE ad = 'Deneme operator'")))!.id;
    ortakHammadde = await hammaddeAc();
  });

  after(async () => { await ortam?.kaldir(); });

  test('RT-22: okuma rota okuyan rolle açılır (operatör okuyamaz, 2490 b); taslak açma ve kaydet yalnız rota.yaz ile (operatör, kalite, CAM reddedilir)', async () => {
    const urun = await mamulAc();
    assert.equal((await istek(c.kalite, 'GET', '/rota/urunler')).statusCode, 200);
    assert.equal((await istek(c.operator, 'GET', '/rota/urunler')).statusCode, 403);
    for (const cerez of [c.operator, c.kalite, c.cam]) assert.equal((await taslakAc(urun, { tur: 'bos' }, cerez)).statusCode, 403);
    const ac = await taslakAc(urun);
    assert.equal(ac.statusCode, 200, ac.body);
    const { id } = ac.json<KomutCevabi>();
    assert.equal((await kaydet(id, 1, [yeniAdim()], c.cam)).statusCode, 403);
    assert.equal((await kaydet(id, 1, [yeniAdim()])).statusCode, 200);
    assert.equal((await istek(c.kalite, 'GET', `/rota/revizyonlar/${id}`)).statusCode, 200);
    assert.equal((await istek(c.operator, 'GET', `/rota/revizyonlar/${id}`)).statusCode, 403);
    const liste = await tamam<RotaListesiCevabi>(c.kalite, 'GET', '/rota/urunler');
    assert.equal(liste.rotalar.find((r) => r.urun.id === urun)?.acik?.harf, 'A');
  });

  test('3165 a: rota yazımı beş eylemdir; tek eylemi olan yalnız onu yapar, eski toplu anahtar hiçbirini açmaz', async () => {
    const kisi = async (ad: string, islemler: readonly string[]): Promise<Cerez> => {
      const rol = await vt().tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $1) RETURNING id', [`gecici_${ad}`]);
      await vt().sorgu('INSERT INTO rol_islemi (rol_id, islem) SELECT $1, unnest($2::text[])', [rol!.id, [...islemler]]);
      await kisiEkle(ad, rol!.id);
      return girisCerezi(ad);
    };
    const duzenleyen = await kisi('ornekduzen', ['rota.revizyon-yaz']);
    const gonderen = await kisi('ornekgonder', ['rota.onaya-gonder']);
    const eski = await kisi('ornekeski', ['rota.yaz']);
    const urun = await mamulAc();
    for (const cerez of [duzenleyen, gonderen, eski]) assert.equal((await taslakAc(urun, { tur: 'bos' }, cerez)).statusCode, 403);
    // Excel açık taslağı olmayan üründe taslak açacaksa taslak açma eylemini de ister; red hiçbir şey yazmaz.
    const excel = await istek(duzenleyen, 'POST', '/rota/adimlar/toplu-kaydet', { satirlar: [
      { satir: 2, urunId: urun, dayanak: null, opNo: null, operasyonTipiId: tip('TRN'), ad: 'İlk adım', kaynak: { tur: 'makine', id: makineA } },
    ] });
    assert.equal(excel.statusCode, 403, excel.body);
    assert.equal((await vt().tek("SELECT 1 FROM rota_revizyonu WHERE malzeme_id = $1", [urun])), null, 'reddedilen Excel taslak açmaz');
    const { id } = (await taslakAc(urun)).json<KomutCevabi>();
    assert.equal((await kaydet(id, 1, [yeniAdim()], gonderen)).statusCode, 403);
    assert.equal((await kaydet(id, 1, [yeniAdim()], eski)).statusCode, 403);
    const k = await kaydet(id, 1, [yeniAdim()], duzenleyen);
    assert.equal(k.statusCode, 200, k.body);
    const surum = k.json<KomutCevabi>().surum;
    // Ekran düğmeleri sunucunun verdiği komut listesinden çizilir.
    assert.deepEqual((await ayrinti(id, duzenleyen)).komutlar, ['kaydet', 'iptal']);
    // Kopya hedef üründe taslak açar: yalnız düzenleyen kopyalayamaz, hedefte revizyon oluşmaz.
    const hedef = await mamulAc();
    assert.equal((await komut(id, 'kopyala', { hedefUrunId: hedef }, duzenleyen)).statusCode, 403);
    assert.equal((await vt().tek('SELECT 1 FROM rota_revizyonu WHERE malzeme_id = $1', [hedef])), null);
    assert.deepEqual((await ayrinti(id, gonderen)).komutlar, ['onaya-gonder']);
    assert.equal((await istek(eski, 'GET', `/rota/revizyonlar/${id}`)).statusCode, 403, 'eski anahtar okumayı da açmaz');
    assert.equal((await komut(id, 'onaya-gonder', { surum }, duzenleyen)).statusCode, 403);
    assert.equal((await komut(id, 'onaya-gonder', { surum }, eski)).statusCode, 403);
    const g = await komut(id, 'onaya-gonder', { surum }, gonderen);
    assert.equal(g.statusCode, 200, g.body);
  });

  test('#1372: ilk adımında giren olmayan rota kaydedilir ama onaya gitmez', async () => {
    const urun = await mamulAc();
    const { id } = (await taslakAc(urun)).json<KomutCevabi>();
    const k = await kaydet(id, 1, [yeniAdim({ bilesenler: [] }), yeniAdim({ bilesenler: [] })]);
    assert.equal(k.statusCode, 200, k.body);
    const g = await komut(id, 'onaya-gonder', { surum: k.json<KomutCevabi>().surum }, c.planlama);
    assert.equal(g.statusCode, 422);
    assert.equal(g.json<{ mesaj: string }>().mesaj, 'OP 10: giren (hammadde ya da yarı mamul) seçilmeli.');
  });

  test('RT-81: adımın ilk parça seçimi kaydedilir ve okunur; seçimi göndermeyen kayıt adımın seçimini korur, yeni adım ilk parçasız başlar (3648); geçersiz seçim reddedilir', async () => {
    const urun = await mamulAc();
    const { id } = (await taslakAc(urun)).json<KomutCevabi>();
    const k = await kaydet(id, 1, [yeniAdim({ ilkParca: 'her_kurulum' }), yeniAdim()]);
    assert.equal(k.statusCode, 200, k.body);
    const a = await ayrinti(id);
    assert.deepEqual(a.adimlar.map((x) => [x.opNo, x.ilkParca]), [[10, 'her_kurulum'], [20, 'yok']]);
    // Alanı bilmeyen eski görünüm seçimi göndermez: kayıtlı seçim kalır, yeni adım "yok" olur (3648).
    const { ilkParca: _a, ...op10 } = govdeye(a.adimlar[0]!);
    const { ilkParca: _b, ...op20 } = govdeye(a.adimlar[1]!);
    const k2 = await kaydet(id, k.json<KomutCevabi>().surum, [op10, op20, yeniAdim({ bilesenler: [] })]);
    assert.equal(k2.statusCode, 200, k2.body);
    assert.deepEqual((await ayrinti(id)).adimlar.map((x) => [x.opNo, x.ilkParca]), [[10, 'her_kurulum'], [20, 'yok'], [30, 'yok']]);
    const bozuk = await kaydet(id, k2.json<KomutCevabi>().surum, [{ ...yeniAdim(), ilkParca: 'bazen' as never }]);
    assert.equal(bozuk.statusCode, 400);
    const secim = await vt().tx((db) => adimIlkParcaSecimleri(db, [id]));
    assert.deepEqual([...secim].sort(), [[`${id}:10`, 'her_kurulum'], [`${id}:20`, 'yok'], [`${id}:30`, 'yok']]);
    assert.equal((await vt().tx((db) => adimIlkParcaSecimleri(db, []))).size, 0);
  });

  test('1248 a: dal ve birleşen dallar kaydedilir, öncüller türetilir, ayrıntı ve emre giden okuma aynı listeyi verir; alanı bilmeyen kayıt dalı korur; açıkta dal ve kendi dalını birleştirme reddedilir; taslak dışında SQL ile de yazılmaz', async () => {
    const urun = await mamulAc();
    const { id } = (await taslakAc(urun)).json<KomutCevabi>();
    // A: OP10 -> OP20; B: OP30; OP40 ana hatta A ve B'yi birleştirir (akışlı, 5'erli).
    const k = await kaydet(id, 1, [
      yeniAdim({ dal: 'A' }), yeniAdim({ dal: 'A', bilesenler: [] }), yeniAdim({ dal: 'B' }),
      yeniAdim({ birlesen: ['A', 'B'], bagimlilik: 'akisli', devirAdedi: 5, bilesenler: [] }),
    ]);
    assert.equal(k.statusCode, 200, k.body);
    const a = await ayrinti(id);
    assert.deepEqual(a.adimlar.map((x) => [x.opNo, x.dal, x.birlesen]), [[10, 'A', []], [20, 'A', []], [30, 'B', []], [40, null, ['A', 'B']]]);
    assert.deepEqual(a.adimlar.map((x) => x.onculler), [
      [], [{ opNo: 10, tur: 'bekleyen', devirAdedi: null }], [],
      [{ opNo: 20, tur: 'akisli', devirAdedi: 5 }, { opNo: 30, tur: 'akisli', devirAdedi: 5 }],
    ]);
    assert.deepEqual(a.adimlar.map((x) => x.akis.tuketir), [[], [10], [], [20, 30]]);
    const rota = await vt().tx((db) => revizyonGetir(db, id));
    assert.deepEqual(rota?.adimlar.map((x) => [x.dal, x.onculler?.map((o) => o.opNo) ?? null]), [['A', []], ['A', [10]], ['B', []], [null, [20, 30]]]);
    // Alanı bilmeyen eski görünüm dal ve birleşeni göndermez: kayıtlı değerler kalır.
    const eski = a.adimlar.map(govdeye);
    const k2 = await kaydet(id, k.json<KomutCevabi>().surum, eski);
    assert.equal(k2.statusCode, 200, k2.body);
    assert.deepEqual((await ayrinti(id)).adimlar.map((x) => [x.dal, x.birlesen]), [['A', []], ['A', []], ['B', []], [null, ['A', 'B']]]);
    const acik = await kaydet(id, k2.json<KomutCevabi>().surum, [yeniAdim({ dal: 'A' }), yeniAdim({ dal: 'B' }), yeniAdim({ birlesen: ['A'] })]);
    assert.equal(acik.statusCode, 400);
    assert.match(acik.json<{ mesaj: string }>().mesaj, /B dalı hiçbir adımda birleşmiyor/);
    const kendi = await kaydet(id, k2.json<KomutCevabi>().surum, [yeniAdim({ dal: 'A' }), yeniAdim({ dal: 'A', birlesen: ['A'] })]);
    assert.equal(kendi.statusCode, 400);
    const bozuk = await kaydet(id, k2.json<KomutCevabi>().surum, [yeniAdim({ dal: 'a' as never })]);
    assert.equal(bozuk.statusCode, 400);
    // Tek hatlı rota: öncül türetilmez (null), bugünkü bağımlılık kuralı sürer.
    const tek = await mamulAc();
    const t = (await taslakAc(tek)).json<KomutCevabi>();
    assert.equal((await kaydet(t.id, 1, [yeniAdim(), yeniAdim({ bilesenler: [] })])).statusCode, 200);
    assert.deepEqual((await ayrinti(t.id)).adimlar.map((x) => [x.dal, x.onculler]), [[null, null], [null, null]]);
    // Onaya giden revizyonda dal satırı SQL ile de değişmez.
    const g = await komut(id, 'onaya-gonder', { surum: k2.json<KomutCevabi>().surum }, c.planlama);
    assert.equal(g.statusCode, 200, g.body);
    await assert.rejects(vt().sorgu(`UPDATE rota_adim_dali SET dal = 'C' WHERE adim_id IN (SELECT id FROM rota_adimi WHERE revizyon_id = $1)`, [id]), /rota_icerik_kilitli|yalnız taslakta/);
  });

  test('1310 a: hazırlık ve ayar ayrı kaydedilir, süre alanı toplamdır; ayar kapalıyken ayar süresi tutulmaz; alanı bilmeyen kayıt bölümü korur; ayarlı adım ayar süresiz onaya gitmez', async () => {
    const { id } = (await taslakAc(await mamulAc())).json<KomutCevabi>();
    const k = await kaydet(id, 1, [
      yeniAdim({ ayarSuresiDk: null, hazirlikDk: 10, ayar: true, ayarDk: 20 }),
      yeniAdim({ ayarSuresiDk: 15, hazirlikDk: 15, ayar: false, ayarDk: 40, bilesenler: [] }),
    ]);
    assert.equal(k.statusCode, 200, k.body);
    // ROT-4: bölümle çelişen toplam sessizce yok sayılmaz; kuruş farkı çelişki değildir.
    const celiski = await kaydet(id, k.json<KomutCevabi>().surum, [yeniAdim({ ayarSuresiDk: 99, hazirlikDk: 15, ayar: false, ayarDk: null })]);
    assert.equal(celiski.statusCode, 400);
    assert.match(celiski.json<{ mesaj: string }>().mesaj, /Hazırlık toplamı \(99 dk\) hazırlık ve ayar sürelerinin toplamıyla \(15 dk\) aynı değil/);
    assert.equal(celiski.json<{ alan: string }>().alan, 'adimlar.0.ayarSuresiDk');
    const bolum = async () => (await ayrinti(id)).adimlar.map((x) => [x.ayarSuresiDk, x.hazirlikDk, x.ayar, x.ayarDk]);
    assert.deepEqual(await bolum(), [['30.00', '10.00', true, '20.00'], ['15.00', '15.00', false, null]]);
    // Alanı bilmeyen eski görünüm yalnız toplamı yollar: toplam aynıysa bölüm kalır, değiştiyse fark ayara gider.
    const eski = (await ayrinti(id)).adimlar.map(govdeye);
    const k2 = await kaydet(id, k.json<KomutCevabi>().surum, eski);
    assert.equal(k2.statusCode, 200, k2.body);
    assert.deepEqual(await bolum(), [['30.00', '10.00', true, '20.00'], ['15.00', '15.00', false, null]]);
    const k3 = await kaydet(id, k2.json<KomutCevabi>().surum, eski.map((x, i) => (i === 0 ? { ...x, ayarSuresiDk: 45 } : x)));
    assert.equal(k3.statusCode, 200, k3.body);
    assert.deepEqual((await bolum())[0], ['45.00', '10.00', true, '35.00']);
    // Ayar işaretli ama süresi boş: taslakta kalır, onaya gitmez.
    const k4 = await kaydet(id, k3.json<KomutCevabi>().surum, [yeniAdim({ ayarSuresiDk: 10, hazirlikDk: 10, ayar: true, ayarDk: null }), yeniAdim({ ayarSuresiDk: 0, hazirlikDk: 0, ayar: false, bilesenler: [] })]);
    assert.equal(k4.statusCode, 200, k4.body);
    const red = await komut(id, 'onaya-gonder', { surum: k4.json<KomutCevabi>().surum }, c.planlama);
    assert.equal(red.statusCode, 422);
    assert.match(red.body, /ayar işaretli; ayar süresi girilmeli/);
  });

  test('1248 a: dalın ilk adımı girensizse onaya gitmez', async () => {
    const urun = await mamulAc();
    const { id } = (await taslakAc(urun)).json<KomutCevabi>();
    const k = await kaydet(id, 1, [yeniAdim({ dal: 'A' }), yeniAdim({ dal: 'B', bilesenler: [] }), yeniAdim({ birlesen: ['A', 'B'], bilesenler: [] })]);
    assert.equal(k.statusCode, 200, k.body);
    const g = await komut(id, 'onaya-gonder', { surum: k.json<KomutCevabi>().surum }, c.planlama);
    assert.equal(g.statusCode, 422);
    assert.match(g.json<{ mesaj: string }>().mesaj, /hiçbir adımı beklemediği için giren seçilmeli/);
  });

  test('RT-07, RT-31, RT-48: standart taslak on bir adımdır, OP 10..110, tezgahsız, süresiz, yeniden ayar açık', async () => {
    const urun = await mamulAc();
    const ac = await taslakAc(urun, { tur: 'standart' });
    assert.equal(ac.statusCode, 200, ac.body);
    const a = await ayrinti(ac.json<KomutCevabi>().id);
    assert.deepEqual(a.adimlar.map((x) => x.opNo), [10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110]);
    assert.deepEqual(a.adimlar.map((x) => x.ad), [
      'Depo girişi', 'Tornalama', 'Muayene', 'Frezeleme', 'Muayene', 'Tesviye', 'Muayene', 'Markalama', 'Özel proses', 'Son muayene', 'Sevk',
    ]);
    assert.deepEqual(a.adimlar.map((x) => x.operasyonTipi.id).slice(0, 3), [tip('GKK'), tip('TRN'), tip('BM')]);
    assert.equal(a.adimlar.every((x) => x.kaynak === null && x.ayarSuresiDk === null && x.birimSureDk === null && x.yenidenAyar), true);
    assert.equal(a.adimlar.at(-1)?.akis.cikti.tur, 'urun');
    assert.equal(a.adimlar[0]?.akis.cikti.tur, 'ara-hal');
  });

  test('#464: standart rota tipi kimlikle bulur; katalogda kod değişse de taslak açılır', async () => {
    const trn = tip('TRN');
    await vt().tx((db) => db.sorgu("UPDATE istasyonlar_operasyon_tipi SET kod = 'TRN-YENI' WHERE id = $1", [trn]));
    try {
      const ac = await taslakAc(await mamulAc(), { tur: 'standart' });
      assert.equal(ac.statusCode, 200, ac.body);
      assert.equal((await ayrinti(ac.json<KomutCevabi>().id)).adimlar[1]?.operasyonTipi.id, trn);
    } finally {
      await vt().tx((db) => db.sorgu("UPDATE istasyonlar_operasyon_tipi SET kod = 'TRN' WHERE id = $1", [trn]));
    }
  });

  test('#698: standart rota varsayılan şablondur; şablon eklenir, düzenlenir, varsayılan yapılır, ondan taslak açılır; yazma rota.yaz ister', async () => {
    const ilk = (await tamam<SablonlarCevabi>(c.kalite, 'GET', '/rota/sablonlar')).sablonlar;
    const standart = ilk.find((x) => x.varsayilan);
    assert.equal(standart?.ad, 'Standart rota');
    assert.equal(standart?.adimlar.length, 11);
    assert.equal((await istek(c.kalite, 'POST', '/rota/sablonlar/ekle', { ad: 'Yetkisiz', adimlar: [{ operasyonTipiId: tip('TRN'), ad: 'Torna' }] })).statusCode, 403);
    // ROT-4: adımsız şablon kaydedilmez (ondan açılan taslak onaya gidemezdi).
    const bos = await istek(c.planlama, 'POST', '/rota/sablonlar/ekle', { ad: 'Boş şablon', adimlar: [] });
    assert.equal(bos.statusCode, 400);
    assert.match(bos.body, /en az bir adım/);

    const yeni = (await tamam<SablonCevabi>(c.planlama, 'POST', '/rota/sablonlar/ekle', { ad: 'Kısa rota', adimlar: [{ operasyonTipiId: tip('TRN'), ad: 'Torna' }] })).sablon;
    assert.deepEqual([yeni.varsayilan, yeni.adimlar.map((a) => [a.sira, a.operasyonTipi.id, a.ad])], [false, [[1, tip('TRN'), 'Torna']]]);
    assert.equal((await istek(c.planlama, 'POST', '/rota/sablonlar/ekle', { ad: 'Kısa rota', adimlar: [{ operasyonTipiId: tip('BM'), ad: 'Muayene' }] })).statusCode, 409);

    const kayit = await tamam<SablonCevabi>(c.planlama, 'POST', `/rota/sablonlar/${yeni.id}/kaydet`, {
      ad: 'Kısa rota', surum: yeni.surum, adimlar: [{ operasyonTipiId: tip('TRN'), ad: 'Torna' }, { operasyonTipiId: tip('BM'), ad: 'Muayene' }],
    });
    assert.equal(kayit.sablon.adimlar.length, 2);
    assert.equal((await istek(c.planlama, 'POST', `/rota/sablonlar/${yeni.id}/kaydet`, { ad: 'Kısa rota', surum: yeni.surum, adimlar: [{ operasyonTipiId: tip('TRN'), ad: 'Torna' }] })).statusCode, 409);
    assert.equal((await istek(c.planlama, 'POST', `/rota/sablonlar/${yeni.id}/kaydet`, { ad: 'Kısa rota', surum: kayit.sablon.surum, adimlar: [] })).statusCode, 400);

    const urun = await mamulAc();
    const ac = await taslakAc(urun, { tur: 'sablon', sablonId: yeni.id });
    assert.equal(ac.statusCode, 200, ac.body);
    assert.deepEqual((await ayrinti(ac.json<KomutCevabi>().id)).adimlar.map((x) => [x.opNo, x.ad]), [[10, 'Torna'], [20, 'Muayene']]);

    // Varsayılan değişince "standart" yeni varsayılandan açar; eski varsayılan silinebilir olur, varsayılan silinmez.
    await tamam<SablonCevabi>(c.planlama, 'POST', `/rota/sablonlar/${yeni.id}/varsayilan-yap`, { surum: kayit.sablon.surum });
    const ikinci = await taslakAc(await mamulAc(), { tur: 'standart' });
    assert.equal((await ayrinti(ikinci.json<KomutCevabi>().id)).adimlar.length, 2);
    const simdi = (await tamam<SablonlarCevabi>(c.planlama, 'GET', '/rota/sablonlar')).sablonlar;
    const yeniVarsayilan = simdi.find((x) => x.id === yeni.id)!;
    assert.equal((await istek(c.planlama, 'POST', `/rota/sablonlar/${yeni.id}/sil`, { surum: yeniVarsayilan.surum })).statusCode, 422);
    const eski = simdi.find((x) => x.id === standart!.id)!;
    assert.equal(eski.varsayilan, false);
    // Eski varsayılanı geri getir: sonraki testler standart rotayı on bir adım bekler.
    await tamam<SablonCevabi>(c.planlama, 'POST', `/rota/sablonlar/${eski.id}/varsayilan-yap`, { surum: eski.surum });
    // 3273 a: şablondan açılmış rota varken şablon silinmez (409); kullanımdan kalkar, açılmış taslak değişmez.
    const son = (await tamam<SablonlarCevabi>(c.planlama, 'GET', '/rota/sablonlar')).sablonlar.find((x) => x.id === yeni.id)!;
    assert.equal(son.kullanim.revizyon, 2);
    assert.equal((await istek(c.planlama, 'POST', `/rota/sablonlar/${yeni.id}/sil`, { surum: son.surum })).statusCode, 409);
    const kalkti = await tamam<SablonCevabi>(c.planlama, 'POST', `/rota/sablonlar/${yeni.id}/durum`, { aktif: false, surum: son.surum });
    assert.equal(kalkti.sablon.aktif, false);
    assert.equal((await ayrinti(ac.json<KomutCevabi>().id)).adimlar.length, 2);
  });

  test('3273: şablon öneri sözcüğü ve açıklama taşır; kullanılmış şablon silinmez, kullanımdan kalkar; kalkmış şablondan taslak açılmaz; varsayılan kalkmaz', async () => {
    const yeni = (await tamam<SablonCevabi>(c.planlama, 'POST', '/rota/sablonlar/ekle', {
      ad: 'ORN mil şablonu', aciklama: '  ', oneriSozcukleri: ['mil', 'MİL', ' şaft '], adimlar: [{ operasyonTipiId: tip('TRN'), ad: 'Torna' }],
    })).sablon;
    assert.deepEqual([yeni.aciklama, yeni.oneriSozcukleri, yeni.aktif, yeni.kullanim], [null, ['MİL', 'ŞAFT'], true, { revizyon: 0, son: null }]);
    // Kaydette verilmeyen alan korunur.
    const kayit = (await tamam<SablonCevabi>(c.planlama, 'POST', `/rota/sablonlar/${yeni.id}/kaydet`, {
      ad: 'ORN mil şablonu', aciklama: 'Isıl işlemsiz', surum: yeni.surum, adimlar: [{ operasyonTipiId: tip('TRN'), ad: 'Torna' }],
    })).sablon;
    assert.deepEqual([kayit.aciklama, kayit.oneriSozcukleri], ['Isıl işlemsiz', ['MİL', 'ŞAFT']]);
    assert.equal((await istek(c.kalite, 'POST', `/rota/sablonlar/${yeni.id}/durum`, { aktif: false, surum: kayit.surum })).statusCode, 403);

    // Kullanılmamış şablon silinir.
    const gecici = (await tamam<SablonCevabi>(c.planlama, 'POST', '/rota/sablonlar/ekle', { ad: 'ORN geçici', adimlar: [{ operasyonTipiId: tip('TRN'), ad: 'Torna' }] })).sablon;
    const sil = await tamam<SablonlarCevabi>(c.planlama, 'POST', `/rota/sablonlar/${gecici.id}/sil`, { surum: gecici.surum });
    assert.equal(sil.sablonlar.some((x) => x.id === gecici.id), false);

    // Taslak bağı sunucuda yazılır; kullanım sayılır.
    const ac = await taslakAc(await mamulAc(), { tur: 'sablon', sablonId: yeni.id });
    assert.equal(ac.statusCode, 200, ac.body);
    const bag = await vt().tek<{ kaynak_sablon_id: number }>('SELECT kaynak_sablon_id FROM rota_revizyonu WHERE id = $1', [ac.json<KomutCevabi>().id]);
    assert.equal(bag?.kaynak_sablon_id, yeni.id);
    const sayili = (await tamam<SablonlarCevabi>(c.planlama, 'GET', '/rota/sablonlar')).sablonlar.find((x) => x.id === yeni.id)!;
    assert.equal(sayili.kullanim.revizyon, 1);
    assert.match(sayili.kullanim.son ?? '', /^\d{4}-\d{2}-\d{2}T/);

    // Kullanılmış şablon silinmez; veritabanı bağı da tutar (servis atlansa bile).
    const sil409 = await istek(c.planlama, 'POST', `/rota/sablonlar/${yeni.id}/sil`, { surum: sayili.surum });
    assert.equal(sil409.statusCode, 409);
    assert.match(sil409.body, /kullanımdan kaldırılabilir/);
    await assert.rejects(vt().tx(async (db) => {
      await db.sorgu('DELETE FROM rota_sablon_adimi WHERE sablon_id = $1', [yeni.id]);
      await db.sorgu('DELETE FROM rota_sablonu WHERE id = $1', [yeni.id]);
    }), /rota_revizyonu_kaynak_sablon_bagi/);

    // Kullanımdan kalkan şablondan taslak açılmaz; geri alınınca açılır.
    const kalkti = (await tamam<SablonCevabi>(c.planlama, 'POST', `/rota/sablonlar/${yeni.id}/durum`, { aktif: false, surum: sayili.surum })).sablon;
    assert.equal(kalkti.aktif, false);
    const red = await taslakAc(await mamulAc(), { tur: 'sablon', sablonId: yeni.id });
    assert.equal(red.statusCode, 422);
    assert.match(red.body, /kullanımdan kaldırılmış/);
    assert.equal((await istek(c.planlama, 'POST', `/rota/sablonlar/${yeni.id}/varsayilan-yap`, { surum: kalkti.surum })).statusCode, 422);
    const dondu = (await tamam<SablonCevabi>(c.planlama, 'POST', `/rota/sablonlar/${yeni.id}/durum`, { aktif: true, surum: kalkti.surum })).sablon;
    assert.equal((await taslakAc(await mamulAc(), { tur: 'sablon', sablonId: yeni.id })).statusCode, 200);
    assert.equal((await istek(c.planlama, 'POST', `/rota/sablonlar/${yeni.id}/durum`, { aktif: false, surum: kalkti.surum })).statusCode, 409, 'eski sürüm');

    // Varsayılan şablon kullanımdan kalkmaz; veritabanı kısıtı da tutar.
    const varsayilan = (await tamam<SablonlarCevabi>(c.planlama, 'GET', '/rota/sablonlar')).sablonlar.find((x) => x.varsayilan)!;
    assert.equal((await istek(c.planlama, 'POST', `/rota/sablonlar/${varsayilan.id}/durum`, { aktif: false, surum: varsayilan.surum })).statusCode, 422);
    await assert.rejects(vt().sorgu('UPDATE rota_sablonu SET aktif = false WHERE id = $1', [varsayilan.id]), /rota_sablonu_varsayilan_aktif/);
    assert.equal(dondu.aktif, true);
  });

  test('3273: şablondan açılan adım istasyon ve süreyi katalogdan alır; katalogda değer yoksa alan boş kalır', async () => {
    const trn = tip('TRN');
    const bm = tip('BM');
    const eski = await vt().tek<{ a: string | null; b: string | null; i: number | null }>(
      'SELECT varsayilan_ayar_dk::text AS a, varsayilan_birim_dk::text AS b, varsayilan_istasyon_id AS i FROM istasyonlar_operasyon_tipi WHERE id = $1', [trn]);
    const eskiBm = await vt().tek<{ a: string | null; b: string | null; i: number | null }>(
      'SELECT varsayilan_ayar_dk::text AS a, varsayilan_birim_dk::text AS b, varsayilan_istasyon_id AS i FROM istasyonlar_operasyon_tipi WHERE id = $1', [bm]);
    await vt().sorgu('UPDATE istasyonlar_operasyon_tipi SET varsayilan_ayar_dk = 35, varsayilan_birim_dk = 4.5, varsayilan_istasyon_id = $2 WHERE id = $1', [trn, istasyonA]);
    await vt().sorgu('UPDATE istasyonlar_operasyon_tipi SET varsayilan_ayar_dk = NULL, varsayilan_birim_dk = NULL, varsayilan_istasyon_id = NULL WHERE id = $1', [bm]);
    try {
      const sablon = (await tamam<SablonCevabi>(c.planlama, 'POST', '/rota/sablonlar/ekle', {
        ad: 'ORN katalog şablonu', adimlar: [{ operasyonTipiId: trn, ad: 'Torna' }, { operasyonTipiId: bm, ad: 'Muayene' }],
      })).sablon;
      const ac = await taslakAc(await mamulAc(), { tur: 'sablon', sablonId: sablon.id });
      assert.equal(ac.statusCode, 200, ac.body);
      const [a, b] = (await ayrinti(ac.json<KomutCevabi>().id)).adimlar;
      assert.deepEqual([a?.kaynak?.tur, a?.kaynak?.id, Number(a?.ayarSuresiDk), Number(a?.islemSuresiDk), a?.ayar], ['istasyon', istasyonA, 35, 4.5, true]);
      assert.deepEqual([b?.kaynak, b?.ayarSuresiDk, b?.islemSuresiDk], [null, null, null]);
    } finally {
      await vt().sorgu('UPDATE istasyonlar_operasyon_tipi SET varsayilan_ayar_dk = $2, varsayilan_birim_dk = $3, varsayilan_istasyon_id = $4 WHERE id = $1', [trn, eski?.a ?? null, eski?.b ?? null, eski?.i ?? null]);
      await vt().sorgu('UPDATE istasyonlar_operasyon_tipi SET varsayilan_ayar_dk = $2, varsayilan_birim_dk = $3, varsayilan_istasyon_id = $4 WHERE id = $1', [bm, eskiBm?.a ?? null, eskiBm?.b ?? null, eskiBm?.i ?? null]);
    }
  });

  test('#688: karttaki operasyonlar ilk taslağa aktarılır; kod tipe eşlenir, eşleşmeyen varsayılan tiple kalır; rotası olan üründe ve operasyonsuz kartta reddedilir', async () => {
    const urun = await kartAc('yarimamul', 'aktif', [{ no: 20, kod: 'BM', ad: 'Muayene' }, { no: 10, kod: 'trn', ad: 'Torna' }, { no: 30, kod: 'YOK', ad: 'Boya' }]);
    const once = await tamam<UrunRevizyonlariCevabi>(c.planlama, 'GET', `/rota/urunler/${urun}`);
    assert.deepEqual(once.kartOperasyonlari, { sayi: 3, eslesmeyen: ['Boya'] });
    // 4310: kartta istasyon yoktur; istasyon ve süre operasyon tipinin katalog değerinden gelir (şablon yoluyla aynı), değeri olmayan boş kalır.
    const trn = tip('TRN');
    const bm = tip('BM');
    const eskiler = await vt().sorgu<{ id: number; a: string | null; b: string | null; i: number | null }>(
      'SELECT id, varsayilan_ayar_dk::text AS a, varsayilan_birim_dk::text AS b, varsayilan_istasyon_id AS i FROM istasyonlar_operasyon_tipi WHERE id = ANY($1)', [[trn, bm]]);
    await vt().sorgu('UPDATE istasyonlar_operasyon_tipi SET varsayilan_ayar_dk = 20, varsayilan_birim_dk = 3, varsayilan_istasyon_id = $2 WHERE id = $1', [trn, istasyonA]);
    await vt().sorgu('UPDATE istasyonlar_operasyon_tipi SET varsayilan_ayar_dk = NULL, varsayilan_birim_dk = NULL, varsayilan_istasyon_id = NULL WHERE id = $1', [bm]);
    let ac;
    try {
      ac = await taslakAc(urun, { tur: 'kart' });
    } finally {
      for (const e of eskiler) {
        await vt().sorgu('UPDATE istasyonlar_operasyon_tipi SET varsayilan_ayar_dk = $2, varsayilan_birim_dk = $3, varsayilan_istasyon_id = $4 WHERE id = $1', [e.id, e.a, e.b, e.i]);
      }
    }
    assert.equal(ac.statusCode, 200, ac.body);
    const a = await ayrinti(ac.json<KomutCevabi>().id);
    assert.deepEqual(a.adimlar.map((x) => [x.opNo, x.ad, x.operasyonTipi.id]), [[10, 'Torna', tip('TRN')], [20, 'Muayene', tip('BM')], [30, 'Boya', a.adimlar[2]?.operasyonTipi.id]]);
    assert.equal(a.adimlar[2]?.operasyonTipi.aktif, true);
    const [torna, muayene] = a.adimlar;
    assert.deepEqual([torna?.kaynak?.tur, torna?.kaynak?.id, Number(torna?.ayarSuresiDk), Number(torna?.islemSuresiDk), torna?.ayar], ['istasyon', istasyonA, 20, 3, true]);
    assert.deepEqual([muayene?.kaynak, muayene?.ayarSuresiDk, muayene?.islemSuresiDk], [null, null, null]);
    // Rotası olan üründe kart önerisi gelmez ve karttan ikinci kez açılmaz.
    assert.equal((await tamam<UrunRevizyonlariCevabi>(c.planlama, 'GET', `/rota/urunler/${urun}`)).kartOperasyonlari, null);
    assert.equal((await komut(ac.json<KomutCevabi>().id, 'iptal', { surum: 1 }, c.planlama)).statusCode, 200);
    assert.equal((await taslakAc(urun, { tur: 'kart' })).statusCode, 409);
    const bos = await mamulAc();
    assert.equal((await tamam<UrunRevizyonlariCevabi>(c.planlama, 'GET', `/rota/urunler/${bos}`)).kartOperasyonlari, null);
    assert.equal((await taslakAc(bos, { tur: 'kart' })).statusCode, 422);
  });

  test('#688: onaylanan kartın ilk taslağı iş taramasıyla kendiliğinden açılır; açanı kartı onaya gönderendir (520 2 b); rotası olan kart yeniden açılmaz', async () => {
    const urun = await kartAc('mamul', 'aktif', [{ no: 10, kod: 'TRN', ad: 'Torna' }]);
    const taslakta = await kartAc('mamul', 'taslak', [{ no: 10, kod: 'TRN', ad: 'Torna' }]);
    const operasyonsuz = await mamulAc();
    const revizyonlar = (id: number) => vt().tx((db) => db.sorgu<{ id: number; durum: string; acan: number; gonderen: number; onaylayan: number }>(
      `SELECT r.id, r.durum, r.acan_kisi_id AS acan, COALESCE(k.gonderen_kisi_id, k.acan_kisi_id) AS gonderen, k.onaylayan_kisi_id AS onaylayan
         FROM rota_revizyonu r JOIN malzeme_katalog_karti k ON k.no = r.malzeme_id WHERE r.malzeme_id = $1`, [id]));
    assert.equal(await isiBirKezCalistir(vt(), isler[0]!), 'tamam');
    const [ilk, ...fazla] = await revizyonlar(urun);
    assert.equal(fazla.length, 0);
    assert.equal(ilk?.durum, 'taslak');
    assert.equal(ilk?.acan, ilk?.gonderen);
    assert.notEqual(ilk?.acan, ilk?.onaylayan);
    assert.deepEqual((await ayrinti(ilk!.id)).adimlar.map((x) => [x.opNo, x.ad, x.operasyonTipi.id]), [[10, 'Torna', tip('TRN')]]);
    assert.equal((await revizyonlar(taslakta)).length, 0);
    assert.equal((await revizyonlar(operasyonsuz)).length, 0);
    // Taslak iptal edilse de iş onu yeniden açmaz: kart yalnız ilk rotayı besler.
    assert.equal((await komut(ilk!.id, 'iptal', { surum: 1 }, c.planlama)).statusCode, 200);
    await isiBirKezCalistir(vt(), isler[0]!);
    assert.equal((await revizyonlar(urun)).length, 1);
  });

  test('#688: Reçete ve Rota açılırken karttan taslaklar taramayı beklemeden açılır; ikinci çağrı açmaz; rota.yaz yoksa 403', async () => {
    const urun = await kartAc('mamul', 'aktif', [{ no: 10, kod: 'TRN', ad: 'Torna' }]);
    assert.equal((await istek(c.operator, 'POST', '/rota/karttan-taslaklar')).statusCode, 403);
    const ilk = await istek(c.planlama, 'POST', '/rota/karttan-taslaklar');
    assert.equal(ilk.statusCode, 200);
    assert.ok(ilk.json<{ acilan: number }>().acilan >= 1);
    const revizyon = await vt().tx((db) => db.sorgu<{ durum: string }>('SELECT durum FROM rota_revizyonu WHERE malzeme_id = $1', [urun]));
    assert.deepEqual(revizyon.map((r) => r.durum), ['taslak']);
    assert.deepEqual((await istek(c.planlama, 'POST', '/rota/karttan-taslaklar')).json(), { acilan: 0 });
  });

  test('RT-02: açık revizyon varken ikinci taslak açılamaz (409); RT-57 dışı kart ve mamul olmayan karta rota açılamaz', async () => {
    const urun = await mamulAc();
    assert.equal((await taslakAc(urun)).statusCode, 200);
    assert.equal((await taslakAc(urun)).statusCode, 409);
    const hammadde = await hammaddeAc();
    const red = await taslakAc(hammadde);
    assert.equal(red.statusCode, 422);
    assert.match(red.json<{ mesaj: string }>().mesaj, /mamul/);
  });

  test('RT-20, RT-30, RT-32, 3252 b: kaydet sürümü artırır; numara sıradan 10, 20, 30 verilir ve her kayıtta yeniden dizilir; adım operasyonunu korur; bilinmeyen numara ve eski sürüm reddedilir', async () => {
    const urun = await mamulAc();
    const { id } = (await taslakAc(urun)).json<KomutCevabi>();
    const ilk = await kaydet(id, 1, [yeniAdim({ ad: 'Bir' }), yeniAdim({ ad: 'İki' }), yeniAdim({ ad: 'Üç' })]);
    assert.equal(ilk.json<KomutCevabi>().surum, 2);
    let a = await ayrinti(id);
    assert.deepEqual(a.adimlar.map((x) => x.opNo), [10, 20, 30]);
    const eski = await kaydet(id, 1, a.adimlar.map(govdeye));
    assert.equal(eski.statusCode, 409);
    // Eski sürüm çekirdeğin ortak iletisiyle döner; ortak istemci yenileme akışını bununla tanır (B12).
    assert.equal(eski.json<{ ayrinti?: { neden?: string } }>().ayrinti?.neden, 'eski-surum');
    assert.equal((await kaydet(id, 2, [yeniAdim({ opNo: 70 })])).statusCode, 400);
    // Adım tipi istasyonlar kataloğuna bağlıdır (RG1 a): katalogda olmayan tip taslakta da veritabanınca reddedilir.
    await assert.rejects(
      vt().sorgu('UPDATE rota_adimi SET operasyon_tipi_id = 2147483647 WHERE revizyon_id = $1', [id]),
      /rota_adimi_operasyon_tipi_bagi/,
    );
    // OP 30 silinir, OP 10 çoğaltılır (araya), yeni bir adım eklenir: numaralar sıradan yeniden dizilir; İki eski OP 20 operasyonunu korur.
    const kimlikler = async () => vt().sorgu<{ op: number; k: number }>('SELECT op_no AS op, operasyon_id AS k FROM rota_adimi WHERE revizyon_id = $1 ORDER BY sira', [id]);
    const once = await kimlikler();
    const [bir, iki] = a.adimlar;
    if (!bir || !iki) throw new Error('adım yok');
    const ikinci = await kaydet(id, 2, [govdeye(bir), { ...govdeye(bir), opNo: null }, govdeye(iki), yeniAdim({ ad: 'Dört' })]);
    assert.equal(ikinci.statusCode, 200, ikinci.body);
    a = await ayrinti(id);
    assert.deepEqual(a.adimlar.map((x) => [x.opNo, x.ad]), [[10, 'Bir'], [20, 'Bir'], [30, 'İki'], [40, 'Dört']]);
    const sonra = await kimlikler();
    assert.equal(sonra[0]?.k, once[0]?.k);
    assert.equal(sonra[2]?.k, once[1]?.k, 'İki, OP 30 olsa da eski OP 20 operasyonudur');
    assert.ok(![once[0]?.k, once[1]?.k, once[2]?.k].includes(sonra[1]?.k), 'çoğaltılan adım yeni operasyondur');
    // Yer değiştirme: Dört başa alınınca 10 olur, ötekiler kayar.
    const ucuncu = await kaydet(id, 3, [govdeye(a.adimlar[3]!), ...a.adimlar.slice(0, 3).map(govdeye), yeniAdim()]);
    assert.equal(ucuncu.statusCode, 200, ucuncu.body);
    assert.deepEqual((await ayrinti(id)).adimlar.map((x) => [x.opNo, x.ad]), [[10, 'Dört'], [20, 'Bir'], [30, 'Bir'], [40, 'İki'], [50, 'Deneme adım']]);
    assert.equal((await kimlikler())[0]?.k, sonra[3]?.k);
  });

  test('3250-2 D2: revizyon verilen talimat okuma ve yazması numarayı o revizyonun adımına çözer; verilmezse yürürlükteki rotanın', async () => {
    const urun = await mamulAc();
    const yid = await yururlugeAlinmisRota(urun, [yeniAdim({ ad: 'Kesim' }), yeniAdim({ ad: 'Taşlama' })]);
    await tamam(c.cam, 'POST', `/rota/urunler/${urun}/talimat-yaz`, { opNo: 10, metin: 'Kesim talimatı', okunanSurum: null });
    const t = (await taslakAc(urun, { tur: 'revizyon', revizyonId: yid })).json<KomutCevabi>();
    const once = await ayrinti(t.id);
    // Taslakta başa yeni adım eklenir: taslağın OP 10'u yeni operasyondur, Kesim OP 20 olur.
    assert.equal((await kaydet(t.id, t.surum, [yeniAdim({ ad: 'Çapak' }), ...once.adimlar.map(govdeye)])).statusCode, 200);
    const metin = async (yol: string) => (await tamam<TalimatlarCevabi>(c.planlama, 'GET', yol)).surumler[0]?.metin ?? null;
    assert.equal(await metin(`/rota/urunler/${urun}/talimatlar/10`), 'Kesim talimatı', 'yürürlükteki rotada OP 10 Kesim');
    assert.equal(await metin(`/rota/urunler/${urun}/talimatlar/10?revizyonId=${t.id}`), null, 'taslağın OP 10 Çapak');
    assert.equal(await metin(`/rota/urunler/${urun}/talimatlar/20?revizyonId=${t.id}`), 'Kesim talimatı');
    await tamam(c.cam, 'POST', `/rota/urunler/${urun}/talimat-yaz`, { opNo: 10, revizyonId: t.id, metin: 'Çapak talimatı', okunanSurum: null });
    assert.equal(await metin(`/rota/urunler/${urun}/talimatlar/10`), 'Kesim talimatı', 'taslağa yazılan talimat yürürlükteki Kesim\'i değiştirmez');
    // Başka ürünün revizyonu verilirse numara bulunmaz.
    const baska = await mamulAc();
    assert.equal((await istek(c.cam, 'POST', `/rota/urunler/${baska}/talimat-yaz`, { opNo: 10, revizyonId: t.id, metin: 'Yanlış', okunanSurum: null })).statusCode, 400);
  });

  test('RT-33, RT-34, RT-47: ilk adım bekleyen kaydedilir; devir adedi olmadan akışlı ve tek makinede en küçük parça reddedilir', async () => {
    const urun = await mamulAc();
    const { id } = (await taslakAc(urun)).json<KomutCevabi>();
    assert.equal((await kaydet(id, 1, [yeniAdim(), yeniAdim({ bagimlilik: 'akisli' })])).statusCode, 400);
    assert.equal((await kaydet(id, 1, [yeniAdim({ enKucukParca: 4 })])).statusCode, 400);
    const k = await kaydet(id, 1, [yeniAdim({ bagimlilik: 'akisli', devirAdedi: 5 }), yeniAdim({ bagimlilik: 'akisli', devirAdedi: 5 })]);
    assert.equal(k.statusCode, 200, k.body);
    const a = await ayrinti(id);
    assert.deepEqual(a.adimlar.map((x) => [x.bagimlilik, x.devirAdedi]), [['bekleyen', null], ['akisli', 5]]);
    assert.deepEqual(a.adimlar[1]?.akis.tuketir, [10]);
  });

  test('RT-37, RT-39: bilinmeyen operasyon tipi ve adımın kendi makinesini aday yazmak reddedilir; aday makine ve kişi kaydedilir', async () => {
    const urun = await mamulAc();
    const { id } = (await taslakAc(urun)).json<KomutCevabi>();
    assert.equal((await kaydet(id, 1, [yeniAdim({ operasyonTipiId: 2147483000 })])).statusCode, 400);
    assert.equal((await kaydet(id, 1, [yeniAdim({ adaylar: [{ kaynak: { tur: 'makine', id: makineA }, ayarSuresiDk: null, birimSureDk: null }] })])).statusCode, 400);
    const k = await kaydet(id, 1, [yeniAdim({ adaylar: [
      { kaynak: { tur: 'makine', id: makineB }, ayarSuresiDk: null, birimSureDk: 1.5 }, { kaynak: { tur: 'kisi', id: operatorId }, ayarSuresiDk: 10, birimSureDk: 3 },
    ] })]);
    assert.equal(k.statusCode, 200, k.body);
    assert.deepEqual((await ayrinti(id)).adimlar[0]?.adaylar.map((x) => [x.kaynak.tur, x.kaynak.kod ?? x.kaynak.ad, x.kaynak.istasyon?.kod ?? null, x.birimSureDk]),
      [['makine', 'RT-MB', 'RT-B', '1.5000'], ['kisi', 'Deneme operator', null, '3.0000']]);
  });

  test('1737 c: aday kaynağın işlem ve hazırlık süresi onaya göndermede zorunlu; taslakta boş kalabilir, hazırlık 0 yeterli', async () => {
    const urun = await mamulAc();
    const { id } = (await taslakAc(urun)).json<KomutCevabi>();
    const aday = (ayar: number | null, birim: number | null) => [yeniAdim({ adaylar: [{ kaynak: { tur: 'makine', id: makineB }, ayarSuresiDk: ayar, birimSureDk: birim }] })];
    const k1 = await kaydet(id, 1, aday(null, null));
    assert.equal(k1.statusCode, 200, k1.body);
    const g1 = await komut(id, 'onaya-gonder', { surum: k1.json<KomutCevabi>().surum }, c.planlama);
    assert.equal(g1.statusCode, 422);
    assert.match(g1.body, /aday kaynağın işlem süresi/);
    const k2 = await kaydet(id, k1.json<KomutCevabi>().surum, aday(null, 2));
    assert.equal(k2.statusCode, 200, k2.body);
    const g2 = await komut(id, 'onaya-gonder', { surum: k2.json<KomutCevabi>().surum }, c.planlama);
    assert.equal(g2.statusCode, 422);
    assert.match(g2.body, /aday kaynağın hazırlık süresi/);
    const k3 = await kaydet(id, k2.json<KomutCevabi>().surum, aday(0, 2));
    assert.equal(k3.statusCode, 200, k3.body);
    const g3 = await komut(id, 'onaya-gonder', { surum: k3.json<KomutCevabi>().surum }, c.planlama);
    assert.equal(g3.statusCode, 200, g3.body);
  });

  test('ROT-4: onaya göndermede bütün sorunlar tek iletide gelir; tek sorun eski iletisiyle kalır', async () => {
    const { id } = (await taslakAc(await mamulAc())).json<KomutCevabi>();
    const k = await kaydet(id, 1, [
      yeniAdim({ birimSureDk: null, ayarSuresiDk: null, hazirlikDk: null, ayar: false, ayarDk: null }),
      yeniAdim({ bagimlilik: 'bagimsiz', bilesenler: [], birimSureDk: null }),
    ]);
    assert.equal(k.statusCode, 200, k.body);
    const red = await komut(id, 'onaya-gonder', { surum: k.json<KomutCevabi>().surum }, c.planlama);
    assert.equal(red.statusCode, 422);
    const ileti = red.json<{ mesaj: string }>().mesaj;
    assert.match(ileti, /^Onaya gönderilemez, 4 sorun var: /);
    for (const parca of [/OP 10: işlem süresi girilmeli/, /OP 10: hazırlık süresi girilmeli/, /OP 20: önceki adımı beklemediği için giren seçilmeli/, /OP 20: işlem süresi girilmeli/]) {
      assert.match(ileti, parca);
    }
  });

  test('RT-08, RT-09, RT-38: adımsız ve süresiz revizyon onaya gitmez; pasif makine kaydedilmez, sonradan pasifleşen makineyle onaya gitmez; kaynağı atanmamış adımla gider', async () => {
    const urun = await mamulAc();
    const { id } = (await taslakAc(urun)).json<KomutCevabi>();
    assert.equal((await komut(id, 'onaya-gonder', { surum: 1 }, c.planlama)).statusCode, 422);
    await kaydet(id, 1, [yeniAdim({ birimSureDk: null })]);
    assert.equal((await komut(id, 'onaya-gonder', { surum: 2 }, c.planlama)).statusCode, 422);
    const gecici = await tamam<{ id: number; surum: number }>(c.yonetici, 'POST', '/makineler', { kod: 'RT-MP', ad: 'Deneme pasiflenecek', istasyonId: istasyonA });
    assert.equal((await kaydet(id, 2, [yeniAdim({ kaynak: { tur: 'makine', id: 999_999 } })])).statusCode, 400);
    assert.equal((await kaydet(id, 2, [yeniAdim({ kaynak: { tur: 'makine', id: gecici.id } })])).statusCode, 200);
    await tamam(c.yonetici, 'POST', `/makineler/${gecici.id}/guncelle`, { kod: 'RT-MP', ad: 'Deneme pasiflenecek', istasyonId: istasyonA, aktif: false, surum: gecici.surum });
    const red = await komut(id, 'onaya-gonder', { surum: 3 }, c.planlama);
    assert.equal(red.statusCode, 422);
    assert.match(red.json<{ mesaj: string }>().mesaj, /makine ya da kişi/);
    await kaydet(id, 3, [yeniAdim({ kaynak: null })]);
    const g = await komut(id, 'onaya-gonder', { surum: 4 }, c.planlama);
    assert.equal(g.statusCode, 200, g.body);
    assert.equal(g.json<KomutCevabi>().durum, 'onay_bekliyor');
  });

  test('RT-04, RT-19, RT-13: onay bekleyen revizyon kaydedilemez ve içeriği SQL ile de yazılamaz; geri gönderilince yeniden taslak olur', async () => {
    const urun = await mamulAc();
    const { id } = (await taslakAc(urun)).json<KomutCevabi>();
    await kaydet(id, 1, [yeniAdim()]);
    const g = await komut(id, 'onaya-gonder', { surum: 2 }, c.planlama);
    assert.equal((await kaydet(id, 3, [yeniAdim()])).statusCode, 409);
    await assert.rejects(vt().sorgu('DELETE FROM rota_adimi WHERE revizyon_id = $1', [id]), /rota_icerik_kilitli|yalnız taslakta/);
    const neden = 'Kaba tornada birim süre eksik.';
    assert.equal((await komut(id, 'geri-gonder', { surum: g.json<KomutCevabi>().surum, neden }, c.planlama)).statusCode, 403);
    const geri = await komut(id, 'geri-gonder', { surum: g.json<KomutCevabi>().surum, neden }, c.mudur);
    assert.equal(geri.statusCode, 200, geri.body);
    assert.equal(geri.json<KomutCevabi>().durum, 'taslak');
    assert.equal((await kaydet(id, geri.json<KomutCevabi>().surum, [yeniAdim()])).statusCode, 200);
  });

  test('ROT-3: geri gönderme nedensiz yapılamaz; neden revizyonda görünür ve yeniden onaya gönderilince boşalır', async () => {
    const { id } = (await taslakAc(await mamulAc())).json<KomutCevabi>();
    await kaydet(id, 1, [yeniAdim()]);
    const g = (await komut(id, 'onaya-gonder', { surum: 2 }, c.planlama)).json<KomutCevabi>();
    assert.equal((await ayrinti(id)).revizyon.geriGondermeNedeni, null);
    for (const govde of [{ surum: g.surum }, { surum: g.surum, neden: '   ' }, { surum: g.surum, neden: 'x'.repeat(501) }]) {
      assert.equal((await komut(id, 'geri-gonder', govde, c.mudur)).statusCode, 400);
    }
    assert.equal((await ayrinti(id)).revizyon.durum, 'onay_bekliyor');
    const geri = await komut(id, 'geri-gonder', { surum: g.surum, neden: '  Ayar süresini kontrol et.  ' }, c.mudur);
    assert.equal(geri.statusCode, 200, geri.body);
    assert.equal((await ayrinti(id)).revizyon.geriGondermeNedeni, 'Ayar süresini kontrol et.');
    const yeniden = await komut(id, 'onaya-gonder', { surum: geri.json<KomutCevabi>().surum }, c.planlama);
    assert.equal(yeniden.statusCode, 200, yeniden.body);
    assert.equal((await ayrinti(id)).revizyon.geriGondermeNedeni, null);
    const defter = await vt().sorgu<{ yeni: string | null }>(
      "SELECT alanlar->'geri_gonderme_nedeni'->>'yeni' AS yeni FROM denetim_degisiklik WHERE tablo = 'rota_revizyonu' AND anahtar = $1::jsonb AND alanlar ? 'geri_gonderme_nedeni' ORDER BY id",
      [JSON.stringify({ id })],
    );
    assert.deepEqual(defter.map((d) => d.yeni), ['Ayar süresini kontrol et.', null]);
  });

  test('ana sayfa revizyon özeti ürün listesinden sayılanla aynıdır; okuma oturumla açılır', async () => {
    const taslak = (await taslakAc(await mamulAc())).json<KomutCevabi>();
    await kaydet(taslak.id, 1, [yeniAdim()]);
    const onayda = (await taslakAc(await mamulAc())).json<KomutCevabi>();
    await kaydet(onayda.id, 1, [yeniAdim()]);
    assert.equal((await komut(onayda.id, 'onaya-gonder', { surum: 2 }, c.planlama)).statusCode, 200);
    await yururlugeAlinmisRota(await mamulAc(), [yeniAdim()]);
    const liste = (await tamam<RotaListesiCevabi>(c.kalite, 'GET', '/rota/urunler')).rotalar;
    const beklenen = { acikRevizyon: liste.filter((r) => r.acik !== null).length, onayBekleyen: liste.filter((r) => r.acik?.durum === 'onay_bekliyor').length };
    assert.ok(beklenen.acikRevizyon >= 2 && beklenen.onayBekleyen >= 1 && liste.some((r) => r.acik === null));
    assert.deepEqual(await tamam(c.kalite, 'GET', '/rota/revizyon-ozeti'), beklenen);
    assert.equal((await app.inject({ method: 'GET', url: '/api/rota/revizyon-ozeti' })).statusCode, 401);
  });

  test('RT-18, RT-22, RT-17: kalite onaylayamaz; ayar açıkken gönderen yönetici onaylayamaz, müdür onaylar; varsayılan kapalıyken gönderen kendisi onaylar ve dört gözsüz işaretlenir', async () => {
    await tamam(c.yonetici, 'POST', '/ayarlar/rota.dort-goz/degistir', { deger: true });
    try {
      const urun = await mamulAc();
      const { id } = (await tamam<KomutCevabi>(c.yonetici, 'POST', `/rota/urunler/${urun}/taslak-ac`, { kaynak: { tur: 'bos' } }));
      await kaydet(id, 1, [yeniAdim()], c.yonetici);
      const g = await komut(id, 'onaya-gonder', { surum: 2 }, c.yonetici);
      const surum = g.json<KomutCevabi>().surum;
      assert.equal((await komut(id, 'onayla', { surum, yururlugeAl: false }, c.kalite)).statusCode, 403);
      const red = await komut(id, 'onayla', { surum, yururlugeAl: false }, c.yonetici);
      assert.equal(red.statusCode, 403);
      assert.match(red.json<{ mesaj: string }>().mesaj, /onaylayamazsın/);
      assert.deepEqual((await ayrinti(id, c.yonetici)).komutlar, ['geri-gonder', 'kopyala']);
      const o = await komut(id, 'onayla', { surum, yururlugeAl: false }, c.mudur);
      assert.equal(o.statusCode, 200, o.body);
      const a = await ayrinti(id);
      assert.equal(a.revizyon.onaylayan?.ad, 'Deneme mudur');
      assert.equal(a.revizyon.gonderen?.ad, 'Deneme Yönetici');
      assert.deepEqual(a.revizyon.duzenleyenler.map((d) => d.ad), ['Deneme Yönetici']);
      assert.equal(a.revizyon.dortGozsuzOnay, false);
    } finally {
      await tamam(c.yonetici, 'POST', '/ayarlar/rota.dort-goz/degistir', { deger: false });
    }

    // Kullanıcı kararı: ayar varsayılan kapalı; gönderen kendisi onaylar, kayıt dört gözsüz işaretlenir.
    const urun2 = await mamulAc();
    const t = await tamam<KomutCevabi>(c.yonetici, 'POST', `/rota/urunler/${urun2}/taslak-ac`, { kaynak: { tur: 'bos' } });
    await kaydet(t.id, 1, [yeniAdim()], c.yonetici);
    const g2 = await komut(t.id, 'onaya-gonder', { surum: 2 }, c.yonetici);
    const o2 = await komut(t.id, 'onayla', { surum: g2.json<KomutCevabi>().surum, yururlugeAl: false }, c.yonetici);
    assert.equal(o2.statusCode, 200, o2.body);
    assert.equal((await ayrinti(t.id)).revizyon.dortGozsuzOnay, true);

    // Veritabanı kısıtı da korur: düzenleyen kişiyi onaylayan yazan güncelleme reddedilir.
    const urun3 = await mamulAc();
    const t3 = await tamam<KomutCevabi>(c.yonetici, 'POST', `/rota/urunler/${urun3}/taslak-ac`, { kaynak: { tur: 'bos' } });
    await kaydet(t3.id, 1, [yeniAdim()], c.yonetici);
    await komut(t3.id, 'onaya-gonder', { surum: 2 }, c.planlama);
    await assert.rejects(
      vt().sorgu("UPDATE rota_revizyonu SET durum = 'onayli', onaylayan_kisi_id = $2, onaylama = now() WHERE id = $1", [t3.id, yoneticiId]),
      /düzenleyen|rota_revizyonu_dort_goz/,
    );
  });

  test('RT-10, RT-11, RT-12, RT-01: yalnız onaylanan yürürlüğü değiştirmez; yürürlüğe alınınca önceki onaylıya döner; tek yürürlükte', async () => {
    const urun = await mamulAc();
    const a = await yururlugeAlinmisRota(urun, [yeniAdim()]);
    const b = (await taslakAc(urun, { tur: 'revizyon', revizyonId: a })).json<KomutCevabi>().id;
    const k = await kaydet(b, 1, [yeniAdim(), yeniAdim()]);
    const g = await komut(b, 'onaya-gonder', { surum: k.json<KomutCevabi>().surum }, c.planlama);
    const o = await komut(b, 'onayla', { surum: g.json<KomutCevabi>().surum, yururlugeAl: false }, c.mudur);
    assert.equal(o.json<KomutCevabi>().durum, 'onayli');
    let revizyonlar = (await tamam<UrunRevizyonlariCevabi>(c.planlama, 'GET', `/rota/urunler/${urun}`)).revizyonlar;
    assert.deepEqual(revizyonlar.map((r) => [r.harf, r.durum]), [['A', 'yururlukte'], ['B', 'onayli']]);
    assert.equal((await komut(b, 'yururluge-al', { surum: o.json<KomutCevabi>().surum }, c.planlama)).statusCode, 403);
    const y = await komut(b, 'yururluge-al', { surum: o.json<KomutCevabi>().surum }, c.mudur);
    assert.equal(y.statusCode, 200, y.body);
    revizyonlar = (await tamam<UrunRevizyonlariCevabi>(c.planlama, 'GET', `/rota/urunler/${urun}`)).revizyonlar;
    assert.deepEqual(revizyonlar.map((r) => [r.harf, r.durum]), [['A', 'onayli'], ['B', 'yururlukte']]);
    // Geri geçiş kopya açmaz.
    const ra = await ayrinti(a);
    assert.equal((await komut(a, 'yururluge-al', { surum: ra.revizyon.surum }, c.mudur)).statusCode, 200);
    revizyonlar = (await tamam<UrunRevizyonlariCevabi>(c.planlama, 'GET', `/rota/urunler/${urun}`)).revizyonlar;
    assert.deepEqual(revizyonlar.map((r) => [r.harf, r.durum]), [['A', 'yururlukte'], ['B', 'onayli']]);
    await assert.rejects(vt().sorgu("UPDATE rota_revizyonu SET durum = 'yururlukte' WHERE id = $1", [b]), /rota_revizyonu_tek_yururlukte|yururluge_alinmis|duplicate|benzersiz/);
  });

  test('RT-14, RT-03, RT-15: taslak iptal olur, silinmez; iptal harfi yeniden verilmez; iptal revizyon değişmez', async () => {
    const urun = await mamulAc();
    const { id } = (await taslakAc(urun)).json<KomutCevabi>();
    await kaydet(id, 1, [yeniAdim()]);
    const i = await komut(id, 'iptal', { surum: 2 }, c.planlama);
    assert.equal(i.json<KomutCevabi>().durum, 'iptal');
    assert.equal((await ayrinti(id)).revizyon.iptalEden?.ad, 'Deneme planlama');
    const yeni = (await taslakAc(urun)).json<KomutCevabi>().id;
    assert.equal((await ayrinti(yeni)).revizyon.harf, 'B');
    await assert.rejects(vt().sorgu('DELETE FROM rota_revizyonu WHERE id = $1', [id]), /silinmez/);
    await assert.rejects(vt().sorgu("UPDATE rota_revizyonu SET durum = 'taslak', iptal_eden_kisi_id = NULL, iptal_etme = NULL WHERE id = $1", [id]), /İptal edilen/);
    await assert.rejects(vt().sorgu('DELETE FROM rota_op_numarasi WHERE malzeme_id = $1', [urun]), /yalnız ekleme/);
    // Numara sıradandır (3252 b): yeni taslağın ilk adımı yine OP 10, ama iptal taslaktaki operasyon değil yeni operasyondur.
    await kaydet(yeni, 1, [yeniAdim()]);
    assert.deepEqual((await ayrinti(yeni)).adimlar.map((x) => x.opNo), [10]);
    const k = await vt().sorgu<{ r: number; k: number }>('SELECT revizyon_id AS r, operasyon_id AS k FROM rota_adimi WHERE revizyon_id = ANY($1::int[])', [[id, yeni]]);
    assert.notEqual(k.find((x) => x.r === id)?.k, k.find((x) => x.r === yeni)?.k);
  });

  test('RT-05, RT-06: yürürlükteki revizyondan açılan taslak içeriği kopyalar, numaraları korur; kaynak değişmez', async () => {
    const urun = await mamulAc();
    const a = await yururlugeAlinmisRota(urun, [yeniAdim({ ad: 'Bir' }), yeniAdim({ ad: 'İki' })]);
    const b = (await taslakAc(urun, { tur: 'revizyon', revizyonId: a })).json<KomutCevabi>().id;
    const kopya = await ayrinti(b);
    assert.deepEqual(kopya.adimlar.map((x) => [x.opNo, x.ad]), [[10, 'Bir'], [20, 'İki']]);
    assert.equal(kopya.revizyon.kaynak?.harf, 'A');
    await kaydet(b, 1, [govdeye(kopya.adimlar[1] as RevizyonAyrintisi['adimlar'][number])]);
    assert.deepEqual((await ayrinti(a)).adimlar.map((x) => x.opNo), [10, 20]);
    assert.equal((await kaydet(a, 1, [yeniAdim()])).statusCode, 409);
  });

  test('RT-16: revizyon başka mamule kopyalanır; numaralar sıradan, operasyonlar hedefin yeni operasyonlarıdır; hedefte açık revizyon varsa 409', async () => {
    const kaynak = await mamulAc();
    const hedef = await mamulAc();
    const a = await yururlugeAlinmisRota(kaynak, [yeniAdim({ ad: 'Bir' }), yeniAdim({ ad: 'İki' })]);
    const h = (await taslakAc(hedef)).json<KomutCevabi>().id;
    await kaydet(h, 1, [yeniAdim({ ad: 'Hedef' })]);
    assert.equal((await komut(a, 'kopyala', { hedefUrunId: hedef }, c.planlama)).statusCode, 409);
    await komut(h, 'iptal', { surum: 2 }, c.planlama);
    const k = await komut(a, 'kopyala', { hedefUrunId: hedef }, c.planlama);
    assert.equal(k.statusCode, 200, k.body);
    const kopya = await ayrinti(k.json<KomutCevabi>().id);
    assert.equal(kopya.urun.id, hedef);
    assert.deepEqual(kopya.adimlar.map((x) => [x.opNo, x.ad]), [[10, 'Bir'], [20, 'İki']]);
    const sahipler = await vt().sorgu<{ m: number }>(
      'SELECT o.malzeme_id AS m FROM rota_adimi a JOIN rota_op_numarasi o ON o.id = a.operasyon_id WHERE a.revizyon_id = $1', [kopya.revizyon.id]);
    assert.deepEqual(sahipler.map((x) => x.m), [hedef, hedef]);
  });

  test('ticari mal ve hizmet reçetede girdi olmaz: kaydet reddeder; eski taslakta kalmışsa onaya gidemez', async () => {
    const urun = await mamulAc();
    const tm = await kartAc('ticari_mal');
    const hz = await kartAc('hizmet');
    const { id } = (await taslakAc(urun)).json<KomutCevabi>();
    for (const m of [tm, hz]) {
      const r = await kaydet(id, 1, [yeniAdim({ bilesenler: [{ malzemeId: m, miktar: 1, fireYuzde: 0 }] })]);
      assert.equal(r.statusCode, 400, r.body);
      assert.match(r.body, /reçetede girdi olmaz/);
    }
    // Kural gelmeden yazılmış taslak: satır doğrudan eklenir, onay denetimi yakalar.
    assert.equal((await kaydet(id, 1, [yeniAdim()])).statusCode, 200);
    await vt().tx((db) => db.sorgu('INSERT INTO rota_bileseni (adim_id, malzeme_id, miktar) SELECT id, $2, 1 FROM rota_adimi WHERE revizyon_id = $1', [id, tm]));
    const onay = await komut(id, 'onaya-gonder', { surum: 2 }, c.planlama);
    assert.equal(onay.statusCode, 422, onay.body);
    assert.match(onay.json<{ mesaj: string }>().mesaj, /reçetede girdi olmaz/);
  });

  test('RT-52, RT-55, RT-56, RT-57: bileşen kullanımdaki kart olmalı; ürün kendisini alamaz; alt mamulün yürürlükte rotası yoksa ya da döngü varsa onaya gidemez', async () => {
    const ust = await mamulAc();
    const alt = await mamulAc();
    const hm = await hammaddeAc();
    const taslakKart = { id: await kartAc('mamul', 'taslak') };
    const { id } = (await taslakAc(ust)).json<KomutCevabi>();
    assert.equal((await kaydet(id, 1, [yeniAdim({ bilesenler: [{ malzemeId: taslakKart.id, miktar: 1, fireYuzde: 0 }] })])).statusCode, 400);
    assert.equal((await kaydet(id, 1, [yeniAdim({ bilesenler: [{ malzemeId: ust, miktar: 1, fireYuzde: 0 }] })])).statusCode, 400);
    const k = await kaydet(id, 1, [yeniAdim({ bilesenler: [{ malzemeId: alt, miktar: 2, fireYuzde: 0 }, { malzemeId: hm, miktar: 1, fireYuzde: 5 }] })]);
    assert.equal(k.statusCode, 200, k.body);
    const rotasiz = await komut(id, 'onaya-gonder', { surum: 2 }, c.planlama);
    assert.equal(rotasiz.statusCode, 422);
    assert.match(rotasiz.json<{ mesaj: string }>().mesaj, /yürürlükte rotası yok/);
    // Alt mamulün rotası üst mamulü bileşen alırsa döngü olur: önce alt, sonra üst onaylanmak istenir.
    await yururlugeAlinmisRota(alt, [yeniAdim()]);
    const g = await komut(id, 'onaya-gonder', { surum: 2 }, c.planlama);
    assert.equal(g.statusCode, 200, g.body);
    await komut(id, 'onayla', { surum: g.json<KomutCevabi>().surum, yururlugeAl: true }, c.mudur);
    const altB = (await taslakAc(alt)).json<KomutCevabi>().id;
    await kaydet(altB, 1, [yeniAdim({ bilesenler: [{ malzemeId: ust, miktar: 1, fireYuzde: 0 }] })]);
    const dongu = await komut(altB, 'onaya-gonder', { surum: 2 }, c.planlama);
    assert.equal(dongu.statusCode, 422);
    assert.match(dongu.json<{ mesaj: string }>().mesaj, /döngüsü/);
  });

  test('1476: çok katmanlı tek emir patlamış rotayı taşır; alt düğüm dal olur, ürünü tüketen adıma öncül bağlanır; stoktan düğüm emre girmez', async () => {
    const ust = await mamulAc();
    const alt = await mamulAc();
    const alt2 = await mamulAc();
    const hm = await hammaddeAc();
    await yururlugeAlinmisRota(alt2, [yeniAdim({ bilesenler: [{ malzemeId: hm, miktar: 1, fireYuzde: 0 }] })]);
    await yururlugeAlinmisRota(alt, [yeniAdim({ bilesenler: [{ malzemeId: alt2, miktar: 3, fireYuzde: 0 }] }), yeniAdim()]);
    const id = await yururlugeAlinmisRota(ust, [yeniAdim({ bilesenler: [{ malzemeId: hm, miktar: 1, fireYuzde: 0 }] }), yeniAdim({ bilesenler: [{ malzemeId: alt, miktar: 2, fireYuzde: 0 }] })]);
    const yol = `/rota/revizyonlar/${id}/emre-kopyala`;
    // 1476-C: stok adımı düğümüyle okuduğundan çok katmanlı emir taslak olmadan da açılır.
    const plansiz = await istek(c.planlama, 'POST', yol, { projeId: denemeProjeId, adet: 4, teslim: null, cokKatmanli: true });
    assert.equal(plansiz.statusCode, 200, plansiz.body);
    assert.equal((await istek(c.planlama, 'POST', yol, { projeId: denemeProjeId, adet: 4, teslim: null, stoktanDugumler: ['0.1'] })).statusCode, 422);
    const k = await tamam<{ uretimEmriId: number; isEmriIdleri: number[] }>(c.planlama, 'POST', yol, { projeId: denemeProjeId, adet: 4, teslim: null, taslak: true, cokKatmanli: true });
    assert.equal(k.isEmriIdleri.length, 5);
    const satirlar = await vt().tx((db) => db.sorgu<{ id: number; opNo: number; dugum: string; malzeme: number; kaynakOpNo: number; carpan: string; dal: string | null; adetCarpani: number | null }>(
      `SELECT i.id, i.op_no AS "opNo", i.dugum, i.dugum_malzeme_id AS malzeme, i.kaynak_op_no AS "kaynakOpNo", i.birim_carpani::float8::text AS carpan,
              d.dal, d.adet_carpani AS "adetCarpani"
         FROM uretim_emirleri_is_emri i LEFT JOIN uretim_emirleri_is_emri_dali d ON d.is_emri_id = i.id WHERE i.uretim_emri_id = $1 ORDER BY i.sira`, [k.uretimEmriId]));
    assert.deepEqual(satirlar.map((x) => [x.opNo, x.dugum, x.malzeme, x.kaynakOpNo, x.carpan, x.dal, x.adetCarpani]), [
      [1010, '0.1.1', alt2, 10, '6', 'K1.1', 6], [1020, '0.1', alt, 10, '2', 'K1', 2], [1030, '0.1', alt, 20, '2', 'K1', 2],
      [10, '0', ust, 10, '1', null, null], [20, '0', ust, 20, '1', null, null],
    ]);
    const no = new Map(satirlar.map((x) => [x.id, x.opNo]));
    const onculler = await vt().tx((db) => db.sorgu<{ isEmriId: number; oncul: number; tur: string }>(
      `SELECT is_emri_id AS "isEmriId", oncul_is_emri_id AS oncul, tur FROM uretim_emirleri_is_emri_onculu WHERE is_emri_id = ANY($1::int[])`, [k.isEmriIdleri]));
    assert.deepEqual(onculler.map((o) => [no.get(o.isEmriId), no.get(o.oncul), o.tur]).sort((a, b) => Number(a[0]) - Number(b[0]) || Number(a[1]) - Number(b[1])), [
      [20, 10, 'bekleyen'], [20, 1030, 'bekleyen'], [1020, 1010, 'bekleyen'], [1030, 1020, 'bekleyen'],
    ]);
    // 1482 a: alt parçanın ürünü stoğa girmeden akar; tüketen adımın bileşeninde yoktur.
    const bilesenler = await vt().tx((db) => db.sorgu<{ isEmriId: number; malzemeNo: number }>(
      `SELECT is_emri_id AS "isEmriId", malzeme_no AS "malzemeNo" FROM uretim_emirleri_is_emri_bileseni WHERE is_emri_id = ANY($1::int[])`, [k.isEmriIdleri]));
    assert.equal(bilesenler.some((b) => b.malzemeNo === alt || b.malzemeNo === alt2), false);
    const emir = await vt().tx((db) => db.tek<{ patlatmaId: number; surum: number }>('SELECT patlatma_id AS "patlatmaId", surum FROM uretim_emri WHERE id = $1', [k.uretimEmriId]));
    assert.ok(emir?.patlatmaId);
    // ADR 0022 madde 6 (1526-b): patlatmayı emri açabilen okur; yalnız oturumu olan reddedilir.
    for (const cerez of [c.operator, c.cam]) assert.equal((await istek(cerez, 'GET', `/rota/patlatmalar/${emir.patlatmaId}`)).statusCode, 403);
    const p = await tamam<PatlatmaCevabi>(c.planlama, 'GET', `/rota/patlatmalar/${emir.patlatmaId}`);
    assert.deepEqual(p.satirlar.map((x) => [x.dugum, x.katman, x.kaynakOpNo, x.tuketenDugum, x.tuketenOpNo]), [
      ['0.1.1', 2, 10, '0.1', 10], ['0.1', 1, 10, '0', 20], ['0.1', 1, 20, '0', 20], ['0', 0, 10, null, null], ['0', 0, 20, null, null],
    ]);
    assert.equal((await istek(c.planlama, 'GET', '/rota/patlatmalar/999999')).statusCode, 404);
    // Taslak emir plana alınır (1476-C); parti ve rota komutları düğüm düzenini bozacağından reddedilir.
    const planda = await istek(c.planlama, 'POST', `/adimli-emirler/${k.uretimEmriId}/plana-al`, { surum: emir.surum });
    assert.equal(planda.statusCode, 200, planda.body);
    assert.equal((await istek(c.planlama, 'POST', `/rota/emirler/${k.uretimEmriId}/yururlukteki-rotayi-uygula`)).statusCode, 409);
    // Aynı revizyonlarla ikinci emir aynı patlatmayı kullanır (donmuş görüntü, 1481 a); stoktan karşılanan düğüm ve alt ağacı emre girmez (1483 a).
    const k2 = await tamam<{ uretimEmriId: number; isEmriIdleri: number[] }>(c.planlama, 'POST', yol, {
      projeId: denemeProjeId, adet: 4, teslim: null, taslak: true, cokKatmanli: true, stoktanDugumler: ['0.1'],
    });
    assert.equal(k2.isEmriIdleri.length, 2);
    const e2 = await vt().tx((db) => db.tek<{ patlatmaId: number }>('SELECT patlatma_id AS "patlatmaId" FROM uretim_emri WHERE id = $1', [k2.uretimEmriId]));
    assert.equal(e2?.patlatmaId, emir.patlatmaId);
    const b2 = await vt().tx((db) => db.sorgu<{ malzemeNo: number }>(
      'SELECT malzeme_no AS "malzemeNo" FROM uretim_emirleri_is_emri_bileseni WHERE is_emri_id = $1', [k2.isEmriIdleri[1]]));
    assert.deepEqual(b2.map((b) => b.malzemeNo), [alt]);
    assert.equal((await istek(c.planlama, 'POST', yol, { projeId: denemeProjeId, adet: 4, teslim: null, taslak: true, cokKatmanli: true, stoktanDugumler: ['0.9'] })).statusCode, 422);
    // Patlatma değişmez.
    await assert.rejects(vt().tx((db) => db.sorgu('DELETE FROM rota_patlamis_rota WHERE patlatma_id = $1', [emir.patlatmaId])));
  });

  // 4309 D2: kök > K1 (altB, OP 10) ve K2 (alt, OP 20, x2); ikisinin altında aynı yarı mamul (alt2: K1'de x1, K2'de x3), onun altında alt3.
  // Seviye 1'de 0.1.1, 0.1.1.1, 0.2.1, 0.2.1.1 kesilir.
  async function besleme() {
    const ust = await mamulAc();
    const alt = await mamulAc();
    const altB = await mamulAc();
    const alt2 = await mamulAc();
    const alt3 = await mamulAc();
    const hm = await hammaddeAc();
    await yururlugeAlinmisRota(alt3, [yeniAdim({ bilesenler: [{ malzemeId: hm, miktar: 1, fireYuzde: 0 }] })]);
    await yururlugeAlinmisRota(alt2, [yeniAdim({ bilesenler: [{ malzemeId: alt3, miktar: 1, fireYuzde: 0 }] })]);
    await yururlugeAlinmisRota(alt, [yeniAdim({ bilesenler: [{ malzemeId: alt2, miktar: 3, fireYuzde: 0 }] }), yeniAdim()]);
    await yururlugeAlinmisRota(altB, [yeniAdim({ bilesenler: [{ malzemeId: alt2, miktar: 1, fireYuzde: 0 }] })]);
    const id = await yururlugeAlinmisRota(ust, [
      yeniAdim({ bilesenler: [{ malzemeId: altB, miktar: 1, fireYuzde: 0 }, { malzemeId: hm, miktar: 1, fireYuzde: 0 }] }),
      yeniAdim({ bilesenler: [{ malzemeId: alt, miktar: 2, fireYuzde: 0 }] }),
    ]);
    return { ust, alt, altB, alt2, alt3, hm, yol: `/rota/revizyonlar/${id}/emre-kopyala` };
  }
  const emirSayisi = async () => (await vt().tx((db) => db.tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_emri')))!.n;
  interface AltEmirCevabi { uretimEmriId: number; isEmriIdleri: number[]; altEmirler?: { uretimEmriId: number; emirNo: string; malzemeNo: number; dugum: string; adet: number }[] }
  interface EmirSatiri {
    id: number; emirNo: string; malzemeNo: number; adet: number; projeId: number | null; oncelik: number; baslangic: string | null; teslim: string | null; durum: string;
    siparisSatiriId: number | null; siparisPartiId: number | null; aciklama: string | null; besledigiEmirId: number | null; besledigiDugum: string | null;
  }
  const emirOku = async (id: number) => (await vt().tx((db) => db.tek<EmirSatiri>(
    `SELECT id, emir_no AS "emirNo", malzeme_no AS "malzemeNo", adet, proje_id AS "projeId", oncelik::int AS oncelik, baslangic::text, teslim::text, durum,
            siparis_satiri_id AS "siparisSatiriId", siparis_parti_id AS "siparisPartiId", aciklama, besledigi_emir_id AS "besledigiEmirId", besledigi_dugum AS "besledigiDugum"
       FROM uretim_emri WHERE id = $1`, [id])))!;
  const isEmirleri = (emirId: number) => vt().tx((db) => db.sorgu<{ id: number; dugum: string | null; dal: string | null; bilesenler: number[] }>(
    `SELECT i.id, i.dugum, d.dal, coalesce((SELECT array_agg(b.malzeme_no ORDER BY b.malzeme_no) FROM uretim_emirleri_is_emri_bileseni b WHERE b.is_emri_id = i.id), '{}') AS bilesenler
       FROM uretim_emirleri_is_emri i LEFT JOIN uretim_emirleri_is_emri_dali d ON d.is_emri_id = i.id WHERE i.uretim_emri_id = $1 ORDER BY i.sira`, [emirId]));

  test('4309 D2 seviyede ayrı emir: yalnız seçilen kesilen parçalar emir olur; zincirle beslenen emre bağlanır; alanlar ana emirden; aynı parça iki dalda iki emir', async () => {
    const f = await besleme();
    const govde = { projeId: denemeProjeId, adet: 4, teslim: '2027-02-01', baslangic: '2027-01-10', oncelik: 2, taslak: true, cokKatmanli: true, seviye: 1 };
    const once = await emirSayisi();
    const k = await tamam<AltEmirCevabi>(c.planlama, 'POST', f.yol, { ...govde, ayriEmirDugumleri: ['0.2.1.1', '0.1.1', '0.2.1'] });
    assert.equal(await emirSayisi(), once + 4);
    const ana = await emirOku(k.uretimEmriId);
    // Ana emir yalnız seviye 1'e kadar: kesilen yarı mamul tüketen adımda bileşen kalır (alt düğümü olmadığı için dalda yok).
    const anaAdimlari = await isEmirleri(k.uretimEmriId);
    assert.deepEqual(anaAdimlari.map((x) => x.dugum), ['0.1', '0.2', '0.2', '0', '0']);
    assert.deepEqual(anaAdimlari.filter((x) => x.dugum === '0.1' || x.dugum === '0.2').map((x) => x.bilesenler.includes(f.alt2)), [true, true, false]);
    assert.ok(anaAdimlari.every((x) => !x.bilesenler.includes(f.alt3)));
    assert.equal(ana.besledigiEmirId, null);
    const alt = new Map((k.altEmirler ?? []).map((x) => [x.dugum, x]));
    assert.deepEqual((k.altEmirler ?? []).map((x) => [x.dugum, x.malzemeNo, x.adet]), [['0.1.1', f.alt2, 4], ['0.2.1', f.alt2, 24], ['0.2.1.1', f.alt3, 24]]);
    const a11 = await emirOku(alt.get('0.1.1')!.uretimEmriId);
    const a21 = await emirOku(alt.get('0.2.1')!.uretimEmriId);
    const a211 = await emirOku(alt.get('0.2.1.1')!.uretimEmriId);
    // T1 zincir: 0.2.1.1 seçili atası 0.2.1'i besler; 0.1.1 ve 0.2.1 ana emri besler. T7: aynı malzeme iki dalda iki emir.
    assert.deepEqual([a11, a21, a211].map((x) => [x.besledigiEmirId, x.besledigiDugum]), [[ana.id, '0.1.1'], [ana.id, '0.2.1'], [a21.id, '0.2.1.1']]);
    assert.equal(alt.get('0.1.1')!.emirNo, a11.emirNo);
    // T2: proje, öncelik, taslak anadan; teslim ana emrin başlangıcı; siparişe bağlı değil; açıklama "<ana no> <dal> için".
    for (const x of [a11, a21, a211]) {
      assert.deepEqual([x.projeId, x.oncelik, x.durum, x.teslim, x.baslangic, x.siparisSatiriId, x.siparisPartiId], [denemeProjeId, 2, 'taslak', '2027-01-10', null, null, null]);
    }
    assert.deepEqual([a11.aciklama, a21.aciklama, a211.aciklama], [`${ana.emirNo} K1.1 için`, `${ana.emirNo} K2.1 için`, `${ana.emirNo} K2.1.1 için`]);
    // Alt emir tek katmanlıdır (düğüm ve dal yok); kendi alt parçası (seçilmiş olsa da) bileşenidir.
    const a21Adimlari = await isEmirleri(a21.id);
    assert.deepEqual(a21Adimlari.map((x) => [x.dugum, x.dal, x.bilesenler]), [[null, null, [f.alt3]]]);
    // Yalnız 0.2.1.1 seçiliyse ana emri besler; seçilmeyen 0.2.1 emir olmaz.
    const yalniz = await tamam<AltEmirCevabi>(c.planlama, 'POST', f.yol, { ...govde, baslangic: null, ayriEmirDugumleri: ['0.2.1.1'] });
    assert.deepEqual((yalniz.altEmirler ?? []).map((x) => x.dugum), ['0.2.1.1']);
    const y = await emirOku(yalniz.altEmirler![0]!.uretimEmriId);
    assert.deepEqual([y.besledigiEmirId, y.besledigiDugum, y.teslim], [yalniz.uretimEmriId, '0.2.1.1', '2027-02-01']);
    // T2: ana emir stoktan rezerve isterse alt emirler de ister (stok isteği emir başına yazar); istemezse hiçbiri istemez.
    const rezerveIsteyen = (idler: number[]) => vt().tx(async (db) => (await db.sorgu<{ id: number }>(
      'SELECT uretim_emri_id AS id FROM stok_emir_rezerve_istegi WHERE uretim_emri_id = ANY($1) ORDER BY uretim_emri_id', [idler])).map((x) => x.id));
    const rez = await tamam<AltEmirCevabi>(c.planlama, 'POST', f.yol, { ...govde, baslangic: null, stoktanRezerve: true, ayriEmirDugumleri: ['0.1.1', '0.2.1'] });
    const rezIdler = [rez.uretimEmriId, ...(rez.altEmirler ?? []).map((x) => x.uretimEmriId)];
    assert.equal(rezIdler.length, 3);
    assert.deepEqual(await rezerveIsteyen(rezIdler), [...rezIdler].sort((a, b) => a - b));
    assert.deepEqual(await rezerveIsteyen([k.uretimEmriId, a11.id, a21.id, a211.id]), []);
  });

  test('4309 D2 seçimsiz, derinlikte ve seviyesiz açılış alt emir açmaz; kesilmeyen, rotasız, seviyesiz ve tekrar eden seçim hiçbir emir açmaz', async () => {
    const f = await besleme();
    const govde = { projeId: denemeProjeId, adet: 4, teslim: null, taslak: true, cokKatmanli: true };
    let n = await emirSayisi();
    const bos = await tamam<AltEmirCevabi>(c.planlama, 'POST', f.yol, { ...govde, seviye: 1 });
    assert.deepEqual(bos.altEmirler, []);
    assert.equal(await emirSayisi(), n + 1);
    // T6: seviye derinliğe eşit ya da büyük: bütün katlar açılır (seviyesizle aynı iş emirleri), alt emir yok.
    const derin = await tamam<AltEmirCevabi>(c.planlama, 'POST', f.yol, { ...govde, seviye: 3 });
    const seviyesiz = await tamam<AltEmirCevabi>(c.planlama, 'POST', f.yol, govde);
    assert.deepEqual(derin.altEmirler, []);
    assert.equal(seviyesiz.altEmirler, undefined);
    assert.deepEqual((await isEmirleri(derin.uretimEmriId)).map((x) => [x.dugum, x.dal, x.bilesenler]), (await isEmirleri(seviyesiz.uretimEmriId)).map((x) => [x.dugum, x.dal, x.bilesenler]));
    n = await emirSayisi();
    const ret = async (g: object, kod: number, ileti?: RegExp) => {
      const r = await istek(c.planlama, 'POST', f.yol, { ...govde, ...g });
      assert.equal(r.statusCode, kod, `${JSON.stringify(g)}: ${r.body}`);
      if (ileti) assert.match(r.body, ileti);
    };
    await ret({ seviye: 1, ayriEmirDugumleri: ['0.1'] }, 422, /seviyenin altında değil/);
    await ret({ seviye: 1, ayriEmirDugumleri: ['0.1.2'] }, 422, /rotası yok/);
    await ret({ ayriEmirDugumleri: ['0.1.1'] }, 422, /patlatma seviyesi/);
    await ret({ cokKatmanli: false, seviye: 1, ayriEmirDugumleri: ['0.1.1'] }, 422);
    await ret({ cokKatmanli: false, seviye: 1 }, 422, /yalnız çok katmanlı/);
    await ret({ seviye: 1, ayriEmirDugumleri: ['0.1.1.1'], stoktanDugumler: ['0.1'] }, 422, /stoktan/);
    await ret({ seviye: 1, ayriEmirDugumleri: ['0.1.1', '0.1.1'] }, 400);
    await ret({ seviye: 1, ayriEmirDugumleri: ['K1.1'] }, 400);
    await ret({ seviye: 6 }, 400);
    await ret({ seviye: 0 }, 400);
    // Yetkisiz: 403, hiçbir emir.
    for (const cerez of [c.operator, c.cam]) assert.equal((await istek(cerez, 'POST', f.yol, { ...govde, seviye: 1, ayriEmirDugumleri: ['0.1.1'] })).statusCode, 403);
    assert.equal(await emirSayisi(), n);
    // Tekrar korumalı: aynı istek kimliğiyle iki gönderim tek ana ve alt emir kümesi.
    const kimlik = randomUUID();
    const bir = await istek(c.planlama, 'POST', f.yol, { ...govde, seviye: 1, ayriEmirDugumleri: ['0.1.1'] }, kimlik);
    const iki = await istek(c.planlama, 'POST', f.yol, { ...govde, seviye: 1, ayriEmirDugumleri: ['0.1.1'] }, kimlik);
    assert.equal(bir.statusCode, 200, bir.body);
    assert.deepEqual(iki.json(), bir.json());
    assert.equal(await emirSayisi(), n + 2);
  });

  test('4309 D2 kesirli alt emir adedi bütün işlemi geri alır; tam adette açılır', async () => {
    const ust = await mamulAc();
    const ara = await mamulAc();
    const yarim = await mamulAc();
    await yururlugeAlinmisRota(yarim, [yeniAdim()]);
    await yururlugeAlinmisRota(ara, [yeniAdim({ bilesenler: [{ malzemeId: yarim, miktar: 0.5, fireYuzde: 0 }] })]);
    const id = await yururlugeAlinmisRota(ust, [yeniAdim({ bilesenler: [{ malzemeId: ara, miktar: 1, fireYuzde: 0 }] })]);
    const yol = `/rota/revizyonlar/${id}/emre-kopyala`;
    const govde = { projeId: denemeProjeId, teslim: null, taslak: true, cokKatmanli: true, seviye: 1, ayriEmirDugumleri: ['0.1.1'] };
    const n = await emirSayisi();
    const r = await istek(c.planlama, 'POST', yol, { ...govde, adet: 3 });
    assert.equal(r.statusCode, 422, r.body);
    assert.match(r.body, /0\.1\.1 parçasının adedi/);
    assert.equal(await emirSayisi(), n);
    const k = await tamam<AltEmirCevabi>(c.planlama, 'POST', yol, { ...govde, adet: 4 });
    assert.deepEqual((k.altEmirler ?? []).map((x) => [x.dugum, x.adet]), [['0.1.1', 2]]);
  });


  test('3250 aşama 1: adım, talimat ve iş emri operasyonun gizli kimliğini taşır; tek ve çok katmanlı emirde kimlik rotadaki (malzeme, OP) çiftinindir', async () => {
    const ust = await mamulAc();
    const alt = await mamulAc();
    const hm = await hammaddeAc();
    await yururlugeAlinmisRota(alt, [yeniAdim({ bilesenler: [{ malzemeId: hm, miktar: 1, fireYuzde: 0 }] })]);
    const id = await yururlugeAlinmisRota(ust, [yeniAdim({ bilesenler: [{ malzemeId: hm, miktar: 1, fireYuzde: 0 }] }), yeniAdim({ bilesenler: [{ malzemeId: alt, miktar: 2, fireYuzde: 0 }] })]);
    assert.equal((await istek(c.cam, 'POST', `/rota/urunler/${ust}/talimat-yaz`, { opNo: 20, metin: 'Kimlik talimatı', okunanSurum: null })).statusCode, 200);
    const kimlik = async (malzeme: number, op: number): Promise<number> => {
      const r = await vt().tx((db) => db.tek<{ id: number }>('SELECT id FROM rota_op_numarasi WHERE malzeme_id = $1 AND op_no = $2', [malzeme, op]));
      assert.ok(r, `${String(malzeme)}/${String(op)} numarası yok`);
      return r.id;
    };
    const adimlar = await vt().tx((db) => db.sorgu<{ malzeme: number; op: number; operasyon: number }>(
      'SELECT malzeme_id AS malzeme, op_no AS op, operasyon_id AS operasyon FROM rota_adimi WHERE revizyon_id = $1 ORDER BY sira', [id]));
    for (const a of adimlar) assert.equal(a.operasyon, await kimlik(a.malzeme, a.op));
    const talimat = await vt().tx((db) => db.tek<{ operasyon: number }>('SELECT operasyon_id AS operasyon FROM rota_talimati WHERE malzeme_id = $1 AND op_no = 20', [ust]));
    assert.equal(talimat?.operasyon, await kimlik(ust, 20));
    const isEmirleri = async (emir: number) => vt().tx((db) => db.sorgu<{ op: number; malzeme: number | null; kaynak: number | null; operasyon: number | null }>(
      `SELECT op_no AS op, dugum_malzeme_id AS malzeme, kaynak_op_no AS kaynak, operasyon_id AS operasyon
         FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira`, [emir]));
    const yol = `/rota/revizyonlar/${id}/emre-kopyala`;
    const tek = await tamam<{ uretimEmriId: number }>(c.planlama, 'POST', yol, { projeId: denemeProjeId, adet: 3, teslim: null, taslak: true });
    assert.deepEqual((await isEmirleri(tek.uretimEmriId)).map((x) => x.operasyon), [await kimlik(ust, 10), await kimlik(ust, 20)]);
    const cok = await tamam<{ uretimEmriId: number }>(c.planlama, 'POST', yol, { projeId: denemeProjeId, adet: 3, teslim: null, taslak: true, cokKatmanli: true });
    const satirlar = await isEmirleri(cok.uretimEmriId);
    // Alt düğüm emirde 1010 numarasını alır; kimlik rotadaki (alt, 10) çiftinindir, emir içi numaranın değil.
    assert.deepEqual(satirlar.map((x) => [x.op, x.operasyon]), [[1010, await kimlik(alt, 10)], [10, await kimlik(ust, 10)], [20, await kimlik(ust, 20)]]);
  });

  // Risk K3: aşama 2 OP numarasını revizyonda yeniden dizer; ürün düzeyi veri adıma numarayla değil kimlikle bağlı kalmalı.
  test('3250 1b-1: revizyonda OP numaraları yeniden dizilse de talimat ve gerçekleşen süre aynı adımda kalır', async () => {
    const urun = await mamulAc();
    const id = await yururlugeAlinmisRota(urun, [yeniAdim(), yeniAdim({ kaynak: null })]);
    await tamam(c.cam, 'POST', `/rota/urunler/${urun}/talimat-yaz`, { opNo: 20, metin: 'Kalıcı talimat', okunanSurum: null });
    await ortam!.sahip.sorgu(
      "INSERT INTO rota_gerceklesen_sure (malzeme_id, op_no, tur, makine_id, sure_dk, kaynak, kisi_id) VALUES ($1, 20, 'islem', NULL, 4, 'elle', $2)", [urun, yoneticiId]);
    const adimId = async (op: number) => (await vt().tx((db) => db.tek<{ id: number }>('SELECT id FROM rota_adimi WHERE revizyon_id = $1 AND op_no = $2', [id, op])))!.id;
    const ikinci = await adimId(20);
    // Aşama 2 benzetimi: iki adımın numarası yer değiştirir; operasyon kimliği ve sıra aynı kalır.
    await ortam!.sahip.sorgu('INSERT INTO rota_op_numarasi (malzeme_id, op_no, ilk_revizyon_id) VALUES ($1, 1010, $2), ($1, 1020, $2)', [urun, id]);
    await ortam!.sahip.sorgu('ALTER TABLE rota_adimi DISABLE TRIGGER USER');
    await ortam!.sahip.sorgu('UPDATE rota_adimi SET op_no = op_no + 1000 WHERE revizyon_id = $1', [id]);
    await ortam!.sahip.sorgu('UPDATE rota_adimi SET op_no = CASE op_no WHEN 1010 THEN 20 ELSE 10 END WHERE revizyon_id = $1', [id]);
    await ortam!.sahip.sorgu('ALTER TABLE rota_adimi ENABLE TRIGGER USER');
    assert.equal(await adimId(10), ikinci, 'benzetim: talimatlı adım artık OP 10');
    const r = await vt().tx((db) => revizyonGetir(db, id));
    assert.deepEqual(r?.adimlar.map((a) => [a.opNo, a.talimatSurumu]), [[20, null], [10, 1]]);
    // Risk K1: uç ekrandaki (bugünkü) numarayla gelir; kayıtlı numara defteri değil, yürürlükteki adım belirler.
    const liste = await tamam<{ surumler: { metin: string }[] }>(c.cam, 'GET', `/rota/urunler/${urun}/talimatlar/10`);
    assert.deepEqual(liste.surumler.map((x) => x.metin), ['Kalıcı talimat'], 'OP 10 artık talimatlı operasyondur');
    assert.deepEqual((await tamam<{ surumler: unknown[] }>(c.cam, 'GET', `/rota/urunler/${urun}/talimatlar/20`)).surumler, []);
    const sureler = await tamam<{ adimlar: { adimId: number; olcum: { islem: { sureDk: string } | null } }[] }>(c.planlama, 'GET', `/rota/revizyonlar/${id}/sureler`);
    assert.equal(sureler.adimlar.find((a) => a.adimId === ikinci)?.olcum.islem?.sureDk, '4');
    assert.equal(sureler.adimlar.find((a) => a.adimId !== ikinci)?.olcum.islem ?? null, null);
  });

  // 3250-2 D1: numara yeniden dizildikten sonra açılan emir, ürün düzeyi veriyi numara defterinden değil adımın kimliğinden okur.
  test('3250-2 D1: yeniden dizilmiş rotadan açılan emirde iş emri, talimat ve sahne okuması adımın operasyonundadır', async () => {
    const urun = await mamulAc();
    const id = await yururlugeAlinmisRota(urun, [yeniAdim(), yeniAdim({ kaynak: null })]);
    await tamam(c.cam, 'POST', `/rota/urunler/${urun}/talimat-yaz`, { opNo: 20, metin: 'Kimlikli talimat', okunanSurum: null });
    const kimlik20 = (await vt().tx((db) => db.tek<{ id: number }>('SELECT operasyon_id AS id FROM rota_adimi WHERE revizyon_id = $1 AND op_no = 20', [id])))!.id;
    // Aşama 2 benzetimi: iki adımın numarası yer değiştirir; numara defteri eski numarada kalır.
    await ortam!.sahip.sorgu('INSERT INTO rota_op_numarasi (malzeme_id, op_no, ilk_revizyon_id) VALUES ($1, 1010, $2), ($1, 1020, $2)', [urun, id]);
    await ortam!.sahip.sorgu('ALTER TABLE rota_adimi DISABLE TRIGGER USER');
    await ortam!.sahip.sorgu('UPDATE rota_adimi SET op_no = op_no + 1000 WHERE revizyon_id = $1', [id]);
    await ortam!.sahip.sorgu('UPDATE rota_adimi SET op_no = CASE op_no WHEN 1010 THEN 20 ELSE 10 END WHERE revizyon_id = $1', [id]);
    await ortam!.sahip.sorgu('ALTER TABLE rota_adimi ENABLE TRIGGER USER');
    assert.equal((await vt().tx((db) => revizyonOperasyonKimlikleri(db, id))).get(10), kimlik20);
    const k = await tamam<{ uretimEmriId: number }>(c.planlama, 'POST', `/rota/revizyonlar/${id}/emre-kopyala`, { projeId: denemeProjeId, adet: 3, teslim: null, taslak: true });
    const ie = await vt().tx((db) => db.sorgu<{ id: number; opNo: number }>(
      'SELECT id, op_no AS "opNo" FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [k.uretimEmriId]));
    assert.deepEqual(ie.map((x) => x.opNo), [20, 10]);
    const ilk = ie[1]!;
    const kimlikler = await vt().tx((db) => isEmriOperasyonKimlikleri(db, ie.map((x) => x.id)));
    assert.equal(kimlikler.get(ilk.id), kimlik20, 'emirdeki OP 10 talimatlı operasyondur');
    const talimatlar = await vt().tx((db) => gecerliTalimatlarToplu(db, [{ malzemeId: urun, opNo: 10, operasyonId: kimlikler.get(ilk.id) ?? null }]));
    assert.equal(talimatlar.get(`${String(urun)}:10`)?.metin, 'Kimlikli talimat');
    // Kimliksiz okuma (eski iş emri) ekrandaki numarayla çözülür (3250-2 D3): yürürlükteki rotanın OP 10'u talimatlı operasyondur, defterin
    // kayıtlı 10'u değil.
    assert.equal((await vt().tx((db) => gecerliTalimatlarToplu(db, [{ malzemeId: urun, opNo: 10 }]))).get(`${String(urun)}:10`)?.metin, 'Kimlikli talimat');
    assert.notEqual(await vt().tx((db) => talimatSurumuAdimlari(db, urun, 10, 1, kimlik20)), null);
    assert.notEqual(await vt().tx((db) => talimatSurumuAdimlari(db, urun, 10, 1)), null);
  });

  // 3385: plan satırı adımın operasyon kodunu ve adını taşır (3377: tip içinde sayılır). Emir açıldıktan sonra rota numarası yeniden
  // dizilse de kod operasyon kimliğiyle eşlenir; numarayla eşlense iki adımın kodu yer değiştirirdi.
  test('3385: planlanacak iş emri satırı operasyon kodunu ve adını emrin rota revizyonundan kimlikle alır', async () => {
    const urun = await mamulAc();
    const id = await yururlugeAlinmisRota(urun, [yeniAdim(), yeniAdim({ operasyonTipiId: tip('BM'), kaynak: null }), yeniAdim()]);
    const k = await tamam<{ uretimEmriId: number }>(c.planlama, 'POST', `/rota/revizyonlar/${id}/emre-kopyala`, { projeId: denemeProjeId, adet: 2, teslim: null, taslak: true });
    const tipler = new Map((await vt().tx((db) => db.sorgu<{ id: number; k: string; ad: string }>(
      'SELECT id, coalesce(kisaltma, kod) AS k, ad FROM istasyonlar_operasyon_tipi WHERE id = ANY($1::int[])', [[tip('TRN'), tip('BM')]]))).map((x) => [x.id, x]));
    const trn = tipler.get(tip('TRN'))!;
    const bm = tipler.get(tip('BM'))!;
    const beklenen = [{ kod: `${trn.k}10`, ad: `${trn.ad} 1. operasyon` }, { kod: `${bm.k}10`, ad: `${bm.ad} 1. operasyon` }, { kod: `${trn.k}20`, ad: `${trn.ad} 2. operasyon` }];
    const satirlar = async () => (await vt().tx((db) => planlanacakIsEmirleri(db, { taslakDahil: true })))
      .filter((x) => x.uretimEmriId === k.uretimEmriId).sort((a, b) => a.sira - b.sira);
    const onceki = uretimEmirleriOperasyonKoduCozucusu(isEmriOperasyonKodlari);
    try {
      assert.deepEqual((await satirlar()).map((x) => [x.opNo, x.operasyon]), [[10, beklenen[0]], [20, beklenen[1]], [30, beklenen[2]]]);
      // Rotada ilk iki adımın numarası yer değiştirir; emir eski numaraları korur (3250 b).
      await ortam!.sahip.sorgu('INSERT INTO rota_op_numarasi (malzeme_id, op_no, ilk_revizyon_id) VALUES ($1, 1010, $2), ($1, 1020, $2), ($1, 1030, $2) ON CONFLICT DO NOTHING', [urun, id]);
      await ortam!.sahip.sorgu('ALTER TABLE rota_adimi DISABLE TRIGGER USER');
      await ortam!.sahip.sorgu('UPDATE rota_adimi SET op_no = op_no + 1000 WHERE revizyon_id = $1', [id]);
      await ortam!.sahip.sorgu('UPDATE rota_adimi SET op_no = CASE op_no WHEN 1010 THEN 20 WHEN 1020 THEN 10 ELSE 30 END WHERE revizyon_id = $1', [id]);
      await ortam!.sahip.sorgu('ALTER TABLE rota_adimi ENABLE TRIGGER USER');
      const sonra = await satirlar();
      assert.deepEqual(sonra.map((x) => [x.opNo, x.operasyon]), [[10, beklenen[0]], [20, beklenen[1]], [30, beklenen[2]]]);
      assert.ok(sonra.every((x) => typeof x.operasyonId === 'number'));
      // Çözücü kayıtlı değilken kod yoktur; sıfır ya da uydurma kod verilmez.
      uretimEmirleriOperasyonKoduCozucusu(null);
      assert.deepEqual((await satirlar()).map((x) => x.operasyon), [null, null, null]);
    } finally {
      uretimEmirleriOperasyonKoduCozucusu(onceki);
    }
  });

  test('1476-F: patlamış rota önizlemesi açılışla aynı numarayı verir, kayıt yazmaz; kesirli kök başına adet engeldir; emri açamayan göremez', async () => {
    const ust = await mamulAc();
    const alt = await mamulAc();
    const alt2 = await mamulAc();
    const hm = await hammaddeAc();
    await yururlugeAlinmisRota(alt2, [yeniAdim({ bilesenler: [{ malzemeId: hm, miktar: 1, fireYuzde: 0 }] })]);
    await yururlugeAlinmisRota(alt, [yeniAdim({ bilesenler: [{ malzemeId: alt2, miktar: 3, fireYuzde: 0 }] }), yeniAdim()]);
    const id = await yururlugeAlinmisRota(ust, [yeniAdim({ bilesenler: [{ malzemeId: hm, miktar: 1, fireYuzde: 0 }] }), yeniAdim({ bilesenler: [{ malzemeId: alt, miktar: 2, fireYuzde: 0 }] })]);
    const yol = `/rota/revizyonlar/${id}/patlatma-onizleme`;
    for (const cerez of [c.operator, c.cam]) assert.equal((await istek(cerez, 'GET', yol)).statusCode, 403);
    assert.equal((await istek(c.planlama, 'GET', '/rota/revizyonlar/999999/patlatma-onizleme')).statusCode, 404);
    const sayac = () => vt().tx((db) => db.tek<{ n: number }>('SELECT count(*)::int AS n FROM rota_patlatma WHERE kok_rota_revizyonu_id = $1', [id]));
    const o = await tamam<PatlatmaOnizlemeCevabi>(c.planlama, 'GET', yol);
    assert.equal((await sayac())?.n, 0);
    assert.equal(o.ileti, null);
    assert.equal(o.engel, null);
    assert.deepEqual(o.dugumler.map((d) => [d.dugum, d.dal, d.katman, d.malzeme.id, d.kokBasina, d.tuketen && [d.tuketen.dal, d.tuketen.kaynakOpNo, d.tuketen.emirOpNo], d.adimlar.map((a) => [a.kaynakOpNo, a.emirOpNo])]), [
      ['0.1.1', 'K1.1', 2, alt2, '6', ['K1', 10, 1020], [[10, 1010]]],
      ['0.1', 'K1', 1, alt, '2', [null, 20, 20], [[10, 1020], [20, 1030]]],
      ['0', null, 0, ust, '1', null, [[10, 10], [20, 20]]],
    ]);
    // Açılış önizlemedeki numaraları kullanır.
    const k = await tamam<{ uretimEmriId: number }>(c.planlama, 'POST', `/rota/revizyonlar/${id}/emre-kopyala`, { projeId: denemeProjeId, adet: 4, teslim: null, taslak: true, cokKatmanli: true });
    const nolar = await vt().tx((db) => db.sorgu<{ opNo: number }>('SELECT op_no AS "opNo" FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [k.uretimEmriId]));
    assert.deepEqual(nolar.map((x) => x.opNo), o.dugumler.flatMap((d) => d.adimlar.map((a) => a.emirOpNo)));
    // Kesirli kök başına adet: düğümler görünür, çok katmanlı emir açılamaz.
    const kok2 = await mamulAc();
    const id2 = await yururlugeAlinmisRota(kok2, [yeniAdim({ bilesenler: [{ malzemeId: alt2, miktar: 0.5, fireYuzde: 0 }] })]);
    const o2 = await tamam<PatlatmaOnizlemeCevabi>(c.planlama, 'GET', `/rota/revizyonlar/${id2}/patlatma-onizleme`);
    assert.match(String(o2.engel), /tam sayı/);
    assert.deepEqual(o2.dugumler.map((d) => [d.dal, d.kokBasina]), [['K1', '0.5'], [null, '1']]);
  });

  test('4309: seviye sınırlı önizleme kesilen alt parçayı tek kalem girdi bırakır ve stoktan gelen toplama katar; emir açılışı değişmez', async () => {
    const ust = await mamulAc();
    const alt = await mamulAc();
    const alt2 = await mamulAc();
    const alt3 = await mamulAc();
    const hm = await hammaddeAc();
    await yururlugeAlinmisRota(alt3, [yeniAdim({ bilesenler: [{ malzemeId: hm, miktar: 1, fireYuzde: 0 }] })]);
    await yururlugeAlinmisRota(alt2, [yeniAdim({ bilesenler: [{ malzemeId: alt3, miktar: 1, fireYuzde: 0 }] })]);
    await yururlugeAlinmisRota(alt, [yeniAdim({ bilesenler: [{ malzemeId: alt2, miktar: 3, fireYuzde: 0 }] }), yeniAdim({ bilesenler: [] })]);
    const id = await yururlugeAlinmisRota(ust, [yeniAdim({ bilesenler: [{ malzemeId: hm, miktar: 1, fireYuzde: 0 }] }), yeniAdim({ bilesenler: [{ malzemeId: alt, miktar: 2, fireYuzde: 0 }] })]);
    const yol = `/rota/revizyonlar/${id}/patlatma-onizleme`;
    for (const cerez of [c.operator, c.cam]) assert.equal((await istek(cerez, 'GET', `${yol}?seviye=1`)).statusCode, 403);
    const tum = await tamam<PatlatmaOnizlemeCevabi>(c.planlama, 'GET', yol);
    assert.deepEqual([tum.derinlik, tum.seviye], [3, null]);
    assert.ok(tum.dugumler.every((d) => d.adimlar.every((a) => a.girenler.every((g) => !g.kesildi))));
    const s1 = await tamam<PatlatmaOnizlemeCevabi>(c.planlama, 'GET', `${yol}?seviye=1`);
    assert.deepEqual([s1.ileti, s1.engel, s1.derinlik, s1.seviye], [null, null, 3, 1]);
    assert.deepEqual(s1.dugumler.map((d) => [d.dugum, d.katman]), [['0.1', 1], ['0', 0]]);
    const girenler = s1.dugumler.flatMap((d) => d.adimlar.flatMap((a) => a.girenler.map((g) => [d.dugum, a.kaynakOpNo, g.malzeme.id, g.altDugum, g.kesildi, g.toplam?.kokBasina])));
    assert.deepEqual(girenler, [['0.1', 10, alt2, null, true, '6'], ['0', 10, hm, null, false, '1'], ['0', 20, alt, '0.1', false, '2']]);
    assert.deepEqual(s1.hammaddeToplami.map((t) => [t.malzeme.id, t.toplam.kokBasina]), [[hm, '1'], [alt2, '6']].sort((x, y) => Number(x[0]) - Number(y[0])));
    const s2 = await tamam<PatlatmaOnizlemeCevabi>(c.planlama, 'GET', `${yol}?seviye=2`);
    assert.deepEqual(s2.dugumler.map((d) => d.dugum), ['0.1.1', '0.1', '0']);
    assert.deepEqual(s2.dugumler.flatMap((d) => d.adimlar.flatMap((a) => a.girenler.filter((g) => g.kesildi).map((g) => g.malzeme.id))), [alt3]);
    // Derinlikten küçük olmayan seviye bütün katlarla aynıdır; uygulanan seviye yoktur.
    assert.deepEqual(await tamam<PatlatmaOnizlemeCevabi>(c.planlama, 'GET', `${yol}?seviye=5`), tum);
    for (const v of ['0', '6', 'metin', '1.5']) assert.equal((await istek(c.planlama, 'GET', `${yol}?seviye=${v}`)).statusCode, 400);
    // Emir açılışı seviyeyi bilmez: bütün katlar açılır.
    const k = await tamam<{ uretimEmriId: number }>(c.planlama, 'POST', `/rota/revizyonlar/${id}/emre-kopyala`, { projeId: denemeProjeId, adet: 1, teslim: null, taslak: true, cokKatmanli: true });
    const nolar = await vt().tx((db) => db.sorgu<{ opNo: number }>('SELECT op_no AS "opNo" FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [k.uretimEmriId]));
    assert.deepEqual(nolar.map((x) => x.opNo), tum.dugumler.flatMap((d) => d.adimlar.map((a) => a.emirOpNo)));
    // Alt parçasız ürün: derinlik 0, seviye uygulanmaz (sıfır uydurulmaz).
    const tek = await mamulAc();
    const idTek = await yururlugeAlinmisRota(tek, [yeniAdim({ bilesenler: [{ malzemeId: hm, miktar: 1, fireYuzde: 0 }] })]);
    for (const ek of ['', '?seviye=1']) {
      const o = await tamam<PatlatmaOnizlemeCevabi>(c.planlama, 'GET', `/rota/revizyonlar/${idTek}/patlatma-onizleme${ek}`);
      assert.deepEqual([o.derinlik, o.seviye, o.dugumler.length], [0, null, 1]);
    }
  });

  test('2557: patlamış rota önizlemesinde adım adedi ve malzemeler açılan emrin malzeme ihtiyacıyla aynıdır; dal çarpanı adedi büyütür, malzemeyi büyütmez', async () => {
    const ust = await mamulAc();
    const alt = await mamulAc();
    const hm = await hammaddeAc();
    const hm2 = await hammaddeAc();
    const yan = await hammaddeAc();
    await yururlugeAlinmisRota(alt, [
      yeniAdim({ firePayiYuzde: 20, bilesenler: [{ malzemeId: hm2, miktar: 0.5, fireYuzde: 10 }] }),
      yeniAdim({ bilesenler: [] }),
    ]);
    const id = await yururlugeAlinmisRota(ust, [
      yeniAdim({ dal: 'A', adetCarpani: 2, bilesenler: [{ malzemeId: hm, miktar: 1, fireYuzde: 0 }] }),
      yeniAdim({ dal: 'B', firePayiYuzde: 50, bilesenler: [{ malzemeId: alt, miktar: 3, fireYuzde: 0 }], yanUrunler: [{ malzemeId: yan, miktar: 2 }] }),
      yeniAdim({ birlesen: ['A', 'B'], firePayiYuzde: 10, bilesenler: [] }),
    ]);
    const o = await tamam<PatlatmaOnizlemeCevabi>(c.planlama, 'GET', `/rota/revizyonlar/${id}/patlatma-onizleme?miktar=4`);
    assert.equal(o.engel, null);
    assert.equal(o.miktar, '4');
    const kok = o.dugumler.find((d) => d.dugum === '0')!;
    const k1 = o.dugumler.find((d) => d.dugum === '0.1')!;
    // Birleşme adımının firesi iki dalı da büyütür, B dalının firesi A'yı büyütmez; A dalı mamul başına 2 parça işler.
    assert.deepEqual(kok.adimlar.map((a) => [a.cikti, a.adet?.siparis, a.cikanAdet?.siparis]), [
      ['ara-hal', '8.8889', '8.8889'], ['ara-hal', '8.8889', '4.4444'], ['urun', '4.4444', '4'],
    ]);
    assert.deepEqual(kok.adimlar[0]?.girenler.map((g) => [g.malzeme.id, g.altDugum, g.toplam?.kokBasina, g.toplam?.siparis]), [[hm, null, '1.1111', '4.4444']]);
    assert.deepEqual(kok.adimlar[1]?.girenler.map((g) => [g.malzeme.id, g.altDugum, g.toplam?.siparis]), [[alt, '0.1', '26.6667']]);
    assert.deepEqual(kok.adimlar[1]?.yanUrunler.map((y) => [y.malzeme.id, y.toplam?.siparis]), [[yan, '17.7778']]);
    // Alt düğüm kök başına 3 adettir; ardılı olan tüketen adımın firesiyle büyür.
    assert.deepEqual(k1.adimlar.map((a) => [a.cikti, a.adet?.kokBasina, a.adet?.siparis]), [['ara-hal', '8.3333', '33.3333'], ['urun', '6.6667', '26.6667']]);
    assert.deepEqual(o.hammaddeToplami.map((t) => [t.malzeme.id, t.toplam.siparis]), [[hm, '4.4444'], [hm2, '18.3333']].sort((x, y) => Number(x[0]) - Number(y[0])));
    // Açılan emir aynı sayıları verir.
    const k = await tamam<{ uretimEmriId: number }>(c.planlama, 'POST', `/rota/revizyonlar/${id}/emre-kopyala`, { projeId: denemeProjeId, adet: 4, teslim: null, taslak: true, cokKatmanli: true });
    const ihtiyac = (await vt().tx((db) => emirlerinMalzemeIhtiyaci(db, [k.uretimEmriId]))).get(k.uretimEmriId) ?? [];
    const onizleme = o.dugumler.flatMap((d) => d.adimlar.flatMap((a) => a.girenler.filter((g) => g.altDugum === null)
      .map((g) => [a.emirOpNo, g.malzeme.id, Number(g.toplam?.siparis)])));
    assert.deepEqual(onizleme.sort((x, y) => Number(x[0]) - Number(y[0])), ihtiyac.map((m) => [m.opNo, m.malzemeNo, Number(Number(m.brut).toFixed(4))]));
    // Emrin adım adedi (dal çarpanı) önizlemenin kayıpsız adedidir.
    const carpanlar = await vt().tx((db) => db.sorgu<{ opNo: number; adetCarpani: number | null }>(
      'SELECT i.op_no AS "opNo", d.adet_carpani AS "adetCarpani" FROM uretim_emirleri_is_emri i LEFT JOIN uretim_emirleri_is_emri_dali d ON d.is_emri_id = i.id WHERE i.uretim_emri_id = $1 ORDER BY i.sira', [k.uretimEmriId]));
    assert.deepEqual(carpanlar.map((x) => [x.opNo, x.adetCarpani ?? 1]), [[1010, 3], [1020, 3], [10, 2], [20, 1], [30, 1]]);
    // 2605 a: önizlemenin hedef adedi emrin adım hedefidir (adet x dal çarpanı, firesiz).
    const hedefler = o.dugumler.flatMap((d) => d.adimlar.map((a) => [a.emirOpNo, a.hedef?.kokBasina, a.hedef?.siparis]));
    assert.deepEqual(hedefler.sort((x, y) => Number(x[0]) - Number(y[0])), carpanlar.map((x) => [x.opNo, String(x.adetCarpani ?? 1), String(4 * (x.adetCarpani ?? 1))]).sort((x, y) => Number(x[0]) - Number(y[0])));
    // 3960 a: adım ayrıntısı revizyon ayrıntısındaki adımla aynıdır (süre, tip, kontrol, talimat); şartname bağı yoksa boş dizi.
    const r = await tamam<RevizyonAyrintisi>(c.planlama, 'GET', `/rota/revizyonlar/${id}`);
    assert.deepEqual(kok.adimlar.map((a) => a.ayrinti && [a.ayrinti.operasyonTipi.id, a.ayrinti.birimSureDk, a.ayrinti.ayarSuresiDk, a.ayrinti.hazirlikDk, a.ayrinti.firePayiYuzde,
      a.ayrinti.kontrolTuru, a.ayrinti.ilkParca, a.ayrinti.talimat, a.ayrinti.sartnameler]),
    r.adimlar.map((a) => [a.operasyonTipi.id, a.birimSureDk, a.ayarSuresiDk, a.hazirlikDk, a.firePayiYuzde, a.kontrolTuru, a.ilkParca, a.talimat, []]));
    assert.ok(o.dugumler.every((d) => d.adimlar.every((a) => a.ayrinti !== null)));
    // Miktar verilmezse 1; geçersiz miktar reddedilir.
    assert.equal((await tamam<PatlatmaOnizlemeCevabi>(c.planlama, 'GET', `/rota/revizyonlar/${id}/patlatma-onizleme`)).miktar, '1');
    for (const m of ['0', '1.5', 'x']) assert.equal((await istek(c.planlama, 'GET', `/rota/revizyonlar/${id}/patlatma-onizleme?miktar=${m}`)).statusCode, 400);
  });

  test('2610 a: önizlemede ara adımın statülü kartı ve statüdeki stoğu; statü açılmamışsa ve stok yoksa null, önizleme statü yazmaz', async () => {
    const urun = await mamulAc();
    const hm = await hammaddeAc();
    const id = await yururlugeAlinmisRota(urun, [
      yeniAdim({ bilesenler: [{ malzemeId: hm, miktar: 1, fireYuzde: 0 }] }), yeniAdim({ bilesenler: [] }), yeniAdim({ bilesenler: [] }),
    ]);
    const birak = araHalCozucusuKaydet(adimAraHalleri);
    try {
      const statuSayisi = async () => (await vt().tek<{ n: number }>('SELECT count(*)::int AS n FROM recete_rota_statu'))!.n;
      const onizle = async () => (await tamam<PatlatmaOnizlemeCevabi>(c.planlama, 'GET', `/rota/revizyonlar/${id}/patlatma-onizleme?miktar=2`)).dugumler[0]!.adimlar;
      const once = await statuSayisi();
      const a = await onizle();
      assert.equal(await statuSayisi(), once, 'önizleme statü açmaz');
      assert.deepEqual(a.map((x) => [x.kaynakOpNo, x.araHal?.statu ?? null, x.araHal?.kart?.id ?? null, x.araHal?.stok ?? null]), [
        [10, null, hm, null], [20, null, hm, null], [30, null, null, null],
      ]);
      assert.equal(a[2]?.araHal, null, 'ürün adımında ara hal yok');
      // Sayım statüyü açar; stok statüdeki bakiyedir: eksi bakiyeli konum toplamdan düşer, karar bekleyen plana sayılmaz.
      const statuId = (await vt().tx((db) => adimStatusu(db, { malzemeNo: urun, opNo: 10 })))!;
      const konumlar = (await vt().sorgu<{ id: number }>("SELECT id FROM stok_konum ORDER BY id LIMIT 2")).map((k) => k.id);
      const bakiye = (konum: number, miktar: string, kalite = 'serbest') => ortam!.sahip.sorgu(
        'INSERT INTO stok_bakiye (malzeme_id, konum_id, statu_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, $4, $5, now())', [hm, konum, statuId, kalite, miktar]);
      await bakiye(konumlar[0]!, '5');
      await bakiye(konumlar[1]!, '-2');
      await bakiye(konumlar[0]!, '3', 'karar_bekliyor');
      const b = await onizle();
      const statu = (await vt().tek<{ ad: string }>('SELECT ad FROM recete_rota_statu WHERE id = $1', [statuId]))!;
      assert.deepEqual(b[0]?.araHal, { statu: { id: statuId, ad: statu.ad }, kart: b[0]?.araHal?.kart, stok: { toplam: '6', planaSayilan: '3' } });
      assert.equal(b[0]?.araHal?.kart?.id, hm);
      assert.deepEqual(b[1]?.araHal?.stok ?? null, null, 'açılmamış statünün stoğu yok');
    } finally {
      birak();
    }
  });

  test('RT-58: ağaç üstten aşağı toplam ihtiyacı fire paylarıyla döner; alt mamul kendi rotasıyla açılır', async () => {
    const ust = await mamulAc();
    const alt = await mamulAc();
    const hm = await hammaddeAc();
    await yururlugeAlinmisRota(alt, [yeniAdim({ bilesenler: [{ malzemeId: hm, miktar: 0.5, fireYuzde: 0 }] })]);
    const id = await yururlugeAlinmisRota(ust, [yeniAdim({ firePayiYuzde: 20, bilesenler: [{ malzemeId: alt, miktar: 2, fireYuzde: 10 }, { malzemeId: hm, miktar: 3, fireYuzde: 0 }] })]);
    const ayrinti8 = await tamam<RevizyonAyrintisi>(c.kalite, 'GET', `/rota/revizyonlar/${id}?miktar=8`);
    assert.equal(ayrinti8.miktar, '8');
    assert.equal(ayrinti8.adimlar[0]?.adimMiktari, '10');
    assert.deepEqual(ayrinti8.adimlar[0]?.bilesenler.map((b) => b.toplamMiktar), ['22', '30']);
    assert.equal(ayrinti8.ozet.toplamTeorikSureDk, '50');
    const agac = await tamam<AgacCevabi>(c.kalite, 'GET', `/rota/revizyonlar/${id}/agac?miktar=8`);
    assert.deepEqual(agac.dugumler.map((d) => [d.derinlik, d.ust, d.malzeme.id, d.toplamMiktar]), [
      [1, null, alt, '22'], [2, 0, hm, '11'], [1, null, hm, '30'],
    ]);
    assert.deepEqual(agac.toplamlar.map((t) => [t.malzeme.id, t.miktar]), [[hm, '41']]);
    assert.equal(agac.dugumler[0]?.revizyon?.harf, 'A');
    const disaridan = await vt().tx((db) => urunAgaci(db, ust, 8));
    assert.deepEqual(disaridan?.toplamlar, agac.toplamlar);
    // Malzemeler bölümü: hammadde iki rotada (alt ve üst) bileşendir.
    const kul = await tamam<KullanimCevabi>(c.kalite, 'GET', `/rota/malzeme-kullanimi?malzemeIdleri=${hm},${alt}`);
    assert.deepEqual(kul.kullanimlar.filter((k) => k.malzemeId === hm).map((k) => [k.urun.id, k.revizyon.harf, k.rol]).sort(), [[alt, 'A', 'bilesen'], [ust, 'A', 'bilesen']].sort());
    assert.deepEqual(kul.kullanimlar.filter((k) => k.malzemeId === alt).map((k) => k.urun.id), [ust]);
    assert.equal((await istek(c.kalite, 'GET', '/rota/malzeme-kullanimi?malzemeIdleri=abc')).statusCode, 400);
  });

  test('RT-60, RT-61, RT-62, RT-63: CAM talimat yazar; sürüm artar, eski kalır; revizyon değişmez; adımı olmayan numaraya ve eski sürümle yazı reddedilir', async () => {
    const urun = await mamulAc();
    const id = await yururlugeAlinmisRota(urun, [yeniAdim()]);
    const once = await ayrinti(id);
    const yaz = (cerez: Cerez, opNo: number, metin: string, okunanSurum: number | null) =>
      istek(cerez, 'POST', `/rota/urunler/${urun}/talimat-yaz`, { opNo, metin, okunanSurum });
    assert.equal((await yaz(c.operator, 10, 'Deneme talimat', null)).statusCode, 403);
    assert.equal((await yaz(c.kalite, 10, 'Deneme talimat', null)).statusCode, 403);
    const bir = await yaz(c.cam, 10, 'Birinci talimat', null);
    assert.equal(bir.statusCode, 200, bir.body);
    const eskiTalimat = await yaz(c.planlama, 10, 'Eski sürümden', null);
    assert.equal(eskiTalimat.statusCode, 409);
    assert.equal(eskiTalimat.json<{ ayrinti?: { neden?: string } }>().ayrinti?.neden, 'eski-surum');
    const iki = await yaz(c.planlama, 10, 'İkinci talimat', 1);
    assert.deepEqual(iki.json<TalimatlarCevabi>().surumler.map((s) => [s.surum, s.metin, s.yazan.ad]), [
      [2, 'İkinci talimat', 'Deneme planlama'], [1, 'Birinci talimat', 'Deneme cam'],
    ]);
    assert.equal((await yaz(c.cam, 90, 'Olmayan adım', null)).statusCode, 400);
    const sonra = await ayrinti(id);
    assert.equal(sonra.revizyon.surum, once.revizyon.surum);
    assert.deepEqual(sonra.adimlar[0]?.talimat, { surum: 2, metin: 'İkinci talimat' });
    await assert.rejects(vt().sorgu('UPDATE rota_talimati SET metin = $1 WHERE malzeme_id = $2', ['x', urun]), /yalnız ekleme/);
  });

  test('RT-54, RT-64: disari yürürlükteki revizyonu, adım bileşenlerini ve emre sabitlenecek talimat sürümünü verir', async () => {
    const urun = await mamulAc();
    const hm = await hammaddeAc();
    const id = await yururlugeAlinmisRota(urun, [yeniAdim({ bilesenler: [{ malzemeId: hm, miktar: 1.25, fireYuzde: 3 }] }), yeniAdim({ kaynak: null })]);
    await tamam(c.cam, 'POST', `/rota/urunler/${urun}/talimat-yaz`, { opNo: 20, metin: 'Deneme', okunanSurum: null });
    const r = await vt().tx((db) => yururluktekiRevizyon(db, urun));
    assert.equal(r?.id, id);
    assert.deepEqual(r?.adimlar.map((a) => [a.opNo, a.kaynak === null, a.talimatSurumu]), [[10, false, null], [20, true, 1]]);
    assert.deepEqual(await vt().tx((db) => adimBilesenleri(db, id, 10)), [{ malzemeId: hm, miktar: '1.2500', fireYuzde: '3.00' }]);
    assert.equal(await vt().tx((db) => revizyonGetir(db, 2147483000)), null);
    assert.equal(await vt().tx((db) => yururluktekiRevizyon(db, hm)), null);
  });
  // Plan her emrin rota revizyonunu ayrı okuyordu; toplu okuma aynı sonucu sabit sayıda sorguyla verir.
  test('RT-54b: revizyonlar toplu okur; her revizyon revizyonGetir ile aynıdır, olmayan kimlik haritada yoktur; sorgu sayısı revizyon sayısıyla artmaz', async () => {
    const urun = await mamulAc();
    const urun2 = await mamulAc();
    const hm = await hammaddeAc();
    const a = await yururlugeAlinmisRota(urun, [yeniAdim({ bilesenler: [{ malzemeId: hm, miktar: 1.25, fireYuzde: 3 }] }), yeniAdim({ kaynak: null })]);
    await tamam(c.cam, 'POST', `/rota/urunler/${urun}/talimat-yaz`, { opNo: 20, metin: 'Deneme', okunanSurum: null });
    const b = await yururlugeAlinmisRota(urun2, [yeniAdim(), yeniAdim(), yeniAdim()]);
    const yok = 2147483000;
    const sorguSay = async <T,>(f: (db: Parameters<Parameters<ReturnType<typeof vt>['tx']>[0]>[0]) => Promise<T>): Promise<[T, number]> => vt().tx(async (db) => {
      let n = 0;
      const sayan = new Proxy(db, { get: (h, ad, al) => { const d = Reflect.get(h, ad, al) as unknown; if (typeof d !== 'function') return d; return (...x: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') n += 1; return (d as (...y: unknown[]) => unknown).apply(h, x); }; } });
      const sonuc = await f(sayan);
      return [sonuc, n];
    });
    const [harita, toplu] = await sorguSay((db) => revizyonlar(db, [a, b, yok, a]));
    assert.deepEqual([...harita.keys()].sort((x, y) => x - y), [a, b].sort((x, y) => x - y));
    assert.deepEqual(harita.get(a), await vt().tx((db) => revizyonGetir(db, a)));
    assert.deepEqual(harita.get(b), await vt().tx((db) => revizyonGetir(db, b)));
    assert.deepEqual(harita.get(a)?.adimlar.map((x) => x.talimatSurumu), [null, 1]);
    const [, tekli] = await sorguSay((db) => revizyonlar(db, [a]));
    assert.equal(toplu, tekli);
    assert.deepEqual(await vt().tx((db) => revizyonlar(db, [])), new Map());
  });

  test('F1-F3, F6, FS3 b: fason firma her operasyon tipinde adımın kaynağı olur; süresiz, termin günüyle onaya gider ve dakika toplamına girmez', async () => {
    const firma = async (ad: string, fason: boolean) =>
      (await tamam<{ firma: { id: number; surum: number } }>(c.yonetici, 'POST', '/musteri-tedarikci/firmalar/ekle', { ad, tur: 'tedarikci', fason })).firma;
    const fasoncu = await firma(`Deneme fasoncu ${++sayac}`, true);
    const fasonsuz = await firma(`Deneme tedarikci ${++sayac}`, false);
    // Seçici yalnız kullanımdaki, fason işaretli firmaları sunar.
    const fasonlar = (await tamam<SeceneklerCevabi>(c.planlama, 'GET', '/rota/secenekler')).fasonFirmalar.map((f) => f.id);
    assert.equal(fasonlar.includes(fasoncu.id), true);
    assert.equal(fasonlar.includes(fasonsuz.id), false);
    // KD-021: finansın arama sınırını fason olmayan firmalar doldursa da fason firma listede kalır.
    for (let i = 0; i < 55; i += 1) await firma(`Deneme aa tedarikci ${++sayac}`, false);
    const sondaki = await firma(`Deneme zz fasoncu ${++sayac}`, true);
    assert.equal((await tamam<SeceneklerCevabi>(c.planlama, 'GET', '/rota/secenekler')).fasonFirmalar.some((f) => f.id === sondaki.id), true);
    const urun = await mamulAc();
    const { id } = (await taslakAc(urun)).json<KomutCevabi>();
    const fasonAdim = (p: Partial<AdimGirdisi> = {}) =>
      yeniAdim({ ad: 'Kaplama', kaynak: { tur: 'fason', id: fasoncu.id }, ayarSuresiDk: null, birimSureDk: null, terminGun: 7, ...p });
    // Firma fason işaretli değilse ya da yoksa kaydedilmez; fason adımda süre, fasonsuz adımda termin reddedilir.
    for (const kaynak of [{ tur: 'fason' as const, id: fasonsuz.id }, { tur: 'fason' as const, id: 2_147_483_000 }]) {
      const red = await kaydet(id, 1, [yeniAdim(), fasonAdim({ kaynak })]);
      assert.equal(red.statusCode, 400, red.body);
      assert.equal(red.json<{ alan: string }>().alan, 'adimlar.1.kaynak');
    }
    assert.equal((await kaydet(id, 1, [yeniAdim(), fasonAdim({ birimSureDk: 2 })])).json<{ alan: string }>().alan, 'adimlar.1.ayarSuresiDk');
    assert.equal((await kaydet(id, 1, [yeniAdim({ terminGun: 7 }), fasonAdim()])).json<{ alan: string }>().alan, 'adimlar.0.terminGun');
    // RT-69: fason adımda aday makine ya da kişi ve paralel bölme kaydedilmez.
    const rt69: [Partial<AdimGirdisi>, string][] = [
      [{ adaylar: [{ kaynak: { tur: 'makine', id: makineB }, ayarSuresiDk: null, birimSureDk: null }] }, 'adimlar.1.adaylar'],
      [{ makineKullanimi: 'paralel', enKucukParca: 2 }, 'adimlar.1.makineKullanimi'],
    ];
    for (const [ek, alan] of rt69) {
      const red = await kaydet(id, 1, [yeniAdim(), fasonAdim(ek)]);
      assert.equal(red.statusCode, 400, red.body);
      assert.equal(red.json<{ alan: string }>().alan, alan);
    }
    assert.equal((await kaydet(id, 1, [yeniAdim(), fasonAdim({ terminGun: null })])).statusCode, 200);
    assert.equal((await kaydet(id, 2, [yeniAdim(), fasonAdim()])).statusCode, 200);
    const a = await ayrinti(id);
    assert.deepEqual(a.adimlar.map((x) => [x.kaynak?.tur, x.terminGun, x.teorikSureDk]), [['makine', null, '32'], ['fason', 7, null]]);
    const fk = a.adimlar[1]?.kaynak;
    assert.ok(fk && fk.id !== null);
    assert.equal(fk.ad.startsWith('Deneme fasoncu'), true);
    assert.equal(fk.istasyon, null);
    assert.deepEqual([a.ozet.toplamTeorikSureDk, a.ozet.enUzunAdimOpNo, a.ozet.fasonTerminGunu], ['32', a.adimlar[0]?.opNo, 7]);
    // Ekran gövdeyi ayrıntıdan kurar: fason kaynak ve termin gidip gelir.
    assert.equal((await kaydet(id, 3, a.adimlar.map(govdeye))).statusCode, 200);
    // Veritabanı da kuralı tutar: fason adıma süre yazılamaz.
    await assert.rejects(vt().tx((db) => db.sorgu('UPDATE rota_adimi SET birim_sure_dk = 1 WHERE revizyon_id = $1 AND fason_firma_id IS NOT NULL', [id])),
      /rota_adimi_fason_suresiz/);
    const g = await komut(id, 'onaya-gonder', { surum: 4 }, c.planlama);
    assert.equal(g.statusCode, 200, g.body);
    const o = await komut(id, 'onayla', { surum: g.json<KomutCevabi>().surum, yururlugeAl: true }, c.mudur);
    assert.equal(o.statusCode, 200, o.body);
    // Başka modüllere: fason adımın makine ya da kişi kaynağı yoktur; firma ve termin ayrı alandadır.
    const r = await vt().tx((db) => revizyonGetir(db, id));
    assert.deepEqual(r?.adimlar.map((x) => [x.kaynak?.tur ?? null, x.fason]), [['makine', null], [null, { firmaId: fasoncu.id, terminGun: 7, tur: null, donusKontrolu: null, kontrolBeklemeGun: null }]]);
    // Taslak yürürlükteki revizyondan açılınca fason adım olduğu gibi kopyalanır.
    const b = (await taslakAc(urun, { tur: 'revizyon', revizyonId: id })).json<KomutCevabi>().id;
    assert.deepEqual((await ayrinti(b)).adimlar.map((x) => [x.kaynak?.tur, x.terminGun]), [['makine', null], ['fason', 7]]);
    // Termin isteğe bağlıdır: termini boş fason adımlı rota onaya gider; termin toplamı uydurulmaz (null).
    // Yeni kart açılmaz (malzeme aramasının sınırını kaydırır): yürürlükteki revizyondan açılan taslak kullanılır.
    const bk = await kaydet(b, 1, [yeniAdim(), fasonAdim({ terminGun: null })]);
    assert.equal(bk.statusCode, 200, bk.body);
    const bg = await komut(b, 'onaya-gonder', { surum: bk.json<KomutCevabi>().surum }, c.planlama);
    assert.equal(bg.statusCode, 200, bg.body);
    const ba = await ayrinti(b);
    assert.deepEqual([ba.adimlar[1]?.terminGun, ba.ozet.fasonTerminGunu], [null, null]);
  });

  // 4298 D0: kontrol dış adımı bayrağı rotada da kaynaksız ve süresiz tutulur, gün alır; bayrak varsayılanı false.
  test('kısıt (4298 D0): rota adımında kontrol dış adımı kaynaksız, süresiz, günlü; iç adım günsüz', async () => {
    const urun = await mamulAc();
    const { id } = (await taslakAc(urun)).json<KomutCevabi>();
    const k = await kaydet(id, 1, [yeniAdim(), yeniAdim({ ad: 'Kaplama', kaynak: { tur: 'fason', id: null }, ayarSuresiDk: null, birimSureDk: null, terminGun: 5 })]);
    assert.equal(k.statusCode, 200, k.body);
    const [ic, fason] = (await ayrinti(id)).adimlar.map((x) => x.opNo);
    const yaz = (sql: string, opNo: number | undefined) => vt().tx((db) => db.sorgu(`UPDATE rota_adimi SET ${sql} WHERE revizyon_id = $1 AND op_no = $2`, [id, opNo]));
    const bayraklar = await vt().tx((db) => db.sorgu<{ k: boolean }>('SELECT kontrol_disi AS k FROM rota_adimi WHERE revizyon_id = $1 ORDER BY op_no', [id]));
    assert.deepEqual(bayraklar.map((x) => x.k), [false, false]);
    await assert.rejects(yaz('kontrol_disi = true', fason), /rota_adimi_kontrol_disi_kaynaksiz/);
    await yaz('fason_firmasiz = false, kontrol_disi = true, termin_gun = 3', fason);
    await assert.rejects(yaz(`makine_id = ${String(makineB)}`, fason), /rota_adimi_kontrol_disi_kaynaksiz/);
    await assert.rejects(yaz('birim_sure_dk = 1', fason), /rota_adimi_kontrol_disi_suresiz/);
    await assert.rejects(yaz('termin_gun = 3', ic), /rota_adimi_termin_fasonda/);
  });

  // 4298 D1a (Testler 3, 5, 22, 25): dış kontrol adımı yalnız GKK ya da KYM tipinde, kaynaksız ve süresiz seçilir; gün isteğe bağlıdır.
  test('4298 D1a: dış kontrol adımı kaynaksız ve günlü kaydedilir, tip ve kaynak denetlenir; eski kontrol türü ve bayrak kayıtta korunur', async () => {
    const urun = await mamulAc();
    const { id } = (await taslakAc(urun)).json<KomutCevabi>();
    const disKontrol = (p: Partial<AdimGirdisi> = {}) =>
      yeniAdim({ ad: 'Kalite', operasyonTipiId: tip('GKK'), kaynak: null, ayarSuresiDk: null, birimSureDk: null, terminGun: 2, kontrolDisi: true, bilesenler: [], ...p });
    const fason = yeniAdim({ ad: 'Kaplama', kaynak: { tur: 'fason', id: null }, ayarSuresiDk: null, birimSureDk: null, terminGun: 5, kontrolTuru: 'kaynakta', bilesenler: [] });
    const alan = async (adimlar: AdimGirdisi[]) => {
      const r = await kaydet(id, 1, adimlar);
      assert.equal(r.statusCode, 400, r.body);
      return r.json<{ alan: string }>().alan;
    };
    // Test 3: kaynak ya da süre verilen dış kontrol adımı reddedilir.
    assert.match(await alan([yeniAdim(), disKontrol({ kaynak: { tur: 'istasyon', id: istasyonA } })]), /^adimlar\.1\./);
    assert.match(await alan([yeniAdim(), disKontrol({ birimSureDk: 2 })]), /^adimlar\.1\./);
    // Test 22: GKK ya da KYM dışındaki tipte işaret reddedilir.
    assert.equal(await alan([yeniAdim(), disKontrol({ operasyonTipiId: tip('TRN') })]), 'adimlar.1.kontrolDisi');
    // Test 3: gün boş kabul; istasyonlu GKK iç adımı bugünkü gibi kaydedilir (işaretsiz, günsüz).
    const icGkk = yeniAdim({ ad: 'Giriş kontrol', operasyonTipiId: tip('GKK'), kaynak: { tur: 'istasyon', id: istasyonA }, bilesenler: [] });
    // Risk r1: dış kontrolün tek öncülü fason olmalı; öncülü iç adım ya da bağımsız (öncülsüz) dış kontrol reddedilir.
    const fason2 = yeniAdim({ ad: 'Boya', kaynak: { tur: 'fason', id: null }, ayarSuresiDk: null, birimSureDk: null, terminGun: 4, bilesenler: [] });
    assert.equal(await alan([yeniAdim(), icGkk, disKontrol()]), 'adimlar.2.kontrolDisi');
    assert.equal(await alan([yeniAdim(), fason, disKontrol({ bagimlilik: 'bagimsiz' })]), 'adimlar.2.kontrolDisi');
    const k = await kaydet(id, 1, [yeniAdim(), fason, disKontrol({ terminGun: null, operasyonTipiId: tip('KYM'), muayene: { yer: 'firmada', yapan: 'musteri', haberGun: null, belgeler: [] } }), fason2, icGkk]);
    assert.equal(k.statusCode, 200, k.body);
    const a = await ayrinti(id);
    assert.deepEqual(a.adimlar.map((x) => [x.kontrolDisi, x.kaynak?.tur ?? null, x.terminGun]),
      [[false, 'makine', null], [false, 'fason', 5], [true, null, null], [false, 'fason', 4], [false, 'istasyon', null]]);
    // Test 5: alanı göndermeyen ekran (ayrıntıdan kurulan gövde) bayrağı ve eski kontrol türünü silmez.
    const k2 = await kaydet(id, k.json<KomutCevabi>().surum, a.adimlar.map(govdeye));
    assert.equal(k2.statusCode, 200, k2.body);
    const satirlar = await vt().tx((db) => db.sorgu<{ d: boolean; t: string; g: number | null }>(
      'SELECT kontrol_disi AS d, kontrol_turu AS t, termin_gun AS g FROM rota_adimi WHERE revizyon_id = $1 ORDER BY sira', [id]));
    assert.deepEqual(satirlar.map((x) => [x.d, x.t, x.g]), [[false, 'gkk', null], [false, 'kaynakta', 5], [true, 'gkk', null], [false, 'gkk', 4], [false, 'gkk', null]]);
    // Test 25: onaylı rotadan emre kopya açılır, bayrak ve gün emirde; revizyon kopyasında bayrak kalır.
    const g = await komut(id, 'onaya-gonder', { surum: k2.json<KomutCevabi>().surum }, c.planlama);
    assert.equal(g.statusCode, 200, g.body);
    const o = await komut(id, 'onayla', { surum: g.json<KomutCevabi>().surum, yururlugeAl: true }, c.mudur);
    assert.equal(o.statusCode, 200, o.body);
    // 4298 D1b: patlatma önizlemesinde firmada muayene adımının yeri "Firmada muayene"dir (eksik yer gibi boş değil), ayrıntı bayrağı taşır.
    const po = await tamam<PatlatmaOnizlemeCevabi>(c.planlama, 'GET', `/rota/revizyonlar/${id}/patlatma-onizleme`);
    assert.deepEqual(po.dugumler[0]!.adimlar.map((x) => [x.ayrinti?.kontrolDisi, x.yer === 'Firmada muayene']),
      [[false, false], [false, false], [true, true], [false, false], [false, false]]);
    const emirAdimlari = (emir: number) => vt().tx((db) => db.sorgu<{ d: boolean; g: number | null; k: number }>(
      `SELECT kontrol_disi AS d, termin_gun AS g, num_nonnulls(makine_id, kisi_id, istasyon_id, fason_firma_id) AS k
         FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira`, [emir]));
    const emirler: number[] = [];
    for (const cokKatmanli of [false, true]) {
      const e = await istek(c.planlama, 'POST', `/rota/revizyonlar/${id}/emre-kopyala`, { projeId: denemeProjeId, adet: 2, teslim: null, cokKatmanli });
      assert.equal(e.statusCode, 200, e.body);
      emirler.push(e.json<{ uretimEmriId: number }>().uretimEmriId);
      const ie = await emirAdimlari(emirler.at(-1)!);
      assert.deepEqual(ie.map((x) => [x.d, x.g]), [[false, null], [false, 5], [true, null], [false, 4], [false, null]]);
      assert.deepEqual(ie.filter((x) => x.d).map((x) => x.k), [0]);
    }
    const b = (await taslakAc(urun, { tur: 'revizyon', revizyonId: id })).json<KomutCevabi>().id;
    const ba = await ayrinti(b);
    assert.deepEqual(ba.adimlar.map((x) => [x.kontrolDisi, x.terminGun]), [[false, null], [false, 5], [true, null], [false, 4], [false, null]]);
    // Bekleyen emre yeni revizyon uygulanınca iç adımdan dış kontrole dönen iş emri bayrağını alır ve değişiklik listesinde görünür.
    const govde = ba.adimlar.map(govdeye);
    govde[4] = { ...govde[4]!, kaynak: null, ayarSuresiDk: null, birimSureDk: null, kontrolDisi: true, terminGun: 1 };
    const bk = await kaydet(b, 1, govde);
    assert.equal(bk.statusCode, 200, bk.body);
    const bg = await komut(b, 'onaya-gonder', { surum: bk.json<KomutCevabi>().surum }, c.planlama);
    assert.equal(bg.statusCode, 200, bg.body);
    assert.equal((await komut(b, 'onayla', { surum: bg.json<KomutCevabi>().surum, yururlugeAl: true }, c.mudur)).statusCode, 200);
    const u = await istek(c.planlama, 'POST', `/rota/emirler/${emirler[0]!}/yururlukteki-rotayi-uygula`);
    assert.equal(u.statusCode, 200, u.body);
    assert.match(JSON.stringify(u.json()), /dış kontrol/);
    const sonra = await emirAdimlari(emirler[0]!);
    assert.deepEqual(sonra.map((x) => [x.d, x.g, x.k]), [[false, null, 2], [false, 5, 0], [true, null, 0], [false, 4, 0], [true, 1, 0]]);
  });

  // 4360: fason adımının türü (dış üretim / dış muayene) saklanır, yalnız fasonda tutulur, göndermeyen ekran kayıtlı seçimi korur,
  // revizyon kopyasına geçer. Var olan dış kontrol adımlı rota yeniden kaydedilir (Risk v3). Yeni emirde fason arkasına adım eklenmez.
  test('4360: fason türü saklanır ve korunur; dış kontrol adımlı rota kaydedilir; emirde otomatik kontrol adımı yok', async () => {
    const urun = await mamulAc();
    const { id } = (await taslakAc(urun)).json<KomutCevabi>();
    const fason = (p: Partial<AdimGirdisi> = {}) =>
      yeniAdim({ ad: 'Kaplama', kaynak: { tur: 'fason', id: null }, ayarSuresiDk: null, birimSureDk: null, terminGun: 5, bilesenler: [], ...p });
    const disKontrol = yeniAdim({ ad: 'Kalite', operasyonTipiId: tip('GKK'), kaynak: null, ayarSuresiDk: null, birimSureDk: null, terminGun: 2, kontrolDisi: true, bilesenler: [] });
    const k = await kaydet(id, 1, [
      yeniAdim({ fasonTuru: 'muayene' }), fason({ fasonTuru: 'muayene' }), disKontrol, fason({ ad: 'Boya' }), fason({ ad: 'Sertlik', fasonTuru: 'uretim' }),
    ]);
    assert.equal(k.statusCode, 200, k.body);
    const a = await ayrinti(id);
    // İç adıma gelen tür yazılmaz; türü gelmeyen fason boş (dış üretim) kalır.
    assert.deepEqual(a.adimlar.map((x) => x.fasonTuru), [null, 'muayene', null, null, 'uretim']);
    // Alanı göndermeyen ekran kayıtlı türü silmez; dış kontrol adımı (Risk v3) yeniden kaydedilir.
    const k2 = await kaydet(id, k.json<KomutCevabi>().surum, a.adimlar.map((x, i) => ({ ...govdeye(x), ...(i === 2 ? { kontrolDisi: true } : {}), ad: `${x.ad} 2` })));
    assert.equal(k2.statusCode, 200, k2.body);
    assert.deepEqual((await ayrinti(id)).adimlar.map((x) => [x.fasonTuru, x.kontrolDisi]),
      [[null, false], ['muayene', false], [null, true], [null, false], ['uretim', false]]);
    // Açık değer null ile silinir.
    const a2 = await ayrinti(id);
    const k3 = await kaydet(id, k2.json<KomutCevabi>().surum, a2.adimlar.map((x, i) => ({ ...govdeye(x), ...(i === 4 ? { fasonTuru: null } : {}) })));
    assert.equal(k3.statusCode, 200, k3.body);
    assert.deepEqual((await ayrinti(id)).adimlar.map((x) => x.fasonTuru), [null, 'muayene', null, null, null]);
    // Kısıtlar: yalnız iki değer, yalnız fason adımda.
    const yaz = (sql: string, sira: number) => vt().tx((db) => db.sorgu(`UPDATE rota_adimi SET ${sql} WHERE revizyon_id = $1 AND sira = $2`, [id, sira]));
    const siralar = (await vt().tx((db) => db.sorgu<{ s: number }>('SELECT sira AS s FROM rota_adimi WHERE revizyon_id = $1 ORDER BY sira', [id]))).map((x) => x.s);
    await assert.rejects(yaz("fason_turu = 'boya'", siralar[1]!), /rota_adimi_fason_turu_degeri/);
    await assert.rejects(yaz("fason_turu = 'muayene'", siralar[0]!), /rota_adimi_fason_turu_fasonda/);
    // Yetkisiz kayıt reddedilir.
    assert.equal((await kaydet(id, k3.json<KomutCevabi>().surum, a2.adimlar.map(govdeye), c.operator)).statusCode, 403);
    // Onay, emre kopya: fason arkasına kendiliğinden adım eklenmez (rota modeli); yeni revizyon türü taşır.
    const g = await komut(id, 'onaya-gonder', { surum: k3.json<KomutCevabi>().surum }, c.planlama);
    assert.equal(g.statusCode, 200, g.body);
    assert.equal((await komut(id, 'onayla', { surum: g.json<KomutCevabi>().surum, yururlugeAl: true }, c.mudur)).statusCode, 200);
    const e = await istek(c.planlama, 'POST', `/rota/revizyonlar/${id}/emre-kopyala`, { projeId: denemeProjeId, adet: 2, teslim: null, cokKatmanli: false });
    assert.equal(e.statusCode, 200, e.body);
    const emir = e.json<{ uretimEmriId: number }>().uretimEmriId;
    const emirAdimlari = () => vt().tx((db) => db.sorgu<{ t: string | null }>(
      'SELECT fason_turu AS t FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [emir]));
    // D2: tür emrin iş satırına kopyalanır; adım sayısı rota kadar.
    assert.deepEqual((await emirAdimlari()).map((x) => x.t), [null, 'muayene', null, null, null]);
    const b = (await taslakAc(urun, { tur: 'revizyon', revizyonId: id })).json<KomutCevabi>().id;
    const ba = await ayrinti(b);
    assert.deepEqual(ba.adimlar.map((x) => x.fasonTuru), [null, 'muayene', null, null, null]);
    // D2: yeni revizyonda tür değişir, bekleyen emre uygulanınca iş satırı güncellenir.
    const bk = await kaydet(b, 1, ba.adimlar.map((x, i) => ({ ...govdeye(x), ...(i === 3 ? { fasonTuru: 'muayene' as const } : {}), ...(i === 2 ? { kontrolDisi: true } : {}) })));
    assert.equal(bk.statusCode, 200, bk.body);
    const bg = await komut(b, 'onaya-gonder', { surum: bk.json<KomutCevabi>().surum }, c.planlama);
    assert.equal(bg.statusCode, 200, bg.body);
    assert.equal((await komut(b, 'onayla', { surum: bg.json<KomutCevabi>().surum, yururlugeAl: true }, c.mudur)).statusCode, 200);
    const u = await istek(c.planlama, 'POST', `/rota/emirler/${String(emir)}/yururlukteki-rotayi-uygula`);
    assert.equal(u.statusCode, 200, u.body);
    assert.deepEqual((await emirAdimlari()).map((x) => x.t), [null, 'muayene', null, 'muayene', null]);
    // Emir ayrıntısı türü verir.
    const ayr = await tamam<{ emir: { isEmirleri: { fasonTuru?: string | null }[] } }>(c.planlama, 'GET', `/adimli-emirler/${String(emir)}`);
    assert.deepEqual(ayr.emir.isEmirleri.map((x) => x.fasonTuru ?? null), [null, 'muayene', null, 'muayene', null]);
  });

  // 5526: kaynağında muayenenin yeri ve yapanı rotada bir kez seçilir. Eksik tanım taslakta kalabilir, onaya gidemez; tam tanım emre kopyalanır.
  test('5526: muayene tanımı saklanır ve korunur, eksiği onaya gitmez, yanlış yeri reddedilir; emre kopyalanır, randevulu muayene yeni revizyondan etkilenmez', async () => {
    const urun = await mamulAc();
    const { id } = (await taslakAc(urun)).json<KomutCevabi>();
    const tam = { yer: 'bizde' as const, yapan: 'musteri' as const, haberGun: 3, belgeler: ['Ölçüm raporu'] };
    const muayene = (p: Partial<AdimGirdisi> = {}) =>
      yeniAdim({ ad: 'Kaynağında muayene', operasyonTipiId: tip('KYM'), kaynak: { tur: 'istasyon', id: istasyonA }, ayarSuresiDk: 0, birimSureDk: 10, bilesenler: [], ...p });
    const fason = yeniAdim({ ad: 'Kaplama', kaynak: { tur: 'fason', id: null }, ayarSuresiDk: null, birimSureDk: null, terminGun: 5, bilesenler: [] });
    const reddedilir = async (adimlar: AdimGirdisi[], alan: string, ileti: string) => {
      const r = await kaydet(id, 1, adimlar);
      const g = r.json<{ alan: string; mesaj: string }>();
      assert.deepEqual([r.statusCode, g.alan, g.mesaj], [400, alan, ileti]);
    };
    await reddedilir([yeniAdim({ muayene: tam })], 'adimlar.0.muayene', MUAYENE_TIPI_DEGIL);
    await reddedilir([yeniAdim(), fason, muayene({ muayene: { ...tam, yer: 'firmada' } })], 'adimlar.2.muayene', MUAYENE_YERI_UYUMSUZ);
    await reddedilir([yeniAdim(), muayene({ kaynak: null, ayarSuresiDk: null, birimSureDk: null, kontrolDisi: true, muayene: { ...tam, yer: 'firmada' } })], 'adimlar.1.kontrolDisi', FIRMADA_MUAYENE_YERI);
    // Eksik tanım kaydedilir, onaya gönderilemez; nedenler tek tek yazar.
    const hatalar = async (surum: number) => {
      const r = await komut(id, 'onaya-gonder', { surum }, c.planlama);
      assert.equal(r.statusCode, 422, r.body);
      return r.body;
    };
    const k1 = await kaydet(id, 1, [yeniAdim(), muayene(), yeniAdim({ ad: 'Son', bilesenler: [] })]);
    assert.equal(k1.statusCode, 200, k1.body);
    const eksik = await hatalar(k1.json<KomutCevabi>().surum);
    assert.ok(eksik.includes(MUAYENE_YERI_BOS) && eksik.includes(MUAYENE_YAPAN_BOS), eksik);
    const a1 = (await ayrinti(id)).adimlar;
    const k2 = await kaydet(id, k1.json<KomutCevabi>().surum, a1.map((x, i) => ({ ...govdeye(x), ...(i === 1 ? { kaynak: null, muayene: tam } : {}) })));
    assert.equal(k2.statusCode, 200, k2.body);
    const istasyonsuz = await hatalar(k2.json<KomutCevabi>().surum);
    assert.ok(istasyonsuz.includes(BIZDE_MUAYENE_ISTASYONSUZ) && !istasyonsuz.includes(MUAYENE_YERI_BOS), istasyonsuz);
    // Alanı göndermeyen ekran kayıtlı tanımı silmez.
    const a2 = (await ayrinti(id)).adimlar;
    const k3 = await kaydet(id, k2.json<KomutCevabi>().surum, a2.map((x, i) => ({ ...govdeye(x), ...(i === 1 ? { kaynak: { tur: 'istasyon' as const, id: istasyonA } } : {}) })));
    assert.equal(k3.statusCode, 200, k3.body);
    assert.deepEqual((await ayrinti(id)).adimlar.map((x) => x.muayene ?? null), [null, tam, null]);
    const onayla = async (rev: number, surum: number) => {
      const g = await komut(rev, 'onaya-gonder', { surum }, c.planlama);
      assert.equal(g.statusCode, 200, g.body);
      const r = await komut(rev, 'onayla', { surum: g.json<KomutCevabi>().surum, yururlugeAl: true }, c.mudur);
      assert.equal(r.statusCode, 200, r.body);
    };
    await onayla(id, k3.json<KomutCevabi>().surum);
    const emreKopyala = async () => {
      const e = await istek(c.planlama, 'POST', `/rota/revizyonlar/${id}/emre-kopyala`, { projeId: denemeProjeId, adet: 2, teslim: null, cokKatmanli: false });
      assert.equal(e.statusCode, 200, e.body);
      return e.json<{ uretimEmriId: number }>().uretimEmriId;
    };
    const emirde = (emir: number) => vt().tx((db) => db.tek<{ id: number; yer: string; yapan: string; ad: string; sure: string | null }>(
      "SELECT id, muayene_yeri AS yer, muayene_yapan AS yapan, ad, birim_sure_dk AS sure FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND muayene_yeri IS NOT NULL", [emir]));
    const bos = await emreKopyala();
    const randevulu = await emreKopyala();
    for (const e of [bos, randevulu]) assert.deepEqual([(await emirde(e))?.yer, (await emirde(e))?.yapan], ['bizde', 'musteri']);
    await vt().tx(async (db) => db.sorgu(
      `INSERT INTO uretim_emirleri_muayene_randevusu (is_emri_id, sira, hal, an, gelecek, kisi_id) SELECT $1, 1, 'acik', now() + interval '1 day', 'ORN kişi', min(id) FROM kisi`,
      [(await emirde(randevulu))!.id]));
    // Yeni revizyonda yapan ve ad değişir: randevusuz emir alır, randevulu emirde muayene olduğu gibi kalır ve nedeni söylenir.
    const b = (await taslakAc(urun, { tur: 'revizyon', revizyonId: id })).json<KomutCevabi>().id;
    const ba = (await ayrinti(b)).adimlar;
    assert.deepEqual(ba.map((x) => x.muayene ?? null), [null, tam, null]);
    const bk = await kaydet(b, 1, ba.map((x, i) => ({ ...govdeye(x), ...(i === 1 ? { ad: 'Muayene 2', muayene: { ...tam, yapan: 'kurulus' as const } } : {}) })));
    assert.equal(bk.statusCode, 200, bk.body);
    await onayla(b, bk.json<KomutCevabi>().surum);
    const uygula = async (emir: number) => {
      const r = await istek(c.planlama, 'POST', `/rota/emirler/${String(emir)}/yururlukteki-rotayi-uygula`);
      assert.equal(r.statusCode, 200, r.body);
      return r.body;
    };
    await uygula(bos);
    assert.deepEqual([(await emirde(bos))?.yapan, (await emirde(bos))?.ad], ['kurulus', 'Muayene 2']);
    const op = ba[1]!.opNo;
    // Rotanın da değiştirdiği adı ve yalnız emirdeki süreyi planlamacı değiştirmiş: ikisi de kalır, adım için tek satır yazılır (5540'ın satırları eklenmez).
    await vt().tx((db) => db.sorgu("UPDATE uretim_emirleri_is_emri SET ad = 'ORN emirdeki ad', birim_sure_dk = 7 WHERE uretim_emri_id = $1 AND muayene_yeri IS NOT NULL", [randevulu]));
    const { degisenler } = JSON.parse(await uygula(randevulu)) as { degisenler: string[] };
    assert.deepEqual(degisenler.filter((x) => x.includes(`OP ${String(op)}`)), [`OP ${String(op)}: muayene randevusu ya da kararı var, değiştirilmedi`]);
    assert.deepEqual([(await emirde(randevulu))?.yapan, (await emirde(randevulu))?.ad, Number((await emirde(randevulu))?.sure)], ['musteri', 'ORN emirdeki ad', 7]);
  });

  // 4477 D2a (Test T8, T10): fasonda dönüşte kontrol ve kontrol beklemesi (gün) saklanır, korunur, revizyona ve emre kopyalanır.
  test('4477: dönüşte kontrol ve bekleme günü yalnız fasonda saklanır; ekran göndermezse korunur; yalnız adet ve hasarda bekleme yok; revizyon ve emir kopyası', async () => {
    const urun = await mamulAc();
    const { id } = (await taslakAc(urun)).json<KomutCevabi>();
    const fason = (p: Partial<AdimGirdisi> = {}) =>
      yeniAdim({ ad: 'Kaplama', kaynak: { tur: 'fason', id: null }, ayarSuresiDk: null, birimSureDk: null, terminGun: 5, bilesenler: [], ...p });
    // Sınır: 0 ve 61 gün reddedilir.
    for (const g of [0, 61]) assert.equal((await kaydet(id, 1, [yeniAdim(), fason({ kontrolBeklemeGun: g })])).statusCode, 400, `bekleme ${String(g)}`);
    const k = await kaydet(id, 1, [
      yeniAdim({ donusKontrolu: 'adet_hasar', kontrolBeklemeGun: 4 }), fason({ donusKontrolu: 'gkk', kontrolBeklemeGun: 3 }),
      fason({ ad: 'Boya', donusKontrolu: 'adet_hasar', kontrolBeklemeGun: 9 }), fason({ ad: 'Sertlik' }),
    ]);
    assert.equal(k.statusCode, 200, k.body);
    const alanlar = async (rid: number) => (await ayrinti(rid)).adimlar.map((x) => [x.donusKontrolu ?? null, x.kontrolBeklemeGun ?? null]);
    // İç adıma gelen değer yazılmaz; "yalnız adet ve hasar"da bekleme tutulmaz; boş = GKK (sessizce eski kontrol türü okunmaz).
    const beklenen = [[null, null], ['gkk', 3], ['adet_hasar', null], [null, null]];
    assert.deepEqual(await alanlar(id), beklenen);
    // Alanı göndermeyen ekran kayıtlı seçimi silmez.
    const a = await ayrinti(id);
    const k2 = await kaydet(id, k.json<KomutCevabi>().surum, a.adimlar.map(govdeye));
    assert.equal(k2.statusCode, 200, k2.body);
    assert.deepEqual(await alanlar(id), beklenen);
    // Veritabanı da tutar: değer kümesi, gün aralığı, yalnız fason.
    const yaz = (sql: string, sira: number) => vt().tx((db) => db.sorgu(`UPDATE rota_adimi SET ${sql} WHERE revizyon_id = $1 AND sira = $2`, [id, sira]));
    const siralar = (await vt().tx((db) => db.sorgu<{ s: number }>('SELECT sira AS s FROM rota_adimi WHERE revizyon_id = $1 ORDER BY sira', [id]))).map((x) => x.s);
    await assert.rejects(yaz("donus_kontrolu = 'kaynakta'", siralar[1]!), /rota_adimi_donus_kontrolu_degeri/);
    await assert.rejects(yaz('kontrol_bekleme_gun = 0', siralar[1]!), /rota_adimi_kontrol_bekleme_gun_araligi/);
    await assert.rejects(yaz('kontrol_bekleme_gun = 61', siralar[1]!), /rota_adimi_kontrol_bekleme_gun_araligi/);
    await assert.rejects(yaz("donus_kontrolu = 'gkk'", siralar[0]!), /rota_adimi_donus_kontrolu_fasonda/);
    await assert.rejects(yaz('kontrol_bekleme_gun = 2', siralar[0]!), /rota_adimi_donus_kontrolu_fasonda/);
    // Onay ve emre kopya: iş satırına iki alan gelir; revizyondan açılan taslak taşır.
    const g = await komut(id, 'onaya-gonder', { surum: k2.json<KomutCevabi>().surum }, c.planlama);
    assert.equal(g.statusCode, 200, g.body);
    assert.equal((await komut(id, 'onayla', { surum: g.json<KomutCevabi>().surum, yururlugeAl: true }, c.mudur)).statusCode, 200);
    const e = await istek(c.planlama, 'POST', `/rota/revizyonlar/${id}/emre-kopyala`, { projeId: denemeProjeId, adet: 2, teslim: null, cokKatmanli: false });
    assert.equal(e.statusCode, 200, e.body);
    const emir = e.json<{ uretimEmriId: number }>().uretimEmriId;
    const emirAlanlari = async () => (await vt().tx((db) => db.sorgu<{ d: string | null; g: number | null }>(
      'SELECT donus_kontrolu AS d, kontrol_bekleme_gun AS g FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [emir]))).map((x) => [x.d, x.g]);
    assert.deepEqual(await emirAlanlari(), beklenen);
    const b = (await taslakAc(urun, { tur: 'revizyon', revizyonId: id })).json<KomutCevabi>().id;
    assert.deepEqual(await alanlar(b), beklenen);
    // Yeni revizyonda seçim değişir; bekleyen emre uygulanınca iş satırı güncellenir. Emir ayrıntısı alanları verir.
    const ba = await ayrinti(b);
    const bk = await kaydet(b, 1, ba.adimlar.map((x, i) => ({ ...govdeye(x), ...(i === 3 ? { donusKontrolu: 'gkk' as const, kontrolBeklemeGun: 7 } : {}) })));
    assert.equal(bk.statusCode, 200, bk.body);
    const bg = await komut(b, 'onaya-gonder', { surum: bk.json<KomutCevabi>().surum }, c.planlama);
    assert.equal(bg.statusCode, 200, bg.body);
    assert.equal((await komut(b, 'onayla', { surum: bg.json<KomutCevabi>().surum, yururlugeAl: true }, c.mudur)).statusCode, 200);
    const u = await istek(c.planlama, 'POST', `/rota/emirler/${String(emir)}/yururlukteki-rotayi-uygula`);
    assert.equal(u.statusCode, 200, u.body);
    const sonra = [[null, null], ['gkk', 3], ['adet_hasar', null], ['gkk', 7]];
    assert.deepEqual(await emirAlanlari(), sonra);
    const ayr = await tamam<{ emir: { isEmirleri: { donusKontrolu?: string | null; kontrolBeklemeGun?: number | null }[] } }>(c.planlama, 'GET', `/adimli-emirler/${String(emir)}`);
    assert.deepEqual(ayr.emir.isEmirleri.map((x) => [x.donusKontrolu ?? null, x.kontrolBeklemeGun ?? null]), sonra);
  });

  test('RT-82 (2681, 2682 a, 2874): firması seçilmemiş fason adım kaydedilir, onaya gider, revizyonla kopyalanır ve emre firmasız gelir', async () => {
    const urun = await mamulAc();
    const { id } = (await taslakAc(urun)).json<KomutCevabi>();
    const firmasiz = (p: Partial<AdimGirdisi> = {}) =>
      yeniAdim({ ad: 'Kaplama', kaynak: { tur: 'fason', id: null }, ayarSuresiDk: null, birimSureDk: null, terminGun: 5, ...p });
    // Fason kuralları firmasızda da geçerlidir: süre girilmez.
    assert.equal((await kaydet(id, 1, [yeniAdim(), firmasiz({ birimSureDk: 2 })])).json<{ alan: string }>().alan, 'adimlar.1.ayarSuresiDk');
    // Öteki türlerde id zorunludur.
    assert.equal((await kaydet(id, 1, [yeniAdim({ kaynak: { tur: 'makine', id: null } as never })])).statusCode, 400);
    const k = await kaydet(id, 1, [yeniAdim(), firmasiz()]);
    assert.equal(k.statusCode, 200, k.body);
    const a = await ayrinti(id);
    // Mimar K1: firmasız kaynakta ad ve etiket uydurulmaz.
    assert.deepEqual(a.adimlar[1]?.kaynak, { tur: 'fason', id: null });
    assert.deepEqual([a.adimlar[1]?.terminGun, a.adimlar[1]?.teorikSureDk, a.ozet.fasonTerminGunu], [5, null, 5]);
    const satir = await vt().tx((db) => db.tek<{ f: boolean; firma: number | null }>(
      'SELECT fason_firmasiz AS f, fason_firma_id AS firma FROM rota_adimi WHERE revizyon_id = $1 AND op_no = $2', [id, a.adimlar[1]!.opNo]));
    assert.deepEqual(satir, { f: true, firma: null });
    // Veritabanı da tutar: firmasız adıma süre ya da kaynak yazılamaz.
    await assert.rejects(vt().tx((db) => db.sorgu('UPDATE rota_adimi SET birim_sure_dk = 1 WHERE revizyon_id = $1 AND fason_firmasiz', [id])), /rota_adimi_fason_suresiz/);
    await assert.rejects(vt().tx((db) => db.sorgu('UPDATE rota_adimi SET makine_id = $2 WHERE revizyon_id = $1 AND fason_firmasiz', [id, makineB])), /rota_adimi_firmasiz_kaynaksiz/);
    // Ekran gövdeyi ayrıntıdan kurar: firmasız kaynak gidip gelir.
    assert.equal((await kaydet(id, 2, a.adimlar.map(govdeye))).statusCode, 200);
    assert.deepEqual((await ayrinti(id)).adimlar[1]?.kaynak, { tur: 'fason', id: null });
    const g = await komut(id, 'onaya-gonder', { surum: 3 }, c.planlama);
    assert.equal(g.statusCode, 200, g.body);
    const o = await komut(id, 'onayla', { surum: g.json<KomutCevabi>().surum, yururlugeAl: true }, c.mudur);
    assert.equal(o.statusCode, 200, o.body);
    // Başka modüllere tek işaret (Mimar K2): fason dolu, firma null.
    const r = await vt().tx((db) => revizyonGetir(db, id));
    assert.deepEqual(r?.adimlar.map((x) => [x.kaynak?.tur ?? null, x.fason]), [['makine', null], [null, { firmaId: null, terminGun: 5, tur: null, donusKontrolu: null, kontrolBeklemeGun: null }]]);
    // Veri V1: revizyondan açılan taslak bayrağı taşır.
    const b = (await taslakAc(urun, { tur: 'revizyon', revizyonId: id })).json<KomutCevabi>().id;
    assert.deepEqual((await ayrinti(b)).adimlar[1]?.kaynak, { tur: 'fason', id: null });
    // 2874: emir firmasız da açılır; adım firmasız fason iş emri olur (kaynak, istasyon ve süre boş, termin rotadaki).
    for (const cokKatmanli of [false, true]) {
      const k = await istek(c.planlama, 'POST', `/rota/revizyonlar/${id}/emre-kopyala`, { projeId: denemeProjeId, adet: 2, teslim: null, cokKatmanli });
      assert.equal(k.statusCode, 200, k.body);
      const emir = k.json<{ uretimEmriId: number }>().uretimEmriId;
      const satir = await vt().tx((db) => db.tek<{ f: boolean; firma: number | null; makine: number | null; istasyon: number | null; termin: number | null }>(
        `SELECT fason_firmasiz AS f, fason_firma_id AS firma, makine_id AS makine, istasyon_id AS istasyon, termin_gun AS termin
           FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2`, [emir, a.adimlar[1]!.opNo]));
      assert.deepEqual(satir, { f: true, firma: null, makine: null, istasyon: null, termin: 5 });
      const e = await vt().tx((db) => adimliEmirAyrintisi(db, emir));
      const adim = e.isEmirleri.find((i) => i.opNo === a.adimlar[1]!.opNo);
      assert.deepEqual([adim?.fasonFirmasiz, adim?.kaynak, adim?.fason?.gonderilen], [true, null, 0]);
    }
    // Önizleme artık engel göstermez.
    const on = await tamam<{ engel: string | null; dugumler: unknown[] }>(c.planlama, 'GET', `/rota/revizyonlar/${id}/patlatma-onizleme`);
    assert.equal(on.engel, null);
  });

  test('RT-65: yeni kayıt açan komutlar (taslak aç, kopyala) istek kimliği ister; aynı kimlikle yinelenen istek ikinci kayıt açmaz', async () => {
    const urun = await mamulAc();
    const yol = `/rota/urunler/${urun}/taslak-ac`;
    assert.equal((await istek(c.planlama, 'POST', yol, { kaynak: { tur: 'bos' } }, null)).statusCode, 400);
    const kimlik = randomUUID();
    const bir = await istek(c.planlama, 'POST', yol, { kaynak: { tur: 'bos' } }, kimlik);
    const iki = await istek(c.planlama, 'POST', yol, { kaynak: { tur: 'bos' } }, kimlik);
    assert.equal(bir.statusCode, 200, bir.body);
    assert.deepEqual(iki.json(), bir.json());
    assert.equal((await tamam<{ revizyonlar: unknown[] }>(c.kalite, 'GET', `/rota/urunler/${urun}`)).revizyonlar.length, 1);
  });
  test('RT-66, RT-68: yürürlükteki rota emre kopyalanır (her adım bir iş emri); taslak kopyalanmaz; yetkisiz rol reddedilir', async () => {
    const urun = await mamulAc();
    const id = await yururlugeAlinmisRota(urun, [yeniAdim(), yeniAdim({ kaynak: { tur: 'kisi', id: operatorId } })]);
    const yol = `/rota/revizyonlar/${id}/emre-kopyala`;
    assert.equal((await istek(c.operator, 'POST', yol, { projeId: denemeProjeId, adet: 5, teslim: null })).statusCode, 403);
    assert.equal((await istek(c.planlama, 'POST', yol, { projeId: denemeProjeId, adet: 5, teslim: '2026-10-30' }, null)).statusCode, 400);
    const k = await istek(c.planlama, 'POST', yol, { projeId: denemeProjeId, adet: 5, teslim: '2026-10-30' });
    assert.equal(k.statusCode, 200, k.body);
    assert.equal(k.json<{ isEmriIdleri: number[] }>().isEmriIdleri.length, 2);
    // Takvimde olmayan gün genel tarih hatasına düşmez, alanıyla reddedilir.
    for (const [alan, deger] of [['teslim', '2026-13-45'], ['teslim', '2026-02-30'], ['baslangic', '2026-04-31']] as const) {
      const red = await istek(c.planlama, 'POST', yol, { projeId: denemeProjeId, adet: 5, teslim: '2026-10-30', [alan]: deger });
      assert.equal(red.statusCode, 400, `${alan} ${deger}: ${red.body}`);
      assert.equal(red.json<{ alan: string }>().alan, alan);
    }
    const { id: taslak } = (await taslakAc(urun)).json<KomutCevabi>();
    assert.equal((await istek(c.planlama, 'POST', `/rota/revizyonlar/${taslak}/emre-kopyala`, { projeId: denemeProjeId, adet: 5, teslim: null })).statusCode, 422);
  });
  test('#1184: adımın ve aday kaynağın kaynağı istasyon olur; bilinmeyen ve yinelenen istasyon reddedilir; emre kopyada iş emri istasyonda atanmamış kalır', async () => {
    const urun = await mamulAc();
    const { id } = (await taslakAc(urun)).json<KomutCevabi>();
    assert.equal((await kaydet(id, 1, [yeniAdim({ kaynak: { tur: 'istasyon', id: 999_999 } })])).statusCode, 400);
    const ikiKez = { kaynak: { tur: 'istasyon' as const, id: istasyonB }, ayarSuresiDk: null, birimSureDk: null };
    assert.equal((await kaydet(id, 1, [yeniAdim({ kaynak: { tur: 'istasyon', id: istasyonA }, adaylar: [ikiKez, ikiKez] })])).statusCode, 400);
    const k = await kaydet(id, 1, [yeniAdim({ kaynak: { tur: 'istasyon', id: istasyonA }, adaylar: [ikiKez] })]);
    assert.equal(k.statusCode, 200, k.body);
    const a = (await ayrinti(id)).adimlar[0]!;
    assert.ok(a.kaynak && a.kaynak.id !== null);
    assert.deepEqual([a.kaynak.tur, a.kaynak.kod, a.kaynak.istasyon?.kod], ['istasyon', 'RT-A', 'RT-A']);
    assert.deepEqual(a.adaylar.map((x) => [x.kaynak.tur, x.kaynak.kod]), [['istasyon', 'RT-B']]);
    // Kısıt SQL ile de geçerli: adımda en çok bir kaynak, adayda tam bir kaynak.
    await assert.rejects(vt().tx((db) => db.sorgu('UPDATE rota_adimi SET makine_id = $2 WHERE revizyon_id = $1', [id, makineA])), /rota_adimi_tek_kaynak/);
    await assert.rejects(vt().tx((db) => db.sorgu(
      'UPDATE rota_aday_kaynagi SET istasyon_id = NULL WHERE adim_id IN (SELECT id FROM rota_adimi WHERE revizyon_id = $1)', [id])), /rota_aday_kaynagi_tek_kaynak/);

    const yid = await yururlugeAlinmisRota(await mamulAc(), [yeniAdim({ kaynak: { tur: 'istasyon', id: istasyonA } })]);
    const e = await istek(c.planlama, 'POST', `/rota/revizyonlar/${yid}/emre-kopyala`, { projeId: denemeProjeId, adet: 3, teslim: null });
    assert.equal(e.statusCode, 200, e.body);
    const ie = await vt().tx((db) => db.sorgu<{ istasyonId: number | null; makineId: number | null; kisiId: number | null }>(
      'SELECT istasyon_id AS "istasyonId", makine_id AS "makineId", kisi_id AS "kisiId" FROM uretim_emirleri_is_emri WHERE id = ANY($1::int[])',
      [e.json<{ isEmriIdleri: number[] }>().isEmriIdleri]));
    assert.deepEqual(ie, [{ istasyonId: istasyonA, makineId: null, kisiId: null }]);
  });

  test('1248 a: dallı rotadan açılan emrin iş emirleri dalı ve öncülleri taşır; dal başı bağımsız açılır', async () => {
    const yid = await yururlugeAlinmisRota(await mamulAc(), [
      yeniAdim({ dal: 'A' }), yeniAdim({ dal: 'B' }), yeniAdim({ birlesen: ['A', 'B'], bilesenler: [] }),
    ]);
    const e = await istek(c.planlama, 'POST', `/rota/revizyonlar/${yid}/emre-kopyala`, { projeId: denemeProjeId, adet: 3, teslim: null });
    assert.equal(e.statusCode, 200, e.body);
    const [a, b, m] = e.json<{ isEmriIdleri: number[] }>().isEmriIdleri;
    const dallar = await vt().tx((db) => db.sorgu<{ id: number; dal: string | null; bagimlilik: string }>(
      `SELECT i.id, d.dal, i.bagimlilik FROM uretim_emirleri_is_emri i LEFT JOIN uretim_emirleri_is_emri_dali d ON d.is_emri_id = i.id
        WHERE i.id = ANY($1::int[]) ORDER BY i.id`, [[a, b, m]]));
    assert.deepEqual(dallar.map((x) => [x.dal, x.bagimlilik]), [['A', 'bagimsiz'], ['B', 'bagimsiz'], [null, 'bekleyen']]);
    const onculler = await vt().tx((db) => db.sorgu<{ isEmriId: number; oncul: number; tur: string }>(
      `SELECT is_emri_id AS "isEmriId", oncul_is_emri_id AS oncul, tur FROM uretim_emirleri_is_emri_onculu WHERE is_emri_id = ANY($1::int[]) ORDER BY oncul`, [[a, b, m]]));
    assert.deepEqual(onculler, [{ isEmriId: m, oncul: a, tur: 'bekleyen' }, { isEmriId: m, oncul: b, tur: 'bekleyen' }]);
  });

  test('1257 a: dal çarpanı kaydedilir ve emre kopyalanır; 1 boş yazılır; ana hatta reddedilir; teorik miktar çarpanla büyür, bileşen miktarı büyümez', async () => {
    const urun = await mamulAc();
    const { id } = (await taslakAc(urun)).json<KomutCevabi>();
    const k = await kaydet(id, 1, [yeniAdim({ dal: 'A', adetCarpani: 2 }), yeniAdim({ dal: 'B', adetCarpani: 1 }), yeniAdim({ birlesen: ['A', 'B'], bilesenler: [] })]);
    assert.equal(k.statusCode, 200, k.body);
    const a = await ayrinti(id);
    assert.deepEqual(a.adimlar.map((x) => x.adetCarpani), [2, null, null]);
    assert.equal(Number(a.adimlar[0]?.adimMiktari), 2 * Number(a.adimlar[1]?.adimMiktari));
    // Bileşen miktarı mamul başınadır; çarpan malzemeyi büyütmez (1333 a, 1409 a).
    assert.ok(ortakHammadde);
    assert.deepEqual(a.adimlar.slice(0, 2).map((x) => x.bilesenler.map((b) => b.toplamMiktar)), [['1'], ['1']]);
    // Alanı bilmeyen görünüm çarpanı silmez.
    const k2 = await kaydet(id, k.json<KomutCevabi>().surum, a.adimlar.map(govdeye));
    assert.equal(k2.statusCode, 200, k2.body);
    assert.deepEqual((await ayrinti(id)).adimlar.map((x) => x.adetCarpani), [2, null, null]);
    const ana = await kaydet(id, k2.json<KomutCevabi>().surum, [yeniAdim({ adetCarpani: 3 })]);
    assert.equal(ana.statusCode, 400);
    assert.match(ana.body, /yalnız dal adımında/);

    const yid = await yururlugeAlinmisRota(await mamulAc(), [
      yeniAdim({ dal: 'A', adetCarpani: 2 }), yeniAdim({ dal: 'B' }), yeniAdim({ birlesen: ['A', 'B'], bilesenler: [] }),
    ]);
    const e = await istek(c.planlama, 'POST', `/rota/revizyonlar/${yid}/emre-kopyala`, { projeId: denemeProjeId, adet: 3, teslim: null });
    assert.equal(e.statusCode, 200, e.body);
    const idler = e.json<{ isEmriIdleri: number[] }>().isEmriIdleri;
    const carpanlar = await vt().tx((db) => db.sorgu<{ c: number | null }>(
      `SELECT d.adet_carpani AS c FROM uretim_emirleri_is_emri i LEFT JOIN uretim_emirleri_is_emri_dali d ON d.is_emri_id = i.id
        WHERE i.id = ANY($1::int[]) ORDER BY i.id`, [idler]));
    assert.deepEqual(carpanlar.map((x) => x.c), [2, null, null]);
    // Planın okuduğu adım adedi: pim dalı 3 x 2.
    const plan = await vt().tx((db) => planlanacakIsEmirleri(db, { taslakDahil: true }));
    assert.deepEqual(idler.map((i) => plan.find((x) => x.id === i)?.adimAdedi), [6, 3, 3]);
  });

  test('emre kopyada seçilen emir türü emre yazılır; verilmezse seri, geçersiz tür reddedilir (borç R13)', async () => {
    const yid = await yururlugeAlinmisRota(await mamulAc(), [yeniAdim()]);
    const yol = `/rota/revizyonlar/${yid}/emre-kopyala`;
    const tur = async (govde: Record<string, unknown>) => {
      const e = await istek(c.planlama, 'POST', yol, { projeId: denemeProjeId, adet: 2, teslim: null, ...govde });
      assert.equal(e.statusCode, 200, e.body);
      return (await vt().tx((db) => db.tek<{ t: string }>('SELECT emir_turu AS t FROM uretim_emri WHERE id = $1', [e.json<{ uretimEmriId: number }>().uretimEmriId])))?.t;
    };
    assert.deepEqual([await tur({ emirTuru: 'numune' }), await tur({})], ['numune', 'seri']);
    assert.equal((await istek(c.planlama, 'POST', yol, { projeId: denemeProjeId, adet: 2, teslim: null, emirTuru: 'uydurma' })).statusCode, 400);
  });

  test('emre kopyada adımın girenleri iş emrinin bileşeni olur (stok sayımda adımın girdisini bunlardan sarf eder)', async () => {
    const hm = ortakHammadde;
    const yid = await yururlugeAlinmisRota(await mamulAc(), [yeniAdim({ bilesenler: [{ malzemeId: hm, miktar: 2.5, fireYuzde: 5 }] }), yeniAdim()]);
    const e = await istek(c.planlama, 'POST', `/rota/revizyonlar/${yid}/emre-kopyala`, { projeId: denemeProjeId, adet: 3, teslim: null });
    assert.equal(e.statusCode, 200, e.body);
    const [ilk, ikinci] = e.json<{ isEmriIdleri: number[] }>().isEmriIdleri;
    const b = await vt().tx((db) => db.sorgu<{ isEmriId: number; malzemeNo: number; miktar: string; fireYuzde: string }>(
      `SELECT is_emri_id AS "isEmriId", malzeme_no AS "malzemeNo", miktar::float8::text AS miktar, fire_yuzde::float8::text AS "fireYuzde"
         FROM uretim_emirleri_is_emri_bileseni WHERE is_emri_id = ANY($1::int[]) ORDER BY id`, [[ilk, ikinci]]));
    assert.deepEqual(b, [
      { isEmriId: ilk, malzemeNo: hm, miktar: '2.5', fireYuzde: '5' },
      { isEmriId: ikinci, malzemeNo: hm, miktar: '1', fireYuzde: '0' },
    ]);
  });

  test('250 a: emre kopyada adımın fire payı, paralel kullanımı, en küçük partisi, yeniden ayarı ve makine/kişi adayları iş emrine geçer; istasyon adayı geçmez; ihtiyaç adım firesiyle büyür', async () => {
    const hm = ortakHammadde;
    const adaylar = [
      { kaynak: { tur: 'makine' as const, id: makineB }, ayarSuresiDk: 20, birimSureDk: 3 },
      { kaynak: { tur: 'istasyon' as const, id: istasyonB }, ayarSuresiDk: 0, birimSureDk: 4 },
    ];
    const yid = await yururlugeAlinmisRota(await mamulAc(), [
      yeniAdim({ firePayiYuzde: 20, makineKullanimi: 'paralel', enKucukParca: 4, yenidenAyar: false, adaylar, bilesenler: [{ malzemeId: hm, miktar: 1, fireYuzde: 0 }] }),
      yeniAdim(),
    ]);
    const e = await istek(c.planlama, 'POST', `/rota/revizyonlar/${yid}/emre-kopyala`, { projeId: denemeProjeId, adet: 8, teslim: null });
    assert.equal(e.statusCode, 200, e.body);
    const { uretimEmriId, isEmriIdleri } = e.json<{ uretimEmriId: number; isEmriIdleri: number[] }>();
    const [ilk, ikinci] = isEmriIdleri;
    const ie = await vt().tx((db) => db.sorgu<{ id: number; fire: string; kullanim: string; enKucuk: number | null; yenidenAyar: boolean }>(
      `SELECT id, fire_payi_yuzde::float8::text AS fire, makine_kullanimi AS kullanim, en_kucuk_parca AS "enKucuk", yeniden_ayar AS "yenidenAyar"
         FROM uretim_emirleri_is_emri WHERE id = ANY($1::int[]) ORDER BY sira`, [isEmriIdleri]));
    assert.deepEqual(ie, [
      { id: ilk, fire: '20', kullanim: 'paralel', enKucuk: 4, yenidenAyar: false },
      { id: ikinci, fire: '0', kullanim: 'tek', enKucuk: null, yenidenAyar: true },
    ]);
    const ad = await vt().tx((db) => db.sorgu<{ isEmriId: number; makineId: number | null; kisiId: number | null; ayar: string | null; birim: string | null }>(
      `SELECT is_emri_id AS "isEmriId", makine_id AS "makineId", kisi_id AS "kisiId", ayar_suresi_dk::float8::text AS ayar, birim_sure_dk::float8::text AS birim
         FROM uretim_emirleri_is_emri_adayi WHERE is_emri_id = ANY($1::int[]) ORDER BY id`, [isEmriIdleri]));
    assert.deepEqual(ad, [{ isEmriId: ilk, makineId: makineB, kisiId: null, ayar: '20', birim: '3' }]);
    // Emir adedi istenen sağlam çıktıdır: %20 fireli adımın girdisi 8 / 0,8 = 10 adet için, firesiz adımınki 8 adet için.
    const ihtiyac = (await vt().tx((db) => emirlerinMalzemeIhtiyaci(db, [uretimEmriId]))).get(uretimEmriId);
    assert.deepEqual(ihtiyac?.map((m) => [m.malzemeNo, m.brut]), [[hm, '10.0000'], [hm, '8.0000']]);
  });

  test('B-2485-1: dallı rotada rota ekranının adım miktarı, ağaç ihtiyacı ve emrin malzeme ihtiyacı aynıdır; paralel dalın firesi öteki dalı büyütmez', async () => {
    const hm = await hammaddeAc();
    const urun = await mamulAc();
    const yid = await yururlugeAlinmisRota(urun, [
      yeniAdim({ dal: 'A', bilesenler: [{ malzemeId: hm, miktar: 1, fireYuzde: 0 }] }),
      yeniAdim({ dal: 'B', firePayiYuzde: 50, bilesenler: [{ malzemeId: hm, miktar: 1, fireYuzde: 0 }] }),
      yeniAdim({ birlesen: ['A', 'B'], bilesenler: [] }),
    ]);
    const a = await tamam<RevizyonAyrintisi>(c.planlama, 'GET', `/rota/revizyonlar/${yid}?miktar=100`);
    assert.deepEqual(a.adimlar.map((x) => x.adimMiktari), ['100', '200', '100']);
    const agac = await tamam<AgacCevabi>(c.planlama, 'GET', `/rota/revizyonlar/${yid}/agac?miktar=100`);
    assert.deepEqual(agac.toplamlar.map((t) => [t.malzeme.id, t.miktar]), [[hm, '300']]);
    const e = await istek(c.planlama, 'POST', `/rota/revizyonlar/${yid}/emre-kopyala`, { projeId: denemeProjeId, adet: 100, teslim: null });
    assert.equal(e.statusCode, 200, e.body);
    const { uretimEmriId } = e.json<{ uretimEmriId: number }>();
    const ihtiyac = (await vt().tx((db) => emirlerinMalzemeIhtiyaci(db, [uretimEmriId]))).get(uretimEmriId);
    assert.deepEqual(ihtiyac?.map((m) => Number(m.brut)), a.adimlar.slice(0, 2).map((x) => Number(x.adimMiktari)));
  });

  test('#861: emre kopyala gövdesindeki projeId üretim emrine gider; pasif ya da olmayan proje reddedilir; projeId verilmezse seri emir açılmaz (224)', async () => {
    const urun = await mamulAc();
    const id = await yururlugeAlinmisRota(urun, [yeniAdim()]);
    const yol = `/rota/revizyonlar/${id}/emre-kopyala`;
    const proje = async (kod: string, durum: string): Promise<number> => {
      const r = await vt().tx((db) => db.tek<{ id: number }>('INSERT INTO projeler_proje (kod, ad, durum, olusturan_id) VALUES ($1, $2, $3, $4) RETURNING id', [kod, `Deneme ${kod}`, durum, yoneticiId]));
      if (!r) throw new Error('proje kurulamadı');
      return r.id;
    };
    const [aktif, iptal] = [await proje('RPRA', 'aktif'), await proje('RPRX', 'iptal')];
    const a = await istek(c.planlama, 'POST', yol, { adet: 5, teslim: null, projeId: aktif });
    assert.equal(a.statusCode, 200, a.body);
    assert.equal((await vt().tx((db) => adimliEmirAyrintisi(db, a.json<{ uretimEmriId: number }>().uretimEmriId))).projeId, aktif);
    const p = await istek(c.planlama, 'POST', yol, { adet: 5, teslim: null, projeId: iptal });
    assert.equal(p.statusCode, 400, p.body);
    assert.match(p.body, /Proje bulunamadı ya da aktif değil/);
    const bos = await istek(c.planlama, 'POST', yol, { adet: 5, teslim: null, projeId: null });
    assert.equal(bos.statusCode, 400, bos.body);
    assert.match(bos.body, /Üretim emri bir projeyle açılmalı/);
  });
  test('176 a: emre kopyala siparisSatiriId\'yi emre geçirir; satır projenin siparişinde değilse 409 ve emir açılmaz; verilmezse projenin tek satırı kendiliğinden bağlanır (224)', async () => {
    const urun = await mamulAc();
    const id = await yururlugeAlinmisRota(urun, [yeniAdim()]);
    const yol = `/rota/revizyonlar/${id}/emre-kopyala`;
    const ekle = async (sql: string, p: unknown[]): Promise<number> => {
      const r = await ortam!.sahip.tek<{ id: number }>(sql, p);
      if (!r) throw new Error('kurulamadı');
      return r.id;
    };
    sayac += 1;
    const firma = await ekle("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ($1, 'musteri', $2) RETURNING id", [`Deneme müşteri ${sayac}`, yoneticiId]);
    const siparis = await ekle(
      `INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id, onaylayan_id, onay_zamani)
       VALUES ($1, 'onayli', $2, current_date, current_date + 30, 20, $3, $3, now()) RETURNING id`, [`SS-2026-${String(900 + sayac)}`, firma, yoneticiId]);
    const satir = await ekle('INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat) VALUES ($1, 1, $2, 10, 5) RETURNING id', [siparis, urun]);
    const proje = await ekle("INSERT INTO projeler_proje (kod, ad, siparis_id, olusturan_id) VALUES ($1, 'Deneme proje', $2, $3) RETURNING id", [`RSSP${sayac}`, siparis, yoneticiId]);
    const siparissiz = await ekle("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ($1, 'Deneme proje', $2) RETURNING id", [`RSSX${sayac}`, yoneticiId]);

    const a = await istek(c.planlama, 'POST', yol, { adet: 5, teslim: null, projeId: proje, siparisSatiriId: satir });
    assert.equal(a.statusCode, 200, a.body);
    const e = await vt().tx((db) => adimliEmirAyrintisi(db, a.json<{ uretimEmriId: number }>().uretimEmriId));
    assert.deepEqual([e.projeId, e.siparisSatiriId], [proje, satir]);

    const once = (await ortam!.sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_emri'))!.n;
    const red = await istek(c.planlama, 'POST', yol, { adet: 5, teslim: null, projeId: siparissiz, siparisSatiriId: satir });
    assert.equal(red.statusCode, 409, red.body);
    assert.match(red.json<{ mesaj: string }>().mesaj, /siparişten açılmış bir projeye bağlı olmalı/);
    assert.equal((await ortam!.sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_emri'))!.n, once);

    const bos = await istek(c.planlama, 'POST', yol, { adet: 5, teslim: null, projeId: proje });
    assert.equal(bos.statusCode, 200, bos.body);
    assert.equal((await vt().tx((db) => adimliEmirAyrintisi(db, bos.json<{ uretimEmriId: number }>().uretimEmriId))).siparisSatiriId, satir);

    // 3244 b: parti gövdeden emre geçer, tür partiden gelir; başka satırın partisi 400.
    const fai = await ekle("INSERT INTO siparisler_siparis_satiri_parti (satir_id, sira, emir_turu, adet) VALUES ($1, 1, 'fai', 4) RETURNING id", [satir]);
    await ekle("INSERT INTO siparisler_siparis_satiri_parti (satir_id, sira, emir_turu, adet) VALUES ($1, 2, 'seri', 6) RETURNING id", [satir]);
    const p = await istek(c.planlama, 'POST', yol, { adet: 4, teslim: null, projeId: proje, siparisSatiriId: satir, siparisPartiId: fai });
    assert.equal(p.statusCode, 200, p.body);
    const pe = await ortam!.sahip.tek<{ siparis_parti_id: number; emir_turu: string }>('SELECT siparis_parti_id, emir_turu FROM uretim_emri WHERE id = $1', [p.json<{ uretimEmriId: number }>().uretimEmriId]);
    assert.deepEqual([pe?.siparis_parti_id, pe?.emir_turu], [fai, 'fai']);
    const yanlis = await istek(c.planlama, 'POST', yol, { adet: 4, teslim: null, projeId: proje, siparisSatiriId: satir, siparisPartiId: 2_000_000_000 });
    assert.equal(yanlis.statusCode, 400, yanlis.body);
  });
  test('3247 a, 3411 a: ürünün rotaları ayrı yürürlükte revizyon tutar; rota emir türüyle açılır; türün yürürlükte rotası yoksa emir Seri\'den açılır ve sayılır', async () => {
    const urun = await mamulAc();
    const baska = await mamulAc();
    const stA = await yururlugeAlinmisRota(urun, [yeniAdim(), yeniAdim()]);
    await yururlugeAlinmisRota(baska, [yeniAdim()]);
    const oku = () => tamam<UrunRevizyonlariCevabi>(c.planlama, 'GET', `/rota/urunler/${urun}`);
    const ilk = await oku();
    assert.deepEqual(ilk.rotalar.map((r) => [r.ad, r.standart, r.emirTurleri]), [['Seri', true, []]]);
    assert.deepEqual(ilk.revizyonlar.map((r) => r.rotaId), [ilk.rotalar[0]!.id]);
    const standart = ilk.rotalar[0]!.id;
    // 3411 a: rota emir türüyle açılır (taslak açma yetkisi); ad verilmezse türün adıdır, tür hemen bağlanır. Seri ve türsüz gövde 400,
    // türün rotası varken 409, operatör 403.
    const rotaYol = `/rota/urunler/${urun}/rotalar`;
    assert.equal((await istek(c.operator, 'POST', rotaYol, { emirTuru: 'fai' })).statusCode, 403);
    assert.equal((await istek(c.planlama, 'POST', rotaYol, { emirTuru: 'seri' })).statusCode, 409, 'Seri rotası olan üründe ikinci Seri rotası açılmaz');
    assert.equal((await istek(c.planlama, 'POST', rotaYol, { ad: 'FAI' })).statusCode, 400);
    const acildi = await tamam<UrunRevizyonlariCevabi>(c.planlama, 'POST', rotaYol, { emirTuru: 'fai' });
    const fai = acildi.rotalar.find((r) => r.ad === 'FAI')!;
    assert.deepEqual([fai.standart, fai.emirTurleri, fai.taslakAcilabilir], [false, ['fai'], true]);
    assert.equal((await istek(c.planlama, 'POST', rotaYol, { emirTuru: 'fai' })).statusCode, 409);
    // 3482-1 b: ad serbesttir; boş ad 400, üründe aynı adla rota varken 409, verilen adla açılır ve tür yine bağlanır.
    assert.equal((await istek(c.planlama, 'POST', rotaYol, { emirTuru: 'prototip', ad: '   ' })).statusCode, 400);
    assert.equal((await istek(c.planlama, 'POST', rotaYol, { emirTuru: 'prototip', ad: 'FAI' })).statusCode, 409);
    const adla = await tamam<UrunRevizyonlariCevabi>(c.planlama, 'POST', rotaYol, { emirTuru: 'prototip', ad: ' ORN Prototip hattı ' });
    assert.deepEqual(adla.rotalar.filter((r) => r.emirTurleri.includes('prototip')).map((r) => r.ad), ['ORN Prototip hattı']);
    // 3647: rotası olmayan ürünün ilk rotası Seri olarak verilen adla açılır (izinli); operatör 403; ikinci kez 409; ad boşsa Standart.
    const yeniUrun = await mamulAc();
    const yeniYol = `/rota/urunler/${yeniUrun}/rotalar`;
    assert.equal((await istek(c.operator, 'POST', yeniYol, { emirTuru: 'seri', ad: 'ORN Ana rota' })).statusCode, 403);
    const ilkRota = await tamam<UrunRevizyonlariCevabi>(c.planlama, 'POST', yeniYol, { emirTuru: 'seri', ad: ' ORN Ana rota ' });
    assert.deepEqual(ilkRota.rotalar.map((r) => [r.ad, r.standart, r.emirTurleri]), [['ORN Ana rota', true, []]]);
    assert.equal((await istek(c.planlama, 'POST', yeniYol, { emirTuru: 'seri', ad: 'Başka' })).statusCode, 409);
    // 3647 N1: Standart rota adı değişince o adla görünür, kayıttaki ad ve "Standart" adlı rotanın "Seri" gösterimi bozulmaz.
    const yeniStandart = ilkRota.rotalar[0]!;
    const adlandi = await tamam<UrunRevizyonlariCevabi>(c.planlama, 'POST', `${yeniYol}/${yeniStandart.id}/ad`, { ad: 'ORN Ana hat', surum: yeniStandart.surum });
    assert.deepEqual(adlandi.rotalar.map((r) => r.ad), ['ORN Ana hat']);
    const adsizUrun = await mamulAc();
    const adsiz = await tamam<UrunRevizyonlariCevabi>(c.planlama, 'POST', `/rota/urunler/${adsizUrun}/rotalar`, { emirTuru: 'seri' });
    assert.deepEqual(adsiz.rotalar.map((r) => [r.ad, r.standart]), [['Seri', true]]);
    // Tür eşlemesi onay yetkisiyle (K4); Standart rotaya tür yazılmaz; başka ürünün rotası 409 (K8).
    const turYol = (rota: number, u = urun) => `/rota/urunler/${u}/rotalar/${rota}/turler`;
    assert.equal((await istek(c.planlama, 'POST', turYol(fai.id), { emirTurleri: ['fai'], surum: fai.surum })).statusCode, 403);
    assert.equal((await istek(c.mudur, 'POST', turYol(standart), { emirTurleri: ['fai'], surum: 1 })).statusCode, 422);
    assert.equal((await istek(c.mudur, 'POST', turYol(fai.id, baska), { emirTurleri: ['fai'], surum: fai.surum })).statusCode, 409);
    const bagli = await tamam<UrunRevizyonlariCevabi>(c.mudur, 'POST', turYol(fai.id), { emirTurleri: ['fai'], surum: fai.surum });
    assert.deepEqual(bagli.rotalar.find((r) => r.id === fai.id)!.emirTurleri, ['fai']);
    assert.equal((await istek(c.mudur, 'POST', turYol(fai.id), { emirTurleri: ['fai'], surum: fai.surum })).statusCode, 409);
    assert.equal(await vt().tek<{ ad: string }>('SELECT ad FROM rota_tanimi WHERE id = $1', [standart]).then((x) => x?.ad), 'Standart', 'kayıttaki ad değişmez; Seri yalnız gösterimdir');
    const defter = await vt().tek<{ n: number }>("SELECT count(*)::int AS n FROM denetim_degisiklik WHERE tablo = 'rota_tanimi_turu'");
    assert.ok((defter?.n ?? 0) > 0, 'eşleme değişikliği değişiklik defterine düşer');

    // 3411 a: türün rotası tanımlı ama yürürlükte değil; Excel satırı Seri (Standart) rotasından açılır ve sonuçta sayılır. Tek emir ucu
    // Seri revizyonunu elle seçim olmadan da kabul eder (türün rotası o an Seri'dir).
    const toplu = (emirTuru: string) => istek(c.planlama, 'POST', '/rota/emre-kopyala-toplu', {
      satirlar: [{ satir: 2, urunId: urun, projeId: denemeProjeId, adet: 1, teslim: null, taslak: true, emirTuru }],
    });
    const kaynakRev = async () => (await vt().tek<{ r: number }>(
      'SELECT kaynak_rota_revizyonu_id AS r FROM uretim_emri WHERE malzeme_no = $1 ORDER BY id DESC LIMIT 1', [urun]))?.r;
    const dusen = await toplu('fai');
    assert.equal(dusen.statusCode, 200, dusen.body);
    assert.deepEqual(dusen.json<{ eklenen: number; seriyeDusen: number }>(), { eklenen: 1, guncellenen: 0, seriyeDusen: 1 });
    assert.equal(await kaynakRev(), stA);
    assert.equal((await istek(c.planlama, 'POST', `/rota/revizyonlar/${stA}/emre-kopyala`, { projeId: denemeProjeId, adet: 1, teslim: null, emirTuru: 'fai' })).statusCode, 200);

    // Taslak FAI rotasında Standart'tan açılır; harf rota içinde (A), açık revizyon rota başına; başka ürünün rotası 409.
    assert.equal((await istek(c.planlama, 'POST', `/rota/urunler/${baska}/taslak-ac`, { kaynak: { tur: 'bos' }, rotaId: fai.id })).statusCode, 409);
    const ft = await istek(c.planlama, 'POST', `/rota/urunler/${urun}/taslak-ac`, { kaynak: { tur: 'revizyon', revizyonId: stA }, rotaId: fai.id });
    assert.equal(ft.statusCode, 200, ft.body);
    const faiTaslak = ft.json<KomutCevabi>().id;
    assert.equal((await istek(c.planlama, 'POST', `/rota/urunler/${urun}/taslak-ac`, { kaynak: { tur: 'bos' }, rotaId: fai.id })).statusCode, 409);
    const ikisi = await oku();
    assert.deepEqual(ikisi.revizyonlar.map((r) => [r.rotaId === fai.id ? 'FAI' : 'Standart', r.harf, r.durum]), [['Standart', 'A', 'yururlukte'], ['FAI', 'A', 'taslak']]);
    assert.deepEqual([ikisi.taslakAcilabilir, ikisi.rotalar.find((r) => r.id === fai.id)!.taslakAcilabilir], [true, false]);
    const fr = await ayrinti(faiTaslak);
    const k = await kaydet(faiTaslak, fr.revizyon.surum, [...fr.adimlar.map(govdeye), yeniAdim()]);
    assert.equal(k.statusCode, 200, k.body);
    const g = await komut(faiTaslak, 'onaya-gonder', { surum: k.json<KomutCevabi>().surum }, c.planlama);
    const o = await komut(faiTaslak, 'onayla', { surum: g.json<KomutCevabi>().surum, yururlugeAl: true }, c.mudur);
    assert.equal(o.statusCode, 200, o.body);
    // İki rota aynı anda yürürlükte; ürün düzeyindeki okuma Standart'ınkidir (K6).
    assert.deepEqual((await oku()).revizyonlar.map((r) => r.durum), ['yururlukte', 'yururlukte']);
    assert.equal((await yururluktekiRevizyon(vt(), urun))?.id, stA);
    // FAI rotası yürürlükteyken FAI emri Seri revizyonundan elle seçim olmadan açılmaz (3296 Risk N2); elle seçilince açılır.
    assert.equal((await istek(c.planlama, 'POST', `/rota/revizyonlar/${stA}/emre-kopyala`, { projeId: denemeProjeId, adet: 1, teslim: null, emirTuru: 'fai' })).statusCode, 409);
    assert.equal((await istek(c.planlama, 'POST', `/rota/revizyonlar/${stA}/emre-kopyala`, { projeId: denemeProjeId, adet: 1, teslim: null, emirTuru: 'fai', rotaElle: true })).statusCode, 200);

    // Excel: FAI satırı FAI rotasından (Seri'ye düşmez), seri satırı Seri'den açılır.
    const faiSatiri = await toplu('fai');
    assert.equal(faiSatiri.statusCode, 200);
    assert.equal(faiSatiri.json<{ seriyeDusen: number }>().seriyeDusen, 0);
    assert.equal(await kaynakRev(), faiTaslak);
    assert.equal((await toplu('seri')).statusCode, 200);
    assert.equal(await kaynakRev(), stA);

    // Emre uygula emrin kendi rotasında kalır: FAI emri Standart'ın yeni revizyonunu almaz, FAI'nin yenisini alır.
    const faiEmir = await tamam<{ uretimEmriId: number }>(c.planlama, 'POST', `/rota/revizyonlar/${faiTaslak}/emre-kopyala`, { projeId: denemeProjeId, adet: 1, teslim: null, emirTuru: 'fai' });
    const stB = await yururlugeAlinmisRota(urun, [yeniAdim(), yeniAdim(), yeniAdim()]);
    const uygula = `/rota/emirler/${faiEmir.uretimEmriId}/yururlukteki-rotayi-uygula`;
    assert.equal((await istek(c.planlama, 'POST', uygula, {})).statusCode, 409);
    const kunye = await tamam<{ revizyonlar: { id: number; yururlukteId: number | null }[] }>(c.kalite, 'GET', `/rota/revizyon-kunyeleri?idler=${faiTaslak},${stA}`);
    assert.deepEqual(kunye.revizyonlar.map((r) => [r.id, r.yururlukteId]), [[stA, stB], [faiTaslak, faiTaslak]]);

    // 3482-1 b: tür rotasının türü sunucuda da değişmez (eklenemez, çıkarılamaz, başkasıyla değişmez).
    const numune = (await tamam<UrunRevizyonlariCevabi>(c.planlama, 'POST', rotaYol, { emirTuru: 'numune' })).rotalar.find((r) => r.ad === 'Numune')!;
    assert.deepEqual(numune.emirTurleri, ['numune']);
    for (const emirTurleri of [['numune', 'fai'], [], ['fai']]) {
      assert.equal((await istek(c.mudur, 'POST', turYol(numune.id), { emirTurleri, surum: numune.surum })).statusCode, 422, String(emirTurleri));
    }
    // 15.11'den kalan türsüz rotaya tür yazılır; tür rotasının türü oradan taşınmaz (422, kaynak türünü korur).
    await vt().sorgu('DELETE FROM rota_tanimi_turu WHERE rota_id = $1', [numune.id]);
    assert.equal((await istek(c.mudur, 'POST', turYol(numune.id), { emirTurleri: ['numune', 'fai'], surum: numune.surum })).statusCode, 422);
    const tasindi = await tamam<UrunRevizyonlariCevabi>(c.mudur, 'POST', turYol(numune.id), { emirTurleri: ['numune'], surum: numune.surum });
    assert.deepEqual(tasindi.rotalar.map((r) => [r.ad, r.emirTurleri]), [['Seri', []], ['FAI', ['fai']], ['ORN Prototip hattı', ['prototip']], ['Numune', ['numune']]]);
    // Ad değişir; eski sürüm 409, başka ürünün rotası 409.
    const faiSon = tasindi.rotalar.find((r) => r.ad === 'FAI')!;
    assert.equal((await istek(c.planlama, 'POST', `/rota/urunler/${urun}/rotalar/${faiSon.id}/ad`, { ad: 'İlk parça', surum: faiSon.surum - 1 })).statusCode, 409);
    assert.equal((await istek(c.planlama, 'POST', `/rota/urunler/${baska}/rotalar/${faiSon.id}/ad`, { ad: 'İlk parça', surum: faiSon.surum })).statusCode, 409);
    const adli = await tamam<UrunRevizyonlariCevabi>(c.planlama, 'POST', `/rota/urunler/${urun}/rotalar/${faiSon.id}/ad`, { ad: 'İlk parça', surum: faiSon.surum });
    assert.equal(adli.rotalar.find((r) => r.id === faiSon.id)!.ad, 'İlk parça');
    // Rota silinmez, revizyonun rotası değişmez.
    await assert.rejects(vt().sorgu('DELETE FROM rota_tanimi WHERE id = $1', [faiSon.id]), /silinmez|rota_tanimi_silinmez/);
    await assert.rejects(vt().sorgu('UPDATE rota_revizyonu SET rota_id = $2 WHERE id = $1', [faiTaslak, standart]), /kimlik|rota_revizyonu_kimlik_sabit/);
  });

  test('3411 a: çok katmanlı emirde alt parçanın türe bağlı rotası yürürlükte değilse alt parça Seri rotasından açılır; yürürlüğe girince kendi rotasından', async () => {
    const ust = await mamulAc();
    const alt = await mamulAc();
    const altSeri = await yururlugeAlinmisRota(alt, [yeniAdim()]);
    const kok = await yururlugeAlinmisRota(ust, [yeniAdim({ bilesenler: [{ malzemeId: alt, miktar: 1, fireYuzde: 0 }] })]);
    const yol = `/rota/revizyonlar/${kok}/emre-kopyala`;
    const ac = (emirTuru: string) => istek(c.planlama, 'POST', yol, { projeId: denemeProjeId, adet: 1, teslim: null, taslak: true, cokKatmanli: true, emirTuru });
    // Son açılan emrin patlamış rotasında alt parçanın revizyonu.
    const altRevizyonu = async () => (await vt().tek<{ r: number }>(
      `SELECT pr.rota_revizyonu_id AS r FROM uretim_emri e JOIN rota_patlamis_rota pr ON pr.patlatma_id = e.patlatma_id
        WHERE e.malzeme_no = $1 AND pr.malzeme_id = $2 ORDER BY e.id DESC LIMIT 1`, [ust, alt]))?.r;
    const fai = (await tamam<UrunRevizyonlariCevabi>(c.planlama, 'POST', `/rota/urunler/${alt}/rotalar`, { emirTuru: 'fai' })).rotalar.find((r) => r.ad === 'FAI')!;
    const taslak = await istek(c.planlama, 'POST', `/rota/urunler/${alt}/taslak-ac`, { kaynak: { tur: 'revizyon', revizyonId: altSeri }, rotaId: fai.id });
    assert.equal(taslak.statusCode, 200, taslak.body);
    const ilk = await ac('fai');
    assert.equal(ilk.statusCode, 200, ilk.body);
    assert.equal(await altRevizyonu(), altSeri);
    const faiRev = taslak.json<KomutCevabi>().id;
    const fr = await ayrinti(faiRev);
    const g = await komut(faiRev, 'onaya-gonder', { surum: fr.revizyon.surum }, c.planlama);
    assert.equal((await komut(faiRev, 'onayla', { surum: g.json<KomutCevabi>().surum, yururlugeAl: true }, c.mudur)).statusCode, 200);
    assert.equal((await ac('fai')).statusCode, 200);
    assert.equal(await altRevizyonu(), faiRev);
    assert.equal((await ac('seri')).statusCode, 200);
    assert.equal(await altRevizyonu(), altSeri);
  });

  // 4322: telafi kaynağın rotasını kullanır, rota türü olamaz; liste elle seçilen türlerdir.
  test('3247 K3: rota türü listesi elle seçilen emir türleriyle aynıdır', async () => {
    const tanim = await vt().tek<{ d: string }>("SELECT pg_get_constraintdef(oid) AS d FROM pg_constraint WHERE conname = 'rota_tanimi_turu_deger' AND conrelid = 'rota_tanimi_turu'::regclass");
    const turler = [...(tanim?.d ?? '').matchAll(/'([a-z_]+)'::text/g)].map((m) => m[1]).sort();
    assert.deepEqual(turler, [...ELLE_SECILEN_TURLER].sort());
  });

  test('#459: yürürlükteki rota emre uygulanır; künye harfi ve yürürlüğü verir; aynı rotada 409, yetkisiz 403, istek kimliği ister', async () => {
    const urun = await mamulAc();
    const a = await yururlugeAlinmisRota(urun, [yeniAdim(), yeniAdim()]);
    const k = await istek(c.planlama, 'POST', `/rota/revizyonlar/${a}/emre-kopyala`, { projeId: denemeProjeId, adet: 5, teslim: null });
    assert.equal(k.statusCode, 200, k.body);
    const emir = k.json<{ uretimEmriId: number }>().uretimEmriId;
    const kunye = async (id: number) => (await tamam<{ revizyonlar: { id: number; harf: string; malzemeId: number; yururlukteId: number | null }[] }>(
      c.kalite, 'GET', `/rota/revizyon-kunyeleri?idler=${id}`)).revizyonlar;
    const ilk = await kunye(a);
    assert.deepEqual(ilk.map((r) => [r.id, r.malzemeId, r.yururlukteId]), [[a, urun, a]]);
    const yol = `/rota/emirler/${emir}/yururlukteki-rotayi-uygula`;
    assert.equal((await istek(c.planlama, 'POST', yol, {})).statusCode, 409);
    const b = await yururlugeAlinmisRota(urun, [yeniAdim(), yeniAdim(), yeniAdim()]);
    assert.deepEqual((await kunye(a)).map((r) => [r.harf, r.yururlukteId]), [[ilk[0]!.harf, b]]);
    assert.equal((await istek(c.operator, 'POST', yol, {})).statusCode, 403);
    assert.equal((await istek(c.planlama, 'POST', yol, {}, null)).statusCode, 400);
    const u = await istek(c.planlama, 'POST', yol, {});
    assert.equal(u.statusCode, 200, u.body);
    const cevap = u.json<{ degisenler: string[]; kaynakRevizyon: { id: number; harf: string } }>();
    assert.equal(cevap.kaynakRevizyon.id, b);
    assert.notEqual(cevap.kaynakRevizyon.harf, ilk[0]!.harf);
    assert.ok(cevap.degisenler.length > 0);
    const e = await vt().tx((db) => adimliEmirAyrintisi(db, emir));
    assert.equal(e.kaynakRotaRevizyonId, b);
    assert.equal(e.isEmirleri.length, 3);
  });
  test('RT-82 (2874): firmasız fason adımlı yürürlükteki rota açık emre uygulanır; yeni adım firmasız fason gelir', async () => {
    const urun = await mamulAc();
    const a = await yururlugeAlinmisRota(urun, [yeniAdim(), yeniAdim()]);
    const k = await istek(c.planlama, 'POST', `/rota/revizyonlar/${a}/emre-kopyala`, { projeId: denemeProjeId, adet: 5, teslim: null });
    assert.equal(k.statusCode, 200, k.body);
    const emir = k.json<{ uretimEmriId: number }>().uretimEmriId;
    const b = await yururlugeAlinmisRota(urun, [yeniAdim(), yeniAdim(), yeniAdim({ ad: 'Kaplama', kaynak: { tur: 'fason', id: null }, ayarSuresiDk: null, birimSureDk: null, terminGun: 3 })]);
    const u = await istek(c.planlama, 'POST', `/rota/emirler/${emir}/yururlukteki-rotayi-uygula`, {});
    assert.equal(u.statusCode, 200, u.body);
    const e = await vt().tx((db) => adimliEmirAyrintisi(db, emir));
    assert.equal(e.kaynakRotaRevizyonId, b);
    const son = e.isEmirleri.at(-1);
    assert.deepEqual([e.isEmirleri.length, son?.fasonFirmasiz, son?.kaynak, son?.istasyon, son?.terminGun], [3, true, null, null, 3]);
  });
  test('#1185: emir yalnız yürürlükteki revizyondan açılır; onaylı ama yürürlükte olmayan revizyon reddedilir, yürürlükteki kabul edilir', async () => {
    const urun = await mamulAc();
    const eski = await yururlugeAlinmisRota(urun, [yeniAdim()]);
    const yeni = await yururlugeAlinmisRota(urun, [yeniAdim(), yeniAdim()]);
    const revizyonDurumu = async (id: number) => (await tamam<{ revizyonlar: { id: number; durum: string }[] }>(c.kalite, 'GET', `/rota/urunler/${urun}`))
      .revizyonlar.find((r) => r.id === id)?.durum;
    assert.equal(await revizyonDurumu(eski), 'onayli');
    assert.equal(await revizyonDurumu(yeni), 'yururlukte');
    const red = await istek(c.planlama, 'POST', `/rota/revizyonlar/${eski}/emre-kopyala`, { projeId: denemeProjeId, adet: 5, teslim: null });
    assert.equal(red.statusCode, 422, red.body);
    assert.match(red.body, /Yalnız yürürlükteki rota emre kopyalanır/);
    const kabul = await istek(c.planlama, 'POST', `/rota/revizyonlar/${yeni}/emre-kopyala`, { projeId: denemeProjeId, adet: 5, teslim: null });
    assert.equal(kabul.statusCode, 200, kabul.body);
    const emir = await vt().tx((db) => adimliEmirAyrintisi(db, kabul.json<{ uretimEmriId: number }>().uretimEmriId));
    assert.equal(emir.kaynakRotaRevizyonId, yeni);
  });
  test('2627: Excel toplu emir yürürlükteki rotadan açar; tek hatalı satır hiçbir emri bırakmaz ve satır numarasını söyler; aynı kimlikle ikinci gönderim emir açmaz; yetkisiz 403, istek kimliği ister', async () => {
    const urun = await mamulAc();
    const urun2 = await mamulAc();
    const rotasiz = await mamulAc();
    const rev = await yururlugeAlinmisRota(urun, [yeniAdim(), yeniAdim()]);
    await yururlugeAlinmisRota(urun2, [yeniAdim()]);
    const emirSayisi = async () => Number((await vt().tek<{ n: string }>('SELECT count(*)::text AS n FROM uretim_emri WHERE malzeme_no = ANY($1)', [[urun, urun2]]))?.n);
    const yol = '/rota/emre-kopyala-toplu';
    const satir = (n: number, urunId: number, ek: Record<string, unknown> = {}) => ({ satir: n, urunId, projeId: denemeProjeId, adet: 3, teslim: null, taslak: true, ...ek });
    const red = await istek(c.planlama, 'POST', yol, { satirlar: [satir(2, urun), satir(3, urun2), satir(4, rotasiz)] });
    assert.equal(red.statusCode, 422, red.body);
    assert.deepEqual(red.json<{ mesaj: string; alan: string; ayrinti: unknown }>(), {
      kod: 'GECERSIZ', mesaj: 'Satır 4: Ürünün yürürlükte rotası yok; emir yalnız yürürlükteki rotadan açılır.', alan: 'satirlar.2', ayrinti: { satir: 4 },
    });
    assert.equal(await emirSayisi(), 0);
    const govde = { satirlar: [satir(2, urun, { oncelik: 1, aciklama: 'Excel' }), satir(3, urun2)] };
    assert.equal((await istek(c.operator, 'POST', yol, govde)).statusCode, 403);
    assert.equal((await istek(c.planlama, 'POST', yol, govde, null)).statusCode, 400);
    assert.equal((await istek(c.planlama, 'POST', yol, { satirlar: [{ ...satir(2, urun), cokKatmanli: true }] })).statusCode, 400);
    assert.equal(await emirSayisi(), 0);
    // İstemci kimliği dosyanın içeriğinden türetir: aynı dosyanın ikinci yüklenişi ilk cevabı alır, emir ikinci kez açılmaz (Veri 2627-3).
    const dosyaKimligi = randomUUID();
    const kabul = await istek(c.planlama, 'POST', yol, govde, dosyaKimligi);
    assert.equal(kabul.statusCode, 200, kabul.body);
    assert.deepEqual(kabul.json(), { eklenen: 2, guncellenen: 0, seriyeDusen: 0 });
    const yine = await istek(c.planlama, 'POST', yol, govde, dosyaKimligi);
    assert.equal(yine.statusCode, 200, yine.body);
    assert.deepEqual(yine.json(), { eklenen: 2, guncellenen: 0, seriyeDusen: 0 });
    assert.equal(await emirSayisi(), 2);
    const emir = await vt().tek<{ id: number; oncelik: number; aciklama: string | null }>('SELECT id, oncelik, aciklama FROM uretim_emri WHERE malzeme_no = $1', [urun]);
    assert.deepEqual({ oncelik: emir?.oncelik, aciklama: emir?.aciklama }, { oncelik: 1, aciklama: 'Excel' });
    const e = await vt().tx((db) => adimliEmirAyrintisi(db, emir!.id));
    assert.equal(e.kaynakRotaRevizyonId, rev);
    assert.equal(e.isEmirleri.length, 2);
  });
  test('2627: Excel rota adımları taslağa yazar (yoksa yürürlükteki revizyondan açar), onaya göndermez; satırlı ret hiçbir şey bırakmaz', async () => {
    const urun = await mamulAc();
    const rev = await yururlugeAlinmisRota(urun, [yeniAdim(), yeniAdim({ ad: 'İkinci' })]);
    const r0 = await ayrinti(rev);
    const [op1, op2] = r0.adimlar.map((a) => a.opNo);
    const yol = '/rota/adimlar/toplu-kaydet';
    const taslakId = async (u: number) => (await vt().tek<{ id: number }>("SELECT id FROM rota_revizyonu WHERE malzeme_id = $1 AND durum = 'taslak'", [u]))?.id ?? null;
    const yururlukteDayanak = { revizyonId: rev, surum: r0.revizyon.surum };
    const govde = { satirlar: [
      { satir: 2, urunId: urun, dayanak: yururlukteDayanak, opNo: op1, ad: 'Yeni ad', ayarSuresiDk: 45 },
      { satir: 3, urunId: urun, dayanak: yururlukteDayanak, opNo: null, operasyonTipiId: tip('TRN'), ad: 'Ek adım', kaynak: { tur: 'makine', id: makineB }, birimSureDk: 3 },
    ] };
    assert.equal((await istek(c.operator, 'POST', yol, govde)).statusCode, 403);
    assert.equal((await istek(c.planlama, 'POST', yol, govde, null)).statusCode, 400);
    // Aynı ürünün satırları farklı revizyona dayanamaz.
    const karisik = await istek(c.planlama, 'POST', yol, { satirlar: [govde.satirlar[0], { ...govde.satirlar[1], dayanak: null }] });
    assert.equal(karisik.statusCode, 400, karisik.body);
    assert.equal(await taslakId(urun), null);
    const kabul = await istek(c.planlama, 'POST', yol, govde);
    assert.equal(kabul.statusCode, 200, kabul.body);
    assert.deepEqual(kabul.json(), { eklenen: 1, guncellenen: 1, taslaklar: 1 });
    const id = await taslakId(urun);
    assert.ok(id !== null);
    const t = await ayrinti(id);
    assert.equal(t.revizyon.durum, 'taslak');
    assert.deepEqual(t.adimlar.map((a) => [a.opNo === op1 || a.opNo === op2 ? a.opNo : 'yeni', a.ad, a.ayarSuresiDk === null ? null : Number(a.ayarSuresiDk), Number(a.birimSureDk)]), [
      [op1, 'Yeni ad', 45, 2], [op2, 'İkinci', 30, 2], ['yeni', 'Ek adım', null, 3],
    ]);
    assert.deepEqual(t.adimlar[2]?.kaynak && { tur: t.adimlar[2].kaynak.tur, id: t.adimlar[2].kaynak.id }, { tur: 'makine', id: makineB });
    assert.equal((await ayrinti(rev)).adimlar[0]?.ad, 'Deneme adım');
    // Veri koşulu: yürürlükteki revizyona dayanan dosya, arada taslak açılmışsa 409 alır (OP numarası başka adımı gösterebilir).
    const eskiDosya = await istek(c.planlama, 'POST', yol, { satirlar: [{ satir: 2, urunId: urun, dayanak: yururlukteDayanak, opNo: op2, ad: 'Yazılmayacak' }] });
    assert.equal(eskiDosya.statusCode, 409, eskiDosya.body);
    assert.match(eskiDosya.json<{ mesaj: string }>().mesaj, /^Satır 2: Rota bu arada değişti/);
    // İkinci dosya aynı taslağa yazar; olmayan OP satır numarasıyla reddedilir ve hiçbir şey değişmez.
    const surum = t.revizyon.surum;
    const dayanak = { revizyonId: id, surum };
    const red = await istek(c.planlama, 'POST', yol, { satirlar: [
      { satir: 4, urunId: urun, dayanak, opNo: op2, ad: 'Yazılmayacak' },
      { satir: 5, urunId: urun, dayanak, opNo: 999, ad: 'Yok' },
    ] });
    assert.equal(red.statusCode, 422, red.body);
    assert.deepEqual(red.json<{ mesaj: string; ayrinti: unknown }>().mesaj, 'Satır 5: OP 999 bu ürünün taslağında yok.');
    assert.equal((await ayrinti(id)).revizyon.surum, surum);
    const eksik = await istek(c.planlama, 'POST', yol, { satirlar: [{ satir: 7, urunId: urun, dayanak, opNo: null, ad: 'Tipsiz' }] });
    assert.equal(eksik.statusCode, 422, eksik.body);
    assert.match(eksik.json<{ mesaj: string }>().mesaj, /^Satır 7: Yeni adımda operasyon tipi/);
    // Taslak önizlemeden sonra değişirse (başka yazım sürümü artırır) eski sürümlü dosya 409 alır ve hiçbir şey yazılmaz.
    assert.equal((await istek(c.planlama, 'POST', yol, { satirlar: [{ satir: 2, urunId: urun, dayanak, opNo: op2, ad: 'Araya giren' }] })).statusCode, 200);
    const sonra = await ayrinti(id);
    const bayat = await istek(c.planlama, 'POST', yol, { satirlar: [{ satir: 8, urunId: urun, dayanak, opNo: op1, ad: 'Bayat' }] });
    assert.equal(bayat.statusCode, 409, bayat.body);
    assert.match(bayat.json<{ mesaj: string }>().mesaj, /^Satır 8: Rota bu arada değişti/);
    assert.equal((await ayrinti(id)).revizyon.surum, sonra.revizyon.surum);
    assert.equal((await ayrinti(id)).adimlar[0]?.ad, 'Yeni ad');
    // Rotası olmayan ürüne boş taslak açılır (dayanak yok); revizyonu olan ürüne dayanaksız dosya 409 alır. Onay bekleyen rotaya yazılmaz.
    const rotasiz = await mamulAc();
    const ilkAdim = { satir: 2, urunId: rotasiz, dayanak: null, opNo: null, operasyonTipiId: tip('TRN'), ad: 'İlk adım', kaynak: { tur: 'makine', id: makineA } };
    const bos = await istek(c.planlama, 'POST', yol, { satirlar: [ilkAdim] });
    assert.equal(bos.statusCode, 200, bos.body);
    assert.equal((await ayrinti((await taslakId(rotasiz))!)).adimlar.length, 1);
    assert.equal((await istek(c.planlama, 'POST', yol, { satirlar: [{ ...ilkAdim, ad: 'İkinci kez' }] })).statusCode, 409);
    const onayda = await mamulAc();
    const ac = (await taslakAc(onayda)).json<KomutCevabi>();
    const k = (await kaydet(ac.id, ac.surum, [yeniAdim()])).json<KomutCevabi>();
    assert.equal((await komut(ac.id, 'onaya-gonder', { surum: k.surum }, c.planlama)).statusCode, 200);
    const onayRed = await istek(c.planlama, 'POST', yol, { satirlar: [{ satir: 9, urunId: onayda, dayanak: null, opNo: null, operasyonTipiId: tip('TRN'), ad: 'X' }] });
    assert.equal(onayRed.statusCode, 422, onayRed.body);
    assert.match(onayRed.json<{ mesaj: string }>().mesaj, /^Satır 9: Ürünün rotası onay bekliyor/);
    // 2703 b: fason adıma Excel'de makine yazılan satır reddedilir; taslak açılmaz, adım fason kalır.
    const firma = (await tamam<{ firma: { id: number } }>(c.yonetici, 'POST', '/musteri-tedarikci/firmalar/ekle', { ad: `Deneme fasoncu ${++sayac}`, tur: 'tedarikci', fason: true })).firma;
    const fUrun = await mamulAc();
    const fRev = await yururlugeAlinmisRota(fUrun, [yeniAdim({ kaynak: { tur: 'fason', id: firma.id }, ayarSuresiDk: null, birimSureDk: null, terminGun: 5 })]);
    const f0 = await ayrinti(fRev);
    const icAdim = await istek(c.planlama, 'POST', yol, { satirlar: [
      { satir: 2, urunId: fUrun, dayanak: { revizyonId: fRev, surum: f0.revizyon.surum }, opNo: f0.adimlar[0]!.opNo, kaynak: { tur: 'makine', id: makineA }, ayarSuresiDk: 10, birimSureDk: 2 },
    ] });
    assert.equal(icAdim.statusCode, 422, icAdim.body);
    assert.equal(icAdim.json<{ mesaj: string }>().mesaj, `Satır 2: ${FASON_KAYNAGI}`);
    assert.equal(await taslakId(fUrun), null);
    // Mimar N3 (2681): firmasız fason adımlı taslakta başka adım ve firmasız adımın adı Excel'le değişir; adım firmasız kalır.
    const fsUrun = await mamulAc();
    const fsRev = await yururlugeAlinmisRota(fsUrun, [yeniAdim(), yeniAdim({ ad: 'Kaplama', kaynak: { tur: 'fason', id: null }, ayarSuresiDk: null, birimSureDk: null, terminGun: 5 })]);
    const fs0 = await ayrinti(fsRev);
    const firmasizYaz = await istek(c.planlama, 'POST', yol, { satirlar: [
      { satir: 2, urunId: fsUrun, dayanak: { revizyonId: fsRev, surum: fs0.revizyon.surum }, opNo: fs0.adimlar[0]!.opNo, ad: 'Torna (Excel)' },
      { satir: 3, urunId: fsUrun, dayanak: { revizyonId: fsRev, surum: fs0.revizyon.surum }, opNo: fs0.adimlar[1]!.opNo, ad: 'Kaplama (Excel)' },
    ] });
    assert.equal(firmasizYaz.statusCode, 200, firmasizYaz.body);
    const fsT = (await ayrinti((await taslakId(fsUrun))!)).adimlar;
    assert.deepEqual([fsT[0]?.ad, fsT[1]?.ad, fsT[1]?.kaynak, fsT[1]?.terminGun], ['Torna (Excel)', 'Kaplama (Excel)', { tur: 'fason', id: null }, 5]);
  });
  test('malzeme arama kullanımdaki kartları türe göre verir; hepsi istenince taslak kart da gelir', async () => {
    const mm = await mamulAc();
    const mmAdi = `Deneme mamul ${String(sayac)}`;
    const taslak = await kartAc('mamul', 'taslak');
    const taslakAdi = `Deneme mamul ${String(sayac)}`;
    // Sayfa boyu sınırlıdır: kart adıyla aranır, testte açılan kart sayısı sonucu değiştirmez.
    const aktifler = await tamam<{ satirlar: { id: number; tur: string; stokBirimi: string | null }[] }>(c.kalite, 'GET', `/rota/malzeme-ara?tur=mamul,yarimamul&metin=${encodeURIComponent(mmAdi)}`);
    assert.ok(aktifler.satirlar.some((x) => x.id === mm));
    // Birim malzemelerin özetinden gelir (B5).
    assert.equal(aktifler.satirlar.find((x) => x.id === mm)?.stokBirimi, 'adet');
    assert.equal((await tamam<{ satirlar: unknown[] }>(c.kalite, 'GET', '/rota/malzeme-ara?tur=bilinmeyen')).satirlar.length, 0);
    assert.ok(!aktifler.satirlar.some((x) => x.id === taslak));
    assert.ok(aktifler.satirlar.every((x) => x.tur === 'mamul' || x.tur === 'yarimamul'));
    // Sayfa boyu sınırlıdır; taslak kart adıyla aranır (testte açılan kart sayısı sonucu değiştirmez).
    const hepsi = await tamam<{ satirlar: { id: number }[] }>(c.kalite, 'GET', `/rota/malzeme-ara?hepsi=true&metin=${encodeURIComponent(taslakAdi)}`);
    assert.ok(hepsi.satirlar.some((x) => x.id === taslak));
  });

  describe('süreler (teorik ayrım ve gerçekleşen süre)', () => {
    const sureler = (rev: number, cerez = c.kalite, ek = '') => tamam<SurelerCevabi>(cerez, 'GET', `/rota/revizyonlar/${rev}/sureler${ek}`);
    const yaz = (adimId: number, govde: Record<string, unknown>, cerez = c.planlama, kimlik: string | null = randomUUID()) =>
      istek(cerez, 'POST', `/rota/adimlar/${adimId}/gerceklesen-sure`, { makineId: null, okunanId: null, ...govde }, kimlik);

    test('RT-70, RT-71, RT-72: işlem ve değişim girilince birim süre toplamdır; ayrılmamış adımda işlem çevrimdir, oran hesaplanır', async () => {
      const { id } = (await taslakAc(await mamulAc())).json<KomutCevabi>();
      const k = await kaydet(id, 1, [
        yeniAdim({ birimSureDk: null, islemSuresiDk: 1.6, degisimSuresiDk: 0.4 }),
        yeniAdim({ ad: 'Eski adım', birimSureDk: 2.5 }),
        yeniAdim({ ad: 'Adaylı', adaylar: [{ kaynak: { tur: 'makine', id: makineB }, ayarSuresiDk: null, birimSureDk: null, islemSuresiDk: 3, degisimSuresiDk: 1 }] }),
      ]);
      assert.equal(k.statusCode, 200, k.body);
      const a = await ayrinti(id);
      assert.deepEqual([a.adimlar[0]?.birimSureDk, a.adimlar[0]?.islemSuresiDk, a.adimlar[0]?.degisimSuresiDk, a.adimlar[0]?.degisimOraniYuzde], ['2.0000', '1.6000', '0.4000', '25']);
      assert.deepEqual([a.adimlar[1]?.birimSureDk, a.adimlar[1]?.islemSuresiDk, a.adimlar[1]?.degisimSuresiDk, a.adimlar[1]?.degisimOraniYuzde], ['2.5000', '2.5000', null, null]);
      assert.deepEqual([a.adimlar[2]?.adaylar[0]?.birimSureDk, a.adimlar[2]?.adaylar[0]?.islemSuresiDk], ['4.0000', '3.0000']);
      // Ayrıntıdan geri kaydetmek (ekranın yaptığı) ayrımı bozmaz.
      const geri = await kaydet(id, k.json<KomutCevabi>().surum, a.adimlar.map((x) => ({
        ...govdeye(x), islemSuresiDk: x.islemSuresiDk === null ? null : Number(x.islemSuresiDk), degisimSuresiDk: x.degisimSuresiDk === null ? null : Number(x.degisimSuresiDk),
      })));
      assert.equal(geri.statusCode, 200, geri.body);
      assert.equal((await ayrinti(id)).adimlar[0]?.degisimOraniYuzde, '25');
    });

    test('RT-70: toplamla uyuşmayan birim süre ve işlemsiz değişim reddedilir; kısıt da tutar', async () => {
      const { id } = (await taslakAc(await mamulAc())).json<KomutCevabi>();
      const uyusmaz = await kaydet(id, 1, [yeniAdim({ birimSureDk: 3, islemSuresiDk: 1.6, degisimSuresiDk: 0.4 })]);
      assert.equal(uyusmaz.statusCode, 400, uyusmaz.body);
      assert.equal(uyusmaz.json<{ alan: string }>().alan, 'adimlar.0.birimSureDk');
      const islemsiz = await kaydet(id, 1, [yeniAdim({ degisimSuresiDk: 0.4 })]);
      assert.equal(islemsiz.statusCode, 400, islemsiz.body);
      assert.equal(islemsiz.json<{ alan: string }>().alan, 'adimlar.0.islemSuresiDk');
      // Veritabanı kısıtı da aynı kuralı tutar (servisi atlayan yazma): birim süre 2, işlem 1 olamaz.
      assert.equal((await kaydet(id, 1, [yeniAdim()])).statusCode, 200);
      await assert.rejects(vt().tx((db) => db.sorgu('UPDATE rota_adimi SET islem_suresi_dk = 1 WHERE revizyon_id = $1', [id])), /rota_adimi_sure_ayrimi/);
    });

    test('RT-73, RT-74, 169 c: elle ölçüm planın süresini değiştirmez, bekleyen ölçüm olur; boş giriş ölçümü boşaltır', async () => {
      const urun = await mamulAc();
      const rev = await yururlugeAlinmisRota(urun, [yeniAdim({ ayarSuresiDk: 30, birimSureDk: null, islemSuresiDk: 2, degisimSuresiDk: 0.5 })]);
      const once = await sureler(rev);
      const adim = once.adimlar[0]!;
      assert.deepEqual(adim.teorik, { hazirlikDk: '30.00', islemDk: '2.0000', degisimDk: '0.5000', degisimOraniYuzde: '25' });
      assert.deepEqual([adim.etkin.hazirlikDk, adim.etkin.birimSureDk, adim.olcum.islem], ['30', '2.5', null]);
      const g = await yaz(adim.adimId, { tur: 'islem', sureDk: 2.8 });
      assert.equal(g.statusCode, 200, g.body);
      const sonra = g.json<SurelerCevabi>().adimlar[0]!;
      assert.deepEqual([sonra.olcum.islem?.sureDk, sonra.olcum.islem?.kaynak, sonra.olcum.islem?.isEmriId, sonra.etkin.birimSureDk], ['2.8', 'elle', null, '2.5']);
      assert.equal(sonra.olcum.islem?.yazan.ad, 'Deneme planlama');
      assert.equal((await vt().tx((db) => adimEtkinSureleri(db, rev))).get(adim.opNo)?.birimSureDk, 2.5, 'plan teorik süreyle çalışır');
      // Makineye özgü ölçüm o makinenin ve makinesiz görünümde görünür; teorik değişmez.
      const m = await yaz(adim.adimId, { tur: 'hazirlik', sureDk: 40, makineId: makineA });
      assert.equal(m.statusCode, 200, m.body);
      const makinede = (await sureler(rev, c.kalite, `?makineId=${makineA}`)).adimlar[0]!;
      assert.deepEqual([makinede.olcum.hazirlik?.sureDk, makinede.olcum.hazirlik?.makineId, makinede.etkin.hazirlikDk], ['40', makineA, '30']);
      assert.equal((await sureler(rev, c.kalite, `?makineId=${makineB}`)).adimlar[0]?.olcum.hazirlik, null);
      const geri = await yaz(adim.adimId, { tur: 'islem', sureDk: null, okunanId: sonra.sonKayit.islem });
      assert.equal(geri.statusCode, 200, geri.body);
      assert.deepEqual([geri.json<SurelerCevabi>().adimlar[0]?.etkin.birimSureDk, geri.json<SurelerCevabi>().adimlar[0]?.olcum.islem], ['2.5', null]);
    });

    test('RT-74b: adimEtkinSureleriToplu her istek için adimEtkinSureleri ile aynıdır, sırayı korur; sorgu sayısı istek sayısıyla artmaz', async () => {
      const urun = await mamulAc();
      const urun2 = await mamulAc();
      const rev = await yururlugeAlinmisRota(urun, [yeniAdim({ ayarSuresiDk: 30, birimSureDk: 2 }), yeniAdim({ ayarSuresiDk: 10, birimSureDk: 1 })]);
      const rev2 = await yururlugeAlinmisRota(urun2, [yeniAdim({ ayarSuresiDk: 5, birimSureDk: 3 })]);
      const adim = (await sureler(rev)).adimlar[0]!;
      assert.equal((await yaz(adim.adimId, { tur: 'hazirlik', sureDk: 40, makineId: makineA })).statusCode, 200);
      const yok = 2147483000;
      const sorguSay = async <T,>(f: (db: Parameters<Parameters<ReturnType<typeof vt>['tx']>[0]>[0]) => Promise<T>): Promise<[T, number]> => vt().tx(async (db) => {
        let n = 0;
        const sayan = new Proxy(db, { get: (h, ad, al) => { const d = Reflect.get(h, ad, al) as unknown; if (typeof d !== 'function') return d; return (...x: unknown[]) => { if (ad === 'sorgu' || ad === 'tek') n += 1; return (d as (...y: unknown[]) => unknown).apply(h, x); }; } });
        const sonuc = await f(sayan);
        return [sonuc, n];
      });
      const istekler = [{ revizyonId: rev, makineId: null }, { revizyonId: rev2, makineId: null }, { revizyonId: rev, makineId: makineA }, { revizyonId: yok, makineId: null }];
      const [toplu, coklu] = await sorguSay((db) => adimEtkinSureleriToplu(db, istekler));
      assert.equal(toplu.length, istekler.length);
      for (const [i, x] of istekler.entries()) assert.deepEqual(toplu[i], await vt().tx((db) => adimEtkinSureleri(db, x.revizyonId, x.makineId)));
      assert.deepEqual([toplu[0]?.get(adim.opNo)?.ayarSuresiDk, toplu[2]?.get(adim.opNo)?.ayarSuresiDk, toplu[1]?.get(1)?.birimSureDk ?? toplu[1]?.values().next().value?.birimSureDk, toplu[3]], [30, 30, 3, new Map()]);
      const [, tekli] = await sorguSay((db) => adimEtkinSureleriToplu(db, [istekler[0]!]));
      assert.equal(coklu, tekli);
      assert.deepEqual(await vt().tx((db) => adimEtkinSureleriToplu(db, [])), []);
    });

    test('RT-73: terminal satırı iş emri bağı olmadan yazılamaz', async () => {
      const urun = await mamulAc();
      const rev = await yururlugeAlinmisRota(urun, [yeniAdim({ birimSureDk: 2 })]);
      const adim = (await sureler(rev)).adimlar[0]!;
      await assert.rejects(vt().tx((db) => db.sorgu(
        `INSERT INTO rota_gerceklesen_sure (malzeme_id, op_no, tur, sure_dk, kaynak, kisi_id) VALUES ($1, $2, 'islem', 9, 'terminal', $3)`, [urun, adim.opNo, operatorId],
      )), /rota_gerceklesen_sure_is_emri/);
      assert.equal((await sureler(rev)).adimlar[0]?.olcum.islem, null);
    });

    // Emir bitti dinleyicisini bu dosya kendisi bağlar; sunucuda bağ kablolama.ts'tedir. Aynı iş emri ikinci kez ölçüm yazmadığı için
    // iki bağ birlikte kurulu olsa da satır yinelenmez.
    describe('terminal ölçümü, kabul ve yürürlükte boşaltma (B38, 169 c)', () => {
      let birak: (() => void) | undefined;
      let birakAdim: (() => void) | undefined;
      before(async () => {
        birak = emirBittiDinle(emirBittiYansit);
        birakAdim = adimBittiDinle(adimBittiYansit);
        // UE20: başlatan istasyonda yetkin olmalı; yetkinlik istasyonlar modülünündür, kurulum doğrudan yazar.
        await ortam!.sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) VALUES ($1, $2), ($1, $3) ON CONFLICT DO NOTHING', [operatorId, istasyonA, istasyonB]);
      });
      after(() => { birak?.(); birakAdim?.(); });
      const kabulEt = (adimId: number, govde: Record<string, unknown>, cerez = c.planlama, kimlik: string | null = randomUUID()) =>
        istek(cerez, 'POST', `/rota/adimlar/${adimId}/gerceklesen-sure/kabul`, { makineId: null, okunanId: null, ...govde }, kimlik);

      // Rotadaki adımla aynı OP numarasında makine iş emri açılır; terminal ayar, başlat ve sayım geçmiş anlarla yazılır, ilk parça
      // onayı ve bitirme şimdidir (hazırlık 20 dk, 10 sağlam 30 dk'da: net birim 3 dk). Girdi verilmez: stok başlatmayı durdurmasın.
      // 4493: secenek kaynağı (null: yalnız istasyon), hazırlıksız ya da sayımsız yolu ve bitirmeden önceki kurulumu verir.
      interface OlcumSecenegi {
        kaynak?: { tur: 'makine' | 'kisi'; id: number } | null; ayarsiz?: boolean; sayimsiz?: boolean; bitirmesiz?: boolean;
        bitirmeden?: (db: Db, emirId: number, isEmriId: number) => Promise<unknown>;
      }
      async function olculmusEmir(
        urun: number, rev: number, opNo: number, makineId: number, acilinca?: (db: Db, isEmriId: number) => Promise<unknown>, secenek: OlcumSecenegi = {},
      ): Promise<{ emirId: number; isEmriId: number }> {
        const simdi = Date.now();
        const an = (dk: number) => new Date(simdi + dk * 60_000).toISOString();
        return vt().tx(async (db) => {
          const planlamaci = await kullaniciYukle(db, (await db.tek<{ id: number }>("SELECT id FROM kisi WHERE ad = 'Deneme planlama'"))!.id);
          const operator = await kullaniciYukle(db, operatorId);
          const { uretimEmriId: emirId, isEmriIdleri } = await uretimEmriAc(db, planlamaci!, {
            malzemeNo: urun, adet: 10, teslim: null, kaynakRotaRevizyonId: rev, projeId: denemeProjeId,
            isEmirleri: [{
              sira: 1, opNo, ad: 'Deneme adım', operasyonTipiId: tip('TRN'), kaynak: secenek.kaynak === undefined ? { tur: 'makine', id: makineId } : secenek.kaynak,
              istasyonId: istasyonA, ayarSuresiDk: '30', birimSureDk: '2.5',
              terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
            }],
          });
          if (acilinca) await acilinca(db, isEmriIdleri[0]!);
          if (!secenek.ayarsiz) await emirAyar(db, operator!, emirId, an(-50));
          await emirBaslat(db, operator!, emirId, undefined, an(-30));
          if (!secenek.sayimsiz) {
            await emirSayim(db, operator!, emirId, { tur: 'saglam', adet: 10 }, { an: an(-1) });
            await kararliSayimiSonuclandir(db, yoneticiId, emirId, 'onay');
          }
          if (secenek.bitirmeden) await secenek.bitirmeden(db, emirId, isEmriIdleri[0]!);
          if (!secenek.bitirmesiz) await emirBitir(db, operator!, emirId);
          return { emirId, isEmriId: isEmriIdleri[0]! };
        });
      }
      const ayrikAdim = () => yeniAdim({ ayarSuresiDk: 30, birimSureDk: null, islemSuresiDk: 2, degisimSuresiDk: 0.5 });

      test('RT-76: emir bitince makine iş emrinin ölçümü (net birim, değişim dahil) o makineye özgü terminal ölçümü olur; plan kullanmaz, aynı iş emri ikinci kez yazılmaz', async () => {
        const urun = await mamulAc();
        const rev = await yururlugeAlinmisRota(urun, [ayrikAdim()]);
        const adim = (await sureler(rev)).adimlar[0]!;
        const { emirId, isEmriId } = await olculmusEmir(urun, rev, adim.opNo, makineA);
        const satirlar = await vt().tx((db) => db.sorgu<{ tur: string; makineId: number | null; sureDk: string; kaynak: string; isEmriId: number; kisiId: number }>(
          `SELECT tur, makine_id AS "makineId", sure_dk AS "sureDk", kaynak, is_emri_id AS "isEmriId", kisi_id AS "kisiId"
             FROM rota_gerceklesen_sure WHERE malzeme_id = $1 ORDER BY id`, [urun],
        ));
        assert.deepEqual(satirlar.map((x) => [x.tur, x.makineId, Number(x.sureDk), x.kaynak, x.isEmriId, x.kisiId]), [
          ['hazirlik', makineA, 20, 'terminal', isEmriId, operatorId], ['islem', makineA, 3, 'terminal', isEmriId, operatorId],
        ]);
        const makinede = (await sureler(rev, c.kalite, `?makineId=${makineA}`)).adimlar[0]!;
        assert.deepEqual([makinede.olcum.islem?.sureDk, makinede.olcum.islem?.kaynak, makinede.olcum.islem?.isEmriId, makinede.olcum.islem?.makineId, makinede.olcum.hazirlik?.sureDk, makinede.olcum.degisim],
          ['3', 'terminal', isEmriId, makineA, '20', null]);
        assert.equal((await sureler(rev)).adimlar[0]?.olcum.islem?.sureDk, '3', 'makinesiz görünüm her makinenin ölçümünü gösterir');
        assert.equal((await sureler(rev, c.kalite, `?makineId=${makineB}`)).adimlar[0]?.olcum.islem, null);
        assert.equal((await vt().tx((db) => adimEtkinSureleri(db, rev, makineA))).get(adim.opNo)?.birimSureDk, 2.5);
        await vt().tx((db) => emirBittiYansit(db, { uretimEmriId: emirId, saglamAdet: 10, kisiId: operatorId }));
        const adet = await vt().tx((db) => db.tek<{ n: number }>('SELECT count(*)::int AS n FROM rota_gerceklesen_sure WHERE malzeme_id = $1', [urun]));
        assert.equal(adet?.n, 2);
      });

      // 4493: yalnız istasyona verilen işin (kaynaksız) ölçümü. Kullanım satırı doğrudan yazılır: makine seçimi kullanımda geçen makinedir.
      const olcumler = (isEmriId: number) => vt().tx((db) => db.sorgu<{ tur: string; makineId: number | null; sureDk: string; kaynak: string }>(
        `SELECT tur, makine_id AS "makineId", sure_dk AS "sureDk", kaynak FROM rota_gerceklesen_sure WHERE is_emri_id = $1 ORDER BY id`, [isEmriId]));
      // Terminalin açtığı kullanım (istasyonun tek makinesi) makinesiz havuza çevrilir; verilen makineler kapalı kullanım olarak eklenir.
      const kullanimYaz = (...makineler: (number | null)[]) => async (db: Db, emirId: number, isEmriId: number) => {
        await db.sorgu('UPDATE uretim_emirleri_makine_kullanimi SET makine_id = NULL, havuz = true WHERE is_emri_id = $1', [isEmriId]);
        await db.sorgu(
          `INSERT INTO uretim_emirleri_makine_kullanimi (emir_id, is_emri_id, istasyon_id, makine_id, kisi_id, baslama, bitis, kapatan_id)
           SELECT $1, $2, $3, m, $5, now() - interval '40 minutes', now() - interval '35 minutes', $5 FROM unnest($4::int[]) AS m`,
          [emirId, isEmriId, istasyonA, makineler, operatorId]);
      };

      test('4493 T3, T6: yalnız istasyonlu iş biter: hazırlık ve işlem makinesiz terminal ölçümü olur; kullanımı olmayan iş bitirmeyi bozmaz', async () => {
        const urun = await mamulAc();
        const rev = await yururlugeAlinmisRota(urun, [ayrikAdim()]);
        const adim = (await sureler(rev)).adimlar[0]!;
        const { isEmriId } = await olculmusEmir(urun, rev, adim.opNo, makineA, undefined, { kaynak: null, bitirmeden: kullanimYaz() });
        assert.deepEqual((await olcumler(isEmriId)).map((x) => [x.tur, x.makineId, Number(x.sureDk), x.kaynak]), [['hazirlik', null, 20, 'terminal'], ['islem', null, 3, 'terminal']]);
        const tezgahta = await olculmusEmir(urun, rev, adim.opNo, makineA, undefined, { kaynak: null });
        assert.deepEqual((await olcumler(tezgahta.isEmriId)).map((x) => x.makineId), [makineA, makineA], 'terminal istasyonun tek makinesinde çalıştı: o makineye');
        const ayarsiz = await olculmusEmir(urun, rev, adim.opNo, makineA, undefined, { kaynak: null, ayarsiz: true });
        assert.deepEqual((await olcumler(ayarsiz.isEmriId)).map((x) => x.tur), ['islem'], 'hazırlık basılmadı: yalnız işlem');
        const sayimsiz = await olculmusEmir(urun, rev, adim.opNo, makineA, undefined, { kaynak: null, sayimsiz: true });
        assert.deepEqual((await olcumler(sayimsiz.isEmriId)).map((x) => x.tur), ['hazirlik'], 'sayım yok: yalnız hazırlık');
        const atlanan = (await vt().tx((db) => olcumAtlamalari(db, [ayarsiz.emirId, sayimsiz.emirId])));
        assert.deepEqual(atlanan.get(ayarsiz.emirId)?.atlananlar.map((a) => [a.kaynak, a.nedenler]), [[null, ['ayar-yok']]], 'kaynaksız iş "hazırlık ölçülmedi" ile görünür');
        assert.deepEqual(atlanan.get(sayimsiz.emirId)?.atlananlar.map((a) => a.nedenler), [['sayim-yok']]);
      });

      test('4493 T4, T5: kaynaksız işte kullanımda tek makine geçtiyse ölçüm o makineye; iki makinede makinesiz; kişili ve makineli iş değişmez', async () => {
        const urun = await mamulAc();
        const rev = await yururlugeAlinmisRota(urun, [ayrikAdim()]);
        const op = (await sureler(rev)).adimlar[0]!.opNo;
        const makineler = async (s: OlcumSecenegi) => [...new Set((await olcumler((await olculmusEmir(urun, rev, op, makineA, undefined, s)).isEmriId)).map((x) => x.makineId))];
        assert.deepEqual(await makineler({ kaynak: null, bitirmeden: kullanimYaz(makineB, null) }), [makineB], 'tek makine (havuz sayılmaz)');
        assert.deepEqual(await makineler({ kaynak: null, bitirmeden: kullanimYaz(makineA, makineB) }), [null], 'iki makine: makinesiz');
        assert.deepEqual(await makineler({ kaynak: { tur: 'kisi', id: operatorId }, bitirmeden: kullanimYaz(makineB) }), [null], 'kişili iş bugünkü gibi makinesiz');
        assert.deepEqual(await makineler({ bitirmeden: kullanimYaz(makineB) }), [makineA], 'makineli iş atanan makinede');
      });

      test('4493 T7, T9: kalite kontrol adımı istasyonlu olsa da ölçülmez ve eksik işte görünmez', async () => {
        const urun = await mamulAc();
        const rev = await yururlugeAlinmisRota(urun, [ayrikAdim()]);
        const op = (await sureler(rev)).adimlar[0]!.opNo;
        // Kontrol adımı terminalden bitmez (Kalite Merkezi kapatır): çalışılmış iş kontrol adımına çevrilip doğrudan kapatılır, emir bitti
        // olayı işlenir. Hazırlıksızdır: kontrol süzgeci olmasa ölçüm yazılır ve eksik işte "ayar-yok" görünürdü. Makineli olanı iki çağıranın
        // da süzgecini ayrı tutar (kaynaksız iş D1'de eksik işe zaten girmez).
        for (const kaynak of [null, undefined]) {
          const { emirId, isEmriId } = await olculmusEmir(urun, rev, op, makineA, undefined, { kaynak, ayarsiz: true, bitirmesiz: true });
          await vt().tx(async (db) => {
            await db.sorgu('UPDATE uretim_emirleri_makine_kullanimi SET bitis = now(), kapatan_id = kisi_id WHERE is_emri_id = $1 AND bitis IS NULL', [isEmriId]);
            await db.sorgu("UPDATE uretim_emirleri_is_emri SET tur = 'ek', ek_aciklama = 'Otomatik GKK', durum = 'tamam', bitis = now(), saglam_adet = 10 WHERE id = $1", [isEmriId]);
            await emirBittiYansit(db, { uretimEmriId: emirId, saglamAdet: 10, kisiId: operatorId });
          });
          const ad = kaynak === null ? 'istasyonlu' : 'makineli';
          assert.deepEqual(await olcumler(isEmriId), [], `${ad} kontrol adımı ölçülmez`);
          assert.deepEqual((await vt().tx((db) => olcumAtlamalari(db, [emirId]))).get(emirId)?.atlananlar, [], `${ad} kontrol adımı eksik işte yok`);
        }
      });

      // 3250-2 Test T1: iş emrinin operasyonu numara defterindeki aynı numaradan ayrışınca (rota yeniden dizildi) ölçüm iş emrinin
      // operasyonuna yazılır; defterden çözen eski davranış OP 10'un defterdeki operasyonuna yazardı.
      test('3250-2 T1: ölçüm iş emrinin operasyon kimliğine yazılır, aynı numaranın defterdeki operasyonuna değil', async () => {
        const urun = await mamulAc();
        const rev = await yururlugeAlinmisRota(urun, [ayrikAdim(), ayrikAdim()]);
        const defter = new Map((await vt().tx((db) => db.sorgu<{ opNo: number; id: number }>(
          'SELECT op_no AS "opNo", id FROM rota_op_numarasi WHERE malzeme_id = $1', [urun]))).map((x) => [x.opNo, x.id]));
        const oteki = defter.get(20)!;
        const { isEmriId } = await olculmusEmir(urun, rev, 10, makineA, (db, ie) =>
          db.sorgu('UPDATE uretim_emirleri_is_emri SET operasyon_id = $2 WHERE id = $1', [ie, oteki]));
        const satirlar = await vt().tx((db) => db.sorgu<{ operasyonId: number; opNo: number }>(
          'SELECT operasyon_id AS "operasyonId", op_no AS "opNo" FROM rota_gerceklesen_sure WHERE is_emri_id = $1 ORDER BY id', [isEmriId]));
        assert.equal(satirlar.length, 2);
        assert.ok(satirlar.every((x) => x.operasyonId === oteki && x.opNo === 20), JSON.stringify(satirlar));
      });

      test('RT-77, RT-78, RT-79: kabul yürürlükteki revizyondan taslak açar, teorik süreye yazar; plan yürürlüğe kadar eskiyle çalışır, yürürlükte ölçüm boşalır', async () => {
        const urun = await mamulAc();
        const rev = await yururlugeAlinmisRota(urun, [ayrikAdim()]);
        const adim = (await sureler(rev)).adimlar[0]!;
        const { isEmriId } = await olculmusEmir(urun, rev, adim.opNo, makineA);
        const once = (await sureler(rev)).adimlar[0]!;
        const k = await kabulEt(adim.adimId, { tur: 'islem', olcumId: once.olcum.islem!.id, okunanId: once.sonKayit.islem });
        assert.equal(k.statusCode, 200, k.body);
        const { taslak, sureler: ts, uyari } = k.json<GerceklesenKabulCevabi>();
        assert.equal(uyari, null, 'yürürlükteki revizyondan açılan taslakta uyarı yok');
        assert.notEqual(taslak.id, rev);
        assert.equal(taslak.durum, 'taslak');
        const t0 = ts.adimlar[0]!;
        assert.deepEqual([t0.teorik.islemDk, t0.teorik.degisimDk, t0.etkin.birimSureDk, t0.teorik.hazirlikDk], ['2.5000', '0.5000', '3', '30.00'], '170 b: birim ölçülen toplam, değişim korunur');
        assert.equal(t0.olcum.islem?.sureDk, '3', 'ölçüm yürürlüğe kadar görünür');
        assert.equal((await vt().tx((db) => adimEtkinSureleri(db, rev))).get(adim.opNo)?.birimSureDk, 2.5, 'plan yürürlükteki revizyonla çalışır');
        const kabul = await vt().tx((db) => db.tek<{ isEmriId: number; makineId: number | null; sureDk: string }>(
          `SELECT is_emri_id AS "isEmriId", makine_id AS "makineId", sure_dk AS "sureDk" FROM rota_gerceklesen_sure WHERE malzeme_id = $1 AND kaynak = 'kabul'`, [urun],
        ));
        assert.deepEqual([kabul?.isEmriId, kabul?.makineId, Number(kabul?.sureDk)], [isEmriId, null, 3]);
        // İkinci kabul aynı açık taslağa yazar.
        const h = await kabulEt(t0.adimId, { tur: 'hazirlik', olcumId: t0.olcum.hazirlik!.id, okunanId: t0.sonKayit.hazirlik });
        assert.equal(h.statusCode, 200, h.body);
        assert.equal(h.json<GerceklesenKabulCevabi>().taslak.id, taslak.id);
        assert.equal(h.json<GerceklesenKabulCevabi>().sureler.adimlar[0]?.teorik.hazirlikDk, '20.00');
        // Kabul eden düzenleyendir: dört gözle onayı başkası verir.
        const gonder = await komut(taslak.id, 'onaya-gonder', { surum: h.json<GerceklesenKabulCevabi>().taslak.surum }, c.planlama);
        assert.equal(gonder.statusCode, 200, gonder.body);
        const t1 = h.json<GerceklesenKabulCevabi>().sureler.adimlar[0]!;
        assert.equal((await kabulEt(t1.adimId, { tur: 'islem', olcumId: t1.olcum.islem!.id, okunanId: t1.sonKayit.islem })).statusCode, 409, 'onaydaki revizyona kabul yazılmaz');
        const onay = await komut(taslak.id, 'onayla', { surum: gonder.json<KomutCevabi>().surum, yururlugeAl: true }, c.mudur);
        assert.equal(onay.statusCode, 200, onay.body);
        assert.equal((await vt().tx((db) => adimEtkinSureleri(db, taslak.id))).get(adim.opNo)?.birimSureDk, 3);
        for (const ek of ['', `?makineId=${makineA}`]) {
          const sonra = (await sureler(taslak.id, c.kalite, ek)).adimlar[0]!;
          assert.deepEqual([sonra.olcum.islem, sonra.olcum.hazirlik], [null, null], `yürürlükte ölçüm boşalır ${ek}`);
        }
        // Eski teorik eski revizyonda kalır.
        assert.equal((await sureler(rev)).adimlar[0]?.teorik.islemDk, '2.0000');
      });

      test('ROT-4: ölçüm yürürlükteki yerine eski revizyondan açılmış taslağa yazılınca kabul yapılır ve uyarı döner', async () => {
        const urun = await mamulAc();
        const eski = await yururlugeAlinmisRota(urun, [ayrikAdim()]);
        const ac = await taslakAc(urun, { tur: 'revizyon', revizyonId: eski });
        const yeni = ac.json<KomutCevabi>().id;
        const govde = (await ayrinti(yeni)).adimlar.map(govdeye);
        const k = await kaydet(yeni, 1, govde.map((x) => ({ ...x, ad: 'Yeni ad' })));
        const g = await komut(yeni, 'onaya-gonder', { surum: k.json<KomutCevabi>().surum }, c.planlama);
        assert.equal((await komut(yeni, 'onayla', { surum: g.json<KomutCevabi>().surum, yururlugeAl: true }, c.mudur)).statusCode, 200);
        const kopya = await istek(c.planlama, 'POST', `/rota/revizyonlar/${eski}/kopyala`, { hedefUrunId: urun });
        assert.equal(kopya.statusCode, 200, kopya.body);
        const adim = (await sureler(yeni)).adimlar[0]!;
        await olculmusEmir(urun, yeni, adim.opNo, makineA);
        const once = (await sureler(yeni)).adimlar[0]!;
        const kabul = await kabulEt(adim.adimId, { tur: 'islem', olcumId: once.olcum.islem!.id, okunanId: once.sonKayit.islem });
        assert.equal(kabul.statusCode, 200, kabul.body);
        const cevap = kabul.json<GerceklesenKabulCevabi>();
        assert.equal(cevap.taslak.id, kopya.json<KomutCevabi>().id);
        const [harfEski, harfYeni, harfTaslak] = await Promise.all([eski, yeni, cevap.taslak.id].map(async (id) => (await ayrinti(id)).revizyon.harf));
        assert.equal(cevap.uyari, `Ölçüm Rev ${harfTaslak} taslağına yazıldı; bu taslak yürürlükteki Rev ${harfYeni} yerine Rev ${harfEski} üzerinden açıldı. `
          + `Onaylanırsa Rev ${harfYeni}'deki öteki değişiklikler geri alınabilir; farkı onaydan önce kontrol edin.`);
      });

      test('2564 a: ölçüm özeti pencerenin sayısı, ortancası ve aralığıdır; ortanca kabulü ortancayı yazar, 3\'ten az ölçümde uyarır', async () => {
        const urun = await mamulAc();
        const rev = await yururlugeAlinmisRota(urun, [ayrikAdim()]);
        let adim = (await sureler(rev)).adimlar[0]!;
        assert.deepEqual(adim.ozet, { hazirlik: null, islem: null, degisim: null });
        // Elle iki ölçüm: ortanca ortalamadır; az ölçümle kabul uyarır.
        for (const sureDk of [4, 5]) {
          const g = await yaz(adim.adimId, { tur: 'islem', sureDk, okunanId: adim.sonKayit.islem });
          assert.equal(g.statusCode, 200, g.body);
          adim = g.json<SurelerCevabi>().adimlar[0]!;
        }
        assert.deepEqual(adim.ozet.islem, { n: 2, ortancaDk: '4.5', enAzDk: '4', enCokDk: '5' });
        // Boşaltma pencereyi kapatır; sonraki ölçümler yeni penceredir.
        const bos = await yaz(adim.adimId, { tur: 'islem', sureDk: null, okunanId: adim.sonKayit.islem });
        adim = bos.json<SurelerCevabi>().adimlar[0]!;
        assert.equal(adim.ozet.islem, null);
        for (const sureDk of [3.8, 9, 4, 5.1]) {
          const g = await yaz(adim.adimId, { tur: 'islem', sureDk, okunanId: adim.sonKayit.islem });
          assert.equal(g.statusCode, 200, g.body);
          adim = g.json<SurelerCevabi>().adimlar[0]!;
        }
        assert.deepEqual(adim.ozet.islem, { n: 4, ortancaDk: '4.55', enAzDk: '3.8', enCokDk: '9' });
        assert.equal(adim.olcum.islem?.sureDk, '5.1', 'bekleyen ölçüm son ölçümdür');
        // Ortanca kabulünde ölçüm pencerenin son ölçümü olmalıdır.
        const ilk = await vt().tx((db) => db.tek<{ id: number }>(
          `SELECT min(id)::int AS id FROM rota_gerceklesen_sure WHERE malzeme_id = $1 AND sure_dk = 3.8`, [urun]));
        const eski = await kabulEt(adim.adimId, { tur: 'islem', olcumId: ilk!.id, okunanId: adim.sonKayit.islem, deger: 'ortanca' });
        assert.equal(eski.statusCode, 422, eski.body);
        const k = await kabulEt(adim.adimId, { tur: 'islem', olcumId: adim.olcum.islem!.id, okunanId: adim.sonKayit.islem, deger: 'ortanca' });
        assert.equal(k.statusCode, 200, k.body);
        const c0 = k.json<GerceklesenKabulCevabi>();
        assert.equal(c0.uyari, null, '4 ölçümde uyarı yok');
        assert.deepEqual([c0.sureler.adimlar[0]?.etkin.birimSureDk, c0.sureler.adimlar[0]?.teorik.degisimDk], ['4.55', '0.5000'], 'birim ortancadır, değişim korunur');
        // Hazırlıkta tek ölçüm: kabul yapılır, uyarı döner; gövdesiz değer seçilen ölçümü yazar (eski davranış).
        const t = c0.sureler.adimlar[0]!;
        const h = await yaz(t.adimId, { tur: 'hazirlik', sureDk: 25, okunanId: t.sonKayit.hazirlik });
        const th = h.json<SurelerCevabi>().adimlar[0]!;
        const hk = await kabulEt(th.adimId, { tur: 'hazirlik', olcumId: th.olcum.hazirlik!.id, okunanId: th.sonKayit.hazirlik, deger: 'ortanca' });
        assert.equal(hk.statusCode, 200, hk.body);
        assert.match(String(hk.json<GerceklesenKabulCevabi>().uyari), /Ortanca 1 ölçümden/);
        assert.equal(hk.json<GerceklesenKabulCevabi>().sureler.adimlar[0]?.teorik.hazirlikDk, '25.00');
        const t2 = hk.json<GerceklesenKabulCevabi>().sureler.adimlar[0]!;
        const tek = await yaz(t2.adimId, { tur: 'islem', sureDk: 7, okunanId: t2.sonKayit.islem });
        const t3 = tek.json<SurelerCevabi>().adimlar[0]!;
        const dz = await kabulEt(t3.adimId, { tur: 'islem', olcumId: t3.olcum.islem!.id, okunanId: t3.sonKayit.islem });
        assert.equal(dz.statusCode, 200, dz.body);
        assert.equal(dz.json<GerceklesenKabulCevabi>().sureler.adimlar[0]?.etkin.birimSureDk, '7');
        assert.equal((await kabulEt(t3.adimId, { tur: 'islem', olcumId: t3.olcum.islem!.id, okunanId: t3.sonKayit.islem, deger: 'x' })).statusCode, 400);
      });

      test('2578 a: ölçüm iş emri bitince yazılır, emrin kapanması beklenmez; emir bitince aynı iş emri ikinci kez yazılmaz', async () => {
        const urun = await mamulAc();
        const rev = await yururlugeAlinmisRota(urun, [ayrikAdim(), ayrikAdim()]);
        const [a1, a2] = (await sureler(rev)).adimlar;
        const simdi = Date.now();
        const an = (dk: number) => new Date(simdi + dk * 60_000).toISOString();
        const isEmri = (sira: number, opNo: number) => ({
          sira, opNo, ad: 'Deneme adım', operasyonTipiId: tip('TRN'), kaynak: { tur: 'makine' as const, id: makineA }, ayarSuresiDk: '30', birimSureDk: '2.5',
          terminGun: null, bagimlilik: 'bekleyen' as const, devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
        });
        const emirId = await vt().tx(async (db) => {
          const planlamaci = await kullaniciYukle(db, (await db.tek<{ id: number }>("SELECT id FROM kisi WHERE ad = 'Deneme planlama'"))!.id);
          const operator = await kullaniciYukle(db, operatorId);
          const { uretimEmriId } = await uretimEmriAc(db, planlamaci!, {
            malzemeNo: urun, adet: 10, teslim: null, kaynakRotaRevizyonId: rev, projeId: denemeProjeId, isEmirleri: [isEmri(1, a1!.opNo), isEmri(2, a2!.opNo)],
          });
          await emirAyar(db, operator!, uretimEmriId, an(-50));
          await emirBaslat(db, operator!, uretimEmriId, undefined, an(-30));
          await emirSayim(db, operator!, uretimEmriId, { tur: 'saglam', adet: 10 }, { an: an(-1) });
          await kararliSayimiSonuclandir(db, yoneticiId, uretimEmriId, 'onay');
          await emirBitir(db, operator!, uretimEmriId);
          return uretimEmriId;
        });
        const durum = await vt().tx((db) => db.tek<{ durum: string }>('SELECT durum FROM uretim_emri WHERE id = $1', [emirId]));
        assert.notEqual(durum?.durum, 'bitti', 'emir ikinci adımda sürüyor');
        const ara = (await sureler(rev)).adimlar;
        assert.deepEqual([ara[0]?.olcum.islem?.sureDk, ara[0]?.olcum.islem?.kaynak, ara[0]?.olcum.hazirlik?.sureDk], ['3', 'terminal', '20'], 'ilk iş emrinin ölçümü emir bitmeden yazıldı');
        assert.equal(ara[1]?.olcum.islem, null);
        const sayac = () => vt().tx((db) => db.tek<{ n: number }>(
          `SELECT count(*)::int AS n FROM rota_gerceklesen_sure WHERE malzeme_id = $1 AND op_no = $2 AND kaynak = 'terminal'`, [urun, a1!.opNo]));
        assert.equal((await sayac())?.n, 2);
        // Emir bitti olayı (toplayıcı) aynı iş emrini yeniden yazmaz.
        await vt().tx((db) => emirBittiYansit(db, { uretimEmriId: emirId, saglamAdet: 10, kisiId: yoneticiId }));
        assert.equal((await sayac())?.n, 2);
      });

      test('RT-78: makineye özgü kabul adayın süresine yazar; yürürlükte yalnız o makinenin ölçümü boşalır, değişmeyen tür kalır', async () => {
        const urun = await mamulAc();
        const rev = await yururlugeAlinmisRota(urun, [yeniAdim({
          ayarSuresiDk: 30, birimSureDk: 2.5, kaynak: { tur: 'makine', id: makineB },
          adaylar: [{ kaynak: { tur: 'makine', id: makineA }, ayarSuresiDk: 25, birimSureDk: 2.4 }],
        })]);
        const adim = (await sureler(rev)).adimlar[0]!;
        await olculmusEmir(urun, rev, adim.opNo, makineA);
        const once = (await sureler(rev, c.kalite, `?makineId=${makineA}`)).adimlar[0]!;
        const k = await kabulEt(adim.adimId, { tur: 'islem', olcumId: once.olcum.islem!.id, makineId: makineA, okunanId: once.sonKayit.islem });
        assert.equal(k.statusCode, 200, k.body);
        const { taslak } = k.json<GerceklesenKabulCevabi>();
        const ayr = await ayrinti(taslak.id);
        assert.deepEqual([ayr.adimlar[0]?.birimSureDk, ayr.adimlar[0]?.adaylar[0]?.birimSureDk, ayr.adimlar[0]?.adaylar[0]?.ayarSuresiDk], ['2.5000', '3.0000', '25.00']);
        const gonder = await komut(taslak.id, 'onaya-gonder', { surum: taslak.surum }, c.planlama);
        assert.equal((await komut(taslak.id, 'onayla', { surum: gonder.json<KomutCevabi>().surum, yururlugeAl: true }, c.mudur)).statusCode, 200);
        const sonra = (await sureler(taslak.id, c.kalite, `?makineId=${makineA}`)).adimlar[0]!;
        assert.deepEqual([sonra.olcum.islem, sonra.olcum.hazirlik?.sureDk], [null, '20'], 'hazırlık kabul edilmedi, ölçümü kalır');
      });

      test('RT-77, sürüm, yetki ve tekrar: rota.yaz olmayan, eski okunan satır, başka adımın ya da türün satırı, boşaltma satırı, başka makine reddedilir; yinelenen istek tek taslak yazar', async () => {
        const urun = await mamulAc();
        const rev = await yururlugeAlinmisRota(urun, [ayrikAdim(), yeniAdim({ ad: 'İkinci' })]);
        const [adim, ikinci] = (await sureler(rev)).adimlar as [SurelerCevabi['adimlar'][number], SurelerCevabi['adimlar'][number]];
        await olculmusEmir(urun, rev, adim.opNo, makineA);
        const once = (await sureler(rev)).adimlar[0]!;
        const olcumId = once.olcum.islem!.id;
        for (const cerez of [c.operator, c.kalite, c.cam]) assert.equal((await kabulEt(adim.adimId, { tur: 'islem', olcumId }, cerez)).statusCode, 403);
        assert.equal((await kabulEt(ikinci.adimId, { tur: 'islem', olcumId })).statusCode, 422);
        assert.equal((await kabulEt(adim.adimId, { tur: 'hazirlik', olcumId })).statusCode, 422);
        assert.equal((await kabulEt(adim.adimId, { tur: 'islem', olcumId, makineId: makineB })).statusCode, 422);
        assert.equal((await kabulEt(adim.adimId, { tur: 'islem', olcumId: 2_147_483_000 })).statusCode, 404);
        assert.equal((await kabulEt(2_147_483_000, { tur: 'islem', olcumId })).statusCode, 404);
        const bos = await yaz(adim.adimId, { tur: 'degisim', sureDk: null });
        assert.equal(bos.statusCode, 200, bos.body);
        const bosId = bos.json<SurelerCevabi>().adimlar[0]!.sonKayit.degisim!;
        assert.equal((await kabulEt(adim.adimId, { tur: 'degisim', olcumId: bosId, okunanId: bosId })).statusCode, 422);
        const kimlik = randomUUID();
        assert.equal((await kabulEt(adim.adimId, { tur: 'islem', olcumId, okunanId: once.sonKayit.islem }, c.planlama, kimlik)).statusCode, 200);
        assert.equal((await kabulEt(adim.adimId, { tur: 'islem', olcumId, okunanId: once.sonKayit.islem }, c.planlama, kimlik)).statusCode, 200);
        const adet = await vt().tx((db) => db.tek<{ kabul: number; taslak: number }>(
          `SELECT (SELECT count(*)::int FROM rota_gerceklesen_sure WHERE malzeme_id = $1 AND kaynak = 'kabul') AS kabul,
                  (SELECT count(*)::int FROM rota_revizyonu WHERE malzeme_id = $1 AND durum = 'taslak') AS taslak`, [urun],
        ));
        assert.deepEqual(adet, { kabul: 1, taslak: 1 });
        assert.equal((await kabulEt(adim.adimId, { tur: 'islem', olcumId, okunanId: null })).statusCode, 409, 'arada yazılmış satır varken eski okunanla kabul edilmez');
      });
    });

    test('RT-75, sürüm, yetki ve tekrar: sıfır işlem, eski okunan satır, rota.yaz olmayan kişi ve fason adım reddedilir; yinelenen istek tek satır yazar', async () => {
      const urun = await mamulAc();
      const rev = await yururlugeAlinmisRota(urun, [yeniAdim()]);
      const adim = (await sureler(rev)).adimlar[0]!;
      const sifir = await yaz(adim.adimId, { tur: 'islem', sureDk: 0 });
      assert.equal(sifir.statusCode, 400, sifir.body);
      for (const cerez of [c.operator, c.kalite, c.cam]) assert.equal((await yaz(adim.adimId, { tur: 'islem', sureDk: 1 }, cerez)).statusCode, 403);
      const kimlik = randomUUID();
      assert.equal((await yaz(adim.adimId, { tur: 'degisim', sureDk: 0.3 }, c.planlama, kimlik)).statusCode, 200);
      assert.equal((await yaz(adim.adimId, { tur: 'degisim', sureDk: 0.3 }, c.planlama, kimlik)).statusCode, 200);
      const satir = await vt().tx((db) => db.tek<{ adet: number }>(
        "SELECT count(*)::int AS adet FROM rota_gerceklesen_sure WHERE malzeme_id = $1 AND tur = 'degisim'", [urun],
      ));
      assert.equal(satir?.adet, 1);
      // Başkası yazdıktan sonra eski okunan satırla yazma reddedilir.
      const eski = await yaz(adim.adimId, { tur: 'degisim', sureDk: 0.2, okunanId: null });
      assert.equal(eski.statusCode, 409, eski.body);
      assert.equal((await yaz(2_147_483_000, { tur: 'islem', sureDk: 1 })).statusCode, 404);
      assert.equal((await yaz(adim.adimId, { tur: 'hazirlik', sureDk: 5, makineId: 2_147_483_000 })).statusCode, 409);
      // Defter değişmez: düzeltme yeni satırdır.
      await assert.rejects(vt().tx((db) => db.sorgu('UPDATE rota_gerceklesen_sure SET sure_dk = 1 WHERE malzeme_id = $1', [urun])));
      const firma = (await tamam<{ firma: { id: number } }>(c.yonetici, 'POST', '/musteri-tedarikci/firmalar/ekle', { ad: `Deneme fasoncu ${++sayac}`, tur: 'tedarikci', fason: true })).firma;
      const fUrun = await mamulAc();
      const fRev = await yururlugeAlinmisRota(fUrun, [yeniAdim({ kaynak: { tur: 'fason', id: firma.id }, ayarSuresiDk: null, birimSureDk: null, terminGun: 5 })]);
      const fAdim = (await sureler(fRev)).adimlar[0]!;
      assert.equal(fAdim.fason, true);
      assert.equal((await yaz(fAdim.adimId, { tur: 'islem', sureDk: 1 })).statusCode, 422);
    });
  });

  // 3438 a: rota kartın kendi rotasıdır; kart ailesinde eskiye düştüyse emir gerekçeyle açılır, gerekçe uretim-emirleri'ne aktarılır.
  test('3438 a: eski revizyon kartının rotasından emir gerekçesiz açılmaz; gerekçe emre geçer', async () => {
    const urun = await mamulAc();
    const id = await yururlugeAlinmisRota(urun, [yeniAdim()]);
    const r2 = await mamulAc();
    await ortam!.sahip.sorgu("UPDATE malzeme_katalog_karti SET rev_durumu = 'eski' WHERE no = $1", [urun]);
    await ortam!.sahip.sorgu("UPDATE malzeme_katalog_karti SET ana_kart_no = $1, alt_tur = 'revizyon', alt_etiket = 'R02', rev_durumu = 'yururlukte' WHERE no = $2", [urun, r2]);
    const govde = { projeId: denemeProjeId, adet: 2, teslim: null, taslak: true };
    const ret = await istek(c.planlama, 'POST', `/rota/revizyonlar/${id}/emre-kopyala`, govde);
    assert.equal(ret.statusCode, 400, ret.body);
    assert.match(ret.body, /yürürlükteki revizyon değil/);
    const k = await tamam<{ uretimEmriId: number }>(c.planlama, 'POST', `/rota/revizyonlar/${id}/emre-kopyala`, { ...govde, eskiRevizyonGerekcesi: 'Müşteri R01 istedi' });
    const g = await vt().tx((db) => db.tek<{ g: string | null }>('SELECT eski_revizyon_gerekcesi AS g FROM uretim_emri WHERE id = $1', [k.uretimEmriId]));
    assert.equal(g?.g, 'Müşteri R01 istedi');
  });

  test('3814 a: çevrimde parça adımda saklanır, göndermeyen kayıt korur, sınır dışı reddedilir; birim süre parça başı kalır ve emre kopyalanır', async () => {
    const urun = await mamulAc();
    const ac = await taslakAc(urun);
    assert.equal(ac.statusCode, 200, ac.body);
    const { id } = ac.json<KomutCevabi>();
    const k1 = await kaydet(id, 1, [yeniAdim({ cevrimdeParca: 4, birimSureDk: 5.5 }), yeniAdim()]);
    assert.equal(k1.statusCode, 200, k1.body);
    const a1 = await ayrinti(id);
    assert.deepEqual(a1.adimlar.map((a) => [a.cevrimdeParca, a.birimSureDk === null ? null : Number(a.birimSureDk)]), [[4, 5.5], [1, 2]], 'yeni adım 1; birim süre bölünmez');
    // Alanı bilmeyen görünüm (gövdede yok) kayıtlı değeri silmez.
    const k2 = await kaydet(id, k1.json<KomutCevabi>().surum, a1.adimlar.map(govdeye));
    assert.equal(k2.statusCode, 200, k2.body);
    assert.deepEqual((await ayrinti(id)).adimlar.map((a) => a.cevrimdeParca), [4, 1]);
    for (const v of [0, 1001, 1.5]) {
      const r = await kaydet(id, k2.json<KomutCevabi>().surum, [yeniAdim({ cevrimdeParca: v })]);
      assert.equal(r.statusCode, 400, `${String(v)}: ${r.body}`);
    }
    await assert.rejects(vt().tx((db) => db.sorgu('UPDATE rota_adimi SET cevrimde_parca = 0 WHERE revizyon_id = $1', [id])), /rota_adimi_cevrimde_parca/);
    const g = await komut(id, 'onaya-gonder', { surum: k2.json<KomutCevabi>().surum }, c.planlama);
    assert.equal(g.statusCode, 200, g.body);
    const o = await komut(id, 'onayla', { surum: g.json<KomutCevabi>().surum, yururlugeAl: true }, c.mudur);
    assert.equal(o.statusCode, 200, o.body);
    const e = await tamam<{ uretimEmriId: number }>(c.planlama, 'POST', `/rota/revizyonlar/${id}/emre-kopyala`, { projeId: denemeProjeId, adet: 10, teslim: null, taslak: true });
    const isler = await vt().tx((db) => db.sorgu<{ k: number; birim: string }>(
      'SELECT cevrimde_parca AS k, birim_sure_dk::text AS birim FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [e.uretimEmriId]));
    assert.deepEqual(isler.map((x) => [x.k, Number(x.birim)]), [[4, 5.5], [1, 2]]);
    await assert.rejects(vt().tx((db) => db.sorgu('UPDATE uretim_emirleri_is_emri SET cevrimde_parca = 1001 WHERE uretim_emri_id = $1', [e.uretimEmriId])), /uretim_emirleri_is_emri_cevrimde_parca/);
  });
  // 4366 a: adımdan sonraki, adetten bağımsız bekleme saklanır; göndermeyen ekran korur, açık null siler, sınır dışı reddedilir,
  // yeni revizyona geçer. Yetkisiz kayıt reddedilir. Revizyon farkı kurallar.test.ts'te.
  test('4366 a: bekleme (dk) adımda saklanır, göndermeyen korur, null siler, sınır dışı 400, yetkisiz 403, yeni revizyona geçer', async () => {
    const urun = await mamulAc();
    const { id } = (await taslakAc(urun)).json<KomutCevabi>();
    const k1 = await kaydet(id, 1, [yeniAdim({ beklemeDk: 360 }), yeniAdim()]);
    assert.equal(k1.statusCode, 200, k1.body);
    const a1 = await ayrinti(id);
    assert.deepEqual(a1.adimlar.map((a) => (a.beklemeDk === null ? null : Number(a.beklemeDk))), [360, null], 'yeni adım beklemesiz');
    // Alanı göndermeyen görünüm kayıtlı beklemeyi silmez.
    const k2 = await kaydet(id, k1.json<KomutCevabi>().surum, a1.adimlar.map(govdeye));
    assert.equal(k2.statusCode, 200, k2.body);
    assert.deepEqual((await ayrinti(id)).adimlar.map((a) => (a.beklemeDk === null ? null : Number(a.beklemeDk))), [360, null]);
    for (const v of [0, -5, 100_000]) {
      const r = await kaydet(id, k2.json<KomutCevabi>().surum, [yeniAdim({ beklemeDk: v })]);
      assert.equal(r.statusCode, 400, `${String(v)}: ${r.body}`);
    }
    await assert.rejects(vt().tx((db) => db.sorgu('UPDATE rota_adimi SET bekleme_dk = 0 WHERE revizyon_id = $1', [id])), /rota_adimi_bekleme/);
    assert.equal((await kaydet(id, k2.json<KomutCevabi>().surum, a1.adimlar.map(govdeye), c.operator)).statusCode, 403, 'yetkisiz');
    // Açık null siler; ondalık dakika (1,5 sa = 90 dk; 0,075 sa = 4,5 dk) olduğu gibi saklanır.
    const a2 = await ayrinti(id);
    const k3 = await kaydet(id, k2.json<KomutCevabi>().surum, a2.adimlar.map((x, i) => ({ ...govdeye(x), beklemeDk: i === 0 ? null : 4.5 })));
    assert.equal(k3.statusCode, 200, k3.body);
    assert.deepEqual((await ayrinti(id)).adimlar.map((a) => (a.beklemeDk === null ? null : Number(a.beklemeDk))), [null, 4.5]);
    const g = await komut(id, 'onaya-gonder', { surum: k3.json<KomutCevabi>().surum }, c.planlama);
    assert.equal(g.statusCode, 200, g.body);
    assert.equal((await komut(id, 'onayla', { surum: g.json<KomutCevabi>().surum, yururlugeAl: true }, c.mudur)).statusCode, 200);
    // Yeni revizyon beklemeyi taşır ve değiştirilebilir.
    const b = (await taslakAc(urun, { tur: 'revizyon', revizyonId: id })).json<KomutCevabi>().id;
    const ab = await ayrinti(b);
    assert.deepEqual(ab.adimlar.map((a) => (a.beklemeDk === null ? null : Number(a.beklemeDk))), [null, 4.5]);
    const k4 = await kaydet(b, ab.revizyon.surum, ab.adimlar.map((x, i) => ({ ...govdeye(x), ...(i === 1 ? { beklemeDk: 120 } : {}) })));
    assert.equal(k4.statusCode, 200, k4.body);
    assert.deepEqual((await ayrinti(b)).adimlar.map((a) => (a.beklemeDk === null ? null : Number(a.beklemeDk))), [null, 120]);
    // 4366 D2b: emre kopya beklemeyi iş emri adımına taşır (plan oradan okur); emirdeki kısıt rotadakiyle aynıdır.
    const e = await tamam<{ uretimEmriId: number }>(c.planlama, 'POST', `/rota/revizyonlar/${id}/emre-kopyala`, { projeId: denemeProjeId, adet: 10, teslim: null, taslak: true });
    const isler = await vt().tx((db) => db.sorgu<{ b: string | null }>(
      'SELECT bekleme_dk::text AS b FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [e.uretimEmriId]));
    assert.deepEqual(isler.map((x) => (x.b === null ? null : Number(x.b))), [null, 4.5]);
    await assert.rejects(vt().tx((db) => db.sorgu('UPDATE uretim_emirleri_is_emri SET bekleme_dk = 0 WHERE uretim_emri_id = $1', [e.uretimEmriId])), /uretim_emirleri_is_emri_bekleme/);
  });
});
