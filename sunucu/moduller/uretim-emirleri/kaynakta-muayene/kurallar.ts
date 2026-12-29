import type { TamMuayeneTanimi } from '#paylasilan/kaynakta-muayene.ts';
import { muayeneBekleyenAsimi, muayeneBekleyenDegisti } from '../kurallar.ts';

export const MUAYENE_ADIMI_DEGIL = 'Bu adım kaynağında muayene adımı değil.';
export const KARAR_YERI_YOK = 'Muayene bitmiş; yeni karar yazılmaz.';
export const KURULUS_YOK = 'Kuruluşu yazın.';
export const TARIH_ILERI = 'Muayene tarihi gelecekte olamaz.';
export const RET_NEDENI_YOK = 'Ret nedenini seçin.';
export const KARAR_YOK = 'Karar bulunamadı.';
export const KARAR_GERI_ALINMIS = 'Bu karar geri alınmış.';
export const RANDEVU_DEGISTI = 'Randevu bu arada değişti; pencereyi kapatıp yeniden açın.';
export const RANDEVU_GECMISTE = 'Randevu geçmişte olamaz.';
export const RANDEVU_EMIR_IPTAL = 'Emir iptal edildi.';
export const RANDEVU_IS_KATILDI = 'İş başka partiye katıldı.';
export const RANDEVU_YOK = 'Açık randevu yok.';
export const BELGE_KARARLI = 'Kararı verilmiş muayenenin belgesi kaldırılamaz; yanına yenisi eklenir.';
export const BELGE_KARARI_YOK = 'Belge yalnız yazılacak karara ya da yazılmış bir karara eklenir.';
export const GERI_EMIR_BITTI = 'Emir bitmiş; muayene kararı geri alınamaz.';
export const geriSonrakiBasladi = (opNo: number): string => `OP ${String(opNo)} başladı ya da parçası gönderildi; muayene kararı geri alınamaz.`;
export const FASON_YOK = 'Muayenenin fason adımı bulunamadı.';
export const GERI_PARCA_DONDU = 'Kararı verilen parça firmadan döndü; muayene kararı geri alınamaz.';
export const GERI_UYGUNSUZLUK = 'Ret edilen parçanın uygunsuzluğu karara bağlandı; muayene kararı geri alınamaz.';
export const ESKI_UCTAN_DEGIL = 'Bu muayenenin kararı randevu ve belgesiyle birlikte Kaynağında muayene penceresinden verilir.';
export const gidisKararAltinda = (opNo: number): string => `OP ${String(opNo)} kaynağında muayenede bu parçanın kararı verildi; gidiş kararı verilen adedin altına düşürülemez.`;
export const eksikBelgeMetni = (eksik: readonly string[]): string => `İstenen belge yüklenmeden kabul yazılmaz. Eksik: ${eksik.join(', ')}.`;

export interface KararSorusu {
  tanim: TamMuayeneTanimi; bekleyen: number; siradaki: number; yuklenen: readonly (string | null)[]; bugun: string;
  g: { bekleyen: number; kararNo: number; kabul: number; red: number; kurulus: string | null; muayeneTarihi: string; hurdaNedeniKodu?: string | null | undefined };
}
export type KararIhlali = { metin: string; alan: string | null };
// Kabul, o kararın kendi belgesini ister; hepsi ret olan kararda belge aranmaz.
export function kararIhlali({ tanim, bekleyen, siradaki, yuklenen, bugun, g }: KararSorusu): KararIhlali | null {
  if (g.bekleyen !== bekleyen || g.kararNo !== siradaki) return { metin: muayeneBekleyenDegisti(bekleyen), alan: null };
  if (g.kabul + g.red > bekleyen) return { metin: muayeneBekleyenAsimi(bekleyen), alan: 'kabul' };
  if (tanim.yapan !== 'kalite' && g.kurulus === null) return { metin: KURULUS_YOK, alan: 'kurulus' };
  if (g.muayeneTarihi > bugun) return { metin: TARIH_ILERI, alan: 'muayeneTarihi' };
  if (g.red > 0 && !g.hurdaNedeniKodu) return { metin: RET_NEDENI_YOK, alan: 'hurdaNedeniKodu' };
  const eksik = g.kabul > 0 ? tanim.belgeler.filter((b) => !yuklenen.includes(b)) : [];
  return eksik.length > 0 ? { metin: eksikBelgeMetni(eksik), alan: null } : null;
}

// Firmadaki parçanın muayene hesabı: olaylar zaman sırasıyla yürütülür. bekleyen: muayene edilmemiş; onayli: kabul edilmiş, dönebilir; ret: ret
// edilmiş, firmada duran. Toplamlardan hesaplanmaz: hasar muayeneden önce de sonra da olabilir ve sırası toplamda görünmez.
export type MuayeneOlayi =
  | { tur: 'gidis'; zaman: string; adet: number }
  | { tur: 'karar'; zaman: string; saglam: number; red: number }
  // Firmada duran retin uygunsuzluğu kapandı: kabul edildi ya da yeniden işlendi, yeniden muayene edilir.
  | { tur: 'kabul' | 'yeniden'; zaman: string; adet: number }
  // ret: dönenin içindeki ret adedi; bilinmiyorsa null.
  | { tur: 'donus'; zaman: string; adet: number; ret: number | null; hasar: number };
// eksik: gidiş düzeltildiği için karşılığı firmada kalmayan karar adedi.
export interface MuayeneHesabi { bekleyen: number; onayli: number; ret: number; eksik: number }
const OLAY_SIRASI = { gidis: 0, karar: 1, kabul: 2, yeniden: 2, donus: 3 } as const;
// tanimli: ret ayrı döner, hasar yalnız firmada bozulandır ve kabul edilenden düşer. Tanımsız (eski düzen) adımda ret de hasarlı yazılır,
// bu yüzden hasar önce retten düşer.
export function muayeneHesabi(olaylar: readonly MuayeneOlayi[], tanimli: boolean): MuayeneHesabi {
  const h = { bekleyen: 0, onayli: 0, ret: 0 };
  const al = (alan: keyof typeof h, istenen: number): number => {
    const n = Math.min(Math.max(0, h[alan]), istenen);
    h[alan] -= n;
    return istenen - n;
  };
  for (const o of [...olaylar].sort((a, b) => a.zaman.localeCompare(b.zaman) || OLAY_SIRASI[a.tur] - OLAY_SIRASI[b.tur])) {
    if (o.tur === 'gidis') h.bekleyen += o.adet;
    else if (o.tur === 'karar') { h.bekleyen -= o.saglam + o.red; h.onayli += o.saglam; h.ret += o.red; }
    else if (o.tur !== 'donus') { h.ret -= o.adet; h[o.tur === 'kabul' ? 'onayli' : 'bekleyen'] += o.adet; }
    else {
      // Bilinen ret retten, kalanı kabul edilenden, o yetmezse retten düşer; karardan önceki saatle yazılmış dönüşü sonraki karar kapatır.
      h.ret -= o.ret ?? 0;
      const artan = al('onayli', o.adet - (o.ret ?? 0));
      h.onayli -= o.ret === null ? al('ret', artan) : artan;
      let hasar = o.hasar;
      for (const alan of tanimli ? ['onayli', 'bekleyen', 'ret'] as const : ['ret', 'bekleyen', 'onayli'] as const) hasar = al(alan, hasar);
      h.bekleyen -= hasar;
    }
    // Saati karardan önce yazılmış hasar bekleyenden düşmüştür; karar onu asıl yerinden düşürür, yoksa sonra giden parça eksik beklerdi. Gidişin
    // düzeltilmesinden doğan eksi durur: verilmiş karar yeniden gönderilenin yerine sayılır.
    if (o.tur === 'karar' && h.bekleyen < 0) {
      let eksi = -h.bekleyen;
      for (const alan of tanimli ? ['onayli', 'ret'] as const : ['ret', 'onayli'] as const) eksi = al(alan, eksi);
      h.bekleyen = -eksi;
    }
  }
  return { bekleyen: Math.max(0, h.bekleyen), onayli: h.onayli, ret: h.ret, eksik: Math.max(0, -h.bekleyen) };
}

export const RET_AYRILMAZ = 'Bu fason işinde ret adedi ayrı girilmez.';
export const donusuMuayeneBekler = (onayli: number, bekleyen: number, ret = 0): string => (onayli + ret === 0
  ? `Parça kaynağında muayene bekliyor (${String(bekleyen)} adet); karar yazılmadan dönüşü girilemez.`
  : `Kaynağında muayeneden geçen ${String(onayli)}${ret === 0 ? '' : `, ret edilen ${String(ret)}`} adet dönebilir; ${String(bekleyen)} adet karar bekliyor.`);
export const donenRetAsimi = (ret: number): string => (ret === 0 ? 'Firmada ret edilmiş parça yok.' : `Firmada ret edilmiş ${String(ret)} parça var; ret adedi bunu aşamaz.`);
export const donenKabulAsimi = (onayli: number, ret: number): string => `Firmada kabul edilmiş ${String(onayli)}, ret edilmiş ${String(ret)} parça var; dönen adet bunları aşıyor.`;
// adet: dönenin tamamı. Ret verilmediyse kabul edilenden artanı rettir.
export function donusunReti(h: MuayeneHesabi, adet: number, verilen: number | undefined): { ret: number } | { ihlal: string } {
  const [onayli, firmadakiRet] = [Math.max(0, h.onayli), Math.max(0, h.ret)];
  const ret = verilen ?? Math.min(firmadakiRet, Math.max(0, adet - onayli));
  if (ret > firmadakiRet) return { ihlal: donenRetAsimi(firmadakiRet) };
  if (adet - ret > onayli) return { ihlal: h.bekleyen > 0 ? donusuMuayeneBekler(onayli, h.bekleyen, firmadakiRet) : donenKabulAsimi(onayli, firmadakiRet) };
  return { ret };
}
