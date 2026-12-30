import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { HAZIRLIK_MADDELERI, adimDurumuCevabi, adimDurumuTerminalCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { AdimDurumuCevabi, AdimDurumuTerminalCevabi, HazirlikMaddesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { adimTedarikCozucusu, elleDurdurmaNedeni, elleOnayliMaddeler, emirBaslat, emirListeFotograflari, testAcilisKontrolModeli, uretimEmriAc } from './disari.ts';
import type { EmirTedarikSatiri } from './disari.ts';
import type { IsEmriGirdisi } from './disari.ts';
import { terminalHalleriCozucusuKaydet } from './adim-durumu.ts';
import { hazirlikCozucusuKaydet } from './hazirlik.ts';
import type { HazirlikCozucusu } from './hazirlik.ts';
import { ADIM_KAPALI_EMIR, ELLE_EKSIK_GEREKSIZ, ELLE_EKSIK_ZATEN, EMIR_BEKLEMEDE, EMIR_BEKLEMEDE_STATU } from './kurallar.ts';
import type { HazirlikBilgisi } from './kurallar.ts';
import { isEmriKilitle } from './sorgular.ts';

// 4298: 4240 D4 terminal okuması fason dönüşünün otomatik kontrol adımını (eski model) da sınar; yeni emir 'rota' açılır.
testAcilisKontrolModeli('eski');

const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T }
interface Hata { kod: string; mesaj: string }

// 2893: Adım Durumu okuması, elle statü ve elle hazırlık onayı (2893-1 a yetki, 2893-2 b başlatmayı açar, 2893-3 b terminal okuması).
describe('uretim-emirleri adım durumu (2893, gerçek PostgreSQL)', () => {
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
  async function istek<T = unknown>(ad: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap<T>> {
    const basliklar: Record<string, string> = { cookie: cerezler.get(ad) ?? '' };
    if (yontem === 'POST') basliklar[ISTEK_KIMLIGI_BASLIGI] = randomUUID();
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: basliklar, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  async function kisiEkle(kullaniciAdi: string, rolKodu: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    const yoneticiRolu = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    if (!rol || !yoneticiRolu) throw new Error('rol yok');
    const k = await o().vt.tx(async (db) => {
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
  async function makineKur(): Promise<number> {
    sayac += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`ADM${sayac}`, 'Deneme Merkezi']);
    const ist = await o().sahip.tek<{ id: number }>('INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ($1, $2, $3) RETURNING id', [`ADI${sayac}`, `Deneme ${sayac}`, im?.id]);
    if (!ist) throw new Error('istasyon kurulamadı');
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi ON CONFLICT DO NOTHING', [ist.id]);
    const m = await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`ADMK${sayac}`, 'Tezgah', ist.id]);
    if (!m) throw new Error('makine kurulamadı');
    return m.id;
  }
  const adim = (sira: number, makineId: number): IsEmriGirdisi => ({
    sira, opNo: sira * 10, ad: `Adım ${sira}`, operasyonTipiId: tipId, kaynak: { tur: 'makine', id: makineId },
    ayarSuresiDk: '10', birimSureDk: '1.5', terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
  });
  const ac = async (): Promise<{ id: number; ie: number[] }> => {
    const m = await makineKur();
    const r = await o().vt.tx((db) => uretimEmriAc(db, kim('planlama_proje'), {
      malzemeNo: urunNo, adet: 4, teslim: null, kaynakRotaRevizyonId: rev, isEmirleri: [adim(1, m), adim(2, m)], projeId,
    }));
    return { id: r.uretimEmriId, ie: r.isEmriIdleri };
  };
  const oku = async (id: number, kisi = 'planlama_proje'): Promise<AdimDurumuCevabi> => {
    const c = await istek<AdimDurumuCevabi>(kisi, 'GET', `/adimli-emirler/${id}/adim-durumu`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return adimDurumuCevabi.parse(c.govde);
  };
  const baslat = async (id: number, isEmriId: number): Promise<Cevap<Hata>> => {
    try {
      await o().vt.tx((db) => emirBaslat(db, kim('operator'), id, undefined, undefined, isEmriId));
      return { durum: 200, govde: { kod: '', mesaj: '' } };
    } catch (h) {
      if (h instanceof UygulamaHatasi) return { durum: h.durum, govde: h.govde() as Hata };
      throw h;
    }
  };

  // Kayıtlı gerçek çözücüler (yayın, rota, makine...) test boyunca kaldırılır: her test yalnız kendi koyduğu maddeyi görür.
  const gercekCozuculer = new Map<HazirlikMaddesi, HazirlikCozucusu | null>();
  let gercekTerminal: ReturnType<typeof terminalHalleriCozucusuKaydet> = null;
  before(async () => {
    for (const m of HAZIRLIK_MADDELERI) gercekCozuculer.set(m, hazirlikCozucusuKaydet(m, null));
    // Bu dosyanın işleri terminale gönderilmiştir; gönderilmemiş işin statüsü arkon/terminal-hali.test.ts'tedir.
    gercekTerminal = terminalHalleriCozucusuKaydet(async (_db, idler) => new Map(idler.map((x) => [x, true])));
    ortam = await testVeritabaniKur('uretim_adim_durumu');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    // 4213-2: B3/B4/B5 varsayılanı Direkt geç; bu dosya Durdur davranışını sınar.
    await ortam.sahip.sorgu(
      `INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT a, to_jsonb('durdur'::text), $1
       FROM unnest(ARRAY['uretim-emirleri.terminal-makine-ayrimi', 'uretim-emirleri.terminal-atama-disi']) a`, [yoneticiId]);
    // 4273 (G1): CNC'nin etkisi hazırlık maddesi tablosundadır.
    await ortam.sahip.sorgu("UPDATE uretim_emirleri_hazirlik_maddesi SET etki = 'durdur' WHERE kod = 'cnc'");
    projeId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('UE.ADIM', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    for (const r of ['planlama_proje', 'operator', 'kalite', 'mudur']) await kisiEkle(r, r);
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('AD-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('AD-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    urunNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('ad-dnm-1', 'mamul', 'AD-DNM-', 1, 'aktif', $1, $2, $2) RETURNING no`, [JSON.stringify({ id: 'ad-dnm-1', com: { ad: 'Deneme mamul' } }), yoneticiId]))!.no;
    rev = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id",
      [urunNo, yoneticiId]))!.id;
  });
  after(async () => {
    for (const [m, c] of gercekCozuculer) hazirlikCozucusuKaydet(m, c);
    terminalHalleriCozucusuKaydet(gercekTerminal);
    await ortam?.kaldir();
  });

  test('statü sistemden türer; elle statü yalnız yetkiliye, sistem statüsü değişince düşer; terminal kişisiz okur', async () => {
    const { id, ie } = await ac();
    const [ie1 = 0, ie2 = 0] = ie;
    const durumlar = new Map<HazirlikMaddesi, HazirlikBilgisi>([['cnc', { durum: 'suruyor', secildi: true }]]);
    const cozucu: HazirlikCozucusu = async (_db, idler) => new Map(idler.filter((x) => x === ie1).map((x) => [x, durumlar.get('cnc')!]));
    const onceki = hazirlikCozucusuKaydet('cnc', cozucu);
    try {
      const d = await oku(id);
      assert.deepEqual(d.adimlar.map((a) => [a.opNo, a.sistemStatusu]), [[10, 'program'], [20, 'onceki']]);
      assert.deepEqual(d.adimlar[0]?.nedenler, ['NC program eksik']);
      assert.equal(d.adimlar[0]?.maddeler.find((m) => m.madde === 'cnc')?.hal, 'eksik');
      assert.equal((await istek('operator', 'GET', `/adimli-emirler/${id}/adim-durumu`)).durum, 403, 'operatör ayrıntıyı okumaz');

      const yaz = (govde: unknown, kisi = 'planlama_proje', isEmriId = ie1) =>
        istek<AdimDurumuCevabi & Hata>(kisi, 'POST', `/adimli-emirler/${id}/is-emirleri/${isEmriId}/statu-yaz`, govde);
      const govde = { statu: 'siparis', not: 'Tedarikçi bekleniyor', sistemStatusu: 'program' };
      assert.equal((await yaz(govde, 'operator')).durum, 403, 'operatör yazmaz (2893-3 b)');
      assert.equal((await yaz(govde, 'kalite')).durum, 403, 'kalite yazmaz (2893-1 a)');
      assert.equal((await yaz({ ...govde, sistemStatusu: 'baslayabilir' })).durum, 409, 'eski görüntüye göre yazılmaz');
      assert.equal((await yaz({ ...govde, statu: 'yok' })).durum, 400);
      for (const statu of ['bitti', 'uretimde', 'duraklatildi', 'durdu', 'baslayabilir']) {
        assert.equal((await yaz({ ...govde, statu }, 'mudur')).durum, 400, `${statu} sistemden gelir, elle yazılmaz`);
      }
      assert.equal((await yaz(govde, 'planlama_proje', 2_000_000_000)).durum, 404, 'başka emrin iş emri');
      const yazildi = await yaz(govde, 'mudur');
      assert.equal(yazildi.durum, 200, JSON.stringify(yazildi.govde));
      assert.deepEqual([yazildi.govde.adimlar[0]?.elle?.statu, yazildi.govde.adimlar[0]?.elle?.kisiAdi, yazildi.govde.adimlar[0]?.elle?.not],
        ['siparis', 'Deneme mudur', 'Tedarikçi bekleniyor']);
      assert.equal(yazildi.govde.adimlar[0]?.sistemStatusu, 'program', 'sistemin dediği kalır');

      const t = await istek<AdimDurumuTerminalCevabi>('operator', 'GET', `/adimli-emirler/${id}/adim-durumu/terminal`);
      assert.equal(t.durum, 200, JSON.stringify(t.govde));
      assert.deepEqual(adimDurumuTerminalCevabi.parse(t.govde).adimlar.map((a) => [a.opNo, a.statu, a.elle]), [[10, 'siparis', true], [20, 'onceki', false]]);
      assert.equal(JSON.stringify(t.govde).includes('Deneme mudur'), false, 'terminalde kişi yok');

      durumlar.set('cnc', { durum: 'tamam', secildi: true });
      const sonra = await oku(id);
      assert.deepEqual([sonra.adimlar[0]?.sistemStatusu, sonra.adimlar[0]?.elle], ['baslayabilir', null], 'sistem statüsü değişince elle statü düşer');
      assert.deepEqual(sonra.adimlar[0]?.gecmis.map((g) => [g.olay, g.deger]), [['statu', 'siparis']], 'geçmiş silinmez');
      assert.equal((await istek(`planlama_proje`, 'POST', `/adimli-emirler/${id}/is-emirleri/${ie1}/statu-kaldir`, {})).durum, 409, 'açık elle statü yok');

      assert.equal((await yaz({ statu: 'talep', not: null, sistemStatusu: 'onceki' }, 'planlama_proje', ie2)).durum, 200);
      for (const kisi of ['operator', 'kalite']) {
        assert.equal((await istek(kisi, 'POST', `/adimli-emirler/${id}/is-emirleri/${ie2}/statu-kaldir`, {})).durum, 403, `${kisi} kaldırmaz`);
      }
      const kaldir = await istek<AdimDurumuCevabi>('planlama_proje', 'POST', `/adimli-emirler/${id}/is-emirleri/${ie2}/statu-kaldir`, {});
      assert.equal(kaldir.durum, 200, JSON.stringify(kaldir.govde));
      assert.equal(kaldir.govde.adimlar[1]?.elle, null);
      assert.deepEqual(kaldir.govde.adimlar[1]?.gecmis.map((g) => g.olay), ['statu-kaldir', 'statu']);
      await assert.rejects(o().sahip.sorgu("UPDATE uretim_emirleri_adim_statusu SET aciklama = 'x'"), /yalnız ekleme/);
    } finally {
      hazirlikCozucusuKaydet('cnc', onceki);
    }
  });

  test('4240 D4: terminal adımın istasyonunu, makinesini ve sağlam/hedef adedini okur; fasonda makine ve firma gitmez', async () => {
    const m = await makineKur();
    const firma = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('ORN Fasoncu D4', 'tedarikci', $1, true) RETURNING id", [yoneticiId]))!.id;
    const fason: IsEmriGirdisi = { ...adim(2, m), kaynak: { tur: 'fason', id: firma }, ayarSuresiDk: null, birimSureDk: null, terminGun: 2 };
    const r = await o().vt.tx((db) => uretimEmriAc(db, kim('planlama_proje'), {
      malzemeNo: urunNo, adet: 4, teslim: null, kaynakRotaRevizyonId: rev, isEmirleri: [adim(1, m), fason], projeId,
    }));
    const t = await istek<AdimDurumuTerminalCevabi>('operator', 'GET', `/adimli-emirler/${r.uretimEmriId}/adim-durumu/terminal`);
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
    const terminal = adimDurumuTerminalCevabi.parse(t.govde);
    assert.deepEqual(terminal.adimlar.map((a) => [a.opNo, a.istasyon, a.makine, a.fason, a.yapilan, a.hedef]), [
      [10, `Deneme ${sayac}`, 'Tezgah', false, 0, 4],
      [20, null, null, true, 0, 4],
      // Fason dönüşünün otomatik kontrol adımı: yeri atanmamış, "—" yazılır.
      [25, null, null, false, 0, 4],
    ]);
    assert.equal(JSON.stringify(t.govde).includes('ORN Fasoncu D4'), false, 'fason firmasının adı terminale gitmez');    // 4646: adımın istasyon kimliği (Rota sekmesinde giren/çıkan malzeme okuması); fasonda ve yeri atanmamışta null.
    const ilk = (await o().sahip.tek<{ istasyon_id: number }>('SELECT istasyon_id FROM makine WHERE id = $1', [m]))!.istasyon_id;
    assert.deepEqual(terminal.adimlar.map((a) => a.istasyonId), [ilk, null, null]);
  });

  test('2893-2 b: elle onay durduran maddede gerekçeyle başlatmayı açar; sürüm değişince düşer; kaldırınca yeniden eksik', async () => {
    const { id, ie } = await ac();
    const [ie1 = 0] = ie;
    const durumlar = new Map<HazirlikMaddesi, HazirlikBilgisi>([
      ['cnc', { durum: 'suruyor', secildi: true, surum: 'P1' }], ['cizim', { durum: 'suruyor', secildi: true, surum: '7@a' }],
    ]);
    const cozucu = (m: HazirlikMaddesi): HazirlikCozucusu => async (_db, idler) =>
      new Map(idler.filter((x) => x === (m === 'cnc' ? ie1 : id)).map((x) => [x, durumlar.get(m)!]));
    const onceki = (['cnc', 'cizim'] as const).map((m) => [m, hazirlikCozucusuKaydet(m, cozucu(m))] as const);
    const onayla = (govde: unknown, kisi = 'planlama_proje') =>
      istek<AdimDurumuCevabi & Hata>(kisi, 'POST', `/adimli-emirler/${id}/is-emirleri/${ie1}/hazirlik-onayla`, govde);
    try {
      assert.equal((await baslat(id, ie1)).durum, 409);
      assert.equal((await onayla({ madde: 'cnc', gerekce: null, sistemHali: 'eksik' })).durum, 400, 'durduran maddede gerekçe zorunlu');
      assert.equal((await onayla({ madde: 'cnc', gerekce: '   ', sistemHali: 'eksik' })).durum, 400, 'boş gerekçe');
      assert.equal((await onayla({ madde: 'cnc', gerekce: 'kısa', sistemHali: 'eksik' })).durum, 400, 'beş karakterden kısa gerekçe');
      assert.equal((await onayla({ madde: 'cnc', gerekce: 'Program elde denendi', sistemHali: 'tamam' })).durum, 409, 'eski hâl');
      assert.equal((await onayla({ madde: 'cnc', gerekce: 'Program elde denendi', sistemHali: 'eksik' }, 'kalite')).durum, 403);
      assert.equal((await onayla({ madde: 'rota', gerekce: null, sistemHali: 'eksik' })).durum, 409, 'çözücüsüz madde bilinmiyor: eksik görüntüye göre onaylanmaz');
      const cnc = await onayla({ madde: 'cnc', gerekce: 'Program elde denendi', sistemHali: 'eksik' });
      assert.equal(cnc.durum, 200, JSON.stringify(cnc.govde));
      assert.deepEqual(cnc.govde.adimlar[0]?.onaylar.map((x) => [x.madde, x.gerekce, x.sistemHali, x.kisiAdi]), [['cnc', 'Program elde denendi', 'eksik', 'Deneme planlama_proje']]);
      assert.deepEqual(cnc.govde.adimlar[0]?.maddeler.find((m) => m.madde === 'cnc'), { madde: 'cnc', hal: 'muaf', ham: 'eksik' });
      assert.equal((await onayla({ madde: 'cnc', gerekce: 'Yine', sistemHali: 'muaf' })).durum, 409, 'onaylı madde yeniden onaylanmaz');
      assert.equal(cnc.govde.adimlar[0]?.sistemStatusu, 'cizim', 'CNC artık eksik değil, sıradaki eksik çizim');

      const cizimde = await baslat(id, ie1);
      assert.equal(cizimde.durum, 409, 'onay yalnız kendi maddesini açar');
      assert.match(cizimde.govde.mesaj, /Çizim revizyonu/);
      assert.equal((await onayla({ madde: 'cizim', gerekce: 'Müşteri eski revizyonla onay verdi', sistemHali: 'eksik' })).durum, 200);
      assert.deepEqual(await o().vt.okumaTx((db) => elleOnayliMaddeler(db, [ie1])), new Map([[ie1, new Map([['cnc', 'P1'], ['cizim', '7@a']])]]), 'Arkon kapısı onaylanan sürümü okur');

      durumlar.set('cizim', { durum: 'suruyor', secildi: true, surum: '7@b' });
      assert.equal((await baslat(id, ie1)).durum, 409, 'onaydan sonra yeni revizyon yayınlandı: onay geçmez (Atölye, 2893)');
      assert.equal((await oku(id)).adimlar[0]?.maddeler.find((m) => m.madde === 'cizim')?.hal, 'eksik');
      durumlar.set('cizim', { durum: 'suruyor', secildi: true, surum: '7@a' });

      for (const kisi of ['operator', 'kalite']) {
        assert.equal((await istek(kisi, 'POST', `/adimli-emirler/${id}/is-emirleri/${ie1}/hazirlik-onay-kaldir`, { madde: 'cnc' })).durum, 403, `${kisi} onay kaldırmaz`);
      }
      const kaldir = await istek<AdimDurumuCevabi>('planlama_proje', 'POST', `/adimli-emirler/${id}/is-emirleri/${ie1}/hazirlik-onay-kaldir`, { madde: 'cnc' });
      assert.equal(kaldir.durum, 200, JSON.stringify(kaldir.govde));
      assert.equal(kaldir.govde.adimlar[0]?.maddeler.find((m) => m.madde === 'cnc')?.hal, 'eksik', 'onay kalkınca yeniden eksik');
      assert.equal((await istek('planlama_proje', 'POST', `/adimli-emirler/${id}/is-emirleri/${ie1}/hazirlik-onay-kaldir`, { madde: 'cnc' })).durum, 409, 'açık onay yok');
      assert.equal((await baslat(id, ie1)).durum, 409);
      assert.equal((await onayla({ madde: 'cnc', gerekce: 'Yeniden denendi', sistemHali: 'eksik' })).durum, 200);
      const basladi = await baslat(id, ie1);
      assert.equal(basladi.durum, 200, JSON.stringify(basladi.govde));
      assert.equal((await oku(id)).adimlar[0]?.sistemStatusu, 'uretimde');
      await assert.rejects(o().sahip.sorgu("UPDATE uretim_emirleri_hazirlik_onayi SET gerekce = 'x'"), /yalnız ekleme/);
    } finally {
      for (const [m, c] of onceki) hazirlikCozucusuKaydet(m, c);
    }
  });

  test('3322: elle "hazır değil" iki yönlüdür; durduranda başlatmayı ve Arkon kapısını kapatır, uyaranda yalnız uyarır; otomatiğe dönünce açılır', async () => {
    const { id, ie } = await ac();
    const [ie1 = 0, ie2 = 0] = ie;
    let cncSurum = 'P1';
    const cnc: HazirlikCozucusu = async (_db, idler) => new Map(idler.flatMap((x): [number, HazirlikBilgisi][] =>
      x === ie1 ? [[x, { durum: 'tamam', secildi: true, surum: cncSurum }]] : x === ie2 ? [[x, { durum: 'tamam', secildi: false }]] : []));
    const malzeme: HazirlikCozucusu = async (_db, idler) => new Map(idler.map((x) => [x, { durum: 'tamam' as const, secildi: true }]));
    const yayin: HazirlikCozucusu = async (_db, idler) => new Map(idler.map((x) => [x, { durum: 'tamam' as const, secildi: true }]));
    const onceki = [['cnc', hazirlikCozucusuKaydet('cnc', cnc)], ['malzeme', hazirlikCozucusuKaydet('malzeme', malzeme)], ['yayin', hazirlikCozucusuKaydet('yayin', yayin)]] as const;
    const eksik = (govde: unknown, kisi = 'planlama_proje', isEmriId = ie1) =>
      istek<AdimDurumuCevabi & Hata>(kisi, 'POST', `/adimli-emirler/${id}/is-emirleri/${isEmriId}/hazirlik-elle-eksik`, govde);
    const kaldir = (madde: HazirlikMaddesi) => istek<AdimDurumuCevabi & Hata>('planlama_proje', 'POST', `/adimli-emirler/${id}/is-emirleri/${ie1}/hazirlik-onay-kaldir`, { madde });
    try {
      assert.equal((await oku(id)).adimlar[0]?.sistemStatusu, 'baslayabilir');
      for (const kisi of ['operator', 'kalite']) assert.equal((await eksik({ madde: 'cnc', gerekce: null, sistemHali: 'tamam' }, kisi)).durum, 403, `${kisi} elle değiştirmez`);
      assert.equal((await eksik({ madde: 'cnc', gerekce: null, sistemHali: 'eksik' })).durum, 409, 'eski hâl');
      const gerekmez = await eksik({ madde: 'cnc', gerekce: null, sistemHali: 'gerekmez' }, 'planlama_proje', ie2);
      assert.deepEqual([gerekmez.durum, gerekmez.govde.mesaj], [409, ELLE_EKSIK_GEREKSIZ]);

      const yazildi = await eksik({ madde: 'cnc', gerekce: null, sistemHali: 'tamam' }, 'mudur');
      assert.equal(yazildi.durum, 200, JSON.stringify(yazildi.govde));
      const a = yazildi.govde.adimlar[0];
      assert.deepEqual(a?.maddeler.find((m) => m.madde === 'cnc'), { madde: 'cnc', hal: 'eksik', ham: 'tamam' }, 'kaynağın dediği ham olarak kalır');
      assert.deepEqual(a?.elleEksikler.map((x) => [x.madde, x.gerekce, x.sistemHali, x.kisiAdi]), [['cnc', null, 'tamam', 'Deneme mudur']]);
      assert.equal(a?.sistemStatusu, 'program');
      assert.equal(a?.nedenler[0], 'NC program elle durduruldu (Deneme mudur); Üretim Emirleri\'nde adımın hazırlığından kaldırılır.');
      assert.equal(a?.gecmis[0]?.olay, 'eksik');
      const zaten = await eksik({ madde: 'cnc', gerekce: null, sistemHali: 'eksik' });
      assert.deepEqual([zaten.durum, zaten.govde.mesaj], [409, ELLE_EKSIK_ZATEN]);

      const red = await baslat(id, ie1);
      assert.equal(red.durum, 409, 'elle durdurulan madde başlatmayı kapatır');
      assert.match(red.govde.mesaj, /elle durduruldu \(Deneme mudur\)/);
      assert.match(await o().vt.okumaTx((db) => elleDurdurmaNedeni(db, ie1)) ?? '', /elle durduruldu/, 'Arkon kayıt kapısı aynı nedeni okur');
      const t = adimDurumuTerminalCevabi.parse((await istek('operator', 'GET', `/adimli-emirler/${id}/adim-durumu/terminal`)).govde);
      assert.match(t.adimlar[0]?.nedenler[0] ?? '', /elle durduruldu \(Deneme mudur\)/, 'operatör engeli kimin koyduğunu görür (K5)');

      cncSurum = 'P2';
      assert.equal((await oku(id)).adimlar[0]?.maddeler.find((m) => m.madde === 'cnc')?.hal, 'eksik', 'kaynak yeni sürüme geçse de elle hazır değil düşmez');

      // Ters yön: elle hazır değil üstüne elle hazır yazılır (son kayıt geçerli), sonra otomatiğe dönülür.
      const ters = await istek<AdimDurumuCevabi>('planlama_proje', 'POST', `/adimli-emirler/${id}/is-emirleri/${ie1}/hazirlik-onayla`,
        { madde: 'cnc', gerekce: 'Program elde denendi', sistemHali: 'eksik' });
      assert.equal(ters.durum, 200, JSON.stringify(ters.govde));
      assert.deepEqual([ters.govde.adimlar[0]?.elleEksikler.length, ters.govde.adimlar[0]?.onaylar.map((x) => x.madde)], [0, ['cnc']]);
      const geri = await kaldir('cnc');
      assert.equal(geri.durum, 200, JSON.stringify(geri.govde));
      assert.deepEqual([geri.govde.adimlar[0]?.onaylar.length, geri.govde.adimlar[0]?.elleEksikler.length], [0, 0]);
      assert.equal(geri.govde.adimlar[0]?.maddeler.find((m) => m.madde === 'cnc')?.hal, 'tamam', 'otomatiğe döner');
      assert.equal(await o().vt.okumaTx((db) => elleDurdurmaNedeni(db, ie1)), null);

      // Yayın (V3): elle hazır değil yalnız görünümdür; neden yazılır, başlatmayı ve Arkon kapısını durdurmaz.
      const yayinda = await eksik({ madde: 'yayin', gerekce: null, sistemHali: 'tamam' });
      assert.equal(yayinda.durum, 200, JSON.stringify(yayinda.govde));
      assert.equal(yayinda.govde.adimlar[0]?.nedenler[0], 'Terminale gönderildi elle "hazır değil" yazıldı (Deneme planlama_proje); Üretim Emirleri\'nde adımın hazırlığından kaldırılır.');
      assert.equal(await o().vt.okumaTx((db) => elleDurdurmaNedeni(db, ie1)), null, 'yayın başlatmada sorulmaz');

      // Uyaran madde: elle hazır değil yalnız uyarır, başlatma geçer (yayın da elle hazır değilken).
      const uyar = await eksik({ madde: 'malzeme', gerekce: 'Depo sayımı bekleniyor', sistemHali: 'tamam' });
      assert.equal(uyar.durum, 200, JSON.stringify(uyar.govde));
      assert.equal(uyar.govde.adimlar[0]?.maddeler.find((m) => m.madde === 'malzeme')?.hal, 'eksik');
      assert.match(uyar.govde.adimlar[0]?.nedenler.join(' | ') ?? '', /Malzeme elle "hazır değil" yazıldı/);
      const basladi = await baslat(id, ie1);
      assert.equal(basladi.durum, 200, JSON.stringify(basladi.govde));
      assert.equal((await kaldir('malzeme')).durum, 200);
      assert.equal((await kaldir('malzeme')).durum, 409, 'açık elle değer yok');

      // Göç (yalnız ekleme): 'eksik' sistem hâli ister; bilinmeyen olay reddedilir.
      await assert.rejects(o().sahip.sorgu("INSERT INTO uretim_emirleri_hazirlik_onayi (is_emri_id, madde, olay, kisi_id) VALUES ($1, 'cnc', 'eksik', $2)", [ie1, yoneticiId]),
        /uretim_emirleri_hazirlik_onayi_dolu/);
      await assert.rejects(o().sahip.sorgu("INSERT INTO uretim_emirleri_hazirlik_onayi (is_emri_id, madde, olay, kisi_id) VALUES ($1, 'cnc', 'sil', $2)", [ie1, yoneticiId]),
        /uretim_emirleri_hazirlik_onayi_olay/);
    } finally {
      for (const [m, c] of onceki) hazirlikCozucusuKaydet(m, c);
    }
  });

  test('uyaran maddede gerekçe gerekmez; biten ya da iptal emirde yazılmaz', async () => {
    const { id, ie } = await ac();
    const [ie1 = 0] = ie;
    const onceki = hazirlikCozucusuKaydet('malzeme', async (_db, idler) => new Map(idler.map((x) => [x, { durum: 'yok' as const, secildi: true }])));
    try {
      const r = await istek<AdimDurumuCevabi>('planlama_proje', 'POST', `/adimli-emirler/${id}/is-emirleri/${ie1}/hazirlik-onayla`, { madde: 'malzeme', gerekce: null, sistemHali: 'eksik' });
      assert.equal(r.durum, 200, JSON.stringify(r.govde));
      // Güncel sistem statüsüyle gönderilir: 409 yalnız kapalı emir korumasından gelebilir.
      const sistemStatusu = r.govde.adimlar[0]?.sistemStatusu;
      assert.equal(sistemStatusu, 'baslayabilir');
      await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [id]);
      const kapali = await istek<Hata>('planlama_proje', 'POST', `/adimli-emirler/${id}/is-emirleri/${ie1}/statu-yaz`, { statu: 'talep', not: null, sistemStatusu });
      assert.deepEqual([kapali.durum, kapali.govde.mesaj], [409, ADIM_KAPALI_EMIR]);
      const onayKapali = await istek<Hata>('planlama_proje', 'POST', `/adimli-emirler/${id}/is-emirleri/${ie1}/hazirlik-onay-kaldir`, { madde: 'malzeme' });
      assert.deepEqual([onayKapali.durum, onayKapali.govde.mesaj], [409, ADIM_KAPALI_EMIR]);
    } finally {
      hazirlikCozucusuKaydet('malzeme', onceki);
    }
  });

  test('D2: girdisine açık talep olan adım "talep", fason talebi bekleyen adım "talep"; terminal no ve termini okur, fiyat yok', async () => {
    const { id, ie } = await ac();
    const [ie1 = 0, ie2 = 0] = ie;
    await o().sahip.sorgu('INSERT INTO uretim_emirleri_is_emri_bileseni (is_emri_id, malzeme_no, miktar) VALUES ($1, $2, 2)', [ie1, urunNo]);
    const cagri: [number[], number[]][] = [];
    const satirlar: EmirTedarikSatiri[] = [
      { uretimEmriId: id, isEmriId: null, malzemeNo: urunNo, asama: 'talep', talepNo: 'ST-2099-001', siparisNo: null, termin: null },
      { uretimEmriId: id, isEmriId: null, malzemeNo: urunNo, asama: 'siparis', talepNo: 'ST-2099-002', siparisNo: 'SP-2099-001', termin: '2099-03-01' },
      { uretimEmriId: id, isEmriId: null, malzemeNo: urunNo + 999_999, asama: 'talep', talepNo: 'ST-2099-003', siparisNo: null, termin: null },
      { uretimEmriId: null, isEmriId: ie2, malzemeNo: null, asama: 'talep', talepNo: 'ST-2099-004', siparisNo: null, termin: null },
    ];
    const oncekiTedarik = adimTedarikCozucusu(async (_db, emirler, isEmirleri) => { cagri.push([[...emirler], [...isEmirleri]]); return satirlar; });
    const oncekiMalzeme = hazirlikCozucusuKaydet('malzeme', async (_db, idler) => new Map(idler.filter((x) => x === ie1).map((x) => [x, { durum: 'yok' as const, secildi: true }])));
    try {
      const d = await oku(id);
      assert.deepEqual(cagri.at(-1), [[id], [ie1, ie2]]);
      assert.deepEqual(d.adimlar.map((a) => [a.opNo, a.sistemStatusu]), [[10, 'talep'], [20, 'talep']]);
      assert.deepEqual(d.adimlar[0]?.tedarik.map((x) => x.talepNo), ['ST-2099-001', 'ST-2099-002'], 'başka malzemenin talebi adıma eşlenmez');
      assert.deepEqual(d.adimlar[0]?.nedenler, ['Malzeme eksik', 'Talep ST-2099-001 siparişe dönmedi', 'Sipariş SP-2099-001 bekleniyor (termin 2099-03-01)']);
      assert.deepEqual(d.adimlar[1]?.tedarik, [{ asama: 'talep', fason: true, talepNo: 'ST-2099-004', siparisNo: null, termin: null }]);
      const t = await istek<AdimDurumuTerminalCevabi>('operator', 'GET', `/adimli-emirler/${id}/adim-durumu/terminal`);
      assert.equal(t.durum, 200, JSON.stringify(t.govde));
      const terminal = adimDurumuTerminalCevabi.parse(t.govde);
      assert.deepEqual(terminal.adimlar[0]?.tedarik.map((x) => [x.talepNo, x.siparisNo, x.termin]), [['ST-2099-001', null, null], ['ST-2099-002', 'SP-2099-001', '2099-03-01']]);
      assert.equal(/fiyat|tutar|tedarikci/i.test(JSON.stringify(t.govde)), false, 'terminalde fiyat ve tedarikçi yok');

      // Atölye N1: malzeme yerindeyken açık talep ayrıntıda görünür, terminalde görünmez.
      hazirlikCozucusuKaydet('malzeme', async (_db, idler) => new Map(idler.map((x) => [x, { durum: 'tamam' as const, secildi: true }])));
      assert.deepEqual((await oku(id)).adimlar.map((a) => [a.sistemStatusu, a.tedarik.length]), [['baslayabilir', 2], ['talep', 1]]);
      const malzemeli = adimDurumuTerminalCevabi.parse((await istek('operator', 'GET', `/adimli-emirler/${id}/adim-durumu/terminal`)).govde);
      assert.deepEqual(malzemeli.adimlar.map((a) => [a.statu, a.tedarik.length]), [['baslayabilir', 0], ['talep', 1]]);
      hazirlikCozucusuKaydet('malzeme', async (_db, idler) => new Map(idler.filter((x) => x === ie1).map((x) => [x, { durum: 'yok' as const, secildi: true }])));

      satirlar.splice(0, 1);
      assert.equal((await oku(id)).adimlar[0]?.sistemStatusu, 'siparis', 'yalnız sipariş bekleniyor');
      satirlar.splice(0, 1);
      assert.equal((await oku(id)).adimlar[0]?.sistemStatusu, 'malzeme', 'açık tedarik yok');
      adimTedarikCozucusu(null);
      assert.deepEqual((await oku(id)).adimlar.map((a) => [a.sistemStatusu, a.tedarik]), [['malzeme', []], ['onceki', []]], 'satın alma bağlı değilse tedarik boş');
    } finally {
      adimTedarikCozucusu(oncekiTedarik);
      hazirlikCozucusuKaydet('malzeme', oncekiMalzeme);
    }
  });

  test('3050 a: beklemedeki emirde adımlar "Beklemede"; terminal nedeni okur; elle statü ve başlatma reddedilir; yetki emri yazabilende', async () => {
    const { id, ie } = await ac();
    const [ie1 = 0] = ie;
    const yetkisiz = await istek<Hata>('operator', 'POST', `/uretim-emirleri/${id}/beklet`, { neden: 'malzeme' });
    assert.equal(yetkisiz.durum, 403);
    const b = await istek('planlama_proje', 'POST', `/uretim-emirleri/${id}/beklet`, { neden: 'malzeme', not: 'Deneme notu' });
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    const d = await oku(id);
    assert.equal(d.durum, 'planli', 'emrin durumu değişmez');
    assert.deepEqual(d.adimlar.map((a) => a.sistemStatusu), ['beklemede', 'beklemede']);
    assert.equal(d.adimlar[0]?.nedenler[0], 'Emir beklemede: Malzeme bekleniyor');
    const t = await istek<AdimDurumuTerminalCevabi>('operator', 'GET', `/adimli-emirler/${id}/adim-durumu/terminal`);
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
    const terminal = adimDurumuTerminalCevabi.parse(t.govde);
    assert.equal(terminal.bekletme, 'Malzeme bekleniyor');
    assert.deepEqual(terminal.adimlar.map((a) => a.statu), ['beklemede', 'beklemede']);
    const elle = await istek<Hata>('planlama_proje', 'POST', `/adimli-emirler/${id}/is-emirleri/${ie1}/statu-yaz`, { statu: 'talep', not: null, sistemStatusu: 'beklemede' });
    assert.deepEqual([elle.durum, elle.govde.mesaj], [409, EMIR_BEKLEMEDE_STATU]);
    const basla = await baslat(id, ie1);
    assert.deepEqual([basla.durum, basla.govde.mesaj], [409, EMIR_BEKLEMEDE]);
    const k = await istek('planlama_proje', 'POST', `/uretim-emirleri/${id}/bekletme-kaldir`);
    assert.equal(k.durum, 200, JSON.stringify(k.govde));
    assert.notEqual((await oku(id)).adimlar[0]?.sistemStatusu, 'beklemede');
    const t2 = adimDurumuTerminalCevabi.parse((await istek('operator', 'GET', `/adimli-emirler/${id}/adim-durumu/terminal`)).govde);
    assert.equal(t2.bekletme, null);
    assert.equal((await baslat(id, ie1)).durum, 200);
  });

  test('isEmriKilitle yalnız emrin kendi iş emrini bulur', async () => {
    const a = await ac();
    const b = await ac();
    const [a1 = 0] = a.ie;
    const [b1 = 0] = b.ie;
    assert.equal(await o().vt.tx((db) => isEmriKilitle(db, a1, a.id)), true);
    assert.equal(await o().vt.tx((db) => isEmriKilitle(db, b1, a.id)), false, 'başka emrin iş emri');
    assert.equal(await o().vt.tx((db) => isEmriKilitle(db, 2_000_000_000, a.id)), false);
  });

  test('3249 b: hazırlık listesi Adım Durumu\'ndan işaretlenir ve eklenir; üretim aşaması yazılmaz, kaynak ve kişi saklanır', async () => {
    const m = await makineKur();
    const kontrolListesi = [
      { ad: 'Program doğrula', aciklama: null, asama: 'on_hazirlik' as const },
      { ad: 'Ayna kontrolü', aciklama: 'Pabuçlar', asama: 'hazirlik' as const },
      { ad: 'İlk parça ölçümü', aciklama: null, asama: 'uretim' as const },
    ];
    const r = await o().vt.tx((db) => uretimEmriAc(db, kim('planlama_proje'), {
      malzemeNo: urunNo, adet: 4, teslim: null, kaynakRotaRevizyonId: rev, projeId,
      isEmirleri: [{ ...adim(1, m), kontrolListesi }, adim(2, m)],
    }));
    const id = r.uretimEmriId;
    const [ie1 = 0] = r.isEmriIdleri;
    const d = await oku(id);
    const liste = d.adimlar[0]?.liste ?? [];
    assert.deepEqual(liste.map((x) => [x.ad, x.asama, x.tamam, x.kaynak, x.ekleyenAdi]),
      [['Program doğrula', 'on_hazirlik', false, null, null], ['Ayna kontrolü', 'hazirlik', false, null, null]], 'üretim aşaması listede yok');
    assert.deepEqual(d.adimlar[1]?.liste, []);
    const uretimAdimi = (await o().sahip.tek<{ id: number }>("SELECT id FROM emir_adimi WHERE is_emri_id = $1 AND asama = 'uretim'", [ie1]))!.id;
    const ilk = liste[0]!.adimId;

    const isaretle = (govde: unknown, kisi = 'planlama_proje') =>
      istek<AdimDurumuCevabi & Hata>(kisi, 'POST', `/adimli-emirler/${id}/is-emirleri/${ie1}/liste-isaretle`, govde);
    for (const kisi of ['operator', 'kalite']) assert.equal((await isaretle({ adimId: ilk, tamam: true }, kisi)).durum, 403, `${kisi} işaretlemez (K1)`);
    assert.equal((await isaretle({ adimId: uretimAdimi, tamam: true })).durum, 404, 'üretim aşaması matristen yazılmaz (K5)');
    assert.equal((await isaretle({ adimId: ilk, tamam: false })).durum, 409, 'işaretsiz madde geri alınmaz');
    const tik = await isaretle({ adimId: ilk, tamam: true }, 'mudur');
    assert.equal(tik.durum, 200, JSON.stringify(tik.govde));
    const t0 = tik.govde.adimlar[0]?.liste[0];
    assert.deepEqual([t0?.tamam, t0?.kaynak, t0?.kisiAdi], [true, 'adim-durumu', 'Deneme mudur']);
    assert.ok(t0?.zaman);
    assert.equal((await isaretle({ adimId: ilk, tamam: true })).durum, 409, 'aynı hâle ikinci kez geçilmez');
    const olay = await o().sahip.tek<{ kaynak: string | null }>('SELECT kaynak FROM emir_adimi_olayi WHERE adim_id = $1 ORDER BY id DESC LIMIT 1', [ilk]);
    assert.equal(olay?.kaynak, 'adim-durumu', 'kaynak saklanır (K4)');
    const geri = await isaretle({ adimId: ilk, tamam: false });
    assert.equal(geri.durum, 200);
    assert.deepEqual([geri.govde.adimlar[0]?.liste[0]?.tamam, geri.govde.adimlar[0]?.liste[0]?.kisiAdi], [false, 'Deneme planlama_proje']);

    const ekle = (govde: unknown, kisi = 'planlama_proje') =>
      istek<AdimDurumuCevabi & Hata>(kisi, 'POST', `/adimli-emirler/${id}/is-emirleri/${ie1}/liste-ekle`, govde);
    assert.equal((await ekle({ ad: 'Pim değişti', asama: 'hazirlik' }, 'kalite')).durum, 403);
    assert.equal((await ekle({ ad: 'Pim değişti', asama: 'uretim' })).durum, 400, 'üretim aşamasına eklenmez');
    assert.equal((await ekle({ ad: '  ', asama: 'hazirlik' })).durum, 400);
    const eklendi = await ekle({ ad: 'Pim değişti', asama: 'hazirlik' });
    assert.equal(eklendi.durum, 200, JSON.stringify(eklendi.govde));
    const son = eklendi.govde.adimlar[0]?.liste.at(-1);
    assert.deepEqual([son?.ad, son?.asama, son?.tamam, son?.ekleyenAdi], ['Pim değişti', 'hazirlik', false, 'Deneme planlama_proje']);
    assert.ok(son?.eklenme);
    const siralar = await o().sahip.sorgu<{ sira: number }>('SELECT sira FROM emir_adimi WHERE is_emri_id = $1 ORDER BY sira', [ie1]);
    assert.deepEqual(siralar.map((x) => x.sira), [1, 2, 3, 4], 'eklenen madde listenin sonuna gelir');
    await assert.rejects(o().sahip.sorgu("INSERT INTO emir_adimi_olayi (adim_id, kisi_id, olay, kaynak) VALUES ($1, $2, 'tamamla', 'baska')", [ilk, yoneticiId]),
      /emir_adimi_olayi_kaynak_degeri/);

    // Liste en çok 40 madde: doldurulur, kırk birinci reddedilir (üretim aşaması sayılmaz).
    await o().sahip.sorgu(
      "INSERT INTO emir_adimi (emir_id, is_emri_id, sira, ad, asama) SELECT $1, $2, g, 'Dolgu ' || g, 'hazirlik' FROM generate_series(5, 41) g", [id, ie1]);
    const dolu = await ekle({ ad: 'Kırk birinci', asama: 'hazirlik' });
    assert.equal(dolu.durum, 409);
    assert.match(JSON.stringify(dolu.govde), /en çok 40 madde/);

    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [id]);
    assert.equal((await isaretle({ adimId: ilk, tamam: true })).durum, 409, 'kapalı emirde yazılmaz');
    assert.equal((await ekle({ ad: 'Geç', asama: 'hazirlik' })).durum, 409);
  });

  // 3249-2 a: türlü kontrol ve ofis kanıtı (Risk K3), Üretim Hazırlık ek maddeleri (K1, iki yetki), "Şablona da ekle" (K2), K5.
  const rolKur = async (kod: string, islemler: readonly string[]): Promise<void> => {
    const rol = await o().sahip.tek<{ id: number }>("INSERT INTO rol (kod, ad) VALUES ($1, 'Deneme ' || $1) RETURNING id", [kod]);
    for (const i of islemler) await o().sahip.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [rol?.id, i]);
    await kisiEkle(kod, kod);
  };
  test('3249-2 a: türlü kontrol kanıtla işaretlenir, sınır dışı bayrağı sunucuda; ek madde ve şablon iki yetki ister', async () => {
    await rolKur('ad_yalniz', ['sayfa.adim-durumu', 'sayfa.uretim-emirleri', 'uretim-emirleri.adim-durumu-yaz']);
    await rolKur('ad_hazirlik', ['sayfa.adim-durumu', 'sayfa.uretim-emirleri', 'uretim-emirleri.adim-durumu-yaz', 'arkon.hazirlik']);
    await rolKur('hazirlik_yalniz', ['sayfa.adim-durumu', 'sayfa.uretim-emirleri', 'arkon.hazirlik']);
    const sablon = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO rota_talimat_sablonu (kod, ad, operasyon_tipi_id, emre_gelir) VALUES ('AD-SBL', 'Deneme şablon', $1, true) RETURNING id", [tipId]))!.id;
    await o().sahip.sorgu("INSERT INTO rota_talimat_sablon_adimi (sablon_id, sira, baslik, kontrol_turu, zorunlu, asama) VALUES ($1, 1, 'Ayna temiz', 'onay', false, 'hazirlik')", [sablon]);
    const m = await makineKur();
    const kontrolListesi = [
      { ad: 'Dış çap', aciklama: null, asama: 'hazirlik' as const, kontrol: { tur: 'olcum', ad: 'Çap', alt: 41.95, ust: 42, birim: 'mm' } },
      { ad: 'Talimatsız', aciklama: null, asama: 'hazirlik' as const, kontrol: { tur: 'yok' } },
    ];
    const r = await o().vt.tx((db) => uretimEmriAc(db, kim('planlama_proje'), {
      malzemeNo: urunNo, adet: 4, teslim: null, kaynakRotaRevizyonId: rev, projeId, isEmirleri: [{ ...adim(1, m), kontrolListesi }, adim(2, m)],
    }));
    const id = r.uretimEmriId;
    const [ie1 = 0] = r.isEmriIdleri;
    const yol = (son: string) => `/adimli-emirler/${id}/is-emirleri/${ie1}/${son}`;
    const d0 = await oku(id);
    assert.deepEqual(d0.adimlar[0]?.liste.map((x) => x.kontrol?.tur ?? null), ['olcum', null], 'talimatın kontrolü emre kopyalanır; yok kontrolsüzdür');
    assert.deepEqual(d0.adimlar[0]?.sablon, { id: sablon, kod: 'AD-SBL', ad: 'Deneme şablon' });
    assert.deepEqual(d0.yetki, { sablon: true }, 'planlama: talimat yazar');
    const olcumId = d0.adimlar[0]!.liste[0]!.adimId;

    // Kanıt (K3): ölçüm maddesi kanıtsız ya da başka türle işaretlenmez; sınır dışı değer kaydolur, bayrağı sunucu verir.
    const isaretle = (govde: unknown, kisi = 'planlama_proje') => istek<AdimDurumuCevabi & Hata>(kisi, 'POST', yol('liste-isaretle'), govde);
    assert.equal((await isaretle({ adimId: olcumId, tamam: true })).durum, 400, 'ölçüm kanıtsız işaretlenmez');
    assert.equal((await isaretle({ adimId: olcumId, tamam: true, kanit: { secim: 'Uygun' } })).durum, 400, 'tür eşleşmez');
    assert.equal((await isaretle({ adimId: olcumId, tamam: true, kanit: { olcum: 1, secim: 'x' } })).durum, 400, 'tek kanıt');
    const disi = await isaretle({ adimId: olcumId, tamam: true, kanit: { olcum: 42.03 } });
    assert.equal(disi.durum, 200, JSON.stringify(disi.govde));
    assert.deepEqual([disi.govde.adimlar[0]?.liste[0]?.olcum, disi.govde.adimlar[0]?.liste[0]?.sinirDisi, disi.govde.adimlar[0]?.liste[0]?.kanit], [42.03, true, '42.03']);
    const degisti = await isaretle({ adimId: olcumId, tamam: true, kanit: { olcum: 41.98 } });
    assert.equal(degisti.durum, 200, 'işaretli maddeye yeni değer değiştirir');
    assert.equal(degisti.govde.adimlar[0]?.liste[0]?.sinirDisi, false);
    assert.equal((await isaretle({ adimId: olcumId, tamam: false, kanit: { olcum: 1 } })).durum, 400, 'geri almada kanıt yok');

    // Ekleme: türlü kontrol yalnız hazırlıkta (K5); seçim kanıtı listede olmalı; fotoğraf yüklenmemiş özetle bağlanmaz.
    const ekle = (govde: unknown, kisi = 'planlama_proje') => istek<AdimDurumuCevabi & Hata>(kisi, 'POST', yol('liste-ekle'), govde);
    assert.equal((await ekle({ ad: 'Çapak', asama: 'on_hazirlik', kontrol: { tur: 'secim', secenekler: ['Yok', 'Var'] } })).durum, 400, 'K5');
    assert.equal((await ekle({ ad: 'Boy', asama: 'hazirlik', kontrol: { tur: 'olcum', ad: 'Boy', alt: 5, ust: 4, birim: 'mm' } })).durum, 400, 'alt > üst');
    assert.equal((await ekle({ ad: 'Çapak', asama: 'hazirlik', kontrol: { tur: 'secim', secenekler: ['Yok', 'yok'] } })).durum, 400, 'aynı seçenek');
    const secimli = await ekle({ ad: 'Çapak', asama: 'hazirlik', kontrol: { tur: 'secim', secenekler: ['Yok', 'Var'] } });
    assert.equal(secimli.durum, 200, JSON.stringify(secimli.govde));
    const secimId = secimli.govde.adimlar[0]!.liste.at(-1)!.adimId;
    assert.equal((await isaretle({ adimId: secimId, tamam: true, kanit: { secim: 'Belki' } })).durum, 400, 'seçenek listede değil');
    const secildi = await isaretle({ adimId: secimId, tamam: true, kanit: { secim: 'Var' } });
    assert.deepEqual([secildi.durum, secildi.govde.adimlar[0]?.liste.at(-1)?.secim], [200, 'Var']);
    const fotolu = await ekle({ ad: 'Bağlama fotoğrafı', asama: 'hazirlik', kontrol: { tur: 'foto', aciklama: 'Ayna' } });
    const fotoId = fotolu.govde.adimlar[0]!.liste.at(-1)!.adimId;
    assert.equal((await isaretle({ adimId: fotoId, tamam: true, kanit: { foto: { ozet: 'a'.repeat(64), ad: 'x.jpg' } } })).durum, 400, 'yüklenmemiş dosya bağlanmaz (K4)');
    assert.equal((await istek('planlama_proje', 'GET', `/adimli-emirler/${id}/liste-fotografi/${fotoId}/${'a'.repeat(64)}`)).durum, 404);

    // "Şablona da ekle" (K2): talimat yazma yetkisi de aranır; şablon yeni sürüm alır, açık emir ve öteki iş emri değişmez.
    assert.equal((await ekle({ ad: 'Yeni kontrol', asama: 'hazirlik', sablonaEkle: true }, 'ad_yalniz')).durum, 403, 'talimat yazmayan şablona eklemez');
    assert.equal((await ekle({ ad: 'Yeni kontrol', asama: 'hazirlik', sablonaEkle: true }, 'kalite')).durum, 403);
    const once = (await o().sahip.tek<{ surum: number }>('SELECT surum FROM rota_talimat_sablonu WHERE id = $1', [sablon]))!.surum;
    const sablonlu = await ekle({ ad: 'Pabuç sıkılığı', asama: 'hazirlik', kontrol: { tur: 'olcum', ad: 'Tork', alt: 20, ust: 25, birim: 'Nm' }, sablonaEkle: true });
    assert.equal(sablonlu.durum, 200, JSON.stringify(sablonlu.govde));
    const adimlar = await o().sahip.sorgu<{ baslik: string; kontrol_turu: string; kontrol_ayari: unknown }>(
      'SELECT baslik, kontrol_turu, kontrol_ayari FROM rota_talimat_sablon_adimi WHERE sablon_id = $1 ORDER BY sira', [sablon]);
    assert.deepEqual(adimlar.map((x) => [x.baslik, x.kontrol_turu]), [['Ayna temiz', 'onay'], ['Pabuç sıkılığı', 'olcum']]);
    assert.equal((await o().sahip.tek<{ surum: number }>('SELECT surum FROM rota_talimat_sablonu WHERE id = $1', [sablon]))!.surum, once + 1, 'yeni sürüm');
    assert.deepEqual(sablonlu.govde.adimlar[1]?.liste, [], 'öteki iş emri değişmez');
    const yazilan = await o().sahip.tek<{ govde: unknown }>("SELECT govde FROM denetim_kaydi WHERE yol LIKE '%/liste-ekle' ORDER BY id DESC LIMIT 1");
    assert.ok(yazilan, 'liste-ekle ucunun denetim kaydı var');
    assert.match(JSON.stringify(yazilan.govde), new RegExp(`"sablona-ekle".*"AD-SBL".*${String(once + 1)}|"AD-SBL".*"sablona-ekle"`), 'şablon kodu ve sürüm ucun denetim kaydında');
    await o().sahip.sorgu('UPDATE rota_talimat_sablonu SET emre_gelir = false WHERE id = $1', [sablon]);
    assert.equal((await ekle({ ad: 'Şablonsuz', asama: 'hazirlik', sablonaEkle: true })).durum, 409, 'emre gelen şablon yoksa 409');

    // 3494-3 a: elle eklenen madde kaldırılır (iz kalır); talimattan gelen kaldırılmaz; kaldırılan listede, matriste ve işarette yoktur.
    const kaldir = (adimId: number, kisi = 'planlama_proje') => istek<AdimDurumuCevabi & Hata>(kisi, 'POST', yol('liste-kaldir'), { adimId });
    assert.equal((await kaldir(olcumId)).durum, 409, 'talimattan gelen madde kaldırılmaz');
    assert.equal((await kaldir(secimId, 'hazirlik_yalniz')).durum, 403, 'adım durumu yazmayan');
    const isaretli = await kaldir(secimId);
    assert.deepEqual([isaretli.durum, isaretli.govde.mesaj], [409, 'İşaretli madde kaldırılmaz; önce işareti geri alın.'], 'işaretli madde kaldırılmaz');
    assert.equal((await isaretle({ adimId: secimId, tamam: false })).durum, 200);
    const kaldirildi = await kaldir(secimId);
    assert.equal(kaldirildi.durum, 200, JSON.stringify(kaldirildi.govde));
    assert.equal(kaldirildi.govde.adimlar[0]?.liste.some((x) => x.adimId === secimId), false, 'kaldırılan listede yok');
    assert.equal((await kaldir(secimId)).durum, 404, 'ikinci kez kaldırılmaz');
    const terminal = await istek<{ adimlar: { id: number }[] }>('planlama_proje', 'GET', `/uretim-emirleri/${String(id)}`);
    assert.equal(terminal.durum, 200);
    assert.deepEqual([terminal.govde.adimlar.some((x) => x.id === fotoId), terminal.govde.adimlar.some((x) => x.id === secimId)], [true, false],
      'terminal listesinde kalan madde var, kaldırılan yok');
    assert.equal((await isaretle({ adimId: secimId, tamam: false })).durum, 404, 'kaldırılan işaretlenmez');
    const olaylar = await o().sahip.sorgu<{ olay: string }>('SELECT olay FROM emir_adimi_olayi WHERE adim_id = $1 ORDER BY id', [secimId]);
    assert.deepEqual(olaylar.map((x) => x.olay), ['tamamla', 'geri-al', 'kaldir'], 'iz kalır');

    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [id]);
    assert.equal((await kaldir(fotoId)).durum, 409, 'kapanmış emre yazılmaz');
    assert.equal((await isaretle({ adimId: fotoId, tamam: false })).durum, 409);
    await assert.rejects(o().sahip.sorgu(`INSERT INTO emir_adimi (emir_id, is_emri_id, sira, ad, asama, kontrol) VALUES ($1, $2, 99, 'X', 'hazirlik', '{"tur":"yok"}')`, [id, ie1]),
      /emir_adimi_kontrol_turu/);
  });

  // 3390-2: Ortak Dosyalar fotoğraf grubunun kaynağı. Yalnız son olayı fotoğraflı "tamamla" olan liste maddesi gelir; başka emrinki gelmez.
  test('emrin liste fotoğrafları: fotoğrafsız, geri alınmış ve başka emrin maddesi gelmez', async () => {
    const { id, ie } = await ac();
    const baska = await ac();
    const [ie1 = 0, ie2 = 0] = ie;
    const madde = async (emirId: number, isEmriId: number, sira: number, ad: string) => (await o().sahip.tek<{ id: number }>(
      "INSERT INTO emir_adimi (emir_id, is_emri_id, sira, ad, asama) VALUES ($1, $2, $3, $4, 'hazirlik') RETURNING id", [emirId, isEmriId, sira, ad]))!.id;
    const olay = async (adimId: number, tur: 'tamamla' | 'geri-al') => (await o().sahip.tek<{ id: number }>(
      "INSERT INTO emir_adimi_olayi (adim_id, kisi_id, olay, kaynak) VALUES ($1, $2, $3, 'adim-durumu') RETURNING id", [adimId, yoneticiId, tur]))!.id;
    const kanit = async (olayId: number, alan: 'foto_ozet' | 'olcum', deger: string | number) => {
      await o().sahip.sorgu(`INSERT INTO emir_adimi_kaniti (olay_id, ${alan}) VALUES ($1, $2)`, [olayId, deger]);
    };
    const fotolu = await madde(id, ie1, 901, 'Bağlama');
    await kanit(await olay(fotolu, 'tamamla'), 'foto_ozet', 'c'.repeat(64));
    await kanit(await olay(await madde(id, ie1, 902, 'Dış çap'), 'tamamla'), 'olcum', 42);
    const geriAlinan = await madde(id, ie2, 903, 'Ayna');
    await kanit(await olay(geriAlinan, 'tamamla'), 'foto_ozet', 'd'.repeat(64));
    await olay(geriAlinan, 'geri-al');
    const ikinci = await madde(id, ie2, 904, 'İlk parça');
    await kanit(await olay(ikinci, 'tamamla'), 'foto_ozet', 'e'.repeat(64));
    await madde(id, ie2, 905, 'İşaretsiz');
    await kanit(await olay(await madde(baska.id, baska.ie[0] ?? 0, 901, 'Başka emir'), 'tamamla'), 'foto_ozet', 'f'.repeat(64));

    const r = await o().vt.tx((db) => emirListeFotograflari(db, id));
    assert.deepEqual(r.map((x) => [x.adimId, x.ad, x.ozet]), [[fotolu, 'Bağlama', 'c'.repeat(64)], [ikinci, 'İlk parça', 'e'.repeat(64)]]);
    assert.ok(r.every((x) => x.zaman !== null), 'olay zamanı gelir');
    assert.deepEqual(await o().vt.tx((db) => emirListeFotograflari(db, 2_000_000_000)), [], 'olmayan emir');
  });
});
