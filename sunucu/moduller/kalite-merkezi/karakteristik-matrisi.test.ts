import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { modulOrnekVerileriniKesfet, ornekVeriYukle } from '#cekirdek/ornek-veri.ts';
import type { OrnekVeriTanimi } from '#cekirdek/ornek-veri.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { KmResim, KmStudyoParcaCevabi } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { ornekMalzemeNo } from '../malzemeler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { yururlukteOperasyonlar } from '../rota/disari.ts';
import { STUDYO_ILETILER, karakteristikPlaniReddi } from './kurallar.ts';
import { balonAyrintilariYaz, balonlariKopyala } from './sorgular.ts';
import { resimMerkezdenEkle } from './studyo.ts';

// Karakteristik matrisi (3848-1, 4207): balonun sınıfı (CC/KK/SC/IC) ve oluşturan operasyonu resim başına bütün yazılır; kontrol eden operasyon grup atamasıdır.
const PAROLA = 'dogru-parola-1';

async function zincir(modul: string): Promise<OrnekVeriTanimi[]> {
  const hepsi = new Map((await modulOrnekVerileriniKesfet()).map((t) => [t.modul, t]));
  const secilen = new Map<string, OrnekVeriTanimi>();
  const ekle = (ad: string): void => {
    const t = hepsi.get(ad);
    if (!t || secilen.has(ad)) return;
    secilen.set(ad, t);
    t.gerekir.forEach(ekle);
  };
  ekle(modul);
  return [...secilen.values()];
}

describe('Karakteristik planı kuralı (saf)', () => {
  const temel = { balonNolari: new Set([1, 2, 3]), operasyonlar: new Set([10, 20]) };
  test('KM-S44 balon resmin etkin balonu ve bir kez; oluşturan operasyon rotada ya da boş', () => {
    assert.equal(karakteristikPlaniReddi({ ...temel, girdiler: [{ no: 1, olusturanOperasyonId: 10 }, { no: 2, olusturanOperasyonId: null }] }), null);
    assert.equal(karakteristikPlaniReddi({ ...temel, girdiler: [] }), null);
    assert.equal(karakteristikPlaniReddi({ ...temel, girdiler: [{ no: 1, olusturanOperasyonId: null }, { no: 1, olusturanOperasyonId: 10 }] }), 'karakteristikNoTekrar');
    assert.equal(karakteristikPlaniReddi({ ...temel, girdiler: [{ no: 4, olusturanOperasyonId: null }] }), 'karakteristikBalonYok');
    assert.equal(karakteristikPlaniReddi({ ...temel, girdiler: [{ no: 1, olusturanOperasyonId: 99 }] }), 'karakteristikOperasyonYok');
  });
});

describe('Karakteristik matrisi (gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonId = 0;
  let yonetici = '';
  let kalite = '';
  let yazar = '';
  let operator = '';
  let flans = 0;
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const oku = (cerez: string, url: string): Promise<LightMyRequestResponse> => app.inject({ method: 'GET', url: `/api${url}`, headers: { cookie: cerez } });
  const yaz = (cerez: string | null, url: string, govde: unknown, kimlik: string | null = randomUUID()): Promise<LightMyRequestResponse> => app.inject({
    method: 'POST', url: `/api${url}`, payload: govde as object,
    headers: { ...(cerez === null ? {} : { cookie: cerez }), ...(kimlik === null ? {} : { [ISTEK_KIMLIGI_BASLIGI]: kimlik }) },
  });
  const ileti = (r: LightMyRequestResponse): unknown => (r.json() as { mesaj?: unknown }).mesaj;

  async function girisYap(kullaniciAdi: string, rolKodu: string | null): Promise<string> {
    const rol = async (kod: string) => (await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [kod]))!.id;
    if (rolKodu !== null) {
      await o().vt.tx(async (db) => {
        const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
        await rolAta(db, yonId, yeni, await rol(rolKodu));
        await rolAl(db, yonId, yeni, await rol('yonetici'));
      });
    }
    const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(r.statusCode, 200, r.body);
    return String(r.headers['set-cookie']).split(';')[0] ?? '';
  }
  async function merkez<T>(yol: string, govde: unknown): Promise<T> {
    const c = await yaz(yonetici, yol, govde);
    assert.equal(c.statusCode, 200, c.body);
    return c.json() as T;
  }
  async function belgeAc(ad: string): Promise<number> {
    const icerik = Buffer.from(`%PDF-1.4\n% ${ad}\n%%EOF\n`), ozet = createHash('sha256').update(icerik).digest('hex');
    await merkez(`/dosyalar/${ozet}/parca`, { sira: 0, toplam: 1, veri: icerik.toString('base64') });
    const b = await merkez<{ id: number; surum: number; revizyonlar: { id: number }[] }>('/cizimler', { ad, tur: 'teknik-resim', ozet, dosyaAdi: `${ad}.pdf` });
    await merkez(`/cizimler/${b.id}/revizyonlar/${b.revizyonlar[0]?.id}/yayinla`, { surum: b.surum });
    return b.id;
  }
  async function resimAc(ad: string): Promise<KmResim> {
    const id = (await o().vt.tx(async (db) => resimMerkezdenEkle(db, yonId, { malzemeNo: flans, merkezBelgeId: await belgeAc(ad) }))).id;
    for (const no of [1, 2]) {
      await o().sahip.sorgu('INSERT INTO kalite_merkezi_balon (resim_id, no, nominal, alt, ust, guncelleyen_id) VALUES ($1, $2, $3, $4, $5, $6)',
        [id, no, `Ø${String(no)}0`, '9.9', '10.1', yonId]);
    }
    return resimOku(id);
  }
  async function resimOku(id: number): Promise<KmResim> {
    const r = await oku(kalite, `/kalite-merkezi/studyo/parcalar/${String(flans)}`);
    assert.equal(r.statusCode, 200, r.body);
    return (r.json() as KmStudyoParcaCevabi).resimler.find((x) => x.id === id)!;
  }

  before(async () => {
    ortam = await testVeritabaniKur('km_karakteristik_matrisi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yonId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'kkm-yon', parola: PAROLA }));
    const yukle = await ornekVeriYukle(ortam.vt, await zincir('uretim-emirleri'), { ortam: 'test', bildir: () => undefined });
    assert.equal(yukle.durum, 'yuklendi');
    yonetici = await girisYap('kkm-yon', null);
    kalite = await girisYap('kkm-kalite', 'kalite');
    operator = await girisYap('kkm-operator', 'operator');
    // Yazar kalite kaydı girer ama planı ve balonu değiştirmez (603 a).
    const yazarRolu = (await o().vt.tek<{ id: number }>("INSERT INTO rol (kod, ad) VALUES ('kbg_yazar', 'Deneme yazar') RETURNING id"))!.id;
    for (const islem of ['sayfa.kalite-merkezi', 'kalite-merkezi.oku', 'kalite-merkezi.yaz']) {
      await o().vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [yazarRolu, islem]);
    }
    yazar = await girisYap('kkm-yazar', 'kbg_yazar');
    flans = (await o().vt.tx((db) => ornekMalzemeNo(db, 'flans')))!;
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  const yol = (id: number): string => `/kalite-merkezi/studyo/resimler/${String(id)}/karakteristikler`;
  const tanim = (r: KmResim) => r.balonlar.map((b) => [b.no, b.sinif, b.olusturanOperasyonId]);

  test('KM-S45 sınıf ve oluşturan operasyon yazılır, okunur ve temizlenir; plan ve grup sürümü artmaz; yazar ve operatör 403, oturumsuz 401', async () => {
    const r0 = await resimAc('Matris resmi');
    assert.deepEqual(tanim(r0), [[1, null, null], [2, null, null]], 'tanımsız balon boş döner');
    assert.equal(r0.karakteristikSurum, 1);
    const op = (await o().vt.tx((db) => yururlukteOperasyonlar(db, [flans])))[0]!.operasyonId;
    const govde = { surum: r0.karakteristikSurum!, planSurum: r0.surum, karakteristikler: [{ no: 1, sinif: 'CC', olusturanOperasyonId: op }, { no: 2, sinif: 'SC', olusturanOperasyonId: null }] };
    assert.equal((await yaz(yazar, yol(r0.id), govde)).statusCode, 403);
    assert.equal((await yaz(operator, yol(r0.id), govde)).statusCode, 403);
    assert.equal((await yaz(null, yol(r0.id), govde)).statusCode, 401);
    const c = await yaz(kalite, yol(r0.id), govde);
    assert.equal(c.statusCode, 200, c.body);
    const r1 = (c.json() as { resim: KmResim }).resim;
    assert.deepEqual(tanim(r1), [[1, 'CC', op], [2, 'SC', null]]);
    assert.deepEqual([r1.surum, r1.gruplarSurum, r1.karakteristikSurum], [r0.surum, r0.gruplarSurum, 2], 'yalnız matris sürümü artar');
    assert.deepEqual(tanim(await resimOku(r0.id)), tanim(r1), 'parça okumasında da görünür');
    // Liste resmin bütün tanımıdır: verilmeyen balonun tanımı kalkar, boş satır tutulmaz.
    const d = await yaz(kalite, yol(r0.id), { surum: 2, planSurum: r0.surum, karakteristikler: [{ no: 2, sinif: null, olusturanOperasyonId: op }] });
    assert.equal(d.statusCode, 200, d.body);
    assert.deepEqual(tanim((d.json() as { resim: KmResim }).resim), [[1, null, null], [2, null, op]]);
    const bos = await yaz(kalite, yol(r0.id), { surum: 3, planSurum: r0.surum, karakteristikler: [{ no: 2, sinif: null, olusturanOperasyonId: null }] });
    assert.equal(bos.statusCode, 200, bos.body);
    const n = await o().sahip.tek<{ n: number }>(
      'SELECT count(*)::int AS n FROM kalite_merkezi_karakteristik k JOIN kalite_merkezi_balon b ON b.id = k.balon_id WHERE b.resim_id = $1', [r0.id]);
    assert.equal(n!.n, 0, 'iki değer de boşsa satır kalmaz');
  });

  test('KM-S46 eski sürüm 409; geçersiz liste 400 ve sürümü artırmaz; kaldırılan balonun tanımı görünmez; boş satır kısıtı', async () => {
    const r0 = await resimAc('Matris ret resmi');
    const g1 = { surum: 1, planSurum: r0.surum, karakteristikler: [{ no: 1, sinif: 'CC', olusturanOperasyonId: null }] };
    assert.equal((await yaz(kalite, yol(r0.id), g1)).statusCode, 200);
    const eski = await yaz(kalite, yol(r0.id), g1);
    assert.deepEqual([eski.statusCode, ileti(eski)], [409, STUDYO_ILETILER.surumDegisti]);
    const gecersiz = [
      { karakteristikler: [{ no: 1, sinif: 'CC', olusturanOperasyonId: null }, { no: 1, sinif: 'SC', olusturanOperasyonId: null }], ileti: STUDYO_ILETILER.karakteristikNoTekrar },
      { karakteristikler: [{ no: 9, sinif: 'CC', olusturanOperasyonId: null }], ileti: STUDYO_ILETILER.karakteristikBalonYok },
      { karakteristikler: [{ no: 1, sinif: null, olusturanOperasyonId: 999999 }], ileti: STUDYO_ILETILER.karakteristikOperasyonYok },
    ];
    for (const g of gecersiz) {
      const r = await yaz(kalite, yol(r0.id), { surum: 2, planSurum: r0.surum, karakteristikler: g.karakteristikler });
      assert.deepEqual([r.statusCode, ileti(r)], [400, g.ileti]);
    }
    assert.equal((await yaz(kalite, yol(r0.id), { surum: 2, planSurum: r0.surum, karakteristikler: [{ no: 1, sinif: 'XX', olusturanOperasyonId: null }] })).statusCode, 400, 'bilinmeyen sınıf');
    // Risk N1: taslak açıldıktan sonra plan (numaralar) değiştiyse tanım başka ölçüye yazılmaz.
    await o().sahip.sorgu('UPDATE kalite_merkezi_resim SET surum = surum + 1 WHERE id = $1', [r0.id]);
    const planEski = await yaz(kalite, yol(r0.id), { surum: 2, planSurum: r0.surum, karakteristikler: [] });
    assert.deepEqual([planEski.statusCode, ileti(planEski)], [409, STUDYO_ILETILER.surumDegisti]);
    assert.equal((await resimOku(r0.id)).karakteristikSurum, 2, 'red sürümü artırmaz');
    await o().sahip.sorgu('UPDATE kalite_merkezi_balon SET aktif = false WHERE resim_id = $1 AND no = 1', [r0.id]);
    assert.deepEqual(tanim(await resimOku(r0.id)), [[2, null, null]]);
    const b2 = (await o().sahip.tek<{ id: number }>('SELECT id FROM kalite_merkezi_balon WHERE resim_id = $1 AND no = 2', [r0.id]))!.id;
    await assert.rejects(o().sahip.sorgu('INSERT INTO kalite_merkezi_karakteristik (balon_id, guncelleyen_id) VALUES ($1, $2)', [b2, yonId]));
    await assert.rejects(o().sahip.sorgu("INSERT INTO kalite_merkezi_karakteristik (balon_id, sinif, guncelleyen_id) VALUES ($1, 'XX', $2)", [b2, yonId]));
  });

  // 4207 dilim 3: Excel balonlama listesinin bilgi alanları plan yazımıyla gelir; verilmeyen ayrıntı korunur, kopya taşır.
  test('KM-S47 balon ayrıntısı yazılır, verilmeyince korunur, revizyon kopyasına geçer; sınır dışı 400 ve veritabanı kısıtı; KK ve IC sınıfları', async () => {
    const r0 = await resimAc('Ayrinti resmi');
    assert.deepEqual(r0.balonlar.map((b) => b.ayrinti), [null, null].map(() => ({ detay: null, musteriKodu: null, tanim: null, birim: null, datum: null, adet: null, olcumNotu: null })));
    const ayrinti = { detay: 'ORN-DETAY A', musteriKodu: 'ORN-K1', tanim: 'Dis cap', birim: 'mm', datum: 'A', adet: 4, olcumNotu: 'Uc noktadan' };
    const girdi = (r: KmResim, ek: (no: number) => object) => r.balonlar.map((b) => ({ id: b.id, no: b.no, nominal: b.nominal, alt: b.alt, ust: b.ust, kritik: b.kritik, olcuAletiGerekir: b.olcuAletiGerekir, ...ek(b.no) }));
    const planYol = `/kalite-merkezi/studyo/resimler/${String(r0.id)}/balonlar`;
    const c1 = await yaz(kalite, planYol, { surum: r0.surum, balonlar: girdi(r0, (no) => (no === 1 ? { ayrinti } : {})) });
    assert.equal(c1.statusCode, 200, c1.body);
    const r1 = await resimOku(r0.id);
    assert.deepEqual(r1.balonlar[0]!.ayrinti, ayrinti);
    assert.equal(r1.balonlar[0]!.surum, r0.balonlar[0]!.surum + 1, 'ayrıntısı değişen balonun sürümü artar');
    assert.equal(r1.balonlar[1]!.surum, r0.balonlar[1]!.surum, 'değişmeyen balonun sürümü artmaz');
    // Ayrıntıyı bilmeyen yazıcı (ayrinti alanı yok) var olanı silmez; boş metin null olur.
    const c2 = await yaz(kalite, planYol, { surum: r1.surum, balonlar: girdi(r1, (no) => (no === 2 ? { ayrinti: { detay: '  ', adet: null } } : {})) });
    assert.equal(c2.statusCode, 200, c2.body);
    const r2 = await resimOku(r0.id);
    assert.deepEqual(r2.balonlar[0]!.ayrinti, ayrinti, 'verilmeyen ayrıntı korunur');
    assert.equal(r2.balonlar[1]!.ayrinti!.detay, null);
    for (const kotu of [{ adet: 0 }, { adet: 1000 }, { birim: 'cm' }, { detay: 'x'.repeat(41) }, { musteriKodu: 'x'.repeat(21) }, { tanim: 'x'.repeat(121) }, { olcumNotu: 'x'.repeat(301) }]) {
      const r = await yaz(kalite, planYol, { surum: r2.surum, balonlar: girdi(r2, (no) => (no === 1 ? { ayrinti: kotu } : {})) });
      assert.equal(r.statusCode, 400, JSON.stringify(kotu));
    }
    assert.equal((await resimOku(r0.id)).surum, r2.surum, 'red sürümü artırmaz');
    const b1 = r2.balonlar[0]!.id;
    for (const sql of ["UPDATE kalite_merkezi_balon SET adet = 0 WHERE id = $1", "UPDATE kalite_merkezi_balon SET birim = 'cm' WHERE id = $1",
      "UPDATE kalite_merkezi_balon SET detay = ' ' WHERE id = $1", "UPDATE kalite_merkezi_balon SET olcum_notu = repeat('x', 301) WHERE id = $1"]) {
      await assert.rejects(o().sahip.sorgu(sql, [b1]), sql);
    }
    // Revizyon kopyası ayrıntıyı taşır.
    const hedef = await resimAc('Ayrinti hedef');
    await o().sahip.sorgu('DELETE FROM kalite_merkezi_balon WHERE resim_id = $1', [hedef.id]);
    await o().vt.tx((db) => balonlariKopyala(db, r0.id, hedef.id, yonId));
    assert.deepEqual((await resimOku(hedef.id)).balonlar.map((b) => b.ayrinti), r2.balonlar.map((b) => b.ayrinti));
    // Excel sınıfları (4207 madde 2) matristen yazılır.
    const m = await yaz(kalite, yol(r0.id), { surum: r2.karakteristikSurum!, planSurum: r2.surum, karakteristikler: [{ no: 1, sinif: 'KK', olusturanOperasyonId: null }, { no: 2, sinif: 'IC', olusturanOperasyonId: null }] });
    assert.equal(m.statusCode, 200, m.body);
    assert.deepEqual(tanim((m.json() as { resim: KmResim }).resim), [[1, 'KK', null], [2, 'IC', null]]);
  });

  // Kaldırılan balon aynı numarayı yeni etkin balonla paylaşabilir (tekillik yalnız etkinlerde); ayrıntı yalnız etkin balona yazılır.
  test('KM-S48 ayrıntı yazımı aynı numaralı kaldırılmış balona dokunmaz', async () => {
    const r0 = await resimAc('Ayrinti kaldirilan');
    const eski = (await o().sahip.tek<{ id: number; surum: number }>(
      `INSERT INTO kalite_merkezi_balon (resim_id, no, nominal, alt, ust, aktif, guncelleyen_id) VALUES ($1, 1, 'ORN-ESKI', '1', '2', false, $2) RETURNING id, surum`,
      [r0.id, yonId]))!;
    const ayrinti = { detay: 'ORN-YENI', musteriKodu: null, tanim: null, birim: null, datum: null, adet: null, olcumNotu: null };
    await o().vt.tx((db) => balonAyrintilariYaz(db, r0.id, [{ no: 1, ayrinti }], yonId));
    const sonra = (await o().sahip.tek<{ detay: string | null; surum: number }>('SELECT detay, surum FROM kalite_merkezi_balon WHERE id = $1', [eski.id]))!;
    assert.deepEqual(sonra, { detay: null, surum: eski.surum }, 'kaldırılmış balon değişmez');
    assert.equal((await resimOku(r0.id)).balonlar.find((b) => b.no === 1)!.ayrinti!.detay, 'ORN-YENI');
  });
});
