// 4886 D4a: prosedür ve talimatlar gerçek roller, gerçek giriş ve gerçek PostgreSQL ile.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { islemKilidiAl } from '#cekirdek/kilit.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { YonetimAlCevabi, YonetimBelgeleriCevabi, YonetimBelgesiAyrintisi, YonetimBilgisi } from '#paylasilan/sozlesme/yonetim-belgesi.ts';
import { tesisGunu } from '#paylasilan/tesis-zamani.ts';
import { denetimYaz } from '../../denetim/disari.ts';
import { tekrarDeposu } from '../../istek-kimligi/disari.ts';
import { rolAl, rolAta, yoneticiOlustur } from '../../kisiler/disari.ts';
import { kimlikCozucu } from '../../oturum/disari.ts';
import { belgeTakipGunleri } from '../disari.ts';
import { ILETILER } from './kurallar.ts';

const PAROLA = 'dogru-parola-1';
const ROLLER = { kalite: 'kalite', mudur: 'uretim_muduru', gmy: 'genel_mudur_yardimcisi', operator: 'operator', satis: 'satis', planlama: 'planlama_muduru', vekil: 'mudur' } as const;
type Kisi = 'yon' | keyof typeof ROLLER;
type Cevap = Awaited<ReturnType<FastifyInstance['inject']>>;
const BUGUN = tesisGunu(Date.now()); // saat-serbest: vekâlet ve tarih kapısı sunucunun bugününe bakar
const gunEkle = (n: number): string => new Date(Date.parse(`${BUGUN}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

describe('yönetim belgeleri (4886 D4a)', () => {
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
  const yukle = async (kisi: Kisi, not: string, bas = '%PDF-1.7 '): Promise<string> => {
    const veri = Buffer.from(`${bas}${not}`, 'latin1');
    const ozet = createHash('sha256').update(veri).digest('hex');
    await tamam(istek(kisi, 'POST', `/dosyalar/${ozet}/parca`, { sira: 0, toplam: 1, veri: veri.toString('base64') }));
    return ozet;
  };
  const yeniNumara = (): string => { sira += 1; return `ORN.URT.PR.${String(sira).padStart(3, '0')}`; };
  const bilgi = (ek: Partial<YonetimBilgisi> = {}): YonetimBilgisi =>
    ({ numara: yeniNumara(), ad: 'ORN-Tezgâh bakımı', tur: 'prosedur', bolumId, gizlilik: null, kisitli: false, gorenRoller: [], gozdenGecirme: null, ...ek });
  const surumVerisi = async (kisi: Kisi, ek: object = {}) =>
    ({ ozet: await yukle(kisi, randomUUID()), dosyaAdi: 'ORN-belge.pdf', revNo: '00', revTarihi: BUGUN, neDegisti: null, ...ek });
  type A = YonetimBelgesiAyrintisi;
  const ac = async (kisi: Kisi = 'kalite', b: Partial<YonetimBilgisi> = {}, s: object = {}): Promise<A> =>
    tamam<A>(istek(kisi, 'POST', '/yonetim-belgeleri', { bilgi: bilgi(b), ...await surumVerisi(kisi, s) }));
  const komut = (kisi: Kisi, a: A, ad: string, ek: object = {}) =>
    istek(kisi, 'POST', `/yonetim-belgeleri/${String(a.belge.id)}/${ad}`, { surumId: a.belge.acik?.surumId ?? 1, surum: a.belge.surum, ...ek });
  const gonder = (a: A, kisi: Kisi = 'kalite') => tamam<A>(komut(kisi, a, 'onaya-gonder'));
  const yayimla = (a: A, kisi: Kisi = 'gmy') => tamam<A>(komut(kisi, a, 'yayimla', { gozdenGecirme: null }));
  const yayinda = async (b: Partial<YonetimBilgisi> = {}, s: object = {}): Promise<A> => yayimla(await gonder(await ac('kalite', b, s)));
  const yeniSurum = async (a: A, ek: object = {}): Promise<A> =>
    tamam<A>(istek('kalite', 'POST', `/yonetim-belgeleri/${String(a.belge.id)}/surum-ekle`, { ...await surumVerisi('kalite', { revNo: '01', neDegisti: 'ORN-Madde 4', ...ek }), surum: a.belge.surum }));
  const oku = (kisi: Kisi, id: number) => istek(kisi, 'GET', `/yonetim-belgeleri/${String(id)}`);
  const dosya = (kisi: Kisi, id: number, surumId: number) => istek(kisi, 'GET', `/yonetim-belgeleri/${String(id)}/surumler/${String(surumId)}/dosya`);
  const liste = (kisi: Kisi) => tamam<YonetimBelgeleriCevabi>(istek(kisi, 'GET', '/yonetim-belgeleri'));
  const gorur = async (kisi: Kisi, id: number): Promise<boolean> => (await liste(kisi)).belgeler.some((b) => b.id === id);
  const gorevliler = async (surumId: number): Promise<number[]> => (await vt().sorgu<{ k: number }>(
    'SELECT kisi_id AS k FROM bildirim_kaydi WHERE tekil_anahtar = $1 AND okundu IS NULL ORDER BY kisi_id', [`belge-merkezi.yonetim-onay-bekliyor:${String(surumId)}`])).map((r) => r.k);
  const formEkle = (kisi: Kisi, kod: string) => istek(kisi, 'POST', '/formlar/tasarim/ekle', { bilgi: { kod, ad: 'ORN-Form', kategoriId: bolumId, yon: 'dikey' } });
  const vekaletVer = async (veren: Kisi, vekil: Kisi): Promise<{ id: number; surum: number }> => {
    const g = { verenKisiId: kim[veren], vekilKisiId: kim[vekil], islemler: ['belge-merkezi.yonetim-yayimla'], baslangic: BUGUN, bitis: gunEkle(5), aciklama: '' };
    await tamam(istek(veren, 'POST', '/kisiler/vekaletler/ekle', g));
    return (await vt().tek<{ id: number; surum: number }>('SELECT id, surum FROM kisi_vekaleti WHERE veren_kisi_id = $1 AND vekil_kisi_id = $2', [kim[veren], kim[vekil]]))!;
  };

  before(async () => {
    ortam = await testVeritabaniKur('yonbelge');
    app = await uygulamaKur({ vt: vt(), ayar: ortam.ayar, kimlik: kimlikCozucu(vt()), denetle: denetimYaz, tekrar: tekrarDeposu });
    for (const r of await vt().sorgu<{ id: number; kod: string }>('SELECT id, kod FROM rol')) rol.set(r.kod, r.id);
    const yonetici = rol.get('yonetici')!;
    for (const k of ['yon', ...Object.keys(ROLLER)] as Kisi[]) {
      kim[k] = await vt().tx(async (db) => {
        const id = await yoneticiOlustur(db, { ad: `ORN-${k}`, kullaniciAdi: `yb-${k}`, parola: PAROLA });
        if (k !== 'yon') { await rolAta(db, kim.yon, id, rol.get(ROLLER[k])!); await rolAl(db, kim.yon, id, yonetici); }
        return id;
      });
      const r = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: `yb-${k}`, parola: PAROLA } });
      assert.equal(r.statusCode, 200, r.body);
      cerez[k] = String(r.headers['set-cookie']).split(';')[0]!;
    }
    const kat = await tamam<{ kategoriler: { id: number }[] }>(istek('yon', 'POST', '/formlar/tasarim/kategoriler/ekle', { kod: 'URT', ad: 'ORN-Üretim' }));
    bolumId = kat.kategoriler[0]!.id;
  });
  after(async () => {
    await app.close();
    await ortam?.kaldir();
  });

  test('madde 2: taslağı ve dosyasını hazırlayan ve yayımlayan görür; okuyana liste, ayrıntı ve dosya kapalıdır; yayımlanınca açılır', async () => {
    const a = await ac();
    const taslakId = a.belge.acik!.surumId;
    for (const k of ['mudur', 'gmy', 'yon'] as const) {
      assert.equal(await gorur(k, a.belge.id), true, k);
      assert.equal((await dosya(k, a.belge.id, taslakId)).statusCode, 200, k);
    }
    assert.equal(await gorur('operator', a.belge.id), false);
    await ret(404, oku('operator', a.belge.id), ILETILER.belgeYok);
    await ret(404, dosya('operator', a.belge.id, taslakId));
    const y = await yayimla(await gonder(a));
    const o = await tamam<A>(oku('operator', a.belge.id));
    assert.deepEqual([o.belge.durum, o.belge.revNo, o.belge.acik, o.surumler.length, o.yetki], ['yayinda', '00', null, 1, { hazirlar: false, yayimlar: false }]);
    const r = await dosya('operator', a.belge.id, taslakId);
    assert.deepEqual([r.statusCode, r.headers['content-type']], [200, 'application/pdf']);
    // Yeni taslak okuyana ne sürüm satırıyla ne dosyasıyla sızar.
    const t = await yeniSurum(y);
    assert.equal((await tamam<A>(oku('operator', a.belge.id))).surumler.length, 1);
    await ret(404, dosya('operator', a.belge.id, t.belge.acik!.surumId), ILETILER.surumYok);
  });

  test('madde 3, 4, 17: yeni sürüm yayımlanınca eskisi geçersizdir; rev no yinelenmez, "ne değişti" boş gitmez; yayımlanan sürüm veritabanında kilitlidir', async () => {
    const a = await yayinda();
    await ret(400, istek('kalite', 'POST', `/yonetim-belgeleri/${String(a.belge.id)}/surum-ekle`, { ...await surumVerisi('kalite', { revNo: '0' }), surum: a.belge.surum }));
    const t = await yeniSurum(a, { neDegisti: null });
    await ret(400, komut('kalite', t, 'onaya-gonder'), ILETILER.neDegistiEksik);
    const t2 = await tamam<A>(komut('kalite', t, 'taslak-kaydet', { revNo: '01', revTarihi: BUGUN, neDegisti: 'ORN-Madde 4', dosya: null }));
    const b = await yayimla(await gonder(t2));
    assert.deepEqual(b.surumler.map((s) => [s.revNo, s.durum]), [['01', 'yayinda'], ['00', 'eski']]);
    const [yeni, eski] = b.surumler;
    const kilit = (sql: string, id: number) => assert.rejects(sahip().sorgu(sql, [id]), /belge_merkezi_yonetim_surumu_|Yayımlanmış/);
    for (const id of [yeni!.id, eski!.id]) {
      for (const alan of [`ozet = repeat('a', 64)`, `rev_no = '77'`, `rev_tarihi = '2020-01-01'`, `ne_degisti = 'x'`, `numara = 'x'`, `durum = 'taslak'`]) {
        await kilit(`UPDATE belge_merkezi_yonetim_surumu SET ${alan} WHERE id = $1`, id);
      }
      await kilit('DELETE FROM belge_merkezi_yonetim_surumu WHERE id = $1', id);
    }
    await kilit(`UPDATE belge_merkezi_yonetim_surumu SET durum = 'yayinda' WHERE id = $1`, eski!.id);
    await assert.rejects(sahip().sorgu('DELETE FROM belge_merkezi_yonetim_belgesi WHERE id = $1', [a.belge.id]));
    await assert.rejects(sahip().sorgu('TRUNCATE belge_merkezi_yonetim_surumu'), /toptan silinmez/);
    // Kısmi tekil dizinler: ikinci yayındaki ve ikinci açık taslak; "1" ile "01" aynı revizyondur.
    const ekle = (durum: string, rev: string) => sahip().sorgu(
      `INSERT INTO belge_merkezi_yonetim_surumu (belge_id, durum, rev_no, rev_tarihi, ozet, hazirlayan_id, numara, ad, yayimlayan_id, yayimlandi)
       SELECT $1::int, $2::text, $3, current_date, md5(random()::text), $4::int, CASE WHEN $2 = 'yayinda' THEN 'x' END, CASE WHEN $2 = 'yayinda' THEN 'x' END,
              CASE WHEN $2 = 'yayinda' THEN $4::int END, CASE WHEN $2 = 'yayinda' THEN now() END`, [a.belge.id, durum, rev, kim.kalite]);
    await assert.rejects(ekle('yayinda', '5'), /tek_yayinda/);
    await assert.rejects(ekle('taslak', '1'), /rev_tek/);
    await ekle('taslak', '6');
    await assert.rejects(ekle('taslak', '7'), /tek_taslak/);
  });

  test('madde 15: yönetici, müdür ve kalite yayımlayamaz ve kaldıramaz; vekil veren adına yayımlar; vekâlet bitince ne yayımlar ne taslağı görür', async () => {
    const a = await gonder(await ac());
    const g = { gozdenGecirme: null };
    await ret(403, komut('yon', a, 'yayimla', g), ILETILER.yayimlayamaz);
    await ret(403, komut('yon', a, 'geri-cevir', { neden: 'x' }), ILETILER.yayimlayamaz);
    assert.equal((await tamam<A>(oku('yon', a.belge.id))).yetki.yayimlar, false);
    for (const k of ['kalite', 'mudur', 'satis', 'operator'] as const) await ret(403, komut(k, a, 'yayimla', g));

    // Satışın vekâletten önce taslağa da yayımlamaya da yetkisi yoktur; vekâlet ikisini de açar.
    await ret(404, oku('satis', a.belge.id));
    const v = await vekaletVer('gmy', 'satis');
    assert.equal((await tamam<A>(oku('satis', a.belge.id))).yetki.yayimlar, true);
    const y = await yayimla(a, 'satis');
    assert.deepEqual([y.surumler[0]?.yayimlayan, y.surumler[0]?.adina], ['ORN-satis', 'ORN-gmy']);
    // Vekil devredemez.
    await ret(403, istek('satis', 'POST', '/kisiler/vekaletler/ekle', { verenKisiId: kim.satis, vekilKisiId: kim.operator, islemler: ['belge-merkezi.yonetim-yayimla'], baslangic: BUGUN, bitis: gunEkle(1), aciklama: '' }));
    const b = await gonder(await ac());
    assert.deepEqual(await gorevliler(b.belge.acik!.surumId), [kim.gmy, kim.satis].toSorted((x, z) => x - z));
    await tamam(istek('gmy', 'POST', `/kisiler/vekaletler/${String(v.id)}/iptal`, { surum: v.surum, not: '' }));
    await ret(403, komut('satis', b, 'yayimla', g));
    await ret(404, oku('satis', b.belge.id));
    assert.equal(await gorur('satis', a.belge.id), true);
  });

  test('madde 15: yöneticinin verdiği vekâlet yayımlatmaz', async () => {
    const a = await gonder(await ac());
    const v = await vekaletVer('yon', 'vekil');
    await ret(403, komut('vekil', a, 'yayimla', { gozdenGecirme: null }), ILETILER.yayimlayamaz);
    assert.deepEqual(await gorevliler(a.belge.acik!.surumId), [kim.gmy]);
    await tamam(istek('yon', 'POST', `/kisiler/vekaletler/${String(v.id)}/iptal`, { surum: v.surum, not: '' }));
  });

  test('madde 16, 18: onaydaki taslak değişmez; geri çekilip dosyası değişen taslak eski ekrandan yayımlanmaz; geri çevrilen nedeniyle döner; görev ve haber kapanır', async () => {
    const a = await gonder(await ac());
    const surumId = a.belge.acik!.surumId;
    assert.deepEqual(await gorevliler(surumId), [kim.gmy]);
    const taslak = { revNo: '00', revTarihi: BUGUN, neDegisti: null };
    await ret(409, komut('kalite', a, 'taslak-kaydet', { ...taslak, dosya: null }), ILETILER.onayda);
    await ret(409, istek('kalite', 'POST', `/yonetim-belgeleri/${String(a.belge.id)}/bilgi`, { bilgi: bilgi({ numara: a.belge.numara }), surum: a.belge.surum }), ILETILER.onayda);
    await ret(409, komut('kalite', a, 'taslak-sil'), ILETILER.onayda);

    const c = await tamam<A>(komut('kalite', a, 'geri-cek'));
    assert.deepEqual(await gorevliler(surumId), []);
    const d = await gonder(await tamam<A>(komut('kalite', c, 'taslak-kaydet', { ...taslak, dosya: { ozet: await yukle('kalite', randomUUID()), dosyaAdi: 'ORN-yeni.pdf' } })));
    assert.equal(d.surumler[0]?.dosya?.ad, 'ORN-yeni.pdf');
    // Genel Müdür Yardımcısı'nın ekranında eski taslak açıktı.
    await ret(409, komut('gmy', a, 'yayimla', { gozdenGecirme: null }));
    assert.deepEqual(await gorevliler(surumId), [kim.gmy]);

    const e = await tamam<A>(komut('gmy', d, 'geri-cevir', { neden: 'ORN-Madde 3 eksik' }));
    assert.deepEqual([e.surumler[0]?.durum, e.surumler[0]?.geriCeviren, e.surumler[0]?.geriNeden], ['taslak', 'ORN-gmy', 'ORN-Madde 3 eksik']);
    assert.deepEqual(await gorevliler(surumId), []);
    const haber = async (tur: string) => (await vt().sorgu<{ k: number }>('SELECT kisi_id AS k FROM bildirim_kaydi WHERE tur = $1 AND baslik LIKE $2', [tur, `%${a.belge.numara}`])).map((r) => r.k);
    assert.deepEqual(await haber('belge-merkezi.yonetim-geri-cevrildi'), [kim.kalite]);
    const f = await yayimla(await gonder(e));
    assert.equal(f.surumler[0]?.geriNeden, null);
    assert.deepEqual([await gorevliler(surumId), await haber('belge-merkezi.yonetim-yayimlandi')], [[], [kim.kalite]]);
  });

  test('madde 18: onaya gönderilmemiş taslak yayımlanmaz ve geri çevrilmez; veritabanı da taslaktan doğrudan yayına geçirmez', async () => {
    const a = await ac();
    await ret(409, komut('gmy', a, 'yayimla', { gozdenGecirme: null }), ILETILER.onaydaDegil);
    await ret(409, komut('gmy', a, 'geri-cevir', { neden: 'ORN-Eksik' }), ILETILER.onaydaDegil);
    const yayinaAl = () => sahip().sorgu(
      `UPDATE belge_merkezi_yonetim_surumu SET durum = 'yayinda', numara = 'x', ad = 'x', yayimlayan_id = $2, yayimlandi = now() WHERE id = $1`, [a.belge.acik!.surumId, kim.gmy]);
    await assert.rejects(yayinaAl(), /Sürüm bu yöne geçmez/);
    assert.equal((await tamam<A>(oku('gmy', a.belge.id))).belge.durum, 'taslak');
  });

  test('madde 1: numara başka belgede, formda ve kaldırılmış belgede doluysa alınmaz; boşluk ve büyük, küçük harf fark etmez', async () => {
    const a = await yayinda({ numara: 'ORN.İST.PR.900' });
    const dene = async (numara: string, ileti: string, durum = 409) => ret(durum, istek('kalite', 'POST', '/yonetim-belgeleri', { bilgi: bilgi({ numara }), ...await surumVerisi('kalite') }), ileti);
    await dene('orn. ist.pr.900', ILETILER.numaraDolu);
    await tamam(formEkle('kalite', 'ORN.URT.FR.900'));
    await dene('ORN.URT.fr.900', ILETILER.numaraFormda, 400);
    await ret(400, formEkle('kalite', 'orn.ist.pr.900'));
    const k = await tamam<A>(istek('gmy', 'POST', `/yonetim-belgeleri/${String(a.belge.id)}/kaldir`, { neden: 'ORN-Yerine yenisi geldi', surum: a.belge.surum }));
    assert.equal(k.belge.durum, 'kaldirildi');
    await dene('ORN.İST.PR.900', ILETILER.numaraDolu);
    // Var olan formun numarası da belgeninkine çevrilemez; yayımlanmış belgenin numarası değişmez.
    const f = await tamam<{ id: number; surum: number; bilgi: object; icerik: object }>(formEkle('kalite', 'ORN.URT.FR.901'));
    await ret(400, istek('kalite', 'POST', `/formlar/tasarim/${String(f.id)}/kaydet`, { bilgi: { ...f.bilgi, kod: 'ORN.İST.PR.900' }, icerik: f.icerik, surum: f.surum }));
    const b = await yayinda();
    await ret(400, istek('kalite', 'POST', `/yonetim-belgeleri/${String(b.belge.id)}/bilgi`, { bilgi: bilgi(), surum: b.belge.surum }), ILETILER.numaraDegismez);
  });

  test('madde 1: otomatik form numarası belgenin numarasını atlar', async () => {
    await ac('kalite', { numara: 'URT.FR.001' });
    const f = await tamam<{ bilgi: { kod: string } }>(formEkle('kalite', ''));
    assert.equal(f.bilgi.kod, 'URT.FR.002');
  });

  // Kilit dışarıdan tutulur: iki istek de başladıktan sonra bırakılınca sıraya girer, ikincisi ilkinin satırını görür.
  for (const once of ['form', 'belge'] as const) {
    test(`madde 1: form ve belge aynı numarayı aynı anda isteyince biri alır (önce ${once})`, async () => {
      const numara = yeniNumara();
      const govde = { bilgi: bilgi({ numara }), ...await surumVerisi('kalite') };
      const istekler = { form: () => formEkle('mudur', numara), belge: () => istek('kalite', 'POST', '/yonetim-belgeleri', govde) };
      const bekleyen: Promise<Cevap>[] = [];
      const bekler = async (n: number) => {
        for (const son = Date.now() + 10_000; ;) {
          if (Date.now() > son) assert.fail(`${String(n)} istek numara kilidinde beklemedi`);
          const r = await sahip().tek<{ n: number }>(`SELECT count(*)::int AS n FROM pg_locks WHERE locktype = 'advisory' AND NOT granted AND database = (SELECT oid FROM pg_database WHERE datname = current_database())`);
          if ((r?.n ?? 0) >= n) return;
          await new Promise((c) => { setTimeout(c, 10); });
        }
      };
      await vt().tx(async (db) => {
        await islemKilidiAl(db, 'formlar.belge-numarasi');
        for (const [i, ad] of (once === 'form' ? ['form', 'belge'] as const : ['belge', 'form'] as const).entries()) {
          bekleyen.push(istekler[ad]());
          await bekler(i + 1);
        }
      });
      const kodlar = (await Promise.all(bekleyen)).map((r) => r.statusCode);
      assert.deepEqual(kodlar, [200, 400]);
    });
  }

  test('madde 20: ikinci açık taslak eklenmez; aynı ekrandan iki kişi aynı anda ekleyince biri eski sürüm uyarısı alır', async () => {
    const a = await yayinda();
    const ekle = async (k: Kisi) => istek(k, 'POST', `/yonetim-belgeleri/${String(a.belge.id)}/surum-ekle`, { ...await surumVerisi(k, { revNo: '01', neDegisti: 'x' }), surum: a.belge.surum });
    const r = await Promise.all([ekle('kalite'), ekle('mudur')]);
    assert.deepEqual(r.map((x) => x.statusCode).toSorted(), [200, 409]);
    const guncel = await tamam<A>(oku('kalite', a.belge.id));
    await ret(409, istek('mudur', 'POST', `/yonetim-belgeleri/${String(a.belge.id)}/surum-ekle`, { ...await surumVerisi('mudur', { revNo: '02' }), surum: guncel.belge.surum }), ILETILER.acikTaslak);
  });

  test('madde 19: yürürlükten kaldırmak yayımlama yetkisi ister; kaldırılan okunur, değişmez; hiç yayımlanmamış belge silinir', async () => {
    const a = await yayinda();
    const kaldir = (k: Kisi, b: A) => istek(k, 'POST', `/yonetim-belgeleri/${String(b.belge.id)}/kaldir`, { neden: 'ORN-Kalktı', surum: b.belge.surum });
    for (const k of ['kalite', 'mudur', 'yon'] as const) await ret(403, kaldir(k, a));
    const b = await tamam<A>(kaldir('gmy', a));
    assert.deepEqual([b.kaldirma?.neden, b.kaldirma?.kaldiran], ['ORN-Kalktı', 'ORN-gmy']);
    assert.equal((await tamam<A>(oku('operator', a.belge.id))).belge.durum, 'kaldirildi');
    await ret(409, istek('kalite', 'POST', `/yonetim-belgeleri/${String(a.belge.id)}/surum-ekle`, { ...await surumVerisi('kalite', { revNo: '02' }), surum: b.belge.surum }), ILETILER.kaldirildi);
    const t = await ac();
    await ret(409, kaldir('gmy', t), ILETILER.yayimlanmamis);
    const ozet = t.surumler[0]!.dosya!.ozet;
    assert.deepEqual(await tamam(komut('kalite', t, 'taslak-sil')), { belgeSilindi: true });
    await ret(404, oku('kalite', t.belge.id));
    assert.deepEqual(await sahip().sorgu(`SELECT kayit FROM dosya_bagi WHERE ozet = $1`, [ozet]), []);
    await ac('kalite', { numara: t.belge.numara });
  });

  test('madde 9, 14, 23: kısıtlı belge listede, ayrıntıda, dosyada ve aramada yalnız seçilen role; daraltınca eski sürüm de kapanır; genişletmek yöneticidedir', async () => {
    const a = await yayinda({ ad: 'ORN-Gizli reçete', kisitli: true, gorenRoller: [rol.get('operator')!] });
    const surumId = a.surumler[0]!.id;
    const arama = async (k: Kisi, q = 'gizli recete') => (await tamam<{ sonuclar: { tur: string; yol: string }[] }>(istek(k, 'GET', `/arama?q=${encodeURIComponent(q)}`))).sonuclar.map((s) => s.yol);
    const yol = `/formlar/belge/${String(a.belge.id)}`;
    assert.deepEqual([await gorur('operator', a.belge.id), (await dosya('operator', a.belge.id, surumId)).statusCode, await arama('operator')], [true, 200, [yol]]);
    assert.deepEqual([await gorur('satis', a.belge.id), (await oku('satis', a.belge.id)).statusCode, (await dosya('satis', a.belge.id, surumId)).statusCode, await arama('satis')], [false, 404, 404, []]);
    assert.deepEqual((await tamam<A>(oku('operator', a.belge.id))).gorenRoller, []);
    // Rol adları yalnız hazırlayana gider; yönetici rolü listede sunulmaz.
    await ret(403, istek('operator', 'GET', '/yonetim-belgeleri/secenekler'));
    const roller = (await tamam<{ roller: { id: number }[] }>(istek('kalite', 'GET', '/yonetim-belgeleri/secenekler'))).roller.map((r) => r.id);
    assert.ok(roller.includes(rol.get('operator')!));
    // Taslak kimseye aramada çıkmaz.
    const t = await ac('kalite', { ad: 'ORN-Bekleyen taslak' });
    assert.deepEqual(await arama('gmy', 'bekleyen taslak'), []);
    assert.ok(t.belge.id > 0);

    const bilgiYaz = (k: Kisi, b: A, ek: Partial<YonetimBilgisi>) => istek(k, 'POST', `/yonetim-belgeleri/${String(b.belge.id)}/bilgi`, {
      bilgi: { numara: b.belge.numara, ad: b.belge.ad, tur: b.belge.tur, bolumId, gizlilik: null, kisitli: true, gorenRoller: b.gorenRoller, gozdenGecirme: null, ...ek }, surum: b.belge.surum });
    await ret(403, bilgiYaz('kalite', a, { gorenRoller: [rol.get('operator')!, rol.get('satis')!] }), ILETILER.genisletme);
    const b = await tamam<A>(bilgiYaz('kalite', a, { gorenRoller: [] }));
    await ret(404, dosya('operator', a.belge.id, surumId));
    await tamam(bilgiYaz('yon', b, { gorenRoller: [rol.get('satis')!] }));
    assert.equal((await dosya('satis', a.belge.id, surumId)).statusCode, 200);
  });

  test('madde 9: gözden geçirme günü olan kısıtlı belge Denetim okumasında yalnız seçilen role gelir', async () => {
    const a = await tamam<A>(komut('gmy', await gonder(await ac('kalite', { kisitli: true, gorenRoller: [rol.get('operator')!] })), 'yayimla', { gozdenGecirme: gunEkle(30) }));
    const gunler = async (k: Kisi) => (await vt().tx((db) => belgeTakipGunleri(db, { id: kim[k], islemler: ['belge-merkezi.yonetim-oku'] }))).filter((t) => t.tur === 'belge' && t.id === a.belge.id).map((t) => t.gun);
    assert.deepEqual([await gunler('operator'), await gunler('satis')], [[gunEkle(30)], []]);
  });

  test('yayımlanan ad kopyadır: bekleyen ad değişikliğini okuyan görmez', async () => {
    const a = await yayinda({ ad: 'ORN-Eski ad' });
    const b = await tamam<A>(istek('kalite', 'POST', `/yonetim-belgeleri/${String(a.belge.id)}/bilgi`, { bilgi: bilgi({ numara: a.belge.numara, ad: 'ORN-Yeni ad' }), surum: a.belge.surum }));
    const ad = async (k: Kisi) => (await tamam<A>(oku(k, a.belge.id))).belge.ad;
    assert.deepEqual([await ad('operator'), await ad('kalite')], ['ORN-Eski ad', 'ORN-Yeni ad']);
    await yayimla(await gonder(await yeniSurum(b)));
    assert.equal(await ad('operator'), 'ORN-Yeni ad');
  });

  test('madde 5, 6, 21: toplu alma yinelenmez; değişen dosya taslak sürüm olur; formdaki numara, açık taslak ve PDF olmayan alınmaz', async () => {
    const al = async (numara: string, not: string, ek: object = {}) => istek('kalite', 'POST', '/yonetim-belgeleri/al',
      { numara, ad: 'ORN-Alınan', tur: 'talimat', bolumId, ozet: await yukle('kalite', not), dosyaAdi: `${numara}.pdf`, revNo: '03', revTarihi: null, kisitli: false, gorenRoller: [], ...ek });
    const no = yeniNumara();
    const ilk = await tamam<YonetimAlCevabi>(al(no, 'ORN-al-1'));
    assert.equal(ilk.durum, 'alindi');
    assert.deepEqual([(await tamam<YonetimAlCevabi>(al(no, 'ORN-al-1'))).durum, (await tamam<YonetimAlCevabi>(al(no, 'ORN-al-2'))).not], ['vardi', ILETILER.acikTaslak]);
    let a = await tamam<A>(oku('kalite', ilk.id!));
    assert.deepEqual([a.belge.durum, a.belge.revNo, a.belge.acik?.eksik], ['taslak', null, ILETILER.revTarihiEksik]);
    a = await tamam<A>(komut('kalite', a, 'taslak-kaydet', { revNo: '03', revTarihi: '2024-05-06', neDegisti: null, dosya: null }));
    a = await yayimla(await gonder(a));
    const yeni = await tamam<YonetimAlCevabi>(al(no, 'ORN-al-2', { ad: 'ORN-Başka ad' }));
    assert.equal(yeni.durum, 'yeni-surum');
    a = await tamam<A>(oku('kalite', ilk.id!));
    assert.deepEqual([a.belge.ad, a.belge.durum, a.belge.revNo, a.belge.acik?.revNo], ['ORN-Alınan', 'yayinda', '03', null]);
    await tamam(formEkle('kalite', 'ORN.URT.FR.950'));
    assert.deepEqual(await tamam<YonetimAlCevabi>(al('ORN.URT.FR.950', 'ORN-al-3')), { durum: 'alinmadi', id: null, not: ILETILER.numaraFormda });
    const png = await yukle('kalite', 'ORN', '\x89PNG\r\n\x1a\n');
    const metin = await al(yeniNumara(), 'ORN-al-4', { ozet: png });
    assert.equal(metin.statusCode, 400, metin.body);
    // Cevabı kaybolan istek aynı kimlikle yinelenince ikinci belge açılmaz.
    const govde = { numara: yeniNumara(), ad: 'ORN', tur: 'liste', bolumId, ozet: await yukle('kalite', 'ORN-al-5'), dosyaAdi: 'x.pdf', revNo: null, revTarihi: null, kisitli: false, gorenRoller: [] };
    const kimlik = randomUUID();
    const [x, y] = [await istek('kalite', 'POST', '/yonetim-belgeleri/al', govde, kimlik), await istek('kalite', 'POST', '/yonetim-belgeleri/al', govde, kimlik)];
    assert.deepEqual(x.json(), y.json());
  });

  const alGovdesi = async (ek: object = {}) =>
    ({ numara: yeniNumara(), ad: 'ORN-Alınan', tur: 'talimat', bolumId, ozet: await yukle('kalite', randomUUID()), dosyaAdi: 'ORN-al.pdf', revNo: '00', revTarihi: BUGUN, ...ek });
  const al = (g: object) => istek('kalite', 'POST', '/yonetim-belgeleri/al', g);
  const kitle = (a: A) => ({ kisitli: a.belge.kisitli, gorenRoller: a.gorenRoller });
  const kimGorur = (kisi: Kisi, a: A, g: { kisitli: boolean; gorenRoller: number[] }) => istek(kisi, 'POST', `/yonetim-belgeleri/${String(a.belge.id)}/kim-gorur`, { ...g, surum: a.belge.surum });
  const kalite = async (id: number) => tamam<A>(oku('kalite', id));
  const ozelRol = async (ad: string): Promise<number> => (await sahip().tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $2) RETURNING id', [`orn_${randomUUID().slice(0, 8)}`, ad]))!.id;

  test('CZ-53 toplu alma "Kim görür" seçilmeden başlamaz; olmayan rol yazılmaz; seçim yeni belgeye yazılır', async () => {
    const [op, satis] = [rol.get('operator')!, rol.get('satis')!];
    const say = async () => (await vt().tek<{ n: number }>('SELECT count(*)::int AS n FROM belge_merkezi_yonetim_belgesi'))?.n;
    const once = await say();
    const r = await al(await alGovdesi());
    assert.equal(r.statusCode, 400, r.body);
    assert.match(r.body, /Kim göreceğini seçin/);
    // Yarım seçim de seçim sayılmaz.
    for (const yarim of [{ kisitli: true }, { gorenRoller: [] }, { gorenRoller: [op] }]) await ret(400, al(await alGovdesi(yarim)));
    for (const olmayan of [999_999, rol.get('yonetici')!]) await ret(400, al(await alGovdesi({ kisitli: true, gorenRoller: [op, olmayan] })), ILETILER.rolYok);
    assert.equal(await say(), once);

    const ac2 = async (g: object) => kalite((await tamam<YonetimAlCevabi>(al(await alGovdesi(g)))).id!);
    const [herkes, secili, bos] = [await ac2({ kisitli: false, gorenRoller: [op] }), await ac2({ kisitli: true, gorenRoller: [op, op] }), await ac2({ kisitli: true, gorenRoller: [] })];
    assert.deepEqual([herkes, secili, bos].map(kitle), [{ kisitli: false, gorenRoller: [] }, { kisitli: true, gorenRoller: [op] }, { kisitli: true, gorenRoller: [] }]);
    for (const a of [herkes, secili, bos]) await yayimla(await gonder(a));
    const gorenler = async (a: A) => (await Promise.all((['operator', 'satis', 'mudur', 'gmy'] as const).map(async (k) => ((await gorur(k, a.belge.id)) ? [k] : [])))).flat();
    assert.deepEqual([await gorenler(herkes), await gorenler(secili), await gorenler(bos)], [['operator', 'satis', 'mudur', 'gmy'], ['operator', 'mudur', 'gmy'], ['mudur', 'gmy']]);
    assert.ok(satis > 0);
  });

  test('CZ-53 kayıtlı belgede toplu alma kitleyi değiştirmez: aynı dosya "vardı" der, değişen dosya yeni sürüm olur', async () => {
    const op = rol.get('operator')!;
    const g = await alGovdesi({ kisitli: true, gorenRoller: [op] });
    const { id } = await tamam<YonetimAlCevabi>(al(g));
    const herkese = { kisitli: false, gorenRoller: [] };
    assert.equal((await tamam<YonetimAlCevabi>(al({ ...g, ...herkese }))).durum, 'vardi');
    await yayimla(await gonder(await kalite(id!)));
    assert.equal((await tamam<YonetimAlCevabi>(al({ ...await alGovdesi(herkese), numara: g.numara, revNo: '01' }))).durum, 'yeni-surum');
    assert.deepEqual(kitle(await kalite(id!)), { kisitli: true, gorenRoller: [op] });
    assert.equal(await gorur('satis', id!), false);
  });

  test('CZ-54 kitle değişince eski pencereden onaya gönderilmez ve yayımlanmaz', async () => {
    const a = await ac();
    const b = await tamam<A>(kimGorur('mudur', a, { kisitli: true, gorenRoller: [] }));
    await ret(409, komut('kalite', a, 'onaya-gonder'));
    const c = await gonder(b);
    // Onaydayken kitle değişmez; geri çekilip değiştirilen belgede yayımlayanın eski ekranı reddedilir.
    await ret(409, kimGorur('mudur', c, { kisitli: false, gorenRoller: [] }), ILETILER.onayda);
    const e = await gonder(await tamam<A>(kimGorur('mudur', await tamam<A>(komut('kalite', c, 'geri-cek')), { kisitli: false, gorenRoller: [] })));
    await ret(409, komut('gmy', c, 'yayimla', { gozdenGecirme: null }));
    assert.equal((await yayimla(e)).belge.kisitli, false);
  });

  test('CZ-54 "Kim görür" yalnız kitleyi yazar; eski sürüm, onaydaki ve kaldırılan belge yazılmaz; aynı seçim sürümü ilerletmez', async () => {
    const op = rol.get('operator')!;
    const secim = { kisitli: true, gorenRoller: [op] };
    const a = await tamam<A>(komut('gmy', await gonder(await ac('kalite', { ad: 'ORN-Kitle', gizlilik: 'ORN-GİZLİ' })), 'yayimla', { gozdenGecirme: gunEkle(40) }));
    const b = await tamam<A>(kimGorur('kalite', a, secim));
    assert.deepEqual(kitle(b), secim);
    assert.deepEqual({ ...b.belge, kisitli: false, surum: a.belge.surum }, a.belge);
    assert.deepEqual([b.gizlilik, b.belge.gozdenGecirme, b.surumler], ['ORN-GİZLİ', gunEkle(40), a.surumler]);
    assert.equal(b.belge.surum, a.belge.surum + 1);
    assert.equal((await tamam<A>(kimGorur('kalite', b, { ...secim, gorenRoller: [op, op] }))).belge.surum, b.belge.surum);
    await ret(409, kimGorur('kalite', a, { kisitli: true, gorenRoller: [] }));
    await ret(400, kimGorur('kalite', b, { kisitli: true, gorenRoller: [999_999] }), ILETILER.rolYok);
    for (const k of ['operator', 'satis'] as const) await ret(403, kimGorur(k, b, secim));

    const onayda = await gonder(await ac());
    await ret(409, kimGorur('kalite', onayda, secim), ILETILER.onayda);
    const kalkan = await yayinda();
    const kaldirilan = await tamam<A>(istek('gmy', 'POST', `/yonetim-belgeleri/${String(kalkan.belge.id)}/kaldir`, { neden: 'ORN-Kalktı', surum: kalkan.belge.surum }));
    await ret(409, kimGorur('kalite', kaldirilan, secim), ILETILER.kaldirildi);
    assert.deepEqual([kitle(await kalite(onayda.belge.id)), kitle(await kalite(kalkan.belge.id))], [{ kisitli: false, gorenRoller: [] }, { kisitli: false, gorenRoller: [] }]);
  });

  test('CZ-54 daraltınca listede olmayan rol liste, dosya, eski sürüm ve aramada göremez; genişletme yayımlanmışta yalnız yöneticidedir', async () => {
    const [op, satis] = [rol.get('operator')!, rol.get('satis')!];
    const a = await yayimla(await gonder(await yeniSurum(await yayinda({ ad: 'ORN-Daralan kitle' }))));
    const surumler = a.surumler.map((s) => s.id);
    assert.equal(surumler.length, 2);
    const durum = async (k: Kisi) => ({
      liste: await gorur(k, a.belge.id), ayrinti: (await oku(k, a.belge.id)).statusCode, dosyalar: await Promise.all(surumler.map(async (s) => (await dosya(k, a.belge.id, s)).statusCode)),
      arama: (await tamam<{ sonuclar: object[] }>(istek(k, 'GET', `/arama?q=${encodeURIComponent('daralan kitle')}`))).sonuclar.length,
    });
    const acik = { liste: true, ayrinti: 200, dosyalar: [200, 200], arama: 1 };
    const kapali = { liste: false, ayrinti: 404, dosyalar: [404, 404], arama: 0 };
    assert.deepEqual(await durum('satis'), acik);
    const b = await tamam<A>(kimGorur('mudur', a, { kisitli: true, gorenRoller: [op] }));
    assert.deepEqual([await durum('satis'), await durum('operator')], [kapali, acik]);
    // Bir rol çıkarken başkasının girmesi de genişletmedir.
    for (const g of [{ kisitli: true, gorenRoller: [satis] }, { kisitli: true, gorenRoller: [op, satis] }, { kisitli: false, gorenRoller: [] }]) await ret(403, kimGorur('mudur', b, g), ILETILER.genisletme);
    assert.deepEqual(kitle(await kalite(a.belge.id)), { kisitli: true, gorenRoller: [op] });
    await tamam(kimGorur('yon', b, { kisitli: true, gorenRoller: [satis] }));
    assert.deepEqual([await durum('satis'), await durum('operator')], [acik, kapali]);
    // Hiç yayımlanmamış taslağı hazırlayan da genişletir.
    const t = await ac('kalite', { kisitli: true, gorenRoller: [] });
    assert.deepEqual(kitle(await tamam<A>(kimGorur('kalite', t, { kisitli: false, gorenRoller: [] }))), { kisitli: false, gorenRoller: [] });
  });

  test('CZ-53 seçenekler her belgeyi hep gören rolleri işaretler', async () => {
    const { roller } = await tamam<{ roller: { ad: string; hepGorur: boolean }[] }>(istek('kalite', 'GET', '/yonetim-belgeleri/secenekler'));
    assert.deepEqual(roller.filter((r) => r.hepGorur).map((r) => r.ad).toSorted((x, y) => x.localeCompare(y, 'tr')),
      ['Genel Müdür', 'Genel Müdür Yardımcısı', 'Kalite', 'Müdür', 'Planlama Müdürü', 'Satın Alma Müdürü', 'Üretim Müdürü']);
    // Hazırlamadan yalnız yayımlayan rol de her belgeyi görür.
    const id = await ozelRol('ORN-Yayımlayan');
    await sahip().sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [id, 'belge-merkezi.yonetim-yayimla']);
    const yeni = (await tamam<{ roller: { ad: string; hepGorur: boolean }[] }>(istek('kalite', 'GET', '/yonetim-belgeleri/secenekler'))).roller;
    assert.equal(yeni.find((r) => r.ad === 'ORN-Yayımlayan')?.hepGorur, true);
    await sahip().sorgu('DELETE FROM rol_islemi WHERE rol_id = $1', [id]);
    await sahip().sorgu('DELETE FROM rol WHERE id = $1', [id]);
  });

  test('CZ-55 tek belge kaydında yeni seçilen rol denetlenir; belgede zaten yazılı rol öteki bilginin kaydını durdurmaz', async () => {
    const op = rol.get('operator')!;
    const say = async () => (await vt().tek<{ n: number }>('SELECT count(*)::int AS n FROM belge_merkezi_yonetim_belgesi'))?.n;
    const once = await say();
    for (const olmayan of [999_999, rol.get('yonetici')!]) {
      const govde = { bilgi: bilgi({ kisitli: true, gorenRoller: [op, olmayan] }), ...await surumVerisi('kalite') };
      await ret(400, istek('kalite', 'POST', '/yonetim-belgeleri', govde), ILETILER.rolYok);
    }
    assert.equal(await say(), once);

    const kapanan = await ozelRol('ORN-Kapanan');
    const a = await ac('kalite', { kisitli: true, gorenRoller: [op, kapanan] });
    const kaydet = (b: A, ek: Partial<YonetimBilgisi>) => istek('kalite', 'POST', `/yonetim-belgeleri/${String(b.belge.id)}/bilgi`, {
      bilgi: { ...bilgi(), numara: b.belge.numara, ad: b.belge.ad, kisitli: true, gorenRoller: b.gorenRoller, ...ek }, surum: b.belge.surum });
    await ret(400, kaydet(a, { gorenRoller: [op, 999_999] }), ILETILER.rolYok);
    assert.deepEqual(kitle(await kalite(a.belge.id)), { kisitli: true, gorenRoller: [op, kapanan] });
    await sahip().sorgu('DELETE FROM rol WHERE id = $1', [kapanan]);
    const b = await tamam<A>(kaydet(a, { ad: 'ORN-Yeni ad' }));
    assert.deepEqual([b.belge.ad, kitle(b)], ['ORN-Yeni ad', { kisitli: true, gorenRoller: [op, kapanan] }]);
    await ret(400, kaydet(b, { gorenRoller: [op, kapanan, 999_999] }), ILETILER.rolYok);
    const c = await tamam<A>(kaydet(b, { gorenRoller: [op, rol.get('satis')!] }));
    assert.deepEqual(kitle(c).gorenRoller, [op, rol.get('satis')!]);
  });

  test('madde 7, 13 (Risk K2, K3, K6): aynı kimlikli çizim ve yönetim belgesi birbirine karışmaz; eski uçlar yönetim belgesini bulmaz', async () => {
    const a = await yayinda();
    const id = a.belge.id;
    const uclar: [('GET' | 'POST'), string, object?][] = [
      ['GET', ''], ['POST', '/guncelle', { ad: 'x', surum: 1 }], ['POST', '/arsivle', { surum: 1 }], ['POST', '/revizyon-ekle', { ozet: await yukle('planlama', 'ORN-c'), dosyaAdi: 'x.pdf', surum: 1 }],
      ['POST', '/sil', { surum: 1 }], ['POST', '/bag-ekle', { hedefModul: 'malzemeler', hedefId: 1, surum: 1 }], ['POST', `/revizyonlar/${String(a.surumler[0]!.id)}/yayinla`, { surum: 1 }],
      ['GET', `/revizyonlar/${String(a.surumler[0]!.id)}/dosya`],
    ];
    for (const [m, yol, g] of uclar) assert.equal((await istek('planlama', m, `/cizimler/${String(id)}${yol}`, g)).statusCode, 404, `${m} ${yol}`);
    await ret(400, istek('planlama', 'POST', '/cizimler', { ad: 'x', tur: 'prosedur', ozet: 'a'.repeat(64), dosyaAdi: 'x.pdf' }));

    // Çizim aynı kimlik ve aynı içerikle açılır.
    const ozet = await yukle('planlama', 'ORN-ortak');
    await yukle('kalite', 'ORN-ortak');
    const t = await ac('kalite', {}, { ozet });
    await sahip().sorgu(`SELECT setval(pg_get_serial_sequence('belge_merkezi_belge', 'id'), $1, false)`, [t.belge.id]);
    await sahip().sorgu(`SELECT setval(pg_get_serial_sequence('belge_merkezi_revizyon', 'id'), $1, false)`, [t.surumler[0]!.id]);
    const c = await tamam<{ id: number; ad: string; surum: number; revizyonlar: { id: number }[] }>(istek('planlama', 'POST', '/cizimler', { ad: 'ORN-Rapor', tur: 'rapor', ozet, dosyaAdi: 'ORN-rapor.pdf' }));
    assert.deepEqual([c.id, c.revizyonlar[0]?.id], [t.belge.id, t.surumler[0]!.id]);
    const cizimler = await tamam<{ satirlar: { ad: string }[] }>(istek('planlama', 'GET', '/cizimler?sayfa=1'));
    assert.deepEqual(cizimler.satirlar.map((s) => s.ad), ['ORN-Rapor']);
    // Çizimi gören operatör aynı içerikli taslak prosedürü açamaz; bir bağ kalkınca öteki dosya kalır.
    await ret(404, dosya('operator', t.belge.id, t.surumler[0]!.id));
    await tamam(komut('kalite', t, 'taslak-sil'));
    assert.equal((await istek('planlama', 'GET', `/cizimler/${String(c.id)}/revizyonlar/${String(c.revizyonlar[0]!.id)}/dosya`)).statusCode, 200);
    // Aynı dosya uyarısı yönetim belgesinin adını vermez.
    const yerler = await tamam<{ yerler: object[] }>(istek('planlama', 'GET', `/cizimler/ayni-dosya?ozet=${a.surumler[0]!.dosya!.ozet}`));
    assert.deepEqual(yerler.yerler, []);
  });

  test('madde 22: her belge görülen sürümüyle ayrı yayımlanır; arada değişen kalır', async () => {
    const [a, b] = [await gonder(await ac()), await gonder(await ac())];
    const degisen = await gonder(await tamam<A>(komut('kalite', a, 'geri-cek')));
    await ret(409, komut('gmy', a, 'yayimla', { gozdenGecirme: null }));
    await yayimla(b);
    assert.equal((await tamam<A>(oku('gmy', degisen.belge.id))).belge.durum, 'taslak');
  });

  test('gözden geçirme: günü geçen işaretlenir; yeni sürümde tarih yeniden verilir', async () => {
    const a = await tamam<A>(komut('gmy', await gonder(await ac()), 'yayimla', { gozdenGecirme: gunEkle(-1) }));
    assert.equal((await liste('kalite')).belgeler.find((b) => b.id === a.belge.id)?.gozdenGecirmeGecti, true);
    const sayac = async (k: Kisi) => tamam<Record<string, number>>(istek(k, 'GET', '/yonetim-belgeleri/menu-sayaclari'));
    assert.deepEqual([await sayac('kalite'), await sayac('operator')], [{ sablonlar: 1 }, {}]);
    const b = await yayimla(await gonder(await yeniSurum(a)));
    assert.equal(b.belge.gozdenGecirme, null);
    assert.deepEqual(await sayac('kalite'), {});
  });

  test('Telefon profili (4886): liste, sayı ve belge bilgileri okunur; dosya, yazma, seçenekler, formlar ve mevzuat kapalıdır; kısıtlı belge yine süzülür', async () => {
    const a = await tamam<A>(komut('gmy', await gonder(await ac()), 'yayimla', { gozdenGecirme: gunEkle(-2) }));
    const gizli = await yayinda({ kisitli: true, gorenRoller: [rol.get('satis')!] });
    await tamam(istek('kalite', 'POST', '/dis-kaynaklar', { bilgi: { ad: 'ORN-Yönetmelik', tur: 'yonetmelik', yayimlayan: 'ORN-Kurum', numara: null, baglanti: null, yayin: null, bolumler: [], aralikAy: 1 } }));
    await sahip().sorgu("UPDATE belge_merkezi_dis_kaynak SET olusturma = '2020-01-01'");
    const sayi = async () => (await tamam<Record<string, number>>(istek('kalite', 'GET', '/yonetim-belgeleri/menu-sayaclari'))).sablonlar ?? 0;
    const tamda = await sayi();
    await sahip().sorgu("UPDATE oturum_cihaz_ayari SET kayitsiz_profil = 'telefon'");
    try {
      assert.equal(await gorur('operator', a.belge.id), true);
      assert.equal(await gorur('operator', gizli.belge.id), false);
      assert.equal((await tamam<A>(oku('operator', a.belge.id))).belge.numara, a.belge.numara);
      await ret(404, oku('operator', gizli.belge.id), ILETILER.belgeYok);
      assert.equal(await sayi(), tamda - 1);
      const KAPALI = 'Bu işlem bu cihazda yapılamaz.';
      await ret(403, dosya('operator', a.belge.id, a.surumler[0]!.id), KAPALI);
      await ret(403, komut('gmy', a, 'yayimla', { gozdenGecirme: null }), KAPALI);
      await ret(403, istek('kalite', 'POST', `/yonetim-belgeleri/${String(a.belge.id)}/bilgi`, { bilgi: bilgi({ numara: a.belge.numara }), surum: a.belge.surum }), KAPALI);
      for (const yol of ['/yonetim-belgeleri/secenekler', '/formlar/sablonlar', '/formlar/kategoriler', '/dis-kaynaklar', '/cizimler?sayfa=1']) await ret(403, istek('kalite', 'GET', yol), KAPALI);
    } finally {
      await sahip().sorgu("UPDATE oturum_cihaz_ayari SET kayitsiz_profil = 'tam'");
    }
    assert.equal((await dosya('operator', a.belge.id, a.surumler[0]!.id)).statusCode, 200);
  });

  test('rol silme sorusu ve Denetim Kaydı belgeyi numarasıyla tanır', async () => {
    const { roluSecenBelgeSayisi, yonetimBelgesiEtiketleri, yonetimSurumuEtiketleri } = await import('../disari.ts');
    const a = await ac('kalite', { kisitli: true, gorenRoller: [rol.get('bakim')!] });
    assert.equal(await vt().tx((db) => roluSecenBelgeSayisi(db, rol.get('bakim')!)), 1);
    assert.deepEqual(await vt().tx((db) => yonetimBelgesiEtiketleri(db, [a.belge.id])), [{ id: a.belge.id, ad: a.belge.numara, ust: a.belge.id }]);
    const s = a.belge.acik!.surumId;
    assert.deepEqual(await vt().tx((db) => yonetimSurumuEtiketleri(db, [s])), [{ id: s, ad: `${a.belge.numara} Rev 00`, ust: a.belge.id }]);
  });

  // Son test: Genel Müdür Yardımcısı pasife alınır.
  test('madde 24: yayımlayabilen etkin kişi yoksa hazırlayana söylenir, hazırlama ve gönderme sürer', async () => {
    assert.equal((await liste('kalite')).yayimlayanVar, true);
    await sahip().sorgu('UPDATE kisi SET aktif = false WHERE id = $1', [kim.gmy]);
    assert.deepEqual([(await liste('kalite')).yayimlayanVar, (await liste('operator')).yayimlayanVar], [false, true]);
    const a = await gonder(await ac());
    assert.equal(a.belge.acik?.durum, 'onay-bekliyor');
  });
});
