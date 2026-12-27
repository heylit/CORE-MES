// Noktalar: fabrika (çıkış ve dönüş noktası), müşteri, tedarikçi, fason, kargo; konum aramayla ya da haritadan.
// Form harita yanında açılır (pencere değil): konum haritaya tıklanarak seçilebilsin.
// Müşteri, tedarikçi ve fason noktası finanstaki firmadan alınır: ad firmadan gelir, konum firmanın iliyle aranır.
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { FirmaKonumu, FirmaSecenegi, Nokta, NoktaGovdesi, NoktaTuru } from '#paylasilan/sozlesme/sevkiyat.ts';
import { Dugme, DurumKutusu, Girdi, Kart, OnayPenceresi, Rozet, Secim, Sekmeler, Tablo, kayitIziSutunu, useBildirim, useListeKipi, type Sutun } from '../../ortak/arayuz/index.ts';
import { useHarita } from '../../ortak/harita/veri.ts';
import { hataIletisi } from '../../ortak/veri/api.ts';
import { AdresArama } from './AdresArama.tsx';
import { DigerSayfalar } from './DigerSayfalar.tsx';
import { FirmaSecimi } from './FirmaSecimi.tsx';
import { paketteki } from './arac-paneli.ts';
import { bugun, NOKTA_TURLERI, NOKTA_TURU_ADI } from './bicim.ts';
import { HaritaPaneli } from './HaritaPaneli.tsx';
import { useFabrikaAyardan, useKonumOnerisi, useKonumsuzFirmalar, useNoktaKomutu, useNoktalar, useYetki } from './veri.ts';
import './sevkiyat.css';

interface Taslak {
  // surum: düzenlenen kaydın açıldığı sürüm (yeni kayıtta kullanılmaz).
  id: number | null; surum: number; ad: string; tur: NoktaTuru; enlem: string; boylam: string; adres: string; durakSuresiDakika: string; firmaId: number | null;
  // 1289 a: bağlı noktanın adresi firmanın koordinatlı adreslerinden seçilir (null merkez); firmada yoksa konum noktada girilir.
  adresId: number | null; konumlar: FirmaKonumu[];
  // Konum aramasına önceden yazılan metin; firma seçilince değişir ve arama yeniden kurulur.
  konumAramasi: string;
  // 2133-3 a: koordinatsız firma seçildi; arama metni firma adresinden çevrimdışı dizin önerisiyle gelir.
  oneriFirmaId: number | null;
  // Fabrikadan tek yön; yalnız harita paketinin dışındaki yerde sorulur.
  elleKilometre: string; elleDakika: string;
}
const bosTaslak = (): Taslak => ({ id: null, surum: 0, ad: '', tur: 'musteri', enlem: '', boylam: '', adres: '', durakSuresiDakika: '20', firmaId: null, adresId: null, konumlar: [], konumAramasi: '', oneriFirmaId: null, elleKilometre: '', elleDakika: '' });
const taslakOf = (n: Nokta): Taslak => ({
  id: n.id, surum: n.surum, ad: n.ad, tur: n.tur, enlem: String(n.enlem), boylam: String(n.boylam), adres: n.adres ?? '', durakSuresiDakika: String(n.durakSuresiDakika), firmaId: n.firmaId,
  adresId: n.adresId ?? null, konumlar: n.konumlar ?? [], konumAramasi: '', oneriFirmaId: null,
  elleKilometre: n.elleKilometre == null ? '' : String(n.elleKilometre), elleDakika: n.elleDakika == null ? '' : String(n.elleDakika),
});
const KONUM_TURU_ADI: Record<FirmaKonumu['tur'], string> = { merkez: 'Merkez', fatura: 'Fatura', teslim: 'Teslim', sube: 'Şube' };
const konumSecenegi = (k: FirmaKonumu) => ({ deger: String(k.adresId ?? ''), baslik: k.adresId === null ? 'Merkez adresi' : `${KONUM_TURU_ADI[k.tur]} · ${k.ad}` });
const konumuYaz = (t: Taslak, k: FirmaKonumu): Taslak => ({ ...t, adresId: k.adresId, enlem: k.enlem.toFixed(6), boylam: k.boylam.toFixed(6), adres: k.adres ?? '' });
// Yer değişince yazılmış km ve süre eski yerindir, boşalır.
const yerDegisince = (t: Taslak, yeni: Taslak): Taslak =>
  sayi(t.enlem) === sayi(yeni.enlem) && sayi(t.boylam) === sayi(yeni.boylam) ? yeni : { ...yeni, elleKilometre: '', elleDakika: '' };
const FIRMALI_TURLER: readonly NoktaTuru[] = ['musteri', 'tedarikci', 'fason'];
// Fason işi yapan firma fason noktası olur; iki yönlü firma, formda seçili tür firmaya uyuyorsa onu korur.
const firmaTuru = (f: FirmaSecenegi, simdiki: NoktaTuru): NoktaTuru =>
  f.fason ? 'fason' : f.tur === 'ikisi' ? (simdiki === 'tedarikci' ? 'tedarikci' : 'musteri') : f.tur;
// Firma seçilince form firmadan dolar: ad, tür, adres; kartta koordinatlı adres yoksa konum önerisi istenir.
function firmadanTaslak(t: Taslak, f: FirmaSecenegi): Taslak {
  const konumlar = f.konumlar ?? [];
  const secili = {
    ...t, ad: f.ad, firmaId: f.id, tur: firmaTuru(f, t.tur), adresId: null, konumlar,
    adres: t.adres || [f.adres, f.ilce, f.il].filter(Boolean).join(', '), konumAramasi: [f.ilce, f.il].filter(Boolean).join(' '),
    oneriFirmaId: konumlar.length === 0 ? f.id : null,
  };
  const ilk = konumlar.find((k) => k.adresId === null) ?? konumlar[0];
  return ilk ? konumuYaz(secili, ilk) : secili;
}
const firmaAdresi = (f: FirmaSecenegi) => [f.adres, f.ilce, f.il].filter(Boolean).join(', ');
const bosOlabilirSayi = (x: string) => (x.trim() === '' ? null : sayi(x));
const sayi = (x: string) => Number(x.replace(',', '.'));
const FABRIKA_KONUMU_NOTU = "Fabrikanın konumu Sistem Ayarları > Firma ve görünüm > Firma bilgileri'nden gelir; rotalar oradan çıkar.";
const konumMetni = (enlem: number, boylam: number) => `${enlem.toFixed(5)}, ${boylam.toFixed(5)}`;
const TUR_SECENEKLERI = NOKTA_TURLERI.map((t) => ({ deger: t, baslik: NOKTA_TURU_ADI[t] }));
// 1264 a: müşteri, tedarikçi ve fason noktası firmaya bağlıdır; bağsız eski noktalar ayrı süzgeçte eşlenir.
const firmasiz = (n: Pick<Nokta, 'tur' | 'firmaId'>): boolean => FIRMALI_TURLER.includes(n.tur) && n.firmaId === null;
type Suzgec = NoktaTuru | 'hepsi' | 'firmasiz';
const TUR_SUZGECLERI = [{ anahtar: 'hepsi' as Suzgec, baslik: 'Hepsi' }, ...NOKTA_TURLERI.map((t) => ({ anahtar: t as Suzgec, baslik: NOKTA_TURU_ADI[t] }))];

export function Noktalar() {
  const sorgu = useNoktalar();
  const komut = useNoktaKomutu();
  const yetki = useYetki();
  const fabrikaAyardan = useFabrikaAyardan();
  const konumsuzlar = useKonumsuzFirmalar();
  const { bildir } = useBildirim();
  const kip = useListeKipi();
  const [taslak, setTaslak] = useState<Taslak | null>(null);
  const [haritadanSec, setHaritadanSec] = useState(false);
  const [yolElle, setYolElle] = useState(false);
  const [suzgec, setSuzgec] = useState<Suzgec>('hepsi');
  const [pasifOnayi, setPasifOnayi] = useState<Nokta | null>(null);
  const noktalar = sorgu.data ?? [];
  const aktifler = noktalar.filter((n) => n.aktif);
  const firmasizSayisi = aktifler.filter(firmasiz).length;
  const suzgecler = firmasizSayisi > 0 ? [...TUR_SUZGECLERI, { anahtar: 'firmasiz' as Suzgec, baslik: `Firmasız · ${firmasizSayisi}` }] : TUR_SUZGECLERI;
  const liste = noktalar.filter((n) => suzgec === 'hepsi' || (suzgec === 'firmasiz' ? n.aktif && firmasiz(n) : n.tur === suzgec));
  const fabrika = aktifler.find((n) => n.tur === 'fabrika') ?? null;
  const taslakKonumu = taslak && taslak.enlem !== '' && taslak.boylam !== '' && Number.isFinite(sayi(taslak.enlem)) && Number.isFinite(sayi(taslak.boylam))
    ? { enlem: sayi(taslak.enlem), boylam: sayi(taslak.boylam) } : null;
  const alan = <K extends keyof Taslak>(ad: K, deger: Taslak[K]) => setTaslak((t) => (t ? { ...t, [ad]: deger } : t));
  const yerYaz = (degistir: (t: Taslak) => Taslak) => setTaslak((t) => (t ? yerDegisince(t, degistir(t)) : t));
  const konumYaz = (enlem: number, boylam: number) => yerYaz((t) => ({ ...t, enlem: enlem.toFixed(6), boylam: boylam.toFixed(6) }));
  const formAc = (yeni: Taslak) => { komut.reset(); setYolElle(false); setTaslak(yeni); };
  // Ctrl K komutu `?yeni=1` boş formu açar, yalnız tanım yazana (oturum gelmeden yetki boştur; sorgu o zamana kadar bekler).
  // `firma` verilirse form o firmayla dolu açılır (firma kartındaki "Sevk noktası ekle"); noktası olan firma listede yoktur, form boş açılır.
  // Açılınca sorgu silinir ki geri ve yenile formu yeniden açmasın.
  const [adres, setAdres] = useSearchParams();
  const yeniIstegi = adres.get('yeni') === '1';
  const istenenFirma = Number(adres.get('firma') ?? NaN);
  useEffect(() => {
    if (!yeniIstegi || !yetki.tanimYaz || sorgu.isFetching) return;
    const firma = konumsuzlar.find((f) => f.id === istenenFirma);
    setTaslak(firma ? firmadanTaslak(bosTaslak(), firma) : bosTaslak());
    setAdres((o) => { const s = new URLSearchParams(o); s.delete('yeni'); s.delete('firma'); return s; }, { replace: true });
  }, [yeniIstegi, istenenFirma, konumsuzlar, sorgu.isFetching, yetki.tanimYaz, setAdres]);
  const formKapat = () => { setTaslak(null); setHaritadanSec(false); };
  const firmaSec = (f: FirmaSecenegi) => yerYaz((t) => firmadanTaslak(t, f));
  const oneri = useKonumOnerisi(taslak?.oneriFirmaId ?? null);
  const konumAramasi = (taslak?.oneriFirmaId != null ? oneri.data?.aramaMetni : null) ?? taslak?.konumAramasi ?? '';
  const adresSec = (deger: string) => yerYaz((t) => {
    const k = t.konumlar.find((x) => String(x.adresId ?? '') === deger);
    return k ? konumuYaz(t, k) : t;
  });
  const turSec = (tur: NoktaTuru) => setTaslak((t) => (t ? { ...t, tur, ...(FIRMALI_TURLER.includes(tur) ? {} : { firmaId: null, adresId: null, konumlar: [], oneriFirmaId: null }) } : t));
  const sinir = useHarita().data?.sinir;
  const yolSorulur = taslak !== null && taslak.tur !== 'fabrika' && (yolElle || taslak.elleKilometre !== '' || taslak.elleDakika !== ''
    || (sinir !== undefined && taslakKonumu !== null && paketteki([[taslakKonumu.boylam, taslakKonumu.enlem]], sinir).length === 0));
  const karttanKonum = taslak !== null && taslak.firmaId !== null && taslak.konumlar.length > 0;

  const kaydet = (e: FormEvent) => {
    e.preventDefault(); if (!taslak) return;
    if (firmasiz(taslak)) { bildir('hata', 'Müşteri, tedarikçi ve fason noktası bir firmaya bağlanır; firmayı seçin.'); return; }
    // Fabrikanın konumunu sunucu Sistem Ayarları'ndan yazar (930 a); gönderilen konum yok sayılır.
    const konum = taslakKonumu ?? { enlem: 0, boylam: 0 };
    const govde: NoktaGovdesi = { ad: taslak.ad, tur: taslak.tur, enlem: konum.enlem, boylam: konum.boylam, adres: taslak.adres.trim() || null, durakSuresiDakika: sayi(taslak.durakSuresiDakika), firmaId: taslak.firmaId, adresId: taslak.firmaId === null ? null : taslak.adresId,
      ...(yolSorulur || taslak.id !== null ? { elleKilometre: bosOlabilirSayi(taslak.elleKilometre), elleDakika: bosOlabilirSayi(taslak.elleDakika) } : {}) };
    komut.mutate(taslak.id === null ? { tur: 'ekle', govde } : { tur: 'guncelle', id: taslak.id, govde: { ...govde, surum: taslak.surum } }, {
      onSuccess: () => { bildir('tamam', `${govde.ad} kaydedildi.`); formKapat(); },
    });
  };
  const pasiflestir = () => {
    if (!pasifOnayi) return;
    const ad = pasifOnayi.ad;
    komut.mutate({ tur: 'pasiflestir', id: pasifOnayi.id }, {
      onSuccess: () => { bildir('tamam', `${ad} pasifleştirildi.`); setPasifOnayi(null); },
      onError: (h) => { bildir('hata', hataIletisi(h, 'Pasifleştirilemedi')); setPasifOnayi(null); },
    });
  };
  const harita = useMemo(() => {
    const aktifler = (sorgu.data ?? []).filter((n) => n.aktif);
    const noktaListesi = aktifler.filter((n) => n.tur !== 'fabrika').map((n) => ({ id: n.id, ad: n.ad, boylam: n.boylam, enlem: n.enlem }));
    return { noktaListesi, sigdirma: aktifler.length ? { anahtar: 'noktalar', noktalar: aktifler.map((n): [number, number] => [n.boylam, n.enlem]) } : null };
  }, [sorgu.data]);

  const sutunlar: Sutun<Nokta>[] = [
    { anahtar: 'tur', baslik: 'Tür', hucre: (n) => <span className="tc-sevkiyat-etiket" data-tur={n.tur}>{NOKTA_TURU_ADI[n.tur]}</span> },
    { anahtar: 'ad', baslik: 'Ad', hucre: (n) => <>{n.ad}{n.firmaId !== null && <> <Rozet>Firma</Rozet></>}{n.aktif && firmasiz(n) && <> <Rozet ton="uyari">Firmasız</Rozet></>}{!n.aktif && <> <Rozet ton="pasif">Pasif</Rozet></>}</> },
    { anahtar: 'adres', baslik: 'Adres', hucre: (n) => n.adres ?? <span className="tc-sevkiyat-ince">{konumMetni(n.enlem, n.boylam)}</span> },
    { anahtar: 'sure', baslik: 'Durak (dk)', hizala: 'sag', mono: true, hucre: (n) => String(n.durakSuresiDakika) },
    kayitIziSutunu((n) => n.iz),
    ...(yetki.tanimYaz ? [{
      anahtar: 'islem', baslik: 'İşlem', hizala: 'sag' as const, sabit: 'sag' as const,
      hucre: (n: Nokta) => (n.aktif ? (
        <span className="tc-sevkiyat-satir tc-sevkiyat-satir-sag">
          <Dugme simge="edit" aria-label={`${n.ad} noktasını düzenle`} title="Düzenle" onClick={() => formAc(taslakOf(n))} />
          <Dugme simge="trash" aria-label={`${n.ad} noktasını pasifleştir`} title="Pasifleştir" onClick={() => setPasifOnayi(n)} />
        </span>
      ) : null),
    }] : []),
  ];

  const firmaKartiGorur = yetki.sahip('musteri-tedarikci.oku');
  const konumsuzSutunlari: Sutun<FirmaSecenegi>[] = [
    { anahtar: 'ad', baslik: 'Firma', hucre: (f) => (firmaKartiGorur ? <Link to={`/musteri-tedarikci?firma=${f.id}`}>{f.ad}</Link> : f.ad) },
    { anahtar: 'adres', baslik: 'Adres', hucre: (f) => firmaAdresi(f) || <span className="tc-sevkiyat-ince">Adres yok</span> },
    ...(yetki.tanimYaz ? [{
      anahtar: 'islem', baslik: 'İşlem', hizala: 'sag' as const,
      hucre: (f: FirmaSecenegi) => <Dugme simge="target" aria-label={`${f.ad} için konum ver`} onClick={() => formAc(firmadanTaslak(bosTaslak(), f))}>Konum ver</Dugme>,
    }] : []),
  ];

  if (sorgu.isPending) return <div className="tc-sevkiyat"><DurumKutusu durum="yukleniyor" /></div>;
  if (sorgu.isError) return <div className="tc-sevkiyat"><DurumKutusu durum="hata" mesaj={hataIletisi(sorgu.error, 'Noktalar alınamadı')} yenile={() => void sorgu.refetch()} /></div>;

  return (
    <div className="tc-sevkiyat">
      <div className="tc-sevkiyat-duzen">
        <div className="tc-sevkiyat-pano tc-sevkiyat-pano-tek">
          {taslak && (
            <Kart baslik={taslak.id === null ? 'Yeni nokta' : 'Noktayı düzenle'}>
              <form className="tc-sevkiyat-form" onSubmit={kaydet} aria-label={taslak.id === null ? 'Yeni nokta' : 'Noktayı düzenle'}>
                {FIRMALI_TURLER.includes(taslak.tur) && (taslak.firmaId === null
                  ? <FirmaSecimi noktaId={taslak.id} sec={firmaSec} />
                  : (
                    <p className="tc-sevkiyat-satir">
                      <Rozet>Firma</Rozet> <span>Ad finanstaki firmadan gelir; firma adı değişince nokta adı da değişir.</span>
                      <Dugme simge="x" onClick={() => setTaslak((t) => (t ? { ...t, firmaId: null, adresId: null, konumlar: [], oneriFirmaId: null } : t))}>Firmayı değiştir</Dugme>
                    </p>
                  ))}
                <div className="tc-sevkiyat-alanlar">
                  <Girdi etiket="Ad" required maxLength={120} readOnly={taslak.firmaId !== null} value={taslak.ad} onChange={(e) => alan('ad', e.target.value)} />
                  <Secim etiket="Tür" secenekler={TUR_SECENEKLERI} value={taslak.tur} onChange={(e) => turSec(e.target.value as NoktaTuru)} />
                  <Girdi etiket="Yükleme/boşaltma (dk)" type="number" required min={0} step={1} value={taslak.durakSuresiDakika} onChange={(e) => alan('durakSuresiDakika', e.target.value)} />
                </div>
                {karttanKonum && (
                  <>
                    <Secim etiket="Firma adresi" secenekler={taslak.konumlar.map(konumSecenegi)} value={String(taslak.adresId ?? '')} onChange={(e) => adresSec(e.target.value)} />
                    <p className="tc-sevkiyat-ince">Adres ve konum firma kartından gelir; kartta değişince nokta da değişir. {konumMetni(sayi(taslak.enlem), sayi(taslak.boylam))}</p>
                  </>
                )}
                {taslak.firmaId !== null && !karttanKonum && <p className="tc-sevkiyat-ince">Firma kartında koordinatlı adres yok; konum noktada tutulur.</p>}
                {taslak.tur === 'fabrika'
                  ? <p className="tc-sevkiyat-ince">{FABRIKA_KONUMU_NOTU}</p>
                  : !karttanKonum && <>
                    {taslak.oneriFirmaId !== null && (
                      <p className="tc-sevkiyat-ince" role="status">
                        {oneri.isPending ? 'Firma adresinden konum aranıyor…'
                          : oneri.data && oneri.data.sonuclar.length > 0 ? 'Firma adresine göre önerilen yerler aşağıda; doğru olanı seçin, yoksa haritadan işaretleyin. Kaydet ile onaylanır.'
                            : 'Firma adresi çevrimdışı adres dizininde bulunamadı; konumu haritadan seçin ya da koordinat yapıştırın.'}
                      </p>
                    )}
                    <AdresArama key={konumAramasi} baslangic={konumAramasi} etiket="Konum ara" sec={(s) => yerYaz((t) => ({
                      ...t, enlem: s.enlem.toFixed(6), boylam: s.boylam.toFixed(6), ad: t.ad || (s.tur === 'yer' && s.kategori !== 'Cadde' && s.kategori !== 'Semt' ? s.ad : t.ad),
                      adres: t.adres || [s.tur === 'yer' ? s.ad : '', s.baglam ?? ''].filter(Boolean).join(', '),
                    }))} />
                    <div className="tc-sevkiyat-alanlar">
                      <Girdi etiket="Enlem" required inputMode="decimal" value={taslak.enlem} onChange={(e) => yerYaz((t) => ({ ...t, enlem: e.target.value }))} />
                      <Girdi etiket="Boylam" required inputMode="decimal" value={taslak.boylam} onChange={(e) => yerYaz((t) => ({ ...t, boylam: e.target.value }))} />
                      <Dugme simge="target" aria-pressed={haritadanSec} onClick={() => setHaritadanSec(!haritadanSec)}>{haritadanSec ? 'Haritada tıklayın…' : 'Haritadan seç'}</Dugme>
                    </div>
                  </>}
                {yolSorulur && (
                  <>
                    <div className="tc-sevkiyat-alanlar">
                      <Girdi etiket="Fabrikadan km" type="number" inputMode="decimal" min={0.1} max={3000} step={0.1} required={taslak.elleDakika !== ''} value={taslak.elleKilometre} onChange={(e) => alan('elleKilometre', e.target.value)} />
                      <Girdi etiket="Gidiş süresi (dk)" type="number" min={1} max={2880} step={1} required={taslak.elleKilometre !== ''} value={taslak.elleDakika} onChange={(e) => alan('elleDakika', e.target.value)} />
                    </div>
                    <p className="tc-sevkiyat-ince">Tek yön km ve süreyi birlikte, bir kez yazın; planlar bunu kullanır. İkisi de boş kalırsa haritadan hesaplanır, yer yola bağlanmıyorsa kuş uçuşundan tahmin edilir ve “~” ile yazar.</p>
                  </>
                )}
                {!yolSorulur && taslakKonumu !== null && taslak.tur !== 'fabrika' && (
                  <div className="tc-sevkiyat-satir"><Dugme simge="edit" onClick={() => setYolElle(true)}>Fabrikadan km ve süreyi elle yaz</Dugme></div>
                )}
                <Girdi etiket="Açık adres / tarif" maxLength={400} readOnly={karttanKonum} value={taslak.adres} onChange={(e) => alan('adres', e.target.value)} />
                {komut.isError && <p role="alert" className="tc-sevkiyat-hata">{hataIletisi(komut.error, 'Nokta kaydedilemedi')}</p>}
                <div className="tc-sevkiyat-satir tc-sevkiyat-satir-sag">
                  <Dugme onClick={formKapat}>Vazgeç</Dugme>
                  <Dugme type="submit" tur="birincil" yukleniyor={komut.isPending}>Kaydet</Dugme>
                </div>
              </form>
            </Kart>
          )}
          <Kart baslik={`Noktalar · ${aktifler.length}`} sag={<><DigerSayfalar />{yetki.tanimYaz && !taslak && <Dugme tur="birincil" simge="plus" onClick={() => formAc(bosTaslak())}>Yeni nokta</Dugme>}</>}>
            {fabrikaAyardan && <p className="tc-sevkiyat-ince">{FABRIKA_KONUMU_NOTU}</p>}
            {!fabrika && <p role="status"><Rozet ton="uyari">Fabrika yok</Rozet> Rotalar fabrikadan çıkar; önce fabrikayı tanımlayın.</p>}
            <Sekmeler etiket="Türe göre süz" sekmeler={suzgecler} secili={suzgec} sec={setSuzgec} />
            <Tablo kip={kip} etiket="Noktalar" sutunlar={sutunlar} satirlar={liste} satirAnahtari={(n) => n.id} bosMesaj="Bu türde nokta yok." />
            <p className="tc-sevkiyat-ince">Noktalar bu sunucuda saklanır; konum yalnız sürücüye gönderilen rota bağlantısıyla telefondaki harita uygulamasına gider.</p>
          </Kart>
          {konumsuzlar.length > 0 && (
            <Kart baslik={`Konum eksik · ${konumsuzlar.length}`}>
              <p className="tc-sevkiyat-ince">Bu firmaların kartında koordinatlı adres yok; nokta açılmadı. Konum firma kartında girilince nokta kendiliğinden açılır{yetki.tanimYaz ? ', ya da buradan konum verin' : ''}.</p>
              <Tablo etiket="Konumu eksik firmalar" sutunlar={konumsuzSutunlari} satirlar={konumsuzlar} satirAnahtari={(f) => f.id} bosMesaj="Konumu eksik firma yok." />
            </Kart>
          )}
          <OnayPenceresi acik={pasifOnayi !== null} baslik="Nokta pasifleştirilsin mi?" onayMetni="Pasifleştir" tehlikeli yukleniyor={komut.isPending}
            onayla={pasiflestir} vazgec={() => setPasifOnayi(null)}>
            <p><b>{pasifOnayi?.ad}</b> yeni işte seçilemez; plandaki işleri onayı engeller.</p>
          </OnayPenceresi>
        </div>
        <HaritaPaneli tarih={bugun()} dakika={480} cizgiler={[]} isaretler={[]} noktalar={harita.noktaListesi} fabrika={fabrika}
          imlec={taslakKonumu ? { ...taslakKonumu, etiket: taslak?.ad || 'Yeni nokta' } : null} sigdirma={harita.sigdirma}
          secimKipi={haritadanSec} secimIpucu="Noktanın yerini haritada tıklayın" onSec={(boylam, enlem) => { konumYaz(enlem, boylam); setHaritadanSec(false); }}
          onNokta={(id) => { const n = aktifler.find((x) => x.id === id); if (n && yetki.tanimYaz) formAc(taslakOf(n)); }} />
      </div>
    </div>
  );
}
