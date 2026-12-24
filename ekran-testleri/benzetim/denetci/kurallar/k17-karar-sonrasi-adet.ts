import { dizi } from '../sunucu.ts';
import { kural } from '../kural.ts';
import type { Bulgu } from '../kural.ts';

interface Adetler { saglam: number; hurda: number; red: number }
interface AdetSatiri extends Record<string, unknown>, Adetler { id: number; kod: string }
interface MakineSatiri extends AdetSatiri { belirsiz: boolean }
interface Pencere extends Record<string, unknown> { bas: string | null; bit: string | null; bas_ms: string | null; bit_ms: string | null }

const GUN = 'Europe/Istanbul';
// OEE'nin tek okumada verdiği en uzun süre.
const EN_COK_GUN = 91;

// Ayrılan parça, işlendiği operasyonun sayısıdır ve kararının sütununda bir kez durur; kararın kalite adımına yazdığı sayım ikinci kez
// sayılmaz, rework yeniden işlenince sayılır. Eski kaydın geçmiş sayımı o gün üretilmemiştir.
const ISLENEN = `
  islenen AS (
    SELECT s.is_emri_id, s.istasyon_id, NULL::int AS makine_id, s.zaman, s.tur, s.adet FROM uretim_sayimi s
    WHERE s.kaynak IS DISTINCT FROM 'gecmis' AND s.is_emri_id NOT IN (SELECT kalite_is_emri_id FROM uretim_emirleri_hatali_kaydi)
    UNION ALL
    SELECT h.is_emri_id, i.istasyon_id, h.makine_id, h.zaman, CASE h.karar WHEN 'kabul' THEN 'saglam' WHEN 'sartli_kabul' THEN 'saglam' ELSE h.karar END, h.adet
    FROM uretim_emirleri_hatali_kaydi h JOIN uretim_emirleri_is_emri i ON i.id = h.is_emri_id WHERE h.iptal_zamani IS NULL AND h.karar IS NOT NULL AND h.karar <> 'rework'
  )`;
const ADETLER = `COALESCE(sum(n.adet) FILTER (WHERE n.tur = 'saglam'), 0)::int AS saglam, COALESCE(sum(n.adet) FILTER (WHERE n.tur = 'hurda'), 0)::int AS hurda,
  COALESCE(sum(n.adet) FILTER (WHERE n.tur = 'red'), 0)::int AS red`;

const sayi = (d: unknown, alan: keyof Adetler): number => {
  const n = typeof d === 'object' && d !== null ? (d as Record<string, unknown>)[alan] : undefined;
  if (typeof n !== 'number') throw new Error(`cevapta '${alan}' yok`);
  return n;
};

export default kural({
  no: 'K17', ad: 'Makine, istasyon ve rapor adetleri kalite kararından sonraki adettir', an: 'durulunca', dayanak: '4804, 4830, 4831', sunucu: true,
  async kos(vt, sunucu) {
    const [p] = await vt.sorgu<Pencere>(`
      WITH uc AS (SELECT min(zaman) AS ilk, max(zaman) AS son FROM uretim_sayimi WHERE kaynak IS DISTINCT FROM 'gecmis'),
      gun AS (SELECT (son AT TIME ZONE '${GUN}')::date AS bit, greatest((ilk AT TIME ZONE '${GUN}')::date, (son AT TIME ZONE '${GUN}')::date - ${String(EN_COK_GUN)}) AS bas FROM uc)
      SELECT bas::text, bit::text, (extract(epoch FROM bas::timestamp AT TIME ZONE '${GUN}') * 1000)::bigint::text AS bas_ms, (extract(epoch FROM (bit + 1)::timestamp AT TIME ZONE '${GUN}') * 1000)::bigint::text AS bit_ms FROM gun`);
    if (p === undefined || p.bas === null || p.bit === null || p.bas_ms === null || p.bit_ms === null) return { denetlenen: 0, birim: 'makine ve istasyon', bulgular: [] };
    const aralik = [Number(p.bas_ms), Number(p.bit_ms)];
    const ZAMAN = "n.zaman >= to_timestamp($1::float8 / 1000) AND n.zaman < to_timestamp($2::float8 / 1000)";
    const istasyonlar = await vt.sorgu<AdetSatiri>(`
      WITH ${ISLENEN} SELECT t.id, t.kod, ${ADETLER} FROM islenen n JOIN istasyon t ON t.id = n.istasyon_id WHERE ${ZAMAN} GROUP BY t.id, t.kod ORDER BY t.kod`, aralik);
    // Aynı işi iki makine yaptıysa pay sunucunun bölüştürmesidir; kayıttan tek anlamı olmayan o makineler karşılaştırılmaz.
    const makineler = await vt.sorgu<MakineSatiri>(`
      WITH ${ISLENEN},
      kullanim AS (SELECT is_emri_id, min(makine_id) AS makine_id, min(baslama) AS ilk FROM uretim_emirleri_makine_kullanimi WHERE is_emri_id IS NOT NULL AND makine_id IS NOT NULL
        GROUP BY is_emri_id HAVING count(DISTINCT makine_id) = 1),
      yazilan AS (SELECT COALESCE(i.makine_id, k.makine_id) AS makine_id, i.zaman, i.tur, i.adet FROM islenen i LEFT JOIN kullanim k ON k.is_emri_id = i.is_emri_id AND i.zaman >= k.ilk)
      SELECT m.id, m.kod, EXISTS (SELECT FROM uretim_emirleri_makine_kullanimi x WHERE x.makine_id = m.id AND (x.is_emri_id IS NULL OR x.is_emri_id NOT IN (SELECT is_emri_id FROM kullanim))) AS belirsiz, ${ADETLER}
      FROM makine m LEFT JOIN yazilan n ON n.makine_id = m.id AND ${ZAMAN} GROUP BY m.id, m.kod ORDER BY m.kod`, aralik);
    const acik = makineler.filter((m) => !m.belirsiz);
    const isleyen = acik.filter((m) => m.saglam !== 0 || m.hurda !== 0 || m.red !== 0);

    const bulgular: Bulgu[] = [];
    const karsilastir = (yer: string, hesap: Partial<Adetler>, cevap: Partial<Adetler>): void => {
      for (const [alan, ad] of [['saglam', 'sağlam'], ['hurda', 'hurda'], ['red', 'red']] as const) {
        if (hesap[alan] !== cevap[alan]) bulgular.push({ yer, beklenen: `${ad} ${String(hesap[alan])}`, gelen: String(cevap[alan]) });
      }
    };
    const oee = await sunucu(`/api/oee?baslangic=${p.bas}&bitis=${p.bit}`);
    const oeeMakinesi = new Map(dizi(oee, 'makineler').map((m) => [m['id'], m]));
    for (const m of acik) {
      const c = oeeMakinesi.get(m.id);
      if (c === undefined) {
        if (isleyen.includes(m)) bulgular.push({ yer: `OEE ${m.kod}`, beklenen: 'listede', gelen: 'yok' });
        continue;
      }
      const topla = (alan: keyof Adetler): number => sayi(c, alan) + sayi(c['vardiyaDisi'], alan);
      karsilastir(`OEE ${m.kod}`, { saglam: m.saglam, hurda: m.hurda, red: m.red }, { saglam: topla('saglam'), hurda: topla('hurda'), red: topla('red') });
    }
    // Rapor reddi hurdanın içinde söyler.
    const rapor = new Map(dizi(await sunucu(`/api/oee/rapor?sinirlar=${p.bas_ms},${p.bit_ms}`), 'istasyonlar').map((i) => [i['kod'], i]));
    for (const i of istasyonlar) {
      const c = rapor.get(i.kod);
      if (c === undefined) { bulgular.push({ yer: `rapor ${i.kod}`, beklenen: 'listede', gelen: 'yok' }); continue; }
      karsilastir(`rapor ${i.kod}`, { saglam: i.saglam, hurda: i.hurda + i.red }, { saglam: sayi(c, 'saglam'), hurda: sayi(c, 'hurda') });
    }
    const sayimli = new Set<unknown>(istasyonlar.map((i) => i.kod));
    for (const [kod, c] of rapor) if (!sayimli.has(kod)) karsilastir(`rapor ${String(kod)}`, { saglam: 0, hurda: 0 }, { saglam: sayi(c, 'saglam'), hurda: sayi(c, 'hurda') });
    return { denetlenen: isleyen.length + istasyonlar.length, birim: 'makine ve istasyon', bulgular, notlar: [`${String(isleyen.length)} makine, ${String(istasyonlar.length)} istasyon`] };
  },
});
