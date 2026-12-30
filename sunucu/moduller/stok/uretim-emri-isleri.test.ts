import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { uretimEmriAc } from '../uretim-emirleri/disari.ts';
import type { IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import * as servis from './servis.ts';
import { emirAcildiYansit } from './servis.ts';
import type { EmirDetayiCevabi, EmirMalzemeHazirlaCevabi, IslerCevabi, TeslimCevabi, UretimEmriIsleriCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { Kullanici } from '#paylasilan/kullanici.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';

// 4655 D1 (karar 4655 sürüm 3 a): Stok Merkezi > Üretim emri işleri okuması. Emir satırı, operasyonları, ilk adımın malzemesi ve eylemi Depo
// işleriyle aynı kayıttan. Veriler uydurmadır.
const PAROLA = 'dogru-parola-1';
const ROL_ISLEMLERI: Record<string, string[]> = { depo: ['sayfa.stok', 'stok.giris', 'stok.cikis', 'stok.transfer', 'stok.istek', 'stok.toplama'], operator: ['stok.istek'], sevkiyat: ['stok.transfer'] };

describe('4655 D1 stok: üretim emri işleri (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  let projeId = 0;
  let sira = 0;
  // Emrin kaynak rotası gerçek bir revizyondur; ürün başına bir kez, iptal durumunda açılır.
  const revizyonlar = new Map<number, number>();
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };

  async function istek<T = unknown>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<{ durum: number; govde: T }> {
    const baslik = { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: baslik, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  async function giris(ad: string): Promise<void> {
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
  }
  async function kisiEkle(ad: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [ad]);
    const yonetici = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    kisiler.set(ad, await o().vt.tx(async (db) => {
      const y = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      await rolAta(db, kisiler.get('yonetici')!, y, rol!.id);
      await rolAl(db, kisiler.get('yonetici')!, y, yonetici!.id);
      return y;
    }));
    await giris(ad);
  }
  async function kart(tur: 'hammadde' | 'yarimamul' | 'mamul' | 'ticari_mal' | 'sarf' | 'demirbas'): Promise<number> {
    sira += 1;
    await o().sahip.sorgu('INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ($1, 0) ON CONFLICT (onek) DO NOTHING', ['BIS-DNM-']);
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'BIS-DNM-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`bis-dnm-${sira}`, tur, sira, JSON.stringify({ id: `bis-dnm-${sira}`, com: { ad: `İstek deneme ${sira}`, birim: 'kg' } }), kisiler.get('yonetici')],
    ))!.no;
  }
  async function istasyon(): Promise<{ id: number; makine: number }> {
    sira += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`BIM${sira}`, 'Deneme Merkezi']);
    const ist = await o().sahip.tek<{ id: number }>('INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ($1, $2, $3, true) RETURNING id', [`BIS${sira}`, `Deneme istasyon ${sira}`, im!.id]);
    await o().sahip.sorgu("INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi WHERE kullanici_adi = 'operator'", [ist!.id]);
    const makine = await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`BM-${ist!.id}`, 'Tezgah', ist!.id]);
    return { id: ist!.id, makine: makine!.id };
  }
  let tipId = 0;
  // Emrin kaynak rotası gerçek bir revizyondur; ürün başına bir kez, iptal durumunda açılır.
  async function emirAc(urun: number, adet: number, makine: number, bilesenler: { malzemeNo: number; miktar: string }[], ek: {
    oncelik?: number; besledigiEmirId?: number; besledigiDugum?: string; kaynak?: IsEmriGirdisi['kaynak']; adimSayisi?: number; sonAdimFason?: number; ikinciBilesenler?: IsEmriGirdisi['bilesenler'];
  } = {}): Promise<{ id: number; adim: number; adimlar: number[] }> {
    if (tipId === 0) tipId = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('BSL-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    const rev = revizyonlar.get(urun) ?? (await o().sahip.tek<{ id: number }>(
      `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme)
       SELECT $1, 'yarimamul', 'ZZ', 'iptal', p.id, p.id, now() FROM (SELECT min(id) AS id FROM kisi) p RETURNING id`, [urun]))!.id;
    revizyonlar.set(urun, rev);
    const adim: IsEmriGirdisi = {
      sira: 1, opNo: 10, ad: 'Adım 1', operasyonTipiId: tipId, kaynak: ek.kaynak ?? { tur: 'makine', id: makine }, ayarSuresiDk: ek.kaynak ? null : '10', birimSureDk: ek.kaynak ? null : '1',
      terminGun: ek.kaynak ? 3 : null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], bilesenler,
    };
    const planlamaci = (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get('planlama_proje')!)))!;
    const n = ek.adimSayisi ?? 1;
    const isEmirleri = Array.from({ length: n }, (_, i): IsEmriGirdisi => {
      const a = i === 0 ? adim : { ...adim, sira: i + 1, opNo: 10 * (i + 1), ad: `Adım ${String(i + 1)}`, bilesenler: i === 1 ? ek.ikinciBilesenler ?? [] : [] };
      return i === n - 1 && i > 0 && ek.sonAdimFason !== undefined
        ? { ...a, kaynak: { tur: 'fason', id: ek.sonAdimFason }, ayarSuresiDk: null, birimSureDk: null, terminGun: 3 } : a;
    });
    const r = await o().vt.tx((db) => uretimEmriAc(db, planlamaci, {
      projeId, malzemeNo: urun, adet, teslim: null, kaynakRotaRevizyonId: rev, isEmirleri, ...(({ kaynak: _k, adimSayisi: _s, sonAdimFason: _f, ikinciBilesenler: _b, ...geri }) => geri)(ek),
    }));
    return { id: r.uretimEmriId, adim: r.isEmriIdleri[0]!, adimlar: r.isEmriIdleri };
  }
  const rezerveEt = (e: number) => o().vt.tx((db) => emirAcildiYansit(db, { uretimEmriId: e, kisiId: kisiler.get('yonetici')!, stoktanRezerve: true }));
  const malKabul = async (malzemeId: number, miktar: string): Promise<void> => {
    const c = await istek('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId, miktar }] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };
  const isler = async (kim = 'depo'): Promise<IslerCevabi> => {
    const c = await istek<IslerCevabi>(kim, 'GET', '/stok/isler');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde;
  };
  const hazirla = (e: number, kimlik: string, kim = 'depo') => istek<EmirMalzemeHazirlaCevabi>(kim, 'POST', `/stok/uretim-emirleri/${e}/malzeme-hazirla`, { kaynakKimligi: kimlik });
  const istekler = (e: number) => o().sahip.sorgu<{ id: number; durum: string; miktar: string; uretim_emri_id: number; istasyon_id: number | null }>(
    'SELECT id, durum, miktar::text, uretim_emri_id, istasyon_id FROM stok_malzeme_istegi WHERE uretim_emri_id = $1 ORDER BY id', [e]);
  before(async () => {
    ortam = await testVeritabaniKur('stok_uretim_emri_isleri');
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    await giris('yonetici');
    projeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('STOK.UEI', 'Deneme proje', $1) RETURNING id", [kisiler.get('yonetici')]))!.id;
    for (const [rol, islemler] of Object.entries(ROL_ISLEMLERI)) {
      const r = await ortam.vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rol]);
      for (const i of islemler) await ortam.vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2) ON CONFLICT DO NOTHING', [r!.id, i]);
    }
    // Risk 2: iki yetki ayrı; sevkiyat yalnız stok.transfer taşır, operatör yalnız stok.istek.
    await ortam.sahip.sorgu("DELETE FROM rol_islemi WHERE islem = 'stok.istek' AND rol_id = (SELECT id FROM rol WHERE kod = 'sevkiyat')");
    await ortam.sahip.sorgu("DELETE FROM rol_islemi WHERE islem = 'stok.transfer' AND rol_id = (SELECT id FROM rol WHERE kod = 'operator')");
    for (const rol of ['depo', 'operator', 'sevkiyat', 'planlama_proje']) await kisiEkle(rol);
    await malKabulAlaniCiz(ortam.vt);
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  const oturumKisisi = async (kim: string): Promise<Kullanici> =>
    ((await app.inject({ method: 'GET', url: '/api/oturum', headers: { cookie: cerezler.get(kim) ?? '' } })).json() as { kullanici: Kullanici }).kullanici;
  const ueIsleri = async (kim = 'depo'): Promise<UretimEmriIsleriCevabi> => {
    const c = await istek<UretimEmriIsleriCevabi>(kim, 'GET', '/stok/uretim-emri-isleri');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde;
  };
  const ueSatiri = async (e: number, kim = 'depo') => (await ueIsleri(kim)).satirlar.find((s) => s.emirId === e);
  // Cevabın her düzeyindeki anahtarlar (Risk 4: fiyat ve tutar sızmaz).
  const anahtarlar = (x: unknown): string[] => (Array.isArray(x) ? x.flatMap(anahtarlar)
    : x !== null && typeof x === 'object' ? Object.entries(x).flatMap(([k, v]) => [k, ...anahtarlar(v)]) : []);

  test('T2-T4: açık emir satır açar; operasyonları, ilk HM malzemesi, firma yoksa null; fiyat ve tutar anahtarı yok', async () => {
    const hm = await kart('hammadde');
    const ist = await istasyon();
    const emir = await emirAc(await kart('yarimamul'), 4, ist.makine, [{ malzemeNo: hm, miktar: '2.5' }]);
    const s = await ueSatiri(emir.id);
    assert.ok(s, 'emir satırı var');
    assert.equal(s.adet, 4);
    assert.equal(s.firma, null, 'siparişsiz ve sevksiz emirde firma uydurulmaz');
    assert.equal(s.uretilen, null, 'sayımı olmayan emirde üretilen sıfır değil boş');
    assert.deepEqual(s.asama, { tur: 'malzeme', metin: 'Malzeme bekliyor', ton: 'bilgi' });
    assert.deepEqual(s.siradaki, { anahtar: 'malzeme-hazirla', kayitId: emir.id });
    assert.equal(s.operasyonlar.length, 1);
    const op = s.operasyonlar[0]!;
    assert.equal(op.isEmriId, emir.adim);
    assert.equal(op.opNo, 10);
    assert.equal(op.ad, 'Adım 1');
    assert.equal(op.fason, false);
    assert.match(op.yer ?? '', /^Deneme istasyon /);
    assert.deepEqual([op.durum, op.ton, op.hazir, op.hurda], ['Bekliyor', 'pasif', null, null]);
    assert.match(op.malzeme ?? '', /^İstek deneme /);
    assert.equal(s.malzeme?.opNo, 10);
    assert.match(s.malzeme?.istasyon ?? '', /^Deneme istasyon /);
    assert.deepEqual(s.malzeme?.kalemler.map((k) => [k.ihtiyac, k.verilen, k.rezerve, k.birim]), [['10', '0', '0', 'kg']]);
    assert.equal(s.malzeme?.istek, null);
    assert.equal(s.sevk, null);
    assert.deepEqual(s.konumlar, []);
    const yasak = anahtarlar(await ueIsleri()).filter((k) => /fiyat|tutar|para/i.test(k));
    assert.deepEqual(yasak, []);
  });

  test('T4: rezerve varsa malzeme Rezerve var, miktar ve RZ fişi', async () => {
    const hm = await kart('hammadde');
    const ist = await istasyon();
    const emir = await emirAc(await kart('yarimamul'), 3, ist.makine, [{ malzemeNo: hm, miktar: '1' }]);
    await rezerveEt(emir.id);
    await malKabul(hm, '3');
    const m = (await ueSatiri(emir.id))?.malzeme;
    assert.equal(m?.durum, 'Rezerve var');
    assert.equal(m?.kalemler[0]?.rezerve, '3');
    assert.match(m?.rezerveFisNo ?? '', /^RZ-\d{6}$/);
  });

  test('T2 (Test a): üst kayıt satır açmaz, partileri kendi satırını açar', async () => {
    const hm = await kart('hammadde');
    const ist = await istasyon();
    const ust = await emirAc(await kart('yarimamul'), 4, ist.makine, [{ malzemeNo: hm, miktar: '1' }]);
    const surum = (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [ust.id]))!.surum;
    const d = await istek<{ altEmirIdleri: number[] }>('planlama_proje', 'POST', `/adimli-emirler/${ust.id}/partilere-dagit`, { partiler: [{ adet: 1 }, { adet: 3 }], surum });
    assert.equal(d.durum, 200, JSON.stringify(d.govde));
    const l = await ueIsleri();
    assert.ok(!l.satirlar.some((s) => s.emirId === ust.id), 'üst kayıt yok');
    assert.deepEqual(d.govde.altEmirIdleri.map((k) => l.satirlar.find((s) => s.emirId === k)?.adet), [1, 3]);
  });

  test('T5: Malzeme hazırla burada, istek Depo işlerinde aynı kayıt; satır Malzeme teslim et olur, istek no ve durumu yazar', async () => {
    const hm = await kart('hammadde');
    const ist = await istasyon();
    const emir = await emirAc(await kart('yarimamul'), 2, ist.makine, [{ malzemeNo: hm, miktar: '1' }]);
    const h = await hazirla(emir.id, randomUUID());
    assert.equal(h.durum, 200, JSON.stringify(h.govde));
    const s = await ueSatiri(emir.id);
    assert.deepEqual(s?.siradaki, { anahtar: 'teslim-et', kayitId: h.govde.istekler[0]!.id });
    assert.deepEqual(s?.malzeme?.istek, { id: h.govde.istekler[0]!.id, no: h.govde.istekler[0]!.no, durum: 'Hazırlanıyor' });
    assert.equal(s?.asama.metin, 'Malzeme: Hazırlanıyor');
    // 4655 D5: Depo işlerinde emir satırı yok; hazırlanan istek orada satır açmaz (hazırlanıyor durumu depo işi sayılmaz), teslim buradan.
    const d = await isler();
    assert.ok(!d.satirlar.some((x) => x.anahtar === `emir:${emir.id}` || x.anahtar === `istek:${h.govde.istekler[0]!.id}`));
  });

  // Risk 3 / Test b: iki sayfadan aynı anda ayrı basış: biri 200, öbürü 409; istek bir kez açılır.
  test('T5 (Risk 3): iki sayfadan aynı anda Malzeme hazırla: biri 200, öbürü 409, tek istek', async () => {
    const hm = await kart('hammadde');
    const ist = await istasyon();
    const emir = await emirAc(await kart('yarimamul'), 4, ist.makine, [{ malzemeNo: hm, miktar: '1.5' }]);
    let iki: Promise<Awaited<ReturnType<typeof hazirla>>[]> | undefined;
    await o().vt.tx(async (db) => {
      await islemKilidiAl(db, 'stok.emir-malzeme-hazirla', emir.id);
      iki = Promise.all([hazirla(emir.id, randomUUID()), hazirla(emir.id, randomUUID())]);
      await new Promise((r) => setTimeout(r, 300));
    });
    const sonuclar = await iki!;
    assert.deepEqual(sonuclar.map((c) => c.durum).sort(), [200, 409], JSON.stringify(sonuclar.map((c) => c.govde)));
    assert.equal((await istekler(emir.id)).length, 1);
    assert.equal((await ueSatiri(emir.id))?.siradaki?.anahtar, 'teslim-et');
  });

  test('T4 (fason): fason adımın yeri firma adı; ilk HM adımı fason olsa da malzeme aşaması önce', async () => {
    const firma = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('Deneme Fasoncu UEI', 'tedarikci', $1, true) RETURNING id", [kisiler.get('yonetici')]))!.id;
    const hm = await kart('hammadde');
    const ist = await istasyon();
    const emir = await emirAc(await kart('yarimamul'), 2, ist.makine, [{ malzemeNo: hm, miktar: '1' }], { kaynak: { tur: 'fason', id: firma } });
    const s = await ueSatiri(emir.id);
    const op = s?.operasyonlar[0];
    assert.equal(op?.fason, true);
    assert.equal(op?.yer, 'Deneme Fasoncu UEI');
    assert.ok(['Gidecek', 'Bekliyor'].includes(op?.durum ?? ''), op?.durum);
    assert.equal(s?.asama.tur, 'malzeme');
  });

  // Test (D1 bakışı): firma önce satış sipariş kaleminin müşterisidir, sevk firması farklı olsa da; kalemsiz emirde ürün sevkinin firması.
  test('T3 (firma sırası): siparişli emirde sipariş müşterisi, siparişsiz ama sevkli emirde sevk firması', async () => {
    const ist = await istasyon();
    const firmaAc = async (ad: string): Promise<number> => (await o().sahip.tek<{ id: number }>(
      "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ($1, 'musteri', $2) RETURNING id", [ad, kisiler.get('yonetici')]))!.id;
    const siparisFirmasi = await firmaAc('Deneme Sipariş Müşterisi UEI');
    const sevkFirmasi = await firmaAc('Deneme Sevk Firması UEI');
    const nokta = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) VALUES ('Deneme Sevk Noktası UEI', 'musteri', 39.95, 32.75, $1) RETURNING id", [sevkFirmasi]))!.id;
    // Emrin ürününü taşıyan sevk işi (bekleme kaydı işe çevrilmiş); bırakış noktası sevk firmasınındır.
    const sevkle = async (emirId: number): Promise<void> => {
      const is = (await o().sahip.tek<{ id: number }>(
        `INSERT INTO sevkiyat_isi (tarih, tur, birakis_noktasi_id, agirlik_kilogram, palet_sayisi, istenen_tarih)
         VALUES (current_date, 'teslimat', $1, 10, 1, current_date) RETURNING id`, [nokta]))!.id;
      await o().sahip.sorgu("INSERT INTO sevkiyat_bekleyen (kaynak, yon, uretim_emri_id, adet, is_id) VALUES ('urun', 'gidis', $1, 2, $2)", [emirId, is]);
    };
    const urun = await kart('yarimamul');
    const siparisli = await emirAc(urun, 2, ist.makine, []);
    const siparis = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id, onaylayan_id, onay_zamani)
       VALUES ('SS-UEI-1', 'onayli', $1, current_date, current_date + 30, 20, $2, $2, now()) RETURNING id`, [siparisFirmasi, kisiler.get('yonetici')]))!.id;
    const kalem = (await o().sahip.tek<{ id: number }>(
      'INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat) VALUES ($1, 1, $2, 2, 1) RETURNING id', [siparis, urun]))!.id;
    await o().sahip.sorgu('UPDATE uretim_emri SET siparis_satiri_id = $2 WHERE id = $1', [siparisli.id, kalem]);
    await sevkle(siparisli.id);
    const siparissiz = await emirAc(urun, 2, ist.makine, []);
    await sevkle(siparissiz.id);
    const l = await ueIsleri();
    assert.equal(l.satirlar.find((s) => s.emirId === siparisli.id)?.firma, 'Deneme Sipariş Müşterisi UEI');
    assert.equal(l.satirlar.find((s) => s.emirId === siparissiz.id)?.firma, 'Deneme Sevk Firması UEI');
  });

  test('T2 (iptal adım): iptal edilen adım operasyon satırı olarak gelmez', async () => {
    const ist = await istasyon();
    const emir = await emirAc(await kart('yarimamul'), 2, ist.makine, [], { adimSayisi: 3 });
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'iptal', baslama = now(), bitis = now() WHERE id = $1", [emir.adimlar[1]]);
    const s = await ueSatiri(emir.id);
    assert.deepEqual(s?.operasyonlar.map((op) => [op.isEmriId, op.opNo]), [[emir.adimlar[0], 10], [emir.adimlar[2], 30]]);
  });

  test('T6 (V6): satın alma okunamazsa okunamadı listesinde, malzeme aşaması yine gelir, sipariş boş', async () => {
    const hm = await kart('hammadde');
    const ist = await istasyon();
    const emir = await emirAc(await kart('yarimamul'), 2, ist.makine, [{ malzemeNo: hm, miktar: '1' }]);
    const bozuk = async (): Promise<never> => { throw new Error('deneme: satın alma okunamadı'); };
    const depocu = await oturumKisisi('depo');
    const c = await o().vt.okumaTx((db) => servis.uretimEmriIsleri(db, depocu, undefined, bozuk));
    assert.deepEqual(c.okunamayanlar, ['siparis']);
    const s = c.satirlar.find((x) => x.emirId === emir.id);
    assert.equal(s?.asama.tur, 'malzeme');
    assert.equal(s?.malzeme?.siparis, null);
  });

  test('T11 (D3): biten emir ürünü sevk bekledikçe satırda (Sevk bekliyor), iş tamamlanınca düşer; iptal emir gelmez', async () => {
    const ist = await istasyon();
    const urun = await kart('yarimamul');
    const bitir = (id: number) => o().sahip.sorgu("UPDATE uretim_emri SET durum = 'bitti', baslama = now(), bitis = now(), saglam_adet = 2 WHERE id = $1", [id]);
    const bekleyen = (id: number) => o().sahip.tek<{ id: number }>("INSERT INTO sevkiyat_bekleyen (kaynak, yon, uretim_emri_id, adet) VALUES ('urun', 'gidis', $1, 2) RETURNING id", [id]);
    const biten = await emirAc(urun, 2, ist.makine, []);
    const sevksiz = await emirAc(urun, 2, ist.makine, []);
    const iptal = await emirAc(urun, 2, ist.makine, []);
    await bitir(biten.id);
    await bitir(sevksiz.id);
    const b = (await bekleyen(biten.id))!.id;
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [iptal.id]);
    await bekleyen(iptal.id);
    const l = await ueIsleri();
    const s = l.satirlar.find((x) => x.emirId === biten.id);
    assert.deepEqual(s?.asama, { tur: 'sevk', metin: 'Sevk: Sevk bekliyor', ton: 'bilgi' });
    assert.equal(s?.sevk?.durum, 'Sevk bekliyor');
    assert.ok(!l.satirlar.some((x) => x.emirId === sevksiz.id), 'sevk kalemi olmayan biten emir gelmez');
    assert.ok(!l.satirlar.some((x) => x.emirId === iptal.id), 'iptal emir gelmez');
    // Açık emirler önce, biten emir sonra.
    const sira = l.satirlar.map((x) => x.emirId);
    const acikIlk = sira.findIndex((id) => id !== biten.id);
    assert.ok(acikIlk < sira.indexOf(biten.id));
    // Kalem işe çevrilip iş tamamlanınca satır düşer.
    const nokta = (await o().sahip.tek<{ id: number }>("INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam) VALUES ('Deneme D3 Noktası', 'musteri', 39.9, 32.7) RETURNING id"))!.id;
    const is = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO sevkiyat_isi (tarih, tur, birakis_noktasi_id, agirlik_kilogram, palet_sayisi, istenen_tarih, durum)
       VALUES (current_date, 'teslimat', $1, 10, 1, current_date, 'yolda') RETURNING id`, [nokta]))!.id;
    await o().sahip.sorgu('UPDATE sevkiyat_bekleyen SET is_id = $2 WHERE id = $1', [b, is]);
    assert.equal((await ueSatiri(biten.id))?.sevk?.durum, 'Planlandı', 'depodan çıkmadan yolda değildir (4934)');
    await o().sahip.sorgu("UPDATE sevkiyat_bekleyen SET tasima = 'biz', serbest_zamani = now(), depo_zamani = now(), depo_kisi_id = $2 WHERE id = $1", [b, kisiler.get('yonetici')]);
    assert.equal((await ueSatiri(biten.id))?.sevk?.durum, 'Yolda');
    await o().sahip.sorgu("UPDATE sevkiyat_isi SET durum = 'tamamlandi' WHERE id = $1", [is]);
    assert.equal(await ueSatiri(biten.id), undefined);
  });

  // D4 (kart sürüm 3 a madde 2, Risk koşul 1): yalnız stok.transfer taşıyan rol (seed'de böyle rol yok; özel rol kurulur) emre bağlı
  // hazır fason gidişini ve biten emrin ürün kalemini bırakır; Tüm işler okuması ve emirsiz kalem 403 kalır.
  test('T12 (D4): depo dar yolu: hazır fason gidişi ve ürün kalemi Sevkiyata bırak; başka kalem ve Tüm işler 403; yetkisizde düğme yok', async () => {
    await o().sahip.sorgu("INSERT INTO rol (kod, ad) VALUES ('depo_dar', 'Deneme dar depo') ON CONFLICT (kod) DO NOTHING");
    for (const i of ['sayfa.stok', 'stok.transfer']) {
      await o().sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, $1 FROM rol WHERE kod = 'depo_dar' ON CONFLICT DO NOTHING", [i]);
    }
    if (!cerezler.has('depo_dar')) await kisiEkle('depo_dar');
    const firma = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('Deneme Fasoncu D4', 'tedarikci', $1, true) RETURNING id", [kisiler.get('yonetici')]))!.id;
    const ist = await istasyon();
    const emir = await emirAc(await kart('yarimamul'), 3, ist.makine, [], { kaynak: { tur: 'fason', id: firma } });
    const op = async (kim: string) => (await ueSatiri(emir.id, kim))?.operasyonlar[0];
    assert.equal((await op('depo_dar'))?.isler[0]?.birak, `fason:${String(emir.adim)}`);
    const okuyucu = await o().vt.okumaTx(async (db) => servis.uretimEmriIsleri(db, await oturumKisisi('operator')));
    assert.deepEqual(okuyucu.satirlar.find((x) => x.emirId === emir.id)?.operasyonlar[0]?.isler.map((x) => [x.birak, x.eylemler.length]), [[null, 0]], 'stok.transfer yoksa bırakma anahtarı ve düğmesi yok');
    // Tüm işler okuması ve emirsiz (sipariş) kalem bu yolla açılmaz.
    assert.equal((await istek('depo_dar', 'GET', '/sevkiyat/tum-isler?baslangic=2026-01-01&bitis=2026-01-07')).durum, 403);
    assert.equal((await istek('depo_dar', 'POST', '/sevkiyat/tum-isler/serbest-birak', { anahtarlar: ['alim:2147483647'], tasima: 'biz' })).durum, 404);
    const b = await istek<{ kalemIdleri: number[] }>('depo_dar', 'POST', '/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [`fason:${String(emir.adim)}`], tasima: 'firma' });
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    const sonra = await op('depo_dar');
    assert.deepEqual(sonra?.isler.filter((x) => x.birak != null), [], 'bırakılan kalem yeniden önerilmez');
    // Biten emrin ürün kalemi (hazır): kalem anahtarıyla bırakılır.
    const bitenUrun = await kart('yarimamul');
    const biten = await emirAc(bitenUrun, 2, ist.makine, []);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'bitti', baslama = now(), bitis = now(), saglam_adet = 2 WHERE id = $1", [biten.id]);
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = now(), bitis = now(), saglam_adet = 2 WHERE id = $1", [biten.adim]);
    const kalem = (await o().sahip.tek<{ id: number }>("INSERT INTO sevkiyat_bekleyen (kaynak, yon, uretim_emri_id, adet) VALUES ('urun', 'gidis', $1, 2) RETURNING id", [biten.id]))!.id;
    const birakir = async (id: number) => (await ueSatiri(id, 'depo_dar'))?.isler.flatMap((x) => (x.birak == null ? [] : [[x.birak, x.eylemler.map((e) => e.anahtar)]]));
    assert.deepEqual(await birakir(biten.id), [], '5695: stoğa hiç girmemiş ürün gönderilemez, düğmesi pasif');
    const konum = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'ORN-T12', 'oda' FROM stok_depo WHERE kod = 'ANA' RETURNING id"))!.id;
    await o().vt.tx((db) => servis.uretimGirisi(db, kisiler.get('yonetici')!, { uretimEmriId: biten.id, malzemeId: bitenUrun, miktar: '2', konumId: konum }));
    assert.deepEqual(await birakir(biten.id), [[`kalem:${String(kalem)}`, ['sevkiyata-birak']]]);
    const u = await istek('depo_dar', 'POST', '/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [`kalem:${String(kalem)}`], tasima: 'biz' });
    assert.equal(u.durum, 200, JSON.stringify(u.govde));
    assert.deepEqual(await birakir(biten.id), []);
    // Hazır olmayan kalem (emir sürüyor, ürün adedi henüz yok: hazır = adet yazılı); anahtar çıkmaz; dar yolla gerekçesiz bırakma 409 (hazır değil), gerekçeli 403 (erken çıkış
    // sevkiyat.onayla ister). Fason adımı sırası gelmemişse (önceki adım bitmedi) fason anahtarı da çıkmaz.
    const suren = await emirAc(await kart('yarimamul'), 2, ist.makine, []);
    const hazirDegil = (await o().sahip.tek<{ id: number }>("INSERT INTO sevkiyat_bekleyen (kaynak, yon, uretim_emri_id, adet) VALUES ('urun', 'gidis', $1, NULL) RETURNING id", [suren.id]))!.id;
    assert.deepEqual((await ueSatiri(suren.id, 'depo_dar'))?.isler, [], 'hazır olmayan ürün kalemi');
    assert.equal((await istek('depo_dar', 'POST', '/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [`kalem:${String(hazirDegil)}`], tasima: 'biz' })).durum, 409);
    assert.equal((await istek('depo_dar', 'POST', '/sevkiyat/tum-isler/serbest-birak',
      { anahtarlar: [`kalem:${String(hazirDegil)}`], tasima: 'biz', erkenGerekce: 'Deneme erken çıkış gerekçesi' })).durum, 403);
    const ikiAdim = await emirAc(await kart('yarimamul'), 3, ist.makine, [], { adimSayisi: 2, sonAdimFason: firma });
    assert.deepEqual((await ueSatiri(ikiAdim.id, 'depo_dar'))?.operasyonlar.map((x) => x.isler.length), [0, 0], 'sırası gelmemiş fason adımı');
    // Elle (emirsiz) kalem dar yolla bırakılmaz.
    const elle = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO sevkiyat_bekleyen (kaynak, yon, elle_turu, firma_id, aciklama, adet) VALUES ('elle', 'gidis', 'numune', $1, 'Deneme', 1) RETURNING id", [firma]))!.id;
    assert.equal((await istek('depo_dar', 'POST', '/sevkiyat/tum-isler/serbest-birak', { anahtarlar: [`kalem:${String(elle)}`], tasima: 'biz' })).durum, 403);
  });

  test('T7 (V7): sayfa.stok ve stok işlemi olmayan 403; stok.transfer olan okur', async () => {
    // Güvenlik görevlisi rolünde stok okuma işlemi yoktur (seed); varsa test kendini düşürür.
    const r = await o().vt.tek<{ n: number }>(`SELECT count(*)::int AS n FROM rol_islemi i JOIN rol r ON r.id = i.rol_id
      WHERE r.kod = 'guvenlik_gorevlisi' AND (i.islem = 'sayfa.stok' OR i.islem LIKE 'stok.%')`);
    assert.equal(r?.n, 0);
    await kisiEkle('guvenlik_gorevlisi');
    assert.equal((await istek('guvenlik_gorevlisi', 'GET', '/stok/uretim-emri-isleri')).durum, 403);
    assert.equal((await istek('guvenlik_gorevlisi', 'GET', '/stok/uretim-emri-isleri/1')).durum, 403);
    assert.equal((await istek('sevkiyat', 'GET', '/stok/uretim-emri-isleri')).durum, 200);
  });

  // D2 (T9): fason adımının Depo işleri satırı (gidiş ve dönüş birleşik) OP'nin altında, eylemi aynı; ürün sevki emir satırında.
  // Okuyucular Depo işlerininkiyle aynı imzada sahte (4638 D3 Test b ile aynı yol); süzgeç ve birleştirme gerçek.
  test('T9 (D2): fason gidiş + dönüş OP satırında tek satır (Gidecek, Gönder), ürün sevki emirde; yetkisiz eylem süzülür', async () => {
    const firma = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('Deneme Fasoncu D2', 'tedarikci', $1, true) RETURNING id", [kisiler.get('yonetici')]))!.id;
    const hm = await kart('hammadde');
    const ist = await istasyon();
    const emir = await emirAc(await kart('yarimamul'), 2, ist.makine, [{ malzemeNo: hm, miktar: '1' }], { kaynak: { tur: 'fason', id: firma } });
    const ortak = { birim: null, zaman: null, etiket: null, malzemeId: null };
    const sevk: typeof servis.IS_OKUYUCULARI.sevk = async () => [
      { ...ortak, anahtar: 'sevk:9201', tur: 'sevk', no: 'ORN-DS-1', ozet: 'Depodan çıkacak', malzeme: 'Deneme', miktar: '2', nereden: 'Depo', nereye: 'Deneme Fasoncu D2',
        aciklama: 'ORN', durum: 'Bekliyor', ton: 'bilgi', eylemler: [{ anahtar: 'sevk-et', kayitId: 9201 }], emirId: emir.id, opNo: 10, isEmriId: emir.adim, fasonGidisi: true },
      { ...ortak, anahtar: 'sevk:9202', tur: 'sevk', no: 'ORN-DS-2', ozet: 'Ürün sevki', malzeme: 'Deneme', miktar: '2', nereden: 'Depo', nereye: 'ORN Müşteri',
        aciklama: 'ORN', durum: 'Bekliyor', ton: 'bilgi', eylemler: [{ anahtar: 'sevk-et', kayitId: 9202 }], emirId: emir.id, opNo: null, isEmriId: null, fasonGidisi: false },
    ];
    const siparis: typeof servis.IS_OKUYUCULARI.siparis = async () => [
      { ...ortak, anahtar: 'siparis:9301', tur: 'fason', no: 'ORN-SA-9', ozet: 'Fason dönüşü', malzeme: 'Deneme', miktar: '2', nereden: 'Deneme Fasoncu D2', nereye: 'Depo',
        aciklama: 'Firmadan gelecek.', durum: 'Bekliyor', ton: 'bilgi', eylemler: [{ anahtar: 'kabul-et', kayitId: 9301 }], emirId: emir.id, isEmriId: emir.adim, projeId: null },
    ];
    const fasona: typeof servis.IS_OKUYUCULARI.fasona = async () => [];
    const oku = async (kim: string) => (await o().vt.okumaTx(async (db) => servis.uretimEmriIsleri(db, await oturumKisisi(kim), undefined, undefined, { sevk, siparis, fasona, 'urun-sevki': fasona, parca: fasona })))
      .satirlar.find((x) => x.emirId === emir.id);
    const s = await oku('depo');
    const op = s?.operasyonlar[0];
    assert.deepEqual(op?.isler.map((x) => [x.anahtar, x.tur, x.durum, x.eylemler]), [[`fason:${emir.adim}`, 'fason', 'Gidecek', [{ anahtar: 'sevk-et', kayitId: 9201 }]]]);
    assert.deepEqual(op?.isler[0]?.emir, { id: emir.id, no: s?.emirNo, urun: s?.urun, opNo: 10 });
    assert.deepEqual(s?.isler.map((x) => [x.anahtar, x.eylemler.map((e) => e.anahtar)]), [['sevk:9202', ['sevk-et']]]);
    assert.ok(!('isEmriId' in op!.isler[0]!) && !('fasonGidisi' in op!.isler[0]!), 'iç alanlar silinir');
    // Birleşik satırda önce gidiş (Gönder); dönüş kabulü gidişten sonra kendi satırında (Depo işleriyle aynı). Çıkış yetkisi yoksa Gönder süzülür.
    await o().sahip.sorgu("DELETE FROM rol_islemi WHERE islem = 'stok.cikis' AND rol_id = (SELECT id FROM rol WHERE kod = 'depo')");
    try {
      const k = (await oku('depo'))?.operasyonlar[0]?.isler[0];
      assert.deepEqual(k?.eylemler, []);
    } finally {
      await o().sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'stok.cikis' FROM rol WHERE kod = 'depo' ON CONFLICT DO NOTHING");
    }
    // Sevk ve sipariş kaynağını okuyamayan (operatör: yalnız stok.istek) satır görmez, okunamadı da demez.
    const sv = await o().vt.okumaTx(async (db) => servis.uretimEmriIsleri(db, await oturumKisisi('operator'), undefined, undefined, { sevk, siparis, fasona, 'urun-sevki': fasona, parca: fasona }));
    assert.deepEqual(sv.satirlar.find((x) => x.emirId === emir.id)?.operasyonlar[0]?.isler, []);
    assert.ok(!sv.okunamayanlar.includes('depo'));
    // Kaynak hata verirse "depo" okunamadı; emirler yine gelir.
    const bozuk = async (): Promise<never> => { throw new Error('deneme: sevk okunamadı'); };
    const b = await o().vt.okumaTx(async (db) => servis.uretimEmriIsleri(db, await oturumKisisi('depo'), undefined, undefined, { sevk: bozuk, siparis, fasona, 'urun-sevki': fasona, parca: fasona }));
    assert.deepEqual(b.okunamayanlar, ['depo']);
    assert.ok(b.satirlar.some((x) => x.emirId === emir.id));
  });

  const detay = (e: number, kim = 'depo') => istek<EmirDetayiCevabi>(kim, 'GET', `/stok/uretim-emri-isleri/${e}`);
  const detayi = async (e: number, kim = 'depo'): Promise<EmirDetayiCevabi> => {
    const c = await detay(e, kim);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde;
  };
  let talepSira = 0;
  // Emre verilmiş satın alma siparişi.
  async function siparisVer(emirId: number, malzemeNo: number, miktar: string, termin: string, isEmri: number | null = null): Promise<string> {
    talepSira += 1;
    const no = `ORN-SA-46-${String(talepSira)}`;
    const [t, kl, tk, kat] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    const s = o().sahip;
    await s.sorgu("INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum, uretim_emri_id) VALUES ($1, 2099, $2, 'Deneme talep', $3, $3, 'siparis_verildi', $4)",
      [t, 94000 + talepSira, kisiler.get('yonetici'), emirId]);
    await s.sorgu('INSERT INTO satin_alma_katalog (id, malzeme_no) VALUES ($1, $2) ON CONFLICT DO NOTHING', [kat, malzemeNo]);
    const katalog = (await s.tek<{ id: string }>('SELECT id FROM satin_alma_katalog WHERE malzeme_no = $1', [malzemeNo]))!.id;
    await s.sorgu("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, katalog_id) VALUES ($1, $2, 1, 'Deneme kalem', $3)", [t, kl, katalog]);
    await s.sorgu("INSERT INTO satin_alma_teklif (talep_id, id, para_birimi, teklif_tarihi, tedarikci_adi) VALUES ($1, $2, 'TRY', '2098-01-01', 'ORN Tedarikçi')", [t, tk]);
    await s.sorgu("INSERT INTO satin_alma_karar (talep_id, mod, karar_tarihi) VALUES ($1, 'bolunmus', '2098-01-01')", [t]);
    await s.sorgu('INSERT INTO satin_alma_siparis (talep_id, teklif_id, siparis_no, beklenen_teslim) VALUES ($1, $2, $3, $4)', [t, tk, no, termin]);
    await s.sorgu("INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim, is_emri_id) VALUES ($1, $2, $3, $4, 'kg', $5)", [t, tk, kl, miktar, isEmri]);
    return no;
  }

  test('4746 D4: açılan satır her adımın malzemesini ayrı yazar; depoda olmayan ama siparişte olan malzemede düğme yerine neden var', async () => {
    const [hm, takilan, conta] = [await kart('hammadde'), await kart('yarimamul'), await kart('ticari_mal')];
    const ist = await istasyon();
    const emir = await emirAc(await kart('yarimamul'), 4, ist.makine, [{ malzemeNo: hm, miktar: '2' }], { adimSayisi: 2, ikinciBilesenler: [{ malzemeNo: takilan, miktar: '1' }, { malzemeNo: conta, miktar: '2' }] });
    await malKabul(hm, '20');
    await malKabul(conta, '8');
    const no = await siparisVer(emir.id, takilan, '4', '2099-03-04');
    const d = await detayi(emir.id);
    assert.deepEqual(d.adimlar.map((a) => a.isEmriId), emir.adimlar);
    assert.deepEqual(d.adimlar[0]!.malzemeler.map((m) => [m.malzemeId, m.ihtiyac, m.verilen, m.durum, m.eylem, m.neden]), [[hm, '8', '0', 'Malzeme bekliyor', 'malzeme-hazirla', null]]);
    assert.deepEqual(d.adimlar[1]!.malzemeler.map((m) => [m.malzemeId, m.ihtiyac, m.durum, m.ton, m.eylem, m.neden]),
      [[takilan, '4', 'Depoda yok', 'pasif', null, `Depoda yok. Sipariş ${no} bekleniyor, termin 04.03.2099.`], [conta, '8', 'Malzeme bekliyor', 'bilgi', 'malzeme-hazirla', null]]);
    assert.deepEqual(d.adimlar[1]!.yapilamayan, [{ eylem: 'parca-hazirla', neden: 'OP 10 henüz parça bitirmedi.' }]);
    assert.deepEqual(d.sevk, { durum: 'Bekliyor', ton: 'pasif', isler: [], yapilamayan: [{ eylem: 'sevk-et', neden: 'Biten ürün yok.' }] });
    // Malzeme gelince aynı satır düğmesini alır; OP 20'nin malzemesi OP 10 beklenmeden elle istenir, öteki malzemeye istek açılmaz.
    await malKabul(takilan, '4');
    assert.equal((await detayi(emir.id)).adimlar[1]!.malzemeler[0]!.eylem, 'malzeme-hazirla');
    const h = await istek<EmirMalzemeHazirlaCevabi>('depo', 'POST', `/stok/uretim-emirleri/${emir.id}/malzeme-hazirla`, { kaynakKimligi: randomUUID(), opNo: 20, malzemeId: takilan });
    assert.equal(h.durum, 200, JSON.stringify(h.govde));
    assert.equal(h.govde.istekler.length, 1);
    const s = await detayi(emir.id);
    assert.deepEqual(s.adimlar[1]!.malzemeler.map((m) => [m.eylem, m.istek?.id]), [['teslim-et', h.govde.istekler[0]!.id], ['malzeme-hazirla', undefined]]);
    assert.deepEqual(s.adimlar[0]!.malzemeler.map((m) => [m.eylem, m.istek]), [['malzeme-hazirla', null]], 'OP 10 etkilenmez');
    const olmayan = await istek<{ hata: string }>('depo', 'POST', `/stok/uretim-emirleri/${emir.id}/malzeme-hazirla`, { kaynakKimligi: randomUUID(), opNo: 90 });
    assert.equal(olmayan.durum, 422, JSON.stringify(olmayan.govde));
    // İstek açma yetkisi olmayan Malzeme hazırla almaz, teslim edebilir; olmayan düğmenin nedeni de yazılmaz.
    const dar = await detayi(emir.id, 'sevkiyat');
    assert.deepEqual(dar.adimlar.flatMap((a) => a.malzemeler.map((m) => [m.eylem, m.neden])), [[null, null], ['teslim-et', null], [null, null]]);
  });

  test('5689: mamul türündeki alt parça da hazırlanır ve teslim edilir; emrin kendi ürünü, sarf ve demirbaş malzeme satırı değildir', async () => {
    const [urun, takilan, sarf, demirbas] = [await kart('mamul'), await kart('mamul'), await kart('sarf'), await kart('demirbas')];
    const ist = await istasyon();
    const emir = await emirAc(urun, 4, ist.makine, [takilan, urun, sarf, demirbas].map((malzemeNo) => ({ malzemeNo, miktar: '1' })));
    const satirlar = async () => (await detayi(emir.id)).adimlar.flatMap((a) => a.malzemeler.map((m) => [m.malzemeId, m.ihtiyac, m.verilen, m.durum, m.eylem, m.neden]));
    assert.equal((await isler()).satirlar.find((s) => s.anahtar === `emir:${emir.id}`), undefined, 'hammaddesiz emir Depo işleri satırı açmaz');
    await malKabul(takilan, '6');
    assert.deepEqual(await satirlar(), [[takilan, '4', '0', 'Malzeme bekliyor', 'malzeme-hazirla', null]]);
    const iste = () => istek<EmirMalzemeHazirlaCevabi>('depo', 'POST', `/stok/uretim-emirleri/${emir.id}/malzeme-hazirla`, { kaynakKimligi: randomUUID(), opNo: 10 });
    const h = await iste();
    assert.equal(h.durum, 200, JSON.stringify(h.govde));
    assert.deepEqual(h.govde.istekler.map((i) => i.malzemeId), [takilan]);
    assert.equal((await iste()).durum, 409, 'ikinci istek açılmaz');
    assert.deepEqual((await satirlar()).map((s) => s[4]), ['teslim-et']);
    const l = (await o().sahip.tek<{ konum: number; parti: number }>("SELECT konum_id::int AS konum, parti_id::int AS parti FROM stok_bakiye WHERE malzeme_id = $1 AND miktar > 0", [takilan]))!;
    const g = await istek<TeslimCevabi>('depo', 'POST', `/stok/malzeme-istekleri/${h.govde.istekler[0]!.id}/lotlarla-gonder`, { parcalar: [{ konumId: l.konum, partiId: l.parti, miktar: '4', okutuldu: true }], kaynakKimligi: randomUUID() });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.equal((await istek('operator', 'POST', `/stok/teslimler/${g.govde.teslim.id}/teslim-al`, { surum: g.govde.teslim.surum, alinan: '4' })).durum, 200);
    assert.deepEqual(await satirlar(), [], 'verilen malzemenin satırı düşer');
    assert.equal((await iste()).durum, 409, 'verilen yeniden istenmez');
  });

  test('4746 D4: malzeme nerede (depodaki lotlar) ve siparişler (müşteri, malzeme) miktar, kalan ve terminle; fiyat yok, bitmiş ya da olmayan emir 404', async () => {
    const hm = await kart('hammadde');
    const urun = await kart('yarimamul');
    const ist = await istasyon();
    const emir = await emirAc(urun, 4, ist.makine, [{ malzemeNo: hm, miktar: '10' }]);
    for (let i = 0; i < 7; i += 1) await malKabul(hm, '3');
    const no = await siparisVer(emir.id, hm, '40', '2099-02-01');
    await o().sahip.sorgu("INSERT INTO satin_alma_teslim (siparis_satiri_id, mal_kabul_satiri_id, miktar, kisi_id) SELECT s.id, 1, 21, $2 FROM satin_alma_siparis_satiri s JOIN satin_alma_siparis p ON p.talep_id = s.talep_id AND p.teklif_id = s.teklif_id WHERE p.siparis_no = $1",
      [no, kisiler.get('yonetici')]);
    const firma = (await o().sahip.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('ORN Müşteri 4746', 'musteri', $1) RETURNING id", [kisiler.get('yonetici')]))!.id;
    const siparis = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id, onaylayan_id, onay_zamani)
       VALUES ('ORN-SS-4746', 'onayli', $1, '2098-01-01', '2099-04-01', 20, $2, $2, now()) RETURNING id`, [firma, kisiler.get('yonetici')]))!.id;
    const kalem = (await o().sahip.tek<{ id: number }>('INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar, birim_fiyat) VALUES ($1, 1, $2, 4, 1) RETURNING id', [siparis, urun]))!.id;
    await o().sahip.sorgu('UPDATE uretim_emri SET siparis_satiri_id = $2 WHERE id = $1', [emir.id, kalem]);
    const d = await detayi(emir.id);
    assert.deepEqual(d.okunamayanlar, []);
    assert.equal(d.malzemeler.length, 6, 'ilk beş lot ve kalanın tek satırı');
    assert.ok(d.malzemeler.every((m) => m.hal === 'Hammadde' && !m.verildi && m.yolda === null && m.birim === 'kg'));
    assert.deepEqual(d.malzemeler.at(-1), { ...d.malzemeler.at(-1)!, yer: 'Diğer 2 yer', lotNo: null, miktar: '6' });
    assert.deepEqual(d.siparisler.map((s) => [s.tur, s.no, s.firma, s.miktar, s.gelen, s.kalan, s.termin, s.durum]), [
      ['satis', 'ORN-SS-4746', 'ORN Müşteri 4746', '4', '0', '4', '2099-04-01', 'Sevk bekliyor'],
      ['malzeme', no, 'ORN Tedarikçi', '40', '21', '19', '2099-02-01', 'Kısmi geldi'],
    ]);
    assert.deepEqual(anahtarlar(d).filter((k) => /fiyat|tutar|para/i.test(k)), []);
    assert.equal((await detay(999999)).durum, 404);
  });

  test('4746 D4 (V6): Depo işleri okunamazsa ayrıntı gelir ama yapılamayan işin nedeni uydurulmaz', async () => {
    const ist = await istasyon();
    const emir = await emirAc(await kart('yarimamul'), 2, ist.makine, [], { adimSayisi: 2 });
    const bozuk = async (): Promise<never> => { throw new Error('deneme: sevk okunamadı'); };
    const d = await o().vt.okumaTx(async (db) => servis.emirDetayi(db, await oturumKisisi('depo'), emir.id, undefined, { ...servis.IS_OKUYUCULARI, sevk: bozuk }));
    assert.deepEqual(d.okunamayanlar, ['depo']);
    assert.deepEqual([...d.adimlar.flatMap((a) => a.yapilamayan), ...d.sevk.yapilamayan], []);
    const okunan = (await detayi(emir.id)).adimlar;
    assert.deepEqual([okunan.map((a) => a.isEmriId), okunan[1]!.yapilamayan.length], [emir.adimlar, 1], 'yalnız istenen emrin adımları');
  });
});
