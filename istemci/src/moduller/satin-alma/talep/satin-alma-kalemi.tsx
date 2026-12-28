import type { Talebim } from '#paylasilan/sozlesme/satin-alma.ts';
import type { Sutun } from '../../../ortak/arayuz/index.ts';
import { AlternatifOzeti } from '../ekran/AlternatifOzeti.tsx';
import type { PurchaseRequest, RequestItem } from '../merkez/tipler.ts';

type Kalem = Talebim['kalemler'][number];

type Fason = NonNullable<RequestItem['fason']>;
// Sunucunun talep edene yazdığı biçimle aynı ayırıcı: aynı adım talep ve teklif sayfasında aynı okunur.
export const fasonAdimiYaz = (f: Fason): string => [f.emirNo, f.opNo === null ? null : `Op ${String(f.opNo)}`, f.adim].filter(Boolean).join(' · ');
const fasonMetni = (f: Fason): string => [fasonAdimiYaz(f), f.firmaAdi].filter(Boolean).join(' · ') || 'iş emri bağlı';

/** Başkasının talebinde sunucu kalemin notunu, işlenen malzemesini ve fason adımını listeye koymaz; satın alma bunları merkezin kaydından görür. */
export function satinAlmaKalemleri(kalemler: readonly Kalem[], r: PurchaseRequest | null): readonly Kalem[] {
  if (r === null) return kalemler;
  const kayit = new Map((r.items ?? []).map((i) => [i.id, i]));
  return kalemler.map((k) => {
    const i = k.id === undefined ? undefined : kayit.get(k.id);
    if (!i) return k;
    return {
      ...k,
      ...(!k.aciklama && i.spec ? { aciklama: i.spec } : {}),
      ...(k.uygulanan === null && i.parca ? { uygulanan: `kart ${String(i.parca.no)}`, uygulananKod: i.parca.kod, uygulananAd: i.parca.ad, uygulananRevizyon: i.parca.revizyon ?? null } : {}),
      ...(k.fasonAdim === null && i.fason ? { fasonAdim: fasonMetni(i.fason) } : {}),
      ...(k.parcaHali === undefined && i.fason?.parcaHali ? { parcaHali: i.fason.parcaHali } : {}),
    };
  });
}

/** Talep edenin kabul ettiği alternatif sınırı ve işaretlediği kartlar; kartsız kalemde yoktur. */
export function alternatifSiniriSutunu(r: PurchaseRequest): Sutun<Kalem> {
  const kayit = new Map((r.items ?? []).map((i) => [i.id, i]));
  return {
    anahtar: 'sinir', baslik: 'Alternatif sınırı', kes: true, bossaGizle: true,
    csv: (k) => (kayit.get(k.id ?? '')?.materialId ? (kayit.get(k.id ?? '')?.alternatifler ?? []).map((a) => a.ad).join(', ') || 'Var' : null),
    hucre: (k) => {
      const i = kayit.get(k.id ?? '');
      if (!i?.materialId) return null;
      return (
        <span className="sa-talep-kalem-hucre">
          <AlternatifOzeti talepId={r.id} kalemId={i.id} />
          {i.alternatifler?.map((a) => <span key={a.ad} className="sa-talep-not">{a.ad}{a.tur === 'sartli' ? ' (şartlı)' : ''}: {a.ozet}</span>)}
        </span>
      );
    },
  };
}
