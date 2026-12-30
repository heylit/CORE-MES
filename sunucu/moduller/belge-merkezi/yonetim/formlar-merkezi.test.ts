// 5680: Formlar Merkezi gerçek roller, gerçek giriş ve gerçek PostgreSQL ile. Madde numaraları kartın kabul maddeleridir.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { YonetimBelgeleriCevabi, YonetimBelgesiAyrintisi, YonetimYukleCevabi } from '#paylasilan/sozlesme/yonetim-belgesi.ts';
import { YONETIM_BELGESI_TURLERI } from '#paylasilan/sozlesme/yonetim-belgesi-sabitleri.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { ILETILER } from './kurallar.ts';

const PAROLA = 'dogru-parola-1';
const ROLLER = { kalite: 'kalite', mudur: 'uretim_muduru', gmy: 'genel_mudur_yardimcisi', operator: 'operator', satis: 'satis' } as const;
type Kisi = 'yon' | keyof typeof ROLLER;
type Cevap = Awaited<ReturnType<FastifyInstance['inject']>>;
type A = YonetimBelgesiAyrintisi;
const BUGUN = tesisGunu(Date.now()); // saat-serbest: tarih kapısı sunucunun bugününe bakar
const gunEkle = (n: number): string => new Date(Date.parse(`${BUGUN}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

const pdf = (): Buffer => Buffer.from(`%PDF-1.7 ${randomUUID()}`, 'latin1');
// Sıkıştırmasız zip: içerik türleri ve belgeyi tekil yapan bir girdi. Gerçek belge içeriği yoktur.
const ofis = (anaTur: string): Buffer => {
  const yereller: Buffer[] = [];
  const merkez: Buffer[] = [];
  let konum = 0;
  const girdiler: [string, string][] = [['[Content_Types].xml', `<Types><Override PartName="/a.xml" ContentType="application/${anaTur}.main+xml"/></Types>`], ['a.xml', randomUUID()]];
  for (const [ad, icerik] of girdiler) {
    const [adB, veri, y, m] = [Buffer.from(ad), Buffer.from(icerik), Buffer.alloc(30), Buffer.alloc(46)];
    y.writeUInt32LE(0x04034b50, 0); y.writeUInt32LE(veri.length, 18); y.writeUInt32LE(veri.length, 22); y.writeUInt16LE(adB.length, 26);
    m.writeUInt32LE(0x02014b50, 0); m.writeUInt32LE(veri.length, 20); m.writeUInt32LE(veri.length, 24); m.writeUInt16LE(adB.length, 28); m.writeUInt32LE(konum, 42);
    yereller.push(y, adB, veri);
    merkez.push(m, adB);
    konum += 30 + adB.length + veri.length;
  }
  const dizin = Buffer.concat(merkez);
  const son = Buffer.alloc(22);
  son.writeUInt32LE(0x06054b50, 0); son.writeUInt16LE(girdiler.length, 10); son.writeUInt32LE(dizin.length, 12); son.writeUInt32LE(konum, 16);
  return Buffer.concat([...yereller, dizin, son]);
};
const ICERIK = {
  pdf, docx: () => ofis('vnd.openxmlformats-officedocument.wordprocessingml.document'), xlsx: () => ofis('vnd.openxmlformats-officedocument.spreadsheetml.sheet'),
  pptx: () => ofis('vnd.openxmlformats-officedocument.presentationml.presentation'), docm: () => ofis('vnd.ms-word.document.macroEnabled'),
};
type Tur = 'pdf' | 'docx' | 'xlsx' | 'pptx';

describe('Formlar Merkezi (5680)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerez = {} as Record<Kisi, string>;
  const kim = {} as Record<Kisi, number>;
  const rol = new Map<string, number>();
  let bolumId = 0;
  let sira = 0;
  const vt = () => ortam!.vt;
  const sahip = () => ortam!.sahip;

  const istek = (kisi: Kisi, method: 'GET' | 'POST', url: string, payload?: object, kimlik: string = randomUUID()): Promise<Cevap> =>
    app.inject({ method, url: `/api${url}`, headers: { cookie: cerez[kisi], [ISTEK_KIMLIGI_BASLIGI]: kimlik }, ...(payload === undefined ? {} : { payload }) });
  async function tamam<T>(p: Promise<Cevap>): Promise<T> {
    const r = await p;
    assert.equal(r.statusCode, 200, r.body);
    return r.json() as T;
  }
  async function ret(durum: number, p: Promise<Cevap>, ileti?: string): Promise<void> {
    const r = await p;
    assert.equal(r.statusCode, durum, r.body);
    if (ileti !== undefined) assert.equal((r.json() as { mesaj: string }).mesaj, ileti);
  }
  const yukle = async (kisi: Kisi, veri: Buffer): Promise<string> => {
    const ozet = createHash('sha256').update(veri).digest('hex');
    await tamam(istek(kisi, 'POST', `/dosyalar/${ozet}/parca`, { sira: 0, toplam: 1, veri: veri.toString('base64') }));
    return ozet;
  };
  const dosya = async (kisi: Kisi, tur: Tur = 'pdf', ad = `ORN-belge.${tur}`) => ({ ozet: await yukle(kisi, ICERIK[tur]()), dosyaAdi: ad });
  const yeniKod = (): string => { sira += 1; return `ORN.KAL.FR.${String(sira).padStart(3, '0')}`; };
  const satir = async (kisi: Kisi, ek: object = {}) => ({
    numara: yeniKod(), ad: 'ORN-Bakım formu', tur: 'form', bolumId, revNo: '00', revTarihi: '2026-01-05', neDegisti: null, kisitli: false, gorenRoller: [], sistemFormu: null,
    ...('dosyalar' in ek ? {} : { dosyalar: [await dosya(kisi)] }), ...ek,
  });
  const gonder = (kisi: Kisi, g: object) => istek(kisi, 'POST', '/yonetim-belgeleri/yukle', g);
  const yaz = async (kisi: Kisi, ek: object = {}): Promise<YonetimYukleCevabi> => tamam(gonder(kisi, await satir(kisi, ek)));
  const oku = (kisi: Kisi, id: number) => tamam<A>(istek(kisi, 'GET', `/yonetim-belgeleri/${String(id)}`));
  const belge = async (kisi: Kisi, ek: object = {}): Promise<A> => oku('kalite', (await yaz(kisi, ek)).id!);
  const komut = (kisi: Kisi, a: A, ad: string, ek: object = {}) =>
    istek(kisi, 'POST', `/yonetim-belgeleri/${String(a.belge.id)}/${ad}`, { surumId: a.belge.acik?.surumId ?? 1, surum: a.belge.surum, ...ek });
  const indir = (kisi: Kisi, a: A, surumId: number, es = false) => istek(kisi, 'GET', `/yonetim-belgeleri/${String(a.belge.id)}/surumler/${String(surumId)}/dosya${es ? '?es=1' : ''}`);
  const liste = async (kisi: Kisi) => (await tamam<YonetimBelgeleriCevabi>(istek(kisi, 'GET', '/yonetim-belgeleri'))).belgeler;
  const surumSayisi = async (id: number) => (await vt().tek<{ n: number }>('SELECT count(*)::int AS n FROM belge_merkezi_yonetim_surumu WHERE belge_id = $1', [id]))?.n;
  const bildirimler = async (tur: string, kisi: Kisi) => (await vt().sorgu<{ baslik: string }>(
    'SELECT baslik FROM bildirim_kaydi WHERE tur = $1 AND kisi_id = $2 ORDER BY id', [`belge-merkezi.yonetim-${tur}`, kim[kisi]])).map((r) => r.baslik);
  const bilgi = (a: A, ek: object = {}) => ({
    bilgi: { numara: a.belge.numara, ad: a.belge.ad, tur: a.belge.tur, bolumId, gizlilik: null, kisitli: a.belge.kisitli, gorenRoller: a.gorenRoller, gozdenGecirme: null, ...ek }, surum: a.belge.surum,
  });
  const turYaz = (kisi: Kisi, a: A, tur: string) => istek(kisi, 'POST', `/yonetim-belgeleri/${String(a.belge.id)}/bilgi`, bilgi(a, { tur }));
  const kodYaz = (kisi: Kisi, a: A, numara: string) => istek(kisi, 'POST', `/yonetim-belgeleri/${String(a.belge.id)}/bilgi`, bilgi(a, { numara }));

  before(async () => {
    ortam = await testVeritabaniKur('formmerkez');
    app = await uygulamaKur({ vt: vt(), ayar: ortam.ayar, kimlik: kimlikCozucu(vt()), denetle: denetimYaz, tekrar: tekrarDeposu });
    for (const r of await vt().sorgu<{ id: number; kod: string }>('SELECT id, kod FROM rol')) rol.set(r.kod, r.id);
    const yonetici = rol.get('yonetici')!;
    for (const k of ['yon', ...Object.keys(ROLLER)] as Kisi[]) {
      kim[k] = await vt().tx(async (db) => {
        const id = await yoneticiOlustur(db, { ad: `ORN-${k}`, kullaniciAdi: `fm-${k}`, parola: PAROLA });
        if (k !== 'yon') { await rolAta(db, kim.yon, id, rol.get(ROLLER[k])!); await rolAl(db, kim.yon, id, yonetici); }
        return id;
      });
      const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: `fm-${k}`, parola: PAROLA } });
      assert.equal(r.statusCode, 200, r.body);
      cerez[k] = String(r.headers['set-cookie']).split(';')[0]!;
    }
    bolumId = (await tamam<{ kategoriler: { id: number }[] }>(istek('yon', 'POST', '/formlar/tasarim/kategoriler/ekle', { kod: 'KAL', ad: 'ORN-Kalite' }))).kategoriler[0]!.id;
  });
  after(async () => {
    await app.close();
    await ortam?.kaldir();
  });

  test('madde 1: dört tür de aynı baytla iner; uzantısı uymayan, makrolu ve yüklenmemiş dosya reddedilir ve belge açılmaz', async () => {
    for (const tur of ['pdf', 'docx', 'xlsx', 'pptx'] as const) {
      const icerik = ICERIK[tur]();
      const a = await belge('mudur', { dosyalar: [{ ozet: await yukle('mudur', icerik), dosyaAdi: `ORN-Bakım ${tur}.${tur.toUpperCase()}` }] });
      assert.deepEqual([a.belge.durum, a.belge.dosya], ['yayinda', { surumId: a.surumler[0]!.id, tur, es: null }]);
      const r = await indir('operator', a, a.surumler[0]!.id);
      assert.deepEqual([r.statusCode, r.rawPayload.equals(icerik)], [200, true], tur);
      assert.match(decodeURIComponent(String(r.headers['content-disposition'])), new RegExp(`UTF-8''ORN-Bakım ${tur}`));
    }
    const once = (await liste('kalite')).length;
    await ret(400, gonder('mudur', await satir('mudur', { dosyalar: [await dosya('mudur', 'docx', 'ORN-belge.pdf')] })), ILETILER.uzanti);
    await ret(400, gonder('mudur', await satir('mudur', { dosyalar: [{ ozet: createHash('sha256').update(randomUUID()).digest('hex'), dosyaAdi: 'ORN.pdf' }] })));
    const makrolu = ICERIK.docm();
    const ozet = createHash('sha256').update(makrolu).digest('hex');
    assert.notEqual((await istek('mudur', 'POST', `/dosyalar/${ozet}/parca`, { sira: 0, toplam: 1, veri: makrolu.toString('base64') })).statusCode, 200);
    // Başkasının yüklediği dosyanın özetini bilmek bağlamaya yetmez.
    await ret(400, gonder('mudur', await satir('mudur', { dosyalar: [await dosya('kalite')] })));
    assert.equal((await liste('kalite')).length, once);
  });

  test('madde 5, 23, 24, 34: PDF ile Word tek sürümdür, ikisi de iner; ikincisi yüklenmemişse hiçbiri yazılmaz; yayındaki revizyona sonradan dosya eklenmez; eskisi GEÇERSİZ iner', async () => {
    const [p, w] = [await dosya('mudur'), await dosya('mudur', 'docx')];
    const numara = yeniKod();
    await ret(400, gonder('mudur', await satir('mudur', { numara, dosyalar: [p, { ozet: 'a'.repeat(64), dosyaAdi: 'ORN.docx' }] })));
    assert.equal((await liste('kalite')).some((b) => b.numara === numara), false);
    // Sıra fark etmez: PDF görünen dosyadır.
    const a = await belge('mudur', { numara, dosyalar: [w, p] });
    const ilk = a.surumler[0]!;
    assert.deepEqual([ilk.dosya?.ozet, ilk.es?.ozet, a.belge.dosya?.es], [p.ozet, w.ozet, 'docx']);
    assert.deepEqual([(await indir('operator', a, ilk.id)).headers['content-type'], (await indir('operator', a, ilk.id, true)).statusCode], ['application/pdf', 200]);
    await ret(400, gonder('mudur', await satir('mudur', { dosyalar: [await dosya('mudur', 'docx'), await dosya('mudur', 'xlsx')] })), ILETILER.ikiAyni);

    const tek = await belge('mudur');
    const word = await yaz('mudur', { numara: tek.belge.numara, dosyalar: [await dosya('mudur', 'docx')] });
    assert.equal(word.durum, 'yazilmadi');
    assert.match(word.not ?? '', /sonraki revizyonla birlikte/);
    // PDF'i yürürlükte olan çift, Word'ü eklenmiş diye "vardı" sayılmaz.
    assert.equal((await yaz('mudur', { numara, dosyalar: [p, await dosya('mudur', 'docx')], revNo: '01', neDegisti: 'x' })).not, ILETILER.ayniBelgede);

    const b = await belge('mudur', { numara, revNo: '01', revTarihi: BUGUN, neDegisti: 'ORN-Madde 4', dosyalar: [await dosya('mudur'), await dosya('mudur', 'docx')] });
    const ad = async (surumId: number, es: boolean) => decodeURIComponent(String((await indir('operator', b, surumId, es)).headers['content-disposition']).split("UTF-8''")[1]!);
    assert.deepEqual([await ad(ilk.id, false), await ad(ilk.id, true), await ad(b.surumler[0]!.id, false)], ['GEÇERSİZ ORN-belge.pdf', 'GEÇERSİZ ORN-belge.docx', 'ORN-belge.pdf']);
  });

  test('madde 3, 4, 20: aynı dosya "vardı"dır; büyük revizyon yürürlüğe girer, eskisi geçersiz olur; küçük, eşit, tarihsiz ve "ne değişti"siz yazılmaz', async () => {
    const g = await satir('mudur', { revNo: '02' });
    const a = await oku('kalite', (await tamam<YonetimYukleCevabi>(gonder('mudur', g))).id!);
    // Cevabı kaybolan satır yeni istek kimliğiyle yeniden gider.
    assert.deepEqual(await tamam(gonder('mudur', g)), { durum: 'vardi', id: a.belge.id, not: 'Aynı dosya bu belgede var.' });
    const dene = (ek: object) => yaz('kalite', { numara: a.belge.numara, revNo: '03', revTarihi: BUGUN, neDegisti: 'ORN-Madde 4', ...ek });
    for (const [ek, neden] of [
      [{ revNo: '2' }, /Rev 02|02 numarasından/], [{ revNo: '01' }, /02 numarasından büyük/], [{ revNo: null }, /revizyonunu yazın/], [{ revTarihi: null }, /tarihi girin/],
      [{ neDegisti: null }, /Ne değiştiğini/], [{ revTarihi: gunEkle(1) }, /bugünden sonra/], [{ dosyalar: [] }, /dosyasını ekleyin/],
    ] as const) {
      const r = await dene(ek);
      assert.equal(r.durum, 'yazilmadi', JSON.stringify(ek));
      assert.match(r.not ?? '', neden);
    }
    assert.equal(await surumSayisi(a.belge.id), 1);
    // Var olan belgenin adı, türü ve kim gördüğü yüklemeyle değişmez.
    assert.equal((await dene({ ad: 'ORN-Başka ad', tur: 'prosedur', kisitli: true })).durum, 'yururlukte');
    const b = await oku('operator', a.belge.id);
    assert.deepEqual([b.belge.ad, b.belge.tur, b.belge.kisitli, b.surumler.map((s) => [s.revNo, s.durum, s.kagittan])], [a.belge.ad, 'form', false, [['03', 'yayinda', false], ['02', 'eski', false]]]);
    // Tablonun aynı dosyayı tanıdığı özetler yalnız hazırlayana gider.
    const listede = async (k: Kisi) => (await tamam<YonetimBelgeleriCevabi>(istek(k, 'GET', '/yonetim-belgeleri'))).belgeler.find((x) => x.id === a.belge.id)?.ozetler;
    const h = await listede('kalite');
    assert.deepEqual([h?.yayimlanmis.length, h?.yayimlanmis.includes(g.dosyalar?.[0]?.ozet ?? ''), h?.acik, await listede('operator')], [2, true, [], null]);
  });

  test('madde 2, 27: aynı kod iki kişiden aynı anda gelince tek belge açılır; Rev 03 ile Rev 04 hangi sırayla gelse yürürlükteki 04 olur', async () => {
    for (let i = 0; i < 3; i += 1) {
      const numara = yeniKod();
      const satirlar = await Promise.all((['mudur', 'kalite'] as const).map(async (k) => [k, await satir(k, { numara })] as const));
      const r = await Promise.all(satirlar.map(([k, g]) => tamam<YonetimYukleCevabi>(gonder(k, g))));
      assert.deepEqual(r.map((x) => x.durum).toSorted(), ['yazilmadi', 'yururlukte']);
      const id = r.find((x) => x.durum === 'yururlukte')!.id!;
      const revler = await Promise.all((['03', '04'] as const).map(async (revNo, j) => satir((['mudur', 'kalite'] as const)[j]!, { numara, revNo, revTarihi: BUGUN, neDegisti: 'x' })));
      await Promise.all(revler.map((g, j) => tamam(gonder((['mudur', 'kalite'] as const)[j]!, g))));
      assert.equal((await oku('operator', id)).belge.revNo, '04');
    }
  });

  test('madde 7, 21, 33: revizyonu ya da tarihi boş satır ve dosyasız satır taslaktır, okuyan görmez; dosyası sonra gelen satır tamamlanır; açık taslağın üstüne yazılmaz', async () => {
    for (const ek of [{ revNo: null }, { revTarihi: null }]) {
      const a = await belge('mudur', ek);
      assert.deepEqual([a.belge.durum, (await liste('operator')).some((b) => b.id === a.belge.id)], ['taslak', false]);
      assert.equal((await yaz('mudur', { numara: a.belge.numara })).not, ILETILER.acikTaslak);
      // Kişi taslağı tamamlayıp yürürlüğe alır.
      await ret(400, komut('mudur', a, 'yururluge-al', { kagittan: false }));
      const dolu = await tamam<A>(komut('mudur', a, 'taslak-kaydet', { revNo: '04', revTarihi: BUGUN, neDegisti: null, dosya: null }));
      const y = await tamam<A>(komut('mudur', dolu, 'yururluge-al', { kagittan: false }));
      assert.deepEqual([y.belge.durum, y.surumler[0]?.yayimlayan, y.surumler[0]?.adina], ['yayinda', 'ORN-mudur', null]);
    }
    const bos = await belge('mudur', { dosyalar: [], revNo: '01', revTarihi: '2026-02-03' });
    assert.deepEqual([bos.belge.durum, bos.surumler[0]?.dosya, bos.belge.acik?.eksik, bos.belge.dosya], ['taslak', null, ILETILER.dosyaEksik, null]);
    await ret(400, komut('mudur', bos, 'yururluge-al', { kagittan: false }), ILETILER.dosyaEksik);
    // Tabloda boş bırakılan tarih, taslakta yazılı olanı silmez.
    const t = await yaz('kalite', { numara: bos.belge.numara, revNo: null, revTarihi: null });
    const son = await oku('kalite', bos.belge.id);
    assert.deepEqual([t.durum, son.belge.revNo, son.belge.revTarihi, son.surumler.length], ['yururlukte', '01', '2026-02-03', 1]);
  });

  test('madde 8, 16: formu müdür, kalite ve yönetici yürürlüğe alır, görev doğmaz; prosedür ve talimatın ilk kaydı kâğıttan girer; öteki 12 tür ve sonraki revizyon onaya gider', async () => {
    for (const k of ['operator', 'satis'] as const) await ret(403, gonder(k, await satir('mudur')));
    const gorevOnce = (await bildirimler('onay-bekliyor', 'gmy')).length;
    for (const k of ['mudur', 'kalite', 'yon'] as const) {
      const a = await belge(k);
      assert.deepEqual([a.belge.durum, a.belge.kagittan, a.surumler[0]?.yayimlayan], ['yayinda', false, `ORN-${k}`]);
    }
    assert.equal((await bildirimler('onay-bekliyor', 'gmy')).length, gorevOnce);
    for (const tur of ['prosedur', 'talimat']) {
      const gorev = (await bildirimler('onay-bekliyor', 'gmy')).length;
      const a = await belge('mudur', { tur });
      assert.deepEqual([a.belge.durum, a.belge.kagittan, a.surumler[0]?.kagittan], ['yayinda', true, true]);
      assert.equal((await bildirimler('onay-bekliyor', 'gmy')).length, gorev);
      const r = await yaz('mudur', { numara: a.belge.numara, revNo: '01', revTarihi: BUGUN, neDegisti: 'ORN-Madde 4' });
      const b = await oku('kalite', a.belge.id);
      assert.deepEqual([r.durum, b.belge.revNo, b.belge.acik?.durum, b.yururlugeAlir], ['onayda', '00', 'onay-bekliyor', null]);
      for (const k of ['mudur', 'yon'] as const) await ret(403, komut(k, b, 'yayimla', { gozdenGecirme: null }), k === 'yon' ? ILETILER.yayimlayamaz : undefined);
      await ret(409, komut('mudur', b, 'yururluge-al', { kagittan: true }), ILETILER.onayda);
      const c = await tamam<A>(komut('mudur', b, 'geri-cek'));
      await ret(403, komut('mudur', c, 'yururluge-al', { kagittan: true }), ILETILER.yayimlayamaz);
      // Onayla giren sürüm kâğıttan sayılmaz.
      const d = await tamam<A>(komut('gmy', await tamam<A>(komut('mudur', c, 'onaya-gonder')), 'yayimla', { gozdenGecirme: null }));
      assert.deepEqual([d.belge.revNo, d.belge.kagittan], ['01', false]);
    }
    const onayli = YONETIM_BELGESI_TURLERI.filter((t) => !['form', 'prosedur', 'talimat'].includes(t));
    assert.equal(onayli.length, 12);
    for (const tur of onayli) {
      const a = await belge('mudur', { tur });
      assert.deepEqual([a.belge.durum, a.belge.acik?.durum], ['taslak', 'onay-bekliyor'], tur);
      const b = await tamam<A>(komut('mudur', a, 'geri-cek'));
      for (const kagittan of [true, false]) await ret(403, komut('mudur', b, 'yururluge-al', { kagittan }), ILETILER.yayimlayamaz);
    }
  });

  test('madde 17: beyan edilmeyen ve geri çevrilen prosedür onaysız girmez; kâğıttan alınanlar günde tek bilgidir ve toplamı söyler', async () => {
    const gunluk = async () => (await bildirimler('kagittan-alindi', 'gmy')).filter((b) => b.startsWith('Bugün'));
    const say = async () => (await vt().tek<{ n: number }>('SELECT count(*)::int AS n FROM belge_merkezi_yonetim_surumu WHERE kagittan AND yayimlayan_id = $1', [kim.kalite]))!.n;
    const [once, onceki] = [await say(), await gunluk()];
    for (let i = 0; i < 4; i += 1) assert.equal((await yaz('kalite', { tur: 'prosedur' })).durum, 'yururlukte');
    // Müdürün önceki denemelerde aldıkları kendi bildirimindedir.
    const beklenen = [...onceki, `Bugün ${String(once + 4)} belge kâğıttan alındı`];
    assert.deepEqual(await gunluk(), beklenen);
    // "Vardı" çıkan ve yalnız form yürürlüğe alan kayıt bilgi vermez.
    const g = await satir('kalite', { tur: 'talimat' });
    await tamam(gonder('kalite', g));
    beklenen.splice(-1, 1, `Bugün ${String(once + 5)} belge kâğıttan alındı`);
    assert.equal((await tamam<YonetimYukleCevabi>(gonder('kalite', g))).durum, 'vardi');
    await yaz('kalite');
    assert.deepEqual(await gunluk(), beklenen);
    assert.deepEqual([await bildirimler('kagittan-alindi', 'kalite'), await bildirimler('kagittan-alindi', 'yon')], [[], []]);

    const a = await belge('kalite', { tur: 'talimat', revNo: null });
    assert.equal(a.yururlugeAlir, 'kagittan');
    const b = await tamam<A>(komut('kalite', a, 'taslak-kaydet', { revNo: '00', revTarihi: BUGUN, neDegisti: null, dosya: null }));
    await ret(403, komut('kalite', b, 'yururluge-al', { kagittan: false }), ILETILER.yayimlayamaz);
    const c = await tamam<A>(komut('gmy', await tamam<A>(komut('kalite', b, 'onaya-gonder')), 'geri-cevir', { neden: 'ORN-Eksik' }));
    assert.equal((await oku('kalite', a.belge.id)).yururlugeAlir, null);
    await ret(403, komut('kalite', c, 'yururluge-al', { kagittan: true }), ILETILER.geriCevrilmis);
    // Yeniden gönderip geri çekmek geri çevrilmeyi silmez; forma çevirmek de onaydan kaçırmaz.
    await ret(400, turYaz('kalite', c, 'form'), ILETILER.turGeriCevrildi);
    const d = await tamam<A>(komut('kalite', await tamam<A>(komut('kalite', c, 'onaya-gonder')), 'geri-cek'));
    assert.deepEqual([d.yururlugeAlir, d.belge.acik?.geriCevrildi], [null, true]);
    await ret(403, komut('kalite', d, 'yururluge-al', { kagittan: true }), ILETILER.geriCevrilmis);
    await ret(400, turYaz('kalite', d, 'form'), ILETILER.turGeriCevrildi);
    const e = await tamam<A>(komut('gmy', await tamam<A>(komut('kalite', d, 'onaya-gonder')), 'yayimla', { gozdenGecirme: null }));
    assert.deepEqual([e.belge.durum, e.belge.kagittan], ['yayinda', false]);
  });

  test('geri çevrilen kod: taslağı silinse ya da kodu değişse de aynı kod beyanla girmez, onaya gider; onaydan geçince kısıt kalkar', async () => {
    const geriCevrilen = async (ek: object = {}): Promise<A> => {
      const a = await belge('kalite', { tur: 'talimat', revNo: null, ...ek });
      const b = await tamam<A>(komut('kalite', a, 'taslak-kaydet', { revNo: '00', revTarihi: BUGUN, neDegisti: null, dosya: null }));
      return tamam<A>(komut('gmy', await tamam<A>(komut('kalite', b, 'onaya-gonder')), 'geri-cevir', { neden: 'ORN-Eksik' }));
    };
    const kodlar = async (kisi: Kisi) => (await tamam<YonetimBelgeleriCevabi>(istek(kisi, 'GET', '/yonetim-belgeleri'))).geriCevrilenKodlar;
    const a = await geriCevrilen();
    const kod = a.belge.numara;
    assert.equal((await kodlar('kalite')).includes(kod), false);
    assert.deepEqual(await tamam(komut('kalite', a, 'taslak-sil')), { belgeSilindi: true });
    assert.equal((await kodlar('kalite')).includes(kod), true);
    assert.deepEqual(await kodlar('operator'), []);

    // Harf büyüklüğü ve boşluk ayrı kod yapmaz. Eksik bilgiyle açılan taslak da sonradan beyanla giremez.
    const t = await belge('kalite', { numara: kod.toLowerCase().replace('.', ' .'), tur: 'liste', revNo: null });
    const p = await tamam<A>(turYaz('kalite', t, 'prosedur'));
    assert.deepEqual([p.yururlugeAlir, p.belge.acik?.geriCevrildi], [null, true]);
    const q = await tamam<A>(komut('kalite', p, 'taslak-kaydet', { revNo: '00', revTarihi: BUGUN, neDegisti: null, dosya: null }));
    await ret(403, komut('kalite', q, 'yururluge-al', { kagittan: true }), ILETILER.geriCevrilmis);
    await tamam(komut('kalite', q, 'taslak-sil'));
    const y = await yaz('kalite', { numara: kod, tur: 'prosedur' });
    assert.deepEqual([y.durum, y.not], ['onayda', ILETILER.kodGeriCevrildi]);
    const son = await tamam<A>(komut('gmy', await oku('gmy', y.id!), 'yayimla', { gozdenGecirme: null }));
    assert.deepEqual([son.belge.durum, son.belge.kagittan], ['yayinda', false]);
    const yeni = await oku('kalite', (await yaz('kalite', { numara: kod, revNo: '01', revTarihi: BUGUN, neDegisti: 'x' })).id!);
    assert.equal(yeni.belge.acik?.geriCevrildi, false);

    // Kodu değiştirilen taslak eskisini de yenisini de bırakmaz.
    const c = await geriCevrilen();
    const [eski, sonraki] = [c.belge.numara, yeniKod()];
    const d = await tamam<A>(kodYaz('kalite', c, sonraki));
    assert.equal(d.yururlugeAlir, null);
    assert.equal((await yaz('kalite', { numara: eski, tur: 'talimat' })).durum, 'onayda');
    await tamam(komut('kalite', d, 'taslak-sil'));
    assert.equal((await yaz('kalite', { numara: sonraki, tur: 'talimat' })).durum, 'onayda');

    // Geri çevrilmemiş taslağın kodu serbest kalır; form onay istemediği için bağlanmaz.
    const e = await belge('kalite', { tur: 'talimat', revNo: null });
    await tamam(komut('kalite', e, 'taslak-sil'));
    assert.equal((await yaz('kalite', { numara: e.belge.numara, tur: 'talimat' })).durum, 'yururlukte');
    const f = await geriCevrilen();
    await tamam(komut('kalite', f, 'taslak-sil'));
    const g = await belge('kalite', { numara: f.belge.numara, revNo: null });
    assert.deepEqual([g.yururlugeAlir, g.belge.acik?.geriCevrildi], ['form', false]);
    await tamam(komut('kalite', g, 'taslak-sil'));
    assert.equal((await yaz('kalite', { numara: f.belge.numara })).durum, 'yururlukte');
  });

  test('madde 16: kâğıttan alınan belge, sonraki revizyonu onaydan geçene kadar yalnız prosedür ya da talimat olur', async () => {
    const t = await tamam<A>(turYaz('kalite', await belge('kalite', { tur: 'el-kitabi', revNo: null }), 'talimat'));
    const a = await tamam<A>(komut('kalite', await tamam<A>(komut('kalite', t, 'taslak-kaydet', { revNo: '00', revTarihi: '2026-01-05', neDegisti: null, dosya: null })), 'yururluge-al', { kagittan: true }));
    for (const tur of YONETIM_BELGESI_TURLERI.filter((x) => x !== 'prosedur' && x !== 'talimat')) await ret(400, turYaz('kalite', a, tur), tur === 'form' ? ILETILER.turDegismez : ILETILER.turKagittan);
    const b = await tamam<A>(turYaz('kalite', a, 'prosedur'));
    assert.equal((await yaz('kalite', { numara: b.belge.numara, revNo: '01', revTarihi: '2026-02-05', neDegisti: 'x' })).durum, 'onayda');
    const c = await tamam<A>(komut('gmy', await oku('gmy', b.belge.id), 'yayimla', { gozdenGecirme: null }));
    assert.equal((await tamam<A>(turYaz('kalite', c, 'el-kitabi'))).belge.tur, 'el-kitabi');
  });

  test('madde 11, 18: müdür formu nedeniyle kaldırır, prosedürü kaldıramaz; kaldırılan kod kâğıttan alınamaz', async () => {
    const [f, p] = [await belge('mudur'), await belge('mudur', { tur: 'prosedur' })];
    assert.deepEqual([(await oku('mudur', f.belge.id)).kaldirir, (await oku('mudur', p.belge.id)).kaldirir, (await oku('gmy', p.belge.id)).kaldirir, (await oku('operator', f.belge.id)).kaldirir], ['form', null, 'yayimlayan', null]);
    const kaldir = (kisi: Kisi, a: A, neden = 'ORN-Yerine yenisi geldi') => istek(kisi, 'POST', `/yonetim-belgeleri/${String(a.belge.id)}/form-kaldir`, { neden, surum: a.belge.surum });
    await ret(403, kaldir('mudur', p), ILETILER.formDegil);
    await ret(403, istek('mudur', 'POST', `/yonetim-belgeleri/${String(p.belge.id)}/kaldir`, { neden: 'x', surum: p.belge.surum }));
    await ret(403, kaldir('operator', f));
    await ret(400, kaldir('mudur', f, '  '));
    const k = await tamam<A>(kaldir('mudur', f));
    assert.deepEqual([k.belge.durum, k.kaldirma?.neden, k.kaldirma?.kaldiran, k.kaldirir], ['kaldirildi', 'ORN-Yerine yenisi geldi', 'ORN-mudur', null]);
    assert.match(decodeURIComponent(String((await indir('kalite', k, k.surumler[0]!.id)).headers['content-disposition'])), /GEÇERSİZ ORN-belge\.pdf/);
    await tamam(istek('gmy', 'POST', `/yonetim-belgeleri/${String(p.belge.id)}/kaldir`, { neden: 'x', surum: p.belge.surum }));
    for (const a of [f, p]) assert.deepEqual(await yaz('mudur', { numara: a.belge.numara, tur: a.belge.tur, revNo: '09' }), { durum: 'yazilmadi', id: a.belge.id, not: ILETILER.numaraKaldirildi });
  });

  test('madde 15: yayımlanmış belge form ile öteki türler arasında geçmez; hiç yayımlanmamış taslakta tür serbesttir', async () => {
    const [f, p] = [await belge('mudur'), await belge('mudur', { tur: 'prosedur' })];
    for (const k of ['mudur', 'yon'] as const) {
      await ret(400, turYaz(k, f, 'prosedur'), ILETILER.turDegismez);
      await ret(400, turYaz(k, p, 'form'), ILETILER.turDegismez);
    }
    assert.equal((await tamam<A>(turYaz('mudur', p, 'talimat'))).belge.tur, 'talimat');
    const t = await belge('mudur', { tur: 'plan', revNo: null });
    assert.equal((await tamam<A>(turYaz('mudur', t, 'form'))).yururlugeAlir, 'form');
    const g = await belge('mudur', { revNo: '01', revTarihi: null });
    const h = await tamam<A>(komut('mudur', g, 'taslak-kaydet', { revNo: '01', revTarihi: BUGUN, neDegisti: null, dosya: null }));
    await ret(409, komut('mudur', h, 'onaya-gonder'), ILETILER.formOnaysiz);
  });

  test('madde 19: sırası bilinmeyen ya da tarihi eski revizyon taslak kalır, yürürlükteki değişmez; hazırlayan bakıp yürürlüğe alır', async () => {
    for (const [ilk, yeni] of [[{ revNo: 'B' }, { revNo: 'A', revTarihi: BUGUN }], [{ revNo: '02', revTarihi: '2026-05-01' }, { revNo: '03', revTarihi: '2025-05-01' }]] as const) {
      const a = await belge('mudur', ilk);
      const r = await yaz('mudur', { numara: a.belge.numara, neDegisti: 'x', ...yeni });
      assert.equal(r.durum, 'taslak');
      assert.match(r.not ?? '', /belge sayfasında bakıp/);
      const b = await oku('kalite', a.belge.id);
      assert.deepEqual([b.belge.revNo, b.belge.acik?.revNo, (await oku('operator', a.belge.id)).surumler.length], [ilk.revNo, yeni.revNo, 1]);
      assert.equal((await tamam<A>(komut('mudur', b, 'yururluge-al', { kagittan: false }))).belge.revNo, yeni.revNo);
    }
  });

  test('madde 2, 12, 22: sistem formunun ve tasarlanan formun koduyla belge açılmaz; bir sistem formuna tek belge bağlanır, kaldırılınca bağ boşalır', async () => {
    for (const numara of ['GKK-01', 'gkk -04', 'KF-08']) {
      assert.deepEqual(await yaz('mudur', { numara }), { durum: 'yazilmadi', id: null, not: ILETILER.numaraSistemde });
      await ret(400, istek('mudur', 'POST', '/yonetim-belgeleri', { ...bilgi(await belge('mudur'), { numara }), ...await dosya('mudur'), revNo: '00', revTarihi: BUGUN, neDegisti: null }), ILETILER.numaraSistemde);
    }
    await tamam(istek('kalite', 'POST', '/formlar/tasarim/ekle', { bilgi: { kod: 'ORN.KAL.FR.900', ad: 'ORN-Form', kategoriId: bolumId, yon: 'dikey' } }));
    assert.equal((await yaz('mudur', { numara: 'orn.kal.fr.900' })).not, ILETILER.numaraFormda);

    const a = await belge('mudur', { sistemFormu: 'GKK-01' });
    assert.equal(a.belge.sistemFormu, 'GKK-01');
    await ret(409, gonder('mudur', await satir('mudur', { sistemFormu: 'GKK-01' })), ILETILER.sistemDolu);
    const b = await belge('mudur');
    await ret(409, istek('mudur', 'POST', `/yonetim-belgeleri/${String(b.belge.id)}/bilgi`, bilgi(b, { sistemFormu: 'GKK-01' })), ILETILER.sistemDolu);
    await ret(400, gonder('mudur', await satir('mudur', { sistemFormu: 'ORN-yok' })));
    // Bağ gönderilmezse kalır.
    const c = await tamam<A>(istek('mudur', 'POST', `/yonetim-belgeleri/${String(a.belge.id)}/bilgi`, bilgi(a, { ad: 'ORN-Yeni ad' })));
    assert.equal(c.belge.sistemFormu, 'GKK-01');
    await tamam(istek('mudur', 'POST', `/yonetim-belgeleri/${String(a.belge.id)}/form-kaldir`, { neden: 'x', surum: c.belge.surum }));
    assert.equal((await tamam<A>(istek('mudur', 'POST', `/yonetim-belgeleri/${String(b.belge.id)}/bilgi`, bilgi(b, { sistemFormu: 'GKK-01' })))).belge.sistemFormu, 'GKK-01');
  });

  test('madde 23: taslakta gelen dosya yalnız kendi türünün yerine geçer; taslak silinince iki bağ da kalkar', async () => {
    const [p, w, w2] = [await dosya('mudur'), await dosya('mudur', 'docx'), await dosya('mudur', 'docx')];
    const a = await belge('mudur', { revNo: null, dosyalar: [w] });
    assert.equal(a.surumler[0]?.dosya?.tur, 'docx');
    const kaydet = (x: A, ek: object) => tamam<A>(komut('mudur', x, 'taslak-kaydet', { revNo: null, revTarihi: null, neDegisti: null, dosya: null, ...ek }));
    const b = await kaydet(a, { dosya: p });
    const c = await kaydet(b, { dosya: w2 });
    assert.deepEqual([b, c].map((x) => [x.surumler[0]?.dosya?.ozet, x.surumler[0]?.es?.ozet]), [[p.ozet, w.ozet], [p.ozet, w2.ozet]]);
    const baglar = async () => (await sahip().sorgu<{ ozet: string }>('SELECT ozet FROM dosya_bagi WHERE ozet = ANY($1)', [[p.ozet, w.ozet, w2.ozet]])).map((r) => r.ozet).toSorted();
    assert.deepEqual(await baglar(), [p.ozet, w2.ozet].toSorted());
    assert.match(decodeURIComponent(String((await indir('kalite', c, c.surumler[0]!.id, true)).headers['content-disposition'])), /TASLAK ORN-belge\.docx/);
    await tamam(komut('mudur', c, 'taslak-sil'));
    assert.deepEqual(await baglar(), []);
  });

  test('madde 9, 14: kısıtlı form seçilmeyen role listede, aramada, dosyada yoktur; Telefon profilinde de öyle; telefonda dosya ve yükleme kapalıdır', async () => {
    const gizli = await belge('mudur', { ad: 'ORN-Gizli çizelge', kisitli: true, gorenRoller: [rol.get('satis')!] });
    const acik = await belge('mudur');
    const taslak = await belge('mudur', { revNo: null });
    const gorur = async (k: Kisi) => (await liste(k)).filter((b) => [gizli, acik, taslak].some((x) => x.belge.id === b.id)).length;
    const arama = async (k: Kisi) => (await tamam<{ sonuclar: unknown[] }>(istek(k, 'GET', `/arama?q=${encodeURIComponent('gizli cizelge')}`))).sonuclar.length;
    const bak = async () => [await gorur('satis'), await gorur('operator'), await gorur('mudur')];
    assert.deepEqual([await bak(), await arama('satis'), await arama('operator')], [[2, 1, 3], 1, 0]);
    for (const es of [false, true]) await ret(404, indir('operator', gizli, gizli.surumler[0]!.id, es));
    await sahip().sorgu("UPDATE oturum_cihaz_ayari SET kayitsiz_profil = 'telefon'");
    try {
      assert.deepEqual(await bak(), [2, 1, 3]);
      assert.equal((await oku('operator', acik.belge.id)).belge.tur, 'form');
      await ret(404, istek('operator', 'GET', `/yonetim-belgeleri/${String(gizli.belge.id)}`));
      await ret(403, indir('operator', acik, acik.surumler[0]!.id));
      await ret(403, gonder('mudur', { numara: 'x' }));
      await ret(403, komut('mudur', taslak, 'yururluge-al', { kagittan: false }));
    } finally {
      await sahip().sorgu("UPDATE oturum_cihaz_ayari SET kayitsiz_profil = 'tam'");
    }
  });

  test('madde 10, 26: ekranda görülen sürüm değiştiyse yürürlüğe alma ve kaldırma yazmaz', async () => {
    const a = await belge('mudur', { revTarihi: null });
    const b = await tamam<A>(komut('kalite', a, 'taslak-kaydet', { revNo: '00', revTarihi: BUGUN, neDegisti: null, dosya: await dosya('kalite') }));
    await ret(409, komut('mudur', a, 'yururluge-al', { kagittan: false }));
    const c = await tamam<A>(komut('mudur', b, 'yururluge-al', { kagittan: false }));
    await ret(409, istek('mudur', 'POST', `/yonetim-belgeleri/${String(b.belge.id)}/form-kaldir`, { neden: 'x', surum: b.belge.surum }));
    assert.equal((await oku('kalite', c.belge.id)).belge.durum, 'yayinda');
  });

  test('veritabanı: dosyasız sürüm yalnız taslakta durur; kâğıttan izi taslakta durmaz; yayımlanmış sürümün ikinci dosyası ve izi değişmez', async () => {
    const bos = await belge('mudur', { dosyalar: [], tur: 'prosedur' });
    const y = await belge('mudur', { tur: 'prosedur' });
    const yazSql = (alan: string, id: number) => sahip().sorgu(`UPDATE belge_merkezi_yonetim_surumu SET ${alan} WHERE id = $1`, [id]);
    await assert.rejects(yazSql(`durum = 'onay-bekliyor', gonderen_id = ${String(kim.mudur)}, gonderildi = now()`, bos.surumler[0]!.id), /dosya_var/);
    await assert.rejects(yazSql('kagittan = true', bos.surumler[0]!.id), /kagittan_yayinda/);
    await assert.rejects(yazSql("asil_ozet = repeat('b', 64), asil_turu = 'docx'", bos.surumler[0]!.id), /asil_butun/);
    for (const alan of ['kagittan = false', "asil_ozet = repeat('b', 64), asil_turu = 'docx'", "dosya_turu = 'docx'"]) await assert.rejects(yazSql(alan, y.surumler[0]!.id), /Yayımlanmış/);
  });
});
