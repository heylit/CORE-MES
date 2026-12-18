import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Dugme, KilitliSutunNotu, Rozet, SayfaBasligi, Secim, Tablo, YETKI_ADI, type Sutun, type TabloGrupSecenegi } from '../../../ortak/arayuz/index.ts';
import type { Siralama } from '../../../ortak/veri/liste-durumu.ts';
import { useKurumLogosu } from '../../../ortak/veri/kurum-logosu.ts';
import { useYetki } from '../../../ortak/veri/yetki.ts';
import { S } from '../merkez/store.ts';
import { formFirmalari, teklifTalepBelgesi } from '../merkez/teklif-talep-belgesi.ts';
import { tekliflerSecimi, teklifListesi, type FirmaSatiri, type TeklifSatiri } from '../merkez/teklif-listesi.ts';
import { go, teklifIstendiIsaretle } from '../merkez/ui.ts';
import { fiyatKilitli, fmtDate, norm, todayStr } from '../merkez/util.ts';
import { BelgePenceresi } from './BelgePenceresi.tsx';
import { approvalState } from '../merkez/calc.ts';
import { eylemAdresi } from '../talep/eylem-adresi.ts';
import { islemSutunu, type SatirIslemi } from './islem-sutunu.tsx';
import { useSaIzgara } from './izgara.tsx';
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
const oran = (n: number | null, kalem: number) => (n === null ? '' : `${String(n)}/${String(kalem)}`);
const DEGER: Record<string, (s: TeklifSatiri) => string | number> = {
  rfq: (s) => s.rfqNo ?? '', tarih: (s) => s.tarih ?? '', talep: (s) => s.talepNo, proje: (s) => s.proje?.kod ?? '', son: (s) => s.sonGun ?? '9999', durum: (s) => s.sonGun ?? '9999',
};
const varsayilanSira = (a: TeklifSatiri, b: TeklifSatiri) =>
  (b.gecenGun ?? -1) - (a.gecenGun ?? -1) || (a.sonGun ?? '9999').localeCompare(b.sonGun ?? '9999') || b.talepNo.localeCompare(a.talepNo);

// 4465: açılan talebin firma satırları ana tablonun sütunlarında (Siparişler'in kalem satırları gibi); `firma` varken hücre firmanın değerini yazar.
type Satir = TeklifSatiri & { firma?: FirmaSatiri };
const CEVAP: Record<FirmaSatiri['cevap'], [string, 'tamam' | 'bilgi' | 'uyari']> = { fiyat: ['Teklif verdi', 'tamam'], bekleniyor: ['Bekleniyor', 'bilgi'], gecti: ['Süresi geçti', 'uyari'], sorulmadi: ['Sorulmadı', 'uyari'] };
const miktarMetni = (k: { miktar: number | null; birim: string }) => (k.miktar === null ? '–' : `${String(k.miktar)} ${k.birim}`.trim());
const KALEM_GORUNEN = 2;
// Karar verilmiş talepte seçilen ve siparişe geçen kalem oranı; karar yoksa boş.
const secimMetni = (s: TeklifSatiri) => (s.secilen || s.sipariste ? `seçilen ${s.secilen ? oran(s.secilen, s.kalem) : '–'}, siparişte ${s.sipariste ? oran(s.sipariste, s.kalem) : '–'}` : '');
// 4544 madde 5: kalem adı solda, miktar sağa hizalı; ilk iki kalem, kalanı sayıyla.
function KalemOzeti({ kalemler, fiyat }: { kalemler: TeklifSatiri['kalemListesi']; fiyat: number | null }) {
  if (!kalemler.length) return null;
  const kalan = kalemler.length - KALEM_GORUNEN;
  return (
    <span className="sa-tl-kalemler">
      {kalemler.slice(0, KALEM_GORUNEN).map((k, i) => <span key={i} className="sa-tl-kalem"><span className="sa-tl-kalem-ad" title={k.ad}>{k.ad}</span><span className="sa-tl-kalem-miktar">{miktarMetni(k)}</span></span>)}
      {kalan > 0 && <small className="sa-tl-soluk">{`+${String(kalan)} kalem daha`}</small>}
      {fiyat !== null && <span className="sa-tl-fiyat"><Rozet ton={fiyat === kalemler.length ? 'tamam' : 'uyari'} gorunum="cizgi">{`${oran(fiyat, kalemler.length)} kalem fiyatlı`}</Rozet></span>}
    </span>
  );
}
export function Teklifler() {
  const [durum, durumYaz] = useState<Durum>(DURUMLAR.some(([k]) => k === tekliflerSecimi.durum) ? tekliflerSecimi.durum as Durum : 'acik');
  const [ara, araYaz] = useState(tekliflerSecimi.ara);
  useEffect(() => { tekliflerSecimi.durum = durum; tekliflerSecimi.ara = ara; }, [durum, ara]);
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
  const hepsi = teklifListesi(Object.values(S.requests), bugun, !kilit, (id) => S.suppliers[id]?.name);
  const suz = (DURUMLAR.find(([k]) => k === durum) ?? DURUMLAR[0]!)[2];
  const aranan = norm(ara.trim());
  const liste = hepsi
    .filter(suz)
    .filter((s) => !aranan || norm([s.rfqNo ?? '', s.talepNo, s.talepAdi, s.proje?.kod ?? '', s.proje?.ad ?? '', s.kalemAdlari, ...s.firmalar.map((f) => f.ad)].join(' ')).includes(aranan))
    .sort((a, b) => {
      const d = siralama ? DEGER[siralama.alan] : undefined;
      if (!siralama || !d) return varsayilanSira(a, b);
      const f = String(d(a)).localeCompare(String(d(b)), 'tr');
      return (siralama.yon === 'azalan' ? -f : f) || varsayilanSira(a, b);
    });

  const pdfAc = S.istekFormu ? (talepId: string, firmaId: string) => { belgeYaz({ talepId, firmaId }); } : null;
  const tumSutunlar: Sutun<TeklifSatiri>[] = [
    // 4544: sabit sol sütun yok, tablo bütün kayar; her bilgi kendi sütununda, açılan firma satırı da aynı sütunları doldurur.
    {
      anahtar: 'rfq', baslik: 'RFQ no', suzgecsiz: true, mono: true, sirala: true, kirilmaz: true, csv: (s) => s.rfqNo ?? '',
      hucre: (s) => <span className="sa-ekran-govde sa-sp-kod"><span>{s.rfqNo ?? '–'}</span>{s.tarih && <small>{fmtDate(s.tarih)}</small>}</span>,
    },
    {
      anahtar: 'talep', baslik: 'Talep', suzgecsiz: true, sirala: true, kartta: true, csv: (s) => `${s.talepNo} ${s.talepAdi}`,
      hucre: (s) => <span className="sa-ekran-govde"><span className="sa-sp-nowrap">{s.talepNo}</span><small className="sa-tl-talep-adi" title={s.talepAdi}>{s.talepAdi}</small></span>,
    },
    // 4615: talebin projesi (Talepler'deki sütunla aynı); yalnız listede projeli talep varken çizilir.
    { anahtar: 'proje', baslik: 'Proje', sirala: true, kes: true, kartta: true, bossaGizle: true, csv: (s) => s.proje?.kod ?? null,
      hucre: (s) => (s.proje ? <span title={s.proje.ad}>{s.proje.kod}</span> : null) },
    {
      anahtar: 'tedarikci', baslik: 'Tedarikçi', kirilmaz: true, kartta: true, csv: (s) => `${String(s.cevaplayan)}/${String(s.sorulan)} firma`,
      hucre: (s) => <span className="sa-ekran-govde"><span>{`${String(s.firmalar.length)} firma`}</span><small className="sa-tl-soluk">{`${String(s.cevaplayan)}/${String(s.sorulan)} teklif verdi`}</small></span>,
    },
    // 4544 madde 1: teklif talep formu kendi sütununda; ana satırda form firmaya özeldir, firma satırında açılır.
    ...(pdfAc ? [{ anahtar: 'pdf', baslik: 'PDF', suzgecsiz: true, kirilmaz: true, kartta: true, csv: false as const, hucre: () => null }] : []),
    {
      // 4544: durum ile son gün tek sütunda (1280'de tablo kaymadan sığar); sipariş adımındaki seçim ve sipariş oranı da burada.
      anahtar: 'durum', baslik: 'Durum ve son gün', sirala: true, kartRozet: true, csv: (s) => [s.durumAdi, s.sonGun && `son gün ${s.sonGun}`, secimMetni(s)].filter(Boolean).join(', '),
      hucre: (s) => (
        <span className="sa-ekran-govde">
          <Rozet ton={DURUM_TONU[s.durum] ?? 'bilgi'}>{s.durumAdi}</Rozet>
          {s.sonGun !== null && <small className="sa-tl-soluk">{`son gün ${fmtDate(s.sonGun)}`}</small>}
          {s.gecenGun !== null && <small className="sa-tl-gecti">{`${String(s.gecenGun)} gün geçti`}</small>}
          {secimMetni(s) && <small className="sa-tl-soluk">{secimMetni(s)}</small>}
        </span>
      ),
    },
    {
      anahtar: 'kalem', baslik: 'Kalemler', suzgecsiz: true, kartta: true, csv: (s) => s.kalemListesi.map((k) => `${k.ad} ${miktarMetni(k)}`).join('; '),
      hucre: (s) => <KalemOzeti kalemler={s.kalemListesi} fiyat={kilit ? null : s.fiyatAlinan} />,
    },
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
    tedarikci: (f) => (
      <span className="sa-ekran-govde">
        <b className="sa-tl-firma-ad" title={f.ad}>{f.ad}</b>
        <small className="sa-tl-soluk">{f.soruldu ? `soruldu ${fmtDate(f.soruldu)}` : f.cevap === 'sorulmadi' ? 'sorulmadı' : 'elle girildi'}</small>
      </span>
    ),
    durum: (f) => <span className="sa-ekran-govde"><Rozet ton={CEVAP[f.cevap][1]}>{CEVAP[f.cevap][0]}</Rozet>{f.sonGun && <small className="sa-tl-soluk">{`son gün ${fmtDate(f.sonGun)}`}</small>}</span>,
    kalem: (f, s) => (f.fiyatKalem === null ? null
      : <span className="sa-ekran-govde"><span>{`${oran(f.fiyatKalem, s.kalem)} kalem fiyatlı`}</span>{f.teklifTarihi && <small className="sa-tl-soluk">{`teklif ${fmtDate(f.teklifTarihi)}`}</small>}</span>),
    pdf: (f, s) => {
      const r = S.requests[s.talepId];
      return pdfAc && r && formFirmalari(r).includes(f.firmaId)
        ? <Dugme simge="file" aria-label={`${f.ad} teklif talep formu PDF`} title="Teklif talep formu (PDF)" onClick={(e) => { e.stopPropagation(); pdfAc(s.talepId, f.firmaId); }} />
        : null;
    },
  };
  const sutunlar: Sutun<Satir>[] = tumSutunlar.map((x) => ({ ...x, hucre: (r: Satir) => (r.firma ? (firmaHucresi[x.anahtar]?.(r.firma, r) ?? null) : x.hucre(r)) }));
  const altSatirlar = (s: Satir): Satir[] | null => (s.firma ? null : s.firmalar.map((f): Satir => ({ ...s, firma: f })));
  const izgara = useSaIzgara('satin-alma-teklifler', sutunlar, {
    simdiki: () => ({ durum, ara, siralama }),
    uygula: (d) => {
      if (typeof d.durum === 'string' && DURUMLAR.some(([k]) => k === d.durum)) durumYaz(d.durum as Durum);
      if (typeof d.ara === 'string') araYaz(d.ara);
      if (d.siralama === null) siralamaYaz(null);
      else if (typeof d.siralama === 'object' && typeof (d.siralama as Siralama).alan === 'string') siralamaYaz(d.siralama as Siralama);
    },
  });
  const gorunen = izgara.suz(liste);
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
          csv: { ad: 'teklifler', satirlar: gorunen },
          gorunum: { anahtar: 'satin-alma-teklifler', gruplar: GRUPLAR, varsayilanGrup: 'yok' },
          // 4547: durum çipleri sayısıyla (Talepler gibi).
          suzgec: { etiket: 'Durum', secili: durum, sec: (d) => { durumYaz(d as Durum); },
            secenekler: DURUMLAR.map(([k, l, f]) => ({ deger: k, baslik: `${l} ${String(hepsi.filter(f).length)}` })) },
          ...(izgara.gorunumKaydet ? { gorunumKaydet: izgara.gorunumKaydet } : {}),
          sag: izgara.araclar,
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
