import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { IstasyonlarCevabi, OperasyonTipleriCevabi, SurumluIstasyon, SurumluOperasyonTipi } from '#paylasilan/sozlesme/istasyonlar.ts';
import type { SeceneklerCevabi } from '#paylasilan/sozlesme/rota.ts';
import { DurumKutusu, kayitIziSutunu, kisaParca, Rozet, sayiCoz, type DuzenSutunu, type Sutun } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { OPERASYON_GRUP_ADLARI, OPERASYON_GRUP_SECENEKLERI } from './etiketler.ts';
import { AKTIFLIK, hata, kimligi, kimlikDegeri, kullanilabilir, kunye, LISTEDEN, type HucreKomutSonucu } from './hucreKurallari.ts';
import { kisaListe } from './kisaListe.tsx';
import { ModulTablosu, useAdresSuzgeci, type TabloCipi } from './ModulTablosu.tsx';
import { OperasyonTipiFormu } from './OperasyonTipiFormu.tsx';
import { istasyonBasligi } from './tesisSatirlari.ts';
import { useTesisYaz } from './tesisVerisi.ts';
import { useHucreYazma } from './useHucreYazma.ts';

interface Satir {
  t: SurumluOperasyonTipi;
  istasyon: string | null;
  // Yürürlükteki ve açık revizyonlardaki rota adımı sayısı; bilinmiyorsa null, sıfır yazılmaz.
  kullanim: number | null;
}

const GRUP_SIRASI = Object.keys(OPERASYON_GRUP_ADLARI);
const sure = (metin: string | null) => (metin === null ? null : Number(metin));
const sureMetni = (metin: string | null) => sure(metin)?.toLocaleString('tr-TR', { useGrouping: false, maximumFractionDigits: 4 }) ?? null;
const anahtari = (r: Satir) => String(r.t.id);
const kodu = (r: Satir) => r.t.kod;
const durumu = (r: Satir) => (r.t.aktif ? 'Aktif' : 'Pasif');

const SUTUNLAR: Sutun<Satir>[] = [
  { anahtar: 'kod', baslik: 'Kod', mono: true, kirilmaz: true, sabit: 'sol', hucre: kodu },
  { anahtar: 'ad', baslik: 'Operasyon tipi', hucre: (r) => r.t.ad },
  { anahtar: 'grup', baslik: 'Grup', hucre: (r) => OPERASYON_GRUP_ADLARI[r.t.grup] },
  { anahtar: 'hazirlik', baslik: 'Hazırlık dk', hizala: 'sag', kirilmaz: true, siraDegeri: (r) => sure(r.t.varsayilanAyarDk), hucre: (r) => sureMetni(r.t.varsayilanAyarDk) },
  { anahtar: 'birim', baslik: 'Birim dk', hizala: 'sag', kirilmaz: true, siraDegeri: (r) => sure(r.t.varsayilanBirimDk), hucre: (r) => sureMetni(r.t.varsayilanBirimDk) },
  { anahtar: 'istasyon', baslik: 'Varsayılan istasyon', hucre: (r) => r.istasyon },
  { anahtar: 'muayene', baslik: 'Kaynağında muayene', csv: (r) => (r.t.kaynaktaMuayene === true ? 'Evet' : ''), hucre: (r) => (r.t.kaynaktaMuayene === true ? 'Evet' : null) },
  { anahtar: 'belge', baslik: 'Zorunlu belgeler', csv: (r) => (r.t.zorunluBelgeler ?? []).join(', '), hucre: (r) => kisaListe(r.t.zorunluBelgeler ?? []) },
  { anahtar: 'kullanim', baslik: 'Rotada kullanım', hizala: 'sag', kirilmaz: true, siraDegeri: (r) => r.kullanim, csv: (r) => r.kullanim ?? 'Bilinmiyor',
    hucre: (r) => (r.kullanim === null ? 'Bilinmiyor' : `${String(r.kullanim)} adım`) },
  kayitIziSutunu<Satir>((r) => r.t.iz),
  { anahtar: 'durum', baslik: 'Durum', csv: durumu, hucre: (r) => <Rozet ton={r.t.aktif ? 'tamam' : 'pasif'}>{durumu(r)}</Rozet> },
];

function oku({ t }: Satir, sutun: string): string {
  switch (sutun) {
    case 'ad': return t.ad;
    case 'grup': return t.grup;
    case 'hazirlik': return sureMetni(t.varsayilanAyarDk) ?? '';
    case 'birim': return sureMetni(t.varsayilanBirimDk) ?? '';
    case 'istasyon': return t.varsayilanIstasyonId === null ? '' : kimlikDegeri(t.varsayilanIstasyonId);
    case 'durum': return t.aktif ? 'aktif' : 'pasif';
    default: return '';
  }
}

// Sunucunun sınırı: en çok 6 tam hane; hazırlıkta 2, birim sürede 4 ondalık.
function sureCoz(deger: string, ondalik: number): { deger: string | null } | null {
  const n = sayiCoz(deger);
  if (n === null) return { deger: null };
  return n >= 0 && n < 1_000_000 && Number(n.toFixed(ondalik)) === n ? { deger: n.toFixed(ondalik) } : null;
}

// Gönderilmeyen alan sunucuda aynı kalır; ad, grup ve aktif her güncellemede zorunludur.
function hucreKomutu(r: Satir, sutun: string, ham: string, istasyonlar: readonly SurumluIstasyon[]): HucreKomutSonucu | null {
  const { t } = r;
  const deger = ham.trim();
  if (deger === oku(r, sutun)) return null;
  const kayit = (d: object): HucreKomutSonucu => ({ tur: 'gonder', yol: `/operasyon-tipleri/${String(t.id)}/guncelle`, govde: { ad: t.ad, grup: t.grup, aktif: t.aktif, ...d, surum: t.surum } });
  switch (sutun) {
    case 'ad': { const x = kunye('ad', deger); return 'ileti' in x ? hata(x.ileti) : kayit(x.alan); }
    case 'grup': return deger in OPERASYON_GRUP_ADLARI ? kayit({ grup: deger }) : hata('Grup boş bırakılamaz.');
    case 'hazirlik': { const s = sureCoz(deger, 2); return s ? kayit({ varsayilanAyarDk: s.deger }) : hata('Hazırlık sıfır ya da pozitif dakika olmalı, en çok 2 ondalık.'); }
    case 'birim': { const s = sureCoz(deger, 4); return s ? kayit({ varsayilanBirimDk: s.deger }) : hata('Birim süre sıfır ya da pozitif dakika olmalı, en çok 4 ondalık.'); }
    case 'istasyon': {
      if (deger === '') return kayit({ varsayilanIstasyonId: null });
      const i = istasyonlar.find((x) => x.id === kimligi(deger));
      if (!i) return hata(LISTEDEN);
      return i.aktif ? kayit({ varsayilanIstasyonId: i.id }) : hata('Pasif istasyon varsayılan seçilemez.');
    }
    case 'durum': return deger === '' ? hata('Aktif ya da Pasif seçin.') : kayit({ aktif: deger === 'aktif' });
    default: return null;
  }
}

export function OperasyonTipleri({ yazabilir }: { yazabilir: boolean }) {
  const [secili, seciliYaz] = useState<Satir | 'yeni' | null>(null);
  const [suzgec, suzgecYaz] = useAdresSuzgeci();
  const y = useTesisYaz();
  const liste = useQuery({ queryKey: anahtarlar.operasyonTipleri, queryFn: () => api.get<OperasyonTipleriCevabi>('/operasyon-tipleri?pasifler=true') });
  const istasyonSorgusu = useQuery({ queryKey: anahtarlar.istasyonlar, queryFn: () => api.get<IstasyonlarCevabi>('/istasyonlar?pasifler=true') });
  // Rotayı göremeyen kişide kullanım okunamaz; liste onu beklemeden açılsın diye yeniden denenmez.
  const rota = useQuery({ queryKey: anahtarlar.rotaKullanimi, queryFn: () => api.get<SeceneklerCevabi>('/rota/secenekler'), retry: false });
  const istasyonlar = useMemo(() => istasyonSorgusu.data?.istasyonlar ?? [], [istasyonSorgusu.data]);
  const satirlar = useMemo(() => {
    const kullanimlar = new Map((rota.data?.operasyonTipleri ?? []).map((t) => [t.id, t.kullanim]));
    const adlar = new Map(istasyonlar.map((i) => [i.id, istasyonBasligi(i)]));
    return (liste.data?.operasyonTipleri ?? [])
      .map((t): Satir => ({
        t, kullanim: kullanimlar.get(t.id) ?? null,
        istasyon: t.varsayilanIstasyonId === null ? null : adlar.get(t.varsayilanIstasyonId) ?? 'Alınamadı',
      }))
      .sort((a, b) => GRUP_SIRASI.indexOf(a.t.grup) - GRUP_SIRASI.indexOf(b.t.grup));
  }, [liste.data, rota.data, istasyonlar]);
  const kayitlar = useMemo(() => new Map(satirlar.map((r) => [anahtari(r), r])), [satirlar]);
  const { yaz, iletiler } = useHucreYazma({ y, kayitlar, adi: kodu, komut: (r, sutun, deger) => hucreKomutu(r, sutun, deger, istasyonlar) });
  const duzenSutunlari = useMemo((): DuzenSutunu[] => [
    { anahtar: 'ad', baslik: 'Operasyon tipi' },
    { anahtar: 'grup', baslik: 'Grup', tur: 'secim', acilir: true, secenekler: OPERASYON_GRUP_SECENEKLERI },
    { anahtar: 'hazirlik', baslik: 'Hazırlık dk', tur: 'sayi' }, { anahtar: 'birim', baslik: 'Birim dk', tur: 'sayi' },
    { anahtar: 'istasyon', baslik: 'Varsayılan istasyon', tur: 'secim', secenekler: kullanilabilir(istasyonlar, new Set(satirlar.map((r) => r.t.varsayilanIstasyonId)), istasyonBasligi) },
    { anahtar: 'durum', baslik: 'Durum', tur: 'secim', acilir: true, secenekler: AKTIFLIK },
  ], [istasyonlar, satirlar]);
  if (liste.isError) return <DurumKutusu durum="hata" yenile={() => { void liste.refetch(); }} />;
  // Yan veri de gelince çizilir: satırlar sonradan dolunca tablo hepsini "değişti" diye boyardı.
  if (liste.isPending || istasyonSorgusu.isPending || rota.isPending) return <DurumKutusu durum="yukleniyor" />;

  const cip = (deger: string, baslik: string, uyar: (r: Satir) => boolean, okundu = true): TabloCipi<Satir> => ({ deger, baslik, uyar, sayi: okundu ? satirlar.filter(uyar).length : null });
  return (
    <>
      <ModulTablosu<Satir>
        ad="Operasyon tipleri" anahtar="istasyonlar-operasyon-tipleri" satirlar={satirlar} sutunlar={SUTUNLAR} satirAnahtari={anahtari} yerTutucu="Kod, ad, istasyon"
        cip={suzgec} cipDegistir={suzgecYaz} iletiler={iletiler}
        cipler={[
          cip('', 'Aktif', (r) => r.t.aktif), cip('suresiz', 'Birim süresi yok', (r) => r.t.aktif && r.t.varsayilanBirimDk === null),
          cip('kullanilmayan', 'Rotada yok', (r) => r.t.aktif && r.kullanim === 0, !rota.isError), cip('pasif', 'Pasif', (r) => !r.t.aktif),
        ]}
        gruplar={[{ anahtar: 'grup', baslik: 'Grup', yol: (r) => [OPERASYON_GRUP_ADLARI[r.t.grup]] }]} varsayilanGrup="grup"
        satirSec={yazabilir ? seciliYaz : undefined} yeni={yazabilir ? { metin: 'Operasyon tipi', ac: () => { seciliYaz('yeni'); } } : undefined}
        duzenle={yazabilir ? {
          sutunlar: duzenSutunlari, oku, etiket: kodu, yaz: (r, sutun, deger, gorulen) => { yaz({ k: anahtari(r), sutun, deger, gorulen }); },
          kapali: (_r, sutun) => sutun === 'istasyon' && istasyonSorgusu.isError, hata: (r, sutun) => y.hatalar[`${anahtari(r)}:${sutun}`],
        } : undefined}
        kisa={(r, s) => ({ baslik: kisaParca(r.t.ad, 'ad'), rozet: s('durum'), alt: [s('kod'), s('grup')], satirlar: [[s('kullanim')], [s('istasyon')]] })}
      />
      {secili !== null && (
        <OperasyonTipiFormu key={secili === 'yeni' ? 'yeni' : secili.t.id} kayit={secili === 'yeni' ? null : secili.t} kullanim={secili === 'yeni' ? null : secili.kullanim}
          kapat={() => { seciliYaz(null); }} />
      )}
    </>
  );
}
