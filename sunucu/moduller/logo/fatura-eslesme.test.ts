import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { BekleyenAlisFaturalariCevabi, FaturaEslesmeCevabi } from '#paylasilan/sozlesme/logo.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { bekleyenAlisFaturalari, faturaEslesmeleri, numarasizBelgeleriBul } from './kurallar.ts';
import type { EslesmeFinansFaturasi, EslesmeLogoFaturasi } from './kurallar.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';

const PAROLA = 'dogru-parola-1';

const logo = (ek: Partial<EslesmeLogoFaturasi> = {}): EslesmeLogoFaturasi => ({
  tur: 'alis', faturaNo: 'ORN-F-1', tarih: '2026-11-04', cariKodu: 'ORN-C-1', dovizTuru: null, net: '1000', kdv: '200', brut: '1200', iptal: false, ...ek,
});
const finans = (ek: Partial<EslesmeFinansFaturasi> = {}): EslesmeFinansFaturasi => ({
  belgeId: 1, yon: 'gider', tur: 'fatura', belgeNo: 'orn-f-1', tarih: '2026-11-04', cariKodu: 'orn-c-1', paraBirimi: 'TRY', tutar: '1000.00', kdvTutari: '200.00', durum: 'acik', ...ek,
});

// 3675 D2: Logo faturası ile finans faturasının eşleşmesi (saf kurallar) ve salt okunur uç. Veri sentetiktir (ORN-).
describe('Logo fatura eşleşmesi: kurallar', () => {
  test('anahtar yön, iade, cari ve fatura no; harf gözetmez; eşleşince fark yok', () => {
    const r = faturaEslesmeleri([logo()], [finans()]);
    assert.equal(r.length, 1);
    assert.deepEqual([r[0]?.durum, r[0]?.farklar, r[0]?.farkTutari], ['eslesti', [], null]);
  });

  test('net, KDV, toplam, tarih ve para birimi farkı ayrı kodlanır; 1 kuruş tolerans içindir', () => {
    const r = faturaEslesmeleri([logo({ net: '1000.01', kdv: '199.00', brut: '1199.01', tarih: '2026-11-05', dovizTuru: 1 })], [finans()]);
    assert.equal(r[0]?.durum, 'farkli');
    assert.deepEqual(r[0]?.farklar, ['para-birimi', 'tarih', 'kdv', 'toplam']);
    assert.equal(r[0]?.farkTutari, '-0.99');
    assert.equal(faturaEslesmeleri([logo({ net: '1000.01', brut: '1200.01' })], [finans()])[0]?.durum, 'eslesti', '1 kuruş tolerans');
  });

  test('Logo\'da iptal edilen fatura finansta iptal değilse fark; ikisi de iptalse eşleşir; Logo\'da iptal ve finansta yoksa satır yok', () => {
    assert.deepEqual(faturaEslesmeleri([logo({ iptal: true })], [finans()])[0]?.farklar, ['iptal']);
    assert.equal(faturaEslesmeleri([logo({ iptal: true })], [finans({ durum: 'iptal' })])[0]?.durum, 'eslesti');
    assert.equal(faturaEslesmeleri([logo({ iptal: true })], []).length, 0);
  });

  test('yalnız bir tarafta olan fatura: Logo\'da var finansta yok, finansta var Logo\'da yok (iptal belge sayılmaz); cari kodsuz belge ayrı sınıftır', () => {
    const r = faturaEslesmeleri([logo({ faturaNo: 'ORN-F-2' })], [finans({ belgeId: 2, belgeNo: 'ORN-F-3' }), finans({ belgeId: 3, belgeNo: 'ORN-F-4', durum: 'iptal' }), finans({ belgeId: 4, belgeNo: 'ORN-F-5', cariKodu: null })]);
    assert.deepEqual(r.map((x) => [x.faturaNo, x.durum]).sort(), [['ORN-F-2', 'logoda-var-finansta-yok'], ['ORN-F-3', 'finansta-var-logoda-yok'], ['ORN-F-5', 'cari-kodu-yok']]);
  });

  test('N2: cari kodu boş firmanın belgesi aynı numaralı tek Logo faturasıyla yan yana, "cari kodu yok" sınıfında; Logo faturası ayrıca yalancı fark vermez', () => {
    const r = faturaEslesmeleri([logo({ faturaNo: 'ORN-F-9' })], [finans({ belgeNo: 'ORN-F-9', cariKodu: null })]);
    assert.equal(r.length, 1);
    assert.deepEqual([r[0]?.durum, r[0]?.logo !== null, r[0]?.finans !== null, r[0]?.cariKodu], ['cari-kodu-yok', true, true, 'ORN-C-1']);
    const iki = faturaEslesmeleri([logo({ faturaNo: 'ORN-F-9' }), logo({ faturaNo: 'ORN-F-9', cariKodu: 'ORN-C-2' })], [finans({ belgeNo: 'ORN-F-9', cariKodu: null })]);
    assert.deepEqual(iki.map((x) => x.durum).sort(), ['cari-kodu-yok', 'logoda-var-finansta-yok', 'logoda-var-finansta-yok'], 'numara iki cariye düşerse bağlanmaz');
  });

  test('B1: aynı anahtarlı iptal belge (daha büyük kimlikle) etkin belgeyi gölgelemez; sıra önemsizdir', () => {
    const acik = finans({ belgeId: 1 });
    const iptal = finans({ belgeId: 2, durum: 'iptal' });
    for (const sira of [[acik, iptal], [iptal, acik]]) {
      const r = faturaEslesmeleri([logo()], sira);
      assert.deepEqual([r.length, r[0]?.durum, r[0]?.finans?.belgeId], [1, 'eslesti', 1]);
    }
    assert.equal(faturaEslesmeleri([logo({ iptal: true })], [acik, iptal])[0]?.farklar[0], 'iptal', 'Logo iptal, finans etkin: gerçek fark');
  });

  test('N1: Logo\'da iptal edilip aynı numarayla yeniden kesilen fatura yalancı iptal farkı vermez', () => {
    const r = faturaEslesmeleri([logo({ iptal: true }), logo()], [finans()]);
    assert.deepEqual([r.length, r[0]?.durum], [1, 'eslesti']);
    assert.equal(faturaEslesmeleri([logo({ iptal: true })], [finans({ durum: 'iptal' })])[0]?.durum, 'eslesti');
  });

  test('S1: iade finansta asıl faturanın ters yönündedir (satış iadesi gider, alış iadesi gelir); iade fatura ile karışmaz', () => {
    const satisIade = faturaEslesmeleri([logo({ tur: 'satis-iade' })], [finans({ yon: 'gider', tur: 'iade' })]);
    assert.deepEqual([satisIade.length, satisIade[0]?.durum, satisIade[0]?.yon, satisIade[0]?.iade], [1, 'eslesti', 'gider', true]);
    const alisIade = faturaEslesmeleri([logo({ tur: 'alis-iade' })], [finans({ yon: 'gelir', tur: 'iade' })]);
    assert.deepEqual([alisIade.length, alisIade[0]?.durum, alisIade[0]?.yon], [1, 'eslesti', 'gelir']);
    assert.equal(faturaEslesmeleri([logo({ tur: 'satis' })], [finans({ yon: 'gelir' })])[0]?.durum, 'eslesti');
    assert.equal(faturaEslesmeleri([logo({ tur: 'alis-iade' })], [finans()]).map((x) => x.durum).includes('eslesti'), false, 'iade ile fatura karışmaz');
  });
});

describe('Kayıt bekleyen alış faturaları: kurallar (4947 LOG-3)', () => {
  const nolar = (l: EslesmeLogoFaturasi[], f: EslesmeFinansFaturasi[]) => bekleyenAlisFaturalari(faturaEslesmeleri(l, f)).map((x) => [x.cariKodu, x.faturaNo]);

  test('yalnız finansta olmayan alış bekler: satış, iade ve Logo\'da iptal edilen girmez; finansta iptal edilen yeniden bekler; sıra tarihtir', () => {
    const l = [
      logo({ faturaNo: 'ORN-3', tarih: '2026-11-09' }), logo({ faturaNo: 'ORN-2', tarih: '2026-11-05' }), logo({ faturaNo: 'ORN-S', tur: 'satis' }), logo({ faturaNo: 'ORN-I', tur: 'alis-iade' }),
      logo({ faturaNo: 'ORN-SI', tur: 'satis-iade' }), logo({ faturaNo: 'ORN-X', iptal: true }), logo(),
    ];
    assert.deepEqual(nolar(l, [finans()]).map((x) => x[1]), ['ORN-2', 'ORN-3']);
    assert.deepEqual(nolar([logo()], [finans({ durum: 'iptal' })]).map((x) => x[1]), ['ORN-F-1'], 'iptal belge faturayı kapatmaz');
  });

  test('K7: kaydedilen belge firmanın Logo kodu yokken de, başka kodluyken de listeden düşer; günü ya da toplamı tutmalıdır', () => {
    assert.deepEqual(nolar([logo()], [finans({ cariKodu: null })]), []);
    assert.deepEqual(nolar([logo()], [finans({ cariKodu: 'ORN-C-9' })]), []);
    assert.deepEqual(nolar([logo()], [finans({ cariKodu: 'ORN-C-9', tarih: '2026-11-06' })]), [], 'toplam tutuyor');
    assert.deepEqual(nolar([logo()], [finans({ cariKodu: 'ORN-C-9', tutar: '900.00', kdvTutari: '180.00' })]), [], 'gün tutuyor');
    for (const cariKodu of ['ORN-C-9', null]) {
      assert.equal(nolar([logo()], [finans({ cariKodu, tarih: '2026-10-01', tutar: '5.00', kdvTutari: '1.00' })]).length, 1, 'numarası benzeyen başka belge borcu saklamaz');
    }
  });

  test('bir belge bir faturayı düşürür: aynı numaralı iki tedarikçiden toplamı tutan gider, Logo\'da karşılığı olan belge ötekini saklamaz', () => {
    const ikisi = [logo({ cariKodu: 'ORN-C-1', net: '500', kdv: '100', brut: '600' }), logo({ cariKodu: 'ORN-C-2' })];
    assert.deepEqual(nolar(ikisi, [finans({ cariKodu: 'ORN-C-9' })]), [['ORN-C-1', 'ORN-F-1']]);
    assert.deepEqual(nolar(ikisi, [finans({ cariKodu: 'ORN-C-2' })]), [['ORN-C-1', 'ORN-F-1']]);
  });

  test('numarasız belge: aynı firma, gün, para birimi ve toplam (1 kuruş); bir belge bir faturaya önerilir', () => {
    const f = { firmaId: 7, tarih: '2026-11-04', paraBirimi: 'TRY', toplam: '1200' };
    const b = { id: 3, firmaId: 7, belgeTarihi: '2026-11-04', paraBirimi: 'TRY', toplam: '1200.01', duzenli: false };
    assert.deepEqual(numarasizBelgeleriBul([f, f], [b]), [3, null]);
    for (const fark of [{ firmaId: 8 }, { belgeTarihi: '2026-11-05' }, { paraBirimi: 'EUR' }, { toplam: '1200.02' }]) assert.deepEqual(numarasizBelgeleriBul([f], [{ ...b, ...fark }]), [null], JSON.stringify(fark));
    assert.deepEqual(numarasizBelgeleriBul([{ ...f, firmaId: null }], [b]), [null]);
  });

  test('düzenli ödeme belgesi: gün ve tutar farklı olsa da aynı ayda önerilir; önce tam tutan, sonra tutarı en yakın fatura alır', () => {
    const f = { firmaId: 7, tarih: '2026-11-18', paraBirimi: 'TRY', toplam: '5400' };
    const b = { id: 5, firmaId: 7, belgeTarihi: '2026-11-01', paraBirimi: 'TRY', toplam: '5400.00', duzenli: true };
    assert.deepEqual(numarasizBelgeleriBul([f], [b]), [5]);
    assert.deepEqual(numarasizBelgeleriBul([f], [{ ...b, toplam: '5000.00' }]), [5]);
    for (const fark of [{ duzenli: false }, { firmaId: 8 }, { paraBirimi: 'EUR' }, { belgeTarihi: '2026-10-31' }, { belgeTarihi: '2025-11-01' }]) {
      assert.deepEqual(numarasizBelgeleriBul([f], [{ ...b, ...fark }]), [null], JSON.stringify(fark));
    }
    assert.deepEqual(numarasizBelgeleriBul([{ ...f, toplam: '900' }, f], [{ ...b, toplam: '5000.00' }]), [null, 5]);
    // Aynı günlü tam tutan belge, tutarı kuruşuna eşit düzenli ödemeden önce gelir.
    assert.deepEqual(numarasizBelgeleriBul([f], [b, { ...b, id: 9, belgeTarihi: '2026-11-18', duzenli: false, toplam: '5400.01' }]), [9]);
  });
});

describe('Logo fatura eşleşmesi: uç (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici = '';
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const yaz = (url: string, payload: unknown) => app.inject({ method: 'POST', url: `/api${url}`, headers: { cookie: yonetici, 'istek-kimligi': randomUUID() }, payload: payload as object });

  before(async () => {
    ortam = await testVeritabaniKur('logofaturaeslesme');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    await o().vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'fe-yonetici', parola: PAROLA }));
    const c = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'fe-yonetici', parola: PAROLA } });
    yonetici = String(c.headers['set-cookie']).split(';')[0] ?? '';
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('salt okuma: finans belgesi ve Logo aynası eşleşir, fark ve eksikler listelenir; hiçbir şey yazılmaz; yetki finans.oku', async () => {
    const f = (await yaz('/musteri-tedarikci/firmalar/ekle', { ad: 'Deneme Tedarikçi', tur: 'tedarikci' })).json<{ firma: { id: number } }>().firma.id;
    await o().sahip.sorgu("UPDATE musteri_tedarikci_firma SET logo_cari_kodu = 'ORN-C-1' WHERE id = $1", [f]);
    // saat-serbest: eşleşme ucu sunucunun bugününden geriye 30 günlük pencere okur; belge o pencerede olmalı.
    const bugun = tesisGunu(new Date());
    const belge = (no: string, tutar: number) => yaz('/finans/belgeler/ekle', { yon: 'gider', kategori: 'mal_alimi', firmaId: f, belgeTarihi: bugun, vade: bugun, belgeNo: no, tutar, kdvOrani: 20 });
    assert.equal((await belge('ORN-F-1', 1000)).statusCode, 200);
    assert.equal((await belge('ORN-F-2', 500)).statusCode, 200);
    assert.equal((await belge('ORN-F-3', 300)).statusCode, 200);
    const satir = (ref: number, no: string, net: number) => o().sahip.sorgu(
      `INSERT INTO logo_fatura_baslik (firma, donem, logo_kayit_no, tur, fatura_no, tarih, cari_kodu, net, kdv, brut, iptal, okuma_zamani)
       VALUES (1, 1, $1, 'alis', $2, $3::date, 'ORN-C-1', $4, $5, $6, false, now())`, [ref, no, bugun, net, net * 0.2, net * 1.2]);
    await satir(1, 'ORN-F-1', 1000);
    await satir(2, 'ORN-F-2', 450);
    await satir(4, 'ORN-F-4', 100);
    const once = (await o().sahip.tek<{ n: string }>('SELECT count(*) AS n FROM finans_belge'))?.n;
    const c = await app.inject({ method: 'GET', url: '/api/logo/fatura-eslesme?gun=30', headers: { cookie: yonetici } });
    assert.equal(c.statusCode, 200, c.body);
    const g = c.json<FaturaEslesmeCevabi>();
    assert.deepEqual(g.durumlar.map((d) => [d.durum, d.sayi]), [['eslesti', 1], ['farkli', 1], ['logoda-var-finansta-yok', 1], ['finansta-var-logoda-yok', 1], ['cari-kodu-yok', 0]]);
    const farkli = g.satirlar.find((x) => x.durum === 'farkli');
    assert.deepEqual([farkli?.faturaNo, farkli?.farklar, farkli?.farkTutari, farkli?.firmaAdi], ['ORN-F-2', ['net', 'kdv', 'toplam'], '-60.00', 'Deneme Tedarikçi']);
    assert.equal(g.baglanamayan, 0);
    assert.equal((await o().sahip.tek<{ n: string }>('SELECT count(*) AS n FROM finans_belge'))?.n, once, 'finans belgesine yazılmaz');
    assert.equal((await app.inject({ method: 'GET', url: '/api/logo/fatura-eslesme?durum=farkli', headers: { cookie: yonetici } })).json<FaturaEslesmeCevabi>().toplam, 1);
    const oku = async (sorgu: string) => (await app.inject({ method: 'GET', url: `/api/logo/fatura-eslesme?${sorgu}`, headers: { cookie: yonetici } })).json<FaturaEslesmeCevabi>();
    const alis = await oku('gun=30&tur=alis');
    assert.deepEqual([alis.toplam, alis.durumlar.reduce((t, d) => t + d.sayi, 0)], [4, 4], 'dört gider faturası alıştır');
    const satis = await oku('gun=30&tur=satis');
    assert.deepEqual([satis.toplam, satis.durumlar.reduce((t, d) => t + d.sayi, 0)], [0, 0], 'tür sayaçları da daraltır');
    assert.deepEqual((await oku('gun=30&ara=orn-f-2')).satirlar.map((x) => x.faturaNo), ['ORN-F-2'], 'fatura no ile arama harf gözetmez');
    assert.equal((await oku('gun=30&ara=tedarikçi')).toplam, 4, 'firma adıyla arama (Türkçe harf)');
    const ayrik = await oku('gun=30&ara=orn-f-1&durum=farkli');
    assert.deepEqual([ayrik.toplam, ayrik.durumlar.find((d) => d.durum === 'eslesti')?.sayi], [0, 1], 'durum yalnız listeyi daraltır, sayaçları değil');
    assert.equal((await app.inject({ method: 'GET', url: '/api/logo/fatura-eslesme' })).statusCode, 401);
  });

  test('N1: tür süzgeci dört türü doğru eşler (iadeler yer değiştirmez): her tür yalnız kendi faturasını getirir', async () => {
    // saat-serbest: eşleşme ucu sunucunun bugününden geriye 30 günlük pencere okur; belge o pencerede olmalı.
    const bugun = tesisGunu(new Date());
    const turler = [['satis', 'ORN-T-1'], ['satis-iade', 'ORN-T-2'], ['alis', 'ORN-T-3'], ['alis-iade', 'ORN-T-4']] as const;
    for (const [i, [tur, no]] of turler.entries()) {
      await o().sahip.sorgu(
        `INSERT INTO logo_fatura_baslik (firma, donem, logo_kayit_no, tur, fatura_no, tarih, cari_kodu, net, kdv, brut, iptal, okuma_zamani)
         VALUES (1, 1, $1, $2, $3, $4::date, 'ORN-C-T', 100, 20, 120, false, now())`, [900 + i, tur, no, bugun]);
    }
    const oku = async (sorgu: string) => (await app.inject({ method: 'GET', url: `/api/logo/fatura-eslesme?gun=30&ara=ORN-T-&${sorgu}`, headers: { cookie: yonetici } })).json<FaturaEslesmeCevabi>();
    for (const [tur, no] of turler) {
      const c = await oku(`tur=${tur}`);
      assert.deepEqual(c.satirlar.map((x) => x.faturaNo), [no], `${tur} yalnız ${no}`);
    }
    const hepsi = await oku('');
    const yonler = Object.fromEntries(hepsi.satirlar.map((x) => [x.faturaNo, [x.yon, x.iade]]));
    assert.deepEqual(yonler, { 'ORN-T-1': ['gelir', false], 'ORN-T-2': ['gider', true], 'ORN-T-3': ['gider', false], 'ORN-T-4': ['gelir', true] });
  });

  test('yetki: finans.oku olmayan (Logo sayfası yetkili) 403 alır, finans.oku olan 200; veri sızmaz', async () => {
    const giris = async (kullaniciAdi: string) => String((await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } })).headers['set-cookie']).split(';')[0] ?? '';
    const kisi = async (kullaniciAdi: string, rol: string, islemler: string[]) => {
      const id = await o().vt.tx((db) => yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA }));
      await o().vt.sorgu('INSERT INTO rol (kod, ad) VALUES ($1, $1)', [rol]);
      await o().vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) SELECT id, unnest($2::text[]) FROM rol WHERE kod = $1', [rol, islemler]);
      await o().vt.sorgu('UPDATE kisi_rolu SET rol_id = (SELECT id FROM rol WHERE kod = $1) WHERE kisi_id = $2', [rol, id]);
      return giris(kullaniciAdi);
    };
    const logoYetkili = await kisi('fe-logocu', 'fe_logocu', ['sayfa.logo', 'ayarlar.yaz']);
    const finansOkuyan = await kisi('fe-okuyan', 'fe_okuyan', ['sayfa.finans', 'finans.oku']);
    const reddedilen = await app.inject({ method: 'GET', url: '/api/logo/fatura-eslesme', headers: { cookie: logoYetkili } });
    assert.equal(reddedilen.statusCode, 403);
    assert.equal(reddedilen.body.includes('satirlar'), false);
    assert.equal((await app.inject({ method: 'GET', url: '/api/logo/fatura-eslesme', headers: { cookie: finansOkuyan } })).statusCode, 200);
  });

  test('S1: finans iade uçundan gerçekten girilen alış iadesi (yön gelir) Logo alış iadesiyle eşleşir', async () => {
    const f = (await yaz('/musteri-tedarikci/firmalar/ekle', { ad: 'Deneme İade Tedarikçi', tur: 'tedarikci' })).json<{ firma: { id: number } }>().firma.id;
    await o().sahip.sorgu("UPDATE musteri_tedarikci_firma SET logo_cari_kodu = 'ORN-C-9' WHERE id = $1", [f]);
    // saat-serbest: eşleşme ucu sunucunun bugününden geriye 30 günlük pencere okur; belge o pencerede olmalı.
    const bugun = tesisGunu(new Date());
    const asil = await yaz('/finans/belgeler/ekle', { yon: 'gider', kategori: 'mal_alimi', firmaId: f, belgeTarihi: bugun, vade: bugun, belgeNo: 'ORN-I-1', tutar: 1000, kdvOrani: 20 });
    assert.equal(asil.statusCode, 200, asil.body);
    const iade = await yaz('/finans/belgeler/ekle', { yon: 'gelir', tur: 'iade', kategori: 'alis_iadesi', iadeBelgeId: asil.json<{ belge: { id: number } }>().belge.id, firmaId: f, belgeTarihi: bugun, vade: bugun, belgeNo: 'ORN-II-1', tutar: 200, kdvOrani: 20 });
    assert.equal(iade.statusCode, 200, iade.body);
    await o().sahip.sorgu(
      `INSERT INTO logo_fatura_baslik (firma, donem, logo_kayit_no, tur, fatura_no, tarih, cari_kodu, net, kdv, brut, iptal, okuma_zamani)
       VALUES (1, 1, 90, 'alis-iade', 'ORN-II-1', $1::date, 'ORN-C-9', 200, 40, 240, false, now())`, [bugun]);
    const g = (await app.inject({ method: 'GET', url: '/api/logo/fatura-eslesme?gun=30', headers: { cookie: yonetici } })).json<FaturaEslesmeCevabi>();
    const s = g.satirlar.find((x) => x.faturaNo === 'ORN-II-1');
    assert.deepEqual([s?.durum, s?.yon, s?.iade, s?.farklar], ['eslesti', 'gelir', true, []]);
  });

  test('4947 LOG-3: bekleyen alış ucu; kaydedilince düşer, numarasız belge önerilir, okuma kapalıysa boş, hiçbir şey yazılmaz, yetki finans.oku', async () => {
    const f = (await yaz('/musteri-tedarikci/firmalar/ekle', { ad: 'Deneme Bekleyen Tedarikçi', tur: 'ikisi' })).json<{ firma: { id: number } }>().firma.id;
    await o().sahip.sorgu("UPDATE musteri_tedarikci_firma SET logo_cari_kodu = 'Orn-B-1' WHERE id = $1", [f]);
    // saat-serbest: uç sunucunun bugününden geriye 12 aylık pencere okur; belge o pencerede olmalı.
    const bugun = tesisGunu(new Date());
    // saat-serbest: pencerenin 30 günden uzun olduğunu ölçen, bugüne göre 300 gün önceki satır.
    const eskiGun = tesisGunu(new Date(Date.now() - 300 * 86_400_000));
    const satir = (ref: number, no: string, cari: string, net: number, tur = 'alis', gun = bugun) => o().sahip.sorgu(
      `INSERT INTO logo_fatura_baslik (firma, donem, logo_kayit_no, tur, fatura_no, tarih, cari_kodu, net, kdv, brut, iptal, okuma_zamani)
       VALUES (1, 1, $1, $2, $3, $4::date, $5, $6, $7, $8, false, now())`, [ref, tur, no, gun, cari, net, net * 0.2, net * 1.2]);
    await satir(701, 'ORN-BK-1', 'ORN-B-1', 1000);
    await satir(702, 'ORN-BK-2', 'ORN-B-1', 700);
    await satir(703, 'ORN-BK-3', 'ORN-B-YOK', 50);
    await satir(704, 'ORN-BK-4', 'ORN-B-1', 10, 'alis-iade');
    await satir(705, 'ORN-BK-5', 'ORN-B-1', 300);
    await satir(706, 'ORN-BK-6', 'ORN-B-1', 400);
    await satir(707, 'ORN-BK-7', 'ORN-B-1', 500);
    await satir(708, 'ORN-BK-8', 'ORN-B-1', 700);
    await satir(709, 'ORN-BK-0', 'ORN-B-1', 20, 'alis', eskiGun);
    const oku = async (cookie = yonetici) => app.inject({ method: 'GET', url: '/api/logo/bekleyen-alis-faturalari', headers: { cookie } });
    const bk = async () => (await oku()).json<BekleyenAlisFaturalariCevabi>().satirlar.filter((x) => x.faturaNo.startsWith('ORN-BK-'));
    assert.deepEqual((await oku()).json<BekleyenAlisFaturalariCevabi>(), { satirlar: [], okumaAcik: false }, 'okuma kapalı: satır yok, hata yok');
    assert.equal((await yaz('/ayarlar/logo.baglanti/degistir', { deger: true })).statusCode, 200);
    assert.deepEqual((await oku()).json<BekleyenAlisFaturalariCevabi>(), { satirlar: [], okumaAcik: false }, 'bağlantı açık, fatura okuması kapalı: eski kopyadan satır yok');
    assert.equal((await yaz('/ayarlar/logo.fatura-listesi-okumasi/degistir', { deger: true })).statusCode, 200);

    // İptal belge ve satış belgesi aynı gün ve tutarda numarasız da olsa önerilmez.
    const iptal = await yaz('/finans/belgeler/ekle', { yon: 'gider', kategori: 'mal_alimi', firmaId: f, belgeTarihi: bugun, vade: bugun, belgeNo: null, tutar: 400, kdvOrani: 20 });
    assert.equal(iptal.statusCode, 200, iptal.body);
    const { id: iptalId, surum } = iptal.json<{ belge: { id: number; surum: number } }>().belge;
    assert.equal((await yaz(`/finans/belgeler/${String(iptalId)}/iptal`, { surum, neden: 'Deneme' })).statusCode, 200);
    const satis = await yaz('/finans/belgeler/ekle', { yon: 'gelir', kategori: 'urun_satisi', firmaId: f, belgeTarihi: bugun, vade: bugun, belgeNo: null, tutar: 500, kdvOrani: 20 });
    assert.equal(satis.statusCode, 200, satis.body);
    const numarasiz = await yaz('/finans/belgeler/ekle', { yon: 'gider', kategori: 'mal_alimi', firmaId: f, belgeTarihi: bugun, vade: bugun, belgeNo: null, tutar: 700, kdvOrani: 20 });
    assert.equal(numarasiz.statusCode, 200, numarasiz.body);
    const numarasizId = numarasiz.json<{ belge: { id: number } }>().belge.id;
    // Numarası olan başka belge aynı gün ve tutarda bile "numarasız kayıt" diye önerilmez.
    assert.equal((await yaz('/finans/belgeler/ekle', { yon: 'gider', kategori: 'mal_alimi', firmaId: f, belgeTarihi: bugun, vade: bugun, belgeNo: 'ORN-BASKA', tutar: 300, kdvOrani: 20 })).statusCode, 200);
    const say = async () => (await o().sahip.tek<{ n: string }>('SELECT count(*) AS n FROM finans_belge'))?.n;
    const once = await say();
    assert.deepEqual((await bk()).map((x) => [x.faturaNo, x.firmaId, x.numarasizBelgeId]), [
      ['ORN-BK-0', f, null], ['ORN-BK-1', f, null], ['ORN-BK-2', f, numarasizId], ['ORN-BK-3', null, null], ['ORN-BK-5', f, null], ['ORN-BK-6', f, null], ['ORN-BK-7', f, null], ['ORN-BK-8', f, null],
    ], 'numarasız belge yalnız bir faturaya önerilir');
    assert.equal(await say(), once, 'okuma belge açmaz');

    const kaydet = () => yaz('/finans/belgeler/ekle', { yon: 'gider', kategori: 'mal_alimi', firmaId: f, belgeTarihi: bugun, vade: bugun, belgeNo: 'ORN-BK-1', tutar: 1000, kdvOrani: 20 });
    const iki = await Promise.all([kaydet(), kaydet()]);
    assert.deepEqual(iki.map((c) => c.statusCode).sort(), [200, 409], 'iki kişi aynı satırdan kaydederse tek belge');
    assert.deepEqual((await bk()).map((x) => x.faturaNo), ['ORN-BK-0', 'ORN-BK-2', 'ORN-BK-3', 'ORN-BK-5', 'ORN-BK-6', 'ORN-BK-7', 'ORN-BK-8']);

    await o().vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Logocu', kullaniciAdi: 'fe-bekleyen', parola: PAROLA }));
    await o().vt.sorgu("INSERT INTO rol (kod, ad) VALUES ('fe_bekleyen', 'fe_bekleyen')");
    await o().vt.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, unnest(ARRAY['sayfa.logo', 'ayarlar.yaz']) FROM rol WHERE kod = 'fe_bekleyen'");
    await o().vt.sorgu("UPDATE kisi_rolu SET rol_id = (SELECT id FROM rol WHERE kod = 'fe_bekleyen') WHERE kisi_id = (SELECT max(id) FROM kisi)");
    const giris = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'fe-bekleyen', parola: PAROLA } });
    assert.equal((await oku(String(giris.headers['set-cookie']).split(';')[0] ?? '')).statusCode, 403);
  });

  test('4947 LOG-3: ödendi denen düzenli ödeme ikinci kez borç olmaz; aynı ayın faturasına gün ve tutar farklı olsa da önerilir, numarası yazılınca fatura listeden düşer', async () => {
    const f = (await yaz('/musteri-tedarikci/firmalar/ekle', { ad: 'Deneme Düzenli Tedarikçi', tur: 'tedarikci' })).json<{ firma: { id: number } }>().firma.id;
    await o().sahip.sorgu("UPDATE musteri_tedarikci_firma SET logo_cari_kodu = 'ORN-D-1' WHERE id = $1", [f]);
    for (const anahtar of ['logo.baglanti', 'logo.fatura-listesi-okumasi']) assert.equal((await yaz(`/ayarlar/${anahtar}/degistir`, { deger: true })).statusCode, 200, anahtar);
    // saat-serbest: uç sunucunun bugününden geriye 12 aylık pencere okur; günler geçen aydandır, ay sınırına denk gelmez.
    const [yil, ay] = tesisGunu(new Date()).split('-').map(Number) as [number, number];
    const gecenAy = ay === 1 ? `${String(yil - 1)}-12` : `${String(yil)}-${String(ay - 1).padStart(2, '0')}`;
    const hesap = await yaz('/finans/hesaplar/ekle', { ad: 'Deneme Banka', tur: 'banka', acilisBakiyesi: 100000, acilisTarihi: `${gecenAy}-01` });
    assert.equal(hesap.statusCode, 200, hesap.body);
    const odendi = async (ad: string, tutar: number, gun: string) => {
      const d = await yaz('/finans/duzenli-odemeler/ekle', { ad, kategori: 'mal_alimi', firmaId: f, tutar, kdvOrani: 20, ayinGunu: Number(gun) });
      assert.equal(d.statusCode, 200, d.body);
      const b = await yaz(`/finans/duzenli-odemeler/${String(d.json<{ duzenli: { id: number } }>().duzenli.id)}/odendi`,
        { tarih: `${gecenAy}-${gun}`, hesapId: hesap.json<{ hesap: { id: number } }>().hesap.id, yontem: 'banka' });
      assert.equal(b.statusCode, 200, b.body);
      return b.json<{ belge: { id: number; surum: number; belgeTarihi: string; vade: string; tutar: string } }>().belge;
    };
    const [kira, elektrik] = [await odendi('Deneme kira', 5400, '05'), await odendi('Deneme elektrik', 600, '10')];
    const logo = (ref: number, no: string, gun: string, net: number) => o().sahip.sorgu(
      `INSERT INTO logo_fatura_baslik (firma, donem, logo_kayit_no, tur, fatura_no, tarih, cari_kodu, net, kdv, brut, iptal, okuma_zamani)
       VALUES (1, 1, $1, 'alis', $2, $3::date, 'ORN-D-1', $4, $5, $6, false, now())`, [ref, no, `${gecenAy}-${gun}`, net, net * 0.2, net * 1.2]);
    await logo(801, 'ORN-DZ-1', '07', 4500);
    await logo(802, 'ORN-DZ-2', '20', 600);
    const bk = async () => (await app.inject({ method: 'GET', url: '/api/logo/bekleyen-alis-faturalari', headers: { cookie: yonetici } })).json<BekleyenAlisFaturalariCevabi>().satirlar
      .filter((x) => x.faturaNo.startsWith('ORN-DZ-')).map((x) => [x.faturaNo, Number(x.toplam), x.numarasizBelgeId]);
    assert.deepEqual(await bk(), [['ORN-DZ-1', 5400, kira.id], ['ORN-DZ-2', 720, elektrik.id]]);

    const no = await yaz(`/finans/belgeler/${String(elektrik.id)}/duzelt`, { kategori: 'mal_alimi', firmaId: f, belgeNo: 'ORN-DZ-2', aciklama: 'Deneme elektrik', belgeTarihi: elektrik.belgeTarihi,
      vade: elektrik.vade, paraBirimi: 'TRY', kur: 1, tutar: Number(elektrik.tutar), kdvOrani: 20, tevkifatPay: null, tevkifatPayda: null, surum: elektrik.surum });
    assert.equal(no.statusCode, 200, `ödenmiş belgeye numara yazılır: ${no.body}`);
    assert.deepEqual(await bk(), [['ORN-DZ-1', 5400, kira.id]]);
  });
});
