import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uretimEmirleriBaglari } from '../../kablolama/uretim-emirleri.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { adimliEmirCevabi, hataliCevabi, hataliIptalAdayiCevabi, hataliIptalCevabi, hataliListeCevabi, sikNedenlerCevabi, terminalVardiyaCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { AdimliEmirAyrintisi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { acikEmir, acikEmirKimlikleri, emirBaslat, emirBitir, emirDevam, emirDurdur, emirSayim, kararliSayimiSonuclandir, uretimEmriAc } from './disari.ts';
import type { IsEmriGirdisi } from './disari.ts';
import { hataliKarariVer, hataliKaydiIptal, karantinaCozucusuKaydet, karantinaIptalCozucusuKaydet } from './hatali-parca.ts';
import { HATALI_IPTAL_EDILMIS, HATALI_IPTAL_KALITEDEN } from './kurallar.ts';

// 4637 D6 (Hatalı −1, 20.12 a; Risk plan TAMAM 7 koşul): operatörün son hatalı kaydını kalite karar vermeden iptal etmesi.
const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T }

describe('uretim-emirleri hatalı kaydı iptali (4637 D6; gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici: Kullanici;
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
  const kim = (ad: string): Kullanici => kullanicilar.get(ad) ?? (() => { throw new Error(`kişi yok: ${ad}`); })();
  const tx = <T>(is: (db: Db) => Promise<T>): Promise<T> => o().vt.tx(is);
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
  async function istasyon(tip = 'talasli'): Promise<{ ist: number; makine: number }> {
    sayac += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`HIM${sayac}`, 'Deneme Merkezi']);
    const ist = (await o().sahip.tek<{ id: number }>(
      'INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) VALUES ($1, $2, $3, $4) RETURNING id', [`HII${sayac}`, `Deneme İstasyonu ${sayac}`, im?.id, tip]))!.id;
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi', [ist]);
    const makine = (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`HIMK${sayac}`, 'Tezgah', ist]))!.id;
    return { ist, makine };
  }
  const adim = (sira: number, makine: number): IsEmriGirdisi => ({
    sira, opNo: sira * 10, ad: `Adım ${sira}`, operasyonTipiId: tipId, kaynak: { tur: 'makine', id: makine },
    ayarSuresiDk: '10', birimSureDk: '1.5', terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
  });
  const op = (): Kullanici => kim('operator');
  // İlk adım biter, ikinci adım çalışır ve 3 sağlam sayılır: ikinci adımda eksik 7.
  async function ikinciAdimda(adet = 10, sayilan = 3): Promise<{ id: number; ie2: number }> {
    const m = [(await istasyon()).makine, (await istasyon()).makine, (await istasyon()).makine];
    const r = await tx((db) => uretimEmriAc(db, kim('planlama_proje'), {
      malzemeNo: urunNo, adet, teslim: null, kaynakRotaRevizyonId: rev, isEmirleri: m.map((x, i) => adim(i + 1, x)), projeId,
    }));
    const id = r.uretimEmriId;
    await tx((db) => emirBaslat(db, op(), id));
    await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: 1 }));
    await tx((db) => kararliSayimiSonuclandir(db, yoneticiId, id, 'onay'));
    await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: adet - 1 }));
    await tx((db) => emirBitir(db, op(), id));
    await tx((db) => emirBaslat(db, op(), id));
    if (sayilan > 0) await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: sayilan }));
    return { id, ie2: r.isEmriIdleri[1]! };
  }
  const eksik = async (id: number, ie: number): Promise<number | null | undefined> => {
    const c = await istek<{ emir: AdimliEmirAyrintisi }>('planlama_proje', 'GET', `/adimli-emirler/${id}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return (adimliEmirCevabi.parse(c.govde).emir as AdimliEmirAyrintisi).isEmirleri.find((i) => i.id === ie)?.eksik;
  };
  const hatali = async (id: number, adet: number, ek: Record<string, unknown> = {}) => {
    const c = await istek('operator', 'POST', `/uretim-emirleri/${id}/hatali`, { hurdaNedeniKodu: 'HI-TK', adet, ...ek });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return hataliCevabi.parse(c.govde);
  };
  const aday = async (id: number, ie: number, kimle = 'operator') => istek(kimle, 'GET', `/uretim-emirleri/${id}/hatali-kayitlari/iptal-adayi?isEmriId=${ie}`);
  const iptal = async (id: number, kayit: number, kimle = 'operator') => istek<{ mesaj?: string }>(kimle, 'POST', `/uretim-emirleri/${id}/hatali-kayitlari/${kayit}/iptal`);
  const emir = async (id: number) => (await o().sahip.tek<{ adet: number; durum: string; ist: number | null }>(
    'SELECT adet, durum, istasyon_id AS ist FROM uretim_emri WHERE id = $1', [id]))!;
  const kayit = async (id: number) => (await o().sahip.tek<{ iptal: boolean; kisi: number | null; karar: string | null }>(
    'SELECT iptal_zamani IS NOT NULL AS iptal, iptal_kisi_id AS kisi, karar FROM uretim_emirleri_hatali_kaydi WHERE id = $1', [id]))!;

  before(async () => {
    ortam = await testVeritabaniKur('uretim_hatali_iptal');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    yonetici = (await ortam.vt.tx((db) => kullaniciYukle(db, yoneticiId)))!;
    projeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('UE.HIPTAL', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    for (const [ad, rol] of [['planlama_proje', 'planlama_proje'], ['operator', 'operator'], ['operator2', 'operator']] as const) await kisiEkle(ad, rol);
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('HI-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    await ortam.sahip.sorgu("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('HI-TK', 'Deneme takım kırılması', 900)");
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('HI-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    urunNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('hi-dnm-1', 'mamul', 'HI-DNM-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'hi-dnm-1', com: { ad: 'Deneme mamul' } }), yoneticiId]))!.no;
    rev = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id",
      [urunNo, yoneticiId]))!.id;
    await istasyon('kalite');
  });
  after(async () => { await ortam?.kaldir(); });

  test('kol geri döner: üst adet ve adım eksiği hatalı öncesiyle aynı, kol iptal ve görünmez, kayıt listelerde yok, karar ve ikinci iptal reddedilir', async () => {
    const { id, ie2 } = await ikinciAdimda();
    assert.equal(await eksik(id, ie2), 7);
    const h = await hatali(id, 2);
    assert.equal(h.kolAcildi, true);
    const kolId = h.hedefEmir.id;
    assert.deepEqual([(await emir(id)).adet, await eksik(id, ie2)], [8, 5]);
    assert.deepEqual((await tx((db) => acikEmir(db, id)))?.acikAdimlar?.map((x) => [x.isEmriId, x.hataliAdet]), [[ie2, 2]]);
    assert.notEqual(await tx((db) => acikEmir(db, kolId)), null, 'kol iptalden önce terminalde açık');

    const a = await aday(id, ie2);
    assert.equal(a.durum, 200, JSON.stringify(a.govde));
    assert.deepEqual(hataliIptalAdayiCevabi.parse(a.govde), {
      kayit: { id: h.kayitId, adet: 2, hurdaNedeni: { kod: 'HI-TK', ad: 'Deneme takım kırılması' }, zaman: hataliIptalAdayiCevabi.parse(a.govde).kayit!.zaman }, engel: null,
      bitis: new Date(Date.parse(hataliIptalAdayiCevabi.parse(a.govde).kayit!.zaman) + 15 * 60_000).toISOString(),
    });
    const c = await iptal(id, h.kayitId);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(hataliIptalCevabi.parse(c.govde), { kayitId: h.kayitId, karantinaLotu: null });

    assert.deepEqual(await emir(id), { ...(await emir(id)), adet: 10 });
    assert.equal(await eksik(id, ie2), 7, 'Risk D6 koşul 3: adım tüketimi hatalı öncesiyle aynı');
    assert.deepEqual((await tx((db) => acikEmir(db, id)))?.acikAdimlar?.map((x) => [x.isEmriId, x.hataliAdet]), [[ie2, 0]], 'adım sayacında hatalı yok');
    assert.deepEqual([(await emir(kolId)).durum, (await emir(kolId)).ist], ['iptal', null]);
    assert.equal(await tx((db) => acikEmir(db, kolId)), null, 'iptal kol terminal sırasında yok');
    assert.deepEqual(await tx((db) => acikEmirKimlikleri(db, kolId)), [], 'iptal kol depo işlerinde yok (4638)');
    assert.deepEqual(await kayit(h.kayitId), { iptal: true, kisi: op().id, karar: null });
    const liste = hataliListeCevabi.parse((await istek('planlama_proje', 'GET', `/hatali-parcalar?emirId=${id}`)).govde).kayitlar;
    assert.deepEqual(liste.map((k) => k.id), [], 'Kalite Merkezi ve emir listesinde iptalli kayıt yok');
    assert.deepEqual(hataliIptalAdayiCevabi.parse((await aday(id, ie2)).govde), { kayit: null, engel: null, bitis: null });

    await assert.rejects(tx((db) => hataliKarariVer(db, yonetici, h.kayitId, { karar: 'hurda', not: null, ncrKimlik: null })), { message: HATALI_IPTAL_EDILMIS });
    const ikinci = await iptal(id, h.kayitId);
    assert.equal(ikinci.durum, 409, JSON.stringify(ikinci.govde));
    assert.equal(ikinci.govde.mesaj, HATALI_IPTAL_EDILMIS);
    const iz = await o().sahip.sorgu<{ govde: { _ek?: { hataliKaydiId?: number; kolEmirId?: number; adet?: number }[] } | null }>(
      "SELECT govde FROM denetim_kaydi WHERE yol LIKE '%/hatali-kayitlari/%/iptal' ORDER BY id");
    const ekler = iz.flatMap((x) => x.govde?._ek ?? []).filter((x) => x.hataliKaydiId === h.kayitId);
    assert.deepEqual(ekler.map((x) => [x.kolEmirId, x.adet]), [[kolId, 2]], 'denetim eki: kayıt, kol ve adet (başarılı iptal başına bir)');
  });

  test('tuş kapalı: emir yolu, kalite kararı, başka kişi, önceki kayıt, kolda iz; red hiçbir şeyi değiştirmez', async () => {
    // Emir yolu: adımdaki bütün parça hatalı (sayılmamış adımda 10).
    const e1 = await ikinciAdimda(10, 0);
    const tum = await hatali(e1.id, 10);
    assert.equal(tum.kolAcildi, false);
    assert.equal(hataliIptalAdayiCevabi.parse((await aday(e1.id, e1.ie2)).govde).engel, HATALI_IPTAL_KALITEDEN);
    assert.equal((await iptal(e1.id, tum.kayitId)).durum, 409);
    assert.equal((await kayit(tum.kayitId)).iptal, false);

    const e2 = await ikinciAdimda();
    const ilk = await hatali(e2.id, 1);
    const son = await hatali(e2.id, 1);
    const once = await iptal(e2.id, ilk.kayitId);
    assert.deepEqual([once.durum, once.govde.mesaj], [409, HATALI_IPTAL_KALITEDEN], 'yalnız son kayıt');
    const baskasi = await iptal(e2.id, son.kayitId, 'operator2');
    assert.deepEqual([baskasi.durum, baskasi.govde.mesaj], [409, HATALI_IPTAL_KALITEDEN], 'yalnız kaydı yazan');
    assert.deepEqual(hataliIptalAdayiCevabi.parse((await aday(e2.id, e2.ie2, 'operator2')).govde), { kayit: null, engel: null, bitis: null });
    await o().sahip.sorgu(
      "INSERT INTO uretim_olayi (emir_id, kisi_id, istasyon_id, olay, zaman) SELECT id, $2, $3, 'duraklat', now() FROM uretim_emri WHERE id = $1",
      [son.hedefEmir.id, op().id, (await emir(son.hedefEmir.id)).ist]);
    assert.equal(hataliIptalAdayiCevabi.parse((await aday(e2.id, e2.ie2)).govde).engel, HATALI_IPTAL_KALITEDEN, 'kolda olay varsa kaliteden');
    assert.equal((await iptal(e2.id, son.kayitId)).durum, 409);

    const e3 = await ikinciAdimda();
    const k3 = await hatali(e3.id, 2);
    await tx((db) => hataliKarariVer(db, yonetici, k3.kayitId, { karar: 'hurda', not: null, ncrKimlik: null }));
    assert.equal(hataliIptalAdayiCevabi.parse((await aday(e3.id, e3.ie2)).govde).engel, HATALI_IPTAL_KALITEDEN);
    assert.equal((await iptal(e3.id, k3.kayitId)).durum, 409);
    assert.deepEqual([(await emir(e2.id)).adet, (await emir(e1.id)).adet, (await emir(k3.hedefEmir.id)).durum], [8, 10, 'iptal'],
      'red adedi değiştirmez; hurda kararında kol kararın kendi yoluyla üste katılmıştır (UE-PB6c)');
  });

  test('yetki: terminal.uret olmayan okuyamaz ve iptal edemez (403); başka emrin yolundan kayıt bulunmaz (404)', async () => {
    const { id, ie2 } = await ikinciAdimda();
    const h = await hatali(id, 1);
    assert.equal((await aday(id, ie2, 'planlama_proje')).durum, 403);
    assert.equal((await iptal(id, h.kayitId, 'planlama_proje')).durum, 403);
    const diger = await ikinciAdimda();
    assert.equal((await iptal(diger.id, h.kayitId)).durum, 404);
    assert.equal((await kayit(h.kayitId)).iptal, false);
  });

  test('eşzamanlı iptal ve kalite kararı: biri kazanır, öteki reddedilir; adetler tutarlı', async () => {
    const { id } = await ikinciAdimda();
    const h = await hatali(id, 2);
    const sonuc = await Promise.allSettled([
      tx((db) => hataliKaydiIptal(db, op().id, id, h.kayitId)),
      tx((db) => hataliKarariVer(db, yonetici, h.kayitId, { karar: 'red', not: null, ncrKimlik: null })),
    ]);
    assert.equal(sonuc.filter((s) => s.status === 'fulfilled').length, 1, JSON.stringify(sonuc));
    const k = await kayit(h.kayitId);
    assert.equal(k.iptal !== (k.karar !== null), true, 'ya iptal ya karar');
    assert.equal((await emir(id)).adet, k.iptal ? 10 : 8);
  });

  test('-K lotu: iptal -K\'yi kapatır, stok ve kaynak lot değişmez; -K\'de iz varsa bütün iptal geri alınır', async (t) => {
    const bag = uretimEmirleriBaglari().filter((x) => x.ad === 'hatalı parça -> stok -K lotu' || x.ad === 'hatalı kaydı iptali -> stok -K lotu iptal');
    assert.equal(bag.length, 2, 'kablolamada -K bağları yok');
    for (const b of bag) { assert.ok(!b.eksik); b.kur(); }
    t.after(() => { karantinaCozucusuKaydet(null); karantinaIptalCozucusuKaydet(null); });
    const ul = async (id: number) => (await o().sahip.tek<{ id: number }>(
      'INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, acan_kisi_id, lot_no, adet) VALUES ($1, 90, $2, $3, $4, 10) RETURNING id',
      [id, urunNo, yoneticiId, `UL-26${String(80000 + id)}`]))!.id;
    const lot = async (id: number) => (await o().sahip.tek<{ durum: string; adet: number }>('SELECT durum, adet FROM stok_refakat_partisi WHERE id = $1', [id]))!;
    const hareket = async () => (await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi'))!.n;

    const e1 = await ikinciAdimda();
    const u1 = await ul(e1.id);
    const h1 = await hatali(e1.id, 2, { refakatPartisiId: u1 });
    assert.ok(h1.karantinaLotu);
    const hareketOnce = await hareket();
    const c = await iptal(e1.id, h1.kayitId);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.deepEqual(hataliIptalCevabi.parse(c.govde).karantinaLotu, h1.karantinaLotu);
    assert.deepEqual([(await lot(h1.karantinaLotu.id)).durum, await lot(u1), await hareket()], ['iptal', { durum: 'acik', adet: 10 }, hareketOnce],
      'Risk D6 koşul 2: kaynağa adet ve stok hareketi yazılmaz');

    const e2 = await ikinciAdimda();
    const u2 = await ul(e2.id);
    const h2 = await hatali(e2.id, 2, { refakatPartisiId: u2 });
    await o().sahip.sorgu(
      `INSERT INTO stok_uretim_lotu_soyu (ust_refakat_partisi_id, alt_refakat_partisi_id, tur, miktar, kisi_id) VALUES ($1, $2, 'bolme', 1, $3)`,
      [h2.karantinaLotu!.id, u2, yoneticiId]);
    const r = await iptal(e2.id, h2.kayitId);
    assert.equal(r.durum, 409, JSON.stringify(r.govde));
    assert.deepEqual([(await kayit(h2.kayitId)).iptal, (await emir(e2.id)).adet, (await emir(h2.hedefEmir.id)).durum, (await lot(h2.karantinaLotu!.id)).durum],
      [false, 8, 'planli', 'acik'], 'red bütün işlemi geri alır');
  });

  test('göç: tetik iptali bir kez ve kararsız satıra yazar; iptalliye karar, karara iptal ve yarım iptal reddedilir', async () => {
    const { id } = await ikinciAdimda();
    const a = await hatali(id, 1);
    const b = await hatali(id, 1);
    await assert.rejects(o().sahip.sorgu('UPDATE uretim_emirleri_hatali_kaydi SET iptal_zamani = now() WHERE id = $1', [a.kayitId]), /iptal_alanlari/);
    await o().sahip.sorgu('UPDATE uretim_emirleri_hatali_kaydi SET iptal_zamani = now(), iptal_kisi_id = $2 WHERE id = $1', [a.kayitId, op().id]);
    await assert.rejects(o().sahip.sorgu('UPDATE uretim_emirleri_hatali_kaydi SET iptal_zamani = now(), iptal_kisi_id = $2 WHERE id = $1', [a.kayitId, op().id]), /iptal edilen satır değişmez/);
    await assert.rejects(o().sahip.sorgu(
      "UPDATE uretim_emirleri_hatali_kaydi SET karar = 'hurda', karar_kisi_id = $2, karar_zamani = now(), rework_is_emri_id = NULL, tekrar_is_emri_id = NULL WHERE id = $1",
      [a.kayitId, yoneticiId]), /iptal edilen satır değişmez/);
    await o().sahip.sorgu(
      "UPDATE uretim_emirleri_hatali_kaydi SET karar = 'red', karar_kisi_id = $2, karar_zamani = now(), rework_is_emri_id = NULL, tekrar_is_emri_id = NULL WHERE id = $1",
      [b.kayitId, yoneticiId]);
    await assert.rejects(o().sahip.sorgu('UPDATE uretim_emirleri_hatali_kaydi SET iptal_zamani = now(), iptal_kisi_id = $2 WHERE id = $1', [b.kayitId, op().id]), /iptal_kararsiz|yalnız kararsız/);
    await assert.rejects(o().sahip.sorgu('UPDATE uretim_emirleri_hatali_kaydi SET adet = 2, iptal_zamani = now(), iptal_kisi_id = $2 WHERE id = $1', [b.kayitId, op().id]));
  });

  // 4876: terminalin hatalı kutusu ve vardiya hedefinin başı kayıttan okunur; her terminalde aynıdır.
  const vardiya = async (istasyonId: number, baslangic: string, ie?: number, kimle = 'operator') => {
    const kod = (await o().sahip.tek<{ kod: string }>('SELECT kod FROM istasyon WHERE id = $1', [istasyonId]))!.kod;
    return istek(kimle, 'GET', `/uretim-emirleri/terminal-vardiyasi?istasyon=${kod}&baslangic=${encodeURIComponent(baslangic)}${ie === undefined ? '' : `&isEmriId=${ie}`}`);
  };
  const an = async (): Promise<string> => (await o().sahip.tek<{ an: Date }>("SELECT date_trunc('milliseconds', clock_timestamp()) + interval '1 millisecond' AS an"))!.an.toISOString();
  const bekle = () => new Promise((r) => { setTimeout(r, 5); });

  test('4876 hatalı adedi: istasyonun bu vardiyadaki kayıtları; geri alınan, önceki vardiyanınki ve başka istasyonunki girmez; ikinci kişi aynısını görür', async () => {
    const bas = await an();
    const { id, ie2 } = await ikinciAdimda();
    const ist = (await o().sahip.tek<{ ist: number }>('SELECT istasyon_id AS ist FROM uretim_emirleri_is_emri WHERE id = $1', [ie2]))!.ist;
    const hatalisi = async (b: string, kimle = 'operator') => terminalVardiyaCevabi.parse((await vardiya(ist, b, undefined, kimle)).govde).hatali;
    assert.equal(await hatalisi(bas), 0);
    await hatali(id, 2);
    await bekle();
    const ara = await an();
    await bekle();
    const son = await hatali(id, 1);
    assert.deepEqual([await hatalisi(bas), await hatalisi(bas, 'operator2'), await hatalisi(ara)], [3, 3, 1]);
    assert.equal((await iptal(id, son.kayitId)).durum, 200);
    assert.deepEqual([await hatalisi(bas), await hatalisi(ara)], [2, 0]);
    const baska = await istasyon();
    assert.equal(terminalVardiyaCevabi.parse((await vardiya(baska.ist, bas)).govde).hatali, 0);
  });

  test('4876 hatalı adedi: makinesi yazılmış kayıt makinenin istasyonundadır', async () => {
    const bas = await an();
    const { id, ie2 } = await ikinciAdimda();
    const ist = (await o().sahip.tek<{ ist: number }>('SELECT istasyon_id AS ist FROM uretim_emirleri_is_emri WHERE id = $1', [ie2]))!.ist;
    const k = await hatali(id, 2);
    const makine = (await o().sahip.tek<{ m: number | null }>('SELECT makine_id AS m FROM uretim_emirleri_hatali_kaydi WHERE id = $1', [k.kayitId]))!.m;
    assert.notEqual(makine, null);
    const baska = await istasyon();
    await o().sahip.sorgu('UPDATE makine SET istasyon_id = $1 WHERE id = $2', [baska.ist, makine]);
    const adet = async (i: number) => terminalVardiyaCevabi.parse((await vardiya(i, bas)).govde).hatali;
    assert.deepEqual([await adet(ist), await adet(baska.ist)], [0, 2]);
  });

  test('4876 işin vardiya başı: bu vardiyada başlayan işte ilk kayıt, önceden sürende vardiya başı; iyi adet başın öncesi; başlamayan işte null', async () => {
    const once = await an();
    await bekle();
    const { id, ie2 } = await ikinciAdimda();
    await bekle();
    const ist = (await o().sahip.tek<{ ist: number }>('SELECT istasyon_id AS ist FROM uretim_emirleri_is_emri WHERE id = $1', [ie2]))!.ist;
    const isi = async (b: string) => { const c = await vardiya(ist, b, ie2); assert.equal(c.durum, 200, JSON.stringify(c.govde)); return terminalVardiyaCevabi.parse(c.govde).is; };
    const ilk = (await o().sahip.tek<{ an: Date }>("SELECT min(zaman) AS an FROM uretim_kaydi WHERE is_emri_id = $1 AND olay = 'baslat'", [ie2]))!.an.getTime();
    const y = await isi(once);
    assert.deepEqual([Date.parse(y!.baslama), y!.iyi], [ilk, 0]);
    const sonra = await an();
    await bekle();
    await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: 2 }));
    await tx((db) => emirSayim(db, op(), id, { tur: 'saglam', adet: -1 }));
    assert.deepEqual([Date.parse((await isi(sonra))!.baslama), (await isi(sonra))!.iyi], [Date.parse(sonra), 3], 'vardiya başından önceki üç adet yapılan sayılmaz');
    assert.deepEqual([Date.parse((await isi(once))!.baslama), (await isi(once))!.iyi], [ilk, 0], 'sayım başı kaydırmaz');
    await o().sahip.sorgu(`INSERT INTO uretim_sayimi (emir_id, is_emri_id, kisi_id, istasyon_id, tur, adet, zaman)
      SELECT emir_id, is_emri_id, kisi_id, istasyon_id, 'karar_bekliyor', 10, $2::timestamptz - interval '1 minute' FROM uretim_sayimi WHERE is_emri_id = $1 LIMIT 1`, [ie2, sonra]);
    assert.equal((await isi(sonra))!.iyi, 13, 'terminalin sayısı karar bekleyeni içerir; önceki vardiyanınki bu vardiyada yapılmış görünmez');
    const bekleyen = (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira DESC LIMIT 1', [id]))!.id;
    assert.equal(terminalVardiyaCevabi.parse((await vardiya(ist, once, bekleyen)).govde).is, null);
  });

  // 4870: terminalin Hatalı ve Durdur pencerelerinde istasyonun sık nedenleri.
  const sik = async (istasyonId: number, kimle = 'operator') => {
    const kod = (await o().sahip.tek<{ kod: string }>('SELECT kod FROM istasyon WHERE id = $1', [istasyonId]))!.kod;
    return istek(kimle, 'GET', `/uretim-emirleri/sik-nedenler?istasyon=${kod}`);
  };
  const sikligi = async (istasyonId: number) => sikNedenlerCevabi.parse((await sik(istasyonId)).govde);

  test('4870 sık nedenler, hatalı: adet değil kayıt sayılır; geri alınan ve 30 günden eski kayıt ile başka istasyonunki girmez', async () => {
    const { id, ie2 } = await ikinciAdimda();
    const ist = (await o().sahip.tek<{ ist: number }>('SELECT istasyon_id AS ist FROM uretim_emirleri_is_emri WHERE id = $1', [ie2]))!.ist;
    const baskaKod = 'HI-SK';
    await o().sahip.sorgu("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ($1, 'Deneme ikinci neden', 901)", [baskaKod]);
    await hatali(id, 3);
    await hatali(id, 1, { hurdaNedeniKodu: baskaKod });
    await hatali(id, 1, { hurdaNedeniKodu: baskaKod });
    assert.deepEqual((await sikligi(ist)).hatali, [{ kod: baskaKod, kayit: 2 }, { kod: 'HI-TK', kayit: 1 }]);
    const son = await hatali(id, 1);
    assert.equal((await iptal(id, son.kayitId)).durum, 200);
    assert.deepEqual((await sikligi(ist)).hatali[1], { kod: 'HI-TK', kayit: 1 });
    assert.deepEqual(await sikligi((await istasyon()).ist), { durus: [], hatali: [] });
    await o().sahip.sorgu('ALTER TABLE uretim_emirleri_hatali_kaydi DISABLE TRIGGER USER');
    await o().sahip.sorgu("UPDATE uretim_emirleri_hatali_kaydi SET zaman = now() - interval '31 days' WHERE is_emri_id = $1 AND adet = 3", [ie2]);
    await o().sahip.sorgu('ALTER TABLE uretim_emirleri_hatali_kaydi ENABLE TRIGGER USER');
    assert.deepEqual((await sikligi(ist)).hatali, [{ kod: baskaKod, kayit: 2 }]);
  });

  test('4870 sık nedenler, duruş: istasyonun nedenli duruşları; SmartES başlatan işin duruşu sayılmaz', async () => {
    const { id, ie2 } = await ikinciAdimda();
    const ist = (await o().sahip.tek<{ ist: number }>('SELECT istasyon_id AS ist FROM uretim_emirleri_is_emri WHERE id = $1', [ie2]))!.ist;
    const [a, b] = await o().sahip.sorgu<{ id: number; kod: string }>("SELECT id, kod FROM durus_nedeni WHERE aktif AND kategori = 'plansiz' ORDER BY kod LIMIT 2");
    const dur = async (neden: number) => { await tx((db) => emirDurdur(db, op(), id, neden)); await bekle(); await tx((db) => emirDevam(db, op(), id)); await bekle(); };
    await dur(a!.id);
    await dur(b!.id);
    await dur(b!.id);
    const sistemin = await o().sahip.sorgu<{ id: number }>("SELECT id FROM durus_nedeni WHERE aktif AND kod IN ('IS-DEGISIMI', 'CIHAZ-DEVRI')");
    assert.equal(sistemin.length, 2);
    for (const n of sistemin) await dur(n.id);
    assert.deepEqual((await sikligi(ist)).durus, [{ kod: b!.kod, kayit: 2 }, { kod: a!.kod, kayit: 1 }]);
    assert.deepEqual((await sikligi((await istasyon()).ist)).durus, []);
    const eskit = async (gun: number) => {
      await o().sahip.sorgu('ALTER TABLE uretim_olayi DISABLE TRIGGER USER');
      await o().sahip.sorgu('UPDATE uretim_olayi SET zaman = zaman - make_interval(days => $2) WHERE is_emri_id = $1', [ie2, gun]);
      await o().sahip.sorgu('ALTER TABLE uretim_olayi ENABLE TRIGGER USER');
    };
    await eskit(31);
    assert.deepEqual((await sikligi(ist)).durus, []);
    await eskit(-31);
    await o().sahip.sorgu('ALTER TABLE uretim_kaydi DISABLE TRIGGER USER');
    await o().sahip.sorgu("UPDATE uretim_kaydi SET baslatan_kaynak = 'smartes' WHERE is_emri_id = $1 AND olay = 'baslat'", [ie2]);
    await o().sahip.sorgu('ALTER TABLE uretim_kaydi ENABLE TRIGGER USER');
    assert.deepEqual((await sikligi(ist)).durus, []);
  });

  test('4870 sık nedenler okuma kapsamı: iş merkezi dışındaki istasyon 403, bilinmeyen istasyon 404', async () => {
    const a = await istasyon();
    const b = await istasyon();
    const im = (await o().sahip.tek<{ im: number }>('SELECT is_merkezi_id AS im FROM istasyon WHERE id = $1', [a.ist]))!.im;
    await kisiEkle('operator4', 'operator');
    await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2)', [kim('operator4').id, im]);
    assert.deepEqual([(await sik(a.ist, 'operator4')).durum, (await sik(b.ist, 'operator4')).durum], [200, 403]);
    assert.equal((await istek('operator', 'GET', '/uretim-emirleri/sik-nedenler?istasyon=YOK-1')).durum, 404);
  });

  test('4876 okuma kapsamı: kişinin iş merkezi dışındaki istasyon 403, bilinmeyen istasyon 404, saatsiz başlangıç 400', async () => {
    const a = await istasyon();
    const b = await istasyon();
    const im = (await o().sahip.tek<{ im: number }>('SELECT is_merkezi_id AS im FROM istasyon WHERE id = $1', [a.ist]))!.im;
    await kisiEkle('operator3', 'operator');
    const bas = await an();
    await o().sahip.sorgu('INSERT INTO kisi_is_merkezi (kisi_id, is_merkezi_id) VALUES ($1, $2)', [kim('operator3').id, im]);
    assert.deepEqual([(await vardiya(a.ist, bas, undefined, 'operator3')).durum, (await vardiya(b.ist, bas, undefined, 'operator3')).durum], [200, 403]);
    assert.equal((await istek('operator', 'GET', `/uretim-emirleri/terminal-vardiyasi?istasyon=YOK-1&baslangic=${encodeURIComponent(bas)}`)).durum, 404);
    assert.equal((await vardiya(a.ist, '2026-12-23')).durum, 400);
  });
});
