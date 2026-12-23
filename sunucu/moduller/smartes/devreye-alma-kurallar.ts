// 4760: SmartES ile CORE arasındaki sayım farkının kuralları. Fark yazılınca CORE adedi SmartES'e eşitlenir; okunmamış ya da yazılmayı
// bekleyen sayım varken yazılsaydı aynı adet sonradan bir daha yazılırdı.
export const GECMIS_OKUNUYOR = 'Geçmiş sayım okunuyor; bitince fark hesaplanır.';
export const SAYIM_ESKI = 'SmartES sayımları bu adetten önce okundu; sonraki okumadan sonra yenileyin.';
export const CORE_FAZLA = 'CORE adedi SmartES’ten fazla; sayım düzeltmesiyle azaltılır.';
export const TABAN_YOK = 'Açılıştan önceki adet henüz CORE’a yazılmadı; SmartES alımı bitince yeniden açın.';

export interface FarkGirdisi {
  // telafi: core'un içinde, kişinin SmartES'ten bilerek ayırdığı net adet (4770 D4).
  // dusen: SmartES'ten gelip CORE'da sonradan sağlamdan çıkan adet (ilk parça reddi, sayım düzeltmesi olarak yazılan fire); SmartES'in adedi
  // bununla azalmaz. sonradan: SmartES'in adedi okunduktan sonra gelen sayımlar.
  smartes: number | null; core: number; dusen: number; telafi: number; bekleyen: number; sonradan: number; gecmisBitti: boolean; gecmisHata: string | null; sayimGuncel: boolean;
}
// fark: SmartES eksi CORE (telafisiz, düşen geri eklenmiş) eksi bekleyen. Sonradan gelen sayımın ne kadarının SmartES'in adedinde olduğu
// bilinmez: fark, hiçbiri ile tamamı arasındaki değerlerin sıfıra en yakınıdır; eski okuma yüzünden fark uydurulmaz. engel: fark yazılamaz, nedeni. Farkı olmayan adımın engeli yoktur.
export function sayimFarki(g: FarkGirdisi): { fark: number | null; engel: string | null } {
  if (g.smartes === null) return { fark: null, engel: null };
  const [enAz, enCok] = [0, g.sonradan].map((x) => g.smartes! - (g.core + g.dusen - g.telafi) - g.bekleyen + x).sort((a, b) => a - b) as [number, number];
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
