// Yalnız testler için: lot reddi testlerinin (lot-reddi, lot-reddi-rework, lot-reddi-karar, lot-reddi-yeniden) ortak kurulumu. Her dosya kendi veritabanını açar.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before } from 'node:test';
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
import type { Kullanici } from '#cekirdek/yetki.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { emirBaslat, emirBitir, emirSayim, hataliKarariVer, isEmriKaynagiYaz, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import type { IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import { kilitteBekleyenler, malKabulAlaniCiz } from '../../test-ortak.ts';
import { acikNcrPartiCozucusu, istasyonLotKarari, type IstasyonLotKarari } from './disari.ts';
import { adimCiktisiCozucusuKaydet, adimStatusuCozucusuKaydet } from './servis.ts';

// 4823: üretim lotu akışı kapalıyken parça satın alma lotundadır (partinin emri yok); emrin payı hareketlerindendir. Veriler uydurmadır (ORN-).
const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T & { mesaj?: string } }
export interface Ist { id: number; konum: number; makine: number }
export interface Emir { id: number; ist: Ist; kal: Ist; parti: number }

// describe içinde bir kez çağrılır: before ve after'ı kendisi kurar.
export function lotReddiOrtami(onek: string) {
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
  const depo: Ist = { id: 0, konum: 0, makine: 0 };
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
  // Roller before'da biter: kişi bir kez okunur.
  const yuklenen = new Map<string, Kullanici>();
  const kisi = async (ad: string): Promise<Kullanici> => {
    const k = yuklenen.get(ad) ?? (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get(ad)!)))!;
    yuklenen.set(ad, k);
    return k;
  };
  const kart = async (tur: 'hammadde' | 'mamul'): Promise<number> => {
    sira += 1;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'ORN-LR-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`orn-lr-${sira}`, tur, sira, JSON.stringify({ id: `orn-lr-${sira}`, com: { ad: `ORN ${tur}`, birim: 'adet' } }), kisiler.get('yonetici')]))!.no;
  };
  const yeniHm = async (): Promise<void> => { hm = await kart('hammadde'); };
  // İstasyon, stok konumu (ANA deposunda) ve makinesi.
  async function istasyon(tipi: IstasyonTipi): Promise<Ist> {
    sira += 1;
    const im = await ekle('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`LRM${sira}`, 'ORN merkez']);
    const id = await ekle('INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) VALUES ($1, $2, $3, $4) RETURNING id', [`LRS${sira}`, `ORN istasyon ${sira}`, im, tipi]);
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi', [id]);
    const konum = await ekle("INSERT INTO stok_konum (depo_id, kod, tur, istasyon_id) SELECT id, 'IST-' || $1::int, 'istasyon', $1::int FROM stok_depo WHERE kod = 'ANA' RETURNING id", [id]);
    return { id, konum, makine: await ekle('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`LRK${sira}`, 'Tezgah', id]) };
  }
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
    ortam = await testVeritabaniKur(onek);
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
    Object.assign(depo, await istasyon('depo'));
  });
  after(async () => {
    adimStatusuCozucusuKaydet(async () => null);
    adimCiktisiCozucusuKaydet(async () => null);
    await app?.close();
    await ortam?.kaldir();
  });

  // A 5, B 3 adet; ayni: ikisi aynı satın alma lotunda. Kalite istasyonu ortaktır.
  async function ikiEmir(ayni: boolean, adetler: readonly [number, number] = [5, 3], son?: true): Promise<[Emir, Emir]> {
    await yeniHm();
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

  return {
    hm: () => hm,
    acikNcr, basla, bitir, depo, ekle, emir, gider, gonder, hatali, ikiEmir, istasyon, istek, karar, kart, kilitteBulustur, kisi, kisiler, malKabul, o, op20, ret, reworkBitir, reworkSay, satirlar, say, statu, tasi, yeniHm,
  };
}
