
// P2'nin "Veri gir" sihirbazı (zz25-sade-takvim SADE.terminler fason). Çizimi ortak sade kabuğu
// yapar; açılımdan sipariş ya da iş dolu açılır. Yazma yalnız komut.degistir ile; termin ve öncelik sahibinindir, burada form yoktur (222 a);
// siparişin elle çarpanı ve tutarı da yazılmaz (815, 699/3 a).

const metin = (v: string | boolean | undefined): string => (typeof v === 'string' ? v : '');
