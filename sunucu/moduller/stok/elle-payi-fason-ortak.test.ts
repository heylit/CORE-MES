import assert from 'node:assert/strict';
import { after, before } from 'node:test';
import { emirBaslat, emirSayim, kararliSayimiSonuclandir, testAcilisKontrolModeli } from '../uretim-emirleri/disari.ts';
import { emirlereVerilen } from './disari.ts';
import { listedekiHazir } from './fason-adet-ortak.test.ts';
import { ellePayiOrtami, type Cevap, type Dizi, type OrtamSecenegi } from './elle-payi-ortak.test.ts';
import { tersCevir } from './servis/hareket.ts';

// 5020 dosyalarının ortağı: ikinci adımı fasonda olan iş, gidiş, dönüş ve ölçüler. describe içinde bir kez çağrılır.
export interface FasonIsi { k: Dizi; firma: number; isEmriId: number }
type Kontrol = Parameters<typeof testAcilisKontrolModeli>[0];
type Gidis = Cevap<{ mesaj?: string; ayrinti?: unknown; tasinamayan?: number | null; hareketId?: number }>;
export function fasonOrtami(ad: string, secenek: OrtamSecenegi = {}) {
  const t = ellePayiOrtami(ad, secenek);
  const { o, istek, kur } = t;
  let sayac = 0;
  const kanaliAyarla = (kanal: 'ret' | 'terminal'): void => { before(() => { t.kanalSec(kanal); }); after(() => { t.kanalSec('ret'); }); };

  const firmaAc = async (): Promise<number> => {
    sayac += 1;
    const id = (await o().sahip.tek<{ id: number }>("INSERT INTO musteri_tedarikci_firma (ad, tur, olusturan_id, fason) VALUES ($1, 'tedarikci', $2, true) RETURNING id", [`Deneme Fason ${sayac}`, t.yonetici()]))!.id;
    await o().sahip.sorgu("INSERT INTO sevkiyat_noktasi (ad, tur, enlem, boylam, firma_id) VALUES ($1, 'fason', 40.1, 29.1, $2)", [`Deneme Nokta ${sayac}`, id]);
    return id;
  };
  async function isKur(g: { kontrol?: Kontrol } & Omit<Parameters<typeof kur>[0] & object, 'fasonFirma'> = {}): Promise<FasonIsi> {
    const { kontrol = 'rota', ...kurulum } = g;
    const firma = await firmaAc();
    testAcilisKontrolModeli(kontrol);
    const k = await kur({ ...kurulum, fasonFirma: firma }).finally(() => testAcilisKontrolModeli('karantina'));
    return { k, firma, isEmriId: await adimi(k.id, g.fasonOp ?? 20) };
  }
  const adimi = async (emir: number, opNo: number): Promise<number> =>
    (await o().sahip.tek<{ id: number }>('SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND op_no = $2', [emir, opNo]))!.id;
  const emri = async (isEmriId: number): Promise<number> => (await o().sahip.tek<{ e: number }>('SELECT uretim_emri_id AS e FROM uretim_emirleri_is_emri WHERE id = $1', [isEmriId]))!.e;

  const gidisYaz = async (x: FasonIsi, adet: number, ek: object = {}): Promise<Gidis> => {
    const denk = await listedekiHazir(o().vt, x.isEmriId, adet);
    const c: Gidis = await istek('yonetici', 'POST', `/adimli-emirler/${await emri(x.isEmriId)}/is-emirleri/${x.isEmriId}/fason-gidis`, { adet, ...ek });
    denk(c);
    return c;
  };
  // Taşınamayan adet döner.
  const gidis = async (x: FasonIsi, adet: number, ek: object = {}): Promise<number> => {
    const c = await gidisYaz(x, adet, ek);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.tasinamayan ?? 0;
  };
  // Düzeltmeden önce yazılmış gidiş gibi: elle verilen gidiş anında görünmez, sonra yerine konur.
  const eskiGidis = async (x: FasonIsi, adet: number): Promise<number> => {
    const degistir = (yeni: string, eski: string) => o().sahip.tx(async (db) => {
      await db.sorgu('ALTER TABLE stok_hareketi DISABLE TRIGGER USER');
      await db.sorgu(`UPDATE stok_hareketi SET is_emri_id = ${yeni} WHERE malzeme_id = $1 AND cikis_nedeni = 'uretime_sarf' AND kaynak_statu_id IS NULL AND is_emri_id ${eski}`, [x.k.ham]);
      await db.sorgu('ALTER TABLE stok_hareketi ENABLE TRIGGER USER');
    });
    await degistir(String(x.isEmriId), 'IS NULL');
    const n = await gidis(x, adet);
    await degistir('NULL', `= ${String(x.isEmriId)}`);
    return n;
  };
  // 5701'den önce fasona gitmiş parçayla bölünmüş iş gibi: gidiş bölme anında görünmez, sonra yerine konur. Bugün bölme bunu reddeder.
  const eskiKolAyir = async (x: FasonIsi, adet: number): Promise<number> => {
    const son = await adimi(x.k.id, 30);
    const tasi = (kaynak: number, hedef: number) => o().sahip.tx(async (db) => {
      await db.sorgu('ALTER TABLE uretim_emirleri_fason_hareketi DISABLE TRIGGER USER');
      await db.sorgu("UPDATE uretim_emirleri_fason_hareketi SET is_emri_id = $2 WHERE is_emri_id = $1 AND yon = 'gidis'", [kaynak, hedef]);
      await db.sorgu('ALTER TABLE uretim_emirleri_fason_hareketi ENABLE TRIGGER USER');
    });
    await tasi(x.isEmriId, son);
    const kol = await t.kolAyir(x.k.id, 2, adet).finally(() => tasi(son, x.isEmriId));
    return kol;
  };
  const donus = async (x: FasonIsi, adet: number, ek: { siparisSatirId?: number; [ad: string]: unknown } = {}): Promise<Cevap<{ mesaj?: string }>> => istek('yonetici', 'POST', '/stok/mal-kabul', {
    tur: 'satin_alma', satirlar: [{ malzemeId: x.k.ham, miktar: String(adet), fasonIsi: { isEmriId: x.isEmriId }, ...ek, siparisSatirId: ek.siparisSatirId ?? await t.hizmetSiparisi(x.firma) }],
  });
  const donen = async (x: FasonIsi): Promise<number> => (await o().sahip.tek<{ n: number }>(
    "SELECT COALESCE(sum(adet), 0)::int AS n FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = $1 AND yon = 'donus'", [x.isEmriId]))!.n;
  const donusYazildi = async (x: FasonIsi, adet: number, ek: Parameters<typeof donus>[2] = {}): Promise<void> => {
    const once = await donen(x);
    const c = await donus(x, adet, ek);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal(await donen(x) - once, adet, 'yazılan adet kadar döner');
  };
  // Operasyonun kendi malzemesi stoktaysa nereden düşeceği sorulur (5517): soru hepsini bulur, gösterdiği satırlar onaylanır.
  const donusCevaplandi = async (x: FasonIsi, adet: number): Promise<Cevap<{ mesaj?: string }>> => {
    type Malzeme = { malzemeId: number; eksik: string; satirlar: { konumId: number; partiId: number | null; kaliteDurumu: string; miktar: string }[] };
    const soru = await donus(x, adet) as Cevap<{ ayrinti?: { fasonMalzemesi?: { malzemeler: Malzeme[] }[] } }>;
    assert.equal(soru.durum, 409, JSON.stringify(soru.govde));
    const sorulan = soru.govde.ayrinti?.fasonMalzemesi?.[0]?.malzemeler ?? [];
    assert.deepEqual(sorulan.map((m) => m.eksik), ['0'], JSON.stringify(soru.govde));
    const malzemeler = sorulan.map((m) => ({
      malzemeId: m.malzemeId, karar: 'dussun', satirlar: m.satirlar.map(({ konumId, partiId, kaliteDurumu, miktar }) => ({ konumId, partiId, kaliteDurumu, miktar })),
    }));
    const once = await donen(x);
    const c = await donus(x, adet, { fasonIsi: { isEmriId: x.isEmriId, malzemeler } });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    assert.equal(await donen(x) - once, adet, 'yazılan adet kadar döner');
    return c;
  };
  const tamamla = async (x: FasonIsi): Promise<number> => {
    const c = await istek('yonetici', 'POST', `/adimli-emirler/${await emri(x.isEmriId)}/is-emirleri/${x.isEmriId}/fason-tamamla`);
    return c.durum;
  };
  const gidisDuzelt = async (x: FasonIsi, dogruAdet: number): Promise<Cevap<{ mesaj?: string }>> => {
    const h = (await o().sahip.tek<{ id: number }>("SELECT id FROM uretim_emirleri_fason_hareketi WHERE is_emri_id = $1 AND yon = 'gidis' AND ters_hareket_id IS NULL ORDER BY id DESC LIMIT 1", [x.isEmriId]))!.id;
    return istek('yonetici', 'POST', `/adimli-emirler/${await emri(x.isEmriId)}/is-emirleri/${x.isEmriId}/fason-gidis/${h}/duzelt`, { dogruAdet, gerekce: 'Deneme düzeltme' });
  };

  // Parçanın hâli, çıktığı adımın numarasıyla (null: hammadde).
  const HAL = "(SELECT split_part(s.kaynak_adim, '-o', 2)::int FROM recete_rota_statu s WHERE s.id = b.statu_id)";
  const yerde = (x: FasonIsi, kosul: string, deger: number) => o().sahip.sorgu<{ s: number; m: number }>(
    `SELECT ${HAL} AS s, sum(b.miktar)::float8 AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id
      WHERE b.malzeme_id = $1 AND ${kosul} = $2 AND b.miktar <> 0 GROUP BY 1 ORDER BY 1`, [x.k.ham, deger]).then((r) => r.map((s) => [s.s, s.m]));
  const firmada = (x: FasonIsi) => yerde(x, 'k.firma_id', x.firma);
  const istasyonda = (x: FasonIsi) => yerde(x, 'k.id', x.k.konum);
  const stokOzeti = async (x: FasonIsi): Promise<[string, number | null, string, number][]> => (await o().sahip.sorgu<{ k: string; s: number | null; q: string; m: number }>(
    `SELECT k.kod AS k, ${HAL} AS s, b.kalite_durumu AS q, b.miktar::float8 AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id
      WHERE b.malzeme_id = $1 AND b.miktar <> 0 ORDER BY 1, 2, 3`, [x.k.ham])).map((s) => [s.k, s.s, s.q, s.m]);
  const lotlu = (x: FasonIsi, kosul: string, deger: number) => o().sahip.sorgu<{ p: number | null; m: number }>(
    `SELECT b.parti_id::int AS p, sum(b.miktar)::float8 AS m FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id
      WHERE b.malzeme_id = $1 AND ${kosul} = $2 AND b.miktar <> 0 GROUP BY 1 ORDER BY 1`, [x.k.ham, deger]).then((r) => r.map((s) => [s.p, s.m]));
  const firmadakiLotlar = (x: FasonIsi) => lotlu(x, 'k.firma_id', x.firma);
  // Geri alınmamış, iş emri adımı olmayan sarf: elle verilen.
  const elleSatirlari = async (x: FasonIsi, malzemeId = x.k.ham) => (await o().sahip.sorgu<{ p: number | null; m: number; k: number }>(
    `SELECT h.parti_id::int AS p, h.miktar::float8 AS m, h.kaynak_konum_id AS k FROM stok_hareketi h WHERE h.malzeme_id = $1 AND h.tur = 'cikis' AND h.cikis_nedeni = 'uretime_sarf'
        AND h.is_emri_id IS NULL AND h.kaynak_statu_id IS NULL AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id) ORDER BY h.id`, [malzemeId])).map((h) => [h.p, h.m, h.k]);
  const elleKalan = async (x: FasonIsi, malzemeId = x.k.ham): Promise<number> => (await elleSatirlari(x, malzemeId)).reduce((n, h) => n + Number(h[1]), 0);
  // İşin malzeme hesabı: verilen artı ayrılan; çevirme ikisi arasında kaydırır, toplamı değiştirmez.
  const sarf = async (x: FasonIsi): Promise<{ verilen: number; ihtiyac: number }> => {
    const verilen = (await t.tx((db) => emirlereVerilen(db, [x.k.id]))).filter((v) => v.malzemeId === x.k.ham).reduce((n, v) => n + Number(v.miktar), 0);
    return { verilen, ihtiyac: await t.toplam(x.k.ham) + await elleKalan(x) };
  };
  const gidisHareketleri = (x: FasonIsi) => o().sahip.sorgu<{ gidis: string; miktar: number }>(
    `SELECT substring(h.aciklama FROM 'gidis (\\d+)') AS gidis, sum(h.miktar)::float8 AS miktar FROM stok_hareketi h JOIN stok_konum k ON k.id = h.hedef_konum_id
      WHERE h.malzeme_id = $1 AND h.aciklama LIKE 'Fason gönderimi%' AND k.firma_id = $2 GROUP BY 1 ORDER BY 1`, [x.k.ham, x.firma]);

  // Dönen parça son adımın istasyonuna konur, iş biter: stokta ve ayrılanda bu işten hiçbir şey kalmaz.
  const istasyonaAl = async (x: FasonIsi): Promise<void> => {
    await o().sahip.sorgu("UPDATE stok_bakiye b SET konum_id = $2 FROM stok_konum k WHERE k.id = b.konum_id AND k.kod LIKE '%KABUL' AND b.malzeme_id = $1 AND b.miktar <> 0", [x.k.ham, x.k.konum]);
  };
  const sonaErdir = async (x: FasonIsi, adet: number): Promise<void> => {
    await istasyonaAl(x);
    await t.say(await emri(x.isEmriId), adet);
    await t.denkMi(x.k);
  };

  const partiAc = async (x: FasonIsi, g: { emir?: number; refakat?: number } = {}): Promise<number> => {
    sayac += 1;
    return (await o().sahip.tek<{ id: number }>(
      'INSERT INTO stok_parti (malzeme_id, lot_no, acan_kisi_id, uretim_emri_id, refakat_partisi_id) VALUES ($1, $2, $3, $4, $5) RETURNING id::int', [x.k.ham, `ORN-LOT-${sayac}`, t.yonetici(), g.emir ?? null, g.refakat ?? null]))!.id;
  };
  const bakiyeKoy = (x: FasonIsi, partiId: number, miktar: string) => o().sahip.sorgu(
    "INSERT INTO stok_bakiye (malzeme_id, konum_id, parti_id, kalite_durumu, miktar, ilk_giris) VALUES ($1, $2, $3, 'serbest', $4, now())", [x.k.ham, x.k.konum, partiId, miktar]);
  const lotKoy = async (x: FasonIsi, miktar: string): Promise<number> => {
    await o().sahip.sorgu('DELETE FROM stok_bakiye WHERE malzeme_id = $1 AND miktar = 0', [x.k.ham]);
    const id = await partiAc(x);
    await bakiyeKoy(x, id, miktar);
    return id;
  };
  const lottanVer = async (x: FasonIsi, partiId: number, miktar: string): Promise<number> => {
    const c = await istek<{ hareketIdler: number[] }>('yonetici', 'POST', '/stok/cikis', { malzemeId: x.k.ham, konumId: x.k.konum, partiId, miktar, cikisNedeni: 'uretime_sarf', uretimEmriId: x.k.id });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
    return c.govde.hareketIdler[0]!;
  };
  const uretimLotuKoy = async (x: FasonIsi, miktar: string, adet: number): Promise<{ id: number; partiId: number }> => {
    sayac += 1;
    const id = (await o().sahip.tek<{ id: number }>(
      `INSERT INTO stok_refakat_partisi (uretim_emri_id, sira, malzeme_id, acan_kisi_id, lot_no, adet) VALUES ($1, 1, $2, $3, $4, $5) RETURNING id`, [x.k.id, x.k.ham, t.yonetici(), `ORN-UL-${sayac}`, adet]))!.id;
    const partiId = await partiAc(x, { emir: x.k.id, refakat: id });
    await bakiyeKoy(x, partiId, miktar);
    return { id, partiId };
  };
  const lotaSay = async (x: FasonIsi, lotId: number, adet: number): Promise<void> => {
    const yaz = (n: number) => t.yolla((db) => emirSayim(db, t.kim('operator'), x.k.id, { tur: 'saglam', adet: n, refakatPartisiId: lotId }));
    await t.makineVer(x.k.id);
    await t.yolla((db) => emirBaslat(db, t.kim('operator'), x.k.id, undefined, undefined, undefined, { refakatPartisiId: lotId, gerekce: null }));
    await yaz(1);
    await t.tx((db) => kararliSayimiSonuclandir(db, t.yonetici(), x.k.id, 'onay'));
    await yaz(adet - 1);
    await t.bitir(x.k.id);
  };
  // 5024'ten önce sayımda kullanılmış elle verilen de geri alınabiliyordu: denetim atlanarak yazılır.
  const geriAlinmisGibi = async (hareketId: number): Promise<void> => {
    await t.tx((db) => tersCevir(db, t.yonetici(), hareketId, false, null, false, 'stok-merkezi'));
  };
  // Fason dönüşü bu alana girer (karantina modeli); alan bir kez açılır.
  const karantinaAc = async (): Promise<void> => {
    await o().sahip.sorgu("INSERT INTO stok_konum (depo_id, kod, tur) SELECT id, 'EP-KRN', 'karantina' FROM stok_depo WHERE NOT EXISTS (SELECT 1 FROM stok_konum WHERE tur = 'karantina' AND aktif) ORDER BY id LIMIT 1");
  };
  const fasonKarari = async (x: FasonIsi, karar: { serbest?: number; red?: number }): Promise<void> => {
    const c = await istek('yonetici', 'POST', `/kalite-merkezi/giris/fason/${x.isEmriId}/karar`, karar);
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };
  const muayeneOnayla = async (x: FasonIsi, saglam: number, red: number): Promise<void> => {
    const m = (await o().sahip.tek<{ id: number }>("SELECT id FROM uretim_emirleri_is_emri WHERE uretim_emri_id = $1 AND ek_aciklama = 'Otomatik kaynağında muayene'", [await emri(x.isEmriId)]))!.id;
    const c = await istek('yonetici', 'POST', `/kalite-merkezi/kaynakta-muayene/${m}/onay`, { saglam, red });
    assert.equal(c.durum, 200, JSON.stringify(c.govde));
  };
  return { ...t, kanaliAyarla, fasonFirmasi: firmaAc, isKur, adimi, gidisYaz, gidis, eskiGidis, eskiKolAyir, donus, donusYazildi, donusCevaplandi, donen, tamamla, gidisDuzelt, firmada, istasyonda, stokOzeti, firmadakiLotlar, elleSatirlari, elleKalan, sarf, gidisHareketleri, istasyonaAl, sonaErdir, lotKoy, lottanVer, uretimLotuKoy, lotaSay, geriAlinmisGibi, partiAc, firmaAc, karantinaAc, fasonKarari, muayeneOnayla };
}
