import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Dugme, FiltreCipleri, Ilerleme, Rozet, Tablo, type RozetTonu, type Sutun } from '../../../../ortak/arayuz/index.ts';
import type { HazirlikCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { paketleriGrupla } from '../../../../../../arkon/web/src/data/paket-grup.ts';
import { HAZIRLIK_MADDE_BILGISI } from '../../../uretim-emirleri/disari.ts';
import { sayi } from '../cekirdek/bicim.ts';
import { baslamaDurumu } from '../operator/HazirlikListesi.tsx';
import { hazirlikBeklenir, paketHazirligi } from './HazirlikTakibi.tsx';
import { eksikMaddeler } from './TakipTablosu.tsx';
import { calisiyorMu, geriCekilebilir, onayBekliyor, takipEmirleri, type TakipEmri, type TakipSatiri } from './kurallar.ts';
import { makineEtiketi } from './HazirlikOzeti.ts';
import type { Pkg, Plant, Result } from './tipler.ts';

// 4487: Hazırlık işleri tek tabloda. Satır operasyondur (paket ya da paketsiz adım), emir grup başlığıdır. Durum çipi işin nerede
// beklediğini, Açıklama nedenini tek cümleyle söyler; satırdaki düğme işi yürütür (yazma ve yetki bugünkü pencerelerle aynı).
export type IsDurumu = 'hazirlanacak' | 'eksik' | 'uyarili' | 'kalite' | 'hazir' | 'terminalde' | 'biten';
const DURUMLAR: Readonly<Record<IsDurumu, { ad: string; ton: RozetTonu }>> = {
  hazirlanacak: { ad: 'Hazırlanacak', ton: 'pasif' }, eksik: { ad: 'Eksik', ton: 'hata' }, uyarili: { ad: 'Uyarılı', ton: 'uyari' },
  kalite: { ad: 'Kalite onayı', ton: 'bilgi' }, hazir: { ad: 'Gönderilmeye hazır', ton: 'tamam' }, terminalde: { ad: 'Terminalde', ton: 'bilgi' },
  biten: { ad: 'Biten', ton: 'pasif' },
};
type Cip = 'tumu' | IsDurumu;
const CIPLER: readonly Cip[] = ['tumu', 'hazirlanacak', 'eksik', 'uyarili', 'kalite', 'hazir', 'terminalde', 'biten'];

interface Is {
  anahtar: string; emir: TakipEmri; s: TakipSatiri; p: Pkg | null; durum: IsDurumu; aciklama: string;
  hazir: number | null; toplam: number | null; makine: string; sonuc: Result | null;
}

function isDurumu(s: TakipSatiri, hz: ReadonlyMap<number, HazirlikCevabi>): { durum: IsDurumu; aciklama: string; hazir: number | null; toplam: number | null } {
  const p = s.paket;
  if (s.bitti) return { durum: 'biten', aciklama: 'Operasyon tamamlandı.', hazir: null, toplam: null };
  if (!p) return { durum: 'hazirlanacak', aciklama: 'İş paketi açılmadı; Hazırla ile başlar.', hazir: null, toplam: null };
  const h = hazirlikBeklenir(p) ? paketHazirligi(hz, p) : null;
  // Sayılan madde bu işte gereken maddedir: gerekmez, muaf ve bilinmiyor paydaya girmez; "Terminale gönderildi" gönderimin kendisidir.
  const gereken = h ? h.filter((x) => (x.hal === 'tamam' || x.hal === 'eksik') && x.madde !== 'yayin') : null;
  const sayim = gereken ? { hazir: gereken.filter((x) => x.hal === 'tamam').length, toplam: gereken.length } : { hazir: null, toplam: null };
  if (p.status === 'published' || s.durum === 'production') {
    return { durum: 'terminalde', aciklama: calisiyorMu(s.sonuc) ? 'Operatör çalışıyor.' : 'Terminalde, operatör başlatmadı.', ...sayim };
  }
  if (onayBekliyor(p)) return { durum: 'kalite', aciklama: 'Kalite onayı bekliyor; onaylanınca gönderilir.', ...sayim };
  const eksik = h ? eksikMaddeler(h).filter((m) => m.madde !== 'yayin') : [];
  const adlar = eksik.slice(0, 2).map((m) => HAZIRLIK_MADDE_BILGISI[m.madde].ad).join(', ') + (eksik.length > 2 ? ` ve ${String(eksik.length - 2)} madde daha` : '');
  const bd = h ? baslamaDurumu(h) : null;
  if (bd === 'durur') return { durum: 'eksik', aciklama: `Eksik: ${adlar}.`, ...sayim };
  if (bd === 'uyari') return { durum: 'uyarili', aciklama: `Uyarı: ${adlar}; iş başlar.`, ...sayim };
  return { durum: 'hazir', aciklama: 'Hazırlık tamam; terminale gönderilebilir.', ...sayim };
}

interface Ozellikler {
  paketler: readonly Pkg[];
  sonuclar: Readonly<Record<string, Result>>;
  hazirlik: ReadonlyMap<number, HazirlikCevabi>;
  tesis: Plant;
  duzenler: boolean;
  yayinlar: boolean;
  onaylar: boolean;
  seciliId: string | null;
  ac: (p: Pkg, sekme?: 'steps' | 'pub') => void;
  gonderSor: (l: readonly Pkg[]) => void;
  geriCekSor: (l: readonly Pkg[], toplu: boolean) => void;
  yeni: () => void;
  // B düzeninde paket paneli açıkken tablo dardır: yalnız operasyon ve durum görünür.
  dar?: boolean;
}

export function IslerTablosu({ paketler, sonuclar, hazirlik, tesis, duzenler, yayinlar, onaylar, seciliId, ac, gonderSor, geriCekSor, yeni, dar = false }: Ozellikler) {
  const [cip, cipYaz] = useState<Cip>('tumu');
  const [, aramaYaz] = useSearchParams();
  const isler = useMemo((): Is[] => {
    const gruplar = paketleriGrupla(paketler, 'emir');
    const emirler = [...takipEmirleri(gruplar, sonuclar, hazirlik, 'acik'), ...takipEmirleri(gruplar, sonuclar, hazirlik, 'bitti')];
    const gorulen = new Set<string>();
    return emirler.flatMap((e) => e.satirlar.flatMap((s): Is[] => {
      const anahtar = `${e.anahtar}:${s.anahtar}`;
      if (gorulen.has(anahtar)) return [];
      gorulen.add(anahtar);
      const m = s.paket ? makineEtiketi(s.paket, tesis) : null;
      return [{ anahtar, emir: e, s, p: s.paket, sonuc: s.sonuc, makine: m ? (m.ad ?? m.kod) : '', ...isDurumu(s, hazirlik) }];
    }));
  }, [paketler, sonuclar, hazirlik, tesis]);
  const sayilar = useMemo(() => {
    const m = new Map<Cip, number>(CIPLER.map((c) => [c, 0]));
    for (const x of isler) { m.set(x.durum, (m.get(x.durum) ?? 0) + 1); if (x.durum !== 'biten') m.set('tumu', (m.get('tumu') ?? 0) + 1); }
    return m;
  }, [isler]);
  const satirlar = isler.filter((x) => (cip === 'tumu' ? x.durum !== 'biten' : x.durum === cip));

  const eylem = (x: Is) => {
    const p = x.p;
    if (!p) return duzenler ? <Dugme tur="ikincil" simge="plus" onClick={yeni}>Hazırla</Dugme> : null;
    if (x.durum === 'kalite') {
      return onaylar ? <Dugme tur="ikincil" simge="check" onClick={() => aramaYaz({ bolum: 'kalite' })}>Onayla</Dugme> : <Dugme tur="ikincil" onClick={() => ac(p)}>Aç</Dugme>;
    }
    if (x.durum === 'terminalde') {
      return yayinlar && geriCekilebilir(p) ? <Dugme tur="ikincil" simge="rotate" onClick={() => geriCekSor([p], false)}>Geri çek</Dugme> : <Dugme tur="ikincil" onClick={() => ac(p)}>Aç</Dugme>;
    }
    if (x.durum === 'biten') return <Dugme tur="ikincil" onClick={() => ac(p)}>Aç</Dugme>;
    return (
      <span className="tc-uh-eylemler">
        <Dugme tur="ikincil" simge="edit" onClick={() => ac(p)}>Hazırla</Dugme>
        {x.durum === 'hazir' && yayinlar ? <Dugme tur="birincil" simge="next" onClick={() => gonderSor([p])}>Gönder</Dugme> : null}
      </span>
    );
  };

  const tumSutunlar: readonly Sutun<Is>[] = [
    {
      anahtar: 'op', baslik: 'Operasyon', sabit: 'sol',
      hucre: (x) => (
        <span className="tc-uh-op"><b>{x.s.ad}</b></span>
      ),
      csv: (x) => x.s.ad,
    },
    { anahtar: 'makine', baslik: 'Makine', hucre: (x) => x.makine || '—', kes: true },
    {
      anahtar: 'hazirlik', baslik: 'Hazırlık', kirilmaz: true,
      hucre: (x) => (x.toplam === null || x.hazir === null ? '—' : (
        <span className="tc-uh-hazirlik"><span>{x.hazir} / {x.toplam}</span><Ilerleme deger={x.hazir} en={x.toplam} etiket="Hazır madde" ton={x.hazir === x.toplam ? 'tamam' : x.durum === 'eksik' ? 'hata' : 'uyari'} ince /></span>
      )),
      csv: (x) => (x.toplam === null ? '' : `${String(x.hazir)}/${String(x.toplam)}`),
    },
    { anahtar: 'durum', baslik: 'Durum', kirilmaz: true, hucre: (x) => <Rozet ton={DURUMLAR[x.durum].ton}>{DURUMLAR[x.durum].ad}</Rozet>, csv: (x) => DURUMLAR[x.durum].ad },
    { anahtar: 'aciklama', baslik: 'Açıklama', hucre: (x) => <span className="tc-uh-aciklama">{x.aciklama}</span>, csv: (x) => x.aciklama },
    { anahtar: 'eylem', baslik: 'İşlem', sabit: 'sag', hucre: eylem, csv: false },
  ];

  const sutunlar = dar ? tumSutunlar.filter((k) => k.anahtar === 'op' || k.anahtar === 'durum') : tumSutunlar;
  return (
    <div className="tc-uh-isler">
      <FiltreCipleri
        etiket="İş durumu" secili={cip} sec={cipYaz}
        secenekler={CIPLER.map((c) => ({ deger: c, baslik: `${c === 'tumu' ? 'Tümü' : DURUMLAR[c].ad} ${sayi(sayilar.get(c) ?? 0)}` }))}
      />
      <Tablo
        etiket="Hazırlık işleri" kip="kayit" sutunlar={sutunlar} satirlar={satirlar} satirAnahtari={(x) => x.anahtar}
        satirSec={(x) => { if (x.p) ac(x.p); }}
        satirTuru={(x) => (x.p !== null && x.p.id === seciliId ? 'secili' : undefined)}
        grup={{
          yol: (x) => [x.emir.anahtar],
          baslik: (yol) => {
            const e = isler.find((x) => x.emir.anahtar === yol[0])?.emir;
            return e ? <span className="tc-uh-emir"><b>{e.no}</b><span>{e.urun}</span>{e.termin ? <span>Termin {e.termin}</span> : null}{e.acil ? <Rozet ton="hata">Acil</Rozet> : null}</span> : yol[0];
          },
          sayi: (yol) => satirlar.filter((x) => x.emir.anahtar === yol[0]).length,
        }}
        bosMesaj={isler.length === 0 ? 'Hazırlanacak iş yok. Üretim emri açılınca operasyonları burada görünür.' : 'Bu durumda iş yok.'}
        bosEylem={isler.length === 0
          ? (duzenler ? <Dugme tur="birincil" simge="plus" onClick={yeni}>Yeni paket</Dugme> : undefined)
          : <Dugme tur="ikincil" onClick={() => cipYaz('tumu')}>Tümünü göster</Dugme>}
      />
    </div>
  );
}
