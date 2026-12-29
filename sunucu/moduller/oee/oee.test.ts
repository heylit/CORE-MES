import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { UygulamaHatasi } from '#cekirdek/hata.ts';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { OeeCevabi } from '#paylasilan/sozlesme/oee.ts';
import type { TakvimCevabi } from '#paylasilan/sozlesme/vardiya.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { durusNedeniniDuzelt } from '../uretim-emirleri/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { istasyonOeeleri, panoOeesi, tezgahCalismaCozucusuKaydet } from './disari.ts';
import { oee } from './servis.ts';

const PAROLA = 'dogru-parola-1';
// Uç denetimleri geçmiş, sabit bir haftada: 2000-01-03 pazartesi. Atamalar bugün başlar (geçmiş tarihli atama girilmez); sayısal
// denetim bu yüzden gelecekteki bir pazartesiyi (2099-10-05) okuma anı ondan sonraymış gibi servisten okur.
const PAZARTESI = '2000-01-03';
const SALI = '2000-01-04';
const GELECEK_PAZARTESI = '2099-10-05';
const GELECEK_SALI = '2099-10-06';
const SONRA = Date.parse('2100-01-01T00:00:00Z');

interface Rol { id: number; ad: string }
interface Cevap<T> { durum: number; govde: T }

// 3616: istasyon ve makine ataması yetkinlik ister; bu test atamanın kuralını değil okuduğu sonucu sınar, atamayı doğrudan yazar.
async function atamaYaz(db: { sorgu: (sql: string, p?: unknown[]) => Promise<unknown> }, tur: 'istasyon' | 'makine', hedefId: number | string, kisiId: number, yuzde: string): Promise<void> {
  await db.sorgu(`INSERT INTO ${tur}_kisi (${tur}_id, kisi_id, baslangic, yuzde) VALUES ($1, $2, CURRENT_DATE, $3)`, [Number(hedefId), kisiId, yuzde]);
}

describe('oee (gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  const c: Record<'yonetici' | 'operator' | 'izleyici' | 'kisitli', string> = { yonetici: '', operator: '', izleyici: '', kisitli: '' };
  const kisiler: Record<string, number> = {};
  let merkezA = 0;
  let merkezB = 0;
  let istasyonA = 0;
  let makineler: number[] = [];
  let makineB = 0;

  const vt = (): TestVeritabani['vt'] => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam.vt;
  };
  async function istek<T>(cerez: string, yontem: 'GET' | 'POST', url: string, payload?: unknown, baslik: Record<string, string> = {}): Promise<Cevap<T>> {
    const cevap = await app.inject({ method: yontem, url: `/api${url}`, headers: { cookie: cerez, ...baslik }, payload: payload as object | undefined });
    return { durum: cevap.statusCode, govde: cevap.json() as T };
  }
  const tamam = async <T>(cerez: string, yontem: 'GET' | 'POST', url: string, payload?: unknown, baslik?: Record<string, string>): Promise<T> => {
    const cevap = await istek<T>(cerez, yontem, url, payload, baslik);
    assert.equal(cevap.durum, 200, JSON.stringify(cevap.govde));
    return cevap.govde;
  };
  const oku = (cerez: string, bas = PAZARTESI, bit = SALI) => istek<OeeCevabi>(cerez, 'GET', `/oee?baslangic=${bas}&bitis=${bit}`);

  async function girisCerezi(kullaniciAdi: string): Promise<string> {
    const cevap = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi, parola: PAROLA } });
    assert.equal(cevap.statusCode, 200);
    return String(cevap.headers['set-cookie']).split(';')[0] ?? '';
  }

  before(async () => {
    ortam = await testVeritabaniKur('oee');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await vt().tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    c.yonetici = await girisCerezi('yonetici');
    const roller = (await tamam<{ roller: Rol[] }>(c.yonetici, 'GET', '/roller')).roller;
    const operatorRolu = roller.find((r) => r.ad === 'Operatör')!.id;
    for (const ad of ['operator', 'izleyici', 'kisitli', 'personel']) {
      kisiler[ad] = await vt().tx(async (db) => {
        const id = await yoneticiOlustur(db, { ad: `Deneme ${ad}`, kullaniciAdi: ad, parola: PAROLA });
        const kisi = await rolAta(db, yoneticiId, id, operatorRolu);
        for (const r of kisi.roller) if (r.id !== operatorRolu) await rolAl(db, yoneticiId, id, r.id);
        return id;
      });
      if (ad in c) c[ad as keyof typeof c] = await girisCerezi(ad);
    }
    // İzleyici ve kısıtlı operatör rolündedir, OEE'yi ek işlemle görür; kısıtlı yalnız A merkezini görür.
    for (const ad of ['izleyici', 'kisitli']) {
      await tamam(c.yonetici, 'POST', `/kisiler/${kisiler[ad]!}/ek-islem-degistir`, { islem: 'oee.oku', verildi: true });
    }
    merkezA = (await tamam<{ id: number }>(c.yonetici, 'POST', '/is-merkezleri', { kod: 'OE-A', ad: 'Deneme merkez A', aciklama: null })).id;
    merkezB = (await tamam<{ id: number }>(c.yonetici, 'POST', '/is-merkezleri', { kod: 'OE-B', ad: 'Deneme merkez B', aciklama: null })).id;
    await tamam(c.yonetici, 'POST', `/kisi-is-merkezleri/${kisiler['kisitli']!}/belirle`, { isMerkeziIdleri: [merkezA] });
    istasyonA = (await tamam<{ id: number }>(c.yonetici, 'POST', '/istasyonlar', { kod: 'OE-IA', ad: 'Deneme istasyon A', isMerkeziId: merkezA })).id;
    const istasyonB = (await tamam<{ id: number }>(c.yonetici, 'POST', '/istasyonlar', { kod: 'OE-IB', ad: 'Deneme istasyon B', isMerkeziId: merkezB })).id;
    makineler = [];
    for (const n of [1, 2, 3]) {
      makineler.push((await tamam<{ id: number }>(c.yonetici, 'POST', '/makineler', { kod: `OE-M${n}`, ad: `Deneme makine ${n}`, istasyonId: istasyonA })).id);
    }
    makineB = (await tamam<{ id: number }>(c.yonetici, 'POST', '/makineler', { kod: 'OE-MB', ad: 'Deneme makine B', istasyonId: istasyonB })).id;
    // A merkezinde pazartesi 08:00-16:00 molasız tek vardiya: makine başına 480 dk planlı.
    const t = await tamam<TakvimCevabi>(c.yonetici, 'POST', '/vardiyalar', { ad: 'OE-Gündüz', baslangic: '08:00', bitis: '16:00', molalar: [] }, { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() });
    const vardiya = t.vardiyalar.find((v) => v.ad === 'OE-Gündüz')!.id;
    await tamam(c.yonetici, 'POST', '/vardiya-matrisi/degistir', { isMerkeziId: merkezA, gun: 1, vardiyaId: vardiya, acik: true });
    // Personel istasyon A'da çalışır ve üç makineye eşit bakar (1 kişi 3 makine).
    await atamaYaz(vt(), 'istasyon', istasyonA, kisiler['personel']!, '10.00');
    for (const m of makineler) await atamaYaz(vt(), 'makine', m, kisiler['personel']!, '30.00');
    await tamam(c.yonetici, 'POST', '/finans/maliyetler/istasyon/yaz', { anahtar: istasyonA, birimMaliyet: 600, surum: null });
    await tamam(c.yonetici, 'POST', '/finans/maliyetler/kisi/yaz', { anahtar: kisiler['personel']!, birimMaliyet: 300, surum: null });
  });
  after(async () => { await ortam?.kaldir(); });

  test('OE-10: oee.oku olmayan 403 alır; ek işlemle verilen kişi okur', async () => {
    assert.equal((await oku(c.operator)).durum, 403);
    assert.equal((await oku(c.izleyici)).durum, 200);
  });

  test('OE-13: OEE yalnız müdür ve Planlama ve Proje rollerinde; operatör ve diğer rollerde yok', async () => {
    const satirlar = await vt().sorgu<{ kod: string; islem: string }>(
      "SELECT r.kod, ri.islem FROM rol_islemi ri JOIN rol r ON r.id = ri.rol_id WHERE ri.islem IN ('sayfa.oee', 'oee.oku') ORDER BY r.kod, ri.islem");
    assert.deepEqual(satirlar.map((s) => `${s.kod} ${s.islem}`), [
      'genel_mudur oee.oku', 'genel_mudur sayfa.oee', 'genel_mudur_yardimcisi oee.oku', 'genel_mudur_yardimcisi sayfa.oee',
      'mudur oee.oku', 'mudur sayfa.oee', 'planlama_muduru oee.oku', 'planlama_muduru sayfa.oee', 'planlama_proje oee.oku', 'planlama_proje sayfa.oee',
      'uretim_muduru oee.oku', 'uretim_muduru sayfa.oee',
    ]);
  });

  test('OE-11: aralık ters ya da çok uzunsa 400', async () => {
    assert.equal((await oku(c.yonetici, SALI, PAZARTESI)).durum, 400);
    assert.equal((await oku(c.yonetici, '2000-01-01', '2000-06-01')).durum, 400);
  });

  const sayisal = async (ad = 'yonetici') => vt().tx(async (db) => {
    const kullanici = (await kullaniciYukle(db, ad === 'yonetici' ? yoneticiId : kisiler[ad]!))!;
    return oee(db, kullanici, { baslangic: GELECEK_PAZARTESI, bitis: GELECEK_SALI }, SONRA);
  });

  test('OE-01, OE-02: planlı süre vardiya takviminden; üretimsiz planlı makinenin OEE\'si sıfır, takvimsiz merkezde null', async () => {
    const g = await sayisal();
    const m1 = g.makineler.find((m) => m.id === makineler[0])!;
    assert.equal(m1.planliDk, 480);
    assert.equal(m1.takvimDk, 2 * 24 * 60);
    assert.equal(m1.calismaDk, 0);
    assert.equal(m1.oee, 0);
    assert.equal(m1.teep, 0);
    assert.equal(m1.kalite, null);
    const b = g.makineler.find((m) => m.id === makineB)!;
    assert.deepEqual([b.vardiyaTanimli, b.planliDk, b.oee, b.teep, m1.vardiyaTanimli], [false, null, null, null, true]);
    const ist = g.istasyonlar.find((i) => i.id === istasyonA)!;
    assert.equal(ist.planliDk, 3 * 480);
  });

  test('OE-05, OE-07, OE-08: 1 kişi 3 makinede her makineye üçte bir kişi ve üçte bir işçilik düşer; maliyet yetkilisi tutarı görür', async () => {
    const g = await sayisal();
    assert.equal(g.maliyetGorunur, true);
    const m1 = g.makineler.find((m) => m.id === makineler[0])!;
    assert.equal(m1.kisiPayi, 0.333);
    assert.equal(m1.makineMaliyeti, 4800);
    assert.equal(m1.iscilikMaliyeti, 800);
    // Sağlam yok: birim maliyet bilinmez, sıfır uydurulmaz.
    assert.equal(m1.birimMaliyet, null);
    const ist = g.istasyonlar.find((i) => i.id === istasyonA)!;
    assert.equal(ist.kisiPayi, 1);
    assert.equal(ist.iscilikMaliyeti, 2400);
    const b = g.makineler.find((m) => m.id === makineB)!;
    assert.equal(b.kisiPayi, null);
    assert.equal(b.iscilikMaliyeti, null);
  });

  test('OE-09: finans.maliyet-oku olmayan tutarları boş alır, oranları görür', async () => {
    assert.equal((await tamam<OeeCevabi>(c.izleyici, 'GET', `/oee?baslangic=${PAZARTESI}&bitis=${SALI}`)).maliyetGorunur, false);
    assert.equal((await tamam<OeeCevabi>(c.yonetici, 'GET', `/oee?baslangic=${PAZARTESI}&bitis=${SALI}`)).maliyetGorunur, true);
    const g = await sayisal('izleyici');
    assert.equal(g.maliyetGorunur, false);
    const m1 = g.makineler.find((m) => m.id === makineler[0])!;
    assert.equal(m1.planliDk, 480);
    assert.equal(m1.makineMaliyeti, null);
    assert.equal(m1.iscilikMaliyeti, null);
  });

  test('OE-12: iş merkezi kısıtlı kişi yalnız kendi merkezinin makinelerini görür; kısıtsız hepsini', async () => {
    const kisitli = (await tamam<OeeCevabi>(c.kisitli, 'GET', `/oee?baslangic=${PAZARTESI}&bitis=${SALI}`));
    assert.ok(kisitli.makineler.length > 0);
    assert.ok(kisitli.makineler.every((m) => m.isMerkeziId === merkezA));
    assert.deepEqual(kisitli.isMerkezleri.map((m) => m.id), [merkezA]);
    const hepsi = (await oku(c.izleyici)).govde;
    assert.ok(hepsi.makineler.some((m) => m.id === makineB));
  });
  test('OE-14: istasyonOeeleri uçla aynı denetimi yapar: oee.oku yoksa 403, aralık bozuksa 400; kapsam ve maliyet gizleme korunur', async () => {
    const cagir = (ad: string, baslangic = GELECEK_PAZARTESI, bitis = GELECEK_SALI) => vt().tx(async (db) => {
      const kullanici = (await kullaniciYukle(db, ad === 'yonetici' ? yoneticiId : kisiler[ad]!))!;
      return istasyonOeeleri(db, kullanici, { baslangic, bitis }, SONRA);
    });
    await assert.rejects(cagir('operator'), (h: UygulamaHatasi) => h.durum === 403);
    await assert.rejects(cagir('yonetici', GELECEK_SALI, GELECEK_PAZARTESI), (h: UygulamaHatasi) => h.durum === 400);
    assert.deepEqual((await cagir('yonetici')).map(({ sayilan: _, ...i }) => i), (await sayisal()).istasyonlar);
    const kisitli = await cagir('kisitli');
    assert.ok(kisitli.length > 0 && kisitli.every((i) => i.isMerkeziId === merkezA));
  });

  test('OE-22 (4924): vardiyası girilmemiş merkezin makinesi üst toplama girmez, adedi satırında ve toplantı girdisinde durur; tatildeki makine girer', async () => {
    const sahip = ortam!.sahip;
    const bas = '2099-10-19';
    const bit = '2099-10-20';
    const oku = (ad = 'yonetici', baslangic = bas, bitis = bit) => vt().tx(async (db) =>
      oee(db, (await kullaniciYukle(db, ad === 'yonetici' ? yoneticiId : kisiler[ad]!))!, { baslangic, bitis }, SONRA));
    const onceki = (await oku()).tesis;
    await sahip.sorgu("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('OE-V', 'Vardiyasız tip', 'TAL')");
    const istasyonB = (await sahip.tek<{ id: number }>('SELECT istasyon_id::int AS id FROM makine WHERE id = $1', [makineB]))!.id;
    const emir = (await sahip.tek<{ id: number }>(
      "INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, durum) VALUES ('ORN-VY', 'Deneme parça', 100, $1, $2, 'planli') RETURNING id", [istasyonB, yoneticiId]))!.id;
    const isEmri = (await sahip.tek<{ id: number }>(
      `INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, istasyon_id, makine_id, birim_sure_dk)
       SELECT $1, 1, 10, id, 'Tornalama', $2, $3, 1.5 FROM istasyonlar_operasyon_tipi WHERE kod = 'OE-V' RETURNING id`, [emir, istasyonB, makineB]))!.id;
    const an = (saat: string) => `${bas}T${saat}:00+03:00`;
    await sahip.sorgu(
      `INSERT INTO uretim_emirleri_makine_kullanimi (emir_id, is_emri_id, istasyon_id, makine_id, kisi_id, baslama, bitis, kapatan_id)
       VALUES ($1, $2, $3, $4, $5, $6::timestamptz, $7::timestamptz, $5)`, [emir, isEmri, istasyonB, makineB, yoneticiId, an('09:00'), an('11:00')]);
    await sahip.sorgu(
      `INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, hurda_nedeni_id, zaman, is_emri_id, kaynak)
       SELECT $1, $2, $3, x.tur, x.adet, CASE WHEN x.tur = 'hurda' THEN (SELECT min(id) FROM hurda_nedeni) END, $4::timestamptz, $5, 'terminal'
         FROM (VALUES ('saglam', 12), ('hurda', 3), ('red', 2)) AS x(tur, adet)`,
      [emir, yoneticiId, istasyonB, an('10:00'), isEmri]);
    const g = await oku();
    const b = g.makineler.find((m) => m.id === makineB)!;
    assert.deepEqual([b.vardiyaTanimli, b.saglam, b.calismaDk, b.planliDk, b.oee, b.veriEksik], [false, 12, 120, null, null, false]);
    assert.deepEqual(g.tesis, onceki, 'vardiyasız makinenin süresi, adedi ve maliyeti tesise karışmaz');
    assert.equal(g.tesis.takvimDk, g.makineler.filter((m) => m.vardiyaTanimli).length * 2 * 24 * 60);
    const merkez = g.isMerkezleri.find((m) => m.id === b.isMerkeziId)!;
    assert.deepEqual([merkez.planliDk, merkez.oee, merkez.makineMaliyeti], [null, null, null]);
    const ist = await vt().tx(async (db) => istasyonOeeleri(db, (await kullaniciYukle(db, yoneticiId))!, { baslangic: bas, bitis: bit }, SONRA));
    assert.deepEqual(ist.find((i) => i.id === istasyonB)!.sayilan, { saglam: 12, hurda: 5 }, 'red hurdayla sayılır');
    // Matriste yalnız pazartesi açık: perşembe çalışılmayan gündür, vardiyasızlık değildir.
    const persembe = await oku('yonetici', '2099-10-22', '2099-10-22');
    const m1 = persembe.makineler.find((m) => m.id === makineler[0])!;
    assert.deepEqual([m1.vardiyaTanimli, m1.planliDk, persembe.tesis.planliDk], [true, 0, 0]);
    assert.equal(persembe.tesis.takvimDk, persembe.makineler.filter((m) => m.vardiyaTanimli).length * 24 * 60);
    // Kapsam dışı merkezin makinesi vardiyasız diye de görünmez.
    assert.ok((await oku('kisitli')).makineler.every((m) => m.vardiyaTanimli));
  });

  test('OE-15, OE-16: vardiya içi çalışma ve sayım OEE\'ye, vardiya dışı ayrı alana düşer; red kalite kaybıdır', async () => {
    const sahip = ortam!.sahip;
    const m3 = makineler[2]!;
    const tip = (await sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('OE-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    const emir = (await sahip.tek<{ id: number }>(
      "INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, durum) VALUES ('P-OE', 'Deneme parça', 100, $1, $2, 'planli') RETURNING id",
      [istasyonA, yoneticiId]))!.id;
    const isEmri = (await sahip.tek<{ id: number }>(
      "INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, istasyon_id, makine_id, birim_sure_dk) VALUES ($1, 1, 10, $2, 'Tornalama', $3, $4, 1.5) RETURNING id",
      [emir, tip, istasyonA, m3]))!.id;
    const an = (saat: string) => `${GELECEK_PAZARTESI}T${saat}:00+03:00`;
    for (const [b, e] of [['09:00', '11:00'], ['17:00', '19:00']] as const) {
      await sahip.sorgu(
        `INSERT INTO uretim_emirleri_makine_kullanimi (emir_id, is_emri_id, istasyon_id, makine_id, kisi_id, baslama, bitis, kapatan_id)
         VALUES ($1, $2, $3, $4, $5, $6::timestamptz, $7::timestamptz, $5)`, [emir, isEmri, istasyonA, m3, yoneticiId, an(b), an(e)]);
    }
    const hurdaNedeni = (await sahip.tek<{ id: number }>("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('OE-H', 'Ölçü dışı', 981) RETURNING id"))!.id;
    const sayim = (tur: 'saglam' | 'hurda' | 'red' | 'karar_bekliyor', adet: number, saat: string) => sahip.sorgu(
      `INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, hurda_nedeni_id, duzeltme, zaman, is_emri_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::timestamptz, $9)`,
      [emir, yoneticiId, istasyonA, tur, adet, tur === 'hurda' ? hurdaNedeni : null, tur === 'red', an(saat), isEmri]);
    await sayim('saglam', 40, '10:00');
    await sayim('hurda', 2, '10:30');
    await sayim('red', 3, '10:30');
    await sayim('karar_bekliyor', 6, '10:45');
    await sayim('karar_bekliyor', 9, '18:30');
    await sayim('saglam', 30, '18:00');

    const g = await sayisal();
    const m = g.makineler.find((x) => x.id === m3)!;
    assert.equal(m.planliDk, 480);
    assert.equal(m.calismaDk, 120);
    assert.equal(m.standartDk, 60);
    assert.deepEqual([m.saglam, m.hurda, m.red], [40, 2, 3]);
    assert.equal(m.kalite, 0.8889);
    assert.equal(m.kararBekleyen, 6, '4804: vardiya içinde karar bekleyen orana girmez, yanında döner');
    assert.equal(m.oee, 0.125);
    assert.equal(m.veriEksik, false, 'vardiya dışı çalışma makineyi veri eksik yapmaz');
    assert.deepEqual(m.vardiyaDisi, { calismaDk: 120, standartDk: 45, saglam: 30, hurda: 0, red: 0 });
    const ist = g.istasyonlar.find((i) => i.id === istasyonA)!;
    assert.equal(ist.red, 3);
    assert.equal(ist.kararBekleyen, 6);
    assert.equal(ist.vardiyaDisi.saglam, 30);
  });

  describe('OE-21 (4924): duruş nedenleri', () => {
    // Her sınama kendi pazartesisindedir (vardiya 08:00-16:00).
    const gun = (hafta: number) => new Date(Date.parse(`${GELECEK_PAZARTESI}T00:00:00Z`) + hafta * 7 * 86_400_000).toISOString().slice(0, 10);
    const an = (hafta: number, saat: string) => `${gun(hafta)}T${saat}:00+03:00`;
    let neden: Record<'takim' | 'ariza' | 'devir', number>;
    let tip = 0;
    before(async () => {
      const n = await ortam!.sahip.sorgu<{ id: number }>(`INSERT INTO durus_nedeni (kod, ad, kategori, sira) VALUES
        ('OE-D1', 'Deneme takım bekleme', 'plansiz', 981), ('OE-D2', 'Deneme arıza', 'plansiz', 982), ('OE-D3', 'Deneme devir', 'plansiz', 983) RETURNING id`);
      neden = { takim: n[0]!.id, ariza: n[1]!.id, devir: n[2]!.id };
      tip = (await ortam!.sahip.tek<{ id: number }>('SELECT id FROM istasyonlar_operasyon_tipi ORDER BY id LIMIT 1'))!.id;
    });
    const isKur = async (hafta: number, makineId: number) => {
      const sahip = ortam!.sahip;
      const emir = (await sahip.tek<{ id: number }>(
        "INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, durum) VALUES ('P-OE-D', 'Deneme parça', 100, $1, $2, 'planli') RETURNING id", [istasyonA, yoneticiId]))!.id;
      const isEmri = (await sahip.tek<{ id: number }>(
        `INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, istasyon_id, makine_id, birim_sure_dk)
         VALUES ($1, 1, 10, $2, 'Tornalama', $3, $4, 1.5) RETURNING id`, [emir, tip, istasyonA, makineId]))!.id;
      return {
        emir, isEmri,
        calisti: (b: string, e: string, makine = makineId) => sahip.sorgu(
          `INSERT INTO uretim_emirleri_makine_kullanimi (emir_id, is_emri_id, istasyon_id, makine_id, kisi_id, baslama, bitis, kapatan_id)
           VALUES ($1, $2, $3, $4, $5, $6::timestamptz, $7::timestamptz, $5)`, [emir, isEmri, istasyonA, makine, yoneticiId, an(hafta, b), an(hafta, e)]),
        olay: async (tur: 'durdur' | 'devam' | 'duraklat', saat: string, nedenId: number | null = null) => (await sahip.tek<{ id: number }>(
          'INSERT INTO uretim_olayi (emir_id, is_emri_id, istasyon_id, kisi_id, olay, durus_nedeni_id, zaman) VALUES ($1, $2, $3, $4, $5, $6, $7::timestamptz) RETURNING id',
          [emir, isEmri, istasyonA, yoneticiId, tur, nedenId, an(hafta, saat)]))!.id,
      };
    };
    const duruslar = async (hafta: number, makineId: number, simdi = SONRA) => {
      const y = (await vt().tx((db) => kullaniciYukle(db, yoneticiId)))!;
      const g = await vt().tx((db) => oee(db, y, { baslangic: gun(hafta), bitis: gun(hafta) }, simdi));
      const d = g.makineler.find((x) => x.id === makineId)!.duruslar;
      return [d.nedenler.map((n) => [n.neden, n.dk]), d.toplamDk];
    };

    test('duruş, durdurmanın bıraktığı makineye nedeniyle yazılır; vardiya dışı ve duraklama sayılmaz, süren duruş okuma anında biter', async () => {
      const [m1, m2] = makineler as [number, number];
      const a = await isKur(1, m1);
      // 08-09 çalışır, 30 dk takım bekler; 09:30-10 çalışır, duraklar (duruş değil); 11-12 çalışır, arıza vardiya sonunu (16:00) aşar.
      await a.calisti('08:00', '09:00');
      await a.olay('durdur', '09:00', neden.takim);
      await a.olay('devam', '09:30');
      await a.calisti('09:30', '10:00');
      await a.olay('duraklat', '10:00');
      await a.olay('devam', '11:00');
      await a.calisti('11:00', '12:00');
      await a.olay('durdur', '12:00', neden.ariza);
      assert.deepEqual(await duruslar(1, m1), [[['Deneme arıza', 240], ['Deneme takım bekleme', 30]], 270]);
      assert.deepEqual(await duruslar(1, m1, Date.parse(an(1, '12:10'))), [[['Deneme takım bekleme', 30], ['Deneme arıza', 10]], 40], 'süren duruş okuma anına kadar');
      assert.deepEqual(await duruslar(1, m2), [[], 0], 'aynı istasyonun öbür makinesine yazılmaz');
    });

    test('makinede başka iş başlayınca duruş biter, o iş bitince geri gelmez; devralınan makine hiç durmamıştır', async () => {
      const [m1, m2] = makineler as [number, number];
      const a = await isKur(2, m1);
      const b = await isKur(2, m1);
      await a.calisti('08:00', '10:00');
      await a.olay('durdur', '10:00', neden.takim);
      await b.calisti('10:30', '11:00');
      await a.olay('devam', '12:00');
      assert.deepEqual(await duruslar(2, m1), [[['Deneme takım bekleme', 30]], 30]);
      const c = await isKur(2, m2);
      const d = await isKur(2, m2);
      await c.calisti('08:00', '10:00');
      await c.olay('durdur', '10:00', neden.devir);
      await d.calisti('10:00', '11:00');
      assert.deepEqual(await duruslar(2, m2), [[], 0]);
    });

    test('durdur bütün açık makineleri durdurur; önceden bırakılmış makineye yazılmaz', async () => {
      const [m1, m2, m3] = makineler as [number, number, number];
      const a = await isKur(3, m1);
      await a.calisti('08:00', '10:00');
      await a.calisti('08:00', '10:00', m2);
      await a.calisti('08:00', '09:00', m3);
      await a.olay('durdur', '10:00', neden.ariza);
      await a.olay('devam', '10:20');
      assert.deepEqual([await duruslar(3, m1), await duruslar(3, m2), await duruslar(3, m3)], [[[['Deneme arıza', 20]], 20], [[['Deneme arıza', 20]], 20], [[], 0]]);
    });

    test('neden düzeltilince süre yeni nedene geçer; iptal edilen işin duruşu iptalde biter', async () => {
      const [m1] = makineler as [number];
      const a = await isKur(4, m1);
      await a.calisti('08:00', '10:00');
      const olayId = await a.olay('durdur', '10:00', neden.takim);
      await vt().tx((db) => durusNedeniniDuzelt(db, yoneticiId, olayId, neden.ariza, 'Deneme düzeltmesi'));
      await ortam!.sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = $2::timestamptz WHERE id = $1", [a.emir, an(4, '11:00')]);
      assert.deepEqual(await duruslar(4, m1), [[['Deneme arıza', 60]], 60]);
    });

    test('hazırlıkta duran makine dökümde nedeniyle görünür; kullanılabilirlik, planlı nedende de, duruşsuz günle aynıdır (5344)', async () => {
      const [m1] = makineler as [number];
      const sahip = ortam!.sahip;
      const planli = (await sahip.tek<{ id: number }>("INSERT INTO durus_nedeni (kod, ad, kategori, sira) VALUES ('OE-D4', 'Deneme mola', 'planli', 984) RETURNING id"))!.id;
      const a = await isKur(5, m1);
      const b = await isKur(5, m1);
      await a.calisti('08:00', '10:00');
      const oran = async () => {
        const y = (await vt().tx((db) => kullaniciYukle(db, yoneticiId)))!;
        const m = (await vt().tx((db) => oee(db, y, { baslangic: gun(5), bitis: gun(5) }, SONRA))).makineler.find((x) => x.id === m1)!;
        return [m.planliDk, m.calismaDk, m.kullanilabilirlik];
      };
      const once = await oran();
      assert.deepEqual(once.slice(0, 2), [480, 120]);
      const dur = (nedenId: number, bas: string, bit: string) => sahip.sorgu(
        `INSERT INTO uretim_emirleri_hazirlik_durusu (uretim_emri_id, istasyon_id, makine_id, durus_nedeni_id, kisi_id, baslangic, bitis)
         VALUES ($1, $2, $3, $4, $5, $6::timestamptz, $7::timestamptz)`, [b.emir, istasyonA, m1, nedenId, yoneticiId, an(5, bas), an(5, bit)]);
      await dur(neden.takim, '10:30', '11:00');
      await dur(planli, '12:00', '12:20');
      // Vardiya 16.00'da biter; sonrası dökümde de sayılmaz.
      await dur(neden.ariza, '15:50', '17:00');
      assert.deepEqual(await duruslar(5, m1), [[['Deneme takım bekleme', 30], ['Deneme mola', 20], ['Deneme arıza', 10]], 60]);
      assert.deepEqual(await oran(), once);
    });

    test('bölünmüş işte duran makine kendi süresiyle görünür: adıma da yazılmış duruş bir kez sayılır, kullanılabilirlik değişmez (5445)', async () => {
      const [m1, m2] = makineler as [number, number];
      const a = await isKur(6, m1);
      await a.calisti('08:00', '12:00');
      await a.calisti('08:00', '10:00', m2);
      await a.calisti('11:00', '13:00', m2);
      const oran = async () => {
        const y = (await vt().tx((db) => kullaniciYukle(db, yoneticiId)))!;
        return (await vt().tx((db) => oee(db, y, { baslangic: gun(6), bitis: gun(6) }, SONRA))).makineler.filter((x) => x.id === m1 || x.id === m2).map((m) => [m.id, m.planliDk, m.calismaDk, m.kullanilabilirlik]);
      };
      const once = await oran();
      const dur = (makine: number, nedenId: number, bas: string, bit: string, olayId: number | null = null) => ortam!.sahip.sorgu(
        `INSERT INTO uretim_emirleri_pay_durusu (uretim_emri_id, is_emri_id, istasyon_id, makine_id, durus_nedeni_id, kisi_id, baslangic, bitis, olay_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7::timestamptz, $8::timestamptz, $9)`, [a.emir, a.isEmri, istasyonA, makine, nedenId, yoneticiId, an(6, bas), an(6, bit), olayId]);
      await dur(m2, neden.takim, '10:00', '11:00');
      // İki makine de durunca olay adıma da yazılır. İkinci makinenin payı 13:10'da bitirilir; adım 13:20'de sürer ama makine 13:10'dan beri durmuyordur.
      const olay = await a.olay('durdur', '13:00', neden.ariza);
      await dur(m2, neden.ariza, '13:00', '13:10', olay);
      await a.olay('devam', '13:20');
      await dur(m1, neden.takim, '12:00', '14:00');
      assert.deepEqual([await duruslar(6, m1), await duruslar(6, m2)], [[[['Deneme takım bekleme', 120]], 120], [[['Deneme takım bekleme', 60], ['Deneme arıza', 10]], 70]]);
      assert.deepEqual(await oran(), once);
    });
  });

  test('Üretim panosu (4714): OEE sayfasını görmeyen Pano rolü günün dört oranını OEE ile aynı görür; Pano işlemi olmayana null', async () => {
    const yonetici = (await vt().tx((db) => kullaniciYukle(db, yoneticiId)))!;
    const simdi = Date.parse(`${GELECEK_PAZARTESI}T20:00:00+03:00`);
    const panocu = { ...yonetici, islemler: ['arkon.kalite' as const] };
    const g = await vt().tx((db) => oee(db, yonetici, { baslangic: GELECEK_PAZARTESI, bitis: GELECEK_PAZARTESI }, simdi));
    const p = (await vt().tx((db) => panoOeesi(db, panocu, simdi)))!;
    const dort = (o: { oee: number | null; kullanilabilirlik: number | null; performans: number | null; kalite: number | null }) =>
      ({ oee: o.oee, kullanilabilirlik: o.kullanilabilirlik, performans: o.performans, kalite: o.kalite });
    assert.deepEqual(p, { tesis: dort(g.tesis), vardiyasiz: 1, makineler: g.makineler.map((m) => ({ makineId: m.id, kararBekleyen: m.kararBekleyen, ...dort(m) })) });
    assert.equal(p.makineler.find((m) => m.makineId === makineler[2])!.kalite, 0.8889);
    assert.equal(p.makineler.find((m) => m.makineId === makineler[2])!.kararBekleyen, 6);
    assert.equal(await vt().tx((db) => panoOeesi(db, { ...yonetici, islemler: ['oee.oku' as const, 'terminal.uret' as const] }, simdi)), null);
  });

  test('OE-17: gece yarısında biten vardiyanın son anındaki sayım o güne girer, ertesi güne vardiya dışı olarak geçmez', async () => {
    const sahip = ortam!.sahip;
    // B merkezinde pazartesi 16:00-24:00 akşam vardiyası; makine B 23:00-24:00 çalışır, sayım tam 24:00'te.
    const t = await tamam<TakvimCevabi>(c.yonetici, 'POST', '/vardiyalar', { ad: 'OE-Akşam', baslangic: '16:00', bitis: '00:00', molalar: [] }, { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() });
    const aksam = t.vardiyalar.find((v) => v.ad === 'OE-Akşam')!.id;
    await tamam(c.yonetici, 'POST', '/vardiya-matrisi/degistir', { isMerkeziId: merkezB, gun: 1, vardiyaId: aksam, acik: true });
    const istasyonB = (await sahip.tek<{ id: number }>('SELECT istasyon_id AS id FROM makine WHERE id = $1', [makineB]))!.id;
    const tip = (await sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('OE-T2', 'Deneme tipi 2', 'TAL') RETURNING id"))!.id;
    const emir = (await sahip.tek<{ id: number }>(
      "INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, durum) VALUES ('P-OE2', 'Deneme parça 2', 100, $1, $2, 'planli') RETURNING id",
      [istasyonB, yoneticiId]))!.id;
    const isEmri = (await sahip.tek<{ id: number }>(
      "INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, istasyon_id, makine_id, birim_sure_dk) VALUES ($1, 1, 10, $2, 'Tornalama', $3, $4, 2) RETURNING id",
      [emir, tip, istasyonB, makineB]))!.id;
    const geceYarisi = `${GELECEK_SALI}T00:00:00+03:00`;
    await sahip.sorgu(
      `INSERT INTO uretim_emirleri_makine_kullanimi (emir_id, is_emri_id, istasyon_id, makine_id, kisi_id, baslama, bitis, kapatan_id)
       VALUES ($1, $2, $3, $4, $5, $6::timestamptz, $7::timestamptz, $5)`, [emir, isEmri, istasyonB, makineB, yoneticiId, `${GELECEK_PAZARTESI}T23:00:00+03:00`, geceYarisi]);
    await sahip.sorgu(
      `INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, zaman, is_emri_id) VALUES ($1, $2, $3, 'saglam', 10, $4::timestamptz, $5)`,
      [emir, yoneticiId, istasyonB, geceYarisi, isEmri]);
    const oku = async (baslangic: string, bitis: string) => vt().tx(async (db) =>
      (await oee(db, (await kullaniciYukle(db, yoneticiId))!, { baslangic, bitis }, SONRA)).makineler.find((m) => m.id === makineB)!);
    const pzt = await oku(GELECEK_PAZARTESI, GELECEK_PAZARTESI);
    assert.equal(pzt.planliDk, 480);
    assert.equal(pzt.calismaDk, 60);
    assert.equal(pzt.saglam, 10);
    assert.equal(pzt.standartDk, 20);
    assert.equal(pzt.vardiyaDisi.saglam, 0);
    const sali = await oku(GELECEK_SALI, GELECEK_SALI);
    assert.equal(sali.saglam, 0);
    assert.equal(sali.vardiyaDisi.saglam, 0, 'ertesi gün aynı sayımı vardiya dışı olarak almaz');
    const ikisi = await oku(GELECEK_PAZARTESI, GELECEK_SALI);
    assert.equal(ikisi.saglam, pzt.saglam + sali.saglam);
    assert.equal(ikisi.planliDk, 480, 'önceki gün okunsa da planlı süre pencereyle kırpılır');
  });

  test('OE-18: pasif makine yalnız pencerede izi varsa listelenir, aktif: false taşır ve toplama girer', async () => {
    const sahip = ortam!.sahip;
    const mp = (await tamam<{ id: number }>(c.yonetici, 'POST', '/makineler', { kod: 'OE-MP', ad: 'Deneme pasif makine', istasyonId: istasyonA })).id;
    await sahip.sorgu('UPDATE makine SET aktif = false WHERE id = $1', [mp]);
    const oku = async () => vt().tx(async (db) => oee(db, (await kullaniciYukle(db, yoneticiId))!, { baslangic: GELECEK_PAZARTESI, bitis: GELECEK_PAZARTESI }, SONRA));
    const once = await oku();
    assert.equal(once.makineler.some((m) => m.id === mp), false, 'izi olmayan pasif makine listelenmez');
    assert.ok(once.makineler.every((m) => m.aktif));
    const tip = (await sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('OE-T3', 'Deneme tipi 3', 'TAL') RETURNING id"))!.id;
    const emir = (await sahip.tek<{ id: number }>(
      "INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, durum) VALUES ('P-OE3', 'Deneme parça 3', 10, $1, $2, 'planli') RETURNING id",
      [istasyonA, yoneticiId]))!.id;
    const isEmri = (await sahip.tek<{ id: number }>(
      "INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, istasyon_id, makine_id, birim_sure_dk) VALUES ($1, 1, 10, $2, 'Frezeleme', $3, $4, 1) RETURNING id",
      [emir, tip, istasyonA, mp]))!.id;
    await sahip.sorgu(
      `INSERT INTO uretim_emirleri_makine_kullanimi (emir_id, is_emri_id, istasyon_id, makine_id, kisi_id, baslama, bitis, kapatan_id)
       VALUES ($1, $2, $3, $4, $5, $6::timestamptz, $7::timestamptz, $5)`,
      [emir, isEmri, istasyonA, mp, yoneticiId, `${GELECEK_PAZARTESI}T09:00:00+03:00`, `${GELECEK_PAZARTESI}T10:00:00+03:00`]);
    const sonra = await oku();
    const m = sonra.makineler.find((x) => x.id === mp)!;
    assert.equal(m.aktif, false);
    assert.equal(m.calismaDk, 60);
    const ist = (g: typeof once) => g.istasyonlar.find((i) => i.id === istasyonA)!;
    assert.equal(ist(sonra).calismaDk, ist(once).calismaDk + 60, 'pasif makinenin o dönemki çalışması istasyon toplamına girer');
  });
  test('OE-19: dövizli istasyon ücreti bugünün kuruyla TRY olur ve üst toplamı boşaltmaz; kuru olmayan kişi ücreti işçiliği bilinmez yapar', async () => {
    const sahip = ortam!.sahip;
    await sahip.sorgu("UPDATE finans_istasyon_maliyet SET saat_maliyeti = 20, para_birimi = 'EUR' WHERE istasyon_id = $1", [istasyonA]);
    await sahip.sorgu("UPDATE finans_kisi_maliyet SET para_birimi = 'CHF' WHERE kisi_id = $1", [kisiler['personel']!]);
    // Okuma anı 2100-01-01: o güne kadarki son kur geçerlidir, sonrakisi değil.
    await sahip.sorgu("INSERT INTO finans_kur_cifti (para_birimi, tarih, alis, satis, olusturan_id) VALUES ('EUR', '2099-12-31', 34, 35, $1), ('EUR', '2100-01-02', 49, 50, $1)", [yoneticiId]);
    try {
      const g = await sayisal();
      const m1 = g.makineler.find((m) => m.id === makineler[0])!;
      assert.equal(m1.makineMaliyeti, 8 * 20 * 35);
      assert.equal(m1.iscilikMaliyeti, null, 'kuru olmayan CHF ücreti bilinmez');
      const ist = g.istasyonlar.find((i) => i.id === istasyonA)!;
      const istMakineleri = g.makineler.filter((m) => m.istasyonId === istasyonA);
      assert.ok(istMakineleri.every((m) => m.makineMaliyeti !== null));
      assert.equal(ist.makineMaliyeti, istMakineleri.reduce((t, m) => t + m.makineMaliyeti!, 0), 'dövizli ücret üst toplamı boşaltmaz');
    } finally {
      await sahip.sorgu("UPDATE finans_istasyon_maliyet SET saat_maliyeti = 600, para_birimi = 'TRY' WHERE istasyon_id = $1", [istasyonA]);
      await sahip.sorgu("UPDATE finans_kisi_maliyet SET para_birimi = 'TRY' WHERE kisi_id = $1", [kisiler['personel']!]);
      await sahip.sorgu("DELETE FROM finans_kur_cifti WHERE para_birimi = 'EUR' AND tarih IN ('2099-12-31', '2100-01-02')");
    }
  });
  test('OE-20: atama pencerenin her gününde o gün geçerli olanla sayılır; son gündeki değişiklik önceki günleri değiştirmez', async () => {
    const sahip = ortam!.sahip;
    // Personel salıdan itibaren makine 2'den alınır (yüzde boş = çıkarma); pazartesi hâlâ üç makineye eşit bakar.
    const yeni = (await sahip.tek<{ id: number }>('INSERT INTO makine_kisi (makine_id, kisi_id, baslangic, yuzde) VALUES ($1, $2, $3, NULL) RETURNING id',
      [makineler[1], kisiler['personel']!, GELECEK_SALI]))!.id;
    try {
      const g = await sayisal();
      const m = (i: number) => g.makineler.find((x) => x.id === makineler[i])!;
      // Mesai yalnız pazartesi (480 dk): üç makineye üçte bir, 480/60 x 300 / 3 = 800. Son güne bakılsaydı makine 2 boş, öbürleri 1200 olurdu.
      assert.equal(m(0).iscilikMaliyeti, 800);
      assert.equal(m(1).iscilikMaliyeti, 800);
      assert.equal(m(0).iscilikMaliyeti! + m(1).iscilikMaliyeti! + m(2).iscilikMaliyeti!, 2400, 'kişinin işçiliği makinelere tam dağılır');
      // Kişi payı iki günün ortalaması: makine 1 (1/3 + 1/2) / 2, makine 2 (1/3 + 0) / 2.
      assert.equal(m(0).kisiPayi, 0.417);
      assert.equal(m(1).kisiPayi, 0.167);
    } finally {
      await sahip.sorgu('DELETE FROM makine_kisi WHERE id = $1', [yeni]);
    }
  });
  test('OE-20: bugünü içeren pencerede gün okuma anında biter; gelmemiş mesai işçiliğe girmez', async () => {
    // Okuma anı pazartesi 12:00 (tesis saati): personelin 08:00-16:00 mesaisinin yalnız 240 dakikası geçti.
    const g = await vt().tx(async (db) => oee(db, (await kullaniciYukle(db, yoneticiId))!,
      { baslangic: GELECEK_PAZARTESI, bitis: GELECEK_PAZARTESI }, Date.parse(`${GELECEK_PAZARTESI}T12:00:00+03:00`)));
    const m1 = g.makineler.find((m) => m.id === makineler[0])!;
    assert.equal(m1.planliDk, 240);
    assert.equal(m1.iscilikMaliyeti, 400, '240/60 x 300 / 3; tüm vardiya sayılsaydı 800');
  });
  test('OE-05: kişinin payı bütün makine atamalarına bölünür; kapsam dışı makinedeki payı kısıtlı okumada gösterilen makinelere taşınmaz', async () => {
    const sahip = ortam!.sahip;
    // Personel B merkezindeki makineye de %30 bakar: dört makineye eşit, her birine dörtte bir.
    await atamaYaz(sahip, 'makine', makineB, kisiler['personel']!, '30.00');
    try {
      const m1 = (g: OeeCevabi) => g.makineler.find((m) => m.id === makineler[0])!;
      const kisitli = await sayisal('kisitli');
      assert.equal(kisitli.makineler.some((m) => m.id === makineB), false);
      assert.equal(m1(kisitli).kisiPayi, 0.25, 'B merkezini görmeyen kişide de pay dörtte birdir, üçte bir değil');
      assert.equal(m1(await sayisal()).kisiPayi, 0.25);
      assert.equal(m1(await sayisal()).iscilikMaliyeti, 600, '480/60 x 300 / 4');
    } finally {
      await sahip.sorgu('DELETE FROM makine_kisi WHERE makine_id = $1 AND kisi_id = $2', [makineB, kisiler['personel']!]);
    }
  });
});

// 4400 (kart a): OEE geçişi açık makinede çalışma süresi tezgâhtan. Geçiş, eşleme ve durum örnekleri tezgâh bağlantısının tablolarına
// doğrudan yazılır (bu test hesabı sınar; geçiş ucunun kapıları tezgah-baglantisi/oee-gecisi.test.ts'de). Cihaz adları uydurmadır.
describe('oee tezgâh geçişi (4400, gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let yonetici = '';
  let istasyon = 0;
  const m: Record<'gecissiz' | 'tezgah' | 'karma' | 'kopuk' | 'kapanan' | 'eslemesiz', number> = { gecissiz: 0, tezgah: 0, karma: 0, kopuk: 0, kapanan: 0, eslemesiz: 0 };
  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const an = (gun: string, saat: string) => `${gun}T${saat}:00+03:00`;
  const PAZARTESI_ = GELECEK_PAZARTESI;
  const SALI_ = GELECEK_SALI;
  const PERSEMBE = '2099-10-08';
  const tamam = async <T>(yontem: 'GET' | 'POST', url: string, payload?: unknown, baslik: Record<string, string> = {}): Promise<T> => {
    const c = await app.inject({ method: yontem, url: `/api${url}`, headers: { cookie: yonetici, ...baslik }, payload: payload as object | undefined });
    assert.equal(c.statusCode, 200, c.body);
    return c.json() as T;
  };
  const oku = (bas: string, bit = bas) => o().vt.tx(async (db) => oee(db, (await kullaniciYukle(db, yoneticiId))!, { baslangic: bas, bitis: bit }, SONRA));
  const makine = async (bas: string, bit = bas) => new Map((await oku(bas, bit)).makineler.map((x) => [x.id, x]));

  let tip = 0;
  async function kullanim(makineId: number, araliklar: readonly (readonly [string, string])[], sayim?: { saglam: number; hurda: number; saat: string }): Promise<void> {
    const s = o().sahip;
    const emir = (await s.tek<{ id: number }>(
      "INSERT INTO uretim_emri (parca_no, parca_ad, adet, istasyon_id, acan_id, durum) VALUES ('P-TZ', 'Deneme parça', 100, $1, $2, 'planli') RETURNING id", [istasyon, yoneticiId]))!.id;
    const isEmri = (await s.tek<{ id: number }>(
      "INSERT INTO uretim_emirleri_is_emri (uretim_emri_id, sira, op_no, operasyon_tipi_id, ad, istasyon_id, makine_id, birim_sure_dk) VALUES ($1, 1, 10, $2, 'Tornalama', $3, $4, 1.5) RETURNING id",
      [emir, tip, istasyon, makineId]))!.id;
    for (const [b, e] of araliklar) {
      await s.sorgu(
        `INSERT INTO uretim_emirleri_makine_kullanimi (emir_id, is_emri_id, istasyon_id, makine_id, kisi_id, baslama, bitis, kapatan_id)
         VALUES ($1, $2, $3, $4, $5, $6::timestamptz, $7::timestamptz, $5)`, [emir, isEmri, istasyon, makineId, yoneticiId, b, e]);
    }
    if (sayim) {
      await s.sorgu(`INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, zaman, is_emri_id) VALUES ($1, $2, $3, 'saglam', $4, $5::timestamptz, $6)`,
        [emir, yoneticiId, istasyon, sayim.saglam, sayim.saat, isEmri]);
      const neden = (await s.tek<{ id: number }>("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ($1, 'Ölçü dışı', $2) RETURNING id", [`TZ-H${makineId}`, 900 + makineId]))!.id;
      await s.sorgu(`INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, hurda_nedeni_id, zaman, is_emri_id) VALUES ($1, $2, $3, 'hurda', $4, $5, $6::timestamptz, $7)`,
        [emir, yoneticiId, istasyon, sayim.hurda, neden, sayim.saat, isEmri]);
    }
  }
  const esle = (cihaz: string, makineId: number) => o().sahip.sorgu(
    'INSERT INTO tezgah_makine_esleme (cihaz_adi, makine_id, cevrimde_parca, durus_esigi_dk, degistiren_kisi_id) VALUES ($1, $2, 1, 5, $3)', [cihaz, makineId, yoneticiId]);
  const ornekler = async (cihaz: string, l: readonly (readonly [string, string])[]) => {
    for (const [zaman, durum] of l) await o().sahip.sorgu('INSERT INTO tezgah_ornek (cihaz_adi, zaman, durum, sayac) VALUES ($1, $2::timestamptz, $3, NULL)', [cihaz, zaman, durum]);
  };
  const gecis = (makineId: number, bas: string, bit: string | null = null) => o().sahip.sorgu(
    'INSERT INTO tezgah_oee_gecisi (makine_id, baslangic, bitis, acan_kisi_id, kapatan_kisi_id) VALUES ($1, $2::timestamptz, $3::timestamptz, $4, $5)',
    [makineId, bas, bit, yoneticiId, bit === null ? null : yoneticiId]);

  before(async () => {
    ortam = await testVeritabaniKur('oeetz');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    const g = await app.inject({ method: 'POST', url: '/api/oturum/giris', payload: { kullaniciAdi: 'yonetici', parola: PAROLA } });
    yonetici = String(g.headers['set-cookie']).split(';')[0] ?? '';
    const merkez = (await tamam<{ id: number }>('POST', '/is-merkezleri', { kod: 'TZ-A', ad: 'Deneme merkez', aciklama: null })).id;
    istasyon = (await tamam<{ id: number }>('POST', '/istasyonlar', { kod: 'TZ-IA', ad: 'Deneme istasyon', isMerkeziId: merkez })).id;
    for (const ad of Object.keys(m) as (keyof typeof m)[]) {
      m[ad] = (await tamam<{ id: number }>('POST', '/makineler', { kod: `TZ-${ad}`, ad: `Deneme ${ad}`, istasyonId: istasyon })).id;
    }
    // Pazartesi 08:00-16:00 molasız tek vardiya: makine başına 480 dk planlı.
    const t = await tamam<TakvimCevabi>('POST', '/vardiyalar', { ad: 'TZ-Gündüz', baslangic: '08:00', bitis: '16:00', molalar: [] }, { [ISTEK_KIMLIGI_BASLIGI]: randomUUID() });
    await tamam('POST', '/vardiya-matrisi/degistir', { isMerkeziId: merkez, gun: 1, vardiyaId: t.vardiyalar.find((v) => v.ad === 'TZ-Gündüz')!.id, acik: true });
    tip = (await o().sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('TZ-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    const P = PAZARTESI_;
    const durumlar = (cihaz: string) => ornekler(cihaz, [
      [an('2099-10-04', '20:00'), 'bekliyor'], [an(P, '08:00'), 'calisiyor'], [an(P, '12:00'), 'bekliyor'], [an(P, '13:00'), 'calisiyor'], [an(P, '15:00'), 'bekliyor'],
    ]);
    // Geçişsiz ve tezgâhlı ikiz: aynı terminal kullanımı ve aynı sayım; tezgâh 08-12 ve 13-15 çalışıyor (360 dk).
    for (const [ad, cihaz] of [['gecissiz', 'ORN-TZ1'], ['tezgah', 'ORN-TZ2']] as const) {
      await esle(cihaz, m[ad]);
      await durumlar(cihaz);
      await kullanim(m[ad], [[an(P, '09:00'), an(P, '11:00')]], { saglam: 80, hurda: 4, saat: an(P, '10:00') });
    }
    await gecis(m.tezgah, an('2099-10-01', '00:00'));
    // Karma: geçiş 12:00'de açılır; terminal 09-14 kullanır, tezgâh 11-13 çalışır.
    await esle('ORN-TZ3', m.karma);
    await ornekler('ORN-TZ3', [[an(P, '07:00'), 'bekliyor'], [an(P, '11:00'), 'calisiyor'], [an(P, '13:00'), 'bekliyor']]);
    await kullanim(m.karma, [[an(P, '09:00'), an(P, '14:00')]]);
    await gecis(m.karma, an(P, '12:00'));
    // Kopuk: 07-10 çalışıyor, 10-11 bağlantı yok (terminal 10:00-10:30 kullanmış), 11-14 çalışıyor.
    await esle('ORN-TZ4', m.kopuk);
    await ornekler('ORN-TZ4', [[an(P, '07:00'), 'calisiyor'], [an(P, '10:00'), 'baglanti-yok'], [an(P, '11:00'), 'calisiyor'], [an(P, '14:00'), 'bekliyor']]);
    await kullanim(m.kopuk, [[an(P, '10:00'), an(P, '10:30')]]);
    await gecis(m.kopuk, an('2099-10-01', '00:00'));
    // Kapanan: pazartesi terminal 09-11; geçiş salı 12:00 - çarşamba 10:00.
    await esle('ORN-TZ5', m.kapanan);
    await ornekler('ORN-TZ5', [[an('2099-10-04', '20:00'), 'calisiyor']]);
    await kullanim(m.kapanan, [[an(P, '09:00'), an(P, '11:00')]]);
    // Eşlemesiz: geçiş satırı var ama tezgâh eşlemesi yok (eşleme kaldırılmış); terminal 09-10.
    await kullanim(m.eslemesiz, [[an(P, '09:00'), an(P, '10:00')]]);
  });
  after(async () => { await ortam?.kaldir(); });

  test('geçişsiz makine bugünkü hesap, kaynak terminal; tezgâhlı makinede çalışma tezgâhtan, kaynak tezgâh', async () => {
    const g = await makine(PAZARTESI_);
    const a = g.get(m.gecissiz)!, t = g.get(m.tezgah)!;
    assert.deepEqual([a.kaynak, a.calismaDk, a.planliDk, a.veriBosluguDk], ['terminal', 120, 480, 0]);
    assert.deepEqual([t.kaynak, t.calismaDk, t.planliDk, t.veriBosluguDk, t.kullanilabilirlik], ['tezgah', 360, 480, 0, 0.75]);
  });

  test('performans/kalite payı: sayım, standart süre ve kalite geçişsiz ikizle aynı; yalnız kullanılabilirlik ile performans bölüşümü değişir', async () => {
    const g = await makine(PAZARTESI_);
    const a = g.get(m.gecissiz)!, t = g.get(m.tezgah)!;
    assert.deepEqual([t.saglam, t.hurda, t.standartDk, t.kalite], [a.saglam, a.hurda, a.standartDk, a.kalite]);
    assert.equal(t.oee, 0.25);
    assert.notEqual(t.kullanilabilirlik, a.kullanilabilirlik);
    assert.equal(t.performans, Math.round((0.25 / (0.75 * t.kalite!)) * 1e4) / 1e4);
  });

  test('OE-10b (4675): performansı %105 olan makine uyarı alır, OEE\'si hızı %100 sayılarak hesaplanır ve üst toplamda kalır', async () => {
    const c = await oku(PAZARTESI_);
    const a = c.makineler.find((x) => x.id === m.gecissiz)!;
    // 80 sağlam x 1,5 dk = 120 dk; çalışma 120, kalite 80/84: tam hızda 114,3 dk sayılır (480 planlı -> 0,2381).
    assert.deepEqual([a.veriEksik, a.standartAsildi, a.performans, a.oee], [false, true, 1.05, 0.2381]);
    assert.equal(c.makineler.find((x) => x.id === m.tezgah)!.standartAsildi, false);
    const makineler = c.makineler.filter((x) => x.istasyonId === istasyon);
    const ist = c.istasyonlar.find((i) => i.id === istasyon)!;
    assert.equal(ist.planliDk, makineler.reduce((t, x) => t + x.planliDk!, 0));
    assert.equal(ist.standartDk, 234.3, 'geçişsiz 114,3 + tezgâhlı 120');
  });

  test('geçiş pencere içinde açılır: önceki süre terminalden, sonrası tezgâhtan; an iki kez sayılmaz, boşluk kalmaz; kaynak karma', async () => {
    const k = (await makine(PAZARTESI_)).get(m.karma)!;
    assert.deepEqual([k.kaynak, k.calismaDk, k.planliDk, k.veriBosluguDk], ['karma', 240, 480, 0], 'terminal 09-12 (180) + tezgâh 12-13 (60)');
  });

  test('bağlantı yok dilimi terminalden alınır, planlı değişmez, veri boşluğu görünür; terminalin durduğu kopuk süre kayıptır', async () => {
    const k = (await makine(PAZARTESI_)).get(m.kopuk)!;
    assert.deepEqual([k.kaynak, k.planliDk, k.veriBosluguDk], ['karma', 480, 60]);
    assert.equal(k.calismaDk, 330, 'tezgâh 08-10 (120) + terminal 10:00-10:30 (30) + tezgâh 11-14 (180); 10:30-11:00 kayıp');
    assert.equal(k.vardiyaDisi.calismaDk, 60, '07-08 vardiya dışı');
    assert.equal(k.kullanilabilirlik, 0.6875);
  });

  test('kapanan geçiş: geçişten önceki ve sonraki pencere terminal, geçişi kesen pencere karma; geçmiş pencere geçiş yazılınca değişmez', async () => {
    const once = (await makine(PAZARTESI_)).get(m.kapanan)!;
    await gecis(m.kapanan, an(SALI_, '12:00'), an('2099-10-07', '10:00'));
    const sonra = (await makine(PAZARTESI_)).get(m.kapanan)!;
    assert.deepEqual(sonra, once, 'pazartesi penceresi aynı');
    assert.equal(sonra.kaynak, 'terminal');
    assert.equal((await makine(SALI_)).get(m.kapanan)?.kaynak, 'karma');
    assert.equal((await makine(PERSEMBE)).get(m.kapanan)?.kaynak, 'terminal');
  });

  test('eşlemesiz makine: geçişsiz bugünkü hesap; eşlemesi kalmamış geçişte tezgâh okunamaz, çalışma terminalden, boşluk görünür', async () => {
    const once = (await makine(PAZARTESI_)).get(m.eslemesiz)!;
    assert.deepEqual([once.kaynak, once.calismaDk], ['terminal', 60]);
    await gecis(m.eslemesiz, an('2099-10-01', '00:00'));
    const sonra = (await makine(PAZARTESI_)).get(m.eslemesiz)!;
    assert.deepEqual([sonra.kaynak, sonra.calismaDk, sonra.veriBosluguDk], ['karma', 60, 480]);
  });

  test('çözücü kayıtlı değilse (kablolamasız) bütün makineler terminalden; hata yok', async () => {
    const onceki = tezgahCalismaCozucusuKaydet(null);
    try {
      const g = await makine(PAZARTESI_);
      assert.ok([...g.values()].every((x) => x.kaynak === 'terminal' && x.veriBosluguDk === 0));
      assert.equal(g.get(m.tezgah)?.calismaDk, 120, 'terminal kullanımı');
    } finally {
      tezgahCalismaCozucusuKaydet(onceki);
    }
    assert.ok(onceki !== null, 'testler kablolamayla koşar');
  });

  test('üst düzey toplam makine hamlarından; kaynak yalnız makine satırında', async () => {
    const c = await oku(PAZARTESI_);
    const ist = c.istasyonlar.find((i) => i.id === istasyon)!;
    assert.equal(ist.calismaDk, c.makineler.filter((x) => x.istasyonId === istasyon).reduce((t, x) => t + x.calismaDk, 0));
    assert.equal('kaynak' in ist, false);
    assert.equal('kaynak' in c.tesis, false);
  });

  test('Risk k1: okuma servisi susarsa son "çalışıyor" hâli sürmez; eşikten sonrası kopuk, çalışma terminalden, veri boşluğu dolar', async () => {
    const P = PAZARTESI_;
    // Son okuma 13:29:50 (eşik 2 x 5 sn: 13:30'dan sonra kopuk); terminal 13:40-14:00 kullanmış.
    await o().sahip.sorgu(
      `INSERT INTO tezgah_okuma (cihaz_adi, durum, calisma, mod, program, sayac, takim, is_mili_hizi, is_mili_yuku, ilerleme, alarm, ogeler, okundu)
       VALUES ('ORN-TZ2', 'calisiyor', 'ACTIVE', 'AUTOMATIC', NULL, NULL, NULL, NULL, NULL, NULL, NULL, '[]'::jsonb, $1::timestamptz)`, [`${P}T13:29:50+03:00`]);
    await o().sahip.sorgu("DELETE FROM tezgah_ornek WHERE cihaz_adi = 'ORN-TZ2' AND zaman > $1::timestamptz", [`${P}T13:29:50+03:00`]);
    await kullanim(m.tezgah, [[an(P, '13:40'), an(P, '14:00')]]);
    const t = (await makine(P)).get(m.tezgah)!;
    assert.deepEqual([t.kaynak, t.veriBosluguDk, t.planliDk], ['karma', 150, 480], 'kopuk 13:30-16:00 plan içinde');
    assert.equal(t.calismaDk, 290, 'tezgâh 08-12 (240) + 13:00-13:30 (30) + terminal 13:40-14:00 (20)');
  });
});
