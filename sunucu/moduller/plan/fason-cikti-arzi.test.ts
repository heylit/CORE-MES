import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, beforeEach, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { MrpIhtiyaciCevabi } from '#paylasilan/sozlesme/plan.ts';
import { FIRMADA_HURDA_KODU } from '#paylasilan/sozlesme/durus-nedenleri-sabitleri.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { emirBaslat, emirBitir, emirSayim, fasonDonusuKaydet, kararliSayimiSonuclandir, testAcilisKontrolModeli, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import type { IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import { uretimArzlariOku } from './mrp.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';

const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T }

// 5221: çıktısı fasondan dönecek emrin parçası, teslim günü geç ya da boş olsa da ihtiyaçtan bir kez düşer; dönen parça stokta serbest olunca
// kalandan çıkar. Gerçek emir, fason gidişi, mal kabul ve kalite kararıyla MRP ekranının okuduğu uçtan ölçülür.
describe('fasondan dönecek çıktı malzeme ihtiyacından düşer (5221; gerçek PostgreSQL)', () => {
  let ortam: TestVeritabani | undefined;
  let app: FastifyInstance;
  let yoneticiId = 0;
  let denemeProjeId = 0;
  const cerezler = new Map<string, string>();
  const kullanicilar = new Map<string, Kullanici>();
  let tipId = 0;
  let gkkTipi = 0;
  let urunNo = 0;
  let sayac = 0;

  const o = (): TestVeritabani => {
    if (!ortam) throw new Error('Test veritabanı açılamadı (TMIV2_PG_* ve TMIV2_PG_TEST_DATABASE ayarlarını denetleyin).');
    return ortam;
  };
  const revizyonlar = new Map<number, Promise<number>>();
  const revizyon = (malzemeNo: number): Promise<number> => {
    let id = revizyonlar.get(malzemeNo);
    if (!id) {
      id = o().sahip.tek<{ id: number }>(
        `INSERT INTO rota_revizyonu (malzeme_id, malzeme_turu, harf, durum, acan_kisi_id, iptal_eden_kisi_id, iptal_etme)
         SELECT k.no, CASE WHEN k.tur = 'mamul' THEN 'mamul' ELSE 'yarimamul' END, 'ZZ', 'iptal', p.id, p.id, now()
           FROM malzeme_katalog_karti k, (SELECT min(id) AS id FROM kisi) p WHERE k.no = $1 RETURNING id`, [malzemeNo]).then((r) => r!.id);
      revizyonlar.set(malzemeNo, id);
    }
    return id;
  };

  async function istek<T = unknown>(ad: string, yontem: 'GET' | 'POST', yol: string, govde?: unknown): Promise<Cevap<T>> {
    const basliklar: Record<string, string> = { cookie: cerezler.get(ad) ?? '' };
    if (yontem === 'POST') basliklar[ISTEK_KIMLIGI_BASLIGI] = randomUUID();
    const c = await app.inject({ method: yontem, url: `/api${yol}`, headers: basliklar, ...(govde === undefined ? {} : { payload: govde as object }) });
    return { durum: c.statusCode, govde: (c.body ? c.json() : undefined) as T };
  }

  async function kisiEkle(kullaniciAdi: string, rolKodu: string): Promise<void> {
    const rol = await o().vt.tek<{ id: number }>('SELECT id FROM rol WHERE kod = $1', [rolKodu]);
    const yoneticiRolu = await o().vt.tek<{ id: number }>("SELECT id FROM rol WHERE kod = 'yonetici'");
    if (!rol || !yoneticiRolu) throw new Error('rol yok');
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

  async function makineKur(): Promise<number> {
    sayac += 1;
    const im = await o().sahip.tek<{ id: number }>('INSERT INTO is_merkezi (kod, ad) VALUES ($1, $2) RETURNING id', [`FRM${sayac}`, 'Deneme Merkezi']);
    const ist = await o().sahip.tek<{ id: number }>('INSERT INTO istasyon (kod, ad, is_merkezi_id) VALUES ($1, $2, $3) RETURNING id', [`FRI${sayac}`, `Deneme İstasyonu ${sayac}`, im?.id]);
    // UE20: iş başlatan test kişileri bu istasyonda yetkindir.
    await o().sahip.sorgu('INSERT INTO istasyonlar_yetkinlik (kisi_id, istasyon_id) SELECT id, $1 FROM kisi', [ist?.id]);
    const m = await o().sahip.tek<{ id: number }>('INSERT INTO makine (kod, ad, istasyon_id) VALUES ($1, $2, $3) RETURNING id', [`FRK${sayac}`, 'Tezgah', ist?.id]);
    if (!m) throw new Error('makine kurulamadı');
    return m.id;
  }
  async function fasonFirmaKur(noktali: boolean): Promise<{ firmaId: number; noktaId: number | null }> {
    sayac += 1;
    const firmaId = (await o().sahip.tek<{ id: number }>(
      "INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ($1, 'tedarikci', $2, true) RETURNING id", [`Deneme Fason ${sayac}`, yoneticiId]))!.id;
    if (!noktali) return { firmaId, noktaId: null };
    const nokta = await o().sahip.tek<{ id: number }>(
      "INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) VALUES ($1, 'fason', 40.1, 29.1, $2) RETURNING id", [`Fason Noktası ${sayac}`, firmaId]);
    return { firmaId, noktaId: nokta!.id };
  }

  const adim = (sira: number, kaynak: IsEmriGirdisi['kaynak'], bilesenler: IsEmriGirdisi['bilesenler'] = []): IsEmriGirdisi => ({
    bilesenler,
    sira, opNo: sira * 10, ad: `Adım ${sira}`, operasyonTipiId: tipId, kaynak,
    ayarSuresiDk: kaynak?.tur === 'fason' ? null : '10', birimSureDk: kaynak?.tur === 'fason' ? null : '1',
    terminGun: kaynak?.tur === 'fason' ? 5 : null, bagimlilik: 'bekleyen', devirAdedi: null, talimatSurumu: null, kontrolListesi: [],
  });
  const kullanici = (ad: string): Kullanici => kullanicilar.get(ad)!;
  // 327 a: ilk parça onaylanana kadar sağlam sayım karar bekler; fasona gidecek adet onaydan sonra sayılır.
  const ilkParcaOnay = (id: number) => o().vt.tx((db) => kararliSayimiSonuclandir(db, yoneticiId, id, 'onay'));
  // Terminal komutlarının HTTP ucu yok (238 H3): terminal onları Arkon üzerinden uretim-emirleri/disari.ts ile yapar.
  const terminal = async (id: number, yol: string, govde?: unknown): Promise<Cevap<{ mesaj?: string }>> => {
    const k = kullanicilar.get('operator')!;
    const komut = yol.replace(/^\//, '');
    try {
      await o().vt.tx((db) => {
        if (komut === 'baslat') return emirBaslat(db, k, id);
        if (komut === 'bitir') return emirBitir(db, k, id, (govde as { saglamAdet?: number } | undefined)?.saglamAdet);
        if (komut === 'sayim') return emirSayim(db, k, id, sayimGovdesi.parse(govde));
        throw new Error(`bilinmeyen komut ${yol}`);
      });
      return { durum: 200, govde: {} };
    } catch (h) {
      if (h instanceof UygulamaHatasi) return { durum: h.durum, govde: h.govde() };
      throw h;
    }
  };
  const gidis = (id: number, isEmriId: number, adet: number) =>
    istek<{ tasinamayan?: number | null; mesaj?: string }>('depo', 'POST', `/adimli-emirler/${String(id)}/is-emirleri/${String(isEmriId)}/fason-gidis`, { adet });
  const disKontrol = (sira: number): IsEmriGirdisi => ({
    ...adim(sira, null), ad: `GKK ${String(sira)}`, operasyonTipiId: gkkTipi, ayarSuresiDk: null, birimSureDk: null, terminGun: 1, kontrolDisi: true,
  });

  before(async () => {
    ortam = await testVeritabaniKur('stok_fason_cikti_arzi');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    denemeProjeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('STOK.FCA', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    for (const [ad, rol] of [['planlama_proje', 'planlama_proje'], ['operator', 'operator'], ['depo', 'depo'], ['mudur', 'mudur'], ['kalite', 'kalite'], ['kalite2', 'kalite']] as const) await kisiEkle(ad, rol);
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('FCA-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    gkkTipi = (await ortam.sahip.tek<{ id: number }>("SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'GKK' AND grup = 'KAL'"))!.id;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('FC-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    urunNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('fc-dnm-1', 'mamul', 'FC-DNM-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'fc-dnm-1', com: { ad: 'Deneme mamul' } }), yoneticiId],
    ))!.no;
    await ortam.sahip.sorgu("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'KRN-FCA', 'karantina' FROM stok_depo WHERE kod = 'ANA' AND NOT EXISTS (SELECT 1 FROM stok_konum WHERE tur = 'karantina')");
    await ortam.sahip.sorgu("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'SVK-FCA', 'sevkiyat' FROM stok_depo WHERE kod = 'ANA' AND NOT EXISTS (SELECT 1 FROM stok_konum WHERE tur = 'sevkiyat')");
    await ortam.sahip.sorgu("INSERT INTO hurda_nedeni (kod, ad, sira) VALUES ('FC-TK', 'Deneme takım', 900)");
    await malKabulAlaniCiz(ortam.vt);
  });
  after(async () => { await ortam?.kaldir(); });

  // Her test kendi yarı mamulüyle çalışır: onu kullanan başlamış iş (ihtiyaç günü bugün) ve onu yapan emir. Yapan emrin teslim günü yıllar sonradır:
  // gün kuralı uygulansaydı ihtiyaçtan hiç düşmezdi.
  const kart = async (tur: 'mamul' | 'yarimamul'): Promise<number> => {
    sayac += 1;
    return (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, $2, 'FC-DNM-', $3, 'aktif', $4, $5, $5) RETURNING no`,
      [`fc-dnm-k${sayac}`, tur, 5000 + sayac, JSON.stringify({ id: `fc-dnm-k${sayac}`, com: { ad: 'Deneme kart' } }), yoneticiId]))!.no;
  };
  // Stok kaydı olmayan kartın neti bilinmez (null); 1 adetlik kayıt açılır ve işin adedi 1 fazla tutulur.
  const kullanan = async (adet: number): Promise<void> => {
    const mamul = await kart('mamul');
    await o().sahip.sorgu("INSERT INTO stok_bakiye (malzeme_id, konum_id, kalite_durumu, miktar, ilk_giris) SELECT $1, id, 'serbest', 1, now() FROM stok_konum WHERE kod = 'KABUL'", [urunNo]);
    const { uretimEmriId: id } = await o().vt.tx(async (db) => uretimEmriAc(db, kullanici('planlama_proje'), {
      projeId: denemeProjeId, malzemeNo: mamul, adet: adet + 1, teslim: null, kaynakRotaRevizyonId: await revizyon(mamul),
      isEmirleri: [adim(1, { tur: 'makine', id: await makineKur() }, [{ malzemeNo: urunNo, miktar: '1', fireYuzde: '0' }])],
    }));
    assert.equal((await terminal(id, 'baslat')).durum, 200);
  };
  type Sablon = ('m' | 'f' | 'h' | 'g')[];
  // m iç adım, f fason (dönüşte kontrol boş), h fason (yalnız adet ve hasar), g rotadaki dış GKK adımı.
  async function emirAc(sablon: Sablon, firmaId: number): Promise<{ id: number; adimlar: number[]; makine: number }> {
    const m1 = await makineKur();
    const adimlar: IsEmriGirdisi[] = [];
    for (const [i, t] of sablon.entries()) {
      if (t === 'g') adimlar.push(disKontrol(i + 1));
      else if (t === 'm') adimlar.push(adim(i + 1, { tur: 'makine', id: i === 0 ? m1 : await makineKur() }));
      else adimlar.push({ ...adim(i + 1, { tur: 'fason', id: firmaId }), ...(t === 'h' ? { donusKontrolu: 'adet_hasar' as const } : {}) });
    }
    const { uretimEmriId: id, isEmriIdleri } = await o().vt.tx(async (db) => uretimEmriAc(db, kullanici('planlama_proje'), {
      projeId: denemeProjeId, malzemeNo: urunNo, adet: 10, teslim: '2099-01-20', kaynakRotaRevizyonId: await revizyon(urunNo), isEmirleri: adimlar,
    }));
    return { id, adimlar: isEmriIdleri, makine: m1 };
  }
  async function ilkAdim(e: { id: number; makine: number }, saglam: number): Promise<void> {
    assert.equal((await terminal(e.id, 'baslat')).durum, 200);
    assert.equal((await terminal(e.id, 'sayim', { tur: 'saglam', adet: saglam })).durum, 200);
    await ilkParcaOnay(e.id);
    const konum = (await o().sahip.tek<{ id: number }>('SELECT k.id FROM stok_konum k JOIN makine m ON m.istasyon_id = k.istasyon_id WHERE m.id = $1', [e.makine]))!.id;
    assert.equal((await terminal(e.id, 'bitir', { saglamAdet: saglam })).durum, 200);
    const g = await istek('depo', 'POST', '/stok/uretim-girisi', { uretimEmriId: e.id, malzemeId: urunNo, miktar: String(saglam), konumId: konum });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
  }
  const firmaAc = async () => (await fasonFirmaKur(false)).firmaId;
  const kabul = (firmaId: number, isEmriId: number, adet: number) => hizmetSiparisi(firmaId).then((sip) =>
    istek<{ mesaj?: string }>('depo', 'POST', '/stok/mal-kabul', {
      tur: 'satin_alma', satirlar: [{ malzemeId: urunNo, miktar: String(adet), siparisSatirId: sip.siparisSatirId, fasonIsi: { isEmriId } }],
    }));
  const karar = (isEmriId: number, g: { serbest?: number; sartli?: number; red?: number }, kisi = 'kalite') =>
    istek<{ bekleyenAdet?: number; adimKapandi?: boolean; mesaj?: string }>(kisi, 'POST', `/kalite-merkezi/giris/fason/${String(isEmriId)}/karar`, g);
  // Kullanan işin satırı: serbest, net (alınacak ya da üretilecek eksik) ve fasondan düşen.
  const satir = async (): Promise<{ serbest: number; net: number | null; fasondan: number | null }> => {
    const c = await istek<MrpIhtiyaciCevabi>('planlama_proje', 'GET', '/plan/mrp-ihtiyaci');
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    const s = c.govde.satirlar.find((x) => x.malzeme.id === urunNo)!;
    return { serbest: (s.serbest ?? 0) - 1, net: s.net, fasondan: s.fasondan };
  };
  // Emirlerin ihtiyaca sayılan kalan çıktısı.
  const kalan = async (): Promise<number> => ((await o().vt.tx((db) => uretimArzlariOku(db, [urunNo], []))).get(urunNo) ?? []).reduce((t, x) => t + x.miktar, 0);
  const bol = async (emirId: number, adimSira: number, adet: number, birlesmeOpNo: number): Promise<number> => {
    const { surum } = (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [emirId]))!;
    const b = await istek<{ altEmirId: number }>('planlama_proje', 'POST', `/adimli-emirler/${String(emirId)}/bol`, { adimSira, adet, birlesmeOpNo, surum });
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    return b.govde.altEmirId;
  };

  const hurdaYaz = (isEmriId: number, adet: number) => o().sahip.sorgu(
    `INSERT INTO uretim_sayimi (emir_id, kisi_id, istasyon_id, tur, adet, hurda_nedeni_id, duzeltme, is_emri_id)
     SELECT i.uretim_emri_id, $3, (SELECT min(id) FROM istasyon), 'hurda', $2, (SELECT id FROM hurda_nedeni WHERE kod = 'FC-TK'), false, i.id FROM uretim_emirleri_is_emri i WHERE i.id = $1`, [isEmriId, adet, yoneticiId]);

  beforeEach(async () => { testAcilisKontrolModeli('karantina'); urunNo = await kart('yarimamul'); });

  for (const model of ['eski', 'rota', 'karantina'] as const) test(`K1, K5 (${model}): gidişten önce ve sonra eksik yok; 4 dönünce kalan 6, toplam 10`, async () => {
    testAcilisKontrolModeli(model);
    await kullanan(14);
    const a = await firmaAc();
    const e = await emirAc(['m', 'f'], a);
    assert.deepEqual(await satir(), { serbest: 0, net: 4, fasondan: 10 }, 'başlamadan');
    await ilkAdim(e, 10);
    assert.deepEqual(await satir(), { serbest: 10, net: 4, fasondan: 0 }, 'gidişten önce istasyonda serbest');
    assert.equal((await gidis(e.id, e.adimlar[1]!, 4)).durum, 200);
    assert.deepEqual(await satir(), { serbest: 6, net: 4, fasondan: 4 }, '4 gitti');
    assert.equal((await gidis(e.id, e.adimlar[1]!, 6)).durum, 200);
    assert.deepEqual(await satir(), { serbest: 0, net: 4, fasondan: 10 }, 'firmada');
    assert.equal((await kabul(a, e.adimlar[1]!, 4)).durum, 200);
    if (model !== 'rota') {
      assert.deepEqual(await satir(), { serbest: 0, net: 4, fasondan: 10 }, 'karar bekleyen dönüş kalandadır');
      const k = await karar(e.adimlar[1]!, { serbest: 4 });
      assert.equal(k.durum, 200, JSON.stringify(k.govde));
    }
    assert.deepEqual(await satir(), { serbest: 4, net: 4, fasondan: 6 }, 'kabul edilen stoktadır, kalandan çıktı');
  });

  test('K7, K18: tek adımı fason ve art arda iki fasonla biten emir; fasondan sonra iç adım varsa gün kuralı sürer; önceki hurda taşınır', async () => {
    await kullanan(10);
    const a = await firmaAc();
    const ic = await emirAc(['m', 'f', 'm'], a);
    assert.deepEqual(await satir(), { serbest: 0, net: 10, fasondan: 0 }, 'son adımı içeride: 2099 bugünün ihtiyacını karşılamaz');
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [ic.id]);
    const tek = await emirAc(['f'], a);
    assert.deepEqual(await satir(), { serbest: 0, net: 0, fasondan: 10 });
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [tek.id]);
    assert.equal(await kalan(), 0, 'iptal emir arz olmaz');
    const cift = await emirAc(['m', 'm', 'f', 'f'], a);
    await ilkAdim(cift, 8);
    assert.deepEqual(await satir(), { serbest: 8, net: 2, fasondan: 0 }, 'OP10 hurdası OP20 başlamadan son fasona taşınır');
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [cift.id]);
    urunNo = await kart('yarimamul');
    await kullanan(14);
    const art = await emirAc(['m', 'f', 'f'], a);
    await ilkAdim(art, 10);
    assert.equal((await gidis(art.id, art.adimlar[1]!, 10)).durum, 200);
    assert.equal((await kabul(a, art.adimlar[1]!, 10)).durum, 200);
    assert.equal((await karar(art.adimlar[1]!, { serbest: 10 })).durum, 200);
    assert.deepEqual(await satir(), { serbest: 10, net: 4, fasondan: 0 }, 'ilk fasondan döndü, ikinciyi bekliyor');
    assert.equal((await gidis(art.id, art.adimlar[2]!, 4)).durum, 200);
    assert.deepEqual(await satir(), { serbest: 6, net: 4, fasondan: 4 }, '4\'ü ikinci fasonda');
  });

  for (const model of ['rota', 'karantina'] as const) test(`K1 (${model}): ana emirde üretilip partilere dağıtılan parça bir kez sayılır; parti gönderdikçe ve biten partiden sonra da`, async () => {
    testAcilisKontrolModeli(model);
    const a = await firmaAc();
    await kullanan(14);
    const e = await emirAc(['m', 'f'], a);
    await ilkAdim(e, 10);
    const { surum } = (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [e.id]))!;
    const d = await istek<{ altEmirIdleri: number[] }>('planlama_proje', 'POST', `/adimli-emirler/${String(e.id)}/partilere-dagit`, { surum, partiler: [{ adet: 6 }, { adet: 4 }] });
    assert.equal(d.durum, 200, JSON.stringify(d.govde));
    const [p6, p4] = await Promise.all(d.govde.altEmirIdleri.map(async (id) => ({ id, fason: (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira DESC LIMIT 1', [id]))!.id })));
    assert.deepEqual(await satir(), { serbest: 10, net: 4, fasondan: 0 }, 'dağıtıldı');
    assert.equal((await gidis(p4!.id, p4!.fason, 4)).durum, 200);
    assert.deepEqual(await satir(), { serbest: 6, net: 4, fasondan: 4 }, 'küçük parti gitti');
    assert.equal((await kabul(a, p4!.fason, 4)).durum, 200);
    if (model === 'karantina') assert.equal((await karar(p4!.fason, { serbest: 4 })).durum, 200);
    assert.deepEqual(await satir(), { serbest: 10, net: 4, fasondan: 0 }, 'küçük parti döndü');
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'bitti', baslama = COALESCE(baslama, now()), bitis = now(), saglam_adet = adet WHERE id = $1 AND durum <> 'bitti'", [p4!.id]);
    assert.deepEqual(await satir(), { serbest: 10, net: 4, fasondan: 0 }, 'küçük parti kapandı');
    assert.equal((await gidis(p6!.id, p6!.fason, 6)).durum, 200);
    assert.deepEqual(await satir(), { serbest: 4, net: 4, fasondan: 6 }, 'büyük parti gitti');
  });

  test('K1: dağıtılmış ana emirde geri alınan üretim girişi bekleyen sayılmaz', async () => {
    await kullanan(14);
    const e = await emirAc(['m', 'f'], await firmaAc());
    await ilkAdim(e, 10);
    const { surum } = (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [e.id]))!;
    assert.equal((await istek('planlama_proje', 'POST', `/adimli-emirler/${String(e.id)}/partilere-dagit`, { surum, partiler: [{ adet: 6 }, { adet: 4 }] })).durum, 200);
    assert.deepEqual(await satir(), { serbest: 10, net: 4, fasondan: 0 }, 'dağıtıldı');
    const giris = await o().sahip.tek<{ id: number }>("SELECT id FROM stok_hareketi WHERE malzeme_id = $1 AND giris_kaynagi = 'uretim'", [urunNo]);
    const geri = await istek('mudur', 'POST', `/stok/hareketler/${String(giris!.id)}/geri-al`, {});
    assert.equal(geri.durum, 200, JSON.stringify(geri.govde));
    assert.deepEqual(await satir(), { serbest: 0, net: 4, fasondan: 10 }, 'giriş geri alındı');
  });

  for (const model of ['rota', 'karantina'] as const) test(`K1 (${model}): dağıtılmış işte art arda iki fason; ara fasondan dönen parça sonrakini beklerken bir kez sayılır`, async () => {
    testAcilisKontrolModeli(model);
    const a = await firmaAc();
    await kullanan(14);
    const e = await emirAc(['m', 'f', 'f'], a);
    await ilkAdim(e, 10);
    const { surum } = (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [e.id]))!;
    const d = await istek<{ altEmirIdleri: number[] }>('planlama_proje', 'POST', `/adimli-emirler/${String(e.id)}/partilere-dagit`, { surum, partiler: [{ adet: 6 }, { adet: 4 }] });
    assert.equal(d.durum, 200, JSON.stringify(d.govde));
    const donup = async (id: number, isEmriId: number, adet: number, serbest: number): Promise<void> => {
      const g = await gidis(id, isEmriId, adet);
      assert.equal(g.durum, 200, JSON.stringify(g.govde));
      assert.deepEqual(await satir(), { serbest: serbest - adet, net: 4, fasondan: 10 - serbest + adet }, `${String(adet)} gitti`);
      const k = await kabul(a, isEmriId, adet);
      assert.equal(k.durum, 200, JSON.stringify(k.govde));
      if (model === 'karantina') assert.equal((await karar(isEmriId, { serbest: adet })).durum, 200);
      assert.deepEqual(await satir(), { serbest, net: 4, fasondan: 10 - serbest }, `${String(adet)} döndü`);
    };
    const [f6, f4] = await Promise.all(d.govde.altEmirIdleri.map(async (id) => (await o().sahip.sorgu<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira DESC LIMIT 2', [id])).map((x) => x.id).reverse()));
    const [p6, p4] = d.govde.altEmirIdleri;
    await donup(p6!, f6![0]!, 6, 10);
    await donup(p4!, f4![0]!, 4, 10);
    assert.equal((await gidis(p6!, f6![1]!, 6)).durum, 200);
    assert.deepEqual(await satir(), { serbest: 4, net: 4, fasondan: 6 }, 'büyük parti ikinci fasonda');
  });

  // Çıkan parça emrin çıktısıdır: kalan büyümez, ihtiyaç eksik kalır. Sevkten geri taşınan ikinci kez çıktı olmaz.
  test('K20, K24: bekleyen parça varken işe bağlı olmayan çıkış, fire ve sevk alanına taşıma kalana geri eklenmez', async () => {
    const a = await firmaAc();
    await kullanan(20);
    const e = await emirAc(['m', 'f'], a);
    await ilkAdim(e, 10);
    assert.equal((await gidis(e.id, e.adimlar[1]!, 4)).durum, 200);
    assert.equal((await kabul(a, e.adimlar[1]!, 4)).durum, 200);
    assert.equal((await karar(e.adimlar[1]!, { serbest: 4 })).durum, 200);
    assert.deepEqual(await satir(), { serbest: 10, net: 10, fasondan: 0 }, '4 döndü, 6 bekliyor');
    assert.equal((await gidis(e.id, e.adimlar[1]!, 2)).durum, 200);
    assert.deepEqual(await satir(), { serbest: 8, net: 10, fasondan: 2 }, '4 döndü, 4 bekliyor, 2 firmada');
    const yer = async () => (await o().sahip.sorgu<{ konum: number; parti: number | null; miktar: string }>(
      "SELECT b.konum_id AS konum, b.parti_id::int AS parti, b.miktar FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id = $1 AND b.miktar > 1 AND b.kalite_durumu = 'serbest' AND k.tur IN ('istasyon', 'raf', 'kabul') ORDER BY b.miktar", [urunNo]))[0]!;
    let cikan = 0;
    for (const neden of ['numune', 'diger', 'fire'] as const) {
      const y = await yer();
      const c = await istek('mudur', 'POST', '/stok/cikis', { malzemeId: urunNo, konumId: y.konum, partiId: y.parti, miktar: '1', cikisNedeni: neden, aciklama: 'ORN' });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      cikan += 1;
      assert.deepEqual(await satir(), { serbest: 8 - cikan, net: 10 + cikan, fasondan: 2 }, neden);
    }
    const sevk = (await o().sahip.tek<{ id: number }>("SELECT id FROM stok_konum WHERE tur = 'sevkiyat' ORDER BY id LIMIT 1"))!.id;
    const y = await yer();
    for (const [kaynak, hedef, serbest] of [[y.konum, sevk, 4], [sevk, y.konum, 5]] as const) {
      const t = await istek('mudur', 'POST', '/stok/tasima', { malzemeId: urunNo, kaynakKonumId: kaynak, hedefKonumId: hedef, partiId: y.parti, miktar: '1' });
      assert.equal(t.durum, 200, JSON.stringify(t.govde));
      assert.deepEqual(await satir(), { serbest, net: 18 - serbest, fasondan: 2 }, hedef === sevk ? 'sevk alanında' : 'geri taşındı');
    }
  });

  test('K1: iş emri yazılmadan firmaya taşınan parça gitmiş, statülü parça serbest olmayan parça sayılır', async () => {
    const a = await firmaAc();
    await kullanan(14);
    const e = await emirAc(['m', 'f'], a);
    await ilkAdim(e, 10);
    const { kutu } = await hizmetSiparisi(a);
    const y = (await o().sahip.tek<{ konum: number; parti: number }>('SELECT konum_id AS konum, parti_id::int AS parti FROM stok_bakiye WHERE malzeme_id = $1 AND miktar = 10', [urunNo]))!;
    // Fason konumuna elle taşıma kapalıdır (4731); parça firmanın yoldaki konumuna taşınabilir.
    const yolda = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur, firma_id) SELECT id, 'YLD-' || $1::text, 'yolda', $1::bigint FROM stok_depo WHERE kod = 'ANA' RETURNING id::int AS id", [a]))!.id;
    for (const [kaynak, hedef, serbest] of [[y.konum, yolda, 6], [yolda, y.konum, 10], [y.konum, yolda, 6]] as const) {
      const t = await istek('mudur', 'POST', '/stok/tasima', { malzemeId: urunNo, kaynakKonumId: kaynak, hedefKonumId: hedef, partiId: y.parti, miktar: '4' });
      assert.equal(t.durum, 200, JSON.stringify(t.govde));
      assert.deepEqual(await satir(), { serbest, net: 4, fasondan: 10 - serbest });
    }
    // Kapanmadan önce fason konumuna elle taşınmış parça aynı sayılır.
    const eski = () => o().sahip.sorgu('UPDATE stok_hareketi SET hedef_konum_id = $1 WHERE id = (SELECT max(id) FROM stok_hareketi WHERE malzeme_id = $2)', [kutu, urunNo]);
    await o().sahip.sorgu('ALTER TABLE stok_hareketi DISABLE TRIGGER USER');
    await eski();
    await o().sahip.sorgu('ALTER TABLE stok_hareketi ENABLE TRIGGER USER');
    assert.deepEqual(await satir(), { serbest: 6, net: 4, fasondan: 4 });
    const d = await istek('mudur', 'POST', '/stok/tasima', { malzemeId: urunNo, kaynakKonumId: yolda, hedefKonumId: y.konum, partiId: y.parti, miktar: '4' });
    assert.equal(d.durum, 200, JSON.stringify(d.govde));
    await o().sahip.sorgu('ALTER TABLE stok_hareketi DISABLE TRIGGER USER');
    await o().sahip.sorgu('UPDATE stok_hareketi SET kaynak_konum_id = $1 WHERE id = (SELECT max(id) FROM stok_hareketi WHERE malzeme_id = $2)', [kutu, urunNo]);
    await o().sahip.sorgu('ALTER TABLE stok_hareketi ENABLE TRIGGER USER');
    assert.deepEqual(await satir(), { serbest: 10, net: 4, fasondan: 0 });
    const g = await istek('mudur', 'POST', '/stok/tasima', { malzemeId: urunNo, kaynakKonumId: y.konum, hedefKonumId: yolda, partiId: y.parti, miktar: '4' });
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    assert.deepEqual(await satir(), { serbest: 6, net: 4, fasondan: 4 });
    // Statülü giriş doğrudan yazılır: deneme emri statüsüzdür.
    const l = (await o().sahip.sorgu<{ ad: string }>("SELECT column_name AS ad FROM information_schema.columns WHERE table_name = 'stok_hareketi' AND table_schema = current_schema() AND column_name NOT IN ('id', 'hedef_statu_id') AND is_generated = 'NEVER'")).map((x) => x.ad).join(', ');
    await o().sahip.sorgu('ALTER TABLE stok_hareketi DISABLE TRIGGER USER');
    const statu = (await o().sahip.tek<{ id: number }>("INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ($1, 'ORN beklemeli', 'orn-1', '#112233', 'YM') RETURNING id", [String(urunNo)]))!.id;
    await o().sahip.sorgu(`INSERT INTO stok_hareketi (${l}, hedef_statu_id) SELECT ${l}, $2 FROM stok_hareketi WHERE malzeme_id = $1 AND giris_kaynagi = 'uretim'`, [urunNo, statu]);
    await o().sahip.sorgu('ALTER TABLE stok_hareketi ENABLE TRIGGER USER');
    assert.equal(await kalan(), 4, 'statülü giriş serbeste çıktı değildir');
  });

  test('dağıtılmış işte partiye katılan partinin fasondan dönmüş parçası katıldığı partinindir', async () => {
    testAcilisKontrolModeli('rota');
    const a = await firmaAc();
    await kullanan(14);
    const e = await emirAc(['m', 'f'], a);
    await ilkAdim(e, 10);
    const { surum } = (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [e.id]))!;
    const d = await istek<{ altEmirIdleri: number[] }>('planlama_proje', 'POST', `/adimli-emirler/${String(e.id)}/partilere-dagit`, { surum, partiler: [{ adet: 6 }, { adet: 4 }] });
    const [p6, p4] = d.govde.altEmirIdleri;
    const adimi = async (id: number) => (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira DESC LIMIT 1', [id]))!.id;
    assert.equal((await gidis(p6!, await adimi(p6!), 6)).durum, 200);
    assert.equal((await gidis(p4!, await adimi(p4!), 4)).durum, 200);
    assert.equal((await kabul(a, await adimi(p4!), 4)).durum, 200);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now(), baslama = NULL, birlestigi_emir_id = $2 WHERE id = $1", [p4, p6]);
    await o().sahip.sorgu('UPDATE uretim_emri SET adet = 10 WHERE id = $1', [p6]);
    assert.deepEqual(await satir(), { serbest: 4, net: 4, fasondan: 6 });
  });

  // Ölçü koddan bağımsızdır: bütün parça üretildikten sonra gelecek olan, stokta firmada ya da karar bekleyen satırda duran parçadır; ihtiyacın
  // eksiği serbest ile bunun toplamına kadardır. Her adımdan sonra bakılır.
  for (const dagitik of [false, true]) for (const bekleyen of [0, 6]) test(`tablo (${dagitik ? 'dağıtılmış' : 'düz'}, ${String(bekleyen)} bekliyor): her hareketten sonra fasondan gelecek = firmadaki ve karar bekleyen parça`, async () => {
    const a = await firmaAc();
    await kullanan(30);
    const e = await emirAc(['m', 'f'], a);
    await ilkAdim(e, 10);
    let gidenler: { id: number; fason: number; adet: number }[] = [{ id: e.id, fason: e.adimlar[1]!, adet: 10 - bekleyen }];
    if (dagitik) {
      const { surum } = (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [e.id]))!;
      const d = await istek<{ altEmirIdleri: number[] }>('planlama_proje', 'POST', `/adimli-emirler/${String(e.id)}/partilere-dagit`, { surum, partiler: [{ adet: 6 }, { adet: 4 }] });
      assert.equal(d.durum, 200, JSON.stringify(d.govde));
      const adimi = async (id: number) => (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 ORDER BY sira DESC LIMIT 1', [id]))!.id;
      const [p6, p4] = d.govde.altEmirIdleri;
      gidenler = [{ id: p4!, fason: await adimi(p4!), adet: 4 }, ...(bekleyen === 0 ? [{ id: p6!, fason: await adimi(p6!), adet: 6 }] : [])];
    }
    const olc = async (ad: string): Promise<void> => {
      const gelecek = Number((await o().sahip.tek<{ m: string }>(
        "SELECT COALESCE(sum(b.miktar), 0) AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id = $1 AND b.kalite_durumu <> 'red' AND (k.tur IN ('fason', 'yolda', 'karantina') OR b.kalite_durumu NOT IN ('serbest', 'sartli'))", [urunNo]))!.m);
      const s = await satir();
      assert.deepEqual({ net: s.net, fasondan: s.fasondan }, { net: 30 - s.serbest - gelecek, fasondan: gelecek }, ad);
    };
    const yer = async () => (await o().sahip.tek<{ konum: number; parti: number; miktar: string }>(
      "SELECT b.konum_id AS konum, b.parti_id::int AS parti, b.miktar FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id = $1 AND b.parti_id IS NOT NULL AND b.kalite_durumu = 'serbest' AND k.tur IN ('kabul', 'istasyon') AND b.miktar >= 1 ORDER BY b.miktar DESC, b.id LIMIT 1", [urunNo]))!;
    const cik = async (neden: string, uretimEmriId?: number): Promise<void> => {
      const b = await yer();
      const c = await istek('mudur', 'POST', '/stok/cikis', { malzemeId: urunNo, konumId: b.konum, partiId: b.parti, miktar: '1', cikisNedeni: neden, aciklama: 'ORN', ...(uretimEmriId === undefined ? {} : { uretimEmriId }) });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
      await olc(`${neden} ${uretimEmriId === undefined ? 'emirsiz' : 'emirli'}`);
    };
    await olc('üretildi');
    for (const g of gidenler) {
      assert.equal((await gidis(g.id, g.fason, g.adet)).durum, 200);
      await olc('gitti');
    }
    const ilk = gidenler[0]!;
    assert.equal((await kabul(a, ilk.fason, 4)).durum, 200);
    await olc('karar bekliyor');
    assert.equal((await karar(ilk.fason, { serbest: 1 })).durum, 200);
    await olc('1 kabul');
    assert.equal((await karar(ilk.fason, { red: 1 })).durum, 200);
    await olc('1 ret');
    assert.equal((await karar(ilk.fason, { sartli: 1 }, 'kalite2')).durum, 200);
    await olc('1 şartlı');
    assert.equal((await karar(ilk.fason, { serbest: 1 })).durum, 200);
    await olc('son kabul');
    await cik('numune');
    await cik('fire');
    if (bekleyen === 0) return;
    // Partiye elle fire yazılamıyor (iş başlamamış ya da bitmiş); emirli çıkış düz işte denenir.
    if (!dagitik) { await cik('fire', e.id); await cik('diger', e.id); }
    const b = await yer(), once = (await satir()).serbest;
    const say = await istek('depo', 'POST', '/stok/sayim', { konumId: b.konum, satirlar: [{ malzemeId: urunNo, partiId: b.parti, sayilanMiktar: String(Number(b.miktar) - 1) }] });
    assert.equal(say.durum, 200, JSON.stringify(say.govde));
    const fark = (await o().sahip.tek<{ id: number; surum: number }>('SELECT id::int, surum FROM stok_sayim_farki ORDER BY id DESC LIMIT 1'))!;
    const onay = await istek('mudur', 'POST', `/stok/sayim-farklari/${String(fark.id)}/onayla`, { surum: fark.surum });
    assert.equal(onay.durum, 200, JSON.stringify(onay.govde));
    assert.equal((await satir()).serbest, once - 1);
    await olc('sayım eksiği');
  });

  test('K6, K19, K20: hurda ve ret kalandan çıkar; şartlı kabul gibi düşer; serbest parça harcanınca kalana geri gelmez', async () => {
    const a = await firmaAc();
    const e = await emirAc(['m', 'f'], a);
    await ilkAdim(e, 10);
    assert.equal((await gidis(e.id, e.adimlar[1]!, 10)).durum, 200);
    assert.equal((await kabul(a, e.adimlar[1]!, 4)).durum, 200);
    assert.equal((await karar(e.adimlar[1]!, { serbest: 2, sartli: 1, red: 1 })).durum, 200);
    assert.equal(await kalan(), 6, '3 kabul, 1 ret');
    await o().sahip.sorgu("UPDATE stok_bakiye SET miktar = 0.5 WHERE malzeme_id = $1 AND kalite_durumu = 'serbest'", [urunNo]);
    assert.equal(await kalan(), 6);
    await o().vt.tx((db) => fasonDonusuKaydet(db, yoneticiId, e.id, e.adimlar[1]!, 0, 2));
    assert.equal(await kalan(), 4, 'firmada 2 hurda');
  });

  test('K7: rotada dış GKK adımı olan emirde son adım yine fasondur', async () => {
    testAcilisKontrolModeli('rota');
    await kullanan(10);
    const e = await emirAc(['m', 'f', 'g'], await firmaAc());
    assert.deepEqual(await satir(), { serbest: 0, net: 0, fasondan: 10 });
    await ilkAdim(e, 10);
    assert.deepEqual(await satir(), { serbest: 10, net: 0, fasondan: 0 });
    assert.equal((await gidis(e.id, e.adimlar[1]!, 10)).durum, 200);
    assert.deepEqual(await satir(), { serbest: 0, net: 0, fasondan: 10 });
    await o().sahip.sorgu(
      `INSERT INTO uretim_emirleri_hatali_kaydi (uretim_emri_id, is_emri_id, hedef_emir_id, kalite_is_emri_id, hurda_nedeni_id, adet, kisi_id)
       SELECT $1, $2, $1, $2, (SELECT id FROM hurda_nedeni WHERE kod = $4), 3, $3`, [e.id, e.adimlar[2], yoneticiId, FIRMADA_HURDA_KODU]);
    assert.deepEqual(await satir(), { serbest: 0, net: 3, fasondan: 7 }, 'kontrol adımında firmada hurda yazılan 3 gelmez');
  });

  test('K21: son fason adımda katılacak kol bir kez sayılır; K15 eki: ayrı ilerleyen partiler kendi satırındadır', async () => {
    const a = await firmaAc();
    const e = await emirAc(['m', 'm', 'f'], a);
    await kullanan(14);
    const kol = await bol(e.id, 1, 4, 30);
    assert.deepEqual(await satir(), { serbest: 0, net: 4, fasondan: 10 });
    // Kolun ilk adımını plan makineye koyar.
    await o().sahip.sorgu('UPDATE uretim_emirleri_is_emri SET makine_id = m.id, istasyon_id = m.istasyon_id FROM makine m WHERE m.id = $2 AND uretim_emri_id = $1 AND sira = 1', [kol, e.makine]);
    await o().sahip.sorgu('UPDATE uretim_emri SET istasyon_id = m.istasyon_id FROM makine m WHERE m.id = $2 AND uretim_emri.id = $1', [kol, e.makine]);
    await ilkAdim({ id: kol, makine: e.makine }, 4);
    assert.deepEqual(await satir(), { serbest: 4, net: 4, fasondan: 6 }, 'kolun ürettiği istasyonda');
    assert.equal((await terminal(kol, 'baslat')).durum, 200);
    assert.equal((await terminal(kol, 'sayim', { tur: 'saglam', adet: 4 })).durum, 200);
    await ilkParcaOnay(kol);
    assert.equal((await terminal(kol, 'bitir', { saglamAdet: 4 })).durum, 200);
    assert.equal((await o().sahip.tek<{ ana: number }>('SELECT birlestigi_emir_id AS ana FROM uretim_emri WHERE id = $1', [kol]))!.ana, e.id);
    assert.deepEqual(await satir(), { serbest: 4, net: 4, fasondan: 6 }, 'kol ana emre katıldı');
    urunNo = await kart('yarimamul');
    const kapanan = await emirAc(['m', 'm', 'f'], a);
    await kullanan(14);
    await bol(kapanan.id, 1, 4, 30);
    await o().sahip.sorgu("UPDATE uretim_emri SET durum = 'iptal', iptal = now() WHERE id = $1", [kapanan.id]);
    assert.deepEqual(await satir(), { serbest: 0, net: 14, fasondan: 0 }, 'kapanan ana emrin fasonu kalmaz; kol içeride biter, günü sorulur');
    urunNo = await kart('yarimamul');
    const ayri = await emirAc(['m', 'm', 'f'], a);
    await kullanan(14);
    const { surum } = (await o().sahip.tek<{ surum: number }>('SELECT surum FROM uretim_emri WHERE id = $1', [ayri.id]))!;
    const d = await istek('planlama_proje', 'POST', `/adimli-emirler/${String(ayri.id)}/partilere-dagit`, { surum, partiler: [{ adet: 6 }, { adet: 4 }] });
    assert.equal(d.durum, 200, JSON.stringify(d.govde));
    assert.deepEqual(await satir(), { serbest: 0, net: 4, fasondan: 10 }, '6 ve 4');
  });

  test('K15: ana emrin son adımı içerideyse fasona ayrılan kol günü sorulmadan düşmez', async () => {
    const a = await firmaAc();
    await kullanan(10);
    const e = await emirAc(['m', 'f', 'm'], a);
    const kol = await bol(e.id, 2, 4, 30);
    await o().sahip.sorgu("UPDATE uretim_emri SET teslim = '2099-03-01' WHERE id = $1", [kol]);
    const l = (await o().vt.tx((db) => uretimArzlariOku(db, [urunNo], []))).get(urunNo)!;
    assert.deepEqual(l.map((x) => [x.emirId, x.tarih, x.miktar, x.fasondan === true]), [[e.id, '2099-01-20', 6, false], [kol, '2099-01-20', 4, false]]);
    assert.deepEqual(await satir(), { serbest: 0, net: 10, fasondan: 0 });
  });

  test('K22: rework koluna ayrılan parça ana emirde değil kendi satırında sayılır; toplam 10', async () => {
    const a = await firmaAc();
    const e = await emirAc(['m', 'f'], a);
    assert.equal((await terminal(e.id, 'baslat')).durum, 200);
    const h = await istek<{ kayitId: number }>('operator', 'POST', `/uretim-emirleri/${String(e.id)}/hatali`, { hurdaNedeniKodu: 'FC-TK', adet: 4, isEmriId: e.adimlar[0] });
    assert.equal(h.durum, 200, JSON.stringify(h.govde));
    assert.equal(await kalan(), 10, 'karar bekleyen kol');
    const k = await istek('kalite', 'POST', `/kalite-merkezi/hatali/${String(h.govde.kayitId)}/karar`,
      { karar: 'rework', not: 'ORN karar', ncrKimlik: `ncr-fc-${String(e.id)}`, ncrNo: `NCR-FC-${String(e.id)}`, ciddiyet: 'Minör' });
    assert.equal(k.durum, 200, JSON.stringify(k.govde));
    assert.equal(await kalan(), 10, 'rework kolu');
    const kol = (await o().sahip.tek<{ id: number; ist: number }>('SELECT id, istasyon_id AS ist FROM uretim_emri WHERE ust_emir_id = $1', [e.id]))!;
    await hurdaYaz((await o().sahip.tek<{ id: number }>("SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND durum <> 'iptal' ORDER BY sira DESC LIMIT 1", [kol.id]))!.id, 1);
    assert.equal(await kalan(), 9, 'kolun son adımındaki hurda');
  });

  async function hizmetSiparisi(firmaId: number): Promise<{ siparisSatirId: number; kutu: number }> {
    sayac += 1;
    const sh = o().sahip;
    const hizmet = (await sh.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id, hizmet_yonu)
       VALUES ($1, 'hizmet', 'FC-DNM-', $2, 'aktif', $3, $4, $4, 'alinan') RETURNING no`,
      [`fc-dnm-h${sayac}`, 100 + sayac, JSON.stringify({ id: `fc-dnm-h${sayac}`, com: { ad: 'Deneme kaplama' } }), yoneticiId]))!.no;
    const [t, kl, tk, katalog] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    await sh.sorgu("INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum) VALUES ($1, 2099, $2, 'Deneme talep', $3, $3, 'siparis_verildi')", [t, 96000 + sayac, yoneticiId]);
    await sh.sorgu("INSERT INTO satin_alma_katalog (id, malzeme_no) VALUES ($1, $2)", [katalog, hizmet]);
    await sh.sorgu("INSERT INTO satin_alma_talep_kalemi (talep_id, id, sira, ad, katalog_id) VALUES ($1, $2, 1, 'Deneme kalem', $3)", [t, kl, katalog]);
    await sh.sorgu("INSERT INTO satin_alma_teklif (talep_id, id, para_birimi, teklif_tarihi) VALUES ($1, $2, 'TRY', current_date)", [t, tk]);
    await sh.sorgu("INSERT INTO satin_alma_karar (talep_id, mod, karar_tarihi) VALUES ($1, 'bolunmus', current_date)", [t]);
    await sh.sorgu('INSERT INTO satin_alma_siparis (talep_id, teklif_id) VALUES ($1, $2)', [t, tk]);
    const siparisSatirId = (await sh.tek<{ id: number }>("INSERT INTO satin_alma_siparis_satiri (talep_id, teklif_id, kalem_id, miktar, birim) VALUES ($1, $2, $3, 10, 'adet') RETURNING id", [t, tk, kl]))!.id;
    const kutu = (await sh.tek<{ id: number }>("SELECT id FROM stok_konum WHERE tur = 'fason' AND firma_id = $1", [firmaId]))?.id ?? (await sh.tek<{ id: number }>(
      "INSERT INTO stok_konum (depo_id, kod, tur, firma_id) SELECT id, $1, 'fason', $2 FROM stok_depo WHERE kod = 'ANA' RETURNING id", [`FSN-${String(firmaId)}`, firmaId]))!.id;
    return { siparisSatirId, kutu };
  }
});
