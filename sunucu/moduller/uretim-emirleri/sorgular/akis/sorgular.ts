import type { Db } from '#cekirdek/db.ts';
import type { EmirDurumu, EmirTuru } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { GunluBaslama } from '../../elle-hareket-kurallar.ts';
import type { AdimOnculu } from '../../kurallar.ts';
import type { ZincirAdimSatiri } from '../../stok-zinciri-kurallar.ts';
import { DAL_VE_ONCUL, GIZLI_ADIM, ISO, NULLU_ISO, PARCA_EMRI, TARIH } from '../ortak/sorgular.ts';
import type { OlaySatiri } from '../emir/sorgular.ts';
import { adimBirKez, emirBirKez } from '../ortak/denetim-bellegi.ts';

// Akış süresi (kart #1338): emrin bütün zaman damgaları, yalnız okuma. Olaylar iki defterden (başlat/bitir ve duruş/ayar) zaman sırasıyla birleşir.
export interface AkisEmirSatiri {
  id: number; emirNo: string; malzemeNo: number | null; adet: number; durum: EmirDurumu;
  acilma: string; baslama: string | null; bitis: string | null; teslim: string | null;
}
export interface AkisIsEmriSatiri {
  id: number; opNo: number; sira: number; istasyonId: number | null; fasonFirmaId: number | null; fasonFirmasiz: boolean; terminGun: number | null;
  durum: 'bekliyor' | 'calisiyor' | 'tamam' | 'iptal'; baslama: string | null; bitis: string | null; birimSureDk: string | null; ayarSuresiDk: string | null;
  // Akış, adım önündeki beklemeyi bağımlılığa göre ölçer: akışlıda girdi devir adedi kadar sağlam çıkınca hazırdır.
  bagimlilik: 'bekleyen' | 'akisli' | 'bagimsiz'; devirAdedi: number | null;
}
export interface AkisOlaySatiri {
  isEmriId: number | null; zaman: string; olay: 'baslat' | 'bitir' | 'duraklat' | 'durdur' | 'devam' | 'ayar';
  durusNedeniId: number | null; istasyonId: number | null; kisiId: number;
  // Başlatmanın kaynağı; başlatma dışındaki olayda null. Ofisten başlatılan adımın olay anı çalışma saati değildir.
  baslatanKaynak: string | null;
}
export interface AkisKullanimSatiri { isEmriId: number; baslama: string; bitis: string | null }
// Refakat kartıyla sayılmışsa kartı (kart #708: Akış Süresi kartın akışını kartla sayılanlardan ölçer); kartsız sayımda null.
export interface AkisSayimSatiri {
  isEmriId: number | null; zaman: string; tur: 'saglam' | 'hurda'; adet: number; duzeltme: boolean; refakatPartisiId: number | null; kisiId: number; hurdaNedeniId: number | null;
}
export interface AkisFasonSatiri { id: number; isEmriId: number; yon: 'gidis' | 'donus'; zaman: string; adet: number; hurdaAdet: number | null; tersHareketId: number | null }

export function akisEmriGetir(db: Db, emirId: number): Promise<AkisEmirSatiri | null> {
  return db.tek<AkisEmirSatiri>(
    `SELECT e.id, e.emir_no AS "emirNo", e.malzeme_no AS "malzemeNo", e.adet, e.durum, ${ISO('e.acilma')} AS acilma,
            ${NULLU_ISO('e.baslama')} AS baslama, ${NULLU_ISO('e.bitis')} AS bitis, ${TARIH('e.teslim')} AS teslim
       FROM uretim_emri e WHERE e.id = $1`,
    [emirId],
  );
}

// Yalnız günüyle yazılmış girişlerin verdiği başlamalar (elle giriş ve geri alınmamış Geçmiş giriş).
export function gunluBaslamalariGetir(db: Db, emirId: number): Promise<GunluBaslama[]> {
  return db.sorgu<GunluBaslama>(
    `SELECT ${TARIH('h.baslangic_gun')} AS "baslangicGun", ${NULLU_ISO('h.kayit_ani')} AS an FROM uretim_emirleri_elle_hareket h
      WHERE h.uretim_emri_id = $1 AND h.tur = 'uretim' AND h.baslangic IS NULL AND (h.baslangic_gun IS NOT NULL OR h.bitis_gun IS NOT NULL)
     UNION ALL
     SELECT NULL, ${NULLU_ISO('i.baslama')} FROM uretim_emirleri_gecmis_giris x JOIN uretim_emirleri_is_emri i ON i.id = x.is_emri_id
      WHERE x.uretim_emri_id = $1 AND x.geri_alinan_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM uretim_emirleri_gecmis_giris y WHERE y.geri_alinan_id = x.id)`,
    [emirId],
  );
}

// 5526: bizdeki muayenenin süresi bilinmez; ilk kararından son kararına kadar geçen gün işleme çubuğu olarak çizilmez.
export function akisIsEmirleriGetir(db: Db, emirId: number): Promise<AkisIsEmriSatiri[]> {
  return db.sorgu<AkisIsEmriSatiri>(
    `SELECT i.id, i.op_no AS "opNo", i.sira, i.istasyon_id AS "istasyonId", i.fason_firma_id AS "fasonFirmaId", i.fason_firmasiz AS "fasonFirmasiz", i.termin_gun AS "terminGun",
            i.durum, ${NULLU_ISO("CASE WHEN i.muayene_yeri = 'bizde' THEN NULL ELSE i.baslama END")} AS baslama, ${NULLU_ISO('i.bitis')} AS bitis,
            i.birim_sure_dk::text AS "birimSureDk", i.ayar_suresi_dk::text AS "ayarSuresiDk", i.bagimlilik, i.devir_adedi AS "devirAdedi"
       FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = $1 ORDER BY i.sira`,
    [emirId],
  );
}

export function akisOlaylariGetir(db: Db, emirId: number): Promise<AkisOlaySatiri[]> {
  return db.sorgu<AkisOlaySatiri>(
    `SELECT "isEmriId", ${ISO('zaman')} AS zaman, olay, "durusNedeniId", "istasyonId", "kisiId", "baslatanKaynak" FROM (
       SELECT k.is_emri_id AS "isEmriId", k.zaman, k.olay, NULL::int AS "durusNedeniId", k.istasyon_id AS "istasyonId", k.kisi_id AS "kisiId",
              CASE WHEN k.olay = 'baslat' THEN k.baslatan_kaynak END AS "baslatanKaynak", 0 AS defter, k.id
         FROM uretim_kaydi k WHERE k.emir_id = $1
       UNION ALL
       SELECT o.is_emri_id, o.zaman, o.olay, o.durus_nedeni_id, o.istasyon_id, o.kisi_id, NULL, 1, o.id FROM uretim_olayi_gecerli o WHERE o.emir_id = $1
     ) t ORDER BY t.zaman, t.defter, t.id`,
    [emirId],
  );
}

// Adımların yer kullanımları (OEE'nin çalışma saatini okuduğu kayıt); açık kullanımda bitiş null, sıfır süreli kullanım satır vermez.
export function akisKullanimlariGetir(db: Db, isEmriIdleri: readonly number[]): Promise<AkisKullanimSatiri[]> {
  if (isEmriIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu<AkisKullanimSatiri>(
    `SELECT k.is_emri_id AS "isEmriId", ${ISO('k.baslama')} AS baslama, ${NULLU_ISO('k.bitis')} AS bitis
       FROM uretim_emirleri_makine_kullanimi k
      WHERE k.is_emri_id = ANY($1::int[]) AND (k.bitis IS NULL OR k.bitis > k.baslama) ORDER BY k.baslama, k.id`,
    [[...isEmriIdleri]],
  );
}

export function akisSayimlariGetir(db: Db, emirId: number): Promise<AkisSayimSatiri[]> {
  return db.sorgu<AkisSayimSatiri>(
    `SELECT s.is_emri_id AS "isEmriId", ${ISO('s.zaman')} AS zaman, s.tur, s.adet, s.duzeltme, s.refakat_partisi_id AS "refakatPartisiId",
            s.kisi_id AS "kisiId", s.hurda_nedeni_id AS "hurdaNedeniId"
       FROM uretim_sayimi s WHERE s.emir_id = $1 AND s.tur IN ('saglam', 'hurda') ORDER BY s.zaman, s.id`,
    [emirId],
  );
}

export function akisFasonGetir(db: Db, emirId: number): Promise<AkisFasonSatiri[]> {
  return db.sorgu<AkisFasonSatiri>(
    `SELECT h.id, h.is_emri_id AS "isEmriId", h.yon, ${ISO('h.zaman')} AS zaman, h.adet, h.hurda_adet AS "hurdaAdet", h.ters_hareket_id AS "tersHareketId"
       FROM uretim_emirleri_fason_hareketi h JOIN uretim_emirleri_is_emri i ON i.id = h.is_emri_id
      WHERE i.uretim_emri_id = $1 ORDER BY h.zaman, h.id`,
    [emirId],
  );
}

// Adım başına fasondaki adet (gidiş eksi dönüş); hareketi olmayan adım satır vermez.
export function fasondakiAdetler(db: Db, emirIdleri: readonly number[]): Promise<{ isEmriId: number; adet: number }[]> {
  return db.sorgu(
    `SELECT h.is_emri_id AS "isEmriId", sum(CASE WHEN h.yon = 'gidis' THEN h.adet ELSE -h.adet END)::int AS adet
       FROM uretim_emirleri_fason_hareketi h JOIN uretim_emirleri_is_emri i ON i.id = h.is_emri_id
      WHERE i.uretim_emri_id = ANY($1::int[]) GROUP BY h.is_emri_id`,
    [[...emirIdleri]],
  );
}

// Sayımın stok yansıması (terminal üretim girişi): adımın yeri (önceki adımlar sırayla ve son adım), girdileri ve emrin taşıdığı malzeme. Taşınan malzeme
// statü kuralıyla aynıdır: ilk adımın ilk girdisi (bileşen kayıt sırası); alt partide kök emrin ilk adımı.
// Dış kontrol adımları ve hatalı parçanın kalite ve rework adımları önceki listesinde yer almaz; öncüller emrin zincirindedir (stok-zinciri-kurallar.ts).
// sonAdim: emrin ürünü bu adımda çıkar. Üste birleşecek kolun son adımı değildir: kolun parçası üstün birleşme adımında sürer (4335).
// zincirDisi (4641 D3): hatalı parçanın kalite ya da rework adımı; sağlam sayımı stokta nötrdür. girdiIsEmriId: girdilerin okunduğu
// adım; emirdeki tekrar adımı hatalı adımın yerine geçer ve onun girdilerini alır (kopya bileşen taşımaz), öteki adım kendisi.
// yerineOpNo: sayımı hatalı adımın yerine geçen adımda (kabul kararının kalite adımı, emirdeki tekrar adımı) hatalı adımın op numarası.
export interface AdimUretimSatiri { uretimEmriId: number; opNo: number; oncekiOpNolari: number[]; oncekiMalzemeli: boolean[]; sonAdim: boolean; zincirDisi: boolean; yerineOpNo: number | null; girdiIsEmriId: number }
// 4641: hatalı parçanın kalite ve rework adımları parçanın stoktaki hâlini değiştirmez (dış kontrol gibi); stok zincirinde (önceki ve
// öncül listeleri) yer almaz. Yoksa kolun ya da tekrarın kopya adımı kendinden önce adım var sanır ve taşınan hammaddeyi girdi diye bir
// kez daha düşer (HATALI_ADIMI).
// 5103: rework ya da tekrar adımından bölünen partinin adımı kopyadır, hatalı kaydı üst emirdeki aslını gösterir. Asıl, üst emirlerdeki aynı
// numaralı adımların kayda bağlı ilk olanıdır; kayda bağlı ya da asılsız adım kendisidir. Üstteki adım ancak parti açılırken vardıysa (kimliği
// partinin bütün adımlarından küçükse) ve bölünen yerden sonraysa asıldır: partiye elle eklenen adım aynı numarayı almış olabilir.
// Üst işin adımı ayrı alt sorguda aranır (OFFSET 0): düz birleşimde plan bütün işleri tarayıp en son bu işe bağlıyordu (5618).
export const ASLI = (o: string) => `(CASE WHEN ${o}.tur NOT IN ('rework', 'ek') THEN ${o}.id ELSE COALESCE((WITH RECURSIVE asil(id, emir_id, bagli) AS (
                 SELECT ${o}.id, ${o}.uretim_emri_id, EXISTS (SELECT 1 FROM uretim_emirleri_hatali_kaydi h WHERE ${o}.id IN (h.kalite_is_emri_id, h.rework_is_emri_id, h.tekrar_is_emri_id))
                 UNION ALL SELECT a.id, a.uretim_emri_id, EXISTS (SELECT 1 FROM uretim_emirleri_hatali_kaydi h WHERE a.id IN (h.kalite_is_emri_id, h.rework_is_emri_id, h.tekrar_is_emri_id))
                   FROM asil CROSS JOIN LATERAL (SELECT ust.id, ust.uretim_emri_id FROM uretim_emri e JOIN uretim_emirleri_is_emri ust ON ust.uretim_emri_id = e.ust_emir_id AND ust.op_no = ${o}.op_no AND ust.tur = ${o}.tur
                          WHERE NOT asil.bagli AND e.id = asil.emir_id AND ust.sira >= e.bolunme_sira AND ust.id < (SELECT min(k.id) FROM uretim_emirleri_is_emri k WHERE k.uretim_emri_id = e.id) OFFSET 0) a)
               SELECT asil.id FROM asil WHERE asil.bagli), ${o}.id) END)`;
// 5083: tekrar işlenen parça yeniden hatalı ayrılırsa tekrar adımının da tekrarı olur; malzemesi ve yerine geçtiği adım en baştaki hatalı adımdır.
// Yinelemede satır tahmini şişer, düz birleşim hatalı kayıtlarının tamamını okur; ayrı alt sorgu (OFFSET 0) dizinden tek tek okur (5618).
const DIZINDEN = (sutun: string, kosul: string) => `(SELECT hd.${sutun} FROM uretim_emirleri_hatali_kaydi hd WHERE hd.${kosul} OFFSET 0)`;
const TEKRARIN_KOKU = (id: string) => `(WITH RECURSIVE t(id, derinlik) AS (
               SELECT ${id}, 0 UNION ALL SELECT hk.is_emri_id, t.derinlik + 1 FROM t CROSS JOIN LATERAL ${DIZINDEN('is_emri_id', 'tekrar_is_emri_id = t.id')} hk)
             SELECT t.id FROM t ORDER BY t.derinlik DESC, t.id LIMIT 1)`;
// Rework adımının tekrarı da reworktür (5085): parçanın hâlini değiştirmez, yerine geçtiği adım yoktur.
const HATALI_ADIMI = (o: string) => `EXISTS (SELECT 1 FROM (SELECT ${TEKRARIN_KOKU(ASLI(o))} AS id) asli JOIN uretim_emirleri_hatali_kaydi h ON asli.id IN (h.kalite_is_emri_id, h.rework_is_emri_id))`;
// 5346: parçanın rework ya da kalite adımından sonra yeniden işleneceği adım: emir yolunda tekrar adımı, kolda hatalı adımla aynı OP'deki adım.
// Başka adımda null.
export const REWORKUN_TEKRARI = (o: string) => `(SELECT COALESCE(h.tekrar_is_emri_id, (SELECT a.id FROM uretim_emirleri_is_emri a JOIN uretim_emirleri_is_emri x ON x.id = h.is_emri_id
                 WHERE a.uretim_emri_id = ${o}.uretim_emri_id AND a.op_no = x.op_no ORDER BY a.id LIMIT 1)) FROM (SELECT ${TEKRARIN_KOKU(ASLI(o))} AS id) asli
               JOIN uretim_emirleri_hatali_kaydi h ON asli.id IN (h.kalite_is_emri_id, h.rework_is_emri_id) ORDER BY h.id LIMIT 1)`;
const YERINE_OP_NO = (o: string) => `(SELECT a.op_no FROM uretim_emirleri_hatali_kaydi h JOIN uretim_emirleri_is_emri a ON a.id = ${TEKRARIN_KOKU('h.is_emri_id')}
               WHERE (h.tekrar_is_emri_id = ${ASLI(o)} OR (h.kalite_is_emri_id = ${o}.id AND h.karar IN ('kabul', 'sartli_kabul') AND h.iptal_zamani IS NULL))
                 AND NOT EXISTS (SELECT 1 FROM uretim_emirleri_hatali_kaydi r WHERE r.rework_is_emri_id = a.id) LIMIT 1)`;
// 4641 D2: kolun önceki adımları, üst emirlerin bölünmeden önceki adımlarıyla başlar (iç içe kolda en üstten aşağı). Kol, parçayı üst
// emrin o adımlarından geçmiş hâliyle alır; yoksa kolun ilk adımı rotanın ilk adımı sanılır ve hammaddeyi taşınan diye çeker (parça yerine).
// 4641 D3: emirdeki tekrar adımı hatalı adımın yerine geçer: hatalı parça o adımdan geçmiş sayılmaz, önceki listesinde hatalı adım yoktur.
// 4694: kolun hatalı parçası kabul edildiyse hatalı adımı üst emirde geçmiştir (kolda tekrar adımı kalkar); kolun sonraki adımı onu görür.
// 4735: kardeş açılan kolda hatalı adım öteki koldadır; üst emirdeki karşılığı bölünen adımdır. Kol açılmadan karar verilen hatalı adım (5058) işin
// kendisindedir, üst emirde aranmaz. Kol tekrar adımından ayrıldıysa parçası o hatalı adımdan üst emirde de geçmemiştir (5073).
// Tekrarda yeniden hatalı çıkan parça ne ilk hatalı adımdan ne de önceki tekrardan geçmiştir: adımın tekrarları zincirle bulunur.
const TEKRARLARI = (o: string) => `(WITH RECURSIVE tekrar(id) AS (
           SELECT h.tekrar_is_emri_id FROM uretim_emirleri_hatali_kaydi h WHERE h.is_emri_id = ${o}.id AND h.tekrar_is_emri_id IS NOT NULL
           UNION SELECT h.tekrar_is_emri_id FROM tekrar CROSS JOIN LATERAL ${DIZINDEN('tekrar_is_emri_id', 'is_emri_id = tekrar.id AND tekrar_is_emri_id IS NOT NULL')} h)
         SELECT a.id, a.uretim_emri_id, a.sira FROM tekrar JOIN uretim_emirleri_is_emri a ON a.id = tekrar.id)`;
// 5091: hatalı parça kolun son adımında ayrılınca yeni kol onun altına değil yanına açılır; parça üstün bölündüğü yerden değil, o kolun hatalı
// adımına kadar geçtiklerinden gelir.
const AYRILDIGI_YER = (e: string) => `(SELECT COALESCE(k.emir_id, ${e}.ust_emir_id) AS emir_id, COALESCE(k.sira, ${e}.bolunme_sira) AS sira
           FROM (SELECT 1) tek LEFT JOIN LATERAL (
             SELECT ki.uretim_emri_id AS emir_id, ki.sira FROM uretim_emirleri_hatali_kaydi kh JOIN uretim_emirleri_is_emri ki ON ki.id = kh.is_emri_id
               JOIN uretim_emri ke ON ke.id = ki.uretim_emri_id
              WHERE kh.hedef_emir_id = ${e}.id AND ke.id <> ${e}.id AND ke.ust_emir_id = ${e}.ust_emir_id ORDER BY kh.id LIMIT 1) k ON true
          WHERE ${e}.ust_emir_id IS NOT NULL)`;
// oncekiMalzemeli (5470): aynı sırada, o adımda malzeme yazılı mı. Numara yetmez, kola eklenen adım üstteki bir adımın numarasını alabilir; tekrar
// adımının malzemesi hatalı adımdadır.
const ONCEKILER = (is: string) => `(SELECT COALESCE(array_agg(z.op_no ORDER BY z.d, z.sira), '{}') AS op_nolari, COALESCE(array_agg(EXISTS (
           SELECT 1 FROM uretim_emirleri_is_emri_bileseni b WHERE b.is_emri_id = z.girdi_id) ORDER BY z.d, z.sira), '{}') AS malzemeli FROM (
         WITH RECURSIVE ata(emir_id, sinir, derinlik, kol_id) AS (
           SELECT y.emir_id, y.sira, 1, e.id FROM uretim_emri e CROSS JOIN LATERAL ${AYRILDIGI_YER('e')} y WHERE e.id = ${is}.uretim_emri_id
           UNION ALL SELECT y.emir_id, y.sira, ata.derinlik + 1, u.id FROM ata JOIN uretim_emri u ON u.id = ata.emir_id CROSS JOIN LATERAL ${AYRILDIGI_YER('u')} y)
         SELECT o.op_no, -ata.derinlik AS d, o.sira, ${TEKRARIN_KOKU(ASLI('o'))} AS girdi_id FROM ata JOIN uretim_emirleri_is_emri o ON o.uretim_emri_id = ata.emir_id
              AND (o.sira < ata.sinir OR EXISTS (SELECT 1 FROM uretim_emirleri_hatali_kaydi h
                WHERE h.hedef_emir_id = ata.kol_id AND (h.is_emri_id = o.id OR (o.sira = ata.sinir AND h.uretim_emri_id NOT IN (ata.emir_id, ata.kol_id))) AND h.karar IN ('kabul', 'sartli_kabul') AND h.iptal_zamani IS NULL))
          WHERE NOT o.kontrol_disi AND NOT ${HATALI_ADIMI('o')}
            AND (NOT EXISTS (SELECT 1 FROM ${TEKRARLARI('o')} t WHERE t.uretim_emri_id = ata.emir_id AND t.sira >= ata.sinir)
              OR EXISTS (SELECT 1 FROM uretim_emirleri_hatali_kaydi h WHERE h.hedef_emir_id = ata.kol_id AND h.is_emri_id = o.id AND h.karar IN ('kabul', 'sartli_kabul') AND h.iptal_zamani IS NULL))
         UNION ALL SELECT o.op_no, 0, o.sira, ${TEKRARIN_KOKU(ASLI('o'))} FROM uretim_emirleri_is_emri o
          WHERE o.uretim_emri_id = ${is}.uretim_emri_id AND o.sira < ${is}.sira AND NOT o.kontrol_disi AND NOT ${HATALI_ADIMI('o')}
            AND NOT EXISTS (SELECT 1 FROM ${TEKRARLARI('o')} t WHERE t.id = ${is}.id)) z)`;
// 5091: üstün son adımında parça hatalı ayrılınca arkasına kalite, rework ve tekrar adımı eklenir, kolun katılacağı yer de oraya kayar. Üstlerde
// katılacağı yerden sonra yalnız hatalı parça adımları kaldıysa ve son rota adımı kolun kendisindeyse (ya da parça onu kalite kararıyla geçtiyse)
// emrin ürünü kolun son adımında çıkar. Son rota adımı kolda değilse (rework'ten bölünen parti) parçanın tekrarı üstte yapılacaktır.
const HATALI_DISI = (s: string) => `NOT EXISTS (SELECT 1 FROM uretim_emirleri_hatali_kaydi h WHERE ${s}.id IN (h.kalite_is_emri_id, h.rework_is_emri_id, h.tekrar_is_emri_id))`;
export const KATILDIGI_YERDE_IS_YOK = (emir: string) => `NOT EXISTS (WITH RECURSIVE katilim(ust_id, op_no) AS (
                  SELECT e.ust_emir_id, e.birlesme_op_no FROM uretim_emri e WHERE e.id = ${emir} AND e.birlesme_op_no IS NOT NULL
                  UNION ALL SELECT e.ust_emir_id, e.birlesme_op_no FROM katilim k JOIN uretim_emri e ON e.id = k.ust_id WHERE e.birlesme_op_no IS NOT NULL)
                SELECT 1 FROM katilim k LEFT JOIN LATERAL (SELECT s.op_no FROM uretim_emirleri_is_emri s WHERE s.uretim_emri_id = k.ust_id AND ${HATALI_DISI('s')}
                    ORDER BY s.sira DESC LIMIT 1) son ON true
                 WHERE EXISTS (SELECT 1 FROM uretim_emirleri_is_emri s WHERE s.uretim_emri_id = k.ust_id AND s.op_no >= k.op_no AND ${HATALI_DISI('s')})
                    OR NOT (EXISTS (SELECT 1 FROM uretim_emirleri_is_emri s WHERE s.uretim_emri_id = ${emir} AND s.op_no = son.op_no AND s.tur <> 'rework')
                         OR EXISTS (SELECT 1 FROM uretim_emirleri_hatali_kaydi h JOIN uretim_emirleri_is_emri s ON s.id = ${TEKRARIN_KOKU('h.is_emri_id')}
                                     WHERE h.hedef_emir_id = ${emir} AND h.uretim_emri_id <> ${emir} AND s.op_no = son.op_no)))`;
const SON_ADIM = (o: string) => `(NOT EXISTS (SELECT 1 FROM uretim_emirleri_is_emri s WHERE s.uretim_emri_id = ${o}.uretim_emri_id AND s.sira > ${o}.sira AND ${HATALI_DISI('s')})
              AND ${KATILDIGI_YERDE_IS_YOK(`${o}.uretim_emri_id`)})`;
export async function katildigiYerdeIsYok(db: Db, emirId: number): Promise<boolean> {
  return (await db.tek<{ yok: boolean }>(`SELECT ${KATILDIGI_YERDE_IS_YOK('$1::int')} AS yok`, [emirId]))!.yok;
}
export function adimUretimSatiriGetir(db: Db, isEmriId: number): Promise<AdimUretimSatiri | null> {
  return db.tek<AdimUretimSatiri>(
    `SELECT i.uretim_emri_id AS "uretimEmriId", i.op_no AS "opNo",
            onceki.op_nolari AS "oncekiOpNolari", onceki.malzemeli AS "oncekiMalzemeli",
            ${SON_ADIM('i')} AS "sonAdim",
            ${HATALI_ADIMI('i')} AS "zincirDisi",
            ${YERINE_OP_NO('i')} AS "yerineOpNo",
            ${TEKRARIN_KOKU(ASLI('i'))} AS "girdiIsEmriId"
       FROM uretim_emirleri_is_emri i CROSS JOIN LATERAL ${ONCEKILER('i')} onceki WHERE i.id = $1`,
    [isEmriId],
  );
}
// Emirlerin bütün adımları, stok zincirini kuracak ham hâliyle (stokZinciri). Dallı emir bölünmüş işse üst emirlerin adımları da gelir.
// derinlik: 0 emrin kendisi, 1 üstü. bolunmeSira ve birlesmeOpNo bir alttaki işin bu emirden bölündüğü ve ona katılacağı yerdir; kardes: o iş
// bu emirden değil, kardeşinden ayrılmış hatalı parçadır (4735); kabul: hatalı parçası kabul edildiği için o işte geçilmiş sayılan adım (4694).
export function zincirAdimlariGetir(db: Db, emirIdleri: readonly number[]): Promise<ZincirAdimSatiri[]> {
  return db.sorgu<ZincirAdimSatiri>(
    `WITH RECURSIVE ata(kok, emir_id, alt_id, derinlik, sinir, birlesme_op_no) AS (
       SELECT e.id, e.id, NULL::int, 0, NULL::int, NULL::int FROM uretim_emri e WHERE e.id = ANY($1::int[])
       UNION ALL
       SELECT a.kok, e.ust_emir_id, e.id, a.derinlik + 1, e.bolunme_sira, e.birlesme_op_no FROM ata a JOIN uretim_emri e ON e.id = a.emir_id
        WHERE e.ust_emir_id IS NOT NULL
          AND EXISTS (SELECT 1 FROM uretim_emirleri_is_emri i JOIN uretim_emirleri_is_emri_dali d ON d.is_emri_id = i.id WHERE i.uretim_emri_id = a.kok))
     SELECT a.kok AS "kokEmirId", a.emir_id AS "emirId", a.derinlik, a.sinir AS "bolunmeSira", a.birlesme_op_no AS "birlesmeOpNo",
            EXISTS (SELECT 1 FROM uretim_emirleri_hatali_kaydi h WHERE h.hedef_emir_id = a.alt_id AND h.uretim_emri_id NOT IN (a.emir_id, a.alt_id) AND h.iptal_zamani IS NULL) AS kardes,
            i.id, i.sira, i.op_no AS "opNo", i.operasyon_tipi_id AS "operasyonTipiId", d.dal, d.adet_carpani AS "adetCarpani",
            i.kontrol_disi AS "kontrolDisi", ${HATALI_ADIMI('i')} AS hatali,
            EXISTS (SELECT 1 FROM uretim_emirleri_hatali_kaydi h WHERE h.hedef_emir_id = a.alt_id AND h.is_emri_id = i.id
                       AND h.karar IN ('kabul', 'sartli_kabul') AND h.iptal_zamani IS NULL) AS kabul,
            CASE WHEN d.is_emri_id IS NULL THEN NULL
                 ELSE ARRAY(SELECT o.oncul_is_emri_id FROM uretim_emirleri_is_emri_onculu o WHERE o.is_emri_id = i.id ORDER BY o.oncul_is_emri_id) END AS onculler,
            COALESCE((SELECT json_agg(json_build_object('malzemeNo', b.malzeme_no, 'miktar', b.miktar::text) ORDER BY b.id)
                        FROM uretim_emirleri_is_emri_bileseni b WHERE b.is_emri_id = CASE WHEN y.tekrar THEN ${TEKRARIN_KOKU('asli.id')} ELSE i.id END), '[]'::json) AS girdiler,
            y.is_emri_id AS "hataliAdimId", nullif(asli.id, i.id) AS "asilId"
       FROM ata a JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = a.emir_id
       LEFT JOIN uretim_emirleri_is_emri_dali d ON d.is_emri_id = i.id
       CROSS JOIN LATERAL (SELECT CASE WHEN d.is_emri_id IS NULL THEN i.id ELSE ${ASLI('i')} END AS id OFFSET 0) asli
       LEFT JOIN LATERAL (SELECT h.is_emri_id, h.tekrar_is_emri_id IS NOT DISTINCT FROM asli.id AS tekrar FROM uretim_emirleri_hatali_kaydi h
                           WHERE asli.id IN (h.kalite_is_emri_id, h.tekrar_is_emri_id) AND h.hedef_emir_id = h.uretim_emri_id AND h.iptal_zamani IS NULL LIMIT 1) y ON true
      ORDER BY a.kok, a.derinlik, i.sira`,
    [[...new Set(emirIdleri)]],
  );
}
export function adimGirdileriGetir(db: Db, isEmriId: number): Promise<{ malzemeNo: number; miktar: string }[]> {
  return adimBirKez(db, 'adimGirdileriGetir', [isEmriId], () => db.sorgu(
    'SELECT malzeme_no AS "malzemeNo", miktar::text AS miktar FROM uretim_emirleri_is_emri_bileseni WHERE is_emri_id = $1 ORDER BY id', [isEmriId],
  ));
}
export function tasinanGirdiGetir(db: Db, uretimEmriId: number): Promise<{ malzemeNo: number; miktar: string } | null> {
  return emirBirKez(db, 'tasinanGirdiGetir', [uretimEmriId], () => db.tek(
    `WITH RECURSIVE kok AS (
       SELECT id, ust_emir_id FROM uretim_emri WHERE id = $1
       UNION ALL SELECT e.id, e.ust_emir_id FROM uretim_emri e JOIN kok ON e.id = kok.ust_emir_id
     )
     SELECT b.malzeme_no AS "malzemeNo", b.miktar::text AS miktar
       FROM kok JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = kok.id JOIN uretim_emirleri_is_emri_bileseni b ON b.is_emri_id = i.id
      WHERE kok.ust_emir_id IS NULL
      ORDER BY i.sira, b.id LIMIT 1`,
    [uretimEmriId],
  ));
}

export interface BitenIsEmriSatiri {
  isEmriId: number;
  uretimEmriId: number;
  istasyonId: number | null;
  saglamAdet: number | null;
  bitis: string;
}

// Pencerede [baslangic, bitis) biten iş emirleri, bitiş sırasıyla; istasyon listesi verilirse yalnız onlardaki.
export function bitenIsEmirleriGetir(db: Db, baslangic: string, bitis: string, istasyonIdleri: readonly number[] | null): Promise<BitenIsEmriSatiri[]> {
  return db.sorgu(
    `SELECT i.id AS "isEmriId", i.uretim_emri_id AS "uretimEmriId", i.istasyon_id AS "istasyonId", i.saglam_adet AS "saglamAdet",
            ${ISO('i.bitis')} AS bitis
       FROM uretim_emirleri_is_emri i
      WHERE i.durum = 'tamam' AND i.bitis >= $1::timestamptz AND i.bitis < $2::timestamptz
        AND ($3::int[] IS NULL OR i.istasyon_id = ANY($3::int[]))
      ORDER BY i.bitis, i.id`,
    [baslangic, bitis, istasyonIdleri === null ? null : [...istasyonIdleri]],
  );
}

export interface FasonGecmisSatiri {
  isEmriId: number;
  malzemeNo: number | null;
  operasyonTipiId: number;
  firmaId: number;
  adet: number;
  ilkGidis: string;
  sonDonus: string;
  terminGun: number | null;
}

// Satın almanın fason süresi tahmini (CA-2): en az bir gidişi ve dönüşü olan fason iş emirleri; bitmiş ve arşivdeki dahil, iptal emir hariç.
export function fasonGecmisiGetir(db: Db, secim: { firmaId: number | null; malzemeNo: number | null; sonGun: number | null }): Promise<FasonGecmisSatiri[]> {
  return db.sorgu<FasonGecmisSatiri>(
    `SELECT i.id AS "isEmriId", e.malzeme_no AS "malzemeNo", i.operasyon_tipi_id AS "operasyonTipiId", i.fason_firma_id AS "firmaId",
       h.gonderilen AS adet, ${ISO('h.ilk_gidis')} AS "ilkGidis", ${ISO('h.son_donus')} AS "sonDonus", i.termin_gun AS "terminGun"
     FROM uretim_emirleri_is_emri i
     JOIN uretim_emri e ON e.id = i.uretim_emri_id
     JOIN LATERAL (
       SELECT min(f.zaman) FILTER (WHERE f.yon = 'gidis' AND f.ters_hareket_id IS NULL
                AND f.adet + COALESCE((SELECT sum(t.adet) FROM uretim_emirleri_fason_hareketi t WHERE t.ters_hareket_id = f.id), 0) > 0) AS ilk_gidis,
              max(f.zaman) FILTER (WHERE f.yon = 'donus') AS son_donus,
         (sum(f.adet) FILTER (WHERE f.yon = 'gidis'))::int AS gonderilen
       FROM uretim_emirleri_fason_hareketi f WHERE f.is_emri_id = i.id
     ) h ON h.ilk_gidis IS NOT NULL AND h.son_donus IS NOT NULL
     WHERE i.fason_firma_id IS NOT NULL AND e.durum <> 'iptal'
       AND ($1::int IS NULL OR i.fason_firma_id = $1) AND ($2::int IS NULL OR e.malzeme_no = $2)
       AND ($3::int IS NULL OR h.ilk_gidis >= now() - make_interval(days => $3))
     ORDER BY i.id`,
    [secim.firmaId, secim.malzemeNo, secim.sonGun],
  );
}

// Proje maliyeti (197 a): projenin emirlerinin iş emirleri, iptal edilmiş emir hariç (arşivdeki dahil: maliyeti projede kalır).
// 4391: üst kaydın (4282) bitmemiş adımları hiç çalışmaz, iş partilerdedir; dağıtımdan önce biten adımları gerçek iştir, kalır.
export interface ProjeIsEmriSatiri {
  isEmriId: number; uretimEmriId: number; emirNo: string; opNo: number; istasyonId: number | null;
  makineId: number | null; kisiId: number | null; fasonFirmaId: number | null; fasonFirmasiz: boolean; adet: number; saglam: number | null;
  birimSureDk: string | null; ayarSureDk: string | null; durum: 'bekliyor' | 'calisiyor' | 'tamam' | 'iptal'; emirDurumu: EmirDurumu; bitis: string | null;
  siparisSatiriId: number | null; emirTuru: EmirTuru;
}
export function projeninIsEmirleriGetir(db: Db, projeId: number): Promise<ProjeIsEmriSatiri[]> {
  return db.sorgu(
    `SELECT i.id AS "isEmriId", e.id AS "uretimEmriId", e.emir_no AS "emirNo", i.op_no AS "opNo", i.istasyon_id AS "istasyonId",
            i.makine_id AS "makineId", i.kisi_id AS "kisiId", i.fason_firma_id AS "fasonFirmaId", i.fason_firmasiz AS "fasonFirmasiz", e.adet, i.saglam_adet AS saglam,
            i.birim_sure_dk::text AS "birimSureDk", i.ayar_suresi_dk::text AS "ayarSureDk", i.durum, e.durum AS "emirDurumu", ${NULLU_ISO('i.bitis')} AS bitis,
            e.siparis_satiri_id AS "siparisSatiriId", e.emir_turu AS "emirTuru"
       FROM uretim_emirleri_is_emri i JOIN uretim_emri e ON e.id = i.uretim_emri_id
      WHERE e.proje_id = $1 AND e.durum <> 'iptal' AND NOT (e.ust_kayit AND i.durum <> 'tamam') AND NOT ${GIZLI_ADIM('i')}
      ORDER BY e.id, i.sira`,
    [projeId],
  );
}

// Gerçekleşen süreler (saniye): işleme makine kullanımından, ayar iş emrinin son ayar olayından ilk kullanımına (kullanım yoksa şimdiye;
// ayar olayı yoksa null, sıfır uydurulmaz; hazırlık duruşunu çağıran düşer), katılım kişi başına; açık aralık şimdiye kadar sayılır.
export function isEmriSureleriGetir(db: Db, idler: readonly number[]): Promise<{ isEmriId: number; islemeSn: number; ayarBasi: string | null; ayarSonu: string; katilim: { kisiId: number; saniye: number }[] }[]> {
  return db.sorgu(
    `WITH ie AS (SELECT unnest($1::int[]) AS id),
          ku AS (SELECT k.is_emri_id AS id, sum(extract(epoch FROM COALESCE(k.bitis, clock_timestamp()) - k.baslama)) AS sn, min(k.baslama) AS ilk
                   FROM uretim_emirleri_makine_kullanimi k WHERE k.is_emri_id = ANY($1::int[]) GROUP BY k.is_emri_id),
          ay AS (SELECT o.is_emri_id AS id, max(o.zaman) AS bas FROM uretim_olayi o LEFT JOIN ku ON ku.id = o.is_emri_id
                  WHERE o.is_emri_id = ANY($1::int[]) AND o.olay = 'ayar' AND o.zaman <= COALESCE(ku.ilk, clock_timestamp()) GROUP BY o.is_emri_id),
          ka AS (SELECT is_emri_id AS id, kisi_id, sum(extract(epoch FROM COALESCE(cikis, clock_timestamp()) - giris)) AS sn
                   FROM uretim_emirleri_katilim WHERE is_emri_id = ANY($1::int[]) GROUP BY is_emri_id, kisi_id)
     SELECT ie.id AS "isEmriId", round(COALESCE(ku.sn, 0))::int AS "islemeSn",
            ${NULLU_ISO('ay.bas')} AS "ayarBasi", ${ISO('COALESCE(ku.ilk, clock_timestamp())')} AS "ayarSonu",
            COALESCE((SELECT json_agg(json_build_object('kisiId', ka.kisi_id, 'saniye', round(ka.sn)::int) ORDER BY ka.kisi_id) FROM ka WHERE ka.id = ie.id), '[]') AS katilim
       FROM ie JOIN uretim_emirleri_is_emri i ON i.id = ie.id
       LEFT JOIN ku ON ku.id = ie.id LEFT JOIN ay ON ay.id = ie.id`,
    [[...new Set(idler)]],
  );
}


// Hazırlık muafiyeti (264 a): yalnız ekleme; aynı madde aynı yerde bir kez (benzersiz dizin).
export interface MuafiyetSatiri { madde: 'cnc' | 'ozel-proses'; isEmriId: number | null; kisiId: number; gerekce: string; zaman: string }
export function muafiyetler(db: Db, uretimEmriId: number): Promise<MuafiyetSatiri[]> {
  return emirBirKez(db, 'muafiyetler', [uretimEmriId], () => db.sorgu<MuafiyetSatiri>(
    `SELECT madde, is_emri_id AS "isEmriId", kisi_id AS "kisiId", gerekce, ${ISO('zaman')} AS zaman FROM uretim_emirleri_hazirlik_muafiyeti
      WHERE uretim_emri_id = $1 ORDER BY id`, [uretimEmriId],
  ));
}
export function emirlerinMuafiyetleri(db: Db, emirIdleri: readonly number[]): Promise<(MuafiyetSatiri & { uretimEmriId: number })[]> {
  return db.sorgu(
    `SELECT uretim_emri_id AS "uretimEmriId", madde, is_emri_id AS "isEmriId", kisi_id AS "kisiId", gerekce, ${ISO('zaman')} AS zaman
       FROM uretim_emirleri_hazirlik_muafiyeti WHERE uretim_emri_id = ANY($1::int[]) ORDER BY id`, [[...emirIdleri]],
  );
}
export function muafiyetEkle(db: Db, m: { uretimEmriId: number; isEmriId: number | null; madde: string; kisiId: number; gerekce: string }): Promise<unknown> {
  return db.sorgu(
    'INSERT INTO uretim_emirleri_hazirlik_muafiyeti (uretim_emri_id, is_emri_id, madde, kisi_id, gerekce) VALUES ($1, $2, $3, $4, $5)',
    [m.uretimEmriId, m.isEmriId, m.madde, m.kisiId, m.gerekce],
  );
}

// Kart başına adım sayımı (Soru 136 a): toplam, adımın tükettiği bütün parça (sağlam, karar bekleyen, red, hurda); sağlam, sonraki adıma geçen;
// kayip, kartın adedinden düşen (hurda ve red, 3337-3 a).
export function kartSayimlariGetir(db: Db, emirId: number, kartIdleri: readonly number[]): Promise<{ isEmriId: number; kartId: number; saglam: number; kayip: number; toplam: number }[]> {
  return db.sorgu(
    `SELECT is_emri_id AS "isEmriId", refakat_partisi_id AS "kartId",
            coalesce(sum(adet) FILTER (WHERE tur = 'saglam'), 0)::int AS saglam,
            coalesce(sum(adet) FILTER (WHERE tur IN ('hurda', 'red')), 0)::int AS kayip, sum(adet)::int AS toplam
       FROM uretim_sayimi WHERE emir_id = $1 AND refakat_partisi_id = ANY($2::int[]) AND is_emri_id IS NOT NULL
      GROUP BY is_emri_id, refakat_partisi_id`,
    [emirId, [...kartIdleri]],
  );
}

/* ---------------- paralel adım (kart 639) ---------------- */

// hatali: adımda girilmiş bütün hatalı parça kaydı; hataliEmirde: bunlardan kol açmadan emrin kendisinde kalanı (1188). Kola ayrılan adet
// adıma girenden düşer (adimaGiren), tüketime yalnız emirde kalan girer. kalitede: kararı verilmemiş hatalı (4694).
// ayrilan: karar bekleyenin sınır dışı ölçümle ayrılmış bölümü.
export interface AdimSayaci { isEmriId: number; saglam: number; hurda: number; kararBekliyor: number; ayrilan: number; red: number; hatali: number; hataliEmirde: number; kalitede: number }

// 1188: hatalı kaydının adım başına toplamı; adimSayaclariGetir ve adimDurumlariGetir aynı tanımı kullanır.
const HATALI_TOPLAMI = `SELECT sum(adet) AS hatali, sum(adet) FILTER (WHERE hedef_emir_id = uretim_emri_id) AS emirde, sum(adet) FILTER (WHERE karar IS NULL) AS kalitede
  FROM uretim_emirleri_hatali_kaydi WHERE is_emri_id = i.id AND iptal_zamani IS NULL`;

// Adım başına net sayaç (düzeltme dahil); sayımı ve hatalı kaydı olmayan adım satır vermez.
export function adimSayaclariGetir(db: Db, isEmriIdleri: readonly number[]): Promise<AdimSayaci[]> {
  if (isEmriIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu<AdimSayaci>(
    `SELECT i.id AS "isEmriId",
            COALESCE(s.saglam, 0)::int AS saglam, COALESCE(s.hurda, 0)::int AS hurda,
            COALESCE(s.kb, 0)::int AS "kararBekliyor", COALESCE(s.ayrilan, 0)::int AS ayrilan, COALESCE(s.red, 0)::int AS red,
            COALESCE(h.hatali, 0)::int AS hatali, COALESCE(h.emirde, 0)::int AS "hataliEmirde", COALESCE(h.kalitede, 0)::int AS kalitede
       FROM unnest($1::int[]) AS i(id)
       LEFT JOIN LATERAL (
         SELECT count(*) AS n, sum(adet) FILTER (WHERE tur = 'saglam') AS saglam, sum(adet) FILTER (WHERE tur = 'hurda') AS hurda,
                sum(adet) FILTER (WHERE tur = 'karar_bekliyor') AS kb, sum(adet) FILTER (WHERE tur = 'karar_bekliyor' AND ayirma_id IS NOT NULL) AS ayrilan,
                sum(adet) FILTER (WHERE tur = 'red') AS red
           FROM uretim_sayimi WHERE is_emri_id = i.id) s ON true
       LEFT JOIN LATERAL (${HATALI_TOPLAMI}) h ON true
      WHERE s.n > 0 OR h.hatali IS NOT NULL`,
    [[...new Set(isEmriIdleri)]],
  );
}

// 4695 D5: adımda verilen andan önce sayım yazılmış mı.
export const andanOnceSayimVarMi = async (db: Db, isEmriId: number, an: string): Promise<boolean> =>
  (await db.tek<{ var: boolean }>('SELECT EXISTS (SELECT 1 FROM uretim_sayimi WHERE is_emri_id = $1 AND zaman < $2::timestamptz) AS var', [isEmriId, an]))?.var === true;

// Adımın son olayı (ayar hariç): adımın çalışma hâli buradan türer. İş emirsiz eski emirde adım null'dır.
export function adimSonOlayi(db: Db, emirId: number, isEmriId: number | null): Promise<OlaySatiri | null> {
  return db.tek<OlaySatiri>(
    `SELECT emir_id AS "emirId", olay, durus_nedeni_id AS "durusNedeniId", ${ISO('zaman')} AS zaman
       FROM uretim_olayi_gecerli WHERE emir_id = $1 AND is_emri_id IS NOT DISTINCT FROM $2::int AND olay <> 'ayar' ORDER BY id DESC LIMIT 1`,
    [emirId, isEmriId],
  );
}

// Emir başlamış kalırken istasyonu öncü adıma geçer (bir adım bitti, öteki sürüyor).
export function emirIstasyonunuYaz(db: Db, id: number, istasyonId: number): Promise<unknown> {
  return db.sorgu('UPDATE uretim_emri SET istasyon_id = $2, surum = surum + 1 WHERE id = $1', [id, istasyonId]);
}

export interface AdimDurumSatiri {
  id: number;
  emirId: number;
  sira: number;
  opNo: number;
  ad: string;
  istasyonId: number | null;
  makineId: number | null;
  fasonFirmaId: number | null;
  fasonFirmasiz: boolean;
  durum: 'bekliyor' | 'calisiyor' | 'tamam' | 'iptal';
  bagimlilik: 'bekleyen' | 'akisli' | 'bagimsiz';
  devirAdedi: number | null;
  saglamAdet: number | null;
  saglam: number;
  hurda: number;
  kararBekliyor: number;
  hatali: number;
  hataliEmirde: number;
  sonOlay: 'duraklat' | 'durdur' | 'devam' | null;
  // Bölünmüş ya da kol emir: adıma giren parti hesabı ister, listede eksik gösterilmez.
  partili: boolean;  onculler: AdimOnculu[] | null; adetCarpani: number | null;
  // 4366 a: adımdan sonraki bekleme (ardıl başlatılabilir listesinde bekleme bitişi için).
  bitis: string | null; beklemeDk: string | null;
  // 5526: bizdeki kaynağında muayene; kararı bekler, iki karar arasında açık iş sayılmaz.
  bizdeMuayene: boolean;
}

// Emirlerin bütün adımları, sayaçları ve son olaylarıyla tek sorguda (liste okuması sorgu sayısını adım sayısıyla büyütmez).
export function adimDurumlariGetir(db: Db, emirIdleri: readonly number[]): Promise<AdimDurumSatiri[]> {
  if (emirIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu<AdimDurumSatiri>(
    `SELECT i.id, i.uretim_emri_id AS "emirId", i.sira, i.op_no AS "opNo", i.ad, i.istasyon_id AS "istasyonId", i.makine_id AS "makineId",
            i.fason_firma_id AS "fasonFirmaId", i.fason_firmasiz AS "fasonFirmasiz", i.durum, i.bagimlilik, i.devir_adedi AS "devirAdedi", i.saglam_adet AS "saglamAdet",
            COALESCE(s.saglam, 0)::int AS saglam, COALESCE(s.hurda, 0)::int AS hurda, COALESCE(s.kb, 0)::int AS "kararBekliyor",
            COALESCE(h.hatali, 0)::int AS hatali, COALESCE(h.emirde, 0)::int AS "hataliEmirde",
            (SELECT o.olay FROM uretim_olayi o WHERE o.is_emri_id = i.id AND o.olay <> 'ayar' ORDER BY o.id DESC LIMIT 1) AS "sonOlay",
            (e.ust_emir_id IS NOT NULL OR EXISTS (SELECT 1 FROM uretim_emri a WHERE a.ust_emir_id = e.id)) AS partili, ${DAL_VE_ONCUL},
            ${NULLU_ISO('i.bitis')} AS bitis, i.bekleme_dk::text AS "beklemeDk", COALESCE(i.muayene_yeri = 'bizde', false) AS "bizdeMuayene"
       FROM uretim_emirleri_is_emri i
       JOIN uretim_emri e ON e.id = i.uretim_emri_id
       LEFT JOIN LATERAL (
         SELECT sum(adet) FILTER (WHERE tur = 'saglam') AS saglam, sum(adet) FILTER (WHERE tur = 'hurda') AS hurda,
                sum(adet) FILTER (WHERE tur = 'karar_bekliyor') AS kb
           FROM uretim_sayimi WHERE is_emri_id = i.id) s ON true
       LEFT JOIN LATERAL (${HATALI_TOPLAMI}) h ON true
      WHERE i.uretim_emri_id = ANY($1::int[])
      ORDER BY i.uretim_emri_id, i.sira`,
    [[...emirIdleri]],
  );
}

export interface AsimSatiri { sayimId: number; isEmriId: number; opNo: number; kisiId: number; adet: number; oncekiSaglam: number; zaman: string }

// 647 a: adımın sayımı önceki adımın o anki sağlamını aştığında yazılmıştır; aşan satır, bu adımın koşu toplamının o ana kadar öncülde
// sayılan sağlamı geçtiği satırdır. Bu adımda sağlam ve karar bekleyen, öncülde sağlam sayılır (sonraki adıma geçen). Kalite kararı satırı
// (karar bekleyenden sağlama geçiş) toplamı değiştirmediği için aşan satır sayılmaz. Bağımsız adımda, ilk adımda ve dal başında aşım yoktur.
// Öncül (B-3): dal satırı olan adımda öncül listesi (birden çok öncülde en az gelen, 1257 a çarpanıyla bu adımın birimine çevrilmiş,
// aşağı yuvarlanmış), olmayan eski adımda sırası bir küçük olan adım (kurallar.ts adetOnculleri ile aynı).
export function asimlarGetir(db: Db, emirId: number, isEmriId: number): Promise<AsimSatiri[]> {
  return db.sorgu<AsimSatiri>(
    `WITH adim AS (
       SELECT i.id, i.uretim_emri_id, i.sira, i.op_no, d.is_emri_id IS NOT NULL AS dalli,
              CASE WHEN ${PARCA_EMRI('i.uretim_emri_id')} THEN 1 ELSE COALESCE(d.adet_carpani, 1) END AS carpan
         FROM uretim_emirleri_is_emri i LEFT JOIN uretim_emirleri_is_emri_dali d ON d.is_emri_id = i.id
        WHERE i.id = $2 AND i.uretim_emri_id = $1 AND i.bagimlilik <> 'bagimsiz'),
     onceki AS (
       SELECT o.oncul_is_emri_id AS id, CASE WHEN ${PARCA_EMRI('a.uretim_emri_id')} THEN 1 ELSE COALESCE(od.adet_carpani, 1) END AS carpan
         FROM uretim_emirleri_is_emri_onculu o
         JOIN adim a ON o.is_emri_id = a.id AND a.dalli
         LEFT JOIN uretim_emirleri_is_emri_dali od ON od.is_emri_id = o.oncul_is_emri_id
       UNION ALL
       (SELECT i.id, 1 FROM uretim_emirleri_is_emri i JOIN adim a ON i.uretim_emri_id = a.uretim_emri_id AND i.sira < a.sira AND NOT a.dalli
         ORDER BY i.sira DESC LIMIT 1)),
     bu AS (
       SELECT s.id, s.zaman, s.kisi_id, s.adet, s.karar_veren_kisi_id, sum(s.adet) OVER (ORDER BY s.zaman, s.id) AS bu_toplam
         FROM uretim_sayimi s
        WHERE s.is_emri_id = (SELECT id FROM adim) AND s.tur IN ('saglam', 'karar_bekliyor')),
     kosu AS (
       SELECT b.*, (SELECT min(floor(COALESCE((SELECT sum(p.adet) FROM uretim_sayimi p
                                                  WHERE p.is_emri_id = o.id AND p.tur = 'saglam' AND (p.zaman, p.id) <= (b.zaman, b.id)), 0)
                                     * a.carpan::numeric / o.carpan))
                      FROM onceki o CROSS JOIN adim a) AS onceki_toplam
         FROM bu b)
     SELECT k.id AS "sayimId", a.id AS "isEmriId", a.op_no AS "opNo", k.kisi_id AS "kisiId",
            LEAST(k.adet, k.bu_toplam - k.onceki_toplam)::int AS adet, k.onceki_toplam::int AS "oncekiSaglam", ${ISO('k.zaman')} AS zaman
       FROM kosu k CROSS JOIN adim a
      WHERE k.adet > 0 AND k.karar_veren_kisi_id IS NULL AND k.bu_toplam > k.onceki_toplam AND EXISTS (SELECT 1 FROM onceki)
      ORDER BY k.zaman, k.id`,
    [emirId, isEmriId],
  );
}

// Takvim (891): planlı başlangıcı ya da teslimi [baslangic, bitis] içindeki emirler; taslak, iptal ve arşiv gelmez. Üst kayıt (4282) gelmez:
// partileri takvimdedir.
export interface TakvimEmirSatiri { id: number; emirNo: string; parcaAd: string; baslangic: string | null; teslim: string | null; durum: EmirDurumu; baslamis: boolean }
export function takvimEmirSatirlari(db: Db, baslangic: string, bitis: string): Promise<TakvimEmirSatiri[]> {
  return db.sorgu<TakvimEmirSatiri>(
    `SELECT e.id, e.emir_no AS "emirNo", e.parca_ad AS "parcaAd", ${TARIH('e.baslangic')} AS baslangic, ${TARIH('e.teslim')} AS teslim, e.durum,
            EXISTS (SELECT 1 FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = e.id AND i.durum <> 'bekliyor') AS baslamis
       FROM uretim_emri e
      WHERE NOT e.arsiv AND NOT e.ust_kayit AND e.durum NOT IN ('taslak', 'iptal')
        AND (e.baslangic BETWEEN $1::date AND $2::date OR e.teslim BETWEEN $1::date AND $2::date)
      ORDER BY e.id`,
    [baslangic, bitis],
  );
}

// 1476-E: çok katmanlı emirde iş emrinin düğümü (1484 a). Rota adımına giden bağ düğümün malzemesi, rotadaki op numarası ve emrin patlatmasıdır;
// emir içindeki op_no yalnız emirde tekildir. Düğümsüz (tek katmanlı) iş emri haritada yoktur.
// 5773: elle eklenen adımın düğümü vardır, rotada adımı yoktur (kaynakOpNo null).
export interface IsEmriDugumu { isEmriId: number; dugum: string; dugumMalzemeNo: number; kaynakOpNo: number | null; patlatmaId: number | null }
export async function isEmriDugumleri(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, IsEmriDugumu>> {
  if (isEmriIdleri.length === 0) return new Map();
  const satirlar = await db.sorgu<IsEmriDugumu>(
    `SELECT i.id AS "isEmriId", i.dugum, i.dugum_malzeme_id AS "dugumMalzemeNo", CASE WHEN i.tur <> 'ek' THEN i.kaynak_op_no END AS "kaynakOpNo", e.patlatma_id AS "patlatmaId"
       FROM uretim_emirleri_is_emri i JOIN uretim_emri e ON e.id = i.uretim_emri_id
      WHERE i.id = ANY($1::int[]) AND i.dugum IS NOT NULL`,
    [[...new Set(isEmriIdleri)]],
  );
  return new Map(satirlar.map((s) => [s.isEmriId, s]));
}

// 1868: stok Teslim al'da istasyondaki her adımın üretim bilgisini okur; aşağıdakiler adimUretimSatiriGetir, adimGirdileriGetir ve
// tasinanGirdiGetir'in toplu biçimidir (aynı kural ve sıra, tek sorgu).
export function adimUretimSatirlariGetir(db: Db, isEmriIdleri: readonly number[]): Promise<(AdimUretimSatiri & { isEmriId: number })[]> {
  return db.sorgu(
    `SELECT i.id AS "isEmriId", i.uretim_emri_id AS "uretimEmriId", i.op_no AS "opNo",
            onceki.op_nolari AS "oncekiOpNolari", onceki.malzemeli AS "oncekiMalzemeli",
            ${SON_ADIM('i')} AS "sonAdim",
            ${HATALI_ADIMI('i')} AS "zincirDisi",
            ${YERINE_OP_NO('i')} AS "yerineOpNo",
            ${TEKRARIN_KOKU(ASLI('i'))} AS "girdiIsEmriId"
       FROM uretim_emirleri_is_emri i CROSS JOIN LATERAL ${ONCEKILER('i')} onceki WHERE i.id = ANY($1::int[]) ORDER BY i.id`,
    [[...new Set(isEmriIdleri)]],
  );
}
export function adimGirdileriTopluGetir(db: Db, isEmriIdleri: readonly number[]): Promise<{ isEmriId: number; malzemeNo: number; miktar: string }[]> {
  return adimBirKez(db, 'adimGirdileriTopluGetir', isEmriIdleri, () => db.sorgu(
    'SELECT is_emri_id AS "isEmriId", malzeme_no AS "malzemeNo", miktar::text AS miktar FROM uretim_emirleri_is_emri_bileseni WHERE is_emri_id = ANY($1::int[]) ORDER BY is_emri_id, id',
    [[...new Set(isEmriIdleri)]],
  ));
}
export function tasinanGirdileriGetir(db: Db, emirIdleri: readonly number[]): Promise<{ uretimEmriId: number; malzemeNo: number; miktar: string }[]> {
  return emirBirKez(db, 'tasinanGirdileriGetir', emirIdleri, () => db.sorgu(
    `SELECT e.id AS "uretimEmriId", t.* FROM unnest($1::int[]) AS e(id) CROSS JOIN LATERAL (
       WITH RECURSIVE kok AS (
         SELECT u.id, u.ust_emir_id FROM uretim_emri u WHERE u.id = e.id
         UNION ALL SELECT u.id, u.ust_emir_id FROM uretim_emri u JOIN kok ON u.id = kok.ust_emir_id
       )
       SELECT b.malzeme_no AS "malzemeNo", b.miktar::text AS miktar
         FROM kok JOIN uretim_emirleri_is_emri i ON i.uretim_emri_id = kok.id JOIN uretim_emirleri_is_emri_bileseni b ON b.is_emri_id = i.id
        WHERE kok.ust_emir_id IS NULL
        ORDER BY i.sira, b.id LIMIT 1) t`,
    [[...new Set(emirIdleri)]],
  ));
}
