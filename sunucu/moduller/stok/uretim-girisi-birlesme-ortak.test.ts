// 5381 testlerinin ortak kurulumu: hatalı parçası bir operasyonda katılacak emir, tablodan yazma ve ret yardımcıları. Her dosya kendi
// veritabanını açar. Emirler gerçek komutlarla açılır, sayılır ve biter; stok gerçek hareketlerdir. Veriler uydurmadır (ORN-).
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { after, before } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur, type TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { TeslimCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { UretimGirisiCevabi, UretimGirisiKaydetCevabi, UretimGirisiKontrolCevabi, UretimGirisiOperasyonu } from '#paylasilan/sozlesme/uretim-girisi.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { elleIlkParcaCozucusu, emirBaslat, emirBitir, emirSayim, sayimKanaliyla, testAcilisKontrolModeli, uretimEmriAc, hataliKarariVer, type IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import { adimStatusuCozucusuKaydet } from './servis.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';

const PAROLA = 'dogru-parola-1';
type Hata = { hata?: string; mesaj?: string; alan?: string; ayrinti?: unknown };
export type Toplam = { eski: number | null; yeni: number };
export type Op = { isEmriId: number; giden?: Toplam; siparisSatirId?: number; hedefKonumId?: number; saglam?: Toplam; hurda?: Toplam; bitir?: boolean };

// describe içinde bir kez çağrılır: before ve after'ı kendisi kurar.
export function birlesmeOrtami(vtAdi: string) {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  const cerezler = new Map<string, string>();
  const kisiler = new Map<string, number>();
  let [projeId, sira, tip, ym, hm, rev, kabul, neden] = [0, 0, 0, 0, 0, 0, 0, 0];
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const no = async (sql: string, deger: unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, deger))!.id;

  async function istek<T>(kim: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown, kimlik: string = randomUUID()): Promise<{ durum: number; govde: T & Hata; ham: string }> {
    const baslik = { cookie: cerezler.get(kim) ?? '', ...(yontem === 'POST' ? { [ISTEK_KIMLIGI_BASLIGI]: kimlik } : {}) };
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: baslik, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T & Hata, ham: c.body };
  }
  async function kisiEkle(ad: string, rolKodu: string | null): Promise<void> {
    const yonetici = kisiler.get('yonetici');
    kisiler.set(ad, await o().vt.tx(async (db) => {
      const y = await yoneticiOlustur(db, { ad: `ORN ${ad}`, kullaniciAdi: ad, parola: PAROLA });
      if (rolKodu !== null) {
        await rolAta(db, yonetici!, y, await no('SELECT id FROM rol WHERE kod = $1', [rolKodu]));
        await rolAl(db, yonetici!, y, await no("SELECT id FROM rol WHERE kod = 'yonetici'"));
      }
      return y;
    }));
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: ad, parola: PAROLA } });
    assert.equal(g.statusCode, 200);
    cerezler.set(ad, String(g.headers['set-cookie']).split(';')[0] ?? '');
  }
  async function kart(tur: 'hammadde' | 'yarimamul'): Promise<number> {
    sira += 1;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'ORN-UG-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`orn-ug-${sira}`, tur, sira, JSON.stringify({ id: `orn-ug-${sira}`, com: { ad: `ORN ${tur}`, birim: tur === 'hammadde' ? 'kg' : 'adet' } }), kisiler.get('yonetici')]))!.no;
  }
  async function istasyon(): Promise<{ id: number; makine: number }> {
    sira += 1;
    const im = await no('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`ORNM${sira}`, 'ORN merkez']);
    const id = await no('INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ($1, $2, $3, true) RETURNING id', [`ORNI${sira}`, `ORN istasyon ${sira}`, im]);
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi', [id]);
    return { id, makine: await no('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`ORNT${sira}`, 'ORN tezgâh', id]) };
  }

  async function hammaddeVer(istasyonId: number, miktar: string): Promise<void> {
    const mk = await istek('yonetici', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: hm, miktar }] });
    assert.equal(mk.durum, 200, mk.ham);
    await istasyonaTasi(istasyonId, miktar, null);
  }
  async function istasyonaTasi(istasyonId: number, miktar: string, statuId: number | null, uretimEmriId?: number): Promise<void> {
    const t = await istek<TeslimCevabi>('yonetici', 'POST', '/stok/teslimler/gonder', {
      malzemeId: hm, miktar, statuId, not: null, kaynakKimligi: randomUUID(), kaynak: { konumId: kabul }, hedef: { istasyonId }, ...(uretimEmriId === undefined ? {} : { uretimEmriId }),
    });
    assert.equal(t.durum, 200, t.ham);
    // Kabul alanında önceki emirlerden kalan lot varsa gönderim lot lot ayrı teslim açar.
    for (const x of [t.govde.teslim, ...(t.govde.ekTeslimler ?? [])]) {
      const al = await istek('yonetici', 'POST', `/stok/teslimler/${x.id}/teslim-al`, { surum: x.surum, alinan: x.miktar });
      assert.equal(al.durum, 200, al.ham);
    }
  }

  const firmaAc = async (): Promise<number> => {
    sira += 1;
    return no("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ($1, 'tedarikci', $2, true) RETURNING id", [`ORN Fasoncu ${sira}`, kisiler.get('yonetici')]);
  };
  // Şablon: m iç operasyon, h dönüşü yalnız adet ve hasar denetimiyle giren fason, f dönüşü kalite kararına giren fason. İlk operasyon iç
  // operasyondur; hammaddesi verilir. dalli: OP 10 ile 20 bir dal, OP 30 öteki dal, OP 40 ikisini birleştirir.
  async function ac(sablon: ('m' | 'h' | 'f')[], adet = 10, bagimlilik: 'bekleyen' | 'akisli' = 'bekleyen', dalli = false): Promise<{ id: number; ie: number[] }> {
    const isEmirleri: IsEmriGirdisi[] = [];
    const istasyonlar: number[] = [];
    for (const [i, tur] of sablon.entries()) {
      const y = tur === 'm' ? await istasyon() : null;
      const kok = i === 0 || (dalli && i === 2);
      if (kok) istasyonlar.push(y!.id);
      isEmirleri.push({
        sira: i + 1, opNo: (i + 1) * 10, ad: `ORN adım ${i + 1}`, operasyonTipiId: tip, kaynak: y === null ? { tur: 'fason', id: await firmaAc() } : { tur: 'makine', id: y.makine },
        ayarSuresiDk: y === null ? null : '10', birimSureDk: y === null ? null : '1', terminGun: y === null ? 5 : null, bagimlilik: i === 0 ? 'bekleyen' : bagimlilik, devirAdedi: i > 0 && bagimlilik === 'akisli' ? 1 : null, talimatSurumu: null,
        kontrolListesi: [], bilesenler: kok ? [{ malzemeNo: hm, miktar: '0.1' }] : [], ...(tur === 'h' ? { donusKontrolu: 'adet_hasar' as const } : {}),
        ...(dalli ? { ...(i < 3 ? { dal: i < 2 ? 'A' : 'B' } : {}), onculler: [[], [10], [], [20, 30]][i]!.map((opNo) => ({ opNo, tur: 'bekleyen' as const, devirAdedi: null })) } : {}),
      });
    }
    const planci = await yukle('planlama');
    testAcilisKontrolModeli('karantina');
    const r = await o().vt.tx((db) => uretimEmriAc(db, planci, { projeId, malzemeNo: ym, adet, teslim: null, kaynakRotaRevizyonId: rev, stoktanRezerve: false, isEmirleri }));
    for (const id of istasyonlar) await hammaddeVer(id, String(adet / 5));
    return { id: r.uretimEmriId, ie: [...r.isEmriIdleri] };
  }
  const terminal = {
    say: async (id: number, isEmriId: number, adet: number, baslat = true) => { const y = await yukle('yonetici'); await o().vt.tx((db) => sayimKanaliyla(db, 'terminal', async () => {
      if (baslat) await emirBaslat(db, y, id, undefined, undefined, isEmriId);
      await emirSayim(db, y, id, { tur: 'saglam', adet }, { isEmriId, ilkParca: 'gerekmez' });
    })); },
    basla: async (id: number, isEmriId: number) => { const y = await yukle('yonetici'); await o().vt.tx((db) => emirBaslat(db, y, id, undefined, undefined, isEmriId)); },
    bitir: async (id: number, isEmriId: number) => { const y = await yukle('yonetici'); await o().vt.tx((db) => sayimKanaliyla(db, 'terminal', () => emirBitir(db, y, id, undefined, undefined, isEmriId))); },
  };
  // Ara parça: son operasyon dışında her operasyon parçayı kendi statüsüne çevirir, sonraki operasyon oradan alır.
  async function statuler(): Promise<void> {
    const idler = new Map<number, number>();
    for (const opNo of [10, 20, 30]) {
      idler.set(opNo, await no("INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('HM', $1, $2, '#2F6FDE', 'HM') RETURNING id",
        [`ORN OP ${opNo}`, `uretim-${randomBytes(4).toString('hex')}`]));
    }
    adimStatusuCozucusuKaydet(async (db, g) => {
      const son = await db.tek<{ n: number }>( // kolun son operasyonu, katılacağı emrin son operasyonu değildir
        'SELECT max(i.op_no)::int AS n FROM uretim_emri e JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id IN (e.id, e.ust_emir_id) WHERE e.id = $1', [g.uretimEmriId]);
      return g.opNo === son?.n ? null : idler.get(g.opNo) ?? null;
    });
  }
  const yukle = async (ad: string) => (await o().vt.tx((db) => kullaniciYukle(db, kisiler.get(ad)!)))!;

  const oplar = async (id: number): Promise<UretimGirisiOperasyonu[]> => {
    const c = await istek<UretimGirisiCevabi>('yonetici', 'GET', `/stok/uretim-girisi-tablosu?suzgec=hepsi&sayfaBoyu=200&ara=${encodeURIComponent(await emirNo(id))}`);
    assert.equal(c.durum, 200, c.ham);
    return c.govde.satirlar.find((x) => x.emirId === id)!.operasyonlar;
  };
  const sayilar = async (id: number) => (await oplar(id)).map((x) => [x.gelen, x.giden, x.saglam, x.hurda, x.durum]);
  // Kolun adedi tablodan yazılmaz: kabul edilen parça birleşmenin kaydığı operasyonları kendi kolunda, terminalde ve firmada yapar. Fasondan
  // dönen parça sonraki iç operasyonun istasyonuna taşınır.
  async function koluIlerlet(kol: number, adet: number): Promise<void> {
    const oku = () => o().sahip.sorgu<{ id: number; opNo: number; fason: boolean; durum: string; istasyonId: number | null }>(
      'SELECT i.id, i.op_no AS "opNo", i.fason_firma_id IS NOT NULL AS fason, i.durum, i.istasyon_id AS "istasyonId" FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = $1 ORDER BY i.sira', [kol]);
    const adimlar = await oku();
    for (const [i, a] of adimlar.entries()) {
      if (a.durum === 'tamam') continue;
      if (a.fason) {
        const malzemeId = i === adimlar.length - 1 && !(await emir(kol)).birlesme ? ym : hm;
        for (const [yol, g] of [
          [`/adimli-emirler/${kol}/is-emirleri/${a.id}/fason-gidis`, { adet, engelOnayi: true }],
          ['/stok/mal-kabul', { tur: 'satin_alma', satirlar: [{ malzemeId, miktar: String(adet), fasonIsi: { isEmriId: a.id } }] }],
        ] as const) { const r = await istek('yonetici', 'POST', yol, g); assert.equal(r.durum, 200, r.ham); }
        if ((await oku())[i]!.durum !== 'tamam') { const r = await istek('yonetici', 'POST', `/adimli-emirler/${kol}/is-emirleri/${a.id}/fason-tamamla`, {}); assert.equal(r.durum, 200, r.ham); }
        continue;
      }
      if (adimlar[i - 1]?.fason === true) {
        const statu = await no('SELECT id FROM recete_rota_statu WHERE ad = $1', [`ORN OP ${adimlar[i - 1]!.opNo}`]);
        await istasyonaTasi(a.istasyonId!, String(adet / 10), statu, kol);
      }
      await terminal.say(kol, a.id, adet);
      await terminal.bitir(kol, a.id);
    }
  }
  const govde = (operasyonlar: Op[], ek: Record<string, unknown> = {}) => ({ operasyonlar, operatorId: null, tarih: null, neden: null, hurdaNedeniId: null, ...ek });
  const kontrol = (g: unknown, kim = 'yonetici') => istek<UretimGirisiKontrolCevabi>(kim, 'POST', '/stok/uretim-girisi-tablosu/kontrol', g);
  const kaydet = (g: Record<string, unknown>, kim = 'yonetici', kimlik?: string) => istek<UretimGirisiKaydetCevabi>(kim, 'POST', '/stok/uretim-girisi-tablosu/kaydet', { onaylanan: [], ...g }, kimlik);
  // Yazan her yolun iz bıraktığı tablolar: hiçbiri değişmediyse hiçbir şey yazılmamıştır.
  const izler = async () => (await o().sahip.tek<Record<string, string>>(
    `SELECT (SELECT count(*) FROM uretim_sayimi) AS sayim, (SELECT count(*) FROM stok_hareketi) AS hareket, (SELECT count(*) FROM uretim_emirleri_elle_hareket) AS elle,
            (SELECT count(*) FROM bildirim_kaydi) AS bildirim, (SELECT count(*) FROM uretim_kaydi) AS kayit, (SELECT sum(surum) FROM uretim_emri) AS surum,
            (SELECT sum(surum) FROM uretim_emirleri_is_emri) AS adim, (SELECT COALESCE(sum(miktar), 0) FROM stok_bakiye) AS bakiye,
            (SELECT COALESCE(sum(miktar), 0) FROM stok_rezerve) AS ayrilan, (SELECT count(*) FROM stok_fis) AS fis, (SELECT count(*) FROM uretim_emirleri_fason_hareketi) AS fason,
            (SELECT count(*) FROM stok_mal_kabul) AS belge, (SELECT count(*) FROM satin_alma_teslim) AS teslim, (SELECT count(*) FROM sevkiyat_bekleyen) AS kalem`))!;
  before(async () => {
    ortam = await testVeritabaniKur(vtAdi);
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    elleIlkParcaCozucusu(async () => 'gerekmez');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    await kisiEkle('yonetici', null);
    await kisiEkle('planlama', 'planlama_proje');
    await ortam.sahip.sorgu("INSERT INTO rol_islemi (rol_id, islem) SELECT id, 'terminal.uret' FROM rol WHERE kod = 'planlama_proje' ON CONFLICT DO NOTHING");
    for (const [kim, eksik] of [['uretimsiz', 'terminal.uret'], ['fasonsuz', 'uretim-emirleri.fason']] as const) {
      await kisiEkle(kim, 'planlama_proje');
      await ortam.sahip.sorgu('INSERT INTO kisi_islem_kisiti (kisi_id, islem, alan_id) VALUES ($1, $2, $3)', [kisiler.get(kim), eksik, kisiler.get('yonetici')]);
    }
    projeId = await no("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORN.UGB', 'ORN proje', $1) RETURNING id", [kisiler.get('yonetici')]);
    tip = await no("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('ORNUGB', 'ORN tip', 'TAL') RETURNING id");
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('ORN-UG-', 0) ON CONFLICT (onek) DO NOTHING");
    [ym, hm] = [await kart('yarimamul'), await kart('hammadde')];
    rev = await no(
      `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'yarimamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id`,
      [ym, kisiler.get('yonetici')]);
    await malKabulAlaniCiz(ortam.vt);
    await statuler();
    await ortam.sahip.sorgu("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'ORN-KRN', 'karantina' FROM stok_depo WHERE kod = 'ANA'");
    neden = await no("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('ORN-5381', 'ORN neden', 953) RETURNING id");
    kabul = await no("SELECT id FROM stok_konum WHERE kod = 'KABUL'");
  });
  after(async () => { adimStatusuCozucusuKaydet(async () => null); elleIlkParcaCozucusu(null); await ortam?.kaldir(); });


  const t = (eski: number | null, yeni: number): Toplam => ({ eski, yeni });
  const uretenle = () => ({ operatorId: kisiler.get('yonetici') });
  // Kontrolün söylediği engelleri onaylayıp kaydeder; kontrol iz bırakmaz.
  async function yaz(g: ReturnType<typeof govde>, kim = 'yonetici'): Promise<{ k: UretimGirisiKontrolCevabi; y: UretimGirisiKaydetCevabi }> {
    const once = await izler();
    const k = await kontrol(g, kim);
    assert.equal(k.durum, 200, k.ham);
    assert.deepEqual(await izler(), once, 'kontrol iz bırakmaz');
    const y = await kaydet({ ...g, onaylanan: k.govde.engeller }, kim);
    assert.equal(y.durum, 200, y.ham);
    return { k: k.govde, y: y.govde };
  }
  async function reddedilir(g: ReturnType<typeof govde>, durum: number, ileti: RegExp, kim = 'yonetici'): Promise<void> {
    const once = await izler();
    for (const c of [await kontrol(g, kim), await kaydet(g, kim)]) {
      assert.equal(c.durum, durum, c.ham);
      assert.match(c.govde.mesaj ?? '', ileti);
    }
    assert.deepEqual(await izler(), once, 'ret iz bırakmaz');
  }
  // Görülen toplamlarıyla yalnız bitirme isteği.
  const bitirme = async (id: number, isEmriId: number): Promise<Op> => {
    const op = (await oplar(id)).find((x) => x.isEmriId === isEmriId)!;
    const ayni = (n: number | null): Toplam => t(n, n ?? 0);
    return { isEmriId, ...(op.fason ? { giden: ayni(op.giden) } : {}), saglam: ayni(op.saglam), hurda: ayni(op.hurda), bitir: true };
  };
  const satir = async (id: number, isEmriId: number) => (await oplar(id)).find((x) => x.isEmriId === isEmriId)!;
  const emirNo = async (id: number) => (await o().sahip.tek<{ n: string }>('SELECT emir_no AS n FROM uretim_emri WHERE id = $1', [id]))!.n;
  const surum = async (id: number) => (await o().sahip.tek<{ s: number }>('SELECT surum AS s FROM uretim_emri WHERE id = $1', [id]))!.s;
  const emir = async (id: number) => (await o().sahip.tek<{ birlesme: number | null; katildi: boolean; durum: string }>('SELECT birlesme_op_no AS birlesme, birlestigi_emir_id IS NOT NULL AS katildi, durum FROM uretim_emri WHERE id = $1', [id]))!;
  const adimlari = async (id: number) => (await o().sahip.sorgu<{ op: number }>("SELECT op_no AS op FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND tur = 'rota' ORDER BY sira", [id])).map((x) => x.op);
  const ayir = async (id: number, isEmriId: number, adet = 1): Promise<{ kol: number; kayit: number }> => {
    const h = await istek<{ kayitId: number; hedefEmir: { id: number } }>('yonetici', 'POST', `/uretim-emirleri/${id}/hatali`, { hurdaNedeniKodu: 'ORN-5381', adet, isEmriId });
    assert.equal(h.durum, 200, h.ham);
    return { kol: h.govde.hedefEmir.id, kayit: h.govde.kayitId };
  };
  const karar = async (kayitId: number, k: 'kabul' | 'hurda' | 'rework') => { const y = await yukle('yonetici'); await o().vt.tx((db) => hataliKarariVer(db, y, kayitId, { karar: k, not: k === 'kabul' ? 'ORN kabul' : null, ncrKimlik: null })); };
  const birlesmePlani = async (kol: number, birlesmeOpNo: number | null) => { const r = await istek('yonetici', 'POST', `/adimli-emirler/${kol}/birlesme-plani`, { birlesmeOpNo, surum: await surum(kol) }); assert.equal(r.durum, 200, r.ham); };
  // 10 adetlik işin 1 parçası OP 10'da hatalı ayrılır, OP 10 kalan 9 ile biter: kol OP 20'de katılacaktır.
  async function bekleyenli(sablon: ('m' | 'h' | 'f')[], hatali = 1): Promise<{ id: number; ie: number[]; kol: number; kayit: number }> {
    const e = await ac(sablon);
    await terminal.say(e.id, e.ie[0]!, 10 - hatali);
    const h = await ayir(e.id, e.ie[0]!, hatali);
    await terminal.bitir(e.id, e.ie[0]!);
    assert.equal((await emir(h.kol)).birlesme, 20);
    return { ...e, ...h };
  }

  return { o, no, istek, ac, terminal, yukle, kisiler, oplar, sayilar, satir, govde, kontrol, kaydet, izler, t, uretenle, yaz, reddedilir, bitirme, emirNo, surum, emir, adimlari, ayir, karar, birlesmePlani, bekleyenli, koluIlerlet, hurdaNedeni: () => neden, hammadde: () => hm };
}
