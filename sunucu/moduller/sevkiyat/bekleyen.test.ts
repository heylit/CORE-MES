import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { UygulamaHatasi, gecersiz } from '#cekirdek/hata.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { bekleyenBolCevabi, bekleyenlerCevabi, isCevabi, kalemCevabi, serbestBirakCevabi, tumIslerCevabi, urunSevkleriCevabi } from '#paylasilan/sozlesme/sevkiyat.ts';
import type { Bekleyen, Is, TumIsSatiri } from '#paylasilan/sozlesme/sevkiyat.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { depoBekleyenleri, depoCikisiniGeriAl, depoCikisiYaz, depoKabuluYaz, depoKabulunuGeriAl, emirlerinSevkDurumu, emirlerinSevkleri, kapanisSevkiyatDurumu, sevkIsiOzeti, siparisinSevkleri, fasonSevkiDinle, urunSevkiDinle } from './disari.ts';
import { fasonDonmusUyarisi, TESLIM_CIKISSIZ, TESLIM_DEPOSUZ } from './kurallar.ts';
import type { UrunSevkiOlayi } from './disari.ts';
import * as servis from './servis.ts';
import * as sorgu from './sorgular.ts';
import { onayKalkincaTetikGeriAl, onaydaTetikle } from './tum-isler.ts';
import { izgaraKaynagi } from './test-agi.ts';
import { FIRMA_TASIYOR, planaAl } from './plana-al.ts';
import { soforluOnayla, yoldaSonuc } from './sofor-ortak.test.ts';
import { emirBaslat, emirBitir, emirNolari, emirSayim, fasonDonusuKaydet, kararliSayimiSonuclandir, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import type { IsEmriGirdisi } from '../uretim-emirleri/disari.ts';

const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T }

// Kart #1310: biten emrin ürünü bekleme listesine düşer; fasona gönderim firmanın noktasına teslimat işi açar, noktası yoksa listede bekler.
describe('sevkiyat bekleme listesi (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let denemeProjeId = 0;
  const cerezler = new Map<string, string>();
  const kullanicilar = new Map<string, Kullanici>();
  let tipId = 0;
  let urunNo = 0;
  let revizyonId = 0;
  let sayac = 0;

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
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
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`SBM${sayac}`, 'Deneme Merkezi']);
    const ist = await o().sahip.tek<{ id: number }>('INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ($1, $2, $3) RETURNING id', [`SBI${sayac}`, `Deneme İstasyonu ${sayac}`, im?.id]);
    // UE20: iş başlatan test kişileri bu istasyonda yetkindir.
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi', [ist?.id]);
    const m = await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`SBK${sayac}`, 'Tezgah', ist?.id]);
    if (!m) throw new Error('makine kurulamadı');
    return m.id;
  }
  async function fasonFirmaKur(noktali: boolean): Promise<{ firmaId: number; noktaId: number | null }> {
    sayac += 1;
    const firmaId = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ($1, 'tedarikci', $2, true) RETURNING id", [`Deneme Fason ${sayac}`, yoneticiId]))!.id;
    if (!noktali) return { firmaId, noktaId: null };
    const nokta = await o().sahip.tek<{ id: number }>(
      "INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) VALUES ($1, 'fason', 40.1, 29.1, $2) RETURNING id", [`Fason Noktası ${sayac}`, firmaId]);
    return { firmaId, noktaId: nokta!.id };
  }

  const adim = (sira: number, kaynak: IsEmriGirdisi['kaynak']): IsEmriGirdisi => ({
    sira, opNo: sira * 10, ad: `Adım ${sira}`, operasyonTipiId: tipId, kaynak,
    ayarSuresiDk: kaynak?.tur === 'fason' ? null : '10', birimSureDk: kaynak?.tur === 'fason' ? null : '1',
    terminGun: kaynak?.tur === 'fason' ? 5 : null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
  });
  const kullanici = (ad: string): Kullanici => kullanicilar.get(ad)!;
  // 327 a: ilk parça onaylanana kadar sağlam sayım karar bekler; sevk ve fason serbest parçayla ölçülür.
  const ilkParcaOnay = (id: number) => o().vt.tx((db) => kararliSayimiSonuclandir(db, yoneticiId, id, 'onay'));
  // Terminal komutlarının HTTP ucu yok (238 H3): terminal onları Arkon üzerinden uretim-emirleri/disari.ts ile yapar.
  const terminal = async (id: number, yol: string, govde?: unknown): Promise<Cevap<{ mesaj?: string }>> => {
    const k = kullanicilar.get('operator')!;
    const komut = yol.replace(/^\//, '');
    try {
      await o().vt.tx((db) => {
        if (komut === 'baslat') return emirBaslat(db, k, id);
        if (komut === 'bitir') return emirBitir(db, k, id, (govde as { saglamAdet?: number } | undefined)?.saglamAdet);
        if (komut === 'sayim') return emirSayim(db, k, id, sayimGovdesi.parse(govde));
        throw new Error(`bilinmeyen komut ${yol}`);
      });
      return { durum: 200, govde: {} };
    } catch (h) {
      if (h instanceof UygulamaHatasi) return { durum: h.durum, govde: h.govde() };
      throw h;
    }
  };
  const fason = (id: number, isEmriId: number, yol: string, govde?: unknown) =>
    istek<{ hareketId: number; mesaj?: string }>('depo', 'POST', `/adimli-emirler/${id}/is-emirleri/${isEmriId}/${yol}`, govde);
  // Fason dönüşü mal kabulden girer; mal kabulün çağırdığı kayıt doğrudan çağrılır.
  const donus = (id: number, isEmriId: number, saglam: number, hurda: number) => o().vt.tx((db) => fasonDonusuKaydet(db, yoneticiId, id, isEmriId, saglam, hurda));
  const bekleyenler = async (): Promise<Bekleyen[]> => {
    const c = await istek<{ bekleyenler: Bekleyen[] }>('planlama_proje', 'GET', '/sevkiyat/bekleyenler');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return bekleyenlerCevabi.parse(c.govde).bekleyenler;
  };
  // 960: biten emrin ürün kalemi serbest bırakılınca bekleme listesine düşer.
  // eski: göçten önce düşmüş kayıt gibi (otomatik); ürün sevki olayı yalnız onda verilir, Tüm işlerden bırakılanı depo çıkışı oynatır (962 a).
  const bitenUrun = async (emirId: number, eski = false): Promise<Bekleyen | undefined> => {
    const c = await istek('planlama_proje', 'POST', '/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [`urun:${String(emirId)}`], tasima: 'biz' });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    if (eski) await o().sahip.sorgu("UPDATE sevkiyat_bekleyen SET son_yazan_yer = 'otomatik' WHERE kaynak = 'urun' AND uretim_emri_id = $1", [emirId]);
    return (await bekleyenler()).find((x) => x.kaynak === 'urun' && x.uretimEmriId === emirId);
  };
  const isGovdesi = (tarih: string, birakisNoktasiId: number) => ({
    tarih, tur: 'teslimat', alisNoktasiId: null, birakisNoktasiId, agirlikKilogram: 120, paletSayisi: 2, durakSuresiDakika: null,
    alisEnErken: null, alisEnGec: null, birakisEnErken: null, birakisEnGec: null, belgeNo: null, aciklama: null, sabitAracId: null,
  });

  before(async () => {
    ortam = await testVeritabaniKur('sevkiyat_bekleyen');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    denemeProjeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('SEVK.BEKLEYEN', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    for (const [ad, rol] of [['planlama_proje', 'planlama_proje'], ['operator', 'operator'], ['depo', 'depo']] as const) await kisiEkle(ad, rol);
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('SB-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('SB-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    urunNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('sb-dnm-1', 'mamul', 'SB-DNM-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'sb-dnm-1', com: { ad: 'Deneme mamul' } }), yoneticiId],
    ))!.no;
    // İptal durumu, malzemenin yürürlükteki revizyonuna dair tekil dizinle çakışmaz.
    revizyonId = (await ortam.sahip.tek<{ id: number }>(
      `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme)
       VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id`, [urunNo, yoneticiId]))!.id;
  });
  after(async () => { await ortam?.kaldir(); });

  async function fasonluEmir(firmaId: number) {
    const m1 = await makineKur();
    const m3 = await makineKur();
    const { uretimEmriId: id, isEmriIdleri } = await o().vt.tx((db) => uretimEmriAc(db, kullanici('planlama_proje'), {
      projeId: denemeProjeId, malzemeNo: urunNo, adet: 10, teslim: null, kaynakRotaRevizyonId: revizyonId,
      isEmirleri: [adim(1, { tur: 'makine', id: m1 }), adim(2, { tur: 'fason', id: firmaId }), adim(3, { tur: 'makine', id: m3 })],
    }));
    assert.equal((await terminal(id, 'baslat')).durum, 200);
    assert.equal((await terminal(id, 'sayim', { tur: 'saglam', adet: 9 })).durum, 200);
    await ilkParcaOnay(id);
    assert.equal((await terminal(id, 'bitir', {})).durum, 200);
    return { id, fasonIsEmriId: isEmriIdleri[1]! };
  }

  test('fasona gönderim: noktalı firmaya teslimat işi açılır; noktasız firmada gönderim kabul edilir, kayıt listede bekler', async () => {
    const noktali = await fasonFirmaKur(true);
    const e = await fasonluEmir(noktali.firmaId);
    const g = await fason(e.id, e.fasonIsEmriId, 'fason-gidis', { adet: 5 });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    const kayit = await o().sahip.tek<{ isId: number | null; adet: string }>(
      'SELECT is_id AS "isId", adet::text AS adet FROM sevkiyat_bekleyen WHERE fason_hareket_id = $1', [g.govde.hareketId]);
    assert.ok(kayit?.isId, 'gönderim işe bağlanır');
    const is = await o().sahip.tek<{ tur: string; birakis: number; palet: number | null; kilo: string | null; durum: string; bugun: boolean }>(
      `SELECT tur, birakis_noktasi_id AS birakis, palet_sayisi AS palet, agirlik_kilogram AS kilo, durum, tarih = current_date AS bugun FROM sevkiyat_isi WHERE id = $1`, [kayit.isId]);
    assert.deepEqual(is, { tur: 'teslimat', birakis: noktali.noktaId, palet: null, kilo: null, durum: 'havuzda', bugun: true });
    assert.equal((await bekleyenler()).some((b) => b.kaynak === 'fason'), false, 'işe bağlanan gönderim listede görünmez');

    // Dönüş iş açmaz.
    const isSayisi = async () => (await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM sevkiyat_isi'))!.n;
    const once = await isSayisi();
    await donus(e.id, e.fasonIsEmriId, 5, 0);
    assert.equal(await isSayisi(), once);

    const noktasiz = await fasonFirmaKur(false);
    const e2 = await fasonluEmir(noktasiz.firmaId);
    assert.equal((await fason(e2.id, e2.fasonIsEmriId, 'fason-gidis', { adet: 3 })).durum, 200, 'noktası yok diye gönderim reddedilmez');
    const bekleyen = (await bekleyenler()).find((b) => b.kaynak === 'fason' && b.uretimEmriId === e2.id);
    assert.deepEqual(bekleyen && [bekleyen.firmaId, bekleyen.noktaId, bekleyen.adet, bekleyen.malzemeNo], [noktasiz.firmaId, null, '3.0000', urunNo]);
  });

  test('biten emir: ürün listeye bir kez düşer; işe çevrilir ya da kaldırılır; yetkisiz kişi çeviremez, kapalı kayıt ikinci kez çevrilmez', async () => {
    const f = await fasonFirmaKur(true);
    const e = await fasonluEmir(f.firmaId);
    assert.equal((await fason(e.id, e.fasonIsEmriId, 'fason-gidis', { adet: 9 })).durum, 200);
    await donus(e.id, e.fasonIsEmriId, 8, 1);
    assert.equal((await fason(e.id, e.fasonIsEmriId, 'fason-tamamla')).durum, 200);
    assert.equal((await bekleyenler()).some((b) => b.kaynak === 'urun' && b.uretimEmriId === e.id), false, 'emir bitmeden düşmez');
    assert.equal((await terminal(e.id, 'baslat')).durum, 200);
    assert.equal((await terminal(e.id, 'bitir', { saglamAdet: 7 })).durum, 200);
    assert.equal((await bekleyenler()).some((b) => b.kaynak === 'urun' && b.uretimEmriId === e.id), false, 'serbest bırakılmadan düşmez');
    // Eski yol kalemi: tetiksiz teslim yalnız teslimle stoğa yazan kendiliğinden kalemde serbesttir (3925).
    await bitenUrun(e.id, true);
    const urunler = (await bekleyenler()).filter((b) => b.kaynak === 'urun' && b.uretimEmriId === e.id);
    assert.equal(urunler.length, 1);
    const b = urunler[0]!;
    assert.deepEqual([b.adet, b.malzemeNo, b.malzemeAd, b.firmaId], ['7.0000', urunNo, 'Deneme mamul', null]);
    assert.ok(b.emirNo, 'emir numarası okunur');

    // Kart #96: okutulan ürünün sevkleri emirle ya da kartla okunur; işe çevrilmemiş kayıtta iş yoktur.
    const sevkler = async (sorgu: string) => {
      const c = await istek('planlama_proje', 'GET', `/sevkiyat/urun-sevkleri?${sorgu}`);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return urunSevkleriCevabi.parse(c.govde).sevkler.filter((x) => x.bekleyenId === b.id);
    };
    assert.deepEqual(await sevkler(`uretimEmriId=${e.id}`), [{ bekleyenId: b.id, uretimEmriId: e.id, emirNo: b.emirNo, malzemeAd: 'Deneme mamul', adet: '7.0000', firmaAd: null, is: null }]);
    assert.equal((await sevkler(`malzemeNo=${urunNo}`)).length, 1);
    assert.equal((await istek('planlama_proje', 'GET', '/sevkiyat/urun-sevkleri')).durum, 400, 'emir ya da kart verilir');
    assert.equal((await istek('planlama_proje', 'GET', `/sevkiyat/urun-sevkleri?uretimEmriId=${e.id}&malzemeNo=${urunNo}`)).durum, 400, 'ikisi birden verilmez');
    assert.equal((await istek('operator', 'GET', `/sevkiyat/urun-sevkleri?uretimEmriId=${e.id}`)).durum, 403, 'sevkiyat okuması olmayan göremez');

    const musteri = await o().sahip.tek<{ id: number }>("INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam) VALUES ('Deneme Müşteri', 'musteri', 40.2, 29.2) RETURNING id");
    const tarih = (await o().sahip.tek<{ g: string }>("SELECT to_char(current_date + 1, 'YYYY-MM-DD') AS g"))!.g;
    assert.equal((await istek('operator', 'POST', `/sevkiyat/bekleyenler/${b.id}/ise-cevir`, isGovdesi(tarih, musteri!.id))).durum, 403);
    assert.equal((await istek('operator', 'POST', `/sevkiyat/bekleyenler/${b.id}/kaldir`)).durum, 403);
    const c = await istek<{ is: Is }>('depo', 'POST', `/sevkiyat/bekleyenler/${b.id}/ise-cevir`, isGovdesi(tarih, musteri!.id));
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const is = isCevabi.parse(c.govde).is;
    assert.deepEqual([is.tarih, is.birakisNoktasiId, is.paletSayisi, is.durum], [tarih, musteri!.id, 2, 'havuzda']);
    assert.equal((await bekleyenler()).some((x) => x.id === b.id), false, 'işe çevrilen listeden düşer');
    assert.deepEqual((await sevkler(`uretimEmriId=${e.id}`)).map((x) => x.is), [{ id: is.id, tarih, durum: 'havuzda', belgeNo: null }], 'işe çevrilen kayıt işiyle okunur');
    const kapat = await istek('depo', 'POST', `/sevkiyat/isler/${is.id}/durum`, { durum: 'tamamlandi', tarih, not: null });
    assert.equal(kapat.durum, 200, JSON.stringify(kapat.govde));
    assert.deepEqual(await sevkler(`uretimEmriId=${e.id}`), [], 'tamamlanan işin kaydı düşer');
    assert.equal((await istek('depo', 'POST', `/sevkiyat/isler/${is.id}/durum`, { durum: 'havuzda', tarih, not: null })).durum, 200);
    assert.equal((await istek('depo', 'POST', `/sevkiyat/bekleyenler/${b.id}/ise-cevir`, isGovdesi(tarih, musteri!.id))).durum, 409);
    assert.equal((await istek('depo', 'POST', `/sevkiyat/bekleyenler/${b.id}/kaldir`)).durum, 409);

    // Akış Süresi okuması (kart #1338): işe çevrilen emir işin durumuyla, düşmemiş emir hiç dönmez, boş dizi sorgu açmaz.
    const durumlar = await o().vt.tx((db) => emirlerinSevkDurumu(db, [e.id, e.id, 2147483647]));
    assert.deepEqual([...durumlar.keys()], [e.id]);
    const d = durumlar.get(e.id)!;
    assert.deepEqual([d.isId, d.isDurumu, d.kaldirildi, d.isIptalEdildi], [is.id, 'havuzda', null, false]);
    assert.equal(d.hazirZamani, b.hazirZamani);
    assert.ok(d.isDurumZamani);
    assert.equal((await o().vt.tx((db) => emirlerinSevkDurumu(db, []))).size, 0);

    // Kaldırma: noktasız fason kaydı listeden çıkar, kaldıran kişi yazılır.
    const noktasiz = await fasonFirmaKur(false);
    const e2 = await fasonluEmir(noktasiz.firmaId);
    assert.equal((await fason(e2.id, e2.fasonIsEmriId, 'fason-gidis', { adet: 2 })).durum, 200);
    const k = (await bekleyenler()).find((x) => x.uretimEmriId === e2.id)!;
    assert.equal((await istek('depo', 'POST', `/sevkiyat/bekleyenler/${k.id}/kaldir`)).durum, 200);
    assert.equal((await bekleyenler()).some((x) => x.id === k.id), false);
    const kaldiran = await o().sahip.tek<{ kisi: number }>('SELECT kaldiran_kisi_id AS kisi FROM sevkiyat_bekleyen WHERE id = $1', [k.id]);
    assert.equal(kaldiran?.kisi, kullanici('depo').id);
    assert.equal((await istek('depo', 'POST', '/sevkiyat/bekleyenler/2147483647/kaldir')).durum, 404);
  });

  test('E-12: ürün taşıyan işin durum değişimi emir, adet ve müşteri firmasıyla bildirilir; ürünsüz iş bildirilmez; dinleyicinin reddi komutu geri alır; emirden sevke ve müşteriye iz okunur', async () => {
    const m = await makineKur();
    const { uretimEmriId: emirId } = await o().vt.tx((db) => uretimEmriAc(db, kullanici('planlama_proje'), {
      projeId: denemeProjeId, malzemeNo: urunNo, adet: 10, teslim: null, kaynakRotaRevizyonId: revizyonId, isEmirleri: [adim(1, { tur: 'makine', id: m })],
    }));
    assert.equal((await terminal(emirId, 'baslat')).durum, 200);
    assert.equal((await terminal(emirId, 'sayim', { tur: 'saglam', adet: 6 })).durum, 200);
    await ilkParcaOnay(emirId);
    assert.equal((await terminal(emirId, 'bitir', {})).durum, 200);
    const b = (await bitenUrun(emirId, true))!;
    assert.equal(b.adet, '6.0000');

    // Izgara içinde müşteri noktası (firmaya bağlı) ve fabrika: plan onayı rota hesaplar.
    const firmaId = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Deneme Alıcı', 'musteri', $1) RETURNING id", [yoneticiId]))!.id;
    const musteri = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) VALUES ('Alıcı Noktası', 'musteri', 39.95, 32.75, $1) RETURNING id", [firmaId]))!.id;
    await o().sahip.sorgu("INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam) SELECT 'E12 Fabrika', 'fabrika', 39.90, 32.70 WHERE NOT EXISTS (SELECT 1 FROM sevkiyat_noktasi WHERE tur = 'fabrika' AND aktif)");
    const aracId = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO sevkiyat_araci (ad, tur, kapasite_kilogram, kapasite_palet, musait_baslangic, musait_bitis) VALUES ('E12 Araç', 'kamyonet', 1500, 4, '08:00', '18:00') RETURNING id"))!.id;
    const tarih = (await o().sahip.tek<{ g: string }>("SELECT to_char(current_date + 2, 'YYYY-MM-DD') AS g"))!.g;
    const c = await istek<{ is: Is }>('depo', 'POST', `/sevkiyat/bekleyenler/${b.id}/ise-cevir`, isGovdesi(tarih, musteri));
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const is = isCevabi.parse(c.govde).is;
    const urunsuz = await o().vt.tx((db) => servis.isEkle(db, isGovdesi(tarih, musteri) as Parameters<typeof servis.isEkle>[1]));

    const olaylar: UrunSevkiOlayi[] = [];
    const birak = urunSevkiDinle(async (_db, olay) => { olaylar.push(olay); return olay.yeni === 'yolda' ? ['Yola çıkan uyarısı'] : []; });
    const depoId = kullanici('depo').id;
    const satir = { isId: is.id, uretimEmriId: emirId, adet: '6.0000', firmaId };
    try {
      // Elle teslim ve yeniden açma.
      await o().vt.tx((db) => yoldaSonuc(db, is.id, { durum: 'tamamlandi', tarih, not: null }, depoId));
      await o().vt.tx((db) => servis.isDurumuDegistir(db, is.id, { durum: 'havuzda', tarih, not: null }, depoId));
      await o().vt.tx((db) => yoldaSonuc(db, urunsuz.id, { durum: 'tamamlandi', tarih, not: null }, depoId));
      assert.deepEqual(olaylar, [
        { satirlar: [satir], onceki: 'havuzda', yeni: 'tamamlandi', kisiId: depoId },
        { satirlar: [satir], onceki: 'tamamlandi', yeni: 'havuzda', kisiId: depoId },
      ]);

      // Dinleyici reddederse durum komutu da geri alınır.
      const reddet = urunSevkiDinle(async () => { throw new Error('stok reddetti'); });
      try {
        await assert.rejects(o().vt.tx((db) => servis.isDurumuDegistir(db, is.id, { durum: 'tamamlandi', tarih, not: null }, depoId)), /stok reddetti/);
      } finally { reddet(); }
      assert.equal((await o().sahip.tek<{ durum: string }>('SELECT durum FROM sevkiyat_isi WHERE id = $1', [is.id]))?.durum, 'havuzda');

      // 3348 a: kişili plan onayı ürün kalemini depoya düşürür; stok onayda değil depo çıkışında oynar, onay da kaldırılması da bildirilmez.
      olaylar.length = 0;
      const kaynak = izgaraKaynagi();
      // Önceki testlerin ızgara dışındaki açık işleri bu günün havuzuna düşmesin.
      await o().sahip.sorgu("UPDATE sevkiyat_isi SET iptal_edildi = now() WHERE id <> $1 AND iptal_edildi IS NULL AND durum IN ('havuzda', 'planlandi')", [is.id]);
      const p = await o().vt.tx((db) => servis.kaydet(db, tarih, { amac: 'sure', surum: null, rotalar: [{ aracId, kilitli: false, ogeler: [{ isId: is.id, alis: false }] }] }, kaynak));
      assert.deepEqual(olaylar, [], 'taslak plana almak bildirilmez');
      // Risk K1: depoya düşemeyen (hazır olmayan) ürünlü iş onaylanmaz; stok onayda oynamaz.
      await o().sahip.sorgu('UPDATE sevkiyat_bekleyen SET adet = NULL WHERE id = $1', [b.id]);
      await assert.rejects(o().vt.tx((db) => soforluOnayla(db, tarih, p.surum!, kaynak, depoId)), /depoya düşemeyen ürün/);
      assert.deepEqual(olaylar, [], 'reddedilen onay stok bildirmez');
      await o().sahip.sorgu("UPDATE sevkiyat_bekleyen SET adet = '6' WHERE id = $1", [b.id]);
      const onayli = await o().vt.tx((db) => soforluOnayla(db, tarih, p.surum!, kaynak, depoId));
      assert.equal('uyarilar' in onayli, false, 'depoya düşen ürün onayda stok uyarısı üretmez');
      assert.equal((await o().sahip.tek<{ d: boolean }>('SELECT tetiklendi IS NOT NULL AS d FROM sevkiyat_isi WHERE id = $1', [is.id]))?.d, true);
      // Risk K2: onaylı plandaki işin tetiği elle geri alınmaz (onay kaldırma yazılmamış yola hareketini geri almasın).
      assert.equal((await istek('planlama_proje', 'POST', `/sevkiyat/isler/${is.id}/tetigi-geri-al`)).durum, 422);
      const kaldirilan = await o().vt.tx((db) => servis.onayiKaldir(db, tarih, onayli.surum!, kaynak, depoId));
      assert.equal('uyarilar' in kaldirilan, false, 'uyarı yoksa alan gönderilmez');
      assert.deepEqual(olaylar, [], 'yola çıkışı bildirilmeyen iş dönüşü de bildirmez');
      assert.equal((await o().sahip.tek<{ d: boolean }>('SELECT tetiklendi IS NOT NULL AS d FROM sevkiyat_isi WHERE id = $1', [is.id]))?.d, false, 'depo çıkışı yoksa tetik kalkar');

    } finally { birak(); }

    // İleri izlenebilirlik: emirden işe ve müşteriye; sevke çıkmamış emir ve boş dizi dönmez, iptal edilen iş görünmez.
    const izler = await o().vt.tx((db) => emirlerinSevkleri(db, [emirId, emirId, 2147483647]));
    assert.deepEqual([...izler.keys()], [emirId]);
    const [iz] = izler.get(emirId)!;
    assert.deepEqual(
      [iz!.isId, iz!.tarih, iz!.durum, iz!.adet, iz!.noktaId, iz!.noktaAdi, iz!.firmaId, iz!.firmaAdi],
      [is.id, tarih, 'planlandi', '6.0000', musteri, 'Alıcı Noktası', firmaId, 'Deneme Alıcı'],
    );
    assert.ok(iz!.durumZamani);
    assert.equal((await o().vt.tx((db) => emirlerinSevkleri(db, []))).size, 0);
    await o().sahip.sorgu('UPDATE sevkiyat_isi SET iptal_edildi = now() WHERE id = $1', [is.id]);
    assert.equal((await o().vt.tx((db) => emirlerinSevkleri(db, [emirId]))).size, 0);
  });

  test('E-12, 235 a: stok sevki reddederse durum komutu ret iletisiyle döner ve iş değişmez (ekran iletiyi yazar)', async () => {
    const m = await makineKur();
    const { uretimEmriId: emirId } = await o().vt.tx((db) => uretimEmriAc(db, kullanici('planlama_proje'), {
      projeId: denemeProjeId, malzemeNo: urunNo, adet: 3, teslim: null, kaynakRotaRevizyonId: revizyonId, isEmirleri: [adim(1, { tur: 'makine', id: m })],
    }));
    assert.equal((await terminal(emirId, 'baslat')).durum, 200);
    assert.equal((await terminal(emirId, 'sayim', { tur: 'saglam', adet: 3 })).durum, 200);
    await ilkParcaOnay(emirId);
    assert.equal((await terminal(emirId, 'bitir', {})).durum, 200);
    const b = (await bitenUrun(emirId, true))!;
    const musteri = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam) VALUES ('Ret Noktası', 'musteri', 39.96, 32.76) RETURNING id"))!.id;
    const tarih = (await o().sahip.tek<{ g: string }>("SELECT to_char(current_date + 3, 'YYYY-MM-DD') AS g"))!.g;
    const is = isCevabi.parse((await istek('depo', 'POST', `/sevkiyat/bekleyenler/${b.id}/ise-cevir`, isGovdesi(tarih, musteri))).govde).is;

    const ILETI = 'Kalite kararı bekleyen parça sevke çıkamaz.';
    const birak = urunSevkiDinle(async () => { throw gecersiz(ILETI); });
    try {
      const c = await istek<{ kod: string; mesaj: string }>('depo', 'POST', `/sevkiyat/isler/${is.id}/durum`, { durum: 'tamamlandi', tarih, not: null });
      assert.deepEqual([c.durum, c.govde.kod, c.govde.mesaj], [422, 'GECERSIZ', ILETI]);
    } finally { birak(); }
    const sonra = await o().sahip.tek<{ durum: string }>('SELECT durum FROM sevkiyat_isi WHERE id = $1', [is.id]);
    assert.equal(sonra?.durum, 'havuzda');
  });

  test('147 b: stok uyarısı durum komutunun cevabında döner, sevk yapılır; uyarısız komutta alan yoktur', async () => {
    const m = await makineKur();
    const { uretimEmriId: emirId } = await o().vt.tx((db) => uretimEmriAc(db, kullanici('planlama_proje'), {
      projeId: denemeProjeId, malzemeNo: urunNo, adet: 2, teslim: null, kaynakRotaRevizyonId: revizyonId, isEmirleri: [adim(1, { tur: 'makine', id: m })],
    }));
    assert.equal((await terminal(emirId, 'baslat')).durum, 200);
    assert.equal((await terminal(emirId, 'sayim', { tur: 'saglam', adet: 2 })).durum, 200);
    await ilkParcaOnay(emirId);
    assert.equal((await terminal(emirId, 'bitir', {})).durum, 200);
    const b = (await bitenUrun(emirId, true))!;
    const musteri = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam) VALUES ('Uyarı Noktası', 'musteri', 39.97, 32.77) RETURNING id"))!.id;
    const tarih = (await o().sahip.tek<{ g: string }>("SELECT to_char(current_date + 4, 'YYYY-MM-DD') AS g"))!.g;
    const is = isCevabi.parse((await istek('depo', 'POST', `/sevkiyat/bekleyenler/${b.id}/ise-cevir`, isGovdesi(tarih, musteri))).govde).is;

    const UYARI = 'Emir E-1: 2 adet red parça sevk edildi.';
    const birak = urunSevkiDinle(async (_db, olay) => (olay.yeni === 'tamamlandi' ? [UYARI] : []));
    try {
      const teslim = await istek<{ is: Is; uyarilar?: string[] }>('depo', 'POST', `/sevkiyat/isler/${is.id}/durum`, { durum: 'tamamlandi', tarih, not: null });
      assert.equal(teslim.durum, 200, JSON.stringify(teslim.govde));
      assert.deepEqual([teslim.govde.is.durum, teslim.govde.uyarilar], ['tamamlandi', [UYARI]]);
      const acilan = await istek<{ is: Is; uyarilar?: string[] }>('depo', 'POST', `/sevkiyat/isler/${is.id}/durum`, { durum: 'havuzda', tarih, not: null });
      assert.equal(acilan.durum, 200, JSON.stringify(acilan.govde));
      assert.equal('uyarilar' in acilan.govde, false);
    } finally { birak(); }
  });

  test('260 a, 302 a: sevk işi özeti tür, müşteri firması, emrin siparişi ve iptali verir; siparişin sevkleri iptaller işaretli döner; yoksa null ve boş', async () => {
    const m = await makineKur();
    const { uretimEmriId: emirId } = await o().vt.tx((db) => uretimEmriAc(db, kullanici('planlama_proje'), {
      projeId: denemeProjeId, malzemeNo: urunNo, adet: 1, teslim: null, kaynakRotaRevizyonId: revizyonId, isEmirleri: [adim(1, { tur: 'makine', id: m })],
    }));
    assert.equal((await terminal(emirId, 'baslat')).durum, 200);
    assert.equal((await terminal(emirId, 'sayim', { tur: 'saglam', adet: 1 })).durum, 200);
    await ilkParcaOnay(emirId);
    assert.equal((await terminal(emirId, 'bitir', {})).durum, 200);
    const b = (await bitenUrun(emirId))!;
    const firmaId = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Fatura Alıcı', 'musteri', $1) RETURNING id", [yoneticiId]))!.id;
    const nokta = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) VALUES ('Fatura Noktası', 'musteri', 39.99, 32.79, $1) RETURNING id", [firmaId]))!.id;
    const tarih = (await o().sahip.tek<{ g: string }>("SELECT to_char(current_date + 6, 'YYYY-MM-DD') AS g"))!.g;
    const is = isCevabi.parse((await istek('depo', 'POST', `/sevkiyat/bekleyenler/${b.id}/ise-cevir`, isGovdesi(tarih, nokta))).govde).is;
    const ozet = () => o().vt.tx((db) => sevkIsiOzeti(db, is.id));

    assert.deepEqual(await ozet(), { tur: 'teslimat', firmaId, siparisId: null, iptal: false });
    // Test düzeneği: emri bir sipariş satırına bağlar (sipariş açma akışı bu modülün işi değil).
    const siparisId = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id)
       VALUES ('SS-2026-901', 'taslak', $1, current_date, current_date + 30, 20, $2) RETURNING id`, [firmaId, yoneticiId]))!.id;
    const satirId = (await o().sahip.tek<{ id: number }>(
      'INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat) VALUES ($1, 1, $2, 1, 5) RETURNING id', [siparisId, urunNo]))!.id;
    await o().sahip.sorgu('UPDATE uretim_emri SET siparis_satiri_id = $2 WHERE id = $1', [emirId, satirId]);
    assert.deepEqual(await ozet(), { tur: 'teslimat', firmaId, siparisId, iptal: false });
    const sevkler = () => o().vt.tx((db) => siparisinSevkleri(db, siparisId));
    assert.deepEqual((await sevkler()).map((x) => ({ isId: x.isId, uretimEmriId: x.uretimEmriId, firmaId: x.firmaId, belgeNo: x.belgeNo, siparisId: x.siparisId, adet: x.adet, iptal: x.iptal })),
      [{ isId: is.id, uretimEmriId: emirId, firmaId, belgeNo: null, siparisId, adet: '1.0000', iptal: false }], '302 a: siparişin sevki');
    assert.equal((await istek('depo', 'POST', `/sevkiyat/isler/${is.id}/iptal-et`)).durum, 200);
    assert.equal((await ozet())?.iptal, true);
    assert.deepEqual((await sevkler()).map((x) => [x.isId, x.iptal]), [[is.id, true]], '302 a: iptal edilen sevk işaretli döner');
    // Test düzeneği: teslimat dışı iş faturaya bağlanmaz, listede yer almaz.
    const alis = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam) VALUES ('Aktarma Noktası', 'musteri', 39.98, 32.78) RETURNING id"))!.id;
    await o().sahip.sorgu("UPDATE sevkiyat_isi SET tur = 'aktarma', alis_noktasi_id = $2 WHERE id = $1", [is.id, alis]);
    assert.deepEqual(await sevkler(), [], '302 a: teslimat dışı iş dönmez');
    assert.equal(await o().vt.tx((db) => sevkIsiOzeti(db, 2147483647)), null);
    assert.deepEqual(await o().vt.tx((db) => siparisinSevkleri(db, 2147483647)), [], '302 a: olmayan siparişte boş liste');
  });

  test('17.2: iptal edilen işin ürün, fason ve alım yükü bekleme listesine döner; iptal edilen sevk siparişte işaretli kalır', async () => {
    const m = await makineKur();
    const { uretimEmriId: emirId } = await o().vt.tx((db) => uretimEmriAc(db, kullanici('planlama_proje'), {
      projeId: denemeProjeId, malzemeNo: urunNo, adet: 4, teslim: null, kaynakRotaRevizyonId: revizyonId, isEmirleri: [adim(1, { tur: 'makine', id: m })],
    }));
    assert.equal((await terminal(emirId, 'baslat')).durum, 200);
    assert.equal((await terminal(emirId, 'sayim', { tur: 'saglam', adet: 4 })).durum, 200);
    await ilkParcaOnay(emirId);
    assert.equal((await terminal(emirId, 'bitir', {})).durum, 200);
    const kok = (await bitenUrun(emirId, true))!;
    const firmaId = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('İptal Alıcı', 'musteri', $1) RETURNING id", [yoneticiId]))!.id;
    const nokta = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) VALUES ('İptal Noktası', 'musteri', 39.97, 32.77, $1) RETURNING id", [firmaId]))!.id;
    const tarih = (await o().sahip.tek<{ g: string }>("SELECT to_char(current_date + 7, 'YYYY-MM-DD') AS g"))!.g;
    const is = isCevabi.parse((await istek('depo', 'POST', `/sevkiyat/bekleyenler/${kok.id}/ise-cevir`, isGovdesi(tarih, nokta))).govde).is;
    // Yola çıkıp havuza dönen işte sevk anı müşterisi yazılmıştır; dönen yük müşterisiz açılır.
    await o().vt.tx((db) => yoldaSonuc(db, is.id, { durum: 'tamamlandi', tarih, not: null }, yoneticiId));
    await o().vt.tx((db) => servis.isDurumuDegistir(db, is.id, { durum: 'havuzda', tarih, not: null }, yoneticiId));
    assert.equal((await bekleyenler()).some((x) => x.uretimEmriId === emirId), false);

    assert.equal((await istek('operator', 'POST', `/sevkiyat/isler/${is.id}/iptal-et`)).durum, 403);
    assert.equal((await istek('depo', 'POST', `/sevkiyat/isler/${is.id}/iptal-et`)).durum, 200);
    const donen = (await bekleyenler()).filter((x) => x.uretimEmriId === emirId);
    assert.deepEqual(donen.map((x) => [x.kaynak, x.adet, x.hazirZamani, x.firmaId]), [['urun', '4.0000', kok.hazirZamani, null]], 'ürün listeye döner');
    const yer = (await o().vt.tx((db) => emirlerinSevkDurumu(db, [emirId]))).get(emirId)!;
    assert.deepEqual([yer.isId, yer.kaldirildi], [null, null], 'emir sevk edilmemiş görünür');
    // Test düzeneği: emri bir sipariş satırına bağlar.
    const siparisId = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id)
       VALUES ('SS-2026-902', 'taslak', $1, current_date, current_date + 30, 20, $2) RETURNING id`, [firmaId, yoneticiId]))!.id;
    const satirId = (await o().sahip.tek<{ id: number }>(
      'INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat) VALUES ($1, 1, $2, 4, 5) RETURNING id', [siparisId, urunNo]))!.id;
    await o().sahip.sorgu('UPDATE uretim_emri SET siparis_satiri_id = $2 WHERE id = $1', [emirId, satirId]);
    assert.deepEqual((await o().vt.tx((db) => siparisinSevkleri(db, siparisId))).map((x) => [x.isId, x.iptal, x.firmaId]), [[is.id, true, firmaId]], '302 a: iptal edilen sevk işaretli kalır');
    const yeniIs = isCevabi.parse((await istek('depo', 'POST', `/sevkiyat/bekleyenler/${donen[0]!.id}/ise-cevir`, isGovdesi(tarih, nokta))).govde).is;
    assert.equal((await bekleyenler()).some((x) => x.uretimEmriId === emirId), false, 'dönen yük yeniden işe çevrilir');
    assert.deepEqual((await o().vt.tx((db) => emirlerinSevkleri(db, [emirId]))).get(emirId)!.map((x) => [x.isId, x.adet]), [[yeniIs.id, '4.0000']]);

    // Fason gönderimi: noktalı firmada iş kendiliğinden açılır; iptalde gönderim listede bekler.
    const f = await fasonFirmaKur(true);
    const e = await fasonluEmir(f.firmaId);
    const g = await fason(e.id, e.fasonIsEmriId, 'fason-gidis', { adet: 2 });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    const fasonIsi = (await o().sahip.tek<{ isId: number }>('SELECT is_id AS "isId" FROM sevkiyat_bekleyen WHERE fason_hareket_id = $1', [g.govde.hareketId]))!.isId;
    assert.equal((await istek('depo', 'POST', `/sevkiyat/isler/${fasonIsi}/iptal-et`)).durum, 200);
    const fasonKaydi = (await bekleyenler()).filter((x) => x.kaynak === 'fason' && x.uretimEmriId === e.id);
    assert.deepEqual(fasonKaydi.map((x) => [x.firmaId, x.adet]), [[f.firmaId, '2.0000']]);

    // Alım: işe çevrilen alım iptalde aynı firma ve günle döner; talebin eşitlemesi dönen kaydı ikinci kez açmaz.
    const talepId = randomUUID();
    await o().sahip.sorgu("INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum) VALUES ($1, 2099, 17, 'Deneme talep', $2, $2, 'siparis_verildi')", [talepId, yoneticiId]);
    const tedarikci = await fasonFirmaKur(true);
    const alimOlayi = { talepId, talepNo: 'T-17', alimlar: [{ firmaId: tedarikci.firmaId, istenenTarih: tarih, tasima: 'biz' as const }], kisiId: yoneticiId };
    await o().vt.tx((db) => servis.alimYansit(db, alimOlayi));
    const alim = (await bekleyenler()).find((x) => x.kaynak === 'alim' && x.talepId === talepId)!;
    const alimGovdesi = { ...isGovdesi(tarih, nokta), tur: 'alim', alisNoktasiId: tedarikci.noktaId, birakisNoktasiId: null };
    const c = await istek<{ is: Is }>('depo', 'POST', `/sevkiyat/bekleyenler/${alim.id}/ise-cevir`, alimGovdesi);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    // 4068: firmanın satırsız alımı işteyken aynı firmanın fason satır alımı ikinci geliş olarak açılmaz (yük zaten işte).
    await o().vt.tx((db) => servis.alimYansit(db, { ...alimOlayi, alimlar: [...alimOlayi.alimlar,
      { firmaId: tedarikci.firmaId, istenenTarih: tarih, tasima: 'biz', siparisSatiriId: 2147483000, isEmriId: e.fasonIsEmriId, uretimEmriId: e.id, malzemeNo: null, adet: '3' }] }));
    assert.equal((await bekleyenler()).some((x) => x.kaynak === 'alim' && x.talepId === talepId), false);
    assert.equal((await istek('depo', 'POST', `/sevkiyat/isler/${isCevabi.parse(c.govde).is.id}/iptal-et`)).durum, 200);
    await o().vt.tx((db) => servis.alimYansit(db, alimOlayi));
    const alimlar = (await bekleyenler()).filter((x) => x.kaynak === 'alim' && x.talepId === talepId);
    assert.deepEqual(alimlar.map((x) => [x.firmaId, x.istenenTarih]), [[tedarikci.firmaId, tarih]]);

    // 4068 (Risk 2 R1): işteki fason alımın sipariş satırı silinip bağı boşalınca kayıt "satırsız eski alım" sayılmaz;
    // aynı firmaya sonra eklenen fason satırın alımı açılır, Tüm işler adayı süzülmez.
    const talep2 = randomUUID();
    await o().sahip.sorgu("INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum) VALUES ($1, 2099, 18, 'Deneme talep', $2, $2, 'siparis_verildi')", [talep2, yoneticiId]);
    const teklif2 = randomUUID();
    await o().sahip.sorgu('INSERT INTO satin_alma_tedarikci (firma_id) VALUES ($1) ON CONFLICT DO NOTHING', [tedarikci.firmaId]);
    await o().sahip.sorgu("INSERT INTO satin_alma_teklif (talep_id, id, tedarikci_adi, firma_id, teklif_tarihi, para_birimi, kur) VALUES ($1, $2, 'Deneme fasoncu', $3, current_date, 'TRY', 1)", [talep2, teklif2, tedarikci.firmaId]);
    await o().sahip.sorgu("INSERT INTO satin_alma_karar (talep_id, mod, teklif_id, karar_tarihi) VALUES ($1, 'tek', $2, current_date)", [talep2, teklif2]);
    await o().sahip.sorgu("INSERT INTO satin_alma_siparis (talep_id, teklif_id, no, siparis_no, siparis_tarihi) VALUES ($1, $2, 'SA-BK-18', 'SA-BK-18', current_date)", [talep2, teklif2]);
    const fasonSatiri = async (sira: number): Promise<number> => {
      const kalem = randomUUID();
      await o().sahip.sorgu("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, miktar, birim) VALUES ($1, $2, $3, 'Deneme işlem', 3, 'adet')", [talep2, kalem, sira]);
      return (await o().sahip.tek<{ id: number }>(
        "INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim) VALUES ($1, $2, $3, 3, 'adet') RETURNING id", [talep2, teklif2, kalem]))!.id;
    };
    const satirA = await fasonSatiri(1);
    const fasonAlimi = (satir: number) => ({ firmaId: tedarikci.firmaId, istenenTarih: tarih, tasima: 'biz' as const, siparisSatiriId: satir, isEmriId: e.fasonIsEmriId, uretimEmriId: e.id, malzemeNo: null, adet: '3' });
    await o().vt.tx((db) => servis.alimYansit(db, { talepId: talep2, talepNo: 'T-18', alimlar: [fasonAlimi(satirA)], kisiId: yoneticiId }));
    const alimA = (await bekleyenler()).find((x) => x.kaynak === 'alim' && x.talepId === talep2)!;
    assert.equal((await istek('depo', 'POST', `/sevkiyat/bekleyenler/${alimA.id}/ise-cevir`, alimGovdesi)).durum, 200);
    await o().sahip.sorgu('DELETE FROM satin_alma_siparis_satiri WHERE id = $1', [satirA]);
    const satirC = await fasonSatiri(2);
    await o().vt.tx((db) => servis.alimYansit(db, { talepId: talep2, talepNo: 'T-18', alimlar: [fasonAlimi(satirC)], kisiId: yoneticiId }));
    const acik = await o().sahip.sorgu<{ satir: number | null }>(
      "SELECT siparis_satiri_id AS satir FROM sevkiyat_bekleyen WHERE kaynak = 'alim' AND talep_id = $1 AND is_id IS NULL AND kaldirildi IS NULL", [talep2]);
    assert.deepEqual(acik.map((x) => x.satir), [satirC], 'bağı boşalan fason kaydı yeni fason satırın alımını engellemez');
    assert.equal((await o().vt.tx((db) => sorgu.talepAlimlari(db))).has(`${talep2}:${String(tedarikci.firmaId)}`), false, 'bağı boşalan fason kaydı eski talep alımı sayılmaz');
  });

  test('261 a: ürün kaydı bölünür, parçalar ayrı işlere gider; müşteri sevk anında kayda yazılır; emrin sevk yeri geride kalan parçadır', async () => {
    const m = await makineKur();
    const { uretimEmriId: emirId } = await o().vt.tx((db) => uretimEmriAc(db, kullanici('planlama_proje'), {
      projeId: denemeProjeId, malzemeNo: urunNo, adet: 5, teslim: null, kaynakRotaRevizyonId: revizyonId, isEmirleri: [adim(1, { tur: 'makine', id: m })],
    }));
    assert.equal((await terminal(emirId, 'baslat')).durum, 200);
    assert.equal((await terminal(emirId, 'sayim', { tur: 'saglam', adet: 5 })).durum, 200);
    await ilkParcaOnay(emirId);
    assert.equal((await terminal(emirId, 'bitir', {})).durum, 200);
    const kok = (await bitenUrun(emirId, true))!;

    for (const [adet, kod] of [['5', 'GECERSIZ'], ['0', 'GECERSIZ']] as const) {
      const c = await istek<{ kod: string }>('depo', 'POST', `/sevkiyat/bekleyenler/${kok.id}/bol`, { adet });
      assert.deepEqual([c.durum, c.govde.kod], [422, kod], adet);
    }
    assert.equal((await istek('operator', 'POST', `/sevkiyat/bekleyenler/${kok.id}/bol`, { adet: '2' })).durum, 403);
    const c = await istek('depo', 'POST', `/sevkiyat/bekleyenler/${kok.id}/bol`, { adet: '2' });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const { yeniId } = bekleyenBolCevabi.parse(c.govde);
    const liste = (await bekleyenler()).filter((x) => x.uretimEmriId === emirId);
    assert.deepEqual(liste.map((x) => [x.id, x.adet, x.hazirZamani]), [[kok.id, '3.0000', kok.hazirZamani], [yeniId, '2.0000', kok.hazirZamani]]);
    const ust = await o().sahip.tek<{ ust: number | null }>('SELECT ust_bekleyen_id AS ust FROM sevkiyat_bekleyen WHERE id = $1', [yeniId]);
    assert.equal(ust?.ust, kok.id);

    const firmaId = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Kısmi Alıcı', 'musteri', $1) RETURNING id", [yoneticiId]))!.id;
    const musteri = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) VALUES ('Kısmi Noktası', 'musteri', 39.98, 32.78, $1) RETURNING id", [firmaId]))!.id;
    const tarih = (await o().sahip.tek<{ g: string }>("SELECT to_char(current_date + 5, 'YYYY-MM-DD') AS g"))!.g;
    const parcaIs = isCevabi.parse((await istek('depo', 'POST', `/sevkiyat/bekleyenler/${yeniId}/ise-cevir`, isGovdesi(tarih, musteri))).govde).is;
    assert.equal((await istek('depo', 'POST', `/sevkiyat/bekleyenler/${yeniId}/bol`, { adet: '1' })).durum, 409, 'işe çevrilen kayıt bölünmez');
    const firmasi = async () => (await o().sahip.tek<{ f: number | null }>('SELECT firma_id AS f FROM sevkiyat_bekleyen WHERE id = $1', [yeniId]))?.f;
    assert.equal(await firmasi(), null, 'sevkten önce müşteri yazılmaz');

    const olaylar: UrunSevkiOlayi[] = [];
    const birak = urunSevkiDinle(async (_db, olay) => { olaylar.push(olay); });
    try {
      assert.equal((await istek('depo', 'POST', `/sevkiyat/isler/${parcaIs.id}/durum`, { durum: 'tamamlandi', tarih, not: null })).durum, 200);
    } finally { birak(); }
    assert.deepEqual(olaylar.map((x) => x.satirlar), [[{ isId: parcaIs.id, uretimEmriId: emirId, adet: '2.0000', firmaId }]]);
    assert.equal(await firmasi(), firmaId, 'teslimde müşteri kayda yazılır');

    const izler = (await o().vt.tx((db) => emirlerinSevkleri(db, [emirId]))).get(emirId)!;
    assert.deepEqual(izler.map((x) => [x.isId, x.adet, x.firmaAdi]), [[parcaIs.id, '2.0000', 'Kısmi Alıcı']]);
    const yer = (await o().vt.tx((db) => emirlerinSevkDurumu(db, [emirId]))).get(emirId)!;
    assert.deepEqual([yer.isId, yer.kaldirildi], [null, null], 'kalan 3 adet listede beklerken emir sevk edilmemiş görünür');
  });

  // ---------- Tüm işler (960) ----------
  async function tekAdimliEmir(): Promise<number> {
    const m = await makineKur();
    const { uretimEmriId } = await o().vt.tx((db) => uretimEmriAc(db, kullanici('planlama_proje'), {
      projeId: denemeProjeId, malzemeNo: urunNo, adet: 10, teslim: null, kaynakRotaRevizyonId: revizyonId, isEmirleri: [adim(1, { tur: 'makine', id: m })],
    }));
    return uretimEmriId;
  }
  async function emriBitir(id: number): Promise<void> {
    assert.equal((await terminal(id, 'baslat')).durum, 200);
    assert.equal((await terminal(id, 'sayim', { tur: 'saglam', adet: 9 })).durum, 200);
    await ilkParcaOnay(id);
    assert.equal((await terminal(id, 'bitir', {})).durum, 200);
  }
  const bugun = async (): Promise<string> => (await o().sahip.tek<{ g: string }>("SELECT to_char(current_date, 'YYYY-MM-DD') AS g"))!.g;
  const tumIsler = async (): Promise<TumIsSatiri[]> => {
    const g = await bugun();
    const c = await istek('planlama_proje', 'GET', `/sevkiyat/tum-isler?baslangic=${g}&bitis=${g}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return tumIslerCevabi.parse(c.govde).satirlar;
  };
  const satir = async (anahtar: string): Promise<TumIsSatiri | undefined> => (await tumIsler()).find((x) => x.anahtar === anahtar);
  const birak = (kim: string, anahtarlar: string[], erkenGerekce: string | null = null, tasima: 'biz' | 'firma' = 'biz') =>
    istek<{ kalemIdleri: number[] }>(kim, 'POST', '/sevkiyat/tum-isler/serbest-birak', { anahtarlar, tasima, erkenGerekce });

  test('960: bitmemiş emir aday; gerekçesiz bırakılmaz (3361), eski bekleyen kalem emir bitince düşer; erken çıkış gerekçe ve sevkiyat.onayla ister', async () => {
    const id = await tekAdimliEmir();
    assert.equal((await satir(`urun:${id}`))?.asama, 'hazir-degil');
    assert.equal((await birak('operator', [`urun:${id}`])).durum, 403, 'serbest bırakma işlemi olmayan bırakamaz');
    assert.equal((await birak('planlama_proje', [`urun:${id}`], 'erken gerekçesi yeterli')).durum, 403, 'erken çıkış sevkiyat.onayla ister');
    assert.equal((await birak('depo', [`urun:${id}`], 'kısa')).durum, 400, 'gerekçe en az 10 karakter');
    const red = await birak('planlama_proje', [`urun:${id}`]);
    assert.equal(red.durum, 409, 'hazır olmayan gerekçesiz bırakılmaz');
    assert.match(JSON.stringify(red.govde), /bütün adımlar bitince/);
    assert.equal((await birak('depo', [`urun:${id}`])).durum, 409, 'erken çıkış yetkisi olan da gerekçesiz bırakamaz');
    assert.equal((await satir(`urun:${id}`))?.asama, 'hazir-degil', 'reddedilen bırakma kalem açmaz');

    // 3361 öncesi gerekçesiz bırakılmış kalem: erken çıkışla açılıp erken izi silinerek kurulur.
    const c = await birak('depo', [`urun:${id}`], 'Eski kayıt kurulumu için');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const [kalemId] = serbestBirakCevabi.parse(c.govde).kalemIdleri;
    await o().sahip.sorgu('UPDATE sevkiyat_bekleyen SET erken_zamani = NULL, erken_kisi_id = NULL, erken_gerekce = NULL WHERE id = $1', [kalemId]);
    const k = await satir(`kalem:${kalemId}`);
    assert.deepEqual([k?.asama, k?.tasima, k?.adet], ['bekliyor', 'biz', null]);
    assert.equal(await satir(`urun:${id}`), undefined, 'kalemi açılan aday listeden çıkar');
    assert.equal((await birak('planlama_proje', [`kalem:${kalemId}`])).durum, 409, 'ikinci kez bırakılmaz');
    assert.equal((await bekleyenler()).some((b) => b.id === kalemId), false, 'hazır olmayan sevkiyata düşmez');

    await emriBitir(id);
    assert.deepEqual([(await satir(`kalem:${kalemId}`))?.asama, (await satir(`kalem:${kalemId}`))?.adet], ['havuzda', '9.0000']);
    assert.equal((await bekleyenler()).filter((b) => b.uretimEmriId === id).length, 1, 'bırakılmış kalem emir bitince tek kayıtla düşer');

    const erken = await tekAdimliEmir();
    const e = await birak('depo', [`urun:${erken}`], 'Müşteri yarım parti istedi');
    assert.equal(e.durum, 200, JSON.stringify(e.govde));
    const ek = await satir(`kalem:${serbestBirakCevabi.parse(e.govde).kalemIdleri[0]}`);
    assert.deepEqual([ek?.asama, ek?.erken?.gerekce], ['havuzda', 'Müşteri yarım parti istedi']);

    // 3925 (Test hat 3): Tüm işler'den bırakılan ürün tetiksiz işte "Tamamlandı olarak kapat" ile depoyu atlamaz (teslim stoğa yazmaz).
    const f = await fasonFirmaKur(true);
    const is = await istek<{ is: Is }>('planlama_proje', 'POST', `/sevkiyat/bekleyenler/${ek!.kalemId!}/ise-cevir`, isGovdesi(await bugun(), f.noktaId!));
    assert.equal(is.durum, 200, JSON.stringify(is.govde));
    const kapat = await istek<{ mesaj: string }>('planlama_proje', 'POST', `/sevkiyat/isler/${isCevabi.parse(is.govde).is.id}/durum`, { durum: 'tamamlandi', tarih: await bugun(), not: null });
    assert.deepEqual([kapat.durum, kapat.govde.mesaj], [422, TESLIM_DEPOSUZ]);
  });

  test('960: fason adımı bırakılınca dönüşüyle açılır; dönüş gidiş depodan çıkmadan hazır değildir', async () => {
    const f = await fasonFirmaKur(true);
    const e = await fasonluEmir(f.firmaId);
    assert.equal((await satir(`fason:${e.fasonIsEmriId}`))?.asama, 'hazir');
    const c = await birak('planlama_proje', [`fason:${e.fasonIsEmriId}`]);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const gidis = (await satir(`kalem:${serbestBirakCevabi.parse(c.govde).kalemIdleri[0]}`))!;
    assert.deepEqual([gidis.kaynak, gidis.yon, gidis.asama, gidis.adet, gidis.isEmriId], ['fason', 'gidis', 'havuzda', '9.0000', e.fasonIsEmriId]);
    const donus = (await satir(gidis.bagliAnahtar!))!;
    assert.deepEqual([donus.kaynak, donus.yon, donus.asama, donus.bagliAnahtar], ['fason-donus', 'gelis', 'bekliyor', gidis.anahtar]);
    assert.equal(await satir(`fason:${e.fasonIsEmriId}`), undefined);

    // Depo çıkışı gidişi emre yazar ve kaleme bağlar; dönüş hazır olur. Yeni iş ya da kalem açılmaz (parçanın yeri stok testinde).
    const g = await bugun();
    const is = await istek<{ is: Is }>('planlama_proje', 'POST', `/sevkiyat/bekleyenler/${gidis.kalemId}/ise-cevir`, isGovdesi(g, f.noktaId!));
    assert.equal(is.durum, 200, JSON.stringify(is.govde));
    // 3925 (Test hat 3): hareketi açılmamış fason gidişi tetiksiz işte "Tamamlandı olarak kapat" ile depoyu atlamaz.
    const kapat = await istek<{ mesaj: string }>('planlama_proje', 'POST', `/sevkiyat/isler/${isCevabi.parse(is.govde).is.id}/durum`, { durum: 'tamamlandi', tarih: g, not: null });
    assert.deepEqual([kapat.durum, kapat.govde.mesaj], [422, TESLIM_DEPOSUZ]);
    assert.equal((await istek('planlama_proje', 'POST', `/sevkiyat/isler/${isCevabi.parse(is.govde).is.id}/tetikle`)).durum, 200);
    const kalemSayisi = async () => (await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM sevkiyat_bekleyen WHERE uretim_emri_id = $1', [e.id]))!.n;
    const once = await kalemSayisi();
    const cikis = await istek('depo', 'POST', `/stok/depo-sevk/${gidis.kalemId}/cikis`);
    assert.equal(cikis.durum, 200, JSON.stringify(cikis.govde));
    const h = await o().sahip.tek<{ adet: number; bagli: boolean }>(
      `SELECT h.adet, b.fason_hareket_id = h.id AS bagli FROM uretim_emirleri_fason_hareketi h JOIN sevkiyat_bekleyen b ON b.id = $1
        WHERE h.is_emri_id = $2 AND h.yon = 'gidis'`, [gidis.kalemId, e.fasonIsEmriId]);
    assert.deepEqual([h?.adet, h?.bagli], [9, true]);
    assert.equal(await kalemSayisi(), once, 'olay yeni kalem açmaz');
    assert.deepEqual([(await satir(gidis.anahtar))?.asama, (await satir(donus.anahtar))?.asama], ['tamamlandi', 'havuzda']);
  });

  // 4315: firmaya fason hizmet siparişi; satın almanın alım olayı satırı emrin fason adımına bağlar. alimlar boşsa satır siparişten çıktı.
  async function fasonSiparisi(firmaId: number, isEmriId: number, uretimEmriId: number): Promise<{ talepId: string; yenile: (satirli: boolean) => Promise<void> }> {
    sayac += 1;
    const talepId = randomUUID();
    const teklif = randomUUID();
    const tarih = await bugun();
    await o().sahip.sorgu("INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum) VALUES ($1, 2098, $2, 'Deneme talep', $3, $3, 'siparis_verildi')", [talepId, sayac, yoneticiId]);
    await o().sahip.sorgu('INSERT INTO satin_alma_tedarikci (firma_id) VALUES ($1) ON CONFLICT DO NOTHING', [firmaId]);
    await o().sahip.sorgu("INSERT INTO satin_alma_teklif (talep_id, id, tedarikci_adi, firma_id, teklif_tarihi, para_birimi, kur) VALUES ($1, $2, 'Deneme fasoncu', $3, current_date, 'TRY', 1)", [talepId, teklif, firmaId]);
    await o().sahip.sorgu("INSERT INTO satin_alma_karar (talep_id, mod, teklif_id, karar_tarihi) VALUES ($1, 'tek', $2, current_date)", [talepId, teklif]);
    await o().sahip.sorgu("INSERT INTO satin_alma_siparis (talep_id, teklif_id, no, siparis_no, siparis_tarihi) VALUES ($1, $2, $3, $3, current_date)", [talepId, teklif, `SA-4315-${sayac}`]);
    const kalem = randomUUID();
    await o().sahip.sorgu("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, miktar, birim) VALUES ($1, $2, 1, 'Deneme işlem', 9, 'adet')", [talepId, kalem]);
    const satirId = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim) VALUES ($1, $2, $3, 9, 'adet') RETURNING id", [talepId, teklif, kalem]))!.id;
    const yenile = (satirli: boolean) => o().vt.tx((db) => servis.alimYansit(db, {
      talepId, talepNo: `T-4315-${sayac}`, kisiId: yoneticiId,
      alimlar: satirli ? [{ firmaId, istenenTarih: tarih, tasima: 'biz', siparisSatiriId: satirId, isEmriId, uretimEmriId, malzemeNo: null, adet: '9' }] : [],
    }));
    await yenile(true);
    return { talepId, yenile };
  }
  interface FasonKalemi { id: number; kaynak: string; hareket: number | null; isId: number | null; gidis: number | null; yer: string | null; firmaId: number | null; adet: string; kaldirildi: boolean }
  const fasonKalemleri = (isEmriId: number): Promise<FasonKalemi[]> => o().sahip.sorgu<FasonKalemi>(
    `SELECT id, kaynak, fason_hareket_id AS hareket, is_id AS "isId", gidis_bekleyen_id AS gidis, son_yazan_yer AS yer, firma_id AS "firmaId", adet::text AS adet,
       kaldirildi IS NOT NULL AS kaldirildi FROM sevkiyat_bekleyen WHERE is_emri_id = $1 ORDER BY id`, [isEmriId]);
  const acikGidisler = async (isEmriId: number) => (await fasonKalemleri(isEmriId)).filter((k) => k.kaynak === 'fason' && !k.kaldirildi);
  const alimKalemi = async (isEmriId: number) => (await fasonKalemleri(isEmriId)).find((k) => k.kaynak === 'alim')!;

  test('4315: fason hizmet siparişi gidişi de açar, dönüş gidişe bağlıdır; aday ve ikinci gidiş yok; gidiş depodan çıkınca dönüş hazır', async () => {
    const f = await fasonFirmaKur(true);
    const e = await fasonluEmir(f.firmaId);
    assert.equal((await satir(`fason:${e.fasonIsEmriId}`))?.asama, 'hazir', 'sipariş öncesi gidiş Tüm işlerde adaydır');
    const sip = await fasonSiparisi(f.firmaId, e.fasonIsEmriId, e.id);
    const [gidis] = await acikGidisler(e.fasonIsEmriId);
    assert.deepEqual([gidis?.yer, gidis?.firmaId, gidis?.adet, gidis?.hareket, gidis?.isId], [null, f.firmaId, '9.0000', null, null], 'siparişteki teslim yöntemi gidişi yazmaz (5416)');
    const alim = await alimKalemi(e.fasonIsEmriId);
    assert.equal(alim.gidis, gidis!.id, 'dönüş gidişe bağlı');
    assert.equal(await satir(`fason:${e.fasonIsEmriId}`), undefined, 'gidiş kalemi varken aday yok (çift gidiş olmaz)');
    assert.equal((await satir(`kalem:${gidis!.id}`))?.asama, 'hazir', 'sırası gelmiş gidiş sevke hazır');
    assert.equal((await satir(`kalem:${gidis!.id}`))?.tasima, null);
    const donus = (await satir(`kalem:${alim.id}`))!;
    assert.deepEqual([donus.asama, donus.ilerleme], ['bekliyor', 'Gidiş henüz depodan çıkmadı']);

    await sip.yenile(true);
    assert.equal((await acikGidisler(e.fasonIsEmriId)).length, 1, 'ikinci olay ikinci gidiş açmaz');

    assert.equal((await birak('planlama_proje', [`kalem:${gidis!.id}`])).durum, 200);
    const g = await bugun();
    const is = await istek<{ is: Is }>('planlama_proje', 'POST', `/sevkiyat/bekleyenler/${gidis!.id}/ise-cevir`, isGovdesi(g, f.noktaId!));
    assert.equal(is.durum, 200, JSON.stringify(is.govde));
    assert.equal((await istek('planlama_proje', 'POST', `/sevkiyat/isler/${isCevabi.parse(is.govde).is.id}/tetikle`)).durum, 200);
    const cikis = await istek('depo', 'POST', `/stok/depo-sevk/${gidis!.id}/cikis`);
    assert.equal(cikis.durum, 200, JSON.stringify(cikis.govde));
    assert.equal((await satir(`kalem:${alim.id}`))?.asama, 'havuzda', 'gidiş çıkınca dönüş hazır');
  });

  test('4315: sırası gelmemiş adımın gidişi bekler; Tüm işlerden dönüşüyle bırakılmış gidiş varsa yenisi açılmaz, alım bağsız kalır', async () => {
    const f = await fasonFirmaKur(true);
    const m1 = await makineKur();
    const { isEmriIdleri } = await o().vt.tx((db) => uretimEmriAc(db, kullanici('planlama_proje'), {
      projeId: denemeProjeId, malzemeNo: urunNo, adet: 10, teslim: null, kaynakRotaRevizyonId: revizyonId,
      isEmirleri: [adim(1, { tur: 'makine', id: m1 }), adim(2, { tur: 'fason', id: f.firmaId })],
    }));
    const isEmriId = isEmriIdleri[1]!;
    const emirId = (await o().sahip.tek<{ id: number }>('SELECT uretim_emri_id AS id FROM uretim_emirleri_is_emri WHERE id = $1', [isEmriId]))!.id;
    await fasonSiparisi(f.firmaId, isEmriId, emirId);
    const [gidis] = await acikGidisler(isEmriId);
    assert.equal(gidis?.adet, '10.0000', 'sıra gelmeden emrin adedi gider');
    assert.equal((await satir(`kalem:${gidis!.id}`))?.asama, 'hazir-degil');

    const e2 = await fasonluEmir(f.firmaId);
    assert.equal((await birak('planlama_proje', [`fason:${e2.fasonIsEmriId}`])).durum, 200);
    await fasonSiparisi(f.firmaId, e2.fasonIsEmriId, e2.id);
    assert.equal((await acikGidisler(e2.fasonIsEmriId)).length, 1, 'bırakılmış gidiş tek kalır');
    assert.equal((await alimKalemi(e2.fasonIsEmriId)).gidis, null, 'gidişin dönüşü varken alım bağlanmaz');
  });

  // 4699: gidiş kalemi üretimden önce emir adediyle açılır; giden, o an üretilendir. Kalan ayrı gidişle gider, siparişin alımı değişmez.
  test('4699: siparişin gidişi üretildiği kadar gider (10 yerine 5), kalan yeniden aday olur; alımın ve siparişin adedi değişmez, ikinci dönüş açılmaz', async () => {
    const f = await fasonFirmaKur(true);
    const m1 = await makineKur();
    const { uretimEmriId: id, isEmriIdleri } = await o().vt.tx((db) => uretimEmriAc(db, kullanici('planlama_proje'), {
      projeId: denemeProjeId, malzemeNo: urunNo, adet: 9, teslim: null, kaynakRotaRevizyonId: revizyonId,
      isEmirleri: [adim(1, { tur: 'makine', id: m1 }), adim(2, { tur: 'fason', id: f.firmaId })],
    }));
    const isEmriId = isEmriIdleri[1]!;
    const sip = await fasonSiparisi(f.firmaId, isEmriId, id);
    const gidis = (await acikGidisler(isEmriId))[0]!;
    assert.equal(gidis.adet, '9.0000', 'gidiş emir adediyle açıldı');
    assert.equal((await terminal(id, 'baslat')).durum, 200);
    assert.equal((await terminal(id, 'sayim', { tur: 'saglam', adet: 5 })).durum, 200);
    await ilkParcaOnay(id);
    assert.deepEqual([(await satir(`kalem:${gidis.id}`))?.asama, (await satir(`kalem:${gidis.id}`))?.adet], ['hazir', '5']);
    const sevkEt = async (kalemId: number): Promise<void> => {
      const is = await istek<{ is: Is }>('planlama_proje', 'POST', `/sevkiyat/bekleyenler/${kalemId}/ise-cevir`, isGovdesi(await bugun(), f.noktaId!));
      assert.equal(is.durum, 200, JSON.stringify(is.govde));
      assert.equal((await istek('planlama_proje', 'POST', `/sevkiyat/isler/${isCevabi.parse(is.govde).is.id}/tetikle`)).durum, 200);
      const c = await istek('depo', 'POST', `/stok/depo-sevk/${kalemId}/cikis`);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    };
    assert.equal((await birak('planlama_proje', [`kalem:${gidis.id}`])).durum, 200);
    await sevkEt(gidis.id);
    const giden = async () => (await o().sahip.sorgu<{ adet: number }>("SELECT adet FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = $1 AND yon = 'gidis' ORDER BY id", [isEmriId])).map((h) => h.adet);
    assert.deepEqual([await giden(), (await fasonKalemleri(isEmriId)).map((k) => [k.kaynak, k.adet])], [[5], [['fason', '5.0000'], ['alim', '9.0000']]]);
    // Gidiş çıkmışken yeni üretilen parça yeniden adaydır; önceki gidiş kilitlemez.
    assert.equal((await terminal(id, 'sayim', { tur: 'saglam', adet: 4 })).durum, 200);
    assert.equal((await satir(`fason:${isEmriId}`))?.asama, 'hazir');
    const c = await birak('planlama_proje', [`fason:${isEmriId}`]);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal((await birak('planlama_proje', [`fason:${isEmriId}`])).durum, 409, 'açık gidiş varken ikincisi açılmaz');
    await sevkEt(serbestBirakCevabi.parse(c.govde).kalemIdleri[0]!);
    assert.deepEqual(await giden(), [5, 4]);
    assert.deepEqual((await fasonKalemleri(isEmriId)).filter((k) => k.kaynak !== 'fason').map((k) => [k.kaynak, k.adet]), [['alim', '9.0000']], 'dönüş beklenen giden toplamı');
    const siparis = await o().sahip.tek<{ m: string }>('SELECT miktar::text AS m FROM satin_alma_siparis_satiri WHERE talep_id = $1', [sip.talepId]);
    assert.equal(Number(siparis!.m), 9, 'sipariş satırına dokunulmaz');
  });

  for (const noktali of [true, false]) {
    test(`4315: gidiş Dış operasyonlardan yazılınca alımın gidişi kalkar, tek gidiş kalır, alım beklemez (${noktali ? 'noktalı' : 'noktasız'} firma)`, async () => {
      const f = await fasonFirmaKur(noktali);
      const e = await fasonluEmir(f.firmaId);
      await fasonSiparisi(f.firmaId, e.fasonIsEmriId, e.id);
      assert.equal((await fason(e.id, e.fasonIsEmriId, 'fason-gidis', { adet: 9 })).durum, 200);
      const gidisler = await acikGidisler(e.fasonIsEmriId);
      assert.equal(gidisler.length, 1, JSON.stringify(gidisler));
      assert.notEqual(gidisler[0]!.hareket, null, 'kalan gidiş hareketlidir');
      assert.equal((await alimKalemi(e.fasonIsEmriId)).gidis, null, 'alım gidişi beklemez');
    });
  }

  test('4315: sipariş satırı kalkınca alımın açtığı gidiş kalkar; işe çevrilmiş gidişe dokunulmaz', async () => {
    const f = await fasonFirmaKur(true);
    const e = await fasonluEmir(f.firmaId);
    const sip = await fasonSiparisi(f.firmaId, e.fasonIsEmriId, e.id);
    await sip.yenile(false);
    assert.deepEqual((await fasonKalemleri(e.fasonIsEmriId)).map((k) => [k.kaynak, k.kaldirildi, k.gidis]), [['fason', true, null], ['alim', true, null]]);
    assert.equal((await satir(`fason:${e.fasonIsEmriId}`))?.asama, 'hazir', 'gidiş yeniden Tüm işlerde aday');

    const e2 = await fasonluEmir(f.firmaId);
    const sip2 = await fasonSiparisi(f.firmaId, e2.fasonIsEmriId, e2.id);
    const [gidis] = await acikGidisler(e2.fasonIsEmriId);
    assert.equal((await istek('planlama_proje', 'POST', `/sevkiyat/bekleyenler/${gidis!.id}/ise-cevir`, isGovdesi(await bugun(), f.noktaId!))).durum, 200);
    await sip2.yenile(false);
    const sonra = (await fasonKalemleri(e2.fasonIsEmriId)).find((k) => k.id === gidis!.id)!;
    assert.deepEqual([sonra.kaldirildi, sonra.isId !== null], [false, true]);
  });

  test('4315: firmasız fason adımında gidiş siparişin firmasıyla açılır; gidecek parça kalmamış ve fason olmayan adımda gidiş açılmaz', async () => {
    const f = await fasonFirmaKur(true);
    const m2 = await makineKur();
    const { uretimEmriId: emirId, isEmriIdleri } = await o().vt.tx((db) => uretimEmriAc(db, kullanici('planlama_proje'), {
      projeId: denemeProjeId, malzemeNo: urunNo, adet: 10, teslim: null, kaynakRotaRevizyonId: revizyonId,
      isEmirleri: [{ ...adim(1, null), fasonFirmasiz: true, ayarSuresiDk: null, birimSureDk: null, terminGun: 4 }, adim(2, { tur: 'makine', id: m2 })],
    }));
    await fasonSiparisi(f.firmaId, isEmriIdleri[0]!, emirId);
    const [gidis] = await acikGidisler(isEmriIdleri[0]!);
    assert.deepEqual([gidis?.firmaId, gidis?.adet], [f.firmaId, '10.0000']);

    const e = await fasonluEmir(f.firmaId);
    assert.equal((await fason(e.id, e.fasonIsEmriId, 'fason-gidis', { adet: 9 })).durum, 200);
    await fasonSiparisi(f.firmaId, e.fasonIsEmriId, e.id);
    assert.equal((await acikGidisler(e.fasonIsEmriId)).filter((k) => k.hareket === null).length, 0, 'gidecek parça yok');
    assert.equal((await alimKalemi(e.fasonIsEmriId)).gidis, null);

    await fasonSiparisi(f.firmaId, isEmriIdleri[1]!, emirId);
    assert.equal((await acikGidisler(isEmriIdleri[1]!)).length, 0, 'fason olmayan adımda gidiş yok');
  });

  test('4315: kısmen gönderilmiş adımda kalan için gidiş açılır, alım ona bağlanmaz ve bekleme listesinde kalır', async () => {
    const f = await fasonFirmaKur(true);
    const e = await fasonluEmir(f.firmaId);
    assert.equal((await fason(e.id, e.fasonIsEmriId, 'fason-gidis', { adet: 2 })).durum, 200);
    const sip = await fasonSiparisi(f.firmaId, e.fasonIsEmriId, e.id);
    const kalan = (await acikGidisler(e.fasonIsEmriId)).filter((k) => k.hareket === null);
    assert.deepEqual(kalan.map((k) => [k.yer, k.adet]), [[null, '7.0000']]);
    assert.equal((await alimKalemi(e.fasonIsEmriId)).gidis, null, 'gönderilmiş parçanın dönüşü beklemez');
    assert.equal((await bekleyenler()).some((x) => x.kaynak === 'alim' && x.talepId === sip.talepId), true);
  });

  test('4037: dönüş gönderilmiş işsiz gidiş kalemini kapatır, gönderilmemiş bırakılanı tutar; tamamlanan adımın işsiz kalemleri kapanır; işteki kalem uyarıyla kalır', async () => {
    const acik = async (isEmriId: number) => (await o().sahip.sorgu<{ hareket: number | null; kaynak: string }>(
      `SELECT fason_hareket_id AS hareket, kaynak FROM sevkiyat_bekleyen WHERE is_emri_id = $1 AND kaldirildi IS NULL ORDER BY id`, [isEmriId]));
    const noktasiz = await fasonFirmaKur(false);
    const e = await fasonluEmir(noktasiz.firmaId);
    // Tüm işlerden bırakılan (henüz gönderilmemiş) kalem ve dönüş kalemi dönüşle kapanmaz.
    assert.equal((await birak('planlama_proje', [`fason:${e.fasonIsEmriId}`])).durum, 200);
    const g1 = await fason(e.id, e.fasonIsEmriId, 'fason-gidis', { adet: 4 });
    assert.equal(g1.durum, 200, JSON.stringify(g1.govde));
    assert.equal((await bekleyenler()).filter((b) => b.kaynak === 'fason' && b.uretimEmriId === e.id).length, 2, 'gönderim listede');
    await donus(e.id, e.fasonIsEmriId, 4, 0);
    assert.deepEqual((await acik(e.fasonIsEmriId)).map((x) => [x.kaynak, x.hareket]), [['fason', null], ['fason-donus', null]], 'dönen gönderimin kalemi kapandı');
    assert.equal((await bekleyenler()).filter((b) => b.kaynak === 'fason' && b.uretimEmriId === e.id).length, 1, 'Günlük sevkiyatta yalnız gönderilmemiş kalem kalır');
    const g2 = await fason(e.id, e.fasonIsEmriId, 'fason-gidis', { adet: 5 });
    assert.equal(g2.durum, 200, JSON.stringify(g2.govde));
    assert.ok((await acik(e.fasonIsEmriId)).some((x) => x.hareket === g2.govde.hareketId), 'dönüşten sonra yazılan gönderim açık');
    await donus(e.id, e.fasonIsEmriId, 5, 0);
    assert.equal((await acik(e.fasonIsEmriId)).some((x) => x.hareket !== null), false);
    assert.equal((await fason(e.id, e.fasonIsEmriId, 'fason-tamamla')).durum, 200);
    assert.deepEqual(await acik(e.fasonIsEmriId), [], 'tamamlanan adımın işsiz kalemleri kapandı');
    const kaldiran = await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM sevkiyat_bekleyen WHERE is_emri_id = $1 AND kaldiran_kisi_id IS NULL', [e.fasonIsEmriId]);
    assert.equal(kaldiran?.n, 0, 'kapatan kişi yazılır');

    // Noktalı firmada gönderim işe bağlıdır: dönüş kalemi kapatmaz; iş tamamlanırken uyarı döner.
    const noktali = await fasonFirmaKur(true);
    const e2 = await fasonluEmir(noktali.firmaId);
    const g3 = await fason(e2.id, e2.fasonIsEmriId, 'fason-gidis', { adet: 5 });
    const isId = (await o().sahip.tek<{ isId: number }>('SELECT is_id AS "isId" FROM sevkiyat_bekleyen WHERE fason_hareket_id = $1', [g3.govde.hareketId]))!.isId;
    const tamamla = () => istek<{ uyarilar?: string[] }>('depo', 'POST', `/sevkiyat/isler/${isId}/durum`, { durum: 'tamamlandi', tarih: '2026-01-02', not: null });
    const geriAl = () => istek('depo', 'POST', `/sevkiyat/isler/${isId}/durum`, { durum: 'havuzda', tarih: '2026-01-02', not: null });
    const yansiyan: [number[], boolean][] = [], dinlemeyiBirak = fasonSevkiDinle(async (_db, olay) => { yansiyan.push([[...olay.fasonHareketIdleri], olay.teslim]); });
    const once = await tamamla();
    assert.equal(once.durum, 200, JSON.stringify(once.govde));
    assert.equal(once.govde.uyarilar, undefined, 'dönüş yokken uyarı yok');
    assert.equal((await geriAl()).durum, 200);
    dinlemeyiBirak();
    assert.deepEqual(yansiyan, [[[g3.govde.hareketId], true], [[g3.govde.hareketId], false]], '5104 K19: sonuç geri alınınca fasona teslim de geri alınır');
    await donus(e2.id, e2.fasonIsEmriId, 5, 0);
    assert.equal((await acik(e2.fasonIsEmriId)).length, 1, 'işteki kalem açık kalır');
    const sonra = await tamamla();
    assert.equal(sonra.durum, 200, JSON.stringify(sonra.govde));
    const emirNo = (await o().vt.tx((db) => emirNolari(db, [e2.id]))).get(e2.id) ?? null;
    assert.ok(emirNo);
    assert.deepEqual(sonra.govde.uyarilar, [fasonDonmusUyarisi(emirNo)]);
    // Dönüşten sonra yazılan gönderimin işi uyarı almaz (dönen parça ondan değildir).
    const g4 = await fason(e2.id, e2.fasonIsEmriId, 'fason-gidis', { adet: 4 });
    assert.equal(g4.durum, 200, JSON.stringify(g4.govde));
    const is4 = (await o().sahip.tek<{ isId: number }>('SELECT is_id AS "isId" FROM sevkiyat_bekleyen WHERE fason_hareket_id = $1', [g4.govde.hareketId]))!.isId;
    const sonraki = await istek<{ uyarilar?: string[] }>('depo', 'POST', `/sevkiyat/isler/${is4}/durum`, { durum: 'tamamlandi', tarih: '2026-01-02', not: null });
    assert.equal(sonraki.durum, 200, JSON.stringify(sonraki.govde));
    assert.equal(sonraki.govde.uyarilar, undefined, 'sonraki gönderimin işi uyarısız');
  });

  test('960: elle dönüşlü iş; tetik depoya düşürür, depo çıkışı dönüşü hazırlar, kısmi kabul kalemi açık tutar; depo yapınca geri alınmaz', async () => {
    const f = await fasonFirmaKur(true);
    const g = await bugun();
    const ac = await istek<{ kalemIdleri: number[] }>('planlama_proje', 'POST', '/sevkiyat/tum-isler/elle', {
      tur: 'tamir', yon: 'gidis', firmaId: f.firmaId, malzemeNo: null, adet: '5', istenenTarih: g, aciklama: 'Fikstür tamiri', tasima: 'biz', donusTarihi: g,
    });
    assert.equal(ac.durum, 200, JSON.stringify(ac.govde));
    const [gidisId, donusId] = ac.govde.kalemIdleri as [number, number];
    assert.equal((await istek('planlama_proje', 'POST', '/sevkiyat/tum-isler/elle', {
      tur: 'iade', yon: 'gidis', firmaId: f.firmaId, malzemeNo: null, adet: '1', istenenTarih: g, aciklama: 'İade', tasima: 'biz', donusTarihi: g,
    })).durum, 400, 'iade dönüşsüzdür');

    const is = await istek<{ is: Is }>('planlama_proje', 'POST', `/sevkiyat/bekleyenler/${gidisId}/ise-cevir`, isGovdesi(g, f.noktaId!));
    assert.equal(is.durum, 200, JSON.stringify(is.govde));
    const isId = isCevabi.parse(is.govde).is.id;
    assert.equal((await satir(`kalem:${gidisId}`))?.asama, 'havuzda');
    const tetik = (yol: string) => istek('planlama_proje', 'POST', `/sevkiyat/isler/${isId}/${yol}`);
    assert.equal((await tetik('tetigi-geri-al')).durum, 422, 'tetiklenmemiş iş geri alınmaz');
    assert.equal((await tetik('tetikle')).durum, 200);
    assert.equal((await satir(`kalem:${gidisId}`))?.asama, 'depoda');
    assert.equal((await tetik('tetikle')).durum, 422, 'ikinci tetik yok');
    assert.equal((await istek('planlama_proje', 'POST', `/sevkiyat/kalemler/${gidisId}/tasima`, { tasima: 'firma' })).durum, 422, 'depodaki kalemin taşıması değişmez');
    assert.equal((await tetik('tetigi-geri-al')).durum, 200);
    assert.equal((await satir(`kalem:${gidisId}`))?.asama, 'havuzda');
    assert.equal((await tetik('tetikle')).durum, 200);

    assert.ok((await o().vt.tx((db) => depoBekleyenleri(db))).some((d) => d.kalemId === gidisId && d.is === 'cikis'));
    await assert.rejects(o().vt.tx((db) => depoKabuluYaz(db, yoneticiId, gidisId, '5')), (h: UygulamaHatasi) => h.kod === 'CAKISMA');
    // 3925: tetiklenmiş işte teslim depo çıkışından önce yazılmaz.
    const erkenTeslim = await istek<{ mesaj: string }>('planlama_proje', 'POST', `/sevkiyat/isler/${isId}/durum`, { durum: 'tamamlandi', tarih: g, not: null });
    assert.deepEqual([erkenTeslim.durum, erkenTeslim.govde.mesaj], [422, TESLIM_CIKISSIZ]);
    await o().vt.tx((db) => depoCikisiYaz(db, yoneticiId, gidisId));
    assert.equal((await satir(`kalem:${gidisId}`))?.asama, 'tamamlandi');
    assert.equal((await tetik('tetigi-geri-al')).durum, 422, 'depo yaptıktan sonra geri alınmaz');

    assert.equal((await satir(`kalem:${donusId}`))?.asama, 'havuzda', 'gidiş çıkınca dönüş hazır');
    const t = await istek('planlama_proje', 'POST', `/sevkiyat/kalemler/${donusId}/tasima`, { tasima: 'firma' });
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
    assert.deepEqual([kalemCevabi.parse(t.govde).satir.asama, kalemCevabi.parse(t.govde).satir.sonYazan?.yer], ['depoda', 'sevkiyat']);
    assert.equal(await o().vt.tx((db) => depoKabuluYaz(db, yoneticiId, donusId, '2', 900001)), false, 'kısmi kabulde kalem açık');
    assert.deepEqual([(await satir(`kalem:${donusId}`))?.asama, (await satir(`kalem:${donusId}`))?.depo?.kabulAdet], ['depoda', '2.0000']);
    assert.equal(await o().vt.tx((db) => depoKabuluYaz(db, yoneticiId, donusId, '3', 900002)), true);
    assert.equal((await satir(`kalem:${donusId}`))?.asama, 'tamamlandi');

    // B-4 (1405 a): düzeltilen satırın kabulü düşer, kalem depoda yeniden bekler; ikinci geri alma ve kaydı olmayan satır bir şey değiştirmez.
    assert.deepEqual(await o().vt.tx((db) => depoKabulunuGeriAl(db, yoneticiId, [900002, 900999])), [donusId]);
    assert.deepEqual([(await satir(`kalem:${donusId}`))?.asama, (await satir(`kalem:${donusId}`))?.depo?.kabulAdet], ['depoda', '2.0000']);
    assert.deepEqual(await o().vt.tx((db) => depoKabulunuGeriAl(db, yoneticiId, [900002])), [], 'geri alınmış kayıt ikinci kez düşmez');
    assert.ok((await o().vt.tx((db) => depoBekleyenleri(db))).some((d) => d.kalemId === donusId && d.is === 'kabul'), 'kalem yeniden kabul bekler');
    assert.equal(await o().vt.tx((db) => depoKabuluYaz(db, yoneticiId, donusId, '3', 900003)), true, 'yeniden kabul kalemi kapatır');
    assert.deepEqual(await o().vt.tx((db) => depoKabulunuGeriAl(db, yoneticiId, [900001, 900003])), [donusId]);
    const bos = await satir(`kalem:${donusId}`);
    assert.deepEqual([bos?.asama, bos?.depo], ['depoda', null], 'bütün kabul geri alınınca adet boş');
    const kayit = await o().vt.sorgu<{ geri: boolean }>('SELECT geri_alindi IS NOT NULL AS geri FROM sevkiyat_kabul WHERE bekleyen_id = $1 ORDER BY mal_kabul_satiri_id', [donusId]);
    assert.deepEqual(kayit.map((x) => x.geri), [true, true, true]);
    // 3925: gidiş depodan çıktıktan sonra teslim yazılır.
    assert.equal((await istek('planlama_proje', 'POST', `/sevkiyat/isler/${isId}/durum`, { durum: 'tamamlandi', tarih: g, not: null })).durum, 200);
  });

  test('3348 a: plan onayı yola çıkan işin kalemlerini depoya düşürür; kalemsiz ve tetiklenmiş iş atlanır; onay kalkınca depo yapmadıysa tetik kalkar', async () => {
    const f = await fasonFirmaKur(true);
    const g = await bugun();
    const ac = await istek<{ kalemIdleri: number[] }>('planlama_proje', 'POST', '/sevkiyat/tum-isler/elle', {
      tur: 'tamir', yon: 'gidis', firmaId: f.firmaId, malzemeNo: null, adet: '2', istenenTarih: g, aciklama: 'Onay tetiği', tasima: 'biz', donusTarihi: null,
    });
    assert.equal(ac.durum, 200, JSON.stringify(ac.govde));
    const [kalemId] = ac.govde.kalemIdleri as [number];
    const is = await istek<{ is: Is }>('planlama_proje', 'POST', `/sevkiyat/bekleyenler/${kalemId}/ise-cevir`, isGovdesi(g, f.noktaId!));
    assert.equal(is.durum, 200, JSON.stringify(is.govde));
    const isId = isCevabi.parse(is.govde).is.id;
    const kalemsiz = isCevabi.parse((await istek('planlama_proje', 'POST', '/sevkiyat/isler/ekle', isGovdesi(g, f.noktaId!))).govde).is.id;

    // Test T1, T3: firma taşımalı kalemi olan iş ve iptal edilmiş iş tetiklenmez.
    await o().sahip.sorgu("UPDATE sevkiyat_bekleyen SET tasima = 'firma' WHERE id = $1", [kalemId]);
    assert.deepEqual(await o().vt.tx((db) => onaydaTetikle(db, yoneticiId, [isId])), [], 'firma taşımalı kalem tetiklenmez');
    await o().sahip.sorgu("UPDATE sevkiyat_bekleyen SET tasima = 'biz' WHERE id = $1", [kalemId]);
    await o().sahip.sorgu('UPDATE sevkiyat_isi SET iptal_edildi = now() WHERE id = $1', [isId]);
    assert.deepEqual(await o().vt.tx((db) => onaydaTetikle(db, yoneticiId, [isId])), [], 'iptal iş tetiklenmez');
    await o().sahip.sorgu('UPDATE sevkiyat_isi SET iptal_edildi = NULL WHERE id = $1', [isId]);
    assert.deepEqual(await o().vt.tx((db) => onaydaTetikle(db, yoneticiId, [isId, kalemsiz])), [isId], 'kalemsiz iş tetiklenmez');
    assert.equal((await satir(`kalem:${kalemId}`))?.asama, 'depoda');
    assert.deepEqual(await o().vt.tx((db) => onaydaTetikle(db, yoneticiId, [isId])), [], 'tetiklenmiş iş ikinci kez tetiklenmez');

    await o().vt.tx((db) => onayKalkincaTetikGeriAl(db, [isId, kalemsiz]));
    assert.equal((await satir(`kalem:${kalemId}`))?.asama, 'havuzda', 'depo yapmadıysa tetik kalkar');

    await o().vt.tx((db) => onaydaTetikle(db, yoneticiId, [isId]));
    await o().vt.tx((db) => depoCikisiYaz(db, yoneticiId, kalemId));
    await o().vt.tx((db) => onayKalkincaTetikGeriAl(db, [isId]));
    assert.equal((await satir(`kalem:${kalemId}`))?.asama, 'tamamlandi', 'depo yaptıysa kalem depoda kalır');
  });

  test('3348 a: irsaliye no durak başına yazılır, sürümü artırır; eski sürüm ve iptal edilmiş iş reddedilir', async () => {
    const f = await fasonFirmaKur(true);
    const g = await bugun();
    const is = isCevabi.parse((await istek('planlama_proje', 'POST', '/sevkiyat/isler/ekle', isGovdesi(g, f.noktaId!))).govde).is;
    const yaz = (surum: number, belgeNo: string | null) => istek<{ is: Is }>('planlama_proje', 'POST', `/sevkiyat/isler/${is.id}/belge-no`, { belgeNo, surum });
    const c = await yaz(is.surum, 'IRS-0001');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const yazilan = isCevabi.parse(c.govde).is;
    assert.equal(yazilan.belgeNo, 'IRS-0001');
    assert.equal(yazilan.surum, is.surum + 1);
    assert.equal((await yaz(is.surum, 'IRS-0002')).durum, 409, 'eski sürüm reddedilir');
    const bos = await yaz(yazilan.surum, '  ');
    assert.equal(bos.durum, 200, JSON.stringify(bos.govde));
    assert.equal(isCevabi.parse(bos.govde).is.belgeNo, null, 'boş metin numarayı siler');
    // 3348-1 a: onaylı plandaki (yoldaki) işe irsaliye no yazılır; öteki alanlar veritabanında kilitli kalır.
    await o().sahip.sorgu("UPDATE sevkiyat_isi SET durum = 'yolda' WHERE id = $1", [is.id]);
    const yolda = await yaz(yazilan.surum + 1, 'IRS-0004');
    assert.equal(yolda.durum, 200, JSON.stringify(yolda.govde));
    assert.equal(isCevabi.parse(yolda.govde).is.belgeNo, 'IRS-0004');
    await assert.rejects(o().sahip.sorgu("UPDATE sevkiyat_isi SET aciklama = 'degisti' WHERE id = $1", [is.id]), /sevkiyat_onayli_plandaki_is_degismez|değiştirilemez/);
    await o().sahip.sorgu("UPDATE sevkiyat_isi SET durum = 'havuzda' WHERE id = $1", [is.id]);
    // Test T2: tamamlanmış işin irsaliye numarası servisçe reddedilir (veritabanı kuralından önce, okunur iletiyle).
    await o().sahip.sorgu("UPDATE sevkiyat_isi SET durum = 'tamamlandi' WHERE id = $1", [is.id]);
    const biten = await yaz(yazilan.surum + 2, 'IRS-0005');
    assert.equal(biten.durum, 422);
    assert.match(JSON.stringify(biten.govde), /Tamamlanmış işin irsaliye/);
    await o().sahip.sorgu("UPDATE sevkiyat_isi SET durum = 'havuzda' WHERE id = $1", [is.id]);
    assert.equal((await istek('planlama_proje', 'POST', `/sevkiyat/isler/${is.id}/iptal-et`)).durum, 200);
    assert.equal((await yaz(yazilan.surum + 2, 'IRS-0003')).durum, 404);
  });

  test('1075 a: kapanışın sevkiyat maddesi sağlam adet kadar depo çıkışında tamam; kısmi çıkış ve geri alınan çıkış eksik; bitmemiş ve tanınmayan emir null', async () => {
    const id = await tekAdimliEmir();
    const durum = () => o().vt.tx((db) => kapanisSevkiyatDurumu(db, id));
    assert.equal(await durum(), null, 'bitmemiş emir bilinmiyor');
    assert.equal(await o().vt.tx((db) => kapanisSevkiyatDurumu(db, 2147483647)), null);
    await emriBitir(id);
    assert.deepEqual(await durum(), { durum: 'eksik', ayrinti: '0 / 9 depodan çıktı' }, 'emir 10, sağlam 9: hedef 9');

    const c = await birak('planlama_proje', [`urun:${id}`], null, 'firma');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const [kokId] = serbestBirakCevabi.parse(c.govde).kalemIdleri as [number];
    const b = await istek('depo', 'POST', `/sevkiyat/bekleyenler/${kokId}/bol`, { adet: '4' });
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    const { yeniId } = bekleyenBolCevabi.parse(b.govde);
    assert.deepEqual(await durum(), { durum: 'eksik', ayrinti: '0 / 9 depodan çıktı' }, 'serbest bırakma çıkış değildir');
    await o().vt.tx((db) => depoCikisiYaz(db, yoneticiId, yeniId));
    assert.deepEqual(await durum(), { durum: 'eksik', ayrinti: '4 / 9 depodan çıktı' });
    await o().vt.tx((db) => depoCikisiYaz(db, yoneticiId, kokId));
    assert.deepEqual(await durum(), { durum: 'tamam', ayrinti: '9 / 9 depodan çıktı' });
    await o().vt.tx((db) => depoCikisiniGeriAl(db, kokId));
    assert.deepEqual(await durum(), { durum: 'eksik', ayrinti: '4 / 9 depodan çıktı' }, 'geri alınan çıkış sayılmaz');
  });

  test('4316 plana al (Risk D3 m1): ürün anahtarının kök kalemi firma taşımalıysa 422, kalem ve iş değişmez', async () => {
    const id = await tekAdimliEmir();
    await emriBitir(id);
    const c = await birak('planlama_proje', [`urun:${id}`], null, 'firma');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const [kokId] = serbestBirakCevabi.parse(c.govde).kalemIdleri as [number];
    const yazan = { kisiId: kullanici('planlama_proje').id, yetkili: () => true };
    await assert.rejects(o().vt.tx((db) => planaAl(db, yazan, { anahtarlar: [`urun:${id}`], tarih: '2099-03-02', erkenGerekce: null }, '2099-03-01')),
      (h: unknown) => h instanceof UygulamaHatasi && h.message === FIRMA_TASIYOR);
    assert.deepEqual(await o().sahip.tek("SELECT tasima, is_id AS \"isId\" FROM sevkiyat_bekleyen WHERE id = $1", [kokId]), { tasima: 'firma', isId: null });
    const sayi = await o().sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM sevkiyat_isi WHERE tarih = '2099-03-02'");
    assert.equal(sayi!.n, 0);
  });

  test('4316 plana al K2 erken çıkış (Test D3): hazır olmayan kalem onayla yetkisizken 403, gerekçesiz 409 ve hiçbir şey yazılmaz; onayla ve gerekçeyle geçer, gerekçe izde', async () => {
    const id = await tekAdimliEmir();
    const T = '2099-03-09', B = '2099-03-08';
    const kisiId = kullanici('planlama_proje').id;
    const al = (yetkili: (i: string) => boolean, erkenGerekce: string | null) =>
      o().vt.tx((db) => planaAl(db, { kisiId, yetkili }, { anahtarlar: [`urun:${id}`], tarih: T, erkenGerekce }, B));
    const yazilmadi = async () => {
      assert.equal((await o().sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM sevkiyat_bekleyen WHERE kaynak = 'urun' AND uretim_emri_id = $1", [id]))!.n, 0);
      assert.equal((await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM sevkiyat_isi WHERE tarih = $1', [T]))!.n, 0);
    };
    await assert.rejects(al((i) => i !== 'sevkiyat.onayla', 'ORN erken gerekçe'), (h: unknown) => h instanceof UygulamaHatasi && h.kod === 'YETKI_YOK');
    await yazilmadi();
    await assert.rejects(al(() => true, null), (h: unknown) => h instanceof UygulamaHatasi && h.kod === 'CAKISMA');
    await yazilmadi();
    const c = await al(() => true, 'ORN erken gerekçe');
    assert.equal(c.isIdleri.length + c.noktasiz.length, 1);
    const k = (await o().sahip.tek<{ gerekce: string | null; kisi: number | null; tasima: string | null }>(
      "SELECT erken_gerekce AS gerekce, erken_kisi_id AS kisi, tasima FROM sevkiyat_bekleyen WHERE kaynak = 'urun' AND uretim_emri_id = $1", [id]))!;
    assert.deepEqual(k, { gerekce: 'ORN erken gerekçe', kisi: kisiId, tasima: 'biz' });
  });

  test('kısıt: ürün kaydı emirsiz yazılamaz, aynı emrin kök kaydı iki kez yazılamaz, bölünen parça yalnız üründe', async () => {
    await assert.rejects(o().sahip.sorgu("INSERT INTO sevkiyat_bekleyen (kaynak, yon, adet) VALUES ('urun', 'gidis', 1)"), (h: { constraint?: string }) => h.constraint === 'sevkiyat_bekleyen_kaynak_alanlari');
    const emir = (await o().sahip.tek<{ id: number }>("SELECT uretim_emri_id AS id FROM sevkiyat_bekleyen WHERE kaynak = 'urun' LIMIT 1"))!;
    await assert.rejects(o().sahip.sorgu("INSERT INTO sevkiyat_bekleyen (kaynak, yon, uretim_emri_id, adet) VALUES ('urun', 'gidis', $1, 1)", [emir.id]),
      (h: { constraint?: string }) => h.constraint === 'sevkiyat_bekleyen_urun_tek');
    const kok = (await o().sahip.tek<{ id: number }>("SELECT id FROM sevkiyat_bekleyen WHERE kaynak = 'urun' AND uretim_emri_id = $1 AND ust_bekleyen_id IS NULL", [emir.id]))!;
    await o().sahip.sorgu("INSERT INTO sevkiyat_bekleyen (kaynak, yon, uretim_emri_id, adet, ust_bekleyen_id) VALUES ('urun', 'gidis', $1, 1, $2)", [emir.id, kok.id]);
    await assert.rejects(o().sahip.sorgu("INSERT INTO sevkiyat_bekleyen (kaynak, yon, talep_id, ust_bekleyen_id) VALUES ('alim', 'gelis', gen_random_uuid(), $1)", [kok.id]),
      (h: { constraint?: string }) => h.constraint === 'sevkiyat_bekleyen_bolme_urunde');
  });
});
