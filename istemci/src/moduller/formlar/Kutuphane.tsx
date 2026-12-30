import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import type { SablonOzeti } from '#paylasilan/sozlesme/formlar.ts';
import type { YonetimBelgesiSatiri } from '#paylasilan/sozlesme/yonetim-belgesi.ts';
import { YONETIM_DOSYA_TUR_ADLARI, YONETIM_YUKLEME_SATIRI } from '#paylasilan/sozlesme/yonetim-belgesi-sabitleri.ts';
import { AcilirBolum, Bant, Dugme, DurumKutusu, Rozet, SayfaBasligi, Secim, Tablo, useBildirim, useTelefon, type Sutun } from '../../ortak/arayuz/index.ts';
import { hataIletisi } from '../../ortak/veri/api.ts';
import { sadelestir } from '../../ortak/veri/arama-metni.ts';
import { useYetki } from '../../ortak/veri/yetki.ts';
import { BelgeTopluIs, type TopluKip } from './belgeler/BelgeTopluIs.tsx';
import { YeniBelge } from './belgeler/BelgePencereleri.tsx';
import { KITLE_SECENEKLERI } from './belgeler/KimGorur.tsx';
import { DosyaCipleri, type InenDosya } from './belgeler/DosyaCipleri.tsx';
import { YeniMevzuat } from './mevzuat/MevzuatPencereleri.tsx';
import { tarihMetni } from './gorunum.ts';
import { TURLER, TUR_ADLARI, belgeSatiri, formSatiri, mevzuatSatiri, sistemSatirlari, type Satir } from './kutuphane-satirlari.ts';
import { dosyalariBirak, useDosyaBirak } from './yukle/dosya-al.ts';
import { AdHucresi } from './AdHucresi.tsx';
import { TopluAl } from './TopluAl.tsx';
import { TopluYayin } from './TopluYayin.tsx';
import { useBelgeler, useDisKaynaklar, useFormAra, useKategoriler, useSablonlar, useTasarimListesi, useTelefonProfili } from './veri.ts';
import './formlar.css';
import './yukle/yukle.css';

// Formlar Merkezi (4016, 4886, 5680): şirketin bütün form, prosedür, talimat ve mevzuatı tek listede; sistemde doldurulanlar da buradadır.
// Hazırlayan taslakları ve arşivi de görür, dosya yükler, seçtiklerini tabloda düzeltir ve topluca yürürlüğe alır.
const ARAMA_BEKLEME_MS = 300;
const FORMSUZ: readonly SablonOzeti[] = [];
const DURUMLAR = [
  { deger: 'hepsi', baslik: 'Hepsi' }, { deger: 'yayinda', baslik: 'Yürürlükte' }, { deger: 'taslak', baslik: 'Taslak' }, { deger: 'onay', baslik: 'Onay bekleyen' }, { deger: 'arsiv', baslik: 'Arşivde' },
] as const;

const KULLANIMLAR = [{ deger: 'sistem', baslik: 'Sistemde doldurulur' }, { deger: 'dosya', baslik: 'Yalnız dosya' }] as const;
const KAGITTAN = { deger: 'kagittan', baslik: 'Kâğıttan alındı' } as const;
const dosyalari = (b: YonetimBelgesiSatiri): InenDosya[] => (b.dosya === null ? [] : [{ tur: b.dosya.tur, ad: `${b.numara} ${YONETIM_DOSYA_TUR_ADLARI[b.dosya.tur]}`, es: false }, ...(b.dosya.es === null ? [] : [{ tur: b.dosya.es, ad: `${b.numara} ${YONETIM_DOSYA_TUR_ADLARI[b.dosya.es]}`, es: true }])]);

type Pencere = 'al' | 'yeni-belge' | 'yeni-mevzuat' | { formlar: readonly SablonOzeti[] } | { belgeler: readonly YonetimBelgesiSatiri[]; kip: TopluKip };

export function FormListesi() {
  const git = useNavigate();
  const { bildir } = useBildirim();
  const yetki = useYetki();
  const salt = useTelefonProfili();
  const telefon = useTelefon();
  const yazar = yetki.var('formlar.sablon-yaz') && !salt;
  const belgeYazar = yetki.var('belge-merkezi.yonetim-yaz');
  const belgeHazirlar = belgeYazar && !salt;
  const yukler = belgeHazirlar && !telefon;
  const yayinda = useSablonlar(!yazar && !salt);
  const hepsi = useTasarimListesi(yazar);
  const q = yazar ? hepsi : yayinda;
  const belgeler = useBelgeler(yetki.var('belge-merkezi.yonetim-oku'));
  const mevzuat = useDisKaynaklar(yetki.var('belge-merkezi.yonetim-oku') && !salt);
  // Yönetici işlemi taşısa da yayımlayamaz: kararı sunucu verir.
  const yayimlayan = belgeler.data?.yetki.yayimlar === true;
  const belgeYayimlar = yayimlayan && !salt;
  const durumVar = yazar || belgeYazar || yayimlayan;
  const bolumler = useKategoriler(!salt);
  const [adres, adresYaz] = useSearchParams();
  const [girdi, girdiYaz] = useState(adres.get('ara') ?? '');
  const [pencere, pencereYaz] = useState<Pencere | null>(null);
  const aranan = adres.get('ara') ?? '';
  const icerikte = useFormAra(aranan, !salt);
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

  const sablonlar = salt ? FORMSUZ : q.data?.sablonlar;
  const bolum = Number(adres.get('bolum') ?? '') || null;
  const durum = durumVar ? adres.get('durum') ?? 'hepsi' : 'hepsi';
  const tur = adres.get('tur') ?? '';
  const kullanim = adres.get('kullanim') ?? '';
  // Yalnız belgelerde anlamlıdır: seçilince form ve mevzuat listeden çıkar.
  const gorur = belgeHazirlar ? adres.get('gorur') ?? '' : '';
  const yazilar = useMemo(() => new Map((icerikte.data?.eslesenler ?? []).map((e) => [e.id, e.yazi])), [icerikte.data]);
  const tumu = useMemo(() => {
    const adlar = new Map((bolumler.data?.kategoriler ?? []).map((k) => [k.id, k.ad]));
    return [
      ...(sablonlar ?? []).map(formSatiri), ...(belgeler.data?.belgeler ?? []).map((b) => belgeSatiri(b, durumVar)),
      ...(mevzuat.data?.kaynaklar ?? []).map((k) => mevzuatSatiri(k, (id) => adlar.get(id) ?? 'Bölüm bilinmiyor', belgeHazirlar)),
      ...(salt ? [] : sistemSatirlari(belgeler.data?.belgeler ?? [], bolumler.data?.kategoriler ?? [], yetki.var)),
    ];
  }, [sablonlar, belgeler.data, mevzuat.data, bolumler.data, durumVar, belgeHazirlar, salt, yetki.var]);
  const liste = useMemo(() => {
    const a = sadelestir(aranan);
    return tumu
      .filter((s) => (durum === 'hepsi' || s.suzgec.some((d) => d === durum)) && (tur === '' || s.tur === tur) && (kullanim === '' || s.kullanim.some((x) => x === kullanim))
        && (gorur === '' || (s.belge !== null && s.belge.kisitli === (gorur === 'secili')))
        && (a === '' || sadelestir(`${s.no} ${s.ad}`).includes(a) || (s.form !== null && yazilar.has(s.form.id))))
      .toSorted((x, y) => Number(y.gecti) - Number(x.gecti) || x.bolum.localeCompare(y.bolum, 'tr') || x.no.localeCompare(y.no, 'tr', { numeric: true }));
  }, [tumu, durum, tur, kullanim, gorur, aranan, yazilar]);
  const ustunde = useDosyaBirak(yukler && pencere === null, (l) => { dosyalariBirak(l); void git('/formlar/yukle'); });
  if (salt && belgeler.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(belgeler.error, 'Belgeler alınamadı')} yenile={() => { void belgeler.refetch(); }} />;
  if (q.isError) return <DurumKutusu durum="hata" mesaj={hataIletisi(q.error, 'Formlar alınamadı')} yenile={() => { void q.refetch(); }} />;
  if (sablonlar === undefined || belgeler.isLoading || mevzuat.isLoading) return <DurumKutusu durum="yukleniyor" mesaj="Formlar Merkezi yükleniyor" />;

  // Fihristin sayıları süzgeci ve aramayı izler: hangi bölümde kaç sonuç olduğu görünür.
  const sayi = (id: number | null) => (id === null ? liste.length : liste.filter((s) => s.bolumler.includes(id)).length);
  const fihrist: { id: number | null; ad: string }[] = [
    { id: null, ad: 'Bütün bölümler' },
    // Sunucu okuyana yalnız tasarlanan formu olan bölümü verir; gördüğü belgenin bölümü de eklenir.
    ...[...new Map([...(bolumler.data?.kategoriler ?? []).map((k) => [k.id, k.ad] as const), ...tumu.flatMap((s) => { const id = s.bolumler[0]; return id !== undefined && (s.belge !== null || id < 0) ? [[id, s.bolum] as const] : []; })])]
      .map(([id, ad]) => ({ id, ad })).toSorted((a, b) => a.ad.localeCompare(b.ad, 'tr')),
  ];
  const varOlanTurler = new Set(tumu.map((s) => s.tur));
  const turler = TURLER.filter((t) => t === tur || varOlanTurler.has(t)).map((t) => ({ deger: t, baslik: TUR_ADLARI[t] }));
  const gorunen = bolum === null ? liste : liste.filter((s) => s.bolumler.includes(bolum));
  const alt = (s: Satir) => {
    const yazi = aranan !== '' && s.form !== null && !sadelestir(`${s.no} ${s.ad}`).includes(sadelestir(aranan)) ? yazilar.get(s.form.id) : undefined;
    return [...(telefon && s.no !== '' ? [`${s.no}${s.rev === null ? '' : ` · Rev ${s.rev}`}`] : []), s.yer === null ? TUR_ADLARI[s.tur] : `${TUR_ADLARI[s.tur]}, sistemde doldurulur${s.form === null ? `: ${s.yer}` : ''}`, ...s.notlar, ...(yazi === undefined ? [] : [`İçinde: ${yazi}`])];
  };
  const sutunlar: Sutun<Satir>[] = [
    { anahtar: 'kod', baslik: 'Kod', hucre: (s) => s.no, mono: true, kirilmaz: true, kartta: false },
    { anahtar: 'ad', baslik: 'Ad', csv: (s) => s.ad, kartTamSatir: true, hucre: (s) => <AdHucresi ad={s.ad} alt={alt(s)} /> },
    ...(durumVar ? [{ anahtar: 'durum', baslik: 'Durum', kartRozet: true, csv: (s: Satir) => s.durum.ad, hucre: (s: Satir) => <Rozet ton={s.durum.ton}>{s.durum.ad}</Rozet> }] : []),
    { anahtar: 'rev', baslik: 'Rev', hucre: (s) => s.rev, kartta: false },
    { anahtar: 'tarih', baslik: 'Rev tarihi', kirilmaz: true, kartta: false, hucre: (s) => (s.revTarihi === null ? null : tarihMetni(s.revTarihi)) },
    ...(salt ? [] : [{ anahtar: 'dosya', baslik: 'Dosya', kartta: false, csv: (s: Satir) => (s.belge === null ? '' : dosyalari(s.belge).map((d) => YONETIM_DOSYA_TUR_ADLARI[d.tur]).join(', ')), hucre: (s: Satir) => (
      s.belge !== null && s.belge.dosya !== null ? <DosyaCipleri belgeId={s.belge.id} surumId={s.belge.dosya.surumId} dosyalar={dosyalari(s.belge)} />
        : s.bosForm !== null ? <Link className="tc-frm-cip" to={s.bosForm} onClick={(e) => e.stopPropagation()}>Boş form</Link> : null) }]),
  ];
  const belgeSayisi = belgeler.data?.belgeler.length ?? 0;
  const mevzuatSayisi = mevzuat.data?.kaynaklar.length ?? 0;
  const sistemde = tumu.filter((s) => s.kullanim.includes('sistem')).length;
  const taslak = tumu.filter((s) => s.suzgec.includes('taslak')).length;
  const secilenBelgeler = (l: readonly Satir[]) => l.flatMap((s) => (s.belge === null ? [] : [s.belge]));
  const duzenle = (l: readonly Satir[]) => {
    const secilen = secilenBelgeler(l).filter((b) => b.durum !== 'kaldirildi');
    if (secilen.length === 0) bildir('uyari', 'Seçilenlerde tabloda düzenlenecek belge yok. Tasarlanan form, mevzuat ve kaldırılan belge kendi sayfasında düzenlenir.');
    else if (secilen.length > YONETIM_YUKLEME_SATIRI) bildir('uyari', `Tabloda bir seferde en çok ${String(YONETIM_YUKLEME_SATIRI)} belge düzenlenir; ${String(secilen.length)} belge seçili.`);
    else void git(`/formlar/yukle?kayit=${secilen.map((b) => b.id).join(',')}`);
  };
  const toplu = [
    ...(yukler && belgeSayisi > 0 ? [{ anahtar: 'duzenle', baslik: 'Tabloda düzenle', simge: 'edit' as const, ton: 'birincil' as const, yap: duzenle }, { anahtar: 'belge-yururluk', baslik: 'Yürürlüğe al', simge: 'check' as const, yap: (l: readonly Satir[]) => pencereYaz({ kip: 'yururluk', belgeler: secilenBelgeler(l) }) }] : []),
    ...(yazar && sablonlar.some((f) => f.durum === 'taslak') ? [{ anahtar: 'yayimla', baslik: 'Taslakları yayımla', simge: 'check' as const, ...(yukler && belgeSayisi > 0 ? {} : { ton: 'birincil' as const }), yap: (l: readonly Satir[]) => pencereYaz({ formlar: l.flatMap((s) => (s.form === null ? [] : [s.form])) }) }] : []),
    ...(belgeHazirlar && belgeSayisi > 0 ? [{ anahtar: 'belge-gonder', baslik: 'Belgeleri onaya gönder', simge: 'file' as const, yap: (l: readonly Satir[]) => pencereYaz({ kip: 'gonder', belgeler: secilenBelgeler(l) }) }, { anahtar: 'belge-kim-gorur', baslik: 'Belgeleri kim görür', simge: 'user' as const, yap: (l: readonly Satir[]) => pencereYaz({ kip: 'kim-gorur', belgeler: secilenBelgeler(l) }) }] : []),
    ...(belgeYayimlar && belgeSayisi > 0 ? [{ anahtar: 'belge-yayimla', baslik: 'Belgeleri yayımla', simge: 'check' as const, yap: (l: readonly Satir[]) => pencereYaz({ kip: 'yayimla', belgeler: secilenBelgeler(l) }) }] : []),
  ];
  const kayitliBolum = bolum !== null && bolum > 0 ? bolum : null;
  const yeniForm = () => { void git(`/formlar/yeni${kayitliBolum === null ? '' : `?bolum=${String(kayitliBolum)}`}`); };
  const birincil = yukler ? { etiket: 'Dosya yükle', simge: 'upload' as const, yap: () => { void git('/formlar/yukle'); } }
    : yazar ? { etiket: 'Form tasarla', simge: 'plus' as const, yap: yeniForm } : belgeHazirlar ? { etiket: 'Tek belge ekle', simge: 'plus' as const, yap: () => pencereYaz('yeni-belge') } : null;
  const eylemler = [
    ...(belgeHazirlar && birincil?.etiket !== 'Tek belge ekle' ? [{ anahtar: 'yeni-belge', baslik: 'Tek belge ekle', simge: 'plus' as const, sec: () => { pencereYaz('yeni-belge'); } }] : []),
    ...(yazar && yukler ? [{ anahtar: 'tasarla', baslik: 'Sistemde doldurulacak form tasarla', simge: 'edit' as const, sec: yeniForm }] : []),
    ...(belgeHazirlar ? [{ anahtar: 'yeni-mevzuat', baslik: 'Yeni mevzuat, standart', simge: 'book' as const, sec: () => { pencereYaz('yeni-mevzuat'); } }] : []),
    ...(yazar ? [{ anahtar: 'al', baslik: 'Tasarlanmış form al (.json)', simge: 'upload' as const, sec: () => { pencereYaz('al'); } }] : []),
    ...(yetki.var('formlar.ayar-yaz') && !salt ? [{ anahtar: 'bolumler', baslik: 'Bölümler', simge: 'layers' as const, sec: () => { void git('/ayarlar?bolum=form&konu=form-bolumleri'); } }] : []),
  ];
  const GECTI = 'Gözden geçirme ya da kontrol günü geçenler';
  const secili = [bolum === null ? '' : 'bolum', tur, kullanim, gorur].filter((x) => x !== '').length;
  const suzgecler = (
      <div className="tc-frm-suzgec">
    <div className="tc-frm-fihrist-dar">
      <Secim etiket="Bölüm" value={bolum === null ? '' : String(bolum)} onChange={(e) => suz('bolum', e.target.value)}
        secenekler={fihrist.map((b) => ({ deger: b.id === null ? '' : String(b.id), baslik: `${b.ad} (${String(sayi(b.id))})` }))} />
    </div>
    {turler.length > 1 && <Secim etiket="Tür" bosSecenek="Bütün türler" value={tur} onChange={(e) => suz('tur', e.target.value)} secenekler={turler} />}
    <Secim etiket="Kullanım" bosSecenek="Hepsi" value={kullanim} onChange={(e) => suz('kullanim', e.target.value)} secenekler={[...(salt ? [] : KULLANIMLAR), ...(durumVar || kullanim === 'kagittan' ? [KAGITTAN] : [])]} />
    {belgeHazirlar && belgeSayisi > 0 && <Secim etiket="Belgeyi kim görür" bosSecenek="Hepsi" value={gorur} onChange={(e) => suz('gorur', e.target.value)} secenekler={KITLE_SECENEKLERI} />}
  </div>
  );
  return (
    <div className="tc-frm-sayfa tc-frm-merkez" data-birak={ustunde || undefined}>
      <SayfaBasligi baslik="Formlar Merkezi" simge="file" eylemler={eylemler} {...(birincil === null ? {} : { birincil })}
        alt={[`${String(tumu.length - mevzuatSayisi)} form ve belge`, ...(mevzuatSayisi > 0 ? [`${String(mevzuatSayisi)} mevzuat ve standart`] : []), ...(sistemde > 0 ? [`${String(sistemde)} sistemde doldurulur`] : []), ...(taslak > 0 ? [`${String(taslak)} taslak`] : [])].join(' · ')} />
      {salt && <Bant ton="bilgi" rol="note">Telefonda yüklenen form, prosedür ve talimatların listesi ve bilgileri okunur. Dosyalar, mevzuat ve sistemde doldurulan formlar bilgisayardan açılır.</Bant>}
      {belgeler.isError && <Bant ton="uyari" eylem={<Dugme simge="rotate" onClick={() => { void belgeler.refetch(); }}>Yeniden dene</Dugme>}>{hataIletisi(belgeler.error, 'Yüklenen form ve belgeler alınamadı; yalnız ötekiler gösteriliyor.')}</Bant>}
      {mevzuat.isError && <Bant ton="uyari" eylem={<Dugme simge="rotate" onClick={() => { void mevzuat.refetch(); }}>Yeniden dene</Dugme>}>{hataIletisi(mevzuat.error, 'Mevzuat ve standartlar alınamadı; listede yoklar.')}</Bant>}
      {belgeler.data?.yayimlayanVar === false && belgeSayisi > 0 && <Bant ton="uyari" rol="note">Prosedür ve talimatların yeni revizyonunu yayımlayabilecek etkin kişi yok. Yükleme sürer; yayımlamak için Genel Müdür Yardımcısı rolü verilmelidir.</Bant>}
      <div className="tc-frm-kutuphane">
        <nav className="tc-frm-fihrist" aria-label="Bölümler">
          {fihrist.map((b) => (
            <button key={b.id ?? 0} type="button" aria-pressed={bolum === b.id} onClick={() => suz('bolum', b.id === null ? '' : String(b.id))}>
              <span>{b.ad}</span><small>{sayi(b.id)}</small>
            </button>
          ))}
        </nav>
        <div className="tc-frm-yigin">
          {telefon ? <AcilirBolum baslik="Süzgeç" {...(secili === 0 ? {} : { sayi: secili })}>{suzgecler}</AcilirBolum> : suzgecler}
          <Tablo<Satir> etiket="Formlar" satirlar={gorunen} satirAnahtari={(s) => s.anahtar} sutunlar={sutunlar} kip="kayit" mesgul={icerikte.isFetching}
            satirSec={(s) => { void git(s.yol); }}
            bosMesaj={tumu.length === 0 ? (yazar || belgeHazirlar ? 'Henüz form ya da belge yok.' : 'Yürürlükte form ya da belge yok.') : icerikte.isFetching ? 'Formların içinde aranıyor.' : 'Bu seçimde form ya da belge yok.'}
            arac={{
              arama: { deger: girdi, degistir: girdiYaz, etiket: 'Form ya da belge ara', yerTutucu: salt ? 'Kod ya da ad' : 'Kod, ad, içindeki yazı' },
              ...(durumVar ? { suzgec: { etiket: 'Durum', secenekler: DURUMLAR, secili: durum, sec: (d: string) => suz('durum', d === 'hepsi' ? '' : d) } } : {}),
              csv: { ad: 'formlar' },
            }}
            {...(bolum === null ? { grup: { yol: (s: Satir) => [s.gecti && durumVar ? GECTI : s.bolum], baslik: (y: readonly string[]) => y[0] ?? '' } } : {})}
            {...(toplu.length > 0 ? { toplu: { eylemler: toplu } } : {})} />
        </div>
      </div>
      {pencere === 'al' && <TopluAl sablonlar={sablonlar} kapat={() => pencereYaz(null)} />}
      {pencere === 'yeni-mevzuat' && <YeniMevzuat bolumId={kayitliBolum} sonra={(id) => { void git(`/formlar/mevzuat/${String(id)}`); }} kapat={() => pencereYaz(null)} />}
      {pencere === 'yeni-belge' && <YeniBelge bolumId={kayitliBolum} sonra={(id) => { void git(`/formlar/belge/${String(id)}`); }} kapat={() => pencereYaz(null)} />}
      {pencere !== null && typeof pencere === 'object' && ('formlar' in pencere
        ? <TopluYayin secilen={pencere.formlar} kapat={() => pencereYaz(null)} />
        : <BelgeTopluIs kip={pencere.kip} secilen={pencere.belgeler} kapat={() => pencereYaz(null)} />)}
    </div>
  );
}
