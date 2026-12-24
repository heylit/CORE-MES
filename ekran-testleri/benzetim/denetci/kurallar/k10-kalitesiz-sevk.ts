import { kural } from '../kural.ts';

// 147 b: red parça sevk edilebilir ama kaydında "red parça" notu durur; karar bekleyen ve karantinadaki parça hiç çıkmaz. 1222 a: sevkten
// önce açılmış ve hâlâ açık uygunsuzluğu olan lot ya da emir çıkmaz; sevkten sonra açılan (müşteri şikâyeti) ihlal değildir.
export default kural({
  no: 'K10', ad: 'Red parça notsuz, karar bekleyen ve açık uygunsuzluklu parça hiç sevk edilmez', an: 'her-adim', dayanak: '147 b, 1222 a',
  async kos(vt) {
    const satirlar = await vt.sorgu<{ yer: string; neden: string | null }>(`
      WITH ncr AS (
        SELECT COALESCE(b.govde->>'no', b.kimlik) AS no, nullif(btrim(b.govde->>'lot'), '') AS lot, nullif(btrim(b.govde->>'emir'), '') AS emir,
          LEAST(b.degisti, (SELECT min(g.yazildi) FROM kalite_merkezi_belge_gecmisi g WHERE g.koleksiyon = b.koleksiyon AND g.kimlik = b.kimlik)) AS acilma
        FROM kalite_merkezi_belge b WHERE b.koleksiyon = 'ncr' AND b.govde IS NOT NULL AND btrim(COALESCE(b.govde->>'durum', '')) <> 'Kapalı'
      )
      SELECT concat_ws(', ', 'hareket ' || h.id, (SELECT COALESCE(m.stok_kodu, m.no::text) FROM malzeme_katalog_karti m WHERE m.no = h.malzeme_id), 'lot ' || p.lot_no, trim_scale(h.miktar)::text) AS yer,
        CASE WHEN h.kaynak_kalite_durumu = 'karar_bekliyor' THEN 'karar bekleyen parça çıktı'
          WHEN k.tur = 'karantina' THEN 'karantinadan çıktı'
          WHEN h.kaynak_kalite_durumu = 'red' AND COALESCE(h.aciklama, '') !~* 'red parça' THEN 'red parça notsuz çıktı'
          ELSE (SELECT 'açık uygunsuzluk ' || n.no FROM ncr n WHERE n.acilma < h.zaman AND (n.lot = p.lot_no OR n.emir = e.emir_no) ORDER BY n.no LIMIT 1) END AS neden
      FROM stok_hareketi h LEFT JOIN stok_konum k ON k.id = h.kaynak_konum_id LEFT JOIN stok_parti p ON p.id = h.parti_id LEFT JOIN uretim_emri e ON e.id = h.uretim_emri_id
      WHERE h.tur = 'cikis' AND h.cikis_nedeni = 'sevk' AND NOT EXISTS (SELECT FROM stok_hareketi g WHERE g.geri_alinan_id = h.id) ORDER BY h.id`);
    return {
      denetlenen: satirlar.length, birim: 'sevk çıkışı',
      bulgular: satirlar.filter((s) => s.neden !== null).map((s) => ({ yer: s.yer, beklenen: 'sevke uygun', gelen: String(s.neden) })),
    };
  },
});
