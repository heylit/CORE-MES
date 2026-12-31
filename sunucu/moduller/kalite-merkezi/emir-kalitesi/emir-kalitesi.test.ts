import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { kmEmirKaliteListesi, kmEmirKalitesi, kmParcaOlcumleriCevabi } from '#paylasilan/sozlesme/kalite-merkezi-emir.ts';
import { kablola } from '../../../kablolama.ts';
import { uygulamaSecenekleri } from '../../../uygulama-secenekleri.ts';
import { kullaniciYukle, yoneticiOlustur } from '../../kisiler/disari.ts';
import { emirBaslat, emirSayim, uretimEmriAc } from '../../uretim-emirleri/disari.ts';
import type { IsEmriGirdisi } from '../../uretim-emirleri/disari.ts';
import { lotKarariYaz } from '../disari.ts';
import { STUDYO_ILETILER } from '../kurallar.ts';
import { lotOlcumBasi } from '../sorgular.ts';
import { adimdaOlcumVarMi } from './servis.ts';

// 5682: emrin kalite sayfası. OP 10 talaşlı (ilk parça ve her 5), OP 20 kalite istasyonu, OP 30 fason. Veri uydurmadır.
describe('üretim emrinin kalite sayfası (5682, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let kisi: Kullanici;
  let cerez = '';
  let [projeId, tipId, urunNo, resimsizUrun, rev, resimsizRev, firma, makineId, kaliteMakinesi, belge] = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  let balonlar: number[] = [];
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const ekle = async (sql: string, deger: unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, deger))!.id;
  const tx = <T>(f: (db: Db) => Promise<T>): Promise<T> => o().vt.tx(f);
  async function istek(yontem: 'GET' | 'POST', yol: string, govde?: object, kim = cerez) {
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: { cookie: kim, 'istek-kimligi': randomUUID() }, ...(govde === undefined ? {} : { payload: govde }) });
    return { durum: c.statusCode, metin: c.body, govde: () => c.json<unknown>() };
  }
  async function oku(yol: string): Promise<unknown> {
    const c = await istek('GET', yol);
    assert.equal(c.durum, 200, c.metin);
    return c.govde();
  }
  const YOL = '/kalite-merkezi/uretim-emirleri';
  const sayfa = async (id: number) => kmEmirKalitesi.parse(await oku(`${YOL}/${String(id)}`));
  const liste = async (sorgu = '') => kmEmirKaliteListesi.parse(await oku(`${YOL}${sorgu}`));
  const adim = (opNo: number, kaynak: IsEmriGirdisi['kaynak'], ek: Partial<IsEmriGirdisi> = {}): IsEmriGirdisi => ({
    sira: opNo / 10, opNo, ad: `Adım ${String(opNo)}`, operasyonTipiId: tipId, kaynak, ayarSuresiDk: '10', birimSureDk: '1',
    terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [], ...ek,
  });
  async function emirAc({ adet = 10, urun = urunNo, teslim = null as string | null } = {}): Promise<{ id: number; isler: number[] }> {
    const c = await tx((db) => uretimEmriAc(db, kisi, {
      malzemeNo: urun, adet, teslim, kaynakRotaRevizyonId: urun === urunNo ? rev : resimsizRev, projeId,
      isEmirleri: [adim(10, { tur: 'makine', id: makineId }), adim(20, { tur: 'makine', id: kaliteMakinesi }), adim(30, { tur: 'fason', id: firma }, { ayarSuresiDk: null, birimSureDk: null, terminGun: 2 })],
    }));
    return { id: c.uretimEmriId, isler: c.isEmriIdleri };
  }
  // Başlatma makineyi kapatır; her emrin kendi makinesi olsun diye yenisi açılır.
  async function baslat(e: { id: number; isler: number[] }, adet: number, sira = 0): Promise<void> {
    const m = await ekle("INSERT INTO makine (kod, ad, istasyon_id) SELECT 'EKM' || $1::int, 'ORN tezgah', istasyon_id FROM makine WHERE id = $2 RETURNING id", [e.id, sira === 0 ? makineId : kaliteMakinesi]);
    await tx((db) => emirBaslat(db, kisi, e.id, [m], undefined, e.isler[sira]));
    if (adet > 0) await tx((db) => emirSayim(db, kisi, e.id, { tur: 'saglam', adet }, { isEmriId: e.isler[0], ilkParca: 'gerekmez' }));
  }
  const olc = (e: { id: number }, isEmriId: number, sira: number | undefined, degerler: (string | null)[], parti?: number) => istek('POST', '/kalite-merkezi/studyo/olcumler/yaz', {
    uretimEmriId: e.id, isEmriId, ...(sira === undefined ? {} : { parcaSirasi: sira }), ...(parti === undefined ? {} : { parti }), olcumler: degerler.flatMap((deger, i) => (deger === null ? [] : [{ balonId: balonlar[i], deger }])),
  });
  async function olcOlur(...g: Parameters<typeof olc>): Promise<void> { const c = await olc(...g); assert.equal(c.durum, 200, c.metin); }
  async function bol(is: number, adetler: readonly number[]): Promise<void> {
    await o().sahip.sorgu(`INSERT INTO plan_yerlesimi (is_emri_id, makine_id, baslangic, bitis, yazan_kisi_id) VALUES ($1, $2, now(), now() + interval '1 hour', $3) ON CONFLICT (is_emri_id) DO NOTHING`, [is, makineId, kisi.id]);
    for (const [i, adet] of adetler.entries()) await o().sahip.sorgu(`INSERT INTO plan_yerlesim_parcasi (is_emri_id, parca_no, adet, makine_id, baslangic, bitis) VALUES ($1, $2, $3, $4, now(), now() + interval '1 hour')`, [is, i + 1, adet, makineId]);
  }
  const paket = (is: number, pay?: number) => `tmi-ie-${String(is)}${pay === undefined ? '' : `-p${String(pay)}`}`;
  const gonder = (is: number, pay?: number) => o().sahip.sorgu(`INSERT INTO arkon_belge (depo, kimlik, govde, surum, degistiren_id) VALUES ('pkgs', $1, $2, 1, $3)`,
    [paket(is, pay), JSON.stringify({ id: paket(is, pay), status: 'published', version: 1, publishedAt: 1764500000000 }), kisi.id]);
  const karar = (e: { id: number }, kimlik: string, kusur: number, N: number) => tx((db) => lotKarariYaz(db, kisi, {
    kaynak: 'arkon', kaynakAnahtari: `${kimlik}:${randomUUID()}`, uretimEmriId: e.id, parcaNo: `ORN-${kimlik}`, parcaAdi: null, N, ayar: null, bulunan: { Kritik: kusur, Majör: 0, Minör: 0 }, not: null,
  }));
  async function kart(sira: number): Promise<[number, number]> {
    const no = await ekle(`INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
      VALUES ($1, 'mamul', 'EKL-', $2, 'aktif', $3, $4, $4) RETURNING no AS id`, [`ekl-${String(sira)}`, sira, JSON.stringify({ id: `ekl-${String(sira)}`, com: { ad: `ORN mamul ${String(sira)}`, birim: 'adet' } }), kisi.id]);
    return [no, await ekle(`INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme)
      VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id`, [no, kisi.id])];
  }
  async function resimEkle(urun: number, ad: string): Promise<number> {
    const ozet = createHash('sha256').update(ad).digest('hex');
    await o().sahip.sorgu("INSERT INTO dosya (ozet, boyut, tur, ilk_yukleyen_id) VALUES ($1, 10, 'pdf', $2)", [ozet, kisi.id]);
    if (belge === 0) belge = await ekle("INSERT INTO belge_merkezi_belge (ad, tur, olusturan_id) VALUES ('ORN resim', 'teknik-resim', $1) RETURNING id", [kisi.id]);
    return ekle("INSERT INTO kalite_merkezi_resim (malzeme_no, tur, merkez_belge_id, ozet, ad, ekleyen_id, guncelleyen_id) VALUES ($1, 'resim', $2, $3, $4, $5, $5) RETURNING id", [urun, belge, ozet, ad, kisi.id]);
  }
  const balonEkle = (resim: number, no: number, kritik: boolean) =>
    ekle("INSERT INTO kalite_merkezi_balon (resim_id, no, nominal, alt, ust, kritik, guncelleyen_id) VALUES ($1, $2, 'Ø10', '9.95', '10.05', $3, $4) RETURNING id", [resim, no, kritik, kisi.id]);

  before(async () => {
    kablola();
    ortam = await testVeritabaniKur('km_emir_kalitesi');
    const { vt, ayar, sahip } = ortam;
    kisi = (await vt.tx(async (db) => kullaniciYukle(db, await yoneticiOlustur(db, { ad: 'ORN yönetici', kullaniciAdi: 'yonetici', parola: 'dogru-parola-1' }))))!;
    projeId = await ekle("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORN.EKL', 'ORN proje', $1) RETURNING id", [kisi.id]);
    tipId = await ekle("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('EKL', 'ORN tip', 'TAL') RETURNING id");
    firma = await ekle("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('ORN fasoncu', 'tedarikci', $1, true) RETURNING id", [kisi.id]);
    const merkez = await ekle("INSERT INTO is_merkezi (kod, ad) VALUES ('EKLM', 'ORN merkez') RETURNING id");
    const talasli = await ekle("INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) VALUES ('EKLI', 'ORN talaşlı', $1, 'talasli') RETURNING id", [merkez]);
    const kalite = await ekle("INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) VALUES ('EKLK', 'ORN kalite', $1, 'kalite') RETURNING id", [merkez]);
    makineId = await ekle("INSERT INTO makine (kod, ad, istasyon_id) VALUES ('EKLMK', 'ORN tezgah', $1) RETURNING id", [talasli]);
    kaliteMakinesi = await ekle("INSERT INTO makine (kod, ad, istasyon_id) VALUES ('EKLKK', 'ORN ölçüm masası', $1) RETURNING id", [kalite]);
    await sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) VALUES ($1, $2), ($1, $3)', [kisi.id, talasli, kalite]);
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('EKL-', 0)");
    [[urunNo, rev], [resimsizUrun, resimsizRev]] = [await kart(1), await kart(2)];
    const resim = await resimEkle(urunNo, 'ORN resim');
    balonlar = [await balonEkle(resim, 1, true), await balonEkle(resim, 2, false)];
    await sahip.sorgu('INSERT INTO kalite_merkezi_numune_plani (malzeme_no, op_no, kurallar, guncelleyen_id) VALUES ($1, 10, $2::jsonb, $3)', [urunNo, JSON.stringify([
      { kimlik: 'i', ne: 'ilk', kapi: true, kim: ['kalite'], balonlar: 'hepsi' }, { kimlik: 'h', ne: 'her', n: 5, kim: ['operator'], balonlar: 'kritik' },
    ]), kisi.id]);
    app = await uygulamaKur(uygulamaSecenekleri(vt, ayar));
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: 'dogru-parola-1' } });
    cerez = String(g.headers['set-cookie']).split(';')[0]!;
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test('yeni emir: her operasyonun ölçüsü, planı ve sırası okunur; başlamamış adım ölçüm beklemez ve ölçümü reddeder', async () => {
    const e = await emirAc({ teslim: '2027-01-15' });
    const s = await sayfa(e.id);
    assert.deepEqual([s.adet, s.termin, s.parcaAdi, s.olcu, s.kilit, s.resimler.map((r) => r.ad)], [10, '2027-01-15', 'ORN mamul 1', 2, null, ['ORN resim']]);
    assert.deepEqual(s.adimlar.map((a) => [a.opNo, a.tur, a.hal, a.plan?.kaynak ?? null, a.partiler.map((p) => [p.no, p.adet, p.numuneler.length, p.olculecek])]), [
      [10, 'uretim', 'sirada', 'parca', [[null, 10, 3, 0]]], [20, 'kalite', 'sirada', 'genel', [[null, 10, 10, 0]]], [30, 'fason', 'gkk', null, []],
    ]);
    assert.deepEqual(s.adimlar[0]!.partiler[0]!.numuneler.map((n) => [n.sira, s.adimlar[0]!.partiler[0]!.kumeler[n.kume]!.length]), [[1, 2], [5, 1], [10, 1]]);
    assert.equal(s.is.kod, 'uretim');
    const c = await olc(e, e.isler[0]!, 1, ['10']);
    assert.deepEqual([c.durum, (c.govde() as { mesaj: string }).mesaj], [400, STUDYO_ILETILER.olcumAdimBaslamadi]);
  });

  test('ölçüm: sayılan parça beklenir; bozuk parçayı sonraki iyi parça örtmez; aynı parça yeniden ölçülünce son değer geçer ve eskisi okunur', async () => {
    const e = await emirAc(), is = e.isler[0]!;
    await baslat(e, 6);
    const p = async () => { const a = (await sayfa(e.id)).adimlar[0]!; return [a.hal, a.halAdedi, a.sayilan, a.sirasiz, ...(['yapilan', 'sinirDisi', 'olculecek'] as const).map((k) => a.partiler[0]![k])]; };
    assert.deepEqual(await p(), ['olculecek', 2, 6, 0, 0, 0, 2]);
    await olcOlur(e, is, 1, ['10.30', '10']);
    await olcOlur(e, is, 5, ['10']);
    assert.deepEqual(await p(), ['suruyor', null, 6, 0, 2, 1, 0]);
    await olcOlur(e, is, 1, ['10.01']);
    assert.deepEqual(await p(), ['suruyor', null, 6, 0, 2, 0, 0]);
    const parca = kmParcaOlcumleriCevabi.parse(await oku(`${YOL}/${String(e.id)}/adimlar/${String(is)}/olcumler?sira=1`)).olcumler;
    assert.deepEqual(parca.map((x) => [balonlar.indexOf(x.balonId), Number(x.deger), x.uygun, x.kisi]), [[0, 10.01, true, 'ORN yönetici'], [0, 10.3, false, 'ORN yönetici'], [1, 10, true, 'ORN yönetici']]);
    await olcOlur(e, is, undefined, ['10']);
    assert.deepEqual(await p(), ['suruyor', null, 6, 1, 2, 0, 0], 'parçası yazılmamış ölçüm ayrı sayılır');
  });

  test('yanlış yazım diye düşürülen ölçü ölçülmemiş sayılır, altındaki eski değer geri gelmez', async () => {
    const e = await emirAc(), is = e.isler[0]!;
    await baslat(e, 1);
    await olcOlur(e, is, 1, ['10', '10']);
    await olcOlur(e, is, 1, ['10.30']);
    const son = await ekle('SELECT max(id)::int AS id FROM kalite_merkezi_olcum WHERE uretim_emri_id = $1', [e.id]);
    await o().sahip.sorgu("INSERT INTO kalite_merkezi_olcum_cevabi (olcum_id, cevap, kisi_id) VALUES ($1, 'yanlis-yazim', $2)", [son, kisi.id]);
    const a = (await sayfa(e.id)).adimlar[0]!;
    assert.deepEqual([a.partiler[0]!.numuneler[0]!.hal, a.halAdedi], ['eksik', 1]);
  });

  test('yanlış yazım diye düşürülen ölçüm lotlara bölmeyi durdurmaz, lotun ölçümünü başlatmış sayılmaz', async () => {
    const e = await emirAc(), is = e.isler[0]!;
    const olcum = (parti: number | null, zaman: string) => ekle(
      "INSERT INTO kalite_merkezi_olcum (balon_id, uretim_emri_id, deger, uygun, kaynak, kisi_id, is_emri_id, parti, parca_sirasi, zaman) VALUES ($1, $2, '10.3', false, 'kalite', $3, $4, $5, 1, $6) RETURNING id::int AS id",
      [balonlar[0], e.id, kisi.id, is, parti, zaman]);
    const dusur = (id: number) => o().sahip.sorgu("INSERT INTO kalite_merkezi_olcum_cevabi (olcum_id, cevap, kisi_id) VALUES ($1, 'yanlis-yazim', $2)", [id, kisi.id]);
    const hal = async () => [await tx((db) => adimdaOlcumVarMi(db, is)), Date.parse(await tx((db) => lotOlcumBasi(db, is, 7)) ?? '')];
    assert.deepEqual(await hal(), [false, NaN]);
    const lotsuz = await olcum(null, '2026-12-01T08:00:00Z');
    assert.deepEqual(await hal(), [true, NaN]);
    await dusur(lotsuz);
    assert.deepEqual(await hal(), [false, NaN]);
    const ilk = await olcum(7, '2026-12-01T09:00:00Z');
    await olcum(7, '2026-12-01T10:00:00Z');
    assert.deepEqual(await hal(), [true, Date.parse('2026-12-01T09:00:00Z')]);
    await dusur(ilk);
    assert.deepEqual(await hal(), [true, Date.parse('2026-12-01T10:00:00Z')]);
  });

  test('numunede yanlış yazım diye düşürülen ölçü yalnız kendi parçasını düşürür: öteki parçanın sınır dışı ölçüsü karara kalır', async () => {
    const e = await emirAc(), is = e.isler[0]!;
    await baslat(e, 2);
    const acilan = await istek('POST', '/kalite-merkezi/studyo/numuneler/iste', { uretimEmriId: e.id, opNo: 10, balonlar: [balonlar[0]], neden: 'ORN' });
    assert.equal(acilan.durum, 200, acilan.metin);
    const numuneId = (acilan.govde() as { numune: { id: number } }).numune.id;
    for (const [sira, deger] of [[1, '10.30'], [2, '10.40']] as const) {
      const c = await istek('POST', '/kalite-merkezi/studyo/olcumler/yaz', { uretimEmriId: e.id, isEmriId: is, numuneId, parcaSirasi: sira, olcumler: [{ balonId: balonlar[0], deger }] });
      assert.equal(c.durum, 200, c.metin);
    }
    const son = await ekle('SELECT max(id)::int AS id FROM kalite_merkezi_olcum WHERE numune_id = $1', [numuneId]);
    assert.equal((await istek('POST', `/kalite-merkezi/olcum-cevaplari/${String(son)}`, { cevap: 'yanlis-yazim' })).durum, 200);
    const { is: ozet, olculer } = await oku(`/kalite-merkezi/olcum-isleri/${String(numuneId)}`) as { is: { girilen: number; sinirDisi: number }; olculer: { son: { deger: string } | null }[] };
    assert.deepEqual([ozet.girilen, ozet.sinirDisi, olculer[0]?.son?.deger], [1, 1, '10.30']);
  });

  test('kalite adımı: terminale gitmemiş, kararsız ve kararlı lot; kararı verilen lotun parçasına ölçüm yazılmaz, sırasız ölçüm bugünkü gibi yazılır', async () => {
    const e = await emirAc({ adet: 2 }), is = e.isler[1]!;
    const lot = async () => { const s = (await liste(`?goster=acik&ara=${(await sayfa(e.id)).emirNo}`)).satirlar[0]!.lot; return [s.hal, s.kararli, s.toplam]; };
    assert.deepEqual(await lot(), ['gonderilmedi', 0, 1]);
    await gonder(is);
    assert.deepEqual(await lot(), ['verilmedi', 0, 1]);
    await baslat(e, 0, 1);
    assert.deepEqual([(await sayfa(e.id)).adimlar[1]!.hal, (await sayfa(e.id)).adimlar[1]!.halAdedi], ['olculecek', 2], 'küçük lotta her parça');
    await olcOlur(e, is, 1, ['10', '10']);
    await olcOlur(e, is, 2, ['10', '10']);
    assert.equal((await sayfa(e.id)).adimlar[1]!.hal, 'karar');
    await karar(e, paket(is), 1, 2);
    const a = (await sayfa(e.id)).adimlar[1]!;
    assert.deepEqual([a.hal, a.partiler[0]!.karar?.sonuc, a.partiler[0]!.karar?.kisi], ['ret', 'Ret', 'ORN yönetici']);
    assert.deepEqual(await lot(), ['ret', 1, 1]);
    const c = await olc(e, is, 1, ['10.01']);
    assert.deepEqual([c.durum, (c.govde() as { mesaj: string }).mesaj], [409, STUDYO_ILETILER.olcumLotKararli]);
    assert.equal((await olc(e, is, undefined, ['10.01'])).durum, 200);
  });

  test('reddedilen lot ayıklanınca kalan adet yeniden ölçülür: eski ölçüm rette kalır, yenisi yeni karara sayılır; kabulden sonra ölçüm kapanır', async () => {
    const e = await emirAc(), is = e.isler[1]!;
    await gonder(is);
    await baslat(e, 10);
    await tx((db) => emirBaslat(db, kisi, e.id, [kaliteMakinesi], undefined, is));
    await olcOlur(e, is, 1, ['10.30', '10']);
    const satir = async () => (await sayfa(e.id)).adimlar[1]!.partiler[0]!;
    assert.deepEqual([(await satir()).sinirDisi, (await satir()).yeniden], [1, null]);
    const sonuc = async (k: { no: string; karar: string }) => o().sahip.sorgu(`INSERT INTO arkon_belge (depo, kimlik, govde, surum, degistiren_id) VALUES ('results', $1, $2, 1, $3)
      ON CONFLICT (depo, kimlik) DO UPDATE SET govde = EXCLUDED.govde`, [paket(is), JSON.stringify({ id: paket(is), lotKarari: { kayit: k } }), kisi.id]);
    const ret = await karar(e, paket(is), 1, 10);
    // Terminal kararı daha göstermiyorsa lot yeniden sunulmuş değildir.
    assert.equal((await satir()).yeniden, null);
    assert.equal((await olc(e, is, 2, ['10', '10'])).durum, 409);
    await sonuc(ret);
    await o().sahip.sorgu("INSERT INTO uretim_sayimi (emir_id, is_emri_id, istasyon_id, tur, adet, kisi_id) SELECT $1, $2, istasyon_id, 'red', 2, $3 FROM makine WHERE id = $4", [e.id, is, kisi.id, kaliteMakinesi]);
    const y = (await satir()).yeniden!;
    assert.deepEqual([y.onceki, y.adet, y.yapilan, y.sinirDisi, y.siniflar!.map((s) => s.bulunan)], [ret.no, 8, 0, 0, y.siniflar!.map(() => 0)]);
    assert.ok(y.numuneler.every((n) => n.sira <= 8 && n.hal === 'bos'), JSON.stringify(y.numuneler));
    assert.equal((await olc(e, is, 9, ['10', '10'])).durum, 409, 'ayıklanan lotta 9. parça yok');
    await olcOlur(e, is, 1, ['10', '10']);
    const s = await satir();
    assert.deepEqual([s.karar?.sonuc, s.yapilan, s.sinirDisi, s.yeniden!.yapilan, s.yeniden!.sinirDisi], ['Ret', 1, 1, 1, 0]);
    const olcumleri = async (ek: string) => kmParcaOlcumleriCevabi.parse(await oku(`${YOL}/${String(e.id)}/adimlar/${String(is)}/olcumler?sira=1${ek}`)).olcumler.map((x) => Number(x.deger));
    assert.deepEqual([await olcumleri(''), await olcumleri('&yeniden=1')], [[10.3, 10], [10, 10]]);

    const kabul = await tx((db) => lotKarariYaz(db, kisi, {
      kaynak: 'arkon', kaynakAnahtari: `${paket(is)}:${randomUUID()}`, uretimEmriId: e.id, parcaNo: `ORN-${paket(is)}`, parcaAdi: null, N: 8, ayar: null, bulunan: { Kritik: 0, Majör: 0, Minör: 0 }, not: null, yenidenSunum: true,
    }));
    await sonuc(kabul);
    const son = await satir();
    assert.deepEqual([son.karar?.no, son.karar?.sonuc, son.yapilan, son.sinirDisi, son.yeniden], [kabul.no, 'Kabul', 1, 0, null]);
    assert.ok(son.numuneler.every((n) => n.sira <= 8), 'numune sunulan adettendir');
    assert.equal((await olc(e, is, 2, ['10', '10'])).durum, 409);
  });

  test('makineler arasında bölünmüş adım: her partinin kendi adedi, sayımı, ölçümü ve kararı vardır', async () => {
    const e = await emirAc(), is = e.isler[0]!, kalite = e.isler[1]!;
    await baslat(e, 0);
    for (const id of [is, kalite]) {
      await o().sahip.sorgu(`INSERT INTO plan_yerlesimi (is_emri_id, makine_id, baslangic, bitis, yazan_kisi_id) VALUES ($1, $2, now(), now() + interval '1 hour', $3)
        ON CONFLICT (is_emri_id) DO NOTHING`, [id, makineId, kisi.id]);
      await o().sahip.sorgu(`INSERT INTO plan_yerlesim_parcasi (is_emri_id, parca_no, adet, makine_id, baslangic, bitis)
        SELECT $1, n, 5, $2, now(), now() + interval '1 hour' FROM generate_series(1, 2) n`, [id, makineId]);
    }
    await o().sahip.sorgu(`INSERT INTO arkon_kayit (tur, cid, zaman, makine, paket_id, govde, kisi_id)
      SELECT 'counts', gen_random_uuid()::text, now(), 'EKLI', $1, jsonb_build_object('kind', k, 'delta', d), $2 FROM (VALUES ('good', 5), ('scrap', 1), ('good', -1)) x(k, d)`, [paket(is, 2), kisi.id]);
    await olcOlur(e, is, 1, ['10.30', '10'], 1);
    await olcOlur(e, is, 1, ['10', '10'], 2);
    const a = (await sayfa(e.id)).adimlar[0]!;
    assert.deepEqual(a.partiler.map((p) => [p.no, p.adet, p.sayilan, p.numuneler.map((n) => n.sira), p.yapilan, p.sinirDisi, p.olculecek]), [[1, 5, 0, [1, 5], 1, 1, 0], [2, 5, 5, [1, 5], 1, 0, 1]]);
    await karar(e, paket(kalite, 2), 0, 5);
    const k = (await sayfa(e.id)).adimlar[1]!;
    assert.deepEqual(k.partiler.map((p) => [p.no, p.karar?.sonuc ?? null]), [[1, null], [2, 'Kabul']]);
    const parca = async (parti: string) => kmParcaOlcumleriCevabi.parse(await oku(`${YOL}/${String(e.id)}/adimlar/${String(is)}/olcumler?sira=1${parti}`)).olcumler.length;
    assert.deepEqual([await parca('&parti=1'), await parca('')], [2, 0]);
  });

  const bekleyenSay = (e: { id: number; isler: number[] }, adet = 1) => tx((db) => emirSayim(db, kisi, e.id, { tur: 'saglam', adet }, { isEmriId: e.isler[0], kararBekliyor: true }));
  async function ilkParca(e: { id: number; isler: number[] }) {
    const { olculer, sonOlcumId } = await oku(`/kalite-merkezi/ilk-parca/${String(e.id)}/olculer?isEmriId=${String(e.isler[0])}`) as { olculer: { son: { deger: string } | null }[]; sonOlcumId: number | null };
    return { degerler: olculer.map((x) => (x.son === null ? null : Number(x.son.deger))), karar: () => istek('POST', `/kalite-merkezi/ilk-parca/${String(e.id)}/karar`, { karar: 'onay', isEmriId: e.isler[0], sonOlcumId }) };
  }
  const defter = async (e: { id: number }) => (await o().sahip.sorgu<{ durum: string }>('SELECT olcu_durumu AS durum FROM kalite_merkezi_ilk_parca_karari WHERE uretim_emri_id = $1 ORDER BY id', [e.id])).map((x) => x.durum);
  async function numuneOlc(e: { id: number; isler: number[] }): Promise<void> {
    const c = await istek('POST', '/kalite-merkezi/studyo/numuneler/iste', { uretimEmriId: e.id, opNo: 10, balonlar, neden: 'ORN' });
    assert.equal(c.durum, 200, c.metin);
    const y = await istek('POST', '/kalite-merkezi/studyo/olcumler/yaz', {
      uretimEmriId: e.id, isEmriId: e.isler[0], numuneId: (c.govde() as { numune: { id: number } }).numune.id, olcumler: balonlar.map((balonId) => ({ balonId, deger: '10' })),
    });
    assert.equal(y.durum, 200, y.metin);
  }

  test('yeniden ilk parça: önceki parçanın bozuk ölçüsü onaya yapışmaz, iyi ölçüsü yeni parçayı ölçülmüş göstermez', async () => {
    const e = await emirAc(), is = e.isler[0]!;
    await baslat(e, 0);
    await bekleyenSay(e);
    await olcOlur(e, is, 1, ['10', '10']);
    assert.equal((await (await ilkParca(e)).karar()).durum, 200);
    await tx((db) => emirSayim(db, kisi, e.id, { tur: 'saglam', adet: 4 }, { isEmriId: is, ilkParca: 'gerekmez' }));
    await olcOlur(e, is, 4, ['10', '10']);
    await olcOlur(e, is, 5, ['10.30']);
    await bekleyenSay(e);
    const olculmemis = await ilkParca(e);
    assert.deepEqual(olculmemis.degerler, [null, null]);
    const c = await olculmemis.karar();
    assert.deepEqual([c.durum, (c.govde() as { mesaj: string }).mesaj], [400, '0/2 ölçü girildi: onay için gerekçe yazın.']);
    await numuneOlc(e);
    const son = await (await ilkParca(e)).karar();
    assert.equal(son.durum, 200, son.metin);
    assert.deepEqual(await defter(e), ['tam', 'tam']);
  });

  test('karar bekleyen kümede bozuk parça, yanındaki iyi parçayla örtülmez; bekleyenden sonra sayılan hurda bekleyenin sırasını kaydırmaz', async () => {
    const e = await emirAc(), is = e.isler[0]!, neden = await ekle("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('EKLH', 'ORN neden', 90) RETURNING id");
    await baslat(e, 3);
    await bekleyenSay(e, 2);
    await tx((db) => emirSayim(db, kisi, e.id, { tur: 'hurda', adet: 1, hurdaNedeniId: neden }, { isEmriId: is }));
    await olcOlur(e, is, 3, ['10.40', '10']);
    await olcOlur(e, is, 4, ['10.30', '10']);
    await olcOlur(e, is, 5, ['10', '10']);
    const p = await ilkParca(e), c = await p.karar();
    assert.deepEqual(p.degerler, [10.3, 10]);
    assert.deepEqual([c.durum, (c.govde() as { mesaj: string }).mesaj], [400, '2/2 ölçü girildi, 1 ölçü sınır dışı: onay için gerekçe yazın.']);
  });

  test('bölünmüş adımda ilk parça: öteki partinin ve partinin kararlı parçasının ölçüsü sayılmaz, bekleyen parçanınki sayılır', async () => {
    const e = await emirAc(), is = e.isler[0]!;
    await baslat(e, 2);
    await bekleyenSay(e);
    const sayan = (await o().sahip.tek<{ id: number }>('SELECT makine_id AS id FROM uretim_sayimi WHERE is_emri_id = $1 LIMIT 1', [is]))!.id;
    await o().sahip.sorgu(`INSERT INTO plan_yerlesimi (is_emri_id, makine_id, baslangic, bitis, yazan_kisi_id) VALUES ($1, $2, now(), now() + interval '1 hour', $3) ON CONFLICT (is_emri_id) DO NOTHING`, [is, sayan, kisi.id]);
    for (const [no, m] of [[1, sayan], [2, makineId]]) await o().sahip.sorgu(`INSERT INTO plan_yerlesim_parcasi (is_emri_id, parca_no, adet, makine_id, baslangic, bitis) VALUES ($1, $2, 5, $3, now(), now() + interval '1 hour')`, [is, no, m]);
    await o().sahip.sorgu(`INSERT INTO arkon_kayit (tur, cid, zaman, makine, paket_id, govde, kisi_id)
      SELECT 'counts', gen_random_uuid()::text, now(), 'EKLI', p, jsonb_build_object('kind', 'good', 'delta', 3), $3 FROM unnest(ARRAY[$1, $2]) p`, [paket(is, 1), paket(is, 2), kisi.id]);
    await olcOlur(e, is, 3, ['10.50', '10'], 2);
    await olcOlur(e, is, 2, ['10.40', '10'], 1);
    assert.deepEqual((await ilkParca(e)).degerler, [null, null]);
    await olcOlur(e, is, 3, ['10.01', '10'], 1);
    const p = await ilkParca(e);
    assert.deepEqual(p.degerler, [10.01, 10]);
    assert.equal((await p.karar()).durum, 200);
  });

  test('sırası yazılı ölçüm işin o anki partisine ve adedine yazılır; yeniden bölünen işin eski partisine 409, ölçüm eklenmez', async () => {
    const e = await emirAc({ adet: 5 }), is = e.isler[0]!;
    await baslat(e, 2);
    const reddedilir = async (...g: Parameters<typeof olc>): Promise<void> => { const c = await olc(...g); assert.deepEqual([c.durum, (c.govde() as { mesaj: string }).mesaj], [409, STUDYO_ILETILER.olcumYeriYok]); };
    await reddedilir(e, is, 6, ['10']);
    await reddedilir(e, is, 1, ['10'], 1);
    await olcOlur(e, is, 5, ['10']);
    await bol(is, [3, 2]);
    await reddedilir(e, is, 1, ['10']);
    await reddedilir(e, is, 3, ['10'], 2);
    await reddedilir(e, is, 1, ['10'], 3);
    await olcOlur(e, is, 3, ['10'], 1);
    assert.equal((await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM kalite_merkezi_olcum WHERE uretim_emri_id = $1', [e.id]))!.n, 2);
  });

  test('bölünmüş adımda partisi bilinmeyen sayım: sürerken adedi söylenir, bitince ölçülmemiş parça sessiz kalmaz', async () => {
    const e = await emirAc(), is = e.isler[0]!;
    await baslat(e, 10);
    await bol(is, [5, 5]);
    await olcOlur(e, is, 1, ['10', '10'], 1);
    const s = async () => { const x = await sayfa(e.id), a = x.adimlar[0]!; return [x.is.kod, x.is.adet, a.partisiz, a.partiler.map((p) => p.olculecek)]; };
    assert.deepEqual(await s(), ['olculecek', 1, 10, [0, 1]]);
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = coalesce(baslama, now()), bitis = now(), saglam_adet = 10 WHERE id = $1", [is]);
    assert.deepEqual(await s(), ['olculmedi', 3, 10, [1, 2]]);
  });

  test('iptal edilmiş adım tabloya ve sayaca girmez; partilere dağıtılmış emrin sayfası kilitlidir', async () => {
    const e = await emirAc(), once = (await liste(`?goster=acik&ara=${(await sayfa(e.id)).emirNo}`)).satirlar[0]!;
    await o().sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'iptal', baslama = now(), bitis = now() WHERE id = $1", [e.isler[1]]);
    const s = await sayfa(e.id), satir = (await liste(`?goster=acik&ara=${s.emirNo}`)).satirlar[0]!;
    assert.deepEqual([s.adimlar.map((a) => a.opNo), once.olculen, satir.olculen, satir.lot.hal, s.kilit], [[10, 30], 2, 1, 'adim-yok', null]);
    await o().sahip.sorgu('UPDATE uretim_emri SET ust_kayit = true WHERE id = $1', [e.id]);
    assert.equal((await sayfa(e.id)).kilit, 'partilerde');
  });

  test('kabulü durdurulmuş parçanın kontrol lotu "durduruldu" der ve numune istemez', async () => {
    const [urun, r] = await kart(4);
    await balonEkle(await resimEkle(urun, 'ORN durdurulan'), 1, true);
    const c = await tx((db) => uretimEmriAc(db, kisi, { malzemeNo: urun, adet: 500, teslim: null, kaynakRotaRevizyonId: r, projeId, isEmirleri: [adim(20, { tur: 'makine', id: kaliteMakinesi }, { sira: 1 })] }));
    const parcaNo = (await sayfa(c.uretimEmriId)).parcaNo!;
    assert.notEqual((await sayfa(c.uretimEmriId)).adimlar[0]!.hal, 'durduruldu');
    for (let i = 0; i < 7; i += 1) await tx((db) => lotKarariYaz(db, kisi, { kaynak: 'arkon', kaynakAnahtari: `ekl-dur:${String(i)}`, uretimEmriId: c.uretimEmriId, parcaNo, parcaAdi: null, N: 500, ayar: null, bulunan: { Kritik: null, Majör: 50, Minör: null }, not: null }));
    const s = await sayfa(c.uretimEmriId), a = s.adimlar[0]!;
    assert.deepEqual([a.hal, a.partiler[0]!.numuneler, s.is.kod], ['durduruldu', [], 'durduruldu']);
  });

  test('deneme işaretli emir listede ve sayılarda görünmez, bağlantısı açılır', async () => {
    const e = await emirAc(), no = (await sayfa(e.id)).emirNo, once = (await liste('?goster=acik')).sayilar.acik;
    assert.equal((await liste(`?goster=acik&ara=${no}`)).toplam, 1);
    await o().sahip.sorgu("INSERT INTO ayarlar_deneme_isareti (tur, kimlik, isaretleyen_id) VALUES ('uretim_emri', $1, $2)", [String(e.id), kisi.id]);
    assert.deepEqual([(await liste(`?goster=acik&ara=${no}`)).toplam, (await liste('?goster=acik')).sayilar.acik, (await sayfa(e.id)).id], [0, once - 1, e.id]);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'bitti', baslama = now(), bitis = now(), saglam_adet = 10 WHERE id = $1", [e.id]);
    assert.equal((await liste(`?goster=biten&ara=${no}`)).toplam, 0);
  });

  test('yeni resim revizyonu: eski ölçülerle ölçülmüş parça sayaca girmez, adedi ayrı söylenir', async () => {
    const [urun, r] = await kart(3);
    const eski = await resimEkle(urun, 'ORN eski'), eskiBalon = await balonEkle(eski, 1, true);
    const c = await tx((db) => uretimEmriAc(db, kisi, { malzemeNo: urun, adet: 3, teslim: null, kaynakRotaRevizyonId: r, projeId, isEmirleri: [adim(10, { tur: 'makine', id: makineId })] }));
    const e = { id: c.uretimEmriId, isler: c.isEmriIdleri };
    await baslat(e, 1);
    const yaz = await istek('POST', '/kalite-merkezi/studyo/olcumler/yaz', { uretimEmriId: e.id, isEmriId: e.isler[0], parcaSirasi: 1, olcumler: [{ balonId: eskiBalon, deger: '10' }] });
    assert.equal(yaz.durum, 200, yaz.metin);
    await balonEkle(await resimEkle(urun, 'ORN yeni'), 1, true);
    const a = (await sayfa(e.id)).adimlar[0]!;
    assert.deepEqual([a.eskiRevizyon, a.balonlar.length, a.partiler[0]!.yapilan], [1, 1, 0]);
  });

  test('liste: işi olan, planı eksik ve bütün emirler; termine göre sıra, arama, sayfa ve biten', async () => {
    const resimsiz = await emirAc({ urun: resimsizUrun, teslim: '2026-01-02' }), planli = await emirAc({ teslim: '2026-01-01' }), biten = await emirAc();
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'bitti', baslama = now(), bitis = now(), saglam_adet = 10 WHERE id = $1", [biten.id]);
    const l = async (s: string) => (await liste(s)).satirlar.map((x) => x.id);
    const hepsi = await liste('?goster=acik');
    assert.deepEqual(hepsi.satirlar.slice(0, 2).map((x) => [x.id, x.is.kod, x.planli, x.olculen]), [[planli.id, 'uretim', 2, 2], [resimsiz.id, 'olcu-yok', 0, 2]]);
    assert.deepEqual([(await l('?goster=plan'))[0], (await l('?goster=plan')).includes(planli.id), (await l('')).includes(planli.id), (await l('')).includes(resimsiz.id), (await l('?goster=acik')).includes(biten.id)], [resimsiz.id, false, false, true, false]);
    assert.deepEqual([hepsi.sayilar.acik, hepsi.sayilar.plan, hepsi.sayilar.is], [hepsi.toplam, (await liste('?goster=plan')).toplam, (await liste('')).toplam]);
    assert.deepEqual([await l('?goster=acik&ara=orn%20MAMUL%202'), await l('?goster=biten'), (await l('?goster=acik&sayfaBoyu=1&sayfa=2'))], [[resimsiz.id], [biten.id], [resimsiz.id]]);
    const s = await sayfa(biten.id);
    assert.equal(s.kilit, null, 'bitmiş ama kapanmamış emre ölçüm yazılır');
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', baslama = NULL, bitis = NULL, saglam_adet = NULL, iptal = now() WHERE id = $1", [biten.id]);
    assert.equal((await sayfa(biten.id)).kilit, 'iptal');
  });

  test('veritabanı: parça sırası 1 ve üstüdür; parti yalnız adımı yazılı ölçümde olur', async () => {
    const e = await emirAc();
    const yaz = (sira: number | null, parti: number | null, is: number | null) => o().sahip.sorgu(
      `INSERT INTO kalite_merkezi_olcum (balon_id, uretim_emri_id, deger, uygun, kaynak, kisi_id, is_emri_id, parca_sirasi, parti) VALUES ($1, $2, '10', true, 'kalite', $3, $4, $5, $6)`, [balonlar[0], e.id, kisi.id, is, sira, parti]);
    const kisit = { code: '23514' };
    await assert.rejects(yaz(0, null, e.isler[0]!), kisit);
    await assert.rejects(yaz(1, 0, e.isler[0]!), kisit);
    await assert.rejects(yaz(1, 1, null), kisit);
    await yaz(1, 1, e.isler[0]!);
    await yaz(null, null, null);
  });

  test('yetki: okuma işlemi olmayan 403, olmayan emir 404, başka emrin adımı 404', async () => {
    const [a, b] = [await emirAc(), await emirAc()];
    assert.equal((await istek('GET', YOL, undefined, '')).durum, 401);
    assert.equal((await istek('GET', `${YOL}/2000000`)).durum, 404);
    assert.equal((await istek('GET', `${YOL}/${String(a.id)}/adimlar/${String(b.isler[0])}/olcumler?sira=1`)).durum, 404);
    const rol = await ekle("INSERT INTO rol (kod, ad) VALUES ('ekl_yetkisiz', 'ORN yetkisiz') RETURNING id");
    await tx(async (db) => { await yoneticiOlustur(db, { ad: 'ORN yetkisiz', kullaniciAdi: 'yetkisiz', parola: 'dogru-parola-1' }); });
    await o().sahip.sorgu('INSERT INTO kisi_rolu (kisi_id, rol_id) SELECT max(id), $1 FROM kisi', [rol]);
    await o().sahip.sorgu('DELETE FROM kisi_rolu WHERE kisi_id = (SELECT max(id) FROM kisi) AND rol_id <> $1', [rol]);
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yetkisiz', parola: 'dogru-parola-1' } });
    assert.equal((await istek('GET', YOL, undefined, String(g.headers['set-cookie']).split(';')[0]!)).durum, 403);
  });
});
