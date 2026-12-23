import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { IstasyonTipi } from '#paylasilan/sozlesme/istasyonlar.ts';
import type { TeslimCevabi, TeslimGonderGovdesi } from '#paylasilan/sozlesme/stok.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { emirBaslat, emirBitir, emirSayim, hataliKarariVer, isEmriKaynagiYaz, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import type { IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import { kilitteBekleyenler, malKabulAlaniCiz } from '../../test-ortak.ts';
import { acikNcrPartiCozucusu, istasyonLotKarari, type IstasyonLotKarari } from './disari.ts';
import { adimCiktisiCozucusuKaydet, adimStatusuCozucusuKaydet, emirBirlestiYansit } from './servis.ts';
import { tedarikciyeIade } from './servis/giris.ts';
import { kaliteDegistir, partiKaliteDurumuYap } from './servis/hareket.ts';
import { LOT_REDDI_NCR } from './servis/lot-reddi.ts';
import { kullanilabilirRezervler } from './servis/rezerv-emri.ts';
import { LOT_REDDI_KALKTI } from './sorgular.ts';

// 4823: üretim lotu akışı kapalıyken parça satın alma lotundadır (partinin emri yok); emrin payı hareketlerindendir. Veriler uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T & { mesaj?: string } }

describe('stok: kalite istasyonunun lot reddi (gerçek PostgreSQL)', { timeout: 180_000 }, () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  let sira = 0;
  let projeId = 0;
  let tip = 0;
  let urun = 0;
  let hm = 0;
  const acikNcr = new Set<number>();
  let depo: { id: number; konum: number; makine: number };
  const statu = new Map<number, number>();
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const ekle = async (sql: string, p: readonly unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, [...p]))!.id;

  async function istek<T = unknown>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: object): Promise<Cevap<T>> {
    const baslik = { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: baslik, ...(govde === undefined ? {} : { payload: govde }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : {}) as Cevap<T>['govde'] };
  }
  async function giris(ad: string, rol: string | null): Promise<void> {
    if (rol !== null) {
      const [r, yon] = [await ekle('SELECT id FROM rol WHERE kod = $1', [rol]), await ekle("SELECT id FROM rol WHERE kod = 'yonetici'")];
      kisiler.set(ad, await o().vt.tx(async (db) => {
        const k = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
        await rolAta(db, kisiler.get('yonetici')!, k, r);
        await rolAl(db, kisiler.get('yonetici')!, k, yon);
        return k;
      }));
    }
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
  }
  const kisi = async (ad: string) => (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get(ad)!)))!;
  const kart = async (tur: 'hammadde' | 'mamul'): Promise<number> => {
    sira += 1;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'ORN-LR-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`orn-lr-${sira}`, tur, sira, JSON.stringify({ id: `orn-lr-${sira}`, com: { ad: `ORN ${tur}`, birim: 'adet' } }), kisiler.get('yonetici')]))!.no;
  };
  // İstasyon, stok konumu (ANA deposunda) ve makinesi.
  async function istasyon(tipi: IstasyonTipi): Promise<{ id: number; konum: number; makine: number }> {
    sira += 1;
    const im = await ekle('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`LRM${sira}`, 'ORN merkez']);
    const id = await ekle('INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) VALUES ($1, $2, $3, $4) RETURNING id', [`LRS${sira}`, `ORN istasyon ${sira}`, im, tipi]);
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi', [id]);
    const konum = await ekle("INSERT INTO stok_konum (depo_id, kod, tur, istasyon_id) SELECT id, 'IST-' || $1::int, 'istasyon', $1::int FROM stok_depo WHERE kod = 'ANA' RETURNING id", [id]);
    return { id, konum, makine: await ekle('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`LRK${sira}`, 'Tezgah', id]) };
  }
  type Ist = { id: number; konum: number; makine: number };
  interface Emir { id: number; ist: Ist; kal: Ist; parti: number }
  // OP 10 torna, OP 20 kalite istasyonu, OP 90 depo istasyonu (son: OP 20 son adımdır). OP 10'da sayılan `adet` parça satın alma lotuyla kalite
  // istasyonuna teslim edilir. birim: bir adede giden hammadde. partiVar: parça emre bağlı partidedir (üretim lotu
  // akışındaki gibi). ek: OP 20'nin kendi reçete malzemesi.
  async function emir(adet: number, g: { ist?: Ist; kal?: Ist; parti?: number; son?: true; birim?: string; partiVar?: true; ek?: number } = {}): Promise<Emir> {
    const [ist, kal] = [g.ist ?? await istasyon('talasli'), g.kal ?? await istasyon('talasli')];
    const adim = (s: number, opNo: number, makine: number, bilesenler: IsEmriGirdisi['bilesenler'] = []): IsEmriGirdisi => ({
      sira: s, opNo, ad: `Adım ${opNo}`, operasyonTipiId: tip, kaynak: { tur: 'makine', id: makine }, bilesenler, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
    });
    const planlamaci = await kisi('planlama_proje');
    const miktar = Number(g.birim ?? '1') * adet;
    const { uretimEmriId: id } = await o().vt.tx(async (db) => uretimEmriAc(db, planlamaci, {
      projeId, malzemeNo: urun, adet, teslim: null, kaynakRotaRevizyonId: await ekle('SELECT id FROM rota_revizyonu WHERE malzeme_id = $1', [urun]),
      isEmirleri: [adim(1, 10, ist.makine, [{ malzemeNo: hm, miktar: g.birim ?? '1' }]), adim(2, 20, kal.makine, g.ek === undefined ? [] : [{ malzemeNo: g.ek, miktar: '1' }]), ...(g.son ? [] : [adim(3, 90, depo.makine)])],
    }));
    if (g.parti === undefined) await malKabul(ist, miktar);
    const parti = g.parti ?? await ekle('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [hm]);
    const e: Emir = { id, ist, kal, parti };
    await basla(e);
    await say(e, adet);
    await bitir(e);
    if (g.partiVar) {
      e.parti = await ekle('INSERT INTO stok_parti (malzeme_id, lot_no, uretim_emri_id, acan_kisi_id) VALUES ($1, $2, $3, $4) RETURNING id', [hm, `ORN-UL-${id}`, id, kisiler.get('yonetici')]);
      await o().sahip.sorgu('UPDATE stok_bakiye SET parti_id = $1, konum_id = $2 WHERE parti_id = $3 AND statu_id = $4', [e.parti, kal.konum, parti, statu.get(10)]);
    } else await tasi(e, miktar, ist, kal);
    return e;
  }
  async function malKabul(ist: Ist, miktar: number): Promise<void> {
    const mk = await istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: hm, miktar: String(miktar), konumId: ist.konum }] });
    assert.equal(mk.durum, 200, JSON.stringify(mk.govde));
  }
  const basla = async (e: Emir): Promise<void> => { const k = await kisi('operator'); await o().vt.tx((db) => emirBaslat(db, k, e.id)); };
  const bitir = async (e: Emir): Promise<void> => { const k = await kisi('operator'); await o().vt.tx((db) => emirBitir(db, k, e.id, undefined)); };
  const say = async (e: Emir, adet: number): Promise<void> => {
    const k = await kisi('operator');
    await o().vt.tx((db) => emirSayim(db, k, e.id, sayimGovdesi.parse({ tur: 'saglam', adet }), { ilkParca: 'gerekmez' }));
  };
  const gonder = (e: Emir, miktar: number, kaynak: Ist, hedef: Ist, ek: Partial<TeslimGonderGovdesi> = {}) => istek<TeslimCevabi>('yonetici', 'POST', '/stok/teslimler/gonder', {
    malzemeId: hm, miktar: String(miktar), statuId: statu.get(10), partiId: e.parti, kaynak: { istasyonId: kaynak.id }, hedef: { istasyonId: hedef.id }, uretimEmriId: e.id,
    kartOnayi: true, not: null, kaynakKimligi: randomUUID(), ...ek,
  });
  async function tasi(e: Emir, miktar: number, kaynak: Ist, hedef: Ist): Promise<void> {
    const t = await gonder(e, miktar, kaynak, hedef);
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
    const al = await istek('alan', 'POST', `/stok/teslimler/${String(t.govde.teslim.id)}/teslim-al`, { surum: t.govde.teslim.surum, alinan: String(miktar) });
    assert.equal(al.durum, 200, JSON.stringify(al.govde));
  }
  const op20 = (e: Emir) => ekle('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = 20', [e.id]);
  const ret = async (e: Emir, adet: number, ek: Partial<IstasyonLotKarari> = {}): Promise<string> => {
    const isEmriId = await op20(e);
    return o().vt.tx((db) => istasyonLotKarari(db, { uretimEmriId: e.id, isEmriId, istasyonId: e.kal.id, kisiId: kisiler.get('yonetici')!, karar: 'ret', adet: String(adet), lotNo: 'ORN-LOT', ...ek }));
  };
  const hatali = async (e: Emir, adet: number): Promise<number> => {
    const c = await istek<{ kayitId: number }>('operator', 'POST', `/uretim-emirleri/${String(e.id)}/hatali`, { hurdaNedeniKodu: 'LR-HN', adet });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.kayitId;
  };
  const karar = async (kayit: number, k: 'rework' | 'hurda' | 'kabul' | 'sartli_kabul') => {
    const y = await kisi('yonetici');
    return o().vt.tx((db) => hataliKarariVer(db, y, kayit, { karar: k, not: 'ORN not', ncrKimlik: null }));
  };
  // İşler verilen sırayla kilitte beklemeye başlar; hepsi beklerken kilit bırakılır, ilk gelen önce biter.
  const kilitteBulustur = async <T>(...isler: (() => Promise<T>)[]): Promise<string[]> => {
    const baslayan: Promise<T>[] = [];
    await o().vt.tx(async (db) => {
      await db.sorgu('SELECT id FROM stok_bakiye WHERE malzeme_id = $1 FOR UPDATE', [hm]);
      const pid = (await db.tek<{ pid: number }>('SELECT pg_backend_pid() AS pid'))!.pid;
      for (const [n, is] of isler.entries()) {
        const p = is();
        p.catch(() => undefined);
        baslayan.push(p);
        await kilitteBekleyenler(o().sahip, pid, n + 1);
      }
    });
    return (await Promise.allSettled(baslayan)).map((x) => (x.status === 'fulfilled' ? 'tamam' : String(x.reason)));
  };
  // Satırlar: kart/statü/kalite=miktar.
  const satirlar = async (ist: Ist): Promise<string> => (await o().vt.sorgu<{ s: string }>(
    `SELECT CASE WHEN b.malzeme_id = $1 THEN 'hm' ELSE 'urun' END || '/' || COALESCE((SELECT kaynak_adim FROM recete_rota_statu WHERE id = b.statu_id), '-') || '/' || b.kalite_durumu || '=' || sum(b.miktar)::float AS s
       FROM stok_bakiye b WHERE b.konum_id = $3 AND (b.malzeme_id = $1 OR b.malzeme_id = $2) AND b.miktar <> 0 GROUP BY b.malzeme_id, b.statu_id, b.kalite_durumu ORDER BY 1`, [hm, urun, ist.konum])).map((x) => x.s.replace('orn-lr-', '')).join(' ');

  before(async () => {
    ortam = await testVeritabaniKur('stok_lot_reddi');
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    await giris('yonetici', null);
    for (const rol of ['depo', 'operator', 'planlama_proje']) await giris(rol, rol);
    // Teslimi gönderen alamaz; alan ikinci bir yöneticidir.
    await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Alan', kullaniciAdi: 'alan', parola: PAROLA }));
    await giris('alan', null);
    projeId = await ekle("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('STOK.LOTRET', 'ORN proje', $1) RETURNING id", [kisiler.get('yonetici')]);
    tip = await ekle("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('LR-TIP', 'ORN tipi', 'TAL') RETURNING id");
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-LR-', 0) ON CONFLICT (onek) DO NOTHING");
    urun = await kart('mamul');
    await ortam.sahip.sorgu(
      `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now())`, [urun, kisiler.get('yonetici')]);
    for (const op of [10, 20]) {
      statu.set(op, await ekle("INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('ORN-HM', $1, $2, '#2F6FDE', 'HM') RETURNING id", [`OP ${op}`, `orn-lr-${op}`]));
    }
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === urun ? statu.get(g.opNo) ?? null : null));
    adimCiktisiCozucusuKaydet(async () => null);
    acikNcrPartiCozucusu(async (_db, partiler) => new Set(partiler.filter((p) => acikNcr.has(p))));
    await malKabulAlaniCiz(ortam.vt);
    await ortam.sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('uretim-emirleri.uyari-parca-teslim', 'true', $1)", [kisiler.get('yonetici')]);
    await ortam.sahip.sorgu("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('LR-HN', 'ORN neden', 995)");
    depo = await istasyon('depo');
  });
  after(async () => {
    adimStatusuCozucusuKaydet(async () => null);
    adimCiktisiCozucusuKaydet(async () => null);
    await app?.close();
    await ortam?.kaldir();
  });

  test('redde geçen parça ilerlemez: ara ve son adımda, emirsiz ve emre bağlı partide', async () => {
    for (const son of [undefined, true] as const) for (const partiVar of [undefined, true] as const) {
      hm = await kart('hammadde');
      const e = await emir(10, { ...(son ? { son } : {}), ...(partiVar ? { partiVar } : {}) });
      assert.equal(await ret(e, 10), '10', `son ${String(son)}, emre bağlı parti ${String(partiVar)}`);
      assert.equal(await satirlar(e.kal), 'hm/10/red=10');
      assert.equal(await ret(e, 10), '0', 'ikinci ret aynı parçayı bir daha saymaz');
      assert.equal((await gonder(e, 10, e.kal, depo)).durum, 400);
    }
  });

  // A 5, B 3 adet; ayni: ikisi aynı satın alma lotunda. Kalite istasyonu ortaktır.
  async function ikiEmir(ayni: boolean, adetler: readonly [number, number] = [5, 3], son?: true): Promise<[Emir, Emir]> {
    hm = await kart('hammadde');
    const ist = await istasyon('talasli');
    if (ayni) await malKabul(ist, adetler[0] + adetler[1]);
    const parti = ayni ? { parti: await ekle('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [hm]) } : {};
    const a = await emir(adetler[0], { ist, ...parti, ...(son ? { son } : {}) });
    return [a, await emir(adetler[1], { ist, kal: a.kal, ...parti, ...(son ? { son } : {}) })];
  }
  const gider = async (e: Emir, miktar: number, ek: Partial<TeslimGonderGovdesi> = {}): Promise<void> => {
    const g = await gonder(e, miktar, e.kal, depo, ek);
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
  };

  // Kolun rework ve tekrar adımları (tekrar 0: başlar, sayılmaz); ikisi de kalite istasyonunun ikinci makinesinde.
  const reworkSay = async (e: Emir, kolId: number, adet: number, tekrar = adet): Promise<void> => {
    const [y, kol] = [await kisi('yonetici'), { ...e, id: kolId }];
    const makine = await ekle('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`LRW${String(kolId)}`, 'Tezgah', e.kal.id]);
    for (const a of await o().vt.sorgu<{ id: number }>("SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND durum = 'bekliyor'", [kolId])) {
      await o().vt.tx((db) => isEmriKaynagiYaz(db, y, a.id, { tur: 'makine', id: makine }));
    }
    await basla(kol);
    await say(kol, adet);
    await bitir(kol);
    await basla(kol);
    if (tekrar > 0) await say(kol, tekrar);
  };
  const reworkBitir = async (e: Emir, kolId: number, adet: number): Promise<void> => { await reworkSay(e, kolId, adet); await bitir({ ...e, id: kolId }); };

  test('başka emrin parçası serbest kalır, kendi emriyle gönderilir ve sayılır', async () => {
    for (const ayni of [true, false]) {
      const [a, b] = await ikiEmir(ayni);
      assert.equal(await ret(a, 5), '5');
      assert.equal(await satirlar(a.kal), 'hm/10/red=5 hm/10/serbest=3');
      await gider(b, 3);
      const [c, d] = await ikiEmir(ayni);
      assert.equal(await ret(c, 5), '5');
      await basla(d);
      await say(d, 3);
      assert.equal(await satirlar(c.kal), 'hm/10/red=5 hm/20/serbest=3', 'B sayımı A reddini harcamaz');
    }
  });

  test('ayrı istasyondaki emir de kilitlenmez; red parça sayılınca A kalan parçasını korur', async () => {
    hm = await kart('hammadde');
    const a = await emir(10);
    const b = await emir(3);
    assert.equal(await ret(a, 5), '5');
    assert.equal((await gonder(b, 4, a.kal, depo, { partiId: a.parti })).durum, 400, 'A kalan 5 parçası B için açılmaz');
    await gider(b, 3);
    await gider(a, 5);
  });

  test('red parça iade ya da parti kararıyla çıkınca başka emir yine gönderir', async () => {
    const y = kisiler.get('yonetici')!;
    const [a, b] = await ikiEmir(false);
    assert.equal(await ret(a, 5), '5');
    const karantina = await ekle("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'ORN-KRN', 'karantina' FROM stok_depo WHERE kod = 'ANA' RETURNING id");
    await o().sahip.sorgu('UPDATE stok_bakiye SET konum_id = $1 WHERE parti_id = $2 AND statu_id = $3', [karantina, a.parti, statu.get(10)]);
    await o().vt.tx((db) => tedarikciyeIade(db, y, { partiId: a.parti, miktar: '5', aciklama: 'ORN iade' }));
    assert.equal(await satirlar(a.kal), 'hm/10/serbest=3');
    await gider(b, 3);
    // Uygunsuzluk (NCR) partiyi emirsiz hareketle red yapar.
    const [c, d] = await ikiEmir(false);
    await o().vt.tx((db) => partiKaliteDurumuYap(db, y, { partiId: c.parti, hedef: 'red', aciklama: 'ORN NCR' }));
    await gider(d, 3);
  });

  test('statüsüz ayrılan (depodaki hammadde) istasyondaki red hammaddeyle azalmaz', async () => {
    hm = await kart('hammadde');
    const e = await emir(5);
    await malKabul(e.kal, 5);
    const partiId = await ekle('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [hm]);
    await o().vt.tx((db) => kaliteDegistir(db, kisiler.get('yonetici')!, { malzemeId: hm, konumId: e.kal.konum, partiId, statuId: null, kaynak: 'serbest', hedef: 'red', miktar: 5000n, uretimEmriId: e.id, aciklama: 'ORN' }));
    const rezerv = [{ malzemeId: hm, statuId: null, uretimEmriId: e.id, miktar: '10' }];
    assert.deepEqual(await o().vt.tx((db) => kullanilabilirRezervler(db, rezerv)), rezerv);
  });

  test('yoldaki ve teslim edilmiş parça redde geçmez', async () => {
    for (const partiVar of [undefined, true] as const) {
      hm = await kart('hammadde');
      const e = await emir(10, partiVar ? { partiVar } : {});
      await gider(e, 3);
      assert.equal(await ret(e, 10), '7', `emre bağlı parti ${String(partiVar)}`);
    }
    hm = await kart('hammadde');
    const g = await emir(10);
    await tasi(g, 10, g.kal, depo);
    assert.equal(await ret(g, 10), '0');
    assert.equal(await satirlar(depo), 'hm/10/serbest=10');
  });

  test('sayılmış parça çıktıdan, kalanı girdiden redde geçer; aynı emrin öteki lotuna dokunulmaz', async () => {
    hm = await kart('hammadde');
    const e = await emir(10);
    await basla(e);
    await say(e, 4);
    assert.equal(await ret(e, 10), '10');
    assert.equal(await satirlar(e.kal), 'hm/10/red=6 hm/20/red=4');
    // Hurdası sayılmış parça stoktan çıkmıştır: 10'luk lottan 4 sağlam ve 4 girdi redde geçer, öteki lotun 10 parçası kalır.
    hm = await kart('hammadde');
    const h = await emir(20);
    await basla(h);
    await say(h, 4);
    const [k, hurdaNedeniId] = [await kisi('operator'), await ekle("SELECT id FROM hurda_nedeni WHERE kod = 'LR-HN'", [])];
    await o().vt.tx((db) => emirSayim(db, k, h.id, sayimGovdesi.parse({ tur: 'hurda', adet: 2, hurdaNedeniId }), { ilkParca: 'gerekmez' }));
    assert.equal(await ret(h, 10), '8');
    assert.equal(await satirlar(h.kal), 'hm/10/red=4 hm/10/serbest=10 hm/20/red=4');
    // Bölünmüş işte iki lot aynı adımdadır: birincinin 4'ü sayılmış, ikincinin sayılanı yoktur.
    for (const [sayilan, beklenen] of [[4, 'hm/10/red=6 hm/10/serbest=10 hm/20/red=4'], [0, 'hm/10/red=10 hm/10/serbest=6 hm/20/serbest=4']] as const) {
      hm = await kart('hammadde');
      const f = await emir(20);
      await basla(f);
      await say(f, 4);
      assert.equal(await ret(f, 10, { sayilan: { saglam: sayilan, hurda: 0 } }), '10');
      assert.equal(await satirlar(f.kal), beklenen);
    }
  });

  test('bir adede 0,5 giden malzeme: redde geçen adet, stokta yarısı', async () => {
    hm = await kart('hammadde');
    const e = await emir(10, { birim: '0.5' });
    assert.equal(await ret(e, 6), '6');
    assert.equal(await satirlar(e.kal), 'hm/10/red=3 hm/10/serbest=2');
  });

  test('ortak lottan emirsiz çıkış olmuşsa bakiyeyi aşmaz; karar bekleyen, şartlı ve zaten red parça değişmez', async () => {
    const y = kisiler.get('yonetici')!;
    const [a] = await ikiEmir(true, [10, 10]);
    // Emirsiz çıkışın bıraktığı: 20 parçadan 12'si duruyor.
    await o().sahip.sorgu("UPDATE stok_bakiye SET miktar = 12 WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3", [hm, a.kal.konum, statu.get(10)]);
    assert.equal(await ret(a, 10), '10');
    assert.equal(await satirlar(a.kal), 'hm/10/red=10 hm/10/serbest=2');
    hm = await kart('hammadde');
    const e = await emir(10);
    for (const [hedef, miktar] of [['red', 1000n], ['karar_bekliyor', 2000n], ['sartli', 3000n]] as const) {
      await o().vt.tx((db) => kaliteDegistir(db, y, { malzemeId: hm, konumId: e.kal.konum, partiId: e.parti, statuId: statu.get(10)!, kaynak: 'serbest', hedef, miktar, uretimEmriId: e.id, aciklama: 'ORN' }));
    }
    assert.equal(await ret(e, 10), '4');
    assert.equal(await satirlar(e.kal), 'hm/10/karar_bekliyor=2 hm/10/red=5 hm/10/sartli=3');
  });

  test('adımın kendi reçete malzemesi redde geçmez; reddedilen lotun ürünü red girer, reddedilmeyeninki serbest', async () => {
    for (const reddedilir of [true, false]) {
      hm = await kart('hammadde');
      const ek = await kart('hammadde');
      const e = await emir(10, { son: true, ek });
      const mk = await istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: ek, miktar: '10', konumId: e.kal.konum }] });
      assert.equal(mk.durum, 200, JSON.stringify(mk.govde));
      if (reddedilir) assert.equal(await ret(e, 10), '10');
      assert.deepEqual(await o().vt.sorgu('SELECT kalite_durumu AS k, miktar::float AS m FROM stok_bakiye WHERE malzeme_id = $1 AND miktar <> 0', [ek]), [{ k: 'serbest', m: 10 }]);
      await basla(e);
      await say(e, 4);
      assert.equal(await satirlar(e.kal), reddedilir ? 'hm/10/red=6 urun/-/red=4' : 'hm/10/serbest=6 urun/-/serbest=4');
    }
  });

  test('üste katılmış kolun parçası emrin sayılır', async () => {
    hm = await kart('hammadde');
    const ust = await emir(5);
    const kol = await emir(3, { ist: ust.ist, kal: ust.kal });
    await o().sahip.sorgu(
      "UPDATE uretim_emri SET durum = 'iptal', iptal = now(), bitis = NULL, ust_emir_id = $2, bolunme_sira = 1, birlesme_op_no = 20, birlestigi_emir_id = $2 WHERE id = $1", [kol.id, ust.id]);
    await o().vt.tx((db) => emirBirlestiYansit(db, { uretimEmriId: kol.id, hedefEmirId: ust.id, kisiId: kisiler.get('yonetici')! }));
    assert.equal(await ret(ust, 8), '8');
    assert.equal(await satirlar(ust.kal), 'hm/10/red=8');
  });

  test('bölünen kolun ana emirden aldığı parça ana emrin reddinde başka emirden karşılanmaz', async () => {
    const [a] = await ikiEmir(true, [10, 5]);
    const surum = await ekle('SELECT surum AS id FROM uretim_emri WHERE id = $1', [a.id]);
    const c = await istek<{ altEmirId: number }>('planlama_proje', 'POST', `/adimli-emirler/${String(a.id)}/bol`, { adimSira: 2, adet: 4, surum, birlesmeOpNo: 90 });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const kol = { ...a, id: c.govde.altEmirId };
    const y = await kisi('yonetici');
    const adim = await op20(kol);
    await o().vt.tx((db) => isEmriKaynagiYaz(db, y, adim, { tur: 'makine', id: a.kal.makine }));
    await basla(kol);
    await say(kol, 4);
    assert.equal(await ret(a, 10), '6');
    assert.equal(await satirlar(a.kal), 'hm/10/red=6 hm/10/serbest=5 hm/20/serbest=4');
  });

  test('aynı anda iki emrin reti, gönderim ile ret, ret ile kalite kararı: toplam değişmez, kilitlenme yok', async () => {
    const [a, b] = await ikiEmir(true);
    assert.deepEqual(await kilitteBulustur(() => ret(a, 5), () => ret(b, 3)), ['tamam', 'tamam']);
    assert.equal(await satirlar(a.kal), 'hm/10/red=8');
    hm = await kart('hammadde');
    const e = await emir(10);
    let redde = '';
    assert.deepEqual(await kilitteBulustur<unknown>(() => gonder(e, 4, e.kal, depo), async () => { redde = await ret(e, 10); }), ['tamam', 'tamam']);
    assert.deepEqual([redde, await satirlar(e.kal)], ['6', 'hm/10/red=6 hm/10/serbest=4'], 'yola çıkan 4 parça redde geçmez');
    hm = await kart('hammadde');
    const f = await emir(10);
    await basla(f);
    const kayit = await hatali(f, 4);
    assert.deepEqual(await kilitteBulustur<unknown>(() => ret(f, 10), () => karar(kayit, 'rework')), ['tamam', 'tamam']);
    assert.equal(await satirlar(f.kal), 'hm/10/red=6 hm/10/serbest=4');
  });

  test('hatalı parçanın kararı lot reddinin yerine geçer: parça ve ürün kararın kalitesindedir, kalanı red', async () => {
    for (const son of [undefined, true] as const) for (const [k, kalite] of [['kabul', 'serbest'], ['sartli_kabul', 'sartli'], ['hurda', null]] as const) for (const onceAyrildi of [false, true]) {
      hm = await kart('hammadde');
      const e = await emir(10, son ? { son } : {});
      await basla(e);
      let kayit = onceAyrildi ? await hatali(e, 4) : 0;
      // Karar bekleyen parça lot kararına girmez: kararı kendisinindir.
      assert.equal(await ret(e, 10), onceAyrildi ? '6' : '10');
      if (!onceAyrildi) kayit = await hatali(e, 4);
      assert.equal((await karar(kayit, k)).uyari ?? null, null);
      const cikti = son ? 'urun/-' : 'hm/20';
      const [red, verilen] = [`${cikti}/red=6`, kalite === null ? '' : ` ${cikti}/${kalite}=4`];
      const kalkan = await o().vt.sorgu<{ k: string; m: number }>('SELECT hedef_kalite_durumu AS k, miktar::float AS m FROM stok_hareketi WHERE malzeme_id = $1 AND aciklama LIKE $2', [hm, `${LOT_REDDI_KALKTI}%`]);
      assert.deepEqual(kalkan, kalite === null || onceAyrildi ? [] : [{ k: kalite, m: 4 }]);
      assert.equal(await satirlar(e.kal), `hm/10/red=6${verilen}`, `${k}, son ${String(son)}, önce ayrıldı ${String(onceAyrildi)}`);
      await say(e, 6);
      assert.equal(await satirlar(e.kal), `${red}${verilen}`);
    }
  });

  test('kısmi kabul: yalnız kabul edilen ilerler; ikinci kabul kalandan düşer; başka emrin reddi durur', async () => {
    const [a, b] = await ikiEmir(true, [10, 5]);
    assert.deepEqual([await ret(a, 10), await ret(b, 5)], ['10', '5']);
    await basla(a);
    await karar(await hatali(a, 4), 'kabul');
    assert.equal(await satirlar(a.kal), 'hm/10/red=11 hm/20/serbest=4');
    await gider(a, 4, { statuId: statu.get(20)! });
    await karar(await hatali(a, 6), 'kabul');
    assert.equal(await satirlar(a.kal), 'hm/10/red=5 hm/20/serbest=10');
    // Reddedilenden çok parça ayrılır: fazlası öteki emrin reddinden kalkmaz.
    const [c, d] = await ikiEmir(true, [10, 5]);
    assert.deepEqual([await ret(c, 6), await ret(d, 5)], ['6', '5']);
    await basla(c);
    await karar(await hatali(c, 10), 'rework');
    assert.equal(await satirlar(c.kal), 'hm/10/red=5 hm/10/serbest=10');
  });

  test('rework: parça reddi kalkarak döner, yeniden sayılınca ürün serbesttir', async () => {
    for (const son of [undefined, true] as const) {
      hm = await kart('hammadde');
      const e = await emir(10, son ? { son } : {});
      await basla(e);
      assert.equal(await ret(e, 10), '10');
      const kol = { ...e, id: (await karar(await hatali(e, 4), 'rework')).kayit.hedefEmir.id };
      assert.equal(await satirlar(e.kal), 'hm/10/red=6 hm/10/serbest=4');
      await say(e, 6);
      await bitir(e);
      await reworkBitir(e, kol.id, 4);
      assert.equal(await satirlar(e.kal), son ? 'urun/-/red=6 urun/-/serbest=4' : 'hm/20/red=6 hm/20/serbest=4');
    }
  });

  test('hatalı ayrılmış parçaya lot kararı dokunmaz: karar beklerken ve reworkte; başka emir gönderir, rework sağlam biter', async () => {
    for (const reworkte of [true, false]) for (const adet of [10, 6]) {
      hm = await kart('hammadde');
      const x = await emir(10);
      const z = await emir(3);
      await basla(x);
      const kayit = await hatali(x, 4);
      let kol = reworkte ? (await karar(kayit, 'rework')).kayit.hedefEmir.id : 0;
      assert.equal(await ret(x, adet), '6', `reworkte ${String(reworkte)}, ret ${String(adet)}`);
      assert.equal(await satirlar(x.kal), 'hm/10/red=6 hm/10/serbest=4');
      assert.equal((await gonder(z, 4, x.kal, depo, { partiId: x.parti })).durum, 400, 'kolun 4 parçası başkasına açılmaz');
      await gider(z, 3);
      if (!reworkte) kol = (await karar(kayit, 'rework')).kayit.hedefEmir.id;
      await say(x, 6);
      await bitir(x);
      await reworkBitir(x, kol, 4);
      assert.equal(await satirlar(x.kal), 'hm/20/red=6 hm/20/serbest=4');
    }
  });

  test('bölünmüş işte iki lot: rework payı ayrı durur, öteki lotun parçası red olmaz; kolun aldığı parça ikinci kez ayrılmaz', async () => {
    // Birinci lot 10 (4'ü reworkte, kalanı 6), ikinci lot 10. Çağıran birinci lot için 6 verir.
    hm = await kart('hammadde');
    const x = await emir(20);
    await basla(x);
    await karar(await hatali(x, 4), 'rework');
    assert.equal(await ret(x, 6), '6');
    assert.equal(await satirlar(x.kal), 'hm/10/red=6 hm/10/serbest=14');
    assert.equal(await ret(x, 10), '10', 'ikinci lotun tamamı redde geçer');
    assert.equal(await satirlar(x.kal), 'hm/10/red=16 hm/10/serbest=4');
    // Rework bitip kol kendi 4 parçasını aldıktan sonra ret: kalan 6'nın hepsi emrindir.
    hm = await kart('hammadde');
    const y = await emir(10);
    await basla(y);
    const kol = (await karar(await hatali(y, 4), 'rework')).kayit.hedefEmir.id;
    await reworkSay(y, kol, 4);
    assert.equal(await satirlar(y.kal), 'hm/10/serbest=6 hm/20/serbest=4');
    assert.equal(await ret(y, 10), '6');
    assert.equal(await satirlar(y.kal), 'hm/10/red=6 hm/20/serbest=4');
    // Kol üste katıldıktan sonra da öyledir.
    hm = await kart('hammadde');
    const k = await emir(10);
    await basla(k);
    await reworkBitir(k, (await karar(await hatali(k, 4), 'rework')).kayit.hedefEmir.id, 4);
    assert.equal(await ret(k, 10), '6');
    // Rework kolunda biri yine hatalı çıkar: kolun kolunun aldığı da sayılır.
    hm = await kart('hammadde');
    const z = await emir(10);
    await basla(z);
    const w = { ...z, id: (await karar(await hatali(z, 4), 'rework')).kayit.hedefEmir.id };
    await reworkSay(z, w.id, 4, 0);
    const w2 = (await karar(await hatali(w, 1), 'rework')).kayit.hedefEmir.id;
    await say(w, 3);
    await reworkSay(z, w2, 1);
    assert.equal(await satirlar(z.kal), 'hm/10/serbest=6 hm/20/serbest=4');
    assert.equal(await ret(z, 10), '6');
  });

  test('lot reddinden sonra ayrılıp karar bekleyen parça zaten reddedir: öteki lotun reddi eksik kalmaz', async () => {
    hm = await kart('hammadde');
    const x = await emir(20);
    await basla(x);
    assert.equal(await ret(x, 10), '10');
    const [birinci, ikinci] = [await hatali(x, 3), await hatali(x, 4)];
    assert.equal(await ret(x, 10), '10');
    assert.equal(await satirlar(x.kal), 'hm/10/red=20');
    await karar(birinci, 'rework');
    await karar(ikinci, 'rework');
    assert.equal(await satirlar(x.kal), 'hm/10/red=13 hm/10/serbest=7');
    // Ayrıldıktan sonraki ret ise ayrılana dokunmamıştır; sonradan ayrılan 2 parça retten gelir.
    hm = await kart('hammadde');
    const y = await emir(20);
    await basla(y);
    await hatali(y, 4);
    assert.equal(await ret(y, 6), '6');
    await hatali(y, 2);
    assert.equal(await ret(y, 20), '10');
    assert.equal(await satirlar(y.kal), 'hm/10/red=16 hm/10/serbest=4');
    // Red 4 parça iki bekleyen kayda ayrı ayrı sayılmaz: 6 ayrılanın 2'si serbesttir ve korunur.
    hm = await kart('hammadde');
    const z = await emir(20);
    await basla(z);
    assert.equal(await ret(z, 4), '4');
    await hatali(z, 3);
    await hatali(z, 3);
    assert.equal(await ret(z, 20), '14');
    assert.equal(await satirlar(z.kal), 'hm/10/red=18 hm/10/serbest=2');
    // Reddi kalkmış parça red sayılmaz: reworke giden için de, karar bekleyen öteki kayıt için de.
    hm = await kart('hammadde');
    const w = await emir(20);
    await basla(w);
    assert.equal(await ret(w, 10), '10');
    await karar(await hatali(w, 4), 'rework');
    assert.equal(await ret(w, 20), '10');
    assert.equal(await satirlar(w.kal), 'hm/10/red=16 hm/10/serbest=4');
    hm = await kart('hammadde');
    const v = await emir(20);
    await basla(v);
    assert.equal(await ret(v, 6), '6');
    const v1 = await hatali(v, 3);
    await hatali(v, 4);
    await karar(v1, 'rework');
    assert.equal(await ret(v, 20), '13');
    assert.equal(await satirlar(v.kal), 'hm/10/red=16 hm/10/serbest=4');
  });

  test('reddedilen lottan ayrılan parça karar beklerken kolun ayrılanı başka emrin parçasını tutmaz', async () => {
    for (const [adet, reddedilen] of [[10, 10], [10, 8], [20, 10]] as const) {
      hm = await kart('hammadde');
      const x = await emir(adet);
      const z = await emir(3);
      await basla(x);
      assert.equal(await ret(x, reddedilen), String(reddedilen));
      const kayit = await hatali(x, 4);
      assert.equal((await gonder(z, 4, x.kal, depo, adet > reddedilen ? { partiId: x.parti } : {})).durum, 400, 'yalnız kendi parçası açılır');
      await gider(z, 3);
      await karar(kayit, 'rework');
      if (adet > reddedilen) await gider(x, adet - reddedilen);
      assert.equal((await gonder(x, 5, x.kal, depo)).durum, 400, 'kolun parçası ana emre açılmaz');
    }
  });

  test('ana emrin ayrılanı bitse ya da kaldırılsa da: kolun red parçası başkasını tutmaz, serbest parçası başkasına açılmaz', async () => {
    // Ana emir kendi 6 red parçasını sayar; kalan 4 red kolundur.
    hm = await kart('hammadde');
    const x = await emir(10);
    const z = await emir(3);
    await basla(x);
    assert.equal(await ret(x, 10), '10');
    await hatali(x, 4);
    await say(x, 6);
    await gider(z, 3);
    // Kolun 4 parçası ret öncesi ayrılmıştır, serbesttir.
    hm = await kart('hammadde');
    const y = await emir(10);
    const w = await emir(3);
    await basla(y);
    await hatali(y, 4);
    assert.equal(await ret(y, 10), '6');
    await o().sahip.sorgu('DELETE FROM stok_rezerve WHERE uretim_emri_id = $1', [y.id]);
    assert.equal((await gonder(w, 4, y.kal, depo, { partiId: y.parti })).durum, 400);
    await gider(w, 3);
  });

  test('iki kol kalan serbest parçayı ikişer kez saymaz', async () => {
    hm = await kart('hammadde');
    const x = await emir(10);
    const z = await emir(3);
    await basla(x);
    assert.equal(await ret(x, 8), '8');
    await hatali(x, 4);
    await hatali(x, 4);
    assert.equal((await gonder(z, 4, x.kal, depo)).durum, 400, 'kalan 2 parça x ailesinindir');
    await gider(z, 3);
  });

  test('katılmış kolun aldığı parça serbestten düşülür', async () => {
    hm = await kart('hammadde');
    const x = await emir(10);
    const z = await emir(3);
    await basla(x);
    await reworkBitir(x, (await karar(await hatali(x, 3), 'rework')).kayit.hedefEmir.id, 3);
    assert.equal(await ret(x, 7), '7');
    await hatali(x, 3);
    await gider(z, 3);
  });

  test('adımın bütünü hatalıysa kol açılmaz: reworkteki parça red olmaz', async () => {
    hm = await kart('hammadde');
    const x = await emir(10);
    await basla(x);
    await karar(await hatali(x, 10), 'rework');
    assert.equal(await ret(x, 10), '0');
    assert.equal(await satirlar(x.kal), 'hm/10/serbest=10');
  });

  test('başka nedenle red parça ve açık uygunsuzluğu olan lot kararla kalkmaz', async () => {
    const y = kisiler.get('yonetici')!;
    // 4'ü ilk parça reddiyle, 6'sı lot reddiyle red.
    hm = await kart('hammadde');
    const e = await emir(10);
    await o().vt.tx((db) => partiKaliteDurumuYap(db, y, { partiId: e.parti, hedef: 'red', aciklama: 'ORN ilk parça reddi', enCok: '4', uretimEmriId: e.id }));
    await basla(e);
    assert.equal(await ret(e, 10), '6');
    await karar(await hatali(e, 8), 'rework');
    assert.equal(await satirlar(e.kal), 'hm/10/red=4 hm/10/serbest=6');
    // 5'i sayılınca kalan 5 red parçanın hangisi olduğu ayırt edilemez: 4'ü öteki nedenin sayılır.
    hm = await kart('hammadde');
    const g = await emir(10);
    await o().vt.tx((db) => partiKaliteDurumuYap(db, y, { partiId: g.parti, hedef: 'red', aciklama: 'ORN ilk parça reddi', enCok: '4', uretimEmriId: g.id }));
    await basla(g);
    assert.equal(await ret(g, 10), '6');
    await say(g, 5);
    await karar(await hatali(g, 5), 'rework');
    assert.equal(await satirlar(g.kal), 'hm/10/red=4 hm/10/serbest=1 hm/20/red=5');
    // Lot reddinden sonra uygunsuzluk açılır: hareket yazmaz, açık kaydı sorulur.
    hm = await kart('hammadde');
    const f = await emir(10);
    await basla(f);
    assert.equal(await ret(f, 10), '10');
    acikNcr.add(f.parti);
    const c = await karar(await hatali(f, 10), 'kabul');
    assert.ok(c.uyari?.includes(LOT_REDDI_NCR), String(c.uyari));
    assert.equal(await satirlar(f.kal), 'hm/20/red=10');
  });

  test('lot reddi yokken karar kalite hareketi yazmaz', async () => {
    hm = await kart('hammadde');
    const e = await emir(10);
    await basla(e);
    await karar(await hatali(e, 4), 'kabul');
    assert.equal(await satirlar(e.kal), 'hm/10/serbest=6 hm/20/serbest=4');
    assert.equal(await ekle('SELECT count(*)::int AS id FROM stok_hareketi WHERE malzeme_id = $1 AND kaynak_kalite_durumu <> hedef_kalite_durumu', [hm]), 0);
  });
});
