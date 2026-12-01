// 4000: gidiş yazılır ama istasyonda parça yoksa stok taşınmaz (borç #440); iki gönderim ekranı aynı uyarıyı gösterir.
export const tasinamayanUyarisi = (emirNo: string, adet: number): string =>
  `${emirNo} fasona gönderildi; ${String(adet)} adet stoktan taşınamadı (istasyonda parça yoktu). Dönüş mal kabulden girmeden önce parça, fasona giden adımın statüsüyle firmanın Yolda konumuna alınmalı (statü, Stok Merkezi'nde malzemenin bakiye satırındaki "Statü değiştir" ile değişir).`;
