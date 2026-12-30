import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { adimliListeCevabi, type AdimliListeCevabi, type PartilereDagitCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import {
  acikEmir, acikEmirler, acikIsEmirleri, dokunulmamisEmirIdleri, emirBaslat, emirBitir, emirDevam, emirDilimi, emirlerinMalzemeIhtiyaci, emirSayim, fasonIsEmirleri,
  makineDevral, malzemelerinAcikEmirleri, planlanacakIsEmirleri, projeninIsEmirleri, smartesHareketi, smartesSayimi, talepEmirSecenekleri, uretimEmriAc,
} from './disari.ts';
import { acikTalepler, adimDurumu, adimMatrisi } from './adim-durumu.ts';
import { adimTedarikCozucusu, type EmirTedarikSatiri } from './disari.ts';
import type { IsEmriGirdisi } from './disari.ts';
import { istasyondaEmirAra } from './arama/sorgular.ts';
import { elleHareketGir, elleHareketSecenekleri } from './elle-hareket.ts';
import { gecmisGir } from './gecmis-giris.ts';
import { hataliKaydet } from './hatali-parca.ts';
import { emrinHazirlikGorevleriniAc, hazirlikMatrisi, projeninHazirlikHedefleri } from './hazirlik-gorevi.ts';
import { PARTI_BOL_KAPALI, UST_KAYIT_ISLEM } from './kurallar.ts';
import { emirAyrintisi, emirBeklet, izlemeListesi } from './servis.ts';
import * as s from './sorgular.ts';
import { eskiPartiBol } from './test-eski-parti.ts';

// 4282 D3: partilere dağıtılmış ana emir (üst kayıt) üretmez. Açık emir okumaları onu dışarıda bırakır, partilerini verir; üretim yazan her
// komut onu tek yerde reddeder (Risk p2); malzeme ihtiyacı ve iş yükü dağıtımdan önce ve sonra aynıdır (Risk p1). Veriler uydurmadır.
const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T }
interface Satir { id: number; ust: number | null; no: string; adet: number; ustKayit: boolean; durum: string; surum: number }

describe('4282 üst kayıt: tüketiciler ve üretim komutları (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let projeId = 0;
  let tipId = 0;
  let urunNo = 0;
  let rev = 0;
  let hammaddeNo = 0;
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

  async function istek<T = unknown>(ad: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown, kimlik: string = randomUUID()): Promise<Cevap<T>> {
    const basliklar: Record<string, string> = { cookie: cerezler.get(ad) ?? '', [ISTEK_KIMLIGI_BASLIGI]: kimlik };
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

  async function makine(): Promise<number> {
    sayac += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`UKM${sayac}`, 'Deneme Merkezi']);
    const ist = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) VALUES ($1, $2, $3, 'talasli') RETURNING id", [`UKI${sayac}`, `Deneme İstasyonu ${sayac}`, im?.id]))!.id;
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi ON CONFLICT DO NOTHING', [ist]);
    return (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`UKMK${sayac}`, 'Tezgah', ist]))!.id;
  }

  const adim = (sira: number, m: number): IsEmriGirdisi => ({
    sira, opNo: sira * 10, ad: `Adım ${sira}`, operasyonTipiId: tipId, kaynak: { tur: 'makine', id: m },
    ayarSuresiDk: '10', birimSureDk: '1.5', terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
  });
  const ac = async (adet: number, adimSayisi = 1): Promise<number> => {
    const makineler: number[] = [];
    for (let i = 0; i < adimSayisi; i += 1) makineler.push(await makine());
    const r = await tx((db) => uretimEmriAc(db, kim('planlama'), {
      malzemeNo: urunNo, adet, teslim: '2031-06-30', kaynakRotaRevizyonId: rev, projeId,
      isEmirleri: makineler.map((m, i) => ({ ...adim(i + 1, m), bilesenler: [{ malzemeNo: hammaddeNo, miktar: '0.333', fireYuzde: '0' }] })),
    }));
    return r.uretimEmriId;
  };
  const istasyonu = async (id: number, sira: number): Promise<number> =>
    (await o().sahip.tek<{ ist: number }>('SELECT istasyon_id AS ist FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND sira = $2', [id, sira]))!.ist;
  const ilkAdim = async (id: number): Promise<number> =>
    (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira LIMIT 1', [id]))!.id;
  const ustKayitAc = async (adet = 100): Promise<{ id: number; no: string; altlar: number[] }> => {
    const id = await ac(adet, 2);
    const c = await dagit(id, [adet / 2, adet / 2]);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const ana = await satir(id);
    assert.equal(ana.ustKayit, true);
    return { id, no: ana.no, altlar: c.govde.altEmirIdleri };
  };
  const reddi = (e: unknown): boolean => e instanceof Error && e.message === UST_KAYIT_ISLEM;
  const op = (): Kullanici => kim('operator');
  const satir = async (id: number): Promise<Satir> => (await o().sahip.tek<Satir>(
    `SELECT id, ust_emir_id AS ust, emir_no AS no, adet, ust_kayit AS "ustKayit", durum, surum FROM uretim_emri WHERE id = $1`, [id]))!;
  const dagit = async (id: number, adetler: readonly number[], ad = 'planlama', kimlik?: string): Promise<Cevap<PartilereDagitCevabi & { mesaj?: string }>> =>
    istek(ad, 'POST', `/adimli-emirler/${id}/partilere-dagit`, { surum: (await satir(id)).surum, partiler: adetler.map((adet) => ({ adet })) }, kimlik);

  before(async () => {
    ortam = await testVeritabaniKur('uretim_ust_kayit');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    projeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('UE.USTK', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    await kisiEkle('planlama', 'planlama_proje');
    await kisiEkle('operator', 'operator');
    const giris = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: PAROLA } });
    cerezler.set('yonetici', String(giris.headers['set-cookie']).split(';')[0] ?? '');
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('UK-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('UK-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    urunNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('uk-dnm-1', 'mamul', 'UK-DNM-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'uk-dnm-1', com: { ad: 'Deneme mamul' } }), yoneticiId]))!.no;
    hammaddeNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('uk-dnm-2', 'hammadde', 'UK-DNM-', 2, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'uk-dnm-2', com: { ad: 'Deneme hammadde', birim: 'kg' } }), yoneticiId]))!.no;
    rev = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id",
      [urunNo, yoneticiId]))!.id;
  });
  after(async () => {
    await ortam?.kaldir();
  });

  test('açık emir okumaları üst kaydı vermez, partilerini verir: terminal listesi, tek emir, izleme, talep, elle giriş, operatör araması, takvim, özet', async () => {
    const id = await ac(100, 2);
    const ozetOnce = await tx((db) => s.ozetGetir(db, yoneticiId, []));
    assert.ok((await tx((db) => acikEmirler(db))).some((e) => e.id === id), 'dağıtımdan önce ana emir istasyonunda açık emirdir');
    assert.notEqual(await tx((db) => acikEmir(db, id)), null);
    const c = await dagit(id, [50, 50]);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const no = (await satir(id)).no;
    const partiler = [...c.govde.altEmirIdleri].sort((a, b) => a - b);
    const ozetSonra = await tx((db) => s.ozetGetir(db, yoneticiId, []));
    const idler = <T extends { id: number }>(l: readonly T[]): number[] => l.map((e) => e.id).filter((e) => e === id || partiler.includes(e)).sort((a, b) => a - b);
    assert.deepEqual(idler(await tx((db) => acikEmirler(db))), partiler, 'acikEmirler (Arkon paketi, takımhane, stok panosu, kalite, atölye, markalama, toplantı, plan)');
    assert.equal(await tx((db) => acikEmir(db, id)), null, 'acikEmir tek okuması');
    assert.notEqual(await tx((db) => acikEmir(db, partiler[0]!)), null, 'partinin tek okuması: bölünen adımın ataması partiye geçer');
    assert.deepEqual(idler((await tx((db) => izlemeListesi(db, undefined, true))).emirler), partiler, 'izleme listesi (atölye, fabrika haritası)');
    assert.deepEqual(idler(await tx((db) => talepEmirSecenekleri(db))), partiler, 'satın alma talebinin emir seçenekleri');
    assert.deepEqual(idler((await tx((db) => elleHareketSecenekleri(db))).emirler), partiler, 'elle giriş seçenekleri');
    const ist = await istasyonu(id, 2);
    assert.deepEqual(idler(await tx((db) => istasyondaEmirAra(db, no, ist, 20, []))), partiler, 'operatörün istasyonda araması');
    assert.deepEqual(idler(await tx((db) => s.takvimEmirSatirlari(db, '2031-06-01', '2031-07-31'))), partiler, 'akış takvimi');
    assert.equal(ozetSonra.acik - ozetOnce.acik, 1, 'özet: iki parti açık sayılır, üst kayıt düşer');
  });

  test('terminal (Arkon) paketi: üst kaydın adımlarının paketi listeden çıkar, partilerin adımları paket olur', async () => {
    const id = await ac(10, 1);
    type Paket = { govde: { tmi?: { isEmriId?: number } } };
    const paketler = async (): Promise<number[]> => {
      const c = await istek<{ belgeler: Paket[] }>('yonetici', 'GET', '/arkon/belgeler/pkgs');
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return c.govde.belgeler.flatMap((b) => (b.govde.tmi?.isEmriId === undefined ? [] : [b.govde.tmi.isEmriId]));
    };
    const ustAdimi = await ilkAdim(id);
    assert.ok((await paketler()).includes(ustAdimi), 'dağıtımdan önce emrin adımı paket');
    const c = await dagit(id, [6, 4]);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const sonra = await paketler();
    assert.equal(sonra.includes(ustAdimi), false, 'üst kaydın adımı paket değil');
    for (const x of c.govde.altEmirIdleri) assert.ok(sonra.includes(await ilkAdim(x)), `parti ${String(x)} adımı paket`);
  });

  // 4282 Ekran: üst kaydın görünen durumu partilerinden türer (veride 'planli' kalır); Reçete ve Rota emir dilimi bunu rozetler.
  test('emir diliminde üst kayıt partisi başlayınca "basladi", hiçbiri başlamamışken "planli" görünür; veride planlı kalır', async () => {
    const { id, altlar } = await ustKayitAc(10);
    const gorunen = async (): Promise<{ durum: string; ustKayit: boolean } | undefined> =>
      (await tx((db) => emirDilimi(db))).find((e) => e.id === id);
    const once = await gorunen();
    assert.deepEqual([once?.durum, once?.ustKayit], ['planli', true]);
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = now() WHERE id = $1", [await ilkAdim(altlar[0]!)]);
    assert.equal((await gorunen())?.durum, 'basladi', 'bir partisi başlamış üst kayıt');
    assert.equal((await satir(id)).durum, 'planli', 'veride durum yazılmaz');
    // Durum saklanmadığı için partinin adımı yeniden beklemeye dönünce görünen durum da döner.
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'bekliyor', baslama = NULL WHERE id = $1", [await ilkAdim(altlar[0]!)]);
    assert.equal((await gorunen())?.durum, 'planli');
  });

  // 4282 D7: üretim emri sayfası (GET /uretim-emirleri/:id) üst kaydı bildirir; durumu emir dilimiyle aynı kuralla partilerinden türer.
  test('emir ayrıntısı üst kaydı ustKayit ile verir; partisi başlayınca durum "basladi", öbür emirde alan false', async () => {
    const { id, altlar } = await ustKayitAc(10);
    const ayrinti = async (x: number) => (await tx((db) => emirAyrintisi(db, x))).emir;
    assert.deepEqual([(await ayrinti(id)).ustKayit, (await ayrinti(id)).durum], [true, 'planli']);
    assert.equal((await ayrinti(altlar[0]!)).ustKayit, false);
    assert.deepEqual((await tx((db) => emirAyrintisi(db, id))).partiOzeti, { parti: 2, adet: 10 });
    assert.equal((await tx((db) => emirAyrintisi(db, altlar[0]!))).partiOzeti, null);
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = now() WHERE id = $1", [await ilkAdim(altlar[0]!)]);
    assert.equal((await ayrinti(id)).durum, 'basladi');
    const http = await istek<{ emir: { ustKayit?: boolean; durum: string } }>('yonetici', 'GET', `/uretim-emirleri/${id}`);
    assert.deepEqual([http.durum, http.govde.emir.ustKayit, http.govde.emir.durum], [200, true, 'basladi'], 'şema alanı geçirir');
  });

  // 4384: proje sayfası ve malzeme Üretim sekmesi listeyi bu uçtan okur; üst kayıt "0 adetli" sıradan emirden ayrılır.
  test('emir listesi (GET /adimli-emirler) üst kaydı ustKayit ve partiOzeti ile verir; partiler parti.ustEmirId ile bağlıdır; öbür emirde alanlar false/null', async () => {
    const { id, altlar } = await ustKayitAc(100);
    const duz = await ac(7, 1);
    const oku = async (sorgu: string) => {
      const c = await istek<AdimliListeCevabi>('planlama', 'GET', `/adimli-emirler${sorgu}`);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      adimliListeCevabi.parse(c.govde);
      return new Map(c.govde.emirler.map((e) => [e.id, e]));
    };
    for (const sorgu of [`?projeId=${String(projeId)}`, `?malzemeNo=${String(urunNo)}`, `?malzemeNo=${String(urunNo)}&kapsam=hepsi`, '']) {
      const l = await oku(sorgu);
      const ust = l.get(id)!;
      assert.deepEqual([ust.adet, ust.ustKayit, ust.partiOzeti], [0, true, { parti: 2, adet: 100 }], sorgu);
      for (const p of altlar) assert.deepEqual([l.get(p)!.ustKayit, l.get(p)!.partiOzeti, l.get(p)!.parti?.ustEmirId, l.get(p)!.adet], [false, null, id, 50], sorgu);
      assert.deepEqual([l.get(duz)!.ustKayit, l.get(duz)!.partiOzeti], [false, null], sorgu);
    }
    // İptal edilen parti özetten düşer.
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [altlar[1]!]);
    assert.deepEqual((await oku(`?projeId=${String(projeId)}`)).get(id)!.partiOzeti, { parti: 1, adet: 50 });
  });

  test('beklemedeki emir dağıtılınca bekletme uyarısı üst kayıttan gelmez', async () => {
    const id = await ac(10, 2);
    await tx((db) => emirBeklet(db, yoneticiId, id, { neden: 'malzeme' }));
    assert.equal((await tx((db) => s.acikBekletmeOlaylari(db, [id]))).length, 1, 'dağıtımdan önce uyarı gelir');
    const c = await dagit(id, [4, 6]);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(await tx((db) => s.acikBekletmeOlaylari(db, [id])), []);
  });

  test('Risk p2: üretim yazan her komut üst kayıtta 409 ile reddedilir (tek yerde); partide aynı komut çalışır', async () => {
    const { id, altlar: [x1] } = await ustKayitAc(20);
    const adimId = await ilkAdim(id);
    const an = (await o().sahip.tek<{ an: string }>('SELECT now()::text AS an'))!.an;
    const komutlar: [string, (db: Db) => Promise<unknown>][] = [
      ['başlat', (db) => emirBaslat(db, op(), id)],
      ['devam', (db) => emirDevam(db, op(), id)],
      ['devral', (db) => makineDevral(db, op(), id, 1)],
      ['sayım', (db) => emirSayim(db, op(), id, { tur: 'saglam', adet: 1 })],
      ['hurda', (db) => emirSayim(db, op(), id, { tur: 'hurda', adet: 1 })],
      ['bitir', (db) => emirBitir(db, op(), id)],
      ['hatalı parça', (db) => hataliKaydet(db, op().id, id, { isEmriId: adimId, adet: 1, hurdaNedeniKodu: 'X' } as never)],
      ['elle giriş', (db) => elleHareketGir(db, kim('planlama'), id, { isEmriId: adimId } as never)],
      ['geçmiş giriş', (db) => gecmisGir(db, kim('planlama'), id, { surum: 0, adimlar: [] } as never)],
      ['SmartES sayım', (db) => smartesSayimi(db, yoneticiId, id, { tur: 'saglam', adet: 1 }, { onayKimligi: 942001, isEmriId: adimId })],
      ['SmartES hareket', (db) => smartesHareketi(db, op().id, id, adimId, { tur: 'baslat', an }, 942002)],
    ];
    for (const [ad, komut] of komutlar) await assert.rejects(tx(komut), reddi, ad);
    const parti = await tx((db) => emirBaslat(db, op(), x1!));
    assert.equal(parti.emir.id, x1, 'parti başlar');
  });

  test('Risk p1: malzeme ihtiyacı ve planlanacak iş yükü dağıtımdan önce ve sonra aynıdır', async () => {
    const id = await ac(99, 2);
    const ihtiyac = async (idler: readonly number[]): Promise<number> =>
      [...(await tx((db) => emirlerinMalzemeIhtiyaci(db, idler))).values()].flatMap((l) => l ?? []).reduce((t, m) => t + Number(m.brut), 0);
    const yuk = async (idler: readonly number[]): Promise<number> =>
      (await tx((db) => planlanacakIsEmirleri(db, { taslakDahil: true }))).filter((r) => idler.includes(r.uretimEmriId)).reduce((t, r) => t + r.adet, 0);
    const ihtiyacOnce = await ihtiyac([id]);
    const yukOnce = await yuk([id]);
    assert.ok(ihtiyacOnce > 0 && yukOnce > 0);
    const c = await dagit(id, [33, 33, 33]);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const hepsi = [id, ...c.govde.altEmirIdleri];
    assert.equal((await ihtiyac(hepsi)).toFixed(3), ihtiyacOnce.toFixed(3), 'malzeme ihtiyacı (plan, MRP, stok panosu)');
    assert.equal(await yuk(hepsi), yukOnce, 'iş yükü (Kokpit, plan motoru)');
    assert.equal(await ihtiyac([id]), 0, 'üst kaydın ihtiyacı kalmaz');
  });

  test('4391: iş yaratan listeler üst kaydı vermez, partilerini verir: fason, proje iş emirleri, değişiklik etkisi, adım matrisi, refakat kartı', async () => {
    const id = await ac(40, 2);
    // İkinci adım fason: dağıtımda partilere kopyalanır, üst kayıtta sonsuza dek bekler.
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET fason_firmasiz = true, makine_id = NULL, kisi_id = NULL, istasyon_id = NULL, ayar_suresi_dk = NULL, birim_sure_dk = NULL WHERE uretim_emri_id = $1 AND sira = 2', [id]);
    const c = await dagit(id, [15, 25]);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const partiler = [...c.govde.altEmirIdleri].sort((a, b) => a - b);
    const ilgili = (l: readonly number[]): number[] => [...new Set(l.filter((e) => e === id || partiler.includes(e)))].sort((a, b) => a - b);
    assert.deepEqual(ilgili((await tx((db) => fasonIsEmirleri(db))).map((f) => f.uretimEmriId)), partiler, 'madde 1: fason iş emri listesi');
    assert.deepEqual(ilgili((await tx((db) => malzemelerinAcikEmirleri(db, [urunNo]))).map((e) => e.id)), partiler, 'madde 9: değişiklik etkisi');
    const matris = async (istenen: readonly number[] | null): Promise<number[]> => ilgili((await tx((db) => adimMatrisi(db, kim('planlama'), istenen))).emirler.map((e) => e.emirId));
    assert.deepEqual(await matris(null), partiler, 'madde 10: adım matrisi');
    assert.deepEqual((await istek('planlama', 'GET', `/adimli-emirler/${id}/refakat-karti`)).durum, 409, 'refakat kartı üst kayıtta basılmaz');
    assert.equal((await istek('planlama', 'GET', `/adimli-emirler/${partiler[0]!}/refakat-karti`)).durum, 200, 'partide basılır');

    // Madde 6: üst kaydın hiç çalışmayacak adımları proje iş emirlerinde yok; dağıtımdan önce bitmiş adımı (gerçek iş, maliyet) kalır.
    const isler = async (): Promise<[number, number][]> =>
      (await tx((db) => projeninIsEmirleri(db, projeId))).filter((i) => i.uretimEmriId === id || partiler.includes(i.uretimEmriId)).map((i) => [i.uretimEmriId, i.opNo]);
    const partiAdimlari = (await isler()).filter(([e]) => e !== id);
    assert.deepEqual((await isler()).filter(([e]) => e === id), [], 'bitmemiş adımlar düşer');
    assert.ok(partiAdimlari.length > 0 && partiler.every((p) => partiAdimlari.some(([e]) => e === p)), 'partilerin adımları kalır');
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now(), bitis = now(), saglam_adet = 40 WHERE uretim_emri_id = $1 AND sira = 1", [id]);
    assert.deepEqual((await isler()).filter(([e]) => e === id), [[id, 10]], 'biten adım kalır');

    // Risk 4391 k1: sipariş iptali bağı (kablolama/siparisler.ts) emirleri projenin iş emirlerinden toplar; bitmiş adımı olmayan üst kayıt
    // düşse de partileri listededir ve dokunulmamış (siparişten açılmış taslak) olmadıkları için iptali kilitler.
    await tx((db) => emirBaslat(db, op(), partiler[0]!));
    assert.deepEqual([...new Set(partiAdimlari.map(([e]) => e))].sort((a, b) => a - b), partiler, 'partiler bağın emir listesinde');
    assert.deepEqual([...(await tx((db) => dokunulmamisEmirIdleri(db, partiler)))], [], 'partiler iptali kilitler');

    // Kapanan üst kayıt biten listesinde de satır olmaz.
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'bitti', istasyon_id = NULL, baslama = now(), bitis = now(), saglam_adet = 0 WHERE id = $1", [id]);
    assert.ok(!(await matris([id, ...partiler])).includes(id), 'madde 10: biten matriste üst kayıt yok');
  });

  test('4391 madde 3: partinin adım durumu üst kayda bağlı hammadde talebini ve aynı OP\'li fason siparişini de gösterir; iptal uyarısı (kilit tarafı) üst kaydı okumaz', async () => {
    const { id, altlar: [p1] } = await ustKayitAc(20);
    const ustAdimlari = await o().sahip.sorgu<{ id: number; op: number }>('SELECT id, op_no AS op FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [id]);
    const ust20 = ustAdimlari.find((a) => a.op === 20)!.id;
    const baska = await ac(5, 1);
    const satirlar: EmirTedarikSatiri[] = [
      { uretimEmriId: id, isEmriId: null, malzemeNo: hammaddeNo, asama: 'talep', talepNo: 'ST-2099-101', siparisNo: null, termin: null },
      { uretimEmriId: null, isEmriId: ust20, malzemeNo: null, asama: 'siparis', talepNo: 'ST-2099-102', siparisNo: 'SP-2099-102', termin: '2099-04-01' },
      { uretimEmriId: baska, isEmriId: null, malzemeNo: hammaddeNo, asama: 'talep', talepNo: 'ST-2099-103', siparisNo: null, termin: null },
    ];
    const istenen = (emirler: readonly number[], isEmirleri: readonly number[]) =>
      satirlar.filter((r) => (r.uretimEmriId !== null && emirler.includes(r.uretimEmriId)) || (r.isEmriId !== null && isEmirleri.includes(r.isEmriId)));
    const onceki = adimTedarikCozucusu(async (_db, emirler, isEmirleri) => istenen(emirler, isEmirleri));
    try {
      const d = await tx((db) => adimDurumu(db, p1!));
      assert.deepEqual(d.adimlar.map((a) => [a.opNo, a.tedarik.map((x) => [x.talepNo, x.fason])]), [
        [10, [['ST-2099-101', false]]],
        [20, [['ST-2099-101', false], ['ST-2099-102', true]]],
      ], 'üst kaydın hammadde talebi girdisi olan adıma, fason siparişi aynı OP\'li adıma; başka emrin talebi yok');
      assert.deepEqual(await tx((db) => acikTalepler(db, [p1!], [])), [], 'iptal penceresi uyarısı yalnız partinin kendi bağını okur');
    } finally {
      adimTedarikCozucusu(onceki);
    }
  });

  test('4391 madde 4: dağıtımda üst kaydın açık hazırlık görevleri partilere OP eşiyle kopyalanır, üst kayıtta gerekçeli kapanır; eşsiz adımın görevi açık kalır', async () => {
    const id = await ac(30, 3);
    const adimlar = await o().sahip.sorgu<{ id: number; op: number }>('SELECT id, op_no AS op FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira', [id]);
    const adimId = (op: number): number => adimlar.find((a) => a.op === op)!.id;
    // İlk adım dağıtımdan önce biter: bölünen adım OP 20, partilerde OP 10 yok.
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now(), bitis = now(), saglam_adet = 30 WHERE id = $1", [adimId(10)]);
    const gorev = async (madde: string, isEmriId: number | null, durum = 'yapilacak'): Promise<number> => (await o().sahip.tek<{ id: number }>(
      `INSERT INTO projeler_gorev (proje_id, ad, plan_baslangic, plan_bitis, olusturan_id, hazirlik_maddesi, hazirlik_emri_id, hazirlik_is_emri_id, durum, sorumlu_kisi_id,
                                   gercek_baslangic, gercek_bitis, ilerleme)
       VALUES ($1, $2, current_date, current_date + 3, $3, $2, $4, $5, $6, $3, CASE WHEN $6 = 'bitti' THEN current_date END, CASE WHEN $6 = 'bitti' THEN current_date END,
               CASE WHEN $6 = 'bitti' THEN 100 ELSE 0 END) RETURNING id`,
      [projeId, madde, yoneticiId, id, isEmriId, durum]))!.id;
    const emirGenel = await gorev('cizim', null, 'suruyor');
    const op30 = await gorev('aparat', adimId(30));
    const op10 = await gorev('takim', adimId(10));
    const biten = await gorev('olcu', null, 'bitti');
    const adimli = await gorev('cnc', null);
    await o().sahip.sorgu(
      `INSERT INTO projeler_gorev_adimi (gorev_id, sira, ad, hazirlik_is_emri_id, yapildi, yapan_id, an)
       VALUES ($1, 1, 'OP 10', $2, false, NULL, NULL), ($1, 2, 'OP 20', $3, true, $4, now()), ($1, 3, 'OP 30', $5, false, NULL, NULL)`,
      [adimli, adimId(10), adimId(20), yoneticiId, adimId(30)]);
    const c = await dagit(id, [10, 20]);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const partiler = [...c.govde.altEmirIdleri].sort((a, b) => a - b);
    const satirlar = async (emirId: number) => o().sahip.sorgu<{ id: number; madde: string; durum: string; is: number | null; guncelleyen: number | null }>(
      `SELECT id, hazirlik_maddesi AS madde, durum, hazirlik_is_emri_id AS "is", guncelleyen_id AS guncelleyen FROM projeler_gorev WHERE hazirlik_emri_id = $1 ORDER BY hazirlik_maddesi`, [emirId]);
    for (const p of partiler) {
      const op = async (n: number) => (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [p, n]))!.id;
      const kopya = await satirlar(p);
      assert.deepEqual(kopya.map((g) => [g.madde, g.durum, g.is]), [['aparat', 'yapilacak', await op(30)], ['cizim', 'suruyor', null], ['cnc', 'yapilacak', null]], `parti ${String(p)}: eşi olmayan ve biten görev yok`);
      const cnc = kopya.find((g) => g.madde === 'cnc')!.id;
      assert.deepEqual(await o().sahip.sorgu('SELECT sira, ad, yapildi, hazirlik_is_emri_id AS "is" FROM projeler_gorev_adimi WHERE gorev_id = $1 ORDER BY sira', [cnc]),
        [{ sira: 1, ad: 'OP 20', yapildi: true, is: await op(20) }, { sira: 2, ad: 'OP 30', yapildi: false, is: await op(30) }], 'adımlar eşiyle, işaret korunur');
    }
    const planlamaId = kim('planlama').id;
    assert.deepEqual((await satirlar(id)).map((g) => [g.id, g.durum, g.durum === 'iptal' ? g.guncelleyen : null]).sort((a, b) => Number(a[0]) - Number(b[0])), [
      [emirGenel, 'iptal', planlamaId], [op30, 'iptal', planlamaId], [op10, 'yapilacak', null], [biten, 'bitti', null], [adimli, 'iptal', planlamaId],
    ], 'taşınan kapanır (kapatan dağıtan), eşsiz adımın görevi açık kalır (Risk k6), biten yerinde');
    const olay = await o().sahip.tek<{ olay: string; kisi: number; gerekce: string }>('SELECT olay, kisi_id AS kisi, gerekce FROM projeler_gorev_olayi WHERE gorev_id = $1', [emirGenel]);
    const nolar = (await o().sahip.sorgu<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = ANY($1::int[]) ORDER BY id', [partiler])).map((x) => x.no);
    assert.deepEqual(olay, { olay: 'iptal', kisi: planlamaId, gerekce: `Partilere dağıtıldı: ${nolar.join(', ')}` });

    // D4a: üst kayıt matriste yalnız açık görevi kaldıkça satırdır; dağıtım hedefi olmaz, ona görev açılmaz.
    const yon = (await tx((db) => kullaniciYukle(db, yoneticiId)))!;
    const matristekiler = async () => (await tx((db) => hazirlikMatrisi(db, yon, projeId))).emirler.map((e) => e.id).filter((e) => e === id || partiler.includes(e)).sort((a, b) => a - b);
    assert.deepEqual(await matristekiler(), [id, ...partiler], 'eşsiz adımın görevi açıkken üst kayıt satırı görünür');
    await o().sahip.sorgu("UPDATE projeler_gorev SET durum = 'iptal' WHERE id = $1", [op10]);
    assert.deepEqual(await matristekiler(), partiler, 'açık görevi kalmayan üst kayıt matriste satır değil');
    const hedefler = (await tx((db) => projeninHazirlikHedefleri(db, projeId))).hedefler.map((h) => h.hedef.emriId);
    assert.ok(!hedefler.includes(id) && partiler.every((p) => hedefler.includes(p)), 'dağıtım hedefi partiler');
    await assert.rejects(tx((db) => emrinHazirlikGorevleriniAc(db, yoneticiId, id, projeId, null)), { message: UST_KAYIT_ISLEM }, 'üst kayda hazırlık görevi açılmaz');

    // Parti iptali kopyalarını kapatır (bugünkü emir iptali bağı).
    const ip = await istek('planlama', 'POST', `/adimli-emirler/${partiler[0]!}/iptal`, { surum: (await satir(partiler[0]!)).surum });
    assert.equal(ip.durum, 200, JSON.stringify(ip.govde));
    assert.deepEqual((await satirlar(partiler[0]!)).map((g) => g.durum), ['iptal', 'iptal', 'iptal']);
  });

  test('4391 madde 4: kısmi dağıtımda (ana emirde adet kalır, üst kayıt olmaz) hazırlık görevi taşınmaz', async () => {
    const id = await ac(10, 2);
    const gorevId = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO projeler_gorev (proje_id, ad, plan_baslangic, plan_bitis, olusturan_id, hazirlik_maddesi, hazirlik_emri_id)
       VALUES ($1, 'ORN-kismi', current_date, current_date, $2, 'cizim', $3) RETURNING id`, [projeId, yoneticiId, id]))!.id;
    await tx((db) => emirBaslat(db, op(), id));
    await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: 3 }));
    const c = await dagit(id, [3, 4]);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal((await satir(id)).ustKayit, false, 'çalışan adımda sayım varken ana emir üst kayıt olmaz');
    assert.deepEqual(await o().sahip.sorgu('SELECT id, durum FROM projeler_gorev WHERE hazirlik_emri_id = ANY($1::int[])', [[id, ...c.govde.altEmirIdleri]]),
      [{ id: gorevId, durum: 'yapilacak' }], 'görev ana emirde kalır, partiye kopya yok');
  });

  test('4391 madde 4: hazırlık görevi taşınamazsa dağıtım bütünüyle geri alınır (aynı işlem)', async () => {
    const id = await ac(10, 2);
    await o().sahip.sorgu(
      `INSERT INTO projeler_gorev (proje_id, ad, plan_baslangic, plan_bitis, olusturan_id, hazirlik_maddesi, hazirlik_emri_id)
       VALUES ($1, 'ORN-bozuk', current_date, current_date, $2, 'cizim', $3)`, [projeId, yoneticiId, id]);
    await o().sahip.sorgu(`CREATE FUNCTION ukt_bozuk() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF NEW.ad = 'ORN-bozuk' AND NEW.hazirlik_emri_id <> ${String(id)} THEN RAISE EXCEPTION 'deneme kopya hatası'; END IF; RETURN NEW; END $$`);
    await o().sahip.sorgu('CREATE TRIGGER ukt_bozuk BEFORE INSERT ON projeler_gorev FOR EACH ROW EXECUTE FUNCTION ukt_bozuk()');
    try {
      const c = await dagit(id, [4, 6]);
      assert.notEqual(c.durum, 200);
    } finally {
      await o().sahip.sorgu('DROP TRIGGER ukt_bozuk ON projeler_gorev');
      await o().sahip.sorgu('DROP FUNCTION ukt_bozuk()');
    }
    const ana = await satir(id);
    assert.deepEqual([ana.ustKayit, ana.adet], [false, 10], 'üst kayıt olmadı');
    assert.equal((await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_emri WHERE ust_emir_id = $1', [id]))!.n, 0, 'parti açılmadı');
    assert.deepEqual(await o().sahip.sorgu("SELECT durum FROM projeler_gorev WHERE hazirlik_emri_id = $1", [id]), [{ durum: 'yapilacak' }], 'görev yerinde');
  });

  test('madde 12, D6: /bol partiye bölmez (yalnız kol); eski yoldan bölünmüş emir (ana emirde adet kalmış) üst kayıt değildir, terminalde görünür', async () => {
    const id = await ac(10, 2);
    const c = await istek<{ mesaj?: string }>('planlama', 'POST', `/adimli-emirler/${id}/bol`, { surum: (await satir(id)).surum, adimSira: 1, adet: 4 });
    assert.deepEqual([c.durum, c.govde.mesaj], [422, PARTI_BOL_KAPALI]);
    assert.deepEqual([(await satir(id)).adet, await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_emri WHERE ust_emir_id = $1', [id])], [10, { n: 0 }]);
    await tx((db) => eskiPartiBol(db, kim('planlama').id, id, { adimSira: 1, adet: 4 }));
    const ana = await satir(id);
    assert.deepEqual([ana.adet, ana.ustKayit], [6, false]);
    assert.equal((await tx((db) => acikIsEmirleri(db))).filter((r) => r.uretimEmriId === id).length, 2);
    assert.notEqual(await tx((db) => acikEmir(db, id)), null);
  });
});
