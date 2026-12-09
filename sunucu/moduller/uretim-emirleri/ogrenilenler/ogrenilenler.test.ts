import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { HAZIRLIK_MADDELERI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { HazirlikMaddesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { dersSeridiCevabi, parcaOgrenilenleriCevabi } from '#paylasilan/sozlesme/uretim-ogrenilenleri.ts';
import type { DersSeridiCevabi, ParcaOgrenilenleriCevabi } from '#paylasilan/sozlesme/uretim-ogrenilenleri.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { uretimEmriAc } from '../disari.ts';
import type { IsEmriGirdisi } from '../disari.ts';
import { hazirlikCozucusuKaydet } from '../hazirlik.ts';
import type { HazirlikCozucusu } from '../hazirlik.ts';

const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T }

// 4320: öğrenilen tabloları (kısıtlar, yalnız bir kez kaldırma, onay izi tekliği), parçanın öğrenilenlerini ve geçmişini okuma ucu.
describe('uretim-emirleri öğrenilenler (4320, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let sayac = 0;
  let projeId = 0;
  let tipId = 0;
  const gercekCozuculer = new Map<HazirlikMaddesi, HazirlikCozucusu | null>();
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  let planlama: Kullanici | null = null;
  const yuklenen = new Map<string, Kullanici>();
  const planlamaci = (): Kullanici => {
    if (planlama === null) throw new Error('planlamacı yok');
    return planlama;
  };

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const kisi = (ad: string): number => {
    const k = kisiler.get(ad);
    if (k === undefined) throw new Error(`kişi yok: ${ad}`);
    return k;
  };
  async function istek<T = unknown>(ad: string, yol: string): Promise<Cevap<T>> {
    const c = await app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: cerezler.get(ad) ?? '' } });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  async function yaz<T = unknown>(ad: string, yol: string, govde?: unknown): Promise<Cevap<T>> {
    const c = await app.inject({
      method: 'POST', url: `/api${yol}`, headers: { cookie: cerezler.get(ad) ?? '', [ISTEK_KIMLIGI_BASLIGI]: randomUUID() },
      ...(govde === undefined ? {} : { payload: govde as object }),
    });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  async function giris(kullaniciAdi: string): Promise<void> {
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerezler.set(kullaniciAdi, String(g.headers['set-cookie']).split(';')[0] ?? '');
  }
  async function kisiEkle(kullaniciAdi: string, rolKodu: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    const yoneticiRolu = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    if (!rol || !yoneticiRolu) throw new Error('rol yok');
    const id = await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, yeni, rol.id);
      await rolAl(db, yoneticiId, yeni, yoneticiRolu.id);
      const k = await kullaniciYukle(db, yeni);
      if (k === null) throw new Error('kullanıcı yüklenemedi');
      if (rolKodu === 'planlama_proje') planlama = k;
      yuklenen.set(kullaniciAdi, k);
      return yeni;
    });
    kisiler.set(kullaniciAdi, id);
    await giris(kullaniciAdi);
  }
  async function kartKur(): Promise<number> {
    sayac += 1;
    const kimlik = `og-dnm-${String(sayac)}`;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'mamul', 'OG-DNM-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [kimlik, sayac, JSON.stringify({ id: kimlik, com: { ad: 'Deneme mamul' } }), yoneticiId]))!.no;
  }
  async function dersEkle(
    malzemeNo: number, yazanId: number, d: { metin?: string; etki?: string; kategori?: string; zaman?: string } = {},
  ): Promise<number> {
    return (await o().sahip.tek<{ id: number }>(
      `INSERT INTO uretim_emirleri_ders (malzeme_no, kategori, metin, etki, yazan_id, zaman) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [malzemeNo, d.kategori ?? 'takim', d.metin ?? 'ORN not', d.etki ?? 'bilgi', yazanId, d.zaman ?? '2026-01-05T08:00:00Z']))!.id;
  }
  const okunan = async (ad: string, malzemeNo: number): Promise<ParcaOgrenilenleriCevabi> => {
    const c = await istek<ParcaOgrenilenleriCevabi>(ad, `/uretim-emirleri/parca-ogrenilenleri?malzemeNo=${String(malzemeNo)}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return parcaOgrenilenleriCevabi.parse(c.govde);
  };
  const reddedilir = async (sql: string, degerler: unknown[], kisit: RegExp): Promise<void> => {
    await assert.rejects(o().sahip.sorgu(sql, degerler), (h: unknown) => kisit.test(String((h as { constraint?: string; message?: string }).constraint ?? (h as Error).message)));
  };

  async function makineKur(): Promise<{ makine: number; istasyon: number }> {
    sayac += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`OGM${String(sayac)}`, 'Deneme Merkezi']);
    const ist = await o().sahip.tek<{ id: number }>('INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ($1, $2, $3) RETURNING id', [`OGI${String(sayac)}`, `Deneme ${String(sayac)}`, im?.id]);
    if (!ist) throw new Error('istasyon kurulamadı');
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi ON CONFLICT DO NOTHING', [ist.id]);
    const m = await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`OGMK${String(sayac)}`, 'Tezgah', ist.id]);
    if (!m) throw new Error('makine kurulamadı');
    return { makine: m.id, istasyon: ist.id };
  }
  const adim = (sira: number, makineId: number, ayar: string | null, birim: string): IsEmriGirdisi => ({
    sira, opNo: sira * 10, ad: `Adım ${String(sira)}`, operasyonTipiId: tipId, kaynak: { tur: 'makine', id: makineId },
    ayarSuresiDk: ayar, birimSureDk: birim, terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
  });
  // Emir açılır, sonra sahip rolüyle "bitti" yapılır: sayım, makine süresi ve son durum doğrudan yazılır (geçmiş yalnız okur).
  async function bitmisEmir(malzemeNo: number, b: {
    adet: number; saglam: number; bitis: string; sayim?: { tur: 'saglam' | 'hurda'; adet: number }[]; makineDk?: number[]; not?: string;
  }): Promise<number> {
    const { makine, istasyon } = await makineKur();
    const rev = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', $2, 'iptal', $3, $3, now()) RETURNING id",
      [malzemeNo, `Z${String.fromCharCode(65 + (sayac % 26))}`, yoneticiId]))!.id;
    const r = await o().vt.tx((db) => uretimEmriAc(db, planlamaci(), {
      malzemeNo, adet: b.adet, teslim: null, kaynakRotaRevizyonId: rev, isEmirleri: [adim(1, makine, '10.00', '0.5'), adim(2, makine, null, '1.0')], projeId,
    }));
    const id = r.uretimEmriId;
    for (const s of b.sayim ?? []) {
      await o().sahip.sorgu("INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, hurda_nedeni_id) VALUES ($1, $2, $3, $4, $5, (SELECT min(id) FROM hurda_nedeni WHERE $4 = 'hurda'))",
        [id, yoneticiId, istasyon, s.tur, s.adet]);
    }
    for (const [i, dk] of (b.makineDk ?? []).entries()) {
      await o().sahip.sorgu(`INSERT INTO uretim_emirleri_makine_kullanimi (emir_id, is_emri_id, istasyon_id, makine_id, kisi_id, kapatan_id, baslama, bitis)
        VALUES ($1, $2, $3, $4, $5, $5, '2026-01-01T08:00:00Z', '2026-01-01T08:00:00Z'::timestamptz + make_interval(mins => $6))`, [id, r.isEmriIdleri[i], istasyon, makine, yoneticiId, dk]);
    }
    if (b.not !== undefined) await o().sahip.sorgu('INSERT INTO uretim_emri_son_durum (emir_id, metin, kisi_id) VALUES ($1, $2, $3)', [id, b.not, yoneticiId]);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'bitti', istasyon_id = NULL, saglam_adet = $2, baslama = '2026-01-01T07:00:00Z', bitis = $3 WHERE id = $1", [id, b.saglam, b.bitis]);
    return id;
  }

  before(async () => {
    for (const m of HAZIRLIK_MADDELERI) gercekCozuculer.set(m, hazirlikCozucusuKaydet(m, null));
    ortam = await testVeritabaniKur('uretim_ogrenilen');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    kisiler.set('yonetici', yoneticiId);
    await giris('yonetici');
    for (const r of ['planlama_proje', 'operator', 'kalite', 'depo']) await kisiEkle(r, r);
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('OG-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    projeId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('UE.OGR', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('OG-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
  });
  after(async () => {
    for (const [m, c] of gercekCozuculer) hazirlikCozucusuKaydet(m, c);
    await ortam?.kaldir();
  });

  test('göç: tablolar boş kurulur; metin, kategori, etki, OP ve malzeme kısıtları reddeder, geçerli satır girer', async () => {
    assert.equal((await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_emirleri_ders'))?.n, 0);
    assert.equal((await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_emirleri_ders_onay'))?.n, 0);
    const no = await kartKur();
    const ekle = 'INSERT INTO uretim_emirleri_ders (malzeme_no, kategori, metin, etki, yazan_id, op_no) VALUES ($1, $2, $3, $4, $5, $6)';
    await reddedilir(ekle, [no, 'takim', '   ', 'bilgi', yoneticiId, null], /uretim_emirleri_ders_metin/);
    await reddedilir(ekle, [no, 'takim', 'x'.repeat(501), 'bilgi', yoneticiId, null], /uretim_emirleri_ders_metin/);
    await reddedilir(ekle, [no, 'bilinmeyen', 'not', 'bilgi', yoneticiId, null], /uretim_emirleri_ders_kategori/);
    await reddedilir(ekle, [no, 'takim', 'not', 'zorunlu', yoneticiId, null], /uretim_emirleri_ders_etki/);
    await reddedilir(ekle, [no, 'takim', 'not', 'bilgi', yoneticiId, 0], /uretim_emirleri_ders_op/);
    await reddedilir(ekle, [2147483000, 'takim', 'not', 'bilgi', yoneticiId, null], /uretim_emirleri_ders_malzeme/);
    await o().sahip.sorgu(ekle, [no, 'takim', 'x'.repeat(500), 'uygulanmali', yoneticiId, 30]);
    await reddedilir('INSERT INTO uretim_emirleri_ders (malzeme_no, kategori, metin, etki, yazan_id, revizyon_kodu) VALUES ($1, $2, $3, $4, $5, $6)',
      [no, 'takim', 'not', 'bilgi', yoneticiId, 'B'], /uretim_emirleri_ders_revizyon_kaynakli/);
  });

  test('göç: metin değişmez; kaldırma bir kez ve yalnız kaldırma sütunlarıyla; satır boşaltılmaz', async () => {
    const no = await kartKur();
    const id = await dersEkle(no, yoneticiId, { metin: 'İlk metin' });
    await reddedilir("UPDATE uretim_emirleri_ders SET metin = 'Değişti' WHERE id = $1", [id], /değişmez/);
    await reddedilir('UPDATE uretim_emirleri_ders SET kaldiran_id = $2 WHERE id = $1', [id, yoneticiId], /uretim_emirleri_ders_kaldirma_butun/);
    await reddedilir("UPDATE uretim_emirleri_ders SET kaldiran_id = $2, kaldirma_zamani = now(), etki = 'uygulanmali' WHERE id = $1", [id, yoneticiId], /değişmez/);
    await o().sahip.sorgu('UPDATE uretim_emirleri_ders SET kaldiran_id = $2, kaldirma_zamani = now() WHERE id = $1', [id, yoneticiId]);
    await reddedilir('UPDATE uretim_emirleri_ders SET kaldiran_id = $2, kaldirma_zamani = now() WHERE id = $1', [id, kisi('kalite')], /değişmez/);
    const satir = await o().sahip.tek<{ metin: string; kaldiran: number }>('SELECT metin, kaldiran_id AS kaldiran FROM uretim_emirleri_ders WHERE id = $1', [id]);
    assert.deepEqual(satir, { metin: 'İlk metin', kaldiran: yoneticiId }, 'satır kalır, kaldıran yazılı');
    await reddedilir('TRUNCATE uretim_emirleri_ders CASCADE', [], /./);
    await reddedilir('UPDATE uretim_emirleri_ders SET emir_id = NULL WHERE id = $1', [id], /değişmez/);
  });

  test('göç (Risk n1): emir silinince not kalır, emir bağı boşalır; o emrin onay izi emirle gider', async () => {
    const no = await kartKur();
    const emir = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO uretim_emri (parca_no, parca_ad, adet, acan_id, malzeme_no) VALUES ('ORN-P', 'Deneme', 1, $1, $2) RETURNING id", [yoneticiId, no]))!.id;
    const id = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO uretim_emirleri_ders (malzeme_no, emir_id, kategori, metin, etki, yazan_id) VALUES ($1, $2, 'diger', 'Emirde yazıldı', 'uygulanmali', $3) RETURNING id",
      [no, emir, yoneticiId]))!.id;
    await o().sahip.sorgu('INSERT INTO uretim_emirleri_ders_onay (ders_id, emir_id, kisi_id) VALUES ($1, $2, $3)', [id, emir, yoneticiId]);
    await reddedilir('INSERT INTO uretim_emirleri_ders_onay (ders_id, emir_id, kisi_id) VALUES ($1, $2, $3)', [id, emir, yoneticiId], /uretim_emirleri_ders_onay_tek/);
    await reddedilir('UPDATE uretim_emirleri_ders SET emir_id = NULL, metin = $2 WHERE id = $1', [id, 'x'], /değişmez/);
    const baska = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO uretim_emri (parca_no, parca_ad, adet, acan_id, malzeme_no) VALUES ('ORN-P', 'Deneme', 1, $1, $2) RETURNING id", [yoneticiId, no]))!.id;
    await reddedilir('UPDATE uretim_emirleri_ders SET emir_id = $2 WHERE id = $1', [id, baska], /değişmez/);
    await o().sahip.sorgu('DELETE FROM uretim_emri WHERE id = $1', [emir]);
    const kalan = await o().sahip.tek<{ emir: number | null; metin: string }>('SELECT emir_id AS emir, metin FROM uretim_emirleri_ders WHERE id = $1', [id]);
    assert.deepEqual(kalan, { emir: null, metin: 'Emirde yazıldı' }, 'not kalır, bağ boşalır');
    assert.equal((await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_emirleri_ders_onay WHERE ders_id = $1', [id]))?.n, 0, 'onay izi emirle gider');
  });

  test('okuma: not yokken boş liste; notlar yeniden eskiye, kaldırılan görünmez; yazan ve revizyon döner', async () => {
    const no = await kartKur();
    assert.deepEqual((await okunan('planlama_proje', no)).dersler, [], 'ilk üretim: liste boş');
    const eski = await dersEkle(no, kisi('kalite'), { metin: 'Eski not', etki: 'uygulanmali', kategori: 'fikstur' });
    const yeni = await dersEkle(no, kisi('planlama_proje'), { metin: 'Yeni not', zaman: '2026-01-06T08:00:00Z' });
    const kaldirilan = await dersEkle(no, kisi('planlama_proje'), { metin: 'Kaldırılan not' });
    await o().sahip.sorgu('UPDATE uretim_emirleri_ders SET kaldiran_id = $2, kaldirma_zamani = now() WHERE id = $1', [kaldirilan, yoneticiId]);
    const c = await okunan('planlama_proje', no);
    assert.deepEqual(c.dersler.map((d) => d.id), [yeni, eski]);
    const e = c.dersler[1];
    assert.deepEqual([e?.metin, e?.etki, e?.kategori, e?.yazan, e?.revizyonKodu, e?.emirId, e?.opNo], ['Eski not', 'uygulanmali', 'fikstur', 'Deneme kalite', null, null, null]);
    assert.equal(c.dersler[0]?.zaman !== undefined && Date.parse(c.dersler[0].zaman), Date.parse('2026-01-06T08:00:00Z'));
    assert.deepEqual((await okunan('planlama_proje', await kartKur())).dersler, [], 'başka parçanın notu gelmez');
  });

  test('okuma bayrakları: kaldırabilir yazan ya da yönetici; yazabilir emir düzenleme ya da kalite yazma', async () => {
    const no = await kartKur();
    await dersEkle(no, kisi('kalite'));
    const kaldirabilir = async (ad: string) => (await okunan(ad, no)).dersler[0]?.kaldirabilir;
    assert.equal(await kaldirabilir('kalite'), true, 'yazan');
    assert.equal(await kaldirabilir('yonetici'), true, 'yönetici');
    assert.equal(await kaldirabilir('planlama_proje'), false, 'başkası');
    assert.equal((await okunan('planlama_proje', no)).yazabilir, true, 'emir düzenleme');
    assert.equal((await okunan('kalite', no)).yazabilir, true, 'kalite yazma');
  });

  test('yetki: emri okuyamayan 403; oturumsuz 401; geçersiz malzeme no 400', async () => {
    const no = await kartKur();
    const okuyamayan = await istek('operator', `/uretim-emirleri/parca-ogrenilenleri?malzemeNo=${String(no)}`);
    assert.equal(okuyamayan.durum, 403, JSON.stringify(okuyamayan.govde));
    assert.equal((await app.inject({ method: 'GET', url: `/api/uretim-emirleri/parca-ogrenilenleri?malzemeNo=${String(no)}` })).statusCode, 401);
    assert.equal((await istek('planlama_proje', '/uretim-emirleri/parca-ogrenilenleri?malzemeNo=abc')).durum, 400);
    assert.equal((await istek('planlama_proje', '/uretim-emirleri/parca-ogrenilenleri')).durum, 400);
  });

  test('geçmiş: ilk üretimde boş; bitmiş emirler yeniden eskiye, başka parçanın emri gelmez', async () => {
    const no = await kartKur();
    assert.deepEqual((await okunan('planlama_proje', no)).gecmis, [], 'ilk üretim: geçmiş boş');
    const eski = await bitmisEmir(no, { adet: 40, saglam: 40, bitis: '2026-10-02T15:00:00Z' });
    const yeni = await bitmisEmir(no, {
      adet: 50, saglam: 47, bitis: '2026-11-14T15:00:00Z', sayim: [{ tur: 'saglam', adet: 47 }, { tur: 'hurda', adet: 3 }], makineDk: [40, 90], not: 'ORN bağlamada titreşim',
    });
    await bitmisEmir(await kartKur(), { adet: 5, saglam: 5, bitis: '2026-11-20T15:00:00Z' });
    const g = (await okunan('kalite', no)).gecmis;
    assert.deepEqual(g.map((x) => x.emirId), [yeni, eski]);
    const y = g[0]!;
    assert.deepEqual([y.adet, y.saglam, y.hurda, y.fireYuzde, y.sonDurum, y.hataliKayit], [50, 47, 3, 6, 'ORN bağlamada titreşim', 0]);
    assert.deepEqual(y.oplar.map((o) => [o.opNo, o.planDk, o.gercekDk]), [[10, 35, 40], [20, 50, 90]], 'OP başına plan ve gerçek');
    assert.deepEqual([y.planDk, y.gercekDk], [85, 130]);
    assert.equal(Date.parse(y.bitis), Date.parse('2026-11-14T15:00:00Z'));
    const e = g[1]!;
    assert.deepEqual([e.hurda, e.fireYuzde, e.gercekDk, e.sonDurum], [null, null, null, null], 'sayım ve makine süresi yok: null, sıfır değil');
    assert.equal(e.planDk, 70, '10 + 0,5 x 40 ve 1 x 40');
  });

  test('geçmiş: fason adım plan ve gerçek süreye girmez; kapanmamış makine kullanımı gerçek süreye girmez', async () => {
    const no = await kartKur();
    const id = await bitmisEmir(no, { adet: 10, saglam: 10, bitis: '2026-11-01T15:00:00Z', makineDk: [40, 90] });
    const firma = (await o().sahip.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id) VALUES ('ORN Fason', 'tedarikci', $1) RETURNING id", [yoneticiId]))!.id;
    const adimlar = await o().sahip.sorgu<{ id: number; istasyon: number; makine: number }>(
      'SELECT i.id, k.istasyon_id AS istasyon, k.makine_id AS makine FROM uretim_emirleri_is_emri i JOIN uretim_emirleri_makine_kullanimi k ON k.is_emri_id = i.id WHERE i.uretim_emri_id = $1 ORDER BY i.sira', [id]);
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET fason_firma_id = $2, istasyon_id = NULL, makine_id = NULL, kisi_id = NULL, ayar_suresi_dk = NULL, birim_sure_dk = NULL WHERE id = $1', [adimlar[1]!.id, firma]);
    await o().sahip.sorgu(`INSERT INTO uretim_emirleri_makine_kullanimi (emir_id, is_emri_id, istasyon_id, makine_id, kisi_id, baslama)
      VALUES ($1, $2, $3, $4, $5, '2026-01-02T08:00:00Z')`, [id, adimlar[0]!.id, adimlar[0]!.istasyon, adimlar[0]!.makine, yoneticiId]);
    const g = (await okunan('planlama_proje', no)).gecmis[0]!;
    assert.deepEqual(g.oplar.map((x) => [x.opNo, x.planDk, x.gercekDk]), [[10, 15, 40], [20, null, null]], 'fason adım tire; açık kullanım sayılmaz');
    assert.deepEqual([g.planDk, g.gercekDk], [15, 40]);
  });

  test('geçmiş: partilere dağıtılmış emrin üst kaydı sayılmaz, partileri sayılır; en çok 20 emir', async () => {
    const no = await kartKur();
    const ust = await bitmisEmir(no, { adet: 10, saglam: 0, bitis: '2026-09-01T15:00:00Z' });
    const parti = await bitmisEmir(no, { adet: 10, saglam: 10, bitis: '2026-09-02T15:00:00Z' });
    await o().sahip.sorgu('UPDATE uretim_emri SET ust_emir_id = $2, bolunme_sira = 1 WHERE id = $1', [parti, ust]);
    assert.deepEqual((await okunan('planlama_proje', no)).gecmis.map((x) => x.emirId), [parti]);
    for (let i = 0; i < 20; i += 1) await bitmisEmir(no, { adet: 1, saglam: 1, bitis: `2026-10-${String(i + 1).padStart(2, '0')}T15:00:00Z` });
    const g = (await okunan('planlama_proje', no)).gecmis;
    assert.equal(g.length, 20);
    assert.ok(!g.some((x) => x.emirId === parti), 'en eskisi sınırın dışında');
  });

  const not = (malzemeNo: number, ek: Record<string, unknown> = {}) => ({
    malzemeNo, emirId: null, opNo: 30, kategori: 'fikstur', metin: '  İnce cidarda ikinci fikstür  ', etki: 'uygulanmali', ...ek,
  });

  test('yazma yetkisi iki kol: emir düzenleme yazar, kalite yazma yazar, ikisi de yoksa 403; kişi ve zaman sunucudan', async () => {
    const no = await kartKur();
    const islem = (ad: string) => yuklenen.get(ad)?.islemler ?? [];
    assert.ok(islem('planlama_proje').includes('uretim-emirleri.duzenle') && !islem('planlama_proje').includes('kalite-merkezi.yaz'), 'planlama yalnız emir düzenler');
    assert.ok(islem('kalite').includes('kalite-merkezi.yaz') && !islem('kalite').includes('uretim-emirleri.duzenle'), 'kalite yalnız kalite yazar');
    const a = await yaz<ParcaOgrenilenleriCevabi>('planlama_proje', '/uretim-emirleri/parca-ogrenilenleri', not(no));
    assert.equal(a.durum, 200, JSON.stringify(a.govde));
    const b = await yaz<ParcaOgrenilenleriCevabi>('kalite', '/uretim-emirleri/parca-ogrenilenleri', not(no, { kategori: 'olcu', etki: 'bilgi', opNo: null, metin: 'Ölçü notu' }));
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    assert.equal((await yaz('operator', '/uretim-emirleri/parca-ogrenilenleri', not(no))).durum, 403);
    const d = parcaOgrenilenleriCevabi.parse(b.govde).dersler;
    assert.deepEqual(d.map((x) => [x.metin, x.yazan, x.kategori, x.opNo, x.etki]), [
      ['Ölçü notu', 'Deneme kalite', 'olcu', null, 'bilgi'], ['İnce cidarda ikinci fikstür', 'Deneme planlama_proje', 'fikstur', 30, 'uygulanmali'],
    ]);
    assert.equal(d[1]?.revizyonKodu, null, 'çizimi olmayan kart: revizyon null');
  });

  test('gövde: metin boş ya da 500 üstü, bilinmeyen kategori ya da etki, kişi ya da zaman alanı 400', async () => {
    const no = await kartKur();
    const kod = async (g: unknown) => (await yaz('planlama_proje', '/uretim-emirleri/parca-ogrenilenleri', g)).durum;
    assert.equal(await kod(not(no, { metin: '   ' })), 400);
    assert.equal(await kod(not(no, { metin: 'x'.repeat(501) })), 400);
    assert.equal(await kod(not(no, { metin: 'x'.repeat(500) })), 200);
    assert.equal(await kod(not(no, { kategori: 'bilinmeyen' })), 400);
    assert.equal(await kod(not(no, { etki: 'zorunlu' })), 400);
    assert.equal(await kod(not(no, { opNo: 0 })), 400);
    assert.equal(await kod({ ...not(no), yazanId: 1 }), 400);
    assert.equal(await kod({ ...not(no), zaman: '2020-01-01T00:00:00Z' }), 400);
    assert.equal(await kod(not(2147483000)), 404, 'olmayan kart');
  });

  test('emirle yazılan not emrin parça revizyonunu taşır; başka parçanın emri 400, olmayan emir 404', async () => {
    const no = await kartKur();
    const emir = await bitmisEmir(no, { adet: 4, saglam: 4, bitis: '2026-11-01T10:00:00Z' });
    const belge = (await o().sahip.tek<{ id: number }>("INSERT INTO belge_merkezi_belge (ad, tur, olusturan_id) VALUES ('ORN-RES-4320', 'teknik-resim', $1) RETURNING id", [yoneticiId]))!.id;
    const ozet = randomUUID().replaceAll('-', '').padEnd(64, '0');
    await o().sahip.sorgu("INSERT INTO dosya (ozet, boyut, tur, ilk_yukleyen_id) VALUES ($1, 1, 'pdf', $2)", [ozet, yoneticiId]);
    const rv = (await o().sahip.tek<{ id: number }>("INSERT INTO belge_merkezi_revizyon (belge_id, sira, ozet, dosya_turu, \"not\", antet_rev, yukleyen_id) VALUES ($1, 1, $2, 'pdf', NULL, 'B', $3) RETURNING id", [belge, ozet, yoneticiId]))!.id;
    await o().sahip.sorgu("UPDATE uretim_emri SET parca_revizyon_kodu = 'B', parca_cizim_belge_id = $2, parca_cizim_revizyon_id = $3 WHERE id = $1", [emir, belge, rv]);
    const yokOp = await yaz<{ mesaj: string }>('planlama_proje', '/uretim-emirleri/parca-ogrenilenleri', not(no, { emirId: emir, opNo: 30 }));
    assert.deepEqual([yokOp.durum, yokOp.govde.mesaj], [400, 'Bu OP emrin adımlarında yok.'], 'emrin adımlarında olmayan OP');
    const c = await yaz<ParcaOgrenilenleriCevabi>('planlama_proje', '/uretim-emirleri/parca-ogrenilenleri', not(no, { emirId: emir, opNo: 20 }));
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const d = parcaOgrenilenleriCevabi.parse(c.govde).dersler[0];
    assert.deepEqual([d?.revizyonKodu, d?.emirId], ['B', emir]);
    assert.equal((await o().sahip.tek<{ r: number }>('SELECT revizyon_id AS r FROM uretim_emirleri_ders WHERE id = $1', [d?.id]))?.r, rv);
    // Emrin revizyonu sonradan değişse de not yazıldığı revizyonla kalır.
    await o().sahip.sorgu("UPDATE uretim_emri SET parca_revizyon_kodu = NULL, parca_cizim_belge_id = NULL, parca_cizim_revizyon_id = NULL WHERE id = $1", [emir]);
    assert.equal((await okunan('planlama_proje', no)).dersler[0]?.revizyonKodu, 'B', 'Rev B\'de yazıldı');
    assert.equal((await yaz('planlama_proje', '/uretim-emirleri/parca-ogrenilenleri', not(await kartKur(), { emirId: emir }))).durum, 400);
    assert.equal((await yaz('planlama_proje', '/uretim-emirleri/parca-ogrenilenleri', not(no, { emirId: 2147483000 }))).durum, 404);
  });

  test('emirsiz not kartın yayındaki çizim revizyonunu taşır; çizimsiz kartta revizyon boş', async () => {
    const no = await kartKur();
    const bos = await yaz<ParcaOgrenilenleriCevabi>('planlama_proje', '/uretim-emirleri/parca-ogrenilenleri', not(no));
    assert.equal(bos.durum, 200, JSON.stringify(bos.govde));
    assert.equal(parcaOgrenilenleriCevabi.parse(bos.govde).dersler[0]?.revizyonKodu, null, 'çizimsiz kart');
    const belge = (await o().sahip.tek<{ id: number }>("INSERT INTO belge_merkezi_belge (ad, tur, olusturan_id) VALUES ('ORN-RES-4320-K', 'teknik-resim', $1) RETURNING id", [yoneticiId]))!.id;
    await o().sahip.sorgu("INSERT INTO belge_merkezi_bag (belge_id, hedef_modul, hedef_id, ekleyen_id) VALUES ($1, 'malzemeler', $2, $3)", [belge, no, yoneticiId]);
    const ozet = randomUUID().replaceAll('-', '').padEnd(64, '0');
    await o().sahip.sorgu("INSERT INTO dosya (ozet, boyut, tur, ilk_yukleyen_id) VALUES ($1, 1, 'pdf', $2)", [ozet, yoneticiId]);
    const rv = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO belge_merkezi_revizyon (belge_id, sira, ozet, dosya_turu, \"not\", antet_rev, yukleyen_id) VALUES ($1, 1, $2, 'pdf', NULL, 'C', $3) RETURNING id", [belge, ozet, yoneticiId]))!.id;
    await o().sahip.sorgu('INSERT INTO belge_merkezi_onizleme (revizyon_id, kare, ozet, kisi_id) VALUES ($1, 0, $2, $3)', [rv, ozet, yoneticiId]);
    await o().sahip.sorgu("UPDATE belge_merkezi_revizyon SET durum = 'yayinda', yayinlayan_id = $2, yayinlandi = '2026-11-01T08:00:00Z' WHERE id = $1", [rv, yoneticiId]);
    const c = await yaz<ParcaOgrenilenleriCevabi>('planlama_proje', '/uretim-emirleri/parca-ogrenilenleri', not(no, { metin: 'Kart revizyonunda yazıldı' }));
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const d = parcaOgrenilenleriCevabi.parse(c.govde).dersler.find((x) => x.metin === 'Kart revizyonunda yazıldı');
    assert.deepEqual([d?.revizyonKodu, d?.emirId], ['C', null]);
    assert.equal((await o().sahip.tek<{ r: number }>('SELECT revizyon_id AS r FROM uretim_emirleri_ders WHERE id = $1', [d?.id]))?.r, rv);
  });

  test('kaldırma: yazan ya da yönetici; başkası 403; satır kalır, listede yok, kaldıran yazılı; ikinci kez 409, olmayan 404', async () => {
    const no = await kartKur();
    const c = parcaOgrenilenleriCevabi.parse((await yaz('kalite', '/uretim-emirleri/parca-ogrenilenleri', not(no))).govde);
    const id = c.dersler[0]!.id;
    assert.equal((await yaz('planlama_proje', `/uretim-emirleri/parca-ogrenilenleri/${String(id)}/kaldir`)).durum, 403, 'başkasının notu');
    assert.equal((await yaz('operator', `/uretim-emirleri/parca-ogrenilenleri/${String(id)}/kaldir`)).durum, 403, 'yazma işlemi yok');
    const k = await yaz<ParcaOgrenilenleriCevabi>('kalite', `/uretim-emirleri/parca-ogrenilenleri/${String(id)}/kaldir`);
    assert.equal(k.durum, 200, JSON.stringify(k.govde));
    assert.deepEqual(parcaOgrenilenleriCevabi.parse(k.govde).dersler, []);
    const satir = await o().sahip.tek<{ metin: string; kaldiran: number; zaman: boolean }>(
      'SELECT metin, kaldiran_id AS kaldiran, kaldirma_zamani IS NOT NULL AS zaman FROM uretim_emirleri_ders WHERE id = $1', [id]);
    assert.deepEqual(satir, { metin: 'İnce cidarda ikinci fikstür', kaldiran: kisi('kalite'), zaman: true });
    assert.equal((await yaz('kalite', `/uretim-emirleri/parca-ogrenilenleri/${String(id)}/kaldir`)).durum, 409);
    const p = parcaOgrenilenleriCevabi.parse((await yaz('planlama_proje', '/uretim-emirleri/parca-ogrenilenleri', not(no))).govde).dersler[0]!.id;
    assert.equal((await yaz('yonetici', `/uretim-emirleri/parca-ogrenilenleri/${String(p)}/kaldir`)).durum, 200, 'yönetici başkasının notunu kaldırır');
    assert.equal((await yaz('kalite', '/uretim-emirleri/parca-ogrenilenleri/2147483000/kaldir')).durum, 404);
  });

  const serit = async (ad: string, emirId: number): Promise<DersSeridiCevabi> => {
    const c = await istek<DersSeridiCevabi>(ad, `/uretim-emirleri/${String(emirId)}/ders-seridi`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return dersSeridiCevabi.parse(c.govde);
  };

  test('şerit: yalnız uygulanmalı notlar onay satırıyla; bilgi notu sayılır, onay istemez; kaldırılan gelmez', async () => {
    const no = await kartKur();
    const emir = await bitmisEmir(no, { adet: 2, saglam: 2, bitis: '2026-11-02T10:00:00Z' });
    assert.deepEqual((await serit('planlama_proje', emir)).uygulanmali, [], 'not yokken boş şerit');
    const u = await dersEkle(no, kisi('kalite'), { etki: 'uygulanmali', metin: 'Uygulanmalı not' });
    await dersEkle(no, kisi('kalite'), { etki: 'bilgi', metin: 'Bilgi notu' });
    const k = await dersEkle(no, kisi('kalite'), { etki: 'uygulanmali', metin: 'Kaldırılan' });
    await o().sahip.sorgu('UPDATE uretim_emirleri_ders SET kaldiran_id = $2, kaldirma_zamani = now() WHERE id = $1', [k, yoneticiId]);
    const s1 = await serit('planlama_proje', emir);
    assert.deepEqual(s1.uygulanmali.map((d) => [d.id, d.onay]), [[u, null]], 'onay satırı yok: uyarı (onay null)');
    assert.equal(s1.bilgiSayisi, 1);
    assert.equal(s1.onaylayabilir, true);
    const okuyan = await serit('depo', emir);
    assert.deepEqual([okuyan.uygulanmali.map((d) => d.id), okuyan.onaylayabilir], [[u], false], 'onay yetkisi olmayan notu görür, onaylayamaz');
    assert.equal((await yaz('operator', `/uretim-emirleri/${String(emir)}/ders-onayla`, { dersIdler: [u] })).durum, 403);
  });

  test('onay: okundu satırı yazılır, kişi ve zaman sunucudan; ikinci onay ilkini değiştirmez; bilgi, kaldırılmış ya da başka parçanın notu 400', async () => {
    const no = await kartKur();
    const emir = await bitmisEmir(no, { adet: 2, saglam: 2, bitis: '2026-11-03T10:00:00Z' });
    const u = await dersEkle(no, kisi('kalite'), { etki: 'uygulanmali' });
    const b = await dersEkle(no, kisi('kalite'), { etki: 'bilgi' });
    const baska = await dersEkle(await kartKur(), kisi('kalite'), { etki: 'uygulanmali' });
    const c = await yaz<DersSeridiCevabi>('planlama_proje', `/uretim-emirleri/${String(emir)}/ders-onayla`, { dersIdler: [u] });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const onay = dersSeridiCevabi.parse(c.govde).uygulanmali[0]?.onay;
    assert.equal(onay?.kisi, 'Deneme planlama_proje');
    assert.equal((await yaz('kalite', `/uretim-emirleri/${String(emir)}/ders-onayla`, { dersIdler: [u] })).durum, 200);
    assert.equal((await serit('kalite', emir)).uygulanmali[0]?.onay?.kisi, 'Deneme planlama_proje', 'ilk onay kalır');
    const izler = await o().sahip.sorgu<{ kisi: number }>('SELECT kisi_id AS kisi FROM uretim_emirleri_ders_onay WHERE ders_id = $1 AND emir_id = $2', [u, emir]);
    assert.deepEqual(izler.map((x) => x.kisi), [kisi('planlama_proje')]);
    for (const id of [b, baska]) assert.equal((await yaz('planlama_proje', `/uretim-emirleri/${String(emir)}/ders-onayla`, { dersIdler: [id] })).durum, 400);
    assert.equal((await yaz('planlama_proje', `/uretim-emirleri/${String(emir)}/ders-onayla`, { dersIdler: [] })).durum, 400);
    assert.equal((await yaz('planlama_proje', `/uretim-emirleri/${String(emir)}/ders-onayla`, { dersIdler: [u], kisiId: 1 })).durum, 400);
    assert.equal((await yaz('planlama_proje', '/uretim-emirleri/2147483000/ders-onayla', { dersIdler: [u] })).durum, 404);
  });

  test('terminal (D4): iş emrinin OP notları ve OP\'siz notlar; onay yalnız üretende, başka OP\'nin notu 400; onay emir sayfasında da görünür', async () => {
    const no = await kartKur();
    const emir = await bitmisEmir(no, { adet: 2, saglam: 2, bitis: '2026-11-04T10:00:00Z' });
    const adimlar = await o().sahip.sorgu<{ id: number; op: number }>('SELECT id, op_no AS op FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY op_no', [emir]);
    const [op10, op20] = [adimlar[0]!.id, adimlar[1]!.id];
    const opNotu = async (op: number | null, etki: string) => (await o().sahip.tek<{ id: number }>(
      "INSERT INTO uretim_emirleri_ders (malzeme_no, op_no, kategori, metin, etki, yazan_id) VALUES ($1, $2, 'takim', 'ORN OP notu', $3, $4) RETURNING id",
      [no, op, etki, kisi('kalite')]))!.id;
    const a = await opNotu(10, 'uygulanmali');
    const b = await opNotu(20, 'uygulanmali');
    const c = await opNotu(null, 'uygulanmali');
    await opNotu(10, 'bilgi');
    const yol = (ie: number, son: string) => `/uretim-emirleri/${String(emir)}/is-emirleri/${String(ie)}/${son}`;
    const oku = async (ad: string, ie: number) => {
      const r = await istek<DersSeridiCevabi>(ad, yol(ie, 'ders-seridi'));
      assert.equal(r.durum, 200, JSON.stringify(r.govde));
      return dersSeridiCevabi.parse(r.govde);
    };
    const s10 = await oku('operator', op10);
    assert.deepEqual([s10.uygulanmali.map((d) => d.id), s10.bilgiSayisi, s10.onaylayabilir], [[c, a], 1, true], 'OP 10 ve OP\'siz');
    assert.deepEqual((await oku('operator', op20)).uygulanmali.map((d) => d.id), [c, b], 'OP 20 ve OP\'siz');
    assert.equal((await oku('planlama_proje', op10)).onaylayabilir, false, 'emri okuyan görür, terminalde onaylamaz');
    const onay = await yaz<DersSeridiCevabi>('operator', yol(op10, 'ders-onayla'), { dersIdler: [a] });
    assert.equal(onay.durum, 200, JSON.stringify(onay.govde));
    assert.equal(dersSeridiCevabi.parse(onay.govde).uygulanmali.find((d) => d.id === a)?.onay?.kisi, 'Deneme operator');
    assert.equal((await yaz('operator', yol(op10, 'ders-onayla'), { dersIdler: [b] })).durum, 400, 'başka OP\'nin notu');
    assert.equal((await yaz('planlama_proje', yol(op10, 'ders-onayla'), { dersIdler: [c] })).durum, 403);
    const baskaEmir = await bitmisEmir(no, { adet: 1, saglam: 1, bitis: '2026-11-05T10:00:00Z' });
    const baskaAdim = (await o().sahip.tek<{ id: number }>('SELECT min(id) AS id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1', [baskaEmir]))!.id;
    assert.equal((await istek('operator', yol(baskaAdim, 'ders-seridi'))).durum, 404, 'iş emri bu emrin değil');
    assert.equal((await serit('planlama_proje', emir)).uygulanmali.find((d) => d.id === a)?.onay?.kisi, 'Deneme operator', 'emir sayfasında da okundu');
  });
});
