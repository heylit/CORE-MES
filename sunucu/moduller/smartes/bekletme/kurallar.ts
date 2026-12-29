// 5410: beklemedeki emrin başlamamış işi SmartES'e gitmez; gönderilmişi orada pasife alınır, bekletme kalkınca açılır.
export const BEKLETME_AYARI = 'smartes.bekletme-yansitma';

export interface BekletmeIzi { kapatti: Date | null; hata: string | null; ardisikHata: number; sonrakiDeneme: Date | null }
export const denenirMi = (iz: BekletmeIzi | undefined, simdi: Date): boolean => iz?.sonrakiDeneme == null || iz.sonrakiDeneme <= simdi;

export const BULUNAMADI = 'SmartES\'te bulunamadı';
export const ZATEN_PASIF = 'iş SmartES\'te önceden pasife alınmış';
export const ZATEN_BITMIS = 'iş SmartES\'te bitmiş görünüyor';
export const CALISMA_SURUYOR = 'SmartES\'te çalışma sürüyor; bitince pasife alınır';
// Süren çalışma hata değildir: beklemesi uzamaz.
export const CALISMA_BEKLEMESI_MS = 60_000;

// kendiliginden: gönderim otomatik ya da adımın açık isteği var.
export const beklemedeNedeni = (kendiliginden: boolean): string => `Emir beklemede; bekletme kalkınca ${kendiliginden ? 'gider' : 'gönderin'}`;

// Emrin SmartES'teki işi için bekletmenin rozeti. beklemede: emir beklemede ve adım başlamamış.
export interface BekletmeHali { beklemede: boolean; yansir: boolean; iz: BekletmeIzi | null }
export type BekletmeRozeti = { durum: 'pasif' | 'acik-kaldi' | 'sirada' | 'durdu' | 'guncelleme-bekliyor' | 'degisti'; neden: string };
interface Giden { durum: 'gonderildi' | 'hata' | 'kapandi'; ozet?: string | null; smartesId?: number | null; sonrakiDeneme?: Date | null; sonHata?: string | null; denemeSayisi?: number }

// İlk gönderimi sonuçlanmamış iş (cevap gelmedi): SmartES'te açılmış olabilir. Kesin rette yeniden deneme yoktur, iş orada değildir; çağrısı
// hiç atılmamış iş (operasyon kodu yok, projesi açılıyor) da orada değildir.
export const acilmisOlabilir = (g: Pick<Giden, 'durum' | 'ozet' | 'sonrakiDeneme' | 'denemeSayisi'>): boolean => g.ozet == null && g.durum === 'hata' && g.sonrakiDeneme != null && g.denemeSayisi !== 0;

// null: bekletmenin söyleyeceği bir şey yok; 'gitmez': iş SmartES'te yok ve bekletme sürdükçe gitmez.
export function bekletmeRozeti(b: BekletmeHali, g: Giden | null, o: { baglantiAcik: boolean; istek: boolean; anaFark: string | null }): BekletmeRozeti | 'gitmez' | null {
  const kapatti = b.iz?.kapatti != null;
  const hata = b.iz?.hata ?? null;
  if (b.beklemede) {
    const belirsiz = g !== null && acilmisOlabilir(g);
    if (g === null || (belirsiz && hata === BULUNAMADI) || (g.ozet == null && !belirsiz && g.durum !== 'kapandi')) return 'gitmez';
    if (g.durum === 'kapandi') return { durum: 'pasif', neden: kapatti ? 'Emir beklemede; bekletme kalkınca açılır' : 'Emir beklemede' };
    const acik = (neden: string): BekletmeRozeti => ({ durum: 'acik-kaldi', neden: `Emir beklemede; ${neden}` });
    if (g.smartesId != null) return acik('elle eşlenen işi CORE kapatmaz, SmartES\'te pasife alın');
    if (belirsiz && (!b.yansir || !o.baglantiAcik)) return acik('son gönderimin cevabı gelmedi, iş SmartES\'te açılmış olabilir');
    if (!b.yansir) return acik('iş SmartES\'te açık, başlatılabilir');
    if (!o.baglantiAcik) return acik('SmartES bağlantısı kapalı, iş orada açık');
    if (hata === ZATEN_PASIF) return { durum: 'pasif', neden: `Emir beklemede; ${hata}` };
    if (hata === ZATEN_BITMIS) return { durum: 'durdu', neden: `Emir beklemede; ${hata}` };
    if (hata === CALISMA_SURUYOR) return acik(hata);
    return hata === null ? { durum: 'sirada', neden: 'Emir beklemede; SmartES\'te pasife alınacak' } : acik(`SmartES'te pasife alınamadı: ${hata}`);
  }
  if (!kapatti || g?.ozet == null) return null;
  // Gönderilen yeni değeri SmartES almadı: iş orada hâlâ pasiftir.
  if (g.durum === 'hata') return { durum: g.sonrakiDeneme == null ? 'durdu' : 'guncelleme-bekliyor', neden: `Bekletme kalktı, SmartES'te açılamadı: ${g.sonHata ?? ''}` };
  if (o.anaFark !== null && !o.istek) return { durum: 'degisti', neden: `${o.anaFark}; bekletmede pasife alındı, gönderince açılır` };
  return hata === null || o.anaFark !== null ? { durum: 'sirada', neden: o.baglantiAcik ? 'Bekletme kalktı; SmartES\'te açılacak' : 'Bekletme kalktı; SmartES bağlantısı açılınca orada açılır' }
    : { durum: 'guncelleme-bekliyor', neden: `Bekletme kalktı, SmartES'te açılamadı: ${hata}` };
}
