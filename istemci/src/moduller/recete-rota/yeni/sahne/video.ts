import type { TalimatMedyasi } from '#paylasilan/sozlesme/rota.ts';
import { AZAMI_ADIM_MEDYASI, type AdimTaslagi } from '../sartnameler/kurallar.ts';

// Adım videosu (3209 a): sahne tarayıcıda bir tur oynatılıp MP4 kaydedilir ve stüdyodaki taslağın o adımına video medyası olarak eklenir.
// Sunucu talimat videosunu yalnız MP4 olarak kabul eder; tarayıcı MP4 kaydedemiyorsa düğme nedeniyle kapalıdır (WebM yüklenmez).

export const VIDEO_TURU = 'video/mp4';
export const VIDEO_KARE = 30;

export function videoDesteklenirMi(): boolean {
  return typeof MediaRecorder !== 'undefined' && typeof HTMLCanvasElement.prototype.captureStream === 'function' && MediaRecorder.isTypeSupported(VIDEO_TURU);
}

export function tuvalKaydet(tuval: HTMLCanvasElement, sureMs: number): Promise<Blob> {
  return new Promise((coz, reddet) => {
    const akis = tuval.captureStream(VIDEO_KARE);
    const kayit = new MediaRecorder(akis, { mimeType: VIDEO_TURU });
    const parcalar: Blob[] = [];
    kayit.ondataavailable = (o) => { if (o.data.size > 0) parcalar.push(o.data); };
    kayit.onerror = () => { akis.getTracks().forEach((t) => { t.stop(); }); reddet(new Error('Video kaydı durdu.')); };
    kayit.onstop = () => { akis.getTracks().forEach((t) => { t.stop(); }); coz(new Blob(parcalar, { type: VIDEO_TURU })); };
    kayit.start();
    setTimeout(() => { if (kayit.state !== 'inactive') kayit.stop(); }, sureMs);
  });
}

// 3846 1b: sahneden alınan resim ve video stüdyonun taslak adımına eklenir; "Taslağı kaydet" ile metin ve sahneyle birlikte gider.
// Adım başına medya sınırı talimat düzenleyicisiyle aynıdır; aynı dosya ikinci kez eklenmez.
export function medyaEkle(adimlar: readonly AdimTaslagi[], adimNo: number, medya: TalimatMedyasi): AdimTaslagi[] | { hata: string } {
  const hedef = adimlar[adimNo];
  if (hedef === undefined) return { hata: 'Adım talimatta bulunamadı.' };
  if (hedef.medya.some((m) => m.ozet === medya.ozet)) return [...adimlar];
  if (hedef.medya.length >= AZAMI_ADIM_MEDYASI) return { hata: `Bu adımda en çok ${String(AZAMI_ADIM_MEDYASI)} resim ya da video olur; birini Metin ve kontrol sekmesinden kaldırın.` };
  return adimlar.map((a, i) => (i === adimNo ? { ...a, medya: [...a.medya, medya] } : a));
}

// 3846: sahnenin o anki görüntüsü (patlatma ve açı dahil) PNG olarak.
export function tuvalResmi(tuval: HTMLCanvasElement): Promise<Blob> {
  return new Promise((coz, reddet) => {
    tuval.toBlob((b) => { if (b) coz(b); else reddet(new Error('Sahnenin resmi alınamadı.')); }, 'image/png');
  });
}
