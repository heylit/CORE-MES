import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import type { SablonOzeti } from '#paylasilan/sozlesme/formlar.ts';
import type { YonetimBelgesiSatiri } from '#paylasilan/sozlesme/yonetim-belgesi.ts';
import { YONETIM_BELGESI_TURLERI, YONETIM_BELGESI_TUR_ADLARI, type YonetimBelgesiTuru } from '#paylasilan/sozlesme/yonetim-belgesi-sabitleri.ts';
import { Bant, Dugme, DurumKutusu, Rozet, SayfaBasligi, Secim, Tablo, useTelefon, type RozetTonu, type Sutun } from '../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../ortak/veri/api.ts';
import { sadelestir } from '../../ortak/veri/arama-metni.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { BelgeTopluAl } from './belgeler/BelgeTopluAl.tsx';
import { BelgeTopluIs, type TopluKip } from './belgeler/BelgeTopluIs.tsx';
import { YeniBelge } from './belgeler/BelgePencereleri.tsx';
import { acikNotu, belgeDurumu } from './belgeler/gorunum.ts';
import { SABLON_DURUMU, listeOlabilir, tarihMetni } from './gorunum.ts';
import { AdHucresi } from './AdHucresi.tsx';
import { TopluAl } from './TopluAl.tsx';
import { TopluYayin } from './TopluYayin.tsx';
import { useBelgeler, useFormAra, useKategoriler, useSablonlar, useTasarimListesi } from './veri.ts';
import './formlar.css';

// Formlar ve Belgeler (4016, 4886): bütün şirket formları, prosedür ve talimatlar tek kütüphanede; bölüm fihristi, süzgeç ve arama.
// Hazırlayan taslakları ve arşivi de görür, buradan yenisini açar, klasörden toplu alır ve topluca yayımlar.
const ARAMA_BEKLEME_MS = 300;
type DurumSuzgeci = 'yayinda' | 'taslak' | 'onay' | 'arsiv';
const DURUMLAR = [
  { deger: 'hepsi', baslik: 'Hepsi' }, { deger: 'yayinda', baslik: 'Yayında' }, { deger: 'taslak', baslik: 'Taslak' }, { deger: 'onay', baslik: 'Onay bekleyen' }, { deger: 'arsiv', baslik: 'Arşivde' },
] as const;

interface Satir {
  anahtar: string; no: string; ad: string; bolumId: number | null; bolum: string; rev: string | null; revTarihi: string | null; tur: 'form' | YonetimBelgesiTuru; durum: { ad: string; ton: RozetTonu };
  suzgec: readonly DurumSuzgeci[]; notlar: readonly string[]; gecti: boolean; yol: string; form: SablonOzeti | null; belge: YonetimBelgesiSatiri | null;
}
const turAdi = (t: Satir['tur']): string => (t === 'form' ? 'Form' : YONETIM_BELGESI_TUR_ADLARI[t]);

const formSatiri = (f: SablonOzeti): Satir => ({
  // Yayımlanmamış formun revizyonu kâğıttakidir.
  anahtar: `f${String(f.id)}`, no: f.kod, ad: f.ad, bolumId: f.kategoriId, bolum: f.kategori, rev: f.revNo ?? f.tasarim?.asilRevNo ?? null, revTarihi: f.revTarihi ?? f.tasarim?.asilRevTarihi ?? null,
  tur: 'form', durum: SABLON_DURUMU[f.durum], suzgec: [f.durum], gecti: false, yol: f.durum === 'yayinda' ? `/formlar/${String(f.id)}` : `/formlar/tasarim/${String(f.id)}`,
  notlar: [...(f.tasarim?.kisisel === true ? ['Kişisel bilgi'] : []), ...(listeOlabilir(f) ? ['Liste olabilir'] : [])], form: f, belge: null,
});
function belgeSatiri(b: YonetimBelgesiSatiri, durumVar: boolean): Satir {
  const acik = acikNotu(b);
  return {
    anahtar: `b${String(b.id)}`, no: b.numara, ad: b.ad, bolumId: b.bolumId, bolum: b.bolum, rev: b.revNo ?? b.acik?.revNo ?? null, revTarihi: b.revTarihi ?? b.acik?.revTarihi ?? null,
    tur: b.tur, durum: belgeDurumu(b), gecti: b.gozdenGecirmeGecti, yol: `/formlar/belge/${String(b.id)}`, form: null, belge: b,
    suzgec: [...(b.durum === 'yayinda' ? ['yayinda' as const] : b.durum === 'kaldirildi' ? ['arsiv' as const] : []), ...(b.acik === null ? [] : [b.acik.durum === 'taslak' ? 'taslak' as const : 'onay' as const])],
    // Durum sütunu yalnız hazırlayan ve yayımlayanda vardır; okuyan kaldırılmış belgeyi adının altında görür.
    notlar: [...(b.durum === 'kaldirildi' && !durumVar ? ['Yürürlükten kaldırıldı'] : []), ...(acik === null ? [] : [acik]), ...(b.gozdenGecirmeGecti && durumVar ? [`Gözden geçirme günü geçti: ${tarihMetni(b.gozdenGecirme)}`] : [])],
  };
}

type Pencere = 'al' | 'belge-al' | 'yeni-belge' | { formlar: readonly SablonOzeti[] } | { belgeler: readonly YonetimBelgesiSatiri[]; kip: TopluKip };

export function FormListesi() {
  const git = useNavigate();
  const yetki = useYetki();
  const yazar = yetki.var('formlar.sablon-yaz');
  const belgeHazirlar = yetki.var('belge-merkezi.yonetim-yaz');
  const yayinda = useSablonlar(!yazar);
  const hepsi = useTasarimListesi(yazar);
  const q = yazar ? hepsi : yayinda;
  const belgeler = useBelgeler(yetki.var('belge-merkezi.yonetim-oku'));
  // Yönetici işlemi taşısa da yayımlayamaz: kararı sunucu verir.
  const belgeYayimlar = belgeler.data?.yetki.yayimlar === true;
  const durumVar = yazar || belgeHazirlar || belgeYayimlar;
  const bolumler = useKategoriler();
  const [adres, adresYaz] = useSearchParams();
  const [girdi, girdiYaz] = useState(adres.get('ara') ?? '');
  const [pencere, pencereYaz] = useState<Pencere | null>(null);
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
  const durum = durumVar ? adres.get('durum') ?? 'hepsi' : 'hepsi';
  const tur = adres.get('tur') ?? '';
  const yazilar = useMemo(() => new Map((icerikte.data?.eslesenler ?? []).map((e) => [e.id, e.yazi])), [icerikte.data]);
  const tumu = useMemo(() => [...(sablonlar ?? []).map(formSatiri), ...(belgeler.data?.belgeler ?? []).map((b) => belgeSatiri(b, durumVar))], [sablonlar, belgeler.data, durumVar]);
  const liste = useMemo(() => {
    const a = sadelestir(aranan);
    return tumu
      .filter((s) => (durum === 'hepsi' || s.suzgec.some((d) => d === durum)) && (tur === '' || s.tur === tur)
        && (a === '' || sadelestir(`${s.no} ${s.ad}`).includes(a) || (s.form !== null && yazilar.has(s.form.id))))
      .toSorted((x, y) => Number(y.gecti) - Number(x.gecti) || x.bolum.localeCompare(y.bolum, 'tr') || x.no.localeCompare(y.no, 'tr', { numeric: true }));
  }, [tumu, durum, tur, aranan, yazilar]);
  if (q.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(q.error, 'Formlar alınamadı')} yenile={() => { void q.refetch(); }} />;
  if (sablonlar === undefined || belgeler.isLoading) return <DurumKutusu durum="yukleniyor" mesaj="Formlar ve belgeler yükleniyor" />;

  // Fihristin sayıları süzgeci ve aramayı izler: hangi bölümde kaç sonuç olduğu görünür.
  const sayi = (id: number | null) => (id === null ? liste.length : liste.filter((s) => s.bolumId === id).length);
  const fihrist: { id: number | null; ad: string }[] = [
    { id: null, ad: 'Bütün bölümler' },
    ...(bolumler.data?.kategoriler ?? []).map((k) => ({ id: k.id, ad: k.ad })).toSorted((a, b) => a.ad.localeCompare(b.ad, 'tr')),
  ];
  const varOlanTurler = new Set(tumu.map((s) => s.tur));
  const turler = [{ deger: 'form', baslik: 'Form' }, ...YONETIM_BELGESI_TURLERI.map((t) => ({ deger: t, baslik: YONETIM_BELGESI_TUR_ADLARI[t] }))].filter((t) => t.deger === tur || varOlanTurler.has(t.deger as Satir['tur']));
  const gorunen = bolum === null ? liste : liste.filter((s) => s.bolumId === bolum);
  const alt = (s: Satir) => {
    const yazi = aranan !== '' && s.form !== null && !sadelestir(`${s.no} ${s.ad}`).includes(sadelestir(aranan)) ? yazilar.get(s.form.id) : undefined;
    return [...(telefon ? [`${s.no}${s.rev === null ? '' : ` · Rev ${s.rev}`}`] : []), ...(s.tur === 'form' ? [] : [turAdi(s.tur)]), ...s.notlar, ...(yazi === undefined ? [] : [`İçinde: ${yazi}`])];
  };
  const sutunlar: Sutun<Satir>[] = [
    { anahtar: 'kod', baslik: 'No', hucre: (s) => s.no, mono: true, kirilmaz: true, kartta: false },
    { anahtar: 'ad', baslik: 'Ad', csv: (s) => s.ad, kartTamSatir: true, hucre: (s) => <AdHucresi ad={s.ad} alt={alt(s)} /> },
    { anahtar: 'rev', baslik: 'Rev', hucre: (s) => s.rev, kartta: false },
    { anahtar: 'tarih', baslik: 'Rev tarihi', kirilmaz: true, kartta: false, hucre: (s) => (s.revTarihi === null ? null : tarihMetni(s.revTarihi)) },
    ...(durumVar ? [{ anahtar: 'durum', baslik: 'Durum', kartRozet: true, csv: (s: Satir) => s.durum.ad, hucre: (s: Satir) => <Rozet ton={s.durum.ton}>{s.durum.ad}</Rozet> }] : []),
  ];
  const belgeSayisi = belgeler.data?.belgeler.length ?? 0;
  const taslak = sablonlar.filter((s) => s.durum === 'taslak').length;
  const secilenBelgeler = (l: readonly Satir[]) => l.flatMap((s) => (s.belge === null ? [] : [s.belge]));
  const toplu = [
    ...(yazar ? [{ anahtar: 'yayimla', baslik: 'Taslakları yayımla', simge: 'check' as const, ton: 'birincil' as const, yap: (l: readonly Satir[]) => pencereYaz({ formlar: l.flatMap((s) => (s.form === null ? [] : [s.form])) }) }] : []),
    ...(belgeHazirlar && belgeSayisi > 0 ? [{ anahtar: 'belge-gonder', baslik: 'Belgeleri onaya gönder', simge: 'file' as const, yap: (l: readonly Satir[]) => pencereYaz({ kip: 'gonder', belgeler: secilenBelgeler(l) }) }] : []),
    ...(belgeYayimlar && belgeSayisi > 0 ? [{ anahtar: 'belge-yayimla', baslik: 'Belgeleri yayımla', simge: 'check' as const, yap: (l: readonly Satir[]) => pencereYaz({ kip: 'yayimla', belgeler: secilenBelgeler(l) }) }] : []),
  ];
  const yeniForm = () => { void git(`/formlar/yeni${bolum === null ? '' : `?bolum=${String(bolum)}`}`); };
  const birincil = yazar ? { etiket: 'Yeni form', simge: 'plus' as const, yap: yeniForm } : belgeHazirlar ? { etiket: 'Yeni belge', simge: 'plus' as const, yap: () => pencereYaz('yeni-belge') } : null;
  const eylemler = [
    ...(yazar && belgeHazirlar ? [{ anahtar: 'yeni-belge', baslik: 'Yeni prosedür, talimat', simge: 'plus' as const, sec: () => { pencereYaz('yeni-belge'); } }] : []),
    ...(yazar ? [{ anahtar: 'al', baslik: 'Klasörden toplu al', simge: 'upload' as const, sec: () => { pencereYaz('al'); } }] : []),
    ...(belgeHazirlar ? [{ anahtar: 'belge-al', baslik: 'Klasörden belge al (PDF)', simge: 'upload' as const, sec: () => { pencereYaz('belge-al'); } }] : []),
  ];
  const GECTI = 'Gözden geçirme günü geçenler';
  return (
    <div className="tc-frm-sayfa">
      <SayfaBasligi baslik="Formlar ve Belgeler" simge="file" eylemler={eylemler} {...(birincil === null ? {} : { birincil })}
        alt={[`${String(sablonlar.length)} form`, ...(belgeSayisi > 0 ? [`${String(belgeSayisi)} belge`] : []), ...(yazar ? [`${String(taslak)} form taslağı`] : [])].join(' · ')} />
      {belgeler.isError && <Bant ton="uyari" eylem={<Dugme simge="rotate" onClick={() => { void belgeler.refetch(); }}>Yeniden dene</Dugme>}>{hataIletisi(belgeler.error, 'Prosedür ve talimatlar alınamadı; yalnız formlar gösteriliyor.')}</Bant>}
      {belgeler.data?.yayimlayanVar === false && belgeSayisi > 0 && <Bant ton="uyari" rol="note">Prosedür ve talimat yayımlayabilecek etkin kişi yok. Hazırlama sürer; yayımlamak için Genel Müdür Yardımcısı rolü verilmelidir.</Bant>}
      <div className="tc-frm-kutuphane">
        <nav className="tc-frm-fihrist" aria-label="Bölümler">
          {fihrist.map((b) => (
            <button key={b.id ?? 0} type="button" aria-pressed={bolum === b.id} onClick={() => suz('bolum', b.id === null ? '' : String(b.id))}>
              <span>{b.ad}</span><small>{sayi(b.id)}</small>
            </button>
          ))}
        </nav>
        <div className="tc-frm-yigin">
          <div className="tc-frm-suzgec">
            <div className="tc-frm-fihrist-dar">
              <Secim etiket="Bölüm" value={bolum === null ? '' : String(bolum)} onChange={(e) => suz('bolum', e.target.value)}
                secenekler={fihrist.map((b) => ({ deger: b.id === null ? '' : String(b.id), baslik: `${b.ad} (${String(sayi(b.id))})` }))} />
            </div>
            {turler.length > 1 && <Secim etiket="Tür" bosSecenek="Bütün türler" value={tur} onChange={(e) => suz('tur', e.target.value)} secenekler={turler} />}
          </div>
          <Tablo<Satir> etiket="Formlar" satirlar={gorunen} satirAnahtari={(s) => s.anahtar} sutunlar={sutunlar} kip="kayit" mesgul={icerikte.isFetching}
            satirSec={(s) => { void git(s.yol); }}
            bosMesaj={tumu.length === 0 ? (yazar ? 'Henüz form yok. Yeni form açın ya da klasörden toplu alın.' : 'Yayında form ya da belge yok.') : icerikte.isFetching ? 'Formların içinde aranıyor.' : 'Bu seçimde form ya da belge yok.'}
            arac={{
              arama: { deger: girdi, degistir: girdiYaz, etiket: 'Form ya da belge ara', yerTutucu: 'No, ad ya da formun içindeki yazı' },
              ...(durumVar ? { suzgec: { etiket: 'Durum', secenekler: DURUMLAR, secili: durum, sec: (d: string) => suz('durum', d === 'hepsi' ? '' : d) } } : {}),
              csv: { ad: 'formlar' },
            }}
            {...(bolum === null ? { grup: { yol: (s: Satir) => [s.gecti && durumVar ? GECTI : s.bolum], baslik: (y: readonly string[]) => y[0] ?? '' } } : {})}
            {...(toplu.length > 0 ? { toplu: { eylemler: toplu } } : {})} />
        </div>
      </div>
      {pencere === 'al' && <TopluAl sablonlar={sablonlar} kapat={() => pencereYaz(null)} />}
      {pencere === 'belge-al' && <BelgeTopluAl kapat={() => pencereYaz(null)} />}
      {pencere === 'yeni-belge' && <YeniBelge bolumId={bolum} sonra={(id) => { void git(`/formlar/belge/${String(id)}`); }} kapat={() => pencereYaz(null)} />}
      {pencere !== null && typeof pencere === 'object' && ('formlar' in pencere
        ? <TopluYayin secilen={pencere.formlar} kapat={() => pencereYaz(null)} />
        : <BelgeTopluIs kip={pencere.kip} secilen={pencere.belgeler} kapat={() => pencereYaz(null)} />)}
    </div>
  );
}
