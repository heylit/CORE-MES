import type { Client } from 'pg';

// Denetçi kuralı: kayıtları kendi sorgusuyla sayar, uygulamanın ekranına ve ucuna sormaz (ADR 0019 ek 1). Beklenen sayı
// koddan değil karardan yazılır; `dayanak` o kararın ya da canlı hatanın numarasıdır.

// her-adim: işin ortasında da bozulamaz. durulunca: yolda parça, bekleyen teslim ve bekleyen karar yokken koşar;
// işin ortasında meşru olarak tutmaz, orada koşarsa yanlış alarm verir.
export type An = 'her-adim' | 'durulunca';

export interface Bulgu {
  // Kaydın yeri: emir, operasyon, istasyon, malzeme, lot. Aynı hatanın iki koşuda aynı metni vermesi gerekir (kart anahtarı).
  yer: string;
  beklenen: string;
  gelen: string;
}

export interface KuralCiktisi {
  // Kuralın gerçekten baktığı kayıt sayısı; 0 ise sonuç "denenmedi"dir.
  denetlenen: number;
  birim: string;
  bulgular: Bulgu[];
  notlar?: string[];
}

export interface Kural {
  no: `K${number}`;
  ad: string;
  an: An;
  dayanak: string;
  // Doluysa kural sunucunun cevabını da okur ve kendi hesabıyla karşılaştırır. Okur verilmeyen denetimde (komut satırı) koşulmaz.
  sunucu?: true;
  kos(vt: DenetciVt, sunucu: SunucuOkur): Promise<KuralCiktisi>;
}

export type Satir = Record<string, unknown>;
export interface DenetciVt {
  sorgu<T extends Satir>(metin: string, degerler?: unknown[]): Promise<T[]>;
}

// GET cevabının gövdesi; 200 değilse hata atar, kural "koşmadı" olur.
export type SunucuOkur = (yol: string) => Promise<unknown>;
export const sunucusuz: SunucuOkur = () => Promise.reject(new Error('sunucu okuru yok'));

export const kural = (k: Kural): Kural => k;

// kosmadi: sorgu hata verdi. Ne ihlal ne geçti; denetçinin kendisi bozuktur.
export type KuralSonucTuru = 'gecti' | 'ihlal' | 'denenmedi' | 'kosmadi';
export interface KuralSonucu {
  no: Kural['no'];
  ad: string;
  sonuc: KuralSonucTuru;
  denetlenen: number;
  birim: string;
  bulgular: Bulgu[];
  ileti: string | null;
}

export async function kuraliKos(k: Kural, vt: DenetciVt, sunucu: SunucuOkur = sunucusuz): Promise<KuralSonucu> {
  const ortak = { no: k.no, ad: k.ad };
  try {
    const c = await k.kos(vt, sunucu);
    return {
      ...ortak, denetlenen: c.denetlenen, birim: c.birim, bulgular: c.bulgular, ileti: (c.notlar ?? []).join('; ') || null,
      sonuc: c.bulgular.length > 0 ? 'ihlal' : c.denetlenen === 0 ? 'denenmedi' : 'gecti',
    };
  } catch (hata) {
    return { ...ortak, sonuc: 'kosmadi', denetlenen: 0, birim: '', bulgular: [], ileti: hata instanceof Error ? hata.message : String(hata) };
  }
}

export const pgVt = (b: Client): DenetciVt => ({
  async sorgu<T extends Satir>(metin: string, degerler: unknown[] = []): Promise<T[]> {
    return (await b.query<T>(metin, degerler)).rows;
  },
});
