import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import { KILITLI_HAZIRLIK_ETKISI } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { hazirlikEngelBilgisi, hazirlikUyarilari } from './hazirlik.ts';
import { elleEngel, elleKanalindaMi, type KuralGecisiDenetimi } from './kural-gecisi.ts';

// Başlatma denetimi (kart #1289): iş emri başlamadan önce dinleyicilere sorulur. Stok bu modülü okur; bu modül stoku ithal etseydi
// modüller döngüye girerdi, bu yüzden denetçi kendini kaydeder. Engel bütün işlemi geri alır; uyarı başlatmayı durdurmaz, başlatma
// cevabında kullanıcıya gösterilir (karar 110 b: girdi istasyonda yoksa iş uyarıyla başlar). Uyarı veren denetçinin yazdığı
// başlatmayla aynı işlemdedir.
// 3337-2 a: terminalden gelen başlatma okutulan refakat kartını ya da yetkilinin kartsız gerekçesini taşır (ikisi birden olmaz; yetki
// disari.ts'de denetlenir; an, kartla gelen başlatmanın kayıt anıdır). Verilmezse (iç çağrı: örnek veri) kart aranmaz; terminal yolları her zaman verir, kartsızda ikisi de null.
// izinId (3771 a): yetkilinin telefondan verdiği kartsız başlatma izni; başlatma komutu onu gerekçeye çevirir, stok yalnız gerekçeyi görür.
export interface BaslatmaKarti { refakatPartisiId: number | null; gerekce: string | null; izinId?: number | null }
export interface BaslatmaOlayi { uretimEmriId: number; isEmriId: number; istasyonId: number; kisiId: number; kart?: BaslatmaKarti; an?: string }
export type BaslatmaDenetimi = { engel: string } | { uyari: string } | null;
export type BaslatmaDenetcisi = (db: Db, olay: BaslatmaOlayi) => Promise<BaslatmaDenetimi>;

const denetciler: BaslatmaDenetcisi[] = [];

// Dönen işlev kaydı kaldırır (testler kendi denetçisini bırakır).
export function baslatmaDenetle(denetci: BaslatmaDenetcisi): () => void {
  denetciler.push(denetci);
  return () => {
    const i = denetciler.indexOf(denetci);
    if (i >= 0) denetciler.splice(i, 1);
  };
}

// İlk engelde durur; uyarılar sırayla toplanır, hazırlık uyarısı en sondadır. Hazırlık durdurucuları (120 a) önce bakılır: eksik hazırlıkta stok denenmez.
// 4213-2, 4273: eksik maddelerin hepsi Gerekçeyle geç ya da Uyarır ise engeller geçişe yazılır (CNC kendi kuralıyla, öteki madde
// 'hazirlik-maddesi' ve koduyla) ve stok dinleyicileri bugünkü gibi çalışır (eksik malzemede istek açılır, 110 b); geçiş `sonlandir`da
// karara bağlanır.
export async function baslatmaDenetimi(db: Db, olay: BaslatmaOlayi, gecis?: KuralGecisiDenetimi): Promise<{ engel: string | null; uyarilar: string[] }> {
  const hazirlik = await hazirlikEngelBilgisi(db, olay);
  if (hazirlik !== null && elleKanalindaMi(db)) {
    // 4275 (Risk e3): elle girişte hazırlık kendi kipiyle geçilir; çizim, yayın ve Hazırlık'ta elle işaretlenen eksik geçilmez.
    const engel = cakisma(hazirlik.metin);
    if (hazirlik.maddeler === null || hazirlik.maddeler.some((m) => KILITLI_HAZIRLIK_ETKISI.includes(m.madde))) throw engel;
    for (const m of hazirlik.maddeler) {
      await elleEngel(db, 'hazirlik', m.madde === 'cnc' ? 'cnc-kurulumu' : 'hazirlik-maddesi', m.metin, engel, { hazirlikMaddesi: m.madde === 'cnc' ? null : m.madde });
    }
  } else if (hazirlik !== null) {
    if (hazirlik.gecilecekler === null || gecis === undefined) return { engel: hazirlik.metin, uyarilar: [] };
    for (const g of hazirlik.gecilecekler) {
      await gecis.engel(db, g.madde === 'cnc' ? 'cnc-kurulumu' : 'hazirlik-maddesi', g.metin, [], { etki: g.etki, ...(g.madde === 'cnc' ? {} : { hazirlikMaddesi: g.madde }) });
    }
  }
  const uyarilar: string[] = [];
  for (const d of [...denetciler]) {
    const sonuc = await d(db, olay);
    if (sonuc === null) continue;
    if ('engel' in sonuc) return { engel: sonuc.engel, uyarilar };
    uyarilar.push(sonuc.uyari);
  }
  // UE-B13 (3870): engel yoksa eksik uyaran hazırlık maddeleri en sona tek uyarı olarak eklenir.
  const hazirlikUyarisi = await hazirlikUyarilari(db, olay);
  if (hazirlikUyarisi !== null) uyarilar.push(hazirlikUyarisi);
  return { engel: null, uyarilar };
}
