import assert from 'node:assert/strict';
import { OPERATOR_UYARILARI } from '#paylasilan/sozlesme/operator-uyarilari.ts';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kararliSayimiSonuclandir, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';

const PAROLA = 'dogru-parola-1';

interface Cevap<T = unknown> { durum: number; govde: T }

describe('lot kararı terminalden ve emrin kalite sayfasından (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let denemeProjeId = 0;
  let operatorId = 0;
  let yonetici = '';
  let operator = '';
  let istasyonId = 0;
  let merkezId = 0;
  let istasyonKodu = '';
  let hurdaKodu = '';
  let sayac = 0;

  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };

  async function girisCerezi(kullaniciAdi: string): Promise<string> {
    const cevap = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(cevap.statusCode, 200);
    return String(cevap.headers['set-cookie']).split(';')[0] ?? '';
  }

  async function istek<T = unknown>(cerez: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap<T>> {
    const cevap = await app.inject({
      method: yontem, url: `/api${yol}`, headers: { cookie: cerez, ...(yontem === 'POST' && (yol === '/uretim-emirleri' || yol === '/adimli-emirler/rotasiz' || yol.endsWith('/hatali') || /\/hatali-kayitlari\/\d+\/iptal$/.test(yol) || yol.endsWith('/numune-plani') || yol.startsWith('/arkon/kontrol-lotlari/') || yol.startsWith('/plan/') || /^\/adimli-emirler\/\d+\/(bol|birlestir|adim-ekle|adim-adaylari|partilere-dagit|elle-hareket|elle-duzeltme)$/.test(yol) || /^\/kalite-merkezi\/ilk-parca\/\d+\/karar$/.test(yol) || yol.startsWith('/kalite-merkezi/studyo/')) ? { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() } : {}) },
      ...(govde === undefined ? {} : { payload: govde as object }),
    });
    return { durum: cevap.statusCode, govde: (cevap.body ? cevap.json() : undefined) as T };
  }

  async function kisiKur(kullaniciAdi: string, islemler: string[]): Promise<string> {
    const yoneticiRolu = await vt().tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    const gecici = await vt().tek<{ id: number }>('INSERT INTO rol (kod, ad) VALUES ($1, $2) RETURNING id', [`gecici_${kullaniciAdi}`, kullaniciAdi]);
    if (!yoneticiRolu || !gecici) throw new Error('rol kurulamadı');
    for (const islem of islemler) await vt().sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2)', [gecici.id, islem]);
    await vt().tx(async (db) => {
      const id = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, id, gecici.id);
      await rolAl(db, yoneticiId, id, yoneticiRolu.id);
    });
    return girisCerezi(kullaniciAdi);
  }

  // Aynı istasyonda tek başlamış emir olur: her test kendi istasyonunu kurar.
  async function yeniIstasyon(): Promise<void> {
    const im = await istek<{ id: number }>(yonetici, 'POST', '/is-merkezleri', { kod: `YM${(sayac += 1)}`, ad: 'Yansıma merkezi' });
    const ist = await istek<{ id: number; kod: string }>(yonetici, 'POST', '/istasyonlar', { kod: `YI${(sayac += 1)}`, ad: 'Yansıma istasyonu', isMerkeziId: im.govde.id, tip: 'talasli' });
    assert.equal(ist.durum, 200, JSON.stringify(ist.govde));
    istasyonId = ist.govde.id;
    merkezId = im.govde.id;
    istasyonKodu = ist.govde.kod;
    // UE20: ortak operatörler her yeni istasyonda yetkindir; testin kendi kurduğu kişi kendi istasyonunda açıkça yetkin kılınır, çünkü
    // yetkinlik iş merkezi kapsamını genişletir.
    await vt().sorgu("INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi WHERE kullanici_adi IN ('op1', 'op1b')", [istasyonId]);
  }

  // 327 a: ilk parça onaylanana kadar sağlam sayım karar bekler; sağlamı ölçen testler önce ilk parçayı onaylar.
  // Onay bekleyeni olduğu gibi sağlama geçirir: iki kez yazılan sayım onaydan sonra da iki kez görünür.
  const ilkParcaOnay = (emirId: number) => vt().tx((db) => kararliSayimiSonuclandir(db, yoneticiId, emirId, 'onay'));

  const ekle = (cerez: string, tur: string, satir: Record<string, unknown>) =>
    istek<{ eklenen: number }>(cerez, 'POST', `/arkon/kayitlar/${tur}/ekle`, { satirlar: [satir], kaynak: 'y1' });

  let cidSayac = 0;
  const cid = (): string => `ys-${(cidSayac += 1)}`;

  before(async () => {
    ortam = await testVeritabaniKur('arkonlotkarar');
    // 4672: bilgi uyarıları kurulumda kapalı; bu dosya uyarı metinlerini sınar, hepsi açık.
    await ortam.sahip.sorgu(`WITH k AS (INSERT INTO kisi (ad) VALUES ('Deneme uyarı ayarı') RETURNING id)
      INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT 'uretim-emirleri.uyari-' || u, 'true', id FROM k, unnest($1::text[]) u`, [OPERATOR_UYARILARI]);
    // 4271/4273: alışmanın yedi satırı varsayılan Uyarır; bu dosya engellerin durdurduğunu sınar.
    await ortam.sahip.sorgu(`WITH k AS (INSERT INTO kisi (ad) VALUES ('Deneme ayar sahibi') RETURNING id)
      INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) SELECT 'uretim-emirleri.terminal-' || a, '"durdur"'::jsonb, id
        FROM k, unnest(ARRAY['kapsam-disi', 'yetkinlik', 'makine-yetkinligi', 'makine-secilmeli', 'durusta-sayim', 'muayene-belgesi', 'kisi-karti']) a`);
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    // Denetim #27: rotasız emir varsayılan kapalı ve projeyle açılır; kurulum ayarı açar, test projesi verir.
    await ortam.sahip.sorgu("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('TEST.PROJE', 'Deneme proje', $1)", [yoneticiId]);
    await ortam.sahip.sorgu("INSERT INTO ayar (anahtar, deger, guncelleyen_kisi_id) VALUES ('uretim-emirleri.rotasiz-emir', 'true', $1)", [yoneticiId]);
    denemeProjeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('ARKON.YAN', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    yonetici = await girisCerezi('yonetici');
    operator = await kisiKur('op1', ['arkon.operator', 'sayfa.arkon', 'terminal.uret']);
    operatorId = (await ortam.vt.tek<{ id: number }>("SELECT id FROM kisi WHERE kullanici_adi = 'op1'"))?.id ?? 0;
    hurdaKodu = 'HR-1';
    assert.equal((await istek(yonetici, 'POST', '/durus-nedenleri', { kod: 'DR-1', ad: 'Deneme duruşu', kategori: 'plansiz' })).durum, 200);
    assert.equal((await istek(yonetici, 'POST', '/hurda-nedenleri', { kod: hurdaKodu, ad: 'Deneme hurdası' })).durum, 200);
  });

  // Her test kendi bekleyenleriyle çalışır: önceki testlerin artakalan bekleyenleri süpürme sırasını doldurmasın.
  beforeEach(async () => {
    await vt().sorgu("UPDATE arkon_tmi_yansima SET sonuc = 'eslenemedi', neden = 'test temizliği' WHERE sonuc = 'bekliyor'");
  });

  after(async () => {
    await ortam?.kaldir();
  });

  // Rotalı emir (malzeme kartlı, iki iş emri, iki istasyon): tmi-ue paketi kaydedildiği istasyonda kalır, emir adım adım ilerler.
  // `kart` verilirse aynı malzeme kartıyla açar (şablon denemesi); `ucuncuIlkte` üçüncü adımı (op 30) birinci adımın makinesine koyar.
  // Canlı plan yerleşimi (plan modülünün tablosu; fikstür): operatör rotalı işi yalnız canlı ve iş emrinin kaynağına yerleşmişse görür ve başlatır.
  async function canliyaYerlestir(isEmriId: number, kaynak: { makine: number } | { kisi: number }, dk = 0): Promise<void> {
    await ortam!.sahip.sorgu(
      `INSERT INTO plan_yerlesimi (is_emri_id, makine_id, kisi_id, baslangic, bitis, yazan_kisi_id)
       VALUES ($1, $2, $3, now() + make_interval(mins => $4), now() + make_interval(mins => $4 + 30), $5)
       ON CONFLICT (is_emri_id) DO UPDATE SET makine_id = EXCLUDED.makine_id, kisi_id = EXCLUDED.kisi_id, baslangic = EXCLUDED.baslangic, bitis = EXCLUDED.bitis`,
      [isEmriId, 'makine' in kaynak ? kaynak.makine : null, 'kisi' in kaynak ? kaynak.kisi : null, dk, yoneticiId],
    );
  }

  // Varsayılan: emrin bütün iş emirleri kendi makinelerinde canlı plana yerleşmiş (`plansiz` ile yerleşmez).
  // Sunucu plan motoru (ADR 0018) emrin adımlarını ürünün yürürlükteki rotasından tanır; adımsız ya da girdisiz rota plana girmez. Kartın
  // A revizyonuna ilk emrin adımları (aynı makine ve süreyle) yazılır, ilk adıma bir hammadde girer ve revizyon yürürlüğe alınır.
  async function rotaAdimlariniYaz(kart: number, uretimEmriId: number, ilkParcasizOp: number | null = null): Promise<void> {
    const sahip = ortam!.sahip;
    const rev = (await sahip.tek<{ id: number; durum: string }>("SELECT id, durum FROM rota_revizyonu WHERE malzeme_id = $1 AND harf = 'A'", [kart]))!;
    if (rev.durum !== 'taslak') return;
    await sahip.sorgu(
      `INSERT INTO rota_op_numarasi (malzeme_id, op_no, ilk_revizyon_id) SELECT $1, op_no, $2 FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $3
       ON CONFLICT DO NOTHING`, [kart, rev.id, uretimEmriId]);
    await sahip.sorgu(
      `INSERT INTO rota_adimi (revizyon_id, malzeme_id, op_no, sira, operasyon_tipi_id, ad, makine_id, ayar_suresi_dk, hazirlik_dk, birim_sure_dk, bagimlilik, ilk_parca)
       SELECT $1, $2, op_no, row_number() OVER (ORDER BY op_no), operasyon_tipi_id, ad, makine_id, 10, 10, 1, 'bekleyen',
              CASE WHEN op_no = $4 THEN 'yok' ELSE 'her_kurulum' END
       FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $3`, [rev.id, kart, uretimEmriId, ilkParcasizOp]);
    const girdi = (await sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'hammadde', 'YNS-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`yns-${(sayac += 1)}`, sayac, JSON.stringify({ id: `yns-${sayac}`, com: { ad: `Girdi ${sayac}` } }), yoneticiId],
    ))!.no;
    await sahip.sorgu('INSERT INTO rota_bileseni (adim_id, malzeme_id, miktar) SELECT id, $2, 1 FROM rota_adimi WHERE revizyon_id = $1 ORDER BY sira LIMIT 1', [rev.id, girdi]);
    await sahip.sorgu("UPDATE rota_revizyonu SET durum = 'onay_bekliyor', gonderen_kisi_id = $2, gonderme = now() WHERE id = $1", [rev.id, yoneticiId]);
    await sahip.sorgu(
      `UPDATE rota_revizyonu SET durum = 'yururlukte', onaylayan_kisi_id = $2, onaylama = now(), dort_gozsuz_onay = true, yururluge_alan_kisi_id = $2,
       yururluge_alma = now() WHERE id = $1`, [rev.id, yoneticiId]);
  }

  async function rotaliEmirKur(secenek: { kart?: number; ucuncuIlkte?: boolean; plansiz?: boolean; ilkParcasizOp?: number; depo?: boolean; girdi?: boolean } = {}): Promise<{
    emirId: number; ilk: string; ikinci: string; ilkId: number; ikinciId: number; kart: number; ilkMerkez: number; ikinciMerkez: number; makineKodlari: string[];
  }> {
    const sahip = ortam!.sahip;
    await yeniIstasyon();
    const ilk = istasyonKodu, ilkId = istasyonId, ilkMerkez = merkezId;
    await yeniIstasyon();
    const ikinci = istasyonKodu, ikinciId = istasyonId, ikinciMerkez = merkezId;
    const makineKodlari: string[] = [];
    const makine = async (ist: number) => {
      makineKodlari.push(`YMK${(sayac += 1)}`);
      return (await sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [makineKodlari.at(-1), 'Tezgah', ist]))!.id;
    };
    const [m1, m2] = [await makine(ilkId), await makine(ikinciId)];
    const tip = (await sahip.tek<{ id: number }>('INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ($1, $2, $3) RETURNING id', [`YT${(sayac += 1)}`, 'Deneme tipi', secenek.depo ? 'PAK' : 'TAL']))!.id;
    await sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('YNS-', 0) ON CONFLICT (onek) DO NOTHING");
    sayac += 1;
    const kart = secenek.kart ?? (await sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'mamul', 'YNS-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`yns-${sayac}`, sayac, JSON.stringify({ id: `yns-${sayac}`, com: { ad: `Rotalı ${sayac}` } }), yoneticiId],
    ))!.no;
    // Revizyon harfi pakete rotadan gelir: kartın A revizyonu fikstürle kurulur (aynı kartla ikinci emir aynısını kullanır).
    await sahip.sorgu(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, acan_kisi_id) VALUES ($1, 'mamul', 'A', $2) ON CONFLICT DO NOTHING", [kart, yoneticiId]);
    const revizyon = (await sahip.tek<{ id: number }>("SELECT id FROM rota_revizyonu WHERE malzeme_id = $1 AND harf = 'A'", [kart]))!.id;
    const adim = (sira: number, makineId: number) => ({
      sira, opNo: sira * 10, ad: `Adım ${sira}`, operasyonTipiId: tip, kaynak: { tur: 'makine' as const, id: makineId }, ayarSuresiDk: '10', birimSureDk: '1',
      terminGun: null, bagimlilik: 'bekleyen' as const, devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
    });
    // `girdi`: ilk adıma stokta olmayan bir hammadde girer (birim başına 1).
    const hammadde = secenek.girdi ? (await sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'hammadde', 'YNS-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`yns-${(sayac += 1)}`, sayac, JSON.stringify({ id: `yns-${sayac}`, com: { ad: `Girdi ${sayac}` } }), yoneticiId],
    ))!.no : null;
    const ilkAdim = secenek.depo ? { ...adim(1, m1), bilesenler: [{ malzemeNo: kart, miktar: '2', fireYuzde: '0' }] }
      : hammadde === null ? adim(1, m1) : { ...adim(1, m1), bilesenler: [{ malzemeNo: hammadde, miktar: '1', fireYuzde: '0' }] };
    const { uretimEmriId } = await vt().tx(async (db) => uretimEmriAc(db, (await kullaniciYukle(db, yoneticiId))!, {
      projeId: denemeProjeId, malzemeNo: kart, adet: 20, teslim: null, kaynakRotaRevizyonId: revizyon, isEmirleri: [ilkAdim, adim(2, m2), ...(secenek.ucuncuIlkte ? [adim(3, m1)] : [])],
    }));
    await rotaAdimlariniYaz(kart, uretimEmriId, secenek.ilkParcasizOp ?? null);
    if (!secenek.plansiz) {
      const isEmirleri = await sahip.sorgu<{ id: number; makineId: number; opNo: number }>(
        'SELECT id, makine_id AS "makineId", op_no AS "opNo" FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1', [uretimEmriId]);
      for (const ie of isEmirleri) await canliyaYerlestir(ie.id, { makine: ie.makineId }, ie.opNo);
    }
    return { emirId: uretimEmriId, ilk, ikinci, ilkId, ikinciId, kart, ilkMerkez, ikinciMerkez, makineKodlari };
  }

  const adimliEmir = async (id: number): Promise<unknown> => {
    const c = await istek(yonetici, 'GET', `/adimli-emirler/${id}`);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde;
  };

  type Paket = Record<string, unknown>;
  const ieKimligi = (id: number) => `tmi-ie-${id}`;

  const isEmriIdleri = async (emirId: number): Promise<number[]> =>
    ((await adimliEmir(emirId)) as { emir: { isEmirleri: { id: number; sira: number }[] } }).emir.isEmirleri.sort((a, b) => a.sira - b.sira).map((i) => i.id);
  const paketler = async (cerez = yonetici): Promise<Map<string, { surum: number; govde: Paket }>> => {
    const c = await istek<{ belgeler: { kimlik: string; surum: number; govde: Paket }[] }>(cerez, 'GET', '/arkon/belgeler/pkgs');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return new Map(c.govde.belgeler.map((b) => [b.kimlik, { surum: b.surum, govde: b.govde }]));
  };

  const paketYaz = (kimlik: string, taban: number | null, govde: Paket, cerez = yonetici) =>
    istek<{ sonuc: string; surum?: number }>(cerez, 'POST', `/arkon/belgeler/pkgs/${kimlik}/yaz`, { taban, govde, kaynak: 'y1' });
  // 2189-1 a: terminalde başlatmadan önce Hazırlık yayını; taslak paket başlatılmaz.
  const yayinla = async (...kimlikler: string[]) => {
    const liste = await paketler();
    for (const k of kimlikler) {
      const p = liste.get(k);
      assert.ok(p, `${k} Hazırlık'ta`);
      const y = await paketYaz(k, null, { ...p.govde, status: 'published', steps: [{ id: 's1' }] });
      assert.equal(y.durum, 200, JSON.stringify(y.govde));
    }
  };
  const makinesi = async (isEmriId: number) => ({ tur: 'makine', id: (await ortam!.sahip.tek<{ m: number }>(
    'SELECT makine_id AS m FROM uretim_emirleri_is_emri WHERE id = $1', [isEmriId]))!.m });

  // 4695 D2: eksik bitirilen iş CORE'da yeniden açılınca terminalin "bitti" sonucu duraklamışa döner; devam ve kalan sayım aynı işe yazılır.
  const sonucBelgesi = async (kimlik: string) =>
    (await istek<{ belge: { govde: Record<string, unknown> } | null }>(operator, 'GET', `/arkon/belgeler/results/${kimlik}`)).govde.belge?.govde ?? null;
  const sonucYaz = async (kimlik: string, govde: Record<string, unknown>): Promise<void> => {
    const c = await istek(operator, 'POST', `/arkon/belgeler/results/${kimlik}/yaz`, { taban: null, govde: { id: kimlik, ...govde }, kaynak: 'y1' });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };
  const geriAl = async (cerez: string, emirId: number, isEmriId: number) => {
    const c = await app.inject({
      method: 'POST', url: `/api/adimli-emirler/${emirId}/is-emirleri/${isEmriId}/bitisi-geri-al`, headers: { cookie: cerez, [ISTEK_KIMLIGI_BASLIGI]: randomUUID() },
    });
    return { durum: c.statusCode, govde: c.json<{ emir?: { durum: string }; uyari?: string | null; mesaj?: string }>() };
  };

  const terminaldenYaz = async (k: string, makine: string, tur: 'events' | 'counts', ek: Record<string, unknown>): Promise<void> => {
    assert.equal((await ekle(operator, tur, { cid: cid(), pkgId: k, machine: makine, ...ek })).durum, 200);
  };

  // Kalite istasyonundaki 20 adetlik lot (ya da bölünmüş iş): önceki adım bitmiş, paket yayında, iş başlamış, parça stokta serbest.
  // islenmis: kalite adımının girdisi önceki operasyondan geçmiş parçadır; verilmezse işlenmemiş malzeme.
  // satinAlinan: parça satın alma lotundadır (işin lotu yok) ve iki operasyon aynı istasyondadır.
  const kaliteLotuKur = async (paylar: readonly number[] = [], islenmis = false, ucuncuIlkte = false, satinAlinan = false) => {
    const sahip = ortam!.sahip;
    const r = await rotaliEmirKur({ girdi: true, ucuncuIlkte }), ilk = satinAlinan ? r.ikinci : r.ilk;
    const [ie1, ie2] = (await isEmriIdleri(r.emirId)) as unknown as [number, number];
    await sahip.sorgu("UPDATE istasyon SET tip = 'kalite' WHERE id = $1", [r.ikinciId]);
    await sahip.sorgu("UPDATE uretim_emirleri_is_emri SET operasyon_tipi_id = (SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'GKK') WHERE id = $1", [ie2]);
    const hm = (await sahip.tek<{ no: number }>("SELECT min(no)::int AS no FROM malzeme_katalog_karti WHERE tur = 'hammadde' AND no > $1", [r.kart]))!.no;
    const konum = (await sahip.tek<{ id: number }>('SELECT id FROM stok_konum WHERE istasyon_id = $1', [r.ikinciId])
      ?? await sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur, istasyon_id) SELECT id, 'IST-' || $1::int, 'istasyon', $1::int FROM stok_depo WHERE kod = 'ANA' RETURNING id", [r.ikinciId]))!.id;
    const parti = (await sahip.tek<{ id: number }>('INSERT INTO stok_parti (malzeme_id, lot_no, uretim_emri_id, acan_kisi_id) VALUES ($1, $2, $3, $4) RETURNING id', [hm, `ORN-4816-${r.emirId}`, satinAlinan ? null : r.emirId, yoneticiId]))!.id;
    await sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, miktar, ilk_giris) VALUES ($1, $2, $3, 20, now())", [hm, konum, parti]);
    if (satinAlinan) {
      await sahip.sorgu('UPDATE uretim_emirleri_is_emri a SET istasyon_id = b.istasyon_id, makine_id = b.makine_id FROM uretim_emirleri_is_emri b WHERE a.id = $1 AND b.id = $2', [ie1, ie2]);
      await sahip.sorgu('UPDATE uretim_emri SET istasyon_id = $1 WHERE id = $2', [r.ikinciId, r.emirId]);
    }
    await yayinla(ieKimligi(ie1));
    await terminaldenYaz(ieKimligi(ie1), ilk, 'events', { state: 'running' });
    await terminaldenYaz(ieKimligi(ie1), ilk, 'counts', { kind: 'good', delta: 20 });
    await ilkParcaOnay(r.emirId);
    await terminaldenYaz(ieKimligi(ie1), ilk, 'events', { state: 'done' });
    if (islenmis) await sahip.sorgu('UPDATE stok_bakiye SET statu_id = (SELECT max(statu_id) FROM stok_bakiye WHERE malzeme_id = $1) WHERE parti_id = $2', [hm, parti]);
    const kimlikler = paylar.length === 0 ? [ieKimligi(ie2)] : paylar.map((_, n) => `${ieKimligi(ie2)}-p${String(n + 1)}`);
    for (const [n, adet] of paylar.entries()) {
      const m = n === 0 ? (await makinesi(ie2)).id : (await sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`YML${(sayac += 1)}`, 'Tezgah', r.ikinciId]))!.id;
      await sahip.sorgu("INSERT INTO plan_yerlesim_parcasi (is_emri_id, parca_no, adet, makine_id, baslangic, bitis) VALUES ($1, $2, $3, $4, now() + interval '40 minutes', now() + interval '50 minutes')", [ie2, n + 1, adet, m]);
    }
    await yayinla(...kimlikler);
    await terminaldenYaz(kimlikler[0]!, r.ikinci, 'events', { state: 'running' });
    const stok = async () => (await sahip.sorgu<{ s: string }>("SELECT kalite_durumu || '=' || miktar::float AS s FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE (b.malzeme_id = $1 OR ($2 AND p.uretim_emri_id = $3)) AND miktar <> 0 ORDER BY 1", [hm, islenmis, r.emirId])).map((x) => x.s).join(' ');
    const hatali = async (adet: number, payNo?: number) => {
      const c = await istek(yonetici, 'POST', `/uretim-emirleri/${r.emirId}/hatali`, { isEmriId: ie2, ...(payNo === undefined ? {} : { payNo }), hurdaNedeniKodu: hurdaKodu, adet, aciklama: null });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    };
    return { r, kimlikler, stok, hatali };
  };

  // 4816: reddedilen lot ayıklanıp yeniden sunulur: karar yeni lot kaydıdır, adet sunucunundur, stok aynı işlemde döner.
  test('4816: reddedilen lot ayıklanınca yeniden karara girer; adet ve ret kaydı tutmazsa, yetkisiz ve kapalı adımda yazılmaz; kabulde kalan serbesttir', async () => {
    const sahip = ortam!.sahip;
    const kur = kaliteLotuKur;
    type Lk = { karar: string; yeniden?: string; kayit: { no: string; karar: string; redde?: string; adet?: number; serbest?: string } };
    const sunum = async (k: string) => ((await paketler()).get(k)!.govde['tmi'] as { yenidenSunum?: { onceki: string; N: number; aql: { n: number } | null } }).yenidenSunum;
    const belge = async (k: string) => (await vt().tek<{ govde: { lotKarari: Lk; oncekiLotKararlari?: Lk[] } }>("SELECT govde FROM arkon_belge WHERE depo = 'results' AND kimlik = $1", [k]))!.govde;
    const taban = async (k: string) => (await istek<{ belge: { surum: number } | null }>(yonetici, 'GET', `/arkon/belgeler/results/${k}`)).govde.belge?.surum ?? null;
    const yaz = async (k: string, lotKarari: object | undefined, cerez = yonetici, ek: object = {}) =>
      (await istek<{ mesaj?: string }>(cerez, 'POST', `/arkon/belgeler/results/${k}/yaz`, { taban: await taban(k), govde: { id: k, meas: {}, pins: [], ...(lotKarari === undefined ? {} : { lotKarari }), ...ek }, kaynak: 'lk' }));
    let an = 100;
    const kabul = (ek: object = {}) => ({ karar: 'kabul', bulunan: { Kritik: 0, Majör: 0, Minör: null }, at: (an += 1), ...ek });
    const ret = (ek: object = {}) => ({ karar: 'ret', bulunan: { Kritik: 0, Majör: 5, Minör: null }, not: 'çapak', at: (an += 1), ...ek });

    const { r, kimlikler: [k], stok, hatali } = await kaliteLotuKur() as { r: Awaited<ReturnType<typeof rotaliEmirKur>>; kimlikler: [string]; stok: () => Promise<string>; hatali: (adet: number) => Promise<void> };
    const lotlar = async () => (await sahip.sorgu<{ g: Record<string, unknown> }>("SELECT govde AS g FROM kalite_merkezi_belge WHERE koleksiyon = 'lot' AND govde->>'kaynakAnahtari' LIKE $1 ORDER BY govde->>'no'", [`${k}:%`])).map((x) => x.g);
    assert.equal(await sunum(k), undefined, 'ret yokken alan yok');
    assert.equal((await yaz(k, ret())).durum, 200);
    const ilk = (await belge(k)).lotKarari.kayit;
    assert.deepEqual([ilk.redde, ilk.adet, await stok()], ['20', 20, 'red=20']);
    assert.deepEqual(await sunum(k).then((s) => [s?.onceki, s?.N]), [ilk.no, 20]);
    await hatali(4);
    const s16 = (await sunum(k))!;
    assert.deepEqual([s16.N, s16.aql!.n], [16, 13]);

    // Hiçbiri kayıt, belge ya da stok yazmaz.
    const eskiN = await yaz(k, kabul({ yeniden: ilk.no, N: 20 }));
    assert.equal(eskiN.durum, 409);
    assert.match(eskiN.govde.mesaj ?? '', /Lottaki parça sayısı değişti/);
    assert.equal((await yaz(k, kabul({ yeniden: 'LOT-0', N: 16 }))).durum, 403, 'başka kayda verilen karar');
    assert.equal((await yaz(k, kabul())).durum, 403, 'yeniden sunum demeden ret değişmez');
    assert.equal((await yaz(k, kabul({ yeniden: ilk.no, N: 16 }), operator)).durum, 403);
    assert.equal((await yaz(k, kabul({ yeniden: ilk.no, N: 16, bulunan: { Kritik: 0, Majör: 5, Minör: null } }))).durum, 400, 'plan karar verir');
    await sahip.sorgu("CREATE FUNCTION test_4816() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'deneme'; END $$");
    await sahip.sorgu("CREATE TRIGGER test_4816 BEFORE INSERT ON stok_hareketi FOR EACH ROW WHEN (NEW.aciklama LIKE 'Lot reddi kalktı%') EXECUTE FUNCTION test_4816()");
    assert.equal((await yaz(k, kabul({ yeniden: ilk.no, N: 16 }))).durum, 500, 'stok yazılamadı');
    await sahip.sorgu('DROP FUNCTION test_4816() CASCADE');
    assert.deepEqual([(await lotlar()).length, (await belge(k)).lotKarari.kayit.no, await stok()], [1, ilk.no, 'red=20']);

    // Yine ret: yeni kayıt, stok değişmez; sonra kabul.
    assert.equal((await yaz(k, ret({ yeniden: ilk.no, N: 16 }))).durum, 200);
    const ikinci = (await belge(k)).lotKarari.kayit;
    assert.deepEqual([ikinci.karar, ikinci.redde, ikinci.adet, await stok()], ['Ret', '0', 16, 'red=20']);
    const son = kabul({ yeniden: ikinci.no, N: 16 });
    for (let n = 0; n < 2; n += 1) assert.equal((await yaz(k, son)).durum, 200, 'tekrar gönderim');
    const b = await belge(k);
    assert.deepEqual([b.lotKarari.kayit.karar, b.lotKarari.kayit.serbest, await stok()], ['Kabul', '16', 'red=4 serbest=16']);
    assert.deepEqual(b.oncekiLotKararlari?.map((x) => x.kayit.no), [ilk.no, ikinci.no]);
    assert.deepEqual((await lotlar()).map((l) => [l['karar'], l['N'], l['yenidenSunum'], l['not']]), [
      ['Ret', 20, false, 'çapak'],
      ['Ret', 16, true, `çapak Yeniden sunulan lot; önceki karar ${ilk.no} (Ret).`],
      ['Kabul', 16, true, `Yeniden sunulan lot; önceki karar ${ikinci.no} (Ret). Retten sonra kusurlu parça ayrılmadı.`],
    ]);
    assert.equal(await sunum(k), undefined);
    assert.equal((await yaz(k, kabul({ yeniden: b.lotKarari.kayit.no, N: 16 }))).durum, 403, 'kabul yeniden karara açılmaz');
    assert.equal((await yaz(k, undefined, yonetici, { oncekiLotKararlari: [] })).durum, 200);
    assert.deepEqual(await belge(k).then((x) => [x.lotKarari.kayit.no, x.oncekiLotKararlari?.length]), [b.lotKarari.kayit.no, 2], 'istemci önceki kararları silemez');
    await terminaldenYaz(k, r.ikinci, 'counts', { kind: 'good', delta: 16 });

    // 5572: kabul parçayı açık uygunsuzluk yüzünden kırmızı bıraktıysa lot, uygunsuzluk kapanınca aynı kabul edilen kayıttan yeniden karara girer.
    const kabulden = async (kk: string) => (await sunum(kk) as { onceki: string; N: number; kabulden?: { kalkacak: number; engel: string | null } } | undefined);
    const kayitSayisi = async (kk: string) => (await sahip.tek<{ n: number }>("SELECT count(*)::int AS n FROM kalite_merkezi_belge WHERE koleksiyon = 'lot' AND govde->>'kaynakAnahtari' LIKE $1", [`${kk}:%`]))!.n;
    const ncr = async (emirId: number, durum: string) => sahip.sorgu("INSERT INTO kalite_merkezi_belge (koleksiyon, kimlik, govde, degistiren_id) VALUES ('ncr', $1, $2::jsonb, $3) ON CONFLICT (koleksiyon, kimlik) DO UPDATE SET govde = EXCLUDED.govde",
      [`orn_5572_${emirId}`, JSON.stringify({ no: `ORN-U-${emirId}`, lot: `ORN-4816-${emirId}`, durum }), yoneticiId]);
    for (const [uyarisiz, islenmis] of [[false, false], [true, false], [false, true]] as const) {
      const t = await kur([], islenmis), tk = t.kimlikler[0]!;
      assert.equal((await yaz(tk, ret())).durum, 200);
      const ilkRet = (await belge(tk)).lotKarari.kayit.no;
      await ncr(t.r.emirId, 'Açık');
      assert.equal((await yaz(tk, kabul({ yeniden: ilkRet, N: 20 }))).durum, 200);
      const kab = (await belge(tk)).lotKarari.kayit as { no: string; serbest?: string; uyari?: string };
      assert.deepEqual([kab.serbest, await t.stok()], ['0', 'red=20']);
      assert.match(kab.uyari ?? '', /Uygunsuzluk kapanınca kararı yeniden verin/);
      if (uyarisiz) await sahip.sorgu("UPDATE arkon_belge SET govde = govde #- '{lotKarari,kayit,uyari}' WHERE depo = 'results' AND kimlik = $1", [tk]);
      // Terminal kabulle birlikte adedi sağlam yazar: işlenmemiş malzemenin kırmızısı kullanılmaz, önceki operasyonun parçası ürüne kırmızı geçer. İkisi de kalkmalıdır.
      if (!uyarisiz) await terminaldenYaz(tk, t.r.ikinci, 'counts', { kind: 'good', delta: 12 });
      if (islenmis) assert.equal(await t.stok(), 'red=12 red=8');
      const tutan = await kabulden(tk);
      assert.deepEqual([tutan?.onceki, tutan?.N, tutan?.kabulden?.kalkacak], [kab.no, 20, 0]);
      assert.match(tutan?.kabulden?.engel ?? '', /açık uygunsuzluk/);
      const erken = await yaz(tk, kabul({ yeniden: kab.no, N: 20 }));
      assert.deepEqual([erken.durum, erken.govde.mesaj], [409, tutan?.kabulden?.engel]);
      assert.equal(await kayitSayisi(tk), 2, 'duran karar kalite kaydı açmaz');
      await ncr(t.r.emirId, 'Kapalı');
      assert.deepEqual((await kabulden(tk))?.kabulden, { kalkacak: 20, engel: null });
      assert.equal((await yaz(tk, kabul({ yeniden: ilkRet, N: 20 }))).durum, 403, 'önceki ret kaydıyla açılmaz');
      assert.equal((await yaz(tk, kabul({ yeniden: kab.no, N: 20 }), operator)).durum, 403);
      assert.equal((await yaz(tk, kabul({ yeniden: kab.no, N: 19 }))).durum, 409);
      if (uyarisiz) {
        assert.equal((await yaz(tk, ret({ yeniden: kab.no, N: 20 }))).durum, 200, 'numune kötü çıktıysa ret');
        const r2 = await kabulden(tk);
        assert.deepEqual([r2?.kabulden, await t.stok()], [undefined, 'red=20']);
        assert.equal((await yaz(tk, kabul({ yeniden: r2!.onceki, N: 20 }))).durum, 200);
      } else {
        const iki = await Promise.all([yaz(tk, kabul({ yeniden: kab.no, N: 20 })), yaz(tk, kabul({ yeniden: kab.no, N: 20 }))]);
        assert.deepEqual(iki.map((x) => (x.govde as { sonuc?: string }).sonuc).sort(), ['cakisma', 'yazildi'], 'iki cihazdan tek kayıt');
        assert.equal(await kayitSayisi(tk), 3);
      }
      assert.deepEqual([(await belge(tk)).lotKarari.kayit.serbest, await t.stok(), await sunum(tk)], ['20', islenmis ? 'serbest=12 serbest=8' : 'serbest=20', undefined]);
      assert.equal((await yaz(tk, kabul({ yeniden: (await belge(tk)).lotKarari.kayit.no, N: 20 }))).durum, 403, 'kalkacak parça kalmadı');
    }

    // Z1: uygunsuzluk hiç yok; birinci payın kabulü tam geçti, ikinci pay hâlâ reddedilmiş.
    const z = await kur([12, 8]), [q1, q2] = z.kimlikler as [string, string];
    assert.equal((await yaz(q1, ret())).durum, 200);
    assert.equal((await yaz(q2, ret())).durum, 200);
    assert.equal((await yaz(q1, kabul({ yeniden: (await belge(q1)).lotKarari.kayit.no, N: 12 }))).durum, 200);
    assert.deepEqual([await z.stok(), await sunum(q1)], ['red=8 serbest=12', undefined], 'öteki payın reddi bu payın düğmesini açmaz');
    assert.equal((await yaz(q1, kabul({ yeniden: (await belge(q1)).lotKarari.kayit.no, N: 12 }))).durum, 403);
    assert.deepEqual([await z.stok(), (await belge(q2)).lotKarari.kayit.karar], ['red=8 serbest=12', 'Ret']);

    // K8: uygunsuzluk tutmuş pay sonradan yalnız kendi parçasını bırakır; sayılmış pay da.
    for (const sayilmis of [0, 5]) {
      const b2 = await kur([12, 8]), [s1, s2] = b2.kimlikler as [string, string];
      assert.equal((await yaz(s1, ret())).durum, 200);
      assert.equal((await yaz(s2, ret())).durum, 200);
      await ncr(b2.r.emirId, 'Açık');
      assert.equal((await yaz(s1, kabul({ yeniden: (await belge(s1)).lotKarari.kayit.no, N: 12 }))).durum, 200);
      if (sayilmis > 0) await terminaldenYaz(s1, b2.r.ikinci, 'counts', { kind: 'good', delta: sayilmis });
      await ncr(b2.r.emirId, 'Kapalı');
      assert.deepEqual([(await kabulden(s1))?.N, (await kabulden(s1))?.kabulden, (await kabulden(s2))?.kabulden], [12, { kalkacak: 12, engel: null }, undefined]);
      assert.equal((await yaz(s1, kabul({ yeniden: (await belge(s1)).lotKarari.kayit.no, N: 12 }))).durum, 200);
      assert.deepEqual([await b2.stok(), await sunum(s1), (await sunum(s2))?.N], ['red=8 serbest=12', undefined, 8]);
      assert.equal((await yaz(s2, kabul({ yeniden: (await belge(s2)).lotKarari.kayit.no, N: 8 }))).durum, 200);
      assert.equal(await b2.stok(), 'serbest=20');
    }

    // K11, K14 (5572): kabulden sonra kapanan adımda yeniden karar yok; düğme görünürken uygunsuzluk yeniden açılırsa sunucu durur.
    const kp = await kur(), kpk = kp.kimlikler[0]!;
    assert.equal((await yaz(kpk, ret())).durum, 200);
    await ncr(kp.r.emirId, 'Açık');
    assert.equal((await yaz(kpk, kabul({ yeniden: (await belge(kpk)).lotKarari.kayit.no, N: 20 }))).durum, 200);
    await ncr(kp.r.emirId, 'Kapalı');
    const kpNo = (await belge(kpk)).lotKarari.kayit.no;
    assert.equal((await kabulden(kpk))?.kabulden?.kalkacak, 20);
    await ncr(kp.r.emirId, 'Açık');
    assert.equal((await yaz(kpk, kabul({ yeniden: kpNo, N: 20 }))).durum, 409);
    await ncr(kp.r.emirId, 'Kapalı');
    await sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = COALESCE(baslama, now()), bitis = now(), saglam_adet = 0 WHERE id = $1", [Number(/\d+$/.exec(kpk)![0])]);
    const kapali = await yaz(kpk, kabul({ yeniden: kpNo, N: 20 }));
    assert.deepEqual([kapali.durum, /iş emri/i.test(kapali.govde.mesaj ?? ''), await kayitSayisi(kpk), await kp.stok()], [409, true, 2, 'red=20'], kapali.govde.mesaj);

    // 5625: reddedilen lot sonra bölündü. Her lot yalnız kendi adedini kaldırır: ana lotta kolun parçası için düğme çıkmaz, kolun parçasını kolun kararı kaldırır.
    const bolunen = async (partiler = false, satinAlinan = false) => {
      const ana = await kur([], false, true, satinAlinan), ak = ana.kimlikler[0]!;
      assert.equal((await yaz(ak, ret())).durum, 200);
      const surum = Number((await sahip.tek<{ s: string }>('SELECT surum AS s FROM uretim_emri WHERE id = $1', [ana.r.emirId]))!.s);
      const c = await istek<{ altEmirId?: number; altEmirIdleri?: number[] }>(yonetici, 'POST', `/adimli-emirler/${ana.r.emirId}/${partiler ? 'partilere-dagit' : 'bol'}`,
        partiler ? { surum, partiler: [{ adet: 8 }, { adet: 12 }] } : { adimSira: 2, adet: 8, birlesmeOpNo: 30, surum });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      const kollar: string[] = [];
      for (const id of c.govde.altEmirIdleri ?? [c.govde.altEmirId!]) {
        const ids = await isEmriIdleri(id), son = ieKimligi(partiler ? ids[1]! : ids[0]!);
        await sahip.sorgu('UPDATE uretim_emirleri_is_emri SET istasyon_id = $1, makine_id = (SELECT min(id) FROM makine WHERE istasyon_id = $1) WHERE id = $2', [ana.r.ikinciId, Number(/\d+$/.exec(son)![0])]);
        await sahip.sorgu('UPDATE uretim_emri SET istasyon_id = $1 WHERE id = $2 AND istasyon_id IS NULL', [ana.r.ikinciId, id]);
        if ((await paketler()).get(son)?.govde['status'] !== 'published') await yayinla(son);
        kollar.push(son);
      }
      return { ...ana, ak, kollar };
    };
    const no = async (k: string) => (await belge(k)).lotKarari.kayit.no;
    const ay = await bolunen(), [ayk] = ay.kollar as [string];
    const ayRet = (await sunum(ay.ak))!;
    assert.equal(ayRet.N, 12);
    assert.equal((await yaz(ay.ak, kabul({ yeniden: ayRet.onceki, N: 12 }))).durum, 200);
    assert.deepEqual([await ay.stok(), await sunum(ay.ak), await sunum(ayk)], ['red=8 serbest=12', undefined, undefined], 'düğme yok');
    assert.equal((await yaz(ay.ak, kabul({ yeniden: await no(ay.ak), N: 12 }))).durum, 403);
    assert.equal((await yaz(ayk, kabul())).durum, 200);
    assert.deepEqual([(await belge(ayk)).lotKarari.kayit.serbest, await ay.stok(), await sunum(ayk)], ['8', 'serbest=20', undefined], 'kolun ilk kabulü kendi parçasını kaldırır');
    assert.equal((await yaz(ayk, kabul({ yeniden: await no(ayk), N: 8 }))).durum, 403);

    // Bir lotun reddi öteki lotun kabul edilmiş parçasını kızartmaz: kendi parçası üst işin ya da önceki kararın reddiyle zaten kırmızıdır.
    const er = await bolunen(), [erk] = er.kollar as [string];
    assert.equal((await yaz(er.ak, kabul({ yeniden: (await sunum(er.ak))!.onceki, N: 12 }))).durum, 200);
    assert.equal((await yaz(erk, ret())).durum, 200);
    const erRet = (await belge(erk)).lotKarari.kayit as { redde?: string; uyari?: string };
    assert.deepEqual([await er.stok(), erRet.redde, erRet.uyari], ['red=8 serbest=12', '0', undefined]);
    assert.equal((await yaz(erk, kabul({ yeniden: await no(erk), N: 8 }))).durum, 200);
    assert.equal(await er.stok(), 'serbest=20');
    const es = await bolunen(), [esk] = es.kollar as [string];
    assert.equal((await yaz(esk, kabul())).durum, 200);
    assert.equal((await yaz(es.ak, ret({ yeniden: (await sunum(es.ak))!.onceki, N: 12 }))).durum, 200);
    assert.equal(await es.stok(), 'red=12 serbest=8');
    assert.equal((await yaz(es.ak, kabul({ yeniden: await no(es.ak), N: 12 }))).durum, 200);
    assert.equal(await es.stok(), 'serbest=20');

    // Kol önce reddedilir: parçası zaten kırmızıdır, "elle ayırın" yazılmaz; açık uygunsuzlukta kabul edilirse kapanınca yeniden karara girer.
    const kr = await bolunen(), [krk] = kr.kollar as [string];
    assert.equal((await yaz(krk, ret())).durum, 200);
    const krRet = (await belge(krk)).lotKarari.kayit as { redde?: string; uyari?: string };
    assert.deepEqual([krRet.redde, krRet.uyari, (await sunum(krk))?.N], ['0', undefined, 8]);
    await ncr(kr.r.emirId, 'Açık');
    assert.equal((await yaz(krk, kabul({ yeniden: await no(krk), N: 8 }))).durum, 200);
    assert.deepEqual([await kr.stok(), (await kabulden(krk))?.kabulden?.kalkacak], ['red=20', 0]);
    await ncr(kr.r.emirId, 'Kapalı');
    assert.deepEqual((await kabulden(krk))?.kabulden, { kalkacak: 8, engel: null });
    assert.equal((await yaz(krk, kabul({ yeniden: await no(krk), N: 8 }))).durum, 200);
    assert.equal(await kr.stok(), 'red=12 serbest=8');

    // 5641: ana işin sayımı kabul edilen kendi parçasını alır, kolun reddedilmiş parçasını sonraki operasyona geçirmez.
    for (const say of [12, 5]) {
      const sy = await bolunen(false, true), syk = sy.kollar[0]!;
      const yerler = async () => (await sahip.sorgu<{ s: string }>(
        `SELECT CASE WHEN b.statu_id = (SELECT min(x.statu_id) FROM stok_bakiye x WHERE x.parti_id = b.parti_id) THEN 'burada ' ELSE 'sonraki ' END || b.kalite_durumu || '=' || b.miktar::float AS s
           FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE p.lot_no = $1 AND b.miktar <> 0 ORDER BY 1`, [`ORN-4816-${sy.r.emirId}`])).map((x) => x.s);
      assert.equal((await yaz(sy.ak, kabul({ yeniden: (await sunum(sy.ak))!.onceki, N: 12 }))).durum, 200);
      await terminaldenYaz(sy.ak, sy.r.ikinci, 'counts', { kind: 'good', delta: say });
      const kalan = say === 12 ? [] : ['burada serbest=7'];
      assert.deepEqual(await yerler(), ['burada red=8', ...kalan, `sonraki serbest=${String(say)}`]);
      assert.equal((await yaz(syk, kabul())).durum, 200);
      assert.deepEqual([(await belge(syk)).lotKarari.kayit.serbest, await yerler()], ['8', [`burada serbest=${String(20 - say)}`, `sonraki serbest=${String(say)}`]]);
    }

    // Partilere dağıtılan işte ana paket kalmaz: her parti kendi adedini kaldırır.
    const dag = await bolunen(true);
    assert.equal((await yaz(dag.kollar[0]!, kabul())).durum, 200);
    assert.equal(await dag.stok(), 'red=12 serbest=8');
    assert.equal((await yaz(dag.kollar[1]!, kabul())).durum, 200);
    assert.equal(await dag.stok(), 'serbest=20');

    // Bölünmüş işte adet payındır: öteki payın hatalısı düşülmez, kendi hatalısı düşülür. Kabul öteki lotu değiştirmez.
    const bol = await kaliteLotuKur([12, 8]);
    const [p1, p2] = bol.kimlikler as [string, string];
    assert.equal((await yaz(p1, ret())).durum, 200);
    assert.equal((await yaz(p2, ret())).durum, 200);
    await bol.hatali(4, 1);
    assert.deepEqual([(await sunum(p1))?.N, (await sunum(p2))?.N], [8, 8]);
    await bol.hatali(1, 1);
    const p1Ret = (await sunum(p1))!;
    assert.equal(p1Ret.N, 7);
    assert.equal((await yaz(p1, kabul({ yeniden: p1Ret.onceki, N: 7 }))).durum, 200);
    assert.equal(await bol.stok(), 'red=13 serbest=7');
    await terminaldenYaz(p2, bol.r.ikinci, 'counts', { kind: 'scrap', delta: 1, reason: hurdaKodu });
    assert.equal((await sunum(p2))?.N, 7, 'payın hurdası lotta değildir');

    // Bölünmemiş işte hurda ve ilk parça kararı bekleyen ya da ret çıkan parça sunulan lotta değildir.
    const say = await kaliteLotuKur();
    const sk = say.kimlikler[0]!;
    assert.equal((await yaz(sk, ret())).durum, 200);
    await terminaldenYaz(sk, say.r.ikinci, 'counts', { kind: 'scrap', delta: 2, reason: hurdaKodu });
    assert.equal((await sunum(sk))?.N, 18, 'hurda lotta değildir');
    for (const tur of ['karar_bekliyor', 'red']) await sahip.sorgu('INSERT INTO uretim_sayimi (emir_id, is_emri_id, istasyon_id, tur, adet, kisi_id) VALUES ($1, $2, $3, $4, 1, $5)', [say.r.emirId, Number(/\d+$/.exec(sk)![0]), say.r.ikinciId, tur, yoneticiId]);
    assert.equal((await sunum(sk))?.N, 16, 'ilk parça kararı');

    // Kapanmış adımda yeniden karar yok.
    const kap = await kaliteLotuKur();
    const kk = kap.kimlikler[0]!;
    assert.equal((await yaz(kk, ret())).durum, 200);
    const once = (await belge(kk)).lotKarari.kayit.no;
    await sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = COALESCE(baslama, now()), bitis = now(), saglam_adet = 0 WHERE id = $1", [Number(/\d+$/.exec(kk)![0])]);
    assert.equal((await yaz(kk, kabul({ yeniden: once, N: 20 }))).durum, 409);
    assert.equal(await kap.stok(), 'red=20');
  });

  // 5682: kontrol lotunun kararı emrin kalite sayfasından verilir: lot kaydı, terminal damgası, adıma yazılan sağlam ve stok tek işlemdir.
  describe('5682: lot kararı emrin kalite sayfasından', () => {
    interface Lot { parti: number | null; adet: number; kalan: number; ayrilan: number; gelmeyen: number; engel: string | null; sunum: { onceki: string; adet: number; retAdedi: number | null } | null; kararlar: { no: string; karar: string; redde: string | null; serbest: string | null; bulunan: Record<string, number | null> }[] }
    const tekLot = async () => { const x = await kaliteLotuKur(); return { ...x, k: x.kimlikler[0]! }; };
    const adimi = (k: string) => Number(/^tmi-ie-(\d+)/.exec(k)![1]);
    const yol = (emirId: number, k: string) => `/arkon/kontrol-lotlari/${emirId}/${adimi(k)}`;
    const oku = async (emirId: number, k: string): Promise<Lot[]> => {
      const c = await istek<{ lotlar: Lot[] }>(yonetici, 'GET', yol(emirId, k));
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      return c.govde.lotlar;
    };
    // Ekran numuneyi Kalite Merkezi'nin adedinden, kararı terminalin adedinden kurar; ikisi ayrılırsa kişi yanlış plana bakar.
    const adetlerAyni = async (emirId: number, k: string): Promise<void> => {
      type Sayfa = { adimlar: { isEmriId: number; partiler: { no: number | null; adet: number; yeniden: { onceki: string; adet: number } | null }[] }[] };
      const c = await istek<Sayfa>(yonetici, 'GET', `/kalite-merkezi/uretim-emirleri/${emirId}`);
      const partiler = c.govde.adimlar.find((a) => a.isEmriId === adimi(k))!.partiler;
      assert.deepEqual((await oku(emirId, k)).map((l) => [l.parti, l.adet, l.sunum === null ? null : { onceki: l.sunum.onceki, adet: l.sunum.adet }]), partiler.map((p) => [p.no, p.adet, p.yeniden === null ? null : { onceki: p.yeniden.onceki, adet: p.yeniden.adet }]));
    };
    const ver = (emirId: number, k: string, ek: object = {}, cerez = yonetici) => istek<{ mesaj?: string; sayilan?: number; karar?: { no: string; karar: string; redde: string | null; serbest: string | null } }>(cerez, 'POST', `${yol(emirId, k)}/karar`,
      { parti: null, karar: 'kabul', bulunan: { Kritik: 0, Majör: 0, Minör: 0 }, not: null, lotAdedi: 20, onceki: null, kabulAdedi: 20, ...ek });
    const RET = { karar: 'ret', bulunan: { Kritik: 0, Majör: 5, Minör: 0 }, not: 'çapak' };
    const saglam = async (k: string) => (await ortam!.sahip.tek<{ n: number }>("SELECT coalesce(sum(adet), 0)::int AS n FROM uretim_sayimi WHERE is_emri_id = $1 AND tur = 'saglam'", [adimi(k)]))!.n;
    // Lot kaydı, sonuç belgesindeki karar, terminal sayımı ve adımın sağlamı.
    const izler = async (k: string) => {
      const s = (await ortam!.sahip.tek<{ lot: number; belge: number; sayim: number }>(`SELECT
        (SELECT count(*)::int FROM kalite_merkezi_belge WHERE koleksiyon = 'lot' AND govde->>'kaynakAnahtari' LIKE $1 || ':%') AS lot,
        (SELECT count(*)::int FROM arkon_belge WHERE depo = 'results' AND kimlik = $1 AND govde->'lotKarari' IS NOT NULL) AS belge,
        (SELECT count(*)::int FROM arkon_kayit WHERE tur = 'counts' AND paket_id = $1) AS sayim`, [k]))!;
      return [s.lot, s.belge, s.sayim, await saglam(k)];
    };

    test('kabul: karar, sayım ve lot kaydı birlikte yazılır; ikinci karar, eskimiş ekran ve yetkisi eksik kişi hiçbir şey yazmaz', async () => {
      const { r, k, stok } = await tekLot();
      const [lot] = await oku(r.emirId, k);
      assert.deepEqual([lot!.parti, lot!.adet, lot!.kalan, lot!.ayrilan, lot!.engel, lot!.sunum, lot!.kararlar], [null, 20, 20, 0, null, null, []]);
      await adetlerAyni(r.emirId, k);
      const yalnizOnay = await kisiKur('kmonay', ['kalite-merkezi.oku', 'kalite-merkezi.onayla', 'sayfa.kalite-merkezi']);
      const yalnizTerminal = await kisiKur('kmterminal', ['kalite-merkezi.oku', 'sayfa.kalite-merkezi', 'arkon.kalite', 'sayfa.arkon']);
      for (const cerez of [yalnizOnay, yalnizTerminal, operator]) assert.equal((await ver(r.emirId, k, {}, cerez)).durum, 403);
      const eski = await ver(r.emirId, k, { lotAdedi: 19 });
      assert.equal(eski.durum, 409);
      assert.match(eski.govde.mesaj ?? '', /Lottaki parça sayısı değişti/);
      assert.equal((await ver(r.emirId, k, { onceki: 'LOT-0' })).durum, 409, 'görülmemiş ret');
      assert.equal((await ver(r.emirId, k, { bulunan: { Kritik: 0, Majör: 5, Minör: 0 } })).durum, 400, 'kararı plan verir');
      assert.equal((await ver(r.emirId, k, { ...RET, not: null })).durum, 400, 'gerekçesiz ret');
      assert.equal((await ver(r.emirId, k, { parti: 1 })).durum, 409, 'olmayan parti');
      assert.deepEqual(await izler(k), [0, 0, 0, 0]);

      const c = await ver(r.emirId, k);
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      assert.deepEqual([c.govde.sayilan, c.govde.karar!.karar], [20, 'Kabul']);
      await ilkParcaOnay(r.emirId);
      assert.deepEqual(await izler(k), [1, 1, 1, 20]);
      assert.equal(await stok(), 'serbest=20');
      assert.equal((await ver(r.emirId, k)).durum, 409, 'verilmiş karar değişmez');
      const [son] = await oku(r.emirId, k);
      assert.deepEqual([son!.kalan, son!.kararlar.map((x) => [x.no, x.karar])], [0, [[c.govde.karar!.no, 'Kabul']]]);

      // Terminalin aynı sayımı yeniden gelirse tek satırdır; bağlantısı kesikken yazdığı kendi sayımı aynı parçalardır, yazılmaz.
      await ekle(operator, 'counts', { cid: `lot:${c.govde.karar!.no}`, pkgId: k, machine: r.ikinci, kind: 'good', delta: 20 });
      const gec = await ekle(operator, 'counts', { cid: cid(), pkgId: k, machine: r.ikinci, kind: 'good', delta: 20 }) as Cevap<{ mesaj?: string }>;
      assert.equal(gec.durum, 409, JSON.stringify(gec.govde));
      assert.match(gec.govde.mesaj ?? '', /parçaları sayıldı/);
      assert.deepEqual(await izler(k), [1, 1, 1, 20]);
    });

    test('sayım yazılamazsa karar da yazılmaz; kabul edilenden azı sayılabilir, kalanı terminal yazar', async () => {
      const { r, k } = await tekLot();
      const sahip = ortam!.sahip;
      await sahip.sorgu("CREATE FUNCTION test_5682() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'deneme'; END $$");
      await sahip.sorgu(`CREATE TRIGGER test_5682 BEFORE INSERT ON uretim_sayimi FOR EACH ROW WHEN (NEW.is_emri_id = ${adimi(k)}) EXECUTE FUNCTION test_5682()`);
      const c = await ver(r.emirId, k);
      await sahip.sorgu('DROP FUNCTION test_5682() CASCADE');
      assert.ok(c.durum >= 400, JSON.stringify(c.govde));
      assert.deepEqual(await izler(k), [0, 0, 0, 0]);

      const yari = await ver(r.emirId, k, { kabulAdedi: 12 });
      assert.deepEqual([yari.durum, yari.govde.sayilan], [200, 12]);
      assert.equal((await oku(r.emirId, k))[0]!.kalan, 8);
      const asan = await ekle(operator, 'counts', { cid: cid(), pkgId: k, machine: r.ikinci, kind: 'good', delta: 9 }) as Cevap<{ mesaj?: string }>;
      assert.equal(asan.durum, 409);
      assert.match(asan.govde.mesaj ?? '', /sayılacak 8 parça kaldı/);
      assert.equal((await oku(r.emirId, k))[0]!.kalan, 8, 'aşan satır hiç yazılmaz');
      assert.equal((await ekle(operator, 'counts', { cid: cid(), pkgId: k, machine: r.ikinci, kind: 'good', delta: 8 })).durum, 200);
      await ilkParcaOnay(r.emirId);
      assert.equal(await saglam(k), 20);
    });

    test('ölçümde sınır dışı çıkan parçadan azı yazılamaz; çoğu yazılır', async () => {
      const { r, k } = await tekLot();
      const sahip = ortam!.sahip, ozet = createHash('sha256').update(`lot-olcumu-${k}`).digest('hex');
      await sahip.sorgu("INSERT INTO dosya (ozet, boyut, tur, ilk_yukleyen_id) VALUES ($1, 10, 'pdf', $2)", [ozet, yoneticiId]);
      const belge = (await sahip.tek<{ id: number }>("INSERT INTO belge_merkezi_belge (ad, tur, olusturan_id) VALUES ('KM lot resmi', 'teknik-resim', $1) RETURNING id", [yoneticiId]))!.id;
      const { id: resim } = (await sahip.tek<{ id: number }>(
        "INSERT INTO kalite_merkezi_resim (malzeme_no, tur, merkez_belge_id, ozet, ad, ekleyen_id, guncelleyen_id) VALUES ($1, 'resim', $2, $3, 'KM lot resmi', $4, $4) RETURNING id", [r.kart, belge, ozet, yoneticiId]))!;
      const { id: balon } = (await sahip.tek<{ id: number }>("INSERT INTO kalite_merkezi_balon (resim_id, no, nominal, alt, ust, kritik, guncelleyen_id) VALUES ($1, 1, 'Ø10', '9.95', '10.05', true, $2) RETURNING id", [resim, yoneticiId]))!;
      for (const sira of [1, 2]) await sahip.sorgu("INSERT INTO kalite_merkezi_olcum (balon_id, uretim_emri_id, deger, uygun, kaynak, kisi_id, is_emri_id, parca_sirasi) VALUES ($1, $2, '10.2', false, 'kalite', $3, $4, $5)", [balon, r.emirId, yoneticiId, adimi(k), sira]);
      const az = await ver(r.emirId, k, { ...RET, bulunan: { Kritik: 1, Majör: 5, Minör: 0 } });
      assert.deepEqual([az.durum, await izler(k)], [409, [0, 0, 0, 0]], JSON.stringify(az.govde));
      assert.equal((await ver(r.emirId, k, { ...RET, bulunan: { Kritik: 3, Majör: 5, Minör: 0 } })).durum, 200);
    });

    test('ret kırmızıya geçirir ve sayım yazmaz; ayıklanınca kalan adet yeniden sunulur, kabulü kalanı serbest bırakıp sayar', async () => {
      const { r, k, stok, hatali } = await tekLot();
      const ret = await ver(r.emirId, k, RET);
      assert.deepEqual([ret.durum, ret.govde.sayilan, ret.govde.karar?.redde], [200, 0, '20'], JSON.stringify(ret.govde));
      assert.deepEqual([await stok(), await izler(k)], ['red=20', [1, 1, 0, 0]]);
      const no = ret.govde.karar!.no;
      assert.deepEqual((await oku(r.emirId, k))[0]!.sunum, { onceki: no, adet: 20, retAdedi: 20 }, 'retten sonra parça ayrılmadı');
      await hatali(4);
      const [lot] = await oku(r.emirId, k);
      assert.deepEqual([lot!.sunum, lot!.ayrilan, lot!.engel], [{ onceki: no, adet: 16, retAdedi: 20 }, 4, null]);
      await adetlerAyni(r.emirId, k);
      assert.equal((await ver(r.emirId, k)).durum, 409, 'reti görmeyen ekran');
      assert.equal((await ver(r.emirId, k, { onceki: no })).durum, 409, 'ayıklanmadan önceki adet');
      const kabul = await ver(r.emirId, k, { onceki: no, lotAdedi: 16, kabulAdedi: 20 });
      assert.deepEqual([kabul.durum, kabul.govde.sayilan, kabul.govde.karar?.serbest], [200, 16, '16'], JSON.stringify(kabul.govde));
      assert.equal(await stok(), 'red=4 serbest=16');
      assert.deepEqual((await oku(r.emirId, k))[0]!.kararlar.map((x) => x.karar), ['Ret', 'Kabul']);
    });

    test('bölünmüş işte her partinin lotu ayrıdır; aynı anda verilen iki karardan yalnız biri yazılır', async () => {
      const { r, kimlikler, hatali } = await kaliteLotuKur([12, 8]);
      const [p1, p2] = kimlikler as [string, string];
      assert.deepEqual((await oku(r.emirId, p1)).map((l) => [l.parti, l.adet, l.kalan, l.engel]), [[1, 12, 12, null], [2, 8, 8, null]]);
      const iki = await Promise.all([1, 2].map(() => ver(r.emirId, p1, { parti: 1, lotAdedi: 12, kabulAdedi: 12 })));
      assert.deepEqual(iki.map((c) => c.durum).sort(), [200, 409], JSON.stringify(iki.map((c) => c.govde)));
      assert.deepEqual([await izler(p1), await izler(p2)].map((x) => x.slice(0, 3)), [[1, 1, 1], [0, 0, 0]]);
      assert.deepEqual((await oku(r.emirId, p1)).map((l) => [l.kalan, l.kararlar.length]), [[0, 1], [8, 0]]);
      await adetlerAyni(r.emirId, p1);
      await hatali(2, 2);
      await adetlerAyni(r.emirId, p1);
      const lot2 = (await oku(r.emirId, p1))[1]!;
      const ret = await ver(r.emirId, p1, { ...RET, parti: 2, lotAdedi: lot2.adet });
      assert.equal(ret.durum, 200, JSON.stringify(ret.govde));
      await hatali(1, 2);
      await adetlerAyni(r.emirId, p1);
    });

    test('eksik sayılıp bitirilmiş adımın lotuna karar verilir, parça sayılmaz: kalan 0 görünür', async () => {
      const { r, k } = await tekLot();
      assert.equal((await ekle(operator, 'counts', { cid: cid(), pkgId: k, machine: r.ikinci, kind: 'good', delta: 15 })).durum, 200);
      await ilkParcaOnay(r.emirId);
      await ortam!.sahip.sorgu("UPDATE uretim_emirleri_is_emri SET durum = 'tamam', baslama = COALESCE(baslama, now()), bitis = now(), saglam_adet = 15 WHERE id = $1", [adimi(k)]);
      const [lot] = await oku(r.emirId, k);
      assert.deepEqual([lot!.engel, lot!.kalan], [null, 0]);
      const c = await ver(r.emirId, k, { kabulAdedi: 5 });
      assert.deepEqual([c.durum, c.govde.sayilan, await saglam(k)], [200, 0, 15], JSON.stringify(c.govde));
    });

    test('terminalin karar vermediği lota buradan da verilmez: gönderilmemiş, başlamamış, kapanmış ve iptal edilmiş iş; başka emrin adımı', async () => {
      const { r, k } = await tekLot();
      const sahip = ortam!.sahip;
      const engel = async (sql: string, geri: string) => {
        await sahip.sorgu(sql);
        const sonuc = [(await oku(r.emirId, k))[0]!.engel, (await ver(r.emirId, k)).durum];
        await sahip.sorgu(geri);
        return sonuc;
      };
      const paket = (d: string) => `UPDATE arkon_belge SET govde = jsonb_set(govde, '{status}', '"${d}"') WHERE depo = 'pkgs' AND kimlik = '${k}'`;
      assert.deepEqual(await engel(paket('draft'), paket('published')), ['gonderilmedi', 409]);
      assert.deepEqual(await engel(`UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = ${r.emirId}`, `UPDATE uretim_emri SET durum = 'basladi', iptal = NULL WHERE id = ${r.emirId}`), ['iptal', 409]);
      assert.equal((await ver(r.emirId + 100000, k)).durum, 409);
      assert.deepEqual(await oku(r.emirId + 100000, k), []);
      assert.deepEqual(await izler(k), [0, 0, 0, 0]);
    });

    // Kalite operasyonu kontrol lotlarına bölünür: her lotun kartı, sayımı, ölçümü, hatalısı ve kararı kendisinindir.
    describe('kontrol lotları', () => {
      interface Bolme { adet: number; bolunmus: boolean; eksik: number; engel: string | null }
      const bolmeHali = async (emirId: number, k: string) => (await istek<{ bolme: Bolme | null }>(yonetici, 'GET', yol(emirId, k))).govde.bolme;
      const bol = (emirId: number, k: string, adetler: number[], ek: object = {}, cerez = yonetici) =>
        istek<{ mesaj?: string; lotSayisi?: number }>(cerez, 'POST', `${yol(emirId, k)}/bol`, { adet: 20, adetler, ...ek });
      const birlestir = (emirId: number, k: string) => istek<{ mesaj?: string }>(yonetici, 'POST', `${yol(emirId, k)}/birlestir`, {});
      const lotNolari = async (emirId: number, k: string) => (await oku(emirId, k)).map((l) => l.parti!);
      const lotKimlikleri = (k: string, nolar: number[]) => nolar.map((n) => `${k}-p${String(n)}`);
      const say = (k: string, makine: string, delta: number, kind = 'good') => ekle(operator, 'counts', { cid: cid(), pkgId: k, machine: makine, kind, delta }) as Promise<Cevap<{ mesaj?: string }>>;
      const lotlu = async (adetler: number[], ucuncuAdim = false) => {
        const kurulan = await kaliteLotuKur([], false, ucuncuAdim), x = { ...kurulan, k: kurulan.kimlikler[0]! };
        const c = await bol(x.r.emirId, x.k, adetler);
        assert.equal(c.durum, 200, JSON.stringify(c.govde));
        const nolar = await lotNolari(x.r.emirId, x.k);
        return { ...x, nolar, lk: lotKimlikleri(x.k, nolar) };
      };

      test('bölme: toplam tutmalı, yetki aranır; bütün işin kartı kalkar, lot kartları gelir; lotsuz kayıt ve birleştirmeden sonra eski lotun kaydı reddedilir', async () => {
        const { r, k } = await tekLot();
        assert.deepEqual(await bolmeHali(r.emirId, k), { adet: 20, bolunmus: false, eksik: 0, engel: null });
        const yanlis = await bol(r.emirId, k, [8, 8]);
        assert.deepEqual([yanlis.durum, yanlis.govde.mesaj], [400, 'Lotların toplamı 16, operasyonun adedi 20; ikisi eşit olmalı.']);
        assert.equal((await bol(r.emirId, k, [19, 1])).durum, 400, 'tek parçalık lot');
        assert.equal((await bol(r.emirId, k, [8, 8, 4], { adet: 19 })).durum, 409, 'eskimiş ekran');
        assert.equal((await bol(r.emirId, k, [8, 8, 4], {}, operator)).durum, 403);
        assert.equal((await birlestir(r.emirId, k)).durum, 409, 'bölünmemiş iş birleştirilmez');
        assert.equal((await bol(r.emirId, k, [8, 8, 4])).durum, 200);

        const lotlar = await oku(r.emirId, k), nolar = lotlar.map((l) => l.parti!);
        assert.deepEqual(lotlar.map((l) => [l.adet, l.kalan, l.engel, (l as unknown as { lot: unknown }).lot]), [[8, 8, null, { sira: 1, toplam: 3 }], [8, 8, null, { sira: 2, toplam: 3 }], [4, 4, null, { sira: 3, toplam: 3 }]]);
        await adetlerAyni(r.emirId, k);
        const kartlar = await paketler(), lk = lotKimlikleri(k, nolar);
        assert.deepEqual([(kartlar.get(k)!.govde['tmi'] as { bolunmus?: boolean }).bolunmus, lk.map((x) => (kartlar.get(x)?.govde as { target?: number } | undefined)?.target)], [true, [8, 8, 4]]);
        assert.deepEqual(lk.map((x) => (kartlar.get(x)!.govde['tmi'] as { parca: { lot?: object } }).parca.lot), [{ sira: 1, toplam: 3 }, { sira: 2, toplam: 3 }, { sira: 3, toplam: 3 }]);

        for (const [tur, ek] of [['counts', { kind: 'good', delta: 5 }], ['counts', { kind: 'scrap', delta: 1 }], ['events', { state: 'paused' }]] as const) {
          const c = await ekle(operator, tur, { cid: cid(), pkgId: k, machine: r.ikinci, ...ek }) as Cevap<{ mesaj?: string }>;
          assert.equal(c.durum, 409, `${tur} ${JSON.stringify(c.govde)}`);
          assert.match(c.govde.mesaj ?? '', /kontrol lotlarına bölündü/);
        }
        assert.equal((await ver(r.emirId, k)).durum, 409, 'bütün işe lot kararı verilmez');

        assert.equal((await birlestir(r.emirId, k)).durum, 200);
        assert.deepEqual([((await paketler()).get(k)!.govde['tmi'] as { bolunmus?: boolean }).bolunmus, (await oku(r.emirId, k)).map((l) => [l.parti, l.adet])], [undefined, [[null, 20]]]);
        const eski = await say(lk[0]!, r.ikinci, 2);
        assert.equal(eski.durum, 409);
        assert.match(eski.govde.mesaj ?? '', /Bu kontrol lotu artık yok/);
        assert.deepEqual(await izler(k), [0, 0, 0, 0]);
        assert.equal((await bol(r.emirId, k, [10, 10])).durum, 200);
        assert.equal((await lotNolari(r.emirId, k)).some((n) => nolar.includes(n)), false, 'lot numarası yeniden kullanılmaz');
      });

      test('sayım, düzeltmeyle sıfırlansa da bölmeyi ve birleştirmeyi kilitler; planda bölünmüş iş lotlara bölünmez', async () => {
        const { r, k } = await tekLot();
        assert.equal((await say(k, r.ikinci, 5)).durum, 200);
        assert.equal((await say(k, r.ikinci, -5)).durum, 200);
        await ilkParcaOnay(r.emirId);
        const c = await bol(r.emirId, k, [10, 10]);
        assert.deepEqual([c.durum, (await bolmeHali(r.emirId, k))!.engel], [409, 'kayit-var']);

        const x = await lotlu([10, 10]);
        assert.equal((await say(x.lk[0]!, x.r.ikinci, 1)).durum, 200);
        assert.equal((await birlestir(x.r.emirId, x.k)).durum, 409);

        const p = await kaliteLotuKur([12, 8]), pk = p.kimlikler[0]!;
        assert.deepEqual([(await bol(p.r.emirId, pk, [10, 10])).durum, (await bolmeHali(p.r.emirId, pk))!.engel], [409, 'planda-bolunmus']);
      });

      for (const ters of [false, true]) {
        test(`bir lotun reddi ötekinin kabul edilmişine dokunmaz (${ters ? 'önce ret, sonra kabul' : 'önce kabul, sonra ret'}); ayıklanıp yeniden kabul edilir`, async () => {
          const { r, k, stok, hatali, nolar: [n1, n2, n3], lk } = await lotlu([8, 8, 4]);
          const kabul1 = async () => { const c = await ver(r.emirId, k, { parti: n1, lotAdedi: 8, kabulAdedi: 8 }); assert.deepEqual([c.durum, c.govde.sayilan], [200, 8], JSON.stringify(c.govde)); };
          const ret2 = async () => { const c = await ver(r.emirId, k, { ...RET, parti: n2, lotAdedi: 8 }); assert.deepEqual([c.durum, c.govde.karar?.redde], [200, '8'], JSON.stringify(c.govde)); return c.govde.karar!.no; };
          if (!ters) await kabul1();
          const no = await ret2();
          if (ters) await kabul1();
          await ilkParcaOnay(r.emirId);
          assert.deepEqual([await stok(), await saglam(k)], ['red=8 serbest=12', 8]);
          assert.deepEqual([await izler(lk[0]!), await izler(lk[1]!)].map((x) => x.slice(0, 3)), [[1, 1, 1], [1, 1, 0]]);
          await adetlerAyni(r.emirId, k);

          await hatali(3, n2);
          assert.deepEqual((await oku(r.emirId, k)).map((l) => [l.adet, l.ayrilan]), [[8, 0], [8, 3], [4, 0]], 'hatalı yalnız kendi lotundan düşer');
          await adetlerAyni(r.emirId, k);
          const c = await ver(r.emirId, k, { parti: n2, lotAdedi: 5, kabulAdedi: 5, onceki: no });
          assert.deepEqual([c.durum, c.govde.sayilan, c.govde.karar?.serbest], [200, 5, '5'], JSON.stringify(c.govde));
          const son = await ver(r.emirId, k, { parti: n3, lotAdedi: 4, kabulAdedi: 4 });
          assert.deepEqual([son.durum, son.govde.sayilan], [200, 4], JSON.stringify(son.govde));
          await ilkParcaOnay(r.emirId);
          assert.equal(await saglam(k), 17);
        });
      }

      test('ayıklanıp yeniden reddedilen lot öteki lotun parçasını kırmızıya almaz; aradaki kabul ve son kabul adedi bozmaz', async () => {
        const { r, k, stok, hatali, nolar: [n1, n2, n3] } = await lotlu([8, 8, 4]);
        const ret = await ver(r.emirId, k, { ...RET, parti: n2, lotAdedi: 8 });
        await hatali(3, n2);
        assert.equal(await stok(), 'red=8 serbest=12');
        const ikinci = await ver(r.emirId, k, { ...RET, parti: n2, lotAdedi: 5, onceki: ret.govde.karar!.no });
        assert.deepEqual([ikinci.durum, await stok()], [200, 'red=8 serbest=12'], JSON.stringify(ikinci.govde));
        for (const [parti, adet] of [[n1, 8], [n3, 4]]) assert.equal((await ver(r.emirId, k, { parti, lotAdedi: adet, kabulAdedi: adet })).durum, 200);
        const son = await ver(r.emirId, k, { parti: n2, lotAdedi: 5, kabulAdedi: 5, onceki: ikinci.govde.karar!.no });
        assert.deepEqual([son.durum, son.govde.sayilan, son.govde.karar?.serbest], [200, 5, '5'], JSON.stringify(son.govde));
        await ilkParcaOnay(r.emirId);
        assert.equal(await saglam(k), 17);
      });

      test('parçası gelmemiş lota karar verilmez: kabul edilip sayılmamış lotun parçası ötekinin sayılmaz', async () => {
        const { r, k, stok, nolar: [n1, n2] } = await lotlu([10, 10]);
        await ortam!.sahip.sorgu('UPDATE stok_bakiye SET miktar = 10 WHERE parti_id IN (SELECT id FROM stok_parti WHERE uretim_emri_id = $1) AND miktar = 20', [r.emirId]);
        const gelmeyen = async () => (await oku(r.emirId, k)).map((l) => l.gelmeyen);
        assert.deepEqual(await gelmeyen(), [0, 0], 'on parça ikisinden birine yeter');
        assert.equal((await ver(r.emirId, k, { parti: n1, lotAdedi: 10, kabulAdedi: 0 })).durum, 200);
        for (const g of [RET, {}]) {
          const c = await ver(r.emirId, k, { ...g, parti: n2, lotAdedi: 10, kabulAdedi: 10 });
          assert.deepEqual([c.durum, c.govde.mesaj], [409, 'Bu lotun 10 parçası daha gelmedi; hepsi istasyona gelince karar verilir.']);
        }
        assert.equal(await stok(), 'serbest=10');
        assert.deepEqual(await gelmeyen(), [0, 10], 'ekran nedeni karardan önce yazar');
      });

      test('iki lota aynı anda karar verilir; bölmeyle aynı anda gelen sayım ya önce yazılır ya reddedilir', async () => {
        const { r, k, nolar, lk } = await lotlu([10, 10]);
        const iki = await Promise.all(nolar.map((parti) => ver(r.emirId, k, { parti, lotAdedi: 10, kabulAdedi: 10 })));
        assert.deepEqual(iki.map((c) => [c.durum, c.govde.sayilan]), [[200, 10], [200, 10]], JSON.stringify(iki.map((c) => c.govde)));
        await ilkParcaOnay(r.emirId);
        assert.deepEqual([await saglam(k), (await izler(lk[0]!))[2], (await izler(lk[1]!))[2]], [20, 1, 1]);

        const x = await tekLot();
        const [b, sayim] = await Promise.all([bol(x.r.emirId, x.k, [10, 10]), say(x.k, x.r.ikinci, 3)]);
        assert.deepEqual([b.durum, sayim.durum].sort(), [200, 409], JSON.stringify([b.govde, sayim.govde]));
        assert.equal((await bolmeHali(x.r.emirId, x.k))!.bolunmus, b.durum === 200);
      });

      test('başlatma ve bitirme operasyonundur: bir lotun bitmesi operasyonu bitirmez, sonuncusu bitirir', async () => {
        const { r, k, lk: [l1, l2, l3], stok } = await lotlu([8, 8, 4]) as Awaited<ReturnType<typeof lotlu>> & { lk: [string, string, string] };
        const durum = async () => (await ortam!.sahip.tek<{ durum: string }>('SELECT durum FROM uretim_emirleri_is_emri WHERE id = $1', [adimi(k)]))!.durum;
        const olay = (lot: string, state: string) => terminaldenYaz(lot, r.ikinci, 'events', { state });
        await olay(l1, 'running');
        await terminaldenYaz(l1, r.ikinci, 'counts', { kind: 'good', delta: 8 });
        await ilkParcaOnay(r.emirId);
        await olay(l2, 'running');
        await olay(l1, 'done');
        assert.equal(await durum(), 'calisiyor', 'aynı kişi öteki lotta çalışıyor');
        const fazla = await say(l2, r.ikinci, 9);
        assert.deepEqual([fazla.durum === 200 ? (await izler(l2))[3] : 8, await saglam(k)], [8, 8], 'lotun adedinden çoğu sayılmaz');
        await terminaldenYaz(l2, r.ikinci, 'counts', { kind: 'good', delta: 8 });
        await olay(l2, 'done');
        assert.notEqual(await durum(), 'tamam', 'üçüncü lot bekliyor');
        await olay(l3, 'running');
        await terminaldenYaz(l3, r.ikinci, 'counts', { kind: 'good', delta: 4 });
        await olay(l3, 'done');
        assert.deepEqual([await durum(), await saglam(k), await stok()], ['tamam', 20, 'serbest=20']);
      });

      test('emir sayfasından kabul edilip sayılan lotlar operasyonu bitirmek için terminalde ayrıca bitirilmez', async () => {
        const { r, k, nolar: [n1, n2], lk } = await lotlu([10, 10]);
        assert.equal((await ver(r.emirId, k, { parti: n1, lotAdedi: 10, kabulAdedi: 10 })).durum, 200);
        assert.equal((await ver(r.emirId, k, { parti: n2, lotAdedi: 10, kabulAdedi: 10 })).durum, 200);
        await ilkParcaOnay(r.emirId);
        await terminaldenYaz(lk[1]!, r.ikinci, 'events', { state: 'running' });
        await terminaldenYaz(lk[1]!, r.ikinci, 'events', { state: 'done' });
        assert.equal((await ortam!.sahip.tek<{ durum: string }>('SELECT durum FROM uretim_emirleri_is_emri WHERE id = $1', [adimi(k)]))!.durum, 'tamam');
      });

      test('hatalı parça lotu söylenmeden ayrılmaz ve lotun kalanını aşamaz; iptal edilince kendi lotuna döner', async () => {
        const { r, k, nolar: [n1, n2], hatali } = await lotlu([8, 8, 4]);
        const ayir = (ek: object) => istek<{ mesaj?: string; kayitId?: number }>(yonetici, 'POST', `/uretim-emirleri/${r.emirId}/hatali`, { isEmriId: adimi(k), hurdaNedeniKodu: hurdaKodu, adet: 2, aciklama: null, ...ek });
        const lotsuz = await ayir({});
        assert.deepEqual([lotsuz.durum, /kontrol lotlarına bölündü/.test(lotsuz.govde.mesaj ?? '')], [409, true], JSON.stringify(lotsuz.govde));
        const cok = await ayir({ payNo: n1, adet: 9 });
        assert.deepEqual([cok.durum, /en çok|yalnız|kaldı/.test(cok.govde.mesaj ?? '')], [400, true], JSON.stringify(cok.govde));
        await hatali(3, n2);
        assert.deepEqual((await oku(r.emirId, k)).map((l) => [l.adet, l.ayrilan, l.kalan]), [[8, 0, 8], [8, 3, 5], [4, 0, 4]]);
        assert.equal((await ver(r.emirId, k, { parti: n1, lotAdedi: 8, kabulAdedi: 8 })).durum, 200);
        assert.deepEqual((await oku(r.emirId, k)).map((l) => l.adet), [8, 8, 4], 'karar öteki lotların adedini değiştirmez');
        const kayit = (await ortam!.sahip.tek<{ id: number }>('SELECT id::int AS id FROM uretim_emirleri_hatali_kaydi WHERE is_emri_id = $1 AND kontrol_lotu_no = $2', [adimi(k), n2]))!.id;
        const iptal = await istek(yonetici, 'POST', `/uretim-emirleri/${r.emirId}/hatali-kayitlari/${kayit}/iptal`, {});
        assert.equal(iptal.durum, 200, JSON.stringify(iptal.govde));
        assert.deepEqual((await oku(r.emirId, k)).map((l) => [l.adet, l.ayrilan]), [[8, 0], [8, 0], [4, 0]], 'iptal edilen parça lotuna döner');
      });

      test('bütün işin eski paketinden lot kararı ve numune isteği alınmaz', async () => {
        const { r, k } = await lotlu([10, 10]);
        const karar = await istek<{ mesaj?: string }>(yonetici, 'POST', `/arkon/belgeler/results/${k}/yaz`, { taban: null, govde: { id: k, meas: {}, pins: [], lotKarari: { karar: 'kabul', bulunan: { Kritik: 0, Majör: 0, Minör: 0 }, at: 1 } }, kaynak: 'lk' });
        assert.deepEqual([karar.durum, /kontrol lotlarına bölündü/.test(karar.govde.mesaj ?? '')], [409, true], JSON.stringify(karar.govde));
        const id = `rq-lot-${r.emirId}`;
        const numune = await istek<{ mesaj?: string }>(operator, 'POST', `/arkon/belgeler/requests/${id}/yaz`, { taban: null, govde: { id, pkgId: k, machine: r.ikinci, status: 'waiting', at: Date.now() }, kaynak: 'lk' });
        assert.deepEqual([numune.durum, /kontrol lotlarına bölündü/.test(numune.govde.mesaj ?? '')], [409, true], JSON.stringify(numune.govde));
        assert.deepEqual(await izler(k), [0, 0, 0, 0]);
      });

      const adimDurumu = async (k: string) => (await ortam!.sahip.tek<{ durum: string }>('SELECT durum FROM uretim_emirleri_is_emri WHERE id = $1', [adimi(k)]))!.durum;
      const emirSurumu = async (id: number) => (await ortam!.sahip.tek<{ surum: number }>('SELECT surum::int AS surum FROM uretim_emri WHERE id = $1', [id]))!.surum;

      test('reddedilen lotun kırmızısı duran parça sayılmaz: parçası gelmemiş öteki lota karar verilemez; reddedilen lotun kendisi yeniden sunulur', async () => {
        const { r, k, stok, nolar: [n1, n2] } = await lotlu([10, 10]);
        await ortam!.sahip.sorgu('UPDATE stok_bakiye SET miktar = 10 WHERE parti_id IN (SELECT id FROM stok_parti WHERE uretim_emri_id = $1) AND miktar = 20', [r.emirId]);
        const ret = await ver(r.emirId, k, { ...RET, parti: n1, lotAdedi: 10 });
        assert.deepEqual([ret.durum, await stok()], [200, 'red=10'], JSON.stringify(ret.govde));
        assert.deepEqual((await oku(r.emirId, k)).map((l) => l.gelmeyen), [0, 10], 'reddedilen lotun kendi parçası istasyondadır');
        for (const g of [RET, {}]) {
          const c = await ver(r.emirId, k, { ...g, parti: n2, lotAdedi: 10, kabulAdedi: 10 });
          assert.deepEqual([c.durum, c.govde.mesaj], [409, 'Bu lotun 10 parçası daha gelmedi; hepsi istasyona gelince karar verilir.']);
        }
        const c = await ver(r.emirId, k, { parti: n1, lotAdedi: 10, kabulAdedi: 10, onceki: ret.govde.karar!.no });
        await ilkParcaOnay(r.emirId);
        assert.deepEqual([c.durum, c.govde.sayilan, await saglam(k)], [200, 10, 10], JSON.stringify(c.govde));
      });

      test('şartlı kabul edilmiş parça istasyondadır: lotlar kabul edilir; ret yalnız serbest parçayı kırmızıya alır', async () => {
        const sartli = async (emirId: number, adet: number): Promise<void> => {
          const { id } = (await ortam!.sahip.tek<{ id: number }>("UPDATE stok_bakiye SET kalite_durumu = 'sartli', miktar = $2 WHERE miktar = 20 AND parti_id IN (SELECT id FROM stok_parti WHERE uretim_emri_id = $1) RETURNING id::int", [emirId, adet]))!;
          if (adet < 20) await ortam!.sahip.sorgu('INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, statu_id, miktar, ilk_giris) SELECT malzeme_id, konum_id, parti_id, statu_id, 20 - $2::int, now() FROM stok_bakiye WHERE id = $1', [id, adet]);
        };
        const hepsi = await lotlu([10, 10]);
        await sartli(hepsi.r.emirId, 20);
        for (const parti of hepsi.nolar) {
          const c = await ver(hepsi.r.emirId, hepsi.k, { parti, lotAdedi: 10, kabulAdedi: 10 });
          assert.deepEqual([c.durum, c.govde.sayilan], [200, 10], JSON.stringify(c.govde));
        }
        await ilkParcaOnay(hepsi.r.emirId);
        assert.equal(await saglam(hepsi.k), 20);

        for (const [once, sonra] of [[{}, RET], [RET, {}]] as const) {
          const { r, k, stok, nolar: [n1, n2] } = await lotlu([10, 10]);
          await sartli(r.emirId, 10);
          for (const [parti, g] of [[n1, once], [n2, sonra]] as const) {
            const c = await ver(r.emirId, k, { ...g, parti, lotAdedi: 10, kabulAdedi: 0 });
            assert.equal(c.durum, 200, JSON.stringify(c.govde));
          }
          assert.equal(await stok(), 'red=10 sartli=10');
        }
      });

      test('istasyonu sonradan kalite dışına alınan operasyon yeniden bölünmez, lotları birleştirilir', async () => {
        const { r, k } = await lotlu([10, 10]);
        await ortam!.sahip.sorgu("UPDATE istasyon SET tip = 'montaj' WHERE id = $1", [r.ikinciId]);
        assert.equal((await bol(r.emirId, k, [8, 12])).durum, 409);
        assert.equal((await bolmeHali(r.emirId, k))!.bolunmus, true);
        const c = await birlestir(r.emirId, k);
        assert.equal(c.durum, 200, JSON.stringify(c.govde));
        assert.equal(await bolmeHali(r.emirId, k), null);
      });

      test('parçası stokta izlenmeyen işte lotların kabulü ve reddi stoktan bağımsız yürür', async () => {
        const r = await rotaliEmirKur(), [ie1, ie2] = (await isEmriIdleri(r.emirId)) as [number, number], k = ieKimligi(ie2);
        await ortam!.sahip.sorgu("UPDATE istasyon SET tip = 'kalite' WHERE id = $1", [r.ikinciId]);
        await yayinla(ieKimligi(ie1));
        await terminaldenYaz(ieKimligi(ie1), r.ilk, 'events', { state: 'running' });
        await terminaldenYaz(ieKimligi(ie1), r.ilk, 'counts', { kind: 'good', delta: 20 });
        await ilkParcaOnay(r.emirId);
        await terminaldenYaz(ieKimligi(ie1), r.ilk, 'events', { state: 'done' });
        await yayinla(k);
        await terminaldenYaz(k, r.ikinci, 'events', { state: 'running' });
        assert.equal((await ortam!.sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM stok_hareketi WHERE uretim_emri_id = $1', [r.emirId]))!.n, 0);
        assert.equal((await bol(r.emirId, k, [10, 10])).durum, 200);
        const [n1, n2] = await lotNolari(r.emirId, k);
        const c1 = await ver(r.emirId, k, { ...RET, parti: n1, lotAdedi: 10 });
        const c2 = await ver(r.emirId, k, { parti: n2, lotAdedi: 10, kabulAdedi: 10 });
        assert.deepEqual([c1.durum, c1.govde.karar?.redde, c2.durum, c2.govde.sayilan], [200, '0', 200, 10], JSON.stringify([c1.govde, c2.govde]));
        await ilkParcaOnay(r.emirId);
        assert.equal(await saglam(k), 10);
      });

      test('bitişi geri alma eksik biten lotu açar, bitişten sonra yazılan karar bunu değiştirmez; eksik yoksa en son bitirilen açılır', async () => {
        const bitir = async (x: Awaited<ReturnType<typeof lotlu>>, sira: readonly (readonly [number, number, number?])[]): Promise<void> => {
          for (const [i, adet, hurda = 0] of sira) {
            await terminaldenYaz(x.lk[i]!, x.r.ikinci, 'events', { state: 'running' });
            await terminaldenYaz(x.lk[i]!, x.r.ikinci, 'counts', { kind: 'good', delta: adet });
            if (hurda > 0) await terminaldenYaz(x.lk[i]!, x.r.ikinci, 'counts', { kind: 'scrap', delta: hurda, reason: hurdaKodu });
            await ilkParcaOnay(x.r.emirId);
            await terminaldenYaz(x.lk[i]!, x.r.ikinci, 'events', { state: 'done' });
            await sonucYaz(x.lk[i]!, { state: 'done', good: adet, scrap: hurda });
          }
          assert.equal(await adimDurumu(x.k), 'tamam');
          // Sonuç belgesi bitişten sonra yeniden yazılır: ilk lotun belgesi en yenisi olur.
          const c = await ver(x.r.emirId, x.k, { parti: x.nolar[0], lotAdedi: 10, kabulAdedi: 0 });
          assert.equal(c.durum, 200, JSON.stringify(c.govde));
        };
        for (const [sira, beklenen] of [
          [[[0, 10], [1, 6]], ['done', 'paused']], [[[1, 6], [0, 10]], ['done', 'paused']], [[[0, 7], [1, 6]], ['paused', 'paused']], [[[0, 10], [1, 6, 4]], ['done', 'paused']],
        ] as const) {
          const x = await lotlu([10, 10]);
          await bitir(x, sira);
          const c = await geriAl(yonetici, x.r.emirId, adimi(x.k));
          assert.equal(c.durum, 200, JSON.stringify(c.govde));
          assert.notEqual(await adimDurumu(x.k), 'tamam');
          assert.deepEqual(await Promise.all(x.lk.map(async (l) => (await sonucBelgesi(l))?.['state'])), beklenen, JSON.stringify(sira));
          if (beklenen[0] === 'paused' || sira[1][2] !== undefined) continue;
          assert.equal((await say(x.lk[1]!, x.r.ikinci, 4)).durum, 200, 'kalan sayım açılan lota yazılır');
          await ilkParcaOnay(x.r.emirId);
          assert.equal(await saglam(x.k), 20);
        }
      });

      test('önceki operasyondan eksik gelen parça lotların sonundan düşer; karar verilen lotun adedi o anda sabitlenir', async () => {
        const { r, k, nolar: [n1, n2] } = await lotlu([10, 10]);
        await ortam!.sahip.sorgu('UPDATE uretim_emirleri_is_emri SET saglam_adet = 17 WHERE id = (SELECT min(id) FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1)', [r.emirId]);
        const adetler = async () => (await oku(r.emirId, k)).map((l) => l.adet);
        assert.deepEqual(await adetler(), [10, 7]);
        const c = await ver(r.emirId, k, { parti: n2, lotAdedi: 7, kabulAdedi: 7 });
        assert.deepEqual([c.durum, c.govde.sayilan], [200, 7], JSON.stringify(c.govde));
        assert.deepEqual(await adetler(), [10, 7], 'karar öteki lotu küçültmez');
        assert.equal((await ver(r.emirId, k, { parti: n1, lotAdedi: 10, kabulAdedi: 10 })).durum, 200);
        await ilkParcaOnay(r.emirId);
        assert.equal(await saglam(k), 17);
      });

      test('emir bölününce karara bağlanmış lot üst işte kalır, adet öteki lotların sonundan düşer; kolun operasyonu tek lottur', async () => {
        const { r, k, nolar: [n1] } = await lotlu([8, 8, 4], true);
        assert.equal((await ver(r.emirId, k, { parti: n1, lotAdedi: 8, kabulAdedi: 0 })).durum, 200);
        const kolAyir = async (adet: number) => istek<{ mesaj?: string; altEmirId?: number }>(yonetici, 'POST', `/adimli-emirler/${r.emirId}/bol`, { adimSira: 2, adet, birlesmeOpNo: 30, surum: await emirSurumu(r.emirId) });
        const cok = await kolAyir(13);
        assert.deepEqual([cok.durum >= 400, cok.govde.mesaj], [true, 'Kontrol lotu karara bağlanmış parça ayrılamaz; en çok 12 adet ayrılabilir.']);
        assert.deepEqual((await oku(r.emirId, k)).map((l) => l.adet), [8, 8, 4]);
        const c = await kolAyir(6);
        assert.equal(c.durum, 200, JSON.stringify(c.govde));
        assert.deepEqual((await oku(r.emirId, k)).map((l) => [l.parti === n1, l.adet, l.kararlar.length]), [[true, 8, 1], [false, 6, 0]]);
        await adetlerAyni(r.emirId, k);
        const [kolAdimi] = await isEmriIdleri(c.govde.altEmirId!);
        const lotSayisi = (await ortam!.sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM uretim_emirleri_kontrol_lotu WHERE is_emri_id = $1', [kolAdimi]))!.n;
        assert.equal(lotSayisi, 0);
      });

      test('emir partilere dağıtılınca karara bağlanmış lot ana işte kalır; yalnız öteki lotların adedi dağıtılır', async () => {
        const { r, k, nolar: [n1] } = await lotlu([8, 8, 4]);
        assert.equal((await ver(r.emirId, k, { parti: n1, lotAdedi: 8, kabulAdedi: 0 })).durum, 200);
        const dagit = async (adetler: number[]) => istek<{ mesaj?: string }>(yonetici, 'POST', `/adimli-emirler/${r.emirId}/partilere-dagit`, { surum: await emirSurumu(r.emirId), partiler: adetler.map((adet) => ({ adet })) });
        const cok = await dagit([8, 12]);
        assert.deepEqual([cok.durum >= 400, /Kontrol lotu karara bağlanmış parça ayrılamaz; en çok 12/.test(cok.govde.mesaj ?? '')], [true, true], JSON.stringify(cok.govde));
        const c = await dagit([5, 7]);
        assert.equal(c.durum, 200, JSON.stringify(c.govde));
        assert.deepEqual((await oku(r.emirId, k)).map((l) => [l.parti, l.adet]), [[n1, 8]]);
        assert.equal((await ortam!.sahip.tek<{ u: boolean }>('SELECT ust_kayit AS u FROM uretim_emri WHERE id = $1', [r.emirId]))!.u, false, 'ana işte üretilecek lot var');
      });

      test('masaüstünden lotu söylenmeyen sayım ve sayım düzeltmesi reddedilir', async () => {
        const { r, k, lk: [l1] } = await lotlu([10, 10]);
        assert.equal((await say(l1!, r.ikinci, 6)).durum, 200);
        await ilkParcaOnay(r.emirId);
        const sayimId = (await ortam!.sahip.tek<{ id: number }>('SELECT max(id)::int AS id FROM uretim_sayimi WHERE is_emri_id = $1', [adimi(k)]))!.id;
        const duzelt = await istek<{ mesaj?: string }>(yonetici, 'POST', `/adimli-emirler/${r.emirId}/elle-duzeltme`, { sayimId, adet: 4, hurdaNedeniId: null, neden: 'ORN düzeltme' });
        assert.deepEqual([duzelt.durum, duzelt.govde.mesaj], [409, 'Bu operasyon kontrol lotlarına bölündü; kaydı lotun kartından girin.']);
        const makineId = (await makinesi(adimi(k))).id;
        const elle = await istek<{ mesaj?: string }>(yonetici, 'POST', `/adimli-emirler/${r.emirId}/elle-hareket`, {
          isEmriId: adimi(k), baslangic: null, bitis: null, saglam: 2, hurda: 0, hurdaNedeniId: null, operatorId, makineId, not: null, engelOnayi: true,
        });
        assert.deepEqual([elle.durum, elle.govde.mesaj], [409, 'Bu operasyon kontrol lotlarına bölündü; kaydı lotun kartından girin.']);
        assert.equal(await saglam(k), 6);
      });

      test('sıkılık geçmişine bölünmüş iş bir kez girer: lot kaydı işin kaçıncı lotu olduğunu taşır', async () => {
        const { r, k, nolar } = await lotlu([10, 10]);
        for (const parti of nolar) assert.equal((await ver(r.emirId, k, { parti, lotAdedi: 10, kabulAdedi: 10 })).durum, 200);
        const kayitlar = (await ortam!.sahip.sorgu<{ l: object }>("SELECT govde->'emirLotu' AS l FROM kalite_merkezi_belge WHERE koleksiyon = 'lot' AND govde->>'uretimEmriId' = $1 ORDER BY govde->>'no'", [String(r.emirId)])).map((x) => x.l);
        assert.deepEqual(kayitlar, nolar.map((no, i) => ({ isEmriId: adimi(k), no, sayi: 2, sira: i + 1 })));
      });
    });
  });
});
