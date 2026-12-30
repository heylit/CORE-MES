import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { ADIM_STATULERI, ELLE_YAZILAN_STATULER, HAZIRLIK_MADDELERI, adimDurumuCevabi, adimMatrisiCevabi, emirStatuCevabi, sonDurumGecmisiCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { AdimDurumuCevabi, AdimMatrisiCevabi, EmirStatuCevabi, HazirlikMaddesi, IzlemeEmri, SonDurumGecmisiCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { SON_DURUM_EN_COK } from '#paylasilan/sozlesme/adim-matrisi-kurali.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { emirYazilariEkle } from './adim-durumu.ts';
import { emirBaslat, emirBitir, emirSayim, uretimEmriAc } from './disari.ts';
import type { IsEmriGirdisi } from './disari.ts';
import { hazirlikCozucusuKaydet } from './hazirlik.ts';
import type { HazirlikCozucusu } from './hazirlik.ts';
import { EMIR_STATU_BEKLEMEDE, EMIR_STATU_ESKIDI, EMIR_STATU_KAPALI, EMIR_STATU_UST_KAYIT } from './kurallar.ts';

const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T }
interface Hata { kod: string; mesaj: string }

// 5656: adımın son durum notu ve emre elle yazılan durum: iki defter, düşme, eşanlı yazım, yetki, matris ve adım durumu cevabı.
describe('uretim-emirleri adım notu ve emir elle durumu (5656, gerçek PostgreSQL)', () => {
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
  // Kayıtlı gerçek çözücüler (yayın, rota, makine...) test boyunca kaldırılır: her test yalnız kendi koyduğu maddeyi görür.
  const gercekCozuculer = new Map<HazirlikMaddesi, HazirlikCozucusu | null>();
  before(async () => {
    for (const m of HAZIRLIK_MADDELERI) gercekCozuculer.set(m, hazirlikCozucusuKaydet(m, null));
    ortam = await testVeritabaniKur('uretim_emir_adim_durumu');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    projeId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('UE.ADIM', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    for (const r of ['planlama_proje', 'operator', 'kalite', 'mudur', 'bakim']) await kisiEkle(r, r);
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
    await ortam?.kaldir();
  });
  const matrisEmri = async (id: number, kisi = 'planlama_proje'): Promise<AdimMatrisiCevabi['emirler'][number]> => {
    const c = await istek<AdimMatrisiCevabi>(kisi, 'GET', '/adimli-emirler/adim-matrisi');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const e = adimMatrisiCevabi.parse(c.govde).emirler.find((x) => x.emirId === id);
    assert.ok(e, 'emir matriste');
    return e;
  };
  const adimDurumu = async (id: number): Promise<AdimDurumuCevabi> => {
    const c = await istek<AdimDurumuCevabi>('planlama_proje', 'GET', `/adimli-emirler/${id}/adim-durumu`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return adimDurumuCevabi.parse(c.govde);
  };
  const notUcu = (id: number, ie: number | undefined) => `/adimli-emirler/${id}/is-emirleri/${ie ?? 0}/son-durum`;
  const notYaz = (id: number, ie: number | undefined, metin: string | null, oncekiId: number | null, kisi = 'planlama_proje') =>
    istek<SonDurumGecmisiCevabi & Hata>(kisi, 'POST', notUcu(id, ie), { metin, oncekiId });
  const statu = async (id: number, kisi = 'planlama_proje'): Promise<EmirStatuCevabi> => {
    const c = await istek<EmirStatuCevabi>(kisi, 'GET', `/uretim-emirleri/${id}/elle-statu`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return emirStatuCevabi.parse(c.govde);
  };
  const statuYaz = (id: number, ek: object = {}, kisi = 'planlama_proje') =>
    istek<EmirStatuCevabi & Hata>(kisi, 'POST', `/uretim-emirleri/${id}/elle-statu`, { statu: 'malzeme', not: null, emirDurumu: 'planli', oncekiId: null, ...ek });
  const kaldir = (id: number, oncekiId: number, kisi = 'planlama_proje') => istek<EmirStatuCevabi & Hata>(kisi, 'POST', `/uretim-emirleri/${id}/elle-statu-kaldir`, { oncekiId });
  const baslat = (id: number, ie: number | undefined) => o().vt.tx((db) => emirBaslat(db, kim('operator'), id, undefined, undefined, ie));
  const say = (id: number, ie: number | undefined) => o().vt.tx((db) => emirSayim(db, kim('operator'), id, { tur: 'saglam', adet: 4 }, { isEmriId: ie ?? 0, ilkParca: 'gerekmez' }));
  const bitir = (id: number, ie: number | undefined) => o().vt.tx((db) => emirBitir(db, kim('operator'), id, undefined, undefined, ie));
  const adet = async (tablo: string, sutun: string, id: number): Promise<number> =>
    (await o().sahip.tek<{ n: number }>(`SELECT count(*)::int AS n FROM ${tablo} WHERE ${sutun} = $1`, [id]))?.n ?? 0;
  const NOT = 'uretim_emirleri_adim_son_durum';
  const DEFTER = 'uretim_emirleri_emir_statusu';

  test('adım notu: yaz, oku, temizle, geçmiş; emrin notundan ve durumdan bağımsız (T4, T15)', async () => {
    const { id, ie } = await ac();
    const bos = await matrisEmri(id);
    assert.deepEqual([bos.emirElle, bos.adimlar.map((a) => a.sonDurum)], [null, [null, null]], 'hiç yoksa null');
    const y = await notYaz(id, ie[1], '  Takım yarın geliyor ', null);
    assert.equal(y.durum, 200, JSON.stringify(y.govde));
    const ilk = sonDurumGecmisiCevabi.parse(y.govde).kayitlar[0];
    assert.deepEqual([ilk?.metin, ilk?.etiket, ilk?.kisiAdi], ['Takım yarın geliyor', null, 'Deneme planlama_proje']);
    const m = await matrisEmri(id, 'kalite');
    assert.deepEqual(m.adimlar.map((a) => a.sonDurum), [null, ilk]);
    const d = await adimDurumu(id);
    assert.deepEqual(d.adimlar.map((a) => a.sonDurum), [null, ilk], 'iki okuma aynı değeri verir');
    assert.deepEqual([m.sonDurum, d.sonDurum], [null, null], 'emrin notu değişmedi');
    assert.deepEqual([m.adimlar.map((a) => a.elle), m.adimlar.map((a) => a.sistemStatusu)], [[null, null], bos.adimlar.map((a) => a.sistemStatusu)], 'statü değişmedi');
    assert.ok(typeof m.sonGuncelleme === 'string' && ilk !== undefined && Date.parse(m.sonGuncelleme) >= Date.parse(ilk.zaman), 'son güncelleme adım notunu kapsar (T18)');

    assert.equal((await istek('mudur', 'POST', `/uretim-emirleri/${id}/son-durum`, { metin: 'Emir notu', etiket: null, oncekiId: null })).durum, 200);
    const iki = await adimDurumu(id);
    assert.deepEqual([iki.sonDurum?.metin, iki.adimlar[1]?.sonDurum?.metin], ['Emir notu', 'Takım yarın geliyor']);

    const t = await notYaz(id, ie[1], null, ilk?.id ?? 0);
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
    assert.equal((await matrisEmri(id)).adimlar[1]?.sonDurum?.metin, null, 'temizlenmiş: son satır metinsiz');
    let onceki = t.govde.kayitlar[0]?.id ?? null;
    for (let i = 0; i < 9; i += 1) onceki = (await notYaz(id, ie[1], `Not ${i}`, onceki)).govde.kayitlar[0]?.id ?? null;
    const g = sonDurumGecmisiCevabi.parse((await istek('kalite', 'GET', notUcu(id, ie[1]))).govde);
    assert.deepEqual([g.kayitlar.length, g.kayitlar[0]?.metin], [10, 'Not 8']);
    assert.equal(await adet(NOT, 'is_emri_id', ie[1] ?? 0), 11, 'satır silinmez');
  });

  test('adım notu: sınırlar, bayat ve eşanlı yazım, yabancı adım, yetki; reddedilen satır yazmaz (T5, T6, T7, T8)', async () => {
    const { id, ie } = await ac();
    const baska = await ac();
    assert.equal((await notYaz(id, ie[0], '   ', null)).durum, 400);
    assert.equal((await notYaz(id, ie[0], 'a'.repeat(SON_DURUM_EN_COK + 1), null)).durum, 400);
    const temiz = await notYaz(id, ie[0], null, null);
    assert.deepEqual([temiz.durum, temiz.govde.mesaj], [400, 'Temizlenecek not yok.']);
    assert.equal((await istek('mudur', 'POST', notUcu(id, ie[0]), { metin: 'x', etiket: 'malzeme', oncekiId: null })).durum, 400, 'adım notunda neden yoktur');
    assert.equal((await notYaz(id, baska.ie[0], 'x', null)).durum, 404, 'başka emrin adımı');
    assert.equal((await istek('planlama_proje', 'GET', notUcu(id, baska.ie[0]))).durum, 404);
    assert.equal((await notYaz(id, 2_000_000_000, 'x', null)).durum, 404);
    for (const kisi of ['kalite', 'operator']) assert.equal((await notYaz(id, ie[0], 'x', null, kisi)).durum, 403, `${kisi} yazmaz`);
    assert.equal((await istek('operator', 'GET', notUcu(id, ie[0]))).durum, 403);
    assert.equal(await adet(NOT, 'is_emri_id', ie[0] ?? 0), 0);

    const [x, y] = await Promise.all([notYaz(id, ie[0], 'a'.repeat(SON_DURUM_EN_COK), null), notYaz(id, ie[0], 'İkinci', null, 'mudur')]);
    assert.deepEqual([x.durum, y.durum].sort(), [200, 409], 'aynı son kayıt üstüne tek yazım');
    assert.equal((await notYaz(id, ie[0], 'Bayat', null)).durum, 409);
    assert.equal(await adet(NOT, 'is_emri_id', ie[0] ?? 0), 1);
    const kimlik = randomUUID();
    const yinele = () => app.inject({ method: 'POST', url: `/api${notUcu(id, ie[1])}`, headers: { cookie: cerezler.get('mudur') ?? '', [ISTEK_KIMLIGI_BASLIGI]: kimlik }, payload: { metin: 'Bir kez', oncekiId: null } });
    assert.deepEqual([(await yinele()).statusCode, (await yinele()).statusCode], [200, 200]);
    assert.equal(await adet(NOT, 'is_emri_id', ie[1] ?? 0), 1, 'aynı istek kimliği tek satır');
  });

  test('adım notu biten adıma ve kapanmış emre de yazılır (T7)', async () => {
    const { id, ie } = await ac();
    await baslat(id, ie[0]); await say(id, ie[0]); await bitir(id, ie[0]);
    assert.equal((await notYaz(id, ie[0], 'Biten adıma not', null)).durum, 200);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [id]);
    const c = await notYaz(id, ie[1], 'Kapanmış emre not', null);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  });

  test('emir elle durumu: yazılır, yazanıyla okunur, otomatik durum ve adımlar değişmez; otomatiğe dönülür (T9, T14, T15, T17)', async () => {
    const { id } = await ac();
    const satir = () => o().sahip.tek(`SELECT to_jsonb(e) AS e, (SELECT jsonb_agg(to_jsonb(i) ORDER BY i.id) FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = e.id) AS adimlar FROM uretim_emri e WHERE e.id = $1`, [id]);
    const once = await satir();
    const y = await statuYaz(id, { not: 'Kütük bekleniyor' }, 'mudur');
    assert.equal(y.durum, 200, JSON.stringify(y.govde));
    const elle = emirStatuCevabi.parse(y.govde).elle;
    assert.deepEqual([elle?.statu, elle?.not, elle?.kisiAdi, y.govde.emirDurumu], ['malzeme', 'Kütük bekleniyor', 'Deneme mudur', 'planli']);
    assert.deepEqual(await satir(), once, 'emir ve adım satırları aynı');
    const m = await matrisEmri(id, 'kalite');
    assert.deepEqual([m.durum, m.emirElle], ['planli', elle]);
    assert.deepEqual((await adimDurumu(id)).emirElle, elle);
    assert.ok(typeof m.sonGuncelleme === 'string' && Date.parse(m.sonGuncelleme) >= Date.parse(elle?.zaman ?? ''), 'son güncelleme emir durumunu kapsar (T18)');
    const t = await istek('operator', 'GET', `/adimli-emirler/${id}/adim-durumu/terminal`);
    assert.equal(t.durum, 200);
    assert.doesNotMatch(JSON.stringify(t.govde), /Kütük|mudur|emirElle|sonDurum/, 'terminale not, kişi ve emrin elle durumu gitmez');

    assert.equal((await kaldir(id, elle?.id ?? 0, 'kalite')).durum, 403);
    const k = await kaldir(id, elle?.id ?? 0);
    assert.equal(k.durum, 200, JSON.stringify(k.govde));
    assert.deepEqual([k.govde.elle, k.govde.gecmis.map((x) => x.olay)], [null, ['kaldir', 'yaz']]);
    assert.equal((await kaldir(id, elle?.id ?? 0)).durum, 409, 'elle durum yokken');
    assert.equal((await statuYaz(id)).durum, 200, 'kaldırıldıktan sonra yeniden yazılır');
  });

  test('emir elle durumu: sistemden gelen değer, yetki, bayat görüş ve eşanlı yazım (T10, T13)', async () => {
    const { id } = await ac();
    for (const x of ADIM_STATULERI.filter((a) => !(ELLE_YAZILAN_STATULER as readonly string[]).includes(a))) {
      assert.equal((await statuYaz(id, { statu: x })).durum, 400, `${x} sistemden gelir`);
    }
    for (const kisi of ['kalite', 'operator']) assert.equal((await statuYaz(id, {}, kisi)).durum, 403, `${kisi} yazmaz`);
    assert.equal((await istek('operator', 'GET', `/uretim-emirleri/${id}/elle-statu`)).durum, 403);
    assert.equal((await statuYaz(99999999)).durum, 404);
    const eski = await statuYaz(id, { emirDurumu: 'basladi' });
    assert.deepEqual([eski.durum, eski.govde.mesaj], [409, EMIR_STATU_ESKIDI]);
    assert.equal(await adet(DEFTER, 'emir_id', id), 0);
    const [x, y] = await Promise.all([statuYaz(id), statuYaz(id, { statu: 'cizim' }, 'mudur')]);
    assert.deepEqual([x.durum, y.durum].sort(), [200, 409], 'ikinci yazım birinciyi sessizce ezmez');
    const acik = (await statu(id)).elle?.id ?? 0;
    assert.equal((await statuYaz(id, { statu: 'program', oncekiId: acik })).durum, 200, 'güncel görüşle değişir');
    assert.equal(await adet(DEFTER, 'emir_id', id), 2);
  });

  test('emir elle durumu emrin durumu değişince kalıcı düşer; sayım düşürmez, notlar kalır (T12)', async () => {
    const { id, ie } = await ac();
    assert.equal((await notYaz(id, ie[1], 'Adım notu', null)).durum, 200);
    assert.equal((await istek('mudur', 'POST', `/uretim-emirleri/${id}/son-durum`, { metin: 'Emir notu', etiket: null, oncekiId: null })).durum, 200);
    assert.equal((await statuYaz(id)).durum, 200);
    await baslat(id, ie[0]);
    const dustu = await statu(id);
    const [dusmeAni, sonYazi] = [dustu.gecmis[0]?.zaman ?? '', dustu.gecmis[1]?.zaman ?? ''];
    assert.ok(Date.parse(dusmeAni) > Date.parse(sonYazi));
    assert.equal(Date.parse((await matrisEmri(id)).sonGuncelleme ?? ''), Date.parse(sonYazi), 'kendiliğinden düşme kişinin güncellemesi sayılmaz');
    assert.deepEqual([dustu.emirDurumu, dustu.elle, dustu.gecmis.map((x) => [x.olay, x.kisiAdi])], ['basladi', null, [['dustu', null], ['yaz', 'Deneme planlama_proje']]]);
    assert.equal((await statuYaz(id, { emirDurumu: 'basladi', statu: 'fasonda' })).durum, 200, 'düşmüş durumun üstüne yazılır');
    await say(id, ie[0]);
    assert.equal((await matrisEmri(id)).emirElle?.statu, 'fasonda', 'emrin durumunu değiştirmeyen sayım düşürmez');
    await bitir(id, ie[0]);
    const arada = await matrisEmri(id);
    assert.deepEqual([arada.durum, arada.emirElle], ['planli', null], 'emir operasyon arasında yeniden planlı olur; Planlıyken yazılmış eski durum geri gelmez');
    assert.deepEqual([arada.sonDurum?.metin, arada.adimlar[1]?.sonDurum?.metin], ['Emir notu', 'Adım notu']);
    await baslat(id, ie[1]);
    assert.equal(await adet(DEFTER, 'emir_id', id), 4, 'açık elle durum yokken düşme satırı yazılmaz');
  });

  test('beklemedeki emirde yazılmaz ve görünmez, bekleme kalkınca döner; kapanmış emir ve üst kayıt reddedilir (T11, T14)', async () => {
    const { id } = await ac();
    assert.equal((await statuYaz(id)).durum, 200);
    const acik = (await statu(id)).elle?.id ?? 0;
    assert.equal((await istek('planlama_proje', 'POST', `/uretim-emirleri/${id}/beklet`, { neden: 'malzeme', not: 'ORN bekletme' })).durum, 200);
    assert.deepEqual([(await matrisEmri(id)).emirElle, (await statu(id)).elle], [null, null]);
    const red = await statuYaz(id, { oncekiId: acik });
    assert.deepEqual([red.durum, red.govde.mesaj], [409, EMIR_STATU_BEKLEMEDE]);
    assert.equal((await istek('planlama_proje', 'POST', `/uretim-emirleri/${id}/bekletme-kaldir`)).durum, 200);
    assert.equal((await matrisEmri(id)).emirElle?.id, acik);

    const ust = await ac();
    assert.equal((await statuYaz(ust.id)).durum, 200);
    const surum = (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [ust.id]))!.surum;
    const bol = await istek<{ altEmirIdleri: number[] }>('planlama_proje', 'POST', `/adimli-emirler/${ust.id}/partilere-dagit`, { partiler: [{ adet: 1 }, { adet: 3 }], surum });
    assert.equal(bol.durum, 200, JSON.stringify(bol.govde));
    assert.equal((await statu(ust.id)).elle, null, 'bölününce düşer');
    const ustRed = await statuYaz(ust.id);
    assert.deepEqual([ustRed.durum, ustRed.govde.mesaj], [409, EMIR_STATU_UST_KAYIT]);
    assert.equal((await istek('mudur', 'POST', `/uretim-emirleri/${ust.id}/son-durum`, { metin: 'Üst kayda not', etiket: null, oncekiId: null })).durum, 200);
    const parti = bol.govde.altEmirIdleri[0] ?? 0;
    assert.equal((await matrisEmri(parti)).emirElle, null, 'partiye taşınmaz');

    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [id]);
    const kapali = await statuYaz(id, { emirDurumu: 'iptal' });
    assert.deepEqual([kapali.durum, kapali.govde.mesaj], [409, EMIR_STATU_KAPALI]);
  });

  test('açık ve biten listenin satırı notu ve elle durumu taşır; Adım Durumu okumayan listede görmez; okuma sayısı emirle artmaz (T16)', async () => {
    const a = await ac();
    const b = await ac();
    assert.equal((await statuYaz(a.id)).durum, 200);
    assert.equal((await istek('mudur', 'POST', `/uretim-emirleri/${b.id}/son-durum`, { metin: 'Liste notu', etiket: 'malzeme', oncekiId: null })).durum, 200);
    const satir = async (yol: string, alan: 'emirler' | 'satirlar', id: number, kisi = 'planlama_proje') => {
      const c = await istek<Record<string, IzlemeEmri[]>>(kisi, 'GET', yol);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return c.govde[alan]?.find((x) => x.id === id);
    };
    const [la, lb] = [await satir('/uretim-emirleri?istasyonsuz=1', 'emirler', a.id), await satir('/uretim-emirleri?istasyonsuz=1', 'emirler', b.id)];
    assert.deepEqual([la?.emirElle?.statu, la?.sonDurum], ['malzeme', null]);
    assert.deepEqual([lb?.emirElle, lb?.sonDurum?.metin, lb?.sonDurum?.etiket, lb?.sonDurum?.kisiAdi], [null, 'Liste notu', 'malzeme', 'Deneme mudur']);
    const bakim = await satir('/uretim-emirleri?istasyonsuz=1', 'emirler', b.id, 'bakim');
    assert.ok(bakim !== undefined && !('sonDurum' in bakim) && !('emirElle' in bakim), 'stok okuyana yazılmaz');
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = ANY($1::int[])", [[a.id, b.id]]);
    const [ba, bb] = [await satir('/uretim-emirleri/bitenler?istasyonsuz=1', 'satirlar', a.id), await satir('/uretim-emirleri/bitenler?istasyonsuz=1', 'satirlar', b.id)];
    assert.deepEqual([ba?.emirElle, bb?.sonDurum?.metin], [null, 'Liste notu'], 'kapanan emrin elle durumu düşer, notu kalır');

    const say = async (n: number): Promise<number> => {
      let okuma = 0;
      const db = o().vt;
      const sayan = new Proxy(db, { get: (h, k) => { const d = Reflect.get(h, k) as unknown; return typeof d === 'function' ? (...x: unknown[]) => { okuma += 1; return (d as (...y: unknown[]) => unknown).apply(h, x); } : d; } });
      await emirYazilariEkle(sayan, kim('mudur'), Array.from({ length: n }, (_, i) => ({ id: i % 2 === 0 ? a.id : b.id, bekletme: null })));
      return okuma;
    };
    assert.equal(await say(40), await say(2));
  });

  test('partiler birleşince kolun adım notu ana işin adımına geçmez, ana işinki yerinde kalır (T3)', async () => {
    const { id, ie } = await ac();
    assert.equal((await notYaz(id, ie[0], 'Ana işin notu', null)).durum, 200);
    const surum = async (e: number) => (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [e]))!.surum;
    const b = await istek<{ altEmirId: number }>('planlama_proje', 'POST', `/adimli-emirler/${id}/bol`, { adimSira: 1, adet: 1, birlesmeOpNo: 20, surum: await surum(id) });
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    const kol = await matrisEmri(b.govde.altEmirId);
    assert.deepEqual(kol.adimlar.map((a) => a.sonDurum), kol.adimlar.map(() => null), 'bölününce not kola kopyalanmaz');
    assert.equal((await notYaz(kol.emirId, kol.adimlar[0]?.isEmriId, 'Kolun notu', null)).durum, 200);
    const g = await istek('planlama_proje', 'POST', `/adimli-emirler/${id}/birlestir`, { kaynakEmirId: kol.emirId, surum: await surum(id), kaynakSurum: await surum(kol.emirId) });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.deepEqual((await adimDurumu(id)).adimlar.map((a) => a.sonDurum?.metin ?? null), ['Ana işin notu', null]);
  });

  test('tablo kısıtları, değişmezlik ve silmede birlikte gitme (T2, T3)', async () => {
    const { id, ie } = await ac();
    const kalan = await ac();
    const not = (isEmri: number | undefined, metin: string | null, onceki: number | null = null) =>
      o().sahip.tek<{ id: number }>(`INSERT INTO ${NOT} (is_emri_id, onceki_id, metin, kisi_id) VALUES ($1, $2, $3, $4) RETURNING id`, [isEmri, onceki, metin, yoneticiId]);
    await assert.rejects(not(ie[0], '  '), /uretim_emirleri_adim_son_durum_metin/);
    await assert.rejects(not(ie[0], 'a'.repeat(SON_DURUM_EN_COK + 1)), /uretim_emirleri_adim_son_durum_metin/);
    const ilk = await not(ie[0], 'İlk');
    await assert.rejects(not(ie[0], 'Yine ilk'), /uretim_emirleri_adim_son_durum_sira/);
    await not(ie[0], null, ilk?.id ?? null);
    await not(kalan.ie[0], 'Kalan');

    const st = (emir: number, olay: string, deger: string | null, kisi: number | null, onceki: number | null = null, aciklama: string | null = null) =>
      o().sahip.tek<{ id: number }>(`INSERT INTO ${DEFTER} (emir_id, onceki_id, olay, statu, aciklama, kisi_id) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`, [emir, onceki, olay, deger, aciklama, kisi]);
    await assert.rejects(st(id, 'yaz', null, yoneticiId), /uretim_emirleri_emir_statusu_dolu/);
    await assert.rejects(st(id, 'kaldir', 'malzeme', yoneticiId), /uretim_emirleri_emir_statusu_dolu/);
    await assert.rejects(st(id, 'kaldir', null, yoneticiId, null, 'not'), /uretim_emirleri_emir_statusu_dolu/);
    await assert.rejects(st(id, 'baska', null, yoneticiId), /uretim_emirleri_emir_statusu_olay/);
    await assert.rejects(st(id, 'yaz', 'malzeme', null), /uretim_emirleri_emir_statusu_kisi/);
    await assert.rejects(st(id, 'dustu', null, yoneticiId), /uretim_emirleri_emir_statusu_kisi/);
    await assert.rejects(st(id, 'yaz', 'malzeme', yoneticiId, null, '  '), /uretim_emirleri_emir_statusu_aciklama/);
    const s1 = await st(id, 'yaz', 'malzeme', yoneticiId);
    await assert.rejects(st(id, 'yaz', 'cizim', yoneticiId), /uretim_emirleri_emir_statusu_sira/);
    await st(id, 'kaldir', null, yoneticiId, s1?.id ?? null);
    await st(kalan.id, 'yaz', 'malzeme', yoneticiId);
    for (const tablo of [NOT, DEFTER]) {
      await assert.rejects(o().sahip.sorgu(`UPDATE ${tablo} SET zaman = now()`), tablo);
      await assert.rejects(o().sahip.sorgu(`TRUNCATE ${tablo} CASCADE`), tablo);
    }
    await o().sahip.sorgu('DELETE FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1', [id]);
    await o().sahip.sorgu('DELETE FROM uretim_emri WHERE id = $1', [id]);
    assert.deepEqual([await adet(NOT, 'is_emri_id', ie[0] ?? 0), await adet(DEFTER, 'emir_id', id)], [0, 0]);
    assert.deepEqual([await adet(NOT, 'is_emri_id', kalan.ie[0] ?? 0), await adet(DEFTER, 'emir_id', kalan.id)], [1, 1]);
  });
});
