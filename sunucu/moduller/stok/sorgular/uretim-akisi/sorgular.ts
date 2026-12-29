import type { Db } from '#cekirdek/db.ts';
import { zamanMetni } from '#cekirdek/zaman.ts';
import type { UretimAkisiImleci, UretimAkisiPenceresi } from '#paylasilan/sozlesme/uretim-akisi.ts';

// 4248 G2: üretim akışı listesinin stok kaynakları. Emre bağlı malzeme isteği (açılış ve kapanış), teslim (gönderim ve sonradan
// kapanış) ve stok hareketi; teslimin kendi transferi teslim satırıyla zaten görünür, hareket olarak ikinci kez gelmez.
// 4500 D2: emirsiz olup kaynağı ya da hedefi üretim yeri (istasyon, ara alan, üretim çıkışı) olan teslim ve hareket, istasyona açılan
// emirsiz istek de gelir. Düzeltme bilgisi için satır hareketin türünü, geri alma, mal kabul ve kalite kararı izini taşır (satır başına
// ayrı sorgu yok).
export type StokAkisTuru =
  | 'istek_acildi' | 'istek_kapandi'
  | 'teslim_gonderildi' | 'teslim_kapandi'
  | 'fason_birakildi' | 'fason_devri'
  | 'hareket';

export interface StokAkisKonumu { id: number; kod: string; ad: string | null; tur: string; istasyonId: number | null }

export interface StokAkisKaynakSatiri extends UretimAkisiImleci {
  id: string;
  tur: StokAkisTuru;
  zaman: string;
  emirId: number | null;
  isEmriId: number | null;
  malzemeId: number;
  miktar: string;
  // Teslimde alınan, istekte karşılanan; bilinmeden boş.
  karsilanan: string | null;
  kaynak: StokAkisKonumu | null;
  hedef: StokAkisKonumu | null;
  // İstek: hedef istasyon ve (istasyondan istenmişse) kaynak istasyon.
  istasyonId: number | null;
  kaynakIstasyonId: number | null;
  kisiId: number | null;
  // İstek ve teslimde durum (acik, hazirlaniyor, teslim, iptal, stok_yok, yolda, red); harekette hareketin türü; fason devrinde olayın türü
  // (alindi, alindi_elle, alindi_birakmasiz, geri_cekildi, kapandi).
  durum: string;
  cikisNedeni: string | null;
  girisKaynagi: string | null;
  // Statü çevirme (aynı konum, statü değişir) ayrı adla gösterilir.
  statuDegisti: boolean;
  geriAlindi: boolean;
  geriAlinanId: number | null;
  neden: string | null;
  // 4500: düzeltilecek kayıt. Hareket satırında hareketin kendisi; teslimde taşıma hareketi (alınmışsa) ve teslimin bugünkü durumu.
  hareketId: number | null;
  teslimId: number | null;
  teslimDurumu: string | null;
  // Taşıma hareketinin geri alınamaz izleri (düzeltme engeli): mal kabul satırı, kalite kararı (kalite durumu değişir).
  malKabulSatiriMi: boolean;
  kaliteKarari: boolean;
  // Fason devrinde bir adedin stoktaki miktarı.
  birimMiktar: string | null;
  // 5425: genel listede olmayan, yalnız emrin kayıtlarında lotundan bulunan satır (depo içi taşıma, sayım farkı, mal kabul).
  akisDisi: boolean;
}

const KONUM = (k: string): string =>
  `CASE WHEN ${k}.id IS NULL THEN NULL ELSE json_build_object('id', ${k}.id, 'kod', ${k}.kod, 'ad', ${k}.ad, 'tur', ${k}.tur, 'istasyonId', ${k}.istasyon_id) END`;

// 4276: üretim akışı kolu: pencere ($1 bas dahil, $2 bit hariç), imleçten sonrası ($3 an, $4 kimlik), en yeni $5 satır; sıra kolda ve
// birleşimde aynı (an, kimlik metni bayt sırasıyla, azalan). Kalıp uretim-emirleri AKIS_KOLU ile aynıdır (akış parti testleri ikisini de sınar).
const AKIS_KOLU = (an: string, kimlik: string): string =>
  `${an} IS NOT NULL AND ($1::timestamptz IS NULL OR ${an} >= $1::timestamptz) AND ($2::timestamptz IS NULL OR ${an} < $2::timestamptz)
   AND ($3::timestamptz IS NULL OR ${an} < $3::timestamptz OR (${an} = $3::timestamptz AND (${kimlik}) COLLATE "C" < $4::text))
   ORDER BY ${an} DESC, (${kimlik}) COLLATE "C" DESC LIMIT $5`;
// 4500 D2: emirsiz satırın akışa girmesi: kaynak ya da hedef konum üretim yeridir.
const URETIM_YERI = (konum: string): string =>
  `EXISTS (SELECT 1 FROM stok_konum uy WHERE uy.id = ${konum} AND uy.tur IN ('istasyon', 'ara_alan', 'uretim_cikisi'))`;
const EMIRLI_YA_DA_URETIM_YERI = (emir: string, kaynak: string, hedef: string): string =>
  `(${emir} IS NOT NULL OR ${URETIM_YERI(kaynak)} OR ${URETIM_YERI(hedef)})`;
const GERI_ALINDI = (hareket: string): string => `EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = ${hareket})`;
const MAL_KABUL = (hareket: string): string => `EXISTS (SELECT 1 FROM stok_mal_kabul_satiri s WHERE s.hareket_id = ${hareket} OR s.fason_cikis_hareket_id = ${hareket})`;

const AKIS_IMLEC_ANI = (an: string): string => `to_char(${an} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
const akisParametreleri = (p: UretimAkisiPenceresi): unknown[] =>
  [p.bas, p.bit, p.imlec?.an ?? null, p.imlec?.id ?? null, p.sinir, ...(p.emir == null ? [] : [p.emir.id])];

// 5425: tek emrin ($6) satırları. Depoya giren parçanın taşınması, karantinası, sayım farkı ve sevki emir numarası taşımaz; emir lottadır.
// Emrin üretime harcadığı lotun mal kabulü de emrindir (akış malzemenin gelişinden başlar); geri alınmış harcama sayılmaz.
const EMRIN_LOTLARI = 'SELECT p.id FROM stok_parti p WHERE p.uretim_emri_id = $6::int';
const EMRIN_HAREKETLERI = `
  SELECT x.id FROM stok_hareketi x WHERE x.uretim_emri_id = $6::int
  UNION SELECT x.id FROM stok_hareketi x WHERE x.parti_id IN (${EMRIN_LOTLARI})
  UNION SELECT x.id FROM stok_hareketi x WHERE x.hedef_parti_id IN (${EMRIN_LOTLARI})
  UNION SELECT g.id FROM stok_hareketi c JOIN stok_hareketi g ON g.parti_id = c.parti_id AND g.tur = 'giris' AND g.giris_kaynagi = 'mal_kabul'
         WHERE c.uretim_emri_id = $6::int AND c.cikis_nedeni = 'uretime_sarf' AND NOT ${GERI_ALINDI('c.id')}`;
const EMRIN_TESLIMLERI = `
  SELECT x.id FROM stok_teslim x WHERE x.uretim_emri_id = $6::int
  UNION SELECT x.id FROM stok_teslim x WHERE x.parti_id IN (${EMRIN_LOTLARI})`;
// Emrin lotu başka emirde harcanınca o satır ötekinindir: burada görünse öteki emrin operasyonu bu emrin sanılırdı.
const BASKA_EMRIN_DEGIL = (k: string): string => `(${k}.uretim_emri_id IS NULL OR ${k}.uretim_emri_id = $6::int)`;

// Her kol kendi zamanında imleçten sonraki en yeni `sinir` satırı verir (uretimAkisiKayitlari ile aynı kalıp); birleşim en yeni `sinir` satıra kesilir.
export function uretimAkisiStokKayitlari(db: Db, p: UretimAkisiPenceresi): Promise<StokAkisKaynakSatiri[]> {
  const tekEmir = p.emir != null;
  const istekKapsami = tekEmir ? 'i.uretim_emri_id = $6::int' : '(i.uretim_emri_id IS NOT NULL OR i.istasyon_id IS NOT NULL)';
  const teslimAkista = EMIRLI_YA_DA_URETIM_YERI('t.uretim_emri_id', 't.kaynak_konum_id', 't.hedef_konum_id');
  const teslimKapsami = tekEmir ? `t.id IN (${EMRIN_TESLIMLERI}) AND ${BASKA_EMRIN_DEGIL('t')}` : teslimAkista;
  const hareketAkista = EMIRLI_YA_DA_URETIM_YERI('h.uretim_emri_id', 'h.kaynak_konum_id', 'h.hedef_konum_id');
  const hareketKapsami = tekEmir ? `h.id IN (${EMRIN_HAREKETLERI}) AND ${BASKA_EMRIN_DEGIL('h')}` : hareketAkista;
  // Devrin emri zorunludur: genel listede hepsi görünür.
  const devirKapsami = tekEmir ? 'd.uretim_emri_id = $6::int' : 'true';
  const akisDisi = (akista: string): string => (tekEmir ? `NOT ${akista}` : 'false');
  return db.sorgu<StokAkisKaynakSatiri>(
    `SELECT b.id, b.tur, ${zamanMetni('b.an')} AS zaman, ${AKIS_IMLEC_ANI('b.an')} AS "imlecAni", b.id AS "imlecId", b.emir_id AS "emirId", b.is_emri_id AS "isEmriId", b.malzeme_id AS "malzemeId",
            b.miktar::text AS miktar, b.karsilanan::text AS karsilanan, ${KONUM('kk')} AS kaynak, ${KONUM('hk')} AS hedef,
            b.istasyon_id AS "istasyonId", b.kaynak_istasyon_id AS "kaynakIstasyonId", b.kisi_id AS "kisiId", b.durum,
            b.cikis_nedeni AS "cikisNedeni", b.giris_kaynagi AS "girisKaynagi", b.statu_degisti AS "statuDegisti",
            COALESCE(b.geri_alindi, false) AS "geriAlindi", b.geri_alinan_id AS "geriAlinanId", b.neden,
            b.hareket_id AS "hareketId", b.teslim_id AS "teslimId", b.teslim_durumu AS "teslimDurumu",
            COALESCE(b.hareket_id IS NOT NULL AND ${MAL_KABUL('b.hareket_id')}, false) AS "malKabulSatiriMi", b.kalite_karari AS "kaliteKarari", b.birim_miktar AS "birimMiktar", b.akis_disi AS "akisDisi"
       FROM (
         (SELECT 'si' || i.id AS id, 'istek_acildi' AS tur, i.acilis AS an, i.uretim_emri_id AS emir_id, NULL::int AS is_emri_id, i.malzeme_id,
                 i.miktar, NULL::numeric AS karsilanan, NULL::int AS kaynak_konum_id, NULL::int AS hedef_konum_id, i.istasyon_id, i.kaynak_istasyon_id,
                 i.kisi_id, 'acik' AS durum, NULL::text AS cikis_nedeni, NULL::text AS giris_kaynagi, false AS statu_degisti, false AS geri_alindi,
                 NULL::int AS geri_alinan_id, i.aciklama AS neden, NULL::int AS hareket_id, NULL::int AS teslim_id, NULL::text AS teslim_durumu,
                 false AS kalite_karari, NULL::text AS birim_miktar, false AS akis_disi
            FROM stok_malzeme_istegi i WHERE ${istekKapsami} AND ${AKIS_KOLU('i.acilis', "'si' || i.id")})
         UNION ALL
         (SELECT 'sk' || i.id, 'istek_kapandi', i.guncelleme, i.uretim_emri_id, NULL, i.malzeme_id, i.miktar, i.karsilanan, NULL, NULL, i.istasyon_id,
                 i.kaynak_istasyon_id, i.kapatan_kisi_id, i.durum, NULL, NULL, false, false, NULL, i.red_nedeni, NULL, NULL, NULL, false, NULL, false
            FROM stok_malzeme_istegi i WHERE ${istekKapsami} AND i.durum IN ('teslim', 'iptal')
             AND ${AKIS_KOLU('i.guncelleme', "'sk' || i.id")})
         UNION ALL
         (SELECT 'tg' || t.id, 'teslim_gonderildi', t.gonderim, t.uretim_emri_id, t.is_emri_id, t.malzeme_id, t.miktar,
                 CASE WHEN t.kapanis = t.gonderim THEN t.alinan END, t.kaynak_konum_id, t.hedef_konum_id, NULL, NULL, t.gonderen_kisi_id,
                 CASE WHEN t.kapanis = t.gonderim THEN t.durum ELSE 'yolda' END, NULL, NULL, false,
                 t.kapanis = t.gonderim AND t.hareket_id IS NOT NULL AND ${GERI_ALINDI('t.hareket_id')}, NULL, t.aciklama,
                 CASE WHEN t.kapanis = t.gonderim THEN t.hareket_id::int END, t.id, t.durum, false, NULL, ${akisDisi(teslimAkista)}
            FROM stok_teslim t WHERE ${teslimKapsami} AND ${AKIS_KOLU('t.gonderim', "'tg' || t.id")})
         UNION ALL
         (SELECT 'tk' || t.id, 'teslim_kapandi', t.kapanis, t.uretim_emri_id, t.is_emri_id, t.malzeme_id, t.miktar, t.alinan, t.kaynak_konum_id,
                 t.hedef_konum_id, NULL, NULL, t.kapatan_kisi_id, t.durum, NULL, NULL, false,
                 t.hareket_id IS NOT NULL AND ${GERI_ALINDI('t.hareket_id')}, NULL, COALESCE(t.red_nedeni, t.itiraz_nedeni),
                 t.hareket_id::int, t.id, t.durum, false, NULL, ${akisDisi(teslimAkista)}
            FROM stok_teslim t WHERE ${teslimKapsami} AND t.kapanis IS NOT NULL AND t.kapanis > t.gonderim
             AND ${AKIS_KOLU('t.kapanis', "'tk' || t.id")})
         UNION ALL
         (SELECT 'sh' || h.id, 'hareket', h.zaman, h.uretim_emri_id, h.is_emri_id, h.malzeme_id, h.miktar, NULL, h.kaynak_konum_id, h.hedef_konum_id,
                 NULL, NULL, h.kisi_id, h.tur, h.cikis_nedeni, h.giris_kaynagi,
                 h.kaynak_konum_id IS NOT DISTINCT FROM h.hedef_konum_id AND h.kaynak_statu_id IS DISTINCT FROM h.hedef_statu_id,
                 ${GERI_ALINDI('h.id')}, h.geri_alinan_id::int, h.aciklama, h.id::int, NULL, NULL,
                 h.kaynak_kalite_durumu IS NOT NULL AND h.hedef_kalite_durumu IS NOT NULL AND h.kaynak_kalite_durumu <> h.hedef_kalite_durumu, NULL,
                 ${akisDisi(hareketAkista)}
            FROM stok_hareketi h
           WHERE ${hareketKapsami} AND NOT EXISTS (SELECT 1 FROM stok_teslim t WHERE t.hareket_id = h.id)
             AND ${AKIS_KOLU('h.zaman', "'sh' || h.id")})
         UNION ALL
         -- Bırakılmadan alınan parçanın kaydı aynı işlemde açılıp kapanır; bırakma satırı çıkmaz.
         (SELECT 'fb' || d.id, 'fason_birakildi', d.zaman, d.uretim_emri_id, d.is_emri_id, d.malzeme_id, d.miktar, NULL, d.konum_id, d.hedef_konum_id,
                 NULL, NULL, d.kisi_id, 'birakildi', NULL, NULL, false,
                 (SELECT sum(o.miktar) FROM stok_fason_devri_olayi o WHERE o.devir_id = d.id AND o.tur = 'geri_cekildi') = d.miktar, NULL, NULL, NULL, NULL, NULL, false, d.birim_miktar, false
            FROM stok_fason_devri d WHERE ${devirKapsami} AND NOT EXISTS (SELECT 1 FROM stok_fason_devri_olayi o WHERE o.devir_id = d.id AND o.islem_kimligi = d.islem_kimligi)
             AND ${AKIS_KOLU('d.zaman', "'fb' || d.id")})
         UNION ALL
         (SELECT 'fo' || o.id, 'fason_devri', o.zaman, d.uretim_emri_id, d.is_emri_id, d.malzeme_id, o.miktar + COALESCE(o.eksik_miktar, 0), o.miktar, d.konum_id,
                 COALESCE(t.hedef_konum_id, d.hedef_konum_id), NULL, NULL, o.kisi_id,
                 CASE WHEN o.tur <> 'alindi' THEN o.tur WHEN o.islem_kimligi = d.islem_kimligi THEN 'alindi_birakmasiz' WHEN o.elle THEN 'alindi_elle' ELSE 'alindi' END,
                 NULL, NULL, false, false, NULL, o.neden, NULL, NULL, NULL, false, d.birim_miktar, false
            FROM stok_fason_devri_olayi o JOIN stok_fason_devri d ON d.id = o.devir_id LEFT JOIN stok_teslim t ON t.id = o.teslim_id
           WHERE ${devirKapsami} AND ${AKIS_KOLU('o.zaman', "'fo' || o.id")})
       ) b
       LEFT JOIN stok_konum kk ON kk.id = b.kaynak_konum_id
       LEFT JOIN stok_konum hk ON hk.id = b.hedef_konum_id
      ORDER BY b.an DESC, b.id COLLATE "C" DESC LIMIT $5`,
    akisParametreleri(p),
  );
}

// 5425: refakat kartının doğumu (açılış ya da başka karttan ayrılış), birleşmesi ve iptali; teslime yazılan itiraz. Lotun içeriği ve
// malzemesi yazılmaz, yalnız kart numarası (servis adlandırır). Birleştiren kişi kayıtta yoktur.
export interface KartAkisKaynakSatiri extends UretimAkisiImleci {
  id: string; tur: 'kart_acildi' | 'kart_ayrildi' | 'kart_birlesti' | 'kart_iptal' | 'teslim_itiraz'; zaman: string;
  emirId: number; isEmriId: number | null; kisiId: number | null; adet: number | null; kartId: number | null;
  // Ayrılışta üst kart ve nedeni, birleşmede katıldığı kart.
  digerKartId: number | null; ayrilma: 'bolme' | 'birlesme' | 'karantina' | 'hurda' | 'rework' | 'devir' | null;
  neden: string | null;
}
export function kartAkisKayitlari(db: Db, p: UretimAkisiPenceresi): Promise<KartAkisKaynakSatiri[]> {
  const kapsam = (emir: string): string => (p.emir == null ? `${emir} IS NOT NULL` : `${emir} = $6::int`);
  return db.sorgu<KartAkisKaynakSatiri>(
    `SELECT b.id, CASE WHEN b.tur = 'kart_acildi' AND COALESCE(b.diger, soy.ust) IS NOT NULL THEN 'kart_ayrildi' ELSE b.tur END AS tur, ${zamanMetni('b.an')} AS zaman,
            ${AKIS_IMLEC_ANI('b.an')} AS "imlecAni", b.id AS "imlecId", b.emir_id AS "emirId", b.is_emri_id AS "isEmriId", b.kisi_id AS "kisiId", b.adet, b.kart_id AS "kartId",
            COALESCE(b.diger, soy.ust) AS "digerKartId", soy.tur AS ayrilma, b.neden
       FROM (
         (SELECT 'rk' || r.id AS id, 'kart_acildi' AS tur, r.kayit_zamani AS an, r.uretim_emri_id AS emir_id, NULL::int AS is_emri_id, r.acan_kisi_id AS kisi_id, r.adet, r.id AS kart_id,
                 r.ust_refakat_partisi_id AS diger, NULL::text AS neden
            FROM stok_refakat_partisi r WHERE ${kapsam('r.uretim_emri_id')} AND ${AKIS_KOLU('r.kayit_zamani', "'rk' || r.id")})
         UNION ALL
         (SELECT 'rb' || r.id, 'kart_birlesti', r.birlesme_zamani, r.uretim_emri_id, NULL, NULL, r.adet, r.id, r.birlestigi_refakat_partisi_id, NULL
            FROM stok_refakat_partisi r WHERE ${kapsam('r.uretim_emri_id')} AND ${AKIS_KOLU('r.birlesme_zamani', "'rb' || r.id")})
         UNION ALL
         (SELECT 'ri' || r.id, 'kart_iptal', r.iptal_zamani, r.uretim_emri_id, NULL, r.iptal_eden_kisi_id, r.adet, r.id, NULL, NULL
            FROM stok_refakat_partisi r WHERE ${kapsam('r.uretim_emri_id')} AND ${AKIS_KOLU('r.iptal_zamani', "'ri' || r.id")})
         UNION ALL
         (SELECT 'ti' || t.id, 'teslim_itiraz', t.itiraz_zamani, t.uretim_emri_id, t.is_emri_id, t.itiraz_kisi_id, NULL, NULL, NULL, t.itiraz_nedeni
            FROM stok_teslim t WHERE ${kapsam('t.uretim_emri_id')} AND ${AKIS_KOLU('t.itiraz_zamani', "'ti' || t.id")})
       ) b
       LEFT JOIN LATERAL (
         SELECT s.ust_refakat_partisi_id AS ust, s.tur FROM stok_uretim_lotu_soyu s WHERE b.tur = 'kart_acildi' AND s.alt_refakat_partisi_id = b.kart_id AND s.tur <> 'tuketim' ORDER BY s.id LIMIT 1
       ) soy ON true
      ORDER BY b.an DESC, b.id COLLATE "C" DESC LIMIT $5`,
    akisParametreleri(p),
  );
}

// 4666: adıma bağlanmamış teslimlerin parça statüsü (akış Adım sütunu parçanın çıktığı adımı yazar).
export function teslimStatuleri(db: Db, idler: readonly number[]): Promise<{ id: number; statuId: number | null }[]> {
  return db.sorgu<{ id: number; statuId: number | null }>(`SELECT id, statu_id AS "statuId" FROM stok_teslim WHERE id = ANY($1::int[])`, [idler]);
}

// 5425: satırın refakat kartı. Başlatmanın kartı başlatmayla aynı işlemde yazılan izdedir (aynı adım ve an; ilk yazılan işin kendi
// kartıdır, sonrakiler yan malzemeninkiler). Hareket ve teslimde lotun kartı, yoksa emrin o lota açtığı kart.
export interface AkisBaslatmaAnahtari { id: string; isEmriId: number; zaman: string }
export function baslatmaKartlari(db: Db, anahtarlar: readonly AkisBaslatmaAnahtari[]): Promise<{ id: string; kartId: number }[]> {
  if (anahtarlar.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `SELECT DISTINCT ON (a.id) a.id, b.refakat_partisi_id AS "kartId"
       FROM unnest($1::text[], $2::int[], $3::timestamptz[]) a(id, is_emri_id, zaman)
       JOIN stok_refakat_baslatma b ON b.is_emri_id = a.is_emri_id AND b.refakat_partisi_id IS NOT NULL
            AND b.zaman BETWEEN a.zaman - interval '1 second' AND a.zaman + interval '1 second'
      ORDER BY a.id, b.id`,
    [anahtarlar.map((a) => a.id), anahtarlar.map((a) => a.isEmriId), anahtarlar.map((a) => a.zaman)],
  );
}
const LOTUN_KARTI = (lot: string, emir: string): string =>
  `COALESCE((SELECT p.refakat_partisi_id FROM stok_parti p WHERE p.id = ${lot}),
            (SELECT r.id FROM stok_refakat_partisi r WHERE r.parti_id = ${lot} AND r.uretim_emri_id = ${emir} ORDER BY (r.durum = 'acik') DESC, r.id LIMIT 1))`;
export function hareketKartlari(db: Db, idler: readonly number[]): Promise<{ id: number; kartId: number | null }[]> {
  if (idler.length === 0) return Promise.resolve([]);
  return db.sorgu(`SELECT h.id::int AS id, ${LOTUN_KARTI('h.parti_id', 'h.uretim_emri_id')} AS "kartId" FROM stok_hareketi h WHERE h.id = ANY($1::bigint[])`, [[...new Set(idler)]]);
}
export function teslimKartlari(db: Db, idler: readonly number[]): Promise<{ id: number; kartId: number | null }[]> {
  if (idler.length === 0) return Promise.resolve([]);
  return db.sorgu(`SELECT t.id, ${LOTUN_KARTI('t.parti_id', 't.uretim_emri_id')} AS "kartId" FROM stok_teslim t WHERE t.id = ANY($1::int[])`, [[...new Set(idler)]]);
}
// Fason devrinin satır kimliğiyle: bırakma 'fb', alma ve geri çekme 'fo'.
export function devirKartlari(db: Db, birakmalar: readonly number[], olaylar: readonly number[]): Promise<{ id: string; kartId: number | null }[]> {
  if (birakmalar.length + olaylar.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `SELECT x.id, ${LOTUN_KARTI('x.parti_id', 'x.uretim_emri_id')} AS "kartId" FROM (
       SELECT 'fb' || d.id AS id, d.parti_id, d.uretim_emri_id FROM stok_fason_devri d WHERE d.id = ANY($1::int[])
       UNION ALL SELECT 'fo' || o.id, d.parti_id, d.uretim_emri_id FROM stok_fason_devri_olayi o JOIN stok_fason_devri d ON d.id = o.devir_id WHERE o.id = ANY($2::int[])) x`,
    [[...new Set(birakmalar)], [...new Set(olaylar)]],
  );
}
export function kartNolari(db: Db, idler: readonly number[]): Promise<{ id: number; uretimEmriId: number; sira: number; lotNo: string | null }[]> {
  if (idler.length === 0) return Promise.resolve([]);
  return db.sorgu(`SELECT id, uretim_emri_id AS "uretimEmriId", sira, lot_no AS "lotNo" FROM stok_refakat_partisi WHERE id = ANY($1::int[])`, [[...new Set(idler)]]);
}

// ---- 4248 G5: adım düzeyinde Giren/Nereden/Nereye ---------------------------------------------------------------------------
// Adımın üretime sarfı (geri alınmamış): malzeme başına net miktar ve son düşüldüğü konum.
export function adimSarflari(db: Db, isEmriIdleri: readonly number[]): Promise<{ isEmriId: number; malzemeId: number; miktar: string; sonKonumId: number }[]> {
  if (isEmriIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `SELECT h.is_emri_id AS "isEmriId", h.malzeme_id AS "malzemeId", sum(h.miktar)::text AS miktar,
            (array_agg(h.kaynak_konum_id ORDER BY h.zaman DESC, h.id DESC))[1] AS "sonKonumId"
       FROM stok_hareketi h
      WHERE h.is_emri_id = ANY($1::int[]) AND h.tur = 'cikis' AND h.cikis_nedeni = 'uretime_sarf'
        AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
      GROUP BY h.is_emri_id, h.malzeme_id`,
    [[...new Set(isEmriIdleri)]],
  );
}
// Adımın çıktısı için akıştan gönderilen son teslim (kapanmış ya da yolda, itiraz edilmemiş); hareketi geri alınmışsa geriAlindi.
export function adimAkisTeslimleri(db: Db, isEmriIdleri: readonly number[]): Promise<{
  isEmriId: number; teslimId: number; durum: string; hedefKonumId: number; hareketId: number | null; geriAlindi: boolean;
}[]> {
  if (isEmriIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `SELECT DISTINCT ON (z.kaynak_is_emri_id) z.kaynak_is_emri_id AS "isEmriId", t.id AS "teslimId", t.durum, t.hedef_konum_id AS "hedefKonumId",
            t.hareket_id::int AS "hareketId", EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = t.hareket_id) AS "geriAlindi"
       FROM stok_uretim_akisi_teslimi z JOIN stok_teslim t ON t.id = z.teslim_id
      WHERE z.kaynak_is_emri_id = ANY($1::int[]) AND t.durum IN ('yolda', 'teslim') AND t.itiraz_nedeni IS NULL
      ORDER BY z.kaynak_is_emri_id, t.gonderim DESC, t.id DESC`,
    [[...new Set(isEmriIdleri)]],
  );
}
// Emrin istasyona açtığı son malzeme isteği (iptal edilmemiş), emir + istasyon + malzeme başına.
export function emirIstasyonIstekleri(db: Db, emirIdleri: readonly number[]): Promise<{
  id: number; uretimEmriId: number; istasyonId: number; malzemeId: number; durum: string; kaynakIstasyonId: number | null;
}[]> {
  if (emirIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `SELECT DISTINCT ON (i.uretim_emri_id, i.istasyon_id, i.malzeme_id) i.id, i.uretim_emri_id AS "uretimEmriId", i.istasyon_id AS "istasyonId",
            i.malzeme_id AS "malzemeId", i.durum, i.kaynak_istasyon_id AS "kaynakIstasyonId"
       FROM stok_malzeme_istegi i
      WHERE i.uretim_emri_id = ANY($1::int[]) AND i.durum <> 'iptal'
      ORDER BY i.uretim_emri_id, i.istasyon_id, i.malzeme_id, i.acilis DESC, i.id DESC`,
    [[...new Set(emirIdleri)]],
  );
}
// Konumların adı ve türü (aktif ya da pasif).
export function akisKonumlari(db: Db, idler: readonly number[]): Promise<StokAkisKonumu[]> {
  if (idler.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `SELECT k.id, k.kod, k.ad, k.tur, k.istasyon_id AS "istasyonId" FROM stok_konum k WHERE k.id = ANY($1::int[])`,
    [[...new Set(idler)]],
  );
}
// Akıştan teslim gidebilecek iç yerler: aktif istasyon ve ara alan konumları (istasyon önce, kod sırasıyla).
export function akisHedefKonumlari(db: Db): Promise<StokAkisKonumu[]> {
  return db.sorgu(
    `SELECT k.id, k.kod, k.ad, k.tur, k.istasyon_id AS "istasyonId" FROM stok_konum k
      WHERE k.aktif AND k.tur IN ('istasyon', 'ara_alan') ORDER BY (k.tur = 'istasyon') DESC, k.kod, k.id`,
  );
}
// 4401 D3: hareketin akıştan yapılmış teslimi ve izi (Başka yere taşı aynı parçayı aynı kaynaktan, aynı adımla yeniden gönderir).
export interface HareketinAkisTeslimi {
  teslimId: number; durum: string; kaynakKonumId: number; hedefKonumId: number; statuId: number | null; uretimEmriId: number; kaynakIsEmriId: number;
}
export function hareketinAkisTeslimi(db: Db, hareketId: number): Promise<HareketinAkisTeslimi | null> {
  return db.tek<HareketinAkisTeslimi>(
    `SELECT t.id AS "teslimId", t.durum, t.kaynak_konum_id AS "kaynakKonumId", t.hedef_konum_id AS "hedefKonumId", t.statu_id AS "statuId",
            a.uretim_emri_id AS "uretimEmriId", a.kaynak_is_emri_id AS "kaynakIsEmriId"
       FROM stok_teslim t JOIN stok_uretim_akisi_teslimi a ON a.teslim_id = t.id
      WHERE t.hareket_id = $1`,
    [hareketId],
  );
}
// 4248 G5: akış teslim izi (yalnız ekler); teslimle aynı işlemde yazılır.
export function akisTeslimIziYaz(db: Db, z: { teslimId: number; uretimEmriId: number; kaynakIsEmriId: number; rotaDisi: boolean; gerekce: string | null; kisiId: number }): Promise<unknown> {
  return db.sorgu(
    `INSERT INTO stok_uretim_akisi_teslimi (teslim_id, uretim_emri_id, kaynak_is_emri_id, rota_disi, gerekce, kisi_id) VALUES ($1, $2, $3, $4, $5, $6)`,
    [z.teslimId, z.uretimEmriId, z.kaynakIsEmriId, z.rotaDisi, z.gerekce, z.kisiId],
  );
}
// 4248 STK-UA6 (Risk b', g): emrin akıştan bırakıldığı ara alanlar; yalnız kapanmış (teslim), hareketi geri alınmamış, itiraz edilmemiş
// teslimin izi sayılır. Depo, kabul ve karantina konumu aday değildir (yalnız aktif ara alan). En son bırakılan önce.
export async function akisAraAlanlari(db: Db, uretimEmriId: number): Promise<number[]> {
  return (await db.sorgu<{ id: number }>(
    `SELECT t.hedef_konum_id AS id FROM stok_uretim_akisi_teslimi z JOIN stok_teslim t ON t.id = z.teslim_id JOIN stok_konum k ON k.id = t.hedef_konum_id
      WHERE z.uretim_emri_id = $1 AND t.durum = 'teslim' AND t.itiraz_nedeni IS NULL AND k.tur = 'ara_alan' AND k.aktif
        AND NOT EXISTS (SELECT 1 FROM stok_hareketi g WHERE g.geri_alinan_id = t.hareket_id)
      GROUP BY t.hedef_konum_id ORDER BY max(t.kapanis) DESC, t.hedef_konum_id`,
    [uretimEmriId],
  )).map((r) => r.id);
}

// ---- 4500 D3: üretim akışından düzeltme ---------------------------------------------------------------------------------------------
// Hareketin akıştaki bağlamı: adımı, akışta görünüp görünmediği (emirli ya da üretim yeri) ve taşıdığı teslim.
export interface AkisDuzeltBaglami { isEmriId: number | null; akista: boolean; teslimId: number | null; teslimDurumu: string | null }
export const akisDuzeltBaglami = (db: Db, hareketId: number): Promise<AkisDuzeltBaglami | null> =>
  db.tek(
    `SELECT h.is_emri_id AS "isEmriId", ${EMIRLI_YA_DA_URETIM_YERI('h.uretim_emri_id', 'h.kaynak_konum_id', 'h.hedef_konum_id')} AS akista,
            t.id AS "teslimId", t.durum AS "teslimDurumu"
       FROM stok_hareketi h LEFT JOIN stok_teslim t ON t.hareket_id = h.id WHERE h.id = $1`,
    [hareketId],
  );
export const teslimAkistaMi = async (db: Db, teslimId: number): Promise<boolean> =>
  (await db.tek<{ akista: boolean }>(
    `SELECT ${EMIRLI_YA_DA_URETIM_YERI('t.uretim_emri_id', 't.kaynak_konum_id', 't.hedef_konum_id')} AS akista FROM stok_teslim t WHERE t.id = $1`, [teslimId],
  ))?.akista ?? false;
// Düzeltmede seçilecek yerler: Nereye aktif üretim ve depo yerleri (taşınan partinin oradaki miktarıyla); Nereden yalnız partinin
// satırı olan yerler (U3: hiç olmadığı yerden düşülmez). Üretim yerleri önce.
export interface AkisDuzeltYeriHam { konumId: number; ad: string; tur: string; miktar: string | null }
export interface AkisDuzeltAnahtari { malzemeId: number; partiId: number | null; statuId: number | null; kalite: string }
const DUZELT_YERI_TURLERI = "('istasyon', 'ara_alan', 'uretim_cikisi', 'raf_gozu', 'depo_zemini', 'kabul')";
export const akisDuzeltYerleriOku = (db: Db, a: AkisDuzeltAnahtari, yon: 'nereye' | 'nereden'): Promise<AkisDuzeltYeriHam[]> =>
  db.sorgu(
    `SELECT k.id AS "konumId", COALESCE(k.ad, k.kod) AS ad, k.tur, b.miktar::text AS miktar
       FROM stok_konum k ${yon === 'nereden' ? '' : 'LEFT'} JOIN stok_bakiye b ON b.konum_id = k.id AND b.malzeme_id = $1 AND b.parti_id IS NOT DISTINCT FROM $2
            AND b.statu_id IS NOT DISTINCT FROM $3 AND b.kalite_durumu = $4
      WHERE k.aktif AND k.tur IN ${DUZELT_YERI_TURLERI}
      ORDER BY (k.tur IN ('istasyon', 'ara_alan', 'uretim_cikisi')) DESC, k.kod, k.id LIMIT 500`,
    [a.malzemeId, a.partiId, a.statuId, a.kalite],
  );
// 4500 D5 (Risk D3 U4): akıştan düzeltilen istekli teslimin yerine yazılan teslim aynı isteğe bağlanır (istek yeniden açık kalmasın).
export const teslimIstegeBagla = (db: Db, teslimId: number, istekId: number): Promise<unknown[]> =>
  db.sorgu('UPDATE stok_teslim SET istek_id = $2 WHERE id = $1 AND istek_id IS NULL RETURNING id', [teslimId, istekId]);
