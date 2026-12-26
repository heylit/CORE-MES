import { useCallback, useEffect, useState } from 'react';
import type { MotorUyarilariCevabi, PlanSurumCevabi, SenaryolarCevabi } from '#paylasilan/sozlesme/plan.ts';
import type { BenCevabi, KayitlarCevabi } from '#paylasilan/sozlesme/recete-rota.ts';
import type { DurumCevabi, KaynakDegisikligi, PlanlamaCalismasiCevabi, SatinAlmaEkiCevabi } from '#paylasilan/sozlesme/planlama.ts';
import { api, hataIletisi } from '../../../ortak/veri/api.ts';
import { calismaOku } from './durum.ts';
import { ufukKur } from './ufuk-olcegi.ts';
import type { PlanlamaCalismasi } from './tipler.ts';

// Açılış okumaları. Eski ekranın köprüsüyle aynı uçlar (kopru.ts: ben, kayitlar, durum-oku, plan-surum; motor uyarıları) doğrudan okunur;
// köprü ve çerçeve yoktur. Çalışma sunucuda kaynakla birleşmiş gelir (288 a, /plan/planlama-calismasi); ekran birleştirmez.
// Yazma kayit.ts'tedir (yalnız `:planlama`; 222 a: Reçete ve Rota kaydı yalnız okunur).

// Kayıt anahtarları eski ekranınkiyle aynı (ReceteRotaCercevesi.tsx ONEK, PLANLAMA_ANAHTARI; test denetler). Çerçeve dosyası burada ithal
// edilmez: prototip yükleyicisini yeni ekrana taşırdı.
export const ONEK = 'recete-rota-motoru-v1';
export const PLANLAMA_ANAHTARI = `${ONEK}:planlama`;

// Okunamayan dilim null'dır (yetki yok ya da uç hata verdi); sıfır ya da boş liste uydurulmaz. Adı `okunamayan`a yazılır.
export type IstegeBagliDilim = 'durum' | 'planSurumu' | 'senaryolar' | 'motorUyarilari';

export interface PlanlamaDeposu {
  ben: BenCevabi;
  // Planlama çalışması (anahtar `recete-rota-motoru-v1:planlama`), sunucuda Reçete ve Rota kaydı ve kaynakla birleşmiş; kayıt yoksa ya da
  // okunamıyorsa null.
  calisma: PlanlamaCalismasi | null;
  calismaSurumu: number | null;
  // 1972: sunucu birleşmesinin bu açılışta bulduğu başka sayfa değişikliği; yoksa null (eski sunucu alanı yazmaz).
  kaynakDegisikligi: KaynakDegisikligi | null;
  // Reçete ve Rota ana kaydı (anahtar `recete-rota-motoru-v1`): çalışmanın verisi bundan kurulur (sunucuda, girdi.betik). Ekran yalnız okur.
  receteRotaKaydi: unknown;
  durum: DurumCevabi | null;
  // Kişi iş emri durumunu okuyamaz (yetki); false ve `durum` null ise okuma düşmüştür.
  durumYetkisiz?: boolean;
  planSurumu: PlanSurumCevabi | null;
  senaryolar: SenaryolarCevabi | null;
  motorUyarilari: string[] | null;
  // 3369: açık satın alma siparişleri (sipariş no, tedarikçi; anahtar Satın Alma satırı). Satın almayı okuyamayana ya da uç okunamazsa
  // null: Kokpit malzeme satırında şirket boş kalır. Eksikliği `okunamayan`a yazılmaz (ekranın işi onsuz tamdır).
  acikSiparisler?: SatinAlmaEkiCevabi['acikSiparisler'];
  okunamayan: IstegeBagliDilim[];
}

export interface Okuyucu { get: <T>(yol: string) => Promise<T> }

async function dilim<T>(okuma: Promise<T>): Promise<T | null> {
  try { return await okuma; } catch { return null; }
}

// 3725: kaynak ve satın alma eki çalışmanın cevabıyla gelir (sunucu ikisini çalışmayı kurarken zaten okur). Cevap alanı taşımıyorsa
// (alanı yazmayan sunucu) ayrı uçlarından okunur; null ise kişi okuyamaz, ayrı uca gidilmez.
async function ekOku<T>(gelen: T | null | undefined, ayri: () => Promise<T>): Promise<T | null> {
  return gelen === undefined ? dilim(ayri()) : gelen;
}

// ben, kayitlar ve çalışma zorunludur (eski ekran da bunlarsız açılmaz); öteki okumalar düşerse ekran o dilimsiz açılır.
export async function acilisOku(o: Okuyucu = api): Promise<PlanlamaDeposu> {
  const calismaOkumasi = o.get<PlanlamaCalismasiCevabi>('/plan/planlama-calismasi');
  const [ben, kayitlar, calismaCevabi, durum, planSurumu, senaryolar, uyari, satinAlma] = await Promise.all([
    o.get<BenCevabi>('/recete-rota/ben'),
    o.get<KayitlarCevabi>('/recete-rota/kayitlar'),
    calismaOkumasi,
    calismaOkumasi.then((c) => ekOku(c.kaynak, () => o.get<DurumCevabi>('/plan/planlama-kaynagi')), () => null),
    dilim(o.get<PlanSurumCevabi>('/plan/surum')),
    dilim(o.get<SenaryolarCevabi>('/plan/senaryolar')),
    dilim(o.get<MotorUyarilariCevabi>('/plan/motor-uyarilari')),
    calismaOkumasi.then((c) => ekOku<Partial<SatinAlmaEkiCevabi> | null>(c.satinAlmaEki, () => o.get('/plan/satin-alma-eki')), () => null),
  ]);
  const kayit = (anahtar: string) => kayitlar.kayitlar.find((k) => k.anahtar === anahtar && k.bicim === 'json') ?? null;
  const calisma = calismaCevabi.calisma === null ? null : calismaOku(calismaCevabi.calisma);
  // 1477 a: ekranların ufku sunucunun motor ölçeğidir
  ufukKur(calisma?.w);
  const dilimler = { durum, planSurumu, senaryolar, motorUyarilari: uyari };
  return {
    ben,
    calisma,
    calismaSurumu: calisma === null ? null : calismaCevabi.surum,
    kaynakDegisikligi: calisma === null ? null : calismaCevabi.kaynakDegisikligi ?? null,
    receteRotaKaydi: kayit(ONEK)?.deger ?? null,
    durum, durumYetkisiz: calismaCevabi.kaynak === null, planSurumu, senaryolar,
    motorUyarilari: uyari?.uyarilar ?? null,
    acikSiparisler: satinAlma?.acikSiparisler ?? null,
    okunamayan: (Object.keys(dilimler) as IstegeBagliDilim[]).filter((k) => dilimler[k] === null),
  };
}

export type AcilisDurumu =
  | { tur: 'yukleniyor' }
  | { tur: 'hata'; ileti: string }
  | { tur: 'hazir'; depo: PlanlamaDeposu };

// tazele: ekran açıkken kaydı yükleniyor durumuna geçmeden yeniden okur (sessiz yazmanın çatışması); okunamazsa ekran olduğu gibi kalır.
export function usePlanlamaDeposu(etkin: boolean): { durum: AcilisDurumu; yenile: () => void; tazele: () => void } {
  const [durum, setDurum] = useState<AcilisDurumu>({ tur: 'yukleniyor' });
  const [deneme, setDeneme] = useState<{ n: number; sessiz: boolean }>({ n: 0, sessiz: false });
  useEffect(() => {
    if (!etkin) return undefined;
    let bitti = false;
    if (!deneme.sessiz) setDurum({ tur: 'yukleniyor' });
    acilisOku().then(
      (depo) => { if (!bitti) setDurum({ tur: 'hazir', depo }); },
      (e: unknown) => { if (!bitti && !deneme.sessiz) setDurum({ tur: 'hata', ileti: hataIletisi(e, 'Planlama açılamadı.') }); },
    );
    return () => { bitti = true; };
  }, [etkin, deneme]);
  const yenile = useCallback(() => { setDeneme((d) => ({ n: d.n + 1, sessiz: false })); }, []);
  const tazele = useCallback(() => { setDeneme((d) => ({ n: d.n + 1, sessiz: true })); }, []);
  return { durum, yenile, tazele };
}
