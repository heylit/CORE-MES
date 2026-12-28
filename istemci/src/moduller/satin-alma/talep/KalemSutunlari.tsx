// 4414: talebin sayfasındaki kalem tablosunun sütunları ve satır açılınca görünen kart ayrıntısı (eski Taleplerim kalem tablosundan).
import { parcaHaliMetni } from '#paylasilan/fason-parca-metni.ts';
import type { Talebim } from '#paylasilan/sozlesme/satin-alma.ts';
import { Rozet, Simge, type Sutun } from '../../../ortak/arayuz/index.ts';
import { ParcaHali } from '../ekran/ParcaHali.tsx';
import { ayrintiyiBirlestir, useKartSatirlari } from '../merkez/kart-satirlari.ts';
import { revYaz } from '../rev-yaz.ts';
import { karsilikYaz } from './ortak.ts';

type Kalem = Talebim['kalemler'][number];
type Ozellik = NonNullable<Kalem['malzeme']>;
export type Duzenleme = 'duzenle' | 'guncelle';

// 3437-2: kalemin daraltılmış kabul sınırı tek satırda; sınırsız kalemde (kartın sınırı) satır yok.
const kabulOzeti = (k: NonNullable<Kalem['kabul']>): string => (k.yalnizAyni ? 'yalnız aynı malzeme' : [
  k.kaliteler === null ? null : k.kaliteler.length === 0 ? 'kalite yalnız istenen' : `kalite muadili ${k.kaliteler.join(', ')}`,
  k.durumlar === null ? null : k.durumlar.length === 0 ? 'durum yalnız istenen' : `durum muadili ${k.durumlar.join(', ')}`,
  k.payMm === null ? null : `ölçü en çok +${k.payMm.toLocaleString('tr-TR')} mm`,
  k.sartliKabul ? 'şartlı muadil kabul' : null,
].filter(Boolean).join(' · '));

// 3133: malzeme kartının föyündeki ayrıntılar; 4086'dan beri kalem satırı açılınca görünür. 4507 (kart ayrıntısı B): akan yazı
// okunmuyordu; başlıklı kart, iki sütunlu föy (ad solda, değer sağda), satır başına bir alan.
export function KartAyrintisi({ m, ad }: { m: Ozellik; ad?: string }) {
  useKartSatirlari(m.kart); // hazır olunca yeniden çizilir
  const satirlar = ayrintiyiBirlestir(m.ayrinti, m.kart);
  if (!satirlar.length) return <p className="sa-talep-not">Kart ayrıntısı yok.</p>;
  const hizmet = m.kart?.tur === 'hizmet';
  const kimlik = [m.kart?.com.kod, m.kart?.com.ad ?? ad].filter(Boolean).join(' · ');
  return (
    <section className="sa-kart-foy" aria-label="Kart ayrıntısı">
      <header className="sa-kart-baslik">
        <Simge ad={hizmet ? 'wrench' : 'box'} boyut="k" />
        <strong>{hizmet ? 'Hizmet kartı' : 'Malzeme kartı'}</strong>
        {kimlik && <span className="sa-talep-not">{kimlik}</span>}
      </header>
      <dl className="sa-kart-foy-liste">{satirlar.map((x) => <div key={x.ad}><dt>{x.ad}</dt><dd>{x.deger}</dd></div>)}</dl>
    </section>
  );
}

// 4086: kalemin her değeri kendi sütunundadır (işlenen malzeme, fason adım, karşılık, kabul sınırı, not); bütün kalemlerde boşsa gizli.
export const UYGULANACAK = 'Uygulanacak malzeme';
export const uygulananMetni = (x: Kalem): string | null =>
  (x.uygulanan ? [x.uygulananAd, x.uygulananKod, revYaz(x.uygulananRevizyon)].filter(Boolean).join(' · ') || x.uygulanan : null);
const hizmetMi = (x: Kalem): boolean => x.malzeme?.kart?.tur === 'hizmet' || x.uygulanan !== null || x.fasonAdim !== null;
// `bilinir`: kalemin bağları bu kişiye geldi. Gelmediyse hizmet kalemi "Belirtilmedi" diye yazılmaz; sütun çizilmez.
export const kalemBagSutunlari = (bilinir: boolean): readonly Sutun<Kalem>[] => [
  { anahtar: 'islenen', baslik: UYGULANACAK, kartta: true, kartTamSatir: true, bossaGizle: true,
    csv: (x) => [uygulananMetni(x), x.parcaHali && parcaHaliMetni(x.parcaHali)].filter(Boolean).join(' · ') || null, hucre: (x) => (x.uygulanan ? (
    <span className="sa-talep-kalem-hucre">
      <b>{x.uygulananAd || x.uygulananKod || x.uygulanan}</b>
      {(x.uygulananKod && x.uygulananAd) || x.uygulananRevizyon
        ? <span className="sa-talep-not">{[x.uygulananAd ? x.uygulananKod : null, revYaz(x.uygulananRevizyon)].filter(Boolean).join(' · ')}</span> : null}
      <ParcaHali h={x.parcaHali} />
    </span>
  ) : bilinir && hizmetMi(x) ? <span className="sa-talep-uyari">Belirtilmedi</span> : null) },
  { anahtar: 'fason', baslik: 'Fason adım', kartta: true, bossaGizle: true, hucre: (x) => x.fasonAdim },
];
export const KARSILIK_SUTUNU: Sutun<Kalem> = { anahtar: 'karsilik', baslik: 'Karşılık', hizala: 'sag', mono: true, kirilmaz: true, bossaGizle: true,
  csv: (x) => (x.karsilik ? karsilikYaz(x.karsilik) : null), hucre: (x) => (x.karsilik ? karsilikYaz(x.karsilik) : null) };
export const KALEM_EK_SUTUNLARI: readonly Sutun<Kalem>[] = [
  { anahtar: 'emir', baslik: 'Üretim emri', mono: true, kirilmaz: true, kartta: true, bossaGizle: true,
    csv: (x) => { const n = emirNotu(x); return n === null ? emirNosu(x) : `${emirNosu(x) ?? ''} (${n})`; },
    hucre: (x) => { const n = emirNotu(x); return n === null ? emirNosu(x) : <span className="sa-talep-kalem-hucre"><span>{emirNosu(x)}</span><span className={x.iptalEmirNo === undefined ? 'sa-talep-not' : 'sa-talep-uyari'}>{n}</span></span>; } },
  { anahtar: 'kabul', baslik: 'Kabul sınırı', kes: true, bossaGizle: true, csv: (x) => (x.kabul ? kabulOzeti(x.kabul) : null), hucre: (x) => (x.kabul ? kabulOzeti(x.kabul) : null) },
  { anahtar: 'not', baslik: 'Not', kes: true, bossaGizle: true, hucre: (x) => x.aciklama || null },
  { anahtar: 'alternatif', baslik: 'Alternatif', bossaGizle: true, csv: (x) => (bekleyen(x) > 0 ? 'Onayınızda' : null),
    hucre: (x) => (bekleyen(x) > 0 ? <Rozet ton="uyari">Onayınızda</Rozet> : null) },
];
// 4898: iptal emir birleşen kaynağın ya da fason adımın emri olabilir; kalemin kendi emir alanı o zaman boştur.
const emirNosu = (x: Kalem): string | null => x.iptalEmirNo ?? x.uretimEmriNo ?? null;
const emirNotu = (x: Kalem): string | null => (x.iptalEmirNo !== undefined ? 'iptal edildi' : rezervesiz(x) ? 'rezerve edilmez' : null);
// 4680: emre bağlı ama gelen malzemesi emre ayrılmayacak kalem.
const rezervesiz = (x: Kalem) => x.emreRezerve === false && x.uretimEmriNo != null;
const bekleyen = (x: Kalem) => (x.sartliAlternatifler ?? []).filter((s) => s.izin === null).length;
