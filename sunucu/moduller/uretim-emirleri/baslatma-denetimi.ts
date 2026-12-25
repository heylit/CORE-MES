import type { Db } from '#cekirdek/db.ts';
import { cakisma } from '#cekirdek/hata.ts';
import { hazirlikEngelBilgisi, hazirlikUyarilari } from './hazirlik.ts';
import { elleEngel, elleKanalindaMi, type KuralGecisiDenetimi } from './kural-gecisi.ts';
import { denetimKapsaminda } from './sorgular/ortak/denetim-bellegi.ts';

// Başlatma denetimi (kart #1289): iş emri başlamadan önce dinleyicilere sorulur. Stok bu modülü okur; bu modül stoku ithal etseydi
// modüller döngüye girerdi, bu yüzden denetçi kendini kaydeder. Engel bütün işlemi geri alır; uyarı başlatmayı durdurmaz, başlatma
// cevabında kullanıcıya gösterilir (karar 110 b: girdi istasyonda yoksa iş uyarıyla başlar). Uyarı veren denetçinin yazdığı
// başlatmayla aynı işlemdedir.
// 3337-2 a: terminalden gelen başlatma okutulan refakat kartını ya da yetkilinin kartsız gerekçesini taşır (ikisi birden olmaz; yetki
// disari.ts'de denetlenir; an, kartla gelen başlatmanın kayıt anıdır). Verilmezse (iç çağrı: örnek veri) kart aranmaz; terminal yolları her zaman verir, kartsızda ikisi de null.
// izinId (3771 a): yetkilinin telefondan verdiği kartsız başlatma izni; başlatma komutu onu gerekçeye çevirir, stok yalnız gerekçeyi görür.
// sistemden (4706): kartı kişi okutmadı ya da seçmedi, terminal istasyondaki tek malzemeden buldu; iz bunu ayırır.
export interface BaslatmaKarti { refakatPartisiId: number | null; gerekce: string | null; izinId?: number | null; sistemden?: boolean }
export interface BaslatmaOlayi { uretimEmriId: number; isEmriId: number; istasyonId: number; kisiId: number; kart?: BaslatmaKarti; an?: string }
// kartsiz (4706): malzemesi istasyonda görünmeyen iş kartsız başlatılıyor; geçip geçmeyeceği terminal kuralının etkisidir (emirBaslat).
export type BaslatmaDenetimi = { engel: string } | { uyari: string } | { kartsiz: string } | null;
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
export function baslatmaDenetimi(db: Db, olay: BaslatmaOlayi, gecis?: KuralGecisiDenetimi): Promise<DenetimSonucu> {
  return denetimKapsaminda(db, olay, () => denetle(db, olay, gecis));
}
interface DenetimSonucu { engel: string | null; kartsiz: string | null; uyarilar: string[] }
async function denetle(db: Db, olay: BaslatmaOlayi, gecis?: KuralGecisiDenetimi): Promise<DenetimSonucu> {
  const hazirlik = await hazirlikEngelBilgisi(db, olay);
  if (hazirlik !== null && elleKanalindaMi(db)) {
    // 4275: elle girişte hazırlık kendi kipiyle, çizim kendi ayarıyla geçilir (kullanıcı 08.12); Hazırlık'ta elle işaretlenen eksik
    // geçilmez.
    const engel = cakisma(hazirlik.metin);
    if (hazirlik.maddeler === null) throw engel;
    for (const m of hazirlik.maddeler) {
      const kod = m.madde === 'cizim' ? 'cizim' : 'hazirlik';
      await elleEngel(db, kod, m.madde === 'cnc' ? 'cnc-kurulumu' : 'hazirlik-maddesi', m.metin, engel, { hazirlikMaddesi: m.madde === 'cnc' ? null : m.madde });
    }
  } else if (hazirlik !== null) {
    if (hazirlik.gecilecekler === null || gecis === undefined) return { engel: hazirlik.metin, kartsiz: null, uyarilar: [] };
    for (const g of hazirlik.gecilecekler) {
      await gecis.engel(db, g.madde === 'cnc' ? 'cnc-kurulumu' : 'hazirlik-maddesi', g.metin, [], { etki: g.etki, ...(g.madde === 'cnc' ? {} : { hazirlikMaddesi: g.madde }) });
    }
  }
  const uyarilar: string[] = [];
  let kartsiz: string | null = null;
  for (const d of [...denetciler]) {
    const sonuc = await d(db, olay);
    if (sonuc === null) continue;
    if ('engel' in sonuc) return { engel: sonuc.engel, kartsiz: null, uyarilar };
    if ('kartsiz' in sonuc) kartsiz = sonuc.kartsiz;
    else uyarilar.push(sonuc.uyari);
  }
  // UE-B13 (3870): engel yoksa eksik uyaran hazırlık maddeleri en sona tek uyarı olarak eklenir.
  const hazirlikUyarisi = await hazirlikUyarilari(db, olay);
  if (hazirlikUyarisi !== null) uyarilar.push(hazirlikUyarisi);
  return { engel: null, kartsiz, uyarilar };
}
