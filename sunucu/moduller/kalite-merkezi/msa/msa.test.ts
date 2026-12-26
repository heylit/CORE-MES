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
import type { KmMsaCalismasi, KmMsaCevabi } from '#paylasilan/sozlesme/kalite-merkezi-msa.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { ornekMalzemeNo } from '../../malzemeler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { STUDYO_ILETILER } from '../kurallar.ts';
import { GRR_K1, GRR_K2, GRR_K3, MSA_ILETILER, balonToleransi, grrHesapla, msaDurumu, msaGovdeReddi } from './kurallar.ts';
import { msaOzeti } from '../disari.ts';
import { resimMerkezdenEkle } from '../studyo.ts';

// MSA / GRR çalışması (3848-4): resmin bir balonu için parça x operatör x tekrar ölçümü; sonuç okumada saf kuralla hesaplanır.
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

// Uydurma deneme ölçümleri: iki operatör, iki parça, iki tekrar (elle hesaplanmış örnekler).
const ORNEK_AV_SIFIR = [[[10.0, 10.2], [11.0, 11.0]], [[10.1, 10.1], [11.2, 11.0]]];
const ORNEK = [[[10.0, 10.2], [11.0, 11.0]], [[10.1, 10.1], [11.6, 11.6]]];
const yakin = (a: number | null | undefined, b: number, hata = 1e-4): void => { assert.ok(a !== null && a !== undefined && Math.abs(a - b) < hata, `${String(a)} ≈ ${String(b)}`); };

describe('GRR kuralları (saf)', () => {
  test('KM-MSA-0 tablo sabitleri d2* değerlerinin tersidir', () => {
    const d2 = { k1: { 2: 1.12838, 3: 1.69257 }, k2: { 2: 1.41421, 3: 1.91155 }, k3: { 2: 1.41421, 3: 1.91155, 4: 2.23887, 5: 2.48124, 6: 2.67253, 7: 2.82981, 8: 2.96288, 9: 3.07794, 10: 3.17905 } };
    for (const [m, d] of Object.entries(d2.k1)) yakin(GRR_K1[Number(m)], 1 / d, 2e-4);
    for (const [m, d] of Object.entries(d2.k2)) yakin(GRR_K2[Number(m)], 1 / d, 2e-4);
    for (const [m, d] of Object.entries(d2.k3)) yakin(GRR_K3[Number(m)], 1 / d, 2e-4);
  });
  test('KM-MSA-1 tablo boyutu ve operatör etiketleri', () => {
    const g = { parcaSayisi: 2, tekrarSayisi: 2, operatorler: ['A', 'B'], olcumler: ORNEK };
    assert.equal(msaGovdeReddi(g), null);
    assert.equal(msaGovdeReddi({ ...g, operatorler: ['A', ' a '] }), 'operatorTekrar');
    assert.equal(msaGovdeReddi({ ...g, parcaSayisi: 3 }), 'boyutUymuyor');
    assert.equal(msaGovdeReddi({ ...g, operatorler: ['A', 'B', 'C'] }), 'boyutUymuyor');
    assert.equal(msaGovdeReddi({ ...g, olcumler: [[[1, 2], [3]], [[1, 2], [3, 4]]] }), 'boyutUymuyor');
  });
  test('KM-MSA-2 ortalama-açıklık hesabı elle hesaplanan örnekle tutar; AV negatifse 0; eksik hücrede null', () => {
    const s = grrHesapla(ORNEK_AV_SIFIR, 2);
    yakin(s?.ev, 0.08862); yakin(s?.av, 0); yakin(s?.grr, 0.08862); yakin(s?.pv, 0.671745); yakin(s?.tv, 0.677565);
    yakin(s?.yuzdeGrr, 13.079, 1e-2); yakin(s?.yuzdeGrrTolerans, 26.586, 1e-2); assert.equal(s?.ndc, 10);
    const t = grrHesapla(ORNEK, null);
    yakin(t?.ev, 0.04431); yakin(t?.av, 0.21097); yakin(t?.pv, 0.84852); yakin(t?.yuzdeGrr, 24.6235, 1e-3); assert.equal(t?.ndc, 5);
    assert.equal(t?.yuzdeGrrTolerans, null, 'tolerans yoksa toleransa göre yüzde yok');
    assert.equal(grrHesapla([[[1, null], [2, 2]], [[1, 1], [2, 2]]], 1), null);
    assert.equal(grrHesapla([[[1, 1], [2, 2]]], 1), null, 'tek operatörün sabiti yok');
    const ayni = grrHesapla([[[1, 1], [1, 1]], [[1, 1], [1, 1]]], 1);
    assert.deepEqual([ayni?.tv, ayni?.yuzdeGrr, ayni?.yuzdePv, ayni?.ndc], [0, null, null, null], 'değişkenlik yoksa oran ve ndc tanımsız');
    assert.equal(msaDurumu(ayni, { yeterli: 10, sinir: 30, ndcEnAz: 5 }), 'yeterli', 'tolerans varsa toleransa göre %0');
    assert.equal(msaDurumu(grrHesapla([[[1, 1], [1, 1]], [[1, 1], [1, 1]]], null), { yeterli: 10, sinir: 30, ndcEnAz: 5 }), null, 'oran tanımsızsa değerlendirilmez');
    const kusursuz = grrHesapla([[[1, 1], [2, 2]], [[1, 1], [2, 2]]], null);
    assert.deepEqual([kusursuz?.grr, kusursuz?.yuzdeGrr, kusursuz?.ndc, msaDurumu(kusursuz, { yeterli: 10, sinir: 30, ndcEnAz: 5 })], [0, 0, null, 'yeterli']);
  });
  test('KM-MSA-3 durum eşiklerden; eşik boşsa değerlendirilmez; ndc azsa yetersiz', () => {
    const e = { yeterli: 10, sinir: 30, ndcEnAz: 5 };
    const s = (yuzde: number, ndc: number) => ({ ev: 0, av: 0, grr: 0, pv: 0, tv: 0, yuzdeEv: 0, yuzdeAv: 0, yuzdeGrr: 99, yuzdePv: 0, tolerans: 1, yuzdeGrrTolerans: yuzde, ndc });
    assert.deepEqual([msaDurumu(s(9.9, 6), e), msaDurumu(s(10, 6), e), msaDurumu(s(30, 6), e), msaDurumu(s(30.1, 6), e), msaDurumu(s(5, 4), e)],
      ['yeterli', 'sartli', 'sartli', 'yetersiz', 'yetersiz']);
    assert.equal(msaDurumu(s(5, 9), { ...e, sinir: null }), null);
    assert.equal(msaDurumu(s(5, 1), { ...e, ndcEnAz: null }), 'yeterli');
    assert.equal(msaDurumu({ ...s(5, 9), yuzdeGrrTolerans: null }, e), 'yetersiz', 'tolerans yoksa süreç yüzdesi (99)');
    assert.equal(msaDurumu(null, e), null);
    assert.deepEqual([balonToleransi('9.9', '10.1'), balonToleransi(null, '1'), balonToleransi('2', '1')].map((x) => (x === null ? null : Math.round(x * 1000) / 1000)), [0.2, null, null]);
  });
});

describe('MSA çalışması (gerçek PostgreSQL, gerçek giriş)', () => {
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
    ortam = await testVeritabaniKur('km_msa');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yonId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'kms-yon', parola: PAROLA }));
    const yukle = await ornekVeriYukle(ortam.vt, await zincir('uretim-emirleri'), { ortam: 'test', bildir: () => undefined });
    assert.equal(yukle.durum, 'yuklendi');
    yonetici = await girisYap('kms-yon', null);
    kalite = await girisYap('kms-kalite', 'kalite');
    operator = await girisYap('kms-operator', 'operator');
    // Yazar kalite kaydı girer ama planı ve balonu değiştirmez (603 a).
    const yazarRolu = (await o().vt.tek<{ id: number }>("INSERT INTO rol (kod, ad) VALUES ('kms_yazar', 'Deneme yazar') RETURNING id"))!.id;
    for (const islem of ['sayfa.kalite-merkezi', 'kalite-merkezi.oku', 'kalite-merkezi.yaz']) {
      await o().vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [yazarRolu, islem]);
    }
    yazar = await girisYap('kms-yazar', 'kms_yazar');
    flans = (await o().vt.tx((db) => ornekMalzemeNo(db, 'flans')))!;
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  const govde = (resimId: number, o: Record<string, unknown> = {}) => ({
    resimId, balonNo: 1, alet: 'ORN- mikrometre', parcaSayisi: 2, tekrarSayisi: 2, operatorler: ['A', 'B'], olcumler: ORNEK, surum: null, ...o,
  });
  const liste = async (cerez: string, resimId: number): Promise<KmMsaCevabi> => {
    const r = await oku(cerez, `/kalite-merkezi/msa?resimId=${String(resimId)}`);
    assert.equal(r.statusCode, 200, r.body);
    return r.json() as KmMsaCevabi;
  };

  test('KM-MSA-4 çalışma açılır, okunur, güncellenir, kaldırılır; sonuç ve durum okumada; yazar ve operatör 403, oturumsuz 401', async () => {
    const r0 = await resimAc('MSA resmi');
    assert.deepEqual((await liste(yazar, r0.id)).calismalar, [], 'okuma yetkisiyle boş liste');
    const g = govde(r0.id);
    assert.equal((await yaz(yazar, '/kalite-merkezi/msa/calismalar', g)).statusCode, 403);
    assert.equal((await yaz(operator, '/kalite-merkezi/msa/calismalar', g)).statusCode, 403);
    assert.equal((await yaz(null, '/kalite-merkezi/msa/calismalar', g)).statusCode, 401);
    const c = await yaz(kalite, '/kalite-merkezi/msa/calismalar', g);
    assert.equal(c.statusCode, 200, c.body);
    const c1 = (c.json() as { calisma: KmMsaCalismasi }).calisma;
    assert.deepEqual([c1.balonNo, c1.olcu, c1.alet, c1.surum, c1.sonuc?.ndc, c1.durum], [1, 'Ø10', 'ORN- mikrometre', 1, 5, 'yetersiz']);
    yakin(c1.sonuc?.tolerans, 0.2); yakin(c1.sonuc?.yuzdeGrrTolerans, 646.72, 0.05);
    const l = await liste(kalite, r0.id);
    assert.deepEqual([l.calismalar.map((x) => x.id), l.esikler], [[c1.id], { yeterli: 10, sinir: 30, ndcEnAz: 5 }]);
    // 5047: açılışta son düzenleyen alanı da dolar, düzenleme sayılmaz.
    assert.deepEqual([typeof l.calismalar[0]?.iz?.acan.ad, l.calismalar[0]?.iz?.duzenleyen], ['string', null]);
    // Yarım tablo kaydedilir; sonuç ve durum yoktur.
    const yarim = [[[10.0, null], [11.0, 11.0]], [[10.1, 10.1], [11.6, 11.6]]];
    const k = await yaz(kalite, `/kalite-merkezi/msa/calismalar/${String(c1.id)}/kaydet`, govde(r0.id, { surum: 1, olcumler: yarim, alet: '' }));
    assert.equal(k.statusCode, 200, k.body);
    const c2 = (k.json() as { calisma: KmMsaCalismasi }).calisma;
    assert.deepEqual([c2.surum, c2.alet, c2.sonuc, c2.durum, c2.olcumler], [2, null, null, null, yarim]);
    await o().sahip.sorgu('UPDATE kalite_merkezi_msa_calismasi SET guncelleyen_id = $2 WHERE id = $1', [c1.id, yonId]);
    const iz = (await liste(kalite, r0.id)).calismalar[0]?.iz;
    assert.deepEqual([iz?.acan, iz?.duzenleyen?.ad], [l.calismalar[0]?.iz?.acan, 'Deneme Yönetici']);
    assert.equal((await yaz(kalite, `/kalite-merkezi/msa/calismalar/${String(c1.id)}/kaldir`, { surum: 1 })).statusCode, 409);
    assert.equal((await yaz(yazar, `/kalite-merkezi/msa/calismalar/${String(c1.id)}/kaldir`, { surum: 2 })).statusCode, 403);
    const kal = await yaz(kalite, `/kalite-merkezi/msa/calismalar/${String(c1.id)}/kaldir`, { surum: 2 });
    assert.equal(kal.statusCode, 200, kal.body);
    assert.deepEqual((await liste(kalite, r0.id)).calismalar, []);
    assert.equal((await yaz(kalite, `/kalite-merkezi/msa/calismalar/${String(c1.id)}/kaydet`, govde(r0.id, { surum: 3 }))).statusCode, 404);
  });

  test('KM-MSA-5 geçersiz gövde 400 ve yazmaz; eski sürüm 409; resim ve balon değişmez; eşik boşsa durum yok; kısıtlar', async () => {
    const r0 = await resimAc('MSA ret resmi');
    const gecersiz: [Record<string, unknown>, unknown][] = [
      [{ balonNo: 9 }, MSA_ILETILER.balonYok],
      [{ operatorler: ['A', 'a'] }, MSA_ILETILER.operatorTekrar],
      [{ parcaSayisi: 3 }, MSA_ILETILER.boyutUymuyor],
      [{ surum: 1 }, STUDYO_ILETILER.surumDegisti],
    ];
    for (const [o, ileti_] of gecersiz) {
      const r = await yaz(kalite, '/kalite-merkezi/msa/calismalar', govde(r0.id, o));
      assert.deepEqual([r.statusCode, ileti(r)], [ileti_ === STUDYO_ILETILER.surumDegisti ? 409 : 400, ileti_]);
    }
    for (const o of [{ parcaSayisi: 11 }, { tekrarSayisi: 4 }, { operatorler: ['A'] }, { olcumler: [[[1, 'x']]] }]) {
      assert.equal((await yaz(kalite, '/kalite-merkezi/msa/calismalar', govde(r0.id, o))).statusCode, 400, JSON.stringify(o));
    }
    assert.equal((await yaz(kalite, '/kalite-merkezi/msa/calismalar', govde(999999))).statusCode, 404);
    assert.deepEqual((await liste(kalite, r0.id)).calismalar, [], 'reddedilen yazmadı');
    const c1 = ((await yaz(kalite, '/kalite-merkezi/msa/calismalar', govde(r0.id))).json() as { calisma: KmMsaCalismasi }).calisma;
    const yol = `/kalite-merkezi/msa/calismalar/${String(c1.id)}/kaydet`;
    assert.equal((await yaz(kalite, yol, govde(r0.id, { surum: 1 }))).statusCode, 200);
    const eski = await yaz(kalite, yol, govde(r0.id, { surum: 1 }));
    assert.deepEqual([eski.statusCode, ileti(eski)], [409, STUDYO_ILETILER.surumDegisti]);
    const baska = await yaz(kalite, yol, govde(r0.id, { surum: 2, balonNo: 2 }));
    assert.deepEqual([baska.statusCode, ileti(baska)], [400, MSA_ILETILER.resimDegisemez]);
    // Eşik boşsa hesap görünür, durum verilmez.
    await o().sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('kalite-merkezi.msa-grr-sinir', 'null'::jsonb, $1)", [yonId]);
    const l = await liste(kalite, r0.id);
    assert.deepEqual([l.esikler.sinir, l.calismalar[0]?.durum, l.calismalar[0]?.sonuc?.ndc], [null, null, 5]);
    // Kaldırılan balonun çalışması yerinde durur, ölçüsü boş okunur.
    await o().sahip.sorgu('UPDATE kalite_merkezi_balon SET aktif = false WHERE resim_id = $1 AND no = 1', [r0.id]);
    assert.deepEqual((await liste(kalite, r0.id)).calismalar.map((x) => [x.balonNo, x.olcu, x.sonuc?.tolerans ?? null]), [[1, null, null]]);
    await assert.rejects(o().sahip.sorgu(
      `INSERT INTO kalite_merkezi_msa_calismasi (resim_id, balon_no, parca_sayisi, tekrar_sayisi, operatorler, olcumler, ekleyen_id, guncelleyen_id)
       VALUES ($1, 1, 11, 2, '["A","B"]', '[[],[]]', $2, $2)`, [r0.id, yonId]));
    await assert.rejects(o().sahip.sorgu(
      `INSERT INTO kalite_merkezi_msa_calismasi (resim_id, balon_no, parca_sayisi, tekrar_sayisi, operatorler, olcumler, ekleyen_id, guncelleyen_id)
       VALUES ($1, 1, 2, 2, '["A","B"]', '[[]]', $2, $2)`, [r0.id, yonId]));
  });

  test('KM-MSA-6 eski revizyonun resminde çalışma açılmaz, değişmez, kaldırılmaz (400)', async () => {
    const belge = await belgeAc('MSA eski resmi');
    const eskiId = (await o().vt.tx((db) => resimMerkezdenEkle(db, yonId, { malzemeNo: flans, merkezBelgeId: belge }))).id;
    await o().sahip.sorgu('INSERT INTO kalite_merkezi_balon (resim_id, no, nominal, alt, ust, guncelleyen_id) VALUES ($1, 1, $2, $3, $4, $5)', [eskiId, 'Ø10', '9.9', '10.1', yonId]);
    const c = await yaz(kalite, '/kalite-merkezi/msa/calismalar', govde(eskiId));
    assert.equal(c.statusCode, 200, c.body);
    const c1 = (c.json() as { calisma: KmMsaCalismasi }).calisma;
    const icerik = Buffer.from('%PDF-1.4\n% MSA eski resmi B\n%%EOF\n'), ozet = createHash('sha256').update(icerik).digest('hex');
    await merkez(`/dosyalar/${ozet}/parca`, { sira: 0, toplam: 1, veri: icerik.toString('base64') });
    const b = (await oku(yonetici, `/cizimler/${String(belge)}`)).json() as { surum: number };
    const r = await merkez<{ surum: number; revizyonlar: { id: number; harf: string }[] }>(`/cizimler/${String(belge)}/revizyon-ekle`, { ozet, dosyaAdi: 'msa-eski.pdf', antetRev: '01', surum: b.surum });
    await merkez(`/cizimler/${String(belge)}/revizyonlar/${String(r.revizyonlar.find((x) => x.harf === 'B')?.id)}/yayinla`, { surum: r.surum });
    await o().vt.tx((db) => resimMerkezdenEkle(db, yonId, { malzemeNo: flans, merkezBelgeId: belge }));
    assert.equal((await resimOku(eskiId)).eski, true, 'yeni revizyon alınınca eski');
    const yeni = await yaz(kalite, '/kalite-merkezi/msa/calismalar', govde(eskiId));
    assert.deepEqual([yeni.statusCode, ileti(yeni)], [400, MSA_ILETILER.resimEski]);
    const kaydet = await yaz(kalite, `/kalite-merkezi/msa/calismalar/${String(c1.id)}/kaydet`, govde(eskiId, { surum: c1.surum }));
    assert.deepEqual([kaydet.statusCode, ileti(kaydet)], [400, MSA_ILETILER.resimEski]);
    const kal = await yaz(kalite, `/kalite-merkezi/msa/calismalar/${String(c1.id)}/kaldir`, { surum: c1.surum });
    assert.deepEqual([kal.statusCode, ileti(kal)], [400, MSA_ILETILER.resimEski]);
    assert.deepEqual((await liste(kalite, eskiId)).calismalar.map((x) => [x.id, x.surum]), [[c1.id, 1]], 'okunur, değişmez');
  });

  // 4205 (APQP kanıtı): projeler parçanın MSA özetini disari.ts'ten okur; yalnız etkin resmin etkin çalışması sayılır.
  test('KM-MSA-7 msaOzeti: çalışmasız parça null; etkin çalışma sayısı ve son güncelleme; kaldırılan çalışma ve kaldırılan resim sayılmaz', async () => {
    const mil = (await o().vt.tx((db) => ornekMalzemeNo(db, 'mil')))!;
    const ozet = () => o().vt.tx((db) => msaOzeti(db, mil));
    assert.equal(await ozet(), null);
    const r = await o().vt.tx(async (db) => resimMerkezdenEkle(db, yonId, { malzemeNo: mil, merkezBelgeId: await belgeAc('MSA ozet resmi') }));
    await o().sahip.sorgu('INSERT INTO kalite_merkezi_balon (resim_id, no, nominal, alt, ust, guncelleyen_id) VALUES ($1, 1, $2, $3, $4, $5)', [r.id, 'Ø10', '9.9', '10.1', yonId]);
    const acilan: KmMsaCalismasi[] = [];
    for (let i = 0; i < 3; i++) {
      const c = await yaz(kalite, '/kalite-merkezi/msa/calismalar', govde(r.id));
      assert.equal(c.statusCode, 200, c.body);
      acilan.push((c.json() as { calisma: KmMsaCalismasi }).calisma);
    }
    await o().sahip.sorgu("UPDATE kalite_merkezi_msa_calismasi SET guncellendi = '2026-11-02T09:00:00Z' WHERE id = $1", [acilan[0]!.id]);
    await o().sahip.sorgu("UPDATE kalite_merkezi_msa_calismasi SET guncellendi = '2026-11-05T09:00:00Z' WHERE id = $1", [acilan[1]!.id]);
    await o().sahip.sorgu("UPDATE kalite_merkezi_msa_calismasi SET guncellendi = '2026-11-09T09:00:00Z', aktif = false WHERE id = $1", [acilan[2]!.id]);
    const s = await ozet();
    assert.deepEqual([s?.calisma, s === null ? null : new Date(s.son).toISOString()], [2, '2026-11-05T09:00:00.000Z']);
    await o().sahip.sorgu('UPDATE kalite_merkezi_resim SET aktif = false WHERE id = $1', [r.id]);
    assert.equal(await ozet(), null, 'kaldırılan resmin çalışması sayılmaz');
  });
});
