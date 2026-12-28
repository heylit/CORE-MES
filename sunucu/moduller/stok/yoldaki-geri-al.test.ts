import assert from 'node:assert/strict';
import { beforeEach, describe, test } from 'node:test';
import type { KaliteDurumu, TeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import { randomUUID } from 'node:crypto';
import type { Teslim } from './karar-eksisi-ortak.test.ts';
import { yoldakiLotsuzOrtami } from './yoldaki-lotsuz-ortak.test.ts';

// Yoldaki teslime ayrılan parçayı yerine getiren hareket geri alınmaz ve düzeltmeyle küçülmez; yoksa teslim alınamaz. Veriler uydurmadır.
describe('stok: yoldaki parçanın geri alınması (gerçek PostgreSQL)', { timeout: 480_000 }, () => {
  const { al, basla, emirAc, gonder, isEmriNo, istek, kur, o, olur, op10, say, statu, yer, yola, yeniFreze } = yoldakiLotsuzOrtami('stok_yoldaki_geri_al');
  interface C { mesaj?: string; kod?: string; hareketIdler?: number[] }
  let sira = 0;
  beforeEach(async () => {
    await yeniFreze();
    await o().sahip.sorgu('UPDATE recete_rota_statu SET malzeme_no = (SELECT stok_kodu FROM malzeme_katalog_karti WHERE no = $1) WHERE id = ANY($2)', [yer.hm, [statu.get(10), statu.get(20)]]);
  });
  const yap = async (yol: string, govde: object = {}): Promise<[number, string | undefined, number[]]> => {
    const r = await istek<C>('yonetici', 'POST', `/stok${yol}`, govde);
    return [r.durum, r.govde.mesaj, r.govde.hareketIdler ?? []];
  };
  const yazilan = async (yol: string, govde: object): Promise<number> => (await olur(istek<C>('yonetici', 'POST', `/stok${yol}`, govde))).hareketIdler!.at(-1)!;
  const yerAc = async (tur = 'ara_alan'): Promise<number> => (await o().sahip.tek<{ id: number }>(
    "INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'YG-' || $1::int, $2 FROM stok_depo WHERE kod = 'ANA' RETURNING id", [sira += 1, tur]))!.id;
  const kod = async (konumId: number): Promise<string> => (await o().sahip.tek<{ k: string }>('SELECT kod AS k FROM stok_konum WHERE id = $1', [konumId]))!.k;
  // Mal kabulle tek lot girer.
  const girsin = async (konumId: number, miktar: number) => {
    const b = (await olur(istek<{ belge: { id: number } }>('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: yer.hm, miktar: String(miktar), konumId }] }))).belge.id;
    return { belge: b, parti: (await o().sahip.tek<{ p: number }>('SELECT parti_id AS p FROM stok_mal_kabul_satiri WHERE mal_kabul_id = $1', [b]))!.p };
  };
  const tasi = (kaynakKonumId: number, hedefKonumId: number, partiId: number, miktar: number) =>
    yazilan('/tasima', { malzemeId: yer.hm, kaynakKonumId, hedefKonumId, partiId, miktar: String(miktar), aciklama: null });
  const yolaCikar = async (konumId: number, partiId: number | null, miktar: number, g: { statuId?: number | null; kaliteDurumu?: KaliteDurumu; hedef?: object } = {}): Promise<Teslim> => (await olur(istek<TeslimCevabi>('yonetici', 'POST', '/stok/teslimler/gonder',
    { malzemeId: yer.hm, partiId, statuId: null, miktar: String(miktar), not: null, kaynakKimligi: randomUUID(), kaynak: { konumId }, hedef: { konumId: yer.depo.konum }, ...g }))).teslim;
  const stok = async (konumId: number): Promise<number> => (await o().sahip.tek<{ m: number }>('SELECT COALESCE(sum(miktar), 0)::float8 AS m FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2', [yer.hm, konumId]))!.m;
  const defter = async (): Promise<number> => (await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi WHERE malzeme_id = $1', [yer.hm]))!.n;
  const engel = async (konumId: number, serbest: number, yolda: number): Promise<string> =>
    `${await kod(konumId)} yerinde ${serbest} serbest var (${yolda} yolda); fazlası yoldaki teslime ayrılmış; önce teslim alınsın ya da teslimi iptal edin.`;
  // Reddedilen işlem hiçbir şey yazmaz.
  const reddedilir = async (yol: string, govde: object, mesaj: string): Promise<void> => {
    const once = await defter();
    assert.deepEqual((await yap(yol, govde)).slice(0, 2), [409, mesaj]);
    assert.equal(await defter(), once);
  };
  const gecer = async (yol: string, govde: object = {}): Promise<number[]> => { const [d, m, i] = await yap(yol, govde); assert.equal(d, 200, m); return i; };
  const alinir = async (t: Teslim, miktar: number): Promise<void> => { const r = await al(t, miktar); assert.equal(r.durum, 200, r.govde.mesaj); };
  const iptal = (t: Teslim) => gecer(`/teslimler/${String(t.id)}/iptal-et`, { surum: t.surum });
  const duzelt = (id: number): string => `/hareketler/${String(id)}/akis-duzelt`;
  const neden = 'ORN yanlış';
  const teslimHareketi = async (t: Teslim): Promise<number> => (await o().sahip.tek<{ h: number }>('SELECT hareket_id AS h FROM stok_teslim WHERE id = $1', [t.id]))!.h;
  // A'da 10'luk lot; istenen kadarı B'ye taşınır.
  const ikiYer = async (tasinan: number) => {
    const [a, b] = [await yerAc(), await yerAc()];
    const { parti } = await girsin(a, 10);
    return { a, b, parti, h: tasinan === 0 ? 0 : await tasi(a, b, parti, tasinan) };
  };

  test('taşıma, 10 un 6 sı yolda: geri alınmaz, eksi onayı da açmaz; teslim iptal edilince alınır', async () => {
    const { a, b, parti, h } = await ikiYer(10);
    const t = await yolaCikar(b, parti, 6);
    const mesaj = await engel(b, 4, 6);
    await reddedilir(`/hareketler/${String(h)}/geri-al`, {}, mesaj);
    await reddedilir(`/hareketler/${String(h)}/geri-al`, { eksiOnay: true }, mesaj);
    await reddedilir(duzelt(h), { eylem: 'geri_al', neden }, mesaj);
    await iptal(t);
    await gecer(`/hareketler/${String(h)}/geri-al`);
    assert.deepEqual([await stok(a), await stok(b)], [10, 0]);
  });
  test('statü değişimi: 10 un 6 sı yolda geri alınmaz, teslim alınır; sonra bugünkü yetersiz stok kuralı', async () => {
    const a = await yerAc();
    const { parti } = await girsin(a, 10);
    const h = await yazilan('/statu-degistir', { malzemeId: yer.hm, konumId: a, partiId: parti, kaynakStatuId: null, hedefStatuId: statu.get(10), miktar: '10' });
    const t = await yolaCikar(a, parti, 6, { statuId: statu.get(10)! });
    await reddedilir(`/hareketler/${String(h)}/geri-al`, {}, await engel(a, 4, 6));
    await alinir(t, 6);
    const r = await istek<C>('yonetici', 'POST', `/stok/hareketler/${String(h)}/geri-al`, {});
    assert.deepEqual([r.durum, r.govde.kod], [409, 'ONAY_GEREKLI']);
  });
  test('yerinde yoldakinden fazlası olan geri alınır: 10 un 4 ü yolda, 6 lık hareket', async () => {
    const { a, b, parti, h } = await ikiYer(4);
    const h2 = await tasi(yer.depo.konum, b, (await girsin(yer.depo.konum, 1)).parti, 1);
    const h3 = await tasi(a, b, parti, 6);
    const t = await yolaCikar(b, parti, 4);
    await gecer(`/hareketler/${String(h3)}/geri-al`);
    await reddedilir(`/hareketler/${String(h)}/geri-al`, {}, await engel(b, 0, 4));
    // Başka lotun hareketi yoldakine bakmaz.
    await gecer(`/hareketler/${String(h2)}/geri-al`);
    await alinir(t, 4);
  });
  test('toplu geri alma: biri takılırsa hiçbiri yazılmaz; gidip gelen birlikte geçer, yalnız gelen reddedilir', async () => {
    const x = await ikiYer(10);
    const y = await ikiYer(10);
    await yolaCikar(x.b, x.parti, 6);
    await reddedilir('/hareketler/geri-al', { hareketIdler: [x.h, y.h] }, await engel(x.b, 4, 6));
    const { a, b, parti, h: giden } = await ikiYer(4);
    const gelen = await tasi(b, a, parti, 4);
    const t = await yolaCikar(a, parti, 10);
    await reddedilir('/hareketler/geri-al', { hareketIdler: [gelen] }, await engel(a, 0, 10));
    await gecer('/hareketler/geri-al', { hareketIdler: [gelen, giden] });
    await alinir(t, 10);
  });
  test('akıştan miktar düzeltme: 10 yerine 8 geçer, 10 yerine 5 reddedilir; statülü lotta da', async () => {
    for (const statuId of [null, statu.get(10)!]) {
      const { a, b, parti } = await ikiYer(0);
      if (statuId !== null) await gecer('/statu-degistir', { malzemeId: yer.hm, konumId: a, partiId: parti, kaynakStatuId: null, hedefStatuId: statuId, miktar: '10' });
      const ilk = await yolaCikar(a, parti, 10, { statuId, hedef: { konumId: b } });
      const h = await teslimHareketi(ilk);
      const t = await yolaCikar(b, parti, 6, { statuId });
      await reddedilir(duzelt(h), { eylem: 'miktar', miktar: '5', neden }, await engel(b, 4, 6));
      await gecer(duzelt(h), { eylem: 'miktar', miktar: '8', neden });
      await alinir(t, 6);
      assert.deepEqual([await stok(a), await stok(b)], [2, 2]);
    }
  });
  test('akıştan düzeltme yeni kaynaktaki yoldakini almaz: miktar artırma, yer değiştirme, sarf', async () => {
    const m = await ikiYer(4);
    const t1 = await yolaCikar(m.a, m.parti, 5);
    await reddedilir(duzelt(m.h), { eylem: 'miktar', miktar: '8', neden }, await engel(m.a, 1, 5));
    await gecer(duzelt(m.h), { eylem: 'miktar', miktar: '5', neden });
    await alinir(t1, 5);
    const n = await ikiYer(5);
    const c = await yerAc();
    const h2 = await tasi(n.a, c, n.parti, 5);
    const t2 = await yolaCikar(n.b, n.parti, 5);
    await reddedilir(duzelt(h2), { eylem: 'nereden', konumId: n.b, neden }, await engel(n.b, 0, 5));
    await alinir(t2, 5);
    const e = await emirAc(5, { hamYeri: yer.depo });
    const s = await ikiYer(0);
    const sarf = await yazilan('/cikis', { malzemeId: yer.hm, konumId: s.a, partiId: s.parti, miktar: '2', cikisNedeni: 'uretime_sarf', uretimEmriId: e.id, aciklama: null });
    const t3 = await yolaCikar(s.a, s.parti, 7);
    await reddedilir(duzelt(sarf), { eylem: 'miktar', miktar: '5', neden }, await engel(s.a, 1, 7));
    await gecer(duzelt(sarf), { eylem: 'miktar', miktar: '3', neden });
    await alinir(t3, 7);
  });
  test('yer değiştirme eski yerdeki yoldakini almaz; yeterse geçer', async () => {
    const { b, parti, h } = await ikiYer(10);
    const c = await yerAc();
    const t = await yolaCikar(b, parti, 6);
    await reddedilir(duzelt(h), { eylem: 'nereye', konumId: c, neden }, await engel(b, 4, 6));
    await iptal(t);
    await gecer(duzelt(h), { eylem: 'nereye', konumId: c, neden });
    assert.deepEqual([await stok(b), await stok(c)], [0, 10]);
  });
  test('teslim alınan parça oradan yeniden yola çıkmışken ilk teslim geri alınmaz, başka yere de taşınmaz', async () => {
    const e = await emirAc(10);
    await op10(e, 10);
    const ilk = await gonder(e, 10, { akis: { isEmriId: await isEmriNo(e.id, 10) } });
    await alinir(ilk, 10);
    const h = await teslimHareketi(ilk);
    const t = await yola(e, 6, {}, yer.depo.konum);
    const mesaj = await engel(yer.freze.konum, 4, 6);
    await reddedilir(`/hareketler/${String(h)}/geri-al`, {}, mesaj);
    await reddedilir(`/hareketler/${String(h)}/baska-yere`, { hedef: { konumId: await yerAc() }, kaynakKimligi: randomUUID() }, mesaj);
    await alinir(t, 6);
  });
  test('10 yolda, 9 duruyor: eksiltmeyen düzeltme onayla geçer; azaltan ve geri alma onay sormadan reddedilir', async () => {
    const { a, b, parti, h } = await ikiYer(10);
    const d = await yerAc();
    await girsin(a, 1);
    await yolaCikar(b, parti, 10);
    await o().sahip.sorgu('UPDATE stok_bakiye SET miktar = 9 WHERE malzeme_id = $1 AND konum_id = $2', [yer.hm, b]);
    const mesaj = await engel(b, 0, 10);
    await reddedilir(`/hareketler/${String(h)}/geri-al`, {}, mesaj);
    await reddedilir(duzelt(h), { eylem: 'miktar', miktar: '9', neden }, mesaj);
    await o().sahip.sorgu('INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, miktar, ilk_giris) VALUES ($1, $2, $3, 12, now())', [yer.hm, d, parti]);
    // Yerinde hareketin miktarından az var: bugünkü eksi onayı sorulur, onaylanınca geçer.
    assert.match((await yap(duzelt(h), { eylem: 'nereden', konumId: d, neden }))[1]!, /^Yetersiz stok\. Mevcut: 9\.000/);
    const [, yeni] = await gecer(duzelt(h), { eylem: 'nereden', konumId: d, neden, eksiOnay: true });
    await gecer(duzelt(yeni!), { eylem: 'miktar', miktar: '11', neden, eksiOnay: true });
    assert.equal(await stok(b), 10);
  });
  test('çıkışın geri alınması parçayı yerine döndürür: yoldayken de geçer', async () => {
    const { a, parti } = await ikiYer(0);
    const h = await yazilan('/cikis', { malzemeId: yer.hm, konumId: a, partiId: parti, miktar: '4', cikisNedeni: 'fire', aciklama: null });
    const t = await yolaCikar(a, parti, 6);
    await gecer(`/hareketler/${String(h)}/geri-al`);
    await alinir(t, 6);
  });
  test('sayım fazlasının geri alınması yoldakini almaz', async () => {
    const { a, parti } = await ikiYer(0);
    await olur(istek('yonetici', 'POST', '/stok/sayim', { konumId: a, satirlar: [{ malzemeId: yer.hm, partiId: parti, beklenenMiktar: '10', sayilanMiktar: '14' }] }));
    const farklar = await o().sahip.sorgu<{ id: number; surum: number }>("SELECT id, surum FROM stok_sayim_farki WHERE malzeme_id = $1 AND durum = 'bekliyor'", [yer.hm]);
    if (farklar.length > 0) await olur(istek('alan', 'POST', '/stok/sayim-farklari/toplu-onayla', { farklar }));
    const h = (await o().sahip.tek<{ id: number }>("SELECT max(id)::int AS id FROM stok_hareketi WHERE malzeme_id = $1 AND hedef_konum_id = $2 AND miktar = 4", [yer.hm, a]))!.id;
    const t = await yolaCikar(a, parti, 12);
    await reddedilir(`/hareketler/${String(h)}/geri-al`, {}, await engel(a, 2, 12));
    await alinir(t, 12);
  });
  test('mal kabul düzeltmesi ve iptali: lotun parçası yoldayken yazılmaz, teslim iptal edilince yazılır', async () => {
    const a = await yerAc();
    const { belge, parti } = await girsin(a, 10);
    const t = await yolaCikar(a, parti, 6);
    const giris = (await o().sahip.tek<{ h: number }>('SELECT hareket_id AS h FROM stok_mal_kabul_satiri WHERE mal_kabul_id = $1', [belge]))!.h;
    await reddedilir(`/hareketler/${String(giris)}/geri-al`, {}, 'Mal kabul hareketi tek başına geri alınmaz; belgeyi düzeltin.');
    const yol = `/mal-kabuller/${String(belge)}/duzelt`;
    await reddedilir(yol, { satirlar: [] }, await engel(a, 4, 6));
    await reddedilir(yol, { satirlar: [{ malzemeId: yer.hm, miktar: '8', konumId: a }] }, await engel(a, 4, 6));
    // Girenin 1'i çıkmışken de iptal, eksi onayı sormadan yoldakini söyler.
    const h = await yazilan('/cikis', { malzemeId: yer.hm, konumId: a, partiId: parti, miktar: '1', cikisNedeni: 'fire', aciklama: null });
    await reddedilir(yol, { satirlar: [] }, await engel(a, 3, 6));
    await gecer(`/hareketler/${String(h)}/geri-al`);
    await iptal(t);
    await gecer(yol, { satirlar: [{ malzemeId: yer.hm, miktar: '8', konumId: a }] });
    assert.equal(await stok(a), 8);
  });
  test('başlangıç stoğunun belgesi ve açılış sayımının satırı: lotun parçası yoldayken geri alınmaz', async () => {
    const malzemeKodu = (await o().sahip.tek<{ k: string }>('SELECT stok_kodu AS k FROM malzeme_katalog_karti WHERE no = $1', [yer.hm]))!.k;
    const a = await yerAc('depo_zemini');
    const belge = (await olur(istek<{ belge: { id: number } }>('yonetici', 'POST', '/stok/baslangic-stogu', {
      dosyaOzeti: randomUUID().replaceAll('-', '').repeat(2), dosyaAdi: 'ORN-sayim.xlsx', duzeltmeler: [], satirlar: [{ sira: 2, malzemeKodu, konumKodu: await kod(a), miktar: '10' }],
    }))).belge.id;
    const partisi = async (konumId: number) => (await o().sahip.tek<{ p: number }>('SELECT parti_id AS p FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2', [yer.hm, konumId]))!.p;
    const t = await yolaCikar(a, await partisi(a), 6);
    await reddedilir(`/baslangic-stogu/${String(belge)}/geri-al`, {}, await engel(a, 4, 6));
    await iptal(t);
    await gecer(`/baslangic-stogu/${String(belge)}/geri-al`);
    const depoId = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_depo (kod, ad) VALUES ('YGD', 'ORN depo') RETURNING id"))!.id;
    const b = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur) VALUES ($1, 'YGD-1', 'depo_zemini') RETURNING id", [depoId]))!.id;
    const oturum = (await olur(istek<{ oturum: { id: number } }>('yonetici', 'POST', '/stok/acilis-sayimlari', { depoId }))).oturum.id;
    const satir = (await olur(istek<{ satir: { id: number } }>('yonetici', 'POST', `/stok/acilis-sayimlari/${String(oturum)}/satirlar`, { kaynakKimligi: randomUUID(), miktar: '10', konumId: b, malzemeId: yer.hm }))).satir.id;
    const t2 = await yolaCikar(b, await partisi(b), 6);
    await reddedilir(`/acilis-sayimi-satirlari/${String(satir)}/iptal`, {}, await engel(b, 4, 6));
    await iptal(t2);
    await gecer(`/acilis-sayimi-satirlari/${String(satir)}/iptal`);
    assert.deepEqual([await stok(a), await stok(b)], [0, 0]);
  });
  test('gönderim ile geri alma, toplu geri alma ve düzeltme aynı anda: yalnız biri olur, gönderilen teslim alınır', async () => {
    const yollar: ((h: number) => [string, object])[] = [
      (h) => [`/hareketler/${String(h)}/geri-al`, {}], (h) => ['/hareketler/geri-al', { hareketIdler: [h] }], (h) => [duzelt(h), { eylem: 'miktar', miktar: '3', neden }],
    ];
    for (let i = 0; i < 12; i += 1) {
      const { b, parti, h } = await ikiYer(10);
      const gonderim = () => istek<TeslimCevabi & C>('yonetici', 'POST', '/stok/teslimler/gonder', { malzemeId: yer.hm, partiId: parti, statuId: null, miktar: '6', not: null, kaynakKimligi: randomUUID(), kaynak: { konumId: b }, hedef: { konumId: yer.depo.konum } });
      const geri = () => yap(...yollar[i % 3]!(h));
      const [g, r] = i % 2 === 0 ? await Promise.all([gonderim(), geri()]) : await Promise.all([geri(), gonderim()]).then(([x, y]) => [y, x] as const);
      assert.deepEqual([g.durum === 200, r[0] === 200].filter(Boolean).length, 1, `${String(i)}: ${String(g.durum)} ${String(r[0])} ${String(r[1])}`);
      if (g.durum === 200) await alinir(g.govde.teslim, 6);
    }
  });
  test('lotsuz parça yoldayken aynı iş 1 saydı: kalan 9 teslim alınır, giriş geri alınmaz', async () => {
    const e = await kur(10);
    const t = await yola(e, 10);
    await basla(e.id);
    await say(e.id, 1);
    const h = (await o().sahip.tek<{ h: number }>("SELECT hareket_id AS h FROM stok_teslim WHERE malzeme_id = $1 AND durum = 'teslim' ORDER BY id DESC LIMIT 1", [yer.hm]))!.h;
    const [d, m] = await yap(`/hareketler/${String(h)}/geri-al`);
    assert.equal(d, 409);
    // Sayılan parça bilinen nedendir, önce o söylenir.
    assert.match(m!, /^Bu teslimin 1 parçası .+ OP 20 sayımında/);
    await alinir(t, 10);
  });
  test('şartlı satır kendi kalite hâliyle ölçülür', async () => {
    const b = await yerAc('depo_zemini');
    const kabul = (await o().sahip.tek<{ id: number }>("SELECT id FROM stok_konum WHERE tur = 'kabul' AND aktif ORDER BY id LIMIT 1"))!.id;
    const { parti } = await girsin(kabul, 10);
    const bakiyeId = (await o().sahip.tek<{ id: number }>("UPDATE stok_bakiye SET kalite_durumu = 'sartli' WHERE malzeme_id = $1 AND konum_id = $2 RETURNING id", [yer.hm, kabul]))!.id;
    const h = await yazilan('/rafa-yerlestir', { bakiyeId, hedefKonumId: b, miktar: '10', aciklama: null });
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, miktar, kalite_durumu, ilk_giris) VALUES ($1, $2, $3, 50, 'serbest', now())", [yer.hm, b, parti]);
    const t = await yolaCikar(b, parti, 6, { kaliteDurumu: 'sartli' });
    await reddedilir(`/hareketler/${String(h)}/geri-al`, {}, await engel(b, 4, 6));
    await alinir(t, 6);
  });
});
