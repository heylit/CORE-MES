import type { DenetciVt } from '../denetci/kural.ts';

// Para dizilerinin gördüğü kayıtlar. Firma yalnız finans fabrikasında vardır; öteki fabrikalarda okunmaz (null), diziler yavaşlamaz.
export const CARI = 'BNZ zorlama carisi';
export interface FinansDurumu {
  firmaId: number;
  hesaplar: { id: number; tur: string; bakiye: number }[];
  belgeler: { id: number; surum: number; yon: 'gelir' | 'gider'; tarih: string; kalan: number; durum: string }[];
  odemeler: { id: number; surum: number; yon: 'gelir' | 'gider'; kalan: number }[];
  dagitimlar: { id: number }[];
  mahsuplar: { id: number; surum: number }[];
  cekler: { id: number; surum: number; yon: 'alinan' | 'verilen'; durum: string; tutar: number }[];
  virmanlar: { id: number; surum: number }[];
  onaylar: { id: number; surum: number; durum: string }[];
  kilitliAylar: string[];
}

const LISTELER: Readonly<Record<Exclude<keyof FinansDurumu, 'firmaId' | 'kilitliAylar'>, string>> = {
  // Bakiye hareketlerden toplanır: denetçinin kullanıcısı uygulamanın hesap işlevini çalıştıramaz.
  hesaplar: `SELECT h.id, h.tur, (h.acilis_bakiyesi + COALESCE((SELECT sum(x.tutar) FROM (
      SELECT hesap_id, CASE yon WHEN 'gelir' THEN tutar ELSE -tutar END AS tutar FROM finans_odeme WHERE iptal_zamani IS NULL
      UNION ALL SELECT sonuc_hesap_id, CASE yon WHEN 'alinan' THEN tutar ELSE -tutar END FROM finans_cek WHERE sonuc_hesap_id IS NOT NULL
      UNION ALL SELECT hedef_hesap_id, tutar FROM finans_virman WHERE iptal_zamani IS NULL UNION ALL SELECT kaynak_hesap_id, -tutar FROM finans_virman WHERE iptal_zamani IS NULL
      UNION ALL SELECT hesap_id, fark FROM finans_bakiye_esitleme) x WHERE x.hesap_id = h.id), 0))::float8 AS bakiye
    FROM finans_hesap h WHERE h.ad LIKE 'BNZ zorlama%' ORDER BY h.id`,
  belgeler: `SELECT b.id, b.surum, b.yon, b.belge_tarihi::text AS tarih, (b.toplam - COALESCE((SELECT sum(d.belge_tutari) FROM finans_odeme_dagilimi d WHERE d.belge_id = b.id AND d.iptal_zamani IS NULL), 0)
    - COALESCE((SELECT sum(CASE WHEN m.satis_belge_id = b.id THEN m.satis_tutari ELSE m.alis_tutari END) FROM finans_mahsup m WHERE b.id IN (m.satis_belge_id, m.alis_belge_id) AND m.iptal_zamani IS NULL), 0))::float8 AS kalan, b.durum
    FROM finans_belge b WHERE b.firma_id = $1 AND b.durum <> 'iptal' ORDER BY b.id`,
  odemeler: `SELECT o.id, o.surum, o.yon, (o.tutar - COALESCE((SELECT sum(d.odeme_tutari) FROM finans_odeme_dagilimi d WHERE d.odeme_id = o.id AND d.iptal_zamani IS NULL), 0))::float8 AS kalan
    FROM finans_odeme o WHERE o.firma_id = $1 AND o.iptal_zamani IS NULL ORDER BY o.id`,
  dagitimlar: 'SELECT d.id FROM finans_odeme_dagilimi d JOIN finans_odeme o ON o.id = d.odeme_id WHERE o.firma_id = $1 AND d.iptal_zamani IS NULL ORDER BY d.id',
  mahsuplar: 'SELECT id, surum FROM finans_mahsup WHERE firma_id = $1 AND iptal_zamani IS NULL ORDER BY id',
  cekler: "SELECT id, surum, yon, durum, tutar::float8 AS tutar FROM finans_cek WHERE firma_id = $1 AND durum <> 'iptal' ORDER BY id",
  virmanlar: "SELECT v.id, v.surum FROM finans_virman v JOIN finans_hesap h ON h.id = v.kaynak_hesap_id WHERE h.ad LIKE 'BNZ zorlama%' AND v.iptal_zamani IS NULL ORDER BY v.id",
  onaylar: "SELECT id, surum, durum FROM finans_onay WHERE durum IN ('bekliyor', 'onaylandi') ORDER BY id",
};

export async function finansOku(vt: DenetciVt): Promise<FinansDurumu | null> {
  const firmaId = (await vt.sorgu<{ id: number }>('SELECT id FROM musteri_tedarikci_firma WHERE ad = $1', [CARI]))[0]?.id;
  if (firmaId === undefined) return null;
  const l: Record<string, unknown> = {};
  for (const [ad, sql] of Object.entries(LISTELER)) l[ad] = await vt.sorgu(sql, sql.includes('$1') ? [firmaId] : []);
  const kilitliAylar = (await vt.sorgu<{ ay: string }>(`SELECT donem::text AS ay FROM (SELECT DISTINCT ON (donem) donem, islem FROM finans_donem_kilidi ORDER BY donem, id DESC) x WHERE islem = 'kilitle' ORDER BY 1`)).map((x) => x.ay);
  return { firmaId, kilitliAylar, ...l } as unknown as FinansDurumu;
}
