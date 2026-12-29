// Hatalı ayrılan parçanın stok testlerinin (karar-eksisi, hurda-parcasi) ortak kurulumu; her dosya kendi veritabanını açar.
// Rota: OP 10 torna, OP 20 freze, OP 30 (son adım). Satın alma lotu emirsizdir. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Db } from '#cekirdek/db.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { IstasyonTipi } from '#paylasilan/sozlesme/istasyonlar.ts';
import type { KaliteDurumu, TeslimCevabi, TeslimGonderGovdesi } from '#paylasilan/sozlesme/stok.ts';
import { sayimGovdesi, type HataliKarari } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { emirBaslat, emirBitir, emirSayim, hataliKarariVer, operatorTerminaliyle, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import type { IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';
import { depoGozu, depoyaGir, LOT_KOSUSU, lotAkisiAc, lotluVer, lotSayimiKur, lotuSoyle } from './lot-akisi-ortak.test.ts';
import { hareketYaz } from './sorgular.ts';
import { DEFTER_FARKI_SECIMI } from './sorgular/ortak/sorgular.ts';
import { adimCiktisiCozucusuKaydet, adimStatusuCozucusuKaydet } from './servis.ts';
import { bakiyeDegistir, hareket } from './servis/ortak.ts';

const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T & { mesaj?: string } }
export interface Yer { id: number; konum: number; makine: number }
export interface Emir { id: number; ist: Yer; parti: number }
export interface Kayit { kayit: number; kol: number }
export interface Teslim { id: number; surum: number }

// Lotu üreten emir yalnız lot açılırken yazılır; test, var olan lotu sahibi değişmiş gibi kurar.
export async function lotuBagla(sahip: TestVeritabani['sahip'], partiId: number, uretimEmriId: number): Promise<void> {
  await sahip.sorgu('ALTER TABLE stok_parti DISABLE TRIGGER USER');
  try { await sahip.sorgu('UPDATE stok_parti SET uretim_emri_id = $2 WHERE id = $1', [partiId, uretimEmriId]); } finally { await sahip.sorgu('ALTER TABLE stok_parti ENABLE TRIGGER USER'); }
}

// Parça satırdan işin adı yazılmadan eksilir: işin kaydı ile yerdeki parçası ayrılır.
export async function isizCikar(vt: TestVeritabani['vt'], x: { malzemeId: number; konumId: number; partiId: number; statuId: number }, adet: number, kisiId: number, kaliteDurumu: KaliteDurumu = 'serbest'): Promise<void> {
  await vt.tx(async (db) => {
    await hareketYaz(db, hareket({
      tur: 'cikis', cikisNedeni: 'diger', aciklama: 'ORN', malzemeId: x.malzemeId, partiId: x.partiId, partiSecimi: 'kisi', miktar: String(adet), kisiId, kaynakKonumId: x.konumId, kaynakStatuId: x.statuId, kaynakKaliteDurumu: kaliteDurumu,
    }));
    await bakiyeDegistir(db, { ...x, kaliteDurumu, fark: BigInt(adet) * -1000n });
  });
}

// Bitmiş işten artan işlenmiş parça o işin adıyla durur ve onaysız kullanılmaz (4985). Hiçbir işin olmayan parçayı ölçen test, işin yerde kalanını
// çıkarıp aynı yere işsiz geri yazar; bakiye değişmez.
export async function sahipsizBirak(vt: TestVeritabani['vt'], uretimEmriId: number, kisiId: number): Promise<void> {
  // Kalite kararı işin adıyla yazılmamış olabilir; kalanın kalitesi yerdeki satırdan okunur.
  const l = await vt.sorgu<{ malzemeId: number; konumId: number; partiId: number | null; statuId: number; kalite: KaliteDurumu; miktar: string }>(
    `WITH net AS (SELECT malzeme_id, konum_id, parti_id, statu_id, sum(m) AS m FROM (
       SELECT malzeme_id, hedef_konum_id AS konum_id, COALESCE(hedef_parti_id, parti_id) AS parti_id, hedef_statu_id AS statu_id, miktar AS m FROM stok_hareketi WHERE uretim_emri_id = $1
       UNION ALL SELECT malzeme_id, kaynak_konum_id, parti_id, kaynak_statu_id, -miktar FROM stok_hareketi WHERE uretim_emri_id = $1) x
     WHERE konum_id IS NOT NULL AND statu_id IS NOT NULL GROUP BY 1, 2, 3, 4 HAVING sum(m) > 0),
     satir AS (SELECT n.*, b.kalite_durumu, LEAST(b.miktar, n.m - COALESCE(sum(b.miktar) OVER (PARTITION BY b.malzeme_id, b.konum_id, b.parti_id, b.statu_id ORDER BY b.kalite_durumu ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0)) AS al
       FROM net n JOIN stok_bakiye b ON b.malzeme_id = n.malzeme_id AND b.konum_id = n.konum_id AND b.parti_id IS NOT DISTINCT FROM n.parti_id AND b.statu_id = n.statu_id AND b.miktar > 0)
     SELECT malzeme_id::int AS "malzemeId", konum_id::int AS "konumId", parti_id::int AS "partiId", statu_id::int AS "statuId", kalite_durumu AS kalite, al::text AS miktar FROM satir WHERE al > 0`, [uretimEmriId]);
  assert.ok(l.length > 0, 'işin yerde kalan parçası yok');
  await vt.tx(async (db) => {
    for (const x of l) {
      const ortak = { malzemeId: x.malzemeId, partiId: x.partiId, miktar: x.miktar, kisiId };
      await hareketYaz(db, hareket({ ...ortak, tur: 'cikis', cikisNedeni: 'diger', aciklama: 'ORN', uretimEmriId, partiSecimi: x.partiId === null ? null : 'kisi', kaynakKonumId: x.konumId, kaynakStatuId: x.statuId, kaynakKaliteDurumu: x.kalite }));
      await hareketYaz(db, hareket({ ...ortak, tur: 'giris', girisKaynagi: 'mal_kabul', partiSecimi: x.partiId === null ? null : 'giris', hedefKonumId: x.konumId, hedefStatuId: x.statuId, hedefKaliteDurumu: x.kalite }));
    }
  });
}

// describe içinde bir kez çağrılır: before ve after'ı kendisi kurar.
export function kararEksisiOrtami(onek: string) {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  let sira = 0;
  let projeId = 0;
  let tip = 0;
  let urun = 0;
  let hm = 0;
  let depo: Yer;
  let kalite: Yer;
  let freze: Yer;
  const statu = new Map<number, number>();
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const ekle = async (sql: string, p: readonly unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, [...p]))!.id;

  async function istek<T = unknown>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: object, istekKimligi: string = randomUUID()): Promise<Cevap<T>> {
    const baslik = { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: istekKimligi } : {}) };
    const yazilan = LOT_KOSUSU ? await lotuSoyle(o().sahip, yol, govde) as object | undefined : govde;
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: baslik, ...(yazilan === undefined ? {} : { payload: yazilan }) });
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
       VALUES ($1, $2, 'ORN-KE-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`orn-ke-${sira}`, tur, sira, JSON.stringify({ id: `orn-ke-${sira}`, com: { ad: `ORN ${tur}`, birim: 'adet' } }), kisiler.get('yonetici')]))!.no;
  };
  // İstasyon, stok konumu (ANA deposunda) ve makinesi.
  async function istasyon(tipi: IstasyonTipi): Promise<Yer> {
    sira += 1;
    const im = await ekle('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`KEM${sira}`, 'ORN merkez']);
    const id = await ekle('INSERT INTO istasyon (kod, ad, is_merkezi_id, tip) VALUES ($1, $2, $3, $4) RETURNING id', [`KES${sira}`, `ORN istasyon ${sira}`, im, tipi]);
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi', [id]);
    const konum = await ekle("INSERT INTO stok_konum (depo_id, kod, tur, istasyon_id) SELECT id, 'IST-' || $1::int, 'istasyon', $1::int FROM stok_depo WHERE kod = 'ANA' RETURNING id", [id]);
    return { id, konum, makine: await ekle('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`KEK${sira}`, 'Tezgah', id]) };
  }
  const tx = <T>(f: (db: Db) => Promise<T>): Promise<T> => o().vt.tx(f);
  const surumu = (id: number) => ekle('SELECT surum AS id FROM uretim_emri WHERE id = $1', [id]);
  const olur = async <T>(c: Promise<Cevap<T>>): Promise<T> => { const x = await c; assert.equal(x.durum, 200, JSON.stringify(x.govde)); return x.govde; };
  const makineEkle = async (istasyonId: number): Promise<number> => ekle('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`KEK${sira += 1}`, 'Tezgah', istasyonId]);
  const yeniFreze = async (): Promise<void> => { hm = await kart('hammadde'); freze = await istasyon('talasli'); };
  // Emir açılır; hammaddesi `hamYeri`ne satın alma lotuyla girer. Freze parçayı kendi yerinden alır: teslim alınmadan sayılan parça eksiye düşer.
  // girdisiz: hiçbir adımın girdisi yoktur, ürün son adımın sayımıyla girer. oncekiIstasyondan: giriş yeri seçilmez, taşınmamış parça önceki istasyondan alınıp sayılır.
  async function emirAc(adet: number, g: { ist?: Yer; parti?: number; hamYeri?: Yer; op30?: Yer; adimlar?: 2 | 4; birim?: string; oncekiIstasyondan?: true; girdisiz?: true; op20Ham?: true } = {}): Promise<Emir> {
    const ist = g.ist ?? await istasyon('talasli');
    const adim = (s: number, makine: number, bilesenler: IsEmriGirdisi['bilesenler'] = []): IsEmriGirdisi => ({
      sira: s, opNo: s * 10, ad: `Adım ${String(s * 10)}`, operasyonTipiId: tip, kaynak: { tur: 'makine', id: makine }, bilesenler, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
    });
    const planlamaci = await kisi('planlama_proje');
    const { uretimEmriId: id } = await tx(async (db) => uretimEmriAc(db, planlamaci, {
      projeId, malzemeNo: urun, adet, teslim: null, kaynakRotaRevizyonId: await ekle('SELECT id FROM rota_revizyonu WHERE malzeme_id = $1', [urun]),
      isEmirleri: [adim(1, ist.makine, g.girdisiz === true ? [] : [{ malzemeNo: hm, miktar: g.birim ?? '1' }]), adim(2, freze.makine, g.op20Ham === true ? [{ malzemeNo: hm, miktar: '1' }] : []), adim(3, (g.op30 ?? freze).makine), adim(4, freze.makine)].slice(0, g.adimlar ?? 3),
    }));
    let parti = g.parti;
    if (LOT_KOSUSU && g.hamYeri === undefined && g.girdisiz !== true && g.parti !== 0) parti = await lotaVer(id, ist, adet * Number(g.birim ?? '1'), parti);
    if (parti === undefined) {
      await olur(istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: hm, miktar: '40', konumId: (g.hamYeri ?? ist).konum }] }));
      parti = await ekle('SELECT max(id)::int AS id FROM stok_parti WHERE malzeme_id = $1', [hm]);
    }
    if (g.oncekiIstasyondan !== true) await girisSec(id, ist.konum, (g.op30 ?? freze).konum);
    return { id, ist, parti };
  }
  // Kapalı akıştaki gibi istasyona 40 girer. Test ortak parti verdiyse her iş gereği kadarını alır; parti başka işin lotu olduysa iş, o partiden
  // eksilen kadar kendi partisini alır. Toplam iki akışta aynıdır.
  const lotaVer = async (emir: number, ist: Yer, gereken: number, verilen: number | undefined): Promise<number> => {
    const sahip = o().sahip, miktar = String(Math.ceil((verilen === undefined ? Math.max(40, gereken) : gereken) * 1000 - 1e-6) / 1000), ver = (parti: number) => lotluVer(sahip, istek, { malzemeId: hm, miktar, emir, istasyonId: ist.id, parti, alan: 'alan' });
    if (verilen === undefined) return ver(await depoyaGir(sahip, istek, hm, miktar));
    if (await sahip.tek('SELECT 1 AS id FROM stok_teslim WHERE parti_id = $1 AND statu_id IS NULL LIMIT 1', [verilen]) === null) return ver(verilen);
    await olur(istek('yonetici', 'POST', '/stok/cikis', { malzemeId: hm, partiId: verilen, konumId: await depoGozu(sahip), miktar, cikisNedeni: 'diger', aciklama: 'ORN' }));
    return ver(await depoyaGir(sahip, istek, hm, miktar));
  };
  const girisSec = (id: number, op10Yeri: number, sonraki: number) => o().sahip.sorgu(
    `INSERT INTO rota_is_emri_yeri (is_emri_id, giris_konum_id, cikis_konum_id) SELECT id, CASE op_no WHEN 10 THEN $2::int WHEN 20 THEN $3::int ELSE $4::int END, NULL FROM uretim_emirleri_is_emri
      WHERE uretim_emri_id = $1 AND op_no IN (10, 20, 30, 40) ON CONFLICT DO NOTHING`, [id, op10Yeri, freze.konum, sonraki]);
  const basla = async (id: number): Promise<void> => { const op = await kisi('operator'); await tx((db) => emirBaslat(db, op, id)); };
  const bitir = async (id: number, isEmriId?: number): Promise<void> => { const op = await kisi('operator'); await tx((db) => emirBitir(db, op, id, undefined, undefined, isEmriId)); };
  const say = async (id: number, adet: number, tur: 'saglam' | 'hurda' = 'saglam'): Promise<void> => {
    const op = await kisi('operator');
    const neden = tur === 'hurda' ? { hurdaNedeniId: await ekle("SELECT id FROM hurda_nedeni WHERE kod = 'ORN-HN'") } : {};
    await tx((db) => operatorTerminaliyle(db, () => emirSayim(db, op, id, sayimGovdesi.parse({ tur, adet, ...neden }), { ilkParca: 'gerekmez' })));
  };
  const op10 = async (e: Emir, adet: number): Promise<void> => { await basla(e.id); await say(e.id, adet); await bitir(e.id); };
  // OP 30 birleşmiş emirde sayılır.
  const op30 = async (id: number, adet: number, hurda = 0): Promise<void> => {
    await bitir(id);
    await basla(id);
    await say(id, adet);
    if (hurda > 0) await say(id, hurda, 'hurda');
  };
  const ayir = async (id: number, adet: number): Promise<Kayit> => {
    const c = await olur(istek<{ kayitId: number; hedefEmir: { id: number } }>('operator', 'POST', `/uretim-emirleri/${String(id)}/hatali`, { hurdaNedeniKodu: 'ORN-HN', adet }));
    // Karar, parçanın işlendiği yerden ayrı istasyonda verilir.
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET istasyon_id = $2 WHERE id = (SELECT kalite_is_emri_id FROM uretim_emirleri_hatali_kaydi WHERE id = $1)', [c.kayitId, kalite.id]);
    return { kayit: c.kayitId, kol: c.hedefEmir.id };
  };
  const karar = async (k: Kayit, ne: HataliKarari): Promise<void> => {
    const yonetici = await kisi('yonetici');
    await tx((db) => hataliKarariVer(db, yonetici, k.kayit, { karar: ne, not: 'ORN not', ncrKimlik: null }));
  };
  // Kararı "rework" olan kolun rework adımı yapılır; kol OP 20'yi yeniden geçmeye hazırdır.
  const reworkYap = async (k: Kayit, adet: number): Promise<void> => {
    await karar(k, 'rework');
    const rw = await ekle("SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND tur = 'rework' ORDER BY sira LIMIT 1", [k.kol]);
    const makine = await makineEkle(freze.id);
    await olur(istek('yonetici', 'POST', `/adimli-emirler/${String(k.kol)}/is-emirleri/${String(rw)}/rework-adimi`, {
      ad: 'ORN rework', operasyonTipiId: tip, kaynak: { tur: 'makine', id: makine }, ayarSuresiDk: '1', birimSureDk: '1', terminGun: null, aciklama: null, surum: await surumu(k.kol) }));
    await basla(k.kol);
    await say(k.kol, adet);
    await bitir(k.kol);
    await kolMakinesi(k.kol);
  };
  const kolMakinesi = async (kol: number, opNo = 20, ist = freze): Promise<void> => {
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = $2, istasyon_id = $3 WHERE uretim_emri_id = $1 AND op_no = $4', [kol, await makineEkle(ist.id), ist.id, opNo]);
    await o().sahip.sorgu('UPDATE uretim_emri SET istasyon_id = $2 WHERE id = $1', [kol, ist.id]);
    await girisSec(kol, ist.konum, freze.konum);
  };
  const kolAyir = async (id: number, adet: number, birlesmeOpNo = 30, adimSira = 2, op10Yeri = freze): Promise<number> => {
    const c = await olur(istek<{ altEmirId: number }>('yonetici', 'POST', `/adimli-emirler/${String(id)}/bol`, { adimSira, adet, surum: await surumu(id), birlesmeOpNo }));
    await kolMakinesi(c.altEmirId, adimSira * 10, op10Yeri);
    return c.altEmirId;
  };
  const gonder = async (e: Emir, miktar: number, g: Partial<TeslimGonderGovdesi> = {}): Promise<Teslim> => (await olur(istek<TeslimCevabi>('yonetici', 'POST', '/stok/teslimler/gonder', {
    malzemeId: hm, miktar: String(miktar), statuId: statu.get(10), partiId: e.parti, kaynak: { istasyonId: e.ist.id }, hedef: { istasyonId: freze.id }, uretimEmriId: e.id,
    kartOnayi: true, not: null, kaynakKimligi: randomUUID(), ...g,
  }))).teslim;
  const isEmriNo = (id: number, opNo: number) => ekle('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [id, opNo]);
  // Fasoncu: firma ve stoktaki konumu.
  const fasonFirma = async (): Promise<number> => {
    const id = await ekle("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ($1, 'tedarikci', $2, true) RETURNING id", [`Deneme Fason ${String(sira += 1)}`, kisiler.get('yonetici')]);
    await o().sahip.sorgu("INSERT INTO stok_konum (depo_id, kod, tur, firma_id) SELECT id, 'FSN-' || $1::int, 'fason', $1::int FROM stok_depo WHERE kod = 'ANA'", [id]);
    if (await o().sahip.tek("SELECT id FROM stok_konum WHERE tur = 'karantina' AND aktif LIMIT 1") === null) await o().sahip.sorgu("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'KRN-KE', 'karantina' FROM stok_depo WHERE kod = 'ANA'");
    return id;
  };
  // OP 20'nin bir kısmı fasona ayrılır ve gönderilir; kolun kimliği döner.
  const kismiFason = async (id: number, adet: number, firmaId: number, gitsin = true): Promise<number> => {
    await olur(istek('yonetici', 'POST', `/adimli-emirler/${String(id)}/is-emirleri/${String(await isEmriNo(id, 20))}/kismi-fason`, { adet, firmaId, surum: await surumu(id) }));
    const kol = await ekle('SELECT max(id)::int AS id FROM uretim_emri WHERE ust_emir_id = $1', [id]);
    if (gitsin) await fasonaGonder(kol, adet);
    return kol;
  };
  const fasonaGonder = async (kol: number, adet: number): Promise<void> => {
    const g = await olur(istek<{ tasinamayan: number | null }>('yonetici', 'POST', `/adimli-emirler/${String(kol)}/is-emirleri/${String(await isEmriNo(kol, 20))}/fason-gidis`, { adet }));
    assert.equal(g.tasinamayan, 0);
  };
  // Dönüşün hizmet siparişi satırı.
  const donusSiparisi = async (): Promise<number> => {
    const n = (sira += 1);
    const sh = o().sahip;
    const hizmet = await ekle(`INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id, hizmet_yonu)
      VALUES ($1, 'hizmet', 'ORN-KE-', $2, 'aktif', $3, $4, $4, 'alinan') RETURNING no AS id`, [`orn-keh-${n}`, n, JSON.stringify({ id: `orn-keh-${n}`, com: { ad: 'Deneme kaplama' } }), kisiler.get('yonetici')]);
    const [t, kl, tk, katalog] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    await sh.sorgu("INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum) VALUES ($1, 2099, $2, 'Deneme talep', $3, $3, 'siparis_verildi')", [t, 90000 + n, kisiler.get('yonetici')]);
    await sh.sorgu('INSERT INTO satin_alma_katalog (id, malzeme_no) VALUES ($1, $2)', [katalog, hizmet]);
    await sh.sorgu("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, katalog_id) VALUES ($1, $2, 1, 'Deneme kalem', $3)", [t, kl, katalog]);
    await sh.sorgu("INSERT INTO satin_alma_teklif (talep_id, id, para_birimi, teklif_tarihi) VALUES ($1, $2, 'TRY', current_date)", [t, tk]);
    await sh.sorgu("INSERT INTO satin_alma_karar (talep_id, mod, karar_tarihi) VALUES ($1, 'bolunmus', current_date)", [t]);
    await sh.sorgu('INSERT INTO satin_alma_siparis (talep_id, teklif_id) VALUES ($1, $2)', [t, tk]);
    return ekle("INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim) VALUES ($1, $2, $3, 10, 'adet') RETURNING id", [t, tk, kl]);
  };
  // malzemeler: fason operasyonun ham maddesi için dönüş penceresinin sorduğu satırların cevabı.
  const fasondanDondu = async (kol: number, adet: number, malzemeId = hm, malzemeler?: readonly object[]): Promise<Cevap> => istek('yonetici', 'POST', '/stok/mal-kabul', {
    tur: 'satin_alma', satirlar: [{ malzemeId, miktar: String(adet), siparisSatirId: await donusSiparisi(), fasonIsi: { isEmriId: await isEmriNo(kol, 20), ...(malzemeler === undefined ? {} : { malzemeler }) } }],
  });
  const dondu = async (kol: number, adet: number): Promise<void> => { await olur(fasondanDondu(kol, adet)); };
  const girisKarari = async (kol: number, k: Partial<Record<'serbest' | 'sartli' | 'red', number>>): Promise<void> => {
    await olur(istek('yonetici', 'POST', `/kalite-merkezi/giris/fason/${String(await isEmriNo(kol, 20))}/karar`, { serbest: 0, sartli: 0, red: 0, not: null, ...k }));
  };
  // OP 20'nin lotsuz ürünü ana emrin adıyla yola çıkar.
  const urunuGonder = (id: number, miktar: number, hedef: Yer, kaliteDurumu: 'serbest' | 'sartli' = 'serbest', kaynak = freze) =>
    gonder({ id, ist: kaynak, parti: 0 }, miktar, { statuId: statu.get(20)!, partiId: null, hedef: { istasyonId: hedef.id }, kaliteDurumu });
  // Malzemenin toplamı, ayrılanlar ve Logo'ya giden fişlerin neti. Her çağrıda defter farkı sıfır, lotlu satır eksi değildir.
  const denge = async () => {
    const s = await o().vt.tek<{ toplam: string; ayrilan: string | null; fark: number; eksi: number; fis: string | null }>(
      `SELECT (SELECT sum(miktar) FROM stok_bakiye WHERE malzeme_id = $1)::text AS toplam,
              (SELECT string_agg(uretim_emri_id || ':' || COALESCE(statu_id, 0) || ':' || miktar, ',' ORDER BY uretim_emri_id, statu_id) FROM stok_rezerve WHERE malzeme_id = $1 AND miktar > 0) AS ayrilan,
              (SELECT count(*)::int FROM (${DEFTER_FARKI_SECIMI}) f WHERE f.malzeme_id = $1) AS fark,
              (SELECT count(*)::int FROM stok_bakiye WHERE malzeme_id = $1 AND parti_id IS NOT NULL AND miktar < 0) AS eksi,
              (SELECT string_agg(x.tur || ':' || x.net, ',' ORDER BY x.tur, x.net) FROM (SELECT f.tur, sum(CASE WHEN h.tur = 'geri_alma' THEN -h.miktar ELSE h.miktar END) AS net
                 FROM stok_malzeme_fisi_hareketi b JOIN stok_malzeme_fisi f ON f.id = b.fis_id JOIN stok_hareketi h ON h.id = b.hareket_id WHERE h.malzeme_id = $1 GROUP BY f.id, f.tur) x) AS fis`, [hm]);
    assert.deepEqual([s!.fark, s!.eksi], [0, 0], 'bakiye hareketlerin toplamına eşit, lotlu satır eksi değil');
    return { toplam: s!.toplam, ayrilan: s!.ayrilan, fis: s!.fis };
  };
  // Teslim alma toplamı, ayrılanları ve Logo fişinin netini değiştirmez.
  const alindi = async (t: Teslim, miktar: number | string): Promise<void> => {
    const once = await denge();
    await olur(istek('alan', 'POST', `/stok/teslimler/${String(t.id)}/teslim-al`, { surum: t.surum, alinan: String(miktar) }));
    assert.deepEqual(await denge(), once);
  };
  // girdi: OP 10 hâlinin frezedeki [lotlu, lotsuz] miktarı. urun: OP 20 hâlinin duranı. cikis: OP 20 hâlinden geri alınmamış sarf ve hurda.
  const durum = async () => {
    const g = await o().vt.tek<{ l: string; s: string }>(
      `SELECT COALESCE(sum(miktar) FILTER (WHERE parti_id IS NOT NULL), 0)::text AS l, COALESCE(sum(miktar) FILTER (WHERE parti_id IS NULL), 0)::text AS s
         FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3 AND kalite_durumu = 'serbest'`, [hm, freze.konum, statu.get(10)]);
    const urunler = await o().vt.sorgu<{ q: string; l: boolean; m: string }>(
      'SELECT kalite_durumu AS q, parti_id IS NOT NULL AS l, sum(miktar)::text AS m FROM stok_bakiye WHERE malzeme_id = $1 AND statu_id = $2 AND miktar <> 0 GROUP BY 1, 2 ORDER BY 1, 2', [hm, statu.get(20)]);
    const cikislar = await o().vt.sorgu<{ n: string; e: number; op: number | null; q: string; l: boolean; m: string }>(
      `SELECT h.cikis_nedeni AS n, h.uretim_emri_id AS e, i.op_no AS op, COALESCE(h.kaynak_kalite_durumu, 'serbest') AS q, h.parti_id IS NOT NULL AS l, sum(h.miktar)::text AS m
         FROM stok_hareketi h LEFT JOIN uretim_emirleri_is_emri i ON i.id = h.is_emri_id
        WHERE h.malzeme_id = $1 AND h.tur = 'cikis' AND h.kaynak_statu_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
        GROUP BY 1, 2, 3, 4, 5 ORDER BY 3, 1, 4, 5, 2`, [hm]);
    const lot = (l: boolean) => (l ? 'lotlu' : 'lotsuz');
    return {
      girdi: [Number(g!.l), Number(g!.s)], urun: urunler.map((x) => [x.q, lot(x.l), Number(x.m)]),
      cikis: cikislar.map((x) => [x.n, x.op, x.e, x.q, lot(x.l), Number(x.m)]),
    };
  };
  const hareketleri = (emirler: readonly number[]) => o().vt.sorgu('SELECT * FROM stok_hareketi WHERE uretim_emri_id = ANY($1::int[]) ORDER BY id', [[...emirler]]);
  // OP 10'dan `adet` parça yolda; alınmadan OP 20'de `saglam` sayılır, `hatali` ayrılır, kararı verilir.
  const alinmadan = async (saglam: number, hatali: number, ne: HataliKarari | null, g: { op30?: Yer } = {}) => {
    await yeniFreze();
    const e = await emirAc(saglam + hatali, g);
    await op10(e, saglam + hatali);
    const t = await gonder(e, saglam + hatali);
    await basla(e.id);
    if (saglam > 0) await say(e.id, saglam);
    const k = await ayir(e.id, hatali);
    if (ne !== null) await karar(k, ne);
    return { e, t, k };
  };

  before(async () => {
    ortam = await testVeritabaniKur(onek);
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    kisiler.set('yonetici', await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA })));
    await giris('yonetici', null);
    for (const rol of ['depo', 'operator', 'planlama_proje']) await giris(rol, rol);
    // Depoya giden teslimi gönderen alamaz; alan ikinci bir yöneticidir.
    await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Alan', kullaniciAdi: 'alan', parola: PAROLA }));
    await giris('alan', null);
    projeId = await ekle("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('STOK.KARAREKSI', 'ORN proje', $1) RETURNING id", [kisiler.get('yonetici')]);
    tip = await ekle("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('KE-TIP', 'ORN tipi', 'TAL') RETURNING id");
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-KE-', 0) ON CONFLICT (onek) DO NOTHING");
    urun = await kart('mamul');
    await ortam.sahip.sorgu(
      `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now())`, [urun, kisiler.get('yonetici')]);
    for (const op of [10, 20, 30]) {
      statu.set(op, await ekle("INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('ORN-HM', $1, $2, '#2F6FDE', 'HM') RETURNING id", [`OP ${op}`, `orn-ke-${op}`]));
    }
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo === urun ? statu.get(g.opNo) ?? null : null));
    adimCiktisiCozucusuKaydet(async () => null);
    await malKabulAlaniCiz(ortam.vt);
    if (LOT_KOSUSU) await lotAkisiAc(ortam.sahip, kisiler.get('yonetici')!);
    await ortam.sahip.sorgu(`INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('uretim-emirleri.uyari-parca-teslim', 'true', $1), ('uretim-emirleri.terminal-malzeme-yok', '"gec"', $1)`, [kisiler.get('yonetici')]);
    await ortam.sahip.sorgu("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('ORN-HN', 'ORN neden', 994)");
    depo = await istasyon('depo');
    kalite = await istasyon('talasli');
  });
  lotSayimiKur(() => ortam?.sahip);
  after(async () => {
    adimStatusuCozucusuKaydet(async () => null);
    adimCiktisiCozucusuKaydet(async () => null);
    await app?.close();
    await ortam?.kaldir();
  });

  return {
    yer: { get hm() { return hm; }, get depo() { return depo; }, get kalite() { return kalite; }, get freze() { return freze; } },
    alindi, alinmadan, ayir, basla, bitir, denge, dondu, durum, ekle, emirAc, fasonFirma, fasonaGonder, fasondanDondu, girisKarari, gonder, isEmriNo, kismiFason, surumu, hareketleri, istasyon, istek, karar, kart, kisi, kisiler, kolAyir, makineEkle, o, olur, op10, op30, reworkYap, say, statu, tx, urunuGonder, yeniFreze,
  };
}
