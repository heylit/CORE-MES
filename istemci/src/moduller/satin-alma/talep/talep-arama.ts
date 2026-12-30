import type { MusteridenBeklenen, OnTalep, Talebim } from '#paylasilan/sozlesme/satin-alma.ts';
import { sadelestir } from '../../../ortak/veri/arama-metni.ts';
import { tarihMetni } from '../../../ortak/veri/zaman-metni.ts';
import type { LogoSatiri } from '../ekran/logo-satiri.tsx';

// Talepler listesinin araması (5449): yazılan her sözcük satırın bütün bilgisinde aranır; sıra, büyük küçük ve Türkçe harf gözetilmez.
// Yalnız sunucunun bu kişiye gönderdiği alanlara bakılır: görülmeyen alan (başkasının talebinde kart kodu gibi) gelmediği için bulunmaz.
type Metin = string | null | undefined;
type Kalem = Talebim['kalemler'][number];
export interface AramaKaynagi { metinler: readonly Metin[]; gunler: readonly Metin[] }
export interface AramaAlani { metin: string; gunler: string }

// Gün yalnız noktalı yazılınca aranır ("14.02", "02.2027"); "12" yazan, ayın 12'sindeki bütün talepleri görmesin.
const TARIH = /^\d{1,2}\.[\d.]*$/;
// Tam yazılmış gün tek haneli ya da eğik çizgili de olabilir ("5.3.2027", "05/03/2027").
const TAM_GUN = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/;
const gunYazimi = (s: string): string | null => {
  const m = TAM_GUN.exec(s);
  return m ? `${m[1]!.padStart(2, '0')}.${m[2]!.padStart(2, '0')}.${m[3]!}` : TARIH.test(s) ? s : null;
};
const birlestir = (l: readonly Metin[]): string => sadelestir(l.filter(Boolean).join(' '));

// Ekrandan kopyalanan "KOD · ad" ve virgülle ayrılan sözcükler de bulunsun: harfi ve rakamı olmayan parça sözcük değildir.
export const aramaSozcukleri = (ara: string): string[] =>
  sadelestir(ara).split(' ').map((s) => s.replace(/^[,;]+|[,;]+$/g, '')).filter((s) => /[\p{L}\p{N}]/u.test(s));
export const aramaAlani = (k: AramaKaynagi, ekrandaYazan: readonly Metin[]): AramaAlani =>
  ({ metin: birlestir([...k.metinler, ...ekrandaYazan]), gunler: birlestir(k.gunler.map((g) => (g ? tarihMetni(g.slice(0, 10)) : null))) });
export const aramadaVar = (sozcukler: readonly string[], a: AramaAlani): boolean =>
  sozcukler.every((s) => { const g = gunYazimi(s); return a.metin.includes(s) || (g !== null && a.gunler.includes(g)); });

export const kalemAramasi = (k: Kalem): AramaKaynagi => ({
  metinler: [k.ad, k.malzeme?.kod, k.aciklama, k.uygulanan, k.uygulananKod, k.uygulananAd, k.fasonAdim, k.uretimEmriNo, k.iptalEmirNo],
  gunler: [k.ihtiyacTarihi, k.siparisTermini],
});

const firmaAdlari = (t: Talebim): string[] => [...new Set([t.musteri, ...(t.tedarikciler ?? [])].filter((f) => f !== undefined && f !== null))];
// Talebin kendi satırında yazanlar; `acilis`: talebin açıldığı günün tesisteki tarihi; `firmali`: müşteri ve tedarikçi adları da.
export const talepBasiAramasi = (t: Talebim, acilis: string, firmali = true): AramaKaynagi => ({
  metinler: [t.no, t.baslik, t.aciklama, t.talepEdenAdi, t.kategori, t.proje?.kod, t.proje?.ad, t.uretimEmriNo, t.rfqNo, t.birlesme?.no, ...(firmali ? firmaAdlari(t) : []),
    ...(t.siparisler ?? []).map((s) => s.no), ...(t.onaylar ?? []).map((o) => o.ad)],
  gunler: [acilis, t.ihtiyacTarihi],
});
export function talepAramasi(t: Talebim, acilis: string, firmali = true): AramaKaynagi {
  const hepsi = [talepBasiAramasi(t, acilis, firmali), ...t.kalemler.map(kalemAramasi)];
  return { metinler: hepsi.flatMap((x) => x.metinler), gunler: hepsi.flatMap((x) => x.gunler) };
}

// Talep satırında görünmeyen sözcüğü taşıyan kalemler: talep bu yüzden listededir, kalemleri açılıp bunlar işaretlenir.
export function eslesenKalemler(sozcukler: readonly string[], basi: AramaAlani, kalemler: readonly Kalem[]): ReadonlySet<Kalem> {
  const kalan = sozcukler.filter((s) => !aramadaVar([s], basi));
  return new Set(kalan.length === 0 ? [] : kalemler.filter((k) => { const a = aramaAlani(kalemAramasi(k), []); return kalan.some((s) => aramadaVar([s], a)); }));
}

// Talebin yalnız firma adıyla bulunduğu sözcüğü taşıyan firmalar; `firmasiz`: talebin firma adları dışındaki aranan metni. Müşteri ve
// Tedarikçiler sütunları kapalı başladığı için neden bulunduğu başlığın altında yazar.
export function eslesenFirmalar(sozcukler: readonly string[], t: Talebim, firmasiz: () => AramaAlani): string[] {
  const adlar = sozcukler.length === 0 ? [] : firmaAdlari(t).filter((f) => sozcukler.some((s) => sadelestir(f).includes(s)));
  if (adlar.length === 0) return [];
  const a = firmasiz();
  const kalan = sozcukler.filter((s) => !aramadaVar([s], a));
  return adlar.filter((f) => kalan.some((s) => sadelestir(f).includes(s)));
}

export const onTalepAramasi = (o: OnTalep): AramaKaynagi => ({
  metinler: [
    ...(o.kaynak === 'fason' ? [o.emirNo, o.adim, o.parca?.kod, o.parca?.ad, o.firmaAdi] : [o.malzeme.kod, o.malzeme.ad]),
    ...(o.kaynak === 'plan' ? o.emirler : o.kaynak === 'siparis' ? [o.siparisNo, o.musteriAdi] : []),
  ],
  gunler: [o.gerekenTarih, o.kaynak === 'plan' ? null : o.musteriTermini],
});

export const beklenenAramasi = (x: MusteridenBeklenen): AramaKaynagi => ({ metinler: [x.malzeme.kod, x.malzeme.ad, x.musteriAdi, ...x.isler], gunler: [x.gerekenTarih] });

export const logoAramasi = (b: LogoSatiri): AramaKaynagi => ({ metinler: [b.no, b.logoNo, ...b.kalemler.flatMap((k) => [k.kod, k.ad])], gunler: [b.tarih, b.termin] });
