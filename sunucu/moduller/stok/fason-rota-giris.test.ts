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
import { emirBaslat, emirBitir, emirSayim, kararliSayimiSonuclandir, testAcilisKontrolModeli, uretimEmriAc } from '../uretim-emirleri/disari.ts';
import type { IsEmriGirdisi } from '../uretim-emirleri/disari.ts';
import { adimCiktisiCozucusuKaydet, adimStatusuCozucusuKaydet, cikisYap, geriAl, tersCevir, uretimGirisi } from './servis.ts';
import { DOGRUDAN_SEVK_EKSIK, DOGRUDAN_SEVK_GERI_ALMA, DOGRUDAN_SEVK_GKK, DOGRUDAN_SEVK_HEDEF_YOK } from './kurallar.ts';
import { malKabulAlaniCiz } from '../../test-ortak.ts';

const PAROLA = 'dogru-parola-1';
interface Cevap<T = unknown> { durum: number; govde: T }

// 4298 D4b: 'rota' kontrol modelli emirde fason dönüşü her zaman TMI girişidir (ardılında GKK yoksa kabule serbest, varsa karantinaya karar
// bekliyor); sonraki fasona gidiş parçayı emrin kabuldeki net girişinden alır (Risk k1); firmadan firmaya doğrudan sevk giriş ve çıkışı tek
// komutta yazar (madde 9); son adım kabuldeki dönüşü bir kez alır (madde 10).
describe('stok fason dönüşü yeni kontrol modelinde (4298 D4b; gerçek PostgreSQL)', () => {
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

  // 4477: dosya 4298 'rota' modelini sınar (yeni emir varsayılanı artık 'karantina'; o model stok/fason-karantina.test.ts'te).
  before(() => { testAcilisKontrolModeli('rota'); });
  before(async () => {
    ortam = await testVeritabaniKur('stok_fason_rota_giris');
    // 4477: "diğer" girişte GKK kartı karantinaya girer; bu dosya GKK'yı sınamaz, açtığı kartlar GKK'sız olsun.
    await ortam.sahip.sorgu('ALTER TABLE malzeme_katalog_karti ALTER COLUMN gkk_gerekli SET DEFAULT false');
    app = await uygulamaKur({ vt: ortam.vt, ayar: ortam.ayar, kimlik: kimlikCozucu(ortam.vt), denetle: denetimYaz, tekrar: tekrarDeposu });
    yoneticiId = await ortam.vt.tx((db) => yoneticiOlustur(db, { ad: 'Deneme Yönetici', kullaniciAdi: 'yonetici', parola: PAROLA }));
    denemeProjeId = (await ortam.sahip.tek<{ id: number }>(
      "INSERT INTO projeler_proje (kod, ad, olusturan_id) VALUES ('STOK.FRG', 'Deneme proje', $1) RETURNING id", [yoneticiId]))!.id;
    for (const [ad, rol] of [['planlama_proje', 'planlama_proje'], ['operator', 'operator'], ['depo', 'depo'], ['kalite', 'kalite']] as const) await kisiEkle(ad, rol);
    tipId = (await ortam.sahip.tek<{ id: number }>("INSERT INTO istasyonlar_operasyon_tipi (kod, ad, grup) VALUES ('FRG-T', 'Deneme tipi', 'TAL') RETURNING id"))!.id;
    gkkTipi = (await ortam.sahip.tek<{ id: number }>("SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'GKK' AND grup = 'KAL'"))!.id;
    await ortam.sahip.sorgu("INSERT INTO malzeme_katalog_kod_sirasi (onek, son_sira) VALUES ('SF-DNM-', 0) ON CONFLICT (onek) DO NOTHING");
    urunNo = (await ortam.sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('sf-dnm-1', 'mamul', 'SF-DNM-', 1, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'sf-dnm-1', com: { ad: 'Deneme mamul' } }), yoneticiId],
    ))!.no;
    await ortam.sahip.sorgu("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'KRN-FRG', 'karantina' FROM stok_depo WHERE kod = 'ANA' AND NOT EXISTS (SELECT 1 FROM stok_konum WHERE tur = 'karantina')");
    await malKabulAlaniCiz(ortam.vt);
  });
  after(async () => { await ortam?.kaldir(); });

  // Emir açılır, ilk iç adım 10 sağlamla biter, ürün istasyona girer; fasonların firması `firmalar` sırasıyla.
  async function emir(sablon: ('m' | 'f' | 'g')[], firmalar: number[]): Promise<{ id: number; adimlar: number[]; m1: number }> {
    const m1 = await makineKur();
    let fi = 0;
    const adimlar: IsEmriGirdisi[] = [];
    for (const [i, t] of sablon.entries()) {
      if (t === 'g') adimlar.push(disKontrol(i + 1));
      else if (t === 'f') adimlar.push(adim(i + 1, { tur: 'fason', id: firmalar[fi++]! }));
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
    return { id, adimlar: isEmriIdleri, m1 };
  }
  const firmaAc = async () => (await fasonFirmaKur(false)).firmaId;
  const bakiye = async (kosul: string, deger: string | number, emirId: number, kalite?: string): Promise<number> => Number((await o().sahip.tek<{ m: string }>(
    `SELECT COALESCE(sum(b.miktar), 0)::text AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id JOIN stok_parti p ON p.id = b.parti_id
      WHERE ${kosul} = $1 AND p.uretim_emri_id = $2 AND ($3::text IS NULL OR b.kalite_durumu::text = $3)`, [deger, emirId, kalite ?? null]))!.m);
  const kabul = (firmaId: number, isEmriId: number, adet: number, dogrudanSevk?: boolean, kisi = 'depo') => hizmetSiparisi(firmaId).then((sip) =>
    istek<{ mesaj?: string; hareketIdler?: number[] }>(kisi, 'POST', '/stok/mal-kabul', {
      tur: 'satin_alma', satirlar: [{ malzemeId: urunNo, miktar: String(adet), siparisSatirId: sip.siparisSatirId, fasonIsi: { isEmriId, ...(dogrudanSevk === undefined ? {} : { dogrudanSevk }) } }],
    }));
  // 4685: kabuldeki satırın bir kısmı depoda kalıcı yere kaldırılır (Depo işleri "Rafa yerleştir").
  async function rafaKaldir(malzemeId: number, miktar: number, emirId: number | null): Promise<string> {
    const kod = `ORN-PLT-${String(sayac += 1)}`;
    const hedef = (await o().sahip.tek<{ id: number }>("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, $1, 'palet' FROM stok_depo WHERE kod = 'ANA' RETURNING id", [kod]))!.id;
    const satir = (await o().sahip.tek<{ id: number }>(
      `SELECT b.id FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id LEFT JOIN stok_parti p ON p.id = b.parti_id
        WHERE k.kod = 'KABUL' AND b.malzeme_id = $1 AND b.miktar >= $2 AND ($3::int IS NULL OR p.uretim_emri_id = $3)`, [malzemeId, miktar, emirId]))!.id;
    const c = await istek<{ mesaj?: string }>('depo', 'POST', '/stok/rafa-yerlestir', { bakiyeId: satir, hedefKonumId: hedef, miktar: String(miktar) });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return kod;
  }
  const isListesi = async (isEmriId: number) => (await istek<FasonIsleriCevabi>('depo', 'GET', `/stok/fason-isleri?isEmriId=${String(isEmriId)}`)).govde.isler;
  const firmaAdi = async (id: number) => (await o().sahip.tek<{ ad: string }>('SELECT ad FROM musteri_tedarikci_firma WHERE id = $1', [id]))!.ad;
  const fasonAdedi = async (isEmriId: number, yon: string): Promise<number> => Number((await o().sahip.tek<{ n: string }>(
    'SELECT COALESCE(sum(adet), 0)::text AS n FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = $1 AND yon = $2', [isEmriId, yon]))!.n);

  test('Test 13, 15, Risk k1: dönüş kabule serbest girer; sonraki fasona gidiş emrin kabuldeki girişinden, sağlamdan fazlası 409', async () => {
    const [a, b] = [await firmaAc(), await firmaAc()];
    const e1 = await emir(['m', 'f', 'f', 'm'], [a, b]);
    assert.equal((await gidis(e1.id, e1.adimlar[1]!, 10)).durum, 200);
    const d = await kabul(a, e1.adimlar[1]!, 6);
    assert.equal(d.durum, 200, JSON.stringify(d.govde));
    assert.deepEqual([await bakiye('k.kod', 'KABUL', e1.id, 'serbest'), await bakiye('k.tur', 'karantina', e1.id)], [6, 0], 'GKK ardılı yok: kabule serbest');
    assert.equal(await fasonAdedi(e1.adimlar[1]!, 'donus'), 6);
    // Başka emrin aynı karttaki parçası aynı kabulde durur; gidiş onu almaz.
    const e2 = await emir(['m', 'f', 'f', 'm'], [a, b]);
    assert.equal((await gidis(e2.id, e2.adimlar[1]!, 10)).durum, 200);
    assert.equal((await kabul(a, e2.adimlar[1]!, 3)).durum, 200);
    assert.equal((await gidis(e1.id, e1.adimlar[2]!, 7)).durum, 409, 'gönderilebilir önceki fasonun dönen sağlamı');
    const g = await gidis(e1.id, e1.adimlar[2]!, 6);
    assert.deepEqual([g.durum, g.govde.tasinamayan], [200, 0], JSON.stringify(g.govde));
    assert.deepEqual([await bakiye('k.kod', 'KABUL', e1.id), await bakiye('k.kod', `YLD-${String(b)}`, e1.id), await bakiye('k.kod', 'KABUL', e2.id)], [0, 6, 3]);
    // Doğrudan sevk değilse giriş, parçası çıkmış olsa da bugünkü gibi eksi onayıyla geri alınabilir (Durdur yalnız doğrudan sevkte).
    const giris = (await o().sahip.tek<{ id: number }>(
      "SELECT h.id FROM stok_hareketi h JOIN stok_konum k ON k.id = h.hedef_konum_id WHERE h.uretim_emri_id = $1 AND k.kod = 'KABUL' ORDER BY h.id LIMIT 1", [e1.id]))!.id;
    await o().vt.tx((db) => tersCevir(db, yoneticiId, giris, true, null, true));
    assert.equal(await bakiye('k.kod', 'KABUL', e1.id), -6);
  });

  test('4685: fasondan dönüp rafa kaldırılan parça ikinci fasona kabul ve raftan birlikte gider; başka emrin raftaki parçası kalır', async () => {
    const [a, b] = [await firmaAc(), await firmaAc()];
    const [e1, e2] = [await emir(['m', 'f', 'f', 'm'], [a, b]), await emir(['m', 'f', 'f', 'm'], [a, b])];
    for (const e of [e1, e2]) {
      assert.equal((await gidis(e.id, e.adimlar[1]!, 10)).durum, 200);
      assert.equal((await kabul(a, e.adimlar[1]!, 6)).durum, 200);
    }
    const kod = await rafaKaldir(urunNo, 4, e1.id);
    const oteki = await rafaKaldir(urunNo, 6, e2.id);
    const g = await gidis(e1.id, e1.adimlar[2]!, 6);
    assert.deepEqual([g.durum, g.govde.tasinamayan], [200, 0], JSON.stringify(g.govde));
    assert.deepEqual([await bakiye('k.kod', 'KABUL', e1.id), await bakiye('k.kod', kod, e1.id), await bakiye('k.kod', `YLD-${String(b)}`, e1.id)], [0, 0, 6]);
    assert.equal(await bakiye('k.kod', oteki, e2.id), 6);
  });

  test('Test 14, 16: doğrudan sevk giriş ve çıkışı tek komutta yazar, kabulde net 0; çıkışlı girişin geri alınması eksi onayıyla da 409', async () => {
    const [a, b] = [await firmaAc(), await firmaAc()];
    const e = await emir(['m', 'f', 'f', 'm'], [a, b]);
    assert.equal((await gidis(e.id, e.adimlar[1]!, 10)).durum, 200);
    const is = (await isListesi(e.adimlar[1]!))[0];
    assert.deepEqual([is?.kontrolModeli, is?.donusYolu, is?.dogrudanSevkFirmasi], ['rota', 'adet-hasar', await firmaAdi(b)], 'D4c: ekran hedef firmayı bilir');
    const d = await kabul(a, e.adimlar[1]!, 6, true);
    assert.equal(d.durum, 200, JSON.stringify(d.govde));
    assert.deepEqual([await bakiye('k.kod', 'KABUL', e.id), await bakiye('k.kod', `YLD-${String(b)}`, e.id), await bakiye('k.kod', `YLD-${String(a)}`, e.id)], [0, 6, 4]);
    const satirlar = await o().sahip.sorgu<{ kaynak: string; hedef: string }>(
      `SELECT kk.kod AS kaynak, hk.kod AS hedef FROM stok_hareketi h JOIN stok_konum kk ON kk.id = h.kaynak_konum_id JOIN stok_konum hk ON hk.id = h.hedef_konum_id
        WHERE h.uretim_emri_id = $1 AND h.dogrudan_sevk ORDER BY h.id`, [e.id]);
    assert.deepEqual(satirlar.map((x) => [x.kaynak, x.hedef]), [[`YLD-${String(a)}`, 'KABUL'], ['KABUL', `YLD-${String(b)}`]], 'iki satır: TMI girişi, sonraki firmaya çıkış');
    assert.deepEqual([await fasonAdedi(e.adimlar[1]!, 'donus'), await fasonAdedi(e.adimlar[2]!, 'gidis')], [6, 6]);
    assert.equal((await gidis(e.id, e.adimlar[2]!, 1)).durum, 409, 'çıkan girişin sağlamını aşamaz');
    // Çıkış bugünkü fason gidişi gibi akışındır: Stok Merkezi'nden geri alınmaz. Giriş geri alınırsa kabul eksiye düşer: eksi onayıyla da Durdur.
    const [giris, cikis] = (await o().sahip.sorgu<{ id: number }>('SELECT id FROM stok_hareketi WHERE uretim_emri_id = $1 AND dogrudan_sevk ORDER BY id', [e.id])).map((x) => x.id);
    await assert.rejects(o().vt.tx((db) => geriAl(db, yoneticiId, cikis!, { eksiOnay: true })), /fason akışı yazdı/);
    await assert.rejects(o().vt.tx((db) => tersCevir(db, yoneticiId, giris!, true, null, true)), (h: unknown) => h instanceof Error && h.message === DOGRUDAN_SEVK_GERI_ALMA);
    assert.equal(await bakiye('k.kod', `YLD-${String(b)}`, e.id), 6, 'hiçbiri yazılmadı');
  });

  test('doğrudan sevkte giriş konumda tam çıkamazsa (konum önceden eksideydi) komut bütünüyle 409, hiçbir satır yazılmaz', async () => {
    const [a, b] = [await firmaAc(), await firmaAc()];
    const e = await emir(['m', 'f', 'f', 'm'], [a, b]);
    assert.equal((await gidis(e.id, e.adimlar[1]!, 10)).durum, 200);
    const kabulKonumu = (await o().sahip.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
    const parti = (await o().sahip.tek<{ id: number }>('SELECT id FROM stok_parti WHERE uretim_emri_id = $1 ORDER BY id LIMIT 1', [e.id]))!.id;
    await o().vt.tx((db) => cikisYap(db, yoneticiId, { malzemeId: urunNo, konumId: kabulKonumu, partiId: parti, miktar: '2', cikisNedeni: 'diger', eksiOnay: true, aciklama: null }));
    assert.equal(await bakiye('k.kod', 'KABUL', e.id), -2);
    const d = await kabul(a, e.adimlar[1]!, 6, true);
    assert.deepEqual([d.durum, d.govde.mesaj], [409, DOGRUDAN_SEVK_EKSIK]);
    assert.deepEqual([await bakiye('k.kod', 'KABUL', e.id), await bakiye('k.kod', `YLD-${String(a)}`, e.id), await fasonAdedi(e.adimlar[1]!, 'donus')], [-2, 10, 0]);
  });

  test('Test 23: ardılı GKK olan dönüş karantinaya karar bekliyor girer, doğrudan sevk 409; sonraki fason yoksa ya da emir eskiyse 409', async () => {
    const [a, b] = [await firmaAc(), await firmaAc()];
    const e = await emir(['m', 'f', 'g', 'f', 'm'], [a, b]);
    assert.equal((await gidis(e.id, e.adimlar[1]!, 10)).durum, 200);
    assert.deepEqual((await isListesi(e.adimlar[1]!)).map((x) => [x.donusYolu, x.dogrudanSevkFirmasi]), [['gkk', null]], 'GKK ardılında doğrudan sevk sunulmaz');
    const red = await kabul(a, e.adimlar[1]!, 5, true);
    assert.deepEqual([red.durum, red.govde.mesaj], [409, DOGRUDAN_SEVK_GKK]);
    assert.equal(await bakiye('k.kod', `YLD-${String(a)}`, e.id), 10, 'reddedilen komut giriş de yazmaz');
    assert.equal((await kabul(a, e.adimlar[1]!, 5)).durum, 200);
    assert.deepEqual([await bakiye('k.tur', 'karantina', e.id, 'karar_bekliyor'), await bakiye('k.kod', 'KABUL', e.id)], [5, 0]);
    assert.equal((await gidis(e.id, e.adimlar[3]!, 1)).durum, 409, 'GKK kararından önce sonraki fasona gidilmez');

    const tek = await emir(['m', 'f', 'm'], [a]);
    assert.equal((await gidis(tek.id, tek.adimlar[1]!, 10)).durum, 200);
    const yok = await kabul(a, tek.adimlar[1]!, 4, true);
    assert.deepEqual([yok.durum, yok.govde.mesaj], [409, DOGRUDAN_SEVK_HEDEF_YOK]);

    testAcilisKontrolModeli('eski');
    const eski = await emir(['m', 'f', 'f', 'm'], [a, b]).finally(() => testAcilisKontrolModeli('rota'));
    assert.equal((await gidis(eski.id, eski.adimlar[1]!, 10)).durum, 200);
    assert.deepEqual((await isListesi(eski.adimlar[1]!)).map((x) => [x.kontrolModeli, x.dogrudanSevkFirmasi]), [['eski', null]], 'Test 19: eski emirde ekran değişmez');
    const e2 = await kabul(a, eski.adimlar[1]!, 4, true);
    assert.deepEqual([e2.durum, e2.govde.mesaj], [409, DOGRUDAN_SEVK_HEDEF_YOK], 'eski emirde aktarım yolu sürer');
  });

  test('Test 17, 18: eş zamanlı iki gidiş sağlamı aşamaz; mal kabul yetkisi olmayan doğrudan sevk yazamaz', async () => {
    const [a, b] = [await firmaAc(), await firmaAc()];
    const e = await emir(['m', 'f', 'f', 'm'], [a, b]);
    assert.equal((await gidis(e.id, e.adimlar[1]!, 10)).durum, 200);
    assert.equal((await kabul(a, e.adimlar[1]!, 6)).durum, 200);
    const sonuclar = await Promise.all([gidis(e.id, e.adimlar[2]!, 6), gidis(e.id, e.adimlar[2]!, 6)]);
    assert.deepEqual(sonuclar.map((x) => x.durum).sort(), [200, 409]);
    assert.deepEqual([await fasonAdedi(e.adimlar[2]!, 'gidis'), await bakiye('k.kod', `YLD-${String(b)}`, e.id)], [6, 6]);
    assert.equal((await kabul(a, e.adimlar[1]!, 2, true, 'operator')).durum, 403);
  });

  test('Test 24: son adım sayımı kabuldeki dönüşü bir kez alır (kabul 0, ürün 10)', async () => {
    const a = await firmaAc();
    const e = await emir(['m', 'f', 'm'], [a]);
    assert.equal((await gidis(e.id, e.adimlar[1]!, 10)).durum, 200);
    assert.equal((await kabul(a, e.adimlar[1]!, 10)).durum, 200);
    assert.equal(await bakiye('k.kod', 'KABUL', e.id), 10);
    const tam = await istek('depo', 'POST', `/adimli-emirler/${String(e.id)}/is-emirleri/${String(e.adimlar[1]!)}/fason-tamamla`);
    assert.equal(tam.durum, 200, JSON.stringify(tam.govde));
    const bas = await terminal(e.id, 'baslat');
    assert.equal(bas.durum, 200, JSON.stringify(bas.govde));
    const say = await terminal(e.id, 'sayim', { tur: 'saglam', adet: 10 });
    assert.equal(say.durum, 200, JSON.stringify(say.govde));
    await ilkParcaOnay(e.id);
    const bit = await terminal(e.id, 'bitir', {});
    assert.equal(bit.durum, 200, JSON.stringify(bit.govde));
    assert.equal(await bakiye('k.kod', 'KABUL', e.id), 0, 'dönüş alındı');
    const toplam = Number((await o().sahip.tek<{ m: string }>(
      'SELECT COALESCE(sum(b.miktar), 0)::text AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id WHERE p.uretim_emri_id = $1 AND b.malzeme_id = $2', [e.id, urunNo]))!.m);
    assert.equal(toplam, 10, 'çift sayım yok');
  });


  // Dış kontrol parçayı çevirmez: GKK kararından sonra sonraki fasona giden, önceki fasonun statüsündeki yarı parçadır (GKK adımınınki değil).
  test('girdili emir: fason, dış GKK, fason zincirinde ikinci gidiş birinci fasonun statüsündeki parçayı kabulden alır', async () => {
    const [a, b] = [await firmaAc(), await firmaAc()];
    const hm = (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('sf-dnm-hm', 'hammadde', 'SF-DNM-', 2, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'sf-dnm-hm', com: { ad: 'Deneme çubuk' } }), yoneticiId]))!.no;
    const statu = async (op: number) => (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('SF-HM', $1, $2, '#2F6FDE', 'HM') RETURNING id", [`OP ${op}`, `frg-${op}`]))!.id;
    const st = new Map<number, number>();
    for (const op of [10, 20, 30, 40]) st.set(op, await statu(op));
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo !== urunNo ? null : st.get(g.opNo) ?? null));
    adimCiktisiCozucusuKaydet(async () => null);
    try {
      const [m1, m5] = [await makineKur(), await makineKur()];
      const { uretimEmriId: id, isEmriIdleri } = await o().vt.tx(async (db) => uretimEmriAc(db, kullanici('planlama_proje'), {
        projeId: denemeProjeId, malzemeNo: urunNo, adet: 4, teslim: null, kaynakRotaRevizyonId: await revizyon(urunNo),
        isEmirleri: [adim(1, { tur: 'makine', id: m1 }, [{ malzemeNo: hm, miktar: '2.5' }]), adim(2, { tur: 'fason', id: a }), disKontrol(3), adim(4, { tur: 'fason', id: b }), adim(5, { tur: 'makine', id: m5 })],
      }));
      await o().sahip.sorgu(`INSERT INTO stok_konum (depo_id, kod, tur, istasyon_id)
        SELECT d.id, 'IST-' || m.istasyon_id, 'istasyon', m.istasyon_id FROM stok_depo d, makine m WHERE d.kod = 'ANA' AND m.id = $1`, [m1]);
      const k1 = (await o().sahip.tek<{ id: number }>('SELECT k.id FROM stok_konum k JOIN makine m ON m.istasyon_id = k.istasyon_id WHERE m.id = $1', [m1]))!.id;
      assert.equal((await istek('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: hm, miktar: '10', konumId: k1 }] })).durum, 200);
      assert.equal((await terminal(id, 'baslat')).durum, 200);
      assert.equal((await terminal(id, 'sayim', { tur: 'saglam', adet: 4 })).durum, 200);
      await ilkParcaOnay(id);
      assert.equal((await terminal(id, 'bitir', {})).durum, 200);
      const hmBakiye = async (kod: string, op: number) => Number((await o().sahip.tek<{ m: string }>(
        'SELECT COALESCE(sum(b.miktar), 0)::text AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id = $1 AND k.kod = $2 AND b.statu_id = $3',
        [hm, kod, st.get(op)]))!.m);
      assert.equal((await gidis(id, isEmriIdleri[1]!, 4)).durum, 200);
      const sip = await hizmetSiparisi(a);
      const d = await istek('depo', 'POST', '/stok/mal-kabul', { tur: 'satin_alma', satirlar: [{ malzemeId: hm, miktar: '4', siparisSatirId: sip.siparisSatirId, fasonIsi: { isEmriId: isEmriIdleri[1] } }] });
      assert.equal(d.durum, 200, JSON.stringify(d.govde));
      assert.equal((await istek('depo', 'POST', `/adimli-emirler/${String(id)}/is-emirleri/${String(isEmriIdleri[1]!)}/fason-tamamla`)).durum, 200);
      const karar = await istek('kalite', 'POST', `/kalite-merkezi/giris/fason/${String(isEmriIdleri[1])}/karar`, { serbest: 4 });
      assert.equal(karar.durum, 200, JSON.stringify(karar.govde));
      assert.equal(await hmBakiye('KABUL', 20), 10, 'karar sonrası kabulde birinci fasonun statüsünde');
      const kod = await rafaKaldir(hm, 5, null);
      assert.deepEqual([await hmBakiye('KABUL', 20), await hmBakiye(kod, 20)], [5, 5], '4685: yarısı rafta, statüsü aynı');
      const g = await gidis(id, isEmriIdleri[3]!, 4);
      assert.deepEqual([g.durum, g.govde.tasinamayan], [200, 0], JSON.stringify(g.govde));
      assert.deepEqual([await hmBakiye('KABUL', 20), await hmBakiye(kod, 20), await hmBakiye(`YLD-${String(b)}`, 20)], [0, 0, 10]);
    } finally {
      adimStatusuCozucusuKaydet(async () => null);
      adimCiktisiCozucusuKaydet(async () => null);
    }
  });

  // Risk m1: statü çeviren fasonun dönüşü doğrudan sevkte giriş, çevirme ve sarf satırları yazar; komutun hiçbir satırı, parça sonraki
  // firmaya çıkmışken eksi onayıyla da geri alınmaz (parça hem firmada hem kayıtta kalırdı).
  test('girdili emir: statü çeviren fasonun doğrudan sevkinde komutun hiçbir giriş satırı eksi onayıyla geri alınmaz', async () => {
    const [a, b] = [await firmaAc(), await firmaAc()];
    const hm = (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ('sf-dnm-hm2', 'hammadde', 'SF-DNM-', 3, 'aktif', $1, $2, $2) RETURNING no`,
      [JSON.stringify({ id: 'sf-dnm-hm2', com: { ad: 'Deneme çubuk 2' } }), yoneticiId]))!.no;
    const statu = async (op: number) => (await o().sahip.tek<{ id: number }>(
      "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ('SF-HM2', $1, $2, '#2F6FDE', 'HM') RETURNING id", [`OP ${op}`, `frg2-${op}`]))!.id;
    const st = new Map<number, number>();
    for (const op of [10, 20, 30]) st.set(op, await statu(op));
    adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo !== urunNo ? null : st.get(g.opNo) ?? null));
    adimCiktisiCozucusuKaydet(async () => null);
    try {
      const [m1, m4] = [await makineKur(), await makineKur()];
      const { uretimEmriId: id, isEmriIdleri } = await o().vt.tx(async (db) => uretimEmriAc(db, kullanici('planlama_proje'), {
        projeId: denemeProjeId, malzemeNo: urunNo, adet: 4, teslim: null, kaynakRotaRevizyonId: await revizyon(urunNo),
        isEmirleri: [adim(1, { tur: 'makine', id: m1 }, [{ malzemeNo: hm, miktar: '2.5' }]), adim(2, { tur: 'fason', id: a }), adim(3, { tur: 'fason', id: b }), adim(4, { tur: 'makine', id: m4 })],
      }));
      await o().sahip.sorgu(`INSERT INTO stok_konum (depo_id, kod, tur, istasyon_id)
        SELECT d.id, 'IST-' || m.istasyon_id, 'istasyon', m.istasyon_id FROM stok_depo d, makine m WHERE d.kod = 'ANA' AND m.id = $1`, [m1]);
      const k1 = (await o().sahip.tek<{ id: number }>('SELECT k.id FROM stok_konum k JOIN makine m ON m.istasyon_id = k.istasyon_id WHERE m.id = $1', [m1]))!.id;
      assert.equal((await istek('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: hm, miktar: '10', konumId: k1 }] })).durum, 200);
      assert.equal((await terminal(id, 'baslat')).durum, 200);
      assert.equal((await terminal(id, 'sayim', { tur: 'saglam', adet: 4 })).durum, 200);
      await ilkParcaOnay(id);
      assert.equal((await terminal(id, 'bitir', {})).durum, 200);
      assert.equal((await gidis(id, isEmriIdleri[1]!, 4)).durum, 200);
      const sip = await hizmetSiparisi(a);
      const d = await istek('depo', 'POST', '/stok/mal-kabul', { tur: 'satin_alma', satirlar: [{ malzemeId: hm, miktar: '4', siparisSatirId: sip.siparisSatirId, fasonIsi: { isEmriId: isEmriIdleri[1], dogrudanSevk: true } }] });
      assert.equal(d.durum, 200, JSON.stringify(d.govde));
      const hmBakiye = async (kod: string, op: number) => Number((await o().sahip.tek<{ m: string }>(
        'SELECT COALESCE(sum(b.miktar), 0)::text AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id WHERE b.malzeme_id = $1 AND k.kod = $2 AND b.statu_id = $3',
        [hm, kod, st.get(op)]))!.m);
      assert.deepEqual([await hmBakiye('KABUL', 10), await hmBakiye('KABUL', 20), await hmBakiye(`YLD-${String(b)}`, 20)], [0, 0, 10], 'dönüş OP 20 statüsüne çevrildi ve sonraki firmaya çıktı');
      const girisler = (await o().sahip.sorgu<{ id: number; isaret: boolean }>(
        `SELECT h.id, h.dogrudan_sevk AS isaret FROM stok_hareketi h JOIN stok_konum k ON k.id = h.hedef_konum_id
          WHERE h.malzeme_id = $1 AND k.kod = 'KABUL' ORDER BY h.id`, [hm]));
      assert.ok(girisler.some((x) => !x.isaret), 'çevirme satırı işaretsiz: koruma işlemden okunur');
      for (const g of girisler) {
        await assert.rejects(o().vt.tx((db) => tersCevir(db, yoneticiId, g.id, true, null, true)), (h: unknown) => h instanceof Error && h.message === DOGRUDAN_SEVK_GERI_ALMA, `hareket ${String(g.id)}`);
      }
      const eksi = await o().sahip.tek<{ n: string }>('SELECT count(*)::text AS n FROM stok_bakiye WHERE malzeme_id = $1 AND miktar < 0', [hm]);
      assert.equal(Number(eksi?.n), 0, 'hiçbir bakiye eksiye düşmedi');
    } finally {
      adimStatusuCozucusuKaydet(async () => null);
      adimCiktisiCozucusuKaydet(async () => null);
    }
  });

  // 4368: dış kontrol (GKK, KYM) parçayı çevirmez; ardındaki iç adım parçayı kontrolün fasonunun statüsünde bulur. Statü adım başına
  // ayrıdır (kontrolün kendi statüsü de); parça kontrolün statüsünde aranırsa istasyonda eksi, fasonunkinde artık kalır.
  type DkAdimi = 'm' | 'f' | 'g' | 'k';
  interface DkEmri { id: number; adimlar: number[]; hm: number; st: Map<number, number>; makineler: Map<number, number>; firmalar: Map<number, number> }
  async function dkEmri(sablon: DkAdimi[], onculler?: number[][], girdili = true): Promise<DkEmri> {
    sayac += 1;
    const n = sayac;
    const hm = (await o().sahip.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id)
       VALUES ($1, 'hammadde', 'SF-DNM-', $2, 'aktif', $3, $4, $4) RETURNING no`,
      [`sf-dk-hm${n}`, 300 + n, JSON.stringify({ id: `sf-dk-hm${n}`, com: { ad: 'Deneme çubuk' } }), yoneticiId]))!.no;
    const st = new Map<number, number>();
    for (const i of sablon.keys()) {
      st.set((i + 1) * 10, (await o().sahip.tek<{ id: number }>(
        "INSERT INTO recete_rota_statu (malzeme_no, ad, kaynak_adim, renk, tur) VALUES ($1, $2, $3, '#2F6FDE', 'HM') RETURNING id",
        [`SF-DK${n}`, `OP ${(i + 1) * 10}`, `dk${n}-${(i + 1) * 10}`]))!.id);
    }
    if (girdili) adimStatusuCozucusuKaydet(async (_db, g) => (g.malzemeNo !== urunNo ? null : st.get(g.opNo) ?? null));
    adimCiktisiCozucusuKaydet(async () => null);
    const kymTipi = (await o().sahip.tek<{ id: number }>("SELECT id FROM istasyonlar_operasyon_tipi WHERE kod = 'KYM' AND grup = 'KAL'"))!.id;
    const makineler = new Map<number, number>();
    const firmalar = new Map<number, number>();
    const girdiler: IsEmriGirdisi[] = [];
    for (const [i, t] of sablon.entries()) {
      const op = (i + 1) * 10;
      let g: IsEmriGirdisi;
      if (t === 'm') {
        makineler.set(op, await makineKur());
        g = adim(i + 1, { tur: 'makine', id: makineler.get(op)! }, i === 0 && girdili ? [{ malzemeNo: hm, miktar: '2.5' }] : []);
      } else if (t === 'f') {
        firmalar.set(op, await firmaAc());
        g = adim(i + 1, { tur: 'fason', id: firmalar.get(op)! });
      } else g = t === 'g' ? disKontrol(i + 1) : { ...disKontrol(i + 1), ad: `KYM ${String(i + 1)}`, operasyonTipiId: kymTipi };
      if (onculler) g = { ...g, onculler: onculler[i]!.map((x) => ({ opNo: x, tur: 'bekleyen' as const, devirAdedi: null })) };
      girdiler.push(g);
    }
    const { uretimEmriId: id, isEmriIdleri } = await o().vt.tx(async (db) => uretimEmriAc(db, kullanici('planlama_proje'), {
      projeId: denemeProjeId, malzemeNo: urunNo, adet: 4, teslim: null, kaynakRotaRevizyonId: await revizyon(urunNo), isEmirleri: girdiler,
    }));
    for (const m of makineler.values()) {
      await o().sahip.sorgu(`INSERT INTO stok_konum (depo_id, kod, tur, istasyon_id)
        SELECT d.id, 'IST-' || m.istasyon_id, 'istasyon', m.istasyon_id FROM stok_depo d, makine m WHERE d.kod = 'ANA' AND m.id = $1`, [m]);
    }
    if (girdili) {
      const k1 = (await o().sahip.tek<{ id: number }>('SELECT k.id FROM stok_konum k JOIN makine m ON m.istasyon_id = k.istasyon_id WHERE m.id = $1', [makineler.get(10)]))!.id;
      assert.equal((await istek('depo', 'POST', '/stok/mal-kabul', { tur: 'diger', satirlar: [{ malzemeId: hm, miktar: '10', konumId: k1 }] })).durum, 200);
    }
    return { id, adimlar: isEmriIdleri, hm, st, makineler, firmalar };
  }
  const dkAdim = (e: DkEmri, op: number) => e.adimlar[op / 10 - 1]!;
  // Terminalden sıradaki iç adım: başlat, say, ilk parça, bitir.
  async function dkIcAdim(e: DkEmri, saglam = 4, bitir = true): Promise<void> {
    const b = await terminal(e.id, 'baslat');
    assert.equal(b.durum, 200, JSON.stringify(b.govde));
    const s = await terminal(e.id, 'sayim', { tur: 'saglam', adet: saglam });
    assert.equal(s.durum, 200, JSON.stringify(s.govde));
    await ilkParcaOnay(e.id).catch(() => undefined);
    if (bitir) assert.equal((await terminal(e.id, 'bitir', {})).durum, 200);
  }
  // Fason gider; GKK'de dönüş kabul edilir, fason tamamlanır, Kalite serbest bırakır; KYM'de önce kaynakta onay, sonra dönüş.
  async function dkFasonVeKontrol(e: DkEmri, fOp: number, kOp: number, tur: 'g' | 'k', kararOnce = true): Promise<void> {
    const [f, k] = [dkAdim(e, fOp), dkAdim(e, kOp)];
    const g = await gidis(e.id, f, 4);
    assert.equal(g.durum, 200, JSON.stringify(g.govde));
    if (tur === 'k') {
      const c = await istek('kalite', 'POST', `/kalite-merkezi/kaynakta-muayene/${String(k)}/onay`, { saglam: 4, red: 0 });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    }
    const sip = await hizmetSiparisi(e.firmalar.get(fOp)!);
    const d = await istek('depo', 'POST', '/stok/mal-kabul', { tur: 'satin_alma', satirlar: [{ malzemeId: e.hm, miktar: '4', siparisSatirId: sip.siparisSatirId, fasonIsi: { isEmriId: f } }] });
    assert.equal(d.durum, 200, JSON.stringify(d.govde));
    assert.equal((await istek('depo', 'POST', `/adimli-emirler/${String(e.id)}/is-emirleri/${String(f)}/fason-tamamla`)).durum, 200);
    if (tur === 'g' && kararOnce) {
      const c = await istek('kalite', 'POST', `/kalite-merkezi/giris/fason/${String(f)}/karar`, { serbest: 4 });
      assert.equal(c.durum, 200, JSON.stringify(c.govde));
    }
  }
  // Kabuldeki serbest dönüş, depodan iç adımın istasyonuna teslimle gider (operatör teslim alır).
  async function dkKabuldenIstasyona(e: DkEmri, fOp: number, mOp: number): Promise<void> {
    const kabul = (await o().sahip.tek<{ id: number }>("SELECT id FROM stok_konum WHERE kod = 'KABUL'"))!.id;
    const ist = (await o().sahip.tek<{ id: number }>('SELECT istasyon_id AS id FROM makine WHERE id = $1', [e.makineler.get(mOp)]))!.id;
    const parti = (await o().sahip.tek<{ id: number | null }>(
      'SELECT parti_id AS id FROM stok_bakiye WHERE malzeme_id = $1 AND konum_id = $2 AND statu_id = $3 AND miktar > 0', [e.hm, kabul, e.st.get(fOp)]))?.id ?? null;
    const t = await istek<{ teslim: { id: number; surum: number } }>('depo', 'POST', '/stok/teslimler/gonder', {
      malzemeId: e.hm, miktar: '10', partiId: parti, statuId: e.st.get(fOp), kaynak: { konumId: kabul }, hedef: { istasyonId: ist }, uretimEmriId: e.id,
      not: null, kaynakKimligi: randomUUID(),
    });
    assert.equal(t.durum, 200, JSON.stringify(t.govde));
    const al = await istek('operator', 'POST', `/stok/teslimler/${String(t.govde.teslim.id)}/teslim-al`, { surum: t.govde.teslim.surum, alinan: '10' });
    assert.equal(al.durum, 200, JSON.stringify(al.govde));
  }
  // Hammaddenin sıfır olmayan bakiyeleri "konum OP statü = miktar" ve onaylı eksi hareket sayısı.
  async function dkDurum(e: DkEmri): Promise<{ bakiye: string[]; eksi: number }> {
    const op = new Map([...e.st].map(([k, v]) => [v, k]));
    const satirlar = await o().sahip.sorgu<{ kod: string; st: number | null; m: string }>(
      `SELECT k.kod, b.statu_id AS st, sum(b.miktar)::float8::text AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id
        WHERE b.malzeme_id = $1 GROUP BY k.kod, b.statu_id HAVING sum(b.miktar) <> 0 ORDER BY k.kod, b.statu_id`, [e.hm]);
    const eksi = (await o().sahip.tek<{ n: string }>('SELECT count(*)::text AS n FROM stok_hareketi WHERE malzeme_id = $1 AND onayli_eksi', [e.hm]))!.n;
    const yer = (kod: string) => (kod.startsWith('IST-') ? `IST@${String([...e.makineler].find(([, m]) => kod === `IST-${String(m)}`)?.[0] ?? kod)}` : kod);
    return { bakiye: satirlar.map((x) => `${yer(x.kod)} ${x.st === null ? '-' : `OP${String(op.get(x.st))}`} = ${x.m}`), eksi: Number(eksi) };
  }
  const dkSon = () => { adimStatusuCozucusuKaydet(async () => null); adimCiktisiCozucusuKaydet(async () => null); };

  test('4368: GKK ardındaki iç adım parçayı fasonun statüsünde istasyondan alır; hurda ve geri alma aynı statüde, eksi yok', async () => {
    const e = await dkEmri(['m', 'f', 'g', 'm', 'm']);
    try {
      await dkIcAdim(e);
      await dkFasonVeKontrol(e, 20, 30, 'g');
      await dkKabuldenIstasyona(e, 20, 40);
      await dkIcAdim(e, 3, false);
      const nedenId = (await o().sahip.tek<{ id: number }>('SELECT id FROM hurda_nedeni WHERE aktif ORDER BY sira, id LIMIT 1'))!.id;
      const h = await terminal(e.id, 'sayim', { tur: 'hurda', adet: 1, hurdaNedeniId: nedenId });
      assert.equal(h.durum, 200, JSON.stringify(h.govde));
      assert.deepEqual(await dkDurum(e), { bakiye: [`IST@40 OP40 = 7.5`], eksi: 0 }, 'OP 20 statüsü tükendi; OP 30 (GKK) statüsünde satır yok');
      const g = await terminal(e.id, 'sayim', { tur: 'saglam', adet: -1 });
      assert.equal(g.durum, 200, JSON.stringify(g.govde));
      assert.deepEqual(await dkDurum(e), { bakiye: [`IST@40 OP20 = 2.5`, `IST@40 OP40 = 5`], eksi: 0 }, 'geri alma fasonun statüsüne döner');
    } finally { dkSon(); }
  });

  test('4368: KYM ardındaki iç adım parçayı fasonun statüsünde alır', async () => {
    const e = await dkEmri(['m', 'f', 'k', 'm', 'm']);
    try {
      await dkIcAdim(e);
      await dkFasonVeKontrol(e, 20, 30, 'k');
      await dkKabuldenIstasyona(e, 20, 40);
      await dkIcAdim(e);
      assert.deepEqual(await dkDurum(e), { bakiye: [`IST@40 OP40 = 10`], eksi: 0 });
    } finally { dkSon(); }
  });

  test('4368: fason, GKK, fason, KYM zincirinde son iç adım ikinci fasonun statüsünden alır', async () => {
    const e = await dkEmri(['m', 'f', 'g', 'f', 'k', 'm', 'm']);
    try {
      await dkIcAdim(e);
      await dkFasonVeKontrol(e, 20, 30, 'g');
      await dkFasonVeKontrol(e, 40, 50, 'k');
      await dkKabuldenIstasyona(e, 40, 60);
      await dkIcAdim(e);
      assert.deepEqual(await dkDurum(e), { bakiye: [`IST@60 OP60 = 10`], eksi: 0 });
    } finally { dkSon(); }
  });

  test('4368: dallı emirde birleşme adımı GKK dalından gelen parçayı fasonun statüsünde alır', async () => {
    const e = await dkEmri(['m', 'f', 'g', 'm', 'm'], [[], [10], [20], [], [30, 40]]);
    try {
      await dkIcAdim(e);
      await dkFasonVeKontrol(e, 20, 30, 'g');
      await dkIcAdim(e);
      await dkKabuldenIstasyona(e, 20, 50);
      await dkIcAdim(e);
      const d = await dkDurum(e);
      assert.equal(d.eksi, 0, JSON.stringify(d));
      assert.ok(!d.bakiye.some((x) => / OP(20|30) /.test(x)), `fason ve GKK statüsünde artık ya da eksi yok: ${JSON.stringify(d.bakiye)}`);
    } finally { dkSon(); }
  });

  test('4368: GKK kararı gelmeden iç adıma giriş yazılmaz (ters sıra); karardan sonra masa başı giriş engelsiz, fasonun statüsünden', async () => {
    const e = await dkEmri(['m', 'f', 'g', 'm', 'm']);
    try {
      await dkIcAdim(e);
      await dkFasonVeKontrol(e, 20, 30, 'g', false);
      const elle = (saglam: number) => istek<{ mesaj?: string }>('planlama_proje', 'POST', `/adimli-emirler/${String(e.id)}/elle-hareket`, {
        isEmriId: dkAdim(e, 40), baslangic: null, bitis: null, saglam, hurda: 0, hurdaNedeniId: null, operatorId: kullanici('operator').id, makineId: null,
        not: null, engelOnayi: false,
      });
      const op40 = () => o().sahip.sorgu<{ ks: number | null }>(
        "SELECT h.kaynak_statu_id AS ks FROM stok_hareketi h WHERE h.malzeme_id = $1 AND h.aciklama LIKE '%OP 40%'", [e.hm]);
      assert.equal((await elle(1)).durum, 409, 'karar yokken adıma giren adet 0');
      assert.deepEqual(await op40(), []);
      const k = await istek('kalite', 'POST', `/kalite-merkezi/giris/fason/${String(dkAdim(e, 20))}/karar`, { serbest: 4 });
      assert.equal(k.durum, 200, JSON.stringify(k.govde));
      await dkKabuldenIstasyona(e, 20, 40);
      const g = await elle(4);
      assert.equal(g.durum, 200, `engel sorulmadan geçer: ${JSON.stringify(g.govde)}`);
      const ks = await op40();
      assert.ok(ks.length > 0 && ks.every((x) => x.ks === e.st.get(20)), `OP 40 hareketleri OP 20 statüsünden: ${JSON.stringify(ks)}`);
      assert.deepEqual(await dkDurum(e), { bakiye: ['IST@40 OP40 = 10'], eksi: 0 });
    } finally { dkSon(); }
  });

  test('4368: girdisiz emirde GKK ardındaki iç adım bugünkü gibi statüsüz yürür', async () => {
    const e = await dkEmri(['m', 'f', 'g', 'm'], undefined, false);
    try {
      await dkIcAdim(e);
      const konum = (await o().sahip.tek<{ id: number }>('SELECT k.id FROM stok_konum k JOIN makine m ON m.istasyon_id = k.istasyon_id WHERE m.id = $1', [e.makineler.get(10)]))!.id;
      await o().vt.tx((db) => uretimGirisi(db, yoneticiId, { uretimEmriId: e.id, malzemeId: urunNo, miktar: '4', konumId: konum }));
      const g = await gidis(e.id, dkAdim(e, 20), 4);
      assert.equal(g.durum, 200, JSON.stringify(g.govde));
      assert.equal((await kabul(e.firmalar.get(20)!, dkAdim(e, 20), 4)).durum, 200);
      assert.equal((await istek('depo', 'POST', `/adimli-emirler/${String(e.id)}/is-emirleri/${String(dkAdim(e, 20))}/fason-tamamla`)).durum, 200);
      assert.equal((await istek('kalite', 'POST', `/kalite-merkezi/giris/fason/${String(dkAdim(e, 20))}/karar`, { serbest: 4 })).durum, 200);
      await dkIcAdim(e);
      const urun = await o().sahip.sorgu<{ st: number | null; m: string }>(
        `SELECT b.statu_id AS st, sum(b.miktar)::float8::text AS m FROM stok_bakiye b JOIN stok_parti p ON p.id = b.parti_id
          WHERE p.uretim_emri_id = $1 AND b.malzeme_id = $2 GROUP BY b.statu_id HAVING sum(b.miktar) <> 0`, [e.id, urunNo]);
      assert.deepEqual(urun, [{ st: null, m: '4' }], 'ürün statüsüz, çift sayım ve eksi yok');
    } finally { dkSon(); }
  });

  async function hizmetSiparisi(firmaId: number): Promise<{ siparisSatirId: number; kutu: number }> {
    sayac += 1;
    const sh = o().sahip;
    const hizmet = (await sh.tek<{ no: number }>(
      `INSERT INTO malzeme_katalog_karti (kimlik, tur, onek, sira_no, onay_durumu, kayit, acan_kisi_id, guncelleyen_kisi_id, hizmet_yonu)
       VALUES ($1, 'hizmet', 'SF-DNM-', $2, 'aktif', $3, $4, $4, 'alinan') RETURNING no`,
      [`sf-dnm-h${sayac}`, 100 + sayac, JSON.stringify({ id: `sf-dnm-h${sayac}`, com: { ad: 'Deneme kaplama' } }), yoneticiId]))!.no;
    const [t, kl, tk, katalog] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    await sh.sorgu("INSERT INTO satin_alma_talep (id, yil, sira, baslik, talep_eden_kisi_id, acan_kisi_id, durum) VALUES ($1, 2099, $2, 'Deneme talep', $3, $3, 'siparis_verildi')", [t, 95000 + sayac, yoneticiId]);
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
