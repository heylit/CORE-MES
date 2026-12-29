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
import { SABIT_HURDA_KODLARI } from '#paylasilan/sozlesme/durus-nedenleri-sabitleri.ts';
import { IS_ACMA_ARAMA_SINIRI, isAcmaAramaCevabi, isAcmaCevabi, type IsAcmaAramaCevabi, type IsAcmaCevabi } from '#paylasilan/sozlesme/is-acma.ts';
import type { HataliCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { emirBaslat, emirBitir, emirDurdur, emirSayim, kararliSayimiSonuclandir, uretimEmriAc } from '../disari.ts';
import type { IsEmriGirdisi } from '../disari.ts';
import { hataliKarariVer, hataliKaydiIptal } from '../hatali-parca.ts';
import { ekAdimEkle } from '../is-emri-servis.ts';
import {
  ACIK_DEGIL, ekAdimAcilisi, HATALI_ADIMSIZ, HATALI_AYRILAMAZ, KOL_ALT_PARTILI, REWORK_ARSIV, REWORK_BASLAMADI, REWORK_BITTI, REWORK_IPTAL, REWORK_OP_BEKLIYOR, REWORK_OP_BITTI,
  REWORK_OP_FASON, REWORK_SUREN_YOK, reworkAcilisi, reworkAdimiEngeli, type ReworkAdayi,
} from '../kurallar.ts';

const PAROLA = 'dogru-parola-1';

describe('iş açma penceresinin kuralı (saf)', () => {
  const a = (sira: number, durum: ReworkAdayi['durum'], ek: Partial<ReworkAdayi> = {}): ReworkAdayi =>
    ({ id: sira, sira, durum, onculler: null, fasonFirmaId: null, istasyonId: 1, ...ek });
  const e = { durum: 'planli' as const, arsiv: false, ustKayit: false, smartesEngeli: null, acikAltPartiVar: false };
  const suren = [a(1, 'tamam'), a(2, 'calisiyor'), a(3, 'bekliyor')];

  test('yalnız süren iç operasyon açıktır; öteki operasyonların nedeni yazar', () => {
    assert.deepEqual(suren.map((x) => reworkAdimiEngeli(suren, x)), [REWORK_OP_BITTI, null, REWORK_OP_BEKLIYOR]);
    assert.equal(reworkAdimiEngeli(suren, a(2, 'calisiyor', { fasonFirmaId: 4 })), REWORK_OP_FASON);
    const ardili = [a(1, 'calisiyor'), a(2, 'calisiyor')];
    assert.deepEqual(ardili.map((x) => reworkAdimiEngeli(ardili, x)), [HATALI_AYRILAMAZ, null]);
    assert.equal(reworkAdimiEngeli([a(1, 'calisiyor', { calismaEngeli: 'durdu' })], a(1, 'calisiyor', { calismaEngeli: 'durdu' })), 'durdu');
  });

  test('emrin hâline göre yol: form, parti, uygunsuzluk ya da nedeniyle kapalı', () => {
    assert.deepEqual(reworkAcilisi(e, suren), { yol: 'form', engel: null });
    assert.deepEqual(reworkAcilisi({ ...e, durum: 'iptal', arsiv: true }, suren), { yol: 'yok', engel: REWORK_IPTAL });
    assert.deepEqual(reworkAcilisi({ ...e, durum: 'bitti', arsiv: true }, suren), { yol: 'yok', engel: REWORK_ARSIV });
    assert.deepEqual(reworkAcilisi({ ...e, durum: 'bitti' }, [a(1, 'tamam')]), { yol: 'uygunsuzluk', engel: REWORK_BITTI });
    assert.deepEqual(reworkAcilisi({ ...e, smartesEngeli: 'SmartES' }, suren), { yol: 'yok', engel: 'SmartES' });
    assert.deepEqual(reworkAcilisi(e, []), { yol: 'yok', engel: HATALI_ADIMSIZ });
    assert.deepEqual(reworkAcilisi({ ...e, durum: 'taslak' }, [a(1, 'bekliyor')]), { yol: 'yok', engel: REWORK_BASLAMADI });
    assert.deepEqual(reworkAcilisi(e, [a(1, 'tamam'), a(2, 'bekliyor')]), { yol: 'yok', engel: REWORK_SUREN_YOK });
  });

  test('partilere dağıtılan emirde parti sorulur; bölünen emrin kendi süren operasyonu varsa form açıktır', () => {
    assert.equal(reworkAcilisi({ ...e, ustKayit: true, acikAltPartiVar: true }, suren).yol, 'parti');
    assert.equal(reworkAcilisi({ ...e, ustKayit: true, durum: 'bitti' }, suren).yol, 'uygunsuzluk');
    assert.equal(reworkAcilisi({ ...e, acikAltPartiVar: true }, suren).yol, 'form');
    assert.equal(reworkAcilisi({ ...e, acikAltPartiVar: true }, [a(1, 'tamam'), a(2, 'bekliyor')]).yol, 'parti');
  });

  test('ek adım: kapalı emirde nedeni, açık partili emirde parti, partileri bitmiş emirde nedeni', () => {
    const k = { durum: 'planli' as const, arsiv: false, acikAltPartiVar: false, ustEmirId: null, birlesmeOpNo: null, isEmirleri: [] };
    assert.deepEqual(ekAdimAcilisi(k, false, null), { yol: 'form', engel: null });
    assert.deepEqual(ekAdimAcilisi({ ...k, durum: 'bitti' }, true, null), { yol: 'yok', engel: ACIK_DEGIL });
    assert.deepEqual(ekAdimAcilisi({ ...k, acikAltPartiVar: true }, true, null), { yol: 'parti', engel: null });
    assert.deepEqual(ekAdimAcilisi({ ...k, acikAltPartiVar: true }, false, null), { yol: 'yok', engel: KOL_ALT_PARTILI });
    assert.deepEqual(ekAdimAcilisi(k, false, 'SmartES'), { yol: 'yok', engel: 'SmartES' });
  });
});

describe('emir seçerek iş açma okumaları (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici: Kullanici;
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
  const tx = <T>(is: (db: Db) => Promise<T>): Promise<T> => o().vt.tx(is);
  const kim = (ad: string): Kullanici => kullanicilar.get(ad)!;
  async function istek<T>(ad: string, yontem: 'GET' | 'POST', yol: string, govde?: object): Promise<{ durum: number; govde: T }> {
    const c = await app.inject({
      method: yontem, url: `/api${yol}`, headers: { cookie: cerezler.get(ad) ?? '', [ISTEK_KIMLIGI_BASLIGI]: randomUUID() }, ...(govde === undefined ? {} : { payload: govde }),
    });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  const durumu = async (id: number, ad = 'planlama_proje'): Promise<IsAcmaCevabi> => {
    const c = await istek<unknown>(ad, 'GET', `/adimli-emirler/${id}/is-acma`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return isAcmaCevabi.parse(c.govde);
  };
  const ara = async (metin: string, ad = 'planlama_proje'): Promise<IsAcmaAramaCevabi> => {
    const c = await istek<unknown>(ad, 'GET', `/adimli-emirler/is-acma${metin === '' ? '' : `?ara=${encodeURIComponent(metin)}`}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return isAcmaAramaCevabi.parse(c.govde);
  };
  async function kisiEkle(kullaniciAdi: string, rolKodu: string): Promise<void> {
    const rolId = async (kod: string) => (await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [kod]))!.id;
    const [rol, yoneticiRolu] = [await rolId(rolKodu), await rolId('yonetici')];
    const k = await tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      if (rol !== yoneticiRolu) {
        await rolAta(db, yonetici.id, yeni, rol);
        await rolAl(db, yonetici.id, yeni, yoneticiRolu);
      }
      return kullaniciYukle(db, yeni);
    });
    kullanicilar.set(kullaniciAdi, k!);
    await girisYap(kullaniciAdi);
  }
  async function girisYap(kullaniciAdi: string): Promise<void> {
    const giris = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(giris.statusCode, 200);
    cerezler.set(kullaniciAdi, String(giris.headers['set-cookie']).split(';')[0] ?? '');
  }
  async function makine(tip = 'talasli'): Promise<number> {
    sayac += 1;
    const im = (await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`IAM${sayac}`, 'Deneme Merkezi']))!.id;
    const ist = (await o().sahip.tek<{ id: number }>('INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) VALUES ($1, $2, $3, $4) RETURNING id', [`IAI${sayac}`, `Deneme İstasyonu ${sayac}`, im, tip]))!.id;
    return (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`IAMK${sayac}`, 'Tezgah', ist]))!.id;
  }
  const adim = (sira: number, m: number): IsEmriGirdisi => ({
    sira, opNo: sira * 10, ad: `Adım ${sira}`, operasyonTipiId: tipId, kaynak: { tur: 'makine', id: m },
    ayarSuresiDk: '10', birimSureDk: '1.5', terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
  });
  const ac = async (adet: number, adimSayisi = 3, siparisSatiriId?: number): Promise<{ id: number; no: string; adimlar: number[] }> => {
    const makineler: number[] = [];
    for (let i = 0; i < adimSayisi; i += 1) makineler.push(await makine());
    const r = await tx((db) => uretimEmriAc(db, kim('planlama_proje'), {
      malzemeNo: urunNo, adet, teslim: null, kaynakRotaRevizyonId: rev, isEmirleri: makineler.map((m, i) => adim(i + 1, m)), projeId,
    }));
    if (siparisSatiriId !== undefined) await o().sahip.sorgu('UPDATE uretim_emri SET siparis_satiri_id = $2 WHERE id = $1', [r.uretimEmriId, siparisSatiriId]);
    const no = (await o().sahip.tek<{ no: string }>('SELECT emir_no AS no FROM uretim_emri WHERE id = $1', [r.uretimEmriId]))!.no;
    return { id: r.uretimEmriId, no, adimlar: r.isEmriIdleri };
  };
  const ilkAdimiBitir = async (id: number, adet: number): Promise<void> => {
    await tx((db) => emirBaslat(db, yonetici, id));
    await tx((db) => emirSayim(db, yonetici, id, { tur: 'saglam', adet: 1 }));
    await tx((db) => kararliSayimiSonuclandir(db, yonetici.id, id, 'onay'));
    if (adet > 1) await tx((db) => emirSayim(db, yonetici, id, { tur: 'saglam', adet: adet - 1 }));
    await tx((db) => emirBitir(db, yonetici, id));
  };
  const hataliYaz = (ad: string, id: number, adet: number) => istek<HataliCevabi>(ad, 'POST', `/uretim-emirleri/${id}/hatali`, { hurdaNedeniKodu: 'IA-TK', adet, aciklama: null });

  before(async () => {
    ortam = await testVeritabaniKur('uretim_is_acma');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const yoneticiId = await tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    yonetici = (await tx((db) => kullaniciYukle(db, yoneticiId)))!;
    await girisYap('yonetici');
    projeId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORN.IA', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    for (const rol of ['planlama_proje', 'operator', 'kalite', 'cam']) await kisiEkle(rol, rol);
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('IA-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    await ortam.sahip.sorgu("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('IA-TK', 'Deneme takım kırılması', 900)");
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-', 0) ON CONFLICT (onek) DO NOTHING");
    urunNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('ia-1', 'mamul', 'ORN-', 1, 'aktif', '{"id":"ia-1","com":{"ad":"Örnek flanş"}}', $1, $1) RETURNING no`, [yoneticiId]))!.no;
    rev = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id",
      [urunNo, yoneticiId]))!.id;
    await makine('kalite');
  });
  after(async () => { await ortam?.kaldir(); });

  test('başlamamış emirde yeniden işleme nedeniyle kapalı, ek adım açık; okuma yetkisi olmayan göremez', async () => {
    const e = await ac(5);
    const d = await durumu(e.id);
    assert.deepEqual([d.emir.emirNo, d.emir.adet, d.emir.durum, d.emir.ustEmirNo, d.emir.siparis], [e.no, 5, 'planli', null, null]);
    assert.deepEqual([d.rework.yol, d.rework.engel], ['yok', REWORK_BASLAMADI]);
    assert.deepEqual(d.ekAdim, { yol: 'form', engel: null });
    assert.deepEqual([d.partiler, d.rework.kayitlar], [[], []]);
    assert.equal((await istek('operator', 'GET', `/adimli-emirler/${e.id}/is-acma`)).durum, 403);
    assert.equal((await istek('operator', 'GET', '/adimli-emirler/is-acma')).durum, 403);
    assert.equal((await istek('planlama_proje', 'GET', '/adimli-emirler/999999/is-acma')).durum, 404);
  });

  test('süren emirde hatalı kaydı: terminal yetkisi olan (operatör, kaliteci) ayırır, adım yazan ayıramaz; karardan sonra doldurulacak adım görünür', async () => {
    const e = await ac(9);
    await ilkAdimiBitir(e.id, 9);
    assert.deepEqual([(await durumu(e.id)).rework.engel, (await durumu(e.id)).emir.durum], [REWORK_SUREN_YOK, 'basladi'], 'iki operasyon arasında ayrılacak yer yok');
    await tx((db) => emirBaslat(db, yonetici, e.id));
    const suren = await durumu(e.id);
    assert.equal(suren.rework.yol, 'form');
    assert.deepEqual(suren.rework.adimlar.map((a) => [a.opNo, a.engel]), [[10, REWORK_OP_BITTI], [20, null], [30, REWORK_OP_BEKLIYOR]]);
    const nedenler = suren.rework.nedenler.map((n) => n.kod);
    assert.ok(nedenler.includes('IA-TK'));
    assert.deepEqual(SABIT_HURDA_KODLARI.filter((k) => nedenler.includes(k)), [], 'yalnız fasondan yazılan neden seçilmez');

    assert.equal((await hataliYaz('planlama_proje', e.id, 2)).durum, 403);
    const h = await hataliYaz('kalite', e.id, 2);
    assert.equal(h.durum, 200, JSON.stringify(h.govde));

    const bekleyen = await durumu(e.id);
    assert.deepEqual(bekleyen.rework.kayitlar.map((k) => [k.id, k.adet, k.opNo, k.neden, k.karar, k.hedefEmir.id, k.adimDolu]),
      [[h.govde.kayitId, 2, 20, 'Deneme takım kırılması', null, h.govde.hedefEmir.id, false]]);
    assert.equal(bekleyen.rework.yol, 'form', 'karar bekleyen kayıt yeni ayırmayı kapatmaz');
    assert.deepEqual(bekleyen.partiler.map((p) => [p.id, p.adet]), [[h.govde.hedefEmir.id, 2]]);
    assert.deepEqual(bekleyen.ekAdim, { yol: 'parti', engel: null });

    await tx((db) => hataliKarariVer(db, yonetici, h.govde.kayitId, { karar: 'rework', not: null, ncrKimlik: null }));
    for (const id of [e.id, h.govde.hedefEmir.id]) {
      const [kayit] = (await durumu(id)).rework.kayitlar;
      assert.deepEqual([kayit?.karar, kayit?.adimDolu, kayit?.yazilanIs, kayit?.hedefEmir.id], ['rework', false, null, h.govde.hedefEmir.id]);
    }
    const [kayit] = (await durumu(e.id)).rework.kayitlar;
    const doldur = async (kaynak: { tur: 'makine'; id: number } | null) => {
      const c = await istek('planlama_proje', 'POST', `/adimli-emirler/${kayit!.hedefEmir.id}/is-emirleri/${kayit!.reworkIsEmriId}/rework-adimi`, {
        ad: 'Takım izi giderme', operasyonTipiId: tipId, kaynak, ayarSuresiDk: '5', birimSureDk: '2.5', terminGun: null, aciklama: 'ORN çapak', surum: (await durumu(e.id)).rework.kayitlar[0]!.hedefEmir.surum,
      });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return (await durumu(e.id)).rework.kayitlar[0];
    };
    const makinesiz = await doldur(null);
    assert.equal(makinesiz?.adimDolu, false, 'makinesi seçilmeyen adım plana girmez');
    const { ayarSuresiDk, birimSureDk, ...yazilan } = makinesiz!.yazilanIs!;
    assert.deepEqual([yazilan, Number(ayarSuresiDk), Number(birimSureDk)], [{ ad: 'Takım izi giderme', operasyonTipiId: tipId, aciklama: 'ORN çapak' }, 5, 2.5]);
    assert.equal((await doldur({ tur: 'makine', id: await makine() }))?.adimDolu, true);
  });

  test('hurda kararı verilen kayıt listeden kalkar', async () => {
    const e = await ac(4);
    await tx((db) => emirBaslat(db, yonetici, e.id));
    const h = await hataliYaz('operator', e.id, 1);
    assert.equal(h.durum, 200, JSON.stringify(h.govde));
    assert.equal((await durumu(e.id)).rework.kayitlar.length, 1);
    await tx((db) => hataliKarariVer(db, yonetici, h.govde.kayitId, { karar: 'hurda', not: null, ncrKimlik: null }));
    assert.deepEqual((await durumu(e.id)).rework.kayitlar, []);
  });

  test('duran operasyonda ayırma kapalıdır, nedeni yazar', async () => {
    const e = await ac(4);
    await tx((db) => emirBaslat(db, yonetici, e.id));
    const neden = (await o().sahip.tek<{ id: number }>('SELECT id FROM durus_nedeni WHERE aktif ORDER BY id LIMIT 1'))!.id;
    await tx((db) => emirDurdur(db, yonetici, e.id, neden));
    const d = await durumu(e.id);
    assert.deepEqual([d.rework.yol, d.rework.engel], ['yok', REWORK_SUREN_YOK]);
    assert.match(d.rework.adimlar[0]?.engel ?? '', /^Duruşta/, 'operasyonun satırında nedeni yazar');
    assert.notEqual((await hataliYaz('operator', e.id, 1)).durum, 200, 'komut da reddeder');
  });

  test('geri alınan kayıt, adımı başlamış rework ve iptal partinin kaydı listede yoktur', async () => {
    const ayir = async (): Promise<{ id: number; h: HataliCevabi }> => {
      const e = await ac(4);
      await tx((db) => emirBaslat(db, yonetici, e.id));
      const h = await hataliYaz('operator', e.id, 1);
      assert.equal(h.durum, 200, JSON.stringify(h.govde));
      assert.equal((await durumu(e.id)).rework.kayitlar.length, 1);
      return { id: e.id, h: h.govde };
    };
    const geri = await ayir();
    await tx((db) => hataliKaydiIptal(db, kim('operator').id, geri.id, geri.h.kayitId));
    assert.deepEqual((await durumu(geri.id)).rework.kayitlar, []);

    const basladi = await ayir();
    await tx((db) => hataliKarariVer(db, yonetici, basladi.h.kayitId, { karar: 'rework', not: null, ncrKimlik: null }));
    const [bekleyen] = (await durumu(basladi.id)).rework.kayitlar;
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'calisiyor', baslama = now() WHERE id = $1", [bekleyen!.reworkIsEmriId]);
    assert.deepEqual((await durumu(basladi.id)).rework.kayitlar, []);

    const kapali = await ayir();
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [kapali.h.hedefEmir.id]);
    assert.deepEqual((await durumu(kapali.id)).rework.kayitlar, []);
  });

  test('biten ve iptal emrin nedenleri', async () => {
    const biten = await ac(2, 1);
    await ilkAdimiBitir(biten.id, 2);
    const d = await durumu(biten.id);
    assert.deepEqual([d.emir.durum, d.rework.yol, d.rework.engel, d.ekAdim], ['bitti', 'uygunsuzluk', REWORK_BITTI, { yol: 'yok', engel: ACIK_DEGIL }]);
    const iptal = await ac(2);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [iptal.id]);
    assert.deepEqual([(await durumu(iptal.id)).rework.engel, (await durumu(iptal.id)).ekAdim.engel], [REWORK_IPTAL, ACIK_DEGIL]);
  });

  test('okumanın "açık" dediği yere ek adım gerçekten eklenir, "parti sorulur" dediği yere eklenmez', async () => {
    const e = await ac(6);
    const ek = (surum: number) => ({ oncekiOpNo: 30, opNo: 35, ad: 'Çapak alma', operasyonTipiId: tipId, kaynak: null, ayarSuresiDk: null, birimSureDk: null, terminGun: null, tur: 'ek' as const, ekAciklama: null, surum });
    const acik = await durumu(e.id);
    assert.equal(acik.ekAdim.yol, 'form');
    await tx((db) => ekAdimEkle(db, kim('planlama_proje'), e.id, ek(acik.emir.surum) as unknown as Parameters<typeof ekAdimEkle>[3]));
    await tx((db) => emirBaslat(db, yonetici, e.id));
    assert.equal((await hataliYaz('operator', e.id, 1)).durum, 200);
    const bolunmus = await durumu(e.id);
    assert.equal(bolunmus.ekAdim.yol, 'parti');
    await assert.rejects(tx((db) => ekAdimEkle(db, kim('planlama_proje'), e.id, { ...ek(bolunmus.emir.surum), oncekiOpNo: 35, opNo: 40 } as unknown as Parameters<typeof ekAdimEkle>[3])), { message: KOL_ALT_PARTILI });
  });

  test('arama: boşken açık kök emirler; no, parça ve sipariş ya da müşteriyle bulur; sipariş yalnız okuyabilene gider', async () => {
    const firma = (await o().sahip.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('Örnek Müşteri Şirketi', 'musteri', $1) RETURNING id", [yonetici.id]))!.id;
    const siparis = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO siparisler_siparis (no, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id) VALUES ('ORN-S-77', $1, '2026-01-05', '2026-02-05', 20, $2) RETURNING id", [firma, yonetici.id]))!.id;
    const satir = (await o().sahip.tek<{ id: number }>("INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar) VALUES ($1, 1, $2, 5) RETURNING id", [siparis, urunNo]))!.id;
    const bagli = await ac(5, 1, satir);
    const biten = await ac(1, 1);
    await ilkAdimiBitir(biten.id, 1);

    const hepsi = (await ara('')).emirler;
    assert.ok(hepsi.some((x) => x.id === bagli.id));
    assert.ok(hepsi.every((x) => x.ustEmirNo === null && x.durum !== 'bitti' && x.durum !== 'iptal' && !x.arsiv));
    assert.deepEqual((await ara(biten.no)).emirler[0]?.id, biten.id, 'biten emir aranınca gelir');
    assert.ok((await ara('ORNEK FLANS')).emirler.length > 1, 'Türkçe harf farkı aranmaz');
    for (const metin of ['orn-s-77', 'müşteri şirketi']) assert.deepEqual((await ara(metin, 'yonetici')).emirler.map((x) => [x.id, x.siparis]), [[bagli.id, { no: 'ORN-S-77', musteri: 'Örnek Müşteri Şirketi' }]], metin);
    assert.deepEqual((await ara('100%')).emirler, [], 'yüzde işareti joker değildir');

    assert.equal(kim('cam').islemler.includes('siparisler.oku'), false, 'cam siparişi okumaz; okursa bu denemeye başka rol gerekir');
    assert.deepEqual((await ara('orn-s-77', 'cam')).emirler, []);
    assert.equal((await durumu(bagli.id, 'cam')).emir.siparis, null);
  });

  test('arama: açık emir bitenden önce gelir; deneme işaretli ve malzemesi olmayan emir görünmez', async () => {
    const ekle = async (no: string, ek: { durum?: string; malzeme?: number | null } = {}) => (await o().sahip.tek<{ id: number }>(
      `INSERT INTO uretim_emri (emir_no, parca_no, parca_ad, adet, acan_id, malzeme_no, arsiv, istasyon_id, durum, baslama, bitis, saglam_adet)
       VALUES ($1, 'P', 'Deneme', 1, $2, $3, $3::int IS NULL, CASE WHEN $3::int IS NULL THEN (SELECT min(id) FROM istasyon) END, $4::text, CASE WHEN $4::text = 'bitti' THEN now() END, CASE WHEN $4::text = 'bitti' THEN now() END, CASE WHEN $4::text = 'bitti' THEN 1 END) RETURNING id`,
      [no, yonetici.id, ek.malzeme === undefined ? urunNo : ek.malzeme, ek.durum ?? 'planli']))!.id;
    const acik = await ekle('ORN-SIRA-1');
    const biten = await ekle('ORN-SIRA-2', { durum: 'bitti' });
    const deneme = await ekle('ORN-SIRA-3');
    await ekle('ORN-SIRA-4', { malzeme: null });
    await o().sahip.sorgu("INSERT INTO ayarlar_deneme_isareti (tur, kimlik, isaretleyen_id) VALUES ('uretim_emri', $1, $2)", [String(deneme), yonetici.id]);
    assert.deepEqual((await ara('orn-sira')).emirler.map((x) => x.id), [acik, biten]);
  });

  test('sınırdan çok emirde "daha var" der', async () => {
    await o().sahip.sorgu(
      `INSERT INTO uretim_emri (emir_no, parca_no, parca_ad, adet, acan_id, malzeme_no) SELECT 'ORN-COK-' || n, 'P', 'Deneme', 1, $1, $2 FROM generate_series(1, $3::int) AS n`,
      [yonetici.id, urunNo, IS_ACMA_ARAMA_SINIRI + 1]);
    const c = await ara('orn-cok');
    assert.deepEqual([c.emirler.length, c.dahaVar], [IS_ACMA_ARAMA_SINIRI, true]);
    assert.equal((await ara('orn-cok-7')).dahaVar, false);
  });
});
