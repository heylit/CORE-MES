import { useEffect, type RefObject } from 'react';

const PAY = 24;
// Bu aralıkta sipariş paneli sağ altta tahtanın üstünde durur (kokpit.css); genişte kendi sütunundadır, telefonda alttan açılan sayfadır.
const ARALIK = '(min-width: 768px) and (max-width: 1099px)';

// Dolu tahtada panel, altta duran taşıma şeridinin düğmelerini örterdi: altına sığmıyorsa şeridin üstüne çıkar. Panel ve şerit Kokpit'in
// çizimiyle değişir, bu yüzden her çizimde bakılır.
export function useSeritUstu(kok: RefObject<HTMLElement>, acik: boolean): void {
  useEffect(() => {
    const el = kok.current, serit = el?.querySelector<HTMLElement>('[data-ps-serit="tasima"]');
    if (!acik || !el || !serit || typeof window.matchMedia !== 'function' || !window.matchMedia(ARALIK).matches) return undefined;
    let kare = 0;
    const olc = (): void => {
      const s = serit.getBoundingClientRect(), panel = el.querySelector<HTMLElement>('.tc-pyq-ayrinti')?.offsetHeight ?? 0;
      const sigar = window.innerHeight - s.bottom >= panel + PAY;
      el.style.setProperty('--serit-ustu', sigar ? '0px' : `${String(Math.max(0, Math.ceil(window.innerHeight - s.top)))}px`);
    };
    const iste = (): void => { cancelAnimationFrame(kare); kare = requestAnimationFrame(olc); };
    olc();
    const izleyen = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(iste);
    izleyen?.observe(serit);
    window.addEventListener('scroll', iste, { capture: true, passive: true }); window.addEventListener('resize', iste);
    return () => {
      cancelAnimationFrame(kare); izleyen?.disconnect(); el.style.removeProperty('--serit-ustu');
      window.removeEventListener('scroll', iste, { capture: true }); window.removeEventListener('resize', iste);
    };
  });
}

// Bırakıldığı yerde kalmayan iş görünümün dışına düşerse tahta ona kayar; görünüyorsa ya da kişi başka iş sürüklüyorsa kıpırdamaz.
export function tasinanaKay(cubuk: HTMLElement): void {
  const tahta = cubuk.closest<HTMLElement>('.tc-pyq-tahta');
  if (!tahta || typeof tahta.scrollBy !== 'function' || tahta.querySelector('.tc-pyq-hayalet') !== null) return;
  const t = tahta.getBoundingClientRect(), b = cubuk.getBoundingClientRect(), sol = t.left + (tahta.querySelector<HTMLElement>('.tc-pyq-bas')?.offsetWidth ?? 0);
  if (b.right > sol + PAY && b.left < t.right - PAY) return;
  tahta.scrollBy({ left: b.left - sol - PAY, behavior: 'smooth' });
}
