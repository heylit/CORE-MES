import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { hazirlikGorevleri, hazirlikGorevleriAc } from '../projeler/disari.ts';
import { hazirligiKapananEmirler, uretimEmriAc } from './disari.ts';
import { hazirlikCozucusuKaydet } from './hazirlik.ts';
import { isEmriHazirligiEkle } from './hazirlik-gorevi.ts';
import { gorevinSistemHali, hazirligiKapatanEmir } from './kurallar.ts';
import { EMIR_DURUMLARI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { IsEmriGirdisi } from './disari.ts';
import { butunOlaylariVeEskiKademeleriAc } from '../bildirim/disari.ts';

const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T }

// 3396 Risk K-A: hangi emir durumu hazırlık görevini kapatır.
describe('uretim-emirleri hazırlığı kapatan emir (3396)', () => {
  test('bitti, iptal ve olmayan emir kapatır; taslak, planlı, başlamış sürer', () => {
    assert.deepEqual(EMIR_DURUMLARI.filter((d) => hazirligiKapatanEmir(d)), ['bitti', 'iptal']);
    assert.equal(hazirligiKapatanEmir(undefined), true);
  });
});

// 3396 a: şablonun hazırlık kalemi emir ya da iş emri başına görev doğurur; kapalı madde doğurmaz; ikinci kez uygulanınca çoğalmaz.
describe('uretim-emirleri hazırlık görevi (3396, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let projeId = 0;
  let emirProjesi = 0;
  let sablonId = 0;
  let planlamaRolId = 0;
  let tipId = 0;
  let urunNo = 0;
  let rev = 0;
  let makineId = 0;
  const cerezler = new Map<string, string>();
  const kullanicilar = new Map<string, Kullanici>();
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const kim = (ad: string): Kullanici => {
    const k = kullanicilar.get(ad);
    if (k === undefined) throw new Error(`kişi yok: ${ad}`);
    return k;
  };
  async function istek<T = unknown>(ad: string, yol: string, govde: unknown): Promise<Cevap<T>> {
    const c = await app.inject({
      method: 'POST', url: `/api${yol}`, headers: { cookie: cerezler.get(ad) ?? '', [ISTEK_KIMLIGI_BASLIGI]: randomUUID() }, payload: govde as object,
    });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }
  async function kisiEkle(kullaniciAdi: string, rolKodu: string, ...ekIslemler: string[]): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    const yoneticiRolu = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    if (!rol || !yoneticiRolu) throw new Error('rol yok');
    for (const ekIslem of ekIslemler) await o().sahip.sorgu('INSERT INTO rol_islemi (rol_id, islem) VALUES ($1, $2) ON CONFLICT DO NOTHING', [rol.id, ekIslem]);
    const k = await o().vt.tx(async (db) => {
      const yeni = await yoneticiOlustur(db, { ad: `Deneme ${kullaniciAdi}`, kullaniciAdi, parola: PAROLA });
      await rolAta(db, yoneticiId, yeni, rol.id);
      await rolAl(db, yoneticiId, yeni, yoneticiRolu.id);
      return kullaniciYukle(db, yeni);
    });
    if (k === null) throw new Error('kullanıcı yüklenemedi');
    kullanicilar.set(kullaniciAdi, k);
    const giris = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(giris.statusCode, 200);
    cerezler.set(kullaniciAdi, String(giris.headers['set-cookie']).split(';')[0] ?? '');
  }
  const adim = (sira: number): IsEmriGirdisi => ({
    sira, opNo: sira * 10, ad: `Adım ${sira}`, operasyonTipiId: tipId, kaynak: { tur: 'makine', id: makineId },
    ayarSuresiDk: '10', birimSureDk: '1.5', terminGun: null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
  });
  // Emir projesiz açılamaz: "başka proje" durumunda emir şablonsuz bir projededir, görevler hazırlık projesinde açılır.
  const emirAc = (proje: number | null) => o().vt.tx((db) => uretimEmriAc(db, kim('planlama_proje'), {
    malzemeNo: urunNo, adet: 3, teslim: null, kaynakRotaRevizyonId: rev, projeId: proje ?? emirProjesi, isEmirleri: [adim(1), adim(2)],
  }));
  // 3458-2 a: şablon projeye yalnız Projeler > Görevleri dağıt ile uygulanır; hazırlık görevlerini de o açar.
  const projeDagit = (proje: number, sablon: number) => istek<{ projeGorevi: number; hazirlikGorevi: number }>('mudur', `/projeler/${String(proje)}/dagit`, { sablonId: sablon });
  const gorevler = (emirId: number) => o().vt.okumaTx((db) => hazirlikGorevleri(db, [emirId]));
  const ozet = async (emirId: number) => (await gorevler(emirId)).map((g) => `${g.madde}:${g.isEmriId === null ? 'emir' : 'ie'}`).sort();

  before(async () => {
    ortam = await testVeritabaniKur('uretim_hazirlik_gorevi');
    // 3478: olaylar varsayılan kapalıdır; bu dosya 3478'den önceki gibi açık olaylarla çalışır.
    await ortam.vt.tx((db) => butunOlaylariVeEskiKademeleriAc(db, null));
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    const yeniProje = async (kod: string) => (await ortam!.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ($1, 'Deneme proje', $2) RETURNING id", [kod, yoneticiId]))!.id;
    projeId = await yeniProje('UE.HZG');
    emirProjesi = await yeniProje('UE.HZE');
    await kisiEkle('planlama_proje', 'planlama_proje');
    // Hazırlık dağıtma işlemi olmayan rol (3396-4 a: planlama artık dağıtır).
    await kisiEkle('yetkisiz', 'cam');
    // Emrin sistem hâli yalnız adımlı emri okuyana gider; satış projeyi okur, emri okumaz (yetki matrisi).
    // 3905: başkasının görevini görmek ayrı işlemdir; okur ve dağıtıcının rolü onu taşır, CAM (yetkisiz) taşımaz.
    await kisiEkle('okur', 'satis', 'projeler.gorev-tumu');
    await kisiEkle('dagitici', 'kalite', 'projeler.hazirlik-dagit', 'projeler.gorev-tumu');
    // Görevleri dağıtan kişi atanan rolün üyesi olmasın: kişi kendine zil almaz.
    await kisiEkle('mudur', 'mudur');
    planlamaRolId = (await ortam.vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'planlama_proje'"))!.id;
    await ortam.sahip.sorgu("INSERT INTO uretim_emirleri_hazirlik_maddesi (kod, ad, kisa, sira, sistem) VALUES ('ozel-a', 'Boya onayı', 'Boya', 130, false)");
    await ortam.sahip.sorgu("UPDATE uretim_emirleri_hazirlik_maddesi SET acik = false WHERE kod = 'malzeme'");
    sablonId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO projeler_gorev_sablonu (ad, olusturan_id) VALUES ('Hazırlık', $1) RETURNING id", [yoneticiId]))!.id;
    const kalem = (sira: number, ad: string, madde: string | null) => ortam!.sahip.sorgu(
      `INSERT INTO projeler_gorev_sablon_kalemi (sablon_id, sira, ad, dayanak, gun, sure_gun, yapan_rol_id, hazirlik_maddesi)
       VALUES ($1, $2, $3, 'baslangic', 0, 2, $4, $5)`, [sablonId, sira, ad, planlamaRolId, madde]);
    await kalem(0, 'Başlangıç toplantısı', null);
    await kalem(1, 'CNC programı', 'cnc');
    await kalem(2, 'Çizim onayı', 'cizim');
    await kalem(3, 'Malzeme', 'malzeme');
    await kalem(4, 'Boya onayı', 'ozel-a');
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('HZG-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('HZG-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    urunNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('hzg-dnm-1', 'mamul', 'HZG-DNM-', 1, 'aktif', $1, $2, $2) RETURNING no`, [JSON.stringify({ id: 'hzg-dnm-1', com: { ad: 'Deneme mamul' } }), yoneticiId]))!.no;
    rev = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme) VALUES ($1, 'mamul', 'ZZ', 'iptal', $2, $2, now()) RETURNING id",
      [urunNo, yoneticiId]))!.id;
    const im = await ortam.sahip.tek<{ id: number }>("INSERT INTO is_merkezi (kod, ad) VALUES ('HZGM', 'Deneme Merkezi') RETURNING id");
    const istasyonId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ('HZGI', 'Deneme İstasyonu', $1) RETURNING id", [im?.id]))!.id;
    makineId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO makine (kod, ad, istasyon_id) VALUES ('HZG1', 'Tezgah', $1) RETURNING id", [istasyonId]))!.id;
  });
  after(async () => { await ortam?.kaldir(); });

  test('yetkisiz kişi hazırlık projesi kuramaz (403)', async () => {
    const { uretimEmriId } = await emirAc(null);
    assert.equal((await istek('yetkisiz', `/adimli-emirler/${String(uretimEmriId)}/hazirlik-projesi`, { projeId, sablonId })).durum, 403);
  });

  test('şablonla kurulunca: iş emri maddeleri emir başına tek görev (iş emirleri adım), çizim emir başına; kapalı malzeme yok; tekrarı çoğalmaz', async () => {
    const { uretimEmriId } = await emirAc(null);
    const yol = `/adimli-emirler/${String(uretimEmriId)}/hazirlik-projesi`;
    assert.equal((await istek('dagitici', yol, { projeId, sablonId })).durum, 400, 'dağıtılmamış şablon hazırlıktan uygulanmaz');
    const pd = await projeDagit(projeId, sablonId);
    assert.equal(pd.durum, 200, JSON.stringify(pd.govde));
    assert.deepEqual([pd.govde.projeGorevi, pd.govde.hazirlikGorevi], [1, 0], 'projeye bağlı emir yok; hazırlık görevi emir bağlanınca açılır');
    const c = await istek<{ eklenen: number }>('dagitici', yol, { projeId, sablonId });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal(c.govde.eklenen, 3);
    assert.deepEqual(await ozet(uretimEmriId), ['cizim:emir', 'cnc:emir', 'ozel-a:emir']);
    const cncGorevi = (await gorevler(uretimEmriId)).find((g) => g.madde === 'cnc');
    assert.deepEqual(cncGorevi?.adimlar.map((a) => a.yapildi), [false, false], 'iki iş emri görevin iki adımı');
    assert.equal((await o().sahip.sorgu('SELECT ad FROM projeler_gorev_adimi WHERE gorev_id = $1 ORDER BY sira', [cncGorevi?.id])).map((x) => (x as { ad: string }).ad).join('|').includes(' / 10|'), true, 'adım adı emir no / operasyon no');
    const normal = await o().sahip.sorgu<{ ad: string }>('SELECT ad FROM projeler_gorev WHERE proje_id = $1 AND hazirlik_maddesi IS NULL', [projeId]);
    assert.deepEqual(normal.map((x) => x.ad), ['Başlangıç toplantısı'], 'hazırlık dışı kalem bir kez proje görevi olur');
    const tekrar = await istek<{ eklenen: number }>('dagitici', yol, { projeId, sablonId });
    assert.equal(tekrar.govde.eklenen, 0);
    assert.equal((await gorevler(uretimEmriId)).length, 3);
    assert.equal((await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM projeler_proje_sablonu WHERE proje_id = $1', [projeId]))?.n, 1);
  });

  test('iptal edilen görevin yerine yenisi açılabilir; emir açılınca projedeki şablonun görevleri kendiliğinden doğar', async () => {
    const { uretimEmriId } = await emirAc(projeId);
    assert.deepEqual(await ozet(uretimEmriId), ['cizim:emir', 'cnc:emir', 'ozel-a:emir']);
    const cizim = (await gorevler(uretimEmriId)).find((g) => g.madde === 'cizim');
    await o().sahip.sorgu("UPDATE projeler_gorev SET durum = 'iptal' WHERE id = $1", [cizim?.id]);
    const c = await istek<{ eklenen: number }>('dagitici', `/adimli-emirler/${String(uretimEmriId)}/hazirlik-projesi`, { projeId, sablonId: null });
    assert.equal(c.govde.eklenen, 1);
    await assert.rejects(o().sahip.sorgu(
      `INSERT INTO projeler_gorev (proje_id, ad, plan_baslangic, plan_bitis, olusturan_id, hazirlik_maddesi, hazirlik_emri_id)
       VALUES ($1, 'Çift', current_date, current_date, $2, 'cizim', $3)`, [projeId, yoneticiId, uretimEmriId]), /hazirlik_tekil/);
    await assert.rejects(o().sahip.sorgu(
      `INSERT INTO projeler_gorev (proje_id, ad, plan_baslangic, plan_bitis, olusturan_id, hazirlik_emri_id)
       VALUES ($1, 'Yarım', current_date, current_date, $2, $3)`, [projeId, yoneticiId, uretimEmriId]), /hazirlik_butun/);
  });

  test('pencere seçenekleri: şablonla kaç görev doğacağı açık maddeye ve iş emri sayısına göredir; yetkisize 403', async () => {
    const { uretimEmriId } = await emirAc(null);
    const yol = `/api/adimli-emirler/${String(uretimEmriId)}/hazirlik-projesi`;
    assert.equal((await app.inject({ method: 'GET', url: yol, headers: { cookie: cerezler.get('yetkisiz') ?? '' } })).statusCode, 403);
    const c = await app.inject({ method: 'GET', url: yol, headers: { cookie: cerezler.get('dagitici') ?? '' } });
    assert.equal(c.statusCode, 200, c.body);
    const v = c.json<{ emirProjeId: number; acikGorev: number; sablonlar: { id: number; dogacak: number; ozet: string }[]; projeler: { id: number }[] }>();
    assert.equal(v.emirProjeId, emirProjesi);
    assert.equal(v.acikGorev, 0);
    const sb = v.sablonlar.find((x) => x.id === sablonId);
    assert.equal(sb?.dogacak, 3);
    assert.match(sb?.ozet ?? '', /^NC program, Boya onayı \(emir başına tek görev, 2 iş emri adım\) ve emir başına Çizim/);
    assert.ok(v.projeler.some((x) => x.id === projeId));
  });

  // 3611-1: pencerenin "kaç görev doğacak" sayısı ve özeti kalemin emir türü ve operasyon süzgecine uyar (süzgeçsiz hesap bu testi kırar).
  test('3611-1 pencere seçenekleri: emir türü uymayan ve operasyonu uymayan kalem sayılmaz', async () => {
    const { uretimEmriId } = await emirAc(null);
    const sablon = async (ad: string, kalemler: { madde: string; turler?: string[]; tipler?: number[] }[]) => {
      const id = (await o().sahip.tek<{ id: number }>('INSERT INTO projeler_gorev_sablonu (ad, olusturan_id) VALUES ($1, $2) RETURNING id', [ad, yoneticiId]))!.id;
      let sira = 0;
      for (const k of kalemler) {
        await o().sahip.sorgu(
          `INSERT INTO projeler_gorev_sablon_kalemi (sablon_id, sira, ad, dayanak, gun, sure_gun, yapan_rol_id, hazirlik_maddesi, emir_turleri, operasyon_tipleri)
           VALUES ($1, $2, $3, 'baslangic', 0, 2, $4, $5, $6::text[], $7::int[])`, [id, (sira += 1), k.madde, planlamaRolId, k.madde, k.turler ?? [], k.tipler ?? []]);
      }
      return id;
    };
    const turde = await sablon('SZG tür', [{ madde: 'cnc', turler: ['fai'] }, { madde: 'cizim' }]);
    const uyan = await sablon('SZG uyan', [{ madde: 'cnc', turler: ['seri'], tipler: [tipId] }]);
    const uymayan = await sablon('SZG op', [{ madde: 'cnc', tipler: [tipId + 100000] }, { madde: 'cizim', turler: ['seri'] }]);
    const c = await app.inject({ method: 'GET', url: `/api/adimli-emirler/${String(uretimEmriId)}/hazirlik-projesi`, headers: { cookie: cerezler.get('dagitici') ?? '' } });
    assert.equal(c.statusCode, 200, c.body);
    const v = c.json<{ sablonlar: { id: number; dogacak: number; ozet: string }[] }>().sablonlar;
    const al = (id: number) => v.find((x) => x.id === id);
    assert.equal(al(turde)?.dogacak, 1, 'seri emirde yalnız FAI olan CNC kalemi sayılmaz');
    assert.doesNotMatch(al(turde)?.ozet ?? '', /NC program/);
    assert.equal(al(uyan)?.dogacak, 1);
    assert.match(al(uyan)?.ozet ?? '', /NC program \(emir başına tek görev, 2 iş emri adım\)/);
    assert.equal(al(uymayan)?.dogacak, 1, 'operasyonu uymayan CNC sayılmaz, çizim sayılır');
    assert.doesNotMatch(al(uymayan)?.ozet ?? '', /NC program/);
  });

  test('Proje > Hazırlık: deneme hiçbir şey yazmaz ve alıcıyı rol üye sayısıyla verir; dağıt aynı sayıda görev açar; matris hücreleri görevden', async () => {
    const dagitProjesi = (await o().sahip.tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('UE.HZD', 'Dağıt', $1) RETURNING id", [yoneticiId]))!.id;
    const a = await emirAc(dagitProjesi);
    const b = await emirAc(dagitProjesi);
    const dagit = (deneme: boolean) => istek<{ eklenen: number; gorevSayisi: number; toplamKisi: number; alicilar: { tur: string; kisiSayisi: number; gorevler: { madde: string; sayi: number }[] }[] }>(
      'dagitici', '/hazirlik-matrisi/dagit', { projeId: dagitProjesi, sablonId, deneme });
    assert.equal((await istek('yetkisiz', '/hazirlik-matrisi/dagit', { projeId: dagitProjesi, sablonId, deneme: true })).durum, 403);
    const d = await dagit(true);
    assert.equal(d.durum, 200, JSON.stringify(d.govde));
    assert.deepEqual([d.govde.eklenen, d.govde.gorevSayisi], [0, 6]);
    assert.equal(d.govde.alicilar.length, 1);
    assert.equal(d.govde.alicilar[0]?.tur, 'rol');
    assert.ok((d.govde.alicilar[0]?.kisiSayisi ?? 0) >= 1);
    assert.equal(d.govde.toplamKisi, d.govde.alicilar[0]?.kisiSayisi);
    assert.equal((await gorevler(a.uretimEmriId)).length, 0, 'deneme görev açmaz');
    assert.equal((await o().sahip.tek<{ n: number }>('SELECT count(*)::int AS n FROM projeler_proje_sablonu WHERE proje_id = $1', [dagitProjesi]))?.n, 0, 'deneme şablon uygulamaz');
    assert.equal((await dagit(false)).durum, 400, 'dağıtılmamış şablon hazırlıktan açılmaz');
    const g = await projeDagit(dagitProjesi, sablonId);
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.equal(g.govde.hazirlikGorevi, 6, 'Görevleri dağıt denemenin saydığı kadar hazırlık görevi açar');
    assert.equal((await dagit(false)).govde.eklenen, 0);
    assert.equal((await dagit(true)).govde.gorevSayisi, 0, 'dağıtılmış görev yeniden sayılmaz');

    const m = await app.inject({ method: 'GET', url: `/api/hazirlik-matrisi?projeId=${String(dagitProjesi)}`, headers: { cookie: cerezler.get('dagitici') ?? '' } });
    assert.equal(m.statusCode, 200, m.body);
    const v = m.json<{ dagitir: boolean; maddeler: { kod: string }[]; emirler: { id: number; isEmirleri: unknown[] }[]; gorevler: { id: number; madde: string; emriId: number; yapan: { tur: string } | null; surum: number }[] }>();
    assert.equal(v.dagitir, true);
    assert.deepEqual(v.maddeler.map((x) => x.kod), ['cnc', 'cizim', 'ozel-a']);
    assert.deepEqual(v.emirler.map((e) => e.id), [a.uretimEmriId, b.uretimEmriId]);
    assert.equal(v.gorevler.length, 10);
    assert.ok(v.gorevler.every((x) => x.yapan?.tur === 'rol'));

    const hedef = v.gorevler.find((x) => x.madde === 'cizim' && x.emriId === b.uretimEmriId)!;
    const ata = (govde: unknown, ad = 'dagitici') => istek<{ surum: number }>(ad, `/projeler/gorevler/${String(hedef.id)}/hazirlik-ata`, govde);
    assert.equal((await ata({ sorumluKisiId: kim('planlama_proje').id, yapanRolId: null, surum: hedef.surum }, 'yetkisiz')).durum, 403);
    assert.equal((await ata({ sorumluKisiId: kim('planlama_proje').id, yapanRolId: planlamaRolId, surum: hedef.surum })).durum, 400);
    const atandi = await ata({ sorumluKisiId: kim('planlama_proje').id, yapanRolId: null, surum: hedef.surum });
    assert.equal(atandi.durum, 200, JSON.stringify(atandi.govde));
    assert.equal((await ata({ sorumluKisiId: null, yapanRolId: planlamaRolId, surum: hedef.surum })).durum, 409, 'eski sürüm');
    const sonra = (await gorevler(b.uretimEmriId)).find((x) => x.id === hedef.id);
    assert.deepEqual([sonra?.sorumluKisiId, sonra?.yapanRolId], [kim('planlama_proje').id, null]);
  });

  // 3430 a: hücre görevin hâlinin yanında maddenin sistemdeki hâlini taşır; görev bitse de madde eksik kalabilir.
  test('matris görevin yanında maddenin sistem hâlini verir: iş emri satırından, emir genelinden; özel maddede null', async () => {
    const proje = (await o().sahip.tek<{ id: number }>("INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('UE.HZS', 'Sistem', $1) RETURNING id", [yoneticiId]))!.id;
    const a = await emirAc(proje);
    const [ie1, ie2] = a.isEmriIdleri;
    assert.equal((await projeDagit(proje, sablonId)).durum, 200);
    await o().sahip.sorgu("UPDATE projeler_gorev SET durum = 'bitti', ilerleme = 100, gercek_baslangic = CURRENT_DATE, gercek_bitis = CURRENT_DATE WHERE hazirlik_emri_id = $1 AND hazirlik_maddesi = 'cnc'", [a.uretimEmriId]);
    const onceki = hazirlikCozucusuKaydet('cnc', async (_db, idler) => new Map(idler.filter((x) => x === ie1).map((x) => [x, { durum: 'tamam', secildi: true }] as const)));
    try {
      const m = await app.inject({ method: 'GET', url: `/api/hazirlik-matrisi?projeId=${String(proje)}`, headers: { cookie: cerezler.get('dagitici') ?? '' } });
      assert.equal(m.statusCode, 200, m.body);
      const v = m.json<{ gorevler: { madde: string; isEmriId: number | null; durum: string; sistem: string | null }[] }>();
      const hal = (madde: string, isEmriId: number | null) => v.gorevler.find((g) => g.madde === madde && g.isEmriId === isEmriId);
      assert.deepEqual([hal('cnc', ie1!)?.durum, hal('cnc', ie1!)?.sistem], ['bitti', 'tamam']);
      assert.deepEqual([hal('cnc', ie2!)?.durum, hal('cnc', ie2!)?.sistem], ['bitti', 'bilinmiyor'], 'çözücünün bilmediği iş emri: görev bitti, sistem bilinmiyor');
      assert.ok(hal('cizim', null)?.sistem !== null, 'emir geneli madde emrin hâlinden');
      assert.ok(v.gorevler.filter((g) => g.madde.startsWith('ozel-')).every((g) => g.sistem === null), 'özel maddenin sistem hâli yok');
      const okur = await app.inject({ method: 'GET', url: `/api/hazirlik-matrisi?projeId=${String(proje)}`, headers: { cookie: cerezler.get('okur') ?? '' } });
      assert.equal(okur.statusCode, 200, okur.body);
      const ov = okur.json<{ gorevler: { sistem: string | null }[] }>();
      assert.ok(ov.gorevler.length > 0 && ov.gorevler.every((g) => g.sistem === null), 'emri okuyamayana sistem hâli gitmez');
      const y = await app.inject({ method: 'GET', url: `/api/projeler/${String(proje)}/yonetim`, headers: { cookie: cerezler.get('okur') ?? '' } });
      assert.equal(y.statusCode, 200, y.body);
      const tur = y.json<{ gorevler: { hazirlikMaddesi: string | null }[] }>().gorevler.map((g) => g.hazirlikMaddesi);
      assert.ok(tur.includes('cnc') && tur.includes('cizim'), 'proje görev listesinde hazırlık görevi maddesiyle gelir');
      const yabanci = await app.inject({ method: 'GET', url: `/api/hazirlik-matrisi?projeId=${String(proje)}`, headers: { cookie: cerezler.get('yetkisiz') ?? '' } });
      assert.equal(yabanci.statusCode, 200, yabanci.body);
      assert.deepEqual(yabanci.json<{ gorevler: unknown[] }>().gorevler, [], '3905: kendi görevi olmayana matriste hücre gitmez');
    } finally {
      hazirlikCozucusuKaydet('cnc', onceki);
    }
  });

  test('gorevinSistemHali: iş emri satırı önce, yoksa emir geneli; okunamayan emirde null', () => {
    const h = {
      maddeler: [{ madde: 'cnc' as const, durum: 'eksik' as const, muafTutulur: true, isEmriDuzeyi: true }, { madde: 'cizim' as const, durum: 'tamam' as const, muafTutulur: true, isEmriDuzeyi: false }],
      muafiyetler: [],
      isEmirleri: [{ isEmriId: 5, opNo: 10, ad: 'Torna', bitti: false, maddeler: [{ madde: 'cnc' as const, durum: 'tamam' as const }] }],
    };
    assert.equal(gorevinSistemHali(h, 'cnc', 5), 'tamam');
    assert.equal(gorevinSistemHali(h, 'cnc', null), 'eksik');
    assert.equal(gorevinSistemHali(h, 'cizim', 5), 'tamam', 'iş emri satırında olmayan madde emir geneline düşer');
    assert.equal(gorevinSistemHali(h, 'ozel-a', 5), null);
    assert.equal(gorevinSistemHali(undefined, 'cnc', 5), null);
  });

  test('kapalı projeye kurulmaz; şablonsuz projede açılan emir görev doğurmaz', async () => {
    const { uretimEmriId } = await emirAc(null);
    await o().sahip.sorgu("UPDATE projeler_proje SET durum = 'tamamlandi' WHERE kod = 'UE.HZG'");
    try {
      assert.equal((await istek('dagitici', `/adimli-emirler/${String(uretimEmriId)}/hazirlik-projesi`, { projeId, sablonId })).durum, 400);
    } finally {
      await o().sahip.sorgu("UPDATE projeler_proje SET durum = 'aktif' WHERE kod = 'UE.HZG'");
    }
    const e = await emirAc(null);
    assert.equal((await gorevler(e.uretimEmriId)).length, 0);
  });
  // --- Test incelemesi T7, T8 (3396) ---
  const yeniProje = async (kod: string) => (await o().sahip.tek<{ id: number }>(
    "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ($1, 'Deneme proje', $2) RETURNING id", [kod, yoneticiId]))!.id;
  const yeniSablon = async (ad: string, kalemler: readonly { madde: string | null; rol?: boolean; dayanak?: 'baslangic' | 'termin'; gun?: number }[]) => {
    const id = (await o().sahip.tek<{ id: number }>('INSERT INTO projeler_gorev_sablonu (ad, olusturan_id) VALUES ($1, $2) RETURNING id', [ad, yoneticiId]))!.id;
    for (const [i, k] of kalemler.entries()) {
      await o().sahip.sorgu(
        `INSERT INTO projeler_gorev_sablon_kalemi (sablon_id, sira, ad, dayanak, gun, sure_gun, yapan_rol_id, hazirlik_maddesi)
         VALUES ($1, $2, $3, $4, $5, 2, $6, $7)`, [id, i, `Kalem ${String(i)}`, k.dayanak ?? 'baslangic', k.gun ?? 0, k.rol === false ? null : planlamaRolId, k.madde]);
    }
    return id;
  };
  type Dagit = { eklenen: number; gorevSayisi: number; toplamKisi: number; atanmamis: number };
  const dagitIstek = (proje: number, sablon: number | null, deneme: boolean) => istek<Dagit>('dagitici', '/hazirlik-matrisi/dagit', { projeId: proje, sablonId: sablon, deneme });
  const atamaZili = async (kisiId: number, proje: number) => (await o().sahip.tek<{ n: number }>(
    "SELECT count(*)::int AS n FROM bildirim_kaydi WHERE kisi_id = $1 AND tur = 'projeler.gorev-atandi' AND tekil_anahtar = $2", [kisiId, `projeler.gorev-atandi:proje-${String(proje)}`]))?.n;

  test('T7 dağıtım engelleri: kapalı projede 400 ve dagitir false; kapalı emir atlanır; kapalı emre hazırlık projesi 409', async () => {
    const proje = await yeniProje('UE.HZK');
    const acik = await emirAc(proje);
    const kapali = await emirAc(proje);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [kapali.uretimEmriId]);
    const d = await projeDagit(proje, sablonId);
    assert.equal(d.durum, 200, JSON.stringify(d.govde));
    assert.equal(d.govde.hazirlikGorevi, 3, 'yalnız açık emir');
    assert.equal((await gorevler(acik.uretimEmriId)).length, 3);
    assert.equal((await gorevler(kapali.uretimEmriId)).length, 0, 'kapalı emre görev açılmaz');
    assert.equal((await istek('dagitici', `/adimli-emirler/${String(kapali.uretimEmriId)}/hazirlik-projesi`, { projeId: proje, sablonId })).durum, 409);
    const matris = async () => (await app.inject({ method: 'GET', url: `/api/hazirlik-matrisi?projeId=${String(proje)}`, headers: { cookie: cerezler.get('dagitici') ?? '' } })).json<{ dagitir: boolean }>();
    assert.equal((await matris()).dagitir, true);
    await o().sahip.sorgu("UPDATE projeler_proje SET durum = 'tamamlandi' WHERE id = $1", [proje]);
    assert.equal((await matris()).dagitir, false, 'kapalı projede dağıt düğmesi yok');
    assert.equal((await dagitIstek(proje, sablonId, true)).durum, 400);
  });

  test('T7 durduran madde kısıtı aşılıp kapatılsa da görev doğar; atanmamış ve toplam kişi doğru sayılır', async () => {
    const proje = await yeniProje('UE.HZA');
    await emirAc(proje);
    const sablon = await yeniSablon('Atanmamış', [{ madde: 'cnc' }, { madde: 'ozel-a', rol: false }, { madde: 'cizim', rol: false }]);
    const d = await dagitIstek(proje, sablon, true);
    assert.equal(d.durum, 200, JSON.stringify(d.govde));
    assert.deepEqual([d.govde.gorevSayisi, d.govde.atanmamis], [3, 2], 'cnc rolde; ozel-a ve çizim atanmamış');
    assert.equal(d.govde.toplamKisi, 1, 'toplam kişi rolün tek üyesi; atanmamış görev kişi saymaz');
    await o().sahip.sorgu('ALTER TABLE uretim_emirleri_hazirlik_maddesi DROP CONSTRAINT uretim_emirleri_hazirlik_maddesi_durduran_kilit, DROP CONSTRAINT uretim_emirleri_hazirlik_maddesi_kapanmaz');
    try {
      await o().sahip.sorgu("UPDATE uretim_emirleri_hazirlik_maddesi SET acik = false WHERE kod = 'cnc'");
      assert.equal((await dagitIstek(proje, sablon, true)).govde.gorevSayisi, 3, 'durduran madde kapatılamaz sayılır');
    } finally {
      await o().sahip.sorgu("UPDATE uretim_emirleri_hazirlik_maddesi SET acik = true WHERE kod = 'cnc'");
      await o().sahip.sorgu('ALTER TABLE uretim_emirleri_hazirlik_maddesi ADD CONSTRAINT uretim_emirleri_hazirlik_maddesi_durduran_kilit CHECK (NOT durduran OR acik), '
        + "ADD CONSTRAINT uretim_emirleri_hazirlik_maddesi_kapanmaz CHECK (kod NOT IN ('cnc', 'cizim', 'yayin') OR acik)");
    }
  });

  test('T8 açma: deneme zil çalmaz, dağıt çalar; aynı madde iki kalemde tek görev; iş emirsiz emirde iş emri maddesi emir başına; son gün emrin teslimine göre', async () => {
    const proje = await yeniProje('UE.HZB');
    await emirAc(proje);
    const sablon = await yeniSablon('Çift', [{ madde: 'cnc' }, { madde: 'cnc' }]);
    const uye = kim('planlama_proje').id;
    const d = await dagitIstek(proje, sablon, true);
    assert.equal(d.govde.gorevSayisi, 1, 'iki CNC kalemi aynı emirde bir kez sayılır');
    assert.equal(await atamaZili(uye, proje), 0, 'deneme bildirim göndermez');
    assert.equal((await projeDagit(proje, sablon)).govde.hazirlikGorevi, 1);
    assert.equal(await atamaZili(uye, proje), 1, 'dağıt atama zilini çalar');
    // Tek bildirim birden çok görevi anlatır; açılacak tek görev olmadığı için liste açılır.
    assert.equal((await o().sahip.tek<{ yol: string }>("SELECT yol FROM bildirim_kaydi WHERE kisi_id = $1 AND tekil_anahtar = $2", [uye, `projeler.gorev-atandi:proje-${String(proje)}`]))?.yol, '/proje-gorevlerim');

    const termin = await yeniSablon('Termin', [{ madde: 'cnc', dayanak: 'termin', gun: -3 }]);
    const p2 = await yeniProje('UE.HZT');
    const t = await o().sahip.tek<{ teslim: string; bitis: string; bitis2: string }>(
      "SELECT (current_date + 40)::text AS teslim, (current_date + 90)::text AS bitis, (current_date + 38)::text AS bitis2");
    await o().sahip.sorgu('UPDATE projeler_proje SET bitis = $2 WHERE id = $1', [p2, t!.bitis]);
    assert.equal((await projeDagit(p2, termin)).govde.hazirlikGorevi, 0, 'projeye bağlı emir yok');
    const r = await o().vt.tx((db) => hazirlikGorevleriAc(db, yoneticiId, {
      projeId: p2, sablonId: termin, hedefler: [{ emriId: 990001, emirNo: 'ORN-UE-9', isEmirleri: [] }],
      maddeler: new Map([['cnc', { ad: 'CNC kurulumu', isEmriDuzeyi: true }]]), tarih: { baslangic: null, bitis: t!.teslim },
    }));
    assert.equal(r.eklenen, 1, 'iş emri yoksa iş emri maddesi emir başına bir görev');
    const g = await o().sahip.tek<{ is_emri: number | null; plan_bitis: string }>(
      'SELECT hazirlik_is_emri_id AS is_emri, plan_bitis::text AS plan_bitis FROM projeler_gorev WHERE hazirlik_emri_id = 990001');
    assert.deepEqual([g?.is_emri, g?.plan_bitis], [null, t!.bitis2], 'termin dayanağı emrin teslimi (teslim - 3 + 2 - 1), proje bitişi değil');
  });

  test('T10 kablolamanın verdiği çözücü: iptal edilen ve olmayan emir kapalı, açık emir değil', async () => {
    const acik = await emirAc(null);
    const iptal = await emirAc(null);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [iptal.uretimEmriId]);
    const k = await o().vt.okumaTx((db) => hazirligiKapananEmirler(db, [acik.uretimEmriId, iptal.uretimEmriId, 990777]));
    assert.deepEqual([...k].sort((a, b) => a - b), [iptal.uretimEmriId, 990777].sort((a, b) => a - b));
  });

  test('T8 atama: kontrolde görev atanmaz (400); hazırlık dışı görev 404; atanan kişiye zil gider', async () => {
    const proje = await yeniProje('UE.HZC');
    const e = await emirAc(proje);
    assert.equal((await projeDagit(proje, sablonId)).durum, 200);
    const [birinci, ikinci] = await gorevler(e.uretimEmriId);
    await kisiEkle('atanan', 'cam');
    const ata = (id: number, surum: number) => istek(
      'dagitici', `/projeler/gorevler/${String(id)}/hazirlik-ata`, { sorumluKisiId: kim('atanan').id, yapanRolId: null, surum });
    assert.equal((await ata(birinci!.id, birinci!.surum)).durum, 200);
    // 3478: tek görev ataması görevin anahtarıyla yazılır.
    const gorevZili = async (kisiId: number, gorevId: number) => (await o().sahip.tek<{ n: number }>(
      "SELECT count(*)::int AS n FROM bildirim_kaydi WHERE kisi_id = $1 AND tekil_anahtar = $2", [kisiId, `projeler.gorev-atandi:gorev-${String(gorevId)}`]))?.n;
    assert.equal(await gorevZili(kim('atanan').id, birinci!.id), 1);
    await o().sahip.sorgu("UPDATE projeler_gorev SET durum = 'kontrolde', kontrol_kisi_id = $2 WHERE id = $1", [ikinci!.id, yoneticiId]);
    assert.equal((await ata(ikinci!.id, ikinci!.surum)).durum, 400);
    const normal = (await o().sahip.tek<{ id: number; surum: number }>('SELECT id, surum FROM projeler_gorev WHERE proje_id = $1 AND hazirlik_maddesi IS NULL', [proje]))!;
    assert.equal((await ata(normal.id, normal.surum)).durum, 404);
  });

  // 3611 Risk K1-K3: iki biçim birlikte okunur; eski biçim görevi olan emirde yeni biçim ikinci görev açmaz; adımlı kalem eski biçimde kalır;
  // iş emri adımı silinmez ve işareti matriste yalnız o iş emrinin hücresini bitirir.
  test('3611: eski biçim görevi olan emirde yenisi açılmaz; adım silinmez; adım işareti matriste yalnız o iş emrini bitirir; adımlı kalem eski biçimde', async () => {
    const proje = await yeniProje('UE.HZY');
    const e = await emirAc(proje);
    const [ie1, ie2] = e.isEmriIdleri;
    // Eski biçim: iş emri başına CNC görevi (3396 öncesi açılmış).
    for (const ie of [ie1, ie2]) {
      await o().sahip.sorgu(
        `INSERT INTO projeler_gorev (proje_id, ad, plan_baslangic, plan_bitis, olusturan_id, hazirlik_maddesi, hazirlik_emri_id, hazirlik_is_emri_id)
         VALUES ($1, 'Eski CNC', current_date, current_date, $2, 'cnc', $3, $4)`, [proje, yoneticiId, e.uretimEmriId, ie]);
    }
    const d = await projeDagit(proje, sablonId);
    assert.equal(d.durum, 200, JSON.stringify(d.govde));
    assert.equal(d.govde.hazirlikGorevi, 2, 'cnc zaten görevli: yalnız çizim ve özel madde açılır');
    assert.deepEqual(await ozet(e.uretimEmriId), ['cizim:emir', 'cnc:ie', 'cnc:ie', 'ozel-a:emir']);

    const ozel = (await gorevler(e.uretimEmriId)).find((g) => g.madde === 'ozel-a')!;
    assert.equal(ozel.adimlar.length, 2);
    const adimlar = await o().sahip.sorgu<{ id: number; hazirlik_is_emri_id: number }>('SELECT id, hazirlik_is_emri_id FROM projeler_gorev_adimi WHERE gorev_id = $1 ORDER BY sira', [ozel.id]);
    const sil = await istek('mudur', `/projeler/gorevler/${String(ozel.id)}/adimlar/${String(adimlar[0]?.id)}/sil`, {});
    assert.equal(sil.durum, 400, JSON.stringify(sil.govde));
    await assert.rejects(o().sahip.sorgu(
      'INSERT INTO projeler_gorev_adimi (gorev_id, sira, ad, hazirlik_is_emri_id) VALUES ($1, 9, $2, $3)', [ozel.id, 'Çift', adimlar[0]?.hazirlik_is_emri_id]), /is_emri_tekil/);

    await o().sahip.sorgu('UPDATE projeler_gorev_adimi SET yapildi = true, yapan_id = $2, an = now() WHERE id = $1', [adimlar[0]?.id, yoneticiId]);
    const m = await app.inject({ method: 'GET', url: `/api/hazirlik-matrisi?projeId=${String(proje)}`, headers: { cookie: cerezler.get('dagitici') ?? '' } });
    const v = m.json<{ gorevler: { madde: string; isEmriId: number | null; durum: string }[] }>();
    const hucre = (ie: number | undefined) => v.gorevler.find((g) => g.madde === 'ozel-a' && g.isEmriId === ie)?.durum;
    assert.deepEqual([hucre(ie1), hucre(ie2)], ['bitti', 'yapilacak'], 'adım işareti yalnız kendi iş emrinin hücresini bitirir');
    assert.equal(v.gorevler.filter((g) => g.madde === 'cnc').length, 2, 'eski biçim görevleri olduğu gibi okunur');

    const adimli = await yeniSablon('Adımlı', [{ madde: 'olcu-aleti' }]);
    await o().sahip.sorgu("UPDATE projeler_gorev_sablon_kalemi SET adimlar = ARRAY['Kontrol et'] WHERE sablon_id = $1", [adimli]);
    await o().sahip.sorgu("UPDATE uretim_emirleri_hazirlik_maddesi SET acik = true WHERE kod = 'olcu-aleti'");
    const p2 = await yeniProje('UE.HZZ');
    const e2 = await emirAc(p2);
    assert.equal((await projeDagit(p2, adimli)).durum, 200);
    const olcu = (await gorevler(e2.uretimEmriId)).filter((g) => g.madde === 'olcu-aleti');
    assert.deepEqual([olcu.length, olcu.every((g) => g.isEmriId !== null && g.adimlar.length === 0)], [2, true], 'kalemin kendi adımı varsa iş emri başına görev (eski biçim)');
  });

  // 3611 Risk K3: emre sonradan eklenen iş emri açık görevde adım, kontroldeki ya da bitmiş görevde eski biçim tek görev olur; tekrarı çoğaltmaz.
  test('3611 sonradan eklenen iş emri: açık görevde adım; kontrolde görevde eski biçim tek görev; aynı iş emri iki kez eklenmez', async () => {
    const proje = await yeniProje('UE.HZN');
    const e = await emirAc(proje);
    assert.equal((await projeDagit(proje, sablonId)).durum, 200);
    const yeniIe = 990101;
    assert.equal(await o().vt.tx((db) => isEmriHazirligiEkle(db, yoneticiId, e.uretimEmriId, yeniIe, 30)), 2, 'cnc ve özel madde görevine adım (çizim emir düzeyinde adımsız)');
    assert.equal(await o().vt.tx((db) => isEmriHazirligiEkle(db, yoneticiId, e.uretimEmriId, yeniIe, 30)), 0, 'tekrar adım eklemez');
    const cnc = (await gorevler(e.uretimEmriId)).find((g) => g.madde === 'cnc')!;
    assert.equal(cnc.adimlar.length, 3);
    assert.equal(cnc.ilerleme, 0);
    await o().sahip.sorgu("UPDATE projeler_gorev SET durum = 'kontrolde', kontrol_kisi_id = $2 WHERE id = $1", [cnc.id, yoneticiId]);
    assert.equal(await o().vt.tx((db) => isEmriHazirligiEkle(db, yoneticiId, e.uretimEmriId, 990102, 40)), 2, 'cnc kontrolde: eski biçim tek görev; özel madde: adım');
    const eski = (await gorevler(e.uretimEmriId)).filter((g) => g.madde === 'cnc' && g.isEmriId === 990102);
    assert.equal(eski.length, 1);
    assert.match(eski[0]!.ad, / · .+ \/ 40$/);
    assert.equal((await gorevler(e.uretimEmriId)).find((g) => g.madde === 'cnc' && g.isEmriId === null)?.adimlar.length, 3, 'kontroldeki görevin adımı değişmez');
  });

  // 3611 Risk K3: iş emri adımı hazırlık görevinin parçasıdır; adım silme ucu 400 verir, adım ve işareti yerinde kalır.
  test('3611 iş emri adımı silinemez: 400 ve adım yerinde; elle eklenen adım silinebilir', async () => {
    const proje = await yeniProje('UE.HZX1');
    const e = await emirAc(proje);
    assert.equal((await projeDagit(proje, sablonId)).durum, 200);
    const cnc = (await gorevler(e.uretimEmriId)).find((g) => g.madde === 'cnc')!;
    const adimlar = await o().sahip.sorgu<{ id: number }>('SELECT id FROM projeler_gorev_adimi WHERE gorev_id = $1 AND hazirlik_is_emri_id IS NOT NULL ORDER BY sira', [cnc.id]);
    assert.equal(adimlar.length, 2);
    const sil = await istek('mudur', `/projeler/gorevler/${String(cnc.id)}/adimlar/${String(adimlar[1]?.id)}/sil`, {});
    assert.equal(sil.durum, 400, JSON.stringify(sil.govde));
    assert.equal((await o().sahip.tek<{ n: number }>('SELECT count(*) AS n FROM projeler_gorev_adimi WHERE gorev_id = $1', [cnc.id]))?.n, 2, 'adım silinmedi');
  });

  // 3611 Risk K3: sonradan eklenen iş emri ilerlemeyi adım payına göre yeniden hesaplar; adım sınırı dolu görevde eski biçim tek görev açılır.
  test('3611 sonradan eklenen iş emri: ilerleme adım payıyla yeniden hesaplanır; adım sınırı (50) dolunca eski biçim tek görev', async () => {
    const proje = await yeniProje('UE.HZX2');
    const e = await emirAc(proje);
    assert.equal((await projeDagit(proje, sablonId)).durum, 200);
    const cnc = (await gorevler(e.uretimEmriId)).find((g) => g.madde === 'cnc')!;
    assert.equal(cnc.adimlar.length, 2);
    await o().sahip.sorgu('UPDATE projeler_gorev_adimi SET yapildi = true, yapan_id = $2, an = now() WHERE id = (SELECT id FROM projeler_gorev_adimi WHERE gorev_id = $1 ORDER BY sira LIMIT 1)', [cnc.id, yoneticiId]);
    await o().sahip.sorgu('UPDATE projeler_gorev SET ilerleme = 50 WHERE id = $1', [cnc.id]);
    assert.ok(await o().vt.tx((db) => isEmriHazirligiEkle(db, yoneticiId, e.uretimEmriId, 990201, 30)) >= 1);
    const sonra = (await gorevler(e.uretimEmriId)).find((g) => g.id === cnc.id)!;
    assert.equal(sonra.adimlar.length, 3);
    assert.equal(sonra.ilerleme, 33, '1 / 3 adım yapıldı');
    // Adım sayısını sınıra tamamla: yeni iş emri artık adım olmaz, eski biçim tek görev açılır ve mevcut görev değişmez.
    await o().sahip.sorgu(
      "INSERT INTO projeler_gorev_adimi (gorev_id, sira, ad) SELECT $1, 100 + n, 'Ek ' || n FROM generate_series(1, 50 - (SELECT count(*) FROM projeler_gorev_adimi WHERE gorev_id = $1)::int) n", [cnc.id]);
    assert.equal((await o().sahip.tek<{ n: number }>('SELECT count(*) AS n FROM projeler_gorev_adimi WHERE gorev_id = $1', [cnc.id]))?.n, 50);
    await o().vt.tx((db) => isEmriHazirligiEkle(db, yoneticiId, e.uretimEmriId, 990202, 40));
    const g = await gorevler(e.uretimEmriId);
    assert.equal((await o().sahip.tek<{ n: number }>('SELECT count(*) AS n FROM projeler_gorev_adimi WHERE gorev_id = $1', [cnc.id]))?.n, 50, 'sınır dolu görev adım almaz');
    assert.equal(g.filter((x) => x.madde === 'cnc' && x.isEmriId === 990202).length, 1, 'eski biçim tek görev');
  });

  // 3611 Risk S1: kontrollü yeni biçim görev bitirilince adımlar işaretlenir ama hücre "kontrolde" kalır; kontrol onaylayınca "bitti" olur.
  test('3611 S1: kontrolde yeni biçim görevin matris hücreleri kontrolde kalır; adım işareti açık görevde hücreyi bitirir', async () => {
    const proje = await yeniProje('UE.HZK2');
    await kisiEkle('yapici', 'planlama_proje', 'projeler.gorev-isle');
    const e = await emirAc(proje);
    assert.equal((await projeDagit(proje, sablonId)).durum, 200);
    const cnc = (await gorevler(e.uretimEmriId)).find((g) => g.madde === 'cnc')!;
    await o().sahip.sorgu('UPDATE projeler_gorev SET kontrol_kisi_id = $2, sorumlu_kisi_id = $3, yapan_rol_id = NULL WHERE id = $1', [cnc.id, yoneticiId, kim('yapici').id]);
    const hucreler = async () => {
      const m = await app.inject({ method: 'GET', url: `/api/hazirlik-matrisi?projeId=${String(proje)}`, headers: { cookie: cerezler.get('dagitici') ?? '' } });
      return m.json<{ gorevler: { madde: string; durum: string }[] }>().gorevler.filter((g) => g.madde === 'cnc').map((g) => g.durum);
    };
    assert.deepEqual(await hucreler(), ['yapilacak', 'yapilacak']);
    await o().sahip.sorgu('UPDATE projeler_gorev_adimi SET yapildi = true, yapan_id = $2, an = now() WHERE gorev_id = $1 AND hazirlik_is_emri_id = (SELECT min(hazirlik_is_emri_id) FROM projeler_gorev_adimi WHERE gorev_id = $1)', [cnc.id, yoneticiId]);
    assert.deepEqual(await hucreler(), ['bitti', 'yapilacak'], 'açık görevde adım işareti o iş emrinin hücresini bitirir');
    const b = await istek<{ durum?: string }>('yapici', `/projeler/gorevler/${String(cnc.id)}/bitir`, { surum: cnc.surum });
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    assert.equal((await o().sahip.tek<{ durum: string }>('SELECT durum FROM projeler_gorev WHERE id = $1', [cnc.id]))?.durum, 'kontrolde', 'kontrollü görev bitirilince kontrole gider');
    assert.deepEqual(await hucreler(), ['kontrolde', 'kontrolde'], 'bütün adımlar işaretli olsa da hücreler kontrol onaylanana kadar kontrolde kalır');
  });
});
