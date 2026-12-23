// 4760: SmartES ile CORE arasındaki sayım farkının kuralları. Fark yazılınca CORE adedi SmartES'e eşitlenir; okunmamış ya da yazılmayı
// bekleyen sayım varken yazılsaydı aynı adet sonradan bir daha yazılırdı.
export const GECMIS_OKUNUYOR = 'Geçmiş sayım okunuyor; bitince fark hesaplanır.';
export const SAYIM_ESKI = 'SmartES sayımları bu adetten önce okundu; sonraki okumadan sonra yenileyin.';
export const CORE_FAZLA = 'CORE adedi SmartES’ten fazla; sayım düzeltmesiyle azaltılır.';
export const TABAN_YOK = 'Açılıştan önceki adet henüz CORE’a yazılmadı; SmartES alımı bitince yeniden açın.';

export interface SonrakiSayim { no: string; adet: number }
// SmartES'in adedi, iş emri başına sayımların bir yerinde okundu: o yerden sonrası adette yoktur. Artıp sonra azalan sayımda net toplam
// yetmez, aradaki her yer mümkündür. Sayımlar geliş sırasıyladır.
export function sonrakiAralik(sayimlar: readonly SonrakiSayim[]): { enAz: number; enCok: number } {
  const isler = new Map<string, { toplam: number; enAz: number; enCok: number }>();
  for (const { no, adet } of [...sayimlar].reverse()) {
    const x = isler.get(no) ?? { toplam: 0, enAz: 0, enCok: 0 };
    const toplam = x.toplam + adet;
    isler.set(no, { toplam, enAz: Math.min(x.enAz, toplam), enCok: Math.max(x.enCok, toplam) });
  }
  const topla = (uc: 'enAz' | 'enCok') => [...isler.values()].reduce((n, x) => n + x[uc], 0);
  return { enAz: topla('enAz'), enCok: topla('enCok') };
}

export interface FarkGirdisi {
  // telafi: core'un içinde, kişinin SmartES'ten bilerek ayırdığı net adet (4770 D4).
  // dusen: SmartES'ten gelip CORE'da sonradan sağlamdan çıkan adet (ilk parça reddi, sayım düzeltmesi olarak yazılan fire); SmartES'in adedi
  // bununla azalmaz. sonradan: SmartES'in adedi okunduktan sonra gelen sayımlardan o adette olmayanların toplamı, en az ve en çok.
  smartes: number | null; core: number; dusen: number; telafi: number; bekleyen: number; terminalde: number; sonradan: { enAz: number; enCok: number }; gecmisBitti: boolean; gecmisHata: string | null; sayimGuncel: boolean;
}
// fark: SmartES eksi CORE (telafisiz, düşen geri eklenmiş) eksi bekleyen eksi terminalde sayıldığı için yazılmayan (4851). Sonradan gelen sayımların kaçının SmartES'in adedinde olduğu
// bilinmez: fark, mümkün değerlerin sıfıra en yakınıdır; eski okuma yüzünden fark uydurulmaz. engel: fark yazılamaz, nedeni. Farkı olmayan adımın engeli yoktur.
export function sayimFarki(g: FarkGirdisi): { fark: number | null; engel: string | null } {
  if (g.smartes === null) return { fark: null, engel: null };
  const bugun = g.smartes - (g.core + g.dusen - g.telafi) - g.bekleyen - g.terminalde;
  const [enAz, enCok] = [bugun + g.sonradan.enAz, bugun + g.sonradan.enCok];
  const fark = enAz > 0 ? enAz : Math.min(enCok, 0);
  if (fark === 0) return { fark, engel: null };
  if (!g.gecmisBitti) return { fark, engel: g.gecmisHata ?? GECMIS_OKUNUYOR };
  if (!g.sayimGuncel) return { fark, engel: SAYIM_ESKI };
  return { fark, engel: fark < 0 ? CORE_FAZLA : null };
}

// "iş emri:adet" listesi. Aynı iş emri iki kez geçemez: null.
export function farkSecimi(metin: string): Map<number, number> | null {
  if (metin === '') return new Map();
  const ciftler = metin.split(',').map((x) => x.split(':').map(Number) as [number, number]);
  const m = new Map(ciftler);
  return m.size === ciftler.length ? m : null;
}

// "iş emri:malzeme:adet[:konum:lot]" listesi; lotsuz yer 0 lotla yazılır. Aynı satır iki kez geçemez: null.
export function girdiSecimi(metin: string): Map<string, { adet: number; yer: { konumId: number; partiId: number | null } | null }> | null {
  if (metin === '') return new Map();
  const satirlar = metin.split(',').map((x) => x.split(':').map(Number));
  const m = new Map(satirlar.map(([isEmri, malzeme, adet, konum, parti]) => [
    `${String(isEmri)}:${String(malzeme)}`, { adet: adet!, yer: konum === undefined ? null : { konumId: konum, partiId: parti === 0 ? null : parti! } },
  ]));
  return m.size === satirlar.length ? m : null;
}
// "iş emri:önceki OP:adet" listesi.
export function onSecimi(metin: string): Map<string, number> | null {
  if (metin === '') return new Map();
  const satirlar = metin.split(',').map((x) => x.split(':'));
  const m = new Map(satirlar.map(([isEmri, op, adet]) => [`${String(Number(isEmri))}:${String(Number(op))}`, Number(adet)]));
  return m.size === satirlar.length ? m : null;
}

// "adet[:konum]"; boş metin seçim yapılmadı demektir.
export function bitmisSecimi(metin: string): { adet: number; konumId: number | null } | null {
  if (metin === '') return null;
  const [adet, konum] = metin.split(':').map(Number);
  return { adet: adet!, konumId: konum ?? null };
}

// Yetmeyen satırın iletisi: ne kadar eksik olduğu yazılmadan reddedilmez.
export const yetmeyenIletisi = (g: { opNo: number; ad: string; eksik: string; birim: string | null }): string =>
  `OP ${String(g.opNo)} · ${g.ad}: CORE stoğunda ${g.eksik.replace('.', ',')}${g.birim === null ? '' : ` ${g.birim}`} eksik. Hiçbir şey yazılmadı.`;

// Onaya gönderilen satırların karşılaştırılan metni: tür, adım, malzeme, adet, miktar ve bitmiş parçanın gireceği yer. Önerilen adet ve kaynak
// raf canlı sayımla değiştiği için dışarıdadır; onları onaylayan kendi ekranında görür.
export const satirMetni = (
  sonAlmaId: number | null, satirlar: readonly { tur: string; isEmriId: number; malzemeId: number | null; oncekiOpNo: number | null; adet: number; miktar: string | null; konumId: number | null }[],
): string => JSON.stringify([sonAlmaId, satirlar.map((x) => JSON.stringify([x.tur, x.isEmriId, x.malzemeId, x.oncekiOpNo, x.adet, x.miktar === null ? null : Number(x.miktar), x.konumId])).sort()]);
