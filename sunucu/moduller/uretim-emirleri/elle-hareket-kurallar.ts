// 4248 E1: web'den üretim girişinin saf kuralları. Giriş terminal komutlarından geçer; burada yalnız girişe özgü sınırlar.
import { BIZDE_MUAYENE_TERMINALDE } from '#paylasilan/kaynakta-muayene.ts';
import { tarihMetni } from '#paylasilan/etiket-kodu.ts';
import { tesisGunBasi, tesisGunu, tesisSaati } from '#paylasilan/tesis-zamani.ts';

export const ELLE_BITMIS_ADIM = 'Bu adım bitmiş; elle giriş başlamamış ya da çalışan adıma yapılır. Adetler yanlışsa düzeltme yapın.';
export const ELLE_FASON = 'Fason adıma elle üretim girilmez; fason gidiş ve dönüşü Fason ekranından girilir.';
export const ELLE_ISTASYONSUZ = 'İstasyonu atanmamış adıma üretim girilmez; önce adımın kaynağını seçin.';
export const ELLE_ZAMAN_SIRASI = 'Başlangıç bitişten önce olmalı.';
export const ELLE_ZAMAN_ILERI = 'Bitiş şu andan ileri olamaz.';
export const ELLE_ZAMAN_ESKI = 'Elle giriş en çok 31 gün öncesine yapılır; daha eski iş için Geçmiş girişi kullanın.';
export const ELLE_SURE_UZUN = 'Bir giriş en çok 7 gün sürebilir; daha uzun işi parçalara bölün.';
export const ELLE_HURDA_NEDENI = 'Hurda girilen satırda hurda nedeni seçilmelidir.';
export const ELLE_NEDEN_FAZLA = 'Hurda girilmeyen satırda hurda nedeni olmaz.';
export const ELLE_OPERATOR = 'Operatör bulunamadı ya da pasif.';
export const ELLE_BOS = 'Sağlam ya da hurda adedi girin.';

const GUN_MS = 24 * 60 * 60 * 1000;

const SAATLI = /T/;

// 4275 madde 1-3: girilen zamanlardan sayım ve başlama anı. Yalnız tarih tesis günüdür: başlangıçta günün başı, bitişte günün sonu
// (gün bugünse giriş anı). Sayım anı: bitiş; bitiş boşsa saatli başlangıç; ikisi de yoksa giriş anı. Başlama: başlangıç, yoksa sayım anı.
// Süre ve makine kullanımı yalnız iki saat de verildiyse yazılır (aralik).
export interface ElleZamanlari { sayim: number; baslama: number; aralik: { bas: number; bit: number } | null }

export function elleZamanlari(
  simdiMs: number, baslangic: string | null, bitis: string | null,
): ElleZamanlari | { ileti: string; alan: 'baslangic' | 'bitis' } {
  const bugun = tesisGunu(simdiMs);
  const basAni = baslangic === null ? null : SAATLI.test(baslangic) ? Date.parse(baslangic) : tesisGunBasi(baslangic);
  const bitAni = bitis === null ? null
    : SAATLI.test(bitis) ? Date.parse(bitis)
    : bitis === bugun ? simdiMs : tesisGunBasi(sonrakiGun(bitis)) - 1;
  if (bitAni !== null && bitAni > simdiMs) return { ileti: ELLE_ZAMAN_ILERI, alan: 'bitis' };
  if (basAni !== null && basAni > simdiMs) return { ileti: ELLE_ZAMAN_ILERI, alan: 'baslangic' };
  const sayim = bitAni ?? (baslangic !== null && SAATLI.test(baslangic) ? basAni! : simdiMs);
  const baslama = basAni ?? sayim;
  if (baslama > sayim || (basAni !== null && bitAni !== null && !(basAni < bitAni))) return { ileti: ELLE_ZAMAN_SIRASI, alan: 'bitis' };
  if (baslama < simdiMs - 31 * GUN_MS) return { ileti: ELLE_ZAMAN_ESKI, alan: basAni === null ? 'bitis' : 'baslangic' };
  if (sayim - baslama > 7 * GUN_MS) return { ileti: ELLE_SURE_UZUN, alan: 'bitis' };
  const ikiSaat = baslangic !== null && bitis !== null && SAATLI.test(baslangic) && SAATLI.test(bitis);
  return { sayim, baslama, aralik: ikiSaat ? { bas: basAni!, bit: bitAni! } : null };
}

function sonrakiGun(tarih: string): string {
  const [y, a, g] = tarih.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, a - 1, g + 1)).toISOString().slice(0, 10);
}

// Başlamayı yalnız günüyle yazılmış bir giriş mi verdi: elle girişin başlangıç günü (günün başı), başlangıcı boşsa bitiş gününün kayıt anı,
// Geçmiş girişte adımın kendi başlaması (o uç yalnız gün alır, saati kendisi yazar).
export interface GunluBaslama { baslangicGun: string | null; an: string | null }
export const baslamaGunluMu = (baslama: string | null, girisler: readonly GunluBaslama[]): boolean => baslama !== null
  && girisler.some((g) => (g.baslangicGun !== null ? tesisGunBasi(g.baslangicGun) : g.an === null ? null : Date.parse(g.an)) === Date.parse(baslama));

// 4924 D3: üretim, hammaddenin mal kabulünden önce olamaz. Karşılaştırılan başlangıçtır (yoksa bitiş); alan saatliyse an, yalnız günse gün
// ile. Emrin en erken mal kabulüne bakılır; bu girişin tükettiği parti daha geç geldiyse (emrin eski partisi olsa da) ona.
export interface HammaddeGirisi { lotNo: string; malKabulZamani: string; tuketildi: boolean }
export function hammaddeOnceIhlali(zaman: { baslangic: string | null; bitis: string | null }, girisler: readonly HammaddeGirisi[]): string | null {
  const uretim = zaman.baslangic ?? zaman.bitis;
  if (uretim === null) return null;
  const saatli = SAATLI.test(uretim);
  const sirali = girisler.map((g) => ({ ...g, an: Date.parse(g.malKabulZamani) })).sort((a, b) => a.an - b.an);
  const gec = (g: { an: number }): boolean => (saatli ? g.an > Date.parse(uretim) : tesisGunu(g.an) > uretim);
  const giris = sirali.findLast((g) => g.tuketildi && gec(g)) ?? sirali.slice(0, 1).find(gec);
  if (giris === undefined) return null;
  const okunan = (an: number): string => { const m = tesisSaati(an); return `${tarihMetni(m)} ${m.slice(11)}`; };
  return `Hammadde girişi ${okunan(giris.an)} (parti ${giris.lotNo}), üretim ${saatli ? okunan(Date.parse(uretim)) : tarihMetni(uretim)}: üretim hammaddeden önce görünüyor.`;
}

// 4275 madde 4: girişten sonra adımın toplamı adıma giren adedi aşamaz; eşitse adım biter.
export const elleGirenAsimi = (kalan: number): string =>
  kalan <= 0 ? 'Bu adıma giren adedin tamamı sayılmış; fazlası girilemez.' : `Girilen adet adıma giren adedi aşıyor; en çok ${kalan} adet girilebilir.`;
// 4394 madde 3: adıma hiç parça girmemişse (önceki adım sayılmamış) aşım değil sıra sorunudur; ileti önce girilecek adımı söyler.
export const elleTersSira = (oncekiOpNo: number | null): string =>
  `Önceki adım${oncekiOpNo === null ? '' : ` (OP ${String(oncekiOpNo)})`} henüz parça vermedi; önce onu girin.`;
export const elleAsimIletisi = (giren: number, once: number, oncekiOpNo: number | null): string =>
  (giren === 0 ? elleTersSira(oncekiOpNo) : elleGirenAsimi(giren - once));
// 4275 (kart madde 6): Uyarıyla geç'li engeller girişten önce tek listede onaylanır.
export const elleEngelOnayiMetni = (n: number): string => `Giriş ${n} engeli uyarıyla geçecek; listeyi onaylayınca yazılır.`;
export const elleGecilenlerMetni = (adlar: readonly string[]): string => `Uyarıyla geçilen engel: ${adlar.join(', ')}.`;
export const ELLE_BITMEDI = 'Adım giren adede ulaştı ama bitirilemedi; adım açık kaldı:';
export const ELLE_BASKASI_ACIK = 'Adım giren adede ulaştı; adımda açık çalışma olduğu için terminalden bitirilir.';

export function elleAdetIhlali(g: { saglam: number; hurda: number; hurdaNedeniId: number | null }): { ileti: string; alan: 'saglam' | 'hurdaNedeniId' } | null {
  if (g.saglam === 0 && g.hurda === 0) return { ileti: ELLE_BOS, alan: 'saglam' };
  if (g.hurda > 0 && g.hurdaNedeniId === null) return { ileti: ELLE_HURDA_NEDENI, alan: 'hurdaNedeniId' };
  if (g.hurda === 0 && g.hurdaNedeniId !== null) return { ileti: ELLE_NEDEN_FAZLA, alan: 'hurdaNedeniId' };
  return null;
}

export function elleAdimIhlali(a: { durum: 'bekliyor' | 'calisiyor' | 'tamam' | 'iptal'; fason: boolean; istasyonId: number | null; muayene?: boolean }): string | null {
  if (a.fason) return ELLE_FASON;
  if (a.muayene === true) return BIZDE_MUAYENE_TERMINALDE;
  if (a.istasyonId === null) return ELLE_ISTASYONSUZ;
  if (a.durum === 'tamam') return ELLE_BITMIS_ADIM;
  return null;
}

// E1b: satırdaki Düzelt. Yalnız terminal ya da elle yazılmış sağlam/hurda sayımı düzeltilir; başka yolun kendi geri alması vardır
// (SmartES kendi kaydında, Kalite Merkezi kararında, Geçmiş giriş Geri al'da: düzeltmeden sonra Geri al eski adedi ters yazardı).
export const DUZELT_SAYIM_YOK = 'Düzeltilecek sayım bulunamadı.';
export const DUZELT_TUR = 'Yalnız sağlam ve hurda sayımı düzeltilir.';
export const DUZELT_DUZELTME = 'Düzeltme ve kalite kararı satırı düzeltilmez; asıl sayım satırını düzeltin.';
export const DUZELT_MUAYENE = 'Kaynağında muayenede sayılan adet karardır; Kalite Merkezi\'nde kararı geri alıp yeniden yazın.';
export const DUZELT_KALITE = 'Hatalı parça kararıyla yazılan sayım Kalite Merkezi\'nde düzeltilir.';
export const DUZELT_SMARTES = 'SmartES sayımı SmartES üzerinden düzeltilir.';
export const DUZELT_TELAFI = "SmartES'in saydığı operasyona CORE'dan yazılan adet Üretim girişi tablosunda değiştirilir.";
export const DUZELT_GECMIS = 'Geçmiş girişle yazılan sayım, Geçmiş girişin Geri al\'ıyla düzeltilir.';
export const DUZELT_ACILIS = 'SmartES’ten devralınan açılış adedi buradan azaltılmaz.';
export const DUZELT_KAYNAKSIZ = 'Kaynağı ya da adımı bilinmeyen eski sayım burada düzeltilmez.';
export const DUZELT_EMIR = 'İptal edilmiş ya da arşivdeki emrin sayımı düzeltilmez.';
export const DUZELT_YETKI = 'Terminalin ve SmartES’in sayımını düzeltmek için sayım düzeltme yetkisi gerekir.';
export const DUZELT_DEGISIKLIK_YOK = 'Adet ve hurda nedeni aynı; değişiklik yok.';
export const DUZELT_SONRAKI = 'Sonraki adım bu adetten fazlasını işledi; önce onu düzeltin.';
export const DUZELT_EKSI = 'Bu düzeltme operasyonun adedini eksiye indiriyor; en çok operasyonun şimdiki toplamı kadar azaltılabilir.';
export const YENIDEN_YAZ_TUR = 'Kaydı düzelt satırın türünde yazılır (sağlam satıra sağlam, hurda satırına hurda); öteki adet 0 olmalı.';
export const YENIDEN_YAZ_SURE_ESKIDE = 'Makine süresi eski kayıtta kaldı; öteki satır da düzeltilince taşınır.';
export const DUZELT_NOTR_ZATEN = 'Satır zaten nötrlenmiş (adedi 0); yeniden girmek için yeni üretim girişi yazın.';

export interface DuzeltilecekSayimOzeti {
  tur: string; duzeltme: boolean; kaynak: string | null; kaliteAdimi: boolean; isEmriId: number | null;
}

// telafi (4770 D4): SmartES'in saydığı adımın toplamı tablodan değişiyor; SmartES sayımı ve telafi yalnız o yolda azalır, SmartES'e göre farkı
// telafi defteri tutar.
export function elleDuzeltmeIhlali(s: DuzeltilecekSayimOzeti, emir: { durum: string; arsiv: boolean }, telafi = false): string | null {
  if (s.tur !== 'saglam' && s.tur !== 'hurda') return DUZELT_TUR;
  if (s.duzeltme) return DUZELT_DUZELTME;
  if (s.kaliteAdimi) return DUZELT_KALITE;
  if (s.kaynak === 'smartes' && !telafi) return DUZELT_SMARTES;
  if (s.kaynak === 'telafi' && !telafi) return DUZELT_TELAFI;
  if (s.kaynak === 'gecmis') return telafi ? DUZELT_ACILIS : DUZELT_GECMIS;
  if (s.kaynak === null || s.isEmriId === null) return DUZELT_KAYNAKSIZ;
  if (emir.durum === 'iptal' || emir.arsiv) return DUZELT_EMIR;
  return null;
}

// Elle yazılan sayımı üretim ekleyen düzeltir; terminalin ve SmartES'in sayımı sayım düzeltme yetkisi ister (yetki genişlemez).
export function elleDuzeltmeYetkiIhlali(kaynak: string | null, sayimDuzeltebilir: boolean): string | null {
  return (kaynak === 'terminal' || kaynak === 'smartes') && !sayimDuzeltebilir ? DUZELT_YETKI : null;
}

// Sonraki adımın işlediği girenini aşmamalı: düzeltmeden önce de aşan adım (eski veri) düzeltmeyle daha çok aşmadıkça engel değildir.
export function sonrakiAsimIhlali(once: ReadonlyMap<number, number>, sonra: ReadonlyMap<number, number>): string | null {
  for (const [id, asim] of sonra) if (asim > (once.get(id) ?? 0)) return DUZELT_SONRAKI;
  return null;
}
