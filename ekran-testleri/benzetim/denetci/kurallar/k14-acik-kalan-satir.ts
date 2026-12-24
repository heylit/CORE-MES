import { AILE, ORNEK_SAYIM } from '../ortak-sql.ts';
import { kural } from '../kural.ts';

// Her dal bir listenin satırıdır: iş bitmiştir ama satır kapanmamıştır. Birleşen kol iptal durumundadır, işi ana emirde sürer; aranmaz.
// Örnek veri (kaynaksız sayım) biten emrin isteğini açık bırakır; uygulamadan geçmediği için sayılmaz.
// Emir kapanınca yoldaki teslim bilerek açık kalır, alana ya da gönderene uyarı yazılır; uyarısı olmayan teslim
// unutulmuştur. Kapandıktan sonra gönderilen (istasyonda kalan parça depoya dönüyor) sayılmaz.
const DALLAR: readonly { birim: string; sorgu: string }[] = [
  { birim: 'açık emir', sorgu: `
      SELECT 'emir ' || e.emir_no AS yer, 'bitti (bütün adımları tamam)' AS beklenen, e.durum AS gelen
      FROM uretim_emri e WHERE e.durum = 'basladi' AND EXISTS (SELECT FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = e.id)
        AND NOT EXISTS (SELECT FROM uretim_emirleri_is_emri i WHERE i.uretim_emri_id = e.id AND i.durum NOT IN ('tamam', 'iptal'))` },
  { birim: 'hatalı parça', sorgu: `
      SELECT 'emir ' || e.emir_no || ', hatalı kaydı ' || h.id, 'kalite adımı kapalı (karar ' || h.karar || ')', i.durum
      FROM uretim_emirleri_hatali_kaydi h JOIN uretim_emirleri_is_emri i ON i.id = h.kalite_is_emri_id JOIN uretim_emri e ON e.id = h.uretim_emri_id
      WHERE h.karar IS NOT NULL AND i.durum NOT IN ('tamam', 'iptal')` },
  { birim: 'malzeme isteği', sorgu: `
      SELECT 'malzeme isteği ' || s.no || ', emir ' || e.emir_no, 'kapalı (emir ' || e.durum || ')', s.durum
      FROM stok_malzeme_istegi s JOIN uretim_emri e ON e.id = s.uretim_emri_id
      WHERE s.durum NOT IN ('teslim', 'iptal') AND e.durum IN ('bitti', 'iptal') AND e.birlestigi_emir_id IS NULL
        AND NOT EXISTS (SELECT FROM uretim_sayimi y WHERE y.emir_id = e.id AND ${ORNEK_SAYIM('y')})` },
  { birim: 'teslim', sorgu: `
      SELECT 'teslim ' || t.no || ', emir ' || e.emir_no, 'kapalı (emir ' || e.durum || ')', t.durum
      FROM stok_teslim t JOIN aile f ON f.emir_id = t.uretim_emri_id JOIN uretim_emri e ON e.id = f.ana_id
      WHERE t.durum = 'yolda' AND t.statu_id IS NOT NULL AND e.durum IN ('bitti', 'iptal') AND COALESCE(t.aciklama, '') NOT LIKE 'Emir kapandı:%'
        AND (t.gonderim > COALESCE(e.iptal, e.bitis)) IS NOT TRUE` },
  { birim: 'sevk satırı', sorgu: `
      SELECT 'sevk bekleyen, emir ' || e.emir_no || ', ' || trim_scale(b.adet)::text || ' adet', 'kapalı (emir iptal)', 'bekliyor'
      FROM sevkiyat_bekleyen b JOIN uretim_emri e ON e.id = b.uretim_emri_id
      WHERE b.is_id IS NULL AND b.kaldirildi IS NULL AND b.depo_zamani IS NULL AND e.durum = 'iptal' AND e.birlestigi_emir_id IS NULL` },
  { birim: 'fason dönüş satırı', sorgu: `
      SELECT 'fason dönüşü bekleyen, emir ' || e.emir_no || ' OP ' || i.op_no, 'kapalı (gönderilen ' || h.gidis || ' = dönen ' || h.donus || ' + hurda ' || h.hurda || ')', 'bekliyor'
      FROM sevkiyat_bekleyen b JOIN uretim_emirleri_is_emri i ON i.id = b.is_emri_id JOIN uretim_emri e ON e.id = i.uretim_emri_id
        JOIN LATERAL (SELECT COALESCE(sum(x.adet) FILTER (WHERE x.yon = 'gidis'), 0) AS gidis, COALESCE(sum(x.adet) FILTER (WHERE x.yon = 'donus'), 0) AS donus,
          COALESCE(sum(x.hurda_adet) FILTER (WHERE x.yon = 'donus'), 0) AS hurda FROM uretim_emirleri_fason_hareketi x WHERE x.is_emri_id = i.id) h ON h.gidis > 0 AND h.gidis = h.donus + h.hurda
      WHERE b.kaynak = 'fason-donus' AND b.is_id IS NULL AND b.kaldirildi IS NULL AND b.depo_zamani IS NULL` },
];
const SAYIM = `
  SELECT (SELECT count(*) FROM uretim_emri) + (SELECT count(*) FROM uretim_emirleri_hatali_kaydi WHERE karar IS NOT NULL) + (SELECT count(*) FROM stok_malzeme_istegi WHERE uretim_emri_id IS NOT NULL)
    + (SELECT count(*) FROM stok_teslim WHERE uretim_emri_id IS NOT NULL) + (SELECT count(*) FROM sevkiyat_bekleyen WHERE uretim_emri_id IS NOT NULL OR is_emri_id IS NOT NULL) AS n`;

export default kural({
  no: 'K14', ad: 'İşi biten hiçbir satır açık listede kalmaz', an: 'durulunca', dayanak: '4767, 4731, 4694',
  async kos(vt) {
    const bulgular = await vt.sorgu<{ yer: string; beklenen: string; gelen: string }>(`WITH RECURSIVE ${AILE} ${DALLAR.map((d) => d.sorgu).join(' UNION ALL ')} ORDER BY 1`);
    const [say] = await vt.sorgu<{ n: string }>(SAYIM);
    return { denetlenen: Number(say?.n ?? 0), birim: 'satır', bulgular, notlar: [`bakılan: ${DALLAR.map((d) => d.birim).join(', ')}`] };
  },
});
