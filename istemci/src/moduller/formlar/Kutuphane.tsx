import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { SablonOzeti } from '#paylasilan/sozlesme/formlar.ts';
import { DurumKutusu, Rozet, SayfaBasligi, Secim, Tablo, useTelefon, type Sutun } from '../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../ortak/veri/api.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { FormTasarlayici } from './FormTasarlayici.tsx';
import { SABLON_DURUMU, kucukHarf, listeOlabilir, tarihMetni } from './gorunum.ts';
import { AdHucresi } from './AdHucresi.tsx';
import { TopluAl } from './TopluAl.tsx';
import { TopluYayin } from './TopluYayin.tsx';
import { useFormAra, useKategoriler, useSablonlar, useTasarimListesi } from './veri.ts';
import './formlar.css';

// Formlar (4016, 4886): bütün şirket formları tek kütüphanede; bölüm fihristi, süzgeç ve form içinde arama. Form hazırlayan
// taslakları ve arşivi de görür, buradan yeni form açar, klasörden toplu alır ve topluca yayımlar.
const ARAMA_BEKLEME_MS = 300;
const DURUMLAR = [
  { deger: 'hepsi', baslik: 'Hepsi' }, { deger: 'yayinda', baslik: 'Yayında' }, { deger: 'taslak', baslik: 'Taslak' }, { deger: 'arsiv', baslik: 'Arşivde' },
] as const;

export function FormListesi() {
  const git = useNavigate();
  const yazar = useYetki().var('formlar.sablon-yaz');
  const yayinda = useSablonlar(!yazar);
  const hepsi = useTasarimListesi(yazar);
  const q = yazar ? hepsi : yayinda;
  const bolumler = useKategoriler();
  const [adres, adresYaz] = useSearchParams();
  const [girdi, girdiYaz] = useState(adres.get('ara') ?? '');
  const [pencere, pencereYaz] = useState<'al' | null>(null);
  const [yayimlanacak, yayimlanacakYaz] = useState<readonly SablonOzeti[] | null>(null);
  const telefon = useTelefon();
  const aranan = adres.get('ara') ?? '';
  const icerikte = useFormAra(aranan);
  const suz = (anahtar: string, deger: string) => {
    adresYaz((eski) => {
      const yeni = new URLSearchParams(eski);
      if (deger === '') yeni.delete(anahtar); else yeni.set(anahtar, deger);
      return yeni;
    }, { replace: true });
  };
  useEffect(() => {
    if (girdi.trim() === aranan) return undefined;
    const t = setTimeout(() => { suz('ara', girdi.trim()); }, ARAMA_BEKLEME_MS);
    return () => { clearTimeout(t); };
  });

  const sablonlar = q.data?.sablonlar;
  const bolum = Number(adres.get('bolum') ?? '') || null;
  const durum = yazar ? adres.get('durum') ?? 'hepsi' : 'hepsi';
  const yazilar = useMemo(() => new Map((icerikte.data?.eslesenler ?? []).map((e) => [e.id, e.yazi])), [icerikte.data]);
  const liste = useMemo(() => {
    const a = kucukHarf(aranan);
    return (sablonlar ?? [])
      .filter((s) => (durum === 'hepsi' || s.durum === durum) && (a === '' || kucukHarf(`${s.kod} ${s.ad}`).includes(a) || yazilar.has(s.id)))
      .toSorted((x, y) => x.kategori.localeCompare(y.kategori, 'tr') || x.kod.localeCompare(y.kod, 'tr', { numeric: true }));
  }, [sablonlar, durum, aranan, yazilar]);
  if (q.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(q.error, 'Formlar alınamadı')} yenile={() => { void q.refetch(); }} />;
  if (sablonlar === undefined) return <DurumKutusu durum="yukleniyor" mesaj="Formlar yükleniyor" />;

  // Fihristin sayıları süzgeci ve aramayı izler: hangi bölümde kaç sonuç olduğu görünür.
  const sayi = (id: number | null) => (id === null ? liste.length : liste.filter((s) => s.kategoriId === id).length);
  const fihrist: { id: number | null; ad: string }[] = [
    { id: null, ad: 'Bütün bölümler' },
    ...(bolumler.data?.kategoriler ?? []).map((k) => ({ id: k.id, ad: k.ad })).toSorted((a, b) => a.ad.localeCompare(b.ad, 'tr')),
  ];
  const gorunen = bolum === null ? liste : liste.filter((s) => s.kategoriId === bolum);
  // Yayımlanmamış formun revizyonu kâğıttakidir.
  const rev = (s: SablonOzeti) => s.revNo ?? s.tasarim?.asilRevNo ?? null;
  const alt = (s: SablonOzeti) => {
    const yazi = aranan !== '' && !kucukHarf(`${s.kod} ${s.ad}`).includes(kucukHarf(aranan)) ? yazilar.get(s.id) : undefined;
    return [
      ...(telefon ? [`${s.kod}${rev(s) === null ? '' : ` · Rev ${String(rev(s))}`}`] : []),
      ...(s.tasarim?.kisisel === true ? ['Kişisel bilgi'] : []), ...(listeOlabilir(s) ? ['Liste olabilir'] : []),
      ...(yazi === undefined ? [] : [`İçinde: ${yazi}`]),
    ];
  };
  const sutunlar: Sutun<SablonOzeti>[] = [
    { anahtar: 'kod', baslik: 'No', hucre: (s) => s.kod, mono: true, kirilmaz: true, kartta: false },
    { anahtar: 'ad', baslik: 'Ad', csv: (s) => s.ad, kartTamSatir: true, hucre: (s) => <AdHucresi ad={s.ad} alt={alt(s)} /> },
    { anahtar: 'rev', baslik: 'Rev', hucre: rev, kartta: false },
    { anahtar: 'tarih', baslik: 'Rev tarihi', kirilmaz: true, kartta: false, hucre: (s) => { const t = s.revTarihi ?? s.tasarim?.asilRevTarihi ?? null; return t === null ? null : tarihMetni(t); } },
    ...(yazar ? [{ anahtar: 'durum', baslik: 'Durum', kartRozet: true, csv: (s: SablonOzeti) => SABLON_DURUMU[s.durum].ad, hucre: (s: SablonOzeti) => <Rozet ton={SABLON_DURUMU[s.durum].ton}>{SABLON_DURUMU[s.durum].ad}</Rozet> }] : []),
  ];
  const taslak = sablonlar.filter((s) => s.durum === 'taslak').length;
  return (
    <div className="tc-frm-sayfa">
      <SayfaBasligi baslik="Formlar" simge="file" alt={yazar ? `${String(sablonlar.length)} form · ${String(taslak)} taslak` : `${String(sablonlar.length)} form`}
        {...(yazar ? { birincil: { etiket: 'Yeni form', simge: 'plus', yap: () => { void git(`/formlar/yeni${bolum === null ? '' : `?bolum=${String(bolum)}`}`); } },
          eylemler: [{ anahtar: 'al', baslik: 'Klasörden toplu al', simge: 'upload', sec: () => { pencereYaz('al'); } }] } : {})} />
      <div className="tc-frm-kutuphane">
        <nav className="tc-frm-fihrist" aria-label="Bölümler">
          {fihrist.map((b) => (
            <button key={b.id ?? 0} type="button" aria-pressed={bolum === b.id} onClick={() => suz('bolum', b.id === null ? '' : String(b.id))}>
              <span>{b.ad}</span><small>{sayi(b.id)}</small>
            </button>
          ))}
        </nav>
        <div className="tc-frm-fihrist-dar">
          <Secim etiket="Bölüm" value={bolum === null ? '' : String(bolum)} onChange={(e) => suz('bolum', e.target.value)}
            secenekler={fihrist.map((b) => ({ deger: b.id === null ? '' : String(b.id), baslik: `${b.ad} (${String(sayi(b.id))})` }))} />
        </div>
        <div>
          <Tablo<SablonOzeti> etiket="Formlar" satirlar={gorunen} satirAnahtari={(s) => s.id} sutunlar={sutunlar} kip="kayit" mesgul={icerikte.isFetching}
            satirSec={(s) => { void git(s.durum === 'yayinda' ? `/formlar/${String(s.id)}` : `/formlar/tasarim/${String(s.id)}`); }}
            bosMesaj={sablonlar.length === 0 ? (yazar ? 'Henüz form yok. Yeni form açın ya da klasörden toplu alın.' : 'Yayında form yok.') : icerikte.isFetching ? 'Formların içinde aranıyor.' : 'Bu seçimde form yok.'}
            arac={{
              arama: { deger: girdi, degistir: girdiYaz, etiket: 'Form ara', yerTutucu: 'No, ad ya da formun içindeki yazı' },
              ...(yazar ? { suzgec: { etiket: 'Durum', secenekler: DURUMLAR, secili: durum, sec: (d: string) => suz('durum', d === 'hepsi' ? '' : d) } } : {}),
              csv: { ad: 'formlar' },
            }}
            {...(bolum === null ? { grup: { yol: (s: SablonOzeti) => [s.kategori], baslik: (y: readonly string[]) => y[0] ?? '' } } : {})}
            {...(yazar ? { toplu: { eylemler: [{ anahtar: 'yayimla', baslik: 'Taslakları yayımla', simge: 'check' as const, ton: 'birincil' as const, yap: (s: readonly SablonOzeti[]) => yayimlanacakYaz(s) }] } } : {})} />
        </div>
      </div>
      {pencere === 'al' && <TopluAl sablonlar={sablonlar} kapat={() => pencereYaz(null)} />}
      {yayimlanacak !== null && <TopluYayin secilen={yayimlanacak} kapat={() => yayimlanacakYaz(null)} />}
    </div>
  );
}

// Stüdyo kütüphaneden kendi adresiyle açılır: Sistem Ayarları'nı açamayan form hazırlayan da kullanır.
export function FormStudyosu({ id }: { id: number | null }) {
  const git = useNavigate();
  const [adres] = useSearchParams();
  const bolum = Number(adres.get('bolum') ?? '') || null;
  return (
    <div className="tc-frm-sayfa">
      <FormTasarlayici ilk={id === null ? { tur: 'yeni', bolum, kaynak: '' } : { tur: 'studyo', id }} cikis={() => { void git('/formlar'); }} />
    </div>
  );
}
