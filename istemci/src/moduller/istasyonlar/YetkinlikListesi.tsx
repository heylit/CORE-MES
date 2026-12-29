import { useMemo } from 'react';
import { kisaParca, Rozet, type DuzenSutunu, type Sutun } from '../../ortak/arayuz/index.ts';
import { tarihMetni } from '../../ortak/veri/zaman-metni.ts';
import { DUZEY_SECENEKLERI } from './duzey.ts';
import { kisiSatirlari } from './kisiSatirlari.ts';
import { ModulTablosu, useAdresSuzgeci, type TabloCipi } from './ModulTablosu.tsx';
import type { TesisVerisi, TesisYaz } from './tesisVerisi.ts';
import { useHucreYazma } from './useHucreYazma.ts';
import { listeHucresiKomutu, type YetkinlikSatiri } from './yetkinlikHucreleri.ts';

type S = YetkinlikSatiri;
const durumu = (r: S) => (r.gecerli ? 'Geçerli' : 'Süresi doldu');
const hedefi = (r: S) => `${r.kod} ${r.hedef}`.trim();
const SUTUNLAR: Sutun<S>[] = [
  { anahtar: 'ad', baslik: 'Kişi', kirilmaz: true, sabit: 'sol', hucre: (r) => r.ad },
  { anahtar: 'tur', baslik: 'Tür', hucre: (r) => r.tur },
  { anahtar: 'hedef', baslik: 'İstasyon ya da makine', kartTamSatir: true, hucre: hedefi },
  { anahtar: 'duzey', baslik: 'Düzey', hizala: 'sag', mono: true, hucre: (r) => r.duzey },
  { anahtar: 'gozetim', baslik: 'Gözetim', kirilmaz: true, hucre: (r) => (r.gozetimle ? 'Gözetimle' : null) },
  { anahtar: 'bitis', baslik: 'Geçerlilik bitişi', kirilmaz: true, siraDegeri: (r) => r.bitis, hucre: (r) => (r.bitis === null ? 'Süresiz' : tarihMetni(r.bitis)) },
  { anahtar: 'dayanak', baslik: 'Dayanak', hucre: (r) => r.dayanak },
  { anahtar: 'durum', baslik: 'Durum', csv: durumu, hucre: (r) => <Rozet ton={r.gecerli ? 'tamam' : 'hata'}>{durumu(r)}</Rozet> },
];
const DUZEN_SUTUNLARI: readonly DuzenSutunu[] = [
  { anahtar: 'duzey', baslik: 'Düzey', tur: 'secim', acilir: true, secenekler: DUZEY_SECENEKLERI },
  { anahtar: 'bitis', baslik: 'Geçerlilik bitişi (gg.aa.yyyy)' }, { anahtar: 'dayanak', baslik: 'Dayanak' },
];
const oku = (r: S, sutun: string) => (sutun === 'duzey' ? (r.duzey === null ? '' : String(r.duzey)) : sutun === 'dayanak' ? r.dayanak ?? '' : r.bitis === null ? '' : tarihMetni(r.bitis));

function listeSatirlari(v: TesisVerisi): S[] {
  const istasyonlar = new Map(v.istasyonlar.map((i) => [i.id, i]));
  const makineler = new Map(v.makineler.map((m) => [m.id, m]));
  return kisiSatirlari(v).flatMap((r): S[] => {
    const satir = (tur: S['tur'], hedefId: number, hedef: { kod: string; ad: string } | undefined, a: { gecerlilikBitis: string | null; dayanak: string | null; gecerli: boolean; surum: number }): S => ({
      k: `${tur === 'Ayar' ? 'ayar' : 'calisma'}:${String(r.k.id)}-${String(hedefId)}`, kisiId: r.k.id, ad: r.k.ad, tur, hedefId, kod: hedef?.kod ?? `#${String(hedefId)}`, hedef: hedef?.ad ?? '',
      duzey: null, gozetimle: false, bitis: a.gecerlilikBitis, dayanak: a.dayanak, gecerli: a.gecerli, surum: a.surum,
    });
    const kayit = r.yetkinlik?.kayit;
    return [
      ...(kayit?.ayrintilar ?? []).map((a) => ({ ...satir('Çalışma', a.istasyonId, istasyonlar.get(a.istasyonId), a), duzey: a.duzey, gozetimle: a.gozetimle })),
      ...(kayit?.ayar ?? []).map((a) => satir('Ayar', a.makineId, makineler.get(a.makineId), a)),
    ];
  });
}

// Her yetkinlik bir satır: geçerlilik bitişi ve dayanak burada topluca görülür ve hücrede yazılır. Süresinin dolduğunu sunucu söyler.
export function YetkinlikListesi({ v, y, yazabilir, yazildi }: { v: TesisVerisi; y: TesisYaz; yazabilir: boolean; yazildi: () => void }) {
  const [suzgec, suzgecYaz] = useAdresSuzgeci();
  const satirlar = useMemo(() => listeSatirlari(v), [v]);
  const kayitlar = useMemo(() => new Map(satirlar.map((r) => [r.k, r])), [satirlar]);
  const { yaz, iletiler } = useHucreYazma({ y, kayitlar, adi: (r) => `${r.ad} ${r.kod}`, komut: (r, sutun, deger) => listeHucresiKomutu(r, sutun, deger, yazildi) });
  const cip = (deger: string, baslik: string, uyar: (r: S) => boolean): TabloCipi<S> => ({ deger, baslik, uyar, sayi: satirlar.filter(uyar).length });
  return (
    <ModulTablosu<S>
      ad="Yetkinlik listesi" anahtar="istasyonlar-yetkinlik-liste" satirlar={satirlar} sutunlar={SUTUNLAR} satirAnahtari={(r) => r.k} yerTutucu="Kişi, istasyon, dayanak"
      cip={suzgec} cipDegistir={suzgecYaz} iletiler={iletiler} bosMesaj="Yetkinlik girilmemiş."
      cipler={[
        cip('', 'Hepsi', () => true), cip('dolan', 'Süresi dolan', (r) => !r.gecerli), cip('gozetim', 'Gözetimle', (r) => r.gozetimle),
        cip('duzeysiz', 'Düzeyi girilmemiş', (r) => r.tur === 'Çalışma' && r.duzey === null), cip('ayar', 'Ayar', (r) => r.tur === 'Ayar'),
      ]}
      gruplar={[{ anahtar: 'kisi', baslik: 'Kişi', yol: (r) => [r.ad] }, { anahtar: 'hedef', baslik: 'İstasyon ya da makine', yol: (r) => [hedefi(r)] }]}
      duzenle={yazabilir ? {
        sutunlar: DUZEN_SUTUNLARI, oku, etiket: (r) => `${r.ad} ${r.kod}${r.tur === 'Ayar' ? ' ayar' : ''}`, yaz: (r, sutun, deger, gorulen) => { yaz({ k: r.k, sutun, deger, gorulen }); },
        kapali: (r, sutun) => sutun === 'duzey' && r.tur === 'Ayar', hata: (r, sutun) => y.hatalar[`${r.k}:${sutun}`],
      } : undefined}
      kisa={(r, s) => ({ baslik: kisaParca(r.ad, 'ad'), rozet: s('durum'), alt: [s('hedef')], satirlar: [[r.duzey === null ? null : kisaParca(`Düzey ${String(r.duzey)}`, 'duzey'), s('gozetim'), s('bitis')]], not: s('dayanak') })}
    />
  );
}
