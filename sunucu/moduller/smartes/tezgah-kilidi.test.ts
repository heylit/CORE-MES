import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { DevralmaOnizlemesi } from '#paylasilan/sozlesme/smartes-devralma.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { ADIM_BASLAMIS, hataliKarariVer, smartesHataliKaydi, emirAkisKaydi, emirBaslat, emirBitir, emirDevam, emirDuraklat, emirNolari, makineDevral, makinelerdekiIsler, planlanacakIsEmirleri, smartesEmriAc, smartesTezgahiniBirak, sureOzetiHesapla, uretimEmriAc, KAYIT_ANI_ILERI } from '../uretim-emirleri/disari.ts';
import { VARSAYILAN_AD_ALANI } from './ayar.ts';
import { smartesIstemcisiKur } from './istemci.ts';
import { HAREKET_ILETILERI, listeKayitlari, tezgahBirakmaAni, type RedKaydi, type TezgahSatiri } from './kurallar.ts';
import { devral as emriDevral } from './devralma.ts';
import { acanAlanlari, sahteKullaniciListesi, sahteSmartesAc } from './sahte-smartes.ts';
import type { SahteCevap, SahteSmartes } from './sahte-smartes.ts';
import { acikIsTuru, hareketleriYaz, hurdaOnayinaAl, okumaTuru, terminaldekindenBaskaIs, yeniBekleyenBellegi, yeniOkumaBellegi } from './servis.ts';
import type { TurOrtami } from './servis.ts';
import { smartesTarihi } from './soap.ts';
import { listeYaz, redYaz } from './sorgular.ts';
import { devreyeOnizlemesi } from './devreye-alma.ts';
import { tezgahBirakmaTuru, tezgahlariBirak } from './tezgah-kilidi.ts';

// 4851: SmartES'ten gelen iş CORE'da tezgâhı kilitli tutmaz. Veriler uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';
const tablo = (satirlar: Record<string, string>[]): SahteCevap => ({ tur: 'tablo', satirlar });
const DK = 60_000;

describe('4851 tezgâhı bırakma anı', () => {
  const t = (dk: number) => new Date(Date.parse('2026-11-02T08:00:00Z') + dk * DK);
  const s = (kendi: boolean, bas: number, bit: number | null = null, sonHareket: number | null = null): TezgahSatiri => (
    { kendi, baslangic: t(bas), bitis: bit === null ? null : t(bit), bitti: false, sonOkuma: t(60), sonHareket: sonHareket === null ? null : t(sonHareket) });
  const an = (...x: TezgahSatiri[]) => { const r = tezgahBirakmaAni(x, t(60)); return r === null ? null : (r.getTime() - t(0).getTime()) / DK; };

  test('iş değişimi, bitiş ve aralarındaki sıra', () => {
    assert.equal(an(s(true, 0)), null);
    assert.equal(an(s(true, 0, 10)), 10);
    assert.equal(an(s(true, 0), s(false, 20)), 20);
    assert.equal(an(s(true, 0, 30), s(false, 20)), 20);
    assert.equal(an(s(true, 0), s(false, 20, 25), s(false, 30)), 20);
    assert.equal(an({ ...s(true, 0), bitti: true }), 60);
    assert.equal(an(s(true, 0, 90)), 60);
  });
  test('eski işe dönüş, bitmiş ara iş, aynı an, ileri tarihli ve okunmamış satır bıraktırmaz', () => {
    assert.equal(an(s(true, 0, 10), s(false, 10, 20), s(true, 20)), null);
    assert.equal(an(s(true, 0, null, 25), s(false, 20)), null);
    assert.equal(an(s(true, 0), s(false, 20, 30)), null);
    assert.equal(an(s(true, 0), s(false, 0)), null);
    assert.equal(an(s(true, 0), s(false, 90)), null);
    assert.equal(an(s(false, 20)), null);
  });
});

test('4851 tezgâhsız süre ölçüme girmez; duruşla çakışan bölüm bir kez düşülür', () => {
  const t = (saat: string) => `2026-11-02T${saat}:00.000Z`;
  const girdi = { baslama: t('08:00'), bitis: t('12:00'), simdi: t('13:00'), ayarlar: [], olaylar: [], sayimlar: [{ tur: 'saglam' as const, adet: 10, duzeltme: false, zaman: t('09:00') }] };
  assert.equal(sureOzetiHesapla(girdi).netBirimDk, 24);
  assert.equal(sureOzetiHesapla({ ...girdi, tezgahsiz: [{ bas: t('10:00'), bitis: null }] }).netBirimDk, 12);
  assert.equal(sureOzetiHesapla({ ...girdi, tezgahsiz: [{ bas: t('10:00'), bitis: t('11:00') }], olaylar: [{ olay: 'durdur', zaman: t('10:30') }, { olay: 'devam', zaman: t('11:30') }] }).netBirimDk, 15);
});

describe('4851 SmartES işi tezgâhı kilitlemez (gerçek PostgreSQL, sahte SmartES)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let sahte: SahteSmartes;
  let yonetici = '';
  let yoneticiId = 0;
  let operatorId = 0;
  let sayac = 0;
  let smartesId = 4_851_000;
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

  // Tek istasyonda (Terminal + SmartES) iki adımlı SmartES emri (adım başına bir tezgâh) ve aynı ikinci tezgâhta CORE emri.
  interface Is { emirId: number; adim: number; no: string }
  interface Kurulum { makineKodu: string; makineId: number; istasyonId: number; smartes: Is; core: Is }
  async function kur(): Promise<Kurulum> {
    sayac += 1;
    const n = sayac;
    const merkez = (await istek('POST', '/is-merkezleri', { kod: `TK${n}`, ad: 'ORN merkez' })).json() as { id: number };
    const ist = (await istek('POST', '/istasyonlar', { kod: `TKI${n}`, ad: 'ORN istasyon', isMerkeziId: merkez.id, tip: 'talasli' })).json() as { id: number };
    await ata('istasyon', ist.id, `TKTI${n}`);
    const makineler: number[] = [];
    for (const i of [0, 1]) {
      makineler.push((await sahip().tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`TKM${n}-${i}`, 'ORN tezgah', ist.id]))!.id);
      await ata('makine', makineler[i]!, `TKCNC${n}-${i}`);
    }
    const tip = (await sahip().tek<{ id: number }>('INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, $2, $3) RETURNING id', [`Q${String.fromCharCode(65 + Math.floor(n / 26), 65 + (n % 26))}`, 'ORN freze', 'TAL']))!.id;
    await sahip().sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('TKC-', 0) ON CONFLICT (onek) DO NOTHING");
    const kart = (await sahip().tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'mamul', 'TKC-', $2, 'aktif', $3, $4, $4) RETURNING no`, [`tkc-${n}`, n, JSON.stringify({ id: `tkc-${n}`, com: { ad: 'ORN flanş' } }), yoneticiId]))!.no;
    const revizyon = (await sahip().tek<{ id: number }>("INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, acan_kisi_id) VALUES ($1, 'mamul', 'A', $2) RETURNING id", [kart, yoneticiId]))!.id;
    const yon = (await kullaniciYukle(vt(), yoneticiId))!;
    const adim = (sira: number, makine: number) => ({
      sira, opNo: sira * 10, ad: `ORN adım ${sira}`, operasyonTipiId: tip, kaynak: { tur: 'makine' as const, id: makine }, ayarSuresiDk: '5', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen' as const, devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
    });
    const kimlikler = [(smartesId += 1), (smartesId += 1)];
    const s = await vt().tx((db) => smartesEmriAc(db, yon, {
      malzemeNo: kart, adet: 50, teslim: '2026-12-20', kaynakRotaRevizyonId: revizyon, smartesNo: `ORN-TK${n}`, emirTuru: 'stok',
      isEmirleri: [adim(1, makineler[0]!), adim(2, makineler[1]!)],
    }, kimlikler));
    for (const i of [0, 1]) {
      await sahip().sorgu(
        `INSERT INTO smartes_is_emri (smartes_id, smartes_no, takip_no, stok, operasyon, adet, uretilen, taban_uretilen, pasif, bitti, ham, durum, adim_id, ilk_okuma, son_okuma)
         VALUES ($1, $2, $3, 'ORN-SK', $4, 50, 0, 0, false, false, '{}', 'alindi', $5, now(), now())`, [kimlikler[i], `ORN-TS${n}-${i}`, `ORN-TK${n}`, `ORNOP${i + 1}0`, s.isEmriIdleri[i]]);
    }
    const proje = (await sahip().tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ($1, 'ORN proje', $2) RETURNING id", [`TKP.${n}`, yoneticiId]))!.id;
    const c = await vt().tx((db) => uretimEmriAc(db, yon, { projeId: proje, malzemeNo: kart, adet: 5, teslim: '2026-12-20', kaynakRotaRevizyonId: revizyon, isEmirleri: [adim(1, makineler[1]!)] }));
    await sahip().sorgu("INSERT INTO smartes_giden (is_emri_id, smartes_is_emri_no, durum, son_deneme) VALUES ($1, $2, 'gonderildi', now())", [c.isEmriIdleri[0], `ORN-TC${n}`]);
    await sahip().sorgu("UPDATE istasyon SET sayim_kaynagi = 'ikisi', sayim_kaynagi_gecerlilik = '2026-01-01' WHERE id = $1", [ist.id]);
    return {
      makineKodu: `TKCNC${n}-1`, makineId: makineler[1]!, istasyonId: ist.id,
      smartes: { emirId: s.uretimEmriId, adim: s.isEmriIdleri[1]!, no: `ORN-TS${n}-1` }, core: { emirId: c.uretimEmriId, adim: c.isEmriIdleri[0]!, no: `ORN-TC${n}` },
    };
  }

  const tesis = (an: number) => smartesTarihi(new Date(an));
  const satir = (k: Kurulum, no: string, id: number, ok: number, bas: number, bit: number | null = null, ek: Record<string, string> = {}) => ({
    WORKORDER_STATUS_ID: String(id), WORKORDER_NO: no, MACHINE_CODE: k.makineKodu, OK: String(ok), ACTIVITY: '1', START_DATETIME: tesis(bas), ...(bit === null ? {} : { END_DATETIME: tesis(bit) }), ...acanAlanlari('ORN-OP1'), ...ek,
  });
  const oku = async (satirlar: Record<string, string>[], dk = 5) => {
    sahte.isleyiciler.set('WorkOrdersStatusList', () => tablo(satirlar));
    simdi += dk * DK;
    assert.equal((await okumaTuru(vt(), 'is-emri-durumu', turOrtami())).tur, 'okundu');
  };
  const acikIs = (k: Kurulum) => vt().sorgu<{ emir: number; baslama: Date }>('SELECT emir_id AS emir, baslama FROM uretim_emirleri_makine_kullanimi WHERE makine_id = $1 AND bitis IS NULL', [k.makineId]);
  const hareketler = async (id: number) => (await vt().sorgu<{ x: string }>("SELECT tur || ':' || durum || coalesce(':' || hata, '') AS x FROM smartes_hareket WHERE smartes_id = $1 ORDER BY sira", [id])).map((h) => h.x);
  const onaylar = async (id: number) => (await vt().sorgu<{ x: string }>("SELECT adet || ':' || durum || coalesce(':' || hata, '') || coalesce(':' || bekleme, '') AS x FROM smartes_adet_onayi WHERE smartes_id = $1 ORDER BY id", [id])).map((h) => h.x);

  before(async () => {
    ortam = await testVeritabaniKur('smartes_tezgah_kilidi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await vt().tx((db) => yoneticiOlustur(db, { ad: 'ORN yönetici', kullaniciAdi: 'tk-yonetici', parola: PAROLA }));
    operatorId = await vt().tx((db) => yoneticiOlustur(db, { ad: 'ORN operatör', kullaniciAdi: 'tk-operator', parola: PAROLA }));
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'tk-yonetici', parola: PAROLA } });
    yonetici = String(g.headers['set-cookie']).split(';')[0] ?? '';
    sahte = await sahteSmartesAc();
    await ayar('smartes.baglanti', true);
    await ayar('smartes.sayim-aktarimi', true);
    await vt().sorgu("UPDATE smartes_sayim_aktarimi SET acilis = '2026-01-01'");
    await ata('kullanici', operatorId, 'ORN-OP1');
    await sahip().sorgu("INSERT INTO smartes_is_emri_okuma (tek, acilis_ani) VALUES (true, '2026-11-01') ON CONFLICT (tek) DO UPDATE SET acilis_ani = '2026-11-01'");
    acanAlanlari('ORN-OP1');
    await vt().tx((db) => listeYaz(db, 'kullanici', listeKayitlari('kullanici', sahteKullaniciListesi()).kayitlar, new Date(simdi)));
  });
  after(async () => { await sahte?.kapat(); await app?.close(); await ortam?.kaldir(); });

  const olaylar = async (is: Is) => (await vt().sorgu<{ x: string }>('SELECT olay AS x FROM uretim_olayi WHERE is_emri_id = $1 ORDER BY id', [is.adim])).map((o) => o.x);
  const adimDurumu = async (is: Is) => (await vt().tek<{ durum: string }>('SELECT durum FROM uretim_emirleri_is_emri WHERE id = $1', [is.adim]))?.durum;
  const kullanimlar = (is: Is) => vt().sorgu<{ bas: Date; bitis: Date | null; kapatan: number | null }>(
    'SELECT baslama AS bas, bitis, kapatan_id AS kapatan FROM uretim_emirleri_makine_kullanimi WHERE is_emri_id = $1 ORDER BY id', [is.adim]);
  const sayimlar = async (is: Is) => (await vt().sorgu<{ x: string }>("SELECT tur || ':' || adet || ':' || coalesce(makine_id::text, '-') AS x FROM uretim_sayimi WHERE is_emri_id = $1 ORDER BY id", [is.adim])).map((r) => r.x);
  const acikKatilim = async (is: Is) => (await vt().tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_emirleri_katilim WHERE is_emri_id = $1 AND cikis IS NULL', [is.adim]))!.n;
  const yon = async () => (await kullaniciYukle(vt(), yoneticiId))!;
  interface Ret { message: string; ayrinti?: { kullanimId: number; emir: { id: number }; smartes?: { opNo: number } } }
  const baslat = async (k: Kurulum): Promise<Ret | null> => {
    const y = await yon();
    return vt().tx((db) => emirBaslat(db, y, k.core.emirId, [k.makineId], new Date(simdi).toISOString(), k.core.adim)).then(() => null, (e: unknown) => e as Ret);
  };
  const devral = async (k: Kurulum, kullanimId: number): Promise<Ret | null> => {
    const y = await yon();
    return vt().tx((db) => makineDevral(db, y, k.core.emirId, kullanimId, new Date(simdi).toISOString(), k.core.adim)).then(() => null, (e: unknown) => e as Ret);
  };
  // SmartES işi tezgâhta ve sayımı takılı (kişi eşlemesi olmayan kullanıcı).
  const takiliSayim = { ...acanAlanlari('ORN-YOK') };
  const yeniId = () => (satirNo += 1);
  let satirNo = 48_510_000;

  describe('SmartES biten adımda yeni satır açınca (4915)', () => {
    interface Yer extends Is { kod: string }
    // OP10: ardında OP20 var; bitince emir bitmez. OP20'nin tezgâhı kurulumun ikinci tezgâhıdır.
    const op10 = async (k: Kurulum): Promise<Yer> => {
      const adim = (await vt().tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira LIMIT 1', [k.smartes.emirId]))!.id;
      return { ...k.smartes, adim, no: k.smartes.no.replace(/-1$/, '-0'), kod: k.makineKodu.replace(/-1$/, '-0') };
    };
    const coreIsi = (k: Kurulum): Yer => ({ ...k.core, kod: k.makineKodu });
    const st = (k: Kurulum, y: Yer, id: number, ok: number, bas: number, bit: number | null = null, ek: Record<string, string> = {}) =>
      satir(k, y.no, id, ok, bas, bit, { MACHINE_CODE: y.kod, ...ek });
    const onay = async (y: Yer) => {
      const c = await istek('POST', `/kalite-merkezi/ilk-parca/${y.emirId}/karar`, { karar: 'onay', gerekce: 'ORN: kontrol planı yok', isEmriId: y.adim });
      assert.equal(c.statusCode, 200, c.body);
    };
    const saglam = async (y: Is) => (await vt().tek<{ n: number }>("SELECT coalesce(sum(adet), 0)::int AS n FROM uretim_sayimi WHERE is_emri_id = $1 AND tur = 'saglam'", [y.adim]))!.n;
    const izler = (y: Is) => vt().sorgu<{ zaman: Date; bitis: Date; adet: number }>(
      'SELECT zaman, eski_bitis AS bitis, eski_saglam_adet AS adet FROM uretim_emirleri_bitis_geri_alma WHERE is_emri_id = $1 ORDER BY id', [y.adim]);
    const adim = async (y: Is) => (await vt().tek<{ durum: string; baslama: Date; bitis: Date | null; saglam: number | null; emir: string }>(
      `SELECT i.durum, i.baslama, i.bitis, i.saglam_adet AS saglam, e.durum AS emir FROM uretim_emirleri_is_emri i JOIN uretim_emri e ON e.id = i.uretim_emri_id WHERE i.id = $1`, [y.adim]))!;
    const bildirimler = async () => (await sahip().sorgu<{ metin: string }>("SELECT DISTINCT metin FROM bildirim_kaydi WHERE tur = 'smartes.adim-yeniden-acildi'")).map((b) => b.metin);
    // A satırı 3 sayıp biter; adım "tamam".
    const biten = async (k: Kurulum, y: Yer) => {
      const [a, bas] = [yeniId(), simdi];
      await oku([st(k, y, a, 3, bas)]);
      await onay(y);
      const bitis = simdi;
      await oku([st(k, y, a, 3, bas, bitis)]);
      assert.deepEqual([(await adim(y)).durum, await saglam(y)], ['tamam', 3]);
      return { a, bas, bitis };
    };
    const reddedilir = async (y: Yer, id: number, metin: string) => {
      const once = await adim(y);
      assert.deepEqual([(await hareketler(id)).slice(0, 1), once.durum, await izler(y), await saglam(y)], [[`baslat:hata:${metin}`], 'tamam', [], 3]);
    };

    test('K1, K8, K9: adım yeni satırla açılır, adedi yazılır, bitince toplamla biter; aradaki süre çalışma değildir', async () => {
      const k = await kur();
      const y = await op10(k);
      const { a, bas, bitis } = await biten(k, y);
      const ilk = await adim(y);
      const eskiSayim = await sayimlar(y);
      const [b, bBas] = [yeniId(), simdi];
      await oku([st(k, y, b, 0, bBas)]);
      await oku([st(k, y, a, 3, bas, bitis), st(k, y, b, 4, bBas)]);
      assert.deepEqual([await hareketler(b), (await adim(y)).durum, (await adim(y)).emir, await saglam(y)], [['baslat:yazildi'], 'calisiyor', 'basladi', 7]);
      assert.deepEqual((await sayimlar(y)).slice(0, eskiSayim.length), eskiSayim);
      assert.deepEqual((await izler(y)).map((i) => [i.zaman.getTime(), i.bitis.getTime(), i.adet]), [[bBas, bitis, 3]]);
      assert.deepEqual((await kullanimlar(y)).map((u) => [u.bas.getTime(), u.bitis?.getTime() ?? null]), [[bas, bitis], [bBas, null]]);
      const olay = await vt().sorgu<{ olay: string; zaman: Date }>('SELECT olay, zaman FROM uretim_olayi WHERE is_emri_id = $1 ORDER BY id', [y.adim]);
      assert.deepEqual(olay.map((o) => [o.olay, o.zaman.getTime()]), [['duraklat', bitis], ['devam', bBas]]);
      const bBit = simdi;
      const son = [st(k, y, a, 3, bas, bitis), st(k, y, b, 4, bBas, bBit)];
      await oku(son);
      await oku(son);
      const bitti = await adim(y);
      assert.deepEqual([bitti.durum, bitti.saglam, bitti.bitis?.getTime(), bitti.baslama.getTime()], ['tamam', 7, bBit, ilk.baslama.getTime()]);
      assert.deepEqual([await saglam(y), (await izler(y)).length, await hareketler(b)], [7, 1, ['baslat:yazildi', 'bitir:yazildi']]);
    });

    test('5439: parçası ayrılan işteyken eski numarayla açılan satır biten adımı açmaz, doğru numarayı söyler; sayım iki işe yazılmaz', async () => {
      const k = await kur();
      const y = coreIsi(k);
      await sahip().sorgu("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('ORN-TKH', 'ORN neden', 900) ON CONFLICT DO NOTHING");
      const [a, bas] = [yeniId(), simdi];
      await oku([st(k, y, a, 3, bas)]);
      await onay(y);
      const h = await vt().tx((db) => smartesHataliKaydi(db, yoneticiId, y.emirId, { isEmriId: y.adim, hurdaNedeniKodu: 'ORN-TKH', adet: 2, aciklama: null }, 1));
      const bitis = simdi;
      await oku([st(k, y, a, 3, bas, bitis)]);
      assert.deepEqual([(await adim(y)).durum, (await adim(y)).emir], ['tamam', 'bitti']);
      const b = yeniId();
      await oku([st(k, y, b, 1, simdi)]);
      await reddedilir(y, b, `Bu adımın kalan parçası ${h.hedefEmir.emirNo} numaralı işte; SmartES’te o iş emrini açıp orada sayın.`);
      assert.equal((await adim(y)).emir, 'bitti');
      // Parça hurda olunca ayrılan iş kapanır: yeni satır bugünkü gibi adımı açar (fazladan üretim kaybolmaz).
      const yonetici = await yon();
      await vt().tx((db) => hataliKarariVer(db, yonetici, h.kayitId, { karar: 'hurda', not: null, ncrKimlik: null }));
      const c = yeniId();
      await oku([st(k, y, c, 1, simdi)]);
      assert.deepEqual([(await adim(y)).durum, await saglam(y)], ['calisiyor', 5], 'bekleyen satırın parçası da yazılır');
      await oku([st(k, y, c, 1, simdi)]);
      assert.equal(await saglam(y), 5, 'yeniden okunan satır ikinci kez sayılmaz');
    });

    test('5439: işin kendi eksiği varken eski numarayla açılan satır biten adımı açar; parça ayrılmış olsa da sayı kaybolmaz', async () => {
      const k = await kur();
      const y = coreIsi(k);
      await sahip().sorgu("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('ORN-TKH', 'ORN neden', 900) ON CONFLICT DO NOTHING");
      const [a, bas] = [yeniId(), simdi];
      await oku([st(k, y, a, 3, bas)]);
      await onay(y);
      await vt().tx((db) => smartesHataliKaydi(db, yoneticiId, y.emirId, { isEmriId: y.adim, hurdaNedeniKodu: 'ORN-TKH', adet: 1, aciklama: null }, 1));
      await oku([st(k, y, a, 3, bas, simdi)]);
      assert.deepEqual([(await adim(y)).durum, await saglam(y)], ['tamam', 3]);
      await oku([st(k, y, yeniId(), 1, simdi)]);
      assert.deepEqual([(await adim(y)).durum, await saglam(y)], ['calisiyor', 4]);
    });

    test('5439: eski numarayla sayılıp reddedilen parça kendi numarasında sayıldıktan sonra ana emre yazılmaz', async () => {
      const k = await kur();
      const y = coreIsi(k);
      await sahip().sorgu("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('ORN-TKH', 'ORN neden', 900) ON CONFLICT DO NOTHING");
      const [a, bas] = [yeniId(), simdi];
      await oku([st(k, y, a, 3, bas)]);
      await onay(y);
      const h1 = await vt().tx((db) => smartesHataliKaydi(db, yoneticiId, y.emirId, { isEmriId: y.adim, hurdaNedeniKodu: 'ORN-TKH', adet: 1, aciklama: null }, 1));
      const h2 = await vt().tx((db) => smartesHataliKaydi(db, yoneticiId, y.emirId, { isEmriId: y.adim, hurdaNedeniKodu: 'ORN-TKH', adet: 1, aciklama: null }, 2));
      const bitis = simdi;
      await oku([st(k, y, a, 3, bas, bitis)]);
      const yonetici = await yon();
      await vt().tx((db) => hataliKarariVer(db, yonetici, h1.kayitId, { karar: 'rework', not: null, ncrKimlik: null }));
      // Operatör eski numarayı seçer, 1 sayar; CORE reddeder ve doğru numarayı söyler.
      const b = yeniId(); const bBas = simdi;
      await oku([st(k, y, b, 1, bBas)]);
      const bBit = simdi;
      await oku([st(k, y, b, 1, bBas, bBit)]);
      // İletiye uyar: aynı parça kendi işinde sayılır ve biter.
      const kol = h1.hedefEmir.id;
      await sahip().sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', saglam_adet = 1, bitis = now(), baslama = COALESCE(baslama, now()) WHERE uretim_emri_id = $1 AND durum <> 'tamam'", [kol]);
      await sahip().sorgu("UPDATE uretim_emri SET durum = 'bitti', saglam_adet = 1, bitis = now(), baslama = COALESCE(baslama, now()) WHERE id = $1", [kol]);
      await oku([st(k, y, b, 1, bBas, bBit)]);
      assert.equal(await saglam(y), 3);
      await vt().tx((db) => hataliKarariVer(db, yonetici, h2.kayitId, { karar: 'hurda', not: null, ncrKimlik: null }));
      await oku([st(k, y, b, 1, bBas, bBit)]);
      await oku([st(k, y, b, 1, bBas, bBit)]);
      const c = yeniId();
      await oku([st(k, y, c, 0, simdi)]);
      await oku([st(k, y, c, 0, simdi)]);
      assert.equal(await saglam(y), 3, 'kolda sayılan parça ana emirde ikinci kez sayılmaz');
      assert.notEqual((await adim(y)).emir, 'basladi');
    });

    test('A1: bitiş, yeni satır ve adedi tek okumada gelir; satır kimliği ters sırada da olsa sonuç aynıdır', async () => {
      for (const ters of [false, true]) {
        const k = await kur();
        const y = await op10(k);
        const idler = [yeniId(), yeniId()] as [number, number];
        const [a, b] = ters ? [idler[1], idler[0]] : idler;
        const bas = simdi;
        await oku([st(k, y, a, 3, bas)]);
        await onay(y);
        const an = simdi;
        await oku([st(k, y, a, 3, bas, an), st(k, y, b, 4, an)]);
        assert.deepEqual([await hareketler(a), await hareketler(b)], [['baslat:yazildi', 'bitir:yazildi'], ['baslat:yazildi']], String(ters));
        await oku([st(k, y, b, 4, an)]);
        assert.deepEqual([(await adim(y)).durum, await saglam(y), (await izler(y)).length], ['calisiyor', 7, 1], String(ters));
      }
    });

    test('K2, H5: yeni satır başka tezgâhtaysa adet ve kullanım o tezgâhındır; üçüncü satır da açar, her bitişin izi vardır', async () => {
      const k = await kur();
      const y = await op10(k);
      await biten(k, y);
      const oteki = { ...y, kod: k.makineKodu };
      const [b, bBas] = [yeniId(), simdi];
      await oku([st(k, oteki, b, 2, bBas)]);
      await oku([st(k, oteki, b, 2, bBas)]);
      assert.deepEqual([(await sayimlar(y)).at(-1), (await acikIs(k)).map((x) => x.emir)], [`saglam:2:${k.makineId}`, [y.emirId]]);
      const bBit = simdi;
      await oku([st(k, oteki, b, 2, bBas, bBit)]);
      const c = yeniId();
      await oku([st(k, y, c, 1, simdi)]);
      await oku([]);
      assert.deepEqual([(await adim(y)).durum, await saglam(y), (await izler(y)).map((i) => i.adet)], ['calisiyor', 6, [3, 5]]);
    });

    test('K3, A2: öteki satır bitmeden başlamış satır, adım kapanınca onu bitiş anında açar; bekleyen adedi bir kez yazılır', async () => {
      const k = await kur();
      const y = await op10(k);
      const [a, b, bas] = [yeniId(), yeniId(), simdi];
      const oteki = { ...y, kod: k.makineKodu };
      await oku([st(k, y, a, 3, bas)]);
      await onay(y);
      const bBas = simdi;
      await oku([st(k, y, a, 3, bas), st(k, oteki, b, 4, bBas)]);
      assert.match(String(await hareketler(b)), /^baslat:hata/);
      const bitis = simdi;
      await oku([st(k, y, a, 3, bas, bitis), st(k, oteki, b, 4, bBas)]);
      await oku([st(k, oteki, b, 4, bBas)]);
      await oku([st(k, oteki, b, 4, bBas)]);
      assert.deepEqual([(await adim(y)).durum, await saglam(y), (await izler(y)).map((i) => [i.zaman.getTime(), i.bitis.getTime()])], ['calisiyor', 7, [[bitis, bitis]]]);
    });

    test('K4: ilk okunduğunda bitmiş satır adedini yazar ve adımı kendi bitişiyle bitirir; bitişi geriye çekmez', async () => {
      for (const once of [false, true]) {
        const k = await kur();
        const y = await op10(k);
        const { bitis } = await biten(k, y);
        const b = yeniId();
        const [bBas, bBit] = once ? [bitis - 3 * DK, bitis - DK] : [simdi, simdi + 2 * DK];
        await oku([st(k, y, b, 4, bBas, bBit)]);
        await oku([]);
        const s = await adim(y);
        assert.deepEqual([s.durum, s.saglam, s.bitis?.getTime(), (await izler(y)).length, await hareketler(b)],
          ['tamam', 7, Math.max(bitis, bBit), 1, ['baslat:yazildi', 'bitir:yazildi']], String(once));
      }
    });

    test('K5, A5: son adımıyla bitmiş emir açılır, planlamacıya haber verilir; ikinci bitişte stok ve sevkiyat toplamdır (3 + 2), kapanış tektir', async () => {
      await sahip().sorgu("INSERT INTO bildirim_olay_acik (tur, acik) VALUES ('smartes.adim-yeniden-acildi', true) ON CONFLICT (tur) DO UPDATE SET acik = true");
      const k = await kur();
      const y = coreIsi(k);
      const stok = async () => (await vt().sorgu<{ x: string }>(
        `SELECT tur || ':' || coalesce(giris_kaynagi, cikis_nedeni, '-') || ':' || coalesce(hedef_kalite_durumu, '-') || ':' || miktar::float8 AS x FROM stok_hareketi WHERE uretim_emri_id = $1 ORDER BY id`, [y.emirId])).map((r) => r.x);
      const sevk = async () => (await vt().sorgu<{ x: string }>("SELECT adet::float8::text AS x FROM sevkiyat_bekleyen WHERE uretim_emri_id = $1 AND kaynak = 'urun' ORDER BY id", [y.emirId])).map((r) => r.x);
      // Emre 3 adet ayrılmıştır; bitişte kalkar, bitiş geri alınınca stokta boşta duran 3 adetle geri gelir.
      const m = (await sahip().tek<{ id: number }>('SELECT malzeme_no AS id FROM uretim_emri WHERE id = $1', [y.emirId]))!.id;
      await sahip().sorgu('INSERT INTO stok_rezerve (malzeme_id, uretim_emri_id, miktar) VALUES ($1, $2, 3)', [m, y.emirId]);
      const ayirma = async () => (await vt().sorgu<{ x: string }>("SELECT tur || ':' || neden AS x FROM stok_rezerve_kaydi WHERE uretim_emri_id = $1 AND malzeme_id = $2 ORDER BY id", [y.emirId, m])).map((r) => r.x);
      await biten(k, y);
      assert.equal((await adim(y)).emir, 'bitti');
      assert.deepEqual([await stok(), await sevk()], [['giris:uretim:karar_bekliyor:3', 'transfer:-:serbest:3'], ['3']]);
      const [b, bBas] = [yeniId(), simdi];
      await oku([st(k, y, b, 0, bBas)]);
      assert.deepEqual([(await adim(y)).emir, (await bildirimler()).length], ['basladi', 1]);
      assert.match((await bildirimler())[0]!, /Emir bitmişti, SmartES üretimi sürdürüyor\.$/);
      await oku([st(k, y, b, 2, bBas)]);
      assert.deepEqual(await ayirma(), ['kaldir:Emir bitti', 'ayir:Bitiş geri alındı'], 'satır yeniden okununca yinelenmez');
      await oku([st(k, y, b, 2, bBas, simdi)]);
      const s = await adim(y);
      assert.deepEqual([s.emir, s.saglam], ['bitti', 5]);
      assert.deepEqual([await stok(), await sevk()], [['giris:uretim:karar_bekliyor:3', 'transfer:-:serbest:3', 'giris:uretim:serbest:2'], ['5']]);
      assert.equal((await vt().tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_emirleri_kapanis WHERE uretim_emri_id = $1', [y.emirId]))!.n, 1);
    });

    test('K5b: ayrılanın tamamı stokta boşta değilse planlamacının bildirimi bunu söyler (5098)', async () => {
      await sahip().sorgu("INSERT INTO bildirim_olay_acik (tur, acik) VALUES ('smartes.adim-yeniden-acildi', true) ON CONFLICT (tur) DO UPDATE SET acik = true");
      const k = await kur();
      const y = coreIsi(k);
      await sahip().sorgu('INSERT INTO stok_rezerve (malzeme_id, uretim_emri_id, miktar) SELECT malzeme_no, id, 30 FROM uretim_emri WHERE id = $1', [y.emirId]);
      await biten(k, y);
      const once = await bildirimler();
      await oku([st(k, y, yeniId(), 0, simdi)]);
      const yeni = (await bildirimler()).filter((m) => !once.includes(m));
      assert.equal(yeni.length, 1);
      assert.match(yeni[0]!, /Malzeme ayırmasının tamamı geri gelmedi/);
    });

    test('K7: hazırlıkla açılan satır adımı duraklı açar, üretime geçince sürdürür', async () => {
      const k = await kur();
      const y = await op10(k);
      await biten(k, y);
      const [b, bBas] = [yeniId(), simdi];
      await oku([st(k, y, b, 0, bBas, null, { ACTIVITY: '2' })]);
      assert.deepEqual([await hareketler(b), (await adim(y)).durum, (await olaylar(y)).at(-1), (await kullanimlar(y)).filter((u) => u.bitis === null).length],
        [['ayar:yazildi'], 'calisiyor', 'duraklat', 0]);
      await oku([st(k, y, b, 0, bBas)]);
      await oku([st(k, y, b, 4, bBas)]);
      assert.deepEqual([await hareketler(b), (await olaylar(y)).at(-1), await saglam(y)], [['ayar:yazildi', 'baslat:yazildi'], 'devam', 7]);
    });

    test('Risk 1, N1: önceden yazılmış hazırlık adımı kilitlemez ve öteki satırın işini sürdürmez; adım kapanınca o satır açar', async () => {
      for (const eskiKayit of [false, true]) {
        const k = await kur();
        const y = await op10(k);
        const oteki = { ...y, kod: k.makineKodu };
        const [b, a, c, bBas] = [yeniId(), yeniId(), yeniId(), simdi];
        await oku([st(k, oteki, b, 0, bBas, null, { ACTIVITY: '2' })]);
        if (eskiKayit) await sahip().sorgu('UPDATE smartes_hareket SET olay_id = NULL WHERE smartes_id = $1', [b]);
        const bas = simdi;
        await oku([st(k, y, a, 3, bas), st(k, oteki, b, 0, bBas, null, { ACTIVITY: '2' })]);
        await onay(y);
        await oku([st(k, y, a, 3, bas), st(k, oteki, b, 0, bBas, null, { ACTIVITY: '2' })]);
        // A hazırlığa dönüp duraklar, B üretime geçer: işi A sürdürüyor sayılır, bitişi de yazılır.
        if (!eskiKayit) {
          await oku([st(k, y, a, 3, bas, null, { ACTIVITY: '2' })]);
          assert.equal((await olaylar(y)).at(-1), 'duraklat');
          await oku([st(k, y, a, 3, bas, null, { ACTIVITY: '2' }), st(k, oteki, b, 4, bBas)]);
          assert.equal((await hareketler(b)).at(-1), `baslat:hata:${ADIM_BASLAMIS}`);
          await oku([st(k, y, a, 3, bas)]);
          assert.equal((await hareketler(a)).at(-1), 'devam:yazildi');
        }
        await oku([st(k, y, a, 3, bas, simdi)]);
        assert.equal((await hareketler(a)).at(-1), 'bitir:yazildi');
        await oku([st(k, oteki, b, 4, bBas)]);
        await oku([st(k, oteki, b, 4, bBas)]);
        assert.deepEqual([(await hareketler(b)).at(-1), await saglam(y)], ['baslat:yazildi', 7], String(eskiKayit));
        await oku([st(k, oteki, b, 4, bBas, simdi)]);
        await oku([st(k, y, c, 5, simdi)]);
        await oku([]);
        assert.deepEqual([(await adim(y)).durum, await saglam(y)], ['calisiyor', 12], String(eskiKayit));
      }
    });

    test('A4: adımı hazırlığıyla açan satır dururken kişi bitirirse yeni satır açmaz', async () => {
      const k = await kur();
      const y = coreIsi(k);
      await biten(k, y);
      await oku([st(k, y, yeniId(), 0, simdi, null, { ACTIVITY: '2' })]);
      assert.equal((await adim(y)).durum, 'calisiyor');
      const kisi = await yon();
      const kaynak = (x: string) => sahip().sorgu('UPDATE istasyon SET sayim_kaynagi = $2 WHERE id = $1', [k.istasyonId, x]);
      await kaynak('terminal');
      await vt().tx((db) => emirBitir(db, kisi, y.emirId, undefined, new Date(simdi).toISOString(), y.adim));
      await kaynak('ikisi');
      const c = yeniId();
      await oku([st(k, y, c, 4, simdi)]);
      assert.deepEqual([await hareketler(c), (await adim(y)).durum], [[`baslat:hata:${HAREKET_ILETILERI.kisiBitirdi}`], 'tamam']);
    });

    test('K10: hedefi dolmuş adım da açılır', async () => {
      const k = await kur();
      const y = coreIsi(k);
      const [a, b, bas] = [yeniId(), yeniId(), simdi];
      await oku([st(k, y, a, 5, bas)]);
      await onay(y);
      await oku([st(k, y, a, 5, bas, simdi)]);
      assert.equal((await adim(y)).emir, 'bitti');
      const bBas = simdi;
      await oku([st(k, y, b, 0, bBas)]);
      await oku([st(k, y, b, 1, bBas)]);
      assert.deepEqual([(await adim(y)).durum, await saglam(y)], ['calisiyor', 6]);
    });

    test('K11, A4: kapanışı onaylı emir ve kişinin bitirdiği adım açılmaz; nedeni satırda yazar', async () => {
      const k = await kur();
      const y = coreIsi(k);
      await biten(k, y);
      await sahip().sorgu('UPDATE uretim_emirleri_kapanis SET mudur_kisi_id = $2, mudur_zamani = now() WHERE uretim_emri_id = $1', [y.emirId, yoneticiId]);
      const b = yeniId();
      await oku([st(k, y, b, 4, simdi)]);
      await reddedilir(y, b, 'Emrin kapanışında onay var; önce kapanış geri açılır ya da onay geri çekilir.');
      assert.equal((await adim(y)).emir, 'bitti');

      const k2 = await kur();
      const y2 = coreIsi(k2);
      const [a, bas] = [yeniId(), simdi];
      await oku([st(k2, y2, a, 3, bas)]);
      await onay(y2);
      const kisi = await yon();
      const kaynak = (x: string) => sahip().sorgu('UPDATE istasyon SET sayim_kaynagi = $2 WHERE id = $1', [k2.istasyonId, x]);
      await kaynak('terminal');
      await vt().tx((db) => emirBitir(db, kisi, y2.emirId, undefined, new Date(simdi).toISOString(), y2.adim));
      await kaynak('ikisi');
      const c = yeniId();
      await oku([st(k2, y2, a, 3, bas, simdi), st(k2, y2, c, 4, simdi)]);
      await reddedilir(y2, c, HAREKET_ILETILERI.kisiBitirdi);
    });

    test('A3: başlatma reddedilirse açılış da geri döner', async () => {
      const k = await kur();
      const y = await op10(k);
      await biten(k, y);
      const makine = (aktif: boolean) => sahip().sorgu('UPDATE makine SET aktif = $2 WHERE kod = $1', [k.makineKodu.replace(/^TKCNC/, 'TKM').replace(/-1$/, '-0'), aktif]);
      await makine(false);
      const b = yeniId();
      const bas = simdi;
      await oku([st(k, y, b, 0, bas)]);
      assert.match(String(await hareketler(b)), /^baslat:hata/);
      assert.deepEqual([(await adim(y)).durum, await izler(y), (await olaylar(y)).length], ['tamam', [], 0]);
      await makine(true);
      await vt().tx((db) => hareketleriYaz(db, new Date(simdi), { yeniden: true }));
      assert.deepEqual([await hareketler(b), (await adim(y)).durum], [['baslat:yazildi'], 'calisiyor']);
    });

    test('K13: 12 saattir okunmayan açık satır adımı açmaz', async () => {
      const k = await kur();
      const y = await op10(k);
      const [a, b, bas] = [yeniId(), yeniId(), simdi];
      await oku([st(k, y, a, 3, bas)]);
      await onay(y);
      await oku([st(k, y, a, 3, bas), st(k, { ...y, kod: k.makineKodu }, b, 0, simdi)]);
      assert.deepEqual(await hareketler(b), [`baslat:hata:${ADIM_BASLAMIS}`]);
      simdi += 13 * 60 * DK;
      await oku([st(k, y, a, 3, bas, simdi)]);
      await oku([]);
      await reddedilir(y, b, HAREKET_ILETILERI.eskiSatir);
    });

    test('A6: aynı tezgâhta ardından yenisi açılmış açık satır, yeni okunmuş olsa da adımı açmaz', async () => {
      const k = await kur();
      const y = await op10(k);
      const oteki = { ...y, kod: k.makineKodu };
      const [a, b, c, bas] = [yeniId(), yeniId(), yeniId(), simdi];
      await oku([st(k, y, a, 3, bas)]);
      await onay(y);
      const bBas = simdi;
      await oku([st(k, y, a, 3, bas), st(k, oteki, b, 0, bBas)]);
      await oku([st(k, y, a, 3, bas, simdi), st(k, oteki, b, 0, bBas)]);
      assert.deepEqual([(await adim(y)).durum, await hareketler(b)], ['tamam', [`baslat:hata:${ADIM_BASLAMIS}`]]);
      // Dakikalık okuma C'yi yalnız saklar (adım bitmiş), ama bekleyen B'yi yeniden dener.
      sahte.isleyiciler.set('WorkOrdersStatusList', () => tablo([st(k, oteki, b, 0, bBas), st(k, oteki, c, 0, simdi)]));
      simdi += DK;
      assert.equal((await acikIsTuru(vt(), turOrtami())).tur, 'okundu');
      await reddedilir(y, b, HAREKET_ILETILERI.eskiSatir);
    });

    test('A6: 12 saatten önce bitmiş satır adımı açmaz', async () => {
      const k = await kur();
      const y = await op10(k);
      const { bitis } = await biten(k, y);
      simdi += 13 * 60 * DK;
      const b = yeniId();
      await oku([st(k, y, b, 4, bitis, bitis + 5 * DK)]);
      await reddedilir(y, b, HAREKET_ILETILERI.eskiSatir);
    });

    test('K15, H4: dakikalık okuma açmaz; sonraki olağan okuma açar ve adedi bir kez yazar', async () => {
      const k = await kur();
      const y = await op10(k);
      await biten(k, y);
      const [b, bBas] = [yeniId(), simdi];
      sahte.isleyiciler.set('WorkOrdersStatusList', () => tablo([st(k, y, b, 4, bBas)]));
      simdi += DK;
      assert.equal((await acikIsTuru(vt(), turOrtami())).tur, 'okundu');
      assert.deepEqual([(await adim(y)).durum, await hareketler(b)], ['tamam', []]);
      await oku([st(k, y, b, 4, bBas)]);
      await oku([st(k, y, b, 4, bBas)]);
      assert.deepEqual([(await adim(y)).durum, await saglam(y)], ['calisiyor', 7]);
    });

    test('K9: aynı anda iki tur: adım bir kez açılır, adet bir kez yazılır', async () => {
      const k = await kur();
      const y = await op10(k);
      await biten(k, y);
      const [b, bBas] = [yeniId(), simdi];
      sahte.isleyiciler.set('WorkOrdersStatusList', () => tablo([st(k, y, b, 4, bBas)]));
      simdi += 5 * DK;
      await Promise.all([okumaTuru(vt(), 'is-emri-durumu', turOrtami()), okumaTuru(vt(), 'is-emri-durumu', turOrtami()), acikIsTuru(vt(), turOrtami())]);
      await oku([st(k, y, b, 4, bBas)]);
      assert.deepEqual([(await adim(y)).durum, await saglam(y), (await izler(y)).length, await hareketler(b)], ['calisiyor', 7, 1, ['baslat:yazildi']]);
    });

    test('V1: açık telafi emri varken de açılır; bildirim telafi emrini söyler', async () => {
      const [k, t] = [await kur(), await kur()];
      const y = coreIsi(k);
      await biten(k, y);
      await sahip().sorgu("UPDATE uretim_emri SET emir_turu = 'telafi', telafi_kaynak_emir_id = $2 WHERE id = $1", [t.core.emirId, y.emirId]);
      const no = (await sahip().tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [t.core.emirId]))!.no;
      await oku([st(k, y, yeniId(), 0, simdi)]);
      assert.equal((await adim(y)).durum, 'calisiyor');
      assert.ok((await bildirimler()).some((m) => m.includes(`Telafi emri ${no} açık`)), String(await bildirimler()));
    });

    test('K6, H3: sonraki adım çalışırken açılır ve ona dokunmaz; eski satırın sonradan azalan adedi açık adımda düzeltilir', async () => {
      const k = await kur();
      const y = await op10(k);
      const { a, bas, bitis } = await biten(k, y);
      const s2 = yeniId();
      const sBas = simdi;
      await oku([satir(k, k.smartes.no, s2, 0, sBas)]);
      await oku([satir(k, k.smartes.no, s2, 1, sBas)]);
      const once = [await sayimlar(k.smartes), await olaylar(k.smartes), await kullanimlar(k.smartes)];
      const [b, bBas] = [yeniId(), simdi];
      await oku([satir(k, k.smartes.no, s2, 1, sBas), st(k, y, b, 4, bBas)]);
      await oku([satir(k, k.smartes.no, s2, 1, sBas), st(k, y, a, 2, bas, bitis), st(k, y, b, 4, bBas)]);
      assert.deepEqual([await sayimlar(k.smartes), await olaylar(k.smartes), await kullanimlar(k.smartes)], once);
      assert.deepEqual([(await adim(y)).durum, await adimDurumu(k.smartes), await saglam(y)], ['calisiyor', 'calisiyor', 6]);
    });
  });

  describe('SmartES iş değiştirince (D2)', () => {
    test('işin sayımı yazılamasa da biten satır tezgâhı bitiş anında bırakır; sayım bekler, adım bitmez', async () => {
      const k = await kur();
      const [id, bas] = [yeniId(), simdi];
      await oku([satir(k, k.smartes.no, id, 0, bas)]);
      assert.deepEqual((await acikIs(k)).map((x) => x.emir), [k.smartes.emirId]);
      const bitis = simdi + DK;
      await oku([satir(k, k.smartes.no, id, 5, bas, bitis, takiliSayim)]);
      assert.deepEqual(await acikIs(k), []);
      const [u] = await kullanimlar(k.smartes);
      assert.equal(u?.bitis?.getTime(), bitis);
      assert.equal(u?.kapatan, operatorId);
      assert.equal(await acikKatilim(k.smartes), 0);
      assert.equal(await adimDurumu(k.smartes), 'calisiyor');
      assert.deepEqual(await sayimlar(k.smartes), []);
      assert.ok((await onaylar(id))[0]?.startsWith('5:bekliyor'), String(await onaylar(id)));
    });

    test('sırası gelmemiş adımın reddedilen "bitir"i tezgâhı tutmaz; yazılmış sayım yerindedir', async () => {
      const k = await kur();
      const [id, bas] = [yeniId(), simdi];
      await oku([satir(k, k.smartes.no, id, 0, bas)]);
      await oku([satir(k, k.smartes.no, id, 5, bas)]);
      await oku([satir(k, k.smartes.no, id, 5, bas, simdi + DK)]);
      assert.ok((await hareketler(id)).some((h) => h.startsWith('bitir:hata')), String(await hareketler(id)));
      assert.deepEqual(await acikIs(k), []);
      assert.deepEqual(await sayimlar(k.smartes), [`karar_bekliyor:5:${k.makineId}`]);
    });

    test('yeni işin CORE\'da emri olmasa da eski iş yeni işin başlangıcında bırakılır; dakikalık okuma da bırakır', async () => {
      const k = await kur();
      const [a, b, bas] = [yeniId(), yeniId(), simdi];
      await oku([satir(k, k.smartes.no, a, 0, bas)]);
      const yeni = simdi + 2 * DK;
      sahte.isleyiciler.set('WorkOrdersStatusList', () => tablo([satir(k, 'ORN-CORE-DISI', b, 0, yeni)]));
      simdi += 5 * DK;
      assert.equal((await acikIsTuru(vt(), turOrtami())).tur, 'okundu');
      assert.deepEqual(await acikIs(k), []);
      assert.equal((await kullanimlar(k.smartes))[0]?.bitis?.getTime(), yeni);
      assert.deepEqual(await olaylar(k.smartes), []);
      assert.equal(await baslat(k), null);
    });

    test('yeni işin CORE\'da emri varsa aynı turda tezgâhta o başlar', async () => {
      const k = await kur();
      const [a, b, bas] = [yeniId(), yeniId(), simdi];
      await oku([satir(k, k.smartes.no, a, 0, bas)]);
      await oku([satir(k, k.smartes.no, a, 3, bas, simdi + DK, takiliSayim), satir(k, k.core.no, b, 0, simdi + 2 * DK)]);
      assert.deepEqual((await acikIs(k)).map((x) => x.emir), [k.core.emirId]);
      assert.deepEqual(await hareketler(b), ['baslat:yazildi']);
    });

    test('aynı işin ikinci satırı, eski iş ve başka tezgâhın işi tezgâhı bıraktırmaz', async () => {
      const k = await kur();
      const [a, b, c, d, bas] = [yeniId(), yeniId(), yeniId(), yeniId(), simdi];
      await oku([satir(k, 'ORN-ESKI', c, 1, bas - 30 * DK), satir(k, k.smartes.no, a, 0, bas)]);
      await oku([satir(k, k.smartes.no, a, 0, bas), satir(k, k.smartes.no, b, 0, simdi + DK),
        { ...satir(k, 'ORN-BASKA', d, 0, simdi + 2 * DK), MACHINE_CODE: k.makineKodu.replace(/-1$/, '-0') }]);
      const acik = await acikIs(k);
      assert.deepEqual(acik.map((x) => x.emir), [k.smartes.emirId]);
      assert.equal(acik[0]?.baslama.getTime(), bas);
    });

    test('aynı veriyle ikinci tur ve eşzamanlı iki tur hiçbir şey değiştirmez', async () => {
      const k = await kur();
      const [a, bas] = [yeniId(), simdi];
      await oku([satir(k, k.smartes.no, a, 0, bas)]);
      const s = [satir(k, k.smartes.no, a, 0, bas), satir(k, 'ORN-CORE-DISI', yeniId(), 0, simdi + DK)];
      sahte.isleyiciler.set('WorkOrdersStatusList', () => tablo(s));
      simdi += 5 * DK;
      await Promise.all([okumaTuru(vt(), 'is-emri-durumu', turOrtami()), acikIsTuru(vt(), turOrtami())]);
      const ilk = await kullanimlar(k.smartes);
      assert.ok(ilk[0]?.bitis);
      await oku(s);
      assert.deepEqual(await kullanimlar(k.smartes), ilk);
      assert.equal(await tezgahBirakmaTuru(vt(), new Date(simdi)), 0);
    });

    test('SmartES eski işe dönerse (devam) iş tezgâhta kalır', async () => {
      const k = await kur();
      const [a, b, bas] = [yeniId(), yeniId(), simdi];
      await oku([satir(k, k.smartes.no, a, 0, bas)]);
      const durus = simdi + DK;
      await oku([satir(k, k.smartes.no, a, 0, bas, null, { ACTIVITY: '3', ACTIVITY_NAME: 'ORN duruş', ACTIVITY_START_DATETIME: tesis(durus) }), satir(k, 'ORN-CORE-DISI', b, 0, durus + DK)]);
      const donus = simdi + DK;
      const s = [satir(k, k.smartes.no, a, 0, bas, null, { ACTIVITY_START_DATETIME: tesis(donus) }), satir(k, 'ORN-CORE-DISI', b, 0, durus + DK)];
      await oku(s);
      await oku(s);
      assert.deepEqual(await hareketler(a), ['baslat:yazildi', 'durdur:yazildi', 'devam:yazildi']);
      assert.deepEqual((await acikIs(k)).map((x) => x.emir), [k.smartes.emirId]);
    });

    test('geç yazılan başlatma tezgâhı geri almaz', async () => {
      const k = await kur();
      const [a, b, bas] = [yeniId(), yeniId(), simdi];
      const yok = acanAlanlari('ORN-GEC');
      // Kişisi eşlenmemiş kullanıcının başlatması bekler; bu arada tezgâh başka işe geçer.
      await oku([satir(k, k.smartes.no, a, 0, bas, null, yok), satir(k, 'ORN-CORE-DISI', b, 0, bas + DK)]);
      assert.deepEqual(await hareketler(a), ['baslat:kisi-bekliyor']);
      await vt().tx((db) => listeYaz(db, 'kullanici', listeKayitlari('kullanici', sahteKullaniciListesi()).kayitlar, new Date(simdi)));
      await ata('kullanici', yoneticiId, 'ORN-GEC');
      await oku([satir(k, k.smartes.no, a, 0, bas, null, yok), satir(k, 'ORN-CORE-DISI', b, 0, bas + DK)]);
      assert.deepEqual(await hareketler(a), ['baslat:yazildi']);
      assert.deepEqual(await acikIs(k), []);
      assert.equal((await kullanimlar(k.smartes))[0]?.bitis?.getTime(), bas + DK);
      assert.equal(await baslat(k), null);
    });

    test('tezgâh başka işe geçmeden önceki "devam" sonradan okunursa tezgâh boş kalır', async () => {
      const k = await kur();
      const [a, bas] = [yeniId(), simdi];
      await oku([satir(k, k.smartes.no, a, 0, bas)]);
      await oku([satir(k, k.smartes.no, a, 0, bas, null, { ACTIVITY: '3', ACTIVITY_NAME: 'ORN duruş', ACTIVITY_START_DATETIME: tesis(simdi + DK) })]);
      await oku([satir(k, k.smartes.no, a, 0, bas, null, { ACTIVITY_START_DATETIME: tesis(simdi + DK) }), satir(k, 'ORN-CORE-DISI', yeniId(), 0, simdi + 2 * DK)]);
      assert.deepEqual(await hareketler(a), ['baslat:yazildi', 'durdur:yazildi', 'devam:yazildi']);
      assert.deepEqual(await acikIs(k), []);
      assert.equal(await acikKatilim(k.smartes), 0);
    });

    test('kodu eşlenmemiş ya da SmartES\'ten okunamayan iş bırakılmaz', async () => {
      const k = await kur();
      const [a, bas] = [yeniId(), simdi];
      await oku([satir(k, k.smartes.no, a, 0, bas)]);
      await oku([]);
      await sahip().sorgu("UPDATE smartes_esleme SET smartes_kod = $2 WHERE tur = 'makine' AND smartes_kod = $1", [k.makineKodu, `${k.makineKodu}-YOK`]);
      await oku([satir(k, k.smartes.no, a, 0, bas, simdi + DK)]);
      assert.deepEqual((await acikIs(k)).map((x) => x.emir), [k.smartes.emirId]);
    });

    test('iki tezgâhtaki işin yalnız değişen tezgâhı bırakılır; katılım son tezgâhla kapanır', async () => {
      const k = await kur();
      const [a, bas] = [yeniId(), simdi];
      await oku([satir(k, k.core.no, a, 0, bas)]);
      const oteki = (await vt().tek<{ id: number }>("SELECT tmi_id AS id FROM smartes_esleme WHERE tur = 'makine' AND smartes_kod = $1", [k.makineKodu.replace(/-1$/, '-0')]))!.id;
      await sahip().sorgu(
        `INSERT INTO uretim_emirleri_makine_kullanimi (emir_id, is_emri_id, istasyon_id, makine_id, kisi_id, baslama)
         SELECT emir_id, is_emri_id, istasyon_id, $2, kisi_id, baslama FROM uretim_emirleri_makine_kullanimi WHERE is_emri_id = $1`, [k.core.adim, oteki]);
      await oku([satir(k, k.core.no, a, 0, bas), satir(k, 'ORN-CORE-DISI', yeniId(), 0, simdi + DK)]);
      assert.deepEqual((await kullanimlar(k.core)).map((u) => u.bitis === null), [false, true]);
      assert.equal(await acikKatilim(k.core), 1);
      assert.deepEqual((await vt().tx((db) => emirAkisKaydi(db, k.core.emirId)))?.tezgahsiz, []);
      assert.equal(await vt().tx((db) => smartesTezgahiniBirak(db, yoneticiId, { emirId: k.core.emirId, isEmriId: k.core.adim, an: new Date(simdi).toISOString() })), 1);
      assert.equal(await acikKatilim(k.core), 0);
      const tezgahsiz = (await vt().tx((db) => emirAkisKaydi(db, k.core.emirId)))?.tezgahsiz;
      assert.deepEqual(tezgahsiz?.map((x) => [x.isEmriId, Date.parse(x.bas), x.bitis]), [[k.core.adim, simdi, null]]);
    });

    test('bırakılan iş plan ve tezgâh okumasında tezgâhta sayılmaz', async () => {
      const k = await kur();
      await oku([satir(k, k.smartes.no, yeniId(), 0, simdi)]);
      const ret = await baslat(k);
      assert.equal(await devral(k, ret!.ayrinti!.kullanimId), null);
      await vt().tx(async (db) => {
        assert.equal((await makinelerdekiIsler(db, [k.makineId])).get(k.makineId)?.isEmriId, k.core.adim);
        const isler = await planlanacakIsEmirleri(db);
        assert.equal(isler.find((i) => i.id === k.core.adim)?.fiiliMakineId, k.makineId);
        assert.equal(isler.find((i) => i.id === k.smartes.adim)?.fiiliMakineId, undefined);
      });
    });

    test('okumanın sorgu sayısı tutulan tezgâh sayısıyla büyümez', async () => {
      const k = await kur();
      await oku([satir(k, k.smartes.no, yeniId(), 0, simdi)]);
      const say = async (): Promise<number> => {
        let n = 0;
        await vt().tx((db) => {
          const sayan = new Proxy(db, { get: (h, ad) => {
            const d = Reflect.get(h, ad) as unknown;
            return ad === 'sorgu' || ad === 'tek' ? (...x: unknown[]) => { n += 1; return (d as (...y: unknown[]) => unknown).apply(h, x); } : d;
          } });
          return tezgahlariBirak(sayan, new Date(simdi));
        });
        return n;
      };
      const once = await say();
      const k2 = await kur();
      await oku([satir(k2, k2.smartes.no, yeniId(), 0, simdi)]);
      assert.equal(await say(), once);
    });

    test('terminalin işine dokunulmaz', async () => {
      const k = await kur();
      assert.equal(await baslat(k), null);
      // SmartES aynı işi de bitmiş gösterir: çalışmayı terminal başlattıysa tezgâhı yalnız terminal bırakır.
      await oku([satir(k, k.core.no, yeniId(), 0, simdi, simdi + DK), satir(k, 'ORN-CORE-DISI', yeniId(), 0, simdi + 2 * DK)]);
      assert.deepEqual((await acikIs(k)).map((x) => x.emir), [k.core.emirId]);
    });
  });

  describe('bırakmanın sınırları (Test bakışı H1, H2, H4, H5)', () => {
    // SmartES'te tezgâh başka işe geçmiş, CORE henüz bırakmamış.
    const gecmis = async (hangi: 'smartes' | 'core' = 'smartes') => {
      const k = await kur();
      const [id, bas] = [yeniId(), simdi];
      await oku([satir(k, k[hangi].no, id, 0, bas)]);
      await sahip().sorgu(
        `INSERT INTO smartes_is_emri_durumu (smartes_id, is_emri_no, makine_kodu, baslangic, ham, ilk_okuma, son_okuma) VALUES ($1, 'ORN-CORE-DISI', $2, $3, '{}', $4, $4)`,
        [yeniId(), k.makineKodu, new Date(bas + DK), new Date(simdi)]);
      return { k, id };
    };
    const kimin = async (k: Kurulum) => (await acikIs(k)).map((x) => x.emir);

    test('önce SmartES sonra terminal başlattıysa iş terminalindir; okuma turu ayırmaz', async () => {
      const { k } = await gecmis('core');
      await sahip().sorgu(
        `INSERT INTO uretim_kaydi (emir_id, kisi_id, istasyon_id, olay, zaman, is_emri_id, baslatan_kaynak) SELECT emir_id, kisi_id, istasyon_id, olay, zaman + interval '1 second', is_emri_id, 'terminal'
           FROM uretim_kaydi WHERE is_emri_id = $1 AND olay = 'baslat'`, [k.core.adim]);
      assert.equal(await tezgahBirakmaTuru(vt(), new Date(simdi)), 0);
      assert.deepEqual(await kimin(k), [k.core.emirId]);
    });

    test('kullanım açıldıktan sonra okunmamış eski satır işi bırakmaz', async () => {
      const { k } = await gecmis();
      await sahip().sorgu('UPDATE uretim_emirleri_makine_kullanimi SET baslama = $2 WHERE is_emri_id = $1 AND bitis IS NULL', [k.smartes.adim, new Date(simdi + DK)]);
      assert.equal(await tezgahBirakmaTuru(vt(), new Date(simdi + 2 * DK)), 0);
      assert.deepEqual(await kimin(k), [k.smartes.emirId]);
    });

    test('karar ile emir kilidi arasında iş SmartES\'te devam ederse tezgâhta kalır', async () => {
      const { k, id } = await gecmis();
      let tur: Promise<number> | undefined;
      await vt().tx(async (db) => {
        await db.sorgu('SELECT 1 FROM uretim_emri WHERE id = $1 FOR UPDATE', [k.smartes.emirId]);
        tur = tezgahBirakmaTuru(vt(), new Date(simdi));
        // Tur emir kilidini bekleyene dek durulur.
        for (let i = 0; i < 200; i += 1) {
          if ((await sahip().tek<{ n: number }>("SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'"))!.n > 0) break;
          await new Promise((r) => { setTimeout(r, 10); });
        }
        await sahip().sorgu(
          "INSERT INTO smartes_hareket (smartes_id, sira, tur, an, durum, olusma) VALUES ($1, 90, 'devam', $2, 'bekliyor', now())", [id, new Date(simdi)]);
      });
      assert.equal(await tur, 0);
      assert.deepEqual(await kimin(k), [k.smartes.emirId]);
    });

    test('yapılamayan bırakma akış günlüğüne bir kez yazılır, tur sürer', async () => {
      const { k } = await gecmis();
      await sahip().sorgu(`CREATE FUNCTION orn_birakma_reddi() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'ORN ret' USING ERRCODE = '23514', CONSTRAINT = 'orn_ret'; END $$`);
      await sahip().sorgu(`CREATE TRIGGER orn_birakma_reddi BEFORE UPDATE ON uretim_emirleri_makine_kullanimi FOR EACH ROW WHEN (OLD.makine_id = ${String(k.makineId)}) EXECUTE FUNCTION orn_birakma_reddi()`);
      try {
        for (const _ of [1, 2]) assert.equal(await tezgahBirakmaTuru(vt(), new Date(simdi)), 0);
      } finally {
        await sahip().sorgu('DROP TRIGGER orn_birakma_reddi ON uretim_emirleri_makine_kullanimi');
      }
      const gunluk = await vt().sorgu<{ sonuc: string }>('SELECT sonuc FROM smartes_akis_gunlugu WHERE ileti LIKE $1', [`İş tezgâhtan ayrılamadı (makine ${String(k.makineId)},%`]);
      assert.deepEqual(gunluk, [{ sonuc: 'hata' }]);
      assert.equal(await tezgahBirakmaTuru(vt(), new Date(simdi)), 1);
    });
  });

  describe('terminalden başlatma (D3)', () => {
    test('dolu tezgâh cevabı SmartES işini, emir no ve OP ile söyler; onaysız hiçbir şey değişmez', async () => {
      const k = await kur();
      await oku([satir(k, k.smartes.no, yeniId(), 0, simdi)]);
      const ret = await baslat(k);
      assert.deepEqual([ret?.ayrinti?.emir.id, ret?.ayrinti?.smartes], [k.smartes.emirId, { opNo: 20 }]);
      assert.deepEqual((await acikIs(k)).map((x) => x.emir), [k.smartes.emirId]);
      assert.equal(await adimDurumu(k.core), 'bekliyor');
    });

    test('onayda SmartES işi duruşsuz ayrılır, terminal işi başlar; kişi ve an kullanımdadır', async () => {
      const k = await kur();
      const id = yeniId();
      await oku([satir(k, k.smartes.no, id, 0, simdi)]);
      const ret = await baslat(k);
      assert.equal(await devral(k, ret!.ayrinti!.kullanimId), null);
      assert.deepEqual((await acikIs(k)).map((x) => x.emir), [k.core.emirId]);
      const [eski] = await kullanimlar(k.smartes);
      assert.equal(eski?.kapatan, yoneticiId);
      assert.ok(eski?.bitis && eski.bitis <= (await kullanimlar(k.core))[0]!.bas);
      assert.deepEqual([await olaylar(k.smartes), await sayimlar(k.smartes), await adimDurumu(k.smartes)], [[], [], 'calisiyor']);
      // İkinci kez gelen onay (çift dokunma, iki kişi) hiçbir şey yazmaz.
      assert.ok(await devral(k, ret!.ayrinti!.kullanimId));
      assert.deepEqual((await acikIs(k)).map((x) => x.emir), [k.core.emirId]);
    });

    test('pencere açıkken tezgâh okuma turunda boşaldıysa eski onay reddedilir', async () => {
      const k = await kur();
      const [id, bas] = [yeniId(), simdi];
      await oku([satir(k, k.smartes.no, id, 0, bas)]);
      const ret = await baslat(k);
      await oku([satir(k, k.smartes.no, id, 0, bas), satir(k, 'ORN-CORE-DISI', yeniId(), 0, simdi + DK)]);
      assert.match(String((await devral(k, ret!.ayrinti!.kullanimId))?.message), /^Makinedeki iş değişti/);
      assert.equal(await adimDurumu(k.core), 'bekliyor');
    });

    test('yeni iş başlatılamazsa SmartES işi tezgâhta kalır', async () => {
      const k = await kur();
      await oku([satir(k, k.smartes.no, yeniId(), 0, simdi)]);
      const ret = await baslat(k);
      await sahip().sorgu("UPDATE istasyon SET sayim_kaynagi = 'smartes' WHERE id = $1", [k.istasyonId]);
      assert.ok(await devral(k, ret!.ayrinti!.kullanimId));
      assert.deepEqual((await acikIs(k)).map((x) => x.emir), [k.smartes.emirId]);
      assert.equal(await acikKatilim(k.smartes), 1);
    });

    const devralUcu = (k: Kurulum, kullanimId: number) => istek('POST', `/adimli-emirler/${k.core.emirId}/is-emirleri/${k.core.adim}/makine-devral`, { kullanimId });

    test('duraklatılmış terminal işi onayla sürer (devam); kişi denetim kaydındadır', async () => {
      const k = await kur();
      assert.equal(await baslat(k), null);
      const y = await yon();
      await vt().tx((db) => emirDuraklat(db, y, k.core.emirId, new Date(simdi).toISOString(), k.core.adim));
      await oku([satir(k, k.smartes.no, yeniId(), 0, simdi)]);
      const u = await vt().tek<{ id: number }>('SELECT id FROM uretim_emirleri_makine_kullanimi WHERE makine_id = $1 AND bitis IS NULL', [k.makineId]);
      assert.equal((await devralUcu(k, u!.id)).statusCode, 200);
      assert.deepEqual((await acikIs(k)).map((x) => x.emir), [k.core.emirId]);
      assert.deepEqual([await olaylar(k.core), await olaylar(k.smartes)], [['duraklat', 'devam'], []]);
      const d = await vt().tek<{ kisi: number }>("SELECT kisi_id AS kisi FROM denetim_kaydi WHERE yol LIKE '%makine-devral' AND govde->>'kullanimId' = $1", [String(u!.id)]);
      assert.equal(d?.kisi, yoneticiId);
    });

    test('iki onay ve okuma turu aynı anda: biri yazar, kilitlenme ve sunucu hatası olmaz', async () => {
      const k = await kur();
      const [a, bas] = [yeniId(), simdi];
      await oku([satir(k, k.smartes.no, a, 0, bas)]);
      const ret = await baslat(k);
      sahte.isleyiciler.set('WorkOrdersStatusList', () => tablo([satir(k, k.smartes.no, a, 2, bas), satir(k, 'ORN-CORE-DISI', yeniId(), 0, simdi)]));
      simdi += 5 * DK;
      const [x, y] = await Promise.all([devralUcu(k, ret!.ayrinti!.kullanimId), devralUcu(k, ret!.ayrinti!.kullanimId), okumaTuru(vt(), 'is-emri-durumu', turOrtami())]);
      const kodlar = [x.statusCode, y.statusCode].sort();
      assert.ok(kodlar.every((c) => c === 200 || c === 409) && kodlar.filter((c) => c === 200).length <= 1, String(kodlar));
      assert.equal((await kullanimlar(k.smartes)).filter((u) => u.bitis === null).length, 0);
      assert.ok((await kullanimlar(k.core)).length <= 1);
    });

    test('CORE\'da açılıp SmartES\'in başlattığı iş de duruşsuz ayrılır', async () => {
      const k = await kur();
      await oku([satir(k, k.core.no, yeniId(), 0, simdi)]);
      assert.deepEqual((await acikIs(k)).map((x) => x.emir), [k.core.emirId]);
      assert.equal(await vt().tx((db) => smartesTezgahiniBirak(db, yoneticiId, { emirId: k.core.emirId, isEmriId: k.core.adim, an: new Date(simdi).toISOString() })), 1);
      assert.deepEqual([await acikIs(k), await olaylar(k.core)], [[], []]);
    });
  });

  describe('bırakılan işin kuyruğu', () => {
    test('bırakıldıktan sonra gelen adet aynı tezgâha bir kez yazılır', async () => {
      const k = await kur();
      const [id, bas] = [yeniId(), simdi];
      await oku([satir(k, k.smartes.no, id, 0, bas)]);
      const s = [satir(k, k.smartes.no, id, 5, bas), satir(k, 'ORN-CORE-DISI', yeniId(), 0, simdi + 2 * DK)];
      await oku(s);
      await oku(s);
      assert.deepEqual(await acikIs(k), []);
      assert.deepEqual(await sayimlar(k.smartes), [`karar_bekliyor:5:${k.makineId}`]);
      await oku([satir(k, k.smartes.no, id, 9, bas), s[1]!]);
      assert.deepEqual(await sayimlar(k.smartes), [`karar_bekliyor:5:${k.makineId}`, `karar_bekliyor:4:${k.makineId}`]);
    });

    test('adımın hiç çalışmadığı tezgâhla gelen adet yazılmaz; bırakılmış işe elle üretim kaydı yine girilemez', async () => {
      const k = await kur();
      const [id, bas] = [yeniId(), simdi];
      await oku([satir(k, k.smartes.no, id, 0, bas)]);
      const baskaTezgah = { MACHINE_CODE: k.makineKodu.replace(/-1$/, '-0') };
      await oku([satir(k, k.smartes.no, id, 5, bas, null, baskaTezgah), satir(k, 'ORN-CORE-DISI', yeniId(), 0, simdi + DK)]);
      assert.deepEqual(await sayimlar(k.smartes), []);
      assert.ok((await onaylar(id))[0]?.startsWith('5:hata:Bu makine bu adımda çalışmıyor'), String(await onaylar(id)));
      await assert.rejects(sahip().sorgu(
        `INSERT INTO uretim_olayi (emir_id, kisi_id, istasyon_id, olay, zaman, is_emri_id) VALUES ($1, $2, $3, 'duraklat', $4, $5)`,
        [k.smartes.emirId, yoneticiId, k.istasyonId, new Date(simdi), k.smartes.adim]), /SmartES/);
    });

    test('devralmadan önceki anla gelen duruş SmartES işine yazılır; terminal işi sürer', async () => {
      const k = await kur();
      const [id, bas] = [yeniId(), simdi];
      await oku([satir(k, k.smartes.no, id, 0, bas)]);
      const ret = await baslat(k);
      assert.equal(await devral(k, ret!.ayrinti!.kullanimId), null);
      await oku([satir(k, k.smartes.no, id, 0, bas, null, { ACTIVITY: '3', ACTIVITY_NAME: 'ORN duruş', ACTIVITY_START_DATETIME: tesis(bas + DK) })]);
      assert.deepEqual(await hareketler(id), ['baslat:yazildi', 'durdur:yazildi']);
      assert.deepEqual((await acikIs(k)).map((x) => x.emir), [k.core.emirId]);
    });
  });

  describe('terminal işi çalışırken gelen adet (D4, D5)', () => {
    // SmartES işi tezgâhta okunmuş (0 adet), iki dakika sonra tezgâhı terminal işi devralmış.
    const devralinmis = async () => {
      const k = await kur();
      const [id, bas] = [yeniId(), simdi];
      await oku([satir(k, k.smartes.no, id, 0, bas)]);
      simdi += 2 * DK;
      const ret = await baslat(k);
      assert.equal(await devral(k, ret!.ayrinti!.kullanimId), null);
      return { k, id, bas, devirAni: simdi };
    };
    const terminalBirak = async (k: Kurulum) => {
      const y = await yon();
      await vt().tx((db) => emirDuraklat(db, y, k.core.emirId, new Date(simdi).toISOString(), k.core.adim));
    };
    const onayIdleri = async (id: number) => (await vt().sorgu<{ id: number }>('SELECT id::int AS id FROM smartes_adet_onayi WHERE smartes_id = $1 ORDER BY id', [id])).map((x) => x.id);
    const karar = async (yol: 'onayla' | 'reddet', idler: number[]) =>
      (await istek('POST', `/smartes/adet-onaylari/${yol}`, { idler, ...(yol === 'reddet' ? { neden: 'Terminalde sayıldı' } : {}) })).json() as { islenen: number; hatalar: { ileti: string }[] };
    const saglam = async (is: Is) => (await vt().tek<{ n: number }>("SELECT coalesce(sum(adet), 0)::int AS n FROM uretim_sayimi WHERE is_emri_id = $1 AND tur <> 'hurda'", [is.adim]))!.n;

    test('adet hiçbir işe yazılmaz, onayda iki iş de görünür; "yaz" bir kez yazar', async () => {
      const { k, id, bas } = await devralinmis();
      await oku([satir(k, k.smartes.no, id, 5, bas)]);
      assert.deepEqual([await sayimlar(k.smartes), await sayimlar(k.core), await onaylar(id)], [[], [], ['5:bekliyor:terminal-isi']]);
      assert.deepEqual((await acikIs(k)).map((x) => x.emir), [k.core.emirId]);
      const [onay] = await onayIdleri(id);
      const liste = (await istek('GET', '/smartes/adet-onaylari?gorunum=bekliyor&sayfaBoyu=200')).json() as { satirlar: { id: number; opNo: number; terminalIsi: { emirNo: string; opNo: number } | null }[] };
      const s = liste.satirlar.find((x) => x.id === onay);
      const coreNo = (await vt().tx((db) => emirNolari(db, [k.core.emirId]))).get(k.core.emirId);
      assert.deepEqual([s?.opNo, s?.terminalIsi], [20, { emirNo: coreNo, opNo: 10 }]);
      const sonuc = await Promise.all([karar('onayla', [onay!]), karar('onayla', [onay!])]);
      assert.equal(sonuc[0].islenen + sonuc[1].islenen, 1, JSON.stringify(sonuc));
      assert.equal((await karar('reddet', [onay!])).islenen, 0);
      assert.deepEqual([await saglam(k.smartes), await saglam(k.core)], [5, 0]);
      await oku([satir(k, k.smartes.no, id, 5, bas)]);
      assert.equal(await saglam(k.smartes), 5);
    });

    test('"yazma" hiçbir işe eklemez, aynı adet geri gelmez ve devreye alma farkında yeniden önerilmez', async () => {
      const { k, id, bas } = await devralinmis();
      await oku([satir(k, k.smartes.no, id, 5, bas)]);
      const [onay] = await onayIdleri(id);
      assert.equal((await karar('reddet', [onay!])).islenen, 1);
      assert.equal((await karar('reddet', [onay!])).islenen, 0);
      await oku([satir(k, k.smartes.no, id, 5, bas)]);
      assert.deepEqual([await onaylar(id), await saglam(k.smartes), await saglam(k.core)], [['5:reddedildi'], 0, 0]);
      const ayna = (uretilen: number, sonOkuma: string) =>
        sahip().sorgu('UPDATE smartes_is_emri SET uretilen = $2, taban_yazilan = 0, gecmis_sayim_bitti = now(), son_okuma = $3 WHERE adim_id = $1', [k.smartes.adim, uretilen, sonOkuma]);
      const y = await yon();
      const adim = async () => (await vt().tx((db) => devreyeOnizlemesi(db, y, k.smartes.emirId, {}))).adimlar.find((a) => a.isEmriId === k.smartes.adim);
      const ozet = async () => { const a = await adim(); return [a?.smartes, a?.core, a?.reddedilen, a?.terminalde, a?.fark]; };
      await ayna(5, '2099-01-01');
      assert.deepEqual(await ozet(), [5, 0, 0, 5, 0]);
      // SmartES'in emir adedi sayımdan önce okunmuşsa da CORE fazla görünmez.
      await ayna(0, '2026-01-01');
      assert.deepEqual(await ozet(), [0, 0, 0, 5, 0]);
    });

    const coreaDevral = async (k: Kurulum, sayim: 'durdur' | 'al') => {
      const { ozetler, adimlar } = (await istek('GET', `/smartes/devralma/${k.smartes.emirId}`)).json() as DevralmaOnizlemesi;
      const y = await yon();
      const an = simdi;
      await vt().tx((db) => emriDevral(db, y, k.smartes.emirId, { sayim, adet: 'kalsin', gerekce: 'ORN gerekçe', ozet: ozetler.kalsin }, () => new Date(an))); // saat-serbest: sahte saat
      return adimlar.find((a) => a.isEmriId === k.smartes.adim)!;
    };

    test('4850 T38, T39: devralınca terminal işi kararı bekleyen adet de kapanır; "yazma" denen adet "SmartES adedine getir"de önerilmez', async () => {
      const { k, id, bas } = await devralinmis();
      await oku([satir(k, k.smartes.no, id, 5, bas)]);
      const [onay] = await onayIdleri(id);
      assert.equal((await karar('reddet', [onay!])).islenen, 1);
      await oku([satir(k, k.smartes.no, id, 8, bas)]);
      assert.deepEqual(await onaylar(id), ['5:reddedildi', '3:bekliyor:terminal-isi']);
      await sahip().sorgu("UPDATE smartes_is_emri SET uretilen = 8, taban_yazilan = 0, gecmis_sayim_bitti = now(), son_okuma = '2026-01-01' WHERE adim_id = $1", [k.smartes.adim]);
      await sahip().sorgu('UPDATE smartes_is_emri SET taban_yazilan = 0 WHERE takip_no = (SELECT takip_no FROM smartes_is_emri WHERE adim_id = $1)', [k.smartes.adim]);
      await ayar('smartes.is-emri-senkronu', true);
      const a = await coreaDevral(k, 'durdur');
      assert.deepEqual([a.smartes, a.bekleyen, a.eklenecek], [8, 3, 3], '5 terminalde sayıldı');
      assert.deepEqual(await onaylar(id), ['5:reddedildi', '3:kapandi']);
      assert.equal(await saglam(k.smartes), 0);
    });

    test('4850 T66: devralınan işin tezgâhı, SmartES o işi göstermeyi sürdürse de terminal işi bitince geri açılmaz; seçim Al iken de', async () => {
      for (const sayim of ['durdur', 'al'] as const) {
        const k = await kur();
        const [id, bas] = [yeniId(), simdi];
        await oku([satir(k, k.smartes.no, id, 0, bas)]);
        assert.deepEqual((await acikIs(k)).map((x) => x.emir), [k.smartes.emirId]);
        await coreaDevral(k, sayim);
        assert.deepEqual(await acikIs(k), []);
        simdi += DK;
        assert.equal(await baslat(k), null);
        simdi += DK;
        await terminalBirak(k);
        for (let i = 0; i < 2; i += 1) await oku([satir(k, k.smartes.no, id, 0, bas)]);
        assert.deepEqual(await acikIs(k), [], sayim);
      }
    });

    test('terminal işinden önce biten üretim doğrudan yazılır; bir dakika sonrasına taşan tamamıyla onaya düşer', async () => {
      const once = await devralinmis();
      await oku([satir(once.k, once.k.smartes.no, once.id, 5, once.bas, once.devirAni)]);
      assert.deepEqual([await onaylar(once.id), await saglam(once.k.smartes)], [['5:yazildi'], 5]);
      const tasan = await devralinmis();
      await oku([satir(tasan.k, tasan.k.smartes.no, tasan.id, 5, tasan.bas, tasan.devirAni + DK)]);
      assert.deepEqual([await onaylar(tasan.id), await saglam(tasan.k.smartes)], [['5:bekliyor:terminal-isi'], 0]);
    });

    test('terminal işi iki okuma arasında başlayıp bitse de adet onaya düşer; sonraki adetler beklemeden yazılır', async () => {
      const { k, id, bas } = await devralinmis();
      simdi += DK;
      await terminalBirak(k);
      await oku([satir(k, k.smartes.no, id, 5, bas)]);
      await oku([satir(k, k.smartes.no, id, 8, bas)]);
      assert.deepEqual(await onaylar(id), ['5:bekliyor:terminal-isi', '3:yazildi']);
      const [onay] = await onayIdleri(id);
      assert.equal((await karar('onayla', [onay!])).islenen, 1);
      assert.equal(await saglam(k.smartes), 8);
    });

    test('son okuma biliniyorsa ondan önceki terminal işi sayılmaz, bilinmiyorsa aralık işin başından açılır', async () => {
      for (const bilinen of [true, false]) {
        const { k, id, bas } = await devralinmis();
        simdi += DK;
        await terminalBirak(k);
        await oku([satir(k, k.smartes.no, id, 0, bas)]);
        if (!bilinen) await sahip().sorgu('UPDATE smartes_is_emri_durumu SET adet_okuma = NULL WHERE smartes_id = $1', [id]);
        await oku([satir(k, k.smartes.no, id, 5, bas)]);
        assert.deepEqual(await onaylar(id), [bilinen ? '5:yazildi' : '5:bekliyor:terminal-isi']);
      }
    });

    test('okumadan sonra ulaşan çevrimdışı terminal başlatması yazılmamış adedi onaya düşürür', async () => {
      const k = await kur();
      const [id, bas] = [yeniId(), simdi];
      await oku([satir(k, k.smartes.no, id, 0, bas)]);
      const devirAni = simdi + 2 * DK;
      await oku([satir(k, k.smartes.no, id, 5, bas, null, takiliSayim)]);
      assert.deepEqual(await onaylar(id), ['5:bekliyor:kisi-eslenmedi']);
      const okuma = simdi;
      simdi = devirAni;
      const ret = await baslat(k);
      assert.equal(await devral(k, ret!.ayrinti!.kullanimId), null);
      simdi = okuma;
      await oku([satir(k, k.smartes.no, id, 5, bas, null, takiliSayim)]);
      assert.deepEqual([await onaylar(id), await saglam(k.smartes)], [['5:bekliyor:terminal-isi'], 0]);
    });

    test('terminale bırakılan adedin sonradan azalması da karara gider', async () => {
      for (const once of [false, true]) {
        const { k, id, bas } = await devralinmis();
        await oku([satir(k, k.smartes.no, id, 5, bas)]);
        if (once) assert.equal((await karar('reddet', await onayIdleri(id))).islenen, 1);
        simdi += DK;
        await terminalBirak(k);
        await oku([satir(k, k.smartes.no, id, 5, bas)]);
        await oku([satir(k, k.smartes.no, id, 4, bas)]);
        assert.deepEqual(await onaylar(id), [once ? '5:reddedildi' : '5:bekliyor:terminal-isi', '-1:bekliyor:terminal-isi']);
        assert.equal(await saglam(k.smartes), 0);
      }
    });

    test('terminalde başlatılan iş SmartES\'te de seçiliyse sahip kuralı sürer', async () => {
      const k = await kur();
      assert.equal(await baslat(k), null);
      const [id, bas] = [yeniId(), simdi];
      await oku([satir(k, k.core.no, id, 0, bas)]);
      await oku([satir(k, k.core.no, id, 5, bas)]);
      const [o] = await onaylar(id);
      assert.ok(o?.startsWith('5:hata') && !o.includes('terminal-isi'), String(o));
      assert.equal(await saglam(k.core), 0);
    });

    test('fire kendi anıyla sorulur: terminal işinden önceki yazılır, sonraki onaya düşer', async () => {
      const { k, devirAni } = await devralinmis();
      const [a, b] = [yeniId(), yeniId()];
      const red = (id: number, an: number) => ({ smartesId: id, isEmriNo: k.smartes.no, makineKodu: k.makineKodu, istasyonKodu: null, neden: 'ORN Çapak', nedenKodu: null, adet: 1, zaman: new Date(an), ham: {} }) as unknown as RedKaydi;
      await vt().tx(async (db) => {
        for (const r of [red(a, devirAni - DK), red(b, devirAni + DK)]) {
          await redYaz(db, r, new Date(simdi));
          assert.equal(await hurdaOnayinaAl(db, r, new Date(simdi), 'dogrudan'), 1);
        }
      });
      const o = await vt().sorgu<{ bekleme: string }>('SELECT bekleme FROM smartes_adet_onayi WHERE red_id = ANY($1::bigint[]) ORDER BY red_id', [[a, b]]);
      assert.deepEqual(o.map((x) => x.bekleme), ['fire-eslenmedi', 'terminal-isi']);
    });

    test('terminal işi bilinmeden "terminal-isi" beklemesi yazılamaz', async () => {
      const { k, id, bas } = await devralinmis();
      await oku([satir(k, k.smartes.no, id, 5, bas)]);
      await assert.rejects(sahip().sorgu('UPDATE smartes_adet_onayi SET terminal_is_emri_id = NULL WHERE smartes_id = $1', [id]), /smartes_adet_onayi_terminal_isi/);
    });
  });

  describe('SmartES eski işe dönünce ya da eski işte kalınca (D6)', () => {
    const an = () => new Date(simdi).toISOString();
    const calisan = async () => {
      const k = await kur();
      assert.equal(await baslat(k), null);
      return k;
    };
    const terminalBitir = async (k: Kurulum) => {
      simdi += DK;
      const y = await yon();
      await vt().tx((db) => emirBitir(db, y, k.core.emirId, 5, an(), k.core.adim));
    };
    const uyari = (k: Kurulum) => vt().tx((db) => terminaldekindenBaskaIs(db, k.makineId, new Date(simdi)));
    const emirNo = async (is: Is) => (await vt().tx((db) => emirNolari(db, [is.emirId]))).get(is.emirId);

    test('terminal işi tezgâhtayken SmartES\'te başlayan iş tezgâhı almaz; hareketi yazılır, adedi onaya düşer', async () => {
      const k = await calisan();
      const [id, bas] = [yeniId(), simdi + DK];
      await oku([satir(k, k.smartes.no, id, 0, bas)]);
      assert.deepEqual([await hareketler(id), await adimDurumu(k.smartes), await acikKatilim(k.smartes)], [['baslat:yazildi'], 'calisiyor', 0]);
      assert.deepEqual((await acikIs(k)).map((x) => x.emir), [k.core.emirId]);
      const [u] = await kullanimlar(k.smartes);
      assert.deepEqual(u?.bitis, u?.bas);
      assert.deepEqual([await adimDurumu(k.core), await olaylar(k.core)], ['calisiyor', []]);
      await oku([satir(k, k.smartes.no, id, 5, bas)]);
      assert.deepEqual([await onaylar(id), await sayimlar(k.core)], [['5:bekliyor:terminal-isi'], []]);
    });

    test('aynı turda tezgâhsız başlayan işin ardından boş tezgâhta başlayan iş tezgâhını alır', async () => {
      const dolu = await calisan();
      const bos = await kur();
      const [id, bas] = [yeniId(), simdi + DK];
      await oku([satir(dolu, dolu.smartes.no, id, 0, bas), satir(bos, bos.smartes.no, yeniId(), 0, bas)]);
      assert.deepEqual([(await acikIs(dolu)).map((x) => x.emir), await acikKatilim(dolu.smartes)], [[dolu.core.emirId], 0]);
      assert.deepEqual([(await acikIs(bos)).map((x) => x.emir), await acikKatilim(bos.smartes), (await kullanimlar(bos.smartes)).length], [[bos.smartes.emirId], 1, 1]);
    });

    test('terminal işi tezgâhtayken SmartES\'te duruştan dönen iş de tezgâhı ve kişiyi almaz', async () => {
      const k = await calisan();
      const [id, bas] = [yeniId(), simdi + DK];
      await oku([satir(k, k.smartes.no, id, 0, bas)]);
      const durusBasi = simdi;
      await oku([satir(k, k.smartes.no, id, 0, bas, null, { ACTIVITY: '3', ACTIVITY_NAME: 'ORN duruş', ACTIVITY_START_DATETIME: tesis(durusBasi) })]);
      await oku([satir(k, k.smartes.no, id, 0, bas)]);
      assert.deepEqual(await hareketler(id), ['baslat:yazildi', 'durdur:yazildi', 'devam:yazildi']);
      assert.deepEqual([(await acikIs(k)).map((x) => x.emir), await acikKatilim(k.smartes), await olaylar(k.core)], [[k.core.emirId], 0, []]);
    });

    test('terminal işi bitince SmartES\'in gösterdiği iş boşalma anından tezgâha döner ve adedi yazılır', async () => {
      const k = await calisan();
      const [id, bas] = [yeniId(), simdi + DK];
      await oku([satir(k, k.smartes.no, id, 0, bas)]);
      await terminalBitir(k);
      const bosaldi = simdi;
      await oku([satir(k, k.smartes.no, id, 0, bas)]);
      const acik = await acikIs(k);
      assert.deepEqual([acik.map((x) => x.emir), acik[0]?.baslama.getTime()], [[k.smartes.emirId], bosaldi]);
      assert.equal(await acikKatilim(k.smartes), 1);
      await oku([satir(k, k.smartes.no, id, 3, bas)]);
      assert.deepEqual([await onaylar(id), (await kullanimlar(k.smartes)).length], [['3:yazildi'], 2]);
    });

    test('araya SmartES\'te başka iş girip bittiyse tezgâh ondan sonra döner', async () => {
      const k = await calisan();
      const [id, bas] = [yeniId(), simdi + DK];
      await oku([satir(k, k.smartes.no, id, 0, bas)]);
      await terminalBitir(k);
      const araBitis = simdi + 3 * DK;
      await oku([satir(k, k.smartes.no, id, 0, bas), satir(k, 'ORN-CORE-DISI', yeniId(), 0, simdi + DK, araBitis)]);
      assert.deepEqual((await acikIs(k)).map((x) => [x.emir, x.baslama.getTime()]), [[k.smartes.emirId, araBitis]]);
    });

    test('iki tezgâhtaki işin biri devralınıp boşalınca iş o tezgâha döner; katılım tek kalır', async () => {
      const k = await calisan();
      const [id, bas] = [yeniId(), simdi + DK];
      await oku([satir(k, k.smartes.no, id, 0, bas)]);
      const oteki = (await vt().tek<{ id: number }>("SELECT tmi_id AS id FROM smartes_esleme WHERE tur = 'makine' AND smartes_kod = $1", [k.makineKodu.replace(/-1$/, '-0')]))!.id;
      await sahip().tx(async (db) => {
        await db.sorgu("SELECT set_config('tmiv2.smartes_yazar', 'evet', true)");
        await db.sorgu(
          `INSERT INTO uretim_emirleri_makine_kullanimi (emir_id, is_emri_id, istasyon_id, makine_id, kisi_id, baslama)
           SELECT emir_id, is_emri_id, istasyon_id, $2, kisi_id, baslama FROM uretim_emirleri_makine_kullanimi WHERE is_emri_id = $1`, [k.smartes.adim, oteki]);
        await db.sorgu(
          `INSERT INTO uretim_emirleri_katilim (emir_id, is_emri_id, kisi_id, istasyon_id, giris)
           SELECT emir_id, is_emri_id, kisi_id, istasyon_id, baslama FROM uretim_emirleri_makine_kullanimi WHERE is_emri_id = $1 AND makine_id = $2`, [k.smartes.adim, oteki]);
      });
      await terminalBitir(k);
      await oku([satir(k, k.smartes.no, id, 0, bas)]);
      assert.deepEqual([(await acikIs(k)).map((x) => x.emir), await acikKatilim(k.smartes)], [[k.smartes.emirId], 1]);
    });

    test('aktarım kapatılıp açılsa da SmartES\'te süren iş boşalan tezgâha döner; bitince tezgâhı ve adımı bırakır', async () => {
      const k = await calisan();
      const [id, bas] = [yeniId(), simdi + DK];
      await oku([satir(k, k.smartes.no, id, 0, bas)]);
      await ayar('smartes.sayim-aktarimi', false);
      await ayar('smartes.sayim-aktarimi', true);
      try {
        simdi += DK;
        await vt().sorgu('UPDATE smartes_sayim_aktarimi SET acilis = $1', [new Date(simdi)]);
        await terminalBitir(k);
        await oku([satir(k, k.smartes.no, id, 0, bas)]);
        assert.deepEqual((await acikIs(k)).map((x) => x.emir), [k.smartes.emirId]);
        await oku([satir(k, k.smartes.no, id, 0, bas, simdi + DK)]);
        assert.deepEqual([await acikIs(k), (await hareketler(id)).at(-1)?.startsWith('bitir')], [[], true]);
      } finally { await vt().sorgu("UPDATE smartes_sayim_aktarimi SET acilis = '2026-01-01'"); }
    });

    test('mola, duruş, SmartES duruşu, okunmayan ya da biten satır tezgâhı geri vermez', async () => {
      const mola = await calisan();
      const [id, bas] = [yeniId(), simdi + DK];
      await oku([satir(mola, mola.smartes.no, id, 0, bas)]);
      const y = await yon();
      await vt().tx((db) => emirDuraklat(db, y, mola.core.emirId, an(), mola.core.adim));
      await oku([satir(mola, mola.smartes.no, id, 0, bas)]);
      assert.deepEqual(await acikIs(mola), []);
      await vt().tx((db) => emirDevam(db, y, mola.core.emirId, [mola.makineId], an(), mola.core.adim));
      assert.deepEqual((await acikIs(mola)).map((x) => x.emir), [mola.core.emirId]);

      const eski = await calisan();
      const [eskiId, eskiBas] = [yeniId(), simdi + DK];
      await oku([satir(eski, eski.smartes.no, eskiId, 0, eskiBas)]);
      await terminalBitir(eski);
      await oku([]);
      assert.deepEqual(await acikIs(eski), []);
      await oku([satir(eski, eski.smartes.no, eskiId, 0, eskiBas, simdi)]);
      assert.deepEqual(await acikIs(eski), []);

      const durus = await calisan();
      const [dId, dBas] = [yeniId(), simdi + DK];
      const durusSatiri = () => satir(durus, durus.smartes.no, dId, 0, dBas, null, { ACTIVITY: '3', ACTIVITY_NAME: 'ORN duruş', ACTIVITY_START_DATETIME: tesis(dBas + DK) });
      await oku([durusSatiri()]);
      await terminalBitir(durus);
      await oku([durusSatiri()]);
      assert.deepEqual([(await olaylar(durus.smartes)).at(-1), await acikIs(durus)], ['durdur', []]);
    });

    test('etkin kaynağı artık SmartES olmayan istasyonda iş tezgâha dönmez', async () => {
      const k = await calisan();
      const [id, bas] = [yeniId(), simdi + DK];
      await oku([satir(k, k.smartes.no, id, 0, bas)]);
      await terminalBitir(k);
      await sahip().sorgu("UPDATE istasyon SET sayim_kaynagi = 'terminal' WHERE id = $1", [k.istasyonId]);
      await oku([satir(k, k.smartes.no, id, 0, bas)]);
      assert.deepEqual(await acikIs(k), []);
    });

    test('uyarı SmartES\'in gösterdiği işi emir ve OP ile, CORE\'da yoksa SmartES numarasıyla söyler; aynı iş, eski okuma ve boş tezgâh uyarmaz', async () => {
      const k = await calisan();
      assert.equal(await uyari(k), null);
      const [id, bas] = [yeniId(), simdi + DK];
      await oku([satir(k, k.core.no, yeniId(), 0, bas, simdi + 2 * DK), satir(k, k.smartes.no, id, 0, bas + 2 * DK)]);
      assert.deepEqual(await uyari(k), { isEmriNo: k.smartes.no, emirNo: await emirNo(k.smartes), opNo: 20 });
      simdi += 6 * DK;
      assert.equal(await uyari(k), null);
      await oku([satir(k, 'ORN-CORE-DISI', yeniId(), 0, simdi)]);
      assert.deepEqual(await uyari(k), { isEmriNo: 'ORN-CORE-DISI', emirNo: null, opNo: null });
      const ayni = await calisan();
      await oku([satir(ayni, ayni.core.no, yeniId(), 0, simdi + DK)]);
      assert.equal(await uyari(ayni), null);
      const smartesin = await kur();
      await oku([satir(smartesin, smartesin.smartes.no, yeniId(), 0, simdi)]);
      assert.equal(await uyari(smartesin), null);
    });
  });

  describe('bekleyen ve reddedilen hareketler (D7)', () => {
    const oncekiAdim = (k: Kurulum, id: number, ok: number, bas: number, bit: number | null = null) =>
      satir(k, k.smartes.no.replace(/-1$/, '-0'), id, ok, bas, bit, { MACHINE_CODE: k.makineKodu.replace(/-1$/, '-0') });
    // İlk parça kararı gelmeden önceki operasyon bitmez; karar da emri değiştirir.
    const ilkParcaOnayi = async (k: Kurulum, adim?: number) => {
      const isEmriId = adim ?? (await vt().tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira LIMIT 1', [k.smartes.emirId]))!.id;
      const c = await istek('POST', `/kalite-merkezi/ilk-parca/${k.smartes.emirId}/karar`, { karar: 'onay', gerekce: 'ORN: kontrol planı yok', isEmriId });
      assert.equal(c.statusCode, 200, c.body);
    };
    const surum = async (id: number) => (await vt().sorgu<{ x: string }>('SELECT xmin::text AS x FROM smartes_hareket WHERE smartes_id = $1 ORDER BY sira', [id])).map((h) => h.x);

    test('önceki operasyon bitmediği için reddedilen "bitir", emirde bir şey değişince kendiliğinden yazılır; değişmedikçe denenmez', async () => {
      const k = await kur();
      const [id, bas] = [yeniId(), simdi];
      await oku([satir(k, k.smartes.no, id, 0, bas)]);
      await oku([satir(k, k.smartes.no, id, 50, bas, simdi + DK)]);
      assert.equal(await sayimlar(k.smartes).then((x) => x.length), 1);
      const [baslatma, bitirme] = await hareketler(id);
      assert.equal(baslatma, 'baslat:yazildi');
      assert.ok(bitirme?.startsWith('bitir:hata:'), String(bitirme));
      const once = await surum(id);
      await oku([]);
      await oku([]);
      assert.deepEqual(await surum(id), once);
      const [onceki, oBas] = [yeniId(), simdi];
      await oku([oncekiAdim(k, onceki, 50, oBas, simdi + DK)]);
      assert.match(String((await hareketler(onceki)).at(-1)), /^bitir:hata:.*ilk parça kararı/);
      await ilkParcaOnayi(k);
      await oku([]);
      await oku([]);
      assert.match(String((await hareketler(id)).at(-1)), /^bitir:hata:.*ilk parça kararı/);
      await ilkParcaOnayi(k, k.smartes.adim);
      await oku([]);
      assert.deepEqual([(await hareketler(onceki)).at(-1), await hareketler(id)], ['bitir:yazildi', ['baslat:yazildi', 'bitir:yazildi']]);
      assert.equal(await adimDurumu(k.smartes), 'tamam');
    });

    test('son okumasından sonraya yaslanan eski başlatma tezgâhı tutmaz; satır yeniden okunursa iş tezgâha döner', async () => {
      // Kişi eşlemesi geç geldiği için başlatma, önceki operasyonun kaydından sonra yazılır.
      const kisisiz = acanAlanlari('ORN-SONRA');
      const [biten, suren] = [await kur(), await kur()];
      const [bitenId, surenId, bas] = [yeniId(), yeniId(), simdi];
      await oku([satir(biten, biten.smartes.no, bitenId, 5, bas, bas + 2 * DK, kisisiz), satir(suren, suren.smartes.no, surenId, 0, bas, null, kisisiz)]);
      simdi += 60 * DK;
      await oku([biten, suren].map((k) => oncekiAdim(k, yeniId(), 0, simdi)));
      const gelen = await vt().tx((db) => yoneticiOlustur(db, { ad: 'ORN sonradan eşlenen', kullaniciAdi: 'tk-sonradan', parola: PAROLA }));
      await vt().tx((db) => listeYaz(db, 'kullanici', listeKayitlari('kullanici', sahteKullaniciListesi()).kayitlar, new Date(simdi)));
      await ata('kullanici', gelen, 'ORN-SONRA');
      await oku([]);
      for (const [k, id] of [[biten, bitenId], [suren, surenId]] as const) {
        assert.equal((await hareketler(id))[0], 'baslat:yazildi');
        assert.deepEqual([await acikIs(k), await acikKatilim(k.smartes)], [[], 0]);
      }
      assert.match(String((await hareketler(bitenId)).at(-1)), /^bitir:hata:/);
      await oku([satir(suren, suren.smartes.no, surenId, 0, bas, null, kisisiz)]);
      assert.deepEqual([(await acikIs(suren)).map((x) => x.emir), await acikIs(biten)], [[suren.smartes.emirId], []]);
    });

    test('adet kararı bekleyen "bitir", karar "yazma" olsa da sonraki turda kendiliğinden gider', async () => {
      const k = await kur();
      const [id, bas] = [yeniId(), simdi];
      const [onceki, oBas] = [yeniId(), simdi];
      await oku([oncekiAdim(k, onceki, 50, oBas, simdi + DK), satir(k, k.smartes.no, id, 0, bas)]);
      await ilkParcaOnayi(k);
      await oku([]);
      const ret = await baslat(k);
      assert.equal(await devral(k, ret!.ayrinti!.kullanimId), null);
      await oku([satir(k, k.smartes.no, id, 5, bas, simdi + 2 * DK)]);
      assert.deepEqual([await onaylar(id), (await hareketler(id)).at(-1)], [['5:bekliyor:terminal-isi'], 'bitir:bekliyor']);
      const onay = (await vt().tek<{ id: number }>('SELECT id::int AS id FROM smartes_adet_onayi WHERE smartes_id = $1', [id]))!.id;
      assert.equal(((await istek('POST', '/smartes/adet-onaylari/reddet', { idler: [onay], neden: 'Terminalde sayıldı' })).json() as { islenen: number }).islenen, 1);
      await oku([]);
      assert.deepEqual([(await hareketler(id)).at(-1), (await acikIs(k)).map((x) => x.emir)], ['bitir:yazildi', [k.core.emirId]]);
    });

    describe('SmartES saati ilerideyken (5043)', () => {
      // Yazma kuralı veritabanının saatine bakar: turun saati de gerçek andır; anın gelmesi hareketi geriye çekerek gösterilir.
      let onceki = 0;
      before(() => { onceki = simdi; simdi = Math.floor(Date.now() / 1000) * 1000 - 30 * DK; });
      after(() => { simdi = onceki; });

      test('reddedilen başlatma, anı gelince kendi anıyla ve tezgâhıyla yazılır; adedi bir kez sayılır', async () => {
        const k = await kur();
        const [a, b] = [yeniId(), yeniId()];
        await oku([satir(k, k.smartes.no, a, 0, simdi - 200 * DK)]);
        const ileri = simdi + 60 * DK;
        await oku([satir(k, k.core.no, b, 2, ileri)]);
        assert.deepEqual([await hareketler(b), await sayimlar(k.core)], [[`baslat:hata:${KAYIT_ANI_ILERI}`], []]);
        const once = await surum(b);
        await oku([]);
        assert.deepEqual(await surum(b), once, 'anı gelmeden denenmez');

        const basladi = ileri - 120 * DK;
        await sahip().sorgu('UPDATE smartes_hareket SET an = $2 WHERE smartes_id = $1', [b, new Date(basladi)]);
        for (let tur = 0; tur < 2; tur += 1) {
          await oku([satir(k, k.core.no, b, 2, basladi)]);
          assert.deepEqual([await hareketler(b), await sayimlar(k.core)], [['baslat:yazildi'], [`karar_bekliyor:2:${String(k.makineId)}`]]);
          assert.deepEqual((await acikIs(k)).map((x) => [x.emir, x.baslama.getTime()]), [[k.core.emirId, basladi]]);
        }
      });
    });

    test('göçten önce reddedilmiş 129 hareket tek turda sırayla yazılır', async () => {
      const k = await kur();
      const [id, bas] = [yeniId(), simdi];
      await oku([satir(k, k.smartes.no, id, 0, bas)]);
      await sahip().sorgu(
        `INSERT INTO smartes_hareket (smartes_id, sira, tur, an, aktivite, smartes_kullanici, durum, hata, olusma)
         SELECT $1, 1 + n, CASE WHEN n % 2 = 1 THEN 'duraklat' ELSE 'devam' END, $2::timestamptz + n * interval '1 second', 1, 'ORN-OP1',
                CASE WHEN n = 1 THEN 'hata' ELSE 'bekliyor' END, CASE WHEN n = 1 THEN 'ORN ret' END, now() FROM generate_series(1, 129) n`, [id, new Date(bas)]);
      await oku([]);
      assert.deepEqual(new Set((await hareketler(id)).map((x) => x.replace(/^[^:]+:/, ''))), new Set(['yazildi']));
      const yazilan = await olaylar(k.smartes);
      assert.deepEqual([yazilan.length, yazilan.every((o, i) => o === (i % 2 === 0 ? 'duraklat' : 'devam'))], [129, true]);
      assert.deepEqual(await acikIs(k), []);
    });
  });
});
