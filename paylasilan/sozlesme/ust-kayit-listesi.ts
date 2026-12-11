import type { AdimliEmirOzeti } from './uretim-emirleri.ts';

type Satir = Pick<AdimliEmirOzeti, 'id' | 'ustKayit' | 'parti'>;

// 4384: emir listesinin (GET /adimli-emirler) üst kayıt gösterimi. Projeler ve malzemeler aynı kuralı okur; ikisi aynı katta olmayan
// modüller olduğu için emir-durumu.ts gibi sözleşmenin yanındadır. Partilere dağıtılmış ana emrin (üst kayıt) partileri, Üretim Emirleri
// ağacındaki gibi hemen altında durur (derinlik 1; partiden yeniden dağıtılmışsa bir derin). Üstü listede olmayan parti ve üst kayıt
// olmayan emrin alt emri yerinde kalır.
export function ustKayitAgaci<T extends Satir>(emirler: readonly T[]): { emir: T; derinlik: number }[] {
  const ustler = new Set(emirler.filter((e) => e.ustKayit === true).map((e) => e.id));
  const altlar = new Map<number, T[]>();
  for (const e of emirler) {
    const ust = e.parti?.ustEmirId ?? null;
    if (ust !== null && ust !== e.id && ustler.has(ust)) altlar.set(ust, [...(altlar.get(ust) ?? []), e]);
  }
  const yerlesen = new Set<number>();
  const sonuc: { emir: T; derinlik: number }[] = [];
  const ekle = (e: T, derinlik: number) => {
    if (yerlesen.has(e.id)) return;
    yerlesen.add(e.id);
    sonuc.push({ emir: e, derinlik });
    // Partiler açılış sırasıyla (/1, /2 ...): liste en yeni önce gelse de.
    for (const a of [...(altlar.get(e.id) ?? [])].sort((x, y) => x.id - y.id)) ekle(a, derinlik + 1);
  };
  const altta = new Set([...altlar.values()].flat().map((e) => e.id));
  for (const e of emirler) if (!altta.has(e.id)) ekle(e, 0);
  // Döngülü veri (beklenmez) satır yitirmez.
  for (const e of emirler) ekle(e, 0);
  return sonuc;
}

// 4384: üst kayıt üretmez; adet yerine partileri ("2 parti, 396 adet"). Üst kayıt değilse ya da özet gelmediyse null (ekran adedi yazar).
export function ustKayitAdetMetni(e: Pick<AdimliEmirOzeti, 'ustKayit' | 'partiOzeti'>, birim = 'adet'): string | null {
  if (e.ustKayit !== true || e.partiOzeti == null) return null;
  return `${String(e.partiOzeti.parti)} parti, ${e.partiOzeti.adet.toLocaleString('tr-TR')} ${birim}`;
}

// 4384: üst kaydın kendi adımları çalışmaz (adımlar partilerde yürür); ilerleme ve adım sayısı hesabına girmez.
export const ilerlemeyeGirer = (e: Pick<AdimliEmirOzeti, 'ustKayit'>): boolean => e.ustKayit !== true;
