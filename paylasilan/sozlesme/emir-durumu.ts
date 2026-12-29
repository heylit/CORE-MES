// zod taşımaz: istemci değer olarak ithal eder (eslint.config.js ZODSUZ).
// Üretim emri ve iş emri durumunun tek sözlüğü (1389 a); sahibi uretim-emirleri. Her ekran adı ve tonu buradan okur, kendi adını yazmaz.
// Projeler uretim-emirleri'ne bağımlı olduğundan sözlük istemci modülünde değil sözleşmededir (modül döngüsü olmasın).
import type { BekleyenHatali, CalismaDurumu, EmirDurumu, IsEmriDurumu } from './uretim-emirleri.ts';

// İstemcinin Rozet tonlarıyla aynı küme.
export type DurumTonu = 'bilgi' | 'tamam' | 'uyari' | 'hata' | 'pasif';
export interface DurumGosterimi { etiket: string; ton: DurumTonu }
export type KapanisSonucu = 'tamamlandi' | 'saglamsiz';

export const EMIR_DURUMU: Readonly<Record<EmirDurumu, DurumGosterimi>> = {
  taslak: { etiket: 'Taslak', ton: 'pasif' },
  planli: { etiket: 'Planlı', ton: 'bilgi' },
  basladi: { etiket: 'Başladı', ton: 'uyari' },
  bitti: { etiket: 'Üretimi bitti', ton: 'tamam' },
  iptal: { etiket: 'İptal', ton: 'pasif' },
};
// 1082 a: son adımda emir "Üretimi bitti" olur; kalite ve müdür onayından sonra kapanış sonucu yazılır.
export const KAPANIS_SONUCU: Readonly<Record<KapanisSonucu, DurumGosterimi>> = {
  tamamlandi: { etiket: 'Tamamlandı', ton: 'tamam' },
  saglamsiz: { etiket: 'Kapandı (sağlamsız)', ton: 'tamam' },
};
export const CALISMA_DURUMU: Readonly<Record<CalismaDurumu, DurumGosterimi>> = {
  calisiyor: { etiket: 'Çalışıyor', ton: 'tamam' },
  durakli: { etiket: 'Duraklı', ton: 'uyari' },
  durdu: { etiket: 'Durdu', ton: 'hata' },
};
export const IS_EMRI_DURUMU: Readonly<Record<IsEmriDurumu, DurumGosterimi>> = {
  bekliyor: { etiket: 'Bekliyor', ton: 'pasif' },
  calisiyor: { etiket: 'Çalışıyor', ton: 'uyari' },
  tamam: { etiket: 'Bitti', ton: 'tamam' },
  iptal: { etiket: 'İptal', ton: 'pasif' },
};

// Defter terminal olaylarına ek olarak ilk parça kalite kararını ayrı gösterir (504 a). kalite_ayirma: sınır dışı ölçüm yüzünden kalite
// kararına ayrılan parça (4877). Üçünde kişi kararı verendir.
export const KARAR_OLAYLARI = ['kalite_onay', 'kalite_red', 'kalite_ayirma'] as const;
export const kararOlayiMi = (olay: string): boolean => (KARAR_OLAYLARI as readonly string[]).includes(olay);

// Başlamış emirde canlı çalışma durumu adın ikinci parçasıdır ("Başladı · Duraklı"): ilk kelime her ekranda aynı kalır, renk canlı durumdan gelir.
// 5439: bütün adımları biten emir, hatalı parçası sonuçlanana kadar açıktır; durumu iki sayıyla yazılır.
export const bekleyenHataliMetni = (b: BekleyenHatali): string => [`${String(b.bitti)} bitti`, ...(b.karar > 0 ? [`${String(b.karar)} karar bekliyor`] : []), ...(b.islenen > 0 ? [`${String(b.islenen)} işleniyor`] : [])].join(', ');
export function emirDurumuGosterimi(e: { durum: EmirDurumu; kapanisSonucu?: KapanisSonucu | null; calisma?: CalismaDurumu | null; bekleyenHatali?: BekleyenHatali | null | undefined }): DurumGosterimi {
  if (e.durum === 'bitti' && e.bekleyenHatali) return { etiket: bekleyenHataliMetni(e.bekleyenHatali), ton: 'uyari' };
  if (e.durum === 'bitti' && e.kapanisSonucu) return KAPANIS_SONUCU[e.kapanisSonucu];
  if (e.durum === 'basladi' && e.calisma) {
    const c = CALISMA_DURUMU[e.calisma];
    return { etiket: `${EMIR_DURUMU.basladi.etiket} · ${c.etiket}`, ton: c.ton };
  }
  return EMIR_DURUMU[e.durum];
}

// 3755: "Rev" her ekranda emrin parça (çizim) revizyonudur; kod sunucudan gösterim kuralıyla gelir ("R00" -> "00"), seçilmemişte "Rev —".
// Modüller kat sırasından bağımsız okusun diye bu zodsuz sözlüktedir.
export const parcaRevMetni = (kod: string | null | undefined): string => `Rev ${kod ?? '—'}`;

// Emrin parça revizyonu yazıyla: seçilmemiş emir ile kodu yazılmamış çizimle açılmış emir ayrı yazılır (4945).
export const emrinParcaRevYazisi = (e: { parcaRevizyonu?: string | null; parcaCizimRevizyonId?: number | null }): string =>
  (e.parcaRevizyonu != null ? parcaRevMetni(e.parcaRevizyonu) : e.parcaCizimRevizyonId != null ? 'Rev kodu yok' : 'Rev seçilmemiş');

// 4945: "kartta yeni çizim var" uyarısının yazısı; Üretim Emirleri ile Reçete ve Rota aynı cümleyi kurar. Kodlar aynıysa revizyonu tarih ayırır.
export function yeniCizimYazisi(emirKodu: string | null, yeni: { kod: string | null; ayniKod: boolean; geri: boolean }, yayinGunu: string): { baslik: string; metin: string } {
  const bu = parcaRevMetni(emirKodu);
  const tarihli = yeni.ayniKod || yeni.kod === null;
  const yayin = yeni.kod === null ? yayinGunu : `${parcaRevMetni(yeni.kod)}${tarihli ? `, ${yayinGunu}` : ''}`;
  const baslik = yeni.geri ? `Kartta başka revizyon yayında: ${yayin}.` : `Kartta yeni ${tarihli ? 'çizim' : 'revizyon'} var: ${yayin}.`;
  if (emirKodu === null) return { baslik, metin: 'Bu emir revizyon kodu yazılmamış bir çizimle açıldı ve onda kalır; refakat kartında revizyon boştur.' };
  if (yeni.ayniKod) return { baslik, metin: `Bu emir aynı kodu taşıyan önceki çizimle açıldı ve onda kalır; refakat kartı ${bu} basar. İki çizimi karşılaştırın.` };
  return { baslik, metin: `Bu emir ${bu} ile açıldı ve onda kalır; refakat kartı ${bu} basar.` };
}

// 4549: iş emri numarası SmartES'e giden numaradır (emir no + op no); ekran ve SmartES aynı işlevi kullanır.
export const isEmriNumarasi = (emirNo: string, opNo: number): string => `${emirNo}-${String(opNo)}`;

// 4699: verilmiş siparişi olmayan fason adımının sipariş metni (Depo işlerinde açıklama, Üretim emri işlerinde sipariş).
export const FASON_SIPARISI_YOK = 'Sipariş yok';
