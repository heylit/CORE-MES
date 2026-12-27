import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import type { KayitKaynagi } from '#paylasilan/sozlesme/siparisler-birlesik.ts';
import { Dugme, KaynakSuzgeci, KilitliSutunNotu, Rozet, SayfaBasligi, Secim, Tablo, YETKI_ADI, KayitIziHucresi, kayitIziSutunu, kaynakMi, kaynakSutunu, type SiraDegeri, type Sutun, type TabloGrupSecenegi } from '../../../ortak/arayuz/index.ts';
import { useAdresAramasi } from '../../../ortak/veri/adres-aramasi.ts';
import type { Siralama } from '../../../ortak/veri/liste-durumu.ts';
import { useKurumLogosu } from '../../../ortak/veri/kurum-logosu.ts';
import { useYetki } from '../../../ortak/veri/yetki.ts';
import { S } from '../merkez/store.ts';
import { formFirmalari, teklifTalepBelgesi } from '../merkez/teklif-talep-belgesi.ts';
import { tekliflerSecimi, teklifListesi, type FirmaSatiri, type TeklifSatiri } from '../merkez/teklif-listesi.ts';
import { go, teklifIstendiIsaretle } from '../merkez/ui.ts';
import { fiyatKilitli, fmtDate, nfx, norm, todayStr } from '../merkez/util.ts';
import { BelgePenceresi } from './BelgePenceresi.tsx';
import { approvalState } from '../merkez/calc.ts';
import { eylemAdresi } from '../talep/eylem-adresi.ts';
import { islemSutunu, type SatirIslemi } from './islem-sutunu.tsx';
import { saSirala, useSaIzgara } from './izgara.tsx';
import { YeniRfqPenceresi } from './YeniRfqPenceresi.tsx';

// Teklifler (4418): teklif toplama (RFQ) listesi, talep başına tek satır. Listede fiyat yoktur;
// satıra basınca talebin teklif adımı (karar aşamasında karşılaştırma) açılır, geri tuşu buraya döner. Veri merkezin açılış verisidir.
type Durum = 'acik' | 'gecen' | 'siparis' | 'iptal' | 'hepsi';
const DURUMLAR: readonly [Durum, string, (s: TeklifSatiri) => boolean][] = [
  ['acik', 'Açık', (s) => s.grup === 'acik'],
  ['gecen', 'Süresi geçen', (s) => s.gecenGun !== null],
  ['siparis', 'Siparişe dönen', (s) => s.grup === 'siparis'],
  ['iptal', 'İptal', (s) => s.grup === 'iptal'],
  ['hepsi', 'Tümü', () => true],
];
const GRUPLAR: TabloGrupSecenegi<TeklifSatiri>[] = [
  { anahtar: 'durum', baslik: 'Durum', yol: (s) => [s.durumAdi] },
  // 4615: talebin projesi teklifte de görünür; projesiz talepler kendi grubunda.
  { anahtar: 'proje', baslik: 'Proje', yol: (s) => [s.proje ? `${s.proje.kod} · ${s.proje.ad}` : 'Projesiz'] },
];
const DURUM_TONU: Record<string, 'bilgi' | 'uyari' | 'tamam' | 'pasif' | 'hata'> = {
  draft: 'bilgi', rfq: 'bilgi', eval: 'uyari', approval: 'uyari', ordered: 'tamam', received: 'tamam', cancelled: 'pasif',
};
// 4813: CSV değeri ekrandakinden ayrıntılı ya da sayı olmayan sütunlar; ötekiler CSV değeriyle sıralanır.
const IZ_SUTUNU = kayitIziSutunu<TeklifSatiri>((s) => s.iz);
const SIRA_DEGERI: Record<string, (s: TeklifSatiri) => SiraDegeri> = {
  kayitIzi: IZ_SUTUNU.siraDegeri!, tedarikci: (s) => firmaAdlari(s), kalem: (s) => s.kalemAdlari, miktar: (s) => (s.kalemListesi.length === 1 ? s.kalemListesi[0]!.miktar : s.kalem || null),
};
const firmaAdlari = (s: TeklifSatiri) => s.firmalar.map((f) => f.ad).join(', ');
const enSonTeklif = (s: TeklifSatiri): string | null => s.firmalar.reduce<string | null>((e, f) => (f.teklifTarihi !== null && (e === null || f.teklifTarihi > e) ? f.teklifTarihi : e), null);
const tarihMetni = (t: string | null) => (t ? fmtDate(t) : null);
const varsayilanSira = (a: TeklifSatiri, b: TeklifSatiri) =>
  (b.gecenGun ?? -1) - (a.gecenGun ?? -1) || (a.sonGun ?? '9999').localeCompare(b.sonGun ?? '9999') || b.talepNo.localeCompare(a.talepNo);

// 4465: açılan talebin firma satırları ana tablonun sütunlarında (Siparişler'in kalem satırları gibi); `firma` varken hücre firmanın değerini yazar.
type Satir = TeklifSatiri & { firma?: FirmaSatiri };
const CEVAP: Record<FirmaSatiri['cevap'], [string, 'tamam' | 'bilgi' | 'uyari']> = { fiyat: ['Teklif verdi', 'tamam'], bekleniyor: ['Bekleniyor', 'bilgi'], gecti: ['Süresi geçti', 'uyari'], sorulmadi: ['Sorulmadı', 'uyari'] };
const miktarMetni = (k: { miktar: number | null; birim: string }) => (k.miktar === null ? '–' : `${nfx.format(k.miktar)} ${k.birim}`.trim());
// Siparişler'deki gibi: tek kalemde miktar, çok kalemde kalem sayısı. Her kalemin miktarı Kalemler'in ipucunda ve CSV'sindedir.
const talepMiktari = (s: TeklifSatiri) => (s.kalemListesi.length === 1 ? miktarMetni(s.kalemListesi[0]!) : s.kalem ? `${String(s.kalem)} kalem` : null);
export function Teklifler() {
  const [durum, durumYaz] = useState<Durum>(DURUMLAR.some(([k]) => k === tekliflerSecimi.durum) ? tekliflerSecimi.durum as Durum : 'acik');
  const [ara, araYaz] = useAdresAramasi();
  const [kaynak, kaynakYaz] = useState<KayitKaynagi | ''>('');
  useEffect(() => { tekliflerSecimi.durum = durum; }, [durum]);
  const [siralama, siralamaYaz] = useState<Siralama | null>(null);
  const [belge, belgeYaz] = useState<{ talepId: string; firmaId: string } | null>(null);
  const logo = useKurumLogosu(belge !== null);
  const yetki = useYetki();
  const yazar = yetki.var('satin-alma.yaz');
  const onaylar = yetki.var('satin-alma.onayla');
  const git = useNavigate();
  const [yeniRfq, yeniRfqYaz] = useState(false);
  const bugun = todayStr();
  const kilit = fiyatKilitli();
  const hepsi = teklifListesi(Object.values(S.requests), bugun, !kilit, (id) => S.suppliers[id]?.name, (t, q) => S.teklifIzleri?.get(`${t}:${q}`));
  const suz = (DURUMLAR.find(([k]) => k === durum) ?? DURUMLAR[0]!)[2];
  const aranan = norm(ara.trim());
  const liste = hepsi
    .filter(suz)
    .filter((s) => kaynak === '' || s.logodan === (kaynak === 'logo'))
    .filter((s) => !aranan || norm([s.rfqNo ?? '', s.talepNo, s.talepAdi, s.proje?.kod ?? '', s.proje?.ad ?? '', s.kalemAdlari, ...s.firmalar.map((f) => f.ad)].join(' ')).includes(aranan))
    .sort(varsayilanSira);

  const pdfAc = S.istekFormu ? (talepId: string, firmaId: string) => { belgeYaz({ talepId, firmaId }); } : null;
  const tumSutunlar: Sutun<TeklifSatiri>[] = [
    // 4813 (kullanıcı 23.12): hücrede tek bilgi; her sütun sıralanır ve süzülür. Açılan firma satırı aynı sütunları doldurur.
    { anahtar: 'rfq', baslik: 'RFQ no', mono: true, sirala: true, sabit: 'sol', kirilmaz: true, csv: (s) => s.rfqNo ?? '', hucre: (s) => s.rfqNo ?? '–' },
    // 5050: teklif talebin üstünde toplanır, Logo'dan teklif alınmaz; kaynak talebin kaynağıdır.
    { ...kaynakSutunu<TeklifSatiri>((s) => (s.logodan ? 'logo' : 'core')), sirala: true },
    { anahtar: 'tarih', baslik: 'RFQ tarihi', sirala: true, kirilmaz: true, kartta: true, csv: (s) => s.tarih, suzgecMetni: (s) => tarihMetni(s.tarih), hucre: (s) => tarihMetni(s.tarih) },
    { anahtar: 'durum', baslik: 'Durum', sirala: true, kirilmaz: true, kartRozet: true, csv: (s) => s.durumAdi, hucre: (s) => <Rozet ton={DURUM_TONU[s.durum] ?? 'bilgi'}>{s.durumAdi}</Rozet> },
    { anahtar: 'konu', baslik: 'Konu', sirala: true, kes: true, kartta: true, csv: (s) => s.talepAdi, hucre: (s) => s.talepAdi },
    { anahtar: 'son', baslik: 'Son gün', sirala: true, kirilmaz: true, kartta: true, csv: (s) => s.sonGun, suzgecMetni: (s) => tarihMetni(s.sonGun), hucre: (s) => tarihMetni(s.sonGun) },
    { anahtar: 'gecikme', baslik: 'Gecikme', sirala: true, kirilmaz: true, kartta: true, bossaGizle: true, csv: (s) => s.gecenGun,
      hucre: (s) => (s.gecenGun === null ? null : <Rozet ton="uyari">{`${String(s.gecenGun)} gün geçti`}</Rozet>) },
    { anahtar: 'firma', baslik: 'Firma', sirala: true, hizala: 'sag', kirilmaz: true, kartta: true, csv: (s) => s.firmalar.length, hucre: (s) => s.firmalar.length },
    { anahtar: 'cevap', baslik: 'Teklif veren', sirala: true, hizala: 'sag', kirilmaz: true, kartta: true, csv: (s) => s.cevaplayan, hucre: (s) => s.cevaplayan },
    { anahtar: 'talep', baslik: 'Talep no', mono: true, sirala: true, kirilmaz: true, kartta: true, csv: (s) => s.talepNo, hucre: (s) => s.talepNo },
    // 4615: talebin projesi (Talepler'deki sütunla aynı); yalnız listede projeli talep varken çizilir.
    { anahtar: 'proje', baslik: 'Proje', sirala: true, kes: true, kartta: true, bossaGizle: true, csv: (s) => s.proje?.kod ?? null,
      hucre: (s) => (s.proje ? <span title={s.proje.ad}>{s.proje.kod}</span> : null) },
    { anahtar: 'tedarikci', baslik: 'Tedarikçi', sirala: true, kes: true, kartta: true, csv: firmaAdlari, hucre: firmaAdlari },
    // 4544 madde 1: teklif talep formu kendi sütununda; form firmaya özeldir, düğme firma satırındadır.
    ...(pdfAc ? [{ anahtar: 'pdf', baslik: 'PDF', suzgecsiz: true, eylem: true, kirilmaz: true, kartta: true, csv: false as const, hucre: () => null }] : []),
    { anahtar: 'kalem', baslik: 'Kalemler', sirala: true, kes: true, kartta: true, csv: (s) => s.kalemListesi.map((k) => `${k.ad} ${miktarMetni(k)}`).join('; '), suzgecMetni: (s) => s.kalemAdlari, hucre: (s) => s.kalemAdlari },
    { anahtar: 'miktar', baslik: 'Miktar', sirala: true, hizala: 'sag', kirilmaz: true, kartta: true, csv: talepMiktari, hucre: talepMiktari },
    ...(kilit ? [] : [{ anahtar: 'fiyatli', baslik: 'Fiyatlı kalem', sirala: true, hizala: 'sag' as const, kirilmaz: true, kartta: true, csv: (s: TeklifSatiri) => s.fiyatAlinan, hucre: (s: TeklifSatiri) => s.fiyatAlinan }]),
    { anahtar: 'teklifTarihi', baslik: 'Son teklif', sirala: true, kirilmaz: true, csv: enSonTeklif, suzgecMetni: (s) => tarihMetni(enSonTeklif(s)), hucre: (s) => tarihMetni(enSonTeklif(s)) },
    // 4465 b: karar verilmiş talepte seçilen ve siparişe geçen kalem sayısı; karar yoksa boş, listede hiç yoksa sütun çizilmez.
    { anahtar: 'secilen', baslik: 'Seçilen kalem', sirala: true, hizala: 'sag', kirilmaz: true, bossaGizle: true, csv: (s) => s.secilen || null, hucre: (s) => s.secilen || null },
    { anahtar: 'sipariste', baslik: 'Siparişteki kalem', sirala: true, hizala: 'sag', kirilmaz: true, bossaGizle: true, csv: (s) => s.sipariste || null, hucre: (s) => s.sipariste || null },
    { ...IZ_SUTUNU, sirala: true },
    // 4547: satırın sıradaki işi son sütunda, geniş ekranda sağda yapışık (Talepler gibi); satıra basmak da aynı adımı açar.
    islemSutunu<TeklifSatiri>((s) => [teklifIslemi(s)]),
  ];
  function teklifIslemi(s: TeklifSatiri): SatirIslemi | null {
    if ((s.durum === 'draft' || s.durum === 'rfq') && yazar) return { etiket: 'Teklif gir', simge: 'tag', yap: () => { go('request', s.talepId, 'quotes'); } };
    if (s.durum === 'eval' && yazar) return { etiket: 'Karşılaştır', simge: 'list', yap: () => { go('request', s.talepId, 'compare'); } };
    if (s.durum !== 'approval') return null;
    const r = S.requests[s.talepId];
    const onayli = r !== undefined && approvalState(r).state === 'approved';
    if (onayli) return yazar ? { etiket: 'Siparişe çevir', simge: 'cart', yap: () => { void git(eylemAdresi({ id: s.talepId }, 'siparis')); } } : null;
    return onaylar ? { etiket: 'Teklifi onayla', simge: 'check', yap: () => { void git(eylemAdresi({ id: s.talepId }, 'onay')); } } : null;
  }
  const firmaHucresi: Record<string, (f: FirmaSatiri, s: TeklifSatiri) => ReactNode> = {
    // Firma adı yapışık ilk sütunda (Siparişler'in kalem satırı gibi): tablo yana kayınca da hangi firma olduğu görünür.
    rfq: (f) => <b className="sa-tl-firma-ad" title={f.ad}>{f.ad}</b>,
    // Formla ya da e-postayla sorulmamış, teklifi elle girilmiş firma; sorulmamış firmayı Durum söyler.
    tarih: (f) => (f.soruldu ? fmtDate(f.soruldu) : f.cevap === 'sorulmadi' ? null : <span className="sa-tl-soluk">Elle girildi</span>),
    durum: (f) => <Rozet ton={CEVAP[f.cevap][1]}>{CEVAP[f.cevap][0]}</Rozet>,
    son: (f) => tarihMetni(f.sonGun),
    fiyatli: (f) => f.fiyatKalem,
    kayitIzi: (f) => <KayitIziHucresi iz={f.iz} />,
    teklifTarihi: (f) => tarihMetni(f.teklifTarihi),
    pdf: (f, s) => {
      const r = S.requests[s.talepId];
      return pdfAc && r && formFirmalari(r).includes(f.firmaId)
        ? <Dugme simge="file" aria-label={`${f.ad} teklif talep formu PDF`} title="Teklif talep formu (PDF)" onClick={(e) => { e.stopPropagation(); pdfAc(s.talepId, f.firmaId); }} />
        : null;
    },
  };
  const sutunlar: Sutun<Satir>[] = tumSutunlar.map((x) => ({ ...x, hucre: (r: Satir) => (r.firma ? (firmaHucresi[x.anahtar]?.(r.firma, r) ?? null) : x.hucre(r)) }));
  const altSatirlar = (s: Satir): Satir[] | null => (s.firma ? null : s.firmalar.map((f): Satir => ({ ...s, firma: f })));
  const sirali = saSirala(liste, tumSutunlar, siralama, SIRA_DEGERI);
  const izgara = useSaIzgara('satin-alma-teklifler', sutunlar, {
    simdiki: () => ({ durum, ara, kaynak, siralama }),
    uygula: (d) => {
      if (typeof d.durum === 'string' && DURUMLAR.some(([k]) => k === d.durum)) durumYaz(d.durum as Durum);
      if (typeof d.ara === 'string') araYaz(d.ara);
      kaynakYaz(kaynakMi(d.kaynak) ? d.kaynak : '');
      if (d.siralama === null) siralamaYaz(null);
      else if (typeof d.siralama === 'object' && typeof (d.siralama as Siralama).alan === 'string') siralamaYaz(d.siralama as Siralama);
    },
  });
  const gorunen = izgara.suz(sirali);
  return (
    <div className="sa-ekran sa-ekran-teklifler">
      <SayfaBasligi baslik="Teklifler" simge="tag" alt="Talep başına teklif toplama (RFQ)."
        {...(yazar ? { birincil: { etiket: 'Yeni RFQ', simge: 'plus', yap: () => { yeniRfqYaz(true); } } } : {})} />
      {yazar && <YeniRfqPenceresi acik={yeniRfq} kapat={() => { yeniRfqYaz(false); }} />}
      {kilit && <KilitliSutunNotu ne="Fiyatı alınan kalem sayıları" yetki={YETKI_ADI.satinAlmaFiyati} />}
      <Tablo kip="kayit" serit={(s) => DURUM_TONU[s.durum] ?? 'bilgi'} izgara={izgara.izgara} etiket="Teklifler" sutunlar={sutunlar} satirlar={gorunen as Satir[]}
        satirAnahtari={(s: Satir) => (s.firma ? `f${s.firma.firmaId}` : s.talepId)} satirTuru={(s: Satir) => (s.firma ? 'firma' : undefined)}
        altSatirlar={altSatirlar}
        satirSec={(s) => { go('request', s.talepId, s.durum === 'eval' || s.durum === 'approval' ? 'compare' : 'quotes'); }}
        siralama={siralama} siralamaDegistir={siralamaYaz}
        bosMesaj={hepsi.length === 0 ? 'Henüz teklif istenmiş talep yok.' : 'Bu süzgece uyan talep yok.'}
        arac={{
          arama: { deger: ara, degistir: araYaz, etiket: 'Tekliflerde ara', yerTutucu: 'RFQ no, talep, proje, kalem ya da tedarikçi' },
          sol: <KaynakSuzgeci dardaPencerede secili={kaynak} sec={kaynakYaz} />,
          csv: { ad: 'teklifler', satirlar: gorunen },
          gorunum: { anahtar: 'satin-alma-teklifler', gruplar: GRUPLAR, varsayilanGrup: 'yok' },
          // 4547: durum çipleri sayısıyla (Talepler gibi).
          suzgec: { etiket: 'Durum', secili: durum, sec: (d) => { durumYaz(d as Durum); },
            secenekler: DURUMLAR.map(([k, l, f]) => ({ deger: k, baslik: `${l} ${String(hepsi.filter(f).length)}` })) },
          ...izgara.arac,
        }} />
      {(() => {
        const r = belge ? S.requests[belge.talepId] : undefined;
        const firmalar = r ? formFirmalari(r) : [];
        return (
          <BelgePenceresi baslik="Teklif Talep Formu" html={r && belge ? teklifTalepBelgesi(r, belge.firmaId, logo.data?.logo ?? null) : null} kapat={() => { belgeYaz(null); }}
            {...(belge ? { yazdirildi: () => { teklifIstendiIsaretle(belge.talepId, belge.firmaId, 'form'); } } : {})}
            {...(belge && firmalar.length > 1 ? {
              ust: <Secim etiket="Tedarikçi" value={belge.firmaId} onChange={(e) => { belgeYaz({ talepId: belge.talepId, firmaId: e.target.value }); }}
                secenekler={firmalar.map((id) => ({ deger: id, baslik: S.suppliers[id]?.name ?? id }))} />,
            } : {})} />
        );
      })()}
      <p className="sa-ekran-not">{`Bugün ${fmtDate(bugun)}. Süresi geçen: cevap vermeyen firmanın son günü geçmiş açık talep. Listede fiyat yoktur; teklifler talebin sayfasındadır.`}</p>
    </div>
  );
}
