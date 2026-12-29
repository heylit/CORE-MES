const YERLESME_MS = 600;

// Hedefi görünür yere getirir. Dar ekranda tablo ilk çizimden sonra kart düzenine geçip uzar; içindekiler kayınca hedef kısa bir süre
// yeniden bulunur. Dönen işlev izlemeyi bırakır.
export function yerineIn(hedef: Element, izlenen: Element | null, yer: ScrollLogicalPosition): () => void {
  const getir = () => { hedef.scrollIntoView?.({ block: yer }); };
  getir();
  if (typeof ResizeObserver === 'undefined' || izlenen === null) return () => undefined;
  const izle = new ResizeObserver(getir);
  izle.observe(izlenen);
  const t = setTimeout(() => { izle.disconnect(); }, YERLESME_MS);
  return () => { clearTimeout(t); izle.disconnect(); };
}
