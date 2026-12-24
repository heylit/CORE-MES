import type { DevralmaAdedi, DevralmaAdimi, DevralmaOnizlemesi, KopmaOnizlemesi, SmartesSayimSecimi } from '#paylasilan/sozlesme/smartes-devralma.ts';

// 4850: devralma penceresinin metinleri. Sayılar önizlemeden gelir, burada yeniden hesaplanmaz.
export const adimAdi = (a: Pick<DevralmaAdimi, 'opNo' | 'ad'>): string => `OP ${String(a.opNo)} ${a.ad}`;
const eklenen = (a: DevralmaAdimi, adet: DevralmaAdedi): number => (adet === 'getir' ? a.eklenecek : 0);

export function kalanAdet(a: DevralmaAdimi, adet: DevralmaAdedi): string {
  const n = eklenen(a, adet);
  if (n > 0) return `${String(a.core + n)} olur (+${String(n)})`;
  return `${String(a.core)} kalır${adet === 'getir' && a.engel !== null ? `. ${a.engel}` : ''}`;
}

const calismaDurur = (d: DevralmaOnizlemesi): string[] => {
  if (d.duracaklar.length === 0) return [];
  const isler = d.duracaklar.map((x) => (x.makineler.length === 0 ? `OP ${String(x.opNo)}` : `${x.makineler.join(', ')} (OP ${String(x.opNo)})`));
  return [`SmartES’in başlattığı iş duraklar, tezgâh boşalır: ${isler.join(', ')}.`];
};
function kapananlar(d: DevralmaOnizlemesi, sayim: SmartesSayimSecimi): string[] {
  const kayit = [d.yazilamayan > 0 && `${String(d.yazilamayan)} kayıt (sayım ve fire)`, d.hareket[sayim] > 0 && `${String(d.hareket[sayim])} hareket`].filter((x) => x !== false);
  const fire = d.adimlar.reduce((n, a) => n + a.fire, 0);
  return [
    ...calismaDurur(d), ...(kayit.length === 0 ? [] : [`Yazılamamış ${kayit.join(' ve ')} kapanır, bir daha denenmez.`]),
    ...(fire === 0 ? [] : [`Kapanan ${String(fire)} fire hurda olarak yazılmaz.`]),
  ];
}
const yalnizSmartes = (d: DevralmaOnizlemesi, sonuc: string): string[] => (d.terminalsiz.length === 0 ? [] : [`${d.terminalsiz.join(', ')} yalnız SmartES’ten sayılıyor. ${sonuc}`]);

// Durdur'da SmartES sayımı gelmez, açık telafi hiçbir şeyi düşürmez.
const acikTelafiler = (d: DevralmaOnizlemesi, sayim: SmartesSayimSecimi): string[] => (sayim === 'durdur' ? [] : d.adimlar.flatMap((a) => (a.telafi === 0 ? []
  : [`OP ${String(a.opNo)}’da “SmartES’e sonra girilecek” denen ${String(a.telafi)} adet açık: SmartES’ten gelecek ilk sayımdan düşülür.`])));

export function devralincaMetinleri(d: DevralmaOnizlemesi, sayim: SmartesSayimSecimi, adet: DevralmaAdedi): string[] {
  const getirilen = d.adimlar.filter((a) => eklenen(a, adet) > 0);
  // Yalnız getirmenin yol açtığı sıra bozukluğu yazılır; önceden var olan fark kişinin bu seçimiyle ilgili değildir.
  const asanlar = d.adimlar.flatMap((a, i) => {
    const once = d.adimlar[i - 1];
    if (once === undefined || once.smartes === null || eklenen(a, adet) === 0) return [];
    const [n, m] = [a.core + eklenen(a, adet), once.core + eklenen(once, adet)];
    return n > m ? [`OP ${String(a.opNo)} adedi (${String(n)}) önceki OP ${String(once.opNo)}’un adedini (${String(m)}) aşar.`] : [];
  });
  return [
    ...kapananlar(d, sayim), ...acikTelafiler(d, sayim), ...(d.bekleyenIstek ? ['Onay bekleyen SmartES devreye alma isteği kapanır.'] : []),
    ...getirilen.map((a) => `OP ${String(a.opNo)} adedine ${String(a.eklenecek)} geçmiş üretim eklenir; süre ve stok yazılmaz.`),
    ...(getirilen.length === 0 ? [] : ['Stok “SmartES devreye alma” ekranında eşitlenir.']), ...asanlar,
    ...yalnizSmartes(d, sayim === 'durdur' ? 'Durdur seçiliyken burada üretim hiçbir yerden girilemez; Al’ı seçin ya da üretim kaynağını İstasyonlar’dan değiştirin.'
      : 'Üretimi SmartES’ten gelmeye devam eder.'),
  ];
}

export function sayimDegisinceMetinleri(d: DevralmaOnizlemesi, sayim: SmartesSayimSecimi): string[] {
  if (sayim === d.sayim) return [];
  if (sayim === 'al') return ['Yalnız bu andan sonra başlayan SmartES kaydı alınır. SmartES’te şimdi süren iş ve arada üretilen adet yazılmaz.', ...acikTelafiler(d, sayim)];
  return [
    ...kapananlar(d, sayim), 'SmartES adedi artsa da CORE’a yazılmaz; fark bu pencerede görünür.',
    ...yalnizSmartes(d, 'Durdurunca burada üretim hiçbir yerden girilemez; üretim kaynağını İstasyonlar’dan değiştirin.'),
  ];
}

export function kopuncaMetinleri(d: KopmaOnizlemesi): string[] {
  const kayit = [d.yazilamayan > 0 && `${String(d.yazilamayan)} kayıt (sayım ve fire)`, d.hareket > 0 && `${String(d.hareket)} hareket`].filter((x) => x !== false);
  return [
    `Yeni emir ${String(d.yeniAdet)} adetle açılır; SmartES’in bundan sonraki sayımı yeni emre yazılır.`,
    'Eski emrin sayımları, düşülen hammaddesi ve depoya giren bitmişi yerinde kalır.',
    ...(d.araParcalar.length === 0 ? [] : ['Eski emrin ara parçası stoktan çıkar; aynı parça yeni emrin başlangıç adediyle girer.']),
    ...(kayit.length === 0 ? [] : [`Yazılamamış ${kayit.join(' ve ')} kapanır; sağlam adedi yeni emrin başlangıcındadır.`]),
    ...(d.yazilamayanFire > 0 ? [`Yazılamamış ${String(d.yazilamayanFire)} fire yeni emre geçmez.`] : []),
    ...(d.bekleyenIstek ? ['Onay bekleyen SmartES devreye alma isteği kapanır.'] : []), ...d.kaybolanlar,
    'Refakat kartını yeni emir için yeniden basın.',
  ];
}
