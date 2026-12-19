// Sayfayı kaydıran pencere değil kabuğun içerik alanıdır (.tc-kabuk-icerik, overflow: auto); window.scrollTo orada bir şey
// yapmaz. Ekranın kendi kaydırma kabı varsa (taşan, overflow auto/scroll) önce o kaydırılır; yoksa içerik alanı, kabuk
// dışında pencere. `oge` verilmezse sayfanın içerik alanı alınır.
function tasanKap(oge: Element): Element | null {
  for (let e: Element | null = oge; e; e = e.parentElement) {
    if (e.classList.contains('tc-kabuk-icerik')) return e;
    const y = getComputedStyle(e).overflowY;
    if ((y === 'auto' || y === 'scroll') && e.scrollHeight > e.clientHeight) return e;
  }
  return null;
}

export function icerikBasinaKaydir(oge?: Element | null, davranis: ScrollBehavior = 'auto'): void {
  const kap = (oge ? tasanKap(oge) : null) ?? document.querySelector('.tc-kabuk-icerik');
  if (kap) kap.scrollTo?.({ top: 0, behavior: davranis });
  else window.scrollTo?.({ top: 0, behavior: davranis });
}
