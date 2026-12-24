import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { istekBoyutlari } from './cekirdek/istek-olcumu.ts';
import { testVeritabaniKur } from './cekirdek/test-vt.ts';
import type { TestVeritabani } from './cekirdek/test-vt.ts';
import { uygulamaKur } from './cekirdek/uygulama.ts';
import type { Kullanici } from './cekirdek/yetki.ts';
import { kullaniciYukle, yoneticiOlustur } from './moduller/kisiler/disari.ts';
import { emirBaslat, emirBitir, emirSayim, uretimEmriAc } from './moduller/uretim-emirleri/disari.ts';
import type { IsEmriGirdisi } from './moduller/uretim-emirleri/disari.ts';
import { uygulamaSecenekleri } from './uygulama-secenekleri.ts';
import { oturumlariTazele } from './test-ortak.ts';

// Açık ya da biten her emri okuyan uçların sorgu sayısı emir sayısıyla büyümez: emir başına sorgu az emirde görünmez, atölyenin emri
// arttıkça sayfayı saniyelerce bekletir. Ölçü gerçek uygulamadadır (kablolama dahil), çünkü döngü çoğu kez iki modülün arasındaki bağdadır.
// Ana veri (ürün, rota, makine) baştan kurulur, ölçümler arasında yalnız emir eklenir; her emrin ürünü ve rotası ayrıdır.
const UCLAR = [
  '/api/adimli-emirler/adim-matrisi',
  '/api/adimli-emirler/elle-hareket/secenekler',
  '/api/akis/uretim-akisi/csv',
  '/api/kapanislar',
  '/api/plan/mesai-grup-sirasi',
  '/api/plan/mesai-saat-degerleri',
  '/api/plan/motor-yerlesimi',
  '/api/plan/planlama-calismasi',
  '/api/plan/planlama-kaynagi',
  '/api/plan/planlanabilirlik',
  '/api/satin-alma-dis-operasyonlar',
  '/api/satin-alma-on-talepleri',
  '/api/stok/uretim-emri-isleri',
  '/api/stok/uretim-girisi-tablosu?suzgec=hepsi',
] as const;
// Cevabı gün ya da kurulum özetidir, emir listelemez; hesabı yine bütün açık emirleri okur.
const EMIR_LISTELEMEYEN: readonly string[] = ['/api/plan/mesai-grup-sirasi', '/api/plan/mesai-saat-degerleri'];
const ILK = 2;
const HEPSI = 5;
const PAROLA = 'dogru-parola-1';

interface Urun { no: number; hammadde: number; revizyon: number }
interface Hazir { rotali: Urun; tek: Urun; makineler: [number, number] }

describe('toplu okuma uçları: sorgu sayısı emir sayısıyla büyümez (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yonetici: Kullanici;
  let cerez = '';
  let projeId = 0;
  let firmaId = 0;
  let tipId = 0;
  const istasyonlar: number[] = [];
  let sira = 0;
  const hazir: Hazir[] = [];
  const o = (): TestVeritabani => { if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ayarları).'); return ortam; };
  const ekle = async (sql: string, deger: unknown[] = []): Promise<number> => (await o().sahip.tek<{ id: number }>(sql, deger))!.id;

  async function kart(tur: 'hammadde' | 'mamul'): Promise<number> {
    sira += 1;
    return ekle(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'TOB-', $3, 'aktif', $4, $5, $5) RETURNING no AS id`,
      [`tob-${String(sira)}`, tur, sira, JSON.stringify({ id: `tob-${String(sira)}`, com: { ad: `ORN kart ${String(sira)}`, birim: 'adet' } }), yonetici.id]);
  }
  // Yürürlükteki rota; ilk adım hammaddeyi alır. Ara adımların statüsü bu revizyondan çözülür.
  async function urun(oplar: readonly number[], istasyon: number): Promise<Urun> {
    const [no, hammadde] = [await kart('mamul'), await kart('hammadde')];
    const revizyon = await ekle("INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, acan_kisi_id) VALUES ($1, 'mamul', 'A', $2) RETURNING id", [no, yonetici.id]);
    for (const [i, op] of oplar.entries()) {
      await o().sahip.sorgu('INSERT INTO rota_op_numarasi (malzeme_id, op_no, ilk_revizyon_id) VALUES ($1, $2, $3)', [no, op, revizyon]);
      const adim = await ekle(
        'INSERT INTO rota_adimi (revizyon_id, malzeme_id, op_no, sira, operasyon_tipi_id, ad) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id', [revizyon, no, op, i + 1, tipId, `Adım ${String(op)}`]);
      if (i === 0) await o().sahip.sorgu('INSERT INTO rota_bileseni (adim_id, malzeme_id, miktar) VALUES ($1, $2, 1)', [adim, hammadde]);
    }
    await o().sahip.sorgu("UPDATE rota_revizyonu SET durum = 'onay_bekliyor', gonderen_kisi_id = $2, gonderme = now() WHERE id = $1", [revizyon, yonetici.id]);
    await o().sahip.sorgu("UPDATE rota_revizyonu SET durum = 'onayli', onaylayan_kisi_id = $2, onaylama = now(), dort_gozsuz_onay = true WHERE id = $1", [revizyon, yonetici.id]);
    await o().sahip.sorgu("UPDATE rota_revizyonu SET durum = 'yururlukte', yururluge_alan_kisi_id = $2, yururluge_alma = now() WHERE id = $1", [revizyon, yonetici.id]);
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, miktar, ilk_giris) SELECT $1, id, '100', now() FROM stok_konum WHERE istasyon_id = $2", [hammadde, istasyon]);
    return { no, hammadde, revizyon };
  }
  const adim = (i: number, op: number, kaynak: IsEmriGirdisi['kaynak'], girdi?: number): IsEmriGirdisi => ({
    sira: i, opNo: op, ad: `Adım ${String(op)}`, operasyonTipiId: tipId, kaynak, ayarSuresiDk: kaynak?.tur === 'makine' ? '10' : null, birimSureDk: kaynak?.tur === 'makine' ? '1' : null,
    terminGun: kaynak?.tur === 'fason' ? 5 : null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
    bilesenler: girdi === undefined ? [] : [{ malzemeNo: girdi, miktar: '1' }],
  });

  // Bir takım: ilk adımı planda bölünmüş ve sayılmış, fasonu ve son adımı bekleyen açık emir; ayrıca biten tek adımlı emir (kapanışı açık).
  async function emirleriAc(h: Hazir): Promise<void> {
    const tx = o().vt.tx;
    const acik = await tx((db) => uretimEmriAc(db, yonetici, {
      malzemeNo: h.rotali.no, adet: 10, teslim: null, kaynakRotaRevizyonId: h.rotali.revizyon, projeId,
      isEmirleri: [adim(1, 10, { tur: 'makine', id: h.makineler[0] }, h.rotali.hammadde), adim(2, 20, { tur: 'fason', id: firmaId }), adim(3, 30, { tur: 'makine', id: h.makineler[1] })],
    }));
    const ilk = acik.isEmriIdleri[0]!;
    await o().sahip.sorgu(
      "INSERT INTO plan_yerlesimi (is_emri_id, makine_id, baslangic, bitis, yazan_kisi_id) VALUES ($1, $2, now(), now() + interval '2 hours', $3)", [ilk, h.makineler[0], yonetici.id]);
    for (const no of [1, 2]) {
      await o().sahip.sorgu(
        `INSERT INTO plan_yerlesim_parcasi (is_emri_id, parca_no, adet, makine_id, baslangic, bitis) VALUES ($1, $2, 5, $3, now(), now() + interval '1 hour')`,
        [ilk, no, h.makineler[no - 1]]);
    }
    await tx((db) => emirBaslat(db, yonetici, acik.uretimEmriId, [h.makineler[0]], undefined, ilk));
    await tx((db) => emirSayim(db, yonetici, acik.uretimEmriId, { tur: 'saglam', adet: 4 }, { isEmriId: ilk, ilkParca: 'gerekmez' }));

    const biten = await tx((db) => uretimEmriAc(db, yonetici, {
      malzemeNo: h.tek.no, adet: 3, teslim: null, kaynakRotaRevizyonId: h.tek.revizyon, projeId, isEmirleri: [adim(1, 10, { tur: 'makine', id: h.makineler[1] }, h.tek.hammadde)],
    }));
    const tek = biten.isEmriIdleri[0]!;
    await tx((db) => emirBaslat(db, yonetici, biten.uretimEmriId, [h.makineler[1]], undefined, tek));
    await tx((db) => emirSayim(db, yonetici, biten.uretimEmriId, { tur: 'saglam', adet: 3 }, { isEmriId: tek, ilkParca: 'gerekmez' }));
    await tx((db) => emirBitir(db, yonetici, biten.uretimEmriId, undefined, undefined, tek));
  }

  const sorguToplami = (yol: string): number => istekBoyutlari().find((b) => b.yontem === 'GET' && b.yol === yol.split('?', 1)[0])?.toplamSorgu ?? 0;
  async function olc(yol: string): Promise<{ sorgu: number; bayt: number }> {
    const oku = async () => {
      const c = await app.inject({ method: 'GET', url: yol, headers: { cookie: cerez } });
      assert.equal(c.statusCode, 200, `${yol}: ${c.body.slice(0, 300)}`);
      return c.body.length;
    };
    // İlk istek süreç belleklerini doldurur; ölçü ikincisidir.
    await oku();
    await oturumlariTazele(ortam!.vt);
    const once = sorguToplami(yol);
    const bayt = await oku();
    await new Promise((r) => { setImmediate(r); });
    return { sorgu: sorguToplami(yol) - once, bayt };
  }

  before(async () => {
    ortam = await testVeritabaniKur('toplu_okuma_buyumesi');
    const { sahip, vt, ayar } = ortam;
    yonetici = (await vt.tx(async (db) => kullaniciYukle(db, await yoneticiOlustur(db, { ad: 'ORN yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }))))!;
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('TOB-', 0)");
    projeId = await ekle("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ORN.TOB', 'ORN proje', $1) RETURNING id", [yonetici.id]);
    firmaId = await ekle("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ('ORN fasoncu', 'tedarikci', $1, true) RETURNING id", [yonetici.id]);
    tipId = await ekle("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('TOB', 'ORN tip', 'TAL') RETURNING id");
    const merkez = await ekle("INSERT INTO is_merkezi (kod, ad) VALUES ('TOBM', 'ORN merkez') RETURNING id");
    for (const kod of ['TOB1', 'TOB2']) istasyonlar.push(await ekle('INSERT INTO istasyon (kod, ad, is_merkezi_id, aktif) VALUES ($1, $2, $3, true) RETURNING id', [kod, `ORN ${kod}`, merkez]));
    await sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT $1, unnest($2::int[])', [yonetici.id, istasyonlar]);
    await sahip.sorgu(`INSERT INTO stok_konum (depo_id, kod, tur, ad, istasyon_id) SELECT d.id, 'IST-' || i, 'istasyon', 'ORN istasyon', i FROM stok_depo d, unnest($1::int[]) i WHERE d.kod = 'ANA'
      ON CONFLICT ON CONSTRAINT stok_konum_istasyon_tek DO NOTHING`, [istasyonlar]);
    for (let i = 0; i < HEPSI; i += 1) {
      const makine = (n: number) => ekle('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`TOB-${String(i)}-${String(n)}`, 'ORN tezgah', istasyonlar[n]]);
      hazir.push({ rotali: await urun([10, 20, 30], istasyonlar[0]!), tek: await urun([10], istasyonlar[1]!), makineler: [await makine(0), await makine(1)] });
    }
    app = await uygulamaKur(uygulamaSecenekleri(vt, ayar));
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: PAROLA } });
    cerez = String(g.headers['set-cookie']).split(';')[0]!;
  });
  after(async () => { await app?.close(); await ortam?.kaldir(); });

  test(`${String(ILK)} takım emirle ${String(HEPSI)} takım emir aynı sayıda sorguyla okunur`, async () => {
    for (const h of hazir.slice(0, ILK)) await emirleriAc(h);
    const az = new Map<string, { sorgu: number; bayt: number }>();
    for (const yol of UCLAR) az.set(yol, await olc(yol));
    for (const h of hazir.slice(ILK)) await emirleriAc(h);
    const buyuyen: string[] = [];
    for (const yol of UCLAR) {
      const [once, sonra] = [az.get(yol)!, await olc(yol)];
      assert.ok(once.sorgu > 0, `${yol}: sorgu sayılmadı`);
      if (!EMIR_LISTELEMEYEN.includes(yol)) assert.ok(sonra.bayt > once.bayt, `${yol}: eklenen emirler cevapta yok (${String(once.bayt)}, ${String(sonra.bayt)} bayt)`);
      if (sonra.sorgu > once.sorgu) buyuyen.push(`${yol}: ${String(once.sorgu)} -> ${String(sonra.sorgu)}`);
    }
    assert.deepEqual(buyuyen, []);
  });
});
