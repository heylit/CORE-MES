import { useLayoutEffect, useRef } from 'react';

// Yapışık öğe kaydırma alanının iç boşluğunda durur, kenarında değil: başlığın üstünde ve çubuğun altında kalan şeritte satırlar
// görünürdü. Alanın boşluğu ekrana göre değişir (sayfa, pencere, modülün kendi alanı); ölçülüp kaba yazılır, kenara yapışma CSS'tedir.
function kenarPaylari(kap: HTMLElement): void {
  let alan: HTMLElement | null = kap;
  while (alan && !/auto|scroll|hidden/.test(getComputedStyle(alan).overflowY)) alan = alan.parentElement;
  const bicim = alan ? getComputedStyle(alan) : null;
  kap.style.setProperty('--tablo-ust-pay', bicim?.paddingTop || '0px');
  kap.style.setProperty('--tablo-alt-pay', bicim?.paddingBottom || '0px');
}

// Kayan tablonun yatay kaydırma çubuğu (4802). Tablo dikeyde sayfayla kaydığı için kabın kendi çubuğu tablonun sonundadır; uzun listede
// sağdaki sütunlara ulaşmak için sayfanın sonuna inmek gerekirdi. Bu çubuk görünen alanın altına yapışır, kapla iki yönlü eşleşir ve
// kabın çubuğunun yerine geçer. Çubuğu yer kaplamayan cihazda (dokunmatik) ve kendi içinde dikey kayan kapta (ekran `max-height` verdiyse)
// çizilmez; orada kabın çubuğu kalır.
export function TabloYanCubuk() {
  const yer = useRef<HTMLDivElement>(null);
  const cubuk = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const y = yer.current;
    // Kap, üst bileşenin ref'inden okunmaz: çocuğun etkisi koşarken o ref daha bağlanmamıştır.
    const k = y?.parentElement;
    const c = cubuk.current;
    const tablo = k?.querySelector<HTMLTableElement>(':scope > table');
    const ic = c?.firstElementChild;
    if (!k || !y || !c || !tablo || !(ic instanceof HTMLElement) || typeof ResizeObserver === 'undefined') return undefined;
    // Kaydırma payı bir tarafa yazılınca öteki tarafın olayı geri yazmasın: yazılan değerle gelen olay bir kez yutulur. Yoksa yumuşak
    // kaydırma yarıda kesilir, sürüklenen çubuk geri sıçrar.
    const yazilan = new Map<HTMLElement, number>();
    const esle = (kaynak: HTMLElement, hedef: HTMLElement) => {
      const beklenen = yazilan.get(kaynak);
      yazilan.delete(kaynak);
      if (beklenen !== undefined && Math.abs(kaynak.scrollLeft - beklenen) < 1) return;
      if (Math.abs(hedef.scrollLeft - kaynak.scrollLeft) < 1) return;
      hedef.scrollLeft = kaynak.scrollLeft;
      yazilan.set(hedef, hedef.scrollLeft);
    };
    // Yapışık son sütunun solunda daha sütun var mı: kenar ancak o zaman solar (kayan-tablo.css).
    const devamiVar = () => { k.toggleAttribute('data-devam', k.scrollLeft + k.clientWidth < k.scrollWidth - 1); };
    const kaptan = () => { esle(k, c); devamiVar(); };
    const cubuktan = () => { esle(c, k); };
    const olc = () => {
      kenarPaylari(k);
      devamiVar();
      const en = k.clientWidth;
      const tabloEni = tablo.offsetWidth;
      const kendiKayar = /auto|scroll/.test(getComputedStyle(k).overflowY);
      k.toggleAttribute('data-yan-cubuk', tabloEni > en + 1 && !kendiKayar);
      if (!k.hasAttribute('data-yan-cubuk')) return;
      y.style.width = `${String(tabloEni)}px`;
      c.style.width = `${String(en)}px`;
      ic.style.width = `${String(tabloEni)}px`;
      if (c.offsetHeight <= c.clientHeight) { k.removeAttribute('data-yan-cubuk'); return; }
      kaptan();
    };
    // Tek eksenli `clip`i bilmeyen tarayıcı (eski Chrome ve Edge, Safari, Firefox) onu `hidden`, `clip`i hiç bilmeyen `auto`
    // hesaplar: başlık orada sayfaya yapışamaz ve listeyle gider. O tarayıcıda kap kendi içinde kayar, başlık kabın üstünde kalır.
    if (getComputedStyle(k).overflowY === 'hidden' || globalThis.CSS?.supports?.('overflow-y', 'clip') === false) k.setAttribute('data-ic-kayar', '');
    const izleyen = new ResizeObserver(olc);
    izleyen.observe(k);
    izleyen.observe(tablo);
    k.addEventListener('scroll', kaptan, { passive: true });
    c.addEventListener('scroll', cubuktan, { passive: true });
    olc();
    return () => {
      izleyen.disconnect();
      k.removeEventListener('scroll', kaptan);
      c.removeEventListener('scroll', cubuktan);
      k.removeAttribute('data-yan-cubuk');
      k.removeAttribute('data-devam');
      k.removeAttribute('data-ic-kayar');
    };
  }, []);

  // Yer, tablonun genişliğindedir ve altta yapışır; çubuk onun içinde solda yapışır. Tek öğe iki yöne birden yapışamaz: kabın içerik
  // kutusu tablodan dar olduğu için yana kayınca çubuk da giderdi.
  return (
    <div ref={yer} className="tc-tablo-yan-cubuk" aria-hidden="true">
      <div ref={cubuk} tabIndex={-1}><div /></div>
    </div>
  );
}
