import { useCallback, useLayoutEffect, useMemo, useSyncExternalStore, type RefObject } from 'react';
import { DosyaHatasi } from '../../veri/dosya-aktarimi.ts';
import { FOTO_TURLERI } from '../../veri/foto-hazirla.ts';
import { abone, oku, yaz } from '../../veri/tercih-deposu.ts';
import { useBaskaPencere } from './baska-pencere.ts';

// Tarayıcı üstte duran pencereyi saydam yapamaz. Cam görünümü, kişinin seçtiği masaüstü resminin pencerenin durduğu yere denk gelen
// parçası çizilerek verilir; arkadaki program görünmez, yine resim görünür.
export interface MasaustuResmi { adres: string; en: number; boy: number }
export interface CamAyari {
  // Yüzde; 0 düz zemin.
  saydam: number;
  // null: resim seçilmedi, programın kendi renk geçişi durur.
  resim: MasaustuResmi | null;
}
export const VARSAYILAN_CAM: CamAyari = { saydam: 70, resim: null };
// Bulanık olduğu için küçüğü yeter; tarayıcı deposunda az yer tutar.
const RESIM_KENARI = 640;
const BULANIKLIK = 6;
const RESIM_NITELIGI = 0.7;
const EN_COK_BAYT = 30 * 1024 * 1024;
const KALACAK_YER = 50_000;
const camAnahtari = (kisiId: number) => `tmi-widget-cam-${String(kisiId)}`;

const olcuMu = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;
export function camiCoz(ham: string | null): CamAyari {
  let d: unknown = null;
  try { d = ham === null ? null : JSON.parse(ham); } catch { /* bozuk kayıt: başlangıç değeri */ }
  if (typeof d !== 'object' || d === null) return VARSAYILAN_CAM;
  const { saydam, resim } = d as { saydam?: unknown; resim?: { adres?: unknown; en?: unknown; boy?: unknown } | null };
  return {
    saydam: typeof saydam === 'number' && Number.isFinite(saydam) ? Math.max(0, Math.min(100, saydam)) : VARSAYILAN_CAM.saydam,
    resim: resim !== null && typeof resim === 'object' && typeof resim.adres === 'string' && /^data:image\/jpeg;base64,[\w+/=]+$/.test(resim.adres) && olcuMu(resim.en) && olcuMu(resim.boy)
      ? { adres: resim.adres, en: resim.en, boy: resim.boy } : null,
  };
}

// degistir false döner: tarayıcının deposu dolu ya da kapalı, eski ayar durur.
export function useCamAyari(kisiId: number): [CamAyari, (degisen: Partial<CamAyari>) => boolean] {
  const anahtar = camAnahtari(kisiId);
  const ham = useSyncExternalStore(abone, () => oku(anahtar));
  const ayar = useMemo(() => camiCoz(ham), [ham]);
  useBaskaPencere(anahtar);
  const degistir = useCallback((degisen: Partial<CamAyari>) => {
    const eski = oku(anahtar);
    const yeni = JSON.stringify({ ...camiCoz(eski), ...degisen });
    yaz(anahtar, yeni);
    // Resim depoyu ağzına kadar doldurursa öteki tercihler yazılamaz: yanında yer kaldığı da denenir.
    const deneme = `${anahtar}-deneme`;
    let sigdi = false;
    try {
      if (degisen.resim) localStorage.setItem(deneme, 'x'.repeat(KALACAK_YER));
      sigdi = localStorage.getItem(anahtar) === yeni;
    } catch { /* dolu ya da kapalı */ }
    try { localStorage.removeItem(deneme); } catch { /* depolama kapalı */ }
    if (!sigdi) yaz(anahtar, eski);
    return sigdi;
  }, [anahtar]);
  return [ayar, degistir];
}

// Resim bu bilgisayardan çıkmaz: tarayıcıda küçültülür ve orada kalır.
export async function masaustuResmiHazirla(dosya: Blob): Promise<MasaustuResmi> {
  if (!(FOTO_TURLERI as readonly string[]).includes(dosya.type)) throw new DosyaHatasi('Yalnız PNG, JPEG ya da WEBP resim seçilir.');
  if (dosya.size > EN_COK_BAYT) throw new DosyaHatasi("Resim 30 MB'tan büyük. Daha küçük bir resim seçin.");
  let asil: ImageBitmap;
  try { asil = await createImageBitmap(dosya, { imageOrientation: 'from-image' }); } catch { throw new DosyaHatasi('Resim açılamadı; dosya bozuk olabilir.'); }
  const oran = Math.min(1, RESIM_KENARI / Math.max(asil.width, asil.height));
  const tuval = document.createElement('canvas');
  const [en, boy] = [Math.max(1, Math.round(asil.width * oran)), Math.max(1, Math.round(asil.height * oran))];
  [tuval.width, tuval.height] = [en, boy];
  const ciz = tuval.getContext('2d');
  if (ciz === null) throw new DosyaHatasi('Bu tarayıcı resmi hazırlayamadı.');
  // Bulanıklık bir kez, burada verilir: pencere her taşındığında yeniden hesaplanmaz. Resim kenardan taşırılır ki kenarı solmasın.
  const tasma = 3 * BULANIKLIK;
  ciz.filter = `blur(${String(BULANIKLIK)}px)`;
  ciz.drawImage(asil, -tasma, -tasma, en + 2 * tasma, boy + 2 * tasma);
  asil.close();
  return { adres: tuval.toDataURL('image/jpeg', RESIM_NITELIGI), en, boy };
}

interface Kutu { x: number; y: number }
export interface PencereYeri extends Kutu { ekranEn: number; ekranBoy: number }

// İçeriğin sol üst köşesi, bulunduğu ekrana göre: her ekran resmin tamamını gösterir. Görev çubuğu altta varsayılır. Başlık çubuğu üsttedir;
// yan ve alt kenarlar eşittir.
export function pencereYeri(p: Window): PencereYeri {
  const { availLeft = 0, availTop = 0, width, height } = p.screen as Screen & { availLeft?: number; availTop?: number };
  const kenar = Math.max(0, (p.outerWidth - p.innerWidth) / 2);
  const ust = Math.max(0, p.outerHeight - p.innerHeight - kenar);
  return { x: p.screenX + kenar - availLeft, y: p.screenY + ust - availTop, ekranEn: width, ekranBoy: height };
}

// Windows'un "Doldur" yerleşimi: resim ekranı örter, taşanı ortadan kırpılır.
export function camYerlesimi(resim: Pick<MasaustuResmi, 'en' | 'boy'>, yer: PencereYeri): { en: number; boy: number; sol: number; ust: number } {
  const olcek = Math.max(yer.ekranEn / resim.en, yer.ekranBoy / resim.boy);
  const [en, boy] = [resim.en * olcek, resim.boy * olcek];
  return { en, boy, sol: (yer.ekranEn - en) / 2 - yer.x, ust: (yer.ekranBoy - boy) / 2 - yer.y };
}

const YER_BAKMA_MS = 200;
// Pencere taşınırken her karede, dururken seyrek bakılır: tarayıcı taşınmayı haber vermez.
const DURDU_KARE = 30;

export function useCam(pencere: Window, katman: RefObject<HTMLElement | null>, { resim, saydam }: CamAyari): void {
  useLayoutEffect(() => {
    const k = katman.current;
    if (k === null) return undefined;
    k.style.setProperty('--tc-wg-ms-saydam', String(saydam / 100));
    k.toggleAttribute('data-resimli', resim !== null);
    k.style.backgroundImage = resim === null ? '' : `url("${resim.adres}")`;
    if (resim === null || saydam === 0) return undefined;
    let son = '';
    let kare = 0;
    let duran = 0;
    const ciz = (): boolean => {
      const { en, boy, sol, ust } = camYerlesimi(resim, pencereYeri(pencere));
      const yeni = [en, boy, sol, ust].map(Math.round).join();
      if (yeni === son) return false;
      son = yeni;
      k.style.backgroundSize = `${String(en)}px ${String(boy)}px`;
      k.style.backgroundPosition = `${String(sol)}px ${String(ust)}px`;
      return true;
    };
    const izle = () => {
      duran = ciz() ? 0 : duran + 1;
      kare = duran < DURDU_KARE ? pencere.requestAnimationFrame(izle) : 0;
    };
    const bak = () => { if (kare === 0 && ciz()) { duran = 0; kare = pencere.requestAnimationFrame(izle); } };
    ciz();
    const zaman = pencere.setInterval(bak, YER_BAKMA_MS);
    pencere.addEventListener('resize', bak);
    return () => { pencere.clearInterval(zaman); pencere.cancelAnimationFrame(kare); pencere.removeEventListener('resize', bak); };
  }, [pencere, katman, resim, saydam]);
}
