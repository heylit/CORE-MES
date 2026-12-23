import { AILE, AYAK } from '../ortak-sql.ts';
import { kural } from '../kural.ts';

// İki ayrı kayıt aynı sayıyı vermelidir: emrin fason hareketleri (adet) ile firmanın fason ve yolda konumlarındaki stok.
// Firmada kalan = gönderilen - dönen sağlam - firmada hurda; kayıp hurda alanına yazılır.
// Parçası firmadan firmaya geçen (aktarım) emir dışarıdadır: geçiş stok hareketi yazmaz.
export default kural({
  no: 'K7', ad: 'Fasonda gönderilen = dönen + firmada hurda + kayıp + firmada kalan', an: 'her-adim', dayanak: '4757',
  async kos(vt) {
    const satirlar = await vt.sorgu<{ emir: string; op: number; gonderilen: number; donen: number; hurda: number; beklenen: string; firmada: string }>(`
      WITH RECURSIVE ${AILE}, ${AYAK},
      is_kaydi AS (
        SELECT f.is_emri_id, sum(f.adet) FILTER (WHERE f.yon = 'gidis') AS gonderilen, COALESCE(sum(f.adet) FILTER (WHERE f.yon = 'donus'), 0) AS donen,
          COALESCE(sum(f.hurda_adet) FILTER (WHERE f.yon = 'donus'), 0) AS hurda
        FROM uretim_emirleri_fason_hareketi f WHERE f.is_emri_id IS NOT NULL GROUP BY 1
      ),
      aktarimli AS (
        SELECT a.ana_id FROM uretim_emirleri_fason_aktarimi t JOIN uretim_emirleri_is_emri i ON i.id = t.is_emri_id JOIN aile a ON a.emir_id = i.uretim_emri_id
      ),
      emirde AS (
        SELECT a.ana_id, min(i.op_no) AS op, sum(k.gonderilen) AS gonderilen, sum(k.donen) AS donen, sum(k.hurda) AS hurda
        FROM is_kaydi k JOIN uretim_emirleri_is_emri i ON i.id = k.is_emri_id JOIN aile a ON a.emir_id = i.uretim_emri_id
        WHERE a.ana_id NOT IN (SELECT ana_id FROM aktarimli) GROUP BY 1
      ),
      parca_basi AS (
        SELECT a.ana_id, b.malzeme_no, max(b.miktar) AS miktar FROM uretim_emirleri_is_emri_bileseni b
          JOIN uretim_emirleri_is_emri i ON i.id = b.is_emri_id JOIN aile a ON a.emir_id = i.uretim_emri_id GROUP BY 1, 2
        UNION
        SELECT a.ana_id, e.malzeme_no, 1 FROM uretim_emri e JOIN aile a ON a.emir_id = e.id WHERE e.malzeme_no IS NOT NULL
      ),
      firmada AS (
        SELECT f.ana_id, sum(y.miktar / p.miktar) AS adet FROM ayak y JOIN stok_konum k ON k.id = y.konum_id AND k.tur IN ('fason', 'yolda')
          JOIN aile f ON f.emir_id = y.uretim_emri_id JOIN parca_basi p ON p.ana_id = f.ana_id AND p.malzeme_no = y.malzeme_id GROUP BY 1
      )
      SELECT (SELECT e.emir_no FROM uretim_emri e WHERE e.id = x.ana_id) AS emir, x.op, x.gonderilen::int AS gonderilen, x.donen::int AS donen, x.hurda::int AS hurda,
        (x.gonderilen - x.donen - x.hurda)::text AS beklenen, round(COALESCE(s.adet, 0), 3)::float8::text AS firmada
      FROM emirde x LEFT JOIN firmada s ON s.ana_id = x.ana_id ORDER BY 1`);
    return {
      denetlenen: satirlar.length, birim: 'fasonlu emir',
      bulgular: satirlar.filter((s) => Number(s.beklenen) !== Number(s.firmada)).map((s) => ({
        yer: `emir ${s.emir}, OP ${String(s.op)}`,
        beklenen: `firmada ${s.beklenen} adet (gönderilen ${String(s.gonderilen)}, dönen ${String(s.donen)}, hurda ${String(s.hurda)})`, gelen: `${s.firmada} adet`,
      })),
    };
  },
});
