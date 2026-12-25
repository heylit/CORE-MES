import type { Db } from '#cekirdek/db.ts';
import type { Kullanici } from '#cekirdek/yetki.ts';
import type { VerilenDuzey } from '#paylasilan/sozlesme/ortak-dosyalar.ts';
import { rollerVeBayraklari } from '../kisiler/disari.ts';
import { adAnahtari, darKlasorMu, enAzMi, formAgacindaMi } from './kurallar.ts';
import type { KlasorDugumu } from './kurallar.ts';
import { gorunumKur } from './servis.ts';
import type { Gorunum } from './servis.ts';
import * as s from './sorgular.ts';

// ADR 0030 seçici eki (3571, K-a): başka modülün sunucu kodu, kişinin bu modülde gördüğü dosyanın özetini kişinin kendi düzeyiyle
// alır. Yetki açılmaz: sayfa işlemi olmayan kişiye hiçbir şey dönmez (null), görünmeyen klasör ve dosya yok sayılır, arşivdeki dosya
// verilmez. Düzey her çağrıda kurallar.ts'teki aynı saf işlevle çözülür.
export const SAYFA_ISLEMI = 'sayfa.ortak-dosyalar';
const sayfaliMi = (k: Kullanici): boolean => k.islemler.includes(SAYFA_ISLEMI);

export interface SecilebilirKlasor {
  id: number;
  ustId: number | null;
  ad: string;
  // Klasörü göremeyen en az bir rol var: dosya talebe eklenince o rolden talebi görenlere de açılır.
  dar: boolean;
}

export interface SecilebilirDosya {
  dosyaId: number;
  klasorId: number;
  ad: string;
  surumSirasi: number;
  boyut: number;
  dar: boolean;
}

export interface SecilenOrtakDosya {
  dosyaId: number;
  surumSirasi: number;
  ad: string;
  ozet: string;
  klasorYolu: string[];
}

async function darlikCozucu(db: Db, g: Gorunum): Promise<(id: number) => boolean> {
  const roller = (await rollerVeBayraklari(db)).filter((r) => !r.yonetici).map((r) => ({ id: r.id, yonetici: false }));
  const yetkiler = new Map<number, Map<number, VerilenDuzey>>();
  for (const y of await s.yetkileriOku(db)) {
    const m = yetkiler.get(y.klasorId) ?? new Map<number, VerilenDuzey>();
    m.set(y.rolId, y.duzey);
    yetkiler.set(y.klasorId, m);
  }
  // Form şablonları ağacını her rol görür (4102-5 b): satırı olmayan rol de görür, dar değildir.
  return (id) => !formAgacindaMi(id, g.klasorler) && darKlasorMu(id, g.klasorler as ReadonlyMap<number, KlasorDugumu>, yetkiler, roller);
}

export async function kisininSecebildigiKlasorler(db: Db, k: Kullanici): Promise<SecilebilirKlasor[] | null> {
  if (!sayfaliMi(k)) return null;
  const g = await gorunumKur(db, k);
  const dar = await darlikCozucu(db, g);
  return [...g.klasorler.values()].filter((x) => g.gorunur(x.id)).map((x) => ({ id: x.id, ustId: x.ustId, ad: x.ad, dar: dar(x.id) }));
}

// Görünmeyen klasör boş liste değil null: varlığı sızdırılmaz (çağıran 404 verir).
export async function kisininKlasorDosyalari(db: Db, k: Kullanici, klasorId: number, ara: string | null): Promise<SecilebilirDosya[] | null> {
  if (!sayfaliMi(k)) return null;
  const g = await gorunumKur(db, k);
  if (!g.gorunur(klasorId) || !enAzMi(g.duzey(klasorId), 'gorur')) return null;
  const dar = (await darlikCozucu(db, g))(klasorId);
  const anahtar = ara === null || ara.trim() === '' ? null : adAnahtari(ara);
  return (await s.klasorDosyalari(db, klasorId, anahtar)).map((d) => ({
    dosyaId: d.id, klasorId: d.klasorId, ad: d.ad, surumSirasi: d.surumSirasi, boyut: d.boyut, dar,
  }));
}

// Seçilen sürümün özeti; kişi görmüyorsa, dosya arşivdeyse ya da sürüm yoksa null (çağıran 404 verir).
export async function kisininGorebildigiDosya(db: Db, k: Kullanici, dosyaId: number, surumSirasi: number): Promise<SecilenOrtakDosya | null> {
  if (!sayfaliMi(k)) return null;
  const d = await s.dosyaIdle(db, dosyaId);
  if (d === null || d.arsiv) return null;
  const g = await gorunumKur(db, k);
  if (!g.gorunur(d.klasorId) || !enAzMi(g.duzey(d.klasorId), 'gorur')) return null;
  const v = await s.surumOku(db, d.id, surumSirasi);
  if (v === null) return null;
  const yol: string[] = [];
  const gorulen = new Set<number>();
  for (let x = g.klasorler.get(d.klasorId); x !== undefined && !gorulen.has(x.id); x = x.ustId === null ? undefined : g.klasorler.get(x.ustId)) {
    gorulen.add(x.id);
    yol.unshift(x.ad);
  }
  return { dosyaId: d.id, surumSirasi, ad: d.ad, ozet: v.ozet, klasorYolu: yol };
}

export interface KayitKlasoruDosyasi {
  dosyaId: number;
  ad: string;
  // Kayıt klasörünün altındaki yol (kayıt klasörünün kendisi boş dizi).
  altYol: string[];
  surumSirasi: number;
  boyut: number;
  yukleyenId: number;
  zaman: string;
  // Klasörü göremeyen en az bir rol var (SecilebilirDosya.dar ile aynı anlam).
  dar: boolean;
}

// 3829 dilim 4b: kayda bağlı klasörün (örnek: satış RFQ) ve alt klasörlerinin, kişinin gördüğü etkin dosyaları ve son sürümleri.
// Klasör yoksa ya da kişi görmüyorsa null; görmediği alt klasör (örnek: özel düzeyli Anlaşmalar) yok sayılır, adı da dönmez.
export async function kisininKayitKlasoruDosyalari(db: Db, k: Kullanici, kaynakTur: string, kaynakId: number): Promise<KayitKlasoruDosyasi[] | null> {
  if (!sayfaliMi(k)) return null;
  const kok = await s.kaynakKlasoru(db, kaynakTur, kaynakId);
  if (kok === null) return null;
  const g = await gorunumKur(db, k);
  if (!g.gorunur(kok.id)) return null;
  const yollar = new Map<number, string[]>([[kok.id, []]]);
  const cocuklar = new Map<number, number[]>();
  for (const x of g.klasorler.values()) {
    if (x.ustId === null) continue;
    cocuklar.set(x.ustId, [...(cocuklar.get(x.ustId) ?? []), x.id]);
  }
  const sira = [kok.id];
  for (let i = 0; i < sira.length; i += 1) {
    const id = sira[i] as number;
    for (const c of cocuklar.get(id) ?? []) {
      const kl = g.klasorler.get(c);
      if (kl === undefined || kl.arsiv || !g.gorunur(c) || yollar.has(c)) continue;
      yollar.set(c, [...(yollar.get(id) ?? []), kl.ad]);
      sira.push(c);
    }
  }
  const okunur = [...yollar.keys()].filter((id) => enAzMi(g.duzey(id), 'gorur'));
  const darMi = await darlikCozucu(db, g);
  const dosyalar: KayitKlasoruDosyasi[] = [];
  for (const id of okunur) {
    const dar = darMi(id);
    for (const d of await s.klasorDosyalari(db, id, null)) {
      dosyalar.push({ dosyaId: d.id, ad: d.ad, altYol: yollar.get(id) ?? [], surumSirasi: d.surumSirasi, boyut: d.boyut, yukleyenId: d.yukleyenId, zaman: d.zaman, dar });
    }
  }
  return dosyalar;
}
