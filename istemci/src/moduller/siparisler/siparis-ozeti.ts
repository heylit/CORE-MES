// Sipariş formunun alttaki özeti ve basım kâğıdı için tutar ön hesabı. Kesin tutar sunucudadır; burada formdaki değerlerden
// ondalık kayması olmadan (tam sayıyla) hesaplanır. Yuvarlama sunucununkiyle aynıdır (sipariş SECIM, teklif SURUM_TUTARI): satır tutarı
// kuruşa yuvarlanır, toplam yuvarlanmış satırların toplamıdır, KDV toplamdan hesaplanır; yoksa kâğıttaki satırlar toplamı tutmaz.
// Girdi formdaki metindir ("1.234,5" ya da "1234.5"); okunamayan değer hesaba girmez.
import { belirsizSayi, sayiGirdisi } from './gorunum.ts';

const OLCEK = 6;
const BOLEN = 10n ** BigInt(OLCEK);

// Metni 10^6 ölçekli tam sayıya çevirir; sayı değilse ya da belirsizse null.
function olcekli(metin: string): bigint | null {
  const t = metin.trim();
  if (t === '' || belirsizSayi(t)) return null;
  return noktaliOlcekli(sayiGirdisi(t));
}
// Sunucunun noktalı metni ("10.000" on demektir; form girdisi olsaydı belirsiz sayılırdı).
function noktaliOlcekli(s: string): bigint | null {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(s);
  if (m === null) return null;
  const [, isaret = '', tam = '0', ondalik = ''] = m;
  const kesir = (ondalik + '0'.repeat(OLCEK)).slice(0, OLCEK);
  const deger = BigInt(tam) * BOLEN + BigInt(kesir);
  return isaret === '-' ? -deger : deger;
}

// Yarım sıfırdan uzağa yuvarlayarak böler (PostgreSQL round ile aynı).
function bol(deger: bigint, bolen: bigint): bigint {
  const mutlak = (deger < 0n ? -deger : deger) * 2n + bolen;
  const sonuc = mutlak / (2n * bolen);
  return deger < 0n ? -sonuc : sonuc;
}
// Ölçekli miktar x fiyat, kuruş.
const satirKurusu = (miktar: bigint, fiyat: bigint): bigint => bol(miktar * fiyat, (BOLEN * BOLEN) / 100n);
const kdvKurusu = (toplam: bigint, oran: bigint): bigint => bol(toplam * oran, 100n * BOLEN);
// Sunucunun ondalık metniyle aynı biçim: "1234.50".
function metne(kurus: bigint): string {
  const mutlak = kurus < 0n ? -kurus : kurus;
  return `${kurus < 0n ? '-' : ''}${String(mutlak / 100n)}.${String(mutlak % 100n).padStart(2, '0')}`;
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
  return m === null || f === null ? null : metne(satirKurusu(m, f));
}

// Fiyatlı kalem yoksa tutarlar null: sıfır uydurulmaz.
export function siparisOzeti(kalemler: readonly OzetKalemi[], kdvOrani: string): SiparisOzeti {
  let ara = 0n;
  let fiyatli = 0;
  for (const k of kalemler) {
    const m = olcekli(k.miktar);
    const f = olcekli(k.birimFiyat);
    if (m === null || f === null) continue;
    ara += satirKurusu(m, f);
    fiyatli += 1;
  }
  const kalemSayisi = kalemler.length;
  if (fiyatli === 0) return { kalemSayisi, fiyatsiz: kalemSayisi, araToplam: null, kdvTutari: null, genelToplam: null };
  const oran = olcekli(kdvOrani);
  const kdv = oran === null ? null : kdvKurusu(ara, oran);
  return {
    kalemSayisi,
    fiyatsiz: kalemSayisi - fiyatli,
    araToplam: metne(ara),
    kdvTutari: kdv === null ? null : metne(kdv),
    genelToplam: kdv === null ? null : metne(ara + kdv),
  };
}

// Teklif formunun tutarları (verilen teklifin tutarıyla aynı): iskonto kalemin birimindeki fiyattan düşer, iskontolu fiyat dört ondalığa
// yuvarlanır. Satış birimiyle girilen kalemde `katsayi` (sunucunun metni) verilir; fiyat ve miktar önce kalemin birimine çevrilir.
// Fiyatsız ya da okunamayan kalem varken tutar yoktur; boş iskonto sıfırdır.
export interface TeklifOzeti { toplam: string | null; iskontolu: string | null; kdvDahil: string | null }
export interface TeklifKalemi extends OzetKalemi { katsayi?: string | null | undefined }
export function teklifOzeti(kalemler: readonly TeklifKalemi[], iskontoOrani: string, kdvOrani: string): TeklifOzeti {
  const iskonto = iskontoOrani.trim() === '' ? 0n : olcekli(iskontoOrani);
  let toplam = 0n;
  let net = 0n;
  for (const k of kalemler) {
    const m = olcekli(k.miktar);
    const f = olcekli(k.birimFiyat);
    if (m === null || f === null) return { toplam: null, iskontolu: null, kdvDahil: null };
    toplam += satirKurusu(m, f);
    if (iskonto === null) continue;
    const birim = noktaliOlcekli(k.katsayi ?? '1') || BOLEN;
    const temelFiyat = bol(f * BOLEN, birim * 100n) * 100n;
    net += satirKurusu(bol(m * birim, BOLEN), bol(temelFiyat * (100n * BOLEN - iskonto), 10000n * BOLEN) * 100n);
  }
  const kdv = olcekli(kdvOrani);
  return {
    toplam: metne(toplam),
    iskontolu: iskonto === null ? null : metne(net),
    kdvDahil: iskonto === null || kdv === null ? null : metne(net + kdvKurusu(net, kdv)),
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
