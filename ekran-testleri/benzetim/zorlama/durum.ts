import type { Hesap } from '../../hesaplar.ts';
import type { DenetciVt } from '../denetci/kural.ts';
import { PARCA_BASI } from './dunya.ts';
import { finansOku } from './finans-durumu.ts';
import type { FinansDurumu } from './finans-durumu.ts';

// Dizinin o anda dokunabileceği kayıtlar. Ekranların okuma uçlarından değil, denetçinin salt okunur bağlantısından okunur: ekranın gizlediği
// kayıt da aday olur ve iki sürümde aynı seçim aynı kaydı bulur. Yalnız dizilerin fabrikası okunur, örnek veriye dokunulmaz.
export interface Is { id: number; opNo: number; sira: number; durum: string; surum: number; istasyonId: number | null; makineKod: string | null; istasyonKod: string | null; fasonFirmaId: number | null; saglam: number;
  // Sağlam, hurda ve ayrılan hatalı parçanın toplamı.
  islenen: number; giden: number; tur: string; yayinda: boolean;
  // Duraklatılmış ya da duran iş; durumu yine 'calisiyor'dur, yeniden duraklatılamaz.
  durakli?: boolean;
  // Kalite kararıyla kapanan adım; terminalden başlamaz.
  kaliteBekler?: boolean;
  // Bu adımda hatalı ayrılıp kabul ya da şartlı kabul edilen parça; sağlam sayımda yoktur ama sonraki adıma geçer.
  kabul: number;
  // Hatalı kararının aynı emirde açtığı adım: 'karar' (kontrol, rework) rotanın öncülü değildir, 'tekrar' adımı yeniden yapar.
  hataliRolu: 'karar' | 'tekrar' | null }
export interface Emir { id: number; no: string; adet: number; durum: string; surum: number; ustId: number | null;
  // Kolun birleştiği emir; birleşen kol iptal görünür, saydığı parça bu emrindir.
  birlestigiId: number | null;
  // Eksiği için açılan emir sürerken adımın bitişi geri alınmaz.
  telafiAcik?: boolean; isler: Is[] }
export interface Bakiye { malzemeId: number; tur: string; konumId: number; konumTur: string; istasyonId: number | null; partiId: number | null; statuId: number | null; kalite: string;
  miktar: number;
  // Yoldaki teslim teslim alınana kadar kaynağında durur; serbest olan bu ikisinin farkıdır.
  yolda: number;
  // Satıra parça bırakan emirler ve satırda kalan payları.
  sahipler: { emirId: number; miktar: number }[];
  // Satırı eksiye düşüren emirler ve borçları.
  borclular: { emirId: number; miktar: number }[];
}
export interface Teslim { id: number; surum: number; miktar: number; uretimEmriId: number | null }
export interface SatisSatiri { siparisId: number; satirId: number; durum: string; surum: number; miktar: number }
// Hammaddenin sipariş satırı; gelen, iadeler düşülmüş net teslimdir.
export interface AlisSatiri { id: number; talepId: string; teklifId: string; kalemId: string; surum: number; miktar: number; gelen: number; birimFiyat: string; vadeGun: number }
// Düzeltilmemiş kabul belgesinin satırı. gkk: 'bekliyor' kontrol bekler, 'karar' hatalısı karar bekler; null kontrolü bitmiş ya da istenmeyen.
export interface GelenMal { id: number; belgeId: number; siparisSatirId: number | null; tedarikciPartiNo: string; miktar: number; gkk: 'bekliyor' | 'karar' | null }
// Canlı planda makinesi olan açık iş; bölünmüş işin payları dizilerde yoktur.
export interface PlanIsi { isEmriId: number; emirNo: string; opNo: number; istasyonId: number | null; makineId: number; kilitli: boolean; baslangic: string }
export interface Taslak { id: number; surum: number; durum: 'acik' | 'onayda' }
// giden: yoldaki ve alınan parçası.
export interface MalzemeIstegi { id: number; surum: number; durum: string; miktar: number; giden: number; istasyonId: number | null; kaynakIstasyonId: number | null; emirId: number | null }
// Yola çıkmamış araba satırı; sahibi örnek hesaptır.
export interface ArabaSatiri { id: number; kisiId: number; hesap: Hesap; miktar: number; istekId: number | null }
export interface Durum {
  emirler: Emir[];
  bakiyeler: Bakiye[];
  konumlar: { id: number; tur: string; istasyonId: number | null }[];
  yoldakiler: Teslim[];
  teslimAlinanlar: Teslim[];
  // oneri: planlamanın onayını bekleyen rework önerisi.
  hatalilar: { id: number; emirId: number; adet: number; oneri: { id: number; surum: number } | null }[];
  hareketler: { id: number }[];
  sayimlar: { id: number; emirId: number; adet: number; tur: string }[];
  sayimFarklari: { id: number; surum: number }[];
  rezerveler: { malzemeId: number; statuId: number | null; emirId: number; miktar: number }[];
  // Statü, parçayı o adımdan çıkmış sayar.
  statuler: { id: number; opNo: number }[];
  // lotlu: üretim lotunun kartı; eski akışta emrin malzeme kartıdır.
  kartlar: { id: number; surum: number; emirId: number; lotlu: boolean }[];
  bekleyenler: { id: number; emirId: number | null; isId: number | null; serbest: boolean; depoda: boolean; adet: number; satisSatiriId: number | null }[];
  sevkler: { id: number; durum: string; tetikli: boolean }[];
  fasonGidisleri: { id: number; emirId: number; isEmriId: number; adet: number }[];
  // Fasondan dönmüş, giriş kontrolünde karar bekleyen parça.
  fasonKontrolleri: { isEmriId: number; adet: number }[];
  satisSatirlari: SatisSatiri[];
  alisSatirlari: AlisSatiri[];
  alisOnerileri: { talepId: string; surum: number }[];
  gelenMallar: GelenMal[];
  planIsleri: PlanIsi[];
  plansizIsler: { isEmriId: number; istasyonId: number }[];
  tezgahlar: { id: number; istasyonId: number }[];
  taslaklar: Taslak[];
  istekler: MalzemeIstegi[];
  araba: ArabaSatiri[];
  // Finans fabrikası dışında null.
  finans: FinansDurumu | null;
  noktaId: number | null;
  fasoncular: number[];
  hammaddeNo: number;
  mamulNo: number;
}

const KART = "(SELECT no FROM malzeme_katalog_karti WHERE kimlik IN ('bnz-zorla-hammadde', 'bnz-zorla-mamul'))";
const EMIR = `(SELECT id FROM uretim_emri WHERE malzeme_no IN ${KART})`;
// Kalem katalog kaydı üzerinden karta bağlıdır.
const ALIS_SATIRI = `satin_alma_siparis_satiri s JOIN satin_alma_talep t ON t.id = s.talep_id JOIN satin_alma_talep_kalemi k ON k.talep_id = s.talep_id AND k.id = s.kalem_id
      JOIN satin_alma_katalog c ON c.id = k.katalog_id AND c.malzeme_no IN ${KART}`;

const payla = (netler: readonly { emirId: number; miktar: number }[]): Pick<Bakiye, 'sahipler' | 'borclular'> => ({
  sahipler: netler.filter((x) => x.miktar > 0).map((x) => ({ emirId: x.emirId, miktar: x.miktar })),
  borclular: netler.filter((x) => x.miktar < 0).map((x) => ({ emirId: x.emirId, miktar: -x.miktar })),
});

export async function durumOku(vt: DenetciVt): Promise<Durum> {
  const oku = async <T extends object>(s: string): Promise<T[]> => await vt.sorgu(s) as T[];
  const kartlar = await oku<{ no: number; kimlik: string }>(`SELECT no::int AS no, kimlik FROM malzeme_katalog_karti WHERE no IN ${KART}`);
  const kartNo = (k: string): number => {
    const x = kartlar.find((s) => s.kimlik === k);
    if (x === undefined) throw new Error(`Fabrikada ${k} kartı yok; dünya kurulmamış`);
    return x.no;
  };
  const isler = await oku<Is & { emirId: number }>(`
    SELECT i.id, i.uretim_emri_id AS "emirId", i.op_no AS "opNo", i.sira, i.durum, i.surum, i.istasyon_id AS "istasyonId", m.kod AS "makineKod", s.kod AS "istasyonKod",
      i.fason_firma_id AS "fasonFirmaId", i.tur, COALESCE(i.saglam_adet, y.saglam, 0)::int AS saglam,
      (GREATEST(COALESCE(i.saglam_adet, 0), COALESCE(y.saglam, 0)) + COALESCE(y.oteki, 0) + COALESCE((SELECT sum(h.adet) FROM uretim_emirleri_hatali_kaydi h WHERE h.is_emri_id = i.id AND h.iptal_zamani IS NULL), 0))::int AS islenen,
      COALESCE((SELECT sum(h.adet)::int FROM uretim_emirleri_hatali_kaydi h WHERE h.is_emri_id = i.id AND h.iptal_zamani IS NULL AND h.karar IN ('kabul', 'sartli_kabul')), 0) AS kabul,
      CASE WHEN EXISTS (SELECT FROM uretim_emirleri_hatali_kaydi h WHERE h.tekrar_is_emri_id = i.id) THEN 'tekrar'
        WHEN EXISTS (SELECT FROM uretim_emirleri_hatali_kaydi h WHERE i.id IN (h.kalite_is_emri_id, h.rework_is_emri_id) AND h.hedef_emir_id = h.uretim_emri_id) THEN 'karar' END AS "hataliRolu",
      EXISTS (SELECT FROM arkon_belge b WHERE b.depo = 'pkgs' AND b.kimlik = 'tmi-ie-' || i.id AND b.govde->>'status' = 'published') AS yayinda,
      COALESCE((SELECT o.olay IN ('duraklat', 'durdur') FROM uretim_olayi_gecerli o WHERE o.emir_id = i.uretim_emri_id AND o.is_emri_id = i.id AND o.olay <> 'ayar' ORDER BY o.id DESC LIMIT 1), false) AS durakli,
      EXISTS (SELECT FROM uretim_emirleri_hatali_kaydi h WHERE h.kalite_is_emri_id = i.id AND h.karar IS NULL AND h.iptal_zamani IS NULL) AS "kaliteBekler",
      COALESCE((SELECT sum(CASE f.yon WHEN 'gidis' THEN f.adet ELSE -f.adet END)::int FROM uretim_emirleri_fason_hareketi f WHERE f.is_emri_id = i.id), 0) AS giden
    FROM uretim_emirleri_is_emri i LEFT JOIN makine m ON m.id = i.makine_id LEFT JOIN istasyon s ON s.id = i.istasyon_id
      LEFT JOIN LATERAL (SELECT sum(z.adet) FILTER (WHERE z.tur = 'saglam') AS saglam, sum(z.adet) FILTER (WHERE z.tur <> 'saglam') AS oteki FROM uretim_sayimi z WHERE z.is_emri_id = i.id) y ON true
    WHERE i.uretim_emri_id IN ${EMIR} ORDER BY i.uretim_emri_id, i.sira, i.id`);
  // Sipariş onayının kendi açtığı taslak emir terminale çıkmaz; dizi yalnız planlanmış emirlerle çalışır.
  const emirler = await oku<Omit<Emir, 'isler'>>(`SELECT id, emir_no AS no, adet, durum, surum, ust_emir_id AS "ustId", birlestigi_emir_id AS "birlestigiId",
      EXISTS (SELECT FROM uretim_emri t WHERE t.telafi_kaynak_emir_id = uretim_emri.id AND t.durum NOT IN ('bitti', 'iptal') AND NOT t.arsiv) AS "telafiAcik" FROM uretim_emri WHERE id IN ${EMIR} AND durum <> 'taslak' AND NOT arsiv ORDER BY id`);
  // Birleşen kolun parçası birleştiği emre ayrılıdır; kolun adıyla gönderilemez.
  const sahipler = await oku<{ malzemeId: number; konumId: number; partiId: number | null; statuId: number | null; emirId: number; miktar: number }>(`
    WITH RECURSIVE son AS (
      SELECT id, id AS emir, birlestigi_emir_id AS birlestigi FROM uretim_emri WHERE id IN ${EMIR}
      UNION SELECT s.id, e.id, e.birlestigi_emir_id FROM son s JOIN uretim_emri e ON e.id = s.birlestigi
    )
    SELECT malzeme_id AS "malzemeId", konum_id AS "konumId", parti_id::int AS "partiId", statu_id AS "statuId", s.emir AS "emirId", sum(miktar)::float8 AS miktar FROM (
      SELECT malzeme_id, kaynak_konum_id AS konum_id, parti_id, kaynak_statu_id AS statu_id, uretim_emri_id, -miktar AS miktar FROM stok_hareketi WHERE kaynak_konum_id IS NOT NULL
      UNION ALL SELECT malzeme_id, hedef_konum_id, COALESCE(hedef_parti_id, parti_id), hedef_statu_id, uretim_emri_id, miktar FROM stok_hareketi WHERE hedef_konum_id IS NOT NULL
    ) x JOIN son s ON s.id = x.uretim_emri_id AND s.birlestigi IS NULL WHERE malzeme_id IN ${KART} GROUP BY 1, 2, 3, 4, 5 HAVING sum(miktar) <> 0 ORDER BY 5`);
  return {
    hammaddeNo: kartNo('bnz-zorla-hammadde'), mamulNo: kartNo('bnz-zorla-mamul'),
    emirler: emirler.map((e) => ({ ...e, isler: isler.filter((i) => i.emirId === e.id) })),
    bakiyeler: (await oku<Omit<Bakiye, 'sahipler' | 'borclular'>>(`SELECT b.malzeme_id AS "malzemeId", k.tur AS "konumTur", b.konum_id AS "konumId", k.istasyon_id AS "istasyonId", b.parti_id::int AS "partiId", b.statu_id AS "statuId",
      b.kalite_durumu AS kalite, b.miktar::float8 AS miktar, m.tur,
      COALESCE((SELECT sum(t.miktar) FROM stok_teslim t WHERE t.durum = 'yolda' AND t.kaynak_konum_id = b.konum_id AND t.malzeme_id = b.malzeme_id AND t.parti_id IS NOT DISTINCT FROM b.parti_id
        AND t.statu_id IS NOT DISTINCT FROM b.statu_id AND t.kalite_durumu = b.kalite_durumu), 0)::float8 AS yolda FROM stok_bakiye b JOIN stok_konum k ON k.id = b.konum_id JOIN malzeme_katalog_karti m ON m.no = b.malzeme_id
      WHERE b.malzeme_id IN ${KART} AND b.miktar <> 0 ORDER BY b.malzeme_id, b.konum_id, b.parti_id, b.statu_id, b.kalite_durumu`)).map((b) => ({
      ...b, ...payla(sahipler.filter((x) => x.malzemeId === b.malzemeId && x.konumId === b.konumId && x.partiId === b.partiId && x.statuId === b.statuId)),
    })),
    konumlar: await oku(`SELECT id, tur, istasyon_id AS "istasyonId" FROM stok_konum WHERE aktif AND (istasyon_id IN (SELECT istasyon_id FROM uretim_emirleri_is_emri WHERE uretim_emri_id IN ${EMIR}) OR tur IN ('kabul', 'depo_zemini', 'ara_alan', 'sevkiyat')) ORDER BY id`),
    yoldakiler: await oku(`SELECT id, surum, miktar::float8 AS miktar, uretim_emri_id AS "uretimEmriId" FROM stok_teslim WHERE malzeme_id IN ${KART} AND durum = 'yolda' ORDER BY id`),
    teslimAlinanlar: await oku(`SELECT id, surum, miktar::float8 AS miktar, uretim_emri_id AS "uretimEmriId" FROM stok_teslim WHERE malzeme_id IN ${KART} AND durum = 'teslim' ORDER BY id DESC LIMIT 6`),
    hatalilar: await oku(`SELECT id, uretim_emri_id AS "emirId", adet, (SELECT json_build_object('id', o.id, 'surum', o.surum) FROM uretim_emirleri_rework_onerisi o WHERE o.hatali_kaydi_id = uretim_emirleri_hatali_kaydi.id AND o.durum = 'bekliyor') AS oneri
      FROM uretim_emirleri_hatali_kaydi WHERE uretim_emri_id IN ${EMIR} AND karar IS NULL AND iptal_zamani IS NULL ORDER BY id`),
    hareketler: await oku(`SELECT h.id::int AS id FROM stok_hareketi h WHERE h.malzeme_id IN ${KART} AND h.geri_alinan_id IS NULL AND NOT EXISTS (SELECT FROM stok_hareketi g WHERE g.geri_alinan_id = h.id) ORDER BY h.id DESC LIMIT 8`),
    sayimlar: await oku(`SELECT id, emir_id AS "emirId", adet, tur FROM uretim_sayimi WHERE emir_id IN ${EMIR} AND adet > 0 ORDER BY id DESC LIMIT 8`),
    sayimFarklari: await oku(`SELECT id::int AS id, surum FROM stok_sayim_farki WHERE malzeme_id IN ${KART} AND durum = 'bekliyor' ORDER BY id`),
    rezerveler: await oku(`SELECT malzeme_id AS "malzemeId", statu_id AS "statuId", uretim_emri_id AS "emirId", miktar::float8 AS miktar FROM stok_rezerve WHERE malzeme_id IN ${KART} AND miktar > 0 ORDER BY id`),
    statuler: await oku(`SELECT s.id, substring(s.kaynak_adim FROM '[0-9]+$')::int AS "opNo" FROM recete_rota_statu s JOIN rota_revizyonu r ON r.id = s.rota_revizyonu_id WHERE r.malzeme_id IN ${KART} ORDER BY s.id`),
    kartlar: await oku(`SELECT id, surum, uretim_emri_id AS "emirId", lot_no IS NOT NULL AS lotlu FROM stok_refakat_partisi WHERE uretim_emri_id IN ${EMIR} AND iptal_zamani IS NULL AND birlesme_zamani IS NULL ORDER BY id`),
    bekleyenler: await oku(`SELECT id, uretim_emri_id AS "emirId", is_id AS "isId", serbest_zamani IS NOT NULL AS serbest, depo_zamani IS NOT NULL AS depoda, COALESCE(adet, 0)::float8 AS adet,
      COALESCE(satis_siparis_satiri_id, (SELECT e.siparis_satiri_id FROM uretim_emri e WHERE e.id = uretim_emri_id)) AS "satisSatiriId" FROM sevkiyat_bekleyen WHERE malzeme_no IN ${KART} AND kaldirildi IS NULL ORDER BY id`),
    sevkler: await oku(`SELECT DISTINCT i.id, i.durum, i.tetiklendi IS NOT NULL AS tetikli FROM sevkiyat_isi i JOIN sevkiyat_bekleyen b ON b.is_id = i.id WHERE b.malzeme_no IN ${KART} AND i.iptal_edildi IS NULL ORDER BY i.id`),
    fasonGidisleri: await oku(`SELECT f.id, i.uretim_emri_id AS "emirId", f.is_emri_id AS "isEmriId", f.adet FROM uretim_emirleri_fason_hareketi f JOIN uretim_emirleri_is_emri i ON i.id = f.is_emri_id
      WHERE i.uretim_emri_id IN ${EMIR} AND f.yon = 'gidis' AND f.ters_hareket_id IS NULL ORDER BY f.id`),
    fasonKontrolleri: await oku(`SELECT i.id AS "isEmriId", floor(x.miktar / ${String(PARCA_BASI)})::int AS adet FROM (
        SELECT uretim_emri_id, sum(CASE WHEN hedef_kalite_durumu = 'karar_bekliyor' THEN miktar ELSE 0 END - CASE WHEN kaynak_kalite_durumu = 'karar_bekliyor' THEN miktar ELSE 0 END) AS miktar
        FROM stok_hareketi WHERE malzeme_id IN ${KART} GROUP BY 1) x JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = x.uretim_emri_id AND i.fason_firma_id IS NOT NULL
      WHERE x.miktar >= ${String(PARCA_BASI)} ORDER BY 1`),
    satisSatirlari: await oku(`SELECT p.id AS "siparisId", s.id AS "satirId", p.durum, p.surum, s.miktar::float8 AS miktar FROM siparisler_siparis_satiri s JOIN siparisler_siparis p ON p.id = s.siparis_id WHERE s.malzeme_no IN ${KART} ORDER BY s.id`),
    alisSatirlari: await oku(`SELECT s.id, s.talep_id AS "talepId", s.teklif_id AS "teklifId", s.kalem_id AS "kalemId", t.surum, s.miktar::float8 AS miktar, f.birim_fiyat::text AS "birimFiyat", q.vade_gun AS "vadeGun",
      COALESCE((SELECT sum(x.miktar) FROM satin_alma_teslim x WHERE x.siparis_satiri_id = s.id), 0)::float8 AS gelen FROM ${ALIS_SATIRI}
      JOIN satin_alma_teklif q ON q.talep_id = s.talep_id AND q.id = s.teklif_id JOIN satin_alma_teklif_satiri f ON f.talep_id = s.talep_id AND f.teklif_id = s.teklif_id AND f.kalem_id = s.kalem_id ORDER BY s.id`),
    istekler: await oku(`SELECT i.id, i.surum, i.durum, i.miktar::float8 AS miktar, i.istasyon_id AS "istasyonId", i.kaynak_istasyon_id AS "kaynakIstasyonId", i.uretim_emri_id AS "emirId",
      COALESCE((SELECT sum(COALESCE(t.alinan, t.miktar)) FROM stok_teslim t WHERE t.istek_id = i.id AND t.durum IN ('yolda', 'teslim')), 0)::float8 AS giden FROM stok_malzeme_istegi i WHERE i.malzeme_id IN ${KART} ORDER BY i.id`),
    araba: (await oku<Omit<ArabaSatiri, 'hesap'> & { ad: string }>(`SELECT s.id::int AS id, s.kisi_id AS "kisiId", k.kullanici_adi AS ad, s.miktar::float8 AS miktar, s.istek_id AS "istekId"
      FROM stok_sepet_satiri s JOIN kisi k ON k.id = s.kisi_id WHERE s.malzeme_id IN ${KART} ORDER BY s.id`)).map(({ ad, ...x }) => ({ ...x, hesap: ad as Hesap })),
    alisOnerileri: await oku(`SELECT DISTINCT o.talep_id AS "talepId", t.surum FROM satin_alma_siparis_onerisi o JOIN satin_alma_talep t ON t.id = o.talep_id WHERE o.talep_id IN (SELECT s.talep_id FROM ${ALIS_SATIRI}) ORDER BY 1`),
    gelenMallar: await oku(`SELECT s.id::int AS id, s.mal_kabul_id::int AS "belgeId", s.siparis_satir_id AS "siparisSatirId", p.tedarikci_parti_no AS "tedarikciPartiNo", s.sayilan_miktar::float8 AS miktar,
      CASE WHEN h.hedef_kalite_durumu IS DISTINCT FROM 'karar_bekliyor' THEN NULL WHEN g.id IS NULL THEN 'bekliyor' WHEN g.hatali_miktar > 0 AND NOT EXISTS (SELECT FROM kalite_merkezi_giris_karari r WHERE r.mal_kabul_satiri_id = s.id AND r.asama = 'karar') THEN 'karar' END AS gkk
      FROM stok_mal_kabul_satiri s JOIN stok_mal_kabul m ON m.id = s.mal_kabul_id JOIN stok_hareketi h ON h.id = s.hareket_id JOIN stok_parti p ON p.id = s.parti_id
        LEFT JOIN kalite_merkezi_giris_karari g ON g.mal_kabul_satiri_id = s.id AND g.asama = 'gkk'
      WHERE m.tur = 'satin_alma' AND s.malzeme_id IN ${KART} AND s.sayilan_miktar > 0 AND NOT EXISTS (SELECT FROM stok_mal_kabul y WHERE y.duzeltilen_id = m.id) ORDER BY s.id`),
    planIsleri: await oku(`SELECT y.is_emri_id AS "isEmriId", e.emir_no AS "emirNo", i.op_no AS "opNo", i.istasyon_id AS "istasyonId", y.makine_id AS "makineId", y.kilitli, to_char(y.baslangic AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS baslangic FROM plan_yerlesimi y JOIN uretim_emirleri_is_emri i ON i.id = y.is_emri_id JOIN uretim_emri e ON e.id = i.uretim_emri_id
      WHERE i.uretim_emri_id IN ${EMIR} AND i.durum IN ('bekliyor', 'calisiyor') AND y.makine_id IS NOT NULL ORDER BY y.makine_id, y.baslangic, y.is_emri_id`),
    plansizIsler: await oku(`SELECT i.id AS "isEmriId", i.istasyon_id AS "istasyonId" FROM uretim_emirleri_is_emri i JOIN uretim_emri e ON e.id = i.uretim_emri_id AND e.durum NOT IN ('taslak', 'bitti', 'iptal')
      WHERE e.id IN ${EMIR} AND i.durum = 'bekliyor' AND i.fason_firma_id IS NULL AND i.istasyon_id IS NOT NULL AND NOT EXISTS (SELECT FROM plan_yerlesimi y WHERE y.is_emri_id = i.id) ORDER BY i.id`),
    tezgahlar: await oku(`SELECT id, istasyon_id AS "istasyonId" FROM makine WHERE aktif AND istasyon_id IN (SELECT istasyon_id FROM uretim_emirleri_is_emri WHERE uretim_emri_id IN ${EMIR}) ORDER BY id`),
    taslaklar: await oku("SELECT id, surum, durum FROM plan_senaryosu WHERE durum IN ('acik', 'onayda') ORDER BY id"),
    finans: await finansOku(vt),
    noktaId: (await oku<{ id: number }>("SELECT id FROM sevkiyat_noktasi WHERE ad = 'BNZ zorlama noktası'"))[0]?.id ?? null,
    fasoncular: (await oku<{ id: number }>("SELECT id FROM musteri_tedarikci_firma WHERE ad LIKE 'BNZ zorlama fasoncusu%' ORDER BY id")).map((x) => x.id),
  };
}
