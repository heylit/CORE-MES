// Sayfayı kaydıran pencere değil kabuğun içerik alanıdır (overflow: auto); kabuk dışında pencere kaydırılır.
export function sayfaBasinaDon(): void {
  const kap = document.querySelector('.tc-kabuk-icerik');
  if (kap) kap.scrollTo?.({ top: 0 });
  else window.scrollTo?.({ top: 0 });
}
