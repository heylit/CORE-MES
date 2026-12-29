import { AILE, KAPSAM_DISI, OPERASYON } from '../ortak-sql.ts';
import { kural } from '../kural.ts';
import { kopmaMetni, kopmalariOku } from '../lot-kopmalari.ts';

// Giriş hareketten, sağlam sayımdan okunur: ürün iki kez girerse (5507) ya da hiç girmezse (5509) iki defter ayrılır. Sevk ve numune çıkışı, ürünün
// sonraki kalite kararı girişi değiştirmez; geri alınan hareket girmemiştir. Dönüşünde reddedilen parçayı sayım içerir, stok ürüne çevirmez; rotanın
// sonuna eklenen adımda ayrılan parça da son operasyondan okunmaz: bu işler sayılmaz, kaç tane oldukları nota yazılır.
export const URUN_GIRISI = `WITH RECURSIVE ${AILE}, ${OPERASYON},
  biten AS (
    SELECT f.ana_id FROM aile f JOIN uretim_emri e ON e.id = f.emir_id GROUP BY 1
    HAVING bool_and(e.durum IN ('bitti', 'iptal')) AND bool_or(e.durum = 'bitti')
  ),
  son AS (SELECT DISTINCT ON (ana_id) ana_id, op_no, saglam FROM op_sayi WHERE NOT kontrol_disi ORDER BY ana_id, sira DESC),
  giren AS (
    SELECT f.ana_id, sum(CASE WHEN h.hedef_konum_id IS NOT NULL AND h.hedef_statu_id IS NULL THEN h.miktar ELSE -h.miktar END) AS miktar
    FROM stok_hareketi h JOIN aile f ON f.emir_id = h.uretim_emri_id JOIN uretim_emri a ON a.id = f.ana_id AND a.malzeme_no = h.malzeme_id
    WHERE NOT EXISTS (SELECT FROM stok_hareketi g WHERE g.geri_alinan_id = h.id)
      AND ((h.tur = 'giris' AND h.hedef_statu_id IS NULL) OR (h.tur = 'transfer' AND (h.kaynak_statu_id IS NULL) <> (h.hedef_statu_id IS NULL)))
    GROUP BY 1
  )
  SELECT a.emir_no AS emir, s.saglam::int AS saglam, trim_scale(COALESCE(g.miktar, 0))::text AS giren,
    EXISTS (SELECT FROM stok_hareketi h JOIN aile f ON f.emir_id = h.uretim_emri_id WHERE f.ana_id = a.id AND h.kaynak_kalite_durumu = 'red' AND h.aciklama LIKE 'Fason dönüşü%')
      OR EXISTS (SELECT FROM uretim_emri e JOIN aile f ON f.emir_id = e.id WHERE f.ana_id = a.id AND COALESCE(e.parca_carpani, 1) > 1)
      OR EXISTS (SELECT FROM uretim_emirleri_is_emri i JOIN aile f ON f.emir_id = i.uretim_emri_id WHERE f.ana_id = a.id AND i.tur = 'ek' AND i.op_no > s.op_no
        AND NOT EXISTS (SELECT FROM uretim_emirleri_hatali_kaydi k WHERE k.kalite_is_emri_id = i.id)) AS disarida
  FROM biten b JOIN uretim_emri a ON a.id = b.ana_id JOIN son s ON s.ana_id = a.id LEFT JOIN giren g ON g.ana_id = a.id
    JOIN malzeme_katalog_karti m ON m.no = a.malzeme_no AND m.tur <> 'hizmet' ORDER BY 1`;

export default kural({
  no: 'K24', ad: 'Biten işte ürün kartına giren, son operasyonun sağlamı kadardır', an: 'durulunca', dayanak: '5473, 5507, 5509, 5522',
  async kos(vt) {
    const satirlar = await vt.sorgu<{ emir: string; saglam: number; giren: string; disarida: boolean }>(URUN_GIRISI);
    const bakilan = satirlar.filter((s) => !s.disarida);
    const [disi] = await vt.sorgu<{ n: number }>(KAPSAM_DISI);
    const kopma = await kopmalariOku(vt);
    return {
      denetlenen: bakilan.length, birim: 'biten iş',
      bulgular: bakilan.filter((s) => Number(s.giren) !== s.saglam).map((s) => ({ yer: `emir ${s.emir}`, beklenen: `son operasyonun sağlamı ${String(s.saglam)}`, gelen: `ürün kartına giren ${s.giren}` })),
      notlar: [
        ...(satirlar.length > bakilan.length ? [`${String(satirlar.length - bakilan.length)} iş hesaplanamadı`] : []),
        ...((disi?.n ?? 0) > 0 ? [`${String(disi?.n)} iş kapsam dışı (dallı, eski kayıt ya da aktarım)`] : []),
        ...(kopma.is > 0 ? [`üretim lotuyla yürüyen ${String(kopma.is)} işte: ${kopmaMetni(kopma.sayilar)}`] : []),
      ],
    };
  },
});
