// Sipariş formunun alttaki özeti ve basım kâğıdı için tutar ön hesabı. Kesin tutar sunucudadır; burada formdaki değerlerden
// ondalık kayması olmadan (tam sayıyla) hesaplanır. Girdi formdaki metindir ("1.234,5" ya da "1234.5"); okunamayan değer hesaba girmez.
import { belirsizSayi, sayiGirdisi } from './gorunum.ts';

const OLCEK = 6;
const BOLEN = 10n ** BigInt(OLCEK);

// Metni 10^6 ölçekli tam sayıya çevirir; sayı değilse ya da belirsizse null.
function olcekli(metin: string): bigint | null {
  const t = metin.trim();
  if (t === '' || belirsizSayi(t)) return null;
  const s = sayiGirdisi(t);
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(s);
  if (m === null) return null;
  const [, isaret = '', tam = '0', ondalik = ''] = m;
  const kesir = (ondalik + '0'.repeat(OLCEK)).slice(0, OLCEK);
  const deger = BigInt(tam) * BOLEN + BigInt(kesir);
  return isaret === '-' ? -deger : deger;
}

// 10^6 ölçekli tam sayıyı iki haneye yuvarlanmış "1234.50" metnine çevirir (sunucunun ondalık metniyle aynı biçim).
function metne(deger: bigint): string {
  const isaret = deger < 0n ? '-' : '';
  const mutlak = deger < 0n ? -deger : deger;
  const kurus = (mutlak + 5000n) / 10000n;
  const tam = kurus / 100n;
  const kesir = (kurus % 100n).toString().padStart(2, '0');
  return `${isaret}${tam.toString()}.${kesir}`;
}

export interface OzetKalemi { miktar: string; birimFiyat: string }
export interface SiparisOzeti {
  kalemSayisi: number;
  // Fiyatı yazılmamış ya da okunamayan kalem sayısı; varsa ara toplam bu kalemleri içermez.
  fiyatsiz: number;
  araToplam: string | null;
  kdvTutari: string | null;
  genelToplam: string | null;
}

export function kalemTutari(k: OzetKalemi): string | null {
  const m = olcekli(k.miktar);
  const f = olcekli(k.birimFiyat);
  return m === null || f === null ? null : metne((m * f) / BOLEN);
}

// Fiyatlı kalem yoksa tutarlar null: sıfır uydurulmaz.
export function siparisOzeti(kalemler: readonly OzetKalemi[], kdvOrani: string): SiparisOzeti {
  let ara = 0n;
  let fiyatli = 0;
  for (const k of kalemler) {
    const m = olcekli(k.miktar);
    const f = olcekli(k.birimFiyat);
    if (m === null || f === null) continue;
    ara += (m * f) / BOLEN;
    fiyatli += 1;
  }
  const kalemSayisi = kalemler.length;
  if (fiyatli === 0) return { kalemSayisi, fiyatsiz: kalemSayisi, araToplam: null, kdvTutari: null, genelToplam: null };
  const oran = olcekli(kdvOrani);
  const kdv = oran === null ? null : (ara * oran) / (100n * BOLEN);
  return {
    kalemSayisi,
    fiyatsiz: kalemSayisi - fiyatli,
    araToplam: metne(ara),
    kdvTutari: kdv === null ? null : metne(kdv),
    genelToplam: kdv === null ? null : metne(ara + kdv),
  };
}

// Doğrulama hatalarını özetteki eksik listesine çevirir: kalem hataları "Kalem 2: ..." diye, aynı ileti bir kez.
export function eksikListesi(hatalar: Readonly<Record<string, string | undefined>>, alanAdi: (alan: string) => string | null): string[] {
  const liste: string[] = [];
  for (const [alan, ileti] of Object.entries(hatalar)) {
    if (ileti === undefined) continue;
    const kalem = /^satirlar\.(\d+)\./.exec(alan);
    const ad = kalem === null ? alanAdi(alan) : `Kalem ${String(Number(kalem[1]) + 1)}`;
    const satir = ad === null ? ileti : `${ad}: ${ileti}`;
    if (!liste.includes(satir)) liste.push(satir);
  }
  return liste;
}
