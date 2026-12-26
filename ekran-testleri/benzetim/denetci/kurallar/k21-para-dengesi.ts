import { kural } from '../kural.ts';

interface HesapSatiri extends Record<string, unknown> { ad: string; bakiye: string }
interface CekSatiri extends Record<string, unknown> { yer: string; durum: string; yasayan: number; ciro: number; ayni: boolean }
interface OnaySatiri extends Record<string, unknown> { yer: string; toplam: string; esik: string }

// Kilitten hemen önce yazmaya başlayıp ondan sonra biten kayıt meşrudur (veritabanında kilitten önce görünür); zamanı yakın olan sayılmaz.
const KILIT_PAYI = "interval '2 seconds'";
// Belgenin kapanması kilitli ayda da sürer (ödemesi sonradan gelir); yalnız açılışına ve iptaline bakılır.
const HAREKETLER = [
  ['ödeme', 'finans_odeme', 'tarih'], ['dağıtım', 'finans_odeme_dagilimi', 'tarih'], ['mahsup', 'finans_mahsup', 'tarih'], ['virman', 'finans_virman', 'tarih'], ['belge', 'finans_belge', 'belge_tarihi'], ['eşitleme', 'finans_bakiye_esitleme', 'tarih'],
] as const;

export default kural({
  no: 'K21', ad: 'Kasa eksiye düşmez, çek ile ödemesi birdir, kilitli ay değişmez, eşiği aşan ödeme onaylıdır', an: 'her-adim',
  dayanak: 'FNS-25, FNS-27, 3672, 3673, S-01',
  async kos(vt) {
    // Çek hesaba kendi durumuyla değil, taşıdığı ödemeyle girer: ikisi ayrışırsa aşağıdaki çek satırı yanar.
    const kasalar = await vt.sorgu<HesapSatiri>(`
      WITH hareket AS (
        SELECT hesap_id, CASE yon WHEN 'gelir' THEN tutar ELSE -tutar END AS tutar FROM finans_odeme WHERE hesap_id IS NOT NULL AND iptal_zamani IS NULL
        UNION ALL SELECT c.sonuc_hesap_id, CASE o.yon WHEN 'gelir' THEN o.tutar ELSE -o.tutar END FROM finans_cek c JOIN finans_odeme o ON o.cek_id = c.id AND o.yontem <> 'ciro' AND o.iptal_zamani IS NULL
          WHERE c.sonuc_hesap_id IS NOT NULL
        UNION ALL SELECT hedef_hesap_id, tutar FROM finans_virman WHERE iptal_zamani IS NULL
        UNION ALL SELECT kaynak_hesap_id, -tutar FROM finans_virman WHERE iptal_zamani IS NULL
        UNION ALL SELECT hesap_id, fark FROM finans_bakiye_esitleme
      )
      SELECT h.ad, (h.acilis_bakiyesi + COALESCE((SELECT sum(x.tutar) FROM hareket x WHERE x.hesap_id = h.id), 0))::numeric(18,2)::text AS bakiye
      FROM finans_hesap h WHERE h.tur = 'kasa' ORDER BY h.id`);
    const cekler = await vt.sorgu<CekSatiri>(`
      SELECT 'çek ' || COALESCE(c.seri_no, '#' || c.id) AS yer, c.durum, count(o.id) FILTER (WHERE o.yontem <> 'ciro')::int AS yasayan, count(o.id) FILTER (WHERE o.yontem = 'ciro')::int AS ciro,
        COALESCE(bool_and(o.tutar = c.tutar), true) AS ayni
      FROM finans_cek c LEFT JOIN finans_odeme o ON o.cek_id = c.id AND o.iptal_zamani IS NULL GROUP BY c.id, c.seri_no, c.durum, c.tutar ORDER BY c.id`);
    const kilitli = await vt.sorgu<{ yer: string; ay: string }>(HAREKETLER.map(([ad, tablo, tarih]) => `
      SELECT '${ad} #' || x.id AS yer, k.donem::text AS ay FROM ${tablo} x JOIN (SELECT DISTINCT ON (donem) donem, islem, zaman FROM finans_donem_kilidi ORDER BY donem, id DESC) k
        ON k.donem = to_char(x.${tarih}, 'YYYY-MM') AND k.islem = 'kilitle' WHERE GREATEST(x.olusturma${tablo === 'finans_bakiye_esitleme' ? '' : ', x.iptal_zamani'}) > k.zaman + ${KILIT_PAYI}`).join(' UNION ALL ') + ' ORDER BY 1');
    // Aynı firmaya aynı gün ödenenler birlikte sayılır: günü eşiğe vardıran ödeme ve ondan sonraki her ödeme onaylı bir komutla yazılır
    // (onay, ödemeyle aynı işlemde kullanılır). Onay ayarından önceki ve firmasız ödeme bakılmaz.
    const onaysiz = await vt.sorgu<OnaySatiri>(`
      SELECT DISTINCT ON (o.firma_id, o.tarih) 'firma ' || COALESCE((SELECT f.ad FROM musteri_tedarikci_firma f WHERE f.id = o.firma_id), '#' || o.firma_id) || ', ' || o.tarih AS yer, o.toplam::text AS toplam, a.esik_odeme::text AS esik
      FROM (SELECT firma_id, tarih, olusturma, sum(tutar_tl) OVER (PARTITION BY firma_id, tarih ORDER BY olusturma) AS toplam FROM finans_odeme WHERE yon = 'gider' AND iptal_zamani IS NULL AND firma_id IS NOT NULL) o CROSS JOIN finans_onay_ayari a
      WHERE a.esik_odeme IS NOT NULL AND o.olusturma > a.guncelleme AND o.toplam >= a.esik_odeme
        AND NOT EXISTS (SELECT FROM finans_onay t WHERE t.tur = 'odeme' AND t.kullanim_zamani = o.olusturma) ORDER BY o.firma_id, o.tarih, o.olusturma`);
    const cekHatasi = (c: CekSatiri): string | null => {
      const olmali = c.durum === 'iptal' || c.durum === 'karsiliksiz' ? 0 : 1;
      const ciroOlmali = c.durum === 'ciro' ? 1 : 0;
      return c.yasayan === olmali && c.ciro === ciroOlmali && c.ayni ? null : `${String(olmali)} ödeme, ${String(ciroOlmali)} ciro, tutarı çekle aynı`;
    };
    return {
      denetlenen: kasalar.length + cekler.length, birim: 'kasa ve çek',
      bulgular: [
        ...kasalar.filter((h) => Number(h.bakiye) < 0).map((h) => ({ yer: `hesap ${h.ad}`, beklenen: 'kasa en az 0', gelen: h.bakiye })),
        ...cekler.flatMap((c) => { const b = cekHatasi(c); return b === null ? [] : [{ yer: c.yer, beklenen: `${c.durum}: ${b}`, gelen: `${String(c.yasayan)} ödeme, ${String(c.ciro)} ciro${c.ayni ? '' : ', tutarı farklı'}` }]; }),
        ...kilitli.map((k) => ({ yer: k.yer, beklenen: `${k.ay} kilitli, kayıt değişmez`, gelen: 'kilitten sonra yazıldı' })),
        ...onaysiz.map((o) => ({ yer: o.yer, beklenen: `${o.esik} ve üstü ikinci kişinin onayıyla`, gelen: `${o.toplam}, kullanılmış onay yok` })),
      ],
    };
  },
});
