import type { Db } from '#cekirdek/db.ts';
import { islemKilidiAl, ortakIslemKilidiAl } from '#cekirdek/kilit.ts';
import type { BedelAyari, BedelAyariGovdesi, PlanAyari, SenaryoDurumu } from '#paylasilan/sozlesme/plan.ts';
import type { DefterOlayi } from '#paylasilan/sozlesme/planlama.ts';
import type { Kaynak } from './kurallar.ts';
import type { DefterYazimi } from './degisiklik-defteri-kurallar.ts';
import { MALZEME_KARTI_IZ_YOLU, malzemeKartiIzParametreleri, type MalzemeKartiAnahtari, type MalzemeKartiIzi } from '#paylasilan/malzeme-karti-izi.ts';

// Hedef: null canlı plan, sayı taslak (senaryo). Canlıya yalnız canlıya alma yazar (P6).
export type Hedef = number | null;

export interface YerlesimSatiri {
  isEmriId: number; kaynak: Kaynak; baslangic: Date; bitis: Date; kilitli: boolean; dondurulmus: boolean; elleSira: number | null;
  // Elle sıranın verildiği andaki adımın rota istasyonu; bilinmiyorsa (eski satır, istasyonsuz adım) boş.
  elleIstasyonId?: number | null;
  // Makineyi planlamacı elle seçti: toptan hesap işi başka makineye taşımaz, yalnız saatini ayarlar.
  elleKaynak?: boolean;
  // Elle bölme (kart #1572): iş adediyle parçalara bölünmüşse her parçanın yeri; ana satır zarftır (ilk parçanın kaynağı, ilk başlangıç,
  // son bitiş). Boş ya da yoksa iş bölünmemiştir.
  parcalar?: ParcaSatiri[];
}
export interface ParcaSatiri {
  no: number; adet: number; kaynak: Kaynak; baslangic: Date; bitis: Date; elleSira: number | null; elleIstasyonId: number | null; elleKaynak: boolean;
  // 1985 a: parça motorun paralel bölmesindendir; motor sonraki öneride bölmeyi yeniden kurar. Yoksa ya da false ise elle bölmedir.
  motorBolmesi?: boolean;
}
type Ham = Omit<YerlesimSatiri, 'kaynak' | 'parcalar'> & { makineId: number | null; kisiId: number | null };
type ParcaHam = Omit<ParcaSatiri, 'kaynak' | 'baslangic' | 'bitis'> & { isEmriId: number; makineId: number | null; kisiId: number | null; baslangic: Date | null; bitis: Date | null };
const kaynakOf = (makineId: number | null, kisiId: number | null): Kaynak => (makineId !== null ? { tur: 'makine', id: makineId } : { tur: 'kisi', id: kisiId! });
const coz = ({ makineId, kisiId, ...r }: Ham): YerlesimSatiri => ({ ...r, kaynak: kaynakOf(makineId, kisiId) });
const PARCA = `is_emri_id AS "isEmriId", parca_no AS no, adet, makine_id AS "makineId", kisi_id AS "kisiId", baslangic, bitis, elle_sira AS "elleSira",
  elle_istasyon_id AS "elleIstasyonId", elle_kaynak AS "elleKaynak", motor_bolmesi AS "motorBolmesi"`;
const PARCA_SUTUN = 'is_emri_id, parca_no, adet, makine_id, kisi_id, baslangic, bitis, elle_sira, elle_istasyon_id, elle_kaynak, motor_bolmesi';
// Yerleşmiş parçalar yerleşimlere eklenir; bölünmemiş işte alan hiç yoktur (eski okuyucuların karşılaştırması değişmez).
function parcalariEkle(satirlar: YerlesimSatiri[], parcalar: readonly ParcaHam[]): YerlesimSatiri[] {
  const h = new Map<number, ParcaSatiri[]>();
  for (const { isEmriId, makineId, kisiId, baslangic, bitis, ...p } of parcalar) {
    if (baslangic !== null && bitis !== null) h.set(isEmriId, [...(h.get(isEmriId) ?? []), { ...p, baslangic, bitis, kaynak: kaynakOf(makineId, kisiId) }]);
  }
  return satirlar.map((y) => (h.has(y.isEmriId) ? { ...y, parcalar: h.get(y.isEmriId)! } : y));
}
const mk = (k: Kaynak) => (k.tur === 'makine' ? k.id : null);
const ks = (k: Kaynak) => (k.tur === 'kisi' ? k.id : null);
const YERLESIM = `is_emri_id AS "isEmriId", makine_id AS "makineId", kisi_id AS "kisiId", baslangic, bitis, kilitli, dondurulmus, elle_sira AS "elleSira", elle_istasyon_id AS "elleIstasyonId", elle_kaynak AS "elleKaynak"`;
const SY_SUTUN = 'senaryo_id, is_emri_id, makine_id, kisi_id, baslangic, bitis, kilitli, dondurulmus, elle_sira, elle_istasyon_id, elle_kaynak';

// 'ortak': taslak yazan. Taslak yazmaları birbirini beklemez, canlıya alma ('tek') sürenlerin bitmesini bekler. Ortak kilidi tutan işlem sonradan
// 'tek' isterse aynı anda yükselten iki işlem kilitlenir: canlıya da alacak işlem baştan 'tek' alır.
// Satır kilidinde ortak isteyen, bekleyen 'tek'in önüne geçer; ara vermeden yazan planlamacılar varken canlıya alma sıra bulamazdı. Danışma
// kilidinin sırası geliş sırasıdır: canlıya alma beklerken gelen taslak yazma onun arkasında bekler.
export async function planSurumu(db: Db, kilit?: 'tek' | 'ortak'): Promise<number> {
  if (kilit === 'tek') await islemKilidiAl(db, PLAN_KILIDI);
  else if (kilit === 'ortak') await ortakIslemKilidiAl(db, PLAN_KILIDI);
  return (await db.tek<{ surum: number }>(`SELECT surum FROM plan_durumu${kilit === undefined ? '' : kilit === 'tek' ? ' FOR UPDATE' : ' FOR SHARE'}`))!.surum;
}
const PLAN_KILIDI = 'plan-durumu';
export const planSurumuArtir = async (db: Db): Promise<number> =>
  (await db.tek<{ surum: number }>('UPDATE plan_durumu SET surum = surum + 1 RETURNING surum'))!.surum;
// 3724: uzun hesap boyunca işlemin bağlantısını sorgulu tutar (idle_in_transaction_session_timeout boşta bekleyeni keser).
export const baglantiyiYokla = async (db: Db): Promise<void> => { await db.sorgu('SELECT 1'); };

export async function yerlesimler(db: Db, hedef: Hedef): Promise<YerlesimSatiri[]> {
  const r = hedef === null
    ? await db.sorgu<Ham>(`SELECT ${YERLESIM} FROM plan_yerlesimi ORDER BY baslangic, is_emri_id`)
    : await db.sorgu<Ham>(`SELECT ${YERLESIM} FROM plan_senaryo_yerlesimi WHERE senaryo_id = $1 ORDER BY baslangic, is_emri_id`, [hedef]);
  const p = hedef === null
    ? await db.sorgu<ParcaHam>(`SELECT ${PARCA} FROM plan_yerlesim_parcasi ORDER BY is_emri_id, parca_no`)
    : await db.sorgu<ParcaHam>(`SELECT ${PARCA} FROM plan_senaryo_yerlesim_parcasi WHERE senaryo_id = $1 ORDER BY is_emri_id, parca_no`, [hedef]);
  return parcalariEkle(r.map(coz), p);
}

// Verilen makinelerde ufuk sonuna dek başlayan canlı yerleşimler; bölünmüş işte parçalar (393 d). 987 a: planlı bitişi geçmiş ama başlamamış
// iş de makinesini korur; ayrım iş başlayınca (çağıran yalnız bekleyen işi sayar) ya da plan işi yeniden yerleştirince düşer.
export function canliMakineAyrimlari(db: Db, makineIdleri: readonly number[], ufukDk: number): Promise<{ makineId: number; isEmriId: number; baslangic: Date }[]> {
  if (makineIdleri.length === 0) return Promise.resolve([]);
  return db.sorgu(
    `SELECT makine_id AS "makineId", is_emri_id AS "isEmriId", baslangic FROM (
       SELECT y.makine_id, y.is_emri_id, y.baslangic, y.bitis FROM plan_yerlesimi y
        WHERE NOT EXISTS (SELECT 1 FROM plan_yerlesim_parcasi p WHERE p.is_emri_id = y.is_emri_id)
       UNION ALL
       SELECT makine_id, is_emri_id, baslangic, bitis FROM plan_yerlesim_parcasi) a
      WHERE makine_id = ANY($1::int[]) AND baslangic < now() + make_interval(mins => $2)
      ORDER BY baslangic, is_emri_id`,
    [[...makineIdleri], ufukDk],
  );
}

// 3390-2: aralıkla kesişen canlı yerleşimler (bölünmüş işte parçalar), başlangıç sırasıyla; Ortak Dosyalar'ın Plan listesi.
export function canliAraliktakiIsler(db: Db, baslangic: Date, bitis: Date): Promise<{ isEmriId: number; makineId: number | null; baslangic: Date }[]> {
  return db.sorgu(
    `SELECT is_emri_id AS "isEmriId", makine_id AS "makineId", baslangic FROM (
       SELECT y.makine_id, y.is_emri_id, y.baslangic, y.bitis FROM plan_yerlesimi y
        WHERE NOT EXISTS (SELECT 1 FROM plan_yerlesim_parcasi p WHERE p.is_emri_id = y.is_emri_id)
       UNION ALL
       SELECT makine_id, is_emri_id, baslangic, bitis FROM plan_yerlesim_parcasi) a
      WHERE baslangic < $2 AND bitis > $1
      ORDER BY baslangic, is_emri_id`,
    [baslangic, bitis],
  );
}

// Canlı plandaki verilen iş emirlerinin yerleşimi, başlangıç sırasıyla.
export async function canliYerlesimleri(db: Db, isEmriIdleri: readonly number[]): Promise<YerlesimSatiri[]> {
  const r = await db.sorgu<Ham>(`SELECT ${YERLESIM} FROM plan_yerlesimi WHERE is_emri_id = ANY($1::int[]) ORDER BY baslangic, is_emri_id`, [isEmriIdleri]);
  const p = await db.sorgu<ParcaHam>(`SELECT ${PARCA} FROM plan_yerlesim_parcasi WHERE is_emri_id = ANY($1::int[]) ORDER BY is_emri_id, parca_no`, [isEmriIdleri]);
  return parcalariEkle(r.map(coz), p);
}

// Plan sapmasının sıra uyumu (782): makinelerin canlı plandaki işleri, başlangıç sırasıyla. Bölünmüş işin parçası kendi makinesinde sayılır.
export async function makinelerinCanliIsleri(db: Db, makineIdleri: readonly number[]): Promise<{ isEmriId: number; makineId: number; baslangic: Date }[]> {
  if (makineIdleri.length === 0) return [];
  return db.sorgu(
    `SELECT is_emri_id AS "isEmriId", makine_id AS "makineId", baslangic FROM plan_yerlesimi WHERE makine_id = ANY($1::int[])
      UNION
     SELECT is_emri_id, makine_id, min(baslangic) FROM plan_yerlesim_parcasi WHERE makine_id = ANY($1::int[]) AND baslangic IS NOT NULL GROUP BY is_emri_id, makine_id
      ORDER BY 3, 1`,
    [makineIdleri],
  );
}

// Yersiz bölmeler: motorun yerleştiremediği bölünmüş işin parçaları (no, adet); bölme planlamacı kaldırana dek kalır.
export interface BolmeParcasi { no: number; adet: number }
export async function yersizBolmeler(db: Db, hedef: Hedef): Promise<Map<number, BolmeParcasi[]>> {
  const r = hedef === null
    ? await db.sorgu<BolmeParcasi & { isEmriId: number }>('SELECT is_emri_id AS "isEmriId", parca_no AS no, adet FROM plan_yerlesim_parcasi WHERE baslangic IS NULL AND NOT motor_bolmesi ORDER BY is_emri_id, parca_no')
    : await db.sorgu<BolmeParcasi & { isEmriId: number }>('SELECT is_emri_id AS "isEmriId", parca_no AS no, adet FROM plan_senaryo_yerlesim_parcasi WHERE senaryo_id = $1 AND baslangic IS NULL AND NOT motor_bolmesi ORDER BY is_emri_id, parca_no', [hedef]);
  const h = new Map<number, BolmeParcasi[]>();
  for (const { isEmriId, ...p } of r) h.set(isEmriId, [...(h.get(isEmriId) ?? []), p]);
  return h;
}

// Açık bir taslakta yerleşimi olan iş emirleri (canlıda olmasa da): "canlı planda değil" uyarısı nedenini söyler.
export async function taslaktakiIsEmirleri(db: Db, isEmriIdleri: readonly number[]): Promise<number[]> {
  const r = await db.sorgu<{ id: number }>(
    `SELECT DISTINCT y.is_emri_id AS id FROM plan_senaryo_yerlesimi y JOIN plan_senaryosu s ON s.id = y.senaryo_id
      WHERE s.durum IN ('acik', 'onayda') AND y.is_emri_id = ANY($1::int[])`, [isEmriIdleri]);
  return r.map((x) => x.id);
}

// Kaldırılmamış sıralama değişikliği iş emrini içeren açık ya da onaydaki taslaklar (Arkon: sıra değişikliği onay bekliyor, 147 a).
export const bekleyenSiralar = async (db: Db, isEmriIdleri: readonly number[]): Promise<{ isEmriId: number; senaryoId: number; durum: 'acik' | 'onayda' }[]> =>
  (isEmriIdleri.length === 0 ? [] : db.sorgu(
    `SELECT DISTINCT i.id AS "isEmriId", s.id AS "senaryoId", s.durum
       FROM plan_senaryo_degisikligi d JOIN plan_senaryosu s ON s.id = d.senaryo_id CROSS JOIN LATERAL unnest(d.is_emri_idleri) AS i (id)
      WHERE d.tur = 'sirala' AND d.kaldirma IS NULL AND s.durum IN ('acik', 'onayda') AND i.id = ANY($1::int[])
        AND s.taban_plan_surumu = (SELECT surum FROM plan_durumu)
      ORDER BY 1, 2`, [[...isEmriIdleri]]));

// Canlıdaki kilidini son olarak çalışma planının yazdığı işler (yazımın kaydı 'sirala'dır); sonradan taslakta kilitlenen ya da kaydırılan iş
// sayılmaz, kaydı bulunmayan da.
export const calismadanKilitliler = async (db: Db, isEmriIdleri: readonly number[]): Promise<number[]> =>
  (isEmriIdleri.length === 0 ? [] : (await db.sorgu<{ id: number }>(
    `SELECT id FROM (
       SELECT DISTINCT ON (i.id) i.id, d.tur
         FROM plan_senaryo_degisikligi d JOIN plan_senaryosu s ON s.id = d.senaryo_id CROSS JOIN LATERAL unnest(d.is_emri_idleri) AS i (id)
        WHERE s.durum = 'canliya_alindi' AND d.kaldirma IS NULL AND d.tur IN ('sirala', 'kilitle', 'tasi') AND i.id = ANY($1::int[])
        ORDER BY i.id, s.kapanma DESC, d.id DESC) son
      WHERE tur = 'sirala'`, [[...isEmriIdleri]])).map((x) => x.id));

// İşin son elle sıralandığı an: canlıya alınmış taslaklarda ve verilen taslakta. Saatten değil defterden okunur; aynı sıra yeniden verilince
// yer değişmez, karar yenidir.
export const sonElleSiralamalar = async (db: Db, hedef: Hedef, isEmriIdleri: readonly number[]): Promise<{ isEmriId: number; zaman: Date }[]> =>
  (isEmriIdleri.length === 0 ? [] : db.sorgu(
    `SELECT i.id AS "isEmriId", max(d.yazma) AS zaman
       FROM plan_senaryo_degisikligi d JOIN plan_senaryosu s ON s.id = d.senaryo_id CROSS JOIN LATERAL unnest(d.is_emri_idleri) AS i (id)
      WHERE d.tur = 'sirala' AND d.kaldirma IS NULL AND (s.durum = 'canliya_alindi' OR s.id = $2) AND d.is_emri_idleri && $1::int[] AND i.id = ANY($1::int[])
      GROUP BY i.id`, [[...isEmriIdleri], hedef]));

// Taslağa yazma: iş emri başına tek yerleşim (eskisi parçalarıyla silinir); parçası verilen iş bölünmüş yazılır.
export async function yerlesimYaz(db: Db, senaryoId: number, y: YerlesimSatiri): Promise<void> {
  await db.sorgu('DELETE FROM plan_senaryo_yerlesimi WHERE senaryo_id = $1 AND is_emri_id = $2', [senaryoId, y.isEmriId]);
  await db.sorgu('DELETE FROM plan_senaryo_yerlesim_parcasi WHERE senaryo_id = $1 AND is_emri_id = $2', [senaryoId, y.isEmriId]);
  await db.sorgu(
    `INSERT INTO plan_senaryo_yerlesimi (${SY_SUTUN}) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [senaryoId, y.isEmriId, mk(y.kaynak), ks(y.kaynak), y.baslangic, y.bitis, y.kilitli, y.dondurulmus, y.elleSira, y.elleSira === null ? null : y.elleIstasyonId ?? null, y.elleKaynak ?? false],
  );
  for (const p of y.parcalar ?? []) {
    await db.sorgu(
      `INSERT INTO plan_senaryo_yerlesim_parcasi (senaryo_id, ${PARCA_SUTUN}) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [senaryoId, y.isEmriId, p.no, p.adet, mk(p.kaynak), ks(p.kaynak), p.baslangic, p.bitis, p.elleSira, p.elleSira === null ? null : p.elleIstasyonId, p.elleKaynak, p.motorBolmesi ?? false],
    );
  }
}
// Yerleşim kalkar; elle bölünmüş işin bölmesi yersiz parçalar olarak kalır (bölmeyi yalnız planlamacı kaldırır). Motorun bölmesi (1985 a)
// yerle birlikte kalkar: motor onu bir sonraki öneride yeniden kurar.
export async function yerlesimleriSil(db: Db, senaryoId: number, isEmriIdleri: readonly number[]): Promise<void> {
  await db.sorgu('DELETE FROM plan_senaryo_yerlesimi WHERE senaryo_id = $1 AND is_emri_id = ANY($2::int[])', [senaryoId, [...isEmriIdleri]]);
  await db.sorgu('DELETE FROM plan_senaryo_yerlesim_parcasi WHERE senaryo_id = $1 AND is_emri_id = ANY($2::int[]) AND motor_bolmesi', [senaryoId, [...isEmriIdleri]]);
  await db.sorgu(
    `UPDATE plan_senaryo_yerlesim_parcasi SET makine_id = NULL, kisi_id = NULL, baslangic = NULL, bitis = NULL, elle_sira = NULL, elle_istasyon_id = NULL
      WHERE senaryo_id = $1 AND is_emri_id = ANY($2::int[])`, [senaryoId, [...isEmriIdleri]]);
}
export const isaretYaz = (db: Db, senaryoId: number, isEmriIdleri: readonly number[], alan: { kilitli?: boolean; dondurulmus?: boolean }) =>
  db.sorgu(
    `UPDATE plan_senaryo_yerlesimi SET kilitli = COALESCE($3, kilitli), dondurulmus = COALESCE($4, dondurulmus)
      WHERE senaryo_id = $1 AND is_emri_id = ANY($2::int[])`,
    [senaryoId, [...isEmriIdleri], alan.kilitli ?? null, alan.dondurulmus ?? null],
  );
export async function elleSiraSil(db: Db, senaryoId: number, isEmriIdleri: readonly number[] | null = null): Promise<void> {
  const p = [senaryoId, isEmriIdleri === null ? null : [...isEmriIdleri]];
  await db.sorgu('UPDATE plan_senaryo_yerlesimi SET elle_sira = NULL, elle_istasyon_id = NULL WHERE senaryo_id = $1 AND elle_sira IS NOT NULL AND ($2::int[] IS NULL OR is_emri_id = ANY($2::int[]))', p);
  await db.sorgu('UPDATE plan_senaryo_yerlesim_parcasi SET elle_sira = NULL, elle_istasyon_id = NULL WHERE senaryo_id = $1 AND elle_sira IS NOT NULL AND ($2::int[] IS NULL OR is_emri_id = ANY($2::int[]))', p);
}

export const canliYeriniYaz = (db: Db, isEmriId: number, y: { baslangic: Date; bitis: Date }, kisiId: number) =>
  db.sorgu('UPDATE plan_yerlesimi SET baslangic = $2, bitis = $3, yazan_kisi_id = $4, yazma = now(), surum = surum + 1 WHERE is_emri_id = $1', [isEmriId, y.baslangic, y.bitis, kisiId]);

// Canlıya alma: verilen iş emirlerinin canlı yerleşimleri taslaktakiyle değişir (taslakta yoksa canlıdan kalkar). Deneme emirlerinin
// (eksi kimlik) yerleşimi canlıya geçmez.
export async function canliyaYaz(db: Db, senaryoId: number, isEmriIdleri: readonly number[], kisiId: number): Promise<void> {
  await db.sorgu('DELETE FROM plan_yerlesimi WHERE is_emri_id = ANY($1::int[])', [[...isEmriIdleri]]);
  await db.sorgu('DELETE FROM plan_yerlesim_parcasi WHERE is_emri_id = ANY($1::int[])', [[...isEmriIdleri]]);
  await db.sorgu(
    `INSERT INTO plan_yerlesimi (is_emri_id, makine_id, kisi_id, baslangic, bitis, kilitli, dondurulmus, elle_sira, elle_istasyon_id, elle_kaynak, yazan_kisi_id)
     SELECT is_emri_id, makine_id, kisi_id, baslangic, bitis, kilitli, dondurulmus, elle_sira, elle_istasyon_id, elle_kaynak, $3
       FROM plan_senaryo_yerlesimi WHERE senaryo_id = $1 AND is_emri_id = ANY($2::int[]) AND is_emri_id > 0`,
    [senaryoId, [...isEmriIdleri], kisiId],
  );
  await db.sorgu(
    `INSERT INTO plan_yerlesim_parcasi (${PARCA_SUTUN}) SELECT ${PARCA_SUTUN} FROM plan_senaryo_yerlesim_parcasi
      WHERE senaryo_id = $1 AND is_emri_id = ANY($2::int[]) AND is_emri_id > 0`,
    [senaryoId, [...isEmriIdleri]],
  );
}

// Taban plan (33 a): canlıya alınan adımın ilk canlı yeri. Canlıya almayla aynı işlemde, canlı plan sürümü kilitliyken yazılır;
// tabanı olan adım atlanır (benzersiz kısıt eşzamanlı ikinci yazmayı da durdurur).
export const tabanYaz = (db: Db, senaryoId: number, adimlar: readonly { isEmriId: number; uretimEmriId: number }[], kisiId: number) =>
  db.sorgu(
    `INSERT INTO plan_taban (is_emri_id, uretim_emri_id, makine_id, kisi_id, baslangic, bitis, plan_surumu, senaryo_id, yazan_kisi_id)
     SELECT y.is_emri_id, a.uretim_emri_id, y.makine_id, y.kisi_id, y.baslangic, y.bitis, (SELECT surum FROM plan_durumu), $1, $4
       FROM plan_yerlesimi y JOIN unnest($2::int[], $3::int[]) AS a(is_emri_id, uretim_emri_id) ON a.is_emri_id = y.is_emri_id
      ORDER BY y.is_emri_id
     ON CONFLICT ON CONSTRAINT plan_taban_is_emri_tek DO NOTHING`,
    [senaryoId, adimlar.map((a) => a.isEmriId), adimlar.map((a) => a.uretimEmriId), kisiId],
  );

// 5217: sondaki dış işin plandaki dönüşü. senaryoId null: canlı plan.
const FD_SUTUN = 'is_emri_id, onculler, izi, cikis, donus';
export const fasonDonusleri = (db: Db, senaryoId: number | null): Promise<{ isEmriId: number; onculler: number[]; izi: string; cikis: Date; donus: Date }[]> =>
  db.sorgu(`SELECT is_emri_id AS "isEmriId", onculler, izi, cikis, donus FROM ${senaryoId === null ? 'plan_fason_donusu' : 'plan_senaryo_fason_donusu WHERE senaryo_id = $1'}`,
    senaryoId === null ? [] : [senaryoId]);
// kalan: kaydı duran son dış işler; ötekilerin (yeniden yazılan, bitmiş ya da kalkmış) kaydı silinir.
export async function fasonDonusleriYaz(db: Db, senaryoId: number, kalan: readonly number[], l: readonly { isEmriId: number; onculler: readonly number[]; izi: string; cikis: Date; donus: Date }[]): Promise<void> {
  await db.sorgu('DELETE FROM plan_senaryo_fason_donusu WHERE senaryo_id = $1 AND NOT is_emri_id = ANY($2::int[])', [senaryoId, [...kalan]]);
  for (const x of l) {
    await db.sorgu(`INSERT INTO plan_senaryo_fason_donusu (senaryo_id, ${FD_SUTUN}) VALUES ($1, $2, $3, $4, $5, $6)`, [senaryoId, x.isEmriId, [...x.onculler], x.izi, x.cikis, x.donus]);
  }
}
// Kuyruğu yeniden yazılan işin ardındaki dönüş eski planındır.
export const fasonDonusuEskit = (db: Db, senaryoId: number, isEmriIdleri: readonly number[]) =>
  db.sorgu('DELETE FROM plan_senaryo_fason_donusu WHERE senaryo_id = $1 AND onculler && $2::int[]', [senaryoId, [...isEmriIdleri]]);
export async function fasonDonusleriniCanliyaYaz(db: Db, senaryoId: number): Promise<void> {
  await db.sorgu('DELETE FROM plan_fason_donusu');
  await db.sorgu(`INSERT INTO plan_fason_donusu (${FD_SUTUN}) SELECT ${FD_SUTUN} FROM plan_senaryo_fason_donusu WHERE senaryo_id = $1`, [senaryoId]);
}

export interface TabanSatiri {
  isEmriId: number; uretimEmriId: number; kaynak: Kaynak; baslangic: string; bitis: string; planSurumu: number; senaryoId: number;
  yazanKisiId: number; zaman: string;
}
export async function tabanOku(db: Db, g: { uretimEmriIdleri?: readonly number[]; isEmriIdleri?: readonly number[] }): Promise<TabanSatiri[]> {
  if (g.uretimEmriIdleri === undefined && g.isEmriIdleri === undefined) return [];
  const r = await db.sorgu<Omit<TabanSatiri, 'kaynak'> & { makineId: number | null; kisiId: number | null }>(
    `SELECT is_emri_id AS "isEmriId", uretim_emri_id AS "uretimEmriId", makine_id AS "makineId", kisi_id AS "kisiId",
            to_json(baslangic) #>> '{}' AS baslangic, to_json(bitis) #>> '{}' AS bitis, plan_surumu AS "planSurumu", senaryo_id AS "senaryoId",
            yazan_kisi_id AS "yazanKisiId", to_json(zaman) #>> '{}' AS zaman
       FROM plan_taban
      WHERE ($1::int[] IS NULL OR uretim_emri_id = ANY($1::int[])) AND ($2::int[] IS NULL OR is_emri_id = ANY($2::int[]))
      ORDER BY uretim_emri_id, baslangic, is_emri_id`,
    [g.uretimEmriIdleri === undefined ? null : [...g.uretimEmriIdleri], g.isEmriIdleri === undefined ? null : [...g.isEmriIdleri]],
  );
  return r.map(({ makineId, kisiId, ...x }) => ({ ...x, kaynak: kaynakOf(makineId, kisiId) }));
}

/* ---------------- ayar ---------------- */

const AYAR = `kural, yon, tampon_gun::float AS "tamponGun", dondurma_gun AS "dondurmaGun", personel_kisiti AS "personelKisiti",
  taslak_emirler AS "taslakEmirler"`;
const AYAR_SUTUN = 'kural, yon, tampon_gun, dondurma_gun, personel_kisiti, taslak_emirler';
const AYAR_ATA = `kural = k.kural, yon = k.yon, tampon_gun = k.tampon_gun, dondurma_gun = k.dondurma_gun, personel_kisiti = k.personel_kisiti,
  taslak_emirler = k.taslak_emirler`;
export const ayarOku = async (db: Db, hedef: Hedef): Promise<PlanAyari> => (hedef === null
  ? await db.tek<PlanAyari>(`SELECT ${AYAR} FROM plan_ayari`)
  : await db.tek<PlanAyari>(`SELECT ${AYAR} FROM plan_senaryo_ayari WHERE senaryo_id = $1`, [hedef]))!;
export const ayarYaz = (db: Db, senaryoId: number, a: PlanAyari) =>
  db.sorgu(
    `UPDATE plan_senaryo_ayari SET kural = $2, yon = $3, tampon_gun = $4, dondurma_gun = $5, personel_kisiti = $6, taslak_emirler = $7
      WHERE senaryo_id = $1`,
    [senaryoId, a.kural, a.yon, a.tamponGun, a.dondurmaGun, a.personelKisiti, a.taslakEmirler],
  );
// Taslağın ayarı ve (148 a) varsa bedel ayarı tek güncellemeyle canlıya geçer: geçmişe canlıya alma başına tek satır düşer.
export const ayariCanliyaYaz = (db: Db, senaryoId: number, kisiId: number) =>
  db.sorgu(`UPDATE plan_ayari SET ${AYAR_ATA}, ${BEDEL_ATA}, degistiren_kisi_id = $2, degisme = now()
              FROM plan_senaryo_ayari k LEFT JOIN plan_senaryo_bedel_ayari b ON b.senaryo_id = k.senaryo_id WHERE k.senaryo_id = $1`, [senaryoId, kisiId]);
export const ayariCanlidanAl = (db: Db, senaryoId: number) =>
  db.sorgu(`UPDATE plan_senaryo_ayari SET ${AYAR_ATA} FROM plan_ayari k WHERE plan_senaryo_ayari.senaryo_id = $1`, [senaryoId]);

/* ---------------- taslak (senaryo) ---------------- */

export interface SenaryoSatiri {
  id: number; ad: string; aciklama: string | null; durum: SenaryoDurumu; tabanPlanSurumu: number; surum: number;
  acanKisiId: number; acilma: string;
}
const SENARYO = `id, ad, aciklama, durum, taban_plan_surumu AS "tabanPlanSurumu", surum, acan_kisi_id AS "acanKisiId", to_json(acilma) #>> '{}' AS acilma`;
// Taslağın sürümü: bağ satırı varsa onunki (boşsa varsayılan), yoksa taslak açıldığı anda güncel olan sürüm (bağ satırı her taslakta
// yazılmasın diye açılış anından çözülür). Boş: koddaki varsayılan.
const SENARYO_MOTOR_SURUMU = `(CASE WHEN EXISTS (SELECT 1 FROM plan_senaryo_motor_ayari WHERE senaryo_id = $1)
  THEN (SELECT surum_id FROM plan_senaryo_motor_ayari WHERE senaryo_id = $1)
  ELSE (SELECT v.id FROM plan_motor_ayar_surumu v, plan_senaryosu s WHERE s.id = $1 AND v.zaman <= s.acilma ORDER BY v.zaman DESC, v.id DESC LIMIT 1) END)`;
export const senaryolar = (db: Db): Promise<SenaryoSatiri[]> =>
  db.sorgu(`SELECT ${SENARYO} FROM plan_senaryosu ORDER BY (durum IN ('acik', 'onayda')) DESC, id DESC LIMIT 20`);
export const senaryo = (db: Db, id: number, kilit = false): Promise<SenaryoSatiri | null> =>
  db.tek(`SELECT ${SENARYO} FROM plan_senaryosu WHERE id = $1${kilit ? ' FOR UPDATE' : ''}`, [id]);
// Kişinin bugünkü canlı plandan açtığı en son açık taslak (A4: başka ekrandan gelen sıralama ona yazılır). Daha eski canlıdan açılmış
// taslakta, ekranda görülen işler olmayabilir.
export const acikTaslagi = (db: Db, kisiId: number): Promise<SenaryoSatiri | null> =>
  db.tek(`SELECT ${SENARYO} FROM plan_senaryosu WHERE durum = 'acik' AND acan_kisi_id = $1
    AND taban_plan_surumu = (SELECT surum FROM plan_durumu) ORDER BY id DESC LIMIT 1`, [kisiId]);
// Son canlıya alınan taslak: canlı plan yalnız taslağın canlıya alınmasıyla değişir (P6).
export const sonCanliyaAlma = (db: Db): Promise<{ zaman: string; kisiId: number } | null> =>
  db.tek(`SELECT to_json(kapanma) #>> '{}' AS zaman, kapatan_kisi_id AS "kisiId" FROM plan_senaryosu
           WHERE durum = 'canliya_alindi' ORDER BY kapanma DESC, id DESC LIMIT 1`);
// Son canlıya alınan taslak, çalışmanın şimdiki sürümünden mi kuruldu. Çalışma ya da canlıya alma yoksa false. Sürümü izlenmeyen eski
// taslakta saate bakılır: taslağın anı isteğin başlangıcı, yazmanınki yazıldığı andır (planlamaKaydiGuncelle); canlıya almadan önce
// başlayıp sonra biten yazma da sonradır.
export const calismaSonYayindan = async (db: Db, anahtar: string): Promise<boolean> =>
  (await db.tek<{ v: boolean }>(`SELECT EXISTS (
     SELECT 1 FROM plan_planlama_kaydi k,
       (SELECT acilma, surum_izli, calisma_surumu FROM plan_senaryosu WHERE durum = 'canliya_alindi' ORDER BY kapanma DESC, id DESC LIMIT 1) s
      WHERE k.anahtar = $1 AND CASE WHEN s.surum_izli THEN k.surum = s.calisma_surumu ELSE k.guncellendi <= s.acilma END) AS v`, [anahtar]))!.v;
// 510 a: taban planın ilk yazılışından sonraki canlıya almalar (ilk canlıya alma tabanı yazar, sayılmaz), yeniden eskiye.
export async function canliyaAlmalar(db: Db): Promise<{ tabanZamani: string | null; satirlar: { senaryoId: number; ad: string; kisiId: number; zaman: string; kapaliKisitlar: string[] | null }[] }> {
  const t = (await db.tek<{ z: string | null }>("SELECT to_json(min(zaman)) #>> '{}' AS z FROM plan_taban"))!.z;
  if (t === null) return { tabanZamani: null, satirlar: [] };
  const satirlar = await db.sorgu<{ senaryoId: number; ad: string; kisiId: number; zaman: string; kapaliKisitlar: string[] | null }>(
    `SELECT id AS "senaryoId", ad, kapatan_kisi_id AS "kisiId", to_json(kapanma) #>> '{}' AS zaman,
            (SELECT o.kapali_kisitlar FROM plan_senaryo_onay_kaydi o WHERE o.senaryo_id = plan_senaryosu.id AND o.islem = 'canliya_al' ORDER BY o.id DESC LIMIT 1) AS "kapaliKisitlar"
       FROM plan_senaryosu
      WHERE durum = 'canliya_alindi' AND kapanma > (SELECT min(zaman) FROM plan_taban) ORDER BY kapanma DESC, id DESC`);
  return { tabanZamani: t, satirlar };
}
export const acikSenaryoSayisi = async (db: Db): Promise<number> =>
  (await db.tek<{ n: number }>("SELECT count(*)::int AS n FROM plan_senaryosu WHERE durum IN ('acik', 'onayda')"))!.n;

const CANLIYI_KOPYALA = `INSERT INTO plan_senaryo_yerlesimi (${SY_SUTUN})
  SELECT $1, is_emri_id, makine_id, kisi_id, baslangic, bitis, kilitli, dondurulmus, elle_sira, elle_istasyon_id, elle_kaynak FROM plan_yerlesimi`;
const CANLI_PARCALARI_KOPYALA = `INSERT INTO plan_senaryo_yerlesim_parcasi (senaryo_id, ${PARCA_SUTUN}) SELECT $1, ${PARCA_SUTUN} FROM plan_yerlesim_parcasi`;
const CANLI_DONUSLERI_KOPYALA = `INSERT INTO plan_senaryo_fason_donusu (senaryo_id, ${FD_SUTUN}) SELECT $1, ${FD_SUTUN} FROM plan_fason_donusu`;

// Yeni taslak canlının tam kopyasıdır: yerleşimler, ayar ve ek vardiyalar; taban, açıldığı andaki canlı plan sürümüdür.
export async function senaryoAc(db: Db, ad: string, aciklama: string | null, kisiId: number): Promise<number> {
  const id = (await db.tek<{ id: number }>(
    'INSERT INTO plan_senaryosu (ad, aciklama, taban_plan_surumu, acan_kisi_id) SELECT $1, $2, surum, $3 FROM plan_durumu RETURNING id',
    [ad, aciklama, kisiId],
  ))!.id;
  await db.sorgu(CANLIYI_KOPYALA, [id]);
  await db.sorgu(CANLI_PARCALARI_KOPYALA, [id]);
  await db.sorgu(CANLI_DONUSLERI_KOPYALA, [id]);
  await db.sorgu(`INSERT INTO plan_senaryo_ayari (senaryo_id, ${AYAR_SUTUN}) SELECT $1, ${AYAR_SUTUN} FROM plan_ayari`, [id]);
  await ekMesaiKopyala(db, null, id);
  return id;
}

// Çoğalt: kaynağın yerleşimleri, ayarı, defteri ve ek vardiyaları yeni taslağa kopyalanır; taban kaynağınkidir.
export async function senaryoCogalt(db: Db, kaynakId: number, ad: string, kisiId: number): Promise<number> {
  const id = (await db.tek<{ id: number }>(
    `INSERT INTO plan_senaryosu (ad, aciklama, taban_plan_surumu, acan_kisi_id)
     SELECT $2, aciklama, taban_plan_surumu, $3 FROM plan_senaryosu WHERE id = $1 RETURNING id`,
    [kaynakId, ad, kisiId],
  ))!.id;
  await db.sorgu(`INSERT INTO plan_senaryo_yerlesimi (${SY_SUTUN})
                  SELECT $2, is_emri_id, makine_id, kisi_id, baslangic, bitis, kilitli, dondurulmus, elle_sira, elle_istasyon_id, elle_kaynak FROM plan_senaryo_yerlesimi WHERE senaryo_id = $1`,
  [kaynakId, id]);
  await db.sorgu(`INSERT INTO plan_senaryo_yerlesim_parcasi (senaryo_id, ${PARCA_SUTUN})
                  SELECT $2, ${PARCA_SUTUN} FROM plan_senaryo_yerlesim_parcasi WHERE senaryo_id = $1`, [kaynakId, id]);
  await db.sorgu(`INSERT INTO plan_senaryo_fason_donusu (senaryo_id, ${FD_SUTUN}) SELECT $2, ${FD_SUTUN} FROM plan_senaryo_fason_donusu WHERE senaryo_id = $1`, [kaynakId, id]);
  await db.sorgu(`INSERT INTO plan_senaryo_ayari (senaryo_id, ${AYAR_SUTUN}) SELECT $2, ${AYAR_SUTUN} FROM plan_senaryo_ayari WHERE senaryo_id = $1`, [kaynakId, id]);
  await db.sorgu(`INSERT INTO plan_senaryo_degisikligi (senaryo_id, tur, ozet, is_emri_idleri, veri, yazan_kisi_id)
                  SELECT $2, tur, ozet, is_emri_idleri, veri, yazan_kisi_id FROM plan_senaryo_degisikligi WHERE senaryo_id = $1 AND kaldirma IS NULL ORDER BY id`,
  [kaynakId, id]);
  await db.sorgu(`INSERT INTO plan_senaryo_bedel_ayari (senaryo_id, ${BEDEL_SUTUN}) SELECT $2, ${BEDEL_SUTUN} FROM plan_senaryo_bedel_ayari WHERE senaryo_id = $1`, [kaynakId, id]);
  // Çoğaltılan taslak kaynağın motor ayarı sürümünde ve kuralında kalır (774 a, 830 a); açılış anından çözülmesin diye bağ yazılır (varsayılandaysa boş).
  await db.sorgu(`INSERT INTO plan_senaryo_motor_ayari (senaryo_id, surum_id, kural, kisi_id)
    SELECT $2, ${SENARYO_MOTOR_SURUMU}, (SELECT kural FROM plan_senaryo_motor_ayari WHERE senaryo_id = $1), $3`, [kaynakId, id, kisiId]);
  await ekMesaiKopyala(db, kaynakId, id);
  return id;
}

export const senaryoBilgiYaz = (db: Db, id: number, ad: string, aciklama: string | null) =>
  db.sorgu('UPDATE plan_senaryosu SET ad = $2, aciklama = $3, surum = surum + 1 WHERE id = $1', [id, ad, aciklama]);
// İçerik değişince taslak artık kurulduğu çalışmanın kendisi değildir: çalışma sürümü boşalır.
export const senaryoSurumArtir = async (db: Db, id: number): Promise<number> =>
  (await db.tek<{ surum: number }>('UPDATE plan_senaryosu SET surum = surum + 1, calisma_surumu = NULL WHERE id = $1 RETURNING surum', [id]))!.surum;
// Motor ayarı ve kuralı yerleşimi değiştirmez; çalışma sürümü kalır.
export const senaryoAyarSurumuArtir = (db: Db, id: number) =>
  db.sorgu('UPDATE plan_senaryosu SET surum = surum + 1 WHERE id = $1', [id]);
export const calismaSurumuYaz = (db: Db, id: number, calismaSurumu: number) =>
  db.sorgu('UPDATE plan_senaryosu SET calisma_surumu = $2 WHERE id = $1', [id, calismaSurumu]);
// Canlıya yalnız onaydaki, vazgeçme yalnız açık taslak kapanır.
export const senaryoKapat = (db: Db, id: number, durum: 'canliya_alindi' | 'vazgecildi', kisiId: number) =>
  db.sorgu('UPDATE plan_senaryosu SET durum = $2, kapanma = now(), kapatan_kisi_id = $3, surum = surum + 1 WHERE id = $1 AND durum = $4',
    [id, durum, kisiId, durum === 'canliya_alindi' ? 'onayda' : 'acik']);
// 502 a: aynı tabandan açılmış öbür açık ve onaydaki taslaklar (biri canlıya alınınca bayatlarlar); kilitli okunur.
export const kardesTaslaklar = (db: Db, id: number, taban: number): Promise<{ id: number; durum: 'acik' | 'onayda' }[]> =>
  db.sorgu(`SELECT id, durum FROM plan_senaryosu WHERE id <> $1 AND taban_plan_surumu = $2 AND durum IN ('acik', 'onayda') ORDER BY id FOR UPDATE`, [id, taban]);
export const senaryoDurumYaz = (db: Db, id: number, durumdan: 'acik' | 'onayda', duruma: 'acik' | 'onayda') =>
  db.sorgu('UPDATE plan_senaryosu SET durum = $3, surum = surum + 1 WHERE id = $1 AND durum = $2', [id, durumdan, duruma]);
export const tabanYenile = (db: Db, id: number) =>
  db.sorgu('UPDATE plan_senaryosu SET taban_plan_surumu = (SELECT surum FROM plan_durumu), surum = surum + 1, calisma_surumu = NULL WHERE id = $1', [id]);

// Değişiklikleri at: taslak yeniden canlının kopyası olur, defterin kayıtları kaldırılmış olur (379 a: silinmez), taban yenilenir.
export async function senaryoSifirla(db: Db, id: number, kisiId: number): Promise<void> {
  await db.sorgu('DELETE FROM plan_senaryo_yerlesimi WHERE senaryo_id = $1', [id]);
  await db.sorgu('DELETE FROM plan_senaryo_yerlesim_parcasi WHERE senaryo_id = $1', [id]);
  await db.sorgu('DELETE FROM plan_senaryo_fason_donusu WHERE senaryo_id = $1', [id]);
  await db.sorgu(CANLIYI_KOPYALA, [id]);
  await db.sorgu(CANLI_PARCALARI_KOPYALA, [id]);
  await db.sorgu(CANLI_DONUSLERI_KOPYALA, [id]);
  await ayariCanlidanAl(db, id);
  await bedelTaslaktanSil(db, id);
  await carpanTaslaktanSil(db, id, null);
  await ekMesaiCanlidanAl(db, id);
  await db.sorgu('UPDATE plan_senaryo_degisikligi SET kaldiran_kisi_id = $2, kaldirma = now() WHERE senaryo_id = $1 AND kaldirma IS NULL', [id, kisiId]);
  await tabanYenile(db, id);
}

// İş emirlerini canlıdaki hâline döndürür (tek değişikliği kaldırma ve yeniden temellendirme).
export async function canlidanAl(db: Db, id: number, isEmriIdleri: readonly number[]): Promise<void> {
  await db.sorgu('DELETE FROM plan_senaryo_yerlesimi WHERE senaryo_id = $1 AND is_emri_id = ANY($2::int[])', [id, [...isEmriIdleri]]);
  await db.sorgu('DELETE FROM plan_senaryo_yerlesim_parcasi WHERE senaryo_id = $1 AND is_emri_id = ANY($2::int[])', [id, [...isEmriIdleri]]);
  await db.sorgu(`INSERT INTO plan_senaryo_yerlesimi (${SY_SUTUN})
                  SELECT $1, is_emri_id, makine_id, kisi_id, baslangic, bitis, kilitli, dondurulmus, elle_sira, elle_istasyon_id, elle_kaynak FROM plan_yerlesimi
                   WHERE is_emri_id = ANY($2::int[])`, [id, [...isEmriIdleri]]);
  await db.sorgu(`${CANLI_PARCALARI_KOPYALA} WHERE is_emri_id = ANY($2::int[])`, [id, [...isEmriIdleri]]);
  await db.sorgu(`DELETE FROM plan_senaryo_fason_donusu t WHERE senaryo_id = $1 AND (onculler && $2::int[]
                    OR EXISTS (SELECT 1 FROM plan_fason_donusu c WHERE c.is_emri_id = t.is_emri_id AND c.onculler && $2::int[]))`, [id, [...isEmriIdleri]]);
  await db.sorgu(`${CANLI_DONUSLERI_KOPYALA} WHERE onculler && $2::int[]`, [id, [...isEmriIdleri]]);
}

/* ---------------- değişiklik defteri ---------------- */

export interface DegisiklikSatiri {
  id: number; senaryoId: number; tur: string; ozet: string; isEmriIdleri: number[]; veri: Record<string, unknown> | null; yazma: string;
}
export const degisiklikler = (db: Db, senaryoIdleri: readonly number[]): Promise<DegisiklikSatiri[]> =>
  db.sorgu(`SELECT id, senaryo_id AS "senaryoId", tur, ozet, is_emri_idleri AS "isEmriIdleri", veri, to_json(yazma) #>> '{}' AS yazma
              FROM plan_senaryo_degisikligi WHERE senaryo_id = ANY($1::int[]) AND kaldirma IS NULL ORDER BY id`, [[...senaryoIdleri]]);
export const degisiklikEkle = (db: Db, senaryoId: number, d: { tur: string; ozet: string; isEmriIdleri: readonly number[]; veri?: unknown }, kisiId: number) =>
  db.sorgu('INSERT INTO plan_senaryo_degisikligi (senaryo_id, tur, ozet, is_emri_idleri, veri, yazan_kisi_id) VALUES ($1, $2, $3, $4, $5, $6)',
    [senaryoId, d.tur, d.ozet.slice(0, 300), [...d.isEmriIdleri], d.veri === undefined ? null : JSON.stringify(d.veri), kisiId]);
// Acil sipariş denemesi (286 b): canlıya alınınca açılan taslak siparişin kimliği deneme kaydına yazılır; onayda kayıt kilitlenir.
export const degisiklikVerisiYaz = (db: Db, id: number, veri: unknown) =>
  db.sorgu('UPDATE plan_senaryo_degisikligi SET veri = $2 WHERE id = $1', [id, JSON.stringify(veri)]);
export const acilSiparisDenemesi = (db: Db, siparisId: number): Promise<DegisiklikSatiri | null> =>
  db.tek<DegisiklikSatiri>(`SELECT id, senaryo_id AS "senaryoId", tur, ozet, is_emri_idleri AS "isEmriIdleri", veri, to_json(yazma) #>> '{}' AS yazma
            FROM plan_senaryo_degisikligi WHERE tur = 'acil_emir' AND (veri ->> 'siparisId')::int = $1 AND kaldirma IS NULL ORDER BY id LIMIT 1 FOR UPDATE`, [siparisId]);
// 379 a: defter kaydı silinmez; kaldıran ve zaman işaretlenir, okumalar kaldırılmamışları görür.
export const degisiklikKaldir = (db: Db, senaryoId: number, ids: readonly number[], kisiId: number) =>
  db.sorgu('UPDATE plan_senaryo_degisikligi SET kaldiran_kisi_id = $3, kaldirma = now() WHERE senaryo_id = $1 AND id = ANY($2::int[]) AND kaldirma IS NULL',
    [senaryoId, [...ids], kisiId]);

/* ---------------- onay kaydı (146, 147 a) ---------------- */

export type OnayIslemi = 'onaya_gonder' | 'onaydan_cek' | 'geri_gonder' | 'canliya_al';
// 3669: kapaliKisitlar kaydın yazıldığı andaki çalışmanın kapalı kısıtlarıdır; verilmezse (null) bilinmiyor.
export const onayKaydiEkle = (db: Db, senaryoId: number, islem: OnayIslemi, kisiId: number, metin: string | null, dortGozsuz = false, kapaliKisitlar: readonly string[] | null = null) =>
  db.sorgu('INSERT INTO plan_senaryo_onay_kaydi (senaryo_id, islem, kisi_id, metin, dort_gozsuz, kapali_kisitlar) VALUES ($1, $2, $3, $4, $5, $6::text[])',
    [senaryoId, islem, kisiId, metin, dortGozsuz, kapaliKisitlar === null ? null : [...kapaliKisitlar]]);
// Senaryonun son onaya gönderme kaydındaki kapalı liste; onaylayan gönderenin gördüğü listeyi görür. Kayıt ya da liste yoksa null.
export async function onayaGonderilenKapali(db: Db, senaryoId: number): Promise<string[] | null> {
  return (await db.tek<{ k: string[] | null }>(
    "SELECT kapali_kisitlar AS k FROM plan_senaryo_onay_kaydi WHERE senaryo_id = $1 AND islem = 'onaya_gonder' ORDER BY id DESC LIMIT 1", [senaryoId]))?.k ?? null;
}
export interface OnaySatiri {
  senaryoId: number; gonderenKisiId: number; gonderme: string; not: string | null;
  geriGonderenKisiId: number | null; geriGonderme: string | null; geriNeden: string | null;
}
// Senaryonun son gönderme kaydı ve ondan sonraki son geri gönderme; hiç gönderilmemiş senaryo listede yok.
export const sonOnaylar = (db: Db, senaryoIdleri: readonly number[]): Promise<OnaySatiri[]> =>
  db.sorgu(`SELECT g.senaryo_id AS "senaryoId", g.kisi_id AS "gonderenKisiId", to_json(g.zaman) #>> '{}' AS gonderme, g.metin AS "not",
                   r.kisi_id AS "geriGonderenKisiId", to_json(r.zaman) #>> '{}' AS "geriGonderme", r.metin AS "geriNeden"
              FROM (SELECT DISTINCT ON (senaryo_id) * FROM plan_senaryo_onay_kaydi
                     WHERE senaryo_id = ANY($1::int[]) AND islem = 'onaya_gonder' ORDER BY senaryo_id, id DESC) g
              LEFT JOIN LATERAL (SELECT kisi_id, zaman, metin FROM plan_senaryo_onay_kaydi
                                  WHERE senaryo_id = g.senaryo_id AND islem = 'geri_gonder' AND id > g.id ORDER BY id DESC LIMIT 1) r ON true`,
  [[...senaryoIdleri]]);

/* ---------------- bedel ayarı (209 a) ---------------- */

const BEDEL_SUTUNLARI: Record<keyof BedelAyari, string> = {
  tabanBedelSaat: 'taban_bedel_saat', finansmanOraniGun: 'finansman_orani_gun', karRiskiOraniGun: 'kar_riski_orani_gun',
  yuksekEsigi: 'yuksek_esigi', dusukEsigi: 'dusuk_esigi', yuksekCarpani: 'yuksek_carpani', normalCarpani: 'normal_carpani',
  dusukCarpani: 'dusuk_carpani',
};
const BEDEL_ANAHTARLARI = Object.keys(BEDEL_SUTUNLARI) as (keyof BedelAyari)[];
// Taslakta bedel satırı yoksa (b boş) canlı değer kalır; finansman oranı null olabildiği için COALESCE değil.
const BEDEL_ATA = Object.values(BEDEL_SUTUNLARI).map((x) => `${x} = CASE WHEN b.senaryo_id IS NULL THEN plan_ayari.${x} ELSE b.${x} END`).join(', ');

const BEDEL_SUTUN = Object.values(BEDEL_SUTUNLARI).join(', ');
const BEDEL_SEC = BEDEL_ANAHTARLARI.map((k) => `${BEDEL_SUTUNLARI[k]} AS "${k}"`).join(', ');

// Taslağın bedel ayarı (148 a): taslakta bedel değişikliği yoksa canlınınki.
export async function bedelAyariOku(db: Db, hedef: Hedef = null): Promise<BedelAyari> {
  const r = (hedef === null ? null : await db.tek<Record<keyof BedelAyari, string | null>>(
    `SELECT ${BEDEL_SEC} FROM plan_senaryo_bedel_ayari WHERE senaryo_id = $1`, [hedef],
  )) ?? (await db.tek<Record<keyof BedelAyari, string | null>>(`SELECT ${BEDEL_SEC} FROM plan_ayari`))!;
  const sayi = (k: keyof BedelAyari) => Number(r[k]);
  return {
    tabanBedelSaat: sayi('tabanBedelSaat'), finansmanOraniGun: r.finansmanOraniGun === null ? null : Number(r.finansmanOraniGun),
    karRiskiOraniGun: sayi('karRiskiOraniGun'), yuksekEsigi: sayi('yuksekEsigi'), dusukEsigi: sayi('dusukEsigi'),
    yuksekCarpani: sayi('yuksekCarpani'), normalCarpani: sayi('normalCarpani'), dusukCarpani: sayi('dusukCarpani'),
  };
}

// 148 a: taslağa yazma. Satır ilk değişiklikte canlının kopyası olarak açılır, verilen alanlar üstüne yazılır. Verilmeyen alan yazılmaz:
// finansman oranı null verilebildiği için yalnız undefined atlanır.
export async function bedelTaslagaYaz(db: Db, senaryoId: number, a: BedelAyariGovdesi): Promise<void> {
  await db.sorgu(`INSERT INTO plan_senaryo_bedel_ayari (senaryo_id, ${BEDEL_SUTUN}) SELECT $1, ${BEDEL_SUTUN} FROM plan_ayari ON CONFLICT DO NOTHING`, [senaryoId]);
  const alanlar = BEDEL_ANAHTARLARI.filter((k) => a[k] !== undefined);
  if (alanlar.length === 0) return;
  await db.sorgu(
    `UPDATE plan_senaryo_bedel_ayari SET ${alanlar.map((k, i) => `${BEDEL_SUTUNLARI[k]} = $${i + 2}`).join(', ')} WHERE senaryo_id = $1`,
    [senaryoId, ...alanlar.map((k) => a[k])],
  );
}
export const bedelTaslaktanSil = (db: Db, senaryoId: number) => db.sorgu('DELETE FROM plan_senaryo_bedel_ayari WHERE senaryo_id = $1', [senaryoId]);

/* ---------------- motor ayarı (kart 811; 773 a, 774 a) ---------------- */

export interface MotorAyarSurumSatiri { id: number; degerler: Record<string, unknown>; yazanKisiId: number; zaman: string }
const MOTOR_SURUM = `id, degerler, yazan_kisi_id AS "yazanKisiId", to_json(zaman) #>> '{}' AS zaman`;

export const motorAyarGuncelSurumu = (db: Db): Promise<MotorAyarSurumSatiri | null> =>
  db.tek(`SELECT ${MOTOR_SURUM} FROM plan_motor_ayar_surumu ORDER BY zaman DESC, id DESC LIMIT 1`);
export const motorAyarSenaryoSurumu = (db: Db, senaryoId: number): Promise<MotorAyarSurumSatiri | null> =>
  db.tek(`SELECT ${MOTOR_SURUM} FROM plan_motor_ayar_surumu WHERE id = ${SENARYO_MOTOR_SURUMU}`, [senaryoId]);
// Aynı anda iki yazma güncel sürümü aynı okuyup iki satır yazmasın: karşılaştırma ve yazma bu kilitle sıralanır.
export const motorAyarYazmaKilidi = (db: Db): Promise<void> => islemKilidiAl(db, 'plan_motor_ayari');
export const motorAyarSurumuYaz = async (db: Db, degerler: Record<string, unknown>, kisiId: number): Promise<MotorAyarSurumSatiri> =>
  (await db.tek<MotorAyarSurumSatiri>(`INSERT INTO plan_motor_ayar_surumu (degerler, yazan_kisi_id) VALUES ($1, $2) RETURNING ${MOTOR_SURUM}`,
    [JSON.stringify(degerler), kisiId]))!;
export const motorAyarSenaryoyaBagla = (db: Db, senaryoId: number, surumId: number, kisiId: number) =>
  db.sorgu(`INSERT INTO plan_senaryo_motor_ayari (senaryo_id, surum_id, kisi_id) VALUES ($1, $2, $3)
            ON CONFLICT (senaryo_id) DO UPDATE SET surum_id = EXCLUDED.surum_id, kisi_id = EXCLUDED.kisi_id, zaman = now()`, [senaryoId, surumId, kisiId]);
// 830 a: taslağa özel kural; bağ satırı yoksa taslağın bugünkü sürümüyle açılır (sürüm değişmez).
export const motorSenaryoKurali = async (db: Db, senaryoId: number): Promise<string | null> =>
  (await db.tek<{ kural: string | null }>('SELECT kural FROM plan_senaryo_motor_ayari WHERE senaryo_id = $1', [senaryoId]))?.kural ?? null;
export const motorSenaryoKuraliYaz = (db: Db, senaryoId: number, kural: string | null, kisiId: number) =>
  db.sorgu(`INSERT INTO plan_senaryo_motor_ayari (senaryo_id, surum_id, kural, kisi_id) SELECT $1, ${SENARYO_MOTOR_SURUMU}, $2, $3
            ON CONFLICT (senaryo_id) DO UPDATE SET kural = EXCLUDED.kural, kisi_id = EXCLUDED.kisi_id, zaman = now()`, [senaryoId, kural, kisiId]);

/* ---------------- elle çarpan (195 a) ---------------- */

export interface CarpanSatiri { carpan: string; gerekce: string; kisiId: number; zaman: string }
export const carpanGecmisi = (db: Db, siparisId: number) =>
  db.sorgu<CarpanSatiri>(
    `SELECT carpan, gerekce, kisi_id AS "kisiId", to_json(zaman) #>> '{}' AS zaman FROM plan_siparis_carpani WHERE siparis_id = $1 ORDER BY id DESC`,
    [siparisId],
  );
// 815 (699/3 a): çarpan artık yazılmaz; taslak silinirken ya da eski değişiklik kaldırılırken taslağın eski satırı silinir.
export const carpanTaslaktanSil = (db: Db, senaryoId: number, siparisId: number | null) =>
  db.sorgu('DELETE FROM plan_senaryo_siparis_carpani WHERE senaryo_id = $1 AND ($2::int IS NULL OR siparis_id = $2)', [senaryoId, siparisId]);

/* ---------------- ek mesai (507 2 a, 508 1 a) ---------------- */

// Hedefin (boş: canlı) ek vardiyaları; saat yazıldığı andaki vardiya süresidir. personelId (3282 2a-2): tezgâhı çalıştıracak kişi; boşsa
// motor sanal kişi ekler.
export interface EkMesaiSatiri { makineId: number; gun: string; vardiyaId: number; saat: number; personelId: number | null }
export async function ekMesailer(db: Db, hedef: Hedef): Promise<EkMesaiSatiri[]> {
  const r = await db.sorgu<Omit<EkMesaiSatiri, 'saat'> & { saat: string }>(
    `SELECT makine_id AS "makineId", to_char(gun, 'YYYY-MM-DD') AS gun, vardiya_id AS "vardiyaId", saat, personel_kisi_id AS "personelId" FROM plan_senaryo_ek_mesai
      WHERE senaryo_id IS NOT DISTINCT FROM $1 ORDER BY gun, makine_id, vardiya_id`, [hedef]);
  return r.map((x) => ({ ...x, saat: Number(x.saat) }));
}
// Taslağın ek vardiyaları baştan yazılır (yeni liste eskisinin yerine geçer).
export async function ekMesaiYaz(db: Db, senaryoId: number, satirlar: readonly EkMesaiSatiri[]): Promise<void> {
  await db.sorgu('DELETE FROM plan_senaryo_ek_mesai WHERE senaryo_id = $1', [senaryoId]);
  if (satirlar.length === 0) return;
  await db.sorgu(
    `INSERT INTO plan_senaryo_ek_mesai (senaryo_id, makine_id, gun, vardiya_id, saat, personel_kisi_id)
     SELECT $1, * FROM unnest($2::int[], $3::date[], $4::int[], $5::numeric[], $6::int[])`,
    [senaryoId, satirlar.map((x) => x.makineId), satirlar.map((x) => x.gun), satirlar.map((x) => x.vardiyaId), satirlar.map((x) => x.saat), satirlar.map((x) => x.personelId)]);
}
const EK_MESAI_SUTUN = 'makine_id, gun, vardiya_id, saat, personel_kisi_id';
// Yeni taslak canlının, çoğaltılan kaynağının ek vardiyalarıyla açılır (kaynak boş: canlı).
export const ekMesaiKopyala = (db: Db, kaynak: Hedef, senaryoId: number) =>
  db.sorgu(`INSERT INTO plan_senaryo_ek_mesai (senaryo_id, ${EK_MESAI_SUTUN}) SELECT $2, ${EK_MESAI_SUTUN} FROM plan_senaryo_ek_mesai
             WHERE senaryo_id IS NOT DISTINCT FROM $1`, [kaynak, senaryoId]);
// Taslağın ek vardiyaları canlınınkine döner.
export async function ekMesaiCanlidanAl(db: Db, senaryoId: number): Promise<void> {
  await db.sorgu('DELETE FROM plan_senaryo_ek_mesai WHERE senaryo_id = $1', [senaryoId]);
  await ekMesaiKopyala(db, null, senaryoId);
}
// Canlıya almada canlının ek vardiyaları taslağınkiyle değişir.
export async function ekMesaiCanliyaYaz(db: Db, senaryoId: number): Promise<void> {
  await db.sorgu('DELETE FROM plan_senaryo_ek_mesai WHERE senaryo_id IS NULL');
  await db.sorgu(`INSERT INTO plan_senaryo_ek_mesai (senaryo_id, ${EK_MESAI_SUTUN}) SELECT NULL, ${EK_MESAI_SUTUN} FROM plan_senaryo_ek_mesai
                   WHERE senaryo_id = $1`, [senaryoId]);
}
// Haftalık ek mesai sınırı (saat); boşsa null (çağıran eski motorun varsayılanını kullanır).
export const ekMesaiSiniri = async (db: Db): Promise<number | null> => {
  const r = await db.tek<{ s: string | null }>('SELECT ek_mesai_hafta_saat AS s FROM plan_ayari');
  return r?.s == null ? null : Number(r.s);
};

// Planlama çalışması ve sayfa tercihleri (658 b, 662 a): Reçete ve Rota'nın kayıt deposuyla aynı biçim, plan modülünün tablosunda. Sürüm
// tek sayaçtan gelir; geçmişi tablonun tetikleyicisi yazar.
const PLANLAMA_SUTUNLARI = 'anahtar, bicim, deger, surum';
export interface PlanlamaKaydi { anahtar: string; bicim: 'json' | 'metin'; deger: unknown; surum: number }

export async function planlamaKayitlari(db: Db): Promise<PlanlamaKaydi[]> {
  return db.sorgu<PlanlamaKaydi>(`SELECT ${PLANLAMA_SUTUNLARI} FROM plan_planlama_kaydi ORDER BY anahtar`);
}

export async function planlamaKaydi(db: Db, anahtar: string): Promise<PlanlamaKaydi | null> {
  return db.tek<PlanlamaKaydi>(`SELECT ${PLANLAMA_SUTUNLARI} FROM plan_planlama_kaydi WHERE anahtar = $1`, [anahtar]);
}

// Yazmadan önce satırı kilitler: aynı kayda eşzamanlı iki yazma sürüm denetiminden sırayla geçer. Kayıt yoksa ilk yazmayı birincil anahtar
// ayırır (eşzamanlı ikinci INSERT hiçbir şey döndürmez).
export async function planlamaSurumKilitle(db: Db, anahtar: string): Promise<number | null> {
  return (await db.tek<{ surum: number }>('SELECT surum FROM plan_planlama_kaydi WHERE anahtar = $1 FOR UPDATE', [anahtar]))?.surum ?? null;
}

export async function planlamaKaydiEkle(db: Db, g: { anahtar: string; bicim: string; deger: unknown; kisiId: number }): Promise<PlanlamaKaydi | null> {
  return db.tek<PlanlamaKaydi>(
    `INSERT INTO plan_planlama_kaydi (anahtar, bicim, deger, surum, guncelleyen_kisi_id)
     VALUES ($1, $2, $3::jsonb, nextval('plan_planlama_surum'), $4)
     ON CONFLICT (anahtar) DO NOTHING
     RETURNING ${PLANLAMA_SUTUNLARI}`,
    [g.anahtar, g.bicim, JSON.stringify(g.deger), g.kisiId],
  );
}

// gonderim: aynı işlemde açılan plan taslağı bu yazmayı taşır; yazma taslağın anıyla (işlemin başı) damgalanır.
export async function planlamaKaydiGuncelle(db: Db, g: { anahtar: string; bicim: string; deger: unknown; kisiId: number; gonderim?: boolean }): Promise<PlanlamaKaydi | null> {
  return db.tek<PlanlamaKaydi>(
    `UPDATE plan_planlama_kaydi
        SET bicim = $2, deger = $3::jsonb, surum = nextval('plan_planlama_surum'), guncelleyen_kisi_id = $4, guncellendi = CASE WHEN $5::boolean THEN now() ELSE clock_timestamp() END
      WHERE anahtar = $1
      RETURNING ${PLANLAMA_SUTUNLARI}`,
    [g.anahtar, g.bicim, JSON.stringify(g.deger), g.kisiId, g.gonderim === true],
  );
}

// "Şu an X düzenliyor" şeridi: kaydı en son yazan ve zamanı. Sütunlar yazmada (planlamaKaydiEkle, planlamaKaydiGuncelle) dolar; ilk yazmada
// guncellendi tablonun varsayılanıdır.
export async function planlamaDuzenleyen(db: Db, anahtar: string): Promise<{ kisiId: number; zaman: string; surum: number } | null> {
  return db.tek(
    `SELECT guncelleyen_kisi_id AS "kisiId", to_json(guncellendi) #>> '{}' AS zaman, surum FROM plan_planlama_kaydi WHERE anahtar = $1`, [anahtar]);
}

export async function planlamaKaydiSil(db: Db, anahtar: string): Promise<boolean> {
  return (await db.sorgu<{ anahtar: string }>('DELETE FROM plan_planlama_kaydi WHERE anahtar = $1 RETURNING anahtar', [anahtar])).length > 0;
}

// 508 2 a: kaydın geçmişteki son (bir önceki) sürümü; geçmiş yoksa null.
export async function planlamaSonGecmis(db: Db, anahtar: string): Promise<{ surum: number; bicim: string; deger: unknown } | null> {
  return db.tek('SELECT surum, bicim, deger FROM plan_planlama_kaydi_gecmisi WHERE anahtar = $1 ORDER BY id DESC LIMIT 1', [anahtar]);
}

/* ---------------- değişiklik defteri (2129-2 b) ---------------- */
// Yalnız ekleme; satırlar çalışma yazmasıyla aynı işlemde girer. Kişi adı kisiler modülünden alınır.
export async function defterYaz(db: Db, kisiId: number, l: readonly DefterYazimi[]): Promise<void> {
  if (l.length === 0) return;
  await db.sorgu(
    `INSERT INTO plan_degisiklik_defteri (olay, bekleyen_id, ne, ayrinti, isler, gerekce, kisi_id)
     SELECT x.olay, x.bekleyen_id, x.ne, x.ayrinti, ARRAY(SELECT jsonb_array_elements_text(x.isler)), x.gerekce, $2
       FROM ROWS FROM (jsonb_to_recordset($1::jsonb) AS (olay text, bekleyen_id text, ne text, ayrinti text, isler jsonb, gerekce text)) WITH ORDINALITY
            AS x(olay, bekleyen_id, ne, ayrinti, isler, gerekce, sira)
      ORDER BY x.sira`,
    [JSON.stringify(l.map((x) => ({ olay: x.olay, bekleyen_id: x.bekleyenId, ne: x.ne, ayrinti: x.ayrinti, isler: x.isler, gerekce: x.gerekce }))), kisiId],
  );
}

// 3733: taslağın tabanından bu yana ortak çalışmaya yapılan yazmalar. Geçmiş satırı bir sürümün değeridir; degistiren ve degisti onu
// sonraki sürüme geçiren yazmadır (kayıt tetikleyicisi). Geçmiş anahtar başına son 50 sürümü tutar; taban sürümü düşmüş olabilir.
export interface PlanlamaGecisi { surum: number; degistirenKisiId: number | null; degisti: string }
export async function planlamaGecisleri(db: Db, anahtar: string, tabanSurum: number): Promise<PlanlamaGecisi[]> {
  return db.sorgu<PlanlamaGecisi>(
    `SELECT surum::float8 AS surum, degistiren_kisi_id AS "degistirenKisiId", to_json(degisti) #>> '{}' AS degisti
       FROM plan_planlama_kaydi_gecmisi WHERE anahtar = $1 AND surum >= $2 ORDER BY id`,
    [anahtar, tabanSurum],
  );
}
export async function planlamaGecmisDegerleri(db: Db, anahtar: string, surumler: readonly number[]): Promise<{ surum: number; deger: unknown }[]> {
  if (surumler.length === 0) return [];
  return db.sorgu(
    'SELECT surum::float8 AS surum, deger FROM plan_planlama_kaydi_gecmisi WHERE anahtar = $1 AND surum = ANY($2::bigint[])', [anahtar, surumler]);
}
// Defter satırı çalışma yazmasıyla aynı işlemde girer: zamanı o yazmanın geçmiş satırındaki degisti ile aynıdır.
export interface DefterAraSatiri { bekleyenId: string; ne: string; ayrinti: string; kisiId: number; zaman: string }
export async function defterZamanlari(db: Db, zamanlar: readonly string[]): Promise<DefterAraSatiri[]> {
  if (zamanlar.length === 0) return [];
  return db.sorgu<DefterAraSatiri>(
    `SELECT bekleyen_id AS "bekleyenId", ne, ayrinti, kisi_id AS "kisiId", to_json(zaman) #>> '{}' AS zaman
       FROM plan_degisiklik_defteri WHERE zaman = ANY($1::timestamptz[]) ORDER BY id`,
    [zamanlar],
  );
}
// Taban sürümü geçmişte yoksa: o zamandan beri defterde kişi değişikliği yazanlar (veri yenilemesi satırları ayıklanır).
export async function defterKisileri(db: Db, sonra: Date): Promise<{ kisiId: number; ne: string; ayrinti: string; zaman: string }[]> {
  return db.sorgu(
    `SELECT DISTINCT ON (kisi_id) kisi_id AS "kisiId", ne, ayrinti, to_json(zaman) #>> '{}' AS zaman
       FROM plan_degisiklik_defteri
      WHERE zaman > $1 AND bekleyen_id NOT LIKE 'dis-%' AND bekleyen_id <> 'eski' AND bekleyen_id NOT LIKE 'plan:%'
      ORDER BY kisi_id, id DESC`,
    [sonra],
  );
}

export interface DefterOkumasi { id: number; olay: DefterOlayi; bekleyenId: string; ne: string; ayrinti: string; isler: string[]; gerekce: string | null; kisiId: number; zaman: Date }
export async function defterOku(db: Db, once: number | null, sinir: number): Promise<DefterOkumasi[]> {
  return db.sorgu<DefterOkumasi>(
    `SELECT id::int AS id, olay, bekleyen_id AS "bekleyenId", ne, ayrinti, isler, gerekce, kisi_id AS "kisiId", zaman
       FROM plan_degisiklik_defteri WHERE ($1::bigint IS NULL OR id < $1) ORDER BY id DESC LIMIT $2`,
    [once, sinir],
  );
}

/* ---------------- ölçüm (1470 a) ---------------- */

export interface PlanOlcumuGirdisi {
  senaryoId: number; yazanKisiId: number; toplamIs: number; yerlesmeyenIs: number; gecikenEmir: number; zamanindaYuzde: number | null;
  agirlikliGecikmeSaat: number; degisenIs: number; yakinDegisenIs: number; yeniIs: number; vardiyasizIs: number; gelirsizEmir: number;
}
// Canlıya alma işleminin içinde, plan sürümü artırıldıktan sonra çağrılır: ölçüm yeni canlı sürümü taşır.
export async function olcumYaz(db: Db, o: PlanOlcumuGirdisi, emirler: readonly { uretimEmriId: number; tahminiBitis: Date | null; termin: string | null }[]): Promise<number> {
  const id = (await db.tek<{ id: number }>(
    `INSERT INTO plan_olcumu (plan_surumu, senaryo_id, yazan_kisi_id, toplam_is, yerlesmeyen_is, geciken_emir, zamaninda_yuzde, agirlikli_gecikme_saat,
       degisen_is, yakin_degisen_is, yeni_is, vardiyasiz_is, gelirsiz_emir)
     SELECT surum, $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12 FROM plan_durumu RETURNING id`,
    [o.senaryoId, o.yazanKisiId, o.toplamIs, o.yerlesmeyenIs, o.gecikenEmir, o.zamanindaYuzde, o.agirlikliGecikmeSaat, o.degisenIs, o.yakinDegisenIs, o.yeniIs,
      o.vardiyasizIs, o.gelirsizEmir],
  ))!.id;
  if (emirler.length > 0) {
    await db.sorgu(
      `INSERT INTO plan_olcumu_emri (olcum_id, uretim_emri_id, tahmini_bitis, termin)
       SELECT $1, e, b, t FROM unnest($2::int[], $3::timestamptz[], $4::date[]) AS x(e, b, t)`,
      [id, emirler.map((e) => e.uretimEmriId), emirler.map((e) => e.tahminiBitis), emirler.map((e) => e.termin)],
    );
  }
  return id;
}

export interface PlanOlcumuSatiri extends PlanOlcumuGirdisi { id: number; planSurumu: number; zaman: string }
// Plan Sağlığı okuması: verilen andan sonraki ölçümler, zamana göre artan.
export const olcumler = (db: Db, baslangic: Date): Promise<PlanOlcumuSatiri[]> =>
  db.sorgu(`SELECT id::int AS id, plan_surumu AS "planSurumu", senaryo_id AS "senaryoId", yazan_kisi_id AS "yazanKisiId", to_json(zaman) #>> '{}' AS zaman,
      toplam_is AS "toplamIs", yerlesmeyen_is AS "yerlesmeyenIs", geciken_emir AS "gecikenEmir", zamaninda_yuzde AS "zamanindaYuzde",
      agirlikli_gecikme_saat::float AS "agirlikliGecikmeSaat", degisen_is AS "degisenIs", yakin_degisen_is AS "yakinDegisenIs", yeni_is AS "yeniIs",
      vardiyasiz_is AS "vardiyasizIs", gelirsiz_emir AS "gelirsizEmir"
    FROM plan_olcumu WHERE zaman >= $1 ORDER BY zaman, id`, [baslangic]);

export interface EmirTahminiSatiri { olcumId: number; zaman: string; uretimEmriId: number; tahminiBitis: string | null; termin: string | null }
export const emirTahminleri = (db: Db, baslangic: Date): Promise<EmirTahminiSatiri[]> =>
  db.sorgu(`SELECT e.olcum_id::int AS "olcumId", to_json(o.zaman) #>> '{}' AS zaman, e.uretim_emri_id AS "uretimEmriId",
      to_json(e.tahmini_bitis) #>> '{}' AS "tahminiBitis", e.termin::text AS termin
    FROM plan_olcumu_emri e JOIN plan_olcumu o ON o.id = e.olcum_id WHERE o.zaman >= $1 ORDER BY o.zaman, o.id, e.uretim_emri_id`, [baslangic]);

export const PLAN_ADEDI_IZI = 'Elle yazılan plan adedi';
// Arşivdeki silinmiş malzeme kartlarının bu modüldeki izi (2114c); malzemeler kablolamadan okur.
export async function malzemeKartiIzleri(db: Db, kartlar: readonly MalzemeKartiAnahtari[]): Promise<MalzemeKartiIzi[]> {
  if (kartlar.length === 0) return [];
  return db.sorgu<MalzemeKartiIzi>(
    `WITH k AS (SELECT * FROM unnest($1::int[], $2::text[], $3::text[]) AS k(no, kod, kimlik))
     SELECT k.no, 'Planlama kaydı' AS kayit, 'olasi' AS tur, count(*)::int AS adet, min(t.anahtar)::text AS ornek
       FROM k JOIN plan_planlama_kaydi t ON jsonb_path_exists(t.deger, $4::jsonpath, jsonb_build_object('no', k.no, 'kod', k.kod, 'kimlik', k.kimlik)) GROUP BY k.no
     UNION ALL
     SELECT k.no, '${PLAN_ADEDI_IZI}', 'kesin', count(*)::int, to_char(min(a.ay), 'YYYY-MM') FROM k JOIN plan_urun_aylik_adet a ON a.malzeme_no = k.no GROUP BY k.no`,
    [...malzemeKartiIzParametreleri(kartlar), MALZEME_KARTI_IZ_YOLU],
  );
}

// İstek içi okuma belleği yalnız okuma transaction'ında açılır (servis.ts okumaBellegiyle).
export async function okumaTransactioniMi(db: Db): Promise<boolean> {
  return (await db.tek<{ salt: boolean }>("SELECT current_setting('transaction_read_only') = 'on' AS salt"))?.salt === true;
}

// 3282 1d: kişinin taslağı (plan_taslagi). Satır yalnız sahibinin kimliğiyle okunur ve yazılır.
export interface TaslakSatiri { tabanSurum: number; tabanImzasi: unknown; komutlar: unknown; surum: number }
export async function taslakOku(db: Db, kisiId: number, kilit = false): Promise<TaslakSatiri | null> {
  return db.tek<TaslakSatiri>(
    `SELECT taban_surum::float8 AS "tabanSurum", taban_imzasi AS "tabanImzasi", komutlar, surum FROM plan_taslagi WHERE kisi_id = $1${kilit ? ' FOR UPDATE' : ''}`,
    [kisiId]);
}
// Yeni taslak: aynı anda ikinci açılış eklemez (null döner, çağıran çakışma der).
export async function taslakEkle(db: Db, g: { kisiId: number; tabanSurum: number; tabanImzasi: unknown; komutlar: unknown }): Promise<number | null> {
  return (await db.tek<{ surum: number }>(
    `INSERT INTO plan_taslagi (kisi_id, taban_surum, taban_imzasi, komutlar) VALUES ($1, $2, $3::jsonb, $4::jsonb)
     ON CONFLICT (kisi_id) DO NOTHING RETURNING surum`,
    [g.kisiId, g.tabanSurum, JSON.stringify(g.tabanImzasi), JSON.stringify(g.komutlar)]))?.surum ?? null;
}
// Komut listesi beklenen sürümdeyse yazılır; değilse null.
export async function taslakKomutlariYaz(db: Db, g: { kisiId: number; beklenenSurum: number; komutlar: unknown }): Promise<number | null> {
  return (await db.tek<{ surum: number }>(
    `UPDATE plan_taslagi SET komutlar = $3::jsonb, surum = surum + 1, guncellendi = now() WHERE kisi_id = $1 AND surum = $2 RETURNING surum`,
    [g.kisiId, g.beklenenSurum, JSON.stringify(g.komutlar)]))?.surum ?? null;
}
// Taslağın tabanı şimdiki çalışma olur (araya giren değişikliğin seçimi yapıldı); sürüm ilerler, eski sekme eski sürüm alır.
export async function taslakTabaniYaz(db: Db, g: { kisiId: number; beklenenSurum: number; tabanSurum: number; tabanImzasi: unknown; komutlar: unknown }): Promise<number | null> {
  return (await db.tek<{ surum: number }>(
    `UPDATE plan_taslagi SET komutlar = $3::jsonb, taban_surum = $4, taban_imzasi = $5::jsonb, surum = surum + 1, guncellendi = now() WHERE kisi_id = $1 AND surum = $2 RETURNING surum`,
    [g.kisiId, g.beklenenSurum, JSON.stringify(g.komutlar), g.tabanSurum, JSON.stringify(g.tabanImzasi)]))?.surum ?? null;
}
export async function taslakSil(db: Db, kisiId: number, beklenenSurum: number): Promise<boolean> {
  return (await db.tek<{ kisi_id: number }>('DELETE FROM plan_taslagi WHERE kisi_id = $1 AND surum = $2 RETURNING kisi_id', [kisiId, beklenenSurum])) !== null;
}

/* ---------------- 4236 K4: dünle karşılaştır ---------------- */

// Onaylı plan geçmişinin ilk satırının anı (kimlik sırası zaman sırasıdır; zaman sütununda dizin yok). Geçmiş boşsa null.
export async function canliGecmisiBasi(db: Db): Promise<Date | null> {
  return (await db.tek<{ zaman: Date }>('SELECT zaman FROM plan_canli_gecmisi ORDER BY id LIMIT 1'))?.zaman ?? null;
}

// Onaylı plandaki bir yerin ham hâli (geçmiş satırı ya da bugünkü satır). Zaman metinleri veritabanının biçimiyle gelir: aynı işlemdeki iki an
// aynı metni verir (canlıya almanın kapanma anı ile geçmiş satırının zamanı eşlenir).
export interface CanliHamYer { makineId: number | null; kisiId: number | null; baslangic: string; bitis: string; yazma: string }
// islem: silme (canlıya almada satır silinip yeniden yazılır) ya da degisme (yerinde güncelleme; yazma anı değişmez).
export interface CanliGecmisSatiri { isEmriId: number; zaman: string; islem: 'silme' | 'degisme'; yer: CanliHamYer }
const HAM_YER = (t: string) => `(${t}.satir ->> 'makine_id')::int AS "makineId", (${t}.satir ->> 'kisi_id')::int AS "kisiId",
  to_json((${t}.satir ->> 'baslangic')::timestamptz) #>> '{}' AS baslangic, to_json((${t}.satir ->> 'bitis')::timestamptz) #>> '{}' AS bitis,
  to_json((${t}.satir ->> 'yazma')::timestamptz) #>> '{}' AS yazma`;

// Verilen işlerin seçilen andan sonraki geçmiş satırları (yerleşim; parça satırı zarfın içindedir), iş ve kimlik sırasıyla. İş başına
// (is_emri_id, id) dizininden okunur; zaman sütununda dizin yoktur.
export async function canliGecmisiSonra(db: Db, isEmriIdleri: readonly number[], an: string): Promise<CanliGecmisSatiri[]> {
  if (isEmriIdleri.length === 0) return [];
  const r = await db.sorgu<{ isEmriId: number; zaman: string; islem: 'silme' | 'degisme' } & CanliHamYer>(
    `SELECT g.is_emri_id AS "isEmriId", to_json(g.zaman) #>> '{}' AS zaman, g.islem, ${HAM_YER('g')}
       FROM plan_canli_gecmisi g
      WHERE g.is_emri_id = ANY($1::int[]) AND g.tablo = 'yerlesim' AND g.zaman > $2::timestamptz
      ORDER BY g.is_emri_id, g.id`,
    [[...isEmriIdleri], an],
  );
  return r.map(({ isEmriId, zaman, islem, ...yer }) => ({ isEmriId, zaman, islem, yer }));
}

// Bugünkü onaylı yerleşim, yazıldığı anla.
export async function canliHamYerleri(db: Db, isEmriIdleri: readonly number[]): Promise<Map<number, CanliHamYer>> {
  if (isEmriIdleri.length === 0) return new Map();
  const r = await db.sorgu<{ isEmriId: number } & CanliHamYer>(
    `SELECT is_emri_id AS "isEmriId", makine_id AS "makineId", kisi_id AS "kisiId", to_json(baslangic) #>> '{}' AS baslangic,
            to_json(bitis) #>> '{}' AS bitis, to_json(yazma) #>> '{}' AS yazma
       FROM plan_yerlesimi WHERE is_emri_id = ANY($1::int[])`,
    [[...isEmriIdleri]],
  );
  return new Map(r.map(({ isEmriId, ...y }) => [isEmriId, y]));
}

// Seçilen andan sonra canlıya alınan taslaklar, alındıkları sırayla.
export interface CanliyaAlinan { senaryoId: number; ad: string; kisiId: number; zaman: string }
export const canliyaAlinanlarSonra = (db: Db, an: string): Promise<CanliyaAlinan[]> =>
  db.sorgu(`SELECT id AS "senaryoId", ad, kapatan_kisi_id AS "kisiId", to_json(kapanma) #>> '{}' AS zaman
              FROM plan_senaryosu WHERE durum = 'canliya_alindi' AND kapanma > $1::timestamptz ORDER BY kapanma, id`, [an]);

// Seçilen andan sonraki değişiklik defteri satırlarından istenen olaylar: en yeni `sinir` satır, zaman sırasıyla (eskiler düşer).
export const defterSonra = async (db: Db, an: string, olaylar: readonly string[], sinir: number): Promise<DefterOkumasi[]> =>
  (await db.sorgu<DefterOkumasi>(`SELECT id::int AS id, olay, bekleyen_id AS "bekleyenId", ne, ayrinti, isler, gerekce, kisi_id AS "kisiId", zaman
              FROM plan_degisiklik_defteri WHERE zaman > $1::timestamptz AND olay = ANY($2::text[]) ORDER BY id DESC LIMIT $3`, [an, [...olaylar], sinir])).reverse();

/* ---------------- 5548: elle yazılan aylık plan adedi ---------------- */

export interface UrunPlaniSatiri { malzemeNo: number; surum: number; yazan: number; yazildi: string; aylar: { ay: string; adet: number; gelen: number }[] }
// Ay satırı olmayan plan da döner: sürümü sonraki yazmanın beklediğidir.
export const urunPlanlari = (db: Db): Promise<UrunPlaniSatiri[]> => db.sorgu(
  `SELECT p.malzeme_no AS "malzemeNo", p.surum, p.yazan_kisi_id AS yazan, to_json(p.yazildi) #>> '{}' AS yazildi,
          coalesce(json_agg(json_build_object('ay', to_char(a.ay, 'YYYY-MM'), 'adet', a.adet, 'gelen', a.gelen_adet) ORDER BY a.ay) FILTER (WHERE a.ay IS NOT NULL), '[]') AS aylar
     FROM plan_urun_plani p LEFT JOIN plan_urun_aylik_adet a USING (malzeme_no)
    GROUP BY p.malzeme_no ORDER BY p.malzeme_no`);
export const urunPlaniAySayisi = async (db: Db, malzemeNo: number): Promise<number> =>
  (await db.tek<{ n: number }>('SELECT count(*)::int AS n FROM plan_urun_aylik_adet WHERE malzeme_no = $1', [malzemeNo]))?.n ?? 0;
// Beklenen sürüm yoksa plan ilk kez açılır. Satır dönmezse başkası önce yazmıştır; aynı anda açan iki kişiden ikincisi de buraya düşer.
export async function urunPlaniSurumle(db: Db, malzemeNo: number, beklenen: number | null, kisiId: number): Promise<number | null> {
  return (await (beklenen === null
    ? db.tek<{ surum: number }>('INSERT INTO plan_urun_plani (malzeme_no, yazan_kisi_id) VALUES ($1, $2) ON CONFLICT (malzeme_no) DO NOTHING RETURNING surum', [malzemeNo, kisiId])
    : db.tek<{ surum: number }>('UPDATE plan_urun_plani SET surum = surum + 1, yazan_kisi_id = $3, yazildi = now() WHERE malzeme_no = $1 AND surum = $2 RETURNING surum', [malzemeNo, beklenen, kisiId])
  ))?.surum ?? null;
}
export async function urunPlaniAylariniYaz(db: Db, malzemeNo: number, aylar: readonly { ay: string; adet: number; gelen: number }[]): Promise<void> {
  await db.sorgu('DELETE FROM plan_urun_aylik_adet WHERE malzeme_no = $1', [malzemeNo]);
  if (aylar.length === 0) return;
  await db.sorgu(
    `INSERT INTO plan_urun_aylik_adet (malzeme_no, ay, adet, gelen_adet)
     SELECT $1, (x.ay || '-01')::date, x.adet, x.gelen FROM unnest($2::text[], $3::numeric[], $4::numeric[]) AS x (ay, adet, gelen)`,
    [malzemeNo, aylar.map((a) => a.ay), aylar.map((a) => a.adet), aylar.map((a) => a.gelen)]);
}
