import { kural } from '../kural.ts';

const GELEN = `
      satir AS (
        SELECT s.id, s.talep_id, s.teklif_id, s.miktar, q.birim_fiyat * (1 - COALESCE(q.iskonto_yuzdesi, 0) / 100) AS fiyat FROM satin_alma_siparis_satiri s
          JOIN satin_alma_teklif_satiri q ON q.talep_id = s.talep_id AND q.teklif_id = s.teklif_id AND q.kalem_id = s.kalem_id
      ),
      gelen AS (
        SELECT s.talep_id, s.teklif_id, s.id, (t.zaman AT TIME ZONE 'Europe/Istanbul')::date AS gun, sum(t.miktar) AS miktar
        FROM satin_alma_teslim t JOIN satir s ON s.id = t.siparis_satiri_id GROUP BY 1, 2, 3, 4 HAVING sum(t.miktar) > 0
      )`;
const EKSIK_VAR = (no: string): string => `EXISTS (SELECT FROM satir s WHERE s.talep_id = ${no}.talep_id AND s.teklif_id = ${no}.teklif_id AND s.miktar > COALESCE((SELECT sum(g.miktar) FROM gelen g WHERE g.id = s.id), 0))`;

// Mal kabul düzeltmesi malı yeniden getirmez: doğru kayıt asıl teslimin gününü taşır (4853). Tekliften kurulan ödeme planında vade, malın
// geldiği gün + vade günüdür (4859 a); tutar, teslim edilen ya da sipariş edilen miktarın KDV dahil değeridir. Plan siparişle
// kurulur: malı tam gelmiş, tedarikçisi kayıtlı siparişin planı yoksa borç kaybolmuştur. Elle yazılan plana karışılmaz.
export default kural({
  no: 'K18', ad: 'Miktar düzeltmesi teslim gününü ve vadeyi değiştirmez', an: 'her-adim', dayanak: '4853, 4859 a, 2417',
  async kos(vt) {
    const duzeltmeler = await vt.sorgu<{ yer: string; asil: string; yeni: string }>(`
      SELECT 'mal kabul ' || y.no || ', sipariş satırı ' || t.siparis_satiri_id AS yer, to_char(a.gun, 'YYYY-MM-DD') AS asil, to_char((t.zaman AT TIME ZONE 'Europe/Istanbul')::date, 'YYYY-MM-DD') AS yeni
      FROM stok_mal_kabul y JOIN stok_mal_kabul_satiri ys ON ys.mal_kabul_id = y.id JOIN satin_alma_teslim t ON t.mal_kabul_satiri_id = ys.id AND t.miktar > 0
      JOIN LATERAL (SELECT max((x.zaman AT TIME ZONE 'Europe/Istanbul')::date) AS gun FROM satin_alma_teslim x JOIN stok_mal_kabul_satiri es ON es.id = x.mal_kabul_satiri_id
        WHERE es.mal_kabul_id = y.duzeltilen_id AND x.siparis_satiri_id = t.siparis_satiri_id AND x.miktar > 0) a ON a.gun IS NOT NULL
      ORDER BY t.id`);
    const planlar = await vt.sorgu<{ yer: string; vadeler: string; gunler: string; tutar: string; olasi: string[] }>(`
      WITH ${GELEN},
      plan AS (
        SELECT p.satin_alma_talep_id AS talep_id, p.satin_alma_teklif_id AS teklif_id, min(p.siparis_no) AS no, sum(p.tutar) AS tutar,
          string_agg(to_char(p.vade, 'YYYY-MM-DD'), ', ' ORDER BY p.vade) FILTER (WHERE p.tur = 'vade') AS vadeler
        FROM finans_siparis_odemesi p GROUP BY 1, 2 HAVING bool_and(p.kaynak = 'otomatik') AND bool_or(p.tur = 'vade')
      )
      SELECT 'sipariş ' || p.no AS yer, p.vadeler, p.tutar::text AS tutar,
        (SELECT string_agg(to_char(g.gun + q.vade_gun, 'YYYY-MM-DD'), ', ' ORDER BY g.gun) FROM (SELECT DISTINCT gun FROM gelen x WHERE x.talep_id = p.talep_id AND x.teklif_id = p.teklif_id) g) AS gunler,
        (SELECT array_agg(DISTINCT round(d.net * (1 + k.oran / 100), 2)::text) FROM (SELECT o.kdv_orani AS oran WHERE o.kdv_orani IS NOT NULL UNION SELECT v.oran FROM finans_kdv_orani v WHERE o.kdv_orani IS NULL UNION SELECT 0 WHERE o.kdv_orani IS NULL) k) AS olasi
      FROM plan p JOIN satin_alma_siparis o ON o.talep_id = p.talep_id AND o.teklif_id = p.teklif_id AND o.vade_baslangici = 'teslim'
        JOIN satin_alma_teklif q ON q.talep_id = p.talep_id AND q.id = p.teklif_id
        CROSS JOIN LATERAL (SELECT round(sum(CASE WHEN o.logo_kapatma_durumu IS NULL THEN s.miktar ELSE LEAST(s.miktar, COALESCE((SELECT sum(g.miktar) FROM gelen g WHERE g.id = s.id), 0)) END * s.fiyat)
            * (1 - q.iskonto_yuzdesi / 100) + CASE WHEN q.nakliye_dahil THEN 0 ELSE q.nakliye END + q.diger_masraf, 2) AS net
          FROM satir s WHERE s.talep_id = p.talep_id AND s.teklif_id = p.teklif_id) d
      WHERE NOT ${EKSIK_VAR('p')} ORDER BY 1`);
    const plansizlar = await vt.sorgu<{ yer: string }>(`
      WITH ${GELEN}
      SELECT 'sipariş ' || COALESCE(o.siparis_no, '#' || o.id) AS yer FROM satin_alma_siparis o JOIN satin_alma_teklif q ON q.talep_id = o.talep_id AND q.id = o.teklif_id AND q.firma_id IS NOT NULL
        JOIN satin_alma_talep t ON t.id = o.talep_id AND t.durum IN ('siparis_verildi', 'teslim_alindi')
      WHERE o.vade_baslangici = 'teslim' AND NOT EXISTS (SELECT FROM finans_siparis_odemesi p WHERE p.satin_alma_talep_id = o.talep_id AND p.satin_alma_teklif_id = o.teklif_id)
        AND NOT ${EKSIK_VAR('o')} AND EXISTS (SELECT FROM satir s WHERE s.talep_id = o.talep_id AND s.teklif_id = o.teklif_id AND s.miktar * s.fiyat > 0) ORDER BY 1`);
    const [kismi] = await vt.sorgu<{ adet: number }>(`
      WITH ${GELEN}
      SELECT count(*)::int AS adet FROM satin_alma_siparis o WHERE o.vade_baslangici = 'teslim' AND ${EKSIK_VAR('o')}
        AND EXISTS (SELECT FROM gelen g WHERE g.talep_id = o.talep_id AND g.teklif_id = o.teklif_id)
        AND EXISTS (SELECT FROM finans_siparis_odemesi p WHERE p.satin_alma_talep_id = o.talep_id AND p.satin_alma_teklif_id = o.teklif_id AND p.kaynak = 'otomatik')`);
    return {
      denetlenen: duzeltmeler.length + planlar.length + plansizlar.length, birim: 'düzeltilen teslim ve ödeme planı',
      bulgular: [
        ...plansizlar.map((p) => ({ yer: p.yer, beklenen: 'ödeme planı', gelen: 'yok' })),
        ...duzeltmeler.filter((d) => d.asil !== d.yeni).map((d) => ({ yer: d.yer, beklenen: `teslim günü ${d.asil}`, gelen: d.yeni })),
        ...planlar.filter((p) => p.vadeler !== p.gunler).map((p) => ({ yer: p.yer, beklenen: `vade ${p.gunler}`, gelen: p.vadeler })),
        ...planlar.filter((p) => !p.olasi.includes(p.tutar)).map((p) => ({ yer: p.yer, beklenen: `tutar ${p.olasi.join(' ya da ')}`, gelen: p.tutar })),
      ],
      notlar: [`${String(duzeltmeler.length)} düzeltme, ${String(planlar.length)} tam teslim edilmiş plan`, `${String(kismi?.adet ?? 0)} plan kısmi teslimde, vadesi karşılaştırılmadı`],
    };
  },
});
