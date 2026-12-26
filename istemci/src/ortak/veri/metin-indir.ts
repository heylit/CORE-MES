// Ekranda görünen metni dosya olarak verir; sunucuya ayrı istek gitmez.
export function metinIndir(dosyaAdi: string, metin: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([metin], { type: 'text/markdown;charset=utf-8' }));
  a.download = dosyaAdi;
  a.click();
  // Bırakma işlevi çağrı anında alınır: adres nesnesi sonradan değişse de (test ortamı) aynı nesne bırakır.
  const birak = URL.revokeObjectURL.bind(URL);
  setTimeout(() => { birak(a.href); }, 1000);
}
