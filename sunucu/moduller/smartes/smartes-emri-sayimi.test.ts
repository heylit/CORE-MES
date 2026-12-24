import assert from 'node:assert/strict';
import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { gocleriUygula } from '#cekirdek/goc.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { SmartesEmirDurumlariCevabi } from '#paylasilan/sozlesme/smartes.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { emirBaslat, emirBitir, emirSayim, SMARTES_CALISIYOR, smartesAcilisDevriCozucusu, smartesEmriAc, smartesHareketi, smartesHataliKaydi, smartesTabaniYaz, tezgahSayimReddi, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import { smartesAcilisDevri, teslimEtiketleri } from '../stok/disari.ts';
import { VARSAYILAN_AD_ALANI } from './ayar.ts';
import { smartesIstemcisiKur } from './istemci.ts';
import { acanAlanlari, sahteKullaniciListesi, sahteSmartesAc } from './sahte-smartes.ts';
import { smartesTarihi } from './soap.ts';
import { bilgiKodu, listeKayitlari } from './kurallar.ts';
import { listeYaz, operasyonKoduSql } from './sorgular.ts';
import type { SahteCevap, SahteSmartes } from './sahte-smartes.ts';
import { acikIsTuru, adimSmartesCalismalari, hareketleriYaz, isEmriDurumlari, makineninEmirsizIsi, okumaTuru, sayimlariYaz, yeniBekleyenBellegi, yeniOkumaBellegi } from './servis.ts';
import { surenIsler } from './suren-isler.ts';
import type { TurOrtami } from './servis.ts';

// 4531 D3c: SmartES'ten alınan emrin adımına SmartES makine kayıtları (sayım, hareket) bugünkü SmartES yolundan yazılır; adım aynadaki
// bağdan (alınan satırın SmartES iş emri no'su) bulunur. Senkron açılışından önce başlamış kayıt emrin tabanıdır, yazılmaz. Veriler uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';
const GOC_KLASORU = fileURLToPath(new URL('../../gocler/', import.meta.url));
const tablo = (satirlar: Record<string, string>[]): SahteCevap => ({ tur: 'tablo', satirlar });
// SmartES zamanları tesis saatidir (UTC+3): açılış 03:00 tesis saatine denk gelir.
const ACILIS = '2026-11-02T00:00:00Z';

describe('4531 D3c SmartES emrine sayım ve hareket (gerçek PostgreSQL, sahte SmartES)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let sahte: SahteSmartes;
  let yonetici = '';
  let yoneticiId = 0;
  let operatorId = 0;
  let sayac = 0;
  let smartesId = 4_531_300;
  let simdi = Date.parse('2026-11-02T08:00:00Z');

  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  const sahip = () => ortam!.sahip;
  const istek = (yontem: 'GET' | 'POST', yol: string, govde?: unknown) =>
    app.inject({ method: yontem, url: `/api${yol}`, headers: { cookie: yonetici, ...(yontem === 'POST' ? { 'istek-kimligi': randomUUID() } : {}) }, ...(govde === undefined ? {} : { payload: govde as object }) });
  const turOrtami = (): TurOrtami => ({
    istemci: smartesIstemcisiKur({ adres: sahte.adres, adAlani: VARSAYILAN_AD_ALANI }, { bekle: async () => {}, istekSuresiMs: 5000, listeSuresiMs: 5000 }),
    saat: () => new Date(simdi), okumalar: yeniOkumaBellegi(), bekleyenler: yeniBekleyenBellegi(),
  });
  const ayar = async (anahtar: string, deger: unknown) => assert.equal((await istek('POST', `/ayarlar/${anahtar}/degistir`, { deger })).statusCode, 200);
  const ata = async (tur: string, tmiId: number, smartesKod: string) =>
    assert.equal((await istek('POST', '/smartes/eslemeler/ata', { tur, tmiId, smartesKod, surum: null })).statusCode, 200);

  // SmartES emri: istasyon ve makine SmartES kaynaklı; emrin adımları alınmış ayna satırlarına bağlı (alım turunun yazdığı gibi).
  interface Kurulum { emirId: number; adimlar: number[]; nolar: string[]; makineKodu: string; makineKodlari: string[]; kart: number; istasyonId: number }
  async function kur(operasyonlar: string[], g: { ortakNo?: boolean; kontrol?: number; fason?: number; bagsiz?: number } = {}): Promise<Kurulum> {
    sayac += 1;
    const merkez = (await istek('POST', '/is-merkezleri', { kod: `SC${sayac}`, ad: 'ORN merkez' })).json() as { id: number };
    const ist = (await istek('POST', '/istasyonlar', { kod: `SCI${sayac}`, ad: 'ORN istasyon', isMerkeziId: merkez.id, tip: 'talasli' })).json() as { id: number };
    await ata('istasyon', ist.id, `SCTI${sayac}`);
    // Adım başına ayrı tezgah: iki adım aynı anda çalışabilsin.
    const makineler: number[] = [];
    const makineKodlari: string[] = [];
    for (const i of operasyonlar.keys()) {
      makineler.push((await sahip().tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`SCM${sayac}-${i}`, 'ORN tezgah', ist.id]))!.id);
      makineKodlari.push(`SCCNC${sayac}-${i}`);
      await ata('makine', makineler[i]!, makineKodlari[i]!);
    }
    const makineKodu = makineKodlari[0]!;
    const tip = (await sahip().tek<{ id: number }>('INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, $2, $3) RETURNING id',
      [`SCT${String.fromCharCode(65 + Math.floor(sayac / 26))}${String.fromCharCode(65 + (sayac % 26))}`, 'ORN freze', 'TAL']))!.id;
    await sahip().sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('SMC-', 0) ON CONFLICT (onek) DO NOTHING");
    const kart = (await sahip().tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'mamul', 'SMC-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`smc-${sayac}`, sayac, JSON.stringify({ id: `smc-${sayac}`, com: { ad: 'ORN flanş' } }), yoneticiId]))!.no;
    await sahip().sorgu("INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, acan_kisi_id) VALUES ($1, 'mamul', 'A', $2)", [kart, yoneticiId]);
    const revizyon = (await sahip().tek<{ id: number }>("SELECT id FROM rota_revizyonu WHERE malzeme_id = $1 AND harf = 'A'", [kart]))!.id;
    const kimlikler = operasyonlar.map(() => (smartesId += 1));
    const { uretimEmriId, isEmriIdleri } = await vt().tx(async (db) => smartesEmriAc(db, (await kullaniciYukle(db, yoneticiId))!, {
      malzemeNo: kart, adet: 50, teslim: '2026-12-20', kaynakRotaRevizyonId: revizyon, smartesNo: `ORN-T${sayac}`, emirTuru: 'stok',
      isEmirleri: operasyonlar.map((_, i) => ({
        sira: i + 1, opNo: (i + 1) * 10, ad: `ORN adım ${i + 1}`, operasyonTipiId: tip, kaynak: { tur: 'makine' as const, id: makineler[i]! }, ayarSuresiDk: '5',
        birimSureDk: '1', terminGun: null, bagimlilik: 'bekleyen' as const, devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
        // 4531 D3c2: dış kontrol adımı (kaynaksız, istasyonsuz, günlü).
        ...(g.fason === i ? { kaynak: null, fasonFirmasiz: true, ayarSuresiDk: null, birimSureDk: null, terminGun: 1 } : {}),
        ...(g.kontrol === i ? { kaynak: null, kontrolDisi: true, ayarSuresiDk: null, birimSureDk: null, terminGun: 1 } : {}),
      })),
    }, kimlikler.map((x, i) => (g.bagsiz === i ? null : x))));
    const nolar = operasyonlar.map((_, i) => (g.ortakNo === true ? `ORN-SW${sayac}` : `ORN-SW${sayac}-${i}`));
    for (const [i, op] of operasyonlar.entries()) {
      // 4607 a: SmartES'te olmayan adım (CORE'da sayılır) aynada satır taşımaz.
      if (g.bagsiz === i) continue;
      await sahip().sorgu(
        `INSERT INTO smartes_is_emri (smartes_id, smartes_no, takip_no, stok, operasyon, adet, uretilen, taban_uretilen, pasif, bitti, ham, durum, adim_id, ilk_okuma, son_okuma)
         VALUES ($1, $2, $3, 'ORN-SK', $4, 50, 99, 7, false, false, '{}', 'alindi', $5, now(), now())`,
        [kimlikler[i], nolar[i], `ORN-T${sayac}`, op, isEmriIdleri[i]]);
    }
    await sahip().sorgu("UPDATE istasyon SET sayim_kaynagi = 'smartes', sayim_kaynagi_gecerlilik = '2026-01-01' WHERE id = $1", [ist.id]);
    return { emirId: uretimEmriId, adimlar: isEmriIdleri, nolar, makineKodu, makineKodlari, kart, istasyonId: ist.id };
  }
  const baslat = (k: Kurulum, i = 0) => vt().tx(async (db) =>
    smartesHareketi(db, operatorId, k.emirId, k.adimlar[i]!, { tur: 'baslat', an: new Date(simdi - 3_600_000).toISOString() }, 1));
  const gun = (saat: number) => new Date(simdi + saat * 3_600_000).toISOString().slice(0, 19);
  const satir = (k: Kurulum, id: number, ok: number, ek: Record<string, string> = {}) =>
    ({ WORKORDER_STATUS_ID: String(id), WORKORDER_NO: k.nolar[0]!, MACHINE_CODE: k.makineKodu, OK: String(ok), START_DATETIME: gun(-0.5), ...acanAlanlari('ORN-OP1'), ...ek });
  // SmartES kullanıcı listesi (UsersList) aynası: satırlardaki numaraların kodları.
  const kullanicilariYaz = () => vt().tx((db) => listeYaz(db, 'kullanici', listeKayitlari('kullanici', sahteKullaniciListesi()).kayitlar, new Date(simdi)));
  const oku = async (satirlar: Record<string, string>[]) => {
    await kullanicilariYaz();
    sahte.isleyiciler.set('WorkOrdersStatusList', () => tablo(satirlar));
    simdi += 5 * 60_000;
    assert.equal((await okumaTuru(vt(), 'is-emri-durumu', turOrtami())).tur, 'okundu');
  };
  const sayimlar = (emirId: number) => vt().sorgu<{ adet: number; kaynak: string | null; kisi_id: number; is_emri_id: number | null }>(
    "SELECT adet, kaynak, kisi_id, is_emri_id FROM uretim_sayimi WHERE emir_id = $1 AND tur IN ('saglam', 'karar_bekliyor') ORDER BY id", [emirId]);
  // 4894: "Aktarım açılırken süren işler" listesi aynı sınırı kullanır.
  const surenler = async (...idler: number[]) => { const l = new Set((await vt().tx((db) => surenIsler(db, new Date(simdi)))).satirlar.map((x) => x.smartesId)); return idler.map((id) => l.has(id)); };
  const kaliteleri = async (emirId: number) => (await vt().sorgu<{ tur: string; adet: number }>(
    "SELECT tur, sum(adet)::int AS adet FROM uretim_sayimi WHERE emir_id = $1 AND tur IN ('saglam', 'karar_bekliyor') GROUP BY tur HAVING sum(adet) <> 0 ORDER BY tur", [emirId])).map((x) => [x.tur, x.adet]);
  const stok = async (kart: number) => Number((await sahip().tek<{ m: string }>('SELECT coalesce(sum(miktar), 0)::text AS m FROM stok_bakiye WHERE malzeme_id = $1', [kart]))!.m);

  before(async () => {
    ortam = await testVeritabaniKur('smartes_emri_sayimi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await vt().tx((db) => yoneticiOlustur(db, { ad: 'ORN yönetici', kullaniciAdi: 'sc-yonetici', parola: PAROLA }));
    operatorId = await vt().tx((db) => yoneticiOlustur(db, { ad: 'ORN operatör', kullaniciAdi: 'sc-operator', parola: PAROLA }));
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'sc-yonetici', parola: PAROLA } });
    yonetici = String(g.headers['set-cookie']).split(';')[0] ?? '';
    sahte = await sahteSmartesAc();
    await ayar('smartes.baglanti', true);
    await ayar('smartes.sayim-aktarimi', true);
    await vt().sorgu("UPDATE smartes_sayim_aktarimi SET acilis = '2026-01-01'");
    await ata('kullanici', operatorId, 'ORN-OP1');
    await sahip().sorgu('INSERT INTO smartes_is_emri_okuma (tek, acilis_ani) VALUES (true, $1) ON CONFLICT (tek) DO UPDATE SET acilis_ani = $1', [ACILIS]);
  });
  after(async () => { await sahte?.kapat(); await app?.close(); await ortam?.kaldir(); });

  test('makine kaydı aynadaki bağla SmartES emrinin adımına yazılır (doğrudan kip), stoğa girer; aynı okuma ikinci kez yazmaz; ayna üretilen adedi kaynak değildir', async () => {
    const k = await kur(['ORNOP10']);
    assert.deepEqual(await sayimlar(k.emirId), [], 'ayna üretilen (99) ve taban (7) sayım yazmaz');
    await baslat(k);
    await oku([satir(k, 9501, 10)]);
    assert.deepEqual((await sayimlar(k.emirId)).map((x) => [x.adet, x.kaynak, x.kisi_id, x.is_emri_id]), [[10, 'smartes', operatorId, k.adimlar[0]]]);
    assert.equal(await stok(k.kart), 10);
    await oku([satir(k, 9501, 10)]);
    await oku([satir(k, 9501, 12)]);
    assert.deepEqual((await sayimlar(k.emirId)).map((x) => x.adet), [10, 2]);
  });

  test('4761: SmartES\'ten alınan emirde yazılamayan sayım emrin o adımında nedeniyle görünür; yazılınca boşalır', async () => {
    const k = await kur(['ORNOP10', 'ORNOP20']);
    const emirde = async () => ((await istek('GET', `/smartes/emir-durumlari?emir=${String(k.emirId)}`)).json() as SmartesEmirDurumlariCevabi).emirler[0]!
      .adimlar.map((x) => [x.isEmriId, x.durum, x.yazilamayan?.saglam ?? null, x.yazilamayan?.nedenler[0]?.kisa ?? null]);
    await oku([satir(k, 9505, 6)]);
    assert.deepEqual(await emirde(), [[k.adimlar[0], 'smartesten', 6, 'Bu adım çalışmıyor'], [k.adimlar[1], 'smartesten', null, null]]);
    await baslat(k);
    await vt().tx((db) => sayimlariYaz(db, new Date(simdi), { yeniden: true }));
    assert.deepEqual((await emirde()).map((x) => x[2]), [null, null]);
  });

  test('onay kipinde kayıt onaya düşer, SmartES emri ve adımıyla görünür; onaylanınca adıma yazılır', async () => {
    const k = await kur(['ORNOP10']);
    await baslat(k);
    await ayar('smartes.sayim-yazimi', 'onayla');
    await oku([satir(k, 9511, 4)]);
    assert.deepEqual(await sayimlar(k.emirId), []);
    const liste = (await istek('GET', '/smartes/adet-onaylari?gorunum=bekliyor')).json() as { satirlar: { id: number; smartesId: number; emirId: number | null }[] };
    const bekleyen = liste.satirlar.find((x) => x.smartesId === 9511)!;
    assert.equal(bekleyen.emirId, k.emirId);
    assert.deepEqual((await istek('POST', '/smartes/adet-onaylari/onayla', { idler: [bekleyen.id] })).json(), { islenen: 1, hatalar: [] });
    assert.deepEqual((await sayimlar(k.emirId)).map((x) => [x.adet, x.is_emri_id]), [[4, k.adimlar[0]]]);
    await ayar('smartes.sayim-yazimi', 'dogrudan');
  });

  test('senkron açılışından önce başlamış kayıt yazılmaz (taban); açılış anında başlayan yazılır', async () => {
    const k = await kur(['ORNOP10']);
    await baslat(k);
    const [once, tam] = ['2026-11-02T02:59:00', '2026-11-02T03:00:00'];
    await oku([satir(k, 9521, 6, { START_DATETIME: once }), satir(k, 9522, 3, { START_DATETIME: tam })]);
    assert.deepEqual((await sayimlar(k.emirId)).map((x) => x.adet), [3]);
    assert.deepEqual(await surenler(9521, 9522), [true, false]);
  });

  // 4619: sayım aktarımının ilk okuma anı SmartES emrinde sınır değildir; taban senkron açılışında donduğundan açılıştan sonra başlamış kayıt
  // (ilk okumadan önce başlamış, süren kayıt dahil) yazılır. Tabanı yazılmamış adımda (başlamış adıma elle bağ) bugünkü sınır kalır.
  test('4619: senkron açılışından sonra, sayım aktarımının ilk okumasından önce başlamış kayıt tabanı yazılmış adımda yazılır; tabanı yazılmamış adımda yazılmaz', async () => {
    const tabanli = await kur(['ORNOP10']);
    const tabansiz = await kur(['ORNOP10']);
    // Taban açılıştakinden başka değerle yazılmış adım (beklenmez): bugünkü sınır kalır.
    const farkli = await kur(['ORNOP10']);
    // Bağlı satırlarından birinin tabanı yazılmamış adım.
    const eksik = await kur(['ORNOP10']);
    await sahip().sorgu('UPDATE smartes_is_emri SET taban_yazilan = taban_uretilen WHERE adim_id = $1', [tabanli.adimlar[0]]);
    await sahip().sorgu('UPDATE smartes_is_emri SET taban_yazilan = coalesce(taban_uretilen, 0) + 1 WHERE adim_id = $1', [farkli.adimlar[0]]);
    await sahip().sorgu('UPDATE smartes_is_emri SET taban_yazilan = taban_uretilen WHERE adim_id = $1', [eksik.adimlar[0]]);
    await sahip().sorgu(
      `INSERT INTO smartes_is_emri (smartes_id, smartes_no, takip_no, stok, operasyon, adet, uretilen, taban_uretilen, pasif, bitti, ham, durum, adim_id, ilk_okuma, son_okuma)
       SELECT $2, smartes_no || '-B', takip_no, stok, operasyon, adet, uretilen, taban_uretilen, pasif, bitti, ham, durum, adim_id, ilk_okuma, son_okuma FROM smartes_is_emri WHERE adim_id = $1`,
      [eksik.adimlar[0], (smartesId += 1)]);
    await vt().sorgu("UPDATE smartes_sayim_aktarimi SET acilis = '2026-11-02T05:00:00Z'");
    try {
      await baslat(tabanli);
      await baslat(tabansiz);
      await baslat(farkli);
      const arada = { START_DATETIME: '2026-11-02T04:00:00' };
      await oku([satir(tabanli, 9619, 7, arada), satir(tabansiz, 9620, 5, arada), satir(farkli, 9621, 4, arada), satir(eksik, 9622, 4, arada)]);
      assert.deepEqual((await sayimlar(tabanli.emirId)).map((x) => x.adet), [7]);
      assert.deepEqual(await sayimlar(tabansiz.emirId), []);
      assert.deepEqual(await sayimlar(farkli.emirId), [], 'taban açılıştakiyle aynı değilse sınır senkron açılışı olmaz');
      assert.deepEqual(await sayimlar(eksik.emirId), []);
      assert.deepEqual(await surenler(9619, 9620, 9621, 9622), [false, true, true, true]);
      // Süren kayıt artınca yalnız fark eklenir.
      await oku([satir(tabanli, 9619, 19, arada)]);
      assert.deepEqual((await sayimlar(tabanli.emirId)).map((x) => x.adet), [7, 12]);
    } finally {
      await vt().sorgu("UPDATE smartes_sayim_aktarimi SET acilis = '2026-01-01'");
    }
  });

  // 4619 D2b: SmartES'ten alınan emrin senkron açılışından bugüne kayıtları emir başına bir kez, 24 saatlik pencerelerle, iş emri no'suyla okunur.
  describe('4619: geçmiş sayım okuması', () => {
    const SAAT = 3_600_000;
    const acilis = Date.parse(ACILIS);
    const gecmisKur = async (uretilen: number, taban: number) => {
      acanAlanlari('ORN-OP1');
      await kullanicilariYaz();
      const k = await kur(['ORNOP10']);
      await sahip().sorgu('UPDATE smartes_is_emri SET taban_uretilen = $2, taban_yazilan = $2, uretilen = $3 WHERE adim_id = $1', [k.adimlar[0], taban, uretilen]);
      await baslat(k);
      await vt().tx((db) => smartesTabaniYaz(db, yoneticiId, k.emirId, [{ isEmriId: k.adimlar[0]!, taban, yaz: true, bitmis: false, baslama: ACILIS, bitis: ACILIS }]));
      return k;
    };
    const kayit = (k: Kurulum, id: number, saat: number, ok: number, no = k.nolar[0]!) =>
      ({ WORKORDER_STATUS_ID: String(id), WORKORDER_NO: no, MACHINE_CODE: k.makineKodu, OK: String(ok), START_DATETIME: smartesTarihi(new Date(acilis + saat * SAAT)), ...acanAlanlari('ORN-OP1') });
    // Sahte servis süzgeci uygular: iş emri no'su boşsa (olağan okuma) kayıt yok; doluysa penceredeki başlangıçlar.
    const servis = (kayitlar: Record<string, string>[], hata: { kalan: number } = { kalan: 0 }) => {
      sahte.isleyiciler.set('WorkOrdersStatusList', (p) => {
        if (p.WorkorderNo === '' || p.WorkorderNo === undefined) return tablo([]);
        if (hata.kalan > 0) { hata.kalan -= 1; return { tur: 'fault', ileti: 'ORN zaman aşımı' }; }
        return tablo(kayitlar.filter((x) => x.START_DATETIME! >= p.StartDatetime! && x.START_DATETIME! < p.EndDatetime!));
      });
    };
    const tur = async () => {
      simdi += 5 * 60_000;
      assert.equal((await okumaTuru(vt(), 'is-emri-durumu', turOrtami())).tur, 'okundu');
    };
    const pencereler = (no: string) => sahte.cagrilar.filter((c) => c.metot === 'WorkOrdersStatusList' && c.parametreler.WorkorderNo === no);
    const toplam = async (k: Kurulum) => (await sayimlar(k.emirId)).reduce((t, x) => t + x.adet, 0);
    const neden = async (k: Kurulum) => ((await istek('GET', `/smartes/emir-durumlari?emir=${String(k.emirId)}`)).json() as { emirler: { toplam: { neden: string | null } }[] }).emirler[0]!.toplam.neden;

    test('açılışta 13, alımda 217: üç günlük aralık 24 saatlik pencerelerle okunur, adım toplamı SmartES ile aynı; aynı aralık iki kez okunsa da toplam değişmez', async () => {
      const once = simdi;
      simdi = acilis + 75 * SAAT;
      try {
        const k = await gecmisKur(217, 13);
        // Açılıştan önce başlayan kayıt girmez; başka iş emri no'lu kayıt (süzgeç çalışmasa) bu emre yazılmaz.
        servis([kayit(k, 96191, -1, 50), kayit(k, 96192, 2, 100), kayit(k, 96193, 30, 84), kayit(k, 96194, 60, 20), kayit(k, 96195, 61, 9, 'ORN-BASKA')]);
        await tur();
        assert.equal(await toplam(k), 13 + 100 + 84, 'ilk turda emir başına iki pencere');
        assert.match((await neden(k)) ?? '', /Geçmiş sayım okunuyor/);
        await tur();
        await tur();
        assert.equal(await toplam(k), 217);
        assert.equal(await neden(k), null, 'fark yok');
        const ilk = pencereler(k.nolar[0]!);
        assert.equal(ilk.length, 4);
        assert.equal(ilk[0]!.parametreler.StartDatetime, smartesTarihi(new Date(acilis)));
        assert.equal(ilk[1]!.parametreler.StartDatetime, smartesTarihi(new Date(acilis + 24 * SAAT)));
        await tur();
        assert.equal(pencereler(k.nolar[0]!).length, 4, 'bitmiş okuma yinelenmez');
        // Aynı aralık yeniden okunur (imleç sıfırlanır): toplam değişmez.
        await sahip().sorgu('UPDATE smartes_is_emri SET gecmis_sayim_imlec = NULL, gecmis_sayim_bitti = NULL WHERE adim_id = $1', [k.adimlar[0]]);
        await tur();
        await tur();
        assert.equal(await toplam(k), 217);
      } finally {
        simdi = Math.max(once, simdi);
      }
    });

    test('pencere düşerse imleç ilerlemez, nedeni rozette; sonraki tur tamamlar. Açılıştan önce başlamış payı ayrılamayan fark görünür, yazılmaz', async () => {
      const k = await gecmisKur(40, 5);
      const hata = { kalan: 1 };
      servis([kayit(k, 96201, -2, 10), kayit(k, 96202, 3, 25)], hata);
      await tur();
      assert.equal(await toplam(k), 5);
      assert.match((await neden(k)) ?? '', /Geçmiş sayım okunamadı .*ORN zaman aşımı/);
      await tur();
      assert.equal(await neden(k), 'Geçmiş sayım okunuyor', 'başarılı pencere eski hatayı siler');
      for (let i = 0; i < 5; i++) await tur();
      assert.equal(await toplam(k), 30);
      assert.equal(await neden(k), 'Sayım farkı: 10 adet (SmartES 40, CORE 30)');
    });

    test('geçmiş okumanın başla/bitir hareketi CORE\'da bitmiş adımı geri çekmez; olağan okumada aynı kayıt hareket üretir', async () => {
      const k = await gecmisKur(30, 0);
      const hareketler = async (id: number) => (await sahip().tek<{ n: number }>('SELECT count(*)::int AS n FROM smartes_hareket WHERE smartes_id = $1', [id]))!.n;
      await sahip().sorgu(`DO $$ BEGIN PERFORM set_config('tmiv2.smartes_yazar', 'evet', true);
        UPDATE uretim_emirleri_is_emri SET durum = 'tamam', bitis = baslama + interval '1 hour', saglam_adet = 0 WHERE id = ${String(k.adimlar[0])}; END $$`);
      const biten = { ...kayit(k, 96221, 2, 6), END_DATETIME: smartesTarihi(new Date(acilis + 3 * SAAT)) };
      servis([biten]);
      await tur();
      assert.equal(await hareketler(96221), 0, 'bitmiş adıma geçmiş hareket kuyruğa girmez');
      await sahip().sorgu(`DO $$ BEGIN PERFORM set_config('tmiv2.smartes_yazar', 'evet', true);
        UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', bitis = NULL, saglam_adet = NULL WHERE id = ${String(k.adimlar[0])}; END $$`);
      sahte.isleyiciler.set('WorkOrdersStatusList', () => tablo([biten]));
      await tur();
      assert.ok((await hareketler(96221)) > 0, 'olağan okuma (geçmiş değil) hareketi alır');
    });

    test('okuma bitmeden emri kapanan grup okunmaz; nedeni "tamamlanmadı"', async () => {
      const k = await gecmisKur(20, 2);
      servis([kayit(k, 96231, 1, 8)]);
      await sahip().sorgu(`DO $$ BEGIN PERFORM set_config('tmiv2.smartes_yazar', 'evet', true);
        UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = ${String(k.emirId)}; END $$`);
      await tur();
      assert.equal(pencereler(k.nolar[0]!).length, 0, 'kapalı emre okuma yok');
      assert.equal(await toplam(k), 2);
      assert.equal(await neden(k), 'Geçmiş sayım tamamlanmadı: emir okuma bitmeden kapandı');
    });

    test('geçmiş okuma yalnız o iş emri no\'sunun kaydını yazar: başka emrin (tabansız, okuması yok) kaydı ona da yazılmaz', async () => {
      const k = await gecmisKur(10, 0);
      const baska = await kur(['ORNOP10']);
      await baslat(baska);
      // Sahte servis süzgeci uygulamıyor gibi: her pencerede başka emrin kaydı da gelir.
      sahte.isleyiciler.set('WorkOrdersStatusList', (p) => (p.WorkorderNo === '' || p.WorkorderNo === undefined ? tablo([])
        : tablo([kayit(k, 96241, 1, 10), kayit(baska, 96242, 1, 6)].filter((x) => x.START_DATETIME! >= p.StartDatetime! && x.START_DATETIME! < p.EndDatetime!))));
      for (let i = 0; i < 4; i++) await tur();
      assert.equal(await toplam(k), 10);
      assert.deepEqual(await sayimlar(baska.emirId), [], 'başka no\'lu kayıt geçmiş okumadan yazılmaz');
    });

    test('tur bütçesi: turda en çok 6 pencere, emir başına 2; geride kalan emir sonraki turda önce okunur', async () => {
      simdi = Math.max(simdi, acilis + 100 * SAAT);
      const emirler = [await gecmisKur(1, 0), await gecmisKur(1, 0), await gecmisKur(1, 0), await gecmisKur(1, 0)];
      servis([]);
      const nolar = emirler.map((k) => k.nolar[0]!).sort((x, y) => x.localeCompare(y));
      const cagri = () => sahte.cagrilar.filter((c) => c.metot === 'WorkOrdersStatusList' && c.parametreler.WorkorderNo !== '' && c.parametreler.WorkorderNo !== undefined).length;
      const sayi = () => nolar.map((no) => pencereler(no).length);
      let once = cagri();
      await tur();
      assert.equal(cagri() - once, 6, 'turda 6 pencere');
      assert.deepEqual(sayi(), [2, 2, 2, 0]);
      once = cagri();
      await tur();
      assert.equal(cagri() - once, 6);
      assert.deepEqual(sayi(), [4, 4, 2, 2], 'hiç okunmamış emir önce, sonra en az ilerlemiş');
    });

    // 4619 D2c (karar a): fark yazılmaz, "SmartES'te eksik" sekmesinde eksik olarak görünür; kişi emirde elle kapatır.
    test('farkı kalan ya da okuması düşen alınmış grup "SmartES\'te eksik" sekmesinde, emre bağlı; fark kapanınca ve emir kapanınca düşer', async () => {
      const k = await gecmisKur(9, 0);
      servis([kayit(k, 96251, 1, 4)]);
      for (let i = 0; i < 5; i++) await tur();
      assert.equal(await neden(k), 'Sayım farkı: 5 adet (SmartES 9, CORE 4)');
      type Grup = { grup: string; alinanEmir: { id: number } | null; eksikler: string[]; satirlar: { opNo: number | null }[] };
      const liste = async (eksik = 'gecmis-sayim') => ((await istek('GET', `/smartes/eksik-emirler?eksik=${eksik}`)).json() as { gruplar: Grup[] }).gruplar.filter((g) => g.grup === k.nolar[0]);
      const adim = k.adimlar[0];
      await ayar('smartes.is-emri-senkronu', true);
      try {
        const [g] = await liste();
        assert.deepEqual(g?.alinanEmir, { id: k.emirId });
        assert.deepEqual(g.eksikler, ['gecmis-sayim: Sayım farkı: 5 adet (SmartES 9, CORE 4)']);
        assert.deepEqual(g.satirlar.map((x) => x.opNo), [10]);
        // Fark kapanınca (CORE toplamı SmartES'e eşit) grup düşer.
        await sahip().sorgu('UPDATE smartes_is_emri SET uretilen = 4 WHERE adim_id = $1', [adim]);
        assert.deepEqual(await liste(), []);
        assert.deepEqual(await liste(''), [], 'farksız alınmış grup "Sırada" olarak da görünmez');
        // Okuma düşmüşse hata iletisi eksik olur.
        await sahip().sorgu("UPDATE smartes_is_emri SET uretilen = 9, gecmis_sayim_bitti = NULL, gecmis_sayim_hata = 'ORN okunamadı' WHERE adim_id = $1", [adim]);
        assert.deepEqual((await liste())[0]?.eksikler, ['gecmis-sayim: ORN okunamadı']);
        // Kapanmış emirde elle giriş yok: gösterilmez.
        await sahip().sorgu(`DO $$ BEGIN PERFORM set_config('tmiv2.smartes_yazar', 'evet', true);
          UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = ${String(k.emirId)}; END $$`);
        assert.deepEqual(await liste(), []);
      } finally {
        await ayar('smartes.is-emri-senkronu', false);
      }
    });

    test('tabanı yazılmamış adım (başlamış adıma elle bağ) geçmiş okumaya girmez', async () => {
      const k = await kur(['ORNOP10']);
      servis([kayit(k, 96211, 1, 4)]);
      await tur();
      assert.equal(pencereler(k.nolar[0]!).length, 0);
      assert.deepEqual(await sayimlar(k.emirId), []);
      assert.equal(await neden(k), null, 'tabansız adımda geçmiş sayım nedeni yok');
      // Göç kısıtı: boş hata metni yazılmaz; dolu metin yazılır.
      await assert.rejects(sahip().sorgu("UPDATE smartes_is_emri SET gecmis_sayim_hata = '' WHERE adim_id = $1", [k.adimlar[0]]), /smartes_is_emri_gecmis_sayim_hata/);
      await sahip().sorgu("UPDATE smartes_is_emri SET gecmis_sayim_hata = 'ORN' WHERE adim_id = $1", [k.adimlar[0]]);
    });
  });

  test('istasyon SmartES sayımına geçmemişse SmartES emrinde de kayıt yazılmaz (açılış istasyon kuralının yerine geçmez)', async () => {
    const k = await kur(['ORNOP10']);
    await baslat(k);
    await sahip().sorgu("UPDATE istasyon SET sayim_kaynagi = 'terminal' WHERE id = $1", [k.istasyonId]);
    await oku([satir(k, 9581, 5)]);
    assert.deepEqual(await sayimlar(k.emirId), []);
  });

  test('aynı no hem giden kutusunda hem aynada alınmışsa eşleşme belirsizdir: yazılmaz', async () => {
    const k = await kur(['ORNOP10']);
    await baslat(k);
    // CORE'un gönderdiği başka emrin adımı aynı numarayla gitmiş.
    const diger = await kur(['ORNOP10']);
    await sahip().sorgu("INSERT INTO smartes_giden (is_emri_id, smartes_is_emri_no, durum, son_deneme) VALUES ($1, $2, 'gonderildi', now())", [diger.adimlar[0], k.nolar[0]]);
    await oku([satir(k, 9531, 5)]);
    assert.deepEqual(await vt().sorgu('SELECT id FROM smartes_adet_onayi WHERE smartes_id = 9531'), [], 'belirsiz kayıt kuyruğa da girmez');
    assert.deepEqual(await sayimlar(k.emirId), []);
    assert.deepEqual(await sayimlar(diger.emirId), []);
  });

  test('CORE\'un gönderdiği emrin kaydı aynada "core" satırı varken de giden kutusundan yazılır', async () => {
    const yon = (await kullaniciYukle(vt(), yoneticiId))!;
    const k = await kur(['ORNOP10']);
    const proje = (await sahip().tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('SMC.1', 'ORN proje', $1) RETURNING id", [yoneticiId]))!.id;
    const tip = (await sahip().tek<{ id: number }>("SELECT operasyon_tipi_id AS id FROM uretim_emirleri_is_emri WHERE id = $1", [k.adimlar[0]]))!.id;
    const rev = (await sahip().tek<{ id: number }>('SELECT kaynak_rota_revizyonu_id AS id FROM uretim_emri WHERE id = $1', [k.emirId]))!.id;
    const makine = (await sahip().tek<{ id: number }>('SELECT makine_id AS id FROM uretim_emirleri_is_emri WHERE id = $1', [k.adimlar[0]]))!.id;
    const core = await vt().tx((db) => uretimEmriAc(db, yon, {
      projeId: proje, malzemeNo: k.kart, adet: 5, teslim: '2026-12-20', kaynakRotaRevizyonId: rev, isEmirleri: [{
        sira: 1, opNo: 10, ad: 'ORN adım', operasyonTipiId: tip, kaynak: { tur: 'makine' as const, id: makine }, ayarSuresiDk: '5', birimSureDk: '1',
        terminGun: null, bagimlilik: 'bekleyen' as const, devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
      }],
    }));
    const no = 'ORN-CORE-1';
    await sahip().sorgu("INSERT INTO smartes_giden (is_emri_id, smartes_is_emri_no, durum, son_deneme) VALUES ($1, $2, 'gonderildi', now())", [core.isEmriIdleri[0], no]);
    await sahip().sorgu(
      `INSERT INTO smartes_is_emri (smartes_id, smartes_no, takip_no, stok, operasyon, adet, pasif, bitti, ham, durum, is_emri_id, ilk_okuma, son_okuma)
       VALUES (4531399, $1, 'ORN-CT', 'ORN-SK', 'ORNOP10', 5, false, false, '{}', 'core', $2, now(), now())`, [no, core.isEmriIdleri[0]]);
    await vt().tx(async (db) => smartesHareketi(db, operatorId, core.uretimEmriId, core.isEmriIdleri[0]!, { tur: 'baslat', an: new Date(simdi - 3_600_000).toISOString() }, 1));
    await oku([{ ...satir(k, 9541, 2), WORKORDER_NO: no }]);
    assert.deepEqual((await sayimlar(core.uretimEmriId)).map((x) => [x.adet, x.is_emri_id]), [[2, core.isEmriIdleri[0]]]);
  });

  test('aynı no iki alınmış satırda: operasyon koduyla daralır; kod yoksa ya da tutmuyorsa yazılmaz', async () => {
    const k = await kur(['ORNOP10', 'ORNOP20'], { ortakNo: true });
    await baslat(k, 1);
    await oku([satir(k, 9551, 3, { OPERATION_CODE: 'ORNOP20', MACHINE_CODE: k.makineKodlari[1]! }), satir(k, 9552, 4, { MACHINE_CODE: k.makineKodlari[1]! }), satir(k, 9553, 5, { OPERATION_CODE: 'ORNOP99', MACHINE_CODE: k.makineKodlari[1]! })]);
    assert.deepEqual((await sayimlar(k.emirId)).map((x) => [x.adet, x.is_emri_id]), [[3, k.adimlar[1]]]);
  });

  // 4622: aynada operasyon "KOD - Ad" (OPERATION_INFORMATION), okunan satırda yalnız kod (OPERATION_CODE); eşleşme kodla.
  test('4622: SQL operasyon kodu kurallar.ts bilgiKodu ile aynı sonucu verir', async () => {
    for (const ornek of ['ORN30 - Torna 3.Operasyon', '  ORN30  ', 'ORN30', 'ORN30 -  Ad', 'A - B - C', 'ORN-30', ' - Ad', '', null]) {
      const r = await vt().tek<{ k: string }>(`SELECT ${operasyonKoduSql('$1::text')} AS k`, [ornek]);
      assert.equal(r?.k, bilgiKodu(ornek), `örnek: ${String(ornek)}`);
    }
  });

  test('4622: aynada "KOD - Ad", okumada kod: aynı no altındaki iki operasyonun kaydı kendi adımına; yeniden okuma toplamı değiştirmez', async () => {
    const k = await kur(['ORN30 - Torna 3.Operasyon', 'ORN40 - Torna 4.Operasyon'], { ortakNo: true });
    await baslat(k, 0);
    await baslat(k, 1);
    const satirlar = [satir(k, 9581, 4, { OPERATION_CODE: 'ORN30' }), satir(k, 9582, 6, { OPERATION_CODE: 'ORN40', MACHINE_CODE: k.makineKodlari[1]! })];
    await oku(satirlar);
    const adimda = async () => (await sayimlar(k.emirId)).reduce((m, x) => m.set(x.is_emri_id, (m.get(x.is_emri_id) ?? 0) + x.adet), new Map<number | null, number>());
    assert.deepEqual([...(await adimda()).entries()].sort(), [[k.adimlar[0]!, 4], [k.adimlar[1]!, 6]].sort());
    await oku(satirlar);
    assert.deepEqual([...(await adimda()).entries()].sort(), [[k.adimlar[0]!, 4], [k.adimlar[1]!, 6]].sort());
  });

  // 4622 D2: alınmış emrin satırı adıma bağlanamazsa Üretim sayıları listesi nedenini ve bütün listedeki sayısını verir.
  test('4622 D2: bağlanamayan satırın nedeni (kod yok, kod tutmuyor, belirsiz) listede; sayı sayfadan bağımsız', async () => {
    const k = await kur(['ORN30 - Torna 3.Operasyon', 'ORN40 - Torna 4.Operasyon'], { ortakNo: true });
    const iki = await kur(['ORN70 - Freze A', 'ORN70 - Freze B'], { ortakNo: true });
    await oku([
      satir(k, 9591, 4, { OPERATION_CODE: 'ORN30' }),
      satir(k, 9592, 4),
      satir(k, 9593, 4, { OPERATION_CODE: 'ORN55' }),
      satir(iki, 9594, 4, { OPERATION_CODE: 'ORN70' }),
      // Aynada hiç olmayan no (alınmamış ya da CORE'un gönderdiği değil): sorulmaz, "Aktarılmaz" kalır.
      { ...satir(k, 9595, 4, { OPERATION_CODE: 'ORN99' }), WORKORDER_NO: 'ORN-YOK-D2' },
    ]);
    const tum = await vt().tx((db) => isEmriDurumlari(db, { sayfa: 1, sayfaBoyu: 500 }));
    const neden = new Map(tum.satirlar.map((r) => [r.smartesId, r.baglanamadi ?? null]));
    assert.deepEqual([9591, 9592, 9593, 9594, 9595].map((id) => neden.get(id)), [null, 'kod-yok', 'kod-tutmuyor', 'belirsiz', null]);
    const sayi = tum.satirlar.filter((r) => r.baglanamadi != null).length;
    assert.ok(sayi >= 3);
    assert.equal(tum.baglanamayan, sayi);
    assert.equal((await vt().tx((db) => isEmriDurumlari(db, { sayfa: 1, sayfaBoyu: 1 }))).baglanamayan, sayi, 'sayfa boyu sayıyı değiştirmez');
  });

  // 4622 göçü: geçmiş okuma imleci yalnız alınmış, bağlı ve emri açık satırda boşalır; sayım verisine dokunulmaz.
  test('4622 göçü: emri açık alınmış satırın geçmiş okuma alanları boşalır, kapalı emrinki kalır', async () => {
    const acik = await kur(['ORNOP10']);
    const kapali = await kur(['ORNOP10']);
    const imlec = new Date(simdi - 3_600_000);
    for (const k of [acik, kapali]) {
      await sahip().sorgu("UPDATE smartes_is_emri SET gecmis_sayim_imlec = $2, gecmis_sayim_bitti = $2, gecmis_sayim_hata = 'ORN hata' WHERE adim_id = $1", [k.adimlar[0], imlec]);
    }
    await sahip().tx(async (db) => {
      await db.sorgu("SELECT set_config('tmiv2.smartes_yazar', 'evet', true)");
      await db.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [kapali.emirId]);
    });
    // Göç kurulumda boş tabloya uygulandı; kaydı silinip yalnız bu göç yeniden uygulanır. Öteki göçler kayıtlıdır, yeniden koşmaz.
    // Sonra gelen göçler de uygulanmış olduğundan kopya en geç damgayla adlandırılır (damga denetimi); kayıt sonra eski adına döner.
    const hepsi = (await readdir(GOC_KLASORU)).filter((d) => d.endsWith('.sql')).sort();
    const goc = hepsi.find((d) => d.endsWith('_smartes_is_emri_gecmis_sayim_yeniden.sql'));
    assert.ok(goc);
    const yeni = `99991231235959${goc.slice(14)}`;
    const klasor = await mkdtemp(join(tmpdir(), 'smartes-goc-'));
    try {
      for (const ad of hepsi) if (ad !== goc) await copyFile(join(GOC_KLASORU, ad), join(klasor, ad));
      await copyFile(join(GOC_KLASORU, goc), join(klasor, yeni));
      await sahip().sorgu('DELETE FROM goc_kaydi WHERE ad = $1', [goc]);
      assert.deepEqual(await gocleriUygula(ortam!.ayar, klasor, { sema: ortam!.sema }), [yeni]);
    } finally {
      await sahip().sorgu('UPDATE goc_kaydi SET ad = $1 WHERE ad = $2', [goc, yeni]);
      await rm(klasor, { recursive: true, force: true });
    }
    const alanlar = (k: Kurulum) => sahip().tek<{ i: Date | null; b: Date | null; h: string | null }>(
      'SELECT gecmis_sayim_imlec AS i, gecmis_sayim_bitti AS b, gecmis_sayim_hata AS h FROM smartes_is_emri WHERE adim_id = $1', [k.adimlar[0]]);
    assert.deepEqual(await alanlar(acik), { i: null, b: null, h: null });
    assert.deepEqual(await alanlar(kapali), { i: imlec, b: imlec, h: 'ORN hata' });
  });

  test('iki operasyonlu grup: her satırın kaydı kendi adımına yazılır', async () => {
    const k = await kur(['ORNOP10', 'ORNOP20']);
    await baslat(k, 0);
    await baslat(k, 1);
    await oku([satir(k, 9561, 3), { ...satir(k, 9562, 2), WORKORDER_NO: k.nolar[1]!, MACHINE_CODE: k.makineKodlari[1]! }]);
    assert.deepEqual((await sayimlar(k.emirId)).map((x) => [x.adet, x.is_emri_id]).sort(), [[2, k.adimlar[1]], [3, k.adimlar[0]]].sort());
  });

  // 4623 B1: SmartES'te açık iş dakikada bir okunur; adım hareket yolundan başlar, adet yazılmaz (adet beş dakikalık okumada kalır).
  describe('4623 B1 açık iş okuması', () => {
    const adimDurumu = async (k: Kurulum) => (await sahip().tek<{ d: string }>('SELECT durum AS d FROM uretim_emirleri_is_emri WHERE id = $1', [k.adimlar[0]]))!.d;
    const hareketler = async (id: number) => (await sahip().sorgu<{ tur: string; durum: string }>('SELECT tur, durum FROM smartes_hareket WHERE smartes_id = $1 ORDER BY sira', [id]))
      .map((h) => `${h.tur}:${h.durum}`);
    // ACTIVITY 1: üretimde (hedef durum çalışıyor).
    const URETIMDE = { ACTIVITY: '1' };
    const iz = () => sahip().tek<{ son_sonuc: string; son_hata: string | null }>("SELECT son_sonuc, son_hata FROM smartes_akis_izi WHERE akis = 'acik-is'");
    const acikOku = async (satirlar: Record<string, string>[], o: TurOrtami = turOrtami()) => {
      await kullanicilariYaz();
      sahte.isleyiciler.set('WorkOrdersStatusList', () => tablo(satirlar));
      simdi += 60_000;
      return acikIsTuru(vt(), o);
    };

    test('açık satır adımı başlatır, adet yazılmaz; aynı satır yeniden okununca ikinci hareket yok; iz tamam', async () => {
      const k = await kur(['ORNOP10']);
      assert.notEqual(await adimDurumu(k), 'calisiyor');
      const bas = gun(-0.5);
      // Ana okumanın imleci (beş dakikalık adet okuması) açık iş okumasıyla ilerlemez; ilerlerse aradaki adetler atlanırdı.
      const imlec = async () => (await sahip().tek<{ b: Date | null }>("SELECT son_bitis AS b FROM smartes_okuma WHERE kaynak = 'is-emri-durumu'"))?.b?.getTime() ?? null;
      const onceki = await imlec();
      assert.deepEqual(await acikOku([satir(k, 46231, 10, { ...URETIMDE, START_DATETIME: bas })]), { tur: 'okundu', okunan: 1, acik: 1 });
      assert.equal(await imlec(), onceki);
      const p = sahte.cagrilar.at(-1)?.parametreler;
      assert.equal(p?.['StartDatetime'], smartesTarihi(new Date(simdi - 2 * 60_000)), 'pencere son iki dakika');
      assert.equal(p?.['EndDatetime'], smartesTarihi(new Date(simdi)));
      assert.deepEqual(await hareketler(46231), ['baslat:yazildi']);
      assert.equal(await adimDurumu(k), 'calisiyor');
      assert.deepEqual(await sayimlar(k.emirId), [], 'açık iş okuması adet yazmaz');
      await acikOku([satir(k, 46231, 12, { ...URETIMDE, START_DATETIME: bas })]);
      assert.deepEqual(await hareketler(46231), ['baslat:yazildi']);
      assert.deepEqual(await iz(), { son_sonuc: 'tamam', son_hata: null });
      const c = sahte.cagrilar.at(-1);
      assert.equal(c?.metot, 'WorkOrdersStatusList');
      assert.equal(c?.parametreler['IncludeActives'], 'true');
    });

    test('bitmiş satır açık iş okumasında işlenmez (bitiş beş dakikalık okumadan gelir)', async () => {
      const k = await kur(['ORNOP10']);
      const once = await adimDurumu(k);
      assert.deepEqual(await acikOku([satir(k, 46232, 3, { ...URETIMDE, END_DATETIME: gun(-0.1) })]), { tur: 'okundu', okunan: 1, acik: 0 });
      assert.deepEqual(await hareketler(46232), []);
      assert.equal(await adimDurumu(k), once);
    });

    test('CORE\'da tamamlanmış adımı açık SmartES satırı geri açmaz (Risk k3)', async () => {
      const k = await kur(['ORNOP10']);
      await baslat(k);
      await sahip().sorgu(`DO $$ BEGIN PERFORM set_config('tmiv2.smartes_yazar', 'evet', true);
        UPDATE uretim_emirleri_is_emri SET durum = 'tamam', bitis = baslama + interval '1 hour', saglam_adet = 0 WHERE id = ${String(k.adimlar[0])}; END $$`);
      await acikOku([satir(k, 46233, 1, URETIMDE)]);
      assert.deepEqual(await hareketler(46233), []);
      assert.equal(await adimDurumu(k), 'tamam');
    });

    test('beş dakikalık okuma ile aynı anda: tek başlat hareketi, hata yok (Risk k1)', async () => {
      const k = await kur(['ORNOP10']);
      sahte.isleyiciler.set('WorkOrdersStatusList', () => tablo([satir(k, 46234, 2, URETIMDE)]));
      simdi += 5 * 60_000;
      const [a, b] = await Promise.all([acikIsTuru(vt(), turOrtami()), okumaTuru(vt(), 'is-emri-durumu', turOrtami())]);
      assert.equal(a.tur, 'okundu');
      assert.equal(b.tur, 'okundu');
      assert.deepEqual(await hareketler(46234), ['baslat:yazildi']);
      assert.equal(await adimDurumu(k), 'calisiyor');
    });

    test('B2 (Risk k2): aynı makinede iki açık satırdan yalnız en yeni başlatır; eski satır yenisi bitince de hareket üretmez', async () => {
      const k = await kur(['ORNOP10']);
      const [eski, yeni] = [gun(-0.6), gun(-0.3)];
      await acikOku([satir(k, 46241, 1, { ...URETIMDE, START_DATETIME: eski }), satir(k, 46242, 1, { ...URETIMDE, START_DATETIME: yeni })]);
      assert.deepEqual(await hareketler(46241), []);
      assert.deepEqual(await hareketler(46242), ['baslat:yazildi']);
      // Yenisi SmartES'te biter (beş dakikalık okumadan gelir); eski satır açık kalır ve yine hareket üretmez.
      await sahip().sorgu('UPDATE smartes_is_emri_durumu SET bitis = $2 WHERE smartes_id = $1', [46242, new Date(simdi)]);
      await acikOku([satir(k, 46241, 1, { ...URETIMDE, START_DATETIME: eski })]);
      assert.deepEqual(await hareketler(46241), []);
    });

    test('B2: beş dakikalık okumada da iki açık satırdan yalnız en yeni başlatır (satır sırası fark etmez)', async () => {
      const k = await kur(['ORNOP10']);
      await oku([satir(k, 46245, 0, { ...URETIMDE, START_DATETIME: gun(-0.6) }), satir(k, 46246, 0, { ...URETIMDE, START_DATETIME: gun(-0.3) })]);
      assert.deepEqual(await hareketler(46245), []);
      assert.deepEqual(await hareketler(46246), ['baslat:yazildi']);
    });

    test('B2 (Risk 2. tur): ardışık iki bitmiş çalışma ilk kez okununca ikisi de yazılır (çakışmayan eski satır atlanmaz)', async () => {
      const k = await kur(['ORNOP10']);
      const ilk = satir(k, 46247, 2, { START_DATETIME: gun(-0.6), END_DATETIME: gun(-0.5) });
      const ikinci = satir(k, 46248, 3, { START_DATETIME: gun(-0.4), END_DATETIME: gun(-0.3) });
      await oku([ikinci, ilk]);
      // Adım başlayınca iki çalışmanın sayımı aynı turda, bitişten önce yazılır (4676); bitiş ilk parça kararını bekler.
      assert.deepEqual(await hareketler(46247), ['baslat:yazildi', 'bitir:hata']);
      assert.match((await sahip().tek<{ hata: string }>("SELECT hata FROM smartes_hareket WHERE smartes_id = 46247 AND tur = 'bitir'"))!.hata, /^5 parça ilk parça kararı bekliyor/);
      // İkinci satır da atlanmaz: hareketleri ize düşer (adım tek yaşamlıdır; ikinci başlatmanın sonucu bugünkü kuraldır, 4623 dışı).
      assert.equal((await hareketler(46248)).length, 2);
    });

    test('B2 (Risk 2. tur): yeni çalışma önce okunduysa da önceki bitmiş çalışma sonradan okununca yazılır', async () => {
      const k = await kur(['ORNOP10']);
      await oku([satir(k, 46249, 3, { START_DATETIME: gun(-0.4), END_DATETIME: gun(-0.3) })]);
      await oku([satir(k, 46250, 2, { START_DATETIME: gun(-0.6), END_DATETIME: gun(-0.5) })]);
      assert.notDeepEqual(await hareketler(46250), []);
    });

    const ikisiKur = async () => {
      const k = await kur(['ORNOP10']);
      await sahip().sorgu("UPDATE istasyon SET sayim_kaynagi = 'ikisi' WHERE id = $1", [k.istasyonId]);
      return k;
    };
    // SmartES emrini terminal başlatamaz; çalışma başlatılıp sahibi (yalnız eklenen defterde) terminal yapılır (4623 A testleriyle aynı yol).
    const terminaldenBaslat = async (k: Kurulum) => {
      await baslat(k);
      await sahip().tx(async (db) => {
        await db.sorgu('ALTER TABLE uretim_kaydi DISABLE TRIGGER USER');
        await db.sorgu("UPDATE uretim_kaydi SET baslatan_kaynak = 'terminal' WHERE is_emri_id = $1 AND olay = 'baslat'", [k.adimlar[0]]);
        await db.sorgu('ALTER TABLE uretim_kaydi ENABLE TRIGGER USER');
      });
    };
    const hata = async (id: number) => (await sahip().tek<{ hata: string | null }>('SELECT hata FROM smartes_hareket WHERE smartes_id = $1 AND sira = 1', [id]))?.hata ?? null;

    test('B7: Terminal + SmartES, terminal önce başlattı: SmartES hareketi yazılmaz, "iki yerde başlatıldı"; tek çalışma', async () => {
      const k = await ikisiKur();
      await terminaldenBaslat(k);
      await acikOku([satir(k, 46243, 1, URETIMDE)]);
      assert.deepEqual(await hareketler(46243), ['baslat:hata']);
      assert.equal(await hata(46243), 'İki yerde başlatıldı: çalışmayı terminal başlattı; SmartES hareketi yazılmadı.');
      assert.equal(await adimDurumu(k), 'calisiyor');
    });

    test('B4 (Risk k5): kişi eşlemesi beklerken terminal aynı işi açtıysa eşleme sonrası geriye tarihli SmartES hareketi yazılmaz', async () => {
      const k = await ikisiKur();
      await acikOku([satir(k, 46244, 1, { ...URETIMDE, ...acanAlanlari('ORN-OP9') })]);
      assert.deepEqual(await hareketler(46244), ['baslat:kisi-bekliyor']);
      await terminaldenBaslat(k);
      await ata('kullanici', yoneticiId, 'ORN-OP9');
      await vt().tx((db) => hareketleriYaz(db, new Date(simdi)));
      assert.deepEqual(await hareketler(46244), ['baslat:hata']);
      assert.equal(await hata(46244), 'İki yerde başlatıldı: çalışmayı terminal başlattı; SmartES hareketi yazılmadı.');
    });

    // 4623 B2b (Risk k4): SmartES işi bu makinede çalışıyor bildirirken (kişi eşlemesi bekliyor) terminal başlatması kural satırıyla geçer.
    const SMARTES_CALISIYOR_AYARI = 'uretim-emirleri.terminal-smartes-calisiyor';
    // CORE'un SmartES'e gönderdiği emir (giden kutusu): Terminal + SmartES istasyonunda terminal de başlatabilir (SmartES emrini başlatamaz).
    interface CoreEmri { emirId: number; adim: number; no: string }
    const coreEmriKur = async (k: Kurulum, no: string): Promise<CoreEmri> => {
      const yon = (await kullaniciYukle(vt(), yoneticiId))!;
      const proje = (await sahip().tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ($1, 'ORN proje', $2) RETURNING id", [`SMB.${no}`, yoneticiId]))!.id;
      const tip = (await sahip().tek<{ id: number }>('SELECT operasyon_tipi_id AS id FROM uretim_emirleri_is_emri WHERE id = $1', [k.adimlar[0]]))!.id;
      const rev = (await sahip().tek<{ id: number }>('SELECT kaynak_rota_revizyonu_id AS id FROM uretim_emri WHERE id = $1', [k.emirId]))!.id;
      const makine = (await sahip().tek<{ id: number }>('SELECT makine_id AS id FROM uretim_emirleri_is_emri WHERE id = $1', [k.adimlar[0]]))!.id;
      const core = await vt().tx((db) => uretimEmriAc(db, yon, {
        projeId: proje, malzemeNo: k.kart, adet: 5, teslim: '2026-12-20', kaynakRotaRevizyonId: rev, isEmirleri: [{
          sira: 1, opNo: 10, ad: 'ORN adım', operasyonTipiId: tip, kaynak: { tur: 'makine' as const, id: makine }, ayarSuresiDk: '5', birimSureDk: '1',
          terminGun: null, bagimlilik: 'bekleyen' as const, devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
        }],
      }));
      await sahip().sorgu("INSERT INTO smartes_giden (is_emri_id, smartes_is_emri_no, durum, son_deneme) VALUES ($1, $2, 'gonderildi', now())", [core.isEmriIdleri[0], no]);
      return { emirId: core.uretimEmriId, adim: core.isEmriIdleri[0]!, no };
    };
    const terminalBaslat = async (c: CoreEmri, sonra = 30_000) => {
      const yon = (await kullaniciYukle(vt(), yoneticiId))!;
      return vt().tx((db) => emirBaslat(db, yon, c.emirId, undefined, new Date(simdi + sonra).toISOString(), c.adim));
    };
    const gecisler = async (c: CoreEmri) => sahip().sorgu<{ kural: string; kip: string; eylem: string }>(
      "SELECT kural, kip, eylem FROM emir_adimi_kural_gecisi WHERE uretim_emri_id = $1 AND kural = 'smartes-calisiyor' ORDER BY id", [c.emirId]);
    const coreDurumu = async (c: CoreEmri) => (await sahip().tek<{ d: string }>('SELECT durum AS d FROM uretim_emirleri_is_emri WHERE id = $1', [c.adim]))!.d;
    const kisiBekleyen = async (id: number) => {
      const k = await ikisiKur();
      const c = await coreEmriKur(k, `ORN-CB${String(id)}`);
      await acikOku([{ ...satir(k, id, 1, { ...URETIMDE, ...acanAlanlari(`ORN-OP${String(id)}`) }), WORKORDER_NO: c.no }]);
      assert.deepEqual(await hareketler(id), ['baslat:kisi-bekliyor']);
      return c;
    };

    test('B2b (Risk k4): kişi eşlemesi beklerken terminal başlatması Uyarır (kurulum): iş başlar, iz kip gec; SmartES hareketi sonra "iki yerde"', async () => {
      await sahip().sorgu('DELETE FROM ayar WHERE anahtar = $1', [SMARTES_CALISIYOR_AYARI]);
      const c = await kisiBekleyen(46251);
      await terminalBaslat(c);
      assert.equal(await coreDurumu(c), 'calisiyor');
      assert.deepEqual(await gecisler(c), [{ kural: 'smartes-calisiyor', kip: 'gec', eylem: 'baslat' }]);
      const kisi = await vt().tx((db) => yoneticiOlustur(db, { ad: 'ORN kişi', kullaniciAdi: 'sc-b2b-kisi', parola: PAROLA }));
      await ata('kullanici', kisi, 'ORN-OP46251');
      await vt().tx((db) => hareketleriYaz(db, new Date(simdi)));
      assert.deepEqual(await hareketler(46251), ['baslat:hata']);
      assert.equal(await hata(46251), 'İki yerde başlatıldı: çalışmayı terminal başlattı; SmartES hareketi yazılmadı.');
    });

    test('B2b: satır Durdurur seçilince terminal başlatması 409 ve nedeni; iş başlamaz, iz yok', async () => {
      await sahip().sorgu(
        "INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ($1, '\"durdur\"'::jsonb, $2) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger",
        [SMARTES_CALISIYOR_AYARI, yoneticiId]);
      try {
        const c = await kisiBekleyen(46252);
        await assert.rejects(terminalBaslat(c), (h: Error & { durum?: number }) => h.durum === 409 && h.message === SMARTES_CALISIYOR);
        assert.equal(await coreDurumu(c), 'bekliyor');
        assert.deepEqual(await gecisler(c), []);
      } finally {
        await sahip().sorgu('DELETE FROM ayar WHERE anahtar = $1', [SMARTES_CALISIYOR_AYARI]);
      }
    });

    test('B2b: SmartES satırı eşlenmiş başka makinede açıkken terminal adımı kendi makinesinde başlatır: kural geçişi yok (Durdurur seçiliyken de)', async () => {
      await sahip().sorgu(
        "INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ($1, '\"durdur\"'::jsonb, $2) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger",
        [SMARTES_CALISIYOR_AYARI, yoneticiId]);
      try {
        const k = await kur(['ORNOP10', 'ORNOP20']);
        await sahip().sorgu("UPDATE istasyon SET sayim_kaynagi = 'ikisi' WHERE id = $1", [k.istasyonId]);
        const c = await coreEmriKur(k, 'ORN-CB46256');
        await acikOku([{ ...satir(k, 46256, 1, { ...URETIMDE, ...acanAlanlari('ORN-OP46256'), MACHINE_CODE: k.makineKodlari[1]! }), WORKORDER_NO: c.no }]);
        assert.deepEqual(await hareketler(46256), ['baslat:kisi-bekliyor']);
        await terminalBaslat(c);
        assert.equal(await coreDurumu(c), 'calisiyor');
        assert.deepEqual(await gecisler(c), []);
      } finally {
        await sahip().sorgu('DELETE FROM ayar WHERE anahtar = $1', [SMARTES_CALISIYOR_AYARI]);
      }
    });

    test('B2b: SmartES bilgisi 5 dakikadan eskiyse ya da satır SmartES\'te bittiyse terminal başlatması sorulmaz', async () => {
      const c = await kisiBekleyen(46253);
      await terminalBaslat(c, 5 * 60_000 + 1000);
      assert.deepEqual(await gecisler(c), []);
      const c2 = await kisiBekleyen(46254);
      await sahip().sorgu('UPDATE smartes_is_emri_durumu SET bitis = $2 WHERE smartes_id = $1', [46254, new Date(simdi)]);
      await terminalBaslat(c2);
      assert.deepEqual(await gecisler(c2), []);
    });

    test('B3: terminal şeridi adımın SmartES çalışmasını verir (kişi bekliyor); 5 dakikadan eski okuma "eski"; bitince yok', async () => {
      const c = await kisiBekleyen(46255);
      const oku = (sonra: number) => vt().tx((db) => adimSmartesCalismalari(db, [c.adim], new Date(simdi + sonra)));
      const k = (await oku(30_000)).get(c.adim);
      assert.deepEqual(k && { ...k, an: null }, { an: null, makineKodu: k?.makineKodu ?? null, kullanici: 'ORN-OP46255', kisiBekliyor: true, eski: false });
      assert.notEqual(k?.makineKodu, null);
      assert.equal((await oku(5 * 60_000 + 1000)).get(c.adim)?.eski, true);
      assert.equal((await oku(4 * 60_000 + 59_000)).get(c.adim)?.eski, false);
      await sahip().sorgu('UPDATE smartes_is_emri_durumu SET bitis = $2 WHERE smartes_id = $1', [46255, new Date(simdi)]);
      assert.equal((await oku(30_000)).has(c.adim), false);
    });

    test('B4: istasyonsuz adımda SmartES açık satırı hareket yazmaz, şeritte yok; tezgâh sayımı kapatılmaz (null)', async () => {
      const k = await ikisiKur();
      const c = await coreEmriKur(k, 'ORN-CB46260');
      const makine = (await sahip().tek<{ id: number }>('SELECT makine_id AS id FROM uretim_emirleri_is_emri WHERE id = $1', [c.adim]))!.id;
      await sahip().sorgu('UPDATE uretim_emirleri_is_emri SET istasyon_id = NULL WHERE id = $1', [c.adim]);
      await acikOku([{ ...satir(k, 46260, 1, URETIMDE), WORKORDER_NO: c.no }]);
      assert.deepEqual(await hareketler(46260), []);
      assert.equal((await vt().tx((db) => adimSmartesCalismalari(db, [c.adim], new Date(simdi + 30_000)))).has(c.adim), false);
      assert.equal(await vt().tx((db) => tezgahSayimReddi(db, c.adim, makine)), null);
    });

    test('B4b: CORE\'da emri olmayan açık satır makinenin tezgâh şeridinde; emri olan ve 5 dakikadan eski okunan yok', async () => {
      const k = await ikisiKur();
      const makine = (await sahip().tek<{ id: number }>(
        'SELECT m.id FROM makine m JOIN uretim_emirleri_is_emri i ON i.makine_id = m.id WHERE i.id = $1', [k.adimlar[0]]))!;
      await acikOku([
        { ...satir(k, 46261, 1, { ...URETIMDE, START_DATETIME: gun(-0.3) }), WORKORDER_NO: 'ORN-YOK-1' },
        { ...satir(k, 46262, 1, { ...URETIMDE, START_DATETIME: gun(-0.1) }) },
      ]);
      const emirsiz = (sonra: number) => vt().tx((db) => makineninEmirsizIsi(db, makine.id, new Date(simdi + sonra)));
      assert.equal((await emirsiz(30_000))?.isEmriNo, 'ORN-YOK-1', 'emri olan daha yeni satır seçilmez');
      assert.equal(await emirsiz(5 * 60_000 + 1000), null);
      await sahip().sorgu('UPDATE smartes_is_emri_durumu SET bitis = $2 WHERE smartes_id = $1', [46261, new Date(simdi)]);
      assert.equal(await emirsiz(30_000), null, 'SmartES bitirince yok');
    });

    test('B3: aynı adımda iki açık satırda şerit en yeni başlayanı verir; 12 saatten eski okunan satır şeritte yok', async () => {
      const k = await ikisiKur();
      const c = await coreEmriKur(k, 'ORN-CB46258');
      // Yeni başlayan satırın kimliği küçük: okuma sırası (smartes_id) eskisini sona koyar, seçim sıraya dayanamaz.
      await acikOku([
        { ...satir(k, 46258, 1, { ...URETIMDE, ...acanAlanlari('ORN-OP-YENI'), START_DATETIME: gun(-0.2) }), WORKORDER_NO: c.no },
        { ...satir(k, 46259, 1, { ...URETIMDE, ...acanAlanlari('ORN-OP-ESKI'), START_DATETIME: gun(-0.5) }), WORKORDER_NO: c.no },
      ]);
      const oku = (sonra: number) => vt().tx((db) => adimSmartesCalismalari(db, [c.adim], new Date(simdi + sonra)));
      assert.equal((await oku(30_000)).get(c.adim)?.kullanici, 'ORN-OP-YENI');
      const SINIR = 12 * 3_600_000;
      assert.equal((await oku(SINIR - 60_000)).get(c.adim)?.eski, true, '12 saatten az: görünür, eski');
      assert.equal((await oku(SINIR + 60_000)).has(c.adim), false, '12 saat + 1 dk: yok');
    });

    test('B3: aynı adımda iki açık satırda yeni başlayanın kimliği büyük olsa da şerit en yeni başlayanı verir', async () => {
      const k = await ikisiKur();
      const c = await coreEmriKur(k, 'ORN-CB46266');
      await acikOku([
        { ...satir(k, 46266, 1, { ...URETIMDE, ...acanAlanlari('ORN-OP-ESKI'), START_DATETIME: gun(-0.5) }), WORKORDER_NO: c.no },
        { ...satir(k, 46267, 1, { ...URETIMDE, ...acanAlanlari('ORN-OP-YENI'), START_DATETIME: gun(-0.2) }), WORKORDER_NO: c.no },
      ]);
      const calismalar = await vt().tx((db) => adimSmartesCalismalari(db, [c.adim], new Date(simdi + 30_000)));
      assert.equal(calismalar.get(c.adim)?.kullanici, 'ORN-OP-YENI');
    });

    test('B3: terminal paketi Terminal + SmartES adımında SmartES çalışmasını taşır; SmartES bitirince alan kalkar', async () => {
      const c = await kisiBekleyen(46257);
      // Paket okuması sistem saatini kullanır: satırın son okuması ona göre taze tutulur.
      await sahip().sorgu('UPDATE smartes_is_emri_durumu SET son_okuma = now() WHERE smartes_id = $1', [46257]);
      type Paket = { govde: { tmi?: { isEmriId?: number; smartesCalisma?: { kullanici: string | null; kisiBekliyor: boolean; eski: boolean; basladi: boolean } } } };
      const calisma = async () => {
        const r = await istek('GET', '/arkon/belgeler/pkgs');
        assert.equal(r.statusCode, 200, r.body);
        return (r.json<{ belgeler: Paket[] }>().belgeler.find((b) => b.govde.tmi?.isEmriId === c.adim) ?? assert.fail('paket yok')).govde.tmi?.smartesCalisma;
      };
      assert.deepEqual(await calisma(), { ...(await calisma())!, kullanici: 'ORN-OP46257', kisiBekliyor: true, eski: false, basladi: false });
      await sahip().sorgu('UPDATE smartes_is_emri_durumu SET bitis = now() WHERE smartes_id = $1', [46257]);
      assert.equal(await calisma(), undefined);
    });

    test('okuma hatası izde görünür; art arda hatada aralık uzar, sonra yeniden dener', async () => {
      const o = turOrtami();
      sahte.isleyiciler.set('WorkOrdersStatusList', () => ({ tur: 'fault', ileti: 'ORN servis hatası' }));
      simdi += 60_000;
      assert.equal((await acikIsTuru(vt(), o)).tur, 'hata');
      assert.equal((await iz())?.son_sonuc, 'hata');
      const once = sahte.cagrilar.length;
      simdi += 30_000;
      assert.deepEqual(await acikIsTuru(vt(), o), { tur: 'bekliyor' });
      assert.equal(sahte.cagrilar.length, once, 'bekleme süresinde istek yok');
      simdi += 60_000;
      assert.equal((await acikIsTuru(vt(), o)).tur, 'hata');
      simdi += 90_000;
      assert.deepEqual(await acikIsTuru(vt(), o), { tur: 'bekliyor' }, 'ikinci hatadan sonra bekleme 2 dk');
    });
  });

  test('SmartES hareketi (başlat, bitir) aynadaki bağla SmartES emrinin adımına yazılır', async () => {
    const k = await kur(['ORNOP10']);
    const durum = async () => (await sahip().tek<{ d: string }>('SELECT durum AS d FROM uretim_emirleri_is_emri WHERE id = $1', [k.adimlar[0]]))!.d;
    await vt().sorgu(
      `INSERT INTO smartes_is_emri_durumu (smartes_id, is_emri_no, makine_kodu, saglam, red, baslangic, ham, ilk_okuma, son_okuma)
       VALUES (9571, $1, $2, 0, 0, $3, '{}', $3, $3)`, [k.nolar[0], k.makineKodu, new Date(simdi - 1_800_000)]);
    await vt().sorgu(`INSERT INTO smartes_hareket (smartes_id, sira, tur, an, durum, olusma, smartes_kullanici) VALUES (9571, 1, 'baslat', $1, 'bekliyor', $1, 'ORN-OP1')`,
      [new Date(simdi - 1_700_000)]);
    await vt().tx((db) => hareketleriYaz(db, new Date(simdi)));
    assert.equal((await vt().tek<{ durum: string; hata: string | null }>('SELECT durum, hata FROM smartes_hareket WHERE smartes_id = 9571 AND sira = 1'))?.durum, 'yazildi');
    assert.equal(await durum(), 'calisiyor');
    await vt().sorgu(`INSERT INTO smartes_hareket (smartes_id, sira, tur, an, durum, olusma, smartes_kullanici) VALUES (9571, 2, 'bitir', $1, 'bekliyor', $1, 'ORN-OP1')`,
      [new Date(simdi - 600_000)]);
    await vt().tx((db) => hareketleriYaz(db, new Date(simdi)));
    assert.equal((await vt().tek<{ durum: string }>('SELECT durum FROM smartes_hareket WHERE smartes_id = 9571 AND sira = 2'))?.durum, 'yazildi');
    assert.equal(await durum(), 'tamam');
  });

  test('terminal sayımı SmartES emrinde yine 409; SmartES yazımından sonra aynı işlemde işaret kapalıdır', async () => {
    const k = await kur(['ORNOP10']);
    await baslat(k);
    const yon = (await kullaniciYukle(vt(), yoneticiId))!;
    await assert.rejects(vt().tx((db) => emirSayim(db, yon, k.emirId, { tur: 'saglam', adet: 1 }, { isEmriId: k.adimlar[0]! })), /SmartES'ten gelir/);
    await assert.rejects(vt().tx(async (db) => {
      await smartesHareketi(db, operatorId, k.emirId, k.adimlar[0]!, { tur: 'duraklat', an: new Date(simdi - 60_000).toISOString() }, 2);
      assert.equal((await db.tek<{ i: string }>("SELECT current_setting('tmiv2.smartes_yazar', true) AS i"))?.i, '');
      await emirSayim(db, yon, k.emirId, { tur: 'saglam', adet: 1 }, { isEmriId: k.adimlar[0]! });
    }), /SmartES'ten gelir/);
  });

  test("SmartES'in hatalı parça (rework) kaydı SmartES emrine yazılmaz, nedeni iletide; terminalden de 409", async () => {
    const k = await kur(['ORNOP10']);
    await baslat(k);
    const govde = { isEmriId: k.adimlar[0]!, hurdaNedeniKodu: 'ORN-YOK', adet: 1, aciklama: null };
    await assert.rejects(vt().tx((db) => smartesHataliKaydi(db, operatorId, k.emirId, govde, 1)), /rework\) CORE'a yazılmaz/);
    const r = await istek('POST', `/uretim-emirleri/${k.emirId}/hatali`, govde);
    assert.equal(r.statusCode, 409, r.body);
    assert.match(r.body, /SmartES'ten gelir/);
  });

  // 4531 D3c2: taban fason ve kontrol adımına yazılmaz; ardılın öncülü (stok planıyla aynı) kontrol dışı adımı atlar; öncülün tabanı
  // bilinmiyorsa devir hesaplanamaz ve adım devirsiz döner (satır "devir-yok" eksiğiyle görünür).
  test('4531 D3c2: kontrol adımına taban yazılmaz; öncül kontrol adımını atlar; öncül tabanı yoksa adım devirsiz döner', async () => {
    const k = await kur(['ORNOP10', 'ORNOP20', 'ORNOP30', 'ORNOP40'], { fason: 1, kontrol: 2 });
    const taban = (isEmriId: number, adet: number) => ({ isEmriId, taban: adet, yaz: true, bitmis: false, baslama: ACILIS, bitis: ACILIS });
    const r = await vt().tx((db) => smartesTabaniYaz(db, yoneticiId, k.emirId, k.adimlar.map((id, i) => taban(id, [10, 8, 7, 4][i]!))));
    assert.deepEqual(r.devirsiz, [], 'son adımın öncülü kontrol adımını atlar, fasonun tabanını bulur');
    const yazilan = await vt().sorgu<{ adim: number; adet: number; kaynak: string }>(
      "SELECT is_emri_id AS adim, adet, kaynak FROM uretim_sayimi WHERE emir_id = $1 ORDER BY id", [k.emirId]);
    assert.deepEqual(yazilan.map((x) => [x.adim, x.adet, x.kaynak]), [[k.adimlar[0], 10, 'gecmis'], [k.adimlar[3], 4, 'gecmis']], 'fason ve kontrol adımına taban yazılmaz');
    // Kontrol adımının tabanı verilmezse (öncül atlanmasaydı bulunamazdı) son adım yine devirli döner.
    const k3 = await kur(['ORNOP10', 'ORNOP20', 'ORNOP30', 'ORNOP40'], { fason: 1, kontrol: 2 });
    const r3 = await vt().tx((db) => smartesTabaniYaz(db, yoneticiId, k3.emirId, [taban(k3.adimlar[0]!, 10), taban(k3.adimlar[1]!, 8), taban(k3.adimlar[3]!, 4)]));
    assert.deepEqual(r3.devirsiz, []);
    const k2 = await kur(['ORNOP10', 'ORNOP20']);
    const r2 = await vt().tx((db) => smartesTabaniYaz(db, yoneticiId, k2.emirId, [taban(k2.adimlar[1]!, 3)]));
    assert.deepEqual(r2.devirsiz, [k2.adimlar[1]]);
  });

  // 4607 a: SmartES'te olmayan ara adımın tabanı sonraki SmartES adımlarından türer (geçen parça onu geçmiştir); ardılın devri bu tabanı
  // öncül olarak bulur. Son adım CORE adımıysa tabanı 0'dır (canlı sayımla ilerler), sayım yazılmaz.
  test('4607: bağsız ara adımın tabanı sonraki SmartES adımından türer, ardıl devirli döner; bağsız son adıma taban yazılmaz', async () => {
    const taban = (isEmriId: number, adet: number) => ({ isEmriId, taban: adet, yaz: true, bitmis: false, baslama: ACILIS, bitis: ACILIS });
    const k = await kur(['ORNOP10', 'ORNOP20', 'ORNOP30'], { bagsiz: 1 });
    const r = await vt().tx((db) => smartesTabaniYaz(db, yoneticiId, k.emirId, [taban(k.adimlar[0]!, 10), taban(k.adimlar[2]!, 6)]));
    assert.deepEqual(r.devirsiz, []);
    const yazilan = await vt().sorgu<{ adim: number; adet: number }>('SELECT is_emri_id AS adim, adet FROM uretim_sayimi WHERE emir_id = $1 ORDER BY id', [k.emirId]);
    assert.deepEqual(yazilan.map((x) => [x.adim, x.adet]), [[k.adimlar[0], 10], [k.adimlar[1], 6], [k.adimlar[2], 6]]);
    // Türetilmiş taban adımı bitirmez (açılıştan sonra da parça gelir); taban sonraki SmartES adımlarının en büyüğüdür (ilki değil).
    const bitmis = await kur(['ORNOP10', 'ORNOP20', 'ORNOP30', 'ORNOP40'], { bagsiz: 1 });
    await vt().tx((db) => smartesTabaniYaz(db, yoneticiId, bitmis.emirId,
      [{ ...taban(bitmis.adimlar[0]!, 10), bitmis: true }, { ...taban(bitmis.adimlar[2]!, 4), bitmis: true }, taban(bitmis.adimlar[3]!, 7)]));
    assert.deepEqual((await vt().sorgu<{ adet: number }>('SELECT adet FROM uretim_sayimi WHERE is_emri_id = $1', [bitmis.adimlar[1]])).map((x) => x.adet), [7], 'en büyük sonraki taban');
    assert.deepEqual((await vt().sorgu<{ d: string }>('SELECT durum AS d FROM uretim_emirleri_is_emri WHERE id = ANY($1) ORDER BY sira', [bitmis.adimlar])).map((x) => x.d),
      ['tamam', 'bekliyor', 'tamam', 'bekliyor'], 'türetilmiş adım bitmez');
    const son = await kur(['ORNOP10', 'ORNOP20'], { bagsiz: 1 });
    const r2 = await vt().tx((db) => smartesTabaniYaz(db, yoneticiId, son.emirId, [taban(son.adimlar[0]!, 4)]));
    assert.deepEqual(r2.devirsiz, []);
    assert.deepEqual((await vt().sorgu<{ adim: number }>('SELECT is_emri_id AS adim FROM uretim_sayimi WHERE emir_id = $1', [son.emirId])).map((x) => x.adim), [son.adimlar[0]]);
  });

  // Test D2b tur 2: yalnız canlı (CORE terminal) sayımı olan bağsız adımın türetilmiş tabanı yine yazılır (geçmiş sayım sayılmaz). Sonda CORE
  // adımı varsa devir kontrol dışı adımı atlayıp ondan önceki adımdan hesaplanır.
  test('4607: canlı sayımlı bağsız adıma taban yazılır; sondaki CORE adımının devri kontrol dışı adımı atlar', async () => {
    const taban = (isEmriId: number, adet: number) => ({ isEmriId, taban: adet, yaz: true, bitmis: false, baslama: ACILIS, bitis: ACILIS });
    const k = await kur(['ORNOP10', 'ORNOP20', 'ORNOP30'], { bagsiz: 1 });
    await sahip().sorgu("INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, is_emri_id, kaynak) VALUES ($1, $2, $3, 'saglam', 1, $4, 'terminal')",
      [k.emirId, operatorId, k.istasyonId, k.adimlar[1]]);
    await vt().tx((db) => smartesTabaniYaz(db, yoneticiId, k.emirId, [taban(k.adimlar[0]!, 10), taban(k.adimlar[2]!, 6)]));
    assert.deepEqual((await vt().sorgu<{ adet: number; kaynak: string }>('SELECT adet, kaynak FROM uretim_sayimi WHERE is_emri_id = $1 ORDER BY id', [k.adimlar[1]]))
      .map((x) => [x.adet, x.kaynak]), [[1, 'terminal'], [6, 'gecmis']]);
    const kontrollu = await kur(['ORNOP10', 'ORNOP20', 'ORNOP30', 'ORNOP40'], { fason: 1, kontrol: 2, bagsiz: 3 });
    const cagrilar: { isEmriId: number; adet: number }[] = [];
    smartesAcilisDevriCozucusu(async (_db, g) => { cagrilar.push({ isEmriId: g.isEmriId, adet: g.adet }); return true; });
    try {
      await vt().tx((db) => smartesTabaniYaz(db, yoneticiId, kontrollu.emirId, [taban(kontrollu.adimlar[0]!, 10), taban(kontrollu.adimlar[1]!, 8)]));
    } finally { smartesAcilisDevriCozucusu(smartesAcilisDevri); }
    assert.deepEqual(cagrilar, [{ isEmriId: kontrollu.adimlar[3], adet: 8 }]);
  });

  // Risk D2b notu 1: tabanlar ayrı çağrılarda yazılırsa bağsız ara adım, sonraki SmartES adımının tabanı gelene kadar beklenir ve tabanı bir kez
  // yazılır; aynı tabanın yeniden verilmesi türetilmiş sayımı yinelemez.
  test('4607: bağsız ara adımın türetilmiş tabanı ayrı çağrılarda bir kez yazılır', async () => {
    const taban = (isEmriId: number, adet: number, yaz = true) => ({ isEmriId, taban: adet, yaz, bitmis: false, baslama: ACILIS, bitis: ACILIS });
    const k = await kur(['ORNOP10', 'ORNOP20', 'ORNOP30'], { bagsiz: 1 });
    const adetler = async () => (await vt().sorgu<{ adim: number; adet: number }>('SELECT is_emri_id AS adim, adet FROM uretim_sayimi WHERE emir_id = $1 ORDER BY id', [k.emirId]))
      .map((x) => [k.adimlar.indexOf(x.adim), x.adet]);
    await vt().tx((db) => smartesTabaniYaz(db, yoneticiId, k.emirId, [taban(k.adimlar[0]!, 10)]));
    assert.deepEqual(await adetler(), [[0, 10]], 'sonraki SmartES adımının tabanı yokken ara adım beklenir');
    await vt().tx((db) => smartesTabaniYaz(db, yoneticiId, k.emirId, [taban(k.adimlar[0]!, 10, false), taban(k.adimlar[2]!, 6)]));
    assert.deepEqual(await adetler(), [[0, 10], [1, 6], [2, 6]]);
    await vt().tx((db) => smartesTabaniYaz(db, yoneticiId, k.emirId, [taban(k.adimlar[2]!, 6)]));
    assert.equal((await adetler()).filter(([i]) => i === 1).length, 1, 'türetilmiş taban yinelenmez');
  });

  // 4607 a: son adım SmartES'te değilse stok girişi ve emrin kapanışı CORE'un son adım sayımından gelir; SmartES'in ara adım kaydı stoğa
  // girmez, aynı okuma ikinci kez yazmaz (tek giriş).
  test('4607: son adım CORE adımıysa SmartES ara adımı stoğa girmez; CORE son adım sayımı bir kez girer ve emri kapatır', async () => {
    const k = await kur(['ORNOP10', 'ORNOP20'], { bagsiz: 1 });
    await baslat(k);
    await oku([satir(k, 9611, 5)]);
    assert.deepEqual((await sayimlar(k.emirId)).map((x) => [x.adet, x.is_emri_id]), [[5, k.adimlar[0]]]);
    assert.equal(await stok(k.kart), 0, 'ara adım stoğa girmez');
    const karar = await istek('POST', `/kalite-merkezi/ilk-parca/${k.emirId}/karar`, { gerekce: 'Deneme gerekçesi', karar: 'onay', isEmriId: k.adimlar[0] });
    assert.equal(karar.statusCode, 200, karar.body);
    await vt().tx((db) => smartesHareketi(db, operatorId, k.emirId, k.adimlar[0]!, { tur: 'bitir', an: new Date(simdi + 60_000).toISOString() }, 1));
    const yon = (await kullaniciYukle(vt(), yoneticiId))!;
    await sahip().sorgu("UPDATE istasyon SET sayim_kaynagi = 'terminal' WHERE id = $1", [k.istasyonId]);
    await vt().tx((db) => emirBaslat(db, yon, k.emirId, undefined, new Date(simdi + 120_000).toISOString(), k.adimlar[1]!));
    await vt().tx((db) => emirSayim(db, yon, k.emirId, { tur: 'saglam', adet: 5 }, { isEmriId: k.adimlar[1]!, an: new Date(simdi + 180_000).toISOString() }));
    assert.equal(await stok(k.kart), 5);
    await oku([satir(k, 9611, 5)]);
    assert.equal(await stok(k.kart), 5, 'aynı okuma ikinci giriş yazmaz');
    await vt().tx((db) => emirBitir(db, yon, k.emirId, undefined, new Date(simdi + 60_000).toISOString(), k.adimlar[1]!));
    assert.equal((await sahip().tek<{ d: string }>('SELECT durum AS d FROM uretim_emri WHERE id = $1', [k.emirId]))?.d, 'bitti');
    assert.equal(await stok(k.kart), 5);
  });

  // 4531: SmartES'ten gelen üretim istasyona stoğa girer; teslim ve etiket bugünkü gibi "Teslim et" ile (SmartES kilidi yalnız üretim
  // kaydı tablolarındadır, stok teslimi kilit dışındadır).
  test('SmartES emrinin istasyondaki parçası "Teslim et" ile gönderilir; ilk parça kararı CORE kalitesinden geçer; teslim etiketi emir no, adım ve miktarı taşır', async () => {
    const k = await kur(['ORNOP10']);
    await baslat(k);
    await oku([satir(k, 9601, 6)]);
    assert.equal(await stok(k.kart), 6);
    // İlk sayım ilk parça kararını bekler; kararı CORE kalitesi verir (SmartES'ten gelmez), kilitli emirde de geçer.
    assert.deepEqual(await kaliteleri(k.emirId), [['karar_bekliyor', 6]]);
    const karar = await istek('POST', `/kalite-merkezi/ilk-parca/${k.emirId}/karar`, { gerekce: 'Deneme gerekçesi', karar: 'onay', isEmriId: k.adimlar[0] });
    assert.equal(karar.statusCode, 200, karar.body);
    assert.deepEqual(await kaliteleri(k.emirId), [['saglam', 6]]);
    await oku([satir(k, 9602, 2)]);
    assert.deepEqual(await kaliteleri(k.emirId), [['saglam', 8]], 'kararın ardından gelen SmartES sayımı doğrudan sağlamdır');
    const kabul = (await sahip().tek<{ id: number; depo: number }>("SELECT id, depo_id AS depo FROM stok_konum WHERE kod = 'KABUL'"))!;
    const hedef = (await sahip().tek<{ id: number }>(
      "INSERT INTO stok_konum (depo_id, kod, tur, ad) VALUES ($1, $2, 'depo_zemini', $2) RETURNING id", [kabul.depo, `ORN-SZ-${k.emirId}`]))!.id;
    const r = await istek('POST', '/stok/teslimler/gonder', {
      malzemeId: k.kart, miktar: '8', statuId: null, not: null, kaynakKimligi: randomUUID(), kaynak: { istasyonId: k.istasyonId }, hedef: { konumId: hedef },
      uretimEmriId: k.emirId,
    });
    assert.equal(r.statusCode, 200, r.body);
    const teslimId = (r.json() as { teslim: { id: number } }).teslim.id;
    const emirNo = (await sahip().tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [k.emirId]))!.no;
    const [e] = await vt().tx((db) => teslimEtiketleri(db, [teslimId]));
    assert.deepEqual([e?.emirNo, e?.uretimEmriId, Number(e?.miktar), e?.kaynak.opNo], [emirNo, k.emirId, 8, 10]);
  });
});
