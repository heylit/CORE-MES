// Fabrika Haritası eşlemesi ve kare konumu.
import { ELLE_KONUM_TURLERI, type KonumTuru } from '#paylasilan/sozlesme/stok.ts';
import {
  FABRIKA_GENELI_ALAN_TURLERI,
  HARITA_ALAN_TURLERI,
  type HaritaAlanTuru,
} from '#paylasilan/sozlesme/stok-harita-sabitleri.ts';

// ---- Fabrika Haritası eşlemesi (kart #686, #711) -----------------------------------------------------------------------------
// Harita raf, göz ve alanın tek kaynağıdır; stok konumu yerin stok tarafıdır. Yalnız depo seçilmiş bölümün (aktif stok deposu
// bağlı) gözü ve stok alanı konum olur; üretim bölümünün rafı stok sayılmaz. Haritadan açılan göz konumunun kodu göz adresidir ve
// adres değişince izler; stok rafından gelen konum basılı etiketi korumak için kodunu tutar. Stoğu olan konum kapatılmaz.
// Fason, ara alan (bekleme) ve hurda fabrikanın her yerinde olur (kart #1304): depo olmayan bölümde de konum açılır ve ANA depoya
// bağlanır. Alanın türü değişince konumun türü izler; stoklu konumun türü ve deposu değişmez (kullanılabilir stok kendiliğinden
// değişmesin), bildirilir.
// Haritadaki bütün kutular stok barındırır (QR teslim, karar 97): oda, cam oda, bölge, karantina, sevkiyat ve palet de konum olur;
// karantina ve sevkiyat ayrılmış yerdir (AYRILMIS_KONUM_TURLERI). Yürüyüş yolu yer değil geçittir, konum olmaz.
// Tür listeleri istemcideki notla tek kaynak olsun diye sözleşmededir (2884).
export { HARITA_ALAN_TURLERI, type HaritaAlanTuru };
const FABRIKA_GENELI = new Set<string>(FABRIKA_GENELI_ALAN_TURLERI);
export interface HaritaGozu { id: number; adres: string; salonId: number; salonKodu: string; bolme: number; kat: number; rafAktif: boolean }
export interface HaritaAlani { id: number; salonId: number; tur: string; ad: string }
export interface HaritaDeposu { id: number; kod: string; salonId: number | null; aktif: boolean }
export interface HaritaKonumu { id: number; kod: string; tur: string; depoId: number; aktif: boolean; rafId: number | null; gozId: number | null; alanId: number | null; satirSayisi: number }
export interface YeniHaritaKonumu { depoId: number; salonId: number; kod: string; tur: 'raf_gozu' | HaritaAlanTuru; bolme: number | null; kat: number | null; ad: string | null; gozId: number | null; alanId: number | null; aktif: boolean }
export interface HaritaPlani {
  ekle: YeniHaritaKonumu[];
  guncelle: { id: number; kod: string; aktif: boolean }[];
  turDegisimi: { id: number; tur: HaritaAlanTuru; depoId: number }[];
  kapat: number[];
  // 3230 a: silinip aynı adresle yeniden çizilen gözün eski konumu (bağsız, pasif, bakiyesiz) yeni göze bağlanır; hareket geçmişi
  // aynı kodda kalır, kod çakışmaz.
  yenidenBagla: { id: number; gozId: number; depoId: number; bolme: number; kat: number; aktif: boolean }[];
  atlanan: string[];
  // atlanan'ın iki alt kümesi (geçiş uyarısı nedeniyle ayrı söyler): yeni kodu başka konumda olduğu için eski kodunda kalan göz
  // adresleri ve pasif rafta stoğu olduğu için açık kalan konumların kodu.
  koduGecemeyen: string[];
  pasifStoklu: string[];
  // 4604 D4: sabit KABUL konumu bağsız kabul alanına bağlanır (depoId null: stoklu, deposu değişmez); bağlı olduğu alan artık kabul
  // alanı değilse bağı önce çözülür (o alan kendi konumunu alır, alan başına tek konum), gerekirse sonra yeni alana bağlanır.
  kabulBagla: { id: number; alanId: number; depoId: number | null } | null;
  kabulCoz: number | null;
}
export const haritaAlaniMi = (tur: string): tur is HaritaAlanTuru => (HARITA_ALAN_TURLERI as readonly string[]).includes(tur);

// Depo kodu bölüm kodundan (en çok 10 büyük harf ya da rakam); doluysa sonuna sıra eklenir.
export function depoKoduOner(salonKodu: string, kullanilan: ReadonlySet<string>): string {
  const taban = salonKodu.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10) || 'DEPO';
  if (!kullanilan.has(taban)) return taban;
  for (let n = 2; ; n++) {
    const kod = taban.slice(0, 10 - String(n).length) + String(n);
    if (!kullanilan.has(kod)) return kod;
  }
}

export function haritaPlani(g: { gozler: readonly HaritaGozu[]; alanlar: readonly HaritaAlani[]; depolar: readonly HaritaDeposu[]; konumlar: readonly HaritaKonumu[]; kodlar: ReadonlySet<string> }): HaritaPlani {
  const plan: HaritaPlani = { ekle: [], guncelle: [], turDegisimi: [], kapat: [], yenidenBagla: [], atlanan: [], koduGecemeyen: [], pasifStoklu: [], kabulBagla: null, kabulCoz: null };
  const kodlar = new Set(g.kodlar);
  const bolumDeposu = new Map(g.depolar.flatMap((d) => (d.salonId !== null && d.aktif ? [[d.salonId, d.id] as const] : [])));
  const depolu = new Set(bolumDeposu.keys());
  const anaDepo = g.depolar.find((d) => d.kod === 'ANA' && d.aktif)?.id ?? null;
  const gozKonumu = new Map(g.konumlar.flatMap((k) => (k.gozId === null ? [] : [[k.gozId, k] as const])));
  const alanKonumu = new Map(g.konumlar.flatMap((k) => (k.alanId === null ? [] : [[k.alanId, k] as const])));
  const kapanacak = new Set<HaritaKonumu>();

  const yeniGozler: HaritaGozu[] = [];
  const bagli: { k: HaritaKonumu; z: HaritaGozu }[] = [];
  for (const z of g.gozler) {
    const k = gozKonumu.get(z.id);
    if (!depolu.has(z.salonId)) { if (k) kapanacak.add(k); continue; }
    if (k) bagli.push({ k, z }); else yeniGozler.push(z);
  }
  // 3171 R1: kodu değişen konumlar zincir olabilir (yeniden numaralamada A5 -> A4 iken A4 -> A5; raf kodu değişimi). Hedef kodu
  // aynı eşlemede kodunu bırakacak bir konumdaysa engel sayılmaz; engellenen taşınmaz ve onun kodu da boşalmaz (tekrarlanır).
  // Kod tekliği eşlemede ertelenir (stok_konum_kod_tek ertelenebilir), ara durumdaki çakışma işlem sonunda denetlenir.
  let tasinan = bagli.filter(({ k, z }) => k.rafId === null && k.kod !== z.adres);
  for (;;) {
    const bosalan = new Set(tasinan.map(({ k }) => k.kod));
    const kalan = tasinan.filter(({ z }) => !kodlar.has(z.adres) || bosalan.has(z.adres));
    if (kalan.length === tasinan.length) break;
    tasinan = kalan;
  }
  const yeniKod = new Map(tasinan.map(({ k, z }) => [k.id, z.adres]));
  for (const { k } of tasinan) kodlar.delete(k.kod);
  for (const { z } of tasinan) kodlar.add(z.adres);
  for (const { k, z } of bagli) {
    const kod = yeniKod.get(k.id) ?? k.kod;
    if (k.rafId === null && kod !== z.adres) { plan.atlanan.push(z.adres); plan.koduGecemeyen.push(z.adres); }
    // Pasif rafın stoklu gözü açık kalır (bakiye pasif konumda duramaz) ve bildirilir; stok taşınınca sonraki eşleme kapatır.
    let aktif = z.rafAktif;
    if (!aktif && k.aktif && k.satirSayisi > 0) { aktif = true; plan.atlanan.push(kod); plan.pasifStoklu.push(kod); }
    if (kod !== k.kod || k.aktif !== aktif) plan.guncelle.push({ id: k.id, kod, aktif });
  }
  // Yeniden bağlanabilir konum: haritadan açılmış raf gözü, bağı boşalmış, kapalı ve bakiyesiz. Bakiyeli, açık ya da başka göze,
  // alana, stok rafına bağlı konuma dokunulmaz.
  const bosta = new Map(g.konumlar.flatMap((k) => (
    k.tur === 'raf_gozu' && k.rafId === null && k.gozId === null && k.alanId === null && !k.aktif && k.satirSayisi === 0 && !yeniKod.has(k.id) ? [[k.kod, k] as const] : [])));
  for (const z of yeniGozler) {
    const eski = bosta.get(z.adres);
    if (eski) {
      bosta.delete(z.adres);
      plan.yenidenBagla.push({ id: eski.id, gozId: z.id, depoId: bolumDeposu.get(z.salonId)!, bolme: z.bolme, kat: z.kat, aktif: z.rafAktif });
      continue;
    }
    if (kodlar.has(z.adres)) { plan.atlanan.push(z.adres); plan.koduGecemeyen.push(z.adres); continue; }
    kodlar.add(z.adres);
    plan.ekle.push({ depoId: bolumDeposu.get(z.salonId)!, salonId: z.salonId, kod: z.adres, tur: 'raf_gozu', bolme: z.bolme, kat: z.kat, ad: null, gozId: z.id, alanId: null, aktif: z.rafAktif });
  }

  // 4604 D4 (kart S3 a): mal kabul alanı haritadaki kabul alanıdır. Sabit KABUL konumu (aynı kimlik, aynı etiket, içindeki lotlar)
  // konumu olmayan en eski kabul alanına bağlanır; o alana ALAN-n açılmaz. Stoklu KABUL'ün deposu bağlanırken değişmez (etkin Logo
  // ambarı aynı kalsın), boşalınca alan kuralıyla bölüm deposuna geçer. Kabul alanlarının hepsinin konumu varsa KABUL bağsız kalır,
  // boşsa kapanır; hiç kabul alanı yoksa açık kalır (mal kabul durur, yedek akışlar onu kullanır).
  const kabul = g.konumlar.find((k) => k.kod === 'KABUL' && k.tur === 'kabul') ?? null;
  let kabulAlani: number | null = null;
  if (kabul) {
    const kabulAlanlari = g.alanlar.filter((a) => a.tur === 'kabul' && bolumDeposu.has(a.salonId)).sort((x, y) => x.id - y.id);
    const bagliAlan = kabul.alanId === null ? undefined : g.alanlar.find((a) => a.id === kabul.alanId);
    const bagGecerli = bagliAlan !== undefined && kabulAlanlari.includes(bagliAlan);
    if (bagliAlan !== undefined && !bagGecerli) plan.kabulCoz = kabul.id;
    if (kabul.alanId === null || plan.kabulCoz !== null) {
      const bos = kabulAlanlari.find((a) => !alanKonumu.has(a.id));
      if (bos && (kabul.aktif || kabul.satirSayisi === 0)) {
        kabulAlani = bos.id;
        plan.kabulBagla = { id: kabul.id, alanId: bos.id, depoId: kabul.satirSayisi > 0 ? null : bolumDeposu.get(bos.salonId)! };
      } else if (kabul.aktif && kabul.satirSayisi === 0 && kabulAlanlari.some((a) => { const k = alanKonumu.get(a.id); return k !== undefined && k !== kabul && (k.tur === 'kabul' || k.satirSayisi === 0); })) {
        plan.kapat.push(kabul.id);
      }
    }
  }

  for (const a of g.alanlar) {
    if (a.id === kabulAlani) continue;
    const bulunan = alanKonumu.get(a.id);
    const k = bulunan === kabul && plan.kabulCoz !== null ? undefined : bulunan;
    const depoId = !haritaAlaniMi(a.tur) ? null : bolumDeposu.get(a.salonId) ?? (FABRIKA_GENELI.has(a.tur) ? anaDepo : null);
    if (depoId === null || !haritaAlaniMi(a.tur)) { if (k) kapanacak.add(k); continue; }
    if (k) {
      if (!k.aktif) plan.guncelle.push({ id: k.id, kod: k.kod, aktif: true });
      if (k.tur === a.tur && k.depoId === depoId) continue;
      // 4604: bölüm deposu kendiliğinden açılınca ANA'daki stoklu alan konumu yalnız deposu değişeceği için uyarı vermez; alanda çalışmayı
      // sürdürür, boşalınca sonraki eşlemede bölüm deposuna geçer (etkin Logo ambarı bölümün ambarı atanana kadar aynıdır).
      if (k.satirSayisi > 0 && k.tur === a.tur) continue;
      if (k.satirSayisi > 0) plan.atlanan.push(k.kod);
      else plan.turDegisimi.push({ id: k.id, tur: a.tur, depoId });
      continue;
    }
    const kod = `ALAN-${a.id}`;
    if (kodlar.has(kod)) { plan.atlanan.push(kod); continue; }
    kodlar.add(kod);
    plan.ekle.push({ depoId, salonId: a.salonId, kod, tur: a.tur, bolme: null, kat: null, ad: a.ad.slice(0, 60), gozId: null, alanId: a.id, aktif: true });
  }

  // Haritadan açılmış, gözü silinmiş konum ya da depo olmayan bölümdeki konum: stoğu yoksa kapanır, varsa kalır ve bildirilir.
  for (const k of g.konumlar) if (k !== kabul && k.rafId === null && k.gozId === null && k.alanId === null) kapanacak.add(k);
  for (const k of kapanacak) {
    if (!k.aktif) continue;
    if (k.satirSayisi > 0) plan.atlanan.push(k.kod);
    else plan.kapat.push(k.id);
  }
  return plan;
}

// 2902, 4604: stok deposu olmayan (hiç depo kaydı olmayan ya da pasif) bölümler ve orada stok konumu olamayan yer sayısı; eşleme bu
// bölümlerin deposunu kendiliğinden açar. Bölüm listesi eşleme özetindekidir: gözü ya da stok alanı olan bölüm. Fabrika geneli alan
// deposuz bölümde de ANA'ya bağlandığı için yer sayılmaz; kabul, üretim çıkışı ve depo zemini ile raf gözleri sayılır.
export interface DeposuzBolum { salonId: number; kod: string; depoId: number | null; yer: number }
export function deposuzBolumler(g: { gozler: readonly HaritaGozu[]; alanlar: readonly HaritaAlani[]; depolar: readonly HaritaDeposu[] }): DeposuzBolum[] {
  const aktif = new Set(g.depolar.flatMap((d) => (d.salonId !== null && d.aktif ? [d.salonId] : [])));
  const pasif = new Map(g.depolar.flatMap((d) => (d.salonId !== null && !d.aktif ? [[d.salonId, d.id] as const] : [])));
  const bolumler = new Map<number, DeposuzBolum>();
  const bolum = (salonId: number, kod: string): DeposuzBolum => {
    const b = bolumler.get(salonId) ?? { salonId, kod, depoId: pasif.get(salonId) ?? null, yer: 0 };
    bolumler.set(salonId, b);
    return b;
  };
  for (const z of g.gozler) if (!aktif.has(z.salonId)) bolum(z.salonId, z.salonKodu).yer += 1;
  for (const a of g.alanlar) {
    if (aktif.has(a.salonId) || !haritaAlaniMi(a.tur)) continue;
    const b = bolum(a.salonId, `BOLUM${a.salonId}`);
    if (!FABRIKA_GENELI.has(a.tur)) b.yer += 1;
  }
  return [...bolumler.values()].sort((x, y) => x.salonId - y.salonId);
}

// ---- 4604 D3 (kart S2 a): kare konumu ------------------------------------------------------------------------------------------
// Rafa ya da stok alanına ait olmayan zemin karesi ilk kullanımda (etiketi basılınca) konum olur. Kimlik bölüm, sütun ve satırdır;
// kod `<bölüm deposu>-<kare>` yalnız görünen metindir. Kare merkezi metre olarak saklanır: hücre boyu ya da bölüm ölçüsü değişince
// kimliğin gösterdiği kare yerinden oynar; stoklu kare için bu kayıp yer demektir, harita kaydı durur.
export interface KareKapsayan { tur: 'raf' | 'istasyon' | 'makine' | 'alan'; altTur: string; ad: string; kapsam: { sutun0: number; sutun1: number; satir0: number; satir1: number } }
export interface KareBolumu { salonId: number; sutunSayisi: number; satirSayisi: number; hucreBoyu: number; nesneler: readonly KareKapsayan[] }
export interface KareKonumu { id: number; kod: string; salonId: number | null; sutun: number; satir: number; x: number; z: number; aktif: boolean; satirSayisi: number }
export interface KarePlani { durdur: string[]; kapat: number[]; merkez: { id: number; x: number; z: number }[] }

const yuzde = (d: number) => Math.round(d * 100) / 100;
export const kareMerkezi = (sutun: number, satir: number, hucreBoyu: number) => ({ x: yuzde((sutun + 0.5) * hucreBoyu), z: yuzde((satir + 0.5) * hucreBoyu) });
// Karenin üstündeki raf ya da stok alanı (raf gözü ya da alan konumu olan yer); makine ve istasyon kareyi kapatmaz.
export function kareyiKaplayan(b: Pick<KareBolumu, 'nesneler'>, sutun: number, satir: number): KareKapsayan | null {
  return b.nesneler.find((n) => (n.tur === 'raf' || (n.tur === 'alan' && haritaAlaniMi(n.altTur)))
    && sutun >= n.kapsam.sutun0 && sutun <= n.kapsam.sutun1 && satir >= n.kapsam.satir0 && satir <= n.kapsam.satir1) ?? null;
}
export function kareKoduOner(depoKod: string, kare: string, kullanilan: ReadonlySet<string>): string {
  const taban = `${depoKod}-${kare}`;
  if (!kullanilan.has(taban)) return taban;
  for (let n = 2; ; n++) {
    const kod = `${taban.slice(0, 20 - String(n).length - 1)}-${n}`;
    if (!kullanilan.has(kod)) return kod;
  }
}
// Harita kaydından sonra: stoklu kare kayarsa ya da üstüne raf veya stok alanı çizilirse durur (tek "Durdur", KURGU 5); boş kare konumu
// kapanır (üstü kapandı ya da bölüm daraldı) ya da kimliğindeki kareye geçer (yeni merkez yazılır). Bölümü silinmiş konuma dokunulmaz.
export function karePlani(konumlar: readonly KareKonumu[], bolumler: ReadonlyMap<number, KareBolumu>): KarePlani {
  const plan: KarePlani = { durdur: [], kapat: [], merkez: [] };
  for (const k of konumlar) {
    const b = k.aktif && k.salonId !== null ? bolumler.get(k.salonId) : undefined;
    if (!b) continue;
    const disarida = k.sutun >= b.sutunSayisi || k.satir >= b.satirSayisi;
    const kaydi = disarida || Math.floor(k.x / b.hucreBoyu + 1e-9) !== k.sutun || Math.floor(k.z / b.hucreBoyu + 1e-9) !== k.satir;
    const kaplayan = disarida ? null : kareyiKaplayan(b, k.sutun, k.satir);
    if (k.satirSayisi > 0) {
      if (kaydi) plan.durdur.push(`${k.kod} (hücre boyu ya da bölüm ölçüsü değişti, kare yerinden oynuyor)`);
      else if (kaplayan) plan.durdur.push(`${k.kod} (üstüne ${kaplayan.tur === 'raf' ? 'raf' : 'stok alanı'} çizildi: ${kaplayan.ad})`);
      continue;
    }
    if (disarida || kaplayan) plan.kapat.push(k.id);
    else if (kaydi) plan.merkez.push({ id: k.id, ...kareMerkezi(k.sutun, k.satir, b.hucreBoyu) });
  }
  return plan;
}

// DEP-62 (kart #1304): türü yalnız elle açılan konumda değişir. Haritaya bağlı konumun türü alanın türünden gelir; stoklu konumun
// türü değişmez (kullanılabilir stok yalnız taşımayla değişsin); sabit konum (KABUL, URETIM) kendi türünde kalır.
export function konumTurDegisimEngeli(k: { kod: string; tur: KonumTuru; haritaGozId: number | null; haritaAlanId: number | null; satirSayisi: number }, yeni: KonumTuru): string | null {
  if (k.tur === yeni) return null;
  if (k.haritaGozId !== null || k.haritaAlanId !== null) return 'Bu konum Fabrika Haritası\'na bağlı; türü haritada alanın türünden gelir.';
  if (!(ELLE_KONUM_TURLERI as readonly string[]).includes(k.tur) || ['KABUL', 'URETIM'].includes(k.kod)) return 'Bu konumun türü değiştirilemez.';
  if (k.satirSayisi > 0) return 'Konumda stok var; türü değiştirmeden önce stoğu taşıyın.';
  return null;
}

// 4684: ekrandan pasife alma. Haritaya bağlı olmayan harita alanı türleri kapanır (haritadan silinen alanın konumu bağsız ve açık
// kalır); sabit konum, raf gözü, istasyon, yolda ve kişi konumu buradan kapanmaz.
export function konumKapatmaRetNedeni(k: { kod: string; tur: KonumTuru; haritaGozId: number | null; haritaAlanId: number | null; aktif: boolean }): string | null {
  if (['KABUL', 'URETIM'].includes(k.kod)) return 'Sabit konum pasife alınamaz.';
  if (k.tur === 'raf_gozu') return 'Raf gözü raftan kapatılır; rafı düzenleyin.';
  if (k.haritaGozId !== null || k.haritaAlanId !== null) return 'Bu konum Fabrika Haritası\'na bağlı; buradan pasife alınmaz.';
  if (!haritaAlaniMi(k.tur)) return 'Bu tür konum pasife alınmaz.';
  return k.aktif ? null : 'Konum zaten pasif.';
}
// Pasif konum ekrandan açılamadığı için oraya giden teslim alınamaz, sayım farkı onaylanamaz, toplama listesi bitirilemez kalırdı.
export interface KonumAcikIsi { yoldaTeslim: boolean; sayimFarki: boolean; toplamaHedefi: boolean }
export function konumPasifEngeli(k: { satirSayisi: number } & KonumAcikIsi): string | null {
  if (k.satirSayisi > 0) return 'Konumda stok var; önce taşıyın.';
  if (k.yoldaTeslim) return 'Bu konuma yolda teslim var; önce teslim alın ya da iptal edin.';
  if (k.sayimFarki) return 'Bu konumda onay bekleyen sayım farkı var; önce karara bağlayın.';
  return k.toplamaHedefi ? 'Süren bir hazırlık listesi bu konuma toplanıyor; önce listeyi bitirin ya da iptal edin.' : null;
}
export const SON_KARANTINA_UYARISI = 'Başka açık karantina konumu yok. Kapatırsanız giriş kalite kontrolü isteyen mal kabul ve karantinaya giren fason dönüşü, Fabrika Haritası\'nda karantina alanı çizilene kadar yapılamaz.';
