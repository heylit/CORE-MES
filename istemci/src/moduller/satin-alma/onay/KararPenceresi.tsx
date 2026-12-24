import { useEffect, type ReactNode } from 'react';
import { CokSatir, Dugme, Pencere, Rozet, Tablo, type Sutun } from '../../../ortak/arayuz/index.ts';
import { SATIR_ROZETI, satirAdi, satirMetni, satirNotlari, type ButceSatiri } from '../merkez/onay-butcesi.ts';
import '../talep/talep.css';
import './onay.css';

// SA-6: fiyat kararının tek penceresi. Talepler tablosundaki "Teklifi onayla" ve Onaylar tablosundaki Onayla / Reddet aynı pencereyi açar;
// çağıran yalnız veriyi ve yazma yolunu verir. Reddet ile açılınca ilk yazılacak şey ret notudur; vurgulu ve sondaki düğme de Reddet'tir,
// yanlış basışla onay verilmesin.
export type KararSonucu = 'onay' | 'ret';
export interface PencereKalemi { anahtar: string; ad: string; miktar: string; birimFiyat?: string | null; tutar?: string | null; kars?: ReactNode }
export interface OzetSatiri { ad: string; deger: ReactNode; sayi?: boolean }

const KALEM_SUTUNLARI: Sutun<PencereKalemi>[] = [
  { anahtar: 'ad', baslik: 'Kalem', hucre: (k) => k.ad },
  { anahtar: 'miktar', baslik: 'Miktar', hizala: 'sag', kirilmaz: true, kartta: true, hucre: (k) => k.miktar },
  { anahtar: 'birim-fiyat', baslik: 'Birim fiyat', hizala: 'sag', kirilmaz: true, bossaGizle: true, kartta: true, hucre: (k) => k.birimFiyat ?? null },
  { anahtar: 'tutar', baslik: 'Tutar', hizala: 'sag', kirilmaz: true, bossaGizle: true, kartta: true, hucre: (k) => k.tutar ?? null },
  { anahtar: 'kars', baslik: 'Karşılaştırma', kirilmaz: true, bossaGizle: true, kartta: true, hucre: (k) => k.kars ?? null },
];

const BUTCE_TONU = { sigiyor: 'tamam', asiyor: 'hata', butcesiz: 'uyari', hesaplanamadi: 'hata' } as const satisfies Record<ButceSatiri['durum'], string>;
const TL = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const tl = (x: string): string => `${TL.format(Number(x))} TL`;
/** 4947: alımın onaylı yıl bütçesindeki yeri, birim ve kalem başına bir satır. */
export const butceOzeti = (satirlar: readonly ButceSatiri[]): OzetSatiri[] => satirlar.map((s) => ({
  ad: 'Bütçe', deger: <>{satirAdi(s)} <Rozet ton={BUTCE_TONU[s.durum]}>{SATIR_ROZETI[s.durum].ad}</Rozet><br />{satirMetni(s, tl)}{satirNotlari(s).map((n) => <span key={n}><br />{n}</span>)}</>,
}));

export function OnayOzeti({ satirlar }: { satirlar: readonly OzetSatiri[] }) {
  return (
    <dl className="sa-fiyat-ozeti">
      {satirlar.map((s, i) => <div key={`${s.ad}:${String(i)}`}><dt>{s.ad}</dt><dd className={s.sayi === true ? 'num' : undefined}>{s.deger}</dd></div>)}
    </dl>
  );
}

export function KararPenceresi({ acik, baslik, aciklama, konu, ozet, kalemler, uyari, odak, onaylanir = true, verilir = true, hazir = true, notEnCok = 1000, not, notYaz, hata, gidiyor, ver, kapat }: {
  acik: boolean; baslik: string; aciklama: string; konu: ReactNode; ozet: ReactNode; kalemler: readonly PencereKalemi[]; uyari?: string | null;
  odak: KararSonucu; onaylanir?: boolean;
  /** Onay artık beklemiyorsa karar düğmeleri çizilmez. */
  verilir?: boolean;
  /** Tutar okunurken Onayla kapalıdır: görülmeyen tutar onaylanmaz. */
  hazir?: boolean; notEnCok?: number; not: string; notYaz: (x: string) => void; hata: string | null;
  gidiyor: KararSonucu | null; ver: (sonuc: KararSonucu) => void; kapat: () => void;
}) {
  // Pencere kendi odağını verdikten sonra not alanına geçilir.
  useEffect(() => {
    if (!acik || odak !== 'ret') return undefined;
    const z = setTimeout(() => { document.querySelector<HTMLTextAreaElement>('[data-onay-notu]')?.focus(); }, 0);
    return () => { clearTimeout(z); };
  }, [acik, odak]);
  // Telefonda hata notun altında, görünen alanın dışında kalmasın.
  useEffect(() => { if (hata !== null) document.querySelector('[data-onay-hatasi]')?.scrollIntoView?.({ block: 'nearest' }); }, [hata]);
  const reddet = verilir && <Dugme key="ret" tur={odak === 'ret' ? 'tehlike' : 'ikincil'} simge="x" disabled={gidiyor !== null} yukleniyor={gidiyor === 'ret'} onClick={() => { ver('ret'); }}>Reddet</Dugme>;
  const onayla = verilir && onaylanir && <Dugme key="onay" tur={odak === 'ret' ? 'ikincil' : 'birincil'} simge="check" disabled={gidiyor !== null || !hazir} yukleniyor={gidiyor === 'onay'} onClick={() => { ver('onay'); }}>Onayla</Dugme>;
  return (
    <Pencere acik={acik} kapat={kapat} baslik={baslik}
      alt={<>
        <Dugme onClick={kapat} disabled={gidiyor !== null}>Vazgeç</Dugme>
        {odak === 'ret' ? [onayla, reddet] : [reddet, onayla]}
      </>}>
      <div className="sa-talep sa-onay-pencere">
        <p className="sa-talep-not">{aciklama}</p>
        <p className="sa-onay-pencere-ozet">{konu}</p>
        {uyari && <p className="sa-onay-kendi" role="note">{uyari}</p>}
        {ozet}
        <Tablo etiket="Talep kalemleri" kip="kayit" sutunlar={KALEM_SUTUNLARI} satirlar={kalemler} satirAnahtari={(k) => k.anahtar} bosMesaj="Kalem yok." />
        <CokSatir etiket="Not (ret için zorunlu)" rows={2} value={not} maxLength={notEnCok} data-onay-notu="" onChange={(e) => { notYaz(e.target.value); }} />
        {hata && <p className="sa-talep-hata" role="alert" data-onay-hatasi="">{hata}</p>}
      </div>
    </Pencere>
  );
}
