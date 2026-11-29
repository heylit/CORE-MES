import type { TalimatMedyasi } from '#paylasilan/sozlesme/rota.ts';
import { AZAMI_ADIM_MEDYASI, type AdimTaslagi } from '../sartnameler/kurallar.ts';
import { StudyoHatasi } from './kurallar.ts';
import { isaretleriCiz, type Gorunus } from './resim-tuval.ts';
import { gorunenIsaretler, kayitBoyutu, type KesDurumu } from './video-kes.ts';

// Adım videosu (3209 a): sahne tarayıcıda bir tur oynatılıp MP4 kaydedilir ve stüdyodaki taslağın o adımına video medyası olarak eklenir.
// Sunucu talimat videosunu yalnız MP4 olarak kabul eder; tarayıcı MP4 kaydedemiyorsa düğme nedeniyle kapalıdır (WebM yüklenmez).

export const VIDEO_TURU = 'video/mp4';
export const VIDEO_KARE = 30;

// H.264 tercih edilir: MP4 içinde VP9 (Chrome'un varsayılanı) bazı oynatıcılarda açılmayabilir (Arayüz bakışında görüldü).
const AVC_TURLERI = ['video/mp4;codecs=avc1.42E01E', 'video/mp4;codecs=avc1'] as const;
const kayitTuru = (): string => AVC_TURLERI.find((t) => MediaRecorder.isTypeSupported(t)) ?? VIDEO_TURU;

export function videoDesteklenirMi(): boolean {
  return typeof MediaRecorder !== 'undefined' && typeof HTMLCanvasElement.prototype.captureStream === 'function' && MediaRecorder.isTypeSupported(VIDEO_TURU);
}

export function tuvalKaydet(tuval: HTMLCanvasElement, sureMs: number): Promise<Blob> {
  return new Promise((coz, reddet) => {
    const akis = tuval.captureStream(VIDEO_KARE);
    const kayit = new MediaRecorder(akis, { mimeType: kayitTuru() });
    const parcalar: Blob[] = [];
    kayit.ondataavailable = (o) => { if (o.data.size > 0) parcalar.push(o.data); };
    kayit.onerror = () => { akis.getTracks().forEach((t) => { t.stop(); }); reddet(new StudyoHatasi('Video kaydı durdu.')); };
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

// 3846 dilim 3: video kopyası. Kesilen aralık sessiz oynatılır, her kare işaretleriyle tuvale çizilir ve tuval MP4 kaydedilir.
// Kayıt gerçek zamanlıdır (süre kesilen bölüm kadar); ses kopyaya girmez. İptal edilirse sonuç reddedilir.
export function videoBilgisi(adres: string): Promise<{ sure: number; en: number; boy: number }> {
  return new Promise((coz, reddet) => {
    const v = document.createElement('video');
    v.preload = 'metadata';
    v.onloadedmetadata = () => { coz({ sure: v.duration, en: v.videoWidth, boy: v.videoHeight }); };
    v.onerror = () => { reddet(new StudyoHatasi('Video açılamadı; MP4 seçin.')); };
    v.src = adres;
  });
}

export interface KesimKaydi { iptal: () => void; sonuc: Promise<Blob> }

function bekle(video: HTMLVideoElement, olay: 'seeked'): Promise<void> {
  return new Promise((coz) => { video.addEventListener(olay, () => { coz(); }, { once: true }); });
}

export function kesimiKaydet(video: HTMLVideoElement, d: KesDurumu, g: Gorunus, ilerleme: (gecen: number) => void): KesimKaydi {
  let iptalEdildi = false;
  let durdur: (() => void) | null = null;
  const sonuc = (async () => {
    const vEn = video.videoWidth;
    const vBoy = video.videoHeight;
    const boyut = kayitBoyutu(vEn, vBoy);
    const tuval = document.createElement('canvas');
    tuval.width = boyut.en;
    tuval.height = boyut.boy;
    const c = tuval.getContext('2d');
    if (!c) throw new StudyoHatasi('Video kopyası hazırlanamadı.');
    video.pause();
    video.muted = true;
    video.currentTime = d.bas;
    await bekle(video, 'seeked');
    if (iptalEdildi) throw new StudyoHatasi('Kopya iptal edildi.');
    const akis = tuval.captureStream(VIDEO_KARE);
    const kayit = new MediaRecorder(akis, { mimeType: kayitTuru() });
    const parcalar: Blob[] = [];
    kayit.ondataavailable = (o) => { if (o.data.size > 0) parcalar.push(o.data); };
    const bitti = new Promise<Blob>((coz, reddet) => {
      kayit.onstop = () => {
        akis.getTracks().forEach((t) => { t.stop(); });
        if (iptalEdildi) reddet(new StudyoHatasi('Kopya iptal edildi.')); else coz(new Blob(parcalar, { type: VIDEO_TURU }));
      };
      kayit.onerror = () => { akis.getTracks().forEach((t) => { t.stop(); }); reddet(new StudyoHatasi('Video kaydı durdu.')); };
    });
    const olcek = boyut.en / Math.max(vEn, 1);
    let istek = 0;
    durdur = () => { cancelAnimationFrame(istek); video.pause(); if (kayit.state !== 'inactive') kayit.stop(); };
    const kare = () => {
      c.setTransform(olcek, 0, 0, olcek, 0, 0);
      c.drawImage(video, 0, 0);
      isaretleriCiz(c, gorunenIsaretler(d.isaretler, video.currentTime), { en: vEn, boy: vBoy }, g);
      ilerleme(Math.max(0, video.currentTime - d.bas));
      if (video.currentTime >= d.son || video.ended) { durdur?.(); return; }
      istek = requestAnimationFrame(kare);
    };
    kayit.start();
    await video.play();
    istek = requestAnimationFrame(kare);
    return bitti;
  })();
  return { iptal: () => { iptalEdildi = true; durdur?.(); }, sonuc };
}
