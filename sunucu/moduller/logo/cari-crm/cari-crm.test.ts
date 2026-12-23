import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { turBaslasinMi, turBitti, yeniSiklikDurumu } from '#paylasilan/okuma-sikligi.ts';
import type { LogoCariHazirlikCevabi } from '#paylasilan/sozlesme/logo.ts';
import type { FirmaSecimCevabi, LogoCariAramaCevabi } from '#paylasilan/sozlesme/musteri-tedarikci.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../../kisiler/disari.ts';
import { logoCariCozuculeriKaydet } from '../../musteri-tedarikci/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { kopruIstemcisiKur } from '../kopru.ts';
import type { KopruIstemcisi } from '../kopru.ts';
import { ESKI_YARDIMCI_OKUMA_ILETISI, LISTE_TAZELEME_MS, YARDIMCIDA_YOK_ILETISI, gunlukSatiri, kapiSonucu, yonetimAkisi } from '../kurallar.ts';
import { sahteKopruAc } from '../sahte-kopru.ts';
import { okumaOzeti } from '../sorgular.ts';
import type { SahteKopru } from '../sahte-kopru.ts';
import { cariCrmDurumlari, cariHazirligi, listeOkumaTuru, yeniSurecBellegi } from '../servis.ts';
import type { TurOrtami, TurSonucu } from '../servis.ts';
import { cariAnahtari, crmKodListesiniAyikla, crmListesiNedeni, topluCrmDurumlari, ucYardimcidaYok } from './kurallar.ts';
import { okunanCrmSakla } from './servis.ts';
import { durumlariYaz, okumaBaslangici } from './sorgular.ts';

// 4764: teklifte müşteri seçerken Logo CRM durumu. Yardımcı sahte köprüdür; veriler uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';

describe('CRM listesi kuralları (4764)', () => {
  test('CCL-1 liste ancak sayısı tutuyorsa ve bütün kodları okunuyorsa kabul edilir; kodlar büyük harfe çekilir, yineleneni tekilleşir', () => {
    assert.deepEqual(crmKodListesiniAyikla({ codes: [' orn-c-1 ', 'ORN-C-1', 'ORN-C-2'], count: 3 }), ['ORN-C-1', 'ORN-C-2']);
    assert.deepEqual(crmKodListesiniAyikla({ codes: [], count: 0 }), []);
    for (const g of [
      { codes: ['ORN-C-1'], count: 2 }, { codes: ['ORN-C-1'] }, { codes: ['ORN-C-1', ''], count: 2 }, { codes: ['ORN-C-1', 7], count: 2 }, { count: 0 }, ['ORN-C-1'], null, 'x',
    ]) assert.equal(crmKodListesiniAyikla(g), null, JSON.stringify(g));
    assert.equal(cariAnahtari('  '), null);
    assert.equal(cariAnahtari('A'.repeat(65)), null);
  });

  test('CCL-2 "yok" yalnız Logo cari listesinde görülen koddur; CRM listesindeki kod cari listesinde olmasa da "var"dır', () => {
    assert.deepEqual(topluCrmDurumlari(['orn-c-1', 'ORN-C-2'], ['ORN-C-1', 'ORN-C-9']).sort((a, b) => a.kod.localeCompare(b.kod)),
      [{ kod: 'ORN-C-1', crm: true }, { kod: 'ORN-C-2', crm: false }, { kod: 'ORN-C-9', crm: true }]);
  });

  test('CCL-3 neden sırası: bağlantı, liste ayarı, hiç okunmadı; üçü de tamamsa neden yok. Ucu tanımayan yardımcı ayrılır', () => {
    assert.match(crmListesiNedeni({ baglantiAcik: false, listeAcik: false, okundu: false }) ?? '', /"Logo bağlantısı" kapalı/);
    assert.match(crmListesiNedeni({ baglantiAcik: true, listeAcik: false, okundu: true }) ?? '', /listesi okuması" kapalı/);
    assert.match(crmListesiNedeni({ baglantiAcik: true, listeAcik: true, okundu: false }) ?? '', /henüz okunmadı/);
    assert.equal(crmListesiNedeni({ baglantiAcik: true, listeAcik: true, okundu: true }), null);
    assert.equal(ucYardimcidaYok({ tur: 'reddedildi', ileti: YARDIMCIDA_YOK_ILETISI }), true);
    assert.equal(ucYardimcidaYok({ tur: 'reddedildi', ileti: ESKI_YARDIMCI_OKUMA_ILETISI }), true);
    assert.equal(ucYardimcidaYok({ tur: 'reddedildi', ileti: 'Logo reddetti' }), false);
    assert.equal(ucYardimcidaYok({ tur: 'ulasilamadi', ileti: YARDIMCIDA_YOK_ILETISI }), false);
  });

  test('CCL-4 günlükte CRM okuması cari ve ambar listesiyle aynı akışta, kendi adıyla', () => {
    const g = gunlukSatiri('logo-liste-okumasi', { tur: 'okuma', akis: 'cari-crm', sonuc: 'okundu', sayi: 3 });
    assert.deepEqual([g?.akis, g?.sonuc, g?.sayi, g?.ileti], ['liste', 'tamam', 3, 'Cari CRM durumu']);
  });
});

describe('Müşteri aramasında Logo CRM durumu (4764, gerçek PostgreSQL ve sahte köprü)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let kopru: SahteKopru;
  let cerez = '';
  let yoneticiId = 0;
  let simdi = Date.parse('2026-12-23T08:00:00Z');
  const f: Record<'crmli' | 'crmsiz' | 'kodsuz' | 'yeni', number> = { crmli: 0, crmsiz: 0, kodsuz: 0, yeni: 0 };
  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  async function post<T>(yol: string, govde: unknown): Promise<T> {
    const c = await app.inject({ method: 'POST', url: `/api${yol}`, headers: { cookie: cerez, 'istek-kimligi': randomUUID() }, payload: govde as object });
    assert.equal(c.statusCode, 200, `${yol}: ${c.body}`);
    return c.json<T>();
  }
  async function oku<T>(yol: string): Promise<T> {
    const c = await app.inject({ method: 'GET', url: `/api${yol}`, headers: { cookie: cerez } });
    assert.equal(c.statusCode, 200, `${yol}: ${c.body}`);
    return c.json<T>();
  }
  const ayar = (anahtar: string, deger: boolean) => post(`/ayarlar/${anahtar}/degistir`, { deger });
  const firma = async (ad: string, logoCariKodu: string | null): Promise<number> =>
    (await post<{ firma: { id: number } }>('/musteri-tedarikci/firmalar/ekle', { ad, tur: 'musteri', logoCariKodu })).firma.id;
  const istemci = () => kopruIstemcisiKur({ adres: kopru.adres, anahtar: kopru.anahtar }, { sureMs: 5000 });
  const ortami = (bellek: TurOrtami['bellek']): TurOrtami => ({ kopru: istemci(), bellek, saat: () => new Date(simdi) });
  const secim = (sorgu: string) => oku<FirmaSecimCevabi>(`/musteri-tedarikci/firmalar/secim?${sorgu}`);
  const saklanan = async (): Promise<Record<string, boolean>> =>
    Object.fromEntries((await vt().sorgu<{ kod: string; crm: boolean }>('SELECT kod, crm FROM logo_cari_crm ORDER BY kod')).map((x) => [x.kod, x.crm]));
  const crmIstekleri = () => kopru.istekler.filter((i) => i.yol.includes('crmCodes') || i.yol.includes('/SalesOffer/customer/')).length;
  // Cari, ambar ve CRM listesi: turda tek istek.
  async function turlar(bellek = yeniSurecBellegi()): Promise<TurSonucu[]> {
    const r: TurSonucu[] = [];
    for (let i = 0; i < 4; i += 1) r.push(await listeOkumaTuru(vt(), ortami(bellek)));
    return r;
  }

  before(async () => {
    ortam = await testVeritabaniKur('logocaricrm');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await vt().tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yonetici', kullaniciAdi: 'ccl-yonetici', parola: PAROLA }));
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'ccl-yonetici', parola: PAROLA } });
    assert.equal(c.statusCode, 200, c.body);
    cerez = String(c.headers['set-cookie']).split(';')[0] ?? '';
    kopru = await sahteKopruAc();
    f.crmli = await firma('ORN Atlas', 'orn-c-1001');
    f.crmsiz = await firma('ORN Bora', 'ORN-C-1002');
    f.kodsuz = await firma('ORN Ceyhan', null);
    f.yeni = await firma('ORN Deniz', 'ORN-C-1004');
    await ayar('logo.baglanti', true);
  });
  after(async () => { logoCariCozuculeriKaydet(null); await kopru?.kapat(); await app?.close(); await ortam?.kaldir(); });
  beforeEach(async () => {
    simdi += 24 * 3_600_000;
    kopru.istekler.length = 0;
    kopru.senaryo = 'basari';
    kopru.crmListesi = 'var';
    kopru.satisMusterileri.clear();
    kopru.satisMusterileri.add('ORN-C-1001');
    kopru.cariListesi = [{ code: 'ORN-C-1001', name: 'ORN Atlas' }, { code: 'ORN-C-1002', name: 'ORN Bora' }];
    kopru.ambarlar = [{ nr: 0, name: 'ORN Merkez' }];
    for (const t of ['logo_cari_crm', 'logo_liste_okuma', 'logo_cari', 'logo_ambar']) await vt().sorgu(`DELETE FROM ${t}`);
    await ayar('logo.liste-okumasi', true);
  });

  test('CCL-5 tur: cari, ambar, CRM listesi sırayla ve turda tek istek; CRM\'li "var", listedeki öteki "yok", Logo listesine girmemiş kod satırsız', async () => {
    assert.deepEqual(await turlar(), [
      { tur: 'okuma', akis: 'cari', sonuc: 'okundu', sayi: 2 }, { tur: 'okuma', akis: 'ambar', sonuc: 'okundu', sayi: 1 },
      { tur: 'okuma', akis: 'cari-crm', sonuc: 'okundu', sayi: 1 }, { tur: 'bos' },
    ]);
    assert.deepEqual(kopru.istekler.map((i) => `${i.yontem} ${i.yol}`), ['GET /api/Arp/list', 'GET /api/Lookup/warehouses', 'GET /api/Arp/crmCodes']);
    assert.deepEqual(await saklanan(), { 'ORN-C-1001': true, 'ORN-C-1002': false });
    assert.equal((await vt().tx((db) => okumaOzeti(db))).cariAmbar, 3, 'özet cari ve ambar sayar, CRM listesini eklemez');
    // Bir saat sonra: bağ kalkmış, cari listeden düşmüş.
    simdi += LISTE_TAZELEME_MS + 1000;
    kopru.satisMusterileri.clear();
    kopru.satisMusterileri.add('ORN-C-1003');
    kopru.cariListesi = [{ code: 'ORN-C-1001' }, { code: 'ORN-C-1003' }];
    await turlar();
    assert.deepEqual(await saklanan(), { 'ORN-C-1001': false, 'ORN-C-1003': true });
  });

  test('CCL-6 ucu tanımayan yardımcı: cari ve ambar okunur, saklanan durum ve son okuma değişmez, günlüğe hata girmez, saatte bir denenir', async () => {
    await turlar();
    const once = await vt().tek<{ an: Date }>("SELECT son_okuma AS an FROM logo_liste_okuma WHERE liste = 'cari-crm'");
    simdi += LISTE_TAZELEME_MS + 1000;
    kopru.crmListesi = 'yok';
    kopru.istekler.length = 0;
    const bellek = yeniSurecBellegi();
    const r = await turlar(bellek);
    assert.deepEqual(r.map((x) => ('akis' in x ? x.akis : x.tur)), ['cari', 'ambar', 'bos', 'bos']);
    assert.equal(crmIstekleri(), 1);
    assert.deepEqual(await saklanan(), { 'ORN-C-1001': true, 'ORN-C-1002': false }, 'var olan durum bozulmaz');
    assert.deepEqual(await vt().tek<{ an: Date }>("SELECT son_okuma AS an FROM logo_liste_okuma WHERE liste = 'cari-crm'"), once);
    simdi += 10 * 60_000;
    await turlar(bellek);
    assert.equal(crmIstekleri(), 1, 'on dakika sonra yeniden sorulmaz');
    // Yardımcı güncellendi: "Şimdi oku" saati beklemez.
    kopru.crmListesi = 'var';
    kopru.satisMusterileri.add('ORN-C-1002');
    simdi += 10 * 60_000;
    const zorlaAni = new Date(simdi);
    for (let i = 0; i < 3; i += 1) await listeOkumaTuru(vt(), { ...ortami(bellek), zorlaAni });
    assert.deepEqual(await saklanan(), { 'ORN-C-1001': true, 'ORN-C-1002': true });
    kopru.crmListesi = 'yok';
    simdi += LISTE_TAZELEME_MS + 1000;
    await turlar(bellek);
    kopru.crmListesi = 'var';
    kopru.satisMusterileri.delete('ORN-C-1002');
    simdi += LISTE_TAZELEME_MS + 1000;
    await turlar(bellek);
    assert.deepEqual(await saklanan(), { 'ORN-C-1001': true, 'ORN-C-1002': false }, 'istenmese de bir saat sonra yeniden denenir');
  });

  test('CCL-7 sayısı tutmayan ve boş liste durumları değiştirmez', async () => {
    await turlar();
    simdi += LISTE_TAZELEME_MS + 1000;
    kopru.crmListesi = 'eksik';
    kopru.satisMusterileri.clear();
    kopru.satisMusterileri.add('ORN-C-1002');
    const r = (await turlar())[2];
    assert.equal(r?.tur === 'okuma' && r.sonuc, 'belirsiz');
    assert.deepEqual(await saklanan(), { 'ORN-C-1001': true, 'ORN-C-1002': false });
    kopru.crmListesi = 'var';
    kopru.satisMusterileri.clear();
    assert.deepEqual((await turlar()).find((x) => 'akis' in x && x.akis === 'cari-crm'), { tur: 'okuma', akis: 'cari-crm', sonuc: 'okundu', sayi: 0 });
    assert.deepEqual(await saklanan(), { 'ORN-C-1001': true, 'ORN-C-1002': false });
  });

  test('CCL-8 arama: dört durum ayrı; süzgeç yalnız CRM\'lileri getirir ve bilinmeyeni sayar; crm istenmezse cevap eskisi gibi; yardımcıya istek gitmez', async () => {
    await turlar();
    kopru.istekler.length = 0;
    const c = await secim('ara=ORN&crm=goster');
    assert.deepEqual(new Map(c.firmalar.map((x) => [x.id, x.logoCrm])), new Map([[f.crmli, 'var'], [f.crmsiz, 'yok'], [f.kodsuz, 'cari-yok'], [f.yeni, 'bilinmiyor']]));
    assert.deepEqual([c.crm?.neden, c.crm?.sonOkuma, c.crm?.bilinmeyen], [null, new Date(simdi).toISOString(), null]);
    const v = await secim('ara=ORN&crm=var');
    assert.deepEqual(v.firmalar.map((x) => x.id), [f.crmli]);
    assert.equal(v.crm?.bilinmeyen, 1);
    const eski = await secim('ara=ORN');
    assert.equal('crm' in eski, false);
    assert.equal(eski.firmalar.some((x) => 'logoCrm' in x), false);
    assert.equal(kopru.istekler.length, 0);
  });

  test('CCL-9 süzgeç arama sınırının ötesine bakar: adı sıranın sonundaki CRM\'li firma bulunur, bilinmeyen sayısı bütün eşleşenlerindir', async () => {
    await turlar();
    await vt().sorgu(
      `INSERT INTO musteri_tedarikci_firma (ad, tur, logo_cari_kodu, olusturan_id) SELECT 'ORNSINIR ' || lpad(i::text, 3, '0'), 'musteri', 'ORN-S-' || i, $1 FROM generate_series(1, 60) AS i`, [yoneticiId]);
    const son = (await vt().tek<{ id: number }>("SELECT id FROM musteri_tedarikci_firma WHERE logo_cari_kodu = 'ORN-S-60'"))!.id;
    await vt().tx((db) => durumlariYaz(db, [{ kod: 'ORN-S-60', crm: true }, { kod: 'ORN-S-1', crm: false }], '2026-12-23T08:00:00Z'));
    assert.equal((await secim('ara=ORNSINIR&crm=goster')).firmalar.some((x) => x.id === son), false, 'süzgeçsiz arama sınırlı');
    const v = await secim('ara=ORNSINIR&crm=var');
    assert.deepEqual(v.firmalar.map((x) => x.id), [son]);
    assert.equal(v.crm?.bilinmeyen, 58);
  });

  test('CCL-10 ayar kapalıyken ya da liste hiç okunmamışken neden yazar ve bütün durumlar "bilinmiyor"dur', async () => {
    const hic = await secim('ara=ORN Atlas&crm=goster');
    assert.match(hic.crm?.neden ?? '', /henüz okunmadı/);
    assert.equal(hic.firmalar[0]?.logoCrm, 'bilinmiyor');
    await turlar();
    assert.equal((await secim('ara=ORN Atlas&crm=goster')).firmalar[0]?.logoCrm, 'var');
    await ayar('logo.liste-okumasi', false);
    const kapali = await secim('ara=ORN Atlas&crm=goster');
    assert.match(kapali.crm?.neden ?? '', /listesi okuması" kapalı/);
    assert.deepEqual([kapali.firmalar[0]?.logoCrm, kapali.crm?.sonOkuma], ['bilinmiyor', null]);
    // Ayar kapalıyken tek firma okuması yine çalışır ve saklar.
    await vt().sorgu('DELETE FROM logo_cari_crm');
    kopru.satisMusterileri.add('orn-c-1001');
    assert.equal((await cariHazirligi(vt(), istemci(), f.crmli))?.durum, 'var');
    assert.deepEqual(await saklanan(), { 'ORN-C-1001': true });
  });

  test('CCL-11 tek firma okuması listedeki durumu düzeltir; okunamayan sonuç bilineni silmez', async () => {
    await turlar();
    assert.equal((await secim('ara=ORN Bora&crm=goster')).firmalar[0]?.logoCrm, 'yok');
    kopru.satisMusterileri.add('ORN-C-1002');
    assert.equal((await cariHazirligi(vt(), istemci(), f.crmsiz))?.durum, 'var');
    assert.equal((await secim('ara=ORN Bora&crm=goster')).firmalar[0]?.logoCrm, 'var');
    kopru.satisMusterileri.delete('ORN-C-1002');
    await cariCrmDurumlari(vt(), istemci(), [f.crmsiz]);
    assert.equal((await saklanan())['ORN-C-1002'], false, 'firma kartındaki okuma da saklar');
    kopru.senaryo = 'yetkisiz';
    assert.equal((await cariHazirligi(vt(), istemci(), f.crmli))?.durum, 'okunamadi');
    assert.equal((await saklanan())['ORN-C-1001'], true);
  });

  test('CCL-12 sonra başlayan okuma kazanır: toplu okumanın eski cevabı araya giren tek okumayı ezmez, sonraki toplu okuma ezer', async () => {
    const topluBasi = await vt().tx(okumaBaslangici);
    const tekBasi = await vt().tx(okumaBaslangici);
    assert.ok(topluBasi < tekBasi);
    await vt().tx((db) => okunanCrmSakla(db, [{ kod: 'orn-c-1002', durum: 'var' }], tekBasi));
    await vt().tx((db) => durumlariYaz(db, [{ kod: 'ORN-C-1002', crm: false }, { kod: 'ORN-C-1001', crm: true }], topluBasi));
    assert.deepEqual(await saklanan(), { 'ORN-C-1001': true, 'ORN-C-1002': true });
    const sonraki = await vt().tx(okumaBaslangici);
    await vt().tx((db) => durumlariYaz(db, [{ kod: 'ORN-C-1002', crm: false }], sonraki));
    assert.equal((await saklanan())['ORN-C-1002'], false);
  });

  test('CCL-13 Logo\'dan alınabilecek cari satırında da saklanan durum yazar', async () => {
    await turlar();
    kopru.istekler.length = 0;
    const cari = (kod: string, logoKayitNo: number) => ({
      logoKayitNo, kod, ad: `ORN ${kod}`, aktif: true, vergiNo: null, tcKimlikNo: null, vergiDairesi: null, adres1: null, adres2: null, il: null, ilce: null, ulke: null,
      postaKodu: null, telefon: null, eposta: null,
    });
    logoCariCozuculeriKaydet({
      ara: async () => ({ tur: 'tamam', veri: [cari('ORN-C-1001', 1), cari('ORN-C-1002', 2), cari('ORN-C-1099', 3)] as never }),
      oku: async () => ({ tur: 'tamam', veri: null }),
    });
    const c = await oku<LogoCariAramaCevabi>('/musteri-tedarikci/logo-cari/ara?q=ORN-C');
    assert.deepEqual(c.cariler.map((x) => x.logoCrm), ['var', 'yok', 'bilinmiyor']);
    assert.equal(kopru.istekler.length, 0);
  });

  test('CCL-14 teklifGider üç ayara bağlıdır; siparişte yalnız teklif sırası beklerken doğrudur; seçili CRM kodu bağlı değilse engel döner', async () => {
    const gider = async (siparis?: number) => (await cariHazirligi(vt(), istemci(), f.crmsiz, siparis))?.teklifGider;
    assert.equal(await gider(), false);
    await ayar('logo.satis-gonderimi', true);
    assert.equal(await gider(), false, 'satış teklifi gönderimi kapalı');
    await ayar('logo.satis-teklifi-gonderimi', true);
    assert.equal(await gider(), true);
    await ayar('logo.baglanti', false);
    assert.equal(await gider(), false, 'Logo bağlantısı kapalı');
    await ayar('logo.baglanti', true);
    const { sahip } = ortam!;
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('CC-', 0) ON CONFLICT DO NOTHING");
    const mamul = (await sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('cc-1', 'mamul', 'CC-', 1, 'aktif', $1, $2, $2) RETURNING no`, [JSON.stringify({ id: 'cc-1', com: { ad: 'ORN mamul', birim: 'adet' } }), yoneticiId]))!.no;
    const t = await post<{ id: number; surum: number; satirlar: { id: number }[] }>('/siparisler/teklifler/ekle', {
      firmaId: f.crmsiz, baslik: 'ORN teklif', istenenTarih: null, aciklama: null, satirlar: [{ malzemeNo: mamul, tanim: 'ORN parça', miktar: '3' }],
    });
    await post(`/siparisler/teklifler/${String(t.id)}/surum-ver`, { surum: t.surum, fiyatlar: [{ satirId: t.satirlar[0]!.id, birimFiyat: '50' }], iskontoOrani: '0' });
    const siparisAc = async () => (await post<{ id: number }>('/siparisler/ekle', {
      firmaId: f.crmsiz, musteriSiparisNo: null, siparisTarihi: '2026-12-23', termin: '2027-01-15', kdvOrani: '20', odemeKosulu: null, aciklama: null,
      satirlar: [{ malzemeNo: mamul, miktar: '3', birimFiyat: '50', termin: null, aciklama: null }],
    })).id;
    const siparis = await siparisAc();
    assert.equal(await gider(siparis), false, 'teklifsiz sipariş');
    const uctan = async (ek: string) => (await oku<LogoCariHazirlikCevabi>(`/logo/cari-hazirligi?firma=${String(f.crmsiz)}${ek}`)).teklifGider;
    assert.equal(await uctan(''), true, 'uç: siparişsiz istek');
    assert.equal(await uctan(`&siparis=${String(siparis)}`), false, 'uç: teklifsiz sipariş');
    await sahip.sorgu("INSERT INTO siparisler_logo_gonderim (tur, teklif_id, surum_no, siparis_id) VALUES ('siparis', $1, 1, $2)", [t.id, siparis]);
    const teklifSirasi = (durum: string, kayit: string | null) =>
      sahip.sorgu("UPDATE siparisler_logo_gonderim SET durum = $2, logo_kayit_no = $3, gonderildi = CASE WHEN $3::text IS NULL THEN NULL ELSE now() END WHERE tur = 'teklif' AND teklif_id = $1", [t.id, durum, kayit]);
    assert.equal(await gider(siparis), true, 'teklif bekliyor');
    await teklifSirasi('gonderilmeyecek', null);
    assert.equal(await gider(siparis), false, 'sipariş teklifsiz gider');
    await teklifSirasi('gonderildi', '44');
    assert.equal(await gider(siparis), false, 'teklif Logo\'da');
    await ayar('logo.satis-teklifi-gonderimi', false);
    await ayar('logo.satis-gonderimi', false);

    await vt().sorgu("UPDATE musteri_tedarikci_firma SET logo_crm_kodu = 'ORN-CRM-9' WHERE id = $1", [f.crmli]);
    kopru.satisMusterileri.add('orn-c-1001');
    kopru.crmKodlari.set('orn-c-1001', ['ORN-CRM-1']);
    kopru.crmSecimi = true;
    const c = await cariHazirligi(vt(), istemci(), f.crmli);
    assert.equal(c?.durum, 'var');
    assert.match(c?.engel ?? '', /ORN-CRM-9 Logo'da artık cari orn-c-1001 ile bağlı değil/);
  });

  test('CCL-15 günde bir okunan listede de üç liste tek pencerede okunur; boş gelen liste pencereyi CRM\'den önce kapatmaz', async () => {
    kopru.ambarlar = [];
    const bellek = yeniSurecBellegi();
    let d = yeniSiklikDurumu();
    for (let dk = 0; dk < 10; dk += 1, simdi += 60_000) {
      const acik = turBaslasinMi(d, 'gunluk', new Date(simdi));
      if (acik === null) continue;
      const sonuc = await listeOkumaTuru(vt(), { ...ortami(bellek), zorlaAni: acik.zorlaAni });
      d = turBitti(acik, kapiSonucu(sonuc), yonetimAkisi('liste')?.enAzTur ?? 1, new Date(simdi));
    }
    assert.deepEqual(await saklanan(), { 'ORN-C-1001': true, 'ORN-C-1002': false });
  });

  // Köprü cevabı yoldayken (Logo okunmuş, CORE'a yazılmamış) araya başka bir okuma girer.
  function yolda(asil: KopruIstemcisi, ucu: 'ekOku' | 'satisMusterisiVarMi', araya: () => Promise<void>): KopruIstemcisi {
    const bekleterek = async (...a: never[]) => { const r: unknown = await (asil[ucu] as (...x: never[]) => Promise<unknown>)(...a); await araya(); return r; };
    return { ...asil, [ucu]: bekleterek };
  }

  test('CCL-16 toplu cevap yoldayken yapılan tek okuma kalır: eski toplu cevap onu ne ezer ne siler', async () => {
    await turlar();
    simdi += LISTE_TAZELEME_MS + 1000;
    const bellek = yeniSurecBellegi();
    let araya = 0;
    const kopruYolda = yolda(istemci(), 'ekOku', async () => {
      araya += 1;
      // 1002 bağlandı; 1004 Logo'nun cari listesinde henüz yok.
      kopru.satisMusterileri.add('ORN-C-1002');
      kopru.satisMusterileri.add('ORN-C-1004');
      await cariHazirligi(vt(), istemci(), f.crmsiz);
      await cariHazirligi(vt(), istemci(), f.yeni);
    });
    for (let i = 0; i < 4; i += 1) await listeOkumaTuru(vt(), { ...ortami(bellek), kopru: kopruYolda });
    assert.equal(araya, 1);
    assert.deepEqual(await saklanan(), { 'ORN-C-1001': true, 'ORN-C-1002': true, 'ORN-C-1004': true });
  });

  test('CCL-17 tek okumanın cevabı yoldayken biten toplu okuma kalır: eski tek cevap onu ezmez', async () => {
    const kopruYolda = yolda(istemci(), 'satisMusterisiVarMi', async () => {
      kopru.satisMusterileri.add('ORN-C-1002');
      await turlar();
    });
    assert.equal((await cariHazirligi(vt(), kopruYolda, f.crmsiz))?.durum, 'yok');
    assert.deepEqual(await saklanan(), { 'ORN-C-1001': true, 'ORN-C-1002': true });
    assert.equal((await cariCrmDurumlari(vt(), yolda(istemci(), 'satisMusterisiVarMi', async () => {
      kopru.satisMusterileri.delete('ORN-C-1002');
      await cariHazirligi(vt(), istemci(), f.crmsiz);
    }), [f.crmsiz])).durumlar[0]?.durum, 'var');
    assert.equal((await saklanan())['ORN-C-1002'], false);
  });
});
