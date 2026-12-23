import { butunSayfalar, dizi } from '../sunucu.ts';
import { kural } from '../kural.ts';
import type { Bulgu } from '../kural.ts';

interface StokSatiri extends Record<string, unknown> { id: number; kod: string; miktar: string }
interface BelgeSatiri extends Record<string, unknown> { id: number; no: string; kapanan: string; kalan: string }
interface SevkSatiri extends Record<string, unknown> { siparis_id: number; satir_id: number; yer: string; sevk: string }

const SIPARIS_ISTEK_SINIRI = 100;

// Sunucunun söylediği sayı, denetçinin kayıttan kendi hesapladığıdır. Ekran bu cevapları yazar; ekranda okunan sayıya tıklama turu bakar.
export default kural({
  no: 'K12', ad: 'Sunucunun söylediği stok, sevk ve fatura kalanı kayıttan hesaplanana eşit', an: 'durulunca', dayanak: '4721, 4747', sunucu: true,
  async kos(vt, sunucu) {
    const stok = await vt.sorgu<StokSatiri>(`
      SELECT m.no AS id, COALESCE(m.stok_kodu, m.no::text) AS kod, trim_scale(sum(y.miktar))::text AS miktar
      FROM (SELECT malzeme_id, -miktar AS miktar FROM stok_hareketi WHERE kaynak_konum_id IS NOT NULL UNION ALL SELECT malzeme_id, miktar FROM stok_hareketi WHERE hedef_konum_id IS NOT NULL) y
        JOIN malzeme_katalog_karti m ON m.no = y.malzeme_id GROUP BY m.no, m.stok_kodu ORDER BY 2`);
    const belgeler = await vt.sorgu<BelgeSatiri>(`
      SELECT b.id, COALESCE(b.belge_no, '#' || b.id) AS no, k.kapanan::text AS kapanan, (b.toplam - k.kapanan)::numeric(18,2)::text AS kalan
      FROM finans_belge b CROSS JOIN LATERAL (SELECT (COALESCE((SELECT sum(d.belge_tutari) FROM finans_odeme_dagilimi d WHERE d.belge_id = b.id AND d.iptal_zamani IS NULL), 0)
        + COALESCE((SELECT sum(CASE WHEN m.satis_belge_id = b.id THEN m.satis_tutari ELSE m.alis_tutari END) FROM finans_mahsup m WHERE b.id IN (m.satis_belge_id, m.alis_belge_id) AND m.iptal_zamani IS NULL), 0))::numeric(18,2) AS kapanan) k
      WHERE b.durum <> 'iptal' ORDER BY b.id`);
    // Firmanın kendi aldığı parçanın sevkiyat işi yoktur; depodan çıkınca sevk edilmiştir.
    const sevkler = await vt.sorgu<SevkSatiri>(`
      SELECT s.siparis_id, s.id AS satir_id, 'sipariş ' || p.no || ' satır ' || s.sira AS yer, trim_scale(COALESCE(sum(b.adet) FILTER (WHERE (i.durum = 'tamamlandi' AND i.iptal_edildi IS NULL) OR (b.is_id IS NULL AND b.depo_zamani IS NOT NULL)), 0))::text AS sevk
      FROM siparisler_siparis_satiri s JOIN siparisler_siparis p ON p.id = s.siparis_id
        LEFT JOIN uretim_emri e ON e.siparis_satiri_id = s.id
        LEFT JOIN sevkiyat_bekleyen b ON b.yon = 'gidis' AND b.kaldirildi IS NULL AND ((b.kaynak = 'siparis' AND b.satis_siparis_satiri_id = s.id) OR (b.kaynak = 'urun' AND b.uretim_emri_id = e.id))
        LEFT JOIN sevkiyat_isi i ON i.id = b.is_id
      WHERE p.durum IN ('onayli', 'kapandi') GROUP BY s.siparis_id, s.id, p.no, s.sira ORDER BY 1, 2`);

    const bulgular: Bulgu[] = [];
    const karsilastir = (yer: string, hesap: string, cevap: unknown): void => {
      if (cevap === undefined || cevap === null || Number(cevap) !== Number(hesap)) bulgular.push({ yer, beklenen: `kayıtta ${hesap}`, gelen: `sunucuda ${cevap === undefined ? 'yok' : String(cevap)}` });
    };
    const sunucuStogu = new Map((await butunSayfalar(sunucu, '/api/stok/malzemeler')).map((m) => [m['malzemeId'], m['toplam']]));
    // Hareketi olup bugün stoğu kalmayan malzeme listede olmayabilir; yokluğu sıfırdır.
    for (const s of stok) karsilastir(`stok ${s.kod}`, s.miktar, sunucuStogu.get(s.id) ?? '0');
    const sunucuBelgesi = new Map((await butunSayfalar(sunucu, '/api/finans/belgeler')).map((b) => [b['id'], b]));
    for (const b of belgeler) {
      karsilastir(`belge ${b.no} kapanan`, b.kapanan, sunucuBelgesi.get(b.id)?.['kapanan']);
      karsilastir(`belge ${b.no} kalan`, b.kalan, sunucuBelgesi.get(b.id)?.['kalan']);
    }
    const siparisler = [...new Set(sevkler.map((s) => s.siparis_id))];
    let olculen = 0;
    for (let i = 0; i < siparisler.length; i += SIPARIS_ISTEK_SINIRI) {
      const parca = siparisler.slice(i, i + SIPARIS_ISTEK_SINIRI);
      const kalemler = new Map(dizi(await sunucu(`/api/akis/siparis-asamalari?idler=${parca.join(',')}`), 'asamalar').flatMap((a) => dizi(a, 'kalemler')).map((k) => [k['satirId'], k['sevkEdilen']]));
      for (const s of sevkler.filter((x) => parca.includes(x.siparis_id))) {
        // Sevki ölçülmeyen kalemde sunucu sayı söylemez.
        if (kalemler.get(s.satir_id) === null) continue;
        olculen += 1;
        karsilastir(`${s.yer} sevk edilen`, s.sevk, kalemler.get(s.satir_id));
      }
    }
    return {
      denetlenen: stok.length + belgeler.length + olculen, birim: 'sayı', bulgular,
      notlar: [`${String(stok.length)} malzeme, ${String(belgeler.length)} belge, ${String(olculen)} sipariş satırı`],
    };
  },
});
