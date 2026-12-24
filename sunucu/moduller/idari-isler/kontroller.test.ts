import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { BugunCevabi, Kontrol, KontrolCevabi, KontrolKayitlariCevabi, KontrollerCevabi, YapildiCevabi } from '#paylasilan/sozlesme/idari-isler.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { kontrolSayilari } from './sorgular.ts';

const PAROLA = 'dogru-parola-1';

// Rol x işlem satırları Çekirdek göçünde (216 a); burada yetki kişiye ek işlemle verilir.
describe('idari-isler periyodik kontroller (gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let sayac = 0;
  let idari = { cerez: '', id: 0 };
  let okuyan = { cerez: '', id: 0 };
  let personel = { cerez: '', id: 0 };
  let firma = 0;
  let pasifFirma = 0;
  let bugun = '';

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };

  async function girisYap(islemler: string[]): Promise<{ cerez: string; id: number }> {
    const kullaniciAdi = `idari-k-${(sayac += 1)}`;
    const id = await o().vt.tx(async (db) => {
      const ilk = yoneticiId === 0;
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      if (!ilk) {
        // Yerleşik roller (216 a ile operatör de) idari işlem taşır; deneme kişisi işlemsiz rolle girer, işlemi kişiye ayrıca verilir.
        await db.sorgu("INSERT INTO rol (kod, ad) VALUES ('deneme_islemsiz', 'Deneme işlemsiz') ON CONFLICT (kod) DO NOTHING");
        const rol = await db.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'deneme_islemsiz'");
        const yon = await db.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
        await rolAta(db, yoneticiId, yeni, rol?.id ?? 0);
        await rolAl(db, yoneticiId, yeni, yon?.id ?? 0);
      }
      return yeni;
    });
    if (yoneticiId === 0) yoneticiId = id;
    for (const islem of islemler) {
      await o().sahip.sorgu('INSERT INTO kisi_islemi (kisi_id, islem, veren_id) VALUES ($1, $2, $3)', [id, islem, yoneticiId]);
    }
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    return { cerez: String(c.headers['set-cookie']).split(';')[0] ?? '', id };
  }

  const gonder = (cerez: string, yol: string, govde: unknown): Promise<LightMyRequestResponse> =>
    app.inject({ method: 'POST', url: `/api${yol}`, payload: govde as object, headers: { cookie: cerez, 'istek-kimligi': randomUUID() } });
  const oku = (cerez: string, yol: string): Promise<LightMyRequestResponse> =>
    app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: cerez } });
  const gunSonra = (gun: number): string => {
    const d = new Date(`${bugun}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + gun);
    return d.toISOString().slice(0, 10);
  };

  async function ekle(degisen: Record<string, unknown> = {}): Promise<Kontrol> {
    const c = await gonder(idari.cerez, '/idari-isler/kontroller/ekle', {
      ad: 'Yangın tüpleri', tur: 'yasal', siklikDeger: 6, siklikBirim: 'ay', sonrakiTarih: gunSonra(10), ...degisen,
    });
    assert.equal(c.statusCode, 200, c.body);
    return c.json<KontrolCevabi>().kontrol;
  }
  const komut = (k: Kontrol, ad: string, govde: Record<string, unknown> = {}) =>
    gonder(idari.cerez, `/idari-isler/kontroller/${k.id}/${ad}`, { surum: k.surum, ...govde });

  let raporSayaci = 0;
  async function yukle(cerez: string, icerik = `%PDF-1.7\nrapor ${(raporSayaci += 1)}\n%%EOF\n`): Promise<string> {
    const b = Buffer.from(icerik);
    const ozet = createHash('sha256').update(b).digest('hex');
    const c = await gonder(cerez, `/dosyalar/${ozet}/parca`, { sira: 0, toplam: 1, veri: b.toString('base64') });
    assert.equal(c.statusCode, 200, c.body);
    return ozet;
  }
  const kayitlari = async (id: number) => (await oku(okuyan.cerez, `/idari-isler/kontroller/${id}/kayitlar`)).json<KontrolKayitlariCevabi>().kayitlar;
  const raporEkle = (k: Kontrol, kayitId: number, ozet: string, cerez = idari.cerez) =>
    gonder(cerez, `/idari-isler/kontroller/${k.id}/kayitlar/${kayitId}/rapor-ekle`, { surum: k.surum, ozet, dosyaAdi: 'rapor.pdf' });
  const kaydet = async (k: Kontrol, govde: Record<string, unknown>): Promise<Kontrol> => {
    const c = await komut(k, 'yapildi', { yapilma: bugun, belgeNo: 'RPR-9', ...govde });
    assert.equal(c.statusCode, 200, c.body);
    return c.json<KontrolCevabi>().kontrol;
  };

  before(async () => {
    ortam = await testVeritabaniKur('idari_isler_kontrol');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    await girisYap([]);
    idari = await girisYap(['idari-isler.oku', 'idari-isler.kontrol-yaz']);
    okuyan = await girisYap(['idari-isler.oku']);
    personel = await girisYap(['idari-isler.talep-ac']);
    const ekleFirma = async (ad: string, aktif: boolean) => (await o().sahip.tek<{ id: number }>(
      "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, aktif) VALUES ($1, 'tedarikci', $2, $3) RETURNING id", [ad, yoneticiId, aktif]))!.id;
    firma = await ekleFirma('Deneme Kontrol Firmasi', true);
    pasifFirma = await ekleFirma('Deneme Pasif Firma', false);
    bugun = (await o().sahip.tek<{ bugun: string }>('SELECT current_date AS bugun'))!.bugun;
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('IDR-12 ekleme ve liste: kalem grup ve kalan günle döner; firma adı okunur', async () => {
    const k = await ekle({ firmaId: firma });
    assert.equal(k.kalanGun, 10);
    assert.equal(k.grup, 'yakin');
    assert.equal(k.firmaAd, 'Deneme Kontrol Firmasi');
    const gecen = await ekle({ ad: 'Basınç testi', sonrakiTarih: gunSonra(-3) });
    assert.equal(gecen.grup, 'gecti');
    const liste = (await oku(okuyan.cerez, '/idari-isler/kontroller')).json<KontrollerCevabi>().kontroller;
    assert.ok(liste.some((x) => x.id === k.id) && liste.some((x) => x.id === gecen.id));
  });

  test('ekleme reddi: pasif firma, eksik sıklık 400; yetki: okuyan ve personel yazamaz, personel okuyamaz', async () => {
    const yanlis = (g: Record<string, unknown>) => gonder(idari.cerez, '/idari-isler/kontroller/ekle', {
      ad: 'X', tur: 'yasal', sonrakiTarih: gunSonra(5), ...g,
    });
    assert.equal((await yanlis({ firmaId: pasifFirma })).statusCode, 400);
    assert.equal((await yanlis({ siklikDeger: 3 })).statusCode, 400);
    assert.equal((await yanlis({ tur: 'bilinmeyen' })).statusCode, 400);
    const say = async () => (await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM idari_isler_kontrol'))!.n;
    const once = await say();
    assert.equal((await gonder(okuyan.cerez, '/idari-isler/kontroller/ekle', { ad: 'X', tur: 'yasal', sonrakiTarih: gunSonra(5) })).statusCode, 403);
    assert.equal((await gonder(personel.cerez, '/idari-isler/kontroller/ekle', { ad: 'X', tur: 'yasal', sonrakiTarih: gunSonra(5) })).statusCode, 403);
    assert.equal(await say(), once);
    assert.equal((await oku(personel.cerez, '/idari-isler/kontroller')).statusCode, 403);
    assert.equal((await oku(okuyan.cerez, '/idari-isler/firma-secenekleri')).statusCode, 403);
  });

  test('IDR-13 yapıldı: kayıt eklenir, sonraki tarih sıklıktan ilerler, kalemin firması kayda yazılır; eski sürüm 409', async () => {
    const k = await ekle({ firmaId: firma, siklikDeger: 1, siklikBirim: 'yil' });
    const c = await komut(k, 'yapildi', { yapilma: bugun, sonuc: 'uygun', belgeNo: 'RPR-1', rapor: { ozet: await yukle(idari.cerez), dosyaAdi: 'rapor.pdf' } });
    assert.equal(c.statusCode, 200, c.body);
    const yeni = c.json<KontrolCevabi>().kontrol;
    assert.equal(yeni.surum, k.surum + 1);
    assert.equal(yeni.grup, 'sonra');
    assert.equal((await komut(k, 'yapildi', { yapilma: bugun, sonuc: 'uygun', belgeNo: 'RPR-1' })).statusCode, 409);
    const kayitlar = (await oku(okuyan.cerez, `/idari-isler/kontroller/${k.id}/kayitlar`)).json<KontrolKayitlariCevabi>().kayitlar;
    assert.equal(kayitlar.length, 1);
    assert.equal(kayitlar[0]?.oncekiTarih, k.sonrakiTarih);
    assert.equal(kayitlar[0]?.sonrakiTarih, yeni.sonrakiTarih);
    assert.equal(kayitlar[0]?.belgeNo, 'RPR-1');
    assert.equal(kayitlar[0]?.firmaAd, 'Deneme Kontrol Firmasi');
    assert.equal(kayitlar[0]?.kaydedenAd?.startsWith('Deneme'), true);
  });

  test('IDR-13 red: gelecek tarih, miktarsız atık, sıklıksız kalemde tarihsiz kayıt 400; kalem değişmez', async () => {
    const atik = await ekle({ ad: 'Talaş teslimi', tur: 'atik', siklikDeger: 2, siklikBirim: 'hafta' });
    assert.equal((await komut(atik, 'yapildi', { yapilma: gunSonra(1), miktar: '10', birim: 'kg' })).statusCode, 400);
    assert.equal((await komut(atik, 'yapildi', { yapilma: bugun })).statusCode, 400);
    const sozlesme = await ekle({ ad: 'Temizlik sözleşmesi', tur: 'sozlesme', siklikDeger: null, siklikBirim: null });
    assert.equal((await komut(sozlesme, 'yapildi', { yapilma: bugun })).statusCode, 400);
    const teslim = await komut(atik, 'yapildi', { yapilma: bugun, miktar: '120.500', birim: 'kg' });
    assert.equal(teslim.statusCode, 200, teslim.body);
    const yenile = await komut(sozlesme, 'yapildi', { yapilma: bugun, sonrakiTarih: gunSonra(365) });
    assert.equal(yenile.json<KontrolCevabi>().kontrol.kalanGun, 365);
    const kayit = (await oku(okuyan.cerez, `/idari-isler/kontroller/${atik.id}/kayitlar`)).json<KontrolKayitlariCevabi>().kayitlar[0];
    assert.equal(kayit?.miktar, '120.500');
    assert.equal(kayit?.birim, 'kg');
  });

  test('IDR-36 red: yasal kontrol sonuçsuz ya da belge numarasız kaydedilmez; atıkta sonuç sorulmaz; kayıt ve tarih değişmez', async () => {
    const k = await ekle();
    for (const [govde, alan] of [[{ belgeNo: 'R' }, 'sonuc'], [{ sonuc: 'uygun' }, 'belgeNo'], [{ sonuc: 'uygun', belgeNo: '  ' }, 'belgeNo'],
      [{ sonuc: 'uygun-degil', belgeNo: 'R', sonrakiTarih: gunSonra(30) }, 'sonrakiTarih']] as const) {
      const c = await komut(k, 'yapildi', { yapilma: bugun, ...govde });
      assert.equal(c.statusCode, 400, c.body);
      assert.equal(c.json<{ alan?: string }>().alan, alan);
    }
    const atik = await ekle({ ad: 'Yağ teslimi', tur: 'atik' });
    assert.equal((await komut(atik, 'yapildi', { yapilma: bugun, miktar: '5', birim: 'kg', sonuc: 'uygun', belgeNo: 'R' })).statusCode, 400);
    const teslim = (await komut(atik, 'yapildi', { yapilma: bugun, miktar: '5', birim: 'kg' })).json<KontrolCevabi>().kontrol;
    assert.equal((await raporEkle(teslim, (await kayitlari(atik.id))[0]?.id ?? 0, await yukle(idari.cerez))).statusCode, 400, 'atık kaydına rapor eklenmez');
    assert.equal((await kayitlari(k.id)).length, 0);
    assert.equal((await komut(k, 'yapildi', { yapilma: bugun, sonuc: 'uygun', belgeNo: 'R', rapor: { ozet: 'a'.repeat(64), dosyaAdi: 'r.pdf' } })).statusCode, 400);
    assert.equal((await kayitlari(k.id)).length, 0, 'yüklenmemiş raporla kayıt da geri alınır');
    assert.equal((await kaydet(k, { sonuc: 'uygun' })).sonrakiTarih, k.sonrakiTarih);
  });

  test('IDR-36 rapor: uygun kayıt raporsuz bekler, tarih ilerlemez, Bugün\'de görünür; rapor eklenince tarih işlenir ve bekleme kalkar', async () => {
    const sayilar = () => o().vt.tx((db) => kontrolSayilari(db, 30, 7));
    const k = await ekle({ sonrakiTarih: gunSonra(90) });
    const beklemeden = await sayilar();
    const bekleyen = await kaydet(k, { sonuc: 'uygun', sonrakiTarih: gunSonra(200) });
    assert.equal(bekleyen.sonrakiTarih, k.sonrakiTarih);
    const kayitId = bekleyen.bekleyen?.kayitId ?? 0;
    assert.deepEqual(bekleyen.bekleyen, { kayitId, neden: 'rapor', belgeNo: 'RPR-9', yapilma: bugun });
    const bugunde = async () => (await oku(okuyan.cerez, '/idari-isler/bugun')).json<BugunCevabi>();
    assert.deepEqual(await sayilar(), { ...beklemeden, bugun: beklemeden.bugun + 1 });
    const once = await bugunde();
    assert.ok(once.isler.some((i) => i.tur === 'kontrol' && i.kontrol.id === k.id));

    const ozet = await yukle(idari.cerez);
    assert.equal((await raporEkle(k, kayitId, ozet)).statusCode, 409);
    assert.equal((await raporEkle(bekleyen, kayitId, ozet, okuyan.cerez)).statusCode, 403);
    assert.equal((await raporEkle(bekleyen, kayitId, await yukle(okuyan.cerez))).statusCode, 400, 'başkasının yüklediği dosya');
    assert.equal((await raporEkle(bekleyen, kayitId, await yukle(idari.cerez, 'duz metin rapor'))).statusCode, 400, 'PDF ya da resim değil');
    assert.equal((await oku(okuyan.cerez, '/idari-isler/kontroller')).json<KontrollerCevabi>().kontroller.find((x) => x.id === k.id)?.sonrakiTarih, k.sonrakiTarih);
    const c = await raporEkle(bekleyen, kayitId, ozet);
    assert.equal(c.statusCode, 200, c.body);
    const tamam = c.json<KontrolCevabi>().kontrol;
    assert.equal(tamam.sonrakiTarih, gunSonra(200));
    assert.equal(tamam.bekleyen, null);
    assert.deepEqual(await sayilar(), beklemeden);
    const sonra = await bugunde();
    assert.ok(!sonra.isler.some((i) => i.tur === 'kontrol' && i.kontrol.id === k.id));
    const kayit = (await kayitlari(k.id))[0];
    assert.deepEqual(kayit?.raporlar, [{ ozet, ad: 'rapor.pdf' }]);
    assert.equal(kayit?.sonuc, 'uygun');

    const dosya = (kontrolId: number, kayit_: number, cerez = okuyan.cerez) => oku(cerez, `/idari-isler/kontroller/${kontrolId}/kayitlar/${kayit_}/raporlar/${ozet}/dosya`);
    const acilan = await dosya(k.id, kayitId);
    assert.equal(acilan.statusCode, 200);
    assert.equal(createHash('sha256').update(acilan.rawPayload).digest('hex'), ozet);
    assert.equal((await dosya(k.id, kayitId, personel.cerez)).statusCode, 403);
    const baska = await kaydet(await ekle(), { sonuc: 'uygun' });
    assert.equal((await dosya(baska.id, baska.bekleyen?.kayitId ?? 0)).statusCode, 404);
    assert.equal((await dosya(baska.id, kayitId)).statusCode, 404);
    assert.equal((await raporEkle(baska, kayitId, ozet)).statusCode, 404);
  });

  test('IDR-36 uygun değil: tarih ilerlemez, raporu eklense de bekler; sonraki uygun ve raporlu kayıt kapatır, eski kayda rapor tarihi değiştirmez', async () => {
    const k = await ekle({ sonrakiTarih: gunSonra(90) });
    const uygunsuz = await kaydet(k, { sonuc: 'uygun-degil', rapor: { ozet: await yukle(idari.cerez), dosyaAdi: 'r.pdf' } });
    assert.equal(uygunsuz.sonrakiTarih, k.sonrakiTarih);
    assert.equal(uygunsuz.bekleyen?.neden, 'uygun-degil');
    const ilkKayit = uygunsuz.bekleyen?.kayitId ?? 0;
    assert.equal((await kayitlari(k.id))[0]?.sonrakiTarih, null);
    const ekli = (await raporEkle(uygunsuz, ilkKayit, await yukle(idari.cerez))).json<KontrolCevabi>().kontrol;
    assert.equal(ekli.bekleyen?.neden, 'uygun-degil');
    assert.equal(ekli.sonrakiTarih, k.sonrakiTarih);
    const raporsuz = await kaydet(ekli, { sonuc: 'uygun', sonrakiTarih: gunSonra(150) });
    assert.equal(raporsuz.bekleyen?.neden, 'rapor');
    const yeni = await kaydet(raporsuz, { sonuc: 'uygun', sonrakiTarih: gunSonra(300), rapor: { ozet: await yukle(idari.cerez), dosyaAdi: 'r.pdf' } });
    assert.equal(yeni.bekleyen, null);
    assert.equal(yeni.sonrakiTarih, gunSonra(300));
    const gec = await raporEkle(yeni, raporsuz.bekleyen?.kayitId ?? 0, await yukle(idari.cerez));
    assert.equal(gec.statusCode, 200, gec.body);
    assert.equal(gec.json<KontrolCevabi>().kontrol.sonrakiTarih, gunSonra(300));
  });

  test('IDR-36 geçmişe: daha yeni kontrol varken girilen eski tarihli kayıt durumu ve tarihi değiştirmez; aynı gün yenisi sayılır', async () => {
    const eskiGun = { yapilma: gunSonra(-30), belgeNo: 'RPR-E' };
    const raporlu = async () => ({ rapor: { ozet: await yukle(idari.cerez), dosyaAdi: 'r.pdf' } });
    const k = await ekle({ sonrakiTarih: gunSonra(90) });
    const uygunsuz = await kaydet(k, { sonuc: 'uygun-degil' });
    let c = await komut(uygunsuz, 'yapildi', { ...eskiGun, sonuc: 'uygun', ...await raporlu() });
    assert.equal(c.statusCode, 200, c.body);
    let cevap = c.json<YapildiCevabi>();
    assert.equal(cevap.gecmise, true);
    assert.deepEqual([cevap.kontrol.bekleyen, cevap.kontrol.sonrakiTarih], [uygunsuz.bekleyen, k.sonrakiTarih]);
    assert.equal((await kayitlari(k.id)).length, 2);
    c = await komut(cevap.kontrol, 'yapildi', { yapilma: bugun, belgeNo: 'RPR-Y', sonuc: 'uygun', sonrakiTarih: gunSonra(200), ...await raporlu() });
    cevap = c.json<YapildiCevabi>();
    assert.deepEqual([cevap.gecmise, cevap.kontrol.bekleyen, cevap.kontrol.sonrakiTarih], [false, null, gunSonra(200)]);
    c = await komut(cevap.kontrol, 'yapildi', { ...eskiGun, sonuc: 'uygun-degil' });
    cevap = c.json<YapildiCevabi>();
    assert.deepEqual([cevap.gecmise, cevap.kontrol.bekleyen, cevap.kontrol.sonrakiTarih], [true, null, gunSonra(200)]);
  });

  test('IDR-36 eski kayıt: sonuçsuz kayıt kalemi bekletmez, sonucu boş döner; sonradan rapor alır, tarih değişmez; biten kaleme de eklenir', async () => {
    const k = await ekle();
    const eski = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO idari_isler_kontrol_kaydi (kontrol_id, yapilma, onceki_tarih, sonraki_tarih, kaydeden_kisi_id) VALUES ($1, $2, $2, $3, $4) RETURNING id`,
      [k.id, gunSonra(-200), gunSonra(10), yoneticiId]))!.id;
    const kayit = (await kayitlari(k.id))[0];
    assert.equal(kayit?.sonuc, null);
    assert.deepEqual(kayit?.raporlar, []);
    const bitmis = (await komut(k, 'bitir')).json<KontrolCevabi>().kontrol;
    assert.equal(bitmis.bekleyen, null);
    const c = await raporEkle(bitmis, eski, await yukle(idari.cerez));
    assert.equal(c.statusCode, 200, c.body);
    assert.equal(c.json<KontrolCevabi>().kontrol.sonrakiTarih, k.sonrakiTarih);
    assert.equal(c.json<KontrolCevabi>().kontrol.aktif, false);
    assert.equal((await kayitlari(k.id))[0]?.raporlar.length, 1);
  });

  test('IDR-15 bitir: biten kalem listeden çıkar, bitenlerde görünür, değiştirilemez ve yeniden bitirilemez (422)', async () => {
    const k = await ekle({ ad: 'Bina sigortası', tur: 'sozlesme', siklikDeger: 1, siklikBirim: 'yil' });
    const b = await komut(k, 'bitir', { neden: 'Firma değişti' });
    assert.equal(b.statusCode, 200, b.body);
    const bitmis = b.json<KontrolCevabi>().kontrol;
    assert.equal(bitmis.aktif, false);
    assert.equal((await komut(bitmis, 'yapildi', { yapilma: bugun })).statusCode, 422);
    assert.equal((await komut(bitmis, 'bitir')).statusCode, 422);
    const liste = (await oku(okuyan.cerez, '/idari-isler/kontroller')).json<KontrollerCevabi>().kontroller;
    assert.ok(!liste.some((x) => x.id === k.id));
    const bitenler = (await oku(okuyan.cerez, '/idari-isler/kontroller/bitenler')).json<KontrollerCevabi>().kontroller;
    assert.equal(bitenler.find((x) => x.id === k.id)?.aktif, false);
    assert.ok(bitenler.every((x) => !x.aktif));
    assert.equal((await oku(okuyan.cerez, `/idari-isler/kontroller/${k.id}/kayitlar`)).statusCode, 200);
  });

  test('güncelleme: ad, sıklık ve tarih değişir; eski sürüm 409; olmayan kalem 404', async () => {
    const k = await ekle();
    const c = await komut(k, 'guncelle', { ad: 'Yangın tüpleri (30 adet)', siklikDeger: 1, siklikBirim: 'yil', sonrakiTarih: gunSonra(40) });
    assert.equal(c.statusCode, 200, c.body);
    assert.equal(c.json<KontrolCevabi>().kontrol.grup, 'sonra');
    assert.equal((await komut(k, 'guncelle', { ad: 'Y', sonrakiTarih: gunSonra(1) })).statusCode, 409);
    assert.equal((await gonder(idari.cerez, '/idari-isler/kontroller/999999/guncelle', { surum: 1, ad: 'Y', sonrakiTarih: gunSonra(1) })).statusCode, 404);
  });

  test('IDR-14 Bugün ve sayaç: süresi geçen ve 7 gün içindeki kalem Bugün\'e düşer; periyodik sayacı geçenleri sayar', async () => {
    const gecen = await ekle({ ad: 'Topraklama ölçümü', sonrakiTarih: gunSonra(-1) });
    const yakin = await ekle({ ad: 'İlaçlama', sonrakiTarih: gunSonra(7) });
    const uzak = await ekle({ ad: 'Asansör muayenesi', sonrakiTarih: gunSonra(8) });
    const b = (await oku(okuyan.cerez, '/idari-isler/bugun')).json<BugunCevabi>();
    const idler = b.isler.flatMap((i) => (i.tur === 'kontrol' ? [i.kontrol.id] : []));
    assert.ok(idler.includes(gecen.id) && idler.includes(yakin.id));
    assert.ok(!idler.includes(uzak.id));
    assert.ok(b.sayilar.gecenKontrol >= 1);
    const s = (await oku(okuyan.cerez, '/idari-isler/menu-sayaclari')).json<Record<string, number | null>>();
    assert.equal(s.periyodik, b.sayilar.gecenKontrol);
    const p = (await oku(personel.cerez, '/idari-isler/menu-sayaclari')).json<Record<string, number | null>>();
    assert.equal(p.periyodik, null);
  });

  test('firma seçenekleri yalnız etkin tedarikçileri verir', async () => {
    const c = (await oku(idari.cerez, '/idari-isler/firma-secenekleri?ara=Deneme')).json<{ firmalar: { id: number }[] }>();
    assert.ok(c.firmalar.some((f) => f.id === firma));
    assert.ok(!c.firmalar.some((f) => f.id === pasifFirma));
  });

  test('kısıtlar: kayıt değişmez ve silinmez; miktar birimsiz olmaz (veritabanı)', async () => {
    const k = await ekle();
    assert.equal((await komut(k, 'yapildi', { yapilma: bugun, sonuc: 'uygun', belgeNo: 'RPR-1' })).statusCode, 200);
    await assert.rejects(o().sahip.sorgu('UPDATE idari_isler_kontrol_kaydi SET belge_no = $1 WHERE kontrol_id = $2', ['X', k.id]));
    await assert.rejects(o().sahip.sorgu('DELETE FROM idari_isler_kontrol_kaydi WHERE kontrol_id = $1', [k.id]));
    await assert.rejects(
      o().sahip.sorgu(
        'INSERT INTO idari_isler_kontrol_kaydi (kontrol_id, yapilma, onceki_tarih, sonraki_tarih, miktar, kaydeden_kisi_id) VALUES ($1, $2, $2, $3, 5, $4)',
        [k.id, bugun, gunSonra(1), yoneticiId],
      ),
      /idari_isler_kontrol_kaydi_miktar_birim/,
    );
    const sonuclu = (sonuc: string, sonraki: string | null, belge: string | null) => o().sahip.sorgu(
      'INSERT INTO idari_isler_kontrol_kaydi (kontrol_id, yapilma, onceki_tarih, sonraki_tarih, sonuc, belge_no, kaydeden_kisi_id) VALUES ($1, $2, $2, $3, $4, $5, $6)',
      [k.id, bugun, sonraki, sonuc, belge, yoneticiId]);
    await assert.rejects(sonuclu('uygun', null, 'R'), /idari_isler_kontrol_kaydi_sonuc_tarih/);
    await assert.rejects(sonuclu('uygun-degil', gunSonra(1), 'R'), /idari_isler_kontrol_kaydi_sonuc_tarih/);
    await assert.rejects(sonuclu('uygun', gunSonra(1), null), /idari_isler_kontrol_kaydi_sonuc_belge/);
  });
});
