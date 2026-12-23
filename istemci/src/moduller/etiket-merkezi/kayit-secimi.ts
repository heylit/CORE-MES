import type { KayitSecimi, KayitTuru, SablonTuru } from '#paylasilan/sozlesme/etiket-merkezi.ts';

// Sahip ekranlar seçili kayıtları adresle gönderir: ?tur=konum&id=1,2,3 (raf: Fabrika Haritası raf kimliği, lot: parti kimliği, istasyon: istasyon kimliği, refakat-partisi: stoktaki refakat kartı kimliği, malzeme: kart no,
// mal-kabul: mal kabul belgesi kimliği, kalite-durum: stokun bakiye satırı, hatali-parca: Üretim Emirleri'nin hatalı parça kaydı, sevk-koli: Sevkiyat'ın giden kalemi, teslim: stoktaki teslim kaydı, uretim-etiketi: stoktaki teslimsiz üretim etiketi, acilis-satiri: açılış sayımının palet satırı). Sınırlar sunucudakiyle aynıdır (sözleşme
// değer olarak ithal edilemez; sunucu ayrıca reddeder). Geçersiz adres seçim değildir: örnek değerli sayfa açılır.
export const KAYIT_TURLERI: readonly KayitTuru[] = ['konum', 'raf', 'lot', 'istasyon', 'refakat-partisi', 'malzeme', 'mal-kabul', 'kalite-durum', 'hatali-parca', 'sevk-koli', 'teslim', 'uretim-etiketi', 'acilis-satiri', 'malzeme-karti'];
const EN_COK_KAYIT = 200;
export const secimSiniri = EN_COK_KAYIT;
export const KAYIT_BASLIKLARI: Record<KayitTuru, string> = {
  teslim: 'Teslim etiketi', 'uretim-etiketi': 'Üretim etiketi', 'malzeme-karti': 'Üretim lotu', 'mal-kabul': 'Mal kabul', lot: 'Lot etiketi', 'acilis-satiri': 'Açılış sayımı',
  'kalite-durum': 'Kalite durumu', 'hatali-parca': 'Hatalı parça', 'refakat-partisi': 'Refakat kartı', 'sevk-koli': 'Sevk kolisi',
  konum: 'Yer etiketi', raf: 'Raf etiketi', istasyon: 'Teslim yeri', malzeme: 'Malzeme kodu',
};
// Mal kabul seçimi o kabulün lotlarını lot şablonuyla basar (sunucudaki kayitSablonTuru ile aynı).
export const kayitSablonTuru = (t: KayitTuru): SablonTuru => (t === 'mal-kabul' ? 'lot' : t === 'refakat-partisi' ? 'refakat' : t === 'uretim-etiketi' || t === 'malzeme-karti' ? 'teslim' : t === 'acilis-satiri' ? 'lot' : t);
export function kayitSecimiOku(adres: URLSearchParams): KayitSecimi | null {
  const tur = KAYIT_TURLERI.find((t) => t === adres.get('tur'));
  const parcalar = (adres.get('id') ?? '').split(',').map((p) => p.trim()).filter((p) => p !== '');
  if (!tur || parcalar.length === 0 || parcalar.some((p) => !/^[1-9][0-9]{0,9}$/.test(p))) return null;
  // Yinelenen kimlik bir kez basılır (sunucuyla aynı).
  const idler = [...new Set(parcalar.map(Number))];
  if (idler.some((n) => n > 2147483647) || idler.length > EN_COK_KAYIT) return null;
  return { tur, idler };
}

// Seçim adreste kalır: sayfa yenilenince ya da bağlantı paylaşılınca aynı kayıtlar açılır. Diğer parametrelere dokunulmaz.
export function kayitSecimiYaz(adres: URLSearchParams, secim: KayitSecimi | null): URLSearchParams {
  const yeni = new URLSearchParams(adres);
  if (secim === null || secim.idler.length === 0) { yeni.delete('tur'); yeni.delete('id'); return yeni; }
  yeni.set('tur', secim.tur);
  yeni.set('id', secim.idler.join(','));
  return yeni;
}
