import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, describe, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { testVeritabaniKur } from '#cekirdek/test-vt.ts';
import type { TestVeritabani } from '#cekirdek/test-vt.ts';
import { uygulamaKur } from '#cekirdek/uygulama.ts';
import { UygulamaHatasi } from '#cekirdek/hata.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import { ISTEK_KIMLIGI_BASLIGI } from '#paylasilan/istek-kimligi.ts';
import type { FasonIsleriCevabi } from '#paylasilan/sozlesme/stok.ts';
import { sayimGovdesi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { denetimYaz } from '../denetim/disari.ts';
import { tekrarDeposu } from '../istek-kimligi/disari.ts';
import { kullaniciYukle, rolAl, rolAta, yoneticiOlustur } from '../kisiler/disari.ts';
import { kimlikCozucu } from '../oturum/disari.ts';
import { emirBaslat, emirBitir, emirSayim, fasonDonusuKaydet, fasonGkkKarariniIsle, kararliSayimiSonuclandir, testAcilisKontrolModeli, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import type { IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import { konumAyrintisi, partiKaliteDurumuYap, sayimFarkiOnayla, sayimFarklari, sayimYap, uretimGirisi } from './servis.ts';
import { DOGRUDAN_SEVK_GKK, fasonRedDondu } from './kurallar.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';

const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T }

// 4477 D2c (Test T13-T25): 'karantina' emirde fason dönüşü rotada GKK adımı olmadan karantinaya girer; sonraki adıma yalnız serbest ve
// şartlı karar girer; fason adımı son kararla kendiliğinden biter. "Yalnız adet ve hasar" seçili fason serbest girer, doğrudan sevk sürer.
describe('stok fason dönüşü karantina modelinde (4477 D2c; gerçek PostgreSQL)', () => {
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
    ortam = await testVeritabaniKur('stok_fason_karantina');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    denemeProjeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('STOK.FKR', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    for (const [ad, rol] of [['planlama_proje', 'planlama_proje'], ['operator', 'operator'], ['depo', 'depo'], ['kalite', 'kalite'], ['kalite2', 'kalite']] as const) await kisiEkle(ad, rol);
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('FKR-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    gkkTipi = (await ortam.sahip.tek<{ id: number }>("SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'GKK' AND grup = 'KAL'"))!.id;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('SK-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    urunNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('sk-dnm-1', 'mamul', 'SK-DNM-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'sk-dnm-1', com: { ad: 'Deneme mamul' } }), yoneticiId],
    ))!.no;
    await ortam.sahip.sorgu("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'KRN-FKR', 'karantina' FROM stok_depo WHERE kod = 'ANA' AND NOT EXISTS (SELECT 1 FROM stok_konum WHERE tur = 'karantina')");
    await malKabulAlaniCiz(ortam.vt);
  });
  after(async () => { await ortam?.kaldir(); });

  // Emir 'karantina' modelinde açılır; ilk iç adım 10 sağlamla biter, ürün istasyona girer. Şablon: m iç, f fason (dönüşte kontrol boş = GKK),
  // h fason (Yalnız adet ve hasar), g rotadaki dış GKK adımı.
  async function emir(sablon: ('m' | 'f' | 'h' | 'g')[], firmalar: number[]): Promise<{ id: number; adimlar: number[] }> {
    const m1 = await makineKur();
    let fi = 0;
    const adimlar: IsEmriGirdisi[] = [];
    for (const [i, t] of sablon.entries()) {
      if (t === 'g') adimlar.push(disKontrol(i + 1));
      else if (t === 'f') adimlar.push({ ...adim(i + 1, { tur: 'fason', id: firmalar[fi++]! }), kontrolBeklemeGun: 2 });
      else if (t === 'h') adimlar.push({ ...adim(i + 1, { tur: 'fason', id: firmalar[fi++]! }), donusKontrolu: 'adet_hasar' });
      else adimlar.push(adim(i + 1, { tur: 'makine', id: i === 0 ? m1 : await makineKur() }));
    }
    const { uretimEmriId: id, isEmriIdleri } = await o().vt.tx(async (db) => uretimEmriAc(db, kullanici('planlama_proje'), {
      projeId: denemeProjeId, malzemeNo: urunNo, adet: 10, teslim: null, kaynakRotaRevizyonId: await revizyon(urunNo), isEmirleri: adimlar,
    }));
    assert.equal((await terminal(id, 'baslat')).durum, 200);
    assert.equal((await terminal(id, 'sayim', { tur: 'saglam', adet: 10 })).durum, 200);
    await ilkParcaOnay(id);
    assert.equal((await terminal(id, 'bitir', {})).durum, 200);
    const konum = (await o().sahip.tek<{ id: number }>('SELECT k.id FROM stok_konum k JOIN makine m ON m.istasyon_id = k.istasyon_id WHERE m.id = $1', [m1]))!.id;
    await o().vt.tx((db) => uretimGirisi(db, yoneticiId, { uretimEmriId: id, malzemeId: urunNo, miktar: '10', konumId: konum }));
    return { id, adimlar: isEmriIdleri };
  }
  const firmaAc = async () => (await fasonFirmaKur(false)).firmaId;
  const bakiye = async (kosul: string, deger: string | number, emirId: number, kalite?: string): Promise<number> => Number((await o().sahip.tek<{ m: string }>(
    `SELECT COALESCE(sum(b.miktar), 0)::text AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id JOIN stok_parti p ON p.id = b.parti_id
      WHERE ${kosul} = $1 AND p.uretim_emri_id = $2 AND ($3::text IS NULL OR b.kalite_durumu::text = $3)`, [deger, emirId, kalite ?? null]))!.m);
  const kabul = (firmaId: number, isEmriId: number, adet: number, dogrudanSevk?: boolean) => hizmetSiparisi(firmaId).then((sip) =>
    istek<{ mesaj?: string }>('depo', 'POST', '/stok/mal-kabul', {
      tur: 'satin_alma', satirlar: [{ malzemeId: urunNo, miktar: String(adet), siparisSatirId: sip.siparisSatirId, fasonIsi: { isEmriId, ...(dogrudanSevk === undefined ? {} : { dogrudanSevk }) } }],
    }));
  const isListesi = async (isEmriId: number) => (await istek<FasonIsleriCevabi>('depo', 'GET', `/stok/fason-isleri?isEmriId=${String(isEmriId)}`)).govde.isler;
  const karar = (isEmriId: number, g: { serbest?: number; sartli?: number; red?: number }, kisi = 'kalite') =>
    istek<{ bekleyenAdet?: number; adimKapandi?: boolean; mesaj?: string }>(kisi, 'POST', `/kalite-merkezi/giris/fason/${String(isEmriId)}/karar`, g);
  const tamamla = (id: number, isEmriId: number) => istek<{ mesaj?: string }>('depo', 'POST', `/adimli-emirler/${String(id)}/is-emirleri/${String(isEmriId)}/fason-tamamla`);
  const satir = async (isEmriId: number) => (await o().sahip.tek<{ durum: string; saglam: number | null; kabul: number | null }>(
    'SELECT durum, saglam_adet AS saglam, gkk_kabul_adet AS kabul FROM uretim_emirleri_is_emri WHERE id = $1', [isEmriId]))!;
  const eksikler = async (id: number) => (await istek<{ emir: { isEmirleri: { eksik?: number | null }[] } }>('planlama_proje', 'GET', `/adimli-emirler/${String(id)}`))
    .govde.emir.isEmirleri.map((x) => x.eksik ?? null);

  before(() => { testAcilisKontrolModeli('karantina'); });

  test('T13-T17: 10 dönüş karantinaya girer; 7 kabul 1 red: ardıla 7 girer, 2 bekler; elle tamamlama 409; son kararla fason kendiliğinden biter', async () => {
    const a = await firmaAc();
    const e = await emir(['m', 'f', 'm'], [a]);
    assert.equal((await o().sahip.tek<{ m: string }>('SELECT kontrol_modeli AS m FROM uretim_emri WHERE id = $1', [e.id]))!.m, 'karantina');
    assert.equal((await gidis(e.id, e.adimlar[1]!, 10)).durum, 200);
    assert.deepEqual((await isListesi(e.adimlar[1]!)).map((x) => [x.kontrolModeli, x.donusYolu, x.dogrudanSevkFirmasi]), [['karantina', 'gkk', null]]);
    assert.equal((await kabul(a, e.adimlar[1]!, 10)).durum, 200);
    assert.deepEqual([await bakiye('k.tur', 'karantina', e.id, 'karar_bekliyor'), await bakiye('k.kod', 'KABUL', e.id)], [10, 0], 'dönüşün hepsi karantinada');
    assert.equal((await eksikler(e.id))[2], 0, 'karardan önce ardıla parça girmez');
    const k1 = await karar(e.adimlar[1]!, { serbest: 6, sartli: 1, red: 1 });
    assert.equal(k1.durum, 200, JSON.stringify(k1.govde));
    assert.deepEqual([k1.govde.bekleyenAdet, k1.govde.adimKapandi], [2, false]);
    assert.deepEqual(await satir(e.adimlar[1]!), { durum: 'calisiyor', saglam: null, kabul: 7 });
    assert.equal((await eksikler(e.id))[2], 7, 'ardıla yalnız serbest ve şartlı girer');
    // D2d: emir sayfasının özeti emri okuyan rolle okunur; adım satırı karantinada olduğunu söyler.
    const oz = await istek<{ bekleyenAdet: number; serbest: number; sartli: number; red: number; son: { kisiAd: string | null } | null }>(
      'planlama_proje', 'GET', `/kalite-merkezi/giris/fason/${String(e.adimlar[1]!)}/ozet`);
    assert.equal(oz.durum, 200, JSON.stringify(oz.govde));
    assert.deepEqual([oz.govde.bekleyenAdet, oz.govde.serbest, oz.govde.sartli, oz.govde.red, oz.govde.son?.kisiAd], [2, 6, 1, 1, 'Deneme kalite']);
    const ayr = await istek<{ emir: { isEmirleri: { karantinaGkk?: boolean }[] } }>('planlama_proje', 'GET', `/adimli-emirler/${String(e.id)}`);
    assert.deepEqual(ayr.govde.emir.isEmirleri.map((x) => x.karantinaGkk), [false, true, false]);
    const t = await tamamla(e.id, e.adimlar[1]!);
    assert.equal(t.durum, 409, JSON.stringify(t.govde));
    assert.match(t.govde.mesaj ?? '', /^Dönüş GKK'da: 2 adet/);
    assert.equal((await satir(e.adimlar[1]!)).durum, 'calisiyor', 'reddedilen tamamlama hiçbir şey yazmaz');
    const k2 = await karar(e.adimlar[1]!, { serbest: 2 });
    assert.deepEqual([k2.durum, k2.govde.bekleyenAdet, k2.govde.adimKapandi], [200, 0, true], JSON.stringify(k2.govde));
    assert.deepEqual(await satir(e.adimlar[1]!), { durum: 'tamam', saglam: 9, kabul: 9 });
    assert.equal((await eksikler(e.id))[2], 9);
    // Risk U2: bitmiş adımda kabulü düşüren yazım reddedilir; aynı kabul yeniden işlenince bir şey değişmez; dönen sağlamı aşan kabul reddedilir.
    await assert.rejects(o().vt.tx((db) => fasonGkkKarariniIsle(db, yoneticiId, e.adimlar[1]!, { saglamToplam: 8, bekleyen: 0 })), /Fason adımı kararla bitti/);
    await o().vt.tx((db) => fasonGkkKarariniIsle(db, yoneticiId, e.adimlar[1]!, { saglamToplam: 9, bekleyen: 0 }));
    await assert.rejects(o().vt.tx((db) => fasonGkkKarariniIsle(db, yoneticiId, e.adimlar[1]!, { saglamToplam: 11, bekleyen: 0 })), /aşıyor/);
    assert.deepEqual(await satir(e.adimlar[1]!), { durum: 'tamam', saglam: 9, kabul: 9 });
  });

  test('4997 K27: kontrol bekleyen dönüş karantinada eksik sayılınca kalan kadar karar verilir; fazla sayılan parça emrin sağlamına girmez', async () => {
    const a = await firmaAc();
    for (const [sayilan, girer] of [['9', 9], ['11', 10]] as const) {
      const e = await emir(['m', 'f', 'm'], [a]);
      const fason = e.adimlar[1]!;
      assert.equal((await gidis(e.id, fason, 10)).durum, 200);
      assert.equal((await kabul(a, fason, 10)).durum, 200);
      await o().vt.tx(async (db) => {
        const konumId = (await db.tek<{ id: number }>("SELECT id FROM stok_konum WHERE tur = 'karantina' LIMIT 1"))!.id;
        const partiId = (await db.tek<{ id: number }>('SELECT id FROM stok_parti WHERE uretim_emri_id = $1', [e.id]))!.id;
        const g = await konumAyrintisi(db, konumId);
        const l = g.bakiyeler.filter((b) => b.malzemeId === urunNo && b.partiId === partiId && Number(b.miktar) > 0);
        assert.deepEqual(l.map((b) => [b.kaliteDurumu, b.miktar]), [['karar_bekliyor', '10.000']]);
        await sayimYap(db, kullanici('depo'), { konumId, okunanHareketId: g.sonHareketId, satirlar: l.map((b) => ({
          malzemeId: b.malzemeId, partiId, statuId: b.statuId, kaliteDurumu: 'karar_bekliyor' as const, sayilanMiktar: sayilan, beklenenMiktar: b.miktar })) });
        const f = (await sayimFarklari(db)).farklar.find((x) => x.partiId === partiId && x.durum === 'bekliyor')!;
        await sayimFarkiOnayla(db, yoneticiId, f.id, { surum: f.surum });
      });
      assert.equal(await bakiye('k.tur', 'karantina', e.id, 'karar_bekliyor'), Number(sayilan));
      const cok = await karar(fason, { serbest: girer + 1 });
      assert.equal(cok.durum >= 400, true, `${sayilan} sayıldı, ${String(girer + 1)} için karar verilmez: ${JSON.stringify(cok.govde)}`);
      const k = await karar(fason, { serbest: girer });
      assert.equal(k.durum, 200, JSON.stringify(k.govde));
      assert.equal((await satir(fason)).kabul, girer);
      assert.equal((await eksikler(e.id))[2], girer);
    }
  });

  // Test K16, K17: kısmi dönüşte (8/10) kararlar bitince fason kendiliğinden bitmez (2 adet dönmedi); kalan hurda yazılınca elle tamamlama
  // sağlama kabulü yazar (dönen sağlam 8 değil). Özetteki son karar en son kararı verendir.
  test('4477: kısmi dönüş, iki kişinin kararı (6 kabul 2 red), 2 fasoncuda hurda: özet son kararı gösterir; elle tamamlamada sağlam kabul adedidir', async () => {
    const a = await firmaAc();
    const e = await emir(['m', 'f', 'm'], [a]);
    assert.equal((await gidis(e.id, e.adimlar[1]!, 10)).durum, 200);
    assert.equal((await kabul(a, e.adimlar[1]!, 8)).durum, 200);
    const k1 = await karar(e.adimlar[1]!, { serbest: 4, red: 2 });
    assert.equal(k1.durum, 200, JSON.stringify(k1.govde));
    const k2 = await karar(e.adimlar[1]!, { serbest: 1, sartli: 1 }, 'kalite2');
    assert.deepEqual([k2.durum, k2.govde.bekleyenAdet, k2.govde.adimKapandi], [200, 0, false], JSON.stringify(k2.govde));
    // 4923: telafi hesabı kararı bekletmeden görür; GKK reddi ile fasoncudaki hurda ayrı parçadır, ikisi de bir kez sayılır.
    const telafi = async () => {
      const { govde: g } = await istek<{ hurda: number; red: number; onerilen: number }>('planlama_proje', 'GET', `/adimli-emirler/${String(e.id)}/telafi`);
      return [g.hurda, g.red, g.onerilen];
    };
    assert.deepEqual(await telafi(), [0, 2, 2]);
    const oz = await istek<{ serbest: number; sartli: number; red: number; son: { kisiAd: string | null } | null }>(
      'planlama_proje', 'GET', `/kalite-merkezi/giris/fason/${String(e.adimlar[1]!)}/ozet`);
    assert.deepEqual([oz.govde.serbest, oz.govde.sartli, oz.govde.red, oz.govde.son?.kisiAd], [5, 1, 2, 'Deneme kalite2']);
    // Dönmeyen 2 adet fasoncuda hurda yazılır (stoksuz dönüş); sonra adım elle tamamlanır.
    await o().vt.tx((db) => fasonDonusuKaydet(db, yoneticiId, e.id, e.adimlar[1]!, 0, 2));
    assert.deepEqual(await telafi(), [2, 2, 4]);
    const t = await tamamla(e.id, e.adimlar[1]!);
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
    assert.deepEqual(await satir(e.adimlar[1]!), { durum: 'tamam', saglam: 6, kabul: 6 });
    assert.equal((await eksikler(e.id))[2], 6);
  });

  test('T18-T20: GKK fasonunun ardındaki fasona gidiş kabulle sınırlı, doğrudan sevk 409; adet ve hasar fasonu serbest girer, doğrudan sevk sürer', async () => {
    const [a, b, c] = [await firmaAc(), await firmaAc(), await firmaAc()];
    const e = await emir(['m', 'f', 'h', 'f', 'm'], [a, b, c]);
    assert.equal((await gidis(e.id, e.adimlar[1]!, 10)).durum, 200);
    const red = await kabul(a, e.adimlar[1]!, 10, true);
    assert.deepEqual([red.durum, red.govde.mesaj], [409, DOGRUDAN_SEVK_GKK], 'GKK fasonundan sonraki firmaya doğrudan gidilmez');
    assert.equal((await kabul(a, e.adimlar[1]!, 10)).durum, 200);
    assert.equal((await gidis(e.id, e.adimlar[2]!, 1)).durum, 409, 'karardan önce sonraki fasona gidilmez');
    assert.equal((await karar(e.adimlar[1]!, { serbest: 4, red: 1 })).durum, 200);
    assert.equal((await gidis(e.id, e.adimlar[2]!, 5)).durum, 409, 'kabulü aşan gidiş');
    assert.equal((await gidis(e.id, e.adimlar[2]!, 4)).durum, 200);
    // Yalnız adet ve hasar: dönüş kabule serbest; sonraki fasona doğrudan sevk bugünkü gibi.
    assert.deepEqual((await isListesi(e.adimlar[2]!)).map((x) => x.donusYolu), ['adet-hasar']);
    const d = await kabul(b, e.adimlar[2]!, 4, true);
    assert.equal(d.durum, 200, JSON.stringify(d.govde));
    assert.deepEqual([await bakiye('k.kod', 'KABUL', e.id), await bakiye('k.tur', 'karantina', e.id, 'karar_bekliyor')], [0, 5]);
    assert.deepEqual(await satir(e.adimlar[2]!), { durum: 'calisiyor', saglam: null, kabul: null }, 'adet ve hasar fasonu kabul yazmaz');
  });

  test('4825 T11: doğrudan sevkli dönüşte red parça sonraki firmaya gitmez, karantinaya girer; sonraki adıma yalnız sağlam sayılır', async () => {
    const [b, c] = [await firmaAc(), await firmaAc()];
    const kur = async (red: string) => {
      const e = await emir(['m', 'h', 'f', 'm'], [b, c]);
      assert.equal((await gidis(e.id, e.adimlar[1]!, 10)).durum, 200);
      const parti = (await o().sahip.tek<{ id: number }>('SELECT id FROM stok_parti WHERE uretim_emri_id = $1', [e.id]))!.id;
      await o().vt.tx((db) => partiKaliteDurumuYap(db, yoneticiId, { partiId: parti, hedef: 'red', aciklama: 'ORN karar', enCok: red }));
      return e;
    };
    const e = await kur('3');
    const d = await kabul(b, e.adimlar[1]!, 10, true);
    assert.deepEqual([d.durum, (d.govde as { uyarilar?: string[] }).uyarilar], [200, [fasonRedDondu(3, true)]], JSON.stringify(d.govde));
    assert.match(fasonRedDondu(3, true), /3 adedi red: karantinaya red girdi, sonraki firmaya gitmedi/);
    assert.deepEqual([await bakiye('k.firma_id', b, e.id), await bakiye('k.firma_id', c, e.id, 'serbest'), await bakiye('k.tur', 'karantina', e.id, 'red'), await bakiye('k.kod', 'KABUL', e.id)], [0, 7, 3, 0]);
    assert.equal((await satir(e.adimlar[1]!)).kabul, 7);
    assert.equal((await tamamla(e.id, e.adimlar[1]!)).durum, 200);
    assert.deepEqual([(await satir(e.adimlar[1]!)).saglam, (await gidis(e.id, e.adimlar[2]!, 1)).durum], [7, 409], 'sonraki firmaya giden 7 adedi doğrudan sevk yazmıştır');
    // Hepsi red dönerse sevk yazılmaz, dönüş yazılır.
    const h = await kur('10');
    const r = await kabul(b, h.adimlar[1]!, 10, true);
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    assert.deepEqual([await bakiye('k.firma_id', c, h.id), await bakiye('k.tur', 'karantina', h.id, 'red'), (await satir(h.adimlar[1]!)).kabul], [0, 10, 0]);
  });

  test('T21: rotada dış GKK adımı olan fasonda yol dış adımdandır; fason satırına kabul yazılmaz', async () => {
    const a = await firmaAc();
    const e = await emir(['m', 'f', 'g', 'm'], [a]);
    assert.equal((await gidis(e.id, e.adimlar[1]!, 10)).durum, 200);
    assert.equal((await kabul(a, e.adimlar[1]!, 10)).durum, 200);
    assert.equal(await bakiye('k.tur', 'karantina', e.id, 'karar_bekliyor'), 10);
    assert.equal((await karar(e.adimlar[1]!, { serbest: 10 })).durum, 200);
    assert.equal((await satir(e.adimlar[1]!)).kabul, null);
  });

  test("T22: eski ve 'rota' emirde davranış değişmez (dönüşte kontrol okunmaz)", async () => {
    const a = await firmaAc();
    testAcilisKontrolModeli('rota');
    const r = await emir(['m', 'f', 'm'], [a]).finally(() => testAcilisKontrolModeli('karantina'));
    assert.equal((await gidis(r.id, r.adimlar[1]!, 10)).durum, 200);
    assert.deepEqual((await isListesi(r.adimlar[1]!)).map((x) => [x.kontrolModeli, x.donusYolu]), [['rota', 'adet-hasar']]);
    assert.equal((await kabul(a, r.adimlar[1]!, 10)).durum, 200);
    assert.equal(await bakiye('k.kod', 'KABUL', r.id, 'serbest'), 10);
    assert.equal((await tamamla(r.id, r.adimlar[1]!)).durum, 200);
    assert.deepEqual(await satir(r.adimlar[1]!), { durum: 'tamam', saglam: 10, kabul: null });
  });

  // 4657 (kullanıcı kararı 21.12): OP10 sürerken sayılmış sağlam fasona gider; GKK kabulü öncül bitmeden ve gönderilebilir kalmışken adımı
  // kapatmaz. Kabul 3 ve Risk k3 (öncül aynı sağlamla bitince elle tamamlama açılır). Test T4.
  async function surenEmir(firmaId: number, saglam: number): Promise<{ id: number; adimlar: number[]; konum: number }> {
    const m1 = await makineKur();
    const m3 = await makineKur();
    const { uretimEmriId: id, isEmriIdleri } = await o().vt.tx(async (db) => uretimEmriAc(db, kullanici('planlama_proje'), {
      projeId: denemeProjeId, malzemeNo: urunNo, adet: 10, teslim: null, kaynakRotaRevizyonId: await revizyon(urunNo),
      isEmirleri: [adim(1, { tur: 'makine', id: m1 }), { ...adim(2, { tur: 'fason', id: firmaId }), kontrolBeklemeGun: 2 }, adim(3, { tur: 'makine', id: m3 })],
    }));
    assert.equal((await terminal(id, 'baslat')).durum, 200);
    assert.equal((await terminal(id, 'sayim', { tur: 'saglam', adet: saglam })).durum, 200);
    await ilkParcaOnay(id);
    const konum = (await o().sahip.tek<{ id: number }>('SELECT k.id FROM stok_konum k JOIN makine m ON m.istasyon_id = k.istasyon_id WHERE m.id = $1', [m1]))!.id;
    await o().vt.tx((db) => uretimGirisi(db, yoneticiId, { uretimEmriId: id, malzemeId: urunNo, miktar: String(saglam), konumId: konum }));
    return { id, adimlar: isEmriIdleri, konum };
  }

  test('4657 kabul 3: OP10 sürerken 5 gider; ilk 5 kabulde adım açık; OP10 biter, kalan 5 gider; ikinci 5 kabulde kendiliğinden biter', async () => {
    const a = await firmaAc();
    const e = await surenEmir(a, 5);
    assert.equal((await gidis(e.id, e.adimlar[1]!, 6)).durum, 409, '6 reddedilir');
    assert.equal((await gidis(e.id, e.adimlar[1]!, 5)).durum, 200);
    assert.equal((await kabul(a, e.adimlar[1]!, 5)).durum, 200);
    const k1 = await karar(e.adimlar[1]!, { serbest: 5 });
    assert.deepEqual([k1.durum, k1.govde.bekleyenAdet, k1.govde.adimKapandi], [200, 0, false], JSON.stringify(k1.govde));
    assert.deepEqual(await satir(e.adimlar[1]!), { durum: 'calisiyor', saglam: null, kabul: 5 });
    assert.equal((await terminal(e.id, 'bitir', { saglamAdet: 10 })).durum, 200);
    await o().vt.tx((db) => uretimGirisi(db, yoneticiId, { uretimEmriId: e.id, malzemeId: urunNo, miktar: '5', konumId: e.konum }));
    const t = await tamamla(e.id, e.adimlar[1]!);
    assert.deepEqual([t.durum, t.govde.mesaj], [409, 'Fasona gönderilecek 5 parça var; hepsi gidip dönmeden fason adımı tamamlanmaz.'], 'kabul 4');
    assert.equal((await gidis(e.id, e.adimlar[1]!, 5)).durum, 200);
    assert.equal((await kabul(a, e.adimlar[1]!, 5)).durum, 200);
    const k2 = await karar(e.adimlar[1]!, { serbest: 5 });
    assert.deepEqual([k2.durum, k2.govde.bekleyenAdet, k2.govde.adimKapandi], [200, 0, true], JSON.stringify(k2.govde));
    assert.deepEqual(await satir(e.adimlar[1]!), { durum: 'tamam', saglam: 10, kabul: 10 });
  });

  test('4657 Risk k3: gönderilenin hepsi kabul edildikten sonra öncül aynı sağlamla biterse adım elle tamamlanır', async () => {
    const a = await firmaAc();
    const e = await surenEmir(a, 5);
    assert.equal((await gidis(e.id, e.adimlar[1]!, 5)).durum, 200);
    assert.equal((await kabul(a, e.adimlar[1]!, 5)).durum, 200);
    assert.equal((await karar(e.adimlar[1]!, { serbest: 5 })).govde.adimKapandi, false);
    const once = await tamamla(e.id, e.adimlar[1]!);
    assert.deepEqual([once.durum, once.govde.mesaj], [409, 'Önceki adım bitmeden fason adımı tamamlanmaz; kalan parça da fasona gidecek.']);
    assert.equal((await terminal(e.id, 'bitir', { saglamAdet: 5 })).durum, 200);
    const t = await tamamla(e.id, e.adimlar[1]!);
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
    assert.deepEqual(await satir(e.adimlar[1]!), { durum: 'tamam', saglam: 5, kabul: 5 });
  });

  async function hizmetSiparisi(firmaId: number): Promise<{ siparisSatirId: number; kutu: number }> {
    sayac += 1;
    const sh = o().sahip;
    const hizmet = (await sh.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id, hizmet_yonu)
       VALUES ($1, 'hizmet', 'SK-DNM-', $2, 'aktif', $3, $4, $4, 'alinan') RETURNING no`,
      [`sk-dnm-h${sayac}`, 100 + sayac, JSON.stringify({ id: `sk-dnm-h${sayac}`, com: { ad: 'Deneme kaplama' } }), yoneticiId]))!.no;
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
