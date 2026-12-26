import { kural } from '../kural.ts';

// Bir kişi birden çok makine çalıştırabilir (1148-5); kişi çakışması aranmaz. Biten ve iptal edilen işin eski yeri planda durabilir,
// çalışan işin canlı satırı da başladığı günkü saatinde kalır (plan onu son sayımdan kalan süreyle hesaplar, parçası sayıldıkça yeri
// kısalır). Bu yüzden başlangıcı geçmiş çalışan iş planda karşılaştırılmaz, onu terminaldeki makine kullanımı denetler. Planlamacının ileriye
// sıraladığı çalışan iş ise planda da o yerdedir. Uçları birleşen iki iş çakışma değildir.
export default kural({
  no: 'K19', ad: 'Bir makine aynı anda tek iştedir: canlı planda ve terminalde', an: 'her-adim', dayanak: '1148-5, 4851, ADR 0018',
  async kos(vt) {
    const plan = await vt.sorgu<{ yer: string; isler: string }>(`
      WITH acik AS (
        SELECT y.is_emri_id, y.makine_id, y.baslangic, y.bitis, e.emir_no || ' OP ' || i.op_no AS ad FROM plan_yerlesimi y
          JOIN uretim_emirleri_is_emri i ON i.id = y.is_emri_id AND (i.durum = 'bekliyor' OR (i.durum = 'calisiyor' AND y.baslangic > now() + interval '1 minute')) JOIN uretim_emri e ON e.id = i.uretim_emri_id AND e.durum NOT IN ('bitti', 'iptal')
        WHERE y.makine_id IS NOT NULL AND NOT EXISTS (SELECT FROM plan_yerlesim_parcasi p WHERE p.is_emri_id = y.is_emri_id)
      )
      SELECT 'makine ' || COALESCE((SELECT m.kod FROM makine m WHERE m.id = a.makine_id), a.makine_id::text) AS yer, a.ad || ' ve ' || b.ad AS isler
      FROM acik a JOIN acik b ON b.makine_id = a.makine_id AND b.is_emri_id > a.is_emri_id AND a.baslangic < b.bitis AND b.baslangic < a.bitis ORDER BY 1, 2`);
    const kullanim = await vt.sorgu<{ yer: string; isler: string }>(`
      SELECT 'makine ' || COALESCE((SELECT m.kod FROM makine m WHERE m.id = a.makine_id), a.makine_id::text) AS yer,
        (SELECT e.emir_no FROM uretim_emri e WHERE e.id = a.emir_id) || ' ve ' || (SELECT e.emir_no FROM uretim_emri e WHERE e.id = b.emir_id) AS isler
      FROM uretim_emirleri_makine_kullanimi a JOIN uretim_emirleri_makine_kullanimi b ON b.makine_id = a.makine_id AND b.id > a.id
        AND a.baslama < COALESCE(b.bitis, 'infinity') AND b.baslama < COALESCE(a.bitis, 'infinity') ORDER BY 1, 2`);
    const [say] = await vt.sorgu<{ plan: number; kullanim: number }>(`SELECT (SELECT count(*) FROM plan_yerlesimi WHERE makine_id IS NOT NULL)::int AS plan,
      (SELECT count(*) FROM uretim_emirleri_makine_kullanimi WHERE makine_id IS NOT NULL)::int AS kullanim`);
    return {
      denetlenen: (say?.plan ?? 0) + (say?.kullanim ?? 0), birim: 'plan yeri ve makine kullanımı',
      bulgular: [
        ...plan.map((s) => ({ yer: s.yer, beklenen: 'canlı planda aynı anda tek iş', gelen: s.isler })),
        ...kullanim.map((s) => ({ yer: s.yer, beklenen: 'aynı anda tek kullanım', gelen: s.isler })),
      ],
    };
  },
});
