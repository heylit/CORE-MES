import type { HizmetKartiIstegi } from '../../../satin-alma/disari.ts';
import * as K from '../kurallar/index.ts';
import type { KuralBaglami } from '../kurallar/index.ts';
import * as S from '../sabitler/index.ts';
import type { KatalogKarti } from '../tipler.ts';
import { ALT_BAG, kopyala, RECETE_KAYNAGI, type AltBag, type Taslak } from './durum.ts';

export interface Acilis { taslak: Taslak; adim: number; ileti: string | null; baslangicMetni?: string }

const OZET_ADIMI = 6;

export function baslangicTaslagi(b: KuralBaglami, tur: string | null): Acilis {
  const d = K.newDraft(b);
  if (tur !== null && tur in S.TURLER) d.tur = tur as Taslak['tur'];
  // Yarı mamul ve mamulde kategori yok: prototip türü seçince doğrudan ilk adıma geçer.
  const adim = d.tur === 'yarimamul' || d.tur === 'mamul' ? 1 : 0;
  void b;
  return { taslak: d, adim, ileti: null };
}

// Satın alma talebinden ya da Logo hizmet aramasından açılan hizmet kartı dolu gelir; her alan değiştirilebilir. İki kaynak da dışarıdan
// alınan hizmettir. Listede olmayan birim yazılmaz: kart kendi birim listesinden seçtirir.
export function hizmetOnDolgu(a: Acilis, i: HizmetKartiIstegi): void {
  const d = a.taslak;
  if (d.tur !== 'hizmet' || !i.ad) return;
  const tr = (s: string) => s.trim().toLocaleLowerCase('tr-TR');
  const kat = i.kategori === null ? undefined : Object.entries(S.HZ_KAT).find(([, k]) => tr(k.ad) === tr(i.kategori!))?.[0];
  d.g = { ...d.g, ...(kat === undefined ? {} : { kat }), ad: i.ad, yon: 'Alınan' };
  if (kat !== undefined) a.adim = 1;
  const birim = i.birim === null ? undefined : S.BIRIM_T.hizmet?.find((x) => tr(x) === tr(i.birim!));
  if (birim !== undefined) d.com.birim = birim;
  if (i.logoKodu !== null) d.com.eskiKod = i.logoKodu;
}

// Yazılan metinden anlaşılan kalite, form, ölçü ve seçimlerle yeni hammadde taslağı; kalite anlaşılmadıysa null.
export function metinTaslagi(metin: string, b: KuralBaglami): { taslak: Taslak; varsayilanOlcu: readonly string[] } | null {
  const p = K.metinAyristir(metin, b);
  if (!p.grade) return null;
  const t = K.hizliTaslak(p, b);
  const taslak: Taslak = { ...K.newDraft(b), fam: t.fam, cls: t.cls, grade: t.grade, stds: [], opts: kopyala(t.opts) };
  if (t.form) {
    taslak.form = t.form;
    taslak.dims = t.dims;
  }
  return { taslak, varsayilanOlcu: p.varsayilanOlcu };
}

// Katalogda bulunamayan metinle yeni kart: yazılmayan ölçü tahmin edilmez, boş kalır ve eksik adım açılır.
export function metindenAcilis(a: Acilis, metin: string, b: KuralBaglami): Acilis {
  const d = a.taslak;
  if (d.tur === 'sarf') return { ...a, taslak: { ...d, adManual: true, com: { ...d.com, ad: metin } } };
  if (K.isGen(d, b)) return { ...a, taslak: { ...d, g: { ...d.g, ad: metin } } };
  const m = metinTaslagi(metin, b);
  if (!m) return { ...a, adim: 0, baslangicMetni: metin };
  const taslak = { ...m.taslak, dims: Object.fromEntries(Object.entries(m.taslak.dims).filter(([k]) => !m.varsayilanOlcu.includes(k))) };
  return { taslak, adim: K.canGo(taslak, OZET_ADIMI, b) ? OZET_ADIMI : 2, ileti: 'Yazdıkların dolduruldu; kontrol edip eksikleri tamamla.' };
}

// Kart sayfasındaki föy bölümünün sihirbaz adımı; düzenlenecek alanı olmayan bölümde null (eşdeğerler kaliteden, stok özeti stoktan gelir).
const HAMMADDE_BOLUMU: Readonly<Record<string, number>> = {
  Tanım: 1, 'Form ve ölçüler': 2, 'Durum ve işlem': 3, 'Teknik özellikler': 4, 'Ek özellikler': 4, Ticari: 5, 'Kod ve açıklamalar': 6,
};
export function bolumAdimi(x: KatalogKarti['kayit'], baslik: string, b: KuralBaglami): number | null {
  if (!K.isGen(x, b)) return HAMMADDE_BOLUMU[baslik] ?? null;
  const adimlar = K.turAdimlari(x, b);
  if (baslik === 'Kod ve açıklamalar') return adimlar.length;
  const i = adimlar.findIndex((a) => a.ad === baslik || (baslik === 'Ticari' && a.ad.startsWith('Ticari')));
  if (i >= 0) return i + 1;
  // Tanım adımı olmayan türde (sarf, demirbaş, hizmet) bu bölüm yalnız türü ve kategoriyi yazar; ikisi ilk adımdadır.
  return baslik === 'Tanım' ? 0 : null;
}

// Katalogdaki "Düzenle": bekleyen değişiklik talebi varsa talebin yeni hâli açılır; son adımdan başlanır.
export function duzenlemeTaslagi(kart: KatalogKarti, b: KuralBaglami): Acilis {
  const x = kart.kayit;
  const talepli = K.talepVar(x, b);
  const kaynak = talepli && x.talep ? { ...x.talep.yeni, id: kart.kimlik, rev: x.rev, onay: x.onay } : { ...x, id: kart.kimlik };
  const d: Taslak = { ...K.newDraft(b), ...kopyala(kaynak) };
  // Standardı hiç seçilmemiş eski kart öyle kalır (3633); yeni taslağın varsayılanı ona yazılmaz.
  if (kart.kayit.standart === undefined && !(talepli && x.talep?.yeni.standart !== undefined)) delete d.standart;
  d.kodManual = true;
  d.adManual = x.adManual !== false && x.com.ad !== K.autoAd(d, b);
  const adim = K.isGen(d, b) ? K.turAdimlari(d, b).length : 6;
  return { taslak: d, adim, ileti: talepli ? 'Bekleyen değişiklik talebi üzerinden düzenliyorsun.' : null };
}

// "Revizyon ekle" (3438 a): yürürlükteki kartın kopyası; çizim revizyonu boşalır, reçete ve rota kaynağı kopyalanan karttır.
// Kaydedilince ana kartın altına bağlanır.
export function revizyonTaslagi(kaynak: KatalogKarti, ana: KatalogKarti, b: KuralBaglami): Acilis {
  const a = kopyaTaslagi(kaynak, b);
  const d = a.taslak;
  d.g = { ...d.g, rev: '' };
  d[ALT_BAG] = { anaKimlik: ana.kimlik, anaKod: ana.kayit.com.kod } satisfies AltBag;
  d[RECETE_KAYNAGI] = { no: kaynak.no, ad: `${kaynak.kayit.com.kod} ${kaynak.kayit.com.ad}`.trim() };
  return { taslak: d, adim: a.adim, ileti: `${ana.kayit.com.kod} için yeni revizyon. Çizim revizyonunu (ör. R03) girip kaydet; kart ana kartın altına revizyon olarak bağlanır.` };
}

// "Kopyasını oluştur" ve "Şablon yap": kimlik, revizyon, onay, mükerrer onayı ve türetilen kod alanları kopyaya geçmez.
export function kopyaTaslagi(kart: KatalogKarti, b: KuralBaglami): Acilis {
  const d: Taslak = { ...K.newDraft(b), ...kopyala(kart.kayit) };
  if (kart.kayit.standart === undefined) delete d.standart;
  delete d.id;
  delete d.updatedAt;
  delete d.rev;
  delete d.onay;
  delete d.mukerrerOnay;
  // Karttan kalkan alan (5784): eski kartta durur, kopyaya görünmeden geçmez.
  if (d.g) delete d.g.cikisOp;
  d.acManual = [false, false, false];
  delete d.com.tkod;
  delete d.com.ac1;
  delete d.com.ac2;
  delete d.com.ac3;
  d.kodManual = false;
  d.adManual = false;
  d.com.kod = '';
  d.com.ad = '';
  void b;
  return { taslak: d, adim: K.isGen(d, b) ? 1 : 2, ileti: 'Kopya oluşturuldu. Ölçüleri değiştirip yeni kod olarak kaydedebilirsin.' };
}

// 4364 (kullanıcı kararı 10.12): "Kopyala" yalnız ERP kodunu taşımaz; teknik resim no, revizyon ve müşteri kodu kopyaya geçer. Aynı
// kalırsa kayıtta bugünkü mükerrer uyarısı çıkar ve gerekçeyle geçilir. Revizyon ekle ve şablon ERP kodunu da korur.
export function kopyalaAcilisi(kart: KatalogKarti, b: KuralBaglami): Acilis {
  const a = kopyaTaslagi(kart, b);
  const d = a.taslak;
  delete d.com.eskiKod;
  // Kaynak kartın bekleyen değişiklik talebi kopyanın değil kaynağındır.
  delete d.talep;
  return { ...a, ileti: 'Kopya oluşturuldu; ERP kodu boş. Teknik resim no ve revizyon aynı kalırsa kayıtta mükerrer uyarısı çıkar.' };
}

