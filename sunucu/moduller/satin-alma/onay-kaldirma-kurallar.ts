// 5124: talep onayını kaldırma ve bütün alanları düzenleme kuralları (saf). Teklif, istek ve karar silinmez; değişen kalemin fiyatı işaretlenir.
import type { KalemKilidi, TalebimiDuzenleYazimi, TalepDegisimi, TalepDurumu, TalepKaydi as Talep, TalepYazimi } from '#paylasilan/sozlesme/satin-alma.ts';
import { icerigiOnayli, ILETILER, izi, kararGecerliOnayliMi, kararDegistiMi, ondalikKiyas, secilenSatirlar, talepOnayiHali } from './kurallar.ts';

type Kalem = TalepYazimi['kalemler'][number];
type Fiyat = TalepYazimi['teklifler'][number]['fiyatlar'][number];

// "Onayı kaldır" yalnız onaylanmış, sürdürülebilir talepte vardır; undefined: bu talepte böyle bir işlem yok, metin: var ama şimdi kapalı.
export interface OnayKaldirmaOlgusu { onayAyari: boolean; fisLogoda: boolean; guncellemeAcik: boolean }
export function onayKaldirmaReddi(
  t: Pick<Talep, 'durum' | 'birlesme' | 'talepOnaylari' | 'karar' | 'siparisOnerisi'>, o: OnayKaldirmaOlgusu,
): string | null | undefined {
  if (!o.onayAyari || t.birlesme != null || t.durum === 'iptal' || t.durum === 'talep_onayda' || talepOnayiHali(t.talepOnaylari ?? []) !== 'onay') return undefined;
  if (t.durum === 'siparis_verildi' || t.durum === 'teslim_alindi' || (t.karar?.siparisler ?? []).length > 0) return ILETILER.onayKaldirmaSiparis;
  if (t.siparisOnerisi != null) return ILETILER.onayKaldirmaOneri;
  if (o.guncellemeAcik) return ILETILER.onayKaldirmaGuncelleme;
  return o.fisLogoda ? ILETILER.onayKaldirmaLogo : null;
}
export const guncellemeAcikMi = (grup: readonly { id: string; durum: string }[] | undefined, id: string): boolean =>
  (grup ?? []).some((x) => x.id !== id && !['siparis_verildi', 'teslim_alindi', 'iptal'].includes(x.durum));
export const fiyatOnayiVarMi = (t: Pick<Talep, 'durum' | 'onaylar' | 'karar'>): boolean => t.durum === 'onayda' || (t.karar !== null && kararGecerliOnayliMi(t));

// Yeniden onaylanan (ya da ayar kapalıyken sürdürülen) talep kaldığı yere döner. Fiyat kararı duruyorsa yeniden onaylanacağı için değerlendirmedir.
export function donusDurumu(t: Pick<Talep, 'teklifler' | 'teklifIstekleri' | 'karar'>): 'taslak' | 'teklif_isteniyor' | 'degerlendirme' {
  if (t.karar !== null || t.teklifler.length > 0) return 'degerlendirme';
  return t.teklifIstekleri.length > 0 ? 'teklif_isteniyor' : 'taslak';
}

// Onaylı talebin içeriği genel kayıtla değişmez: kalem eklenmez, çıkmaz; kart, ad, açıklama, birim, miktar, emir ve proje aynı kalır.
const miktarAyni = (a: string | null, b: string | null): boolean => (a === null || b === null ? a === b : ondalikKiyas(a, b) === 0);
// Kart bekleyen kaleme satın almanın kart bağlaması içerik değişikliği değildir (ad karttan gelir); miktar ve birim yine aynı kalır.
const yalinBirim = (x: string): string => x.trim().toLocaleLowerCase('tr-TR');
export const kalemDegistiMi = (a: Kalem, b: Kalem): boolean => a.katalogId === null && b.katalogId !== null
  ? a.ozellik !== b.ozellik || yalinBirim(a.birim) !== yalinBirim(b.birim) || !miktarAyni(a.miktar, b.miktar)
  : a.katalogId !== b.katalogId || a.ad !== b.ad || a.ozellik !== b.ozellik || a.birim !== b.birim || !miktarAyni(a.miktar, b.miktar);
export function onayliIcerikReddi(
  eski: Pick<Talep, 'kalemler' | 'uretimEmriId' | 'projeId'>, yeni: Pick<TalepYazimi, 'kalemler' | 'uretimEmriId' | 'projeId'>,
): string | null {
  const once = new Map(eski.kalemler.map((x) => [x.id, x]));
  const ayni = yeni.kalemler.length === eski.kalemler.length && yeni.kalemler.every((x) => { const e = once.get(x.id); return e !== undefined && !kalemDegistiMi(e, x); })
    && yeni.uretimEmriId === eski.uretimEmriId && (yeni.projeId ?? null) === (eski.projeId ?? null);
  return ayni ? null : ILETILER.onayliIcerik;
}

// Fiyatı etkileyen değişiklik 'fiyat', yalnız termin değişikliği 'termin'. Yeni kalemin eski fiyatı yoktur, işaretlenmez.
export function kalemDegisimleri(
  eski: readonly Kalem[], yeni: readonly Kalem[], ek: { fiyat: ReadonlySet<string>; termin: ReadonlySet<string> } = { fiyat: new Set(), termin: new Set() },
): Map<string, TalepDegisimi> {
  const once = new Map(eski.map((x) => [x.id, x]));
  return new Map(yeni.flatMap((x): [string, TalepDegisimi][] => {
    const e = once.get(x.id);
    if (e === undefined) return [];
    if (ek.fiyat.has(x.id) || kalemDegistiMi(e, x)) return [[x.id, 'fiyat']];
    return ek.termin.has(x.id) ? [[x.id, 'termin']] : [];
  }));
}

const sayi = (x: string | null | undefined): number | null => (x == null ? null : Number(x));
const fiyatIzi = (f: Fiyat): string => izi([sayi(f.birimFiyat), sayi(f.iskontoYuzdesi), sayi(f.enAzMiktar), f.alternatif ?? null,
  (f.basamaklar ?? []).map((b) => [Number(b.esik), Number(b.birimFiyat)]).sort((a, b) => a[0]! - b[0]!)]);
// İşaret yalnız burada konur ve kalkar: fiyat yenilenince 'fiyat', teslim süresi de yenilenince 'termin' kalkar; ilgisiz kayıtta durur.
// gelen: sunucu alternatifi yeniden hesaplamadan önceki satırlar; kart değişince düşen alternatif firmanın fiyatı yenilemesi değildir.
export function talepDegisiminiYaz<T extends Pick<TalepYazimi, 'teklifler'>>(
  eski: Pick<TalepYazimi, 'teklifler'>, yeni: T, degisimler: ReadonlyMap<string, TalepDegisimi>, gelen: Pick<TalepYazimi, 'teklifler'> = yeni,
): T {
  const teklifler = new Map(eski.teklifler.map((q) => [q.id, q]));
  const gelenler = new Map(gelen.teklifler.flatMap((q) => q.fiyatlar.map((f) => [`${q.id}:${f.kalemId}`, fiyatIzi(f)])));
  return {
    ...yeni,
    teklifler: yeni.teklifler.map((q) => {
      const eq = teklifler.get(q.id);
      return {
        ...q,
        fiyatlar: q.fiyatlar.map((f) => {
          const { talepDegisimi: _istemci, ...satir } = f;
          const e = eq?.fiyatlar.find((x) => x.kalemId === f.kalemId);
          if (eq === undefined || e === undefined || (fiyatIzi(e) !== fiyatIzi(f) && fiyatIzi(e) !== gelenler.get(`${q.id}:${f.kalemId}`))) return satir;
          const terminYeni = (e.terminGun ?? null) !== (f.terminGun ?? null) || eq.terminGun !== q.terminGun;
          const onceki = e.talepDegisimi === 'termin' && terminYeni ? undefined : e.talepDegisimi;
          const simdi = degisimler.get(f.kalemId);
          const sonuc = onceki === 'fiyat' || simdi === 'fiyat' ? 'fiyat' : simdi ?? onceki;
          return sonuc === undefined ? satir : { ...satir, talepDegisimi: sonuc };
        }),
      };
    }),
  };
}

// Talep değiştikten sonra eski fiyata dayanan karar verilmez, onaya gitmez, onaylanmaz ve siparişe çevrilmez.
export function degisenKalemReddi(
  eski: Pick<TalepYazimi, 'durum' | 'karar'>, yeni: Pick<TalepYazimi, 'durum' | 'karar' | 'teklifler' | 'kalemler'>, onaylandi: boolean,
): string | null {
  const ileri = (yeni.durum === 'onayda' || yeni.durum === 'siparis_verildi') && yeni.durum !== eski.durum;
  if (!ileri && !onaylandi && !kararDegistiMi(eski.karar as Talep['karar'], yeni.karar as Talep['karar'])) return null;
  const satir = secilenSatirlar(yeni).find((f) => f.talepDegisimi === 'fiyat');
  return satir === undefined ? null : ILETILER.degisenKalemSecilemez(yeni.kalemler.find((x) => x.id === satir.kalemId)?.ad ?? '');
}
// Onayı kaldırılıp düzenlenen talepte karardan sonra eklenen kalem kararın dışında kalabilir; fiyatsız kalemle onaya gidilmez.
export function fiyatsizKalemReddi(
  eski: Pick<Talep, 'durum' | 'talepOnaylari'>, yeni: Pick<TalepYazimi, 'durum' | 'karar' | 'teklifler' | 'kalemler'>,
): string | null {
  if (yeni.durum !== 'onayda' || eski.durum === 'onayda' || yeni.karar === null || !(eski.talepOnaylari ?? []).some((x) => x.onayKaldirma !== undefined)) return null;
  const fiyatli = new Set(secilenSatirlar(yeni).map((f) => f.kalemId));
  const eksik = yeni.kalemler.find((x) => !fiyatli.has(x.id));
  return eksik === undefined ? null : ILETILER.fiyatsizKalemOnayda(eksik.ad);
}

// İçerik düzenlemesinde satın almanın kaydı talebin kalemlerine uydurulur: silinen kalemin fiyatı, payı ve isteği düşer, yeni kalem kalem seçimli
// isteğe girer (gönderilmemiş olarak). Dayanacağı fiyat kalmayan karar kalkar.
export function satinAlmayiUydur(
  eski: Pick<Talep, 'teklifler' | 'teklifIstekleri' | 'karar' | 'senaryolar' | 'kalemler'>, kalemler: readonly { id: string }[],
): Pick<TalepYazimi, 'teklifler' | 'teklifIstekleri' | 'karar' | 'senaryolar'> {
  const kalan = new Set(kalemler.map((x) => x.id));
  const onceki = new Set(eski.kalemler.map((x) => x.id));
  const yeniler = kalemler.filter((x) => !onceki.has(x.id)).map((x) => x.id);
  const teklifler = (eski.teklifler as TalepYazimi['teklifler']).map((q) => ({ ...q, fiyatlar: q.fiyatlar.filter((f) => kalan.has(f.kalemId)) }));
  const karar = eski.karar === null ? null : { ...eski.karar, bolunme: eski.karar.bolunme.filter((b) => kalan.has(b.kalemId)) };
  const dayanir = karar !== null && (karar.mod === 'tek' ? (teklifler.find((q) => q.id === karar.teklifId)?.fiyatlar.length ?? 0) > 0 : karar.bolunme.length > 0);
  return {
    teklifler, karar: dayanir ? karar : null,
    teklifIstekleri: eski.teklifIstekleri.flatMap((r) => {
      if (r.kalemIdleri == null) return [r];
      const secim = [...r.kalemIdleri.filter((x) => kalan.has(x)), ...yeniler];
      if (secim.length > 0) return [{ ...r, kalemIdleri: secim }];
      // Teklif vermiş firmanın isteği kayıttan düşmez; seçimi boş kalır.
      return eski.teklifler.some((q) => q.firmaId === r.firmaId) ? [{ ...r, kalemIdleri: null }] : [];
    }),
    senaryolar: eski.senaryolar.map((x) => ({ ...x, paylar: x.paylar.filter((p) => kalan.has(p.kalemId)), dengeler: x.dengeler.filter((d) => kalan.has(d.kalemId)) })),
  };
}

// Kalemin bağı: fason iş emri, satış siparişi ya da birleştirilen kaynak talep. Bağlı kalemde bağ, miktar ve uygulanan malzeme değişmez;
// satışta kart siparişinki, kaynakta her şey kaynağındır. Fason kalemin hizmet kartı değişir (partinin belgesi karta bağlı olduğundan orada değişmez).
export const KILIT_NEDENLERI: Readonly<Record<KalemKilidi, string>> = { fason: ILETILER.kilitFason, satis: ILETILER.kilitSatis, birlesik: ILETILER.kilitBirlesik };
export interface KilitliKalem { id: string; ad: string; malzemeNo: number | null; birim: string; miktar: string | null; uygulananNo: number | null; kilit: KalemKilidi | null; kartKilitli: boolean }
// 5591: fasonun kilitli miktarı parça adedidir. Hizmet kartı başka birimle alınıyorsa (saat, kg) o miktarı emir bilmez, talepte yazılır;
// adede dönünce miktar yine işin adedidir (fasonAdedi: kalem kimliğiyle; işi kapanan kalem yoktur).
export const adetMi = (birim: string): boolean => birim.trim().toLocaleLowerCase('tr-TR') === 'adet';
export function kilitliKalemReddi(
  eski: readonly KilitliKalem[], gelen: TalebimiDuzenleYazimi['kalemler'], kartBirimi: ReadonlyMap<number, string>, fasonAdedi: ReadonlyMap<string, number>,
): { ileti: string; sira: number } | null {
  const once = new Map(eski.map((x) => [x.id, x]));
  for (const [sira, g] of gelen.entries()) {
    const e = g.id === null ? undefined : once.get(g.id);
    if (e === undefined || e.kilit === null) continue;
    const kartDegisti = g.malzemeNo !== e.malzemeNo || (g.malzemeNo === null && (g.ad !== e.ad || g.birim !== e.birim));
    const birim = !kartDegisti ? e.birim : g.malzemeNo === null ? g.birim : kartBirimi.get(g.malzemeNo) ?? e.birim;
    const miktarKilitli = e.kilit !== 'fason' || (adetMi(e.birim) && adetMi(birim));
    if (e.kilit === 'fason' && !adetMi(e.birim) && adetMi(birim)) {
      const adet = fasonAdedi.get(e.id);
      if (adet === undefined) return { ileti: ILETILER.fasonAdediYok(e.ad), sira };
      if (!miktarAyni(g.miktar, String(adet))) return { ileti: ILETILER.fasonAdedi(e.ad, adet), sira };
    }
    if ((miktarKilitli && !miktarAyni(g.miktar, e.miktar)) || g.uygulananMalzemeNo !== e.uygulananNo || (e.kartKilitli && kartDegisti)) {
      return { ileti: ILETILER.baglantiliKalem(e.ad, KILIT_NEDENLERI[e.kilit]), sira };
    }
  }
  return null;
}
export const kalemKilidi = (b: { isEmriId: number | null; dieId: number | null; satisSiparisSatiriId?: number | null } | undefined, birlesik: boolean): KalemKilidi | null =>
  (birlesik ? 'birlesik' : b === undefined ? null : b.isEmriId !== null || b.dieId !== null ? 'fason' : b.satisSiparisSatiriId != null ? 'satis' : null);

// Çizim de talebin içeriğidir: onaylı talepte sipariş verilene kadar yalnız onay kaldırılınca eklenir ve kaldırılır (sonrasında satın alma
// siparişe çizim ekleyebilir); onay beklerken çizim eklenmez ve kaldırılmaz. Yayındaki yeni revizyona "Güncelle" bu kuralın dışındadır.
// Talep açılırken seçilen çizimler talep kaydedildikten sonra bağlanır; talep o anda ilk onayını bekler, bu yüzden sahibi o ana kadar ekler.
export const ilkOnayiBekliyor = (t: Pick<Talep, 'durum' | 'talepOnaylari'>): boolean =>
  t.durum === 'talep_onayda' && (t.talepOnaylari ?? []).length > 0 && (t.talepOnaylari ?? []).every((x) => x.tur === 'gonder' || x.onayKaldirma === 'duzenleme');
export function cizimIcerikReddi(t: Pick<Talep, 'durum' | 'talepOnaylari'>, onayAyari: boolean, islem: 'ekle' | 'kaldir', sahip: boolean): string | null {
  if (t.durum === 'talep_onayda' && talepOnayiHali(t.talepOnaylari ?? []) === 'bekliyor') return islem === 'ekle' && sahip && ilkOnayiBekliyor(t) ? null : ILETILER.talepOnayiDuzenleme;
  const sipariseKadar = t.durum === 'taslak' || t.durum === 'teklif_isteniyor' || t.durum === 'degerlendirme' || t.durum === 'onayda';
  return sipariseKadar && icerigiOnayli(t, onayAyari) ? ILETILER.onayliCizim : null;
}
// Çizim talep düzeyindedir: değişince bütün kalemlerin fiyatı ve isteği eskir. Onaydaki ve siparişteki talepte fiyat artık sabittir.
export const cizimFiyatiEskitirMi = (t: Pick<Talep, 'durum'>): boolean => t.durum === 'talep_onayda' || t.durum === 'teklif_isteniyor' || t.durum === 'degerlendirme';

export type DonusDurumu = Extract<TalepDurumu, 'taslak' | 'teklif_isteniyor' | 'degerlendirme'>;
