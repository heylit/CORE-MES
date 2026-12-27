import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type {
  AdimGirdisi, IsEmriSartnameleriCevabi, KomutCevabi, ParametreGirdisi, RevizyonSartnameleriCevabi, SartnameCevabi, SartnamelerCevabi, SeceneklerCevabi,
  TalimatAdimiGirdisi, TalimatEksikTipleriCevabi, TalimatlarCevabi, TalimatOzetiCevabi, TalimatSablonKopyalariCevabi, TalimatSablonlariCevabi, TalimatSablonuCevabi,
} from '#paylasilan/sozlesme/rota.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { adimliEmirAyrintisi } from '../uretim-emirleri/disari.ts';
import { EK_ADIM_SARTNAME_ROTA } from './kurallar.ts';
import { emreGelenSablonaAdimEkle, isEmriSartnameleri, talimatSurumuAdimlari, yuzeyIslemiAdimlari } from './disari.ts';

const PAROLA = 'dogru-parola-1';

describe('işlem şartnamesi (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let projeId = 0;
  const c: Record<'yonetici' | 'kartOnaycisi' | 'planlama' | 'mudur' | 'kalite' | 'operator', string> = { yonetici: '', kartOnaycisi: '', planlama: '', mudur: '', kalite: '', operator: '' };
  let tipler: SeceneklerCevabi['operasyonTipleri'] = [];
  let makine = 0;
  let fasoncu = 0;
  let hammadde = 0;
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

  const istek = (cerez: string, yontem: 'GET' | 'POST', url: string, payload?: unknown) =>
    app.inject({
      method: yontem, url: `/api${url}`, payload: payload as object | undefined,
      headers: { cookie: cerez, ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) },
    });

  async function tamam<T>(cerez: string, yontem: 'GET' | 'POST', url: string, payload?: unknown): Promise<T> {
    const cevap = await istek(cerez, yontem, url, payload);
    assert.equal(cevap.statusCode, 200, `${yontem} ${url}: ${cevap.body}`);
    return cevap.json();
  }

  async function red(cerez: string, url: string, payload: unknown, durum: number, ileti?: RegExp): Promise<void> {
    const cevap = await istek(cerez, 'POST', url, payload);
    assert.equal(cevap.statusCode, durum, `${url}: ${cevap.body}`);
    if (ileti) assert.match(cevap.json<{ mesaj: string }>().mesaj, ileti);
  }

  const kartZorunlulari = (tur: string, sira: number): Record<string, unknown> => ({
    hammadde: { grade: 'S235', form: 'cubuk', dims: { d: 20, l: 2000 + sira } },
    mamul: { g: { ad: `Deneme mamul ${sira}` } },
  } as Record<string, Record<string, unknown>>)[tur] ?? {};
  async function kartAc(tur: 'mamul' | 'hammadde'): Promise<number> {
    const kimlik = `sr${++sayac}`;
    const kod = `${tur === 'mamul' ? 'MM' : 'HM'}-SRT-00001`;
    const govde = (d: string, surum: number | null) => ({
      kayit: { id: kimlik, tur, fam: 'metal', com: { kod, ad: `Deneme ${tur} ${sayac}`, birim: 'adet' }, onay: { durum: d }, ...kartZorunlulari(tur, sayac) },
      ozet: { stok_kodu: kod, tur, onay_durumu: d, benzersiz_anahtar: `${tur}|${kimlik}`, mukerrer_gerekcesi: null },
      surum,
    });
    const r = await tamam<{ surum: number }>(c.yonetici, 'POST', `/malzeme-katalogu-kartlari/${kimlik}/kaydet`, govde('taslak', null));
    const g = await tamam<{ surum: number }>(c.yonetici, 'POST', `/malzeme-katalogu-kartlari/${kimlik}/kaydet`, govde('onayda', r.surum));
    await tamam(c.kartOnaycisi, 'POST', `/malzeme-katalogu-kartlari/${kimlik}/kaydet`, govde('aktif', g.surum));
    return (await vt().tx((db) => db.tek<{ no: number }>('SELECT no FROM malzeme_katalog_karti WHERE kimlik = $1', [kimlik])))!.no;
  }

  const tip = (kod: string): number => {
    const t = tipler.find((x) => x.kod === kod);
    if (!t) throw new Error(`Operasyon tipi yok: ${kod}`);
    return t.id;
  };
  const icAdim = (p: Partial<AdimGirdisi> = {}): AdimGirdisi => ({
    opNo: null, operasyonTipiId: tip('TRN'), ad: 'Tornalama', kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: 30, birimSureDk: 2,
    bagimlilik: 'bekleyen', devirAdedi: null, firePayiYuzde: 0, makineKullanimi: 'tek', enKucukParca: null, yenidenAyar: true,
    adaylar: [], bilesenler: [{ malzemeId: hammadde, miktar: 1, fireYuzde: 0 }], yanUrunler: [], ...p,
  });
  const fasonAdim = (p: Partial<AdimGirdisi> = {}): AdimGirdisi =>
    icAdim({ ad: 'Kaplama', kaynak: { tur: 'fason', id: fasoncu }, ayarSuresiDk: null, birimSureDk: null, terminGun: 7, bilesenler: [], ...p });

  // Taslak: OP 10 iç, OP 20 fason.
  async function taslak(adimlar: AdimGirdisi[] = [icAdim(), fasonAdim()]): Promise<{ id: number; surum: number; urun: number }> {
    const urun = await kartAc('mamul');
    const { id } = await tamam<KomutCevabi>(c.planlama, 'POST', `/rota/urunler/${urun}/taslak-ac`, { kaynak: { tur: 'bos' } });
    const k = await tamam<KomutCevabi>(c.planlama, 'POST', `/rota/revizyonlar/${id}/kaydet`, { surum: 1, aciklama: null, adimlar });
    return { id, surum: k.surum, urun };
  }
  const bagla = (id: number, surum: number, opNo: number, sartnameler: { sartnameId: number; degerler: Record<string, unknown> }[], cerez = c.planlama) =>
    istek(cerez, 'POST', `/rota/revizyonlar/${id}/adim-sartnameleri`, { surum, opNo, sartnameler });
  async function yururlugeAl(id: number, surum: number): Promise<void> {
    const g = await tamam<KomutCevabi>(c.planlama, 'POST', `/rota/revizyonlar/${id}/onaya-gonder`, { surum });
    await tamam(c.mudur, 'POST', `/rota/revizyonlar/${id}/onayla`, { surum: g.surum, yururlugeAl: true });
  }
  const emirAc = async (revizyonId: number) =>
    tamam<{ uretimEmriId: number; isEmriIdleri: number[] }>(c.planlama, 'POST', `/rota/revizyonlar/${revizyonId}/emre-kopyala`, { projeId, adet: 4, teslim: null });

  let kutuphane: SartnamelerCevabi;
  const sartname = (kod: string) => {
    const x = kutuphane.sartnameler.find((s) => s.kod === kod);
    if (!x) throw new Error(`Şartname yok: ${kod}`);
    return x;
  };
  const ayrinti = (id: number) => tamam<SartnameCevabi>(c.mudur, 'GET', `/rota/sartnameler/${id}`);

  const alan = (p: Partial<ParametreGirdisi> & Pick<ParametreGirdisi, 'anahtar' | 'tur'>): ParametreGirdisi => ({
    ad: p.anahtar, birim: null, secenekler: null, varsayilan: null, ipucu: null, zorunlu: false, adimdaDegisir: true, ...p,
  });
  const taslakGovdesi = (surum: number, parametreler: ParametreGirdisi[], atiflar: { standartId: number; rol: string; not: string | null }[] = []) =>
    ({ surum, parametreler, atiflar, istenenBelgeler: ['Uygunluk belgesi (CoC)'], terminalNotu: null, degisiklikNotu: null });

  // Kendi şartnamesi: yayınlanmış, adımda zorunlu ve varsayılansız "renk" alanlı, iç ve fason adımda kullanılır.
  async function kendiSartnamesi(kapsam: 'ic' | 'fason' | 'ikisi' = 'ikisi'): Promise<SartnameCevabi['sartname']> {
    const kod = `DN-${++sayac}`;
    const e = await tamam<SartnameCevabi>(c.yonetici, 'POST', '/rota/sartnameler/ekle', {
      kod, kategoriId: kutuphane.kategoriler[0]!.id, ad: `Deneme şartname ${sayac}`, kapsam, musteriFirmaId: null, musteriBelgeNo: null,
    });
    const k = await tamam<SartnameCevabi>(c.yonetici, 'POST', `/rota/sartnameler/${e.sartname.id}/taslak-kaydet`, taslakGovdesi(e.sartname.surum, [
      alan({ anahtar: 'renk', tur: 'metin', zorunlu: true }),
      alan({ anahtar: 'kalinlik', tur: 'sayi', birim: 'µm', varsayilan: 60 }),
      alan({ anahtar: 'sinif', tur: 'secim', secenekler: ['C3', 'C4'], varsayilan: 'C3', adimdaDegisir: false, zorunlu: true }),
    ], [{ standartId: kutuphane.standartlar[0]!.id, rol: 'yontem', not: null }]));
    return (await tamam<SartnameCevabi>(c.yonetici, 'POST', `/rota/sartnameler/${e.sartname.id}/yayinla`, { surum: k.sartname.surum })).sartname;
  }

  before(async () => {
    ortam = await testVeritabaniKur('sartname');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    projeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('SRT.DENEME', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    c.yonetici = await girisCerezi('yonetici');
    // Şartname işlemleri ilk aşamada yalnız yöneticidedir (976 a): planlama rotayı yazar ama şartname yazamaz.
    await ortam.vt.tx((db) => db.sorgu(
      `INSERT INTO rol_islemi (rol_id, islem)
       SELECT (SELECT id FROM rol WHERE kod = m.kod), m.islem FROM (VALUES
         ('planlama_proje', 'rota.yaz'), ('planlama_proje', 'rota.revizyon-yaz'), ('planlama_proje', 'rota.onaya-gonder'),
         ('planlama_proje', 'rota.sablon-yaz'), ('planlama_proje', 'rota.taslak-ac'), ('planlama_proje', 'rota.sure-kabul'), ('planlama_proje', 'rota.emre-kopyala'), ('planlama_proje', 'rota.talimat-yaz'), ('mudur', 'rota.onayla')) AS m (kod, islem)
       ON CONFLICT DO NOTHING`,
    ));
    await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Kart Onaycısı', kullaniciAdi: 'kartonay', parola: PAROLA }));
    c.kartOnaycisi = await girisCerezi('kartonay');
    const roller = ((await istek(c.yonetici, 'GET', '/roller')).json() as { roller: { id: number; ad: string }[] }).roller;
    for (const [ad, rolAdi] of [['planlama', 'Planlama ve Proje'], ['mudur', 'Müdür'], ['kalite', 'Kalite'], ['operator', 'Operatör']] as const) {
      const rolId = roller.find((x) => x.ad === rolAdi)!.id;
      await vt().tx(async (db) => {
        const id = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
        const kisi = await rolAta(db, yoneticiId, id, rolId);
        for (const rol of kisi.roller) if (rol.id !== rolId) await rolAl(db, yoneticiId, id, rol.id);
      });
      c[ad] = await girisCerezi(ad);
    }
    tipler = (await tamam<SeceneklerCevabi>(c.mudur, 'GET', '/rota/secenekler')).operasyonTipleri;
    const merkez = await tamam<{ id: number }>(c.yonetici, 'POST', '/is-merkezleri', { kod: 'SR-IM', ad: 'Deneme merkez', aciklama: null });
    const istasyon = (await tamam<{ id: number }>(c.yonetici, 'POST', '/istasyonlar', { kod: 'SR-A', ad: 'Deneme A', isMerkeziId: merkez.id })).id;
    makine = (await tamam<{ id: number }>(c.yonetici, 'POST', '/makineler', { kod: 'SR-MA', ad: 'Deneme makine', istasyonId: istasyon })).id;
    fasoncu = (await tamam<{ firma: { id: number } }>(c.yonetici, 'POST', '/musteri-tedarikci/firmalar/ekle', { ad: 'Deneme fasoncu', tur: 'tedarikci', fason: true })).firma.id;
    hammadde = await kartAc('hammadde');
    kutuphane = await tamam<SartnamelerCevabi>(c.mudur, 'GET', '/rota/sartnameler');
  });

  after(async () => { await ortam?.kaldir(); });

  test('varsayılan kütüphane göçle gelir ve oturumla okunur: kategoriler, standartlar, yürürlükteki birinci sürümler', async () => {
    assert.equal(kutuphane.kategoriler.length, 14);
    assert.equal(kutuphane.standartlar.length, 141);
    assert.equal(kutuphane.sartnameler.length, 53);
    assert.equal(kutuphane.sartnameler.every((s) => s.kaynak === 'varsayilan' && s.yururlukteSurumNo === 1 && s.taslakSurumNo === null && s.aktif), true);
    const zn = await ayrinti(sartname('KPL-ZN').id);
    const [v] = zn.sartname.surumler;
    assert.equal(zn.sartname.kapsam, 'fason');
    assert.equal(v?.durum, 'yururlukte');
    assert.deepEqual(v?.parametreler.find((p) => p.anahtar === 'kalinlik')?.varsayilan, '8 µm (Fe/Zn8)');
    assert.equal(v?.atiflar.some((a) => a.standart.numara === 'ISO 2081' && a.rol === 'yontem'), true);
    assert.equal(kutuphane.sartnameler.some((s) => s.kod === 'TKR-SOK'), true, 'kırık takım sökümü (977)');
    assert.equal((await istek(c.mudur, 'GET', '/rota/sartnameler/2147483000')).statusCode, 404);
    for (const yol of ['/rota/sartnameler', `/rota/sartnameler/${zn.sartname.id}`]) assert.equal((await istek(c.operator, 'GET', yol)).statusCode, 403, 'operatör kütüphaneyi okuyamaz (2490 b)');
  });

  test('976 a, 2491 c: şartname yazmak rota.sartname-yaz, yayınlamak rota.sartname-yayinla ister; kalite ve planlama yazar ve yayınlar, müdür ve operatör reddedilir', async () => {
    const govde = { kod: 'YT-1', kategoriId: kutuphane.kategoriler[0]!.id, ad: 'Yetki denemesi', kapsam: 'ic', musteriFirmaId: null, musteriBelgeNo: null };
    for (const cerez of [c.mudur, c.operator]) {
      await red(cerez, '/rota/sartnameler/ekle', govde, 403);
      await red(cerez, '/rota/standartlar/ekle', { numara: 'DENEME 1', kisaAciklama: 'Deneme' }, 403);
    }
    const e = await tamam<SartnameCevabi>(c.planlama, 'POST', '/rota/sartnameler/ekle', govde);
    assert.equal(e.sartname.kaynak, 'firma');
    assert.deepEqual(e.sartname.surumler.map((v) => [v.surumNo, v.durum]), [[1, 'taslak']]);
    const id = e.sartname.id;
    for (const cerez of [c.mudur, c.operator]) {
      await red(cerez, `/rota/sartnameler/${id}/taslak-kaydet`, taslakGovdesi(e.sartname.surum, []), 403);
      await red(cerez, `/rota/sartnameler/${id}/yayinla`, { surum: e.sartname.surum }, 403);
      await red(cerez, `/rota/sartnameler/${id}/pasife-al`, { surum: e.sartname.surum }, 403);
    }
    const k = await tamam<SartnameCevabi>(c.kalite, 'POST', `/rota/sartnameler/${id}/taslak-kaydet`, taslakGovdesi(e.sartname.surum, []));
    const y = await tamam<SartnameCevabi>(c.kalite, 'POST', `/rota/sartnameler/${id}/yayinla`, { surum: k.sartname.surum });
    assert.equal(y.sartname.yururlukteSurumNo, 1);
    assert.notEqual(y.sartname.surumler[0]?.yayinlayan?.id, yoneticiId, 'yayınlayan kalite kişisidir');
    // Aynı kod ikinci kez açılmaz; eski sürümle komut reddedilir.
    await red(c.yonetici, '/rota/sartnameler/ekle', govde, 409);
    await red(c.yonetici, `/rota/sartnameler/${id}/surum-ac`, { surum: e.sartname.surum }, 409);
    // Planlama yayınlar: ikinci şartname planlamanın kendi açtığı ve yayınladığı sürümdür.
    const p = await tamam<SartnameCevabi>(c.planlama, 'POST', '/rota/sartnameler/ekle', { ...govde, kod: 'YT-2' });
    const py = await tamam<SartnameCevabi>(c.planlama, 'POST', `/rota/sartnameler/${p.sartname.id}/yayinla`, { surum: p.sartname.surum });
    assert.equal(py.sartname.yururlukteSurumNo, 1);
  });

  test('müşteri şartnamesi firma ve belge numarasıyla birlikte tutulur; tedarikçi firma ve yarım bilgi reddedilir', async () => {
    const musteri = (await tamam<{ firma: { id: number } }>(c.yonetici, 'POST', '/musteri-tedarikci/firmalar/ekle', { ad: 'Deneme müşteri', tur: 'musteri', fason: false })).firma.id;
    const kaynak = sartname('BYA-TOZ').id;
    await red(c.yonetici, `/rota/sartnameler/${kaynak}/kopyala`, { kod: 'MS-1', ad: 'Müşteri toz boya', musteriFirmaId: musteri, musteriBelgeNo: null }, 400, /birlikte/);
    await red(c.yonetici, `/rota/sartnameler/${kaynak}/kopyala`, { kod: 'MS-1', ad: 'Müşteri toz boya', musteriFirmaId: fasoncu, musteriBelgeNo: 'SP-1' }, 400, /Müşteri firma/);
    const k = await tamam<SartnameCevabi>(c.yonetici, 'POST', `/rota/sartnameler/${kaynak}/kopyala`, { kod: 'ms-1', ad: 'Müşteri toz boya', musteriFirmaId: musteri, musteriBelgeNo: 'SP-1' });
    assert.equal(k.sartname.kod, 'MS-1');
    assert.equal(k.sartname.kaynak, 'musteri');
    assert.equal(k.sartname.musteriFirma?.ad, 'Deneme müşteri');
    assert.equal(k.sartname.kapsam, sartname('BYA-TOZ').kapsam);
    const kaynakAlanlari = (await ayrinti(kaynak)).sartname.surumler[0]!.parametreler.map((p) => p.anahtar);
    assert.deepEqual(k.sartname.surumler[0]?.parametreler.map((p) => p.anahtar), kaynakAlanlari, 'kopya kaynağın yürürlükteki içeriğiyle taslak başlar');
    assert.equal(k.sartname.surumler[0]?.durum, 'taslak');
  });

  test('taslak şablonu denetlenir: seçeneksiz seçim, seçenek dışı varsayılan, yinelenen anahtar, bilinmeyen standart; sabit zorunlu alan değersizse yayın reddedilir', async () => {
    const e = await tamam<SartnameCevabi>(c.yonetici, 'POST', '/rota/sartnameler/ekle', {
      kod: 'SB-1', kategoriId: kutuphane.kategoriler[1]!.id, ad: 'Şablon denemesi', kapsam: 'ic', musteriFirmaId: null, musteriBelgeNo: null,
    });
    const yol = `/rota/sartnameler/${e.sartname.id}/taslak-kaydet`;
    const s = e.sartname.surum;
    await red(c.yonetici, yol, taslakGovdesi(s, [alan({ anahtar: 'a', tur: 'secim' })]), 400, /seçenek girilmeli/);
    await red(c.yonetici, yol, taslakGovdesi(s, [alan({ anahtar: 'a', tur: 'secim', secenekler: ['X'], varsayilan: 'Y' })]), 400, /seçeneklerden biri/);
    await red(c.yonetici, yol, taslakGovdesi(s, [alan({ anahtar: 'a', tur: 'sayi', varsayilan: 'beş' })]), 400, /sayı olmalı/);
    await red(c.yonetici, yol, taslakGovdesi(s, [alan({ anahtar: 'a', tur: 'aralik', varsayilan: [5, 1] })]), 400, /alt değer/);
    await red(c.yonetici, yol, taslakGovdesi(s, [alan({ anahtar: 'a', tur: 'sayi' }), alan({ anahtar: 'a', tur: 'metin' })]), 400, /aynı anahtar/);
    await red(c.yonetici, yol, taslakGovdesi(s, [], [{ standartId: 2_147_483_000, rol: 'yontem', not: null }]), 400, /Standart bulunamadı/);
    const k = await tamam<SartnameCevabi>(c.yonetici, 'POST', yol, taslakGovdesi(s, [alan({ anahtar: 'sinif', tur: 'metin', zorunlu: true, adimdaDegisir: false })]));
    await red(c.yonetici, `/rota/sartnameler/${e.sartname.id}/yayinla`, { surum: k.sartname.surum }, 422, /Sabit zorunlu alanın değeri yok: sinif/);
    await red(c.yonetici, `/rota/sartnameler/${e.sartname.id}/taslak-sil`, { surum: k.sartname.surum }, 422, /İlk sürüm silinmez/);
    const d = await tamam<SartnameCevabi>(c.yonetici, 'POST', yol, taslakGovdesi(k.sartname.surum, [alan({ anahtar: 'sinif', tur: 'metin', zorunlu: true, adimdaDegisir: false, varsayilan: 'A' })]));
    const y = await tamam<SartnameCevabi>(c.yonetici, 'POST', `/rota/sartnameler/${e.sartname.id}/yayinla`, { surum: d.sartname.surum });
    assert.equal(y.sartname.yururlukteSurumNo, 1);
    await red(c.yonetici, yol, taslakGovdesi(y.sartname.surum, []), 422, /Taslak sürüm yok/);
  });

  test('yayınlanmış sürüm, alanları ve atıfları veritabanında da değişmez; yeni sürüm yayınlanınca eskiye geçer', async () => {
    const x = await kendiSartnamesi();
    const surumId = x.surumler[0]!.id;
    for (const sql of [
      'UPDATE rota_islem_sartnamesi_parametresi SET ad = $2 WHERE surum_id = $1',
      'DELETE FROM rota_islem_sartnamesi_atfi WHERE surum_id = $1 AND $2::text IS NOT NULL',
      'UPDATE rota_islem_sartnamesi_surumu SET terminal_notu = $2 WHERE id = $1',
    ]) {
      await assert.rejects(ortam!.sahip.sorgu(sql, [surumId, 'değişti']), /değişmez|yalnız taslak/);
    }
    const ac = await tamam<SartnameCevabi>(c.yonetici, 'POST', `/rota/sartnameler/${x.id}/surum-ac`, { surum: x.surum });
    assert.deepEqual(ac.sartname.surumler.map((v) => [v.surumNo, v.durum]), [[2, 'taslak'], [1, 'yururlukte']]);
    await red(c.yonetici, `/rota/sartnameler/${x.id}/surum-ac`, { surum: ac.sartname.surum }, 409, /açık taslağı/);
    const y = await tamam<SartnameCevabi>(c.yonetici, 'POST', `/rota/sartnameler/${x.id}/yayinla`, { surum: ac.sartname.surum });
    assert.deepEqual(y.sartname.surumler.map((v) => [v.surumNo, v.durum]), [[2, 'yururlukte'], [1, 'eski']]);
  });

  test('adım şartnamesi: kapsam adımın kaynağına uyar, sabit alana ve türü tutmayan değere izin yok, rota.yaz ister, yalnız taslakta yazılır', async () => {
    const { id, surum } = await taslak();
    const zn = sartname('KPL-ZN').id;
    assert.equal((await bagla(id, surum, 20, [{ sartnameId: zn, degerler: {} }], c.operator)).statusCode, 403);
    for (const [opNo, sartnameler, ileti] of [
      [10, [{ sartnameId: zn, degerler: {} }], /yalnız fason adıma/],
      [20, [{ sartnameId: zn, degerler: { crvi: false } }], /sabittir/],
      [20, [{ sartnameId: zn, degerler: { beyazPas: 'çok' } }], /sayı olmalı/],
      [20, [{ sartnameId: zn, degerler: { kalinlik: '7 µm' } }], /seçeneklerden biri/],
      [20, [{ sartnameId: zn, degerler: { uydurma: 1 } }], /böyle bir alan yok/],
      [20, [{ sartnameId: zn, degerler: {} }, { sartnameId: zn, degerler: {} }], /iki kez/],
      [30, [{ sartnameId: zn, degerler: {} }], /Adım bu revizyonda yok/],
    ] as const) {
      const r = await bagla(id, surum, opNo, sartnameler as never);
      assert.equal(r.statusCode, 400, r.body);
      assert.match(r.json<{ mesaj: string }>().mesaj, ileti);
    }
    assert.equal((await bagla(id, surum + 1, 20, [{ sartnameId: zn, degerler: {} }])).statusCode, 409, 'eski sürüm');
    const b = await bagla(id, surum, 20, [{ sartnameId: zn, degerler: { kalinlik: '12 µm (Fe/Zn12)', kirmiziPas: 720 } }]);
    assert.equal(b.statusCode, 200, b.body);
    const okunan = await tamam<RevizyonSartnameleriCevabi>(c.mudur, 'GET', `/rota/revizyonlar/${id}/sartnameler`);
    assert.deepEqual(okunan.adimlar.map((a) => [a.opNo, a.sartnameler.map((s) => [s.sartname.kod, s.degerler, s.eksikler, s.kapsamUyumsuz])]),
      [[20, [['KPL-ZN', { kalinlik: '12 µm (Fe/Zn12)', kirmiziPas: 720 }, [], false]]]]);
    // İç adım iç ya da ikisi kapsamlı şartname alır.
    const tls = sartname('TLS-GNL');
    assert.ok(tls.kapsam !== 'fason');
    assert.equal((await bagla(id, b.json<KomutCevabi>().surum, 10, [{ sartnameId: tls.id, degerler: {} }])).statusCode, 200);
  });

  test('adımda zorunlu boş alan ve kaynağı değişip kapsamı tutmayan şartname onaya göndermeyi durdurur; adım silinince bağı da gider', async () => {
    const x = await kendiSartnamesi('ic');
    const { id, surum } = await taslak();
    const b = await bagla(id, surum, 10, [{ sartnameId: x.id, degerler: {} }]);
    assert.equal(b.statusCode, 200, b.body);
    const okunan = await tamam<RevizyonSartnameleriCevabi>(c.mudur, 'GET', `/rota/revizyonlar/${id}/sartnameler`);
    assert.deepEqual(okunan.adimlar[0]?.sartnameler[0]?.eksikler, ['renk']);
    await red(c.planlama, `/rota/revizyonlar/${id}/onaya-gonder`, { surum: b.json<KomutCevabi>().surum }, 422, new RegExp(`OP 10: ${x.kod} şartnamesinde zorunlu alan boş: renk`));
    const d = await bagla(id, b.json<KomutCevabi>().surum, 10, [{ sartnameId: x.id, degerler: { renk: 'RAL 7035' } }]);
    assert.equal(d.statusCode, 200, d.body);
    // OP 10 fasona dönerse iç şartnamesi kapsam dışında kalır: kayıt geçer, onaya gönderme reddedilir.
    const k = await tamam<KomutCevabi>(c.planlama, 'POST', `/rota/revizyonlar/${id}/kaydet`, {
      surum: d.json<KomutCevabi>().surum, aciklama: null, adimlar: [{ ...fasonAdim({ bilesenler: [{ malzemeId: hammadde, miktar: 1, fireYuzde: 0 }] }), opNo: 10 }, { ...fasonAdim(), opNo: 20 }],
    });
    assert.equal((await tamam<RevizyonSartnameleriCevabi>(c.mudur, 'GET', `/rota/revizyonlar/${id}/sartnameler`)).adimlar[0]?.sartnameler[0]?.kapsamUyumsuz, true);
    await red(c.planlama, `/rota/revizyonlar/${id}/onaya-gonder`, { surum: k.surum }, 422, /adımın kaynağına uymuyor/);
    // OP 10 çıkarılınca bağı da silinir; kalan rota onaya gider.
    const s = await tamam<KomutCevabi>(c.planlama, 'POST', `/rota/revizyonlar/${id}/kaydet`, {
      surum: k.surum, aciklama: null, adimlar: [{ ...fasonAdim({ bilesenler: [{ malzemeId: hammadde, miktar: 1, fireYuzde: 0 }] }), opNo: 20 }],
    });
    assert.deepEqual((await tamam<RevizyonSartnameleriCevabi>(c.mudur, 'GET', `/rota/revizyonlar/${id}/sartnameler`)).adimlar, []);
    const g = await tamam<KomutCevabi>(c.planlama, 'POST', `/rota/revizyonlar/${id}/onaya-gonder`, { surum: s.surum });
    // Onaya giden revizyonun bağı değişmez.
    assert.equal((await bagla(id, g.surum, 20, [])).statusCode, 409);
  });

  test('kullanımdan kalkan şartname yeni adıma seçilmez ve onaya göndermeyi durdurur; yeniden etkinleşince geçer', async () => {
    const x = await kendiSartnamesi();
    const { id, surum } = await taslak();
    const b = await bagla(id, surum, 10, [{ sartnameId: x.id, degerler: { renk: 'Siyah' } }]);
    assert.equal(b.statusCode, 200, b.body);
    const p = await tamam<SartnameCevabi>(c.yonetici, 'POST', `/rota/sartnameler/${x.id}/pasife-al`, { surum: x.surum });
    await red(c.yonetici, `/rota/sartnameler/${x.id}/pasife-al`, { surum: p.sartname.surum }, 409);
    const yeni = await taslak();
    assert.equal((await bagla(yeni.id, yeni.surum, 10, [{ sartnameId: x.id, degerler: {} }])).statusCode, 400);
    // Önceden bağlı şartname adımda kalır (değeri düzeltilebilir), onaya gitmez.
    const d = await bagla(id, b.json<KomutCevabi>().surum, 10, [{ sartnameId: x.id, degerler: { renk: 'Beyaz' } }]);
    assert.equal(d.statusCode, 200, d.body);
    await red(c.planlama, `/rota/revizyonlar/${id}/onaya-gonder`, { surum: d.json<KomutCevabi>().surum }, 422, /kullanımda değil/);
    await tamam(c.yonetici, 'POST', `/rota/sartnameler/${x.id}/etkinlestir`, { surum: p.sartname.surum });
    assert.equal((await istek(c.planlama, 'POST', `/rota/revizyonlar/${id}/onaya-gonder`, { surum: d.json<KomutCevabi>().surum })).statusCode, 200);
  });

  test('971 a: emir açılınca yürürlükteki sürüm ve çözülmüş değerler iş emrine sabitlenir; sonra yayınlanan sürüm eski emri değiştirmez, yeni emir yeniyi alır', async () => {
    const x = await kendiSartnamesi();
    const zn = sartname('KPL-ZN');
    const { id, surum } = await taslak();
    const b1 = await bagla(id, surum, 10, [{ sartnameId: x.id, degerler: { renk: 'RAL 9005' } }]);
    const b2 = await bagla(id, b1.json<KomutCevabi>().surum, 20, [{ sartnameId: zn.id, degerler: { kalinlik: '12 µm (Fe/Zn12)' } }]);
    assert.equal(b2.statusCode, 200, b2.body);
    await yururlugeAl(id, b2.json<KomutCevabi>().surum);
    const e1 = await emirAc(id);
    const [ie10, ie20] = e1.isEmriIdleri;
    const okunan = await tamam<IsEmriSartnameleriCevabi>(c.mudur, 'GET', `/rota/is-emri-sartnameleri?idler=${ie10},${ie20}`);
    const ilk = okunan.isEmirleri.find((i) => i.isEmriId === ie10)!.sartnameler[0]!;
    assert.equal(ilk.surum.surumNo, 1);
    assert.deepEqual(ilk.degerler, { renk: 'RAL 9005', kalinlik: 60, sinif: 'C3' });
    assert.equal(ilk.sabitleyen.ad, 'Deneme planlama');
    const fason = okunan.isEmirleri.find((i) => i.isEmriId === ie20)!.sartnameler[0]!;
    assert.equal(fason.sartname.kod, 'KPL-ZN');
    assert.equal(fason.degerler.kalinlik, '12 µm (Fe/Zn12)');
    assert.equal(fason.degerler.crvi, true, 'sabit alan şablondan gelir');
    assert.ok(fason.surum.atiflar.length > 0 && fason.surum.istenenBelgeler.length > 0);
    // Yeni sürümde sabit sınıf C4 olur: açık emir eski sürümü korur, yeni emir yeni sürümü alır.
    const ac = await tamam<SartnameCevabi>(c.yonetici, 'POST', `/rota/sartnameler/${x.id}/surum-ac`, { surum: x.surum });
    const alanlar = ac.sartname.surumler[0]!.parametreler.map(({ sira: _, ...p }) => (p.anahtar === 'sinif' ? { ...p, varsayilan: 'C4' } : p));
    const k = await tamam<SartnameCevabi>(c.yonetici, 'POST', `/rota/sartnameler/${x.id}/taslak-kaydet`, {
      ...taslakGovdesi(ac.sartname.surum, alanlar), degisiklikNotu: 'Sınıf C4',
    });
    await tamam(c.yonetici, 'POST', `/rota/sartnameler/${x.id}/yayinla`, { surum: k.sartname.surum });
    const eski = await vt().tx((db) => isEmriSartnameleri(db, [ie10!]));
    assert.deepEqual([eski.get(ie10!)?.[0]?.surum.surumNo, eski.get(ie10!)?.[0]?.degerler.sinif], [1, 'C3']);
    const e2 = await emirAc(id);
    const yeni = await vt().tx((db) => isEmriSartnameleri(db, [e2.isEmriIdleri[0]!]));
    assert.deepEqual([yeni.get(e2.isEmriIdleri[0]!)?.[0]?.surum.surumNo, yeni.get(e2.isEmriIdleri[0]!)?.[0]?.degerler.sinif], [2, 'C4']);
    // Sabitleme yalnız eklenir.
    await assert.rejects(ortam!.sahip.sorgu("UPDATE rota_is_emri_sartnamesi SET degerler = '{}' WHERE is_emri_id = $1", [ie10]));
  });

  test('2144: 3D Atölyesi yüzey işlemi listesi yürürlükteki rotanın KPL, DNS, AST, BYA, YHZ şartnameli adımlarıdır; ısıl işlem girmez, rota yoksa null', async () => {
    const x = await kendiSartnamesi();
    const zn = sartname('KPL-ZN');
    const isil = sartname('ISL-STM');
    const { id, surum, urun } = await taslak();
    assert.equal(await vt().tx((db) => yuzeyIslemiAdimlari(db, urun)), null, 'yürürlükte rota yok');
    const b1 = await bagla(id, surum, 10, [{ sartnameId: x.id, degerler: { renk: 'RAL 9005' } }]);
    const b2 = await bagla(id, b1.json<KomutCevabi>().surum, 20, [
      { sartnameId: zn.id, degerler: { kalinlik: '12 µm (Fe/Zn12)' } }, { sartnameId: isil.id, degerler: {} },
    ]);
    assert.equal(b2.statusCode, 200, b2.body);
    await yururlugeAl(id, b2.json<KomutCevabi>().surum);
    const kategori = kutuphane.kategoriler.find((k) => k.id === x.kategoriId)!.kod;
    const adimlar = await vt().tx((db) => yuzeyIslemiAdimlari(db, urun));
    // 2144-3 b: kalınlık ve yoğunluk şartnameden gelir; adım değeri varsayılanı ezer, girilmeyen alan varsayılanıyla gelir.
    assert.deepEqual(adimlar?.[0]?.parametreler, [
      { anahtar: 'renk', ad: 'renk', birim: null, deger: 'RAL 9005' },
      { anahtar: 'kalinlik', ad: 'kalinlik', birim: 'µm', deger: 60 },
      { anahtar: 'sinif', ad: 'sinif', birim: null, deger: 'C3' },
    ]);
    assert.equal(adimlar?.[1]?.parametreler.find((p) => p.anahtar === 'kalinlik')?.deger, '12 µm (Fe/Zn12)');
    assert.deepEqual(adimlar?.map(({ parametreler: _, ...a }) => a), [
      { opNo: 10, adimAdi: 'Tornalama', fason: false, talimatVar: false, sartname: { id: x.id, kod: x.kod, ad: x.ad, kategoriKodu: kategori } },
      { opNo: 20, adimAdi: 'Kaplama', fason: true, talimatVar: false, sartname: { id: zn.id, kod: 'KPL-ZN', ad: zn.ad, kategoriKodu: 'KPL' } },
    ]);
  });

  test('aynı ürünün revizyonundan açılan taslak bağları alır; yürürlükteki rota emre uygulanınca başlamamış iş emri yeni bağı alır', async () => {
    const x = await kendiSartnamesi();
    const { id, surum, urun } = await taslak();
    const b = await bagla(id, surum, 10, [{ sartnameId: x.id, degerler: { renk: 'Kırmızı' } }]);
    await yururlugeAl(id, b.json<KomutCevabi>().surum);
    const emir = await emirAc(id);
    const yeni = await tamam<KomutCevabi>(c.planlama, 'POST', `/rota/urunler/${urun}/taslak-ac`, { kaynak: { tur: 'revizyon', revizyonId: id } });
    const kopya = await tamam<RevizyonSartnameleriCevabi>(c.mudur, 'GET', `/rota/revizyonlar/${yeni.id}/sartnameler`);
    assert.deepEqual(kopya.adimlar.map((a) => [a.opNo, a.sartnameler[0]?.degerler]), [[10, { renk: 'Kırmızı' }]]);
    const d = await bagla(yeni.id, yeni.surum, 10, [{ sartnameId: x.id, degerler: { renk: 'Mavi' } }]);
    await yururlugeAl(yeni.id, d.json<KomutCevabi>().surum);
    await tamam(c.planlama, 'POST', `/rota/emirler/${emir.uretimEmriId}/yururlukteki-rotayi-uygula`, {});
    const e = await vt().tx((db) => adimliEmirAyrintisi(db, emir.uretimEmriId));
    const op10 = e.isEmirleri.find((i) => i.opNo === 10)!;
    const sabit = await vt().tx((db) => isEmriSartnameleri(db, [op10.id]));
    assert.deepEqual(sabit.get(op10.id)?.map((s) => s.degerler.renk), ['Mavi']);
  });

  // 5312 B: başka üründen alınan adımın şartnamesi. Kaynak: OP 10 iç (ic), OP 20 fason (ikisi, sonra kullanımdan kalkan).
  // Adımların adı ayrıdır, operasyonu aynıdır; gelmeyen şartname rota ekranındaki gibi operasyon adıyla söylenir.
  const OPERASYON = 'Torna (CNC)';
  const sartnameliKaynak = async () => {
    const [ic, fason, kalkan] = [await kendiSartnamesi('ic'), await kendiSartnamesi('fason'), await kendiSartnamesi()];
    const k = await taslak();
    const b1 = (await bagla(k.id, k.surum, 10, [{ sartnameId: ic.id, degerler: { renk: 'kırmızı', kalinlik: 80 } }])).json<KomutCevabi>();
    const b2 = (await bagla(k.id, b1.surum, 20, [{ sartnameId: fason.id, degerler: { renk: 'mavi' } }, { sartnameId: kalkan.id, degerler: { renk: 'sarı' } }])).json<KomutCevabi>();
    await yururlugeAl(k.id, b2.surum);
    await tamam(c.yonetici, 'POST', `/rota/sartnameler/${kalkan.id}/pasife-al`, { surum: kalkan.surum });
    return { ...k, ic, fason, kalkan };
  };
  const baglari = async (revizyonId: number) => (await tamam<RevizyonSartnameleriCevabi>(c.planlama, 'GET', `/rota/revizyonlar/${revizyonId}/sartnameler`)).adimlar
    .map((a) => [a.opNo, a.sartnameler.map((x) => [x.sartname.id, x.degerler])]);
  const notu = async (revizyonId: number) => (await vt().tx((db) => db.tek<{ aciklama: string | null }>('SELECT aciklama FROM rota_revizyonu WHERE id = $1', [revizyonId])))!.aciklama;

  test('5312 B3, B4: sunucudaki iki kopya yolu şartnameyi adımıyla getirir; kullanımdan kalkan gelmez, cevapta ve kalıcı notta söylenir', async () => {
    const k = await sartnameliKaynak();
    const once = await baglari(k.id);
    const beklenen = [[10, [[k.ic.id, { renk: 'kırmızı', kalinlik: 80 }]]], [20, [[k.fason.id, { renk: 'mavi' }]]]];
    const gelmeyen = [{ opNo: 20, adim: OPERASYON, sartname: k.kalkan.ad, neden: 'kullanımda değil' }];
    const kopya = await tamam<KomutCevabi>(c.planlama, 'POST', `/rota/revizyonlar/${k.id}/kopyala`, { hedefUrunId: await kartAc('mamul') });
    const istenen = (await tamam<{ revizyon: KomutCevabi | null }>(c.planlama, 'POST', `/rota/urunler/${await kartAc('mamul')}/kopya-iste`, { kaynakUrunId: k.urun })).revizyon!;
    for (const y of [kopya, istenen]) {
      assert.deepEqual(y.sartnameKopyasi, { gelen: 2, gelmeyen });
      assert.deepEqual(await baglari(y.id), beklenen);
      assert.equal(await notu(y.id), `Gelmeyen şartname: OP 20 ${OPERASYON}: ${k.kalkan.ad} (kullanımda değil).`);
    }
    assert.deepEqual(await baglari(k.id), once);
    // Kopyalanan taslak kendi başına yürürlüğe girer: gelmeyen şartname onu kilitlemez.
    await yururlugeAl(kopya.id, kopya.surum);
  });

  test('5312 B6, B7: ekrandan kaydedilen kopyada şartname rotayla aynı işlemde, adımın yeni numarasına yazılır; kayıtlı adımda kaynak yeniden okunmaz', async () => {
    const k = await sartnameliKaynak();
    const h = await taslak([icAdim({ ad: 'Kesim' })]);
    const kaynaktan = (opNo: number) => ({ sartnameKaynagi: { revizyonId: k.id, opNo } });
    const adimlar = [icAdim({ opNo: 10, ad: 'Kesim' }), { ...fasonAdim(), ...kaynaktan(20) }, icAdim({ ad: 'Pah' }), { ...icAdim(), ...kaynaktan(10) }];
    const govde = { surum: h.surum, aciklama: 'Deneme notu.', adimlar };
    // Reddedilen kayıt ne adım ne şartname bırakır.
    await red(c.planlama, `/rota/revizyonlar/${h.id}/kaydet`, { ...govde, adimlar: [...adimlar, icAdim({ operasyonTipiId: 999_999 })] }, 400);
    assert.deepEqual(await baglari(h.id), []);
    const y = await tamam<KomutCevabi>(c.planlama, 'POST', `/rota/revizyonlar/${h.id}/kaydet`, govde);
    assert.deepEqual(y.sartnameKopyasi, { gelen: 2, gelmeyen: [{ opNo: 20, adim: OPERASYON, sartname: k.kalkan.ad, neden: 'kullanımda değil' }] });
    const beklenen = [[20, [[k.fason.id, { renk: 'mavi' }]]], [40, [[k.ic.id, { renk: 'kırmızı', kalinlik: 80 }]]]];
    assert.deepEqual(await baglari(h.id), beklenen);
    assert.equal(await notu(h.id), `Deneme notu. Gelmeyen şartname: OP 20 ${OPERASYON}: ${k.kalkan.ad} (kullanımda değil).`);
    // Cevabı kaybolan kaydın tekrarı sürümden döner.
    await red(c.planlama, `/rota/revizyonlar/${h.id}/kaydet`, govde, 409);
    assert.deepEqual(await baglari(h.id), beklenen);
    // Kullanıcı şartnameyi çıkardı; adım kaynağıyla yeniden gönderilse de geri gelmez.
    const b = (await bagla(h.id, y.surum, 40, [])).json<KomutCevabi>();
    const son = await tamam<KomutCevabi>(c.planlama, 'POST', `/rota/revizyonlar/${h.id}/kaydet`, { ...govde, surum: b.surum, adimlar: adimlar.map((a, i) => ({ ...a, opNo: (i + 1) * 10 })) });
    assert.equal(son.sartnameKopyasi, undefined);
    assert.deepEqual(await baglari(h.id), beklenen.slice(0, 1));
  });

  test('5312 B6, B7: kaynak taslağa kopyadan sonra araya adım girse de şartname alınan adımındır; alınan adım silinmişse söylenir', async () => {
    const [ilk, ikinci] = [await kendiSartnamesi(), await kendiSartnamesi()];
    const k = await taslak([icAdim({ ad: 'Kesim' }), icAdim({ ad: 'Pah' })]);
    const b1 = (await bagla(k.id, k.surum, 10, [{ sartnameId: ilk.id, degerler: { renk: 'mavi' } }])).json<KomutCevabi>();
    const b2 = (await bagla(k.id, b1.surum, 20, [{ sartnameId: ikinci.id, degerler: { renk: 'sarı' } }])).json<KomutCevabi>();
    const operasyonId = (await vt().tx((db) => db.tek<{ id: number }>('SELECT operasyon_id AS id FROM rota_adimi WHERE revizyon_id = $1 AND op_no = 20', [k.id])))!.id;
    const sartnameKaynagi = { revizyonId: k.id, opNo: 20, operasyonId };
    // Başka biri kaynağın başına adım ekledi: OP 20 artık ilk şartnamenin adımıdır.
    const kaydir = await tamam<KomutCevabi>(c.planlama, 'POST', `/rota/revizyonlar/${k.id}/kaydet`, { surum: b2.surum, aciklama: null, adimlar: [icAdim({ ad: 'Hazırlık' }), icAdim({ opNo: 10, ad: 'Kesim' }), icAdim({ opNo: 20, ad: 'Pah' })] });
    const h = await taslak([icAdim()]);
    const y = await tamam<KomutCevabi>(c.planlama, 'POST', `/rota/revizyonlar/${h.id}/kaydet`, { surum: h.surum, aciklama: null, adimlar: [{ ...icAdim({ ad: 'Pah' }), sartnameKaynagi }] });
    assert.deepEqual([y.sartnameKopyasi, await baglari(h.id)], [{ gelen: 1, gelmeyen: [] }, [[10, [[ikinci.id, { renk: 'sarı' }]]]]]);

    await tamam(c.planlama, 'POST', `/rota/revizyonlar/${k.id}/kaydet`, { surum: kaydir.surum, aciklama: null, adimlar: [icAdim({ opNo: 10, ad: 'Hazırlık' }), icAdim({ opNo: 20, ad: 'Kesim' })] });
    const g = await taslak([icAdim()]);
    const z = await tamam<KomutCevabi>(c.planlama, 'POST', `/rota/revizyonlar/${g.id}/kaydet`, { surum: g.surum, aciklama: null, adimlar: [{ ...icAdim({ ad: 'Pah' }), sartnameKaynagi }] });
    assert.deepEqual([z.sartnameKopyasi, await baglari(g.id)], [{ gelen: 0, gelmeyen: [{ opNo: 10, adim: OPERASYON, sartname: null, neden: 'kaynak adım bulunamadı' }] }, []]);
  });

  test('5312 B8: adımın yerine uymayan, yeni sürümde değeri geçersiz ve kaynağı değişmiş şartname nedeniyle söylenir, kopya durmaz', async () => {
    const k = await sartnameliKaynak();
    const a = (await tamam<SartnameCevabi>(c.yonetici, 'POST', `/rota/sartnameler/${k.ic.id}/surum-ac`, { surum: k.ic.surum })).sartname;
    const t = (await tamam<SartnameCevabi>(c.yonetici, 'POST', `/rota/sartnameler/${k.ic.id}/taslak-kaydet`,
      taslakGovdesi(a.surum, [alan({ anahtar: 'kalinlik', tur: 'sayi', birim: 'µm', varsayilan: 60 })]))).sartname;
    await tamam(c.yonetici, 'POST', `/rota/sartnameler/${k.ic.id}/yayinla`, { surum: t.surum });
    const h = await taslak([icAdim()]);
    const y = await tamam<KomutCevabi>(c.planlama, 'POST', `/rota/revizyonlar/${h.id}/kaydet`, { surum: h.surum, aciklama: null, adimlar: [
      { ...icAdim(), sartnameKaynagi: { revizyonId: k.id, opNo: 10 } }, { ...icAdim({ ad: 'Pah' }), sartnameKaynagi: { revizyonId: k.id, opNo: 20 } },
      { ...icAdim({ ad: 'Taşlama' }), sartnameKaynagi: { revizyonId: k.id, opNo: 70 } },
    ] });
    assert.deepEqual(y.sartnameKopyasi, { gelen: 0, gelmeyen: [
      { opNo: 10, adim: OPERASYON, sartname: k.ic.ad, neden: 'değeri şartnamenin yeni sürümüne uymuyor' },
      { opNo: 20, adim: OPERASYON, sartname: k.fason.ad, neden: 'yalnız fason adıma eklenir' },
      { opNo: 20, adim: OPERASYON, sartname: k.kalkan.ad, neden: 'kullanımda değil' },
      { opNo: 30, adim: OPERASYON, sartname: null, neden: 'kaynak adım bulunamadı' },
    ] });
    assert.ok((await notu(h.id))!.length <= 300);
  });

  test('emir açılırken yayınlanmamış ya da zorunlu alanı boş şartname emri durdurur', async () => {
    const x = await kendiSartnamesi();
    const { id, surum } = await taslak();
    const b = await bagla(id, surum, 10, [{ sartnameId: x.id, degerler: { renk: 'Yeşil' } }]);
    await yururlugeAl(id, b.json<KomutCevabi>().surum);
    // Yeni sürümde "sinif" adımda değişir olur ve varsayılanı kalkar: rotadaki adımın değeri yoktur.
    const ac = await tamam<SartnameCevabi>(c.yonetici, 'POST', `/rota/sartnameler/${x.id}/surum-ac`, { surum: x.surum });
    const alanlar = ac.sartname.surumler[0]!.parametreler.map(({ sira: _, ...p }) => (p.anahtar === 'sinif' ? { ...p, varsayilan: null, adimdaDegisir: true } : p));
    const k = await tamam<SartnameCevabi>(c.yonetici, 'POST', `/rota/sartnameler/${x.id}/taslak-kaydet`, taslakGovdesi(ac.sartname.surum, alanlar));
    await tamam(c.yonetici, 'POST', `/rota/sartnameler/${x.id}/yayinla`, { surum: k.sartname.surum });
    const once = (await ortam!.sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_emri'))!.n;
    await red(c.planlama, `/rota/revizyonlar/${id}/emre-kopyala`, { projeId, adet: 2, teslim: null }, 422, /zorunlu alan boş \(sinif\); emir açılamaz/);
    assert.equal((await ortam!.sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_emri'))!.n, once, 'emir geri alınır');
  });

  test('standart atfı eklenir; aynı numara ikinci kez eklenmez', async () => {
    const s = await tamam<{ standart: { id: number; numara: string } }>(c.yonetici, 'POST', '/rota/standartlar/ekle', { numara: 'DENEME 100', kisaAciklama: 'Deneme standardı' });
    assert.equal(s.standart.numara, 'DENEME 100');
    await red(c.yonetici, '/rota/standartlar/ekle', { numara: 'DENEME 100', kisaAciklama: 'Yine' }, 409);
  });

  /* ---------------- adım adım talimat ve talimat şablonu (989 a, 993 a) ---------------- */

  const adim = (p: Partial<TalimatAdimiGirdisi> = {}): TalimatAdimiGirdisi => ({ baslik: 'Parçayı bağla', metin: null, kontrol: { tur: 'yok' }, zorunlu: false, medya: [], ...p });

  test('varsayılan talimat şablonları göçle gelir; şablonun adımları ve şartnamesi okunur', async () => {
    const l = await tamam<TalimatSablonlariCevabi>(c.mudur, 'GET', '/rota/talimat-sablonlari');
    // 4472: muayene ve paketleme tiplerinin beş şablonu ikişer örnek maddeyle gelir; var olan dördü tipine bağlanır ve emre gelir.
    assert.deepEqual(l.sablonlar.map((x) => x.kod), ['TS-AST', 'TS-BYA', 'TS-CMM', 'TS-CNC', 'TS-FSN', 'TS-GKK', 'TS-GM', 'TS-MM', 'TS-MON', 'TS-MRK', 'TS-SKK', 'TS-SVK', 'TS-TES', 'TS-TKR']);
    assert.equal(l.sablonlar.reduce((t, x) => t + x.adimSayisi, 0), 48);
    assert.deepEqual(l.sablonlar.filter((x) => x.emreGelir).map((x) => `${x.kod}>${x.operasyonTipi?.kod ?? ''}`),
      ['TS-CMM>KMM', 'TS-CNC>FRZ', 'TS-GKK>GKK', 'TS-GM>GM', 'TS-MRK>LMK', 'TS-SKK>SKK', 'TS-SVK>PKT', 'TS-TES>CPK']);
    const ast = l.sablonlar.find((x) => x.kod === 'TS-AST')!;
    assert.equal(ast.sartname?.kod, 'AST-EPX');
    // Tohumda medya yok; kontrol noktalı adımlar sayılır (1180 a).
    assert.deepEqual([ast.kontrolSayisi, ast.resimSayisi, ast.videoSayisi], [3, 0, 0]);
    const a = await tamam<TalimatSablonuCevabi>(c.mudur, 'GET', `/rota/talimat-sablonlari/${ast.id}`);
    assert.deepEqual(a.sablon.adimlar[2]?.kontrol, { tur: 'olcum', ad: 'Ortam sıcaklığı', alt: 10, ust: 35, birim: '°C' });
    assert.equal(a.sablon.adimlar[2]?.zorunlu, true);
  });

  test('adımlı talimat yeni sürümdür: metni başlıklardır, eski düz sürüm tek adım okunur, kontrol listesi adımlardan kurulur', async () => {
    const t = await taslak();
    const yaz = (cerez: string, okunanSurum: number | null, adimlar: TalimatAdimiGirdisi[], opNo = 10) =>
      istek(cerez, 'POST', `/rota/urunler/${t.urun}/talimat-adimli-yaz`, { opNo, okunanSurum, adimlar });
    assert.equal((await yaz(c.operator, null, [adim()])).statusCode, 403);
    await tamam(c.planlama, 'POST', `/rota/urunler/${t.urun}/talimat-yaz`, { opNo: 10, metin: 'Eski talimat\nİkinci satır', okunanSurum: null });
    const adimlar = [
      adim({ baslik: 'Programı doğrula', kontrol: { tur: 'onay' }, zorunlu: true, asama: 'on_hazirlik', hedefSureDk: 15 }),
      adim({ baslik: 'İlk parçayı ölç', metin: 'Kritik ölçü ölçüm planından.', kontrol: { tur: 'olcum', ad: 'Çap', alt: 11.95, ust: 12.05, birim: 'mm' }, zorunlu: true, asama: 'hazirlik' }),
      adim({ baslik: 'Rengi karşılaştır', kontrol: { tur: 'secim', secenekler: ['Uygun', 'Uygun değil'] } }),
      adim({ baslik: 'Kutula', kontrol: { tur: 'foto', aciklama: 'Kutulanmış parça' } }),
    ];
    assert.equal((await yaz(c.planlama, null, adimlar)).statusCode, 409);
    const cevap = await yaz(c.planlama, 1, adimlar);
    assert.equal(cevap.statusCode, 200, cevap.body);
    const l = cevap.json<TalimatlarCevabi>();
    assert.deepEqual(l.surumler.map((x) => [x.surum, x.adimli, x.adimlar.length]), [[2, true, 4], [1, false, 1]]);
    assert.equal(l.surumler[0]?.metin, 'Programı doğrula\nİlk parçayı ölç\nRengi karşılaştır\nKutula');
    assert.deepEqual(l.surumler[1]?.adimlar[0], { sira: 1, baslik: 'Eski talimat', metin: 'Eski talimat\nİkinci satır', kontrol: { tur: 'yok' }, zorunlu: false, medya: [], asama: 'uretim', hedefSureDk: null });
    assert.deepEqual(l.surumler[0]?.adimlar.map((x) => x.asama), ['on_hazirlik', 'hazirlik', 'uretim', 'uretim']);
    // 2098-8 a: hedef süre yazıldığı gibi okunur, verilmeyen adımda null.
    assert.deepEqual(l.surumler[0]?.adimlar.map((x) => x.hedefSureDk), [15, null, null, null]);
    assert.deepEqual(l.surumler[0]?.adimlar[1]?.kontrol, { tur: 'olcum', ad: 'Çap', alt: 11.95, ust: 12.05, birim: 'mm' });

    await yururlugeAl(t.id, t.surum);
    const emir = await emirAc(t.id);
    const liste = await vt().tx((db) => db.sorgu<{ ad: string; aciklama: string | null }>(
      'SELECT ad, aciklama FROM emir_adimi WHERE is_emri_id = $1 ORDER BY sira', [emir.isEmriIdleri[0]]));
    assert.deepEqual(liste.map((x) => [x.ad, x.aciklama]), [
      ['Programı doğrula', null], ['İlk parçayı ölç', 'Kritik ölçü ölçüm planından.'], ['Rengi karşılaştır', null], ['Kutula', null],
    ]);
    const okunan = await vt().tx((db) => talimatSurumuAdimlari(db, t.urun, 10, 2));
    assert.equal(okunan?.[0]?.zorunlu, true);
    assert.equal(okunan?.[0]?.asama, 'on_hazirlik');
    assert.equal((await vt().tx((db) => talimatSurumuAdimlari(db, t.urun, 10, 1)))?.length, 1);
    assert.equal(await vt().tx((db) => talimatSurumuAdimlari(db, t.urun, 10, 9)), null);
  });

  test('adımlı talimat kuralları: zorunlu adım kontrol noktası ister, ölçüm sınırı ters olamaz, seçenekler tekil, sürüm yalnız eklenir', async () => {
    const t = await taslak();
    const url = `/rota/urunler/${t.urun}/talimat-adimli-yaz`;
    await red(c.planlama, url, { opNo: 10, okunanSurum: null, adimlar: [adim({ zorunlu: true })] }, 400, /zorunlu olamaz/);
    await red(c.planlama, url, { opNo: 10, okunanSurum: null, adimlar: [adim({ kontrol: { tur: 'olcum', ad: 'Çap', alt: 2, ust: 1, birim: 'mm' } })] }, 400, /alt sınırı/);
    await red(c.planlama, url, { opNo: 10, okunanSurum: null, adimlar: [adim({ kontrol: { tur: 'secim', secenekler: ['Var', 'var'] } })] }, 400, /farklı/);
    await red(c.planlama, url, { opNo: 10, okunanSurum: null, adimlar: [] }, 400);
    for (const hedefSureDk of [0, 1441, 2.5]) await red(c.planlama, url, { opNo: 10, okunanSurum: null, adimlar: [adim({ hedefSureDk })] }, 400, /Hedef süre/);
    await red(c.planlama, url, { opNo: 10, okunanSurum: null, adimlar: Array.from({ length: 31 }, () => adim()) }, 400);
    await red(c.planlama, url, { opNo: 90, okunanSurum: null, adimlar: [adim()] }, 400, /OP 90/);
    await tamam(c.planlama, 'POST', url, { opNo: 10, okunanSurum: null, adimlar: [adim()] });
    await assert.rejects(vt().tx((db) => db.sorgu("UPDATE rota_talimat_adimi SET baslik = 'Değişti'")));
  });

  /* ---------------- talimat taslağı ve yayını (1194 b) ---------------- */

  const taslakUrl = (urun: number, ad: 'talimat-taslak-kaydet' | 'talimat-yayinla' | 'talimat-taslak-sil') => `/rota/urunler/${urun}/${ad}`;

  test('1194 b: üç uç talimat yazma yetkisi ister; operatör reddedilir, planlama yazar', async () => {
    const t = await taslak();
    const kaydet = { opNo: 10, okunanSurum: null, taslakSurum: null, adimlar: [adim()] };
    await red(c.operator, taslakUrl(t.urun, 'talimat-taslak-kaydet'), kaydet, 403);
    await red(c.operator, taslakUrl(t.urun, 'talimat-yayinla'), { opNo: 10, taslakSurum: 1 }, 403);
    await red(c.operator, taslakUrl(t.urun, 'talimat-taslak-sil'), { opNo: 10, taslakSurum: 1 }, 403);
    const k = await tamam<TalimatlarCevabi>(c.planlama, 'POST', taslakUrl(t.urun, 'talimat-taslak-kaydet'), kaydet);
    assert.equal(k.taslak?.surum, 1);
    const y = await tamam<TalimatlarCevabi>(c.planlama, 'POST', taslakUrl(t.urun, 'talimat-yayinla'), { opNo: 10, taslakSurum: 1 });
    assert.deepEqual([y.surumler.length, y.taslak], [1, null]);
    await tamam(c.planlama, 'POST', taslakUrl(t.urun, 'talimat-taslak-kaydet'), { ...kaydet, okunanSurum: 1 });
    const s2 = await tamam<TalimatlarCevabi>(c.planlama, 'POST', taslakUrl(t.urun, 'talimat-taslak-sil'), { opNo: 10, taslakSurum: 1 });
    assert.equal(s2.taslak, null);
  });

  test('1194 b: taslak emre geçmez; kaydı sürümle korunur, OP başına tektir; yayın yeni sürüm açar ve taslağı siler', async () => {
    const t = await taslak();
    const url = taslakUrl(t.urun, 'talimat-taslak-kaydet');
    const ilk = [adim({ baslik: 'Programı doğrula', kontrol: { tur: 'onay' }, zorunlu: true })];
    const a = await tamam<TalimatlarCevabi>(c.planlama, 'POST', url, { opNo: 10, okunanSurum: null, taslakSurum: null, adimlar: ilk });
    assert.deepEqual([a.surumler.length, a.taslak?.surum, a.taslak?.tabanSurum, a.taslak?.adimlar.map((x) => x.baslik)], [0, 1, null, ['Programı doğrula']]);
    assert.equal(await vt().tx((db) => talimatSurumuAdimlari(db, t.urun, 10, 1)), null, 'taslak sürüm değildir');
    await red(c.planlama, url, { opNo: 10, okunanSurum: null, taslakSurum: null, adimlar: ilk }, 409);
    const ikinci = [...ilk, adim({ baslik: 'İlk parçayı ölç', kontrol: { tur: 'olcum', ad: 'Çap', alt: 9.98, ust: 10.02, birim: 'mm' }, zorunlu: true })];
    const b = await tamam<TalimatlarCevabi>(c.yonetici, 'POST', url, { opNo: 10, okunanSurum: null, taslakSurum: 1, adimlar: ikinci });
    assert.deepEqual([b.taslak?.surum, b.taslak?.adimlar.length], [2, 2]);
    await red(c.planlama, url, { opNo: 10, okunanSurum: null, taslakSurum: 1, adimlar: ilk }, 409);
    await red(c.planlama, url, { opNo: 90, okunanSurum: null, taslakSurum: null, adimlar: ilk }, 400, /OP 90/);
    await red(c.planlama, taslakUrl(t.urun, 'talimat-yayinla'), { opNo: 10, taslakSurum: 1 }, 409);
    const y = await tamam<TalimatlarCevabi>(c.planlama, 'POST', taslakUrl(t.urun, 'talimat-yayinla'), { opNo: 10, taslakSurum: 2 });
    assert.deepEqual([y.taslak, y.surumler.map((x) => [x.surum, x.adimli, x.metin])], [null, [[1, true, 'Programı doğrula\nİlk parçayı ölç']]]);
    assert.deepEqual(y.surumler[0]?.adimlar[1]?.kontrol, { tur: 'olcum', ad: 'Çap', alt: 9.98, ust: 10.02, birim: 'mm' });
    assert.equal((await vt().tx((db) => talimatSurumuAdimlari(db, t.urun, 10, 1)))?.length, 2);
    await red(c.planlama, taslakUrl(t.urun, 'talimat-yayinla'), { opNo: 10, taslakSurum: 2 }, 404, /taslağı yok/);
    await red(c.planlama, taslakUrl(t.urun, 'talimat-taslak-sil'), { opNo: 10, taslakSurum: 1 }, 404);
  });

  test('1194 b: taslaktan sonra başka sürüm yayınlanırsa yayın reddedilir; son sürüme göre kaydedilen taslak yayınlanır', async () => {
    const t = await taslak();
    await tamam(c.planlama, 'POST', taslakUrl(t.urun, 'talimat-taslak-kaydet'), { opNo: 10, okunanSurum: null, taslakSurum: null, adimlar: [adim({ baslik: 'Taslak' })] });
    await tamam(c.planlama, 'POST', `/rota/urunler/${t.urun}/talimat-adimli-yaz`, { opNo: 10, okunanSurum: null, adimlar: [adim({ baslik: 'Doğrudan' })] });
    await red(c.planlama, taslakUrl(t.urun, 'talimat-yayinla'), { opNo: 10, taslakSurum: 1 }, 409, /1\. sürümü yayınlandı/);
    await red(c.planlama, taslakUrl(t.urun, 'talimat-taslak-kaydet'), { opNo: 10, okunanSurum: null, taslakSurum: 1, adimlar: [adim({ baslik: 'Taslak' })] }, 409);
    const k = await tamam<TalimatlarCevabi>(c.planlama, 'POST', taslakUrl(t.urun, 'talimat-taslak-kaydet'), { opNo: 10, okunanSurum: 1, taslakSurum: 1, adimlar: [adim({ baslik: 'Taslak' })] });
    assert.equal(k.taslak?.tabanSurum, 1);
    const y = await tamam<TalimatlarCevabi>(c.planlama, 'POST', taslakUrl(t.urun, 'talimat-yayinla'), { opNo: 10, taslakSurum: 2 });
    assert.deepEqual(y.surumler.map((x) => [x.surum, x.metin]), [[2, 'Taslak'], [1, 'Doğrudan']]);
  });

  test('1194 b: taslak medyası yayında sürüme geçer; silinen taslağın başka yerde kullanılmayan dosyasının bağı kalkar', async () => {
    const t = await taslak();
    const url = taslakUrl(t.urun, 'talimat-taslak-kaydet');
    const kalan = await resimYukle(c.planlama);
    const giden = await resimYukle(c.planlama);
    const k = await tamam<TalimatlarCevabi>(c.planlama, 'POST', url, { opNo: 10, okunanSurum: null, taslakSurum: null, adimlar: [adim({ medya: [{ ozet: kalan, ad: 'kalan.png' }] })] });
    assert.equal(k.taslak?.adimlar[0]?.medya[0]?.tur, 'resim');
    const y = await tamam<TalimatlarCevabi>(c.planlama, 'POST', taslakUrl(t.urun, 'talimat-yayinla'), { opNo: 10, taslakSurum: 1 });
    assert.deepEqual(y.surumler[0]?.adimlar[0]?.medya.map((m) => [m.ozet, m.ad]), [[kalan, 'kalan.png']]);
    await tamam(c.planlama, 'POST', url, { opNo: 10, okunanSurum: 1, taslakSurum: null, adimlar: [adim({ medya: [{ ozet: kalan, ad: 'kalan.png' }, { ozet: giden, ad: 'giden.png' }] })] });
    assert.equal((await istek(c.mudur, 'GET', `/rota/talimat-medyasi/${giden}`)).statusCode, 200);
    await tamam(c.planlama, 'POST', taslakUrl(t.urun, 'talimat-taslak-sil'), { opNo: 10, taslakSurum: 1 });
    assert.equal((await istek(c.mudur, 'GET', `/rota/talimat-medyasi/${giden}`)).statusCode, 404, 'yalnız taslaktaki dosyanın bağı kalkar');
    assert.equal((await istek(c.mudur, 'GET', `/rota/talimat-medyasi/${kalan}`)).statusCode, 200, 'yayındaki dosya kalır');
  });

  test('4633: tek kayıtta birden çok yeni resim bağlanır ve taslak silinince ikisi de bırakılır (denetim eki tek çağrı)', async () => {
    const t = await taslak();
    const url = taslakUrl(t.urun, 'talimat-taslak-kaydet');
    const [r1, r2, r3] = [await resimYukle(c.planlama), await resimYukle(c.planlama), await resimYukle(c.planlama)];
    const k = await tamam<TalimatlarCevabi>(c.planlama, 'POST', url, {
      opNo: 10, okunanSurum: null, taslakSurum: null,
      adimlar: [adim({ medya: [{ ozet: r1, ad: 'bir.png' }, { ozet: r2, ad: 'iki.png' }] }), adim({ baslik: 'Sık', medya: [{ ozet: r3, ad: 'uc.png' }] })],
    });
    assert.deepEqual(k.taslak?.adimlar.map((a) => a.medya.length), [2, 1]);
    await tamam(c.planlama, 'POST', taslakUrl(t.urun, 'talimat-taslak-sil'), { opNo: 10, taslakSurum: 1 });
    for (const o of [r1, r2, r3]) assert.equal((await istek(c.mudur, 'GET', `/rota/talimat-medyasi/${o}`)).statusCode, 404);
  });

  test('talimat şablonu yazılır, kaydedilir ve pasife alınır; kod tekil, sürüm denetlenir, operatör yazamaz', async () => {
    const govde = { kod: 'ts-deneme', ad: 'Deneme şablon', sartnameId: null, adimlar: [adim({ baslik: 'Birinci' })] };
    await red(c.operator, '/rota/talimat-sablonlari/ekle', govde, 403);
    const e = await tamam<TalimatSablonuCevabi>(c.planlama, 'POST', '/rota/talimat-sablonlari/ekle', govde);
    assert.equal(e.sablon.kod, 'TS-DENEME');
    await red(c.planlama, '/rota/talimat-sablonlari/ekle', govde, 409, /kod/);
    await red(c.planlama, '/rota/talimat-sablonlari/ekle', { ...govde, kod: 'TS-DENEME-2', sartnameId: 999999 }, 400, /şartname/i);
    const k = await tamam<TalimatSablonuCevabi>(c.planlama, 'POST', `/rota/talimat-sablonlari/${e.sablon.id}/kaydet`, {
      surum: e.sablon.surum, ad: 'Deneme şablon 2', sartnameId: sartname('TLS-GNL').id, adimlar: [adim({ baslik: 'Bir' }), adim({ baslik: 'İki', kontrol: { tur: 'onay' }, zorunlu: true })],
    });
    assert.deepEqual([k.sablon.ad, k.sablon.sartname?.kod, k.sablon.adimlar.map((x) => x.baslik)], ['Deneme şablon 2', 'TLS-GNL', ['Bir', 'İki']]);
    await red(c.planlama, `/rota/talimat-sablonlari/${e.sablon.id}/kaydet`, { surum: e.sablon.surum, ad: 'Eski', sartnameId: null, adimlar: [adim()] }, 409);
    const p = await tamam<TalimatSablonuCevabi>(c.planlama, 'POST', `/rota/talimat-sablonlari/${e.sablon.id}/durum`, { surum: k.sablon.surum, aktif: false });
    assert.equal(p.sablon.aktif, false);
  });
  test('3646: şablon adımının 3B hareketi yazılır ve okunur; yeni sürümde gönderilmeyen adımın hareketi kalkar; sınır dışı değer reddedilir', async () => {
    const h = { yon: '-Y', mesafeMm: 60, sureSn: 2.4, sirali: true, parcaSayisi: 4 } as const;
    const govde = { kod: 'TS-HRK', ad: 'Hareketli şablon', sartnameId: null, adimlar: [adim({ baslik: 'Hareketsiz' }), { ...adim({ baslik: 'Hareketli' }), sahneHareketi: h }] };
    for (const kotu of [{ yon: '+W' }, { mesafeMm: 2001 }, { sureSn: 0.1 }, { parcaSayisi: 101 }, { parcaSayisi: -1 }, { kamera: null }]) {
      await red(c.planlama, '/rota/talimat-sablonlari/ekle', { ...govde, adimlar: [{ ...adim({ baslik: 'Kötü' }), sahneHareketi: { ...h, ...kotu } }] }, 400);
    }
    const e = await tamam<TalimatSablonuCevabi>(c.planlama, 'POST', '/rota/talimat-sablonlari/ekle', govde);
    assert.deepEqual(e.sablon.adimlar.map((a) => a.sahneHareketi), [null, h]);
    const okunan = await tamam<TalimatSablonuCevabi>(c.mudur, 'GET', `/rota/talimat-sablonlari/${e.sablon.id}`);
    assert.deepEqual(okunan.sablon.adimlar.map((a) => a.sahneHareketi), [null, h]);
    // Adımlar sırası değişirse hareket adımla gider; hareketi göndermeyen eski istemci hareketi siler (ekran her kayıtta geri gönderir).
    const k = await tamam<TalimatSablonuCevabi>(c.planlama, 'POST', `/rota/talimat-sablonlari/${e.sablon.id}/kaydet`, {
      surum: e.sablon.surum, ad: 'Hareketli şablon', sartnameId: null, adimlar: [{ ...adim({ baslik: 'Hareketli' }), sahneHareketi: h }, adim({ baslik: 'Hareketsiz' })],
    });
    assert.deepEqual(k.sablon.adimlar.map((a) => [a.baslik, a.sahneHareketi]), [['Hareketli', h], ['Hareketsiz', null]]);
    const g = await tamam<TalimatSablonuCevabi>(c.planlama, 'POST', `/rota/talimat-sablonlari/${e.sablon.id}/kaydet`, {
      surum: k.sablon.surum, ad: 'Hareketli şablon', sartnameId: null, adimlar: [adim({ baslik: 'Hareketli' })],
    });
    assert.deepEqual(g.sablon.adimlar.map((a) => a.sahneHareketi), [null]);
  });
  test('3646: Adım Durumu\'ndan şablona adım eklemek şablonun mevcut 3B hareketlerini korur', async () => {
    const h = { yon: '+X', mesafeMm: 40, sureSn: 1.2, sirali: true, parcaSayisi: 3 } as const;
    const tipId = (tipler.find((x) => x.kod !== 'TRN') ?? tipler[0])!.id;
    const e = await tamam<TalimatSablonuCevabi>(c.planlama, 'POST', '/rota/talimat-sablonlari/ekle', {
      kod: 'TS-HRK-EMR', ad: 'Emre gelen hareketli', sartnameId: null, operasyonTipiId: tipId, emreGelir: true,
      adimlar: [adim({ baslik: 'Hareketsiz' }), { ...adim({ baslik: 'Hareketli' }), sahneHareketi: h }],
    });
    const sonuc = await vt().tx((db) => emreGelenSablonaAdimEkle(db, { id: yoneticiId, ad: 'Deneme Yönetici', islemler: [] }, tipId, { baslik: 'Sahadan eklenen', kontrol: { tur: 'yok' }, asama: 'uretim' }, () => undefined));
    assert.equal(sonuc.surum, e.sablon.surum + 1);
    const okunan = await tamam<TalimatSablonuCevabi>(c.mudur, 'GET', `/rota/talimat-sablonlari/${e.sablon.id}`);
    assert.deepEqual(okunan.sablon.adimlar.map((a) => [a.baslik, a.sahneHareketi]), [['Hareketsiz', null], ['Hareketli', h], ['Sahadan eklenen', null]]);
  });
  test('3249 b: operasyon tipine bağlı şablon emre kendiliğinden gelir; kendi talimatı olan adım onu alır; tip başına tek şablon', async () => {
    const adimlar = [adim({ baslik: 'Ayna kontrolü', asama: 'hazirlik' }), adim({ baslik: 'Sıfır noktası', asama: 'on_hazirlik' })];
    const govde = { kod: 'TS-OP-TRN', ad: 'Torna hazırlığı', sartnameId: null, adimlar };
    await red(c.planlama, '/rota/talimat-sablonlari/ekle', { ...govde, emreGelir: true }, 400, /operasyon tipi seçin/);
    await red(c.planlama, '/rota/talimat-sablonlari/ekle', { ...govde, operasyonTipiId: 999999 }, 400, /Operasyon tipi bulunamadı/);
    await red(c.operator, '/rota/talimat-sablonlari/ekle', { ...govde, operasyonTipiId: tip('TRN'), emreGelir: true }, 403);
    const e = await tamam<TalimatSablonuCevabi>(c.planlama, 'POST', '/rota/talimat-sablonlari/ekle', { ...govde, operasyonTipiId: tip('TRN'), emreGelir: true });
    assert.deepEqual([e.sablon.operasyonTipi?.id, e.sablon.operasyonTipi?.kod, e.sablon.emreGelir], [tip('TRN'), 'TRN', true]);
    await red(c.planlama, '/rota/talimat-sablonlari/ekle', { ...govde, kod: 'TS-OP-TRN-2', operasyonTipiId: tip('TRN'), emreGelir: true }, 409, /emre kendiliğinden/);
    const k = await tamam<TalimatSablonuCevabi>(c.planlama, 'POST', `/rota/talimat-sablonlari/${e.sablon.id}/kaydet`, { surum: e.sablon.surum, ad: 'Torna hazırlığı', sartnameId: null, adimlar });
    assert.deepEqual([k.sablon.operasyonTipi?.id, k.sablon.emreGelir], [tip('TRN'), true], 'gönderilmeyen alan değişmez');

    const t = await taslak([icAdim(), icAdim({ ad: 'Tornalama 2' })]);
    await tamam(c.planlama, 'POST', `/rota/urunler/${t.urun}/talimat-yaz`, { opNo: 20, metin: 'Kendi talimatı', okunanSurum: null });
    await yururlugeAl(t.id, t.surum);
    const emir = await emirAc(t.id);
    const liste = (ie: number | undefined) => vt().tx((db) => db.sorgu<{ ad: string; asama: string }>(
      'SELECT ad, asama FROM emir_adimi WHERE is_emri_id = $1 ORDER BY sira', [ie]));
    assert.deepEqual((await liste(emir.isEmriIdleri[0])).map((x) => [x.ad, x.asama]), [['Ayna kontrolü', 'hazirlik'], ['Sıfır noktası', 'on_hazirlik']]);
    assert.deepEqual((await liste(emir.isEmriIdleri[1])).map((x) => [x.ad, x.asama]), [['Kendi talimatı', 'uretim']]);

    const kapat = await tamam<TalimatSablonuCevabi>(c.planlama, 'POST', `/rota/talimat-sablonlari/${e.sablon.id}/kaydet`, {
      surum: k.sablon.surum, ad: 'Torna hazırlığı', sartnameId: null, adimlar, emreGelir: false,
    });
    assert.equal(kapat.sablon.emreGelir, false);
  });

  test('4472: talimat özeti yayında talimatı olan OP\'leri verir; şablonsuz tip listesi yürürlüğe, fasona ve emre gelen şablona bakar', async () => {
    // Fason adımın tipi yalnız bu testte kullanılır: yalnız fasonda geçen tip listeye girmez.
    const fasonTipi = tipler.find((x) => x.kod !== 'TRN')!;
    const t = await taslak([icAdim(), icAdim({ ad: 'Tornalama 2' }), fasonAdim({ operasyonTipiId: fasonTipi.id })]);
    await tamam(c.planlama, 'POST', `/rota/urunler/${t.urun}/talimat-yaz`, { opNo: 20, metin: 'Kendi talimatı', okunanSurum: null });
    const ozet = await tamam<TalimatOzetiCevabi>(c.mudur, 'GET', `/rota/urunler/${t.urun}/talimat-ozeti?revizyonId=${t.id}`);
    assert.deepEqual(ozet.adimlar, [{ opNo: 20, surum: 1 }]);
    const revizyonsuz = await istek(c.mudur, 'GET', `/rota/urunler/${t.urun}/talimat-ozeti`);
    assert.equal(revizyonsuz.statusCode, 400);
    const operator = await istek(c.operator, 'GET', '/rota/talimat-eksik-tipleri');
    assert.equal(operator.statusCode, 403);

    const eksik = async () => (await tamam<TalimatEksikTipleriCevabi>(c.mudur, 'GET', '/rota/talimat-eksik-tipleri')).tipler.map((x) => x.kod);
    const once = await eksik();
    await yururlugeAl(t.id, t.surum);
    const sonra = await eksik();
    assert.ok(sonra.includes('TRN'), `yürürlükte TRN adımı var, şablonu yok: ${sonra.join(',')}`);
    assert.ok(!sonra.includes(fasonTipi.kod) || once.includes(fasonTipi.kod), 'yalnız fasonda geçen tip listeye girmez');
    const e = await tamam<TalimatSablonuCevabi>(c.planlama, 'POST', '/rota/talimat-sablonlari/ekle', {
      kod: 'TS-4472', ad: 'Eksik tip denemesi', sartnameId: null, adimlar: [adim()], operasyonTipiId: tip('TRN'), emreGelir: true,
    });
    assert.ok(!(await eksik()).includes('TRN'), 'emre gelen şablon bağlanınca düşer');
    const p = await tamam<TalimatSablonuCevabi>(c.planlama, 'POST', `/rota/talimat-sablonlari/${e.sablon.id}/durum`, { surum: e.sablon.surum, aktif: false });
    assert.ok((await eksik()).includes('TRN'), 'pasif şablon sayılmaz (emir açılışıyla aynı)');
    await tamam(c.planlama, 'POST', `/rota/talimat-sablonlari/${e.sablon.id}/kaydet`, { surum: p.sablon.surum, ad: 'Eksik tip denemesi', sartnameId: null, adimlar: [adim()], emreGelir: false });
  });

  test('4472: şablonsuz tip listesine yalnız yürürlükteki iç adım girer; taslakta, firmalı ve firmasız fasonda geçen tip girmez', async () => {
    // Bu testin tipleri dosyanın başka testinde ve 4472 göçünün bağladığı tiplerde kullanılmaz.
    const ayri = tipler.filter((x) => !['TRN', 'FRZ', 'CPK', 'KMM', 'LMK', 'GKK', 'GM', 'SKK', 'PKT'].includes(x.kod)).slice(-4);
    assert.equal(ayri.length, 4);
    const [ic, taslakta, firmali, firmasiz] = ayri as [typeof ayri[0], typeof ayri[0], typeof ayri[0], typeof ayri[0]];
    const eksik = async () => (await tamam<TalimatEksikTipleriCevabi>(c.mudur, 'GET', '/rota/talimat-eksik-tipleri')).tipler.map((x) => x.kod);
    const t = await taslak([
      icAdim({ operasyonTipiId: ic.id }), fasonAdim({ operasyonTipiId: firmali.id }), fasonAdim({ operasyonTipiId: firmasiz.id, kaynak: { tur: 'fason', id: null } }),
    ]);
    await yururlugeAl(t.id, t.surum);
    await taslak([icAdim({ operasyonTipiId: taslakta.id })]);
    const l = await eksik();
    assert.ok(l.includes(ic.kod), `yürürlükteki iç adımın tipi listede: ${l.join(',')}`);
    assert.ok(!l.includes(taslakta.kod), 'yalnız taslakta geçen tip listede yok');
    assert.ok(!l.includes(firmali.kod), 'yalnız firmalı fasonda geçen tip listede yok');
    assert.ok(!l.includes(firmasiz.kod), 'yalnız firmasız fasonda geçen tip listede yok');

  });

  test('2588 a: şablondan kopya kökeni kaydedilir, sürüm denetlenir, yayında taslaktan geçer; kopyalar şablonla listelenir', async () => {
    const e = await tamam<TalimatSablonuCevabi>(c.planlama, 'POST', '/rota/talimat-sablonlari/ekle', {
      kod: 'TS-KOKEN', ad: 'Köken şablonu', sartnameId: null, adimlar: [adim({ baslik: 'Şablon adımı' })],
    });
    const kaynak = { id: e.sablon.id, surum: e.sablon.surum };
    const koken = { sablon: { id: e.sablon.id, kod: 'TS-KOKEN', ad: 'Köken şablonu' }, surum: e.sablon.surum };
    const t = await taslak();
    const yaz = `/rota/urunler/${t.urun}/talimat-adimli-yaz`;
    await red(c.planlama, yaz, { opNo: 10, okunanSurum: null, adimlar: [adim()], kaynakSablon: { ...kaynak, surum: kaynak.surum + 1 } }, 409);
    await red(c.planlama, yaz, { opNo: 10, okunanSurum: null, adimlar: [adim()], kaynakSablon: { id: 999999, surum: 1 } }, 404, /şablonu bulunamadı/);
    const y1 = await tamam<TalimatlarCevabi>(c.planlama, 'POST', yaz, { opNo: 10, okunanSurum: null, adimlar: [adim()], kaynakSablon: kaynak });
    assert.deepEqual(y1.surumler[0]?.koken, koken);
    const y2 = await tamam<TalimatlarCevabi>(c.planlama, 'POST', yaz, { opNo: 10, okunanSurum: 1, adimlar: [adim({ baslik: 'Düzenlendi' })] });
    assert.deepEqual(y2.surumler.map((x) => x.koken), [koken, koken], 'verilmeyen köken dayanılan sürümden devralınır');
    const y3 = await tamam<TalimatlarCevabi>(c.planlama, 'POST', yaz, { opNo: 10, okunanSurum: 2, adimlar: [adim({ baslik: 'Elle' })], kaynakSablon: null });
    assert.equal(y3.surumler[0]?.koken, null, 'null kökeni kaldırır');
    const y4 = await tamam<TalimatlarCevabi>(c.planlama, 'POST', yaz, { opNo: 10, okunanSurum: 3, adimlar: [adim({ baslik: 'Elle 2' })] });
    assert.equal(y4.surumler[0]?.koken, null, 'kökensiz sürümden devralınan köken yok');

    const kaydet = taslakUrl(t.urun, 'talimat-taslak-kaydet');
    const yayinla = taslakUrl(t.urun, 'talimat-yayinla');
    const d1 = await tamam<TalimatlarCevabi>(c.planlama, 'POST', kaydet, { opNo: 10, okunanSurum: 4, taslakSurum: null, adimlar: [adim()], kaynakSablon: kaynak });
    assert.deepEqual(d1.taslak?.koken, koken);
    const d2 = await tamam<TalimatlarCevabi>(c.planlama, 'POST', kaydet, { opNo: 10, okunanSurum: 4, taslakSurum: 1, adimlar: [adim({ baslik: 'Düzeltildi' })] });
    assert.deepEqual(d2.taslak?.koken, koken, 'verilmeyen köken taslakta korunur');
    const y5 = await tamam<TalimatlarCevabi>(c.planlama, 'POST', yayinla, { opNo: 10, taslakSurum: 2 });
    assert.deepEqual(y5.surumler.map((x) => [x.surum, x.koken]), [[5, koken], [4, null], [3, null], [2, koken], [1, koken]]);
    // Mimar K1: kökenli sürümden kaynakSablon'suz açılan taslak kökeni devralır ve yayında taşır.
    const d3 = await tamam<TalimatlarCevabi>(c.planlama, 'POST', kaydet, { opNo: 10, okunanSurum: 5, taslakSurum: null, adimlar: [adim({ baslik: 'Kopyayı düzenle' })] });
    assert.deepEqual(d3.taslak?.koken, koken);
    const y6 = await tamam<TalimatlarCevabi>(c.planlama, 'POST', yayinla, { opNo: 10, taslakSurum: 1 });
    assert.deepEqual(y6.surumler[0]?.koken, koken, 'düzenlenen kopya kökenini taşır');
    const d4 = await tamam<TalimatlarCevabi>(c.planlama, 'POST', kaydet, { opNo: 10, okunanSurum: 6, taslakSurum: null, adimlar: [adim()], kaynakSablon: null });
    assert.equal(d4.taslak?.koken, null, 'null taslakta kökeni kaldırır');
    await tamam(c.planlama, 'POST', kaydet, { opNo: 10, okunanSurum: 6, taslakSurum: 1, adimlar: [adim()], kaynakSablon: kaynak });

    const k = await tamam<TalimatSablonuCevabi>(c.planlama, 'POST', `/rota/talimat-sablonlari/${e.sablon.id}/kaydet`, {
      surum: e.sablon.surum, ad: 'Köken şablonu', sartnameId: null, adimlar: [adim({ baslik: 'Yeni şablon adımı' })],
    });
    await red(c.planlama, yaz, { opNo: 10, okunanSurum: 6, adimlar: [adim()], kaynakSablon: kaynak }, 409);
    assert.equal((await istek(c.operator, 'GET', `/rota/talimat-sablonlari/${e.sablon.id}/kopyalar`)).statusCode, 403, 'kopyalar rota okuyanlara açıktır');
    const l = await tamam<TalimatSablonKopyalariCevabi>(c.kalite, 'GET', `/rota/talimat-sablonlari/${e.sablon.id}/kopyalar`);
    assert.deepEqual(l.sablon, { id: e.sablon.id, kod: 'TS-KOKEN', ad: 'Köken şablonu', surum: k.sablon.surum });
    assert.deepEqual(l.kopyalar.map((x) => [x.urun.id, x.opNo, x.talimatSurumu, x.taslak, x.sablonSurumu, x.geride, x.gecerli]), [
      [t.urun, 10, null, true, kaynak.surum, true, false],
      [t.urun, 10, 6, false, kaynak.surum, true, true],
      [t.urun, 10, 5, false, kaynak.surum, true, false],
      [t.urun, 10, 2, false, kaynak.surum, true, false],
      [t.urun, 10, 1, false, kaynak.surum, true, false],
    ]);
    assert.equal((await istek(c.kalite, 'GET', '/rota/talimat-sablonlari/999999/kopyalar')).statusCode, 404);
    await assert.rejects(vt().tx((db) => db.sorgu('UPDATE rota_talimat_kokeni SET sablon_surum = sablon_surum + 1')), 'köken yalnız eklenir');
  });

  // Sentetik PNG: imza ve rastgele gövde (tür ilk baytlardan bulunur).
  async function resimYukle(cerez: string, ek = randomUUID()): Promise<string> {
    const icerik = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(ek)]);
    const ozet = createHash('sha256').update(icerik).digest('hex');
    await tamam(cerez, 'POST', `/dosyalar/${ozet}/parca`, { sira: 0, toplam: 1, veri: icerik.toString('base64') });
    return ozet;
  }

  test('adım medyası: yükleyen bağlar, bağlı dosya yeniden yüklenmeden kullanılır, oturumla okunur; yüklemeyen bağlayamaz, PDF eklenmez', async () => {
    const t = await taslak();
    const url = `/rota/urunler/${t.urun}/talimat-adimli-yaz`;
    const ozet = await resimYukle(c.planlama);
    await red(c.yonetici, url, { opNo: 10, okunanSurum: null, adimlar: [adim({ medya: [{ ozet, ad: 'bağlama.png' }] })] }, 400, /yüklenmemiş/i);
    await red(c.planlama, url, { opNo: 10, okunanSurum: null, adimlar: [adim({ medya: [{ ozet, ad: 'a.png' }, { ozet, ad: 'b.png' }] })] }, 400, /iki kez/);
    const l = await tamam<TalimatlarCevabi>(c.planlama, 'POST', url, { opNo: 10, okunanSurum: null, adimlar: [adim({ medya: [{ ozet, ad: 'bağlama.png' }] })] });
    assert.deepEqual(l.surumler[0]?.adimlar[0]?.medya.map((m) => [m.ozet, m.ad, m.tur]), [[ozet, 'bağlama.png', 'resim']]);
    // Dosyayı yüklemeyen yönetici, rotada bağlı dosyayı yeni sürümde kullanabilir (şablondan kopya gibi).
    const iki = await tamam<TalimatlarCevabi>(c.yonetici, 'POST', url, { opNo: 10, okunanSurum: 1, adimlar: [adim({ medya: [{ ozet, ad: 'yeni ad.png' }] })] });
    assert.equal(iki.surumler[0]?.adimlar[0]?.medya[0]?.ad, 'yeni ad.png');
    const oku = await istek(c.mudur, 'GET', `/rota/talimat-medyasi/${ozet}`);
    assert.equal(oku.statusCode, 200);
    assert.equal(oku.headers['content-type'], 'image/png');
    assert.equal((await istek(c.operator, 'GET', `/rota/talimat-medyasi/${ozet}`)).statusCode, 403, 'operatör rota medyasını okuyamaz (2490 b)');
    assert.equal((await istek(c.mudur, 'GET', `/rota/talimat-medyasi/${'0'.repeat(64)}`)).statusCode, 404);
    const pdf = Buffer.from(`%PDF-1.4 ${randomUUID()}`);
    const pdfOzeti = createHash('sha256').update(pdf).digest('hex');
    await tamam(c.planlama, 'POST', `/dosyalar/${pdfOzeti}/parca`, { sira: 0, toplam: 1, veri: pdf.toString('base64') });
    await red(c.planlama, url, { opNo: 10, okunanSurum: 2, adimlar: [adim({ medya: [{ ozet: pdfOzeti, ad: 'belge.pdf' }] })] }, 400, /türde/);
  });

  test('şablon medyası kopyalanır; şablondan çıkan ve başka yerde kullanılmayan dosyanın bağı kalkar', async () => {
    const ozet = await resimYukle(c.planlama);
    const e = await tamam<TalimatSablonuCevabi>(c.planlama, 'POST', '/rota/talimat-sablonlari/ekle', {
      kod: 'TS-MEDYA', ad: 'Medyalı şablon', sartnameId: null, adimlar: [adim({ baslik: 'Bak', medya: [{ ozet, ad: 'örnek.png' }] })],
    });
    assert.equal(e.sablon.adimlar[0]?.medya[0]?.ozet, ozet);
    assert.equal((await istek(c.mudur, 'GET', `/rota/talimat-medyasi/${ozet}`)).statusCode, 200);
    const satir = (await tamam<TalimatSablonlariCevabi>(c.mudur, 'GET', '/rota/talimat-sablonlari')).sablonlar.find((x) => x.id === e.sablon.id);
    assert.deepEqual([satir?.adimSayisi, satir?.kontrolSayisi, satir?.resimSayisi, satir?.videoSayisi], [1, 0, 1, 0]);
    await tamam(c.planlama, 'POST', `/rota/talimat-sablonlari/${e.sablon.id}/kaydet`, { surum: e.sablon.surum, ad: 'Medyasız', sartnameId: null, adimlar: [adim()] });
    assert.equal((await istek(c.mudur, 'GET', `/rota/talimat-medyasi/${ozet}`)).statusCode, 404);
  });
  test('video yalnız disk deposu açıkken bağlanır; açıkken diske alınır ve okunur', async () => {
    const t = await taslak();
    const url = `/rota/urunler/${t.urun}/talimat-adimli-yaz`;
    const video = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypisom'), Buffer.from(randomUUID())]);
    const ozet = createHash('sha256').update(video).digest('hex');
    await tamam(c.planlama, 'POST', `/dosyalar/${ozet}/parca`, { sira: 0, toplam: 1, veri: video.toString('base64') });
    const eski = process.env['TMIV2_MEDYA_DIZINI'];
    delete process.env['TMIV2_MEDYA_DIZINI'];
    await red(c.planlama, url, { opNo: 10, okunanSurum: null, adimlar: [adim({ medya: [{ ozet, ad: 'video.mp4' }] })] }, 400, /türde/);
    const dizin = await mkdtemp(join(tmpdir(), 'tmiv2-rota-medya-'));
    process.env['TMIV2_MEDYA_DIZINI'] = dizin;
    try {
      const l = await tamam<TalimatlarCevabi>(c.planlama, 'POST', url, { opNo: 10, okunanSurum: null, adimlar: [adim({ medya: [{ ozet, ad: 'video.mp4' }] })] });
      assert.equal(l.surumler[0]?.adimlar[0]?.medya[0]?.tur, 'video');
      const oku = await istek(c.mudur, 'GET', `/rota/talimat-medyasi/${ozet}`);
      assert.equal(oku.statusCode, 200);
      assert.equal(oku.headers['content-type'], 'video/mp4');
      assert.deepEqual(oku.rawPayload, video);
    } finally {
      if (eski === undefined) delete process.env['TMIV2_MEDYA_DIZINI']; else process.env['TMIV2_MEDYA_DIZINI'] = eski;
      await rm(dizin, { recursive: true, force: true });
    }
  });
  test('1034: rework adımına şartname sabitlenir; uretim-emirleri.adim-yaz ister, rota adımı, eski sürüm, kapsam dışı ve zorunlusu boş şartname reddedilir', async () => {
    const { id, surum } = await taslak([icAdim(), icAdim({ ad: 'Frezeleme', bilesenler: [] }), icAdim({ ad: 'Taşlama', bilesenler: [] })]);
    await yururlugeAl(id, surum);
    const { uretimEmriId } = await emirAc(id);
    const ust = await vt().tx((db) => adimliEmirAyrintisi(db, uretimEmriId));
    const rework = {
      oncekiOpNo: null, opNo: 15, tur: 'rework', ad: 'Kırık takım sökümü', operasyonTipiId: tip('TRN'), kaynak: { tur: 'makine', id: makine },
      ayarSuresiDk: '5', birimSureDk: '2', terminGun: null, aciklama: null,
    };
    const bol = await tamam<{ altEmirId: number }>(c.planlama, 'POST', `/adimli-emirler/${uretimEmriId}/bol`, { adimSira: 2, adet: 1, birlesmeOpNo: 30, surum: ust.surum, ekAdimlar: [rework] });
    const kol = await vt().tx((db) => adimliEmirAyrintisi(db, bol.altEmirId));
    const ek = kol.isEmirleri.find((i) => i.tur === 'rework')!;
    const rotaAdimi = kol.isEmirleri.find((i) => i.tur === 'rota')!;
    const yol = (isEmriId: number) => `/rota/emirler/${kol.id}/is-emirleri/${isEmriId}/sartnameler`;
    const sok = sartname('TKR-SOK');
    const degerler = { takim: 'Kılavuz', takimMalzeme: 'HSS', olcu: 'M6 kılavuz', yontem: 'Dalma erozyon (kılavuz eritme)' };
    const govde = (sartnameler: { sartnameId: number; degerler: Record<string, unknown> }[], s = kol.surum) => ({ surum: s, sartnameler });

    await red(c.operator, yol(ek.id), govde([{ sartnameId: sok.id, degerler }]), 403);
    await red(c.planlama, yol(rotaAdimi.id), govde([{ sartnameId: sok.id, degerler }]), 409, new RegExp(EK_ADIM_SARTNAME_ROTA.slice(0, 20)));
    await red(c.planlama, yol(ek.id), govde([{ sartnameId: sok.id, degerler }], kol.surum + 1), 409);
    await red(c.planlama, yol(ek.id), govde([{ sartnameId: sok.id, degerler: { takim: 'Kılavuz' } }]), 400, /zorunlu alan boş/);
    await red(c.planlama, yol(ek.id), govde([{ sartnameId: sartname('KPL-ZN').id, degerler: {} }]), 400, /yalnız fason adıma/);
    const ustSonra = await vt().tx((db) => adimliEmirAyrintisi(db, uretimEmriId));
    await red(c.planlama, `/rota/emirler/${uretimEmriId}/is-emirleri/${ek.id}/sartnameler`, govde([], ustSonra.surum), 404);

    const r = await tamam<IsEmriSartnameleriCevabi>(c.planlama, 'POST', yol(ek.id), govde([{ sartnameId: sok.id, degerler }]));
    const [x] = r.isEmirleri[0]!.sartnameler;
    assert.deepEqual([r.isEmirleri[0]!.isEmriId, x?.sartname.kod, x?.surum.surumNo, x?.degerler.olcu, x?.degerler.sonra], [ek.id, 'TKR-SOK', 1, 'M6 kılavuz', 'Diş mastarla kontrol']);
    assert.equal(x?.sabitleyen.ad, 'Deneme planlama');
    const okunan = await tamam<IsEmriSartnameleriCevabi>(c.mudur, 'GET', `/rota/is-emri-sartnameleri?idler=${ek.id}`);
    assert.equal(okunan.isEmirleri[0]!.sartnameler.length, 1, 'terminal aynı okumayla görür');
    // Liste bütün yazılır: yeniden yazılınca tek satır kalır, boş liste sabitleri kaldırır.
    await tamam(c.planlama, 'POST', yol(ek.id), govde([{ sartnameId: sok.id, degerler: { ...degerler, olcu: 'M8 kılavuz' } }]));
    const ikinci = await vt().tx((db) => isEmriSartnameleri(db, [ek.id]));
    assert.deepEqual(ikinci.get(ek.id)?.map((y) => y.degerler.olcu), ['M8 kılavuz']);
    const bos = await tamam<IsEmriSartnameleriCevabi>(c.planlama, 'POST', yol(ek.id), govde([]));
    assert.deepEqual(bos.isEmirleri[0]!.sartnameler, []);
  });

  // 1203 b: kol iş emri emrin rota revizyonundaki bağı bugünkü yürürlükteki sürümle yeniden sabitler.
  async function surumYayinla(x: SartnameCevabi['sartname'], degistir: (p: ParametreGirdisi[]) => ParametreGirdisi[]): Promise<void> {
    const ac = await tamam<SartnameCevabi>(c.yonetici, 'POST', `/rota/sartnameler/${x.id}/surum-ac`, { surum: x.surum });
    const alanlar = ac.sartname.surumler[0]!.parametreler.map(({ sira: _, ...p }) => p);
    const k = await tamam<SartnameCevabi>(c.yonetici, 'POST', `/rota/sartnameler/${x.id}/taslak-kaydet`, taslakGovdesi(ac.sartname.surum, degistir(alanlar)));
    await tamam(c.yonetici, 'POST', `/rota/sartnameler/${x.id}/yayinla`, { surum: k.sartname.surum });
  }
  async function bolunmusKol(x: SartnameCevabi['sartname'], sonra: () => Promise<void>) {
    const { id, surum } = await taslak([icAdim(), icAdim({ ad: 'Frezeleme', bilesenler: [] })]);
    const b = await bagla(id, surum, 20, [{ sartnameId: x.id, degerler: { renk: 'Yeşil' } }]);
    await yururlugeAl(id, b.json<KomutCevabi>().surum);
    const { uretimEmriId } = await emirAc(id);
    await sonra();
    const ust = await vt().tx((db) => adimliEmirAyrintisi(db, uretimEmriId));
    const bol = await tamam<{ altEmirIdleri: number[] }>(c.planlama, 'POST', `/adimli-emirler/${uretimEmriId}/partilere-dagit`, { partiler: [{ adet: 1 }, { adet: 3 }], surum: ust.surum });
    const kol = await vt().tx((db) => adimliEmirAyrintisi(db, bol.altEmirIdleri[0]!));
    const op20 = (e: typeof ust) => e.isEmirleri.find((i) => i.opNo === 20)!.id;
    const sabit = await vt().tx((db) => isEmriSartnameleri(db, [op20(ust), op20(kol)]));
    return { ust: sabit.get(op20(ust)) ?? [], kol: sabit.get(op20(kol)) ?? [], kolOp10: (await vt().tx((db) => isEmriSartnameleri(db, [kol.isEmirleri.find((i) => i.opNo === 10)!.id]))).size };
  }

  test('1203 b: bölünen partinin kolu bağı bugünkü yürürlükteki sürümle sabitler; üst emir açıldığı sürümde kalır', async () => {
    const x = await kendiSartnamesi();
    const r = await bolunmusKol(x, () => surumYayinla(x, (p) => p.map((a) => (a.anahtar === 'sinif' ? { ...a, varsayilan: 'C4' } : a))));
    assert.deepEqual(r.ust.map((y) => [y.surum.surumNo, y.degerler.renk, y.degerler.sinif]), [[1, 'Yeşil', 'C3']]);
    assert.deepEqual(r.kol.map((y) => [y.surum.surumNo, y.degerler.renk, y.degerler.sinif, y.sabitleyen.ad]), [[2, 'Yeşil', 'C4', 'Deneme planlama']]);
    assert.equal(r.kolOp10, 0, 'bağsız adım sabitsiz kalır');
  });

  test('1203 b: yürürlükteki sürüm sabitlenemezse (zorunlu alan boş) kol üstün sabitini alır, bölme durmaz', async () => {
    const x = await kendiSartnamesi();
    const r = await bolunmusKol(x, () => surumYayinla(x, (p) => [...p, alan({ anahtar: 'parti', tur: 'metin', zorunlu: true })]));
    assert.deepEqual(r.kol.map((y) => [y.surum.surumNo, y.surum.id, y.degerler]), r.ust.map((y) => [1, y.surum.id, y.degerler]));
    assert.equal(r.kol[0]?.sabitleyen.ad, 'Deneme planlama');
  });

  test('1203 b: ek adımın kopyası kaynağın sabitini aynen alır', async () => {
    const { id, surum } = await taslak([icAdim(), icAdim({ ad: 'Frezeleme', bilesenler: [] }), icAdim({ ad: 'Taşlama', bilesenler: [] })]);
    await yururlugeAl(id, surum);
    const { uretimEmriId } = await emirAc(id);
    const ust = await vt().tx((db) => adimliEmirAyrintisi(db, uretimEmriId));
    const rework = {
      oncekiOpNo: null, opNo: 15, tur: 'rework', ad: 'Kırık takım sökümü', operasyonTipiId: tip('TRN'), kaynak: { tur: 'makine', id: makine },
      ayarSuresiDk: '5', birimSureDk: '2', terminGun: null, aciklama: null,
    };
    const bol = await tamam<{ altEmirId: number }>(c.planlama, 'POST', `/adimli-emirler/${uretimEmriId}/bol`, { adimSira: 2, adet: 2, birlesmeOpNo: 30, surum: ust.surum, ekAdimlar: [rework] });
    const kol = await vt().tx((db) => adimliEmirAyrintisi(db, bol.altEmirId));
    const ek = kol.isEmirleri.find((i) => i.tur === 'rework')!;
    const degerler = { takim: 'Kılavuz', takimMalzeme: 'HSS', olcu: 'M6 kılavuz', yontem: 'Dalma erozyon (kılavuz eritme)' };
    await tamam(c.planlama, 'POST', `/rota/emirler/${kol.id}/is-emirleri/${ek.id}/sartnameler`, { surum: kol.surum, sartnameler: [{ sartnameId: sartname('TKR-SOK').id, degerler }] });
    const kolSonra = await vt().tx((db) => adimliEmirAyrintisi(db, kol.id));
    const ikinci = await tamam<{ altEmirId: number }>(c.planlama, 'POST', `/adimli-emirler/${kol.id}/bol`, { adimSira: ek.sira, adet: 1, birlesmeOpNo: 20, surum: kolSonra.surum });
    const torun = await vt().tx((db) => adimliEmirAyrintisi(db, ikinci.altEmirId));
    const kopya = torun.isEmirleri.find((i) => i.tur === 'rework')!;
    const sabit = await vt().tx((db) => isEmriSartnameleri(db, [kopya.id]));
    assert.deepEqual(sabit.get(kopya.id)?.map((y) => [y.sartname.kod, y.degerler.olcu]), [['TKR-SOK', 'M6 kılavuz']]);
  });
});
