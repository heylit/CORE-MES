import type { UretimAkisiPenceresi } from '#paylasilan/sozlesme/uretim-akisi.ts';

// Zaman ISO 8601 metni olarak döner (sözleşme: zaman).
export const ISO = (sutun: string) => `to_json(${sutun}) #>> '{}'`;
export const NULLU_ISO = (sutun: string) => `CASE WHEN ${sutun} IS NULL THEN NULL ELSE ${ISO(sutun)} END`;
export const TARIH = (sutun: string) => `to_char(${sutun}, 'YYYY-MM-DD')`;

// 4276: üretim akışı kaynağının bir kolu: pencere ($1 bas dahil, $2 bit hariç), imleçten sonrası ($3 an, $4 kimlik) ve en yeni $5 satır.
// Sıra kolda ve birleşimde aynıdır (an, kimlik metni bayt sırasıyla, azalan); aynı anda iki satır imleçte ne tekrar eder ne atlanır.
// Aynı kalıp stok, kalite-merkezi, smartes ve arkon akış sorgularındadır; birini değiştiren ötekileri de değiştirir (akış parti testleri).
// $6 emir kapsamıdır (5425): doluysa yalnız o emrin satırları.
export const AKIS_KOLU = (an: string, kimlik: string, emir: string) =>
  `${an} IS NOT NULL AND ($6::int IS NULL OR ${emir} = $6::int) AND ($1::timestamptz IS NULL OR ${an} >= $1::timestamptz) AND ($2::timestamptz IS NULL OR ${an} < $2::timestamptz)
   AND ($3::timestamptz IS NULL OR ${an} < $3::timestamptz OR (${an} = $3::timestamptz AND (${kimlik}) COLLATE "C" < $4::text))
   ORDER BY ${an} DESC, (${kimlik}) COLLATE "C" DESC LIMIT $5`;
export const AKIS_SIRASI = (an: string, kimlik: string) => `ORDER BY ${an} DESC, (${kimlik}) COLLATE "C" DESC LIMIT $5`;
// İmleç anı: UTC, mikro saniyeli, sabit genişlik; sözlük sırası zaman sırasıdır.
export const AKIS_IMLEC_ANI = (an: string) => `to_char(${an} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
export const akisParametreleri = (p: UretimAkisiPenceresi) =>
  [p.bas, p.bit, p.imlec?.an ?? null, p.imlec?.id ?? null, p.sinir, p.emir?.id ?? null];

// 3455: geçmiş girişin sayımı (kaynak 'gecmis') giriş anında yazılır ama o anda üretilmemiştir; zaman penceresiyle okunan süre,
// OEE, kişi ve gün toplamları onu saymaz. Adet akışı (adıma giren, sayaç, ilerleme) bu süzgeci kullanmaz, geçmiş adet orada gerçektir.
export const CANLI_SAYIM = "(SELECT * FROM uretim_sayimi WHERE kaynak IS DISTINCT FROM 'gecmis')";

// Hatalı ayrılan parçanın kararı sayımı "Kalite kararı" adımına, karar anında ve kararı verenin adına yazar; parçayı ise hatalı adımda bir
// makine ve bir kişi, ayrıldığı anda işlemiştir. Makine, istasyon ve kişi sayıları parçanın işlendiği yeri sorar: Kalite adımının satırları
// yerine hatalı kaydı okunur (4830, 4831). Rework satır vermez, parça yeniden işlenince sayılır. Redde neden boştur (sayımdaki gibi).
// Emrin, iş emrinin ve stoğun adedi ile "giriş var mı" sorusu bu kaynağı kullanmaz, CANLI_SAYIM'de kalır.
export const KALITE_ADIMI_DISI = (s: string) => `NOT EXISTS (SELECT 1 FROM uretim_emirleri_hatali_kaydi hk WHERE hk.kalite_is_emri_id = ${s}.is_emri_id)`;
// `bekleyen`: kararı verilmemiş kayıt da karar bekleyen olarak gelir.
export const HATALI_SAYIMI = (bekleyen: boolean) => `SELECT h.uretim_emri_id AS emir_id, h.is_emri_id, h.kisi_id, hi.istasyon_id, h.zaman,
         CASE WHEN h.karar IS NULL THEN 'karar_bekliyor' WHEN h.karar IN ('kabul', 'sartli_kabul') THEN 'saglam' ELSE h.karar END AS tur, h.adet,
         CASE WHEN h.karar = 'hurda' THEN h.hurda_nedeni_id END AS hurda_nedeni_id, h.makine_id
    FROM uretim_emirleri_hatali_kaydi h JOIN uretim_emirleri_is_emri hi ON hi.id = h.is_emri_id
   WHERE h.iptal_zamani IS NULL AND ${bekleyen ? "h.karar IS DISTINCT FROM 'rework'" : "h.karar <> 'rework'"}`;
export const ISLENEN_SAYIM = (bekleyen: boolean) => `(SELECT c.emir_id, c.is_emri_id, c.kisi_id, c.istasyon_id, c.zaman, c.tur, c.adet, c.hurda_nedeni_id
    FROM uretim_sayimi c WHERE c.kaynak IS DISTINCT FROM 'gecmis' AND ${KALITE_ADIMI_DISI('c')}
  UNION ALL SELECT hs.emir_id, hs.is_emri_id, hs.kisi_id, hs.istasyon_id, hs.zaman, hs.tur, hs.adet, hs.hurda_nedeni_id FROM (${HATALI_SAYIMI(bekleyen)}) hs)`;

// 4850: başlatmanın (uretim_kaydi satırı) çalışmasını sayan kanal. Devralmada durdurulan çalışmada son devrin sahibidir; henüz kimse yazmadıysa
// 'acik'. an verilirse o ana kadarki devirler. Yeni başlatmanın devri yoktur.
export const CALISMA_SAHIBI = (kayit: string, an?: string) => `COALESCE((SELECT COALESCE(cs.kaynak, 'acik') FROM uretim_emirleri_calisma_devri cd
    LEFT JOIN uretim_emirleri_calisma_devri_sahibi cs ON cs.devir_id = cd.id WHERE cd.baslat_kaydi_id = ${kayit}.id${an === undefined ? '' : ` AND cd.zaman <= ${an}`}
    ORDER BY cd.id DESC LIMIT 1), ${kayit}.baslatan_kaynak)`;

// Emrin çıkış adımı: sırası en büyük adım; parça burada biter. Üst emre katılan kolun çıkışı yoktur, parçası üstte biter. Adımsız emirde
// (iş emri kimliği boş) bütün sayım çıkıştır.
export const CIKIS_ADIMI = (emir: string, isEmri: string) => `(NOT EXISTS (SELECT 1 FROM uretim_emirleri_is_emri sonra WHERE sonra.uretim_emri_id = ${emir}
    AND (${isEmri} IS NULL OR sonra.sira > (SELECT bu.sira FROM uretim_emirleri_is_emri bu WHERE bu.id = ${isEmri})))
  AND (SELECT ce.birlesme_op_no IS NULL FROM uretim_emri ce WHERE ce.id = ${emir}))`;

// Terminalin işlediği iş emri: çalışan, yoksa sıradaki bekleyen, hepsi bittiyse son biten. İş emirsiz emirde boştur;
// sayaç, olay ve kontrol listesi bu iş emri kapsamında okunur ve yazılır (iş emirsiz emirde kapsam boş iş emridir).
// 3494-3 a: kaldırılan liste maddesi (son olayı 'kaldir'; kaldırma geri alınmaz) listede, terminalde ve matriste yoktur.
export const KALDIRILMAMIS = (adim: string) => `NOT EXISTS (SELECT 1 FROM emir_adimi_olayi ko WHERE ko.adim_id = ${adim}.id AND ko.olay = 'kaldir')`;
export const TERMINAL_IS_EMRI = (emir: string) => `(SELECT ie.id FROM uretim_emirleri_is_emri ie WHERE ie.uretim_emri_id = ${emir}
  ORDER BY CASE ie.durum WHEN 'calisiyor' THEN 0 WHEN 'bekliyor' THEN 1 ELSE 2 END, CASE WHEN ie.durum = 'tamam' THEN -ie.sira ELSE ie.sira END
  LIMIT 1)`;

// 5453: kararı verilmemiş hatalı parçanın rework ve tekrar adımı. Satır malzeme payı ve katılma yeri için durur ama iş henüz verilmemiştir;
// emir, plan, terminal ve listelerde görünmez. Başlamış, sayılmış ya da fasona gitmiş adım her yerde görünür: orada yapılmış iş vardır.
export const GIZLI_ADIM = (i: string) => `(${i}.durum = 'bekliyor' AND ${i}.baslama IS NULL
  AND EXISTS (SELECT 1 FROM uretim_emirleri_hatali_kaydi gk WHERE gk.hedef_emir_id = ${i}.uretim_emri_id AND gk.iptal_zamani IS NULL AND gk.karar IS NULL
    AND (${i}.id = gk.rework_is_emri_id OR ${i}.id = gk.tekrar_is_emri_id
      OR (gk.uretim_emri_id <> gk.hedef_emir_id AND ${i}.op_no = (SELECT ha.op_no FROM uretim_emirleri_is_emri ha WHERE ha.id = gk.is_emri_id))))
  AND NOT EXISTS (SELECT 1 FROM uretim_sayimi gs WHERE gs.is_emri_id = ${i}.id)
  AND NOT EXISTS (SELECT 1 FROM uretim_emirleri_fason_hareketi gf WHERE gf.is_emri_id = ${i}.id))`;

// 5439: hatalı parçanın kolu: hatalı kaydı parçayı ayrıldığı emirden bu kola taşımıştır. Planlamanın böldüğü kol değildir.
export const HATALI_KOLU = (kol: string) => `EXISTS (SELECT 1 FROM uretim_emirleri_hatali_kaydi hk WHERE hk.hedef_emir_id = ${kol}.id AND hk.uretim_emri_id <> hk.hedef_emir_id AND hk.iptal_zamani IS NULL)`;
// Bitmemiş her hatalı parça kolundan yukarı, bütün üst emirlere: (kol, kolun üstündeki emir). Hatalı kolun içinde bölünen kol da sayılır.
// Açık kollardan başlar, bitmiş emir sayısıyla büyümez.
export const ACIK_HATALI_KOLLAR = `WITH RECURSIVE yukari(kol, emir, hatali) AS (
    SELECT k.id, k.ust_emir_id, ${HATALI_KOLU('k')} FROM uretim_emri k WHERE k.ust_emir_id IS NOT NULL AND k.durum NOT IN ('bitti', 'iptal') AND NOT k.arsiv
    UNION
    SELECT y.kol, u.ust_emir_id, y.hatali OR ${HATALI_KOLU('u')} FROM yukari y JOIN uretim_emri u ON u.id = y.emir WHERE u.ust_emir_id IS NOT NULL
  ) SELECT kol, emir FROM yukari WHERE hatali`;
// Bitmiş ve iptal emir kapalıdır; listeler varsayılan olarak yalnız açıkları döner (kart #1323). Hatalı parçası sonuçlanmamış emir, bütün
// adımları bitmiş olsa da açıktır (5439).
export const KAPALI = `(e.durum = 'iptal' OR (e.durum = 'bitti' AND e.id NOT IN (SELECT x.emir FROM (${ACIK_HATALI_KOLLAR}) x)))`;
// Arama metni LIKE kalıbı olarak değil düz metin olarak aranır (% ve _ joker sayılmaz).
export const ARAMA = (p: string) => `($${p}::text IS NULL OR strpos(lower(e.emir_no || ' ' || e.parca_no || ' ' || e.parca_ad), lower($${p}::text)) > 0)`;

// Üç defter tek listede: kimlik tablo kimliğinin üç katı artı kaynak payıdır (0 kayıt, 1 olay, 2 sayım),
// bu yüzden çakışmaz. Aynı anı taşıyan satırlarda başlatma önce, bitirme sonra gelir.
// Kalite kararı sağlama ya da redde geçen satırdır ve karar anında görünür; kişi sayandır, kararı veren ayrı gelir. Karar veren sütunundan önce
// yazılmış karar satırı, aynı anda aynı adedi karar bekleyenden düşen eşinden tanınır; kararı veren bilinmez.
export const KARAR_SATIRI = `(s.tur = 'red' OR (s.tur = 'saglam' AND s.duzeltme AND (s.karar_veren_kisi_id IS NOT NULL OR EXISTS (
  SELECT 1 FROM uretim_sayimi k WHERE k.emir_id = s.emir_id AND k.zaman = s.zaman AND k.tur = 'karar_bekliyor'
     AND k.duzeltme AND k.adet = -s.adet AND k.is_emri_id IS NOT DISTINCT FROM s.is_emri_id))))`;
// Sınır dışı ölçümle sağlamdan kalite kararına ayrılan parça; karar satırıyla aynı biçimdedir, önce bu sorulur.
export const AYIRMA_SATIRI = `(s.ayirma_id IS NOT NULL AND s.tur = 'saglam' AND s.adet < 0)`;

// 5069: hatalı parçanın kolunda emrin adedi zaten parçadır, adımın çarpanı 1 okunur. Stok, hammaddeyi yazılı çarpanla bölmeye devam eder.
export const PARCA_EMRI = (emir: string) => `(EXISTS (SELECT 1 FROM uretim_emirleri_hatali_kaydi h WHERE h.hedef_emir_id = ${emir} AND h.uretim_emri_id <> h.hedef_emir_id)
  OR EXISTS (SELECT 1 FROM uretim_emri pe WHERE pe.id = ${emir} AND pe.parca_carpani IS NOT NULL))`;

export const DAL_VE_ONCUL = `(SELECT d.dal FROM uretim_emirleri_is_emri_dali d WHERE d.is_emri_id = i.id) AS dal,
  CASE WHEN ${PARCA_EMRI('i.uretim_emri_id')} THEN 1 ELSE (SELECT d.adet_carpani FROM uretim_emirleri_is_emri_dali d WHERE d.is_emri_id = i.id) END AS "adetCarpani",
  (SELECT d.adet_carpani FROM uretim_emirleri_is_emri_dali d WHERE d.is_emri_id = i.id) AS "yaziliCarpan",
  (SELECT COALESCE((SELECT json_agg(json_build_object('id', o.oncul_is_emri_id, 'tur', o.tur, 'devirAdedi', o.devir_adedi) ORDER BY o.oncul_is_emri_id)
                      FROM uretim_emirleri_is_emri_onculu o WHERE o.is_emri_id = d.is_emri_id), '[]'::json)
     FROM uretim_emirleri_is_emri_dali d WHERE d.is_emri_id = i.id) AS onculler`;
