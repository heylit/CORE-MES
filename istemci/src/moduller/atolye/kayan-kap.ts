// Öğeyi dikey kaydıran en yakın kap: sayfa pencereyle değil kabuğun ya da çerçevenin içindeki alanla kayar.
export function kayanKap(oge: Element): Element | null {
  for (let e = oge.parentElement; e; e = e.parentElement) {
    const y = getComputedStyle(e).overflowY;
    if ((y === 'auto' || y === 'scroll') && e.scrollHeight > e.clientHeight) return e;
  }
  return null;
}
