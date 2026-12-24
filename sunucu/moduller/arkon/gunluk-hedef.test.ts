import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { gunlukHedefCevabi } from '#paylasilan/sozlesme/gunluk-hedef.ts';
import type { GunlukHedefCevabi } from '#paylasilan/sozlesme/gunluk-hedef.ts';
import { haftalikHedefSemasi } from '#paylasilan/sozlesme/uretim-emirleri-haftalik.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { emirBaslat, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import { gunlukHedefKaydet, gunlukHedefleri } from './gunluk-hedef.ts';
import { haftalikHedef } from './haftalik-hedef.ts';

const PAROLA = 'dogru-parola-1';
// Saate bağlı olmasın: sabit, geçmiş bir gün; plan yeri o günün 09:00-11:00'ı (tesis saati).
const TARIH = '2026-03-10';
const HAFTA_GUNU = 2; // Salı (1 = pazartesi)
const saat = (ss: string, gun = TARIH): string => `${gun}T${ss}:00+03:00`;

interface Cevap<T = unknown> { durum: number; govde: T }

// 4640: Raporlar > Günlük hedef okuma ucu. Plan yeri olan makine satırında iş görünür; Pano yetkisi olmayan 403, oturumsuz 401.
describe('arkon günlük hedef (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let denemeProjeId = 0;
  let yonetici = '';
  let sayac = 0;
  let vardiyaId = 0;

  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  const sahip = (): TestVeritabani['sahip'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı.');
    return ortam.sahip;
  };

  async function girisCerezi(kullaniciAdi: string): Promise<string> {
    const cevap = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(cevap.statusCode, 200);
    return String(cevap.headers['set-cookie']).split(';')[0] ?? '';
  }

  async function istek<T = unknown>(cerez: string | null, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap<T>> {
    const cevap = await app.inject({
      method: yontem, url: `/api${yol}`, headers: cerez ? { cookie: cerez } : {}, ...(govde === undefined ? {} : { payload: govde as object }),
    });
    return { durum: cevap.statusCode, govde: (cevap.body ? cevap.json() : undefined) as T };
  }

  async function kisiKur(kullaniciAdi: string, islemler: string[]): Promise<string> {
    const yoneticiRolu = await vt().tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    const gecici = await vt().tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $2) RETURNING id', [`gecici_${kullaniciAdi}`, kullaniciAdi]);
    if (!yoneticiRolu || !gecici) throw new Error('rol kurulamadı');
    for (const islem of islemler) await vt().sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [gecici.id, islem]);
    await vt().tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, yeni, gecici.id);
      await rolAl(db, yoneticiId, yeni, yoneticiRolu.id);
    });
    return girisCerezi(kullaniciAdi);
  }

  // Vardiyalı makinenin iş merkezinde TARIH'in haftagününe 08:00-17:00 vardiyası (12:00-12:30 molalı, net 510 dk) bağlanır.
  async function yeniKisi(): Promise<number> {
    return vt().tx(async (db) => yoneticiOlustur(db, { ad: `Deneme Kisi ${String((sayac += 1))}`, kullaniciAdi: `ghk${String(sayac)}`, parola: PAROLA }));
  }

  async function makineKur(vardiyali = false): Promise<{ id: number; kod: string; merkezId: number }> {
    const merkez = await istek<{ id: number }>(yonetici, 'POST', '/is-merkezleri', { kod: `GM${(sayac += 1)}`, ad: 'Hedef merkezi' });
    const ist = await istek<{ id: number }>(yonetici, 'POST', '/istasyonlar', { kod: `GI${(sayac += 1)}`, ad: 'Hedef istasyonu', isMerkeziId: merkez.govde.id, tip: 'talasli' });
    assert.equal(ist.durum, 200, JSON.stringify(ist.govde));
    if (vardiyali) {
      if (vardiyaId === 0) {
        vardiyaId = (await sahip().tek<{ id: number }>("INSERT INTO vardiya (ad, baslangic, bitis, aktif) VALUES ('Hedef gunduz', '08:00', '17:00', true) RETURNING id"))!.id;
        await sahip().sorgu("INSERT INTO vardiya_molasi (vardiya_id, baslangic, bitis) VALUES ($1, '12:00', '12:30')", [vardiyaId]);
      }
      await sahip().sorgu('INSERT INTO vardiya_matrisi (is_merkezi_id, gun, vardiya_id) VALUES ($1, $2, $3)', [merkez.govde.id, HAFTA_GUNU, vardiyaId]);
    }
    const kod = `GK${(sayac += 1)}`;
    const id = (await sahip().tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [kod, 'Tezgah', ist.govde.id]))!.id;
    await sahip().sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [yoneticiId, ist.govde.id]);
    return { id, kod, merkezId: merkez.govde.id };
  }

  // Tek adımlı emir (ayar 30 dk, birim 5 dk); plan verilirse canlı planda TARIH'in o saatlerine yerleşir.
  async function emirKur(makineId: number, { adet = 10, plan = ['09:00', '11:00'] as readonly [string, string] | null } = {}): Promise<{ emirId: number; isEmriId: number; emirNo: string }> {
    sayac += 1;
    const tip = (await sahip().tek<{ id: number }>('INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, $2, $3) RETURNING id', [`GT${sayac}`, 'Deneme tipi', 'TAL']))!.id;
    await sahip().sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('GHD-', 0) ON CONFLICT (onek) DO NOTHING");
    const kart = (await sahip().tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'mamul', 'GHD-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`ghd-${sayac}`, sayac, JSON.stringify({ id: `ghd-${sayac}`, com: { ad: `Hedef ${sayac}` } }), yoneticiId],
    ))!.no;
    await sahip().sorgu("INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, acan_kisi_id) VALUES ($1, 'mamul', 'A', $2)", [kart, yoneticiId]);
    const revizyon = (await sahip().tek<{ id: number }>("SELECT id FROM rota_revizyonu WHERE malzeme_id = $1 AND harf = 'A'", [kart]))!.id;
    const { uretimEmriId } = await vt().tx(async (db) => uretimEmriAc(db, (await kullaniciYukle(db, yoneticiId))!, {
      projeId: denemeProjeId, malzemeNo: kart, adet, teslim: null, kaynakRotaRevizyonId: revizyon,
      isEmirleri: [{
        sira: 1, opNo: 10, ad: 'Freze', operasyonTipiId: tip, kaynak: { tur: 'makine' as const, id: makineId }, ayarSuresiDk: '30', birimSureDk: '5',
        terminGun: null, bagimlilik: 'bekleyen' as const, devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
      }],
    }));
    const isEmriId = (await sahip().tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1', [uretimEmriId]))!.id;
    if (plan !== null) {
      await sahip().sorgu(
        `INSERT INTO plan_yerlesimi (is_emri_id, makine_id, kisi_id, baslangic, bitis, yazan_kisi_id)
         VALUES ($1, $2, NULL, $3::timestamptz, $4::timestamptz, $5)`,
        [isEmriId, makineId, saat(plan[0]), saat(plan[1]), yoneticiId],
      );
    }
    const emirNo = (await sahip().tek<{ emir_no: string }>('SELECT emir_no FROM uretim_emri WHERE id = $1', [uretimEmriId]))!.emir_no;
    return { emirId: uretimEmriId, isEmriId, emirNo };
  }

  const hedefler = (cerez: string | null, tarih = TARIH): Promise<Cevap<GunlukHedefCevabi>> =>
    istek<GunlukHedefCevabi>(cerez, 'GET', `/arkon/gunluk-hedefler?tarih=${tarih}`);

  before(async () => {
    ortam = await testVeritabaniKur('arkongunlukhedef');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    denemeProjeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ARKON.GH', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    yonetici = await girisCerezi('yonetici');
  });

  after(async () => {
    await ortam?.kaldir();
  });

  test('plan yeri olan makine satırında iş görünür; başka günde görünmez; cevap sözleşmeye uyar', async () => {
    const makine = await makineKur();
    const bos = await makineKur();
    const is = await emirKur(makine.id);

    const r = await hedefler(yonetici);
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    assert.equal(gunlukHedefCevabi.safeParse(r.govde).success, true);
    assert.equal(r.govde.tarih, TARIH);
    const satir = r.govde.kaynaklar.find((k) => k.tur === 'makine' && k.id === makine.id);
    assert.ok(satir, 'aktif makine satırı gelir');
    assert.equal(satir.kod, makine.kod);
    assert.equal(satir.istasyon, 'Hedef istasyonu');
    assert.deepEqual(satir.isler.map((x) => [x.isEmriId, x.emirNo, x.opNo, x.durum, x.planDisi]), [[is.isEmriId, is.emirNo, 10, 'bekliyor', false]]);
    assert.equal(satir.isler[0]!.planBaslangic, new Date(saat('09:00')).toISOString());
    assert.equal(satir.yapilan, 0);
    assert.equal(satir.kesin, null, 'başlamamış işte kesin hedef yoktur');
    const bosSatir = r.govde.kaynaklar.find((k) => k.tur === 'makine' && k.id === bos.id);
    assert.ok(bosSatir);
    assert.deepEqual(bosSatir.isler, []);
    assert.notEqual(bosSatir.neden, null, 'işi olmayan makinede neden yazılır, sıfır uydurulmaz');
    assert.equal(bosSatir.planlanan, null);

    const ertesi = await hedefler(yonetici, '2026-03-11');
    assert.equal(ertesi.durum, 200);
    assert.deepEqual(ertesi.govde.kaynaklar.find((k) => k.tur === 'makine' && k.id === makine.id)?.isler, []);
  });

  const sayim = async (emirId: number, isEmriId: number, tur: 'saglam' | 'hurda', adet: number, zaman: string) => {
    const istasyon = (await sahip().tek<{ istasyon_id: number }>('SELECT m.istasyon_id FROM uretim_emirleri_is_emri i JOIN makine m ON m.id = i.makine_id WHERE i.id = $1', [isEmriId]))!.istasyon_id;
    const neden = tur === 'hurda'
      ? (await sahip().tek<{ id: number }>("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ($1, 'Ölçü dışı', $2) RETURNING id", [`GH-H${(sayac += 1)}`, 900 + sayac]))!.id
      : null;
    await sahip().sorgu(
      `INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, hurda_nedeni_id, duzeltme, zaman, is_emri_id)
       VALUES ($1, $2, $3, $4, $5, $6, false, $7::timestamptz, $8)`,
      [emirId, yoneticiId, istasyon, tur, adet, neden, zaman, isEmriId],
    );
  };
  const baslat = (emirId: number, makineId: number, an: string) =>
    vt().tx(async (db) => emirBaslat(db, (await kullaniciYukle(db, yoneticiId))!, emirId, [makineId], an));
  const makineSatiri = (r: GunlukHedefCevabi, id: number) => r.kaynaklar.find((k) => k.tur === 'makine' && k.id === id);

  // Test bakışı (4640 D2): servis bağlantısının yolları gerçek veritabanında.
  test('molalı vardiya, başlamış iş ve sayım, plan dışı iş, kişi ataması, vardiyasız makine', async () => {
    const molali = await makineKur(true);
    const calisan = await makineKur(true);
    const plansiz = await makineKur(true);
    const vardiyasiz = await makineKur(false);
    const kisi = await yeniKisi();
    // Planlanan: 08:00-17:00 yer, molalı vardiyada net 510 dk - 30 hazırlık = 480 / 5 = 96.
    const planli = await emirKur(molali.id, { adet: 500, plan: ['08:00', '17:00'] });
    // Başlamış: önceki gün 50 iyi; o gün 7 iyi + 3 hurda. 09:00'da başladı, önceki sayım olduğu için hazırlık yok:
    // kalan vardiya 450 dk / 5 = 90, emrin kalanı 100 - 50 = 50 ile sınırlı.
    const basladi = await emirKur(calisan.id, { adet: 100, plan: ['08:00', '17:00'] });
    await baslat(basladi.emirId, calisan.id, saat('09:00'));
    await sayim(basladi.emirId, basladi.isEmriId, 'saglam', 50, saat('15:00', '2026-03-09'));
    await sayim(basladi.emirId, basladi.isEmriId, 'saglam', 7, saat('10:00'));
    await sayim(basladi.emirId, basladi.isEmriId, 'hurda', 3, saat('10:30'));
    // Plan dışı: plan yeri yok, o gün makinede başlatıldı.
    const disi = await emirKur(plansiz.id, { adet: 20, plan: null });
    await baslat(disi.emirId, plansiz.id, saat('10:00'));
    // Vardiyasız makinede plan yeri olsa da hedef verilmez.
    await emirKur(vardiyasiz.id, { adet: 500, plan: ['08:00', '17:00'] });
    await sahip().sorgu("INSERT INTO makine_kisi (makine_id, kisi_id, baslangic, yuzde) VALUES ($1, $2, '2026-03-01', 100)", [molali.id, kisi]);

    // Gün içindeki canlı hesap: servis TARIH 18:00'de okunur (geçmiş gün kayıttan gelir, aşağıdaki D5 testi).
    const r = { govde: await vt().tx((db) => gunlukHedefleri(db, { tarih: TARIH }, Date.parse(saat('18:00')))) };
    assert.equal(r.govde.hesap, 'canli');
    assert.equal(gunlukHedefCevabi.safeParse(r.govde).success, true);

    const m = makineSatiri(r.govde, molali.id)!;
    assert.equal(m.vardiya, '08:00–17:00');
    assert.equal(m.vardiyaDk, 510);
    assert.equal(m.planlanan, 96);
    assert.deepEqual(m.isler.map((x) => [x.isEmriId, x.planlanan, x.kesin]), [[planli.isEmriId, 96, null]]);

    const c = makineSatiri(r.govde, calisan.id)!;
    assert.deepEqual(c.isler.map((x) => [x.isEmriId, x.durum, x.yapilan, x.kesin]), [[basladi.isEmriId, 'calisiyor', 7, 50]], 'yapılan yalnız o günün iyisi; hurda ve önceki gün sayılmaz');
    assert.equal(c.yapilan, 7);
    assert.equal(c.kesin, 50);

    const p = makineSatiri(r.govde, plansiz.id)!;
    assert.deepEqual(p.isler.map((x) => [x.isEmriId, x.planDisi, x.planBaslangic]), [[disi.isEmriId, true, null]]);

    const v = makineSatiri(r.govde, vardiyasiz.id)!;
    assert.equal(v.neden, 'Vardiya tanımlı değil');
    assert.equal(v.vardiya, null);
    assert.equal(v.planlanan, null);

    const k = r.govde.kaynaklar.find((x) => x.tur === 'kisi' && x.id === kisi);
    assert.ok(k, 'makine ataması olan kişinin satırı gelir');
    assert.deepEqual(k.makineler, [molali.kod]);
    assert.deepEqual(k.isler.map((x) => [x.isEmriId, x.planlanan]), [[planli.isEmriId, 96]], 'kişi satırında makinenin işi aynı sayıyla');
  });

  // 4712 D0: bölünmüş iş iki makinede görünür; yapılan sayımın makinesine gider, toplamda bir kez sayılır (canlı ve kayıtlı gün).
  test('iki makineye bölünmüş iş: planlanan parçasıyla, yapılan ve kesin toplamda bir kez', async () => {
    const GUN = '2026-03-24';
    const m1 = await makineKur(true);
    const m2 = await makineKur(true);
    const is = await emirKur(m1.id, { adet: 80, plan: null });
    await sahip().sorgu(
      `INSERT INTO plan_yerlesimi (is_emri_id, makine_id, kisi_id, baslangic, bitis, yazan_kisi_id) VALUES ($1, $2, NULL, $3::timestamptz, $4::timestamptz, $5)`,
      [is.isEmriId, m1.id, saat('08:00', GUN), saat('17:00', GUN), yoneticiId],
    );
    for (const [no, m] of [[1, m1.id], [2, m2.id]] as const) {
      await sahip().sorgu(
        `INSERT INTO plan_yerlesim_parcasi (is_emri_id, parca_no, adet, makine_id, baslangic, bitis) VALUES ($1, $2, 40, $3, $4::timestamptz, $5::timestamptz)`,
        [is.isEmriId, no, m, saat('08:00', GUN), saat('17:00', GUN)],
      );
    }
    await vt().tx(async (db) => emirBaslat(db, (await kullaniciYukle(db, yoneticiId))!, is.emirId, [m1.id], saat('08:00', GUN)));
    await sayim(is.emirId, is.isEmriId, 'saglam', 35, saat('10:00', GUN));
    // 11:00'de iş makine 2'ye geçer; sonraki sayım oraya yazılır.
    await sahip().sorgu('UPDATE uretim_emirleri_makine_kullanimi SET bitis = $2::timestamptz, kapatan_id = $3 WHERE is_emri_id = $1 AND bitis IS NULL', [is.isEmriId, saat('11:00', GUN), yoneticiId]);
    await sahip().sorgu(
      `INSERT INTO uretim_emirleri_makine_kullanimi (emir_id, is_emri_id, istasyon_id, makine_id, kisi_id, baslama)
       SELECT $1, $2, m.istasyon_id, m.id, $5, $4::timestamptz FROM makine m WHERE m.id = $3`,
      [is.emirId, is.isEmriId, m2.id, saat('11:00', GUN), yoneticiId],
    );
    await sayim(is.emirId, is.isEmriId, 'saglam', 25, saat('12:00', GUN));
    // Hurda yapılana girmez, makine payına da.
    await sayim(is.emirId, is.isEmriId, 'hurda', 4, saat('12:30', GUN));
    const an = Date.parse(saat('16:00', GUN));
    const canli = await vt().tx((db) => gunlukHedefleri(db, { tarih: GUN }, an));
    const ikisi = (r: GunlukHedefCevabi) => [m1.id, m2.id].map((id) => { const k = makineSatiri(r, id)!; return [k.planlanan, k.kesin, k.yapilan]; });
    assert.deepEqual(ikisi(canli), [[40, 40, 35], [40, 40, 25]]);
    await vt().tx((db) => gunlukHedefKaydet(db, an));
    const kayitli = await vt().tx((db) => gunlukHedefleri(db, { tarih: GUN }, an + 86_400_000));
    assert.equal(kayitli.hesap, 'kayit');
    assert.deepEqual(ikisi(kayitli).map(([p, , y]) => [p, y]), [[40, 35], [40, 25]]);
    assert.equal(ikisi(kayitli).reduce((t, [, k]) => t + (k ?? 0), 0), 80);
  });

  test('4987: bölünmüş işin dünkü üretimi kendi parçasından düşülür; dün biten parça bugün geride görünmez', async () => {
    const [DUN, GUN] = ['2026-03-30', '2026-03-31'];
    const [m1, m2] = [await makineKur(true), await makineKur(true)];
    const is = await emirKur(m1.id, { adet: 80, plan: null });
    await sahip().sorgu(
      `INSERT INTO plan_yerlesimi (is_emri_id, makine_id, kisi_id, baslangic, bitis, yazan_kisi_id) VALUES ($1, $2, NULL, $3::timestamptz, $4::timestamptz, $5)`,
      [is.isEmriId, m1.id, saat('08:00', DUN), saat('17:00', GUN), yoneticiId],
    );
    // Birinci parça dün başlar, bugün 08:40'ta biter; ikincisi bugündür.
    for (const [no, adet, m, bas, bit] of [[1, 40, m1.id, saat('08:00', DUN), saat('08:40', GUN)], [2, 40, m2.id, saat('08:00', GUN), saat('17:00', GUN)]] as const) {
      await sahip().sorgu('INSERT INTO plan_yerlesim_parcasi (is_emri_id, parca_no, adet, makine_id, baslangic, bitis) VALUES ($1, $2, $3, $4, $5::timestamptz, $6::timestamptz)', [is.isEmriId, no, adet, m, bas, bit]);
    }
    await vt().tx(async (db) => emirBaslat(db, (await kullaniciYukle(db, yoneticiId))!, is.emirId, [m1.id], saat('08:00', DUN)));
    await sayim(is.emirId, is.isEmriId, 'saglam', 40, saat('16:00', DUN));
    const satirlar = async (gun: string, ss: string) => {
      const r = await vt().tx((db) => gunlukHedefleri(db, { tarih: gun }, Date.parse(saat(ss, gun))));
      return [m1.id, m2.id].map((id) => { const i = makineSatiri(r, id)!.isler[0]; return i === undefined ? null : [i.planlanan, i.kesin, i.planaGore]; });
    };
    const [biten, suren] = await satirlar(GUN, '10:00');
    assert.deepEqual(biten, [0, 0, 0]);
    // İkinci parça bütünüyle bugündedir: dünkü 40 adet ondan düşülmez.
    assert.deepEqual(suren!.slice(0, 2), [40, 40]);
  });

  for (const [ad, birinci, ikinci, dunku, beklenen] of [
    ['dün biten parçanın üretimi bugünkü parçadan düşülmez', ['2026-02-02', '08:00', '2026-02-02', '17:00'], ['2026-02-03', '08:00', '2026-02-03', '17:00'], 40, [undefined, 40]],
    ['üretim, önce başlayan parçadan değil yapıldığı makinenin parçasından düşülür', ['2026-02-03', '08:00', '2026-02-03', '17:00'], ['2026-02-02', '08:00', '2026-02-03', '17:00'], 10, [30, 40]],
  ] as const) test(`4987: ${ad}`, async () => {
    const [m1, m2] = [await makineKur(true), await makineKur(true)];
    const is = await emirKur(m1.id, { adet: 80, plan: null });
    await sahip().sorgu('INSERT INTO plan_yerlesimi (is_emri_id, makine_id, kisi_id, baslangic, bitis, yazan_kisi_id) VALUES ($1, $2, NULL, $3::timestamptz, $4::timestamptz, $5)',
      [is.isEmriId, m1.id, saat('08:00', '2026-02-02'), saat('17:00', '2026-02-03'), yoneticiId]);
    for (const [no, m, [basGun, bas, bitGun, bit]] of [[1, m1.id, birinci], [2, m2.id, ikinci]] as const) {
      await sahip().sorgu('INSERT INTO plan_yerlesim_parcasi (is_emri_id, parca_no, adet, makine_id, baslangic, bitis) VALUES ($1, $2, 40, $3, $4::timestamptz, $5::timestamptz)', [is.isEmriId, no, m, saat(bas, basGun), saat(bit, bitGun)]);
    }
    await vt().tx(async (db) => emirBaslat(db, (await kullaniciYukle(db, yoneticiId))!, is.emirId, [m1.id], saat('08:00', '2026-02-02')));
    await sayim(is.emirId, is.isEmriId, 'saglam', dunku, saat('16:00', '2026-02-02'));
    const r = await vt().tx((db) => gunlukHedefleri(db, { tarih: '2026-02-03' }, Date.parse(saat('10:00', '2026-02-03'))));
    assert.deepEqual([m1.id, m2.id].map((id) => makineSatiri(r, id)!.isler[0]?.planlanan ?? undefined), beklenen);
  });

  // 4640 D5 (Risk koşulları): gün başı görüntüsü bir kez, kesin ilk değer, okuma yazmaz, tablo yalnız eklenir.
  test('geçmiş gün kayıttan: plan taşınsa da gün başı sayısı ve iş bir kez; kesin ilk değer; okuma yazmaz; güncelleme ve silme yok', async () => {
    const GUN = '2026-03-17';
    const an = (ss: string) => Date.parse(saat(ss, GUN));
    const kaydet = (ss: string) => vt().tx((db) => gunlukHedefKaydet(db, an(ss)));
    // Önceki testlerin günlerce açık kalan işleri de o günün kesin satırını alır; sayım bu testin işleriyle sınırlıdır.
    let isler: number[] = [];
    const satirSayisi = async () => Number((await sahip().tek<{ n: string }>('SELECT count(*) AS n FROM arkon_gunluk_hedef WHERE tarih = $1 AND is_emri_id = ANY($2::int[])', [GUN, isler]))!.n);
    const m1 = await makineKur(true);
    const m2 = await makineKur(true);
    const m3 = await makineKur(true);
    const planli = await emirKur(m1.id, { adet: 500, plan: null });
    await sahip().sorgu(
      `INSERT INTO plan_yerlesimi (is_emri_id, makine_id, kisi_id, baslangic, bitis, yazan_kisi_id) VALUES ($1, $2, NULL, $3::timestamptz, $4::timestamptz, $5)`,
      [planli.isEmriId, m1.id, saat('08:00', GUN), saat('17:00', GUN), yoneticiId],
    );
    const basla = await emirKur(m3.id, { adet: 100, plan: null });
    isler = [planli.isEmriId, basla.isEmriId];

    assert.equal((await kaydet('07:00')).planlanan, 1);
    assert.equal((await kaydet('07:10')).planlanan, 0, 'gün başı görüntüsü bir kez alınır');
    assert.equal(await satirSayisi(), 1);

    // Plan gün içinde makine 2'ye taşınır: sonraki koşu planlananı yeniden yazmaz.
    await sahip().sorgu('UPDATE plan_yerlesimi SET makine_id = $2 WHERE is_emri_id = $1', [planli.isEmriId, m2.id]);
    await baslat(basla.emirId, m3.id, saat('09:00', GUN));
    assert.equal((await kaydet('09:30')).planlanan, 0);
    assert.equal(await satirSayisi(), 2, 'başlayan işin kesin satırı');
    // Süre sonradan değişir: ilk kesin kalır (ilk başlamadaki hedef).
    await sahip().sorgu("UPDATE uretim_emirleri_is_emri SET birim_sure_dk = 10 WHERE id = $1", [basla.isEmriId]);
    await kaydet('15:00');
    assert.equal(await satirSayisi(), 2);

    const once = await satirSayisi();
    const r = await hedefler(yonetici, GUN);
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    assert.equal(r.govde.hesap, 'kayit');
    assert.equal(gunlukHedefCevabi.safeParse(r.govde).success, true);
    assert.equal(await satirSayisi(), once, 'okuma yazmaz');
    assert.equal(makineSatiri(r.govde, m1.id)!.planlanan, 96, 'gün başındaki sayı');
    assert.deepEqual(makineSatiri(r.govde, m1.id)!.isler.map((i) => i.isEmriId), [planli.isEmriId]);
    const tasinan = makineSatiri(r.govde, m2.id)!;
    assert.equal(tasinan.planlanan, null);
    assert.equal(tasinan.isler[0]?.neden, 'Gün başı planında yoktu');
    // 09:00-17:00 net 450 dk, önceki sayım yok: 30 dk hazırlık düşülür, 420 / 5 = 84; emrin 100'ü sınır değil.
    assert.equal(makineSatiri(r.govde, m3.id)!.kesin, 84);

    await assert.rejects(vt().sorgu('UPDATE arkon_gunluk_hedef SET hedef = 1 WHERE tarih = $1', [GUN]));
    await assert.rejects(vt().sorgu('DELETE FROM arkon_gunluk_hedef WHERE tarih = $1', [GUN]));
    await assert.rejects(vt().sorgu('DELETE FROM arkon_gunluk_hedef_gunu WHERE tarih = $1', [GUN]));
    assert.equal(await satirSayisi(), once);
  });

  // 4712: haftalık raporun hedefi aynı kayıttan. 2026-W15: Pazartesi 2026-04-06; vardiya yalnız Salı, Çarşamba görüntüsü elle yazılır.
  test('haftalık hedef: günler Günlük hedef ile aynı sayı; ertesi güne kalan bir kez; plan dışı ve deneme işi; kayıtsız gün; bugünden sonrası yok', async () => {
    const [SALI, CARSAMBA, PERSEMBE] = ['2026-04-07', '2026-04-08', '2026-04-09'] as const;
    const aralik = { baslangic: '2026-04-06', bitis: '2026-04-12' };
    const yer = (isEmriId: number, makineId: number | null, kisiId: number | null) => sahip().sorgu(
      `INSERT INTO plan_yerlesimi (is_emri_id, makine_id, kisi_id, baslangic, bitis, yazan_kisi_id) VALUES ($1, $2, $3, $4::timestamptz, $5::timestamptz, $6)`,
      [isEmriId, makineId, kisiId, saat('08:00', SALI), saat('17:00', SALI), yoneticiId]);
    const m1 = await makineKur(true);
    const m2 = await makineKur(true);
    const kisi = await yeniKisi();
    const tekBasina = await yeniKisi();
    await sahip().sorgu("INSERT INTO makine_kisi (makine_id, kisi_id, baslangic, yuzde) VALUES ($1, $2, '2026-03-01', 100)", [m1.id, kisi]);
    const planli = await emirKur(m1.id, { adet: 110, plan: null });
    await yer(planli.isEmriId, m1.id, null);
    await sayim(planli.emirId, planli.isEmriId, 'saglam', 10, saat('10:00', '2026-04-03'));
    await vt().tx((db) => gunlukHedefKaydet(db, Date.parse(saat('07:00', SALI))));
    await baslat(planli.emirId, m1.id, saat('08:00', SALI));
    await sayim(planli.emirId, planli.isEmriId, 'saglam', 30, saat('10:00', SALI));
    await sayim(planli.emirId, planli.isEmriId, 'hurda', 4, saat('11:00', SALI));
    // Plan sonradan kalkar: kayıt kalır.
    await sahip().sorgu('DELETE FROM plan_yerlesimi WHERE is_emri_id = $1', [planli.isEmriId]);
    // Çarşamba: kalan 70 yeniden planda; m2'de plan dışı iş, bir de yalnız kişiye verilmiş iş.
    const kisininIsi = await emirKur(m2.id, { adet: 25, plan: null });
    await sahip().sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = NULL, kisi_id = $2 WHERE id = $1', [kisininIsi.isEmriId, tekBasina]);
    const disi = await emirKur(m2.id, { adet: 20, plan: null });
    const deneme = await emirKur(m2.id, { adet: 20, plan: null });
    for (const [tur, id, isEmriId, hedef] of [['makine', m1.id, planli.isEmriId, 70], ['makine', m2.id, deneme.isEmriId, 15], ['kisi', tekBasina, kisininIsi.isEmriId, 25]] as const) {
      await sahip().sorgu("INSERT INTO arkon_gunluk_hedef (tarih, kaynak_tur, kaynak_id, is_emri_id, tur, hedef) VALUES ($1, $2, $3, $4, 'planlanan', $5)", [CARSAMBA, tur, id, isEmriId, hedef]);
    }
    await sahip().sorgu('INSERT INTO arkon_gunluk_hedef_gunu (tarih) VALUES ($1)', [CARSAMBA]);
    await sayim(planli.emirId, planli.isEmriId, 'saglam', 60, saat('10:00', CARSAMBA));
    await baslat(disi.emirId, m2.id, saat('10:00', CARSAMBA));
    await sayim(disi.emirId, disi.isEmriId, 'saglam', 12, saat('11:00', CARSAMBA));

    // Perşembe önceki günün sayımından 5 geri alınır; o günün görüntüsü yoktur. An Cuma 18:00.
    const istasyonId = (await sahip().tek<{ istasyon_id: number }>('SELECT istasyon_id FROM makine WHERE id = $1', [m1.id]))!.istasyon_id;
    await sahip().sorgu(
      `INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, duzeltme, zaman, is_emri_id) VALUES ($1, $2, $3, 'saglam', -5, true, $4::timestamptz, $5)`,
      [planli.emirId, yoneticiId, istasyonId, saat('09:00', PERSEMBE), planli.isEmriId]);
    const an = Date.parse(saat('18:00', '2026-04-10'));
    const denemeli = await vt().tx((db) => haftalikHedef(db, aralik, an));
    assert.equal(denemeli.gunler[2]?.hedef, 110, 'işaretlenmeden önce deneme işi de hedefte');
    await sahip().sorgu("INSERT INTO ayarlar_deneme_isareti (tur, kimlik, isaretleyen_id) VALUES ('uretim_emri', $1, $2)", [String(deneme.emirId), yoneticiId]);
    const r = await vt().tx((db) => haftalikHedef(db, aralik, an));
    assert.equal(haftalikHedefSemasi.safeParse(r).success, true);
    // Önceki testlerin açık kalan işleri de haftaya girer; bu testin kaynakları denetlenir.
    const satir = (tur: 'makine' | 'kisi', id: number) => r.kaynaklar.find((k) => k.tur === tur && k.id === id)!;
    const hucreler = (tur: 'makine' | 'kisi', id: number) => satir(tur, id).gunler.map((c) => [c.hedef, c.yapilan, c.hedefsiz]);
    assert.deepEqual(r.gunler.map((g) => g.hal), ['kayit-yok', 'kayit', 'kayit', 'kayit-yok', 'kayit-yok', 'gelecek', 'gelecek']);
    assert.deepEqual(hucreler('makine', m1.id), [[null, 0, 0], [100, 30, 0], [70, 60, 0], [null, 0, -5], [null, 0, 0], [null, 0, 0], [null, 0, 0]]);
    // Hafta başında 100 kalmıştı: hedef 100 + 70 düz toplam değil.
    assert.deepEqual([satir('makine', m1.id).hedef, satir('makine', m1.id).devreden, satir('makine', m1.id).yapilan], [100, 70, 90]);
    assert.deepEqual(hucreler('makine', m2.id)[2], [null, 0, 12]);
    assert.deepEqual(satir('kisi', kisi).gunler, satir('makine', m1.id).gunler);
    assert.deepEqual(hucreler('kisi', tekBasina)[2], [25, 0, 0]);
    assert.deepEqual(r.eksikler.map((x) => [x.isEmriId, x.emirId, x.hedef, x.yapilan]).sort(), [[planli.isEmriId, planli.emirId, 100, 85], [kisininIsi.isEmriId, kisininIsi.emirId, 25, 0]].sort());

    for (const [i, tarih] of [[1, SALI], [2, CARSAMBA], [3, PERSEMBE]] as const) {
      const g = await vt().tx((db) => gunlukHedefleri(db, { tarih }, an));
      assert.equal(gunlukHedefCevabi.safeParse(g).success, true, `${tarih} cevabı sözleşmeye uyar`);
      for (const [tur, id] of [['makine', m1.id], ['kisi', kisi], ['kisi', tekBasina]] as const) {
        const s = g.kaynaklar.find((k) => k.tur === tur && k.id === id);
        const c = satir(tur, id).gunler[i]!;
        assert.deepEqual([c.hedef, c.yapilan + c.hedefsiz], [s?.planlanan ?? null, s?.yapilan ?? 0], `${tarih} ${tur} ${String(id)}: rapor ile Günlük hedef aynı`);
      }
    }
    const once = await vt().tx((db) => haftalikHedef(db, { baslangic: '2026-01-05', bitis: '2026-01-11' }, an));
    assert.deepEqual([once.hedef, once.gunler.every((g) => g.hal === 'kayit-yok'), once.ilkKayit !== null && once.ilkKayit > '2026-01-11'], [null, true, true]);
  });

  test('reddedilen: Pano yetkisi olmayan 403; oturumsuz 401; geçersiz tarih 400', async () => {
    const yetkisiz = await kisiKur(`ghy${(sayac += 1)}`, ['arkon.operator', 'sayfa.uretim-terminali']);
    assert.equal((await hedefler(yetkisiz)).durum, 403);
    const amir = await kisiKur(`gha${(sayac += 1)}`, ['arkon.amir']);
    assert.equal((await hedefler(amir)).durum, 200, 'Pano rolü olan okur');
    assert.equal((await hedefler(null)).durum, 401);
    assert.equal((await hedefler(yonetici, '2026-13-40')).durum, 400);
  });
});
