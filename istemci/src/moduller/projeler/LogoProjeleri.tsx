import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { LogoProjeAynaCevabi, LogoProjeAynaKumesi, LogoProjeAynaSatiri } from '#paylasilan/sozlesme/logo.ts';
import { Dugme, DurumKutusu, Pencere, Rozet, Tablo, type RozetTonu, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { saatMetni } from '../../ortak/veri/zaman-metni.ts';
import { useAdresAramasi } from '../../ortak/veri/adres-aramasi.ts';
import { tarihMetni } from './gosterim.ts';
import { ProjeAlmaPaneli } from './LogodanAl.tsx';
import './projeler.css';

// 4611: Projeler > "Logo'da eksik". Logo'daki bütün projeler (seçim listesi okumasının saatte bir yenilediği ayna) CORE karşılığıyla
// ortak tabloda; arama, küme ve sayfa sunucuda. CORE'da olmayanın satırında Al, aynı kodlu CORE projesi olanda Bağla: ikisi de var olan
// Logo'dan proje alma penceresini (4174, 4291) o projeyle açar; kural sunucudadır (onaylı siparişle açılır, Logo'ya yazılmaz).
const SAYFA_BOYU = 25;
// Proje listesi saatte bir okunur (sunucu secim-listeleri LISTE_TAZELEME_MS); iki saatte okunmadıysa gecikmiş sayılır.
const OKUMA_GECIKMESI_MS = 2 * 60 * 60_000;
const ARAMA_ARALIGI_MS = 300;

export const logoProjeAynaAnahtari = ['logo', 'proje-ayna'] as const;
const yol = (q: { sayfa: number; ara: string; kume: string; sayfaBoyu?: number }): string => {
  const p = new URLSearchParams({ sayfa: String(q.sayfa), sayfaBoyu: String(q.sayfaBoyu ?? SAYFA_BOYU) });
  if (q.ara !== '') p.set('ara', q.ara);
  if (q.kume !== '') p.set('kume', q.kume);
  return `/logo/proje-ayna?${p.toString()}`;
};

// Başlıktaki rozet ve sekme sayısı için: ilk sayfa, süzgeçsiz (kume sayıları bütün listedendir).
export function useLogoProjeOzeti(acik = true) {
  return useQuery({
    queryKey: [...logoProjeAynaAnahtari, 'ozet'],
    queryFn: () => api.get<LogoProjeAynaCevabi>(yol({ sayfa: 1, ara: '', kume: '', sayfaBoyu: 1 })),
    refetchInterval: 60_000,
    retry: false,
    enabled: acik,
  });
}
const kumeSayisi = (d: LogoProjeAynaCevabi | undefined, k: LogoProjeAynaKumesi | ''): number => d?.kumeler.find((x) => x.deger === k)?.sayi ?? 0;
// Sekmede ve rozette: CORE'da olmayan (Al) ve bağlanacak (Bağla) projeler. Okuma kapalı ve aynada proje yoksa null (sekme çizilmez).
export function logoProjeEksikSayisi(d: LogoProjeAynaCevabi | undefined): number | null {
  if (d === undefined || (!d.acik && kumeSayisi(d, '') === 0)) return null;
  return kumeSayisi(d, 'eksik') + kumeSayisi(d, 'bagla');
}

// Başlığın kenarındaki "Logo" düğmesi (öteki listelerdeki senkron düğmesiyle aynı görünüm): nokta okumanın güncelliği, sayı eksik projeler;
// basınca "Logo'da eksik" sekmesi açılır.
export function LogoProjeDugmesi({ ac }: { ac: () => void }) {
  const d = useLogoProjeOzeti().data;
  const n = logoProjeEksikSayisi(d);
  if (d === undefined || n === null) return null;
  const gecikti = d.sonOkuma === null || Date.now() - Date.parse(d.sonOkuma) > OKUMA_GECIKMESI_MS;
  const ton = !d.acik ? 'kapali' : gecikti ? 'uyari' : 'tamam';
  const kisa = !d.acik ? 'okuma kapalı' : d.sonOkuma === null ? 'henüz okunmadı' : `son okuma ${saatMetni(d.sonOkuma)}${gecikti ? ', gecikti' : ''}`;
  const ad = `Logo projeleri: ${kisa}; ${String(n)} proje CORE'da eksik`;
  return (
    <span className="tc-prj-logo-kutu">
      <Dugme className="tc-prj-logo-dugme" data-ton={ton} aria-label={ad} title={ad} onClick={ac}>
        <span className="tc-prj-logo-dugme-ad" aria-hidden="true">Logo</span>
        <span className="tc-prj-logo-nokta" aria-hidden="true" />
        {n > 0 && <span className="tc-prj-logo-sayi" aria-hidden="true">{n}</span>}
      </Dugme>
    </span>
  );
}

const KUMELER: readonly { deger: LogoProjeAynaKumesi | ''; baslik: string }[] = [
  { deger: '', baslik: 'Hepsi' }, { deger: 'eksik', baslik: 'CORE\'da yok' }, { deger: 'bagla', baslik: 'Aynı kod CORE\'da' },
  { deger: 'core', baslik: 'CORE\'a bağlı' }, { deger: 'pasif', baslik: 'Logo\'da pasif' },
];
const KUME_ROZETI: Readonly<Record<LogoProjeAynaKumesi, { ton: RozetTonu; metin: string }>> = {
  eksik: { ton: 'uyari', metin: 'CORE\'da yok' }, bagla: { ton: 'bilgi', metin: 'Bağlanacak' },
  core: { ton: 'tamam', metin: 'Bağlı' }, pasif: { ton: 'pasif', metin: 'Logo\'da pasif' },
};

function useGecikmeli(deger: string, ms: number): string {
  const [g, gYaz] = useState(deger);
  useEffect(() => {
    const t = setTimeout(() => { gYaz(deger); }, ms);
    return () => { clearTimeout(t); };
  }, [deger, ms]);
  return g;
}

function CoreKarsiligi({ r }: { r: LogoProjeAynaSatiri }) {
  const p = r.core ?? r.bagla;
  return (
    <span className="tc-prj-logo-core">
      <Rozet ton={KUME_ROZETI[r.kume].ton}>{KUME_ROZETI[r.kume].metin}</Rozet>
      {p !== null && <Link to={`/projeler/${String(p.projeId)}`} onClick={(o) => { o.stopPropagation(); }}>{p.kod}</Link>}
    </span>
  );
}

export function LogoProjeleri({ yazabilir }: { yazabilir: boolean }) {
  const [ara, araYaz] = useAdresAramasi('logo-ara');
  const [kume, kumeYaz] = useState<LogoProjeAynaKumesi | ''>('');
  const [sayfa, sayfaYaz] = useState(1);
  const [acilan, acilanYaz] = useState<LogoProjeAynaSatiri | null>(null);
  const araGecikmeli = useGecikmeli(ara.trim(), ARAMA_ARALIGI_MS);
  const liste = useQuery({
    queryKey: [...logoProjeAynaAnahtari, 'liste', sayfa, araGecikmeli, kume],
    queryFn: () => api.get<LogoProjeAynaCevabi>(yol({ sayfa, ara: araGecikmeli, kume })),
    placeholderData: keepPreviousData,
  });
  const veri = liste.data;
  const sutunlar: Sutun<LogoProjeAynaSatiri>[] = [
    { anahtar: 'kod', baslik: 'Logo proje kodu', mono: true, kirilmaz: true, sabit: 'sol', hucre: (r) => r.kod },
    { anahtar: 'ad', baslik: 'Proje adı', kes: true, kartta: true, hucre: (r) => r.ad },
    {
      anahtar: 'core', baslik: 'CORE', kartta: true, hucre: (r) => <CoreKarsiligi r={r} />,
      csv: (r) => [KUME_ROZETI[r.kume].metin, (r.core ?? r.bagla)?.kod].filter(Boolean).join(' '),
    },
    { anahtar: 'degisme', baslik: 'Logo\'da değişti', mono: true, kirilmaz: true, csv: (r) => r.logoDegisme ?? '', hucre: (r) => (r.logoDegisme === null ? null : tarihMetni(r.logoDegisme.slice(0, 10))) },
    {
      anahtar: 'islem', baslik: 'İşlem', eylem: true, sabit: 'sag', csv: false, bossaGizle: true,
      hucre: (r) => {
        if (!yazabilir || (r.kume !== 'eksik' && r.kume !== 'bagla')) return null;
        return (
          <span onClick={(o) => { o.stopPropagation(); }}>
            <Dugme simge={r.kume === 'eksik' ? 'download' : 'check'} aria-label={`${r.kod} ${r.kume === 'eksik' ? 'CORE\'a al' : 'bağla'}`} onClick={() => { acilanYaz(r); }}>
              {r.kume === 'eksik' ? 'Al' : 'Bağla'}
            </Dugme>
          </span>
        );
      },
    },
  ];
  const cipler = (
    <div className="tc-tablo-cipler" role="group" aria-label="CORE karşılığına göre süz">
      {KUMELER.map((c) => {
        const n = kumeSayisi(veri, c.deger);
        return (c.deger === '' || n > 0 || kume === c.deger) && (
          <Dugme key={c.deger} aria-pressed={kume === c.deger} onClick={() => { kumeYaz(c.deger); sayfaYaz(1); }}>{`${c.baslik} ${String(n)}`}</Dugme>
        );
      })}
    </div>
  );
  const kapali = veri !== undefined && !veri.acik;
  return (
    <div className="tc-prj-logo">
      <p className="tc-prj-logo-not">
        {kapali
          ? 'Logo proje listesi okuması kapalı (Yönetim > Logo: seçim listeleri); tablo son okunan listeyi gösterir.'
          : `Logo'daki projeler, CORE karşılığıyla. CORE'da olmayan proje Logo'dan alınmış onaylı siparişiyle açılır; aynı kodlu CORE projesi yalnız bağlanır.${veri?.sonOkuma ? ` Son okuma ${saatMetni(veri.sonOkuma)}.` : ''}`}
      </p>
      {liste.isError ? (
        <DurumKutusu durum="hata" mesaj={hataIletisi(liste.error, 'Logo projeleri alınamadı')} yenile={() => { void liste.refetch(); }} />
      ) : (
        <Tablo
          etiket="Logo projeleri"
          sutunlar={sutunlar}
          satirlar={veri?.satirlar ?? []}
          satirAnahtari={(r) => r.logoKayitNo}
          mesgul={liste.isPending}
          // Telefonda kayıt kartı (öteki Logo'da eksik tabloları gibi).
          kip="kayit"
          satirSec={(r) => { if (yazabilir && (r.kume === 'eksik' || r.kume === 'bagla')) acilanYaz(r); }}
          arac={{
            arama: { deger: ara, degistir: (d) => { araYaz(d); sayfaYaz(1); }, etiket: 'Logo projelerinde ara', yerTutucu: 'Logo proje kodu ya da adı, CORE kodu' },
            sol: cipler,
            csv: { ad: 'logo-projeleri' },
            gorunum: { anahtar: 'logo-projeleri' },
          }}
          bosMesaj={ara.trim() !== '' || kume !== '' ? 'Süzgece uyan Logo projesi yok' : 'Logo proje listesi boş'}
          bosEylem={ara.trim() !== '' || kume !== '' ? <Dugme simge="x" onClick={() => { araYaz(''); kumeYaz(''); sayfaYaz(1); }}>Süzgeci temizle</Dugme> : undefined}
          {...(veri ? { sayfalama: { sayfa: veri.sayfa, sayfaBoyu: veri.sayfaBoyu, toplam: veri.toplam, degistir: sayfaYaz } } : {})}
        />
      )}
      <Pencere acik={acilan !== null} kapat={() => { acilanYaz(null); }} baslik={acilan === null ? 'Logo projesi' : `Logo · ${acilan.kod}`} tur="yan" genis>
        {acilan !== null && <ProjeAlmaPaneli aranan={acilan.kod} secili={acilan.logoKayitNo} />}
      </Pencere>
    </div>
  );
}
