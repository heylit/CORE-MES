import { kural } from '../kural.ts';

interface Fark extends Record<string, unknown> { yer: string; beklenen: string; gelen: string }

// Gelen mal dört yerde aynıdır: kabul belgesi, giriş kontrolünün kararı, tedarikçiye iade çıkışı ve siparişin teslimi.
// İadede yenisi beklenmiyorsa siparişten yalnız fazlası düşer (sipariş tamam kalır); beklenen adet kesin bilinmediğinden aralığına bakılır.
// Müşteri iadesi bu kuralın dışındadır: kararı ayrı yazılır ve siparişe bağlı değildir.
export default kural({
  no: 'K20', ad: 'Gelen mal, giriş kontrolü, tedarikçiye iade ve siparişin teslimi birbirini tutuyor', an: 'her-adim', dayanak: '1252, 4820, 4829',
  async kos(vt) {
    const farklar = await vt.sorgu<Fark>(`
      WITH satir AS (
        SELECT k.id, 'mal kabul ' || m.no || ' satır ' || k.sira AS yer, k.sayilan_miktar AS sayilan, k.siparis_satir_id, k.parti_id,
          EXISTS (SELECT FROM stok_hareketi g WHERE g.geri_alinan_id = k.hareket_id) AS geri_alindi
        FROM stok_mal_kabul_satiri k JOIN stok_mal_kabul m ON m.id = k.mal_kabul_id WHERE m.tur <> 'iade' AND k.hareket_id IS NOT NULL AND k.fason_is_emri_id IS NULL AND k.fason_cikis_hareket_id IS NULL
      ),
      gkk AS (SELECT mal_kabul_satiri_id AS id, kabul_miktar, hatali_miktar FROM kalite_merkezi_giris_karari WHERE asama = 'gkk'),
      red AS (SELECT r.mal_kabul_satiri_id AS id, r.yenisi_beklenir, g.hatali_miktar FROM kalite_merkezi_giris_karari r JOIN gkk g ON g.id = r.mal_kabul_satiri_id WHERE r.asama = 'karar' AND r.karar = 'red'),
      teslim AS (
        SELECT mal_kabul_satiri_id AS id, COALESCE(sum(COALESCE(stok_miktar, miktar)) FILTER (WHERE iade IS NOT TRUE), 0) AS gelen, COALESCE(-sum(COALESCE(stok_miktar, miktar)) FILTER (WHERE iade), 0) AS iade
        FROM satin_alma_teslim GROUP BY 1
      ),
      net AS (SELECT siparis_satiri_id AS id, sum(miktar) AS miktar FROM satin_alma_teslim GROUP BY 1)
      SELECT s.yer, 'giriş kontrolünde ' || trim_scale(s.sayilan)::text AS beklenen, trim_scale(g.kabul_miktar)::text || ' kabul, ' || trim_scale(g.hatali_miktar)::text || ' hatalı' AS gelen
      FROM satir s JOIN gkk g ON g.id = s.id WHERE g.kabul_miktar + g.hatali_miktar <> s.sayilan
      UNION ALL
      SELECT 'lot ' || p.lot_no, 'tedarikçiye iade ' || trim_scale(COALESCE(r.miktar, 0))::text, trim_scale(COALESCE(c.miktar, 0))::text
      FROM stok_parti p
        LEFT JOIN (SELECT s.parti_id, sum(red.hatali_miktar) AS miktar FROM red JOIN satir s ON s.id = red.id GROUP BY 1) r ON r.parti_id = p.id
        LEFT JOIN (SELECT parti_id, sum(miktar) AS miktar FROM stok_hareketi h WHERE cikis_nedeni = 'tedarikci_iade' AND NOT EXISTS (SELECT FROM stok_hareketi g WHERE g.geri_alinan_id = h.id) GROUP BY 1) c ON c.parti_id = p.id
      WHERE COALESCE(r.miktar, 0) <> COALESCE(c.miktar, 0)
      UNION ALL
      SELECT s.yer, 'siparişe ' || trim_scale(CASE WHEN s.geri_alindi THEN 0 ELSE s.sayilan END)::text || ' teslim', trim_scale(COALESCE(t.gelen, 0))::text
      FROM satir s LEFT JOIN teslim t ON t.id = s.id WHERE s.siparis_satir_id IS NOT NULL AND abs(COALESCE(t.gelen, 0) - CASE WHEN s.geri_alindi THEN 0 ELSE s.sayilan END) >= 0.001
      UNION ALL
      SELECT s.yer, 'siparişten iade ' || CASE WHEN r.yenisi_beklenir THEN '' ELSE 'en çok ' END || trim_scale(COALESCE(r.hatali_miktar, 0))::text, trim_scale(COALESCE(t.iade, 0))::text
      FROM satir s LEFT JOIN teslim t ON t.id = s.id LEFT JOIN red r ON r.id = s.id
      WHERE s.siparis_satir_id IS NOT NULL AND (COALESCE(t.iade, 0) - COALESCE(r.hatali_miktar, 0) >= 0.001 OR (r.yenisi_beklenir AND r.hatali_miktar - COALESCE(t.iade, 0) >= 0.001))
      UNION ALL
      SELECT 'sipariş ' || COALESCE(o.siparis_no, o.no, x.id::text), 'en çok ' || trim_scale(x.miktar)::text || ' ' || x.birim || COALESCE(' ve onaylı fazla ' || trim_scale(f.fazla)::text, ''), trim_scale(n.miktar)::text
      FROM satin_alma_siparis_satiri x JOIN net n ON n.id = x.id JOIN satin_alma_siparis o ON o.talep_id = x.talep_id AND o.teklif_id = x.teklif_id
        LEFT JOIN LATERAL (SELECT max(k.fazla) AS fazla FROM satin_alma_fazla_kabulu k WHERE k.siparis_satiri_id = x.id) f ON true
      WHERE x.is_emri_id IS NULL AND n.miktar > x.miktar + COALESCE(f.fazla, 0)
      ORDER BY 1, 2`);
    const [say] = await vt.sorgu<{ kontrol: number; teslim: number }>('SELECT (SELECT count(*)::int FROM kalite_merkezi_giris_karari) AS kontrol, (SELECT count(*)::int FROM satin_alma_teslim) AS teslim');
    return { denetlenen: (say?.kontrol ?? 0) + (say?.teslim ?? 0), birim: 'kontrol ve teslim kaydı', bulgular: farklar };
  },
});
