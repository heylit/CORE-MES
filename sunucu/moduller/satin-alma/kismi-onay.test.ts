import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { AcilisCevabi, MalzemeSecenekleriCevabi, Talep, TalepGovdesi, Tedarikci } from '#paylasilan/sozlesme/satin-alma.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { kablola } from '../../kablolama.ts';
import { butunOlaylariVeEskiKademeleriAc } from '../bildirim/disari.ts';
import { ILETILER, fiyatsizGorunum, kismiOnayReddi } from './kurallar.ts';
import { talepOku } from './servis.ts';

// Onaylayan kalemlerin bir kısmını onaylar, kalanlar aynı numaranın ekiyle ve notla satın almaya döner.
const PAROLA = 'dogru-parola-1';
type Cevap = Awaited<ReturnType<FastifyInstance['inject']>>;
describe('satin-alma kısmi onay ve numara eki (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  const c = { yonetici: '', sa: '', mudur: '', talep: '' };
  const kisi: Record<string, number> = {};
  let firmaA = 0;
  let firmaB = 0;
  let KATALOG = '';

  const vt = () => ortam!.vt;
  const giris = async (k: string) => {
    const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: k, parola: PAROLA } });
    assert.equal(r.statusCode, 200, r.body);
    return String(r.headers['set-cookie']).split(';')[0] ?? '';
  };
  const istek = (cerez: string, yontem: 'GET' | 'POST', url: string, payload?: unknown): Promise<Cevap> =>
    app.inject({
      method: yontem, url: `/api${url}`, payload: payload as object | undefined,
      headers: yontem === 'POST' ? { cookie: cerez, 'istek-kimligi': randomUUID() } : { cookie: cerez },
    });
  const tamam = <T>(r: Cevap): T => { assert.equal(r.statusCode, 200, r.body); return r.json() as T; };
  async function rolluKisi(kullaniciAdi: string, rolKodu: string): Promise<string> {
    const rol = (await vt().tx((db) => db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu])))!;
    kisi[kullaniciAdi] = await vt().tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      const k = await rolAta(db, yoneticiId, id, rol.id);
      for (const r of k.roller) if (r.id !== rol.id) await rolAl(db, yoneticiId, id, r.id);
      return id;
    });
    return giris(kullaniciAdi);
  }
  const govde = (t: Talep) => {
    const { no: _n, talepEdenAdi: _a, acanKisiId: _k, olusturma: _o, guncelleme: _g, ...g } = t;
    return g;
  };
  const kaydet = (cerez: string, t: Record<string, unknown> & { id: string }) => istek(cerez, 'POST', `/satin-alma-talepleri/${t.id}/kaydet`, t);
  const kalem = (ad: string, miktar: string) => ({ id: randomUUID(), katalogId: KATALOG, ad, ozellik: '', miktar, birim: 'adet', kategori: '' });
  const teklif = (firmaId: number, ad: string, fiyatlar: [string, string][]) => ({
    id: randomUUID(), firmaId, tedarikciAdi: ad, teklifTarihi: '2026-11-05', gecerlilik: null, paraBirimi: 'TRY' as const, kur: null, iskontoYuzdesi: '0',
    nakliye: '0', digerMasraf: '0', teslimSekli: '', nakliyeDahil: true, terminGun: 7, vadeGun: 30, avansYuzdesi: '0', garantiAy: null, teknikUygun: true,
    notlar: '', ilkToplam: null, revizyon: 0, fiyatlar: fiyatlar.map(([kalemId, birimFiyat]) => ({ kalemId, birimFiyat })),
  });

  // Değerlendirmedeki talep: K1 10, K2 4, K3 6 adet; A 9/5/3 TL (128), B 12/5/2 TL.
  async function degerlendirmede(nakliyeB = '0'): Promise<{ t: Talep; k: [string, string, string]; a: string; b: string }> {
    const g = {
      id: randomUUID(), baslik: 'ORN parçalı talep', kategori: 'Kalite', birim: null, talepEdenKisiId: null, oncelik: 'normal', ihtiyacTarihi: '2026-12-30', notlar: '', durum: 'taslak',
      iptalNedeni: '', agirliklar: null, kalemler: [kalem('ORN-MIL-20', '10'), kalem('ORN-PUL-8', '4'), kalem('ORN-VIDA-6', '6')], teklifIstekleri: [], teklifler: [],
      karar: null, onaylar: [], hareketler: [{ id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, metin: 'Talep açıldı' }], senaryolar: [],
    } as unknown as TalepGovdesi;
    const t = tamam<Talep>(await istek(c.talep, 'POST', '/satin-alma-talepleri/ac', g));
    const k = t.kalemler.map((x) => x.id) as [string, string, string];
    const a = teklif(firmaA, 'ORN Tedarik A', [[k[0], '9'], [k[1], '5'], [k[2], '3']]);
    const b = { ...teklif(firmaB, 'ORN Tedarik B', [[k[0], '12'], [k[1], '5'], [k[2], '2']]), nakliye: nakliyeB, nakliyeDahil: nakliyeB === '0' };
    const deg = tamam<Talep>(await kaydet(c.sa, { ...govde(t), durum: 'degerlendirme', teklifler: [a, b] }));
    return { t: deg, k, a: a.id, b: b.id };
  }
  const kararTek = (teklifId: string) =>
    ({ mod: 'tek', teklifId, bolunme: [], gerekce: '', kararVerenKisiId: kisi.satinalma!, kararTarihi: '2026-11-24', ogrenilenler: '', sabitKurlar: [], siparisler: [] });
  const parcali = (kim: string, t: Talep, kalan: string[], karar: unknown, ayrilanTalepId = randomUUID(), surum = t.surum) =>
    istek(kim, 'POST', `/satin-alma-talepleri/${t.id}/parcali-onaya-gonder`, { ayrilanTalepId, kalanKalemIdleri: kalan, karar, surum });

  const kararBol = (atama: [string, string][], oneriler: [string, string][] = []) => ({
    ...kararTek(''), mod: 'bolunmus', teklifId: null, gerekce: 'ORN gerekçe', bolunme: atama.map(([kalemId, teklifId]) => ({ kalemId, teklifId })),
    oneriler: oneriler.map(([kalemId, teklifId]) => ({ kalemId, teklifId })),
  });
  const onayda = async (t: Talep, karar: unknown) => tamam<Talep>(await kaydet(c.sa, { ...govde(t), durum: 'onayda', karar }));
  const kismi = (kim: string, t: Talep, donen: string[], notlar = 'ORN daha ucuzu var', surum = t.surum) =>
    istek(kim, 'POST', `/satin-alma-talepleri/${t.id}/kismi-onay`, { ayrilanTalepId: randomUUID(), donenKalemIdleri: donen, notlar, surum });
  const oku = async (id: string): Promise<Talep> => (await vt().tx((db) => talepOku(db, id)))!;
  const mesaj = (r: Cevap) => [r.statusCode, (JSON.parse(r.body) as { mesaj?: string }).mesaj];
  type Ikisi = { kaynak: Talep; ayrilan: Talep };
  const limitler = async (l: object[], acik: boolean) => {
    const a = tamam<AcilisCevabi>(await istek(c.sa, 'GET', '/satin-alma-acilis')).ayarlar;
    tamam(await istek(c.yonetici, 'POST', '/satin-alma-ayarlari/kaydet', {
      agirliklar: a.agirliklar, gecerlilikGun: a.gecerlilikGun, enAzTeklif: a.enAzTeklif, fiyatUyariYuzdesi: a.fiyatUyariYuzdesi,
      kurlar: a.kurlar.map((k) => ({ paraBirimi: k.paraBirimi })), kategoriler: a.kategoriler, birimler: a.birimler, onayLimitleri: l, surum: a.surum,
    }));
    tamam(await istek(c.yonetici, 'POST', '/ayarlar/satin-alma.onay-kademesi/degistir', { deger: acik }));
  };
  const rolId = async (kod: string) => (await vt().tx((db) => db.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [kod])))!.id;

  test('numara eki: ayrılan -2, onun ayrılanı -3; iptal edilenin eki yeniden kullanılmaz; sayaç ilerlemez', async () => {
    const { t, k, a } = await degerlendirmede();
    const bir = tamam<Ikisi>(await parcali(c.sa, t, [k[1], k[2]], kararTek(a)));
    assert.equal(bir.ayrilan.no, `${t.no}-2`);
    const ya = bir.ayrilan.teklifler.find((q) => q.firmaId === firmaA)!.id;
    const iki = tamam<Ikisi>(await parcali(c.sa, bir.ayrilan, [k[2]], kararTek(ya)));
    assert.equal(iki.ayrilan.no, `${t.no}-3`);
    tamam(await kaydet(c.sa, { ...govde(iki.ayrilan), durum: 'iptal', iptalNedeni: 'ORN vazgeçildi' }));
    const geri = tamam<Talep>(await kaydet(c.sa, { ...govde(bir.kaynak), durum: 'degerlendirme', kalemler: [...bir.kaynak.kalemler, kalem('ORN-EK-2', '1')] }));
    assert.equal(tamam<Ikisi>(await parcali(c.sa, geri, [geri.kalemler.find((x) => x.id !== k[0])!.id], kararTek(a))).ayrilan.no, `${t.no}-4`);
    const sonraki = await degerlendirmede();
    assert.equal(Number(sonraki.t.no.slice(-3)), Number(t.no.slice(-3)) + 1, `${t.no} -> ${sonraki.t.no}`);
  });

  test('aynı kökten iki kişi aynı anda ayırır: ekler farklı', async () => {
    const { t, k, a } = await degerlendirmede();
    const bir = tamam<Ikisi>(await parcali(c.sa, t, [k[1], k[2]], kararTek(a)));
    const kaynak = tamam<Talep>(await kaydet(c.sa, { ...govde(bir.kaynak), durum: 'degerlendirme', karar: null, kalemler: [...bir.kaynak.kalemler, kalem('ORN-EK-1', '1')] }));
    const ya = bir.ayrilan.teklifler.find((q) => q.firmaId === firmaA)!.id;
    const ek = kaynak.kalemler.find((x) => x.id !== k[0])!.id;
    const [x, y] = await Promise.all([parcali(c.sa, kaynak, [ek], kararTek(a)), parcali(c.sa, bir.ayrilan, [k[2]], kararTek(ya))]);
    assert.deepEqual([tamam<Ikisi>(x).ayrilan.no, tamam<Ikisi>(y).ayrilan.no].sort(), [`${t.no}-3`, `${t.no}-4`]);
  });

  test('ek Logo sınırına sığmazsa olağan numara alınır', async () => {
    const { t, k, a } = await degerlendirmede();
    const uzun = `ORN-${t.no}`.padEnd(15, '0').slice(0, 15);
    await ortam!.sahip.sorgu('UPDATE satin_alma_talep SET no = $2 WHERE id = $1', [t.id, uzun]);
    const r = tamam<Ikisi>(await parcali(c.sa, t, [k[2]], kararTek(a)));
    assert.ok(!r.ayrilan.no.startsWith(uzun), r.ayrilan.no);
    assert.match(r.ayrilan.no, /^KLT-\d{4}-\d{3}$/);
  });

  test('kısmi onay: işaretliler onaylanır, kalan seçimi, önerisi ve ret notuyla döner; seçen, tarih, gerekçe ve kur değişmez', async () => {
    const { t, k, a, b } = await degerlendirmede();
    const once = await onayda(t, kararBol([[k[0], a], [k[1], b], [k[2], a]], [[k[0], a], [k[1], a], [k[2], b]]));
    assert.equal(once.karar?.oneriler?.length, 3);
    const r = tamam<Ikisi>(await kismi(c.mudur, once, [k[2]]));
    assert.equal(r.kaynak.durum, 'onayda');
    assert.deepEqual(r.kaynak.kalemler.map((x) => x.id), [k[0], k[1]]);
    assert.deepEqual(r.kaynak.onaylar.map((o) => [o.sonuc, o.kisiId]), [['onay', kisi.mudur]]);
    const { bolunme: b1, oneriler: o1, ...eskiKarar } = once.karar!, { bolunme: b2, oneriler: o2, ...yeniKarar } = r.kaynak.karar!;
    assert.deepEqual(yeniKarar, eskiKarar);
    assert.deepEqual(b2, b1.filter((x) => x.kalemId !== k[2]));
    assert.deepEqual(o2, o1!.filter((x) => x.kalemId !== k[2]));

    assert.equal(r.ayrilan.no, `${t.no}-2`);
    assert.equal(r.ayrilan.durum, 'degerlendirme');
    const [ya, yb] = [firmaA, firmaB].map((f) => r.ayrilan.teklifler.find((q) => q.firmaId === f)!.id);
    assert.deepEqual(r.ayrilan.karar?.bolunme, [{ kalemId: k[2], teklifId: ya }]);
    assert.deepEqual(r.ayrilan.karar?.oneriler, [{ kalemId: k[2], teklifId: yb }]);
    assert.equal(r.ayrilan.karar?.kararVerenKisiId, kisi.satinalma);
    assert.deepEqual(r.ayrilan.karar?.sabitKurlar, []);
    assert.deepEqual(r.ayrilan.onaylar.map((o) => [o.sonuc, o.kisiId, o.notlar]), [['ret', kisi.mudur, 'ORN daha ucuzu var']]);
    assert.ok(r.kaynak.hareketler.some((h) => h.metin.includes(`${t.no}-2`) && h.metin.includes('ORN daha ucuzu var')));

    // Dönen parça yeniden gönderilir ve olağan yoldan onaylanır; kaynak bu sırada siparişe hazırdır.
    const yeniden = tamam<Talep>(await kaydet(c.sa, { ...govde(r.ayrilan), durum: 'onayda', karar: { ...kararTek(yb!), oneriler: [{ kalemId: k[2], teklifId: yb }] } }));
    assert.equal(tamam<Talep>(await istek(c.mudur, 'POST', `/satin-alma-talepleri/${yeniden.id}/karar-onayi`, { sonuc: 'onay', notlar: '', surum: yeniden.surum })).onaylar.at(-1)?.sonuc, 'onay');
  });

  test('tek tedarikçili karar: dönen parçada tek kararı yeni teklif kimliğiyle durur', async () => {
    const { t, k, a } = await degerlendirmede();
    const r = tamam<Ikisi>(await kismi(c.mudur, await onayda(t, kararTek(a)), [k[0]]));
    assert.equal(r.kaynak.karar?.teklifId, a);
    assert.equal(r.ayrilan.karar?.mod, 'tek');
    assert.equal(r.ayrilan.karar?.teklifId, r.ayrilan.teklifler.find((q) => q.firmaId === firmaA)!.id);
  });

  test('öneri yalnız gönderirken yazılır: sonraki kayıtta gelen değer yok sayılır, retten sonra da durur', async () => {
    const { t, k, a, b } = await degerlendirmede();
    const once = await onayda(t, kararBol([[k[0], a], [k[1], a], [k[2], a]], [[k[0], b]]));
    const oynanmis = { ...once.karar!, oneriler: [{ kalemId: k[0], teklifId: a }] };
    const sonra = tamam<Talep>(await kaydet(c.mudur, { ...govde(once), karar: oynanmis, onaylar: [{ id: randomUUID(), zaman: '', kisiId: null, kisiAdi: null, sonuc: 'ret', dortGozsuz: false, notlar: 'ORN' }], durum: 'degerlendirme' }));
    assert.deepEqual(sonra.karar?.oneriler, [{ kalemId: k[0], teklifId: b }]);
    assert.equal(sonra.karar?.bolunme.length, 3);
  });

  test('basamak ayırmadan önceki tutara bakar: sınırı aşan karar kalem çıkarılarak onaylanamaz, hiçbir şey yazılmaz', async () => {
    const samuduru = await rolluKisi('samuduru', 'satin_alma_muduru');
    await limitler([{ azamiTutar: '100', seviye: 'Deneme alt', rolId: await rolId('mudur') }, { azamiTutar: null, seviye: 'Deneme üst', rolId: await rolId('satin_alma_muduru') }], true);
    try {
      const { t, k, a } = await degerlendirmede();
      const once = await onayda(t, kararTek(a));
      // Karar 128 TL; K1 çıkınca 38 TL kalırdı.
      const red = await kismi(c.mudur, once, [k[0]]);
      assert.equal(red.statusCode, 403, red.body);
      assert.match(red.body, /Deneme üst/);
      const son = await oku(t.id);
      assert.deepEqual([son.surum, son.kalemler.length, son.ayrilma ?? null], [once.surum, 3, once.ayrilma ?? null]);
      // Aile toplamı: 041'de 90, onaydaki -2'de 38. 041'i tek başına sınırın altında gören kişi onu kısmen de onaylayamaz.
      const d = await degerlendirmede();
      const p = tamam<Ikisi>(await parcali(c.sa, d.t, [d.k[0]], kararTek(d.a)));
      const pa = p.ayrilan.teklifler.find((q) => q.firmaId === firmaA)!.id;
      await onayda(p.ayrilan, kararTek(pa));
      assert.equal((await kismi(c.mudur, p.kaynak, [d.k[2]])).statusCode, 403);
      tamam(await kismi(samuduru, p.kaynak, [d.k[2]]));
      tamam(await kismi(samuduru, once, [k[0]]));
    } finally {
      await limitler([], false);
    }
  });

  test('seçimi olmayan kalemi kalan karar onaylanmış sayılmaz: seçilen bütün kalemler dönüyorsa ret', () => {
    const t = { id: 't', durum: 'onayda', kalemler: [{ id: 'k1' }, { id: 'k2' }, { id: 'k3' }], kaynaklar: [], birlesme: null, guncellemeGrubu: [], onaylar: [],
      karar: { mod: 'bolunmus', teklifId: null, bolunme: [{ kalemId: 'k1', teklifId: 'a' }, { kalemId: 'k2', teklifId: 'b' }], siparisler: [] } } as unknown as Parameters<typeof kismiOnayReddi>[0];
    assert.equal(kismiOnayReddi(t, ['k1', 'k2'], false), ILETILER.kismiHepsi);
    assert.equal(kismiOnayReddi(t, ['k1', 'k3'], false), null);
  });

  test('yetki, dört göz ve ön koşullar', async () => {
    const { t, k, a } = await degerlendirmede();
    assert.deepEqual(mesaj(await kismi(c.mudur, t, [k[0]])), [422, ILETILER.kararOnayiSirasi]);
    const once = await onayda(t, kararTek(a));
    assert.equal((await kismi(c.sa, once, [k[0]])).statusCode, 403);
    assert.ok([400, 422].includes((await kismi(c.mudur, once, [k[0]], '  ')).statusCode));
    assert.deepEqual(mesaj(await kismi(c.mudur, once, k)), [422, ILETILER.kismiHepsi]);
    assert.deepEqual(mesaj(await kismi(c.mudur, once, [randomUUID()])), [422, ILETILER.kismiKalemYok]);
    assert.equal((await kismi(c.mudur, once, [k[0]], 'ORN', once.surum - 1)).statusCode, 409);
    // Kararı veren kişi kendi kararını kısmen de onaylayamaz.
    await vt().tx((db) => db.sorgu('UPDATE satin_alma_karar SET karar_veren_kisi_id = $2 WHERE talep_id = $1', [t.id, kisi.mudur!]));
    const dortGoz = async (deger: boolean) => tamam(await istek(c.yonetici, 'POST', '/ayarlar/satin-alma.dort-goz/degistir', { deger }));
    await dortGoz(true);
    try {
      assert.deepEqual(mesaj(await kismi(c.mudur, once, [k[0]])), [403, ILETILER.dortGoz]);
    } finally {
      await dortGoz(false);
    }
    await vt().tx((db) => db.sorgu('UPDATE satin_alma_karar SET karar_veren_kisi_id = $2 WHERE talep_id = $1', [t.id, kisi.satinalma!]));
    assert.equal((await oku(t.id)).kalemler.length, 3);
    const r = tamam<Ikisi>(await kismi(c.mudur, once, [k[0]]));
    assert.deepEqual(mesaj(await kismi(c.mudur, r.kaynak, [k[1]])), [422, ILETILER.kararOnayiSirasi]);
  });

  test('nakliye: tedarikçinin bütün kalemi dönerse masrafı da döner; bir kalemi kalırsa kaynakta kalır, dönen kopya sıfırdır', async () => {
    const nakliyeler = (r: Ikisi) => [r.kaynak, r.ayrilan].map((x) => Number(x.teklifler.find((q) => q.firmaId === firmaB)?.nakliye ?? -1));
    const bir = await degerlendirmede('50');
    const hepsi = await onayda(bir.t, kararBol([[bir.k[0], bir.a], [bir.k[1], bir.a], [bir.k[2], bir.b]]));
    assert.equal(nakliyeler(tamam<Ikisi>(await kismi(c.mudur, hepsi, [bir.k[2]])))[1], 50);
    const iki = await degerlendirmede('50');
    const kalan = await onayda(iki.t, kararBol([[iki.k[0], iki.a], [iki.k[1], iki.b], [iki.k[2], iki.b]]));
    assert.deepEqual(nakliyeler(tamam<Ikisi>(await kismi(c.mudur, kalan, [iki.k[2]]))), [50, 0]);
  });

  test('ailede masrafı taşıyan karardan tedarikçi bütünüyle çıkınca masraf açık parçaya geri yazılır', async () => {
    const { t, k, a, b } = await degerlendirmede('50');
    const p = tamam<Ikisi>(await parcali(c.sa, t, [k[2]], kararBol([[k[0], a], [k[1], b]])));
    const nakliye = (x: Talep) => Number(x.teklifler.find((q) => q.firmaId === firmaB)!.nakliye);
    assert.equal(nakliye(p.ayrilan), 0);
    const r = tamam<Ikisi>(await kismi(c.mudur, p.kaynak, [k[1]]));
    assert.equal(r.ayrilan.no, `${t.no}-3`);
    assert.deepEqual([nakliye(await oku(p.ayrilan.id)), nakliye(r.ayrilan)], [50, 50]);
  });

  test('kısmi onay ile geri çekme aynı anda: yalnız biri yazılır', async () => {
    const { t, k, a } = await degerlendirmede();
    const once = await onayda(t, kararTek(a));
    const kodlar = (await Promise.all([kismi(c.mudur, once, [k[0]]), kaydet(c.sa, { ...govde(once), durum: 'degerlendirme' })])).map((r) => r.statusCode).sort();
    assert.equal(kodlar[0], 200);
    assert.ok([409, 422].includes(kodlar[1]!), String(kodlar));
  });

  test('fiyat görmeyen, talepte saklanan öneriyi almaz', async () => {
    const { t, k, a, b } = await degerlendirmede();
    const once = await onayda(t, kararBol([[k[0], a], [k[1], a], [k[2], a]], [[k[2], b]]));
    assert.deepEqual(fiyatsizGorunum(once, kisi.mudur!).karar?.oneriler, []);
  });

  before(async () => {
    kablola();
    ortam = await testVeritabaniKur('satin_alma_kismi_onay');
    await ortam.vt.tx((db) => butunOlaylariVeEskiKademeleriAc(db, null));
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    // 4542 a: talep onayı varsayılan açıktır; bu dosya talebin doğrudan satın almaya düştüğü akışı sınar.
    await ortam.sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('satin-alma.talep-onayi', 'false', $1)", [yoneticiId]);
    c.yonetici = await giris('yonetici');
    c.sa = await rolluKisi('satinalma', 'satin_alma');
    c.mudur = await rolluKisi('mudur', 'mudur');
    c.talep = await rolluKisi('talep', 'kalite');
    const firmaAc = async (ad: string): Promise<number> => {
      const f = tamam<{ firma: { id: number } }>(await istek(c.yonetici, 'POST', '/musteri-tedarikci/firmalar/ekle', { ad, tur: 'tedarikci' })).firma;
      tamam<Tedarikci>(await istek(c.sa, 'POST', '/satin-alma-tedarikcileri/kaydet', { firmaId: f.id, puan: 4, notlar: '', kategoriler: [], degerlendirmeler: [], surum: null }));
      return f.id;
    };
    firmaA = await firmaAc('ORN Tedarik A');
    firmaB = await firmaAc('ORN Tedarik B');
    tamam(await istek(c.yonetici, 'POST', '/malzeme-katalogu-ayarlari/genel/kaydet', { deger: { onayAkisi: false } }));
    tamam(await istek(c.yonetici, 'POST', '/malzeme-katalogu-kartlari/sa-sp-1/kaydet', {
      kayit: { id: 'sa-sp-1', tur: 'hammadde', fam: 'metal', grade: 'S235', form: 'cubuk', dims: { d: 20, l: 1000 }, com: { kod: 'HM-SPS-00001', ad: 'ORN çubuk', birim: 'adet' }, onay: { durum: 'aktif' } },
      ozet: { benzersiz_anahtar: 'hammadde|satin-alma|sa-sp-1', mukerrer_gerekcesi: null }, surum: null,
    }));
    const MALZEME = tamam<MalzemeSecenekleriCevabi>(await istek(c.sa, 'GET', '/satin-alma-malzeme-secenekleri?ara=HM-SPS-00001')).malzemeler.find((m) => m.kod === 'HM-SPS-00001')!.no;
    KATALOG = tamam<{ id: string }>(await istek(c.sa, 'POST', '/satin-alma-katalogu/kaydet', {
      id: randomUUID(), malzemeNo: MALZEME, ozellik: '', notlar: '', takmaAdlari: [], surum: null,
    })).id;
  });
  after(async () => { await ortam?.kaldir(); });
});
