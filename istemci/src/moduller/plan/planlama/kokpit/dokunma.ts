import { useEffect, type RefObject } from 'react';

// 5518: tablette parmakla sürükleme. Tarayıcının sürükle-bırakı parmakta güvenilir değildir (sayfayı kaydırır, dokunuşu keser): parmağın yolu
// aynı olaylarla (dragstart, dragover, drop, dragend) oynatılır; liste ve kanban fareyle parmağı tek kuralla işler. Tutamakta touch-action: none
// baştan durur; dokunuş başladıktan sonra eklenen işe yaramaz.
const ESIK = 6, KENAR = 48, HIZ = 14;
let parmakSuruyor = false;
export const parmakta = (): boolean => parmakSuruyor;

// Dokunuşu bırakan her şey: ikinci parmak, tarayıcının kesmesi, ekran dönmesi, sayfadan ayrılma, Esc.
export function dokunmaIptali(kimlik: number, iptal: () => void): () => void {
  const ikinci = (ev: PointerEvent): void => { if (ev.pointerId !== kimlik) iptal(); };
  const kesildi = (ev: PointerEvent): void => { if (ev.pointerId === kimlik) iptal(); };
  const tus = (ev: KeyboardEvent): void => { if (ev.key === 'Escape') iptal(); };
  document.addEventListener('pointerdown', ikinci, true); document.addEventListener('pointercancel', kesildi, true); document.addEventListener('visibilitychange', iptal);
  document.addEventListener('keydown', tus, true); window.addEventListener('orientationchange', iptal); window.addEventListener('blur', iptal);
  return () => {
    document.removeEventListener('pointerdown', ikinci, true); document.removeEventListener('pointercancel', kesildi, true); document.removeEventListener('visibilitychange', iptal);
    document.removeEventListener('keydown', tus, true); window.removeEventListener('orientationchange', iptal); window.removeEventListener('blur', iptal);
  };
}

export const kenarHizi = (yer: number, bas: number, son: number): number => {
  const pay = Math.min(KENAR, (son - bas) / 4);
  const uzak = yer < bas + pay ? yer - bas - pay : yer > son - pay ? yer - son + pay : 0;
  return Math.round(Math.max(-1, Math.min(1, uzak / pay)) * HIZ);
};
// Parmak kenardayken altındaki kap kayar; o kap sona geldiyse onu saran kap. Kaydıysa true.
export function kenardaKaydir(x: number, y: number): boolean {
  let kaydi = false;
  for (const eksen of ['x', 'y'] as const) {
    for (let el = document.elementFromPoint(x, y); el !== null; el = el.parentElement) {
      const kok = el === document.scrollingElement, bicim = getComputedStyle(el)[eksen === 'x' ? 'overflowX' : 'overflowY'];
      if (!kok && bicim !== 'auto' && bicim !== 'scroll') continue;
      const r = el.getBoundingClientRect(), ust = eksen === 'x' ? window.innerWidth : window.innerHeight;
      const [bas, son] = kok ? [0, ust] : eksen === 'x' ? [Math.max(0, r.left), Math.min(ust, r.right)] : [Math.max(0, r.top), Math.min(ust, r.bottom)];
      const hiz = kenarHizi(eksen === 'x' ? x : y, bas, son), once = eksen === 'x' ? el.scrollLeft : el.scrollTop;
      if (hiz === 0) continue;
      if (eksen === 'x') el.scrollLeft += hiz; else el.scrollTop += hiz;
      if ((eksen === 'x' ? el.scrollLeft : el.scrollTop) !== once) { kaydi = true; break; }
    }
  }
  return kaydi;
}
// Sürükleme sürdükçe kenarda kaydırır; parmak dursa da altından geçen hedef yenilenir.
export function kenarDongusu(yer: () => { x: number; y: number }, yenile: () => void): () => void {
  let kare = requestAnimationFrame(function don() { const p = yer(); if (kenardaKaydir(p.x, p.y)) yenile(); kare = requestAnimationFrame(don); });
  return () => { cancelAnimationFrame(kare); };
}

const olay = (tur: string, hedef: Element, x: number, y: number, veri: DataTransfer): boolean => {
  const ev = new DragEvent(tur, { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, dataTransfer: veri });
  hedef.dispatchEvent(ev);
  return ev.defaultPrevented;
};
// kok: içindeki .tc-pyq-ps-tut tutamakları parmakla sürüklenir. kok dışına bırakılan taşınmaz.
export function useParmaklaSurukle(kok: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    let bitir: ((birak: boolean) => void) | null = null;
    const bas = (ev: PointerEvent): void => {
      const tutamak = ev.target instanceof Element ? ev.target.closest('.tc-pyq-ps-tut') : null;
      if (ev.pointerType !== 'touch' || bitir !== null || tutamak === null || kok.current?.contains(tutamak) !== true) return;
      const kimlik = ev.pointerId, bas0 = { x: ev.clientX, y: ev.clientY }, veri = new DataTransfer();
      let yer = bas0, hedef: Element | null = null, durdur: (() => void) | null = null;
      const uzerinde = (): void => {
        const alt = document.elementFromPoint(yer.x, yer.y), icinde = alt !== null && kok.current?.contains(alt) === true;
        hedef = icinde && olay('dragover', alt, yer.x, yer.y, veri) ? alt : null;
      };
      const oyna = (o: PointerEvent): void => {
        if (o.pointerId !== kimlik) return;
        yer = { x: o.clientX, y: o.clientY };
        if (durdur === null) {
          if (Math.hypot(yer.x - bas0.x, yer.y - bas0.y) < ESIK) return;
          parmakSuruyor = true;
          olay('dragstart', tutamak, bas0.x, bas0.y, veri);
          durdur = kenarDongusu(() => yer, uzerinde);
          return;
        }
        uzerinde();
      };
      // Parmak son hareketten sonra ilerlemiş olabilir: bırakma yeri kalktığı noktadır.
      const kaldir = (o: PointerEvent): void => { if (o.pointerId !== kimlik) return; if (durdur !== null) oyna(o); bitir?.(true); };
      const birakIptal = dokunmaIptali(kimlik, () => { bitir?.(false); });
      document.addEventListener('pointermove', oyna); document.addEventListener('pointerup', kaldir);
      bitir = (birak) => {
        bitir = null; birakIptal();
        document.removeEventListener('pointermove', oyna); document.removeEventListener('pointerup', kaldir);
        if (durdur === null) return;
        durdur();
        if (birak && hedef?.isConnected) olay('drop', hedef, yer.x, yer.y, veri);
        olay('dragend', tutamak.isConnected ? tutamak : kok.current ?? tutamak, yer.x, yer.y, veri);
        parmakSuruyor = false;
      };
    };
    // Uzun basınca tarayıcının kendi sürüklemesi ve sağ tık menüsü araya girmesin.
    const kendi = (ev: Event): void => { if (bitir !== null && ev.isTrusted) { ev.preventDefault(); ev.stopPropagation(); } };
    document.addEventListener('pointerdown', bas); document.addEventListener('dragstart', kendi, true); document.addEventListener('contextmenu', kendi, true);
    return () => {
      bitir?.(false);
      document.removeEventListener('pointerdown', bas); document.removeEventListener('dragstart', kendi, true); document.removeEventListener('contextmenu', kendi, true);
    };
  }, [kok]);
}
