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
import type { KmCikanBelge, KmFaiCevabi, KmFaiIcerigi, KmOlcumRaporuCevabi, KmRaporSatiri, KmUygunlukCevabi } from '#paylasilan/sozlesme/kalite-merkezi-belge-kaydi.ts';
import { faiKagitlari } from '#paylasilan/fai-raporu.ts';
import { pdfSayfaSayisi } from '#paylasilan/pdf/pdf-ekle.ts';
import { olcumRaporuKagidi, raporAraligi, raporDegeri, raporSiniri } from '#paylasilan/olcum-raporu.ts';
import { formYaziTipleri } from '#paylasilan/pdf/yazi-tipleri-oku.ts';
import { sevkAdedi, uygunlukBeyani, uygunlukKagidi } from '#paylasilan/uygunluk-belgesi.ts';
import { satinAlmaFormPdf, type CizimKaydi } from '#paylasilan/satin-alma-form-pdf.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { ornekMalzemeNo } from '../../malzemeler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { numuneIste } from '../disari.ts';
import { resimMerkezdenEkle } from '../studyo.ts';
import { ayriRaporlananKollar, BELGE_ILETILERI, cikarmaEngeli, faiEksikleri, ilkParcaninOlcumleri, raporResimleri, sonOnayMi, uygunlukEksikleri } from './kurallar.ts';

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
describe('kayıttan çıkan belge: saf kurallar', () => {
  const resim = (id: number, merkezBelgeId: number, ek: object = {}) => ({ id, merkezBelgeId, ozet: `o${String(id)}`, aktif: true, olculdu: false, ...ek });
  const idler = (r: ReturnType<typeof resim>[]) => raporResimleri(r).map((x) => x.id);

  test('BK-R1 ölçülen revizyon kendi resmiyle girer; ölçülmemiş ikinci resim de girer, eski ve kaldırılmış olan girmez', () => {
    assert.deepEqual(idler([resim(1, 5), resim(2, 5)]), [2], 'hiç ölçülmemişse güncel revizyon');
    assert.deepEqual(idler([resim(1, 5, { olculdu: true }), resim(2, 5)]), [1], 'emir eski revizyonla ölçüldü');
    assert.deepEqual(idler([resim(1, 5, { olculdu: true }), resim(2, 5, { olculdu: true })]), [1, 2]);
    assert.deepEqual(idler([resim(1, 5, { olculdu: true }), resim(3, 6)]), [1, 3], 'ölçülmemiş resim sessizce düşmez');
    assert.deepEqual(idler([resim(1, 5, { aktif: false }), resim(3, 6, { aktif: false, olculdu: true })]), [3]);
  });

  test('BK-R2 bekleyen varken kip: durdur, neden iste, geç; bekleyen yoksa hepsi geçer', () => {
    assert.deepEqual((['durdur', 'sor', 'gec'] as const).map((k) => cikarmaEngeli(['x'], k, null)), ['durdur', 'neden', null]);
    assert.deepEqual([cikarmaEngeli(['x'], 'sor', 'neden'), cikarmaEngeli(['x'], 'durdur', 'neden'), cikarmaEngeli([], 'durdur', null)], [null, 'durdur', null]);
  });

  const BOS_FAI: Omit<KmFaiIcerigi, 'eksikler'> = {
    rapor: { emirNo: 'ORN-1', emirAdedi: 5, parcaNo: 'ORN-P', parcaAd: 'Flanş', satirlar: [], olculmemis: 0, sinirDisi: 0, oncekiDisi: 0, yanlisYazim: 0 },
    kurum: '', musteri: null, siparisNo: null, lotlar: [], malzemeler: [], lotsuzMalzeme: 0, ozelProsesler: [], belgeler: [], ncrler: [],
  };

  test('FAI-R1 ilk onaylı ilk parça esastır; onda ölçülmemiş ya da ölçümü düşmüş balon sonraki onaylıdan gelir', () => {
    const m = (balonId: number, kararId: number, dustu = false) => ({ balonId, kararId, dustu, esas: kararId === 7, tamamlar: kararId !== 9 });
    const s = ilkParcaninOlcumleri([m(1, 7), m(1, 4), m(2, 4, true), m(2, 7), m(3, 7), m(4, 4, true), m(5, 9)], false);
    assert.deepEqual([...s].map(([b, x]) => [b, x.kararId]).sort(), [[1, 4], [2, 7], [3, 7]]);
    const son = ilkParcaninOlcumleri([m(1, 4), m(1, 7), m(2, 4), m(3, 7, true), m(3, 4)], true);
    assert.deepEqual([...son].map(([b, x]) => [b, x.kararId]), [[1, 7]], 'son onayda ölçülmemiş ya da düşmüş balon eski onaydan dolmaz');
    assert.deepEqual([undefined, 'yeni-parca', 'tasarim', 'proses', 'tedarikci', 'takim', 'uzun-ara'].map((n) => sonOnayMi(n as never)), [false, false, false, true, true, true, true]);
  });

  test('FAI-R2 eksikler: boş alan, sertifikasız malzeme, sertifikasız dış işlem ve ölçülmeyen ölçü sayılır; tamamsa liste boştur', () => {
    const malzeme = { kod: 'ORN-H', ad: 'Çubuk', lotNo: 'L1', partiNo: null, dokumNo: null, sertifikaNo: null, belgeler: [] };
    const islem = { opNo: 40, ad: 'Kaplama', firma: 'Deneme', siparisNo: 'S-1' };
    assert.deepEqual(faiEksikleri(BOS_FAI, '2026-12-01'), ['Form 1: üretim lotu yok', 'Form 1: müşteri siparişi bağlı değil', 'Form 2: emre malzeme lotu çıkılmamış']);
    const dolu = { ...BOS_FAI, lotlar: ['U1'], siparisNo: 'S', malzemeler: [{ ...malzeme, sertifikaNo: 'SRT' }] };
    assert.deepEqual(faiEksikleri(dolu, '2026-12-01'), []);
    assert.deepEqual(faiEksikleri({ ...dolu, malzemeler: [malzeme], lotsuzMalzeme: 2, ozelProsesler: [islem], rapor: { ...BOS_FAI.rapor, olculmemis: 3, sinirDisi: 1 } }, '2026-12-01'),
      ['Form 2: ORN-H L1 malzeme sertifikası yok', 'Form 2: 2 malzeme çıkışının lotu yok', 'Form 2: özel proses sertifikası yok', 'Form 3: 3 ölçü ilk parçada ölçülmemiş', 'Form 3: 1 ölçü uygun değil']);
    assert.deepEqual(faiEksikleri({ ...dolu, ozelProsesler: [islem], belgeler: [{ tur: 'Özel proses sertifikası', no: 'B1', gecerlilik: '2026-12-01', parcadan: false }] }, '2026-12-01'), []);
    assert.deepEqual(faiEksikleri({ ...dolu, ozelProsesler: [islem], belgeler: [{ tur: 'Özel proses sertifikası', no: 'B2', gecerlilik: '2026-11-30', parcadan: true }] }, '2026-12-01'),
      ['Form 2: özel proses sertifikası yok', 'Form 2: B2 belgesinin geçerliliği bitmiş']);
  });

  test('FAI-R3 üç form: kaydı olmayan alan "Yok" yazar; malzeme, dış işlem ve belge Form 2 satırıdır', () => {
    const [f1, f2, f3] = faiKagitlari({
      ...BOS_FAI, eksikler: [], malzemeler: [{ kod: 'ORN-H', ad: 'Çubuk', lotNo: 'L1', partiNo: 'P1', dokumNo: 'D1', sertifikaNo: 'SRT', belgeler: ['s.pdf'] }],
      ozelProsesler: [{ opNo: 40, ad: 'Kaplama', firma: 'Deneme', siparisNo: 'S-1' }], belgeler: [{ tur: 'Test raporu', no: 'T1', gecerlilik: '2027-05-01', parcadan: true }],
    }, { faiNedeni: 'tasarim', kapsam: 'kismi' }, { no: 'FAI-1', tarih: '2026-12-02T08:00:00.000Z', kisi: 'Deneme Kişi' }, { dokNo: '', revNo: '', revTarihi: '', gizlilik: '', uyari: '' }, null);
    const giris = JSON.stringify(f1!.giris);
    for (const [ad, v] of [['Seri ya da lot no', 'Yok'], ['Müşteri', 'Yok'], ['Sipariş no', 'Yok'], ['Kapsam', 'Kısmi FAI'], ['Neden', 'Tasarım ya da revizyon değişti']]) assert.ok(giris.includes(JSON.stringify([ad, v])), ad);
    assert.deepEqual(f1!.satirlar[0]?.altlar?.[0], 'Parçaya bağlı');
    const acikMi = (kapsam: 'tam' | 'kismi', ek: object) => JSON.stringify(faiKagitlari({ ...BOS_FAI, rapor: { ...BOS_FAI.rapor, ...ek }, eksikler: [] }, { faiNedeni: 'takim', kapsam },
      { no: 'FAI-1', tarih: '2026-12-02T08:00:00.000Z', kisi: 'Deneme Kişi' }, { dokNo: '', revNo: '', revTarihi: '', gizlilik: '', uyari: '' }, null)[0]!.alt).includes('FAI tamamlanmadı');
    assert.deepEqual([acikMi('tam', {}), acikMi('tam', { olculmemis: 1 }), acikMi('kismi', { olculmemis: 1 }), acikMi('kismi', { sinirDisi: 1 })], [false, true, false, true]);
    assert.deepEqual(f1!.satirlar.map((x) => x.hucreler), [['Test raporu', 'T1', '01.05.2027']]);
    assert.deepEqual(f2!.satirlar.map((x) => x.hucreler), [
      ['Malzeme', { ad: 'ORN-H Çubuk' }, 'L1, Parti P1, Döküm D1', 'SRT, s.pdf'], ['Dış işlem', { ad: 'Op 40 Kaplama' }, 'Deneme, S-1', 'Yok'], ['Belge', { ad: 'Test raporu' }, 'Parçaya bağlı', 'T1'],
    ]);
    assert.deepEqual([f1, f2, f3].map((f) => f!.baslik.slice(-6)), ['FORM 1', 'FORM 2', 'FORM 3']);
  });

  test('UB-R1 beyanın sapma maddesi kayıttan yazılır; kaydı olmayan alan "Yok" basılır ve eksik sayılır', () => {
    const f = { emirNo: 'ORN-1', parcaNo: 'ORN-P', parcaAd: 'Flanş', revizyon: null, kurum: 'ORN', lotlar: [], sevkler: [], sapmalar: [], raporlar: [], eksikler: [] };
    assert.deepEqual([uygunlukBeyani([])[2], uygunlukBeyani(['NCR-1: Tamir', 'Op 10: 1 numune sapmayla kabul edildi'])[2]], ['Onaylı sapma yoktur.', 'Onaylı sapma: NCR-1: Tamir; Op 10: 1 numune sapmayla kabul edildi.']);
    assert.deepEqual(uygunlukEksikleri(f, false), ['Parçanın revizyonu emirde yok', 'Üretim lotu yok', 'Bu emre ölçüm raporu ya da FAI çıkarılmamış']);
    assert.deepEqual(uygunlukEksikleri({ revizyon: 'A', lotlar: ['L'] }, true), []);
    const sevk = { kalemId: 1, tarih: '2026-12-02', adet: '10.500', musteri: null, siparisNo: 'S-1', irsaliyeNo: null };
    const basilan = (kalemId: number) => {
      const k = uygunlukKagidi({ ...f, revizyon: 'B', lotlar: ['L-1', 'L-2'], sevkler: [sevk, { ...sevk, kalemId: 2, tarih: '2026-12-05', adet: '4', musteri: 'Deneme Müşteri', siparisNo: 'S-2', irsaliyeNo: 'IRS-2' }], kalemId },
        { no: 'UB-1', tarih: '2026-12-09T08:00:00.000Z', kisi: 'Deneme Kişi' }, { dokNo: '', revNo: '', revTarihi: '', gizlilik: '', uyari: '' }, null);
      const giris = JSON.stringify(k.giris);
      return [k.satirlar[0]?.hucreler, ['"Deneme Müşteri"', '["Sipariş no","S-1"]', '["İrsaliye no","Yok"]', '["Sevk tarihi","02.12.2026"]', '["Sipariş no","S-2"]', '["İrsaliye no","IRS-2"]', '["Sevk tarihi","05.12.2026"]'].map((x) => giris.includes(x))];
    };
    assert.deepEqual(basilan(1), [['ORN-P', 'Flanş', 'B', '10,5', 'L-1, L-2'], [false, true, true, true, false, false, false]]);
    assert.deepEqual(basilan(2), [['ORN-P', 'Flanş', 'B', '4', 'L-1, L-2'], [true, false, false, false, true, true, true]], 'seçilen sevk basılır');
    assert.deepEqual([sevkAdedi({ adet: '100' }), sevkAdedi({ adet: '100.000' }), sevkAdedi({ adet: null })], ['100', '100', 'Yok']);
  });

  test('BK-R5 ayrı raporlanan kol: yalnız emrin altındaki, birleşmemiş, iptal olmayan; üst ve kardeş girmez, kolun kolu girer', () => {
    const u = (id: number, ustId: number | null, iptal = false) => ({ id, ustId, iptal });
    const aile = [u(9, 4), u(1, null), u(2, 1), u(3, 1), u(4, 2), u(5, 2, true), u(6, 2)];
    assert.deepEqual([ayriRaporlananKollar(aile, 2, [2, 6]), ayriRaporlananKollar(aile, 1, [1]), ayriRaporlananKollar([], 7, [7])], [[4, 9], [2, 3, 4, 6, 9], []]);
  });

  test('BK-R3 kâğıt: ölçülmeyen "Ölçülmedi", tek taraflı sınır ve aralık sözle; bekleyen ve neden kâğıda girmez; çok resimde satır resmini söyler', () => {
    const satir = (ek: Partial<KmRaporSatiri> = {}): KmRaporSatiri => ({
      balonId: 1, no: 1, resim: 'Flanş', revizyon: 'A', nominal: 'Ø10', alt: '9.95', ust: '10.05', kritik: true, kaldirildi: false, adet: 2, enAz: '9.99', enCok: '10.2', oncekiDisi: 0,
      son: { deger: '10.01', nitel: null, uygun: true, kisi: 'Deneme Kişi', zaman: '2026-12-01T08:00:00.000Z', alet: 'ORN-KMP-1' }, ...ek,
    });
    assert.deepEqual([raporDegeri(satir()), raporDegeri(satir({ son: null })), raporSiniri(satir({ alt: null })), raporSiniri(satir({ alt: null, ust: null })), raporAraligi(satir()), raporAraligi(satir({ adet: 1 }))],
      ['10,01', 'Ölçülmedi', 'en çok 10,05', 'Geçer / geçmez', '9,99 – 10,2', '']);
    const k = olcumRaporuKagidi({ emirNo: 'ORN-1', emirAdedi: 5, parcaNo: 'ORN-P', parcaAd: 'Flanş', satirlar: [satir(), satir({ no: 2, resim: 'Kapak', son: null, adet: 0, kaldirildi: true })], olculmemis: 1, sinirDisi: 0, oncekiDisi: 0, yanlisYazim: 1 },
      { no: 'OR-1', tarih: '2026-12-02T08:00:00.000Z', kisi: 'Deneme Kişi' }, { dokNo: '', revNo: '', revTarihi: '', gizlilik: '', uyari: '' }, null);
    assert.deepEqual(k.satirlar.map((s) => [s.hucreler[3], s.hucreler[6], s.altlar?.[1]]), [['10,01', 'Uygun', 'Kritik · Flanş, Rev A'], ['Ölçülmedi', '—', 'Kritik · Resimden kaldırıldı · Kapak, Rev A']]);
    assert.match(JSON.stringify(k.giris), /Yanlış yazılıp düşürülen/);
  });

  test('BK-R4 60 ve 61 balon: her balon bir kez basılır, satır sayfa altına taşmaz, imza alanı kaybolmaz', async () => {
    for (const n of [60, 61]) {
      const satirlar = Array.from({ length: n }, (_x, i): KmRaporSatiri => ({
        balonId: i + 1, no: i + 1, resim: 'Flanş', revizyon: 'A', nominal: `ORN-OLCU-${String(i + 1)}`, alt: '9.95', ust: '10.05', kritik: false, kaldirildi: false, adet: 1, enAz: '10', enCok: '10', oncekiDisi: 0,
        son: { deger: '10', nitel: null, uygun: true, kisi: 'Deneme Kişi', zaman: '2026-12-01T08:00:00.000Z', alet: 'ORN-KMP-1' },
      }));
      const kayit: CizimKaydi[] = [];
      await satinAlmaFormPdf(olcumRaporuKagidi({ emirNo: 'ORN-1', emirAdedi: 5, parcaNo: 'ORN-P', parcaAd: 'Flanş', satirlar, olculmemis: 0, sinirDisi: 0, oncekiDisi: 0, yanlisYazim: 0 },
        { no: 'OR-1', tarih: '2026-12-02T08:00:00.000Z', kisi: 'Deneme Kişi' }, { dokNo: '', revNo: '', revTarihi: '', gizlilik: '', uyari: '' }, null), await formYaziTipleri(), kayit);
      const metin = kayit.flatMap((k) => (k.tur === 'metin' ? [k] : []));
      const olculer = metin.filter((k) => k.metin.startsWith('ORN-OLCU-'));
      assert.deepEqual(olculer.map((k) => k.metin), satirlar.map((s) => s.nominal));
      assert.ok(new Set(olculer.map((k) => k.sayfa)).size > 1 && olculer.every((k) => k.ust < 285), 'A4 yüksekliği 297 mm');
      assert.equal(metin.filter((k) => k.metin === 'Ad, imza').length, 1);
    }
  });
});

// 4877 D4a: ölçüm raporu ölçümlerden basılır; çıkan belge içeriği ve PDF'iyle donar.
describe('kayıttan ölçüm raporu (gerçek PostgreSQL, gerçek giriş)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonId = 0;
  let yonetici = '';
  let kalite = '';
  let okur = '';
  let flans = 0;
  let emir = 0;
  let baskaEmir = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const oku = (cerez: string, url: string): Promise<LightMyRequestResponse> => app.inject({ method: 'GET', url: `/api${url}`, headers: { cookie: cerez } });
  const yaz = (cerez: string, url: string, govde: unknown, kimlik: string = randomUUID()): Promise<LightMyRequestResponse> => app.inject({
    method: 'POST', url: `/api${url}`, payload: govde as object, headers: { cookie: cerez, [ISTEK_KIMLIGI_BASLIGI]: kimlik },
  });
  const ileti = (r: LightMyRequestResponse): unknown => (r.json() as { mesaj?: unknown }).mesaj;
  async function girisYap(kullaniciAdi: string, rolKodu: string | null): Promise<{ id: number; cerez: string }> {
    const rol = async (kod: string) => (await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [kod]))!.id;
    const id = rolKodu === null ? yonId : await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yonId, yeni, await rol(rolKodu));
      await rolAl(db, yonId, yeni, await rol('yonetici'));
      return yeni;
    });
    const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(r.statusCode, 200, r.body);
    return { id, cerez: String(r.headers['set-cookie']).split(';')[0] ?? '' };
  }
  async function merkez<T>(cerez: string, yol: string, govde: unknown): Promise<T> {
    const c = await yaz(cerez, yol, govde);
    assert.equal(c.statusCode, 200, c.body);
    return c.json() as T;
  }

  const yol = (e: number) => `/kalite-merkezi/belge-kaydi/olcum-raporu/${String(e)}`;
  const rapor = async (e = emir): Promise<KmOlcumRaporuCevabi> => {
    const r = await oku(kalite, yol(e));
    assert.equal(r.statusCode, 200, r.body);
    return r.json() as KmOlcumRaporuCevabi;
  };
  const cikar = async (ek: { damga?: string; neden?: string } = {}, kimlik?: string, cerez = kalite) => yaz(cerez, yol(emir), { damga: (await rapor()).damga, ...ek }, kimlik);
  const belge = (r: LightMyRequestResponse): KmCikanBelge => { assert.equal(r.statusCode, 200, r.body); return (r.json() as { belge: KmCikanBelge }).belge; };
  const pdf = async (id: number): Promise<Buffer> => { const r = await oku(kalite, `/kalite-merkezi/belge-kaydi/${String(id)}/pdf`); assert.equal(r.statusCode, 200, r.body); return r.rawPayload; };
  const olc = async (balonId: number, deger: string, numuneId?: number, uretimEmriId = emir): Promise<number> => {
    const r = await yaz(kalite, '/kalite-merkezi/studyo/olcumler/yaz', { uretimEmriId, ...(numuneId === undefined ? {} : { numuneId }), olcumler: [{ balonId, deger }] });
    assert.equal(r.statusCode, 200, r.body);
    return (r.json() as { olcumler: { id: number }[] }).olcumler[0]!.id;
  };
  const ayar = (anahtar: string, deger: string) => o().sahip.sorgu(
    'INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ($1, to_jsonb($2::text), $3) ON CONFLICT (anahtar) DO UPDATE SET deger = EXCLUDED.deger', [anahtar, deger, yonId]);
  const kayitli = (id: number) => o().vt.tek<{ icerik: unknown; ozet: string; neden: string | null; bekleyen: string[] }>(
    'SELECT icerik, pdf_ozeti AS ozet, neden, bekleyen FROM kalite_merkezi_cikan_belge WHERE id = $1', [id]);
  const deger = (r: KmOlcumRaporuCevabi) => r.rapor.satirlar.map((s) => (s.son === null ? null : Number(s.son.deger)));

  before(async () => {
    ortam = await testVeritabaniKur('km_belge_kaydi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yonId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'kmb-yon', parola: PAROLA }));
    assert.equal((await ornekVeriYukle(ortam.vt, await zincir('uretim-emirleri'), { ortam: 'test', bildir: () => undefined })).durum, 'yuklendi');
    yonetici = (await girisYap('kmb-yon', null)).cerez;
    kalite = (await girisYap('kmb-kalite', 'kalite')).cerez;
    const okurRolu = (await o().vt.tek<{ id: number }>("INSERT INTO rol (kod, ad) VALUES ('kmb_okur', 'Deneme okur') RETURNING id"))!.id;
    for (const islem of ['sayfa.kalite-merkezi', 'kalite-merkezi.oku']) await o().vt.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [okurRolu, islem]);
    okur = (await girisYap('kmb-okur', 'kmb_okur')).cerez;
    flans = (await o().vt.tx((db) => ornekMalzemeNo(db, 'flans')))!;
    emir = (await o().vt.tek<{ id: number }>('SELECT id FROM uretim_emri WHERE malzeme_no = $1 ORDER BY id LIMIT 1', [flans]))!.id;
    baskaEmir = (await o().vt.tek<{ id: number }>('SELECT id FROM uretim_emri WHERE malzeme_no <> $1 ORDER BY id LIMIT 1', [flans]))!.id;
    const icerik = Buffer.from('%PDF-1.4\n% belge-kaydi\n%%EOF\n');
    const ozet = createHash('sha256').update(icerik).digest('hex');
    await merkez(yonetici, `/dosyalar/${ozet}/parca`, { sira: 0, toplam: 1, veri: icerik.toString('base64') });
    const b = await merkez<{ id: number; surum: number; revizyonlar: { id: number }[] }>(yonetici, '/cizimler', { ad: 'Flanş resmi', tur: 'teknik-resim', ozet, dosyaAdi: 'flans.pdf' });
    await merkez(yonetici, `/cizimler/${b.id}/revizyonlar/${b.revizyonlar[0]?.id}/yayinla`, { surum: b.surum });
    const resim = (await o().vt.tx((db) => resimMerkezdenEkle(db, yonId, { malzemeNo: flans, merkezBelgeId: b.id, revizyon: 'A' }))).id;
    const balon = async (no: number) => (await o().sahip.tek<{ id: number }>(
      "INSERT INTO kalite_merkezi_balon (resim_id, no, nominal, alt, ust, guncelleyen_id) VALUES ($1, $2, 'Ø10', 9.95, 10.05, $3) RETURNING id", [resim, no, yonId]))!.id;
    b1 = await balon(1);
    b2 = await balon(2);
    b3 = await balon(3);
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('BK-1 ölçüm yokken rapor çıkmaz; son geçerli değer basılır, yanlış yazım basılmaz; ölçülmeyen ve son ölçümü düşen balon "ölçülmedi"', async () => {
    const bos = await rapor();
    assert.deepEqual([deger(bos), bos.rapor.olculmemis], [[null, null, null], 3]);
    const red = await cikar({ neden: 'Deneme' });
    assert.deepEqual([red.statusCode, ileti(red)], [409, BELGE_ILETILERI.olcumYok]);
    await olc(b1, '10');
    const yanlis = await olc(b1, '100');
    await olc(b2, '10.2');
    assert.deepEqual(deger(await rapor()), [100, 10.2, null]);
    assert.equal((await yaz(kalite, `/kalite-merkezi/olcum-cevaplari/${String(yanlis)}`, { cevap: 'yanlis-yazim' })).statusCode, 200);
    assert.deepEqual(deger(await rapor()), [null, 10.2, null]);
    await olc(b1, '10.01');
    const r = (await rapor()).rapor;
    assert.deepEqual([deger(await rapor()), r.olculmemis, r.sinirDisi, r.yanlisYazim], [[10.01, 10.2, null], 1, 1, 1]);
    assert.deepEqual([r.satirlar[0]?.adet, Number(r.satirlar[0]?.enAz), Number(r.satirlar[0]?.enCok), r.satirlar[1]?.son?.uygun], [2, 10, 10.01, false]);
    // Son ölçüm uygun, önceki sınır dışı: sonuç uygun kalır, öncekiler ayrıca sayılır; düşürülen (100) sayılmaz.
    assert.deepEqual([r.oncekiDisi, r.satirlar.map((s) => s.oncekiDisi)], [0, [0, 0, 0]]);
    await olc(b2, '9.9'); await olc(b2, '10');
    const d = (await rapor()).rapor;
    assert.deepEqual([d.satirlar[1]?.son?.uygun, d.satirlar[1]?.oncekiDisi, d.oncekiDisi, d.sinirDisi], [true, 2, 1, 0]);
    assert.deepEqual(olcumRaporuKagidi(d, { no: 'OR-1', tarih: '2026-12-02T08:00:00.000Z', kisi: '' }, { dokNo: '', revNo: '', revTarihi: '', gizlilik: '', uyari: '' }, null).satirlar.map((s) => s.hucreler[6]),
      ['Uygun', 'Uygun, önceki 2 ölçüm sınır dışı', '—']);
  });

  test('BK-2 çıkan belge donar: sonra ölçüm, parça adı ve baskı düzeni değişir; içerik, özet ve PDF aynı kalır, yeniden çıkarınca yeni numara', async () => {
    const ilk = belge(await cikar({ neden: 'Deneme' }));
    assert.match(ilk.no, /^OR-\d{4}-0001$/);
    const [once, dosya] = [await kayitli(ilk.id), await pdf(ilk.id)];
    assert.equal(dosya.subarray(0, 5).toString(), '%PDF-');
    assert.equal(createHash('sha256').update(dosya).digest('hex'), once?.ozet);
    await olc(b3, '10');
    await o().sahip.sorgu("UPDATE malzeme_katalog_karti SET kayit = jsonb_set(kayit, '{com,ad}', '\"Yeni ad\"') WHERE no = $1", [flans]);
    await ayar('kalite-merkezi.olcum-raporu-dok-no', 'ORN-FR-99');
    assert.deepEqual([await kayitli(ilk.id), (await pdf(ilk.id)).equals(dosya)], [once, true]);
    const ikinci = belge(await cikar({ neden: 'Deneme' }));
    assert.match(ikinci.no, /-0002$/);
    assert.equal((await pdf(ikinci.id)).equals(dosya), false);
    assert.deepEqual((await rapor()).belgeler.map((b) => [b.no, b.kisi]), [[ikinci.no, 'Deneme kmb-kalite'], [ilk.no, 'Deneme kmb-kalite']]);
  });

  test('BK-3 tablo değişmez; aynı istek tek belge; aynı anda iki çıkarma iki ayrı numara; eski görüntüyle çıkarma 409', async () => {
    for (const sql of ["UPDATE kalite_merkezi_cikan_belge SET no = 'x'", 'DELETE FROM kalite_merkezi_cikan_belge', 'TRUNCATE kalite_merkezi_cikan_belge']) await assert.rejects(o().sahip.sorgu(sql));
    const say = async () => (await rapor()).belgeler.length;
    const once = await say();
    const kimlik = randomUUID();
    const damga = (await rapor()).damga;
    const ayni = [belge(await cikar({ damga, neden: 'Deneme' }, kimlik)), belge(await cikar({ damga, neden: 'Deneme' }, kimlik))];
    assert.deepEqual([ayni[0]?.id === ayni[1]?.id, await say()], [true, once + 1]);
    const iki = (await Promise.all([cikar({ damga, neden: 'Deneme' }), cikar({ damga, neden: 'Deneme' })])).map(belge);
    assert.equal(new Set(iki.map((b) => b.no)).size, 2);
    await olc(b3, '10.02');
    const eski = await cikar({ damga, neden: 'Deneme' });
    assert.deepEqual([eski.statusCode, ileti(eski), await say()], [409, BELGE_ILETILERI.degisti, once + 3]);
  });

  test('BK-4 karar bekleyen varken: nedensiz 400, nedenle çıkar ve iz kalır; Durdurur 409, Uyarır geçer; başka emrin bekleyeni etkilemez', async () => {
    const [resimB] = await o().vt.sorgu<{ id: number }>('SELECT id FROM kalite_merkezi_balon WHERE id = $1', [b1]);
    const temizBekleyen = (await rapor()).bekleyen;
    const { id: numuneId } = await o().vt.tx((db) => numuneIste(db, yonId, { uretimEmriId: emir, opNo: 10, balonlar: [resimB!.id], neden: 'Her 20 parça' }));
    const bekleyen = (await rapor()).bekleyen;
    assert.deepEqual(bekleyen.filter((x) => !temizBekleyen.includes(x)), ['1 numune karar bekliyor']);
    assert.ok(!(await rapor(baskaEmir)).bekleyen.includes('1 numune karar bekliyor'));
    const nedensiz = await cikar();
    assert.deepEqual([nedensiz.statusCode, ileti(nedensiz)], [400, BELGE_ILETILERI.neden]);
    const nedenli = await kayitli(belge(await cikar({ neden: 'Müşteri sevk öncesi istedi' })).id);
    assert.deepEqual([nedenli?.neden, nedenli?.bekleyen], ['Müşteri sevk öncesi istedi', bekleyen]);
    await ayar('kalite-merkezi.belge-bekleyen-karar', 'durdur');
    const durdu = await cikar({ neden: 'Deneme' });
    assert.deepEqual([durdu.statusCode, ileti(durdu)], [409, BELGE_ILETILERI.durdur]);
    await ayar('kalite-merkezi.belge-bekleyen-karar', 'gec');
    assert.deepEqual((await kayitli(belge(await cikar()).id))?.bekleyen, bekleyen);
    await ayar('kalite-merkezi.belge-bekleyen-karar', 'sor');
    await olc(b1, '11', numuneId);
    assert.equal((await yaz(kalite, `/kalite-merkezi/studyo/numuneler/${String(numuneId)}/karar`, { karar: 'ret', not: 'Sınır dışı' })).statusCode, 200);
    assert.ok((await rapor()).bekleyen.some((x) => /açık NCR/.test(x)), 'açık uygunsuzluk da bekleyendir');
  });

  test('BK-5 yetki: okuyan görür ve eski belgeyi açar, çıkaramaz; olmayan emir ve belge 404', async () => {
    const r = await oku(okur, yol(emir));
    assert.equal(r.statusCode, 200);
    const sonBelge = (r.json() as KmOlcumRaporuCevabi).belgeler[0]!.id;
    assert.equal((await oku(okur, `/kalite-merkezi/belge-kaydi/${String(sonBelge)}/pdf`)).statusCode, 200);
    assert.equal((await cikar({ neden: 'Deneme' }, undefined, okur)).statusCode, 403);
    assert.deepEqual([(await oku(kalite, yol(99999999))).statusCode, (await oku(kalite, '/kalite-merkezi/belge-kaydi/99999999/pdf')).statusCode], [404, 404]);
  });

  test('BK-6 ölçülen balon resimden kaldırılınca rapordan düşmez; ölçülmemiş ya da ölçümü düşürülmüş kaldırılan balon girmez', async () => {
    const once = (await rapor()).rapor;
    const satir2 = once.satirlar.find((s) => s.balonId === b2)!;
    await olc(b2, '10.3');
    const ek = async (no: number) => (await o().sahip.tek<{ id: number }>(
      "INSERT INTO kalite_merkezi_balon (resim_id, no, nominal, alt, ust, guncelleyen_id) SELECT resim_id, $2, 'Ø10', 9.95, 10.05, guncelleyen_id FROM kalite_merkezi_balon WHERE id = $1 RETURNING id", [b1, no]))!.id;
    const [bos, dusen] = [await ek(8), await ek(9)];
    assert.equal((await yaz(kalite, `/kalite-merkezi/olcum-cevaplari/${String(await olc(dusen, '99'))}`, { cevap: 'yanlis-yazim' })).statusCode, 200);
    await o().sahip.sorgu('UPDATE kalite_merkezi_balon SET aktif = false WHERE id = ANY($1::int[])', [[b2, bos, dusen]]);
    const r = (await rapor()).rapor;
    assert.deepEqual(r.satirlar.map((s) => [s.no, s.kaldirildi]), [[1, false], [2, true], [3, false]]);
    const s2 = r.satirlar.find((s) => s.balonId === b2)!;
    assert.deepEqual([s2.adet, s2.son?.uygun, r.sinirDisi], [satir2.adet + 1, false, once.sinirDisi + 1]);
  });

  test('BK-7 cevapsız sınır dışı ölçü ve uygunsuz çıkan aletle alınan ölçüm bekleyendir; cevap ve karar satırı kaldırır', async () => {
    const tur = (await o().sahip.tek<{ id: number }>('SELECT id FROM olcu_aleti_turu ORDER BY id LIMIT 1'))!.id;
    const gun = async (geri: number) => (await o().vt.tek<{ g: string }>("SELECT to_char((now() AT TIME ZONE 'Europe/Istanbul')::date - $1::int, 'YYYY-MM-DD') AS g", [geri]))!.g;
    const alet = await merkez<{ id: number }>(yonetici, '/olcu-aletleri', { no: 'ORN-BK-7', turId: tur, ilkKalibrasyon: { tarih: await gun(40), sonuc: 'uygun' } });
    const kimlik = await olc(b1, '12');
    await o().sahip.sorgu(
      `INSERT INTO kalite_merkezi_olcum (balon_id, uretim_emri_id, deger, uygun, kaynak, kisi_id, olcu_aleti_id, iz_tutuldu, zaman)
       SELECT balon_id, uretim_emri_id, 10, true, kaynak, kisi_id, $2, true, now() - interval '5 days' FROM kalite_merkezi_olcum WHERE id = $1`, [kimlik, alet.id]);
    const cevapsiz = async () => (await rapor()).bekleyen.filter((x) => x.endsWith('sınır dışı ölçüm cevap bekliyor')).map((x) => Number.parseInt(x, 10))[0] ?? 0;
    const say = await cevapsiz();
    assert.ok(say >= 1);
    assert.equal((await yaz(kalite, `/kalite-merkezi/olcum-cevaplari/${String(kimlik)}`, { cevap: 'yanlis-yazim' })).statusCode, 200);
    assert.equal(await cevapsiz(), say - 1);
    const aletli = async (e = emir) => (await rapor(e)).bekleyen.filter((x) => x.includes('ORN-BK-7'));
    assert.deepEqual(await aletli(), []);
    await merkez(yonetici, `/olcu-aletleri/${String(alet.id)}/kalibrasyon-kaydet`, { tarih: await gun(1), sonuc: 'uygunsuz' });
    assert.deepEqual([await aletli(), await aletli(baskaEmir)], [['1 ölçüm, kalibrasyonu uygunsuz çıkan ORN-BK-7 ile alınmış; karar bekliyor'], []]);
    const etki = ((await oku(kalite, '/kalite-merkezi/alet-etkileri')).json() as { etkiler: { kayitId: number; aletId: number; sonOlcumId: number; oncekiUygun: string | null }[] }).etkiler.find((e) => e.aletId === alet.id)!;
    await merkez(kalite, `/kalite-merkezi/alet-etkileri/${String(etki.kayitId)}/kapat`, { sonOlcumId: etki.sonOlcumId, oncekiUygun: etki.oncekiUygun, gerekce: 'Yeniden ölçüldü' });
    assert.deepEqual(await aletli(), []);
  });

  test('BK-8 kolda yapılan ölçüm: birleşmeden önce ana işin raporuna girmez ve kol adıyla söylenir; birleşince değeri, bekleyeni ve sonucu girer', async () => {
    const kol = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO uretim_emri (parca_no, parca_ad, adet, acan_id, istasyon_id, malzeme_no, ust_emir_id, bolunme_sira)
       SELECT parca_no, parca_ad, 1, acan_id, istasyon_id, malzeme_no, id, 1 FROM uretim_emri WHERE id = $1 RETURNING id`, [emir]))!.id;
    await olc(b3, '10', undefined, emir);
    const kolNo = (await rapor(kol)).rapor.emirNo;
    assert.deepEqual([(await rapor(kol)).ustEmir, (await rapor()).ustEmir], [(await rapor()).rapor.emirNo, null]);
    const once = await rapor();
    const kolOlcumu = await olc(b3, '10.4', undefined, kol);
    const { id: numuneId } = await o().vt.tx((db) => numuneIste(db, yonId, { uretimEmriId: kol, opNo: 10, balonlar: [b3], neden: 'Her 20 parça' }));
    const ayri = await rapor();
    assert.deepEqual([ayri.rapor, ayri.bekleyen, ayri.ayriKollar], [once.rapor, once.bekleyen, [kolNo]]);
    await o().sahip.sorgu("UPDATE uretim_emri SET birlestigi_emir_id = $2, durum = 'iptal', iptal = now() WHERE id = $1", [kol, emir]);
    const birlesik = await rapor();
    const satir3 = (r: KmOlcumRaporuCevabi) => r.rapor.satirlar.find((s) => s.balonId === b3)!;
    assert.deepEqual([Number(satir3(birlesik).son?.deger), satir3(birlesik).adet, birlesik.rapor.sinirDisi, birlesik.ayriKollar], [10.4, satir3(once).adet + 1, once.rapor.sinirDisi + 1, []]);
    assert.ok(birlesik.bekleyen.includes('1 numune karar bekliyor') && !once.bekleyen.includes('1 numune karar bekliyor'));
    assert.notEqual(birlesik.damga, once.damga);
    assert.equal((await yaz(kalite, `/kalite-merkezi/olcum-cevaplari/${String(kolOlcumu)}`, { cevap: 'yanlis-yazim' })).statusCode, 200);
    await olc(b3, '10.4', numuneId, kol);
    assert.equal((await yaz(kalite, `/kalite-merkezi/studyo/numuneler/${String(numuneId)}/karar`, { karar: 'ret', not: 'Sınır dışı' })).statusCode, 200);
    assert.ok((await rapor()).bekleyen.some((x) => x.startsWith(`${kolNo}: `) && x.includes('açık NCR')), 'kolun uygunsuzluğu kolun numarasıyla');
  });

  test('FAI-1 onaylı ilk parça yokken çıkmaz; onaylanan ilk parçanın ölçümü basılır, reddedilen, seri, periyodik numune ve başka adımın ölçümü basılmaz; çıkan belge donar', async () => {
    const fEmir = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO uretim_emri (parca_no, parca_ad, adet, acan_id, istasyon_id, malzeme_no)
       SELECT parca_no, parca_ad, 5, acan_id, istasyon_id, malzeme_no FROM uretim_emri WHERE id = $1 RETURNING id`, [emir]))!.id;
    const adimlar = await o().sahip.sorgu<{ id: number; opNo: number }>(
      `INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, kisi_id)
       SELECT $1, sira, op_no, operasyon_tipi_id, ad, kisi_id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $2 ORDER BY sira LIMIT 2 RETURNING id, op_no AS "opNo"`, [fEmir, emir]);
    const [a1, a2] = [adimlar[0]!, adimlar[1]!];
    const fyol = `/kalite-merkezi/belge-kaydi/fai/${String(fEmir)}`;
    const fai = async (): Promise<KmFaiCevabi> => { const r = await oku(kalite, fyol); assert.equal(r.statusCode, 200, r.body); return r.json() as KmFaiCevabi; };
    const cikarFai = async (cerez = kalite) => yaz(cerez, fyol, { damga: (await fai()).damga, faiNedeni: 'yeni-parca', kapsam: 'tam', neden: 'Deneme' });
    const koy = async (balonId: number, d: string, isEmriId: number | null, numuneId: number | null = null) => (await o().sahip.tek<{ id: number }>(
      `INSERT INTO kalite_merkezi_olcum (balon_id, uretim_emri_id, deger, uygun, kaynak, kisi_id, is_emri_id, numune_id, iz_tutuldu)
       VALUES ($1, $2, $3, true, 'kalite', $4, $5, $6, true) RETURNING id::int AS id`, [balonId, fEmir, d, yonId, isEmriId, numuneId]))!.id;
    const karar = (k: 'onay' | 'ret', isEmriId: number, sonOlcum: number) => o().sahip.sorgu(
      `INSERT INTO kalite_merkezi_ilk_parca_karari (uretim_emri_id, karar, adet, kisi_id, is_emri_id, olcu_durumu, eksik_olcu, sinir_disi_olcu, son_olcum_id)
       VALUES ($1, $2, 1, $3, $4, 'tam', 0, 0, $5)`, [fEmir, k, yonId, isEmriId, sonOlcum]);
    const degerler = async () => (await fai()).icerik.rapor.satirlar.map((s) => [s.no, s.son === null ? null : Number(s.son.deger)]);

    await karar('ret', a1.id, await koy(b1, '10.04', a1.id));
    assert.deepEqual(await degerler(), [[1, null], [3, null]]);
    const erken = await cikarFai();
    assert.deepEqual([erken.statusCode, ileti(erken)], [409, BELGE_ILETILERI.ilkParcaYok]);

    await koy(b1, '10.01', a1.id);
    const { id: numuneId } = await o().vt.tx((db) => numuneIste(db, yonId, { uretimEmriId: fEmir, opNo: a1.opNo, balonlar: [b3], neden: 'Her 20 parça' }));
    await koy(b3, '10.03', a1.id, numuneId);
    await karar('onay', a1.id, await koy(b3, '9.99', a2.id));
    await koy(b1, '9.96', a1.id);
    assert.deepEqual(await degerler(), [[1, 10.01], [3, null]], 'yalnız onaylanan ilk parçanın dönemi ve adımı');
    await karar('onay', a2.id, await koy(b3, '10.02', a2.id));
    assert.deepEqual(await degerler(), [[1, 10.01], [3, 10.02]]);

    await o().sahip.sorgu(
      `INSERT INTO kalite_merkezi_belge (koleksiyon, kimlik, govde, degistiren_id) VALUES
         ('belge', 'orn-bk-1', $1, $5), ('belge', 'orn-bk-2', $2, $5), ('belge', 'orn-bk-3', $3, $5), ('belge', 'orn-bk-4', $4, $5)`,
      [{ tur: 'Test raporu', belgeNo: 'ORN-TR-1', bagli: { col: 'emir', id: `ue-${String(fEmir)}`, no: 'x' } }, { tur: 'Test raporu', belgeNo: 'ORN-TR-2', arsiv: true, bagli: { col: 'emir', id: `ue-${String(fEmir)}` } },
        { tur: 'Test raporu', belgeNo: 'ORN-TR-3', bagli: { col: 'emir', id: `ue-${String(emir)}` } }, { tur: 'Prosedür', belgeNo: 'ORN-TR-4', bagli: { col: 'emir', id: `ue-${String(fEmir)}` } }].map((g) => JSON.stringify(g)).concat(String(yonId)));
    const f = await fai();
    assert.deepEqual(f.icerik.belgeler.map((b) => b.no), ['ORN-TR-1']);
    assert.ok(f.icerik.eksikler.includes('Form 2: emre malzeme lotu çıkılmamış') && !f.icerik.eksikler.some((x) => x.startsWith('Form 3')));

    assert.equal((await cikarFai(okur)).statusCode, 403);
    assert.equal((await yaz(kalite, fyol, { damga: f.damga, neden: 'Deneme' })).statusCode, 400, 'FAI nedeni ve kapsamı seçilir');
    const b = belge(await cikarFai());
    assert.match(b.no, /^FAI-\d{4}-0001$/);
    const [once, dosya] = [await kayitli(b.id), await pdf(b.id)];
    assert.deepEqual([(once?.icerik as { faiNedeni: string }).faiNedeni, createHash('sha256').update(dosya).digest('hex'), await pdfSayfaSayisi(dosya)], ['yeni-parca', once?.ozet, 3]);
    await o().sahip.sorgu("UPDATE malzeme_katalog_karti SET kayit = jsonb_set(kayit, '{com,ad}', '\"Başka ad\"') WHERE no = $1", [flans]);
    assert.deepEqual([await kayitli(b.id), (await pdf(b.id)).equals(dosya)], [once, true]);
    assert.deepEqual([(await fai()).belgeler.map((x) => x.no), (await rapor(fEmir)).belgeler], [[b.no], []], 'belge türleri ayrı listelenir');
    const ikinci = belge(await cikarFai());
    assert.match(ikinci.no, /-0002$/);

    // Takım değişti, adım yeniden onaylandı: değişiklik raporu yeni parçayı, yeni parça raporu ilk onayı basar.
    await karar('onay', a1.id, await koy(b1, '9.97', a1.id));
    const neden = async (n: string) => { const r = await oku(kalite, `${fyol}?faiNedeni=${n}`); assert.equal(r.statusCode, 200, r.body); return r.json() as KmFaiCevabi; };
    const b1b3 = (x: KmFaiCevabi) => x.icerik.rapor.satirlar.map((s) => (s.son === null ? null : Number(s.son.deger)));
    const takim = await neden('takim');
    assert.deepEqual([b1b3(takim), b1b3(await neden('yeni-parca')), await degerler()], [[9.97, 10.02], [10.01, 10.02], [[1, 10.01], [3, 10.02]]]);
    const yanlisDamga = await yaz(kalite, fyol, { damga: (await fai()).damga, faiNedeni: 'takim', kapsam: 'tam', neden: 'Deneme' });
    assert.deepEqual([yanlisDamga.statusCode, ileti(yanlisDamga)], [409, BELGE_ILETILERI.degisti], 'başka nedenle görülen içerik bu nedenle çıkmaz');
    const t = belge(await yaz(kalite, fyol, { damga: takim.damga, faiNedeni: 'takim', kapsam: 'tam', neden: 'Deneme' }));
    assert.equal(Number((((await kayitli(t.id))?.icerik as KmFaiCevabi['icerik']).rapor.satirlar[0]!.son!).deger), 9.97);
    await karar('onay', a2.id, await koy(b1, '9.98', a1.id));
    assert.deepEqual(b1b3(await neden('takim')), [9.97, null], 'son onayda ölçülmemiş balon eski onaydan dolmaz');
  });

  const lot = async (emirId: number, no: string, karar: string | null) => o().sahip.sorgu(
    `WITH r AS (INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, acan_kisi_id, lot_no, kalite_karari, kalite_karari_zamani)
                SELECT $1, 1 + (SELECT count(*) FROM stok_refakat_partisi WHERE uretim_emri_id = $1), malzeme_no, $2, $3, $4::text, CASE WHEN $4::text IS NOT NULL THEN now() END FROM uretim_emri WHERE id = $1 RETURNING id, malzeme_id)
     INSERT INTO stok_parti (malzeme_id, uretim_emri_id, refakat_partisi_id, acan_kisi_id, lot_no) SELECT malzeme_id, $1, id, $2, $3 FROM r`, [emirId, yonId, no, karar]);

  test('FAI-2 Form 2 malzemesi emre çıkılan lottandır; birleşen kolun lotu da girer, sarf malzemesi ve geri alınan girmez', async () => {
    const emirAc = async (ust: number | null) => (await o().sahip.tek<{ id: number }>(
      `INSERT INTO uretim_emri (parca_no, parca_ad, adet, acan_id, istasyon_id, malzeme_no, ust_emir_id, bolunme_sira)
       SELECT parca_no, parca_ad, 5, acan_id, istasyon_id, malzeme_no, $2::int, CASE WHEN $2::int IS NULL THEN NULL ELSE 1 END FROM uretim_emri WHERE id = $1 RETURNING id`, [emir, ust]))!.id;
    const ana = await emirAc(null);
    const kol = await emirAc(ana);
    await o().sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-BKM-', 0) ON CONFLICT (onek) DO NOTHING");
    const kart = async (sira: number, tur: string) => (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id, gkk_gerekli)
       VALUES ($1, $2, 'ORN-BKM-', $3, 'aktif', $4, $5, $5, false) RETURNING no`, [`orn-bkm-${String(sira)}`, tur, sira, JSON.stringify({ id: `orn-bkm-${String(sira)}`, com: { ad: `ORN- ${tur}`, birim: 'adet' } }), yonId]))!.no;
    const [ham, sarf] = [await kart(1, 'hammadde'), await kart(2, 'sarf')];
    for (const [dokumNo, sertifikaNo] of [['ORN-BKD-1', 'ORN-S-1'], ['ORN-BKD-2', undefined], ['ORN-BKD-3', 'ORN-S-3']] as const) {
      await merkez(yonetici, '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: ham, miktar: '10', parti: { dokumNo, ...(sertifikaNo === undefined ? {} : { sertifikaNo }) } }] });
    }
    await merkez(yonetici, '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: sarf, miktar: '5', parti: { dokumNo: 'ORN-BKD-4' } }] });
    const konumId = (await o().vt.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
    const cik = async (malzemeId: number, dokumNo: string, uretimEmriId: number) => {
      const parti = (await o().vt.tek<{ id: number }>('SELECT id::int AS id FROM stok_parti WHERE dokum_no = $1', [dokumNo]))!.id;
      return merkez<{ hareketIdler: number[] }>(yonetici, '/stok/cikis', { malzemeId, konumId, partiId: parti, miktar: '1', cikisNedeni: 'uretime_sarf', uretimEmriId });
    };
    await cik(ham, 'ORN-BKD-1', ana);
    await cik(sarf, 'ORN-BKD-4', ana);
    await cik(ham, 'ORN-BKD-2', kol);
    const geri = await cik(ham, 'ORN-BKD-3', ana);
    await merkez(yonetici, `/stok/hareketler/${String(geri.hareketIdler[0])}/geri-al`, { aciklama: 'ORN yanlış emir' });
    const oku2 = async () => {
      const r = await oku(kalite, `/kalite-merkezi/belge-kaydi/fai/${String(ana)}`);
      assert.equal(r.statusCode, 200, r.body);
      const i = (r.json() as KmFaiCevabi).icerik;
      return { m: i.malzemeler.map((x) => [x.dokumNo, x.sertifikaNo]).sort(), eksik: i.eksikler.filter((x) => x.startsWith('Form 2')).length, belge: i.belgeler.map((x) => x.no), lot: i.lotlar };
    };
    await o().sahip.sorgu("INSERT INTO kalite_merkezi_belge (koleksiyon, kimlik, govde, degistiren_id) VALUES ('belge', 'orn-bk-kol', $1, $2)",
      [JSON.stringify({ tur: 'Özel proses sertifikası', belgeNo: 'ORN-OP-1', bagli: { col: 'emir', id: `ue-${String(kol)}` } }), yonId]);
    await lot(ana, 'ORN-UL-1', null);
    await lot(ana, 'ORN-UL-1-H', null);
    await lot(ana, 'ORN-UL-1-H02', 'hurda');
    await lot(ana, 'ORN-UL-1-H03', 'kabul');
    await lot(kol, 'ORN-UL-1-A', null);
    const BIRLESMEDEN = { m: [['ORN-BKD-1', 'ORN-S-1']], eksik: 0, belge: [], lot: ['ORN-UL-1', 'ORN-UL-1-H03'] };
    assert.deepEqual(await oku2(), BIRLESMEDEN, 'karar bekleyen ve hurda lotu müşteri kâğıdına girmez; kabul edilen girer');
    await o().sahip.sorgu("UPDATE uretim_emri SET birlestigi_emir_id = $2, durum = 'iptal', iptal = now() WHERE id = $1", [kol, ana]);
    assert.deepEqual(await oku2(), { m: [['ORN-BKD-1', 'ORN-S-1'], ['ORN-BKD-2', null]], eksik: 1, belge: ['ORN-OP-1'], lot: ['ORN-UL-1', 'ORN-UL-1-H03', 'ORN-UL-1-A'] });
  });

  // Zamanlar dakika öncesidir; kimliksiz karar, gördüğü son ölçümü tutmayan eski kayıttır.
  async function faiEmri(ust: number | null = null) {
    const e = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO uretim_emri (parca_no, parca_ad, adet, acan_id, istasyon_id, malzeme_no, ust_emir_id, bolunme_sira)
       SELECT parca_no, parca_ad, 5, acan_id, istasyon_id, malzeme_no, $2::int, CASE WHEN $2::int IS NOT NULL THEN 1 END FROM uretim_emri WHERE id = $1 RETURNING id`, [emir, ust]))!.id;
    const adim = await o().sahip.sorgu<{ id: number; opNo: number }>(
      `INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, kisi_id)
       SELECT $1, sira, op_no, operasyon_tipi_id, ad, kisi_id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $2 ORDER BY sira LIMIT 2 RETURNING id, op_no AS "opNo"`, [e, emir]);
    const koy = async (balonId: number, d: string, isEmriId: number | null, dk: number) => (await o().sahip.tek<{ id: number }>(
      `INSERT INTO kalite_merkezi_olcum (balon_id, uretim_emri_id, deger, uygun, kaynak, kisi_id, is_emri_id, iz_tutuldu, zaman)
       VALUES ($1, $2, $3, true, 'kalite', $4, $5, true, now() - make_interval(mins => $6)) RETURNING id::int AS id`, [balonId, e, d, yonId, isEmriId, dk]))!.id;
    const karar = (k: 'onay' | 'ret', isEmriId: number | null, dk: number, son: number | null, adet = 1) => o().sahip.sorgu(
      `INSERT INTO kalite_merkezi_ilk_parca_karari (uretim_emri_id, karar, adet, kisi_id, is_emri_id, zaman, son_olcum_id, olcu_durumu, eksik_olcu, sinir_disi_olcu)
       SELECT $1, $2, $3, $4, $5, now() - make_interval(mins => $6), $7::bigint, CASE WHEN $7::bigint IS NOT NULL THEN 'tam' END, CASE WHEN $7::bigint IS NOT NULL THEN 0 END, CASE WHEN $7::bigint IS NOT NULL THEN 0 END`,
      [e, k, adet, yonId, isEmriId, dk, son]);
    const icerik = async (neden = 'yeni-parca') => { const r = await oku(kalite, `/kalite-merkezi/belge-kaydi/fai/${String(e)}?faiNedeni=${neden}`); assert.equal(r.statusCode, 200, r.body); return (r.json() as KmFaiCevabi).icerik; };
    const d = async (neden?: string) => (await icerik(neden)).rapor.satirlar.map((s) => (s.son === null ? null : Number(s.son.deger)));
    return { e, a: adim[0]!.id, a2: adim[1]!.id, koy, karar, icerik, d };
  }

  test('FAI-3 ölçü yalnız onaylanan ilk parçanındır: reddedilen parçanın, onaydan sonraki seri üretimin ve hazırlık değişmeden önceki parçanın ölçüsü basılmaz', async () => {
    const ret = await faiEmri();
    await ret.karar('ret', ret.a, 50, await ret.koy(b3, '9.96', ret.a, 60));
    await ret.karar('onay', ret.a, 30, await ret.koy(b1, '10.02', ret.a, 40));
    assert.deepEqual(await ret.d(), [10.02, null], 'yalnız reddedilen parçada ölçülen balon');

    const eski = await faiEmri();
    await eski.koy(b1, '10.01', eski.a, 60);
    await eski.karar('ret', eski.a, 50, null);
    await eski.koy(b1, '10.02', eski.a, 40);
    await eski.karar('onay', eski.a, 30, null);
    await eski.koy(b3, '9.98', eski.a, 20);
    assert.deepEqual(await eski.d(), [10.02, null], 'gördüğü ölçümü tutmayan eski karar zamanla kesilir');

    const adimsiz = await faiEmri();
    await adimsiz.koy(b1, '10.02', null, 40);
    await adimsiz.karar('onay', null, 30, null);
    await adimsiz.koy(b3, '9.98', null, 20);
    assert.deepEqual(await adimsiz.d(), [10.02, null], 'adımsız eski onay');

    const seri = await faiEmri();
    await seri.karar('onay', seri.a, 50, await seri.koy(b1, '10.01', seri.a, 60));
    const [seriOlcumu] = [await seri.koy(b3, '9.96', seri.a, 45), await seri.koy(b1, '10.03', seri.a, 40)];
    await seri.karar('onay', seri.a, 30, seriOlcumu + 1);
    assert.deepEqual(await seri.d(), [10.01, null], 'iki onay arasında ölçülen seri parça');
    const baska = await faiEmri();
    await baska.karar('onay', baska.a, 50, await baska.koy(b1, '10.01', baska.a, 60));
    await baska.karar('onay', baska.a2, 30, await baska.koy(b3, '9.96', null, 45));
    assert.deepEqual(await baska.d(), [10.01, null], 'adımı yazılmamış ölçüm başka adımın onayından sonra kimin bilinmez');

    // Hazırlık 35 dakika önce yeniden ilk parça istedi. O onayda bekleyen parça olmaz: adet 0, ölçü durumu boş.
    const h = await faiEmri();
    await h.karar('onay', h.a, 50, await h.koy(b1, '10.01', h.a, 60));
    await h.koy(b3, '9.96', h.a, 45);
    const iste = (dk: number, on = true) => o().sahip.sorgu(
      `INSERT INTO arkon_belge (depo, kimlik, govde, surum, degistiren_id) VALUES ('pkgs', $1, $2, 1, $3) ON CONFLICT (depo, kimlik) DO UPDATE SET govde = EXCLUDED.govde`,
      [`tmi-ie-${String(h.a)}`, JSON.stringify({ fpRe: { on, at: Date.now() - dk * 60_000 } }), yonId]);
    await iste(35);
    assert.deepEqual([await h.d(), await h.d('takim')], [[10.01, null], [null, null]], 'yeni parça onaylanmadı');
    await h.koy(b1, '9.97', h.a, 30);
    await h.karar('onay', h.a, 25, null, 0);
    await h.koy(b1, '9.95', h.a, 20);
    await h.karar('onay', h.a, 15, null, 0);
    assert.deepEqual([await h.d(), await h.d('takim')], [[10.01, null], [9.97, null]], 'istekten sonraki ilk onay esastır; ikinci basış ve seri ölçümü değiştirmez');
    await iste(35, false);
    assert.deepEqual(await h.d('takim'), [10.01, null], 'yeniden istenmediyse tek ilk parça odur');
  });

  async function siparisBagla(emirId: number, no: string, firmaId: number) {
    const siparis = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO siparisler_siparis (no, durum, firma_id, siparis_tarihi, termin, kdv_orani, olusturan_id) VALUES ($3, 'taslak', $1, '2026-12-01', '2026-12-30', 20, $2) RETURNING id", [firmaId, yonId, no]))!.id;
    await o().sahip.sorgu(
      'WITH s AS (INSERT INTO siparisler_siparis_satiri (siparis_id, sira, malzeme_no, miktar) VALUES ($1, 1, $2, 5) RETURNING id) UPDATE uretim_emri SET siparis_satiri_id = s.id FROM s WHERE uretim_emri.id = $3', [siparis, flans, emirId]);
  }

  test('FAI-4 Form 1 emrin kaydından dolar: müşteri, sipariş, uygunsuzluk ve parçaya bağlı belge; dış işlem siparişiyle, birleşen kol ilk parça ölçümüyle girer', async () => {
    const x = await faiEmri();
    const kol = await faiEmri(x.e);
    await x.karar('onay', x.a, 50, await x.koy(b1, '10.01', x.a, 60));
    await kol.karar('onay', kol.a, 30, await kol.koy(b3, '10.03', kol.a, 40));
    const firma = (await o().sahip.tek<{ id: number; ad: string }>('SELECT id, ad FROM musteri_tedarikci_firma ORDER BY id LIMIT 1'))!;
    await siparisBagla(x.e, 'SS-2026-0901', firma.id);
    const ek = async (kol2: string, kimlik: string, govde: object) => o().sahip.sorgu('INSERT INTO kalite_merkezi_belge (koleksiyon, kimlik, govde, degistiren_id) VALUES ($1, $2, $3, $4)', [kol2, kimlik, JSON.stringify(govde), yonId]);
    await ek('ncr', 'orn-f4-1', { no: 'ORN-F4-NCR', durum: 'Açık', kaynakEmirId: x.e });
    const parcaNo = (await x.icerik()).rapor.parcaNo;
    await ek('belge', 'orn-f4-2', { tur: 'Özel proses sertifikası', belgeNo: 'ORN-F4-P', gecerlilik: '2020-01-01', bagli: { col: 'parca', parcaNo } });
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET fason_firma_id = $2 WHERE id = $1', [x.a2, firma.id]);
    const [talep, kalem, teklif] = [randomUUID(), randomUUID(), randomUUID()];
    await o().sahip.sorgu("INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum) VALUES ($1, 2026, 901, 'ORN talep', $2, $2, 'siparis_verildi')", [talep, yonId]);
    await o().sahip.sorgu("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, miktar, is_emri_id) VALUES ($1, $2, 1, 'ORN kaplama', 5, $3)", [talep, kalem, x.a2]);
    await o().sahip.sorgu("INSERT INTO satin_alma_teklif (talep_id, id, tedarikci_adi, teklif_tarihi, para_birimi) VALUES ($1, $2, 'ORN kaplamacı', '2026-12-01', 'TRY')", [talep, teklif]);
    await o().sahip.sorgu("INSERT INTO satin_alma_karar (talep_id, mod, teklif_id, karar_tarihi) VALUES ($1, 'tek', $2, '2026-12-01')", [talep, teklif]);
    await o().sahip.sorgu("INSERT INTO satin_alma_siparis (talep_id, teklif_id, no, siparis_no, siparis_tarihi) VALUES ($1, $2, 'ORN-SA-901', 'ORN-SA-901', '2026-12-01')", [talep, teklif]);
    await o().sahip.sorgu("INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim) VALUES ($1, $2, $3, 5, 'adet')", [talep, teklif, kalem]);

    const f = await x.icerik();
    assert.deepEqual([f.musteri, f.siparisNo, f.ncrler], [firma.ad, 'SS-2026-0901', ['ORN-F4-NCR']]);
    assert.deepEqual(f.belgeler, [{ tur: 'Özel proses sertifikası', no: 'ORN-F4-P', gecerlilik: '2020-01-01', parcadan: true }]);
    assert.deepEqual(f.ozelProsesler.map((p) => [p.firma, p.siparisNo]), [['ORN kaplamacı', 'ORN-SA-901']]);
    for (const e of ['Form 2: özel proses sertifikası yok', 'Form 2: ORN-F4-P belgesinin geçerliliği bitmiş']) assert.ok(f.eksikler.includes(e), e);
    assert.deepEqual(await x.d(), [10.01, null]);
    await o().sahip.sorgu("UPDATE uretim_emri SET birlestigi_emir_id = $2, durum = 'iptal', iptal = now() WHERE id = $1", [kol.e, x.e]);
    assert.deepEqual(await x.d(), [10.01, 10.03], 'birleşen kolun onaylı ilk parçası');
  });

  // Emrin ürün sevki; kısmi sevk ilkinin altına yazılır.
  async function sevkYazar(firma: number) {
    const nokta = (await o().sahip.tek<{ id: number }>('SELECT id FROM sevkiyat_noktasi WHERE firma_id = $1', [firma])
      ?? await o().sahip.tek<{ id: number }>("INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) VALUES ('ORN- Nokta', 'musteri', 40, 29, $1) RETURNING id", [firma]))!.id;
    return async (uretimEmriId: number, adet: number, belgeNo: string | null, ust: number | null = null, iptal = false) => {
      const is = (await o().sahip.tek<{ id: number }>(
        `INSERT INTO sevkiyat_isi (tarih, istenen_tarih, tur, birakis_noktasi_id, agirlik_kilogram, palet_sayisi, belge_no, iptal_edildi)
         VALUES ('2026-12-10', '2026-12-10', 'teslimat', $1, 10, 1, $2, CASE WHEN $3 THEN now() END) RETURNING id`, [nokta, belgeNo, iptal]))!.id;
      return (await o().sahip.tek<{ id: number }>("INSERT INTO sevkiyat_bekleyen (kaynak, yon, uretim_emri_id, adet, is_id, ust_bekleyen_id) VALUES ('urun', 'gidis', $1, $2, $3, $4) RETURNING id", [uretimEmriId, adet, is, ust]))!.id;
    };
  }

  test('UB-1 uygunluk belgesi emrin seçilen sevkine çıkar: sevk yokken 409, beyansız 400, başka emrin sevkiyle 409; adet ve irsaliye sevkten, sapma kayıttan; çıkan belge donar', async () => {
    const uyol = `/kalite-merkezi/belge-kaydi/uygunluk/${String(emir)}`;
    const oku3 = async (): Promise<KmUygunlukCevabi> => { const r = await oku(kalite, uyol); assert.equal(r.statusCode, 200, r.body); return r.json() as KmUygunlukCevabi; };
    const cikarU = async (kalemId: number, ek: object = {}, cerez = kalite) => yaz(cerez, uyol, { damga: (await oku3()).damga, kalemId, beyan: true, neden: 'Deneme', ...ek });
    await o().sahip.sorgu('DELETE FROM sevkiyat_bekleyen WHERE uretim_emri_id = ANY($1::int[])', [[emir, baskaEmir]]);
    const sevksiz = await cikarU(1);
    assert.deepEqual([sevksiz.statusCode, ileti(sevksiz)], [409, BELGE_ILETILERI.sevkYok]);

    const firma = (await o().sahip.tek<{ id: number }>("SELECT id FROM musteri_tedarikci_firma ORDER BY id LIMIT 1"))!.id;
    const sevk = await sevkYazar(firma);
    const s1 = await sevk(emir, 4, 'ORN-IRS-1');
    const [s2, baska] = [await sevk(emir, 6, null, s1), await sevk(baskaEmir, 3, 'ORN-IRS-9')];
    await sevk(emir, 9, 'ORN-IRS-3', s1, true);
    const v = await oku3();
    assert.deepEqual(v.icerik.sevkler.map((s) => [s.kalemId, Number(s.adet), s.irsaliyeNo, s.tarih, s.musteri !== null]), [[s1, 4, 'ORN-IRS-1', '2026-12-10', true], [s2, 6, null, '2026-12-10', true]]);
    assert.equal(v.icerik.raporlar.length, 1, 'çıkmış son ölçüm raporu dayanaktır');
    const yabanci = await cikarU(baska);
    assert.deepEqual([yabanci.statusCode, ileti(yabanci), (await cikarU(s1, { beyan: false })).statusCode, (await cikarU(s1, {}, okur)).statusCode], [409, BELGE_ILETILERI.degisti, 400, 403]);

    const ilk = belge(await cikarU(s1));
    assert.match(ilk.no, /^UB-\d{4}-0001$/);
    const [once, dosya] = [await kayitli(ilk.id), await pdf(ilk.id)];
    assert.equal((once?.icerik as { kalemId: number }).kalemId, s1);

    const { id: numuneId } = await o().vt.tx((db) => numuneIste(db, yonId, { uretimEmriId: emir, opNo: 20, balonlar: [b1], neden: 'Her 20 parça' }));
    await o().sahip.sorgu("INSERT INTO kalite_merkezi_numune_karari (numune_id, karar, kisi_id) VALUES ($1, 'sapma', $2)", [numuneId, yonId]);
    const no = (await rapor()).rapor.emirNo;
    for (const [k, mrb, bag] of [['ORN-UB-1', 'Olduğu gibi kullan', emir], ['ORN-UB-2', 'Hurda', emir], ['ORN-UB-3', 'Tamir', baskaEmir], ['ORN-UB-4', 'Olduğu gibi kabul', emir], ['ORN-UB-5', 'Şartlı kabul', emir], ['ORN-UB-6', 'Yeniden işle', emir], ['ORN-UB-7', 'Karar bekliyor', emir]] as const) {
      await o().sahip.sorgu("INSERT INTO kalite_merkezi_belge (koleksiyon, kimlik, govde, degistiren_id) VALUES ('ncr', $1, $2, $3)", [k, JSON.stringify({ no: k, durum: 'Kapalı', mrb, kaynakEmirId: bag }), yonId]);
    }
    const isEmri = (await o().sahip.tek<{ id: number; opNo: number }>('SELECT id, op_no AS "opNo" FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira LIMIT 1', [emir]))!;
    for (const [karar, disi] of [['ret', 3], ['onay', 0], ['onay', 2]] as const) {
      await o().sahip.sorgu(
        `INSERT INTO kalite_merkezi_ilk_parca_karari (uretim_emri_id, karar, adet, kisi_id, is_emri_id, olcu_durumu, eksik_olcu, sinir_disi_olcu) VALUES ($1, $2, 1, $3, $4, $5, 0, $6)`,
        [emir, karar, yonId, isEmri.id, disi > 0 ? 'sinirDisi' : 'tam', disi]);
    }
    assert.deepEqual((await oku3()).icerik.sapmalar, [
      'Op 20: 1 numune sapmayla kabul edildi', `Op ${String(isEmri.opNo)}: ilk parça 2 sınır dışı ölçüyle onaylandı`, 'ORN-UB-1: Olduğu gibi kullan', 'ORN-UB-4: Olduğu gibi kabul', 'ORN-UB-5: Şartlı kabul',
    ], no);

    const kol = (await faiEmri(emir)).e;
    const torun = (await faiEmri(kol)).e;
    await o().sahip.sorgu("INSERT INTO kalite_merkezi_belge (koleksiyon, kimlik, govde, degistiren_id) VALUES ('ncr', 'ORN-UB-0', $1, $2)", [JSON.stringify({ no: 'ORN-UB-0', durum: 'Kapalı', mrb: 'Tamir', kaynakEmirId: kol }), yonId]);
    const icerik = async (id: number) => { const r = await oku(kalite, `/kalite-merkezi/belge-kaydi/uygunluk/${String(id)}`); assert.equal(r.statusCode, 200, r.body); return (r.json() as KmUygunlukCevabi).icerik; };
    const anaSatirlari = (await icerik(emir)).sapmalar;
    assert.ok(anaSatirlari.length === 5 && !anaSatirlari.some((s) => s.includes('ORN-UB-0')), 'ayrılmış kolun sapması ana işe girmez');
    const kolIcerigi = await icerik(kol);
    assert.deepEqual([...kolIcerigi.sapmalar].sort(), ['ORN-UB-0: Tamir', ...anaSatirlari.map((s) => `${no} ${s}`)].sort(), 'ana işin sapması numarasıyla');
    assert.deepEqual([kolIcerigi.raporlar, kolIcerigi.eksikler.includes('Bu emre ölçüm raporu ya da FAI çıkarılmamış')], [v.icerik.raporlar, true], 'ana işin raporu dayanaktır, kolun kendi eksiğini kapatmaz');
    const birlesen = (await faiEmri(emir)).e;
    await o().sahip.sorgu("INSERT INTO kalite_merkezi_belge (koleksiyon, kimlik, govde, degistiren_id) VALUES ('ncr', 'ORN-UB-8', $1, $2)", [JSON.stringify({ no: 'ORN-UB-8', durum: 'Kapalı', mrb: 'Tamir', kaynakEmirId: birlesen }), yonId]);
    assert.ok(!(await icerik(kol)).sapmalar.some((s) => s.includes('ORN-UB-8')));
    await o().sahip.sorgu("UPDATE uretim_emri SET birlestigi_emir_id = $2, durum = 'iptal', iptal = now() WHERE id = $1", [birlesen, emir]);
    assert.ok((await icerik(kol)).sapmalar.some((s) => s.endsWith(' ORN-UB-8: Tamir')), 'atanın birleşmiş kolundaki sapma');
    await o().sahip.sorgu("UPDATE uretim_emri SET birlestigi_emir_id = NULL WHERE id = $1", [birlesen]);
    assert.deepEqual([...(await icerik(torun)).sapmalar].sort(), [`${kolIcerigi.emirNo} ORN-UB-0: Tamir`, ...anaSatirlari.map((s) => `${no} ${s}`)].sort());
    await o().sahip.sorgu('UPDATE sevkiyat_bekleyen SET adet = 5 WHERE id = $1', [s1]);
    assert.deepEqual([await kayitli(ilk.id), (await pdf(ilk.id)).equals(dosya)], [once, true]);
    assert.match(belge(await cikarU(s1)).no, /-0002$/);
    belge(await cikarU(s2));
    assert.deepEqual((await oku3()).belgeler.map((b) => [b.sevk?.kalemId, Number(b.sevk?.adet), b.sevk?.irsaliyeNo]), [[s2, 6, null], [s1, 5, 'ORN-IRS-1'], [s1, 4, 'ORN-IRS-1']], 'sevk belgede basıldığı hâliyle');
  });

  test('UB-2 belge emrin sevke ait kaydından dolar: müşteri, sipariş, revizyon, lot ve birleşen kolun sapması; saklanan içerik ikinci sevke çıkınca onun kalemidir', async () => {
    const x = await faiEmri();
    const kol = await faiEmri(x.e);
    const ubyol = `/kalite-merkezi/belge-kaydi/uygunluk/${String(x.e)}`;
    const icerik = async () => { const r = await oku(kalite, ubyol); assert.equal(r.statusCode, 200, r.body); return r.json() as KmUygunlukCevabi; };
    const firma = (await o().sahip.tek<{ id: number; ad: string }>('SELECT id, ad FROM musteri_tedarikci_firma ORDER BY id LIMIT 1'))!;
    await siparisBagla(x.e, 'SS-2026-0902', firma.id);
    await o().sahip.sorgu(
      `UPDATE uretim_emri SET parca_cizim_belge_id = r.belge_id, parca_cizim_revizyon_id = r.id, parca_revizyon_kodu = 'C' FROM (SELECT id, belge_id FROM belge_merkezi_revizyon ORDER BY id DESC LIMIT 1) r WHERE uretim_emri.id = $1`, [x.e]);
    await lot(x.e, 'ORN-UB2-1', null);
    await lot(kol.e, 'ORN-UB2-1-A', null);
    const { id: numuneId } = await o().vt.tx((db) => numuneIste(db, yonId, { uretimEmriId: kol.e, opNo: 20, balonlar: [b1], neden: 'Her 20 parça' }));
    await o().sahip.sorgu("INSERT INTO kalite_merkezi_numune_karari (numune_id, karar, kisi_id) VALUES ($1, 'sapma', $2)", [numuneId, yonId]);
    const sevk = await sevkYazar(firma.id);
    const s1 = await sevk(x.e, 2, 'ORN-IRS-21');
    const s2 = await sevk(x.e, 3, 'ORN-IRS-22', s1);
    const f = (await icerik()).icerik;
    assert.deepEqual([f.revizyon, f.lotlar, f.sapmalar, f.sevkler.map((s) => [s.musteri, s.siparisNo])], ['C', ['ORN-UB2-1'], [], [[firma.ad, 'SS-2026-0902'], [firma.ad, 'SS-2026-0902']]]);
    await o().sahip.sorgu("UPDATE uretim_emri SET birlestigi_emir_id = $2, durum = 'iptal', iptal = now() WHERE id = $1", [kol.e, x.e]);
    const son = await icerik();
    assert.deepEqual([son.icerik.lotlar, son.icerik.sapmalar.length, son.icerik.sapmalar[0]?.endsWith(' Op 20: 1 numune sapmayla kabul edildi')], [['ORN-UB2-1', 'ORN-UB2-1-A'], 1, true]);
    const b = belge(await yaz(kalite, ubyol, { damga: son.damga, kalemId: s2, beyan: true, neden: 'Deneme' }));
    assert.equal(((await kayitli(b.id))?.icerik as { kalemId: number }).kalemId, s2);
    assert.deepEqual((await icerik()).belgeler.map((y) => [y.no, y.sevk?.irsaliyeNo]), [[b.no, 'ORN-IRS-22']]);
  });
});
