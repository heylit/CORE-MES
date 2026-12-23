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
import type { HataliKarari } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { OperatorOzetiCevabi } from '#paylasilan/sozlesme/arkon.ts';
import type { RaporCevabi } from '#paylasilan/sozlesme/rapor.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import {
  aralikAdetleri, emirBaslat, emirBitir, emirSayim, gunlukAralikAdetleri, isEmriKaynagiYaz, isEmriMakineAdetleri, istasyonSayimAnlari, kararliSayimiSonuclandir, kirilimStandartSureleri,
  kisininGunlukIsEmirleri, kisininHurdaNedenleri, kisininIsEmirleri, makineSayimAnlari, planPaylariCozucusu, standartSureler, uretimEmriAc,
} from './disari.ts';
import type { SayimKirilimi } from './disari.ts';
import { hataliKarariVer, hataliKaydet, hataliKaydiIptal } from './hatali-parca.ts';
import { kisiSaglamlariGetir, makineSaglamlariGetir } from './sorgular.ts';

// 4830, 4831: hatalı ayrılan parçanın kararı makine, istasyon ve kişi sayılarında parçanın ayrıldığı yere ve ana yazılır. Aksi yazılmadıkça
// OP20'de O kişisi M2'de 5 sağlam (birim süre 6 dk) girer, 2 parça ayırır; kararı Q (yönetici) verir. Adlar uydurmadır.
const PAROLA = 'dogru-parola-1';
const BAS = '2000-01-01T00:00:00Z';
const SON = '2100-01-01T00:00:00Z';
const KARARLAR: readonly HataliKarari[] = ['hurda', 'red', 'kabul', 'sartli_kabul', 'rework'];

describe('hatalı parçanın kararı makine, istasyon ve kişi sayılarında (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let q: Kullanici;
  let O: Kullanici;
  let P: Kullanici;
  let projeId = 0;
  let tipId = 0;
  let urunNo = 0;
  let rev = 0;
  let nedenId = 0;
  let kalite = { ist: 0, makine: 0, kod: '' };
  let sayac = 0;
  const cerezler = new Map<number, string>();

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const tx = <T>(is: (db: Db) => Promise<T>): Promise<T> => o().vt.tx(is);

  async function oku<T>(kisi: Kullanici, yol: string): Promise<T> {
    const c = await app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: cerezler.get(kisi.id) ?? '', [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } });
    assert.equal(c.statusCode, 200, c.body);
    return c.json<T>();
  }
  async function girisYap(id: number, kullaniciAdi: string): Promise<Kullanici> {
    const giris = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(giris.statusCode, 200);
    cerezler.set(id, String(giris.headers['set-cookie']).split(';')[0] ?? '');
    return (await tx((db) => kullaniciYukle(db, id)))!;
  }
  async function operatorEkle(kullaniciAdi: string): Promise<Kullanici> {
    const rol = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'operator'");
    const yr = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    const id = await tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, q.id, yeni, rol!.id);
      await rolAl(db, q.id, yeni, yr!.id);
      return yeni;
    });
    return girisYap(id, kullaniciAdi);
  }
  async function istasyon(tip = 'talasli'): Promise<{ ist: number; makine: number; kod: string }> {
    sayac += 1;
    const im = (await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`KSM${sayac}`, 'Deneme Merkezi']))!.id;
    const kod = `KSI${sayac}`;
    const ist = (await o().sahip.tek<{ id: number }>('INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) VALUES ($1, $2, $3, $4) RETURNING id', [kod, `Deneme ${sayac}`, im, tip]))!.id;
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi', [ist]);
    const makine = (await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`KSK${sayac}`, 'Tezgah', ist]))!.id;
    return { ist, makine, kod };
  }

  interface Kurulum { emir: number; op10: number; op20: number; a: { ist: number; makine: number; kod: string }; b: { ist: number; makine: number; kod: string } }
  async function kur(adet = 12, saglam = 5): Promise<Kurulum> {
    const [a, b] = [await istasyon(), await istasyon()];
    const r = await tx((db) => uretimEmriAc(db, q, {
      malzemeNo: urunNo, adet, teslim: null, kaynakRotaRevizyonId: rev, projeId, isEmirleri: [a, b].map((m, i) => ({
        sira: i + 1, opNo: (i + 1) * 10, ad: `Adım ${i + 1}`, operasyonTipiId: tipId, kaynak: { tur: 'makine' as const, id: m.makine },
        ayarSuresiDk: '0', birimSureDk: '6', terminGun: null, bagimlilik: 'bekleyen' as const, devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
      })),
    }));
    const emir = r.uretimEmriId;
    // OP10 başka makinede ve P'nin adınadır: O'nun sayıları yalnız OP20'den gelir.
    await tx((db) => emirBaslat(db, P, emir));
    await tx((db) => emirSayim(db, P, emir, { tur: 'saglam', adet: 1 }));
    await tx((db) => kararliSayimiSonuclandir(db, q.id, emir, 'onay'));
    if (adet > 1) await tx((db) => emirSayim(db, P, emir, { tur: 'saglam', adet: adet - 1 }));
    await tx((db) => emirBitir(db, P, emir));
    await tx((db) => emirBaslat(db, O, emir));
    if (saglam > 0) await tx((db) => emirSayim(db, O, emir, { tur: 'saglam', adet: saglam }));
    return { emir, op10: r.isEmriIdleri[0]!, op20: r.isEmriIdleri[1]!, a, b };
  }
  const ayir = async (emir: number, adet: number, kisi = O, ek: { payNo?: number; isEmriId?: number } = {}): Promise<number> =>
    (await tx((db) => hataliKaydet(db, kisi.id, emir, { hurdaNedeniKodu: 'KS-TK', adet, aciklama: null, ...ek }))).kayitId;
  const karar = (kayit: number, k: HataliKarari, kim = q) => tx((db) => hataliKarariVer(db, kim, kayit, { karar: k, not: k === 'sartli_kabul' ? 'ORN sapma' : null, ncrKimlik: null }));
  // Defter satırı değişmez; ayrılma anı yalnız testte, tetik kapatılarak seçilir.
  const aniYaz = async (kayit: number, an: string): Promise<void> => {
    await o().sahip.sorgu('ALTER TABLE uretim_emirleri_hatali_kaydi DISABLE TRIGGER uretim_emirleri_hatali_kaydi_karar_bir_kez');
    await o().sahip.sorgu('UPDATE uretim_emirleri_hatali_kaydi SET zaman = $2::timestamptz WHERE id = $1', [kayit, an]);
    await o().sahip.sorgu('ALTER TABLE uretim_emirleri_hatali_kaydi ENABLE TRIGGER uretim_emirleri_hatali_kaydi_karar_bir_kez');
  };

  const adet = async (kirilim: SayimKirilimi, id: number, bas = BAS, son = SON): Promise<[number, number] | null> => {
    const x = (await aralikAdetleri(o().vt, kirilim, [id], bas, son)).get(id);
    const g = (await gunlukAralikAdetleri(o().vt, kirilim, [id], [bas, son]))[0]?.get(id);
    assert.deepEqual(g, x, 'gün kırılımlı okuma aynı');
    return x === undefined ? null : [x.saglam, x.hurda];
  };
  // Makinenin bütün okumaları birbirine eşit olmalı: [sağlam, hurda, red, karar bekleyen].
  const makinede = async (makine: number, bas = BAS, son = SON): Promise<[number, number, number, number]> => {
    const l = (await makineSayimAnlari(o().vt, [makine], bas, son)).get(makine) ?? [];
    const t = (al: (x: (typeof l)[number]) => number): number => l.reduce((n, x) => n + al(x), 0);
    const [saglam, hurda] = await adet('makine', makine, bas, son) ?? [0, 0];
    assert.deepEqual([t((x) => x.saglam), t((x) => x.hurda)], [saglam, hurda]);
    const std = (await kirilimStandartSureleri(o().vt, 'makine', [makine], bas, son)).get(makine);
    assert.deepEqual([std?.standartSaniye ?? 0, std?.suresizSaglam ?? 0], [Math.round(t((x) => x.standartSaniye)), t((x) => x.suresizSaglam)]);
    return [saglam, hurda, t((x) => x.red), t((x) => x.kararBekleyen)];
  };
  const istasyonda = async (ist: number, bas = BAS, son = SON) => (await istasyonSayimAnlari(o().vt, [ist], bas, son)).get(ist) ?? [];
  const kiside = async (kisi: Kullanici, k: Kurulum) => {
    // Süren işin saniyesi now() ile sayılır: iki okuma aynı işlemde aynı anı görür.
    const [isler, gunluk] = await tx(async (db) => [await kisininIsEmirleri(db, kisi.id, BAS, SON), (await kisininGunlukIsEmirleri(db, kisi.id, [BAS, SON]))[0]] as const);
    assert.deepEqual(gunluk, isler, 'gün kırılımlı iş listesi aynı');
    return isler.filter((x) => x.uretimEmriId === k.emir).map((x) => [x.isEmriId, x.saglam, x.hurda] as const);
  };

  before(async () => {
    ortam = await testVeritabaniKur('hatali_karar_sayilari');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    const qId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    q = await girisYap(qId, 'yonetici');
    [O, P] = [await operatorEkle('oper1'), await operatorEkle('oper2')];
    projeId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('UE.KARAR', 'Deneme proje', $1) RETURNING id", [qId]))!.id;
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('KS-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    nedenId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('KS-TK', 'ORN takım', 900) RETURNING id"))!.id;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('KS-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    urunNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('ks-dnm-1', 'mamul', 'KS-DNM-', 1, 'aktif', $1, $2, $2) RETURNING no`, [JSON.stringify({ id: 'ks-dnm-1', com: { ad: 'ORN mamul' } }), qId]))!.no;
    rev = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id",
      [urunNo, qId]))!.id;
    kalite = await istasyon('kalite');
  });
  after(async () => { planPaylariCozucusu(null); await ortam?.kaldir(); });

  const BEKLENEN: Record<HataliKarari, { makine: [number, number, number, number]; std: number; liste: [number | null, number | null] }> = {
    hurda: { makine: [5, 2, 0, 0], std: 30, liste: [5, 2] },
    red: { makine: [5, 0, 2, 0], std: 30, liste: [5, null] },
    kabul: { makine: [7, 0, 0, 0], std: 42, liste: [7, null] },
    sartli_kabul: { makine: [7, 0, 0, 0], std: 42, liste: [7, null] },
    rework: { makine: [5, 0, 0, 0], std: 30, liste: [5, null] },
  };
  for (const k of KARARLAR) {
    test(`${k}: adet ayrıldığı makineye, istasyona ve kişiye bir kez yazılır; Kalite istasyonuna ve kararı verene yazılmaz; emrin adedi değişmez`, async () => {
      const x = await kur();
      const kayit = await ayir(x.emir, 2);
      const kaliteAdimi = (await o().vt.tek<{ id: number }>('SELECT kalite_is_emri_id AS id FROM uretim_emirleri_hatali_kaydi WHERE id = $1', [kayit]))!.id;
      assert.deepEqual(await makinede(x.b.makine), [5, 0, 0, 2]);
      const [once, kisiOnce] = [{ kalite: await adet('istasyon', kalite.ist), q: await adet('kisi', q.id) }, await adet('kisi', O.id)];
      const qStd = (await standartSureler(o().vt, [q.id], BAS, SON)).get(q.id);
      const nedenOnce = (await kisininHurdaNedenleri(o().vt, O.id, BAS, SON)).reduce((t, n) => t + n.adet, 0);
      await karar(kayit, k);

      const b = BEKLENEN[k];
      assert.deepEqual(await makinede(x.b.makine), b.makine);
      assert.equal((await kirilimStandartSureleri(o().vt, 'makine', [x.b.makine], BAS, SON)).get(x.b.makine)?.standartSaniye, b.std * 60);
      assert.deepEqual(await adet('istasyon', x.b.ist), [b.makine[0], b.makine[1]], 'istasyon makinesiyle aynı');
      assert.deepEqual((await istasyonda(x.b.ist)).filter((s) => s.tur !== 'saglam').map((s) => [s.tur, s.adet, s.hurdaNedeniId]),
        k === 'hurda' ? [['hurda', 2, nedenId]] : k === 'red' ? [['red', 2, null]] : [], 'redde neden boştur');
      assert.deepEqual({ kalite: await adet('istasyon', kalite.ist), q: await adet('kisi', q.id) }, once, 'Kalite istasyonu ve kararı veren değişmez');
      assert.deepEqual((await standartSureler(o().vt, [q.id], BAS, SON)).get(q.id), qStd);

      assert.deepEqual(await adet('kisi', O.id), [kisiOnce![0] + b.makine[0] - 5, kisiOnce![1] + b.makine[1]]);
      assert.deepEqual(await kiside(O, x), [[x.op20, ...b.liste]], 'iş listesinde hatalı adım, Kalite adımı değil');
      assert.deepEqual(await kiside(q, x), []);
      assert.equal((await kisininHurdaNedenleri(o().vt, O.id, BAS, SON)).reduce((t, n) => t + n.adet, 0) - nedenOnce, k === 'hurda' ? 2 : 0, 'neden yalnız hurdada');

      // İş emrinin, hedefin ve pay ilerlemesinin adedi yazılan sayımdır: karar Kalite adımında kalır.
      const saglamGecer = k !== 'hurda' && k !== 'red';
      assert.deepEqual(await adet('is_emri', x.op20), [5, 0]);
      assert.deepEqual(await adet('is_emri', kaliteAdimi), [saglamGecer ? 2 : 0, k === 'hurda' ? 2 : 0]);
      assert.deepEqual([...(await isEmriMakineAdetleri(o().vt, [x.op20], [BAS, SON]))[0]!.get(x.op20)!], [[x.b.makine, 5]]);
      assert.deepEqual([await tx((db) => kisiSaglamlariGetir(db, [x.op20])), (await tx((db) => makineSaglamlariGetir(db, [x.op20]))).map((m) => m.saglam)],
        [[{ isEmriId: x.op20, kisiId: O.id, saglam: 5 }], [5]]);
      const defter = await o().vt.tek<{ kisi: number; ist: number }>('SELECT kisi_id AS kisi, istasyon_id AS ist FROM uretim_sayimi WHERE is_emri_id = $1', [kaliteAdimi]);
      assert.deepEqual(defter, { kisi: q.id, ist: kalite.ist }, 'defterde kararı veren ve Kalite istasyonu durur');
    });
  }

  test('rework: parça tekrar işlenince o makinenin sağlamıdır; tekrarda P ayırıp hurda olursa hurda P\'nindir', async () => {
    // Ana emir OP20'yi 10 sağlamla bitirir; ayrılan 2 parçanın kolu rework'ü başka makinede, OP20 tekrarını yine M2'de geçer.
    const tekrarda = async (): Promise<{ x: Kurulum; kol: number; tekrar: number }> => {
      const x = await kur();
      const kayit = await ayir(x.emir, 2);
      await karar(kayit, 'rework');
      assert.deepEqual(await makinede(x.b.makine), [5, 0, 0, 0]);
      await tx((db) => emirSayim(db, O, x.emir, { tur: 'saglam', adet: 5 }));
      await tx((db) => emirBitir(db, O, x.emir));
      const kol = (await o().vt.tek<{ kol: number }>('SELECT hedef_emir_id AS kol FROM uretim_emirleri_hatali_kaydi WHERE id = $1', [kayit]))!.kol;
      const baska = await istasyon();
      const [rw, tekrar] = (await o().vt.sorgu<{ id: number }>("SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND durum = 'bekliyor' ORDER BY sira", [kol])).map((i) => i.id);
      await tx((db) => isEmriKaynagiYaz(db, q, rw!, { tur: 'makine', id: baska.makine }));
      await tx((db) => isEmriKaynagiYaz(db, q, tekrar!, { tur: 'makine', id: x.b.makine }));
      await tx((db) => emirBaslat(db, P, kol));
      await tx((db) => emirSayim(db, P, kol, { tur: 'saglam', adet: 2 }));
      await tx((db) => emirBitir(db, P, kol));
      await tx((db) => emirBaslat(db, P, kol));
      return { x, kol, tekrar: tekrar! };
    };
    const saglam = await tekrarda();
    await tx((db) => emirSayim(db, P, saglam.kol, { tur: 'saglam', adet: 2 }));
    assert.deepEqual(await makinede(saglam.x.b.makine), [12, 0, 0, 0]);

    const { x, kol, tekrar } = await tekrarda();
    await karar(await ayir(kol, 2, P), 'hurda');
    assert.deepEqual(await makinede(x.b.makine), [10, 2, 0, 0], 'hurda 4 değil');
    const pIsleri = (await kisininIsEmirleri(o().vt, P.id, BAS, SON)).filter((i) => i.isEmriId === tekrar).map((i) => [i.saglam, i.hurda]);
    assert.deepEqual([await kiside(O, x), pIsleri], [[[x.op20, 10, null]], [[null, 2]]]);
  });

  test('gün ve vardiya ayrılma anıdır: dün 23:50\'de ayrılıp sonra hurda denen parça dünün sayısıdır; sınır anı bir güne düşer', async () => {
    const x = await kur();
    const kayit = await ayir(x.emir, 2);
    await karar(kayit, 'hurda');
    const [dun, bugun, yarin] = ['2026-10-05T00:00:00+03:00', '2026-10-06T00:00:00+03:00', '2026-10-07T00:00:00+03:00'];
    await aniYaz(kayit, '2026-10-05T23:50:00+03:00');
    assert.deepEqual([await makinede(x.b.makine, dun, bugun), await makinede(x.b.makine, bugun, yarin)], [[0, 2, 0, 0], [0, 0, 0, 0]]);
    assert.deepEqual([await adet('kisi', O.id, dun, bugun), await adet('kisi', O.id, bugun, yarin), await adet('kisi', q.id, dun, yarin)], [[0, 2], null, null]);
    assert.deepEqual([(await istasyonda(x.b.ist, dun, bugun)).map((s) => s.adet), await istasyonda(x.b.ist, bugun, yarin)], [[2], []]);
    // Aralık başlangıcı dahil, bitişi hariçtir.
    await aniYaz(kayit, bugun);
    assert.deepEqual([await makinede(x.b.makine, dun, bugun), await makinede(x.b.makine, bugun, yarin)], [[0, 0, 0, 0], [0, 2, 0, 0]]);
  });

  test('kararsız kayıt yalnız karar bekleyendir: kişinin işi listede, sayısı boş; geri alınan hiçbir yerde yok; karar tek işlemde yer değiştirir', async () => {
    const x = await kur(12, 0);
    const donen = await ayir(x.emir, 1);
    await tx((db) => hataliKaydiIptal(db, O.id, x.emir, donen));
    assert.deepEqual([await makinede(x.b.makine), await adet('istasyon', x.b.ist)], [[0, 0, 0, 0], null]);
    const kayit = await ayir(x.emir, 2);
    assert.deepEqual(await makinede(x.b.makine), [0, 0, 0, 2]);
    assert.equal(await adet('istasyon', x.b.ist), null, 'kararsız parça sıfır diye yazılmaz');
    assert.deepEqual(await kiside(O, x), [[x.op20, null, null]]);
    await tx(async (db) => {
      await hataliKarariVer(db, q, kayit, { karar: 'hurda', not: null, ncrKimlik: null });
      assert.deepEqual(await makinede(x.b.makine), [0, 0, 0, 2], 'başka bağlantı karar yazılana kadar bekleyen görür');
    });
    assert.deepEqual(await makinede(x.b.makine), [0, 2, 0, 0]);

    // Adımda çalışmadan ayıranın da işi listededir; rework kararı parçayı listeden çıkarır ve hiçbir yere sıfır yazmaz.
    const y = await kur(12, 0);
    const pninki = await ayir(y.emir, 2, P);
    const op20si = async () => (await kiside(P, y)).filter(([i]) => i === y.op20);
    assert.deepEqual(await op20si(), [[y.op20, null, null]]);
    await karar(pninki, 'rework');
    assert.deepEqual([await op20si(), await adet('istasyon', y.b.ist), await adet('makine', y.b.makine)], [[], null, null]);
  });

  test('iki kez sayılmaz: bütün parça hatalıyken eski iş emirsiz kullanım Kalite sayımını makineye taşımaz; ilk parça reddi, doğrudan hurda ve elle açılmış kontrol adımı bugünkü gibi', async () => {
    const x = await kur(2, 0);
    await o().sahip.sorgu(
      "INSERT INTO uretim_emirleri_makine_kullanimi (emir_id, istasyon_id, makine_id, kisi_id, baslama, bitis, kapatan_id) VALUES ($1, $2, $3, $4, now() - interval '1 hour', now(), $4)",
      [x.emir, x.b.ist, x.b.makine, O.id]);
    const kayit = await ayir(x.emir, 2);
    assert.equal((await o().vt.tek<{ e: number }>('SELECT hedef_emir_id AS e FROM uretim_emirleri_hatali_kaydi WHERE id = $1', [kayit]))!.e, x.emir, 'kol açılmaz, emrin kendisindedir');
    await karar(kayit, 'hurda');
    assert.deepEqual(await makinede(x.b.makine), [0, 2, 0, 0]);

    const y = await kur(12, 0);
    await tx((db) => emirSayim(db, O, y.emir, { tur: 'saglam', adet: 1 }, { isEmriId: y.op20, kararBekliyor: true }));
    await tx((db) => kararliSayimiSonuclandir(db, q.id, y.emir, 'ret'));
    await tx((db) => emirSayim(db, O, y.emir, { tur: 'hurda', adet: 1, hurdaNedeniId: nedenId }));
    assert.deepEqual(await makinede(y.b.makine), [0, 1, 1, 0]);
    const once = await adet('istasyon', kalite.ist) ?? [0, 0];
    await o().sahip.sorgu("INSERT INTO uretim_sayimi (emir_id, is_emri_id, kisi_id, istasyon_id, tur, adet) VALUES ($1, $2, $3, $4, 'saglam', 3)", [y.emir, y.op10, q.id, kalite.ist]);
    assert.deepEqual(await adet('istasyon', kalite.ist), [once[0] + 3, once[1]], 'süzgeç istasyona değil kaydın adımına bakar');
  });

  test('bölünmüş adımda her payın hatalısı kendi makinesindedir; makinesi bilinmeyen kayıt makineye yazılmaz, istasyonda ve kişide kalır', async () => {
    const x = await kur();
    const [m1, m2] = [await istasyon(), await istasyon()];
    planPaylariCozucusu(async () => new Map([[x.op20, [{ no: 1, adet: 6, makineId: m1.makine, kisiId: null }, { no: 2, adet: 6, makineId: m2.makine, kisiId: null }]]]));
    try {
      const [k1, k2] = [await ayir(x.emir, 1, O, { payNo: 1, isEmriId: x.op20 }), await ayir(x.emir, 2, P, { payNo: 2, isEmriId: x.op20 })];
      await karar(k1, 'hurda');
      await karar(k2, 'hurda');
    } finally { planPaylariCozucusu(null); }
    assert.deepEqual([await makinede(m1.makine), await makinede(m2.makine), await makinede(x.b.makine)], [[0, 1, 0, 0], [0, 2, 0, 0], [5, 0, 0, 0]]);
    assert.deepEqual([await kiside(O, x), (await kiside(P, x)).find(([i]) => i === x.op20)], [[[x.op20, 5, 1]], [x.op20, null, 2]], 'ayıranın, adımdaki herkesin değil');

    const y = await kur();
    const kayit = await ayir(y.emir, 2);
    await o().sahip.sorgu('ALTER TABLE uretim_emirleri_hatali_kaydi DISABLE TRIGGER uretim_emirleri_hatali_kaydi_karar_bir_kez');
    await o().sahip.sorgu('UPDATE uretim_emirleri_hatali_kaydi SET makine_id = NULL WHERE id = $1', [kayit]);
    await o().sahip.sorgu('ALTER TABLE uretim_emirleri_hatali_kaydi ENABLE TRIGGER uretim_emirleri_hatali_kaydi_karar_bir_kez');
    await karar(kayit, 'hurda');
    assert.deepEqual([await makinede(y.b.makine), await adet('istasyon', y.b.ist), await kiside(O, y)], [[5, 0, 0, 0], [5, 2], [[y.op20, 5, 2]]]);
  });

  test('ayıran kendi kararını da verirse adet bir kez yazılır', async () => {
    const x = await kur();
    const once = (await adet('kisi', q.id)) ?? [0, 0];
    await karar(await ayir(x.emir, 2, q), 'hurda');
    assert.deepEqual([await adet('kisi', q.id), await kiside(q, x)], [[once[0], once[1] + 2], [[x.op20, null, 2]]]);
  });

  test('ekranlar aynı sayıyı verir: Raporlar hatalı adımın istasyonunda, red nedeniyle değil "Kalite reddi" diye; Özetim ile ana sayfa kartı eşit; izde kararı veren kalır', async () => {
    const x = await kur();
    const y = await kur();
    const qOnce = (await oku<{ bugunSaglam: number | null }>(q, '/uretim-emirleri/ozet')).bugunSaglam;
    await karar(await ayir(x.emir, 2), 'kabul');
    await karar(await ayir(y.emir, 1), 'hurda');
    await karar(await ayir(y.emir, 2), 'red');
    const simdi = Date.now();
    const sinirlar = `${simdi - 86_400_000},${simdi + 60_000}`;
    const rapor = async (kod: string) => {
      const r = await oku<RaporCevabi>(q, `/oee/rapor?sinirlar=${sinirlar}&istasyon=${kod}`);
      return { adet: r.istasyonlar.map((i) => [i.saglam, i.hurda]), nedenler: r.hurdaNedenleri };
    };
    assert.deepEqual(await rapor(x.b.kod), { adet: [[7, 0]], nedenler: [] });
    assert.deepEqual(await rapor(y.b.kod), { adet: [[5, 3]], nedenler: [{ ad: 'Kalite reddi', adet: 2 }, { ad: 'ORN takım', adet: 1 }] });
    assert.deepEqual((await rapor(kalite.kod)).nedenler, []);

    const ozetim = await oku<OperatorOzetiCevabi>(O, '/arkon/operator-ozeti?donem=gun');
    assert.equal(ozetim.saglam, (await oku<{ bugunSaglam: number | null }>(O, '/uretim-emirleri/ozet')).bugunSaglam);
    assert.equal((await oku<{ bugunSaglam: number | null }>(q, '/uretim-emirleri/ozet')).bugunSaglam, qOnce, 'kabul kararı verenin kartına girmez');
    const iz = await o().vt.sorgu<{ kisi: number }>('SELECT karar_kisi_id AS kisi FROM uretim_emirleri_hatali_kaydi WHERE uretim_emri_id = ANY($1::int[])', [[x.emir, y.emir]]);
    assert.deepEqual([...new Set(iz.map((i) => i.kisi))], [q.id]);
  });
});
