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
const GRUPLAR: TabloGrupSecenegi<TeklifSatiri>[] = [{ anahtar: 'durum', baslik: 'Durum', yol: (s) => [s.durumAdi] }];
const DURUM_TONU: Record<string, 'bilgi' | 'uyari' | 'tamam' | 'pasif' | 'hata'> = {
  draft: 'bilgi', rfq: 'bilgi', eval: 'uyari', approval: 'uyari', ordered: 'tamam', received: 'tamam', cancelled: 'pasif',
};
const oran = (n: number | null, kalem: number) => (n === null ? '' : `${String(n)}/${String(kalem)}`);
const DEGER: Record<string, (s: TeklifSatiri) => string | number> = {
  rfq: (s) => s.rfqNo ?? '', tarih: (s) => s.tarih ?? '', talep: (s) => s.talepNo, son: (s) => s.sonGun ?? '9999',
};
const varsayilanSira = (a: TeklifSatiri, b: TeklifSatiri) =>
  (b.gecenGun ?? -1) - (a.gecenGun ?? -1) || (a.sonGun ?? '9999').localeCompare(b.sonGun ?? '9999') || b.talepNo.localeCompare(a.talepNo);

// 4465: açılan talebin firma satırları ana tablonun sütunlarında (Siparişler'in kalem satırları gibi); `firma` varken hücre firmanın değerini yazar.
type Satir = TeklifSatiri & { firma?: FirmaSatiri };
const CEVAP: Record<FirmaSatiri['cevap'], [string, 'tamam' | 'bilgi' | 'uyari']> = { fiyat: ['Teklif verdi', 'tamam'], bekleniyor: ['Bekleniyor', 'bilgi'], gecti: ['Süresi geçti', 'uyari'], sorulmadi: ['Sorulmadı', 'uyari'] };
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
    .filter((s) => !aranan || norm([s.rfqNo ?? '', s.talepNo, s.talepAdi, s.kalemAdlari, ...s.firmalar.map((f) => f.ad)].join(' ')).includes(aranan))
    .sort((a, b) => {
      const d = siralama ? DEGER[siralama.alan] : undefined;
      if (!siralama || !d) return varsayilanSira(a, b);
      const f = String(d(a)).localeCompare(String(d(b)), 'tr');
      return (siralama.yon === 'azalan' ? -f : f) || varsayilanSira(a, b);
    });

  const tumSutunlar: Sutun<TeklifSatiri>[] = [
    // 1280 ilk ekranda Durum, kalem, fiyat, cevap ve Son gün görünür; Seçilen / siparişte sonda. Tedarikçiler sütunu yok (4465 b): firmalar açılan satırlarda.
    {
      anahtar: 'rfq', baslik: 'RFQ no', mono: true, sirala: true, sabit: 'sol', csv: (s) => s.rfqNo ?? '',
      hucre: (s) => <span className="sa-ekran-govde sa-sp-kod"><span>{s.rfqNo ?? '–'}</span>{s.tarih && <small>{fmtDate(s.tarih)}</small>}</span>,
    },
    { anahtar: 'durum', baslik: 'Durum', kirilmaz: true, kartRozet: true, csv: (s) => s.durumAdi, hucre: (s) => <Rozet ton={DURUM_TONU[s.durum] ?? 'bilgi'}>{s.durumAdi}</Rozet> },
    {
      anahtar: 'talep', baslik: 'Talep', sirala: true, kartta: true, csv: (s) => `${s.talepNo} ${s.talepAdi}`,
      hucre: (s) => <span className="sa-ekran-govde"><span className="sa-sp-nowrap">{s.talepNo}</span><small>{s.talepAdi}</small></span>,
    },
    // 4451 madde 8: kalem sayısı ve fiyat alınan (fiyat girilen) kalem ayrı sütunlar.
    { anahtar: 'kalem', baslik: 'Kalem', hizala: 'sag', kirilmaz: true, csv: (s) => s.kalem, hucre: (s) => String(s.kalem) },
    ...(kilit ? [] : [{
      anahtar: 'fiyat', baslik: 'Fiyat alınan', kirilmaz: true, kartta: true, csv: (s: TeklifSatiri) => oran(s.fiyatAlinan, s.kalem),
      hucre: (s: TeklifSatiri) => (s.fiyatAlinan === null ? '–' : <Rozet ton={s.fiyatAlinan === s.kalem ? 'tamam' : 'uyari'} gorunum="cizgi">{`${oran(s.fiyatAlinan, s.kalem)} kalem`}</Rozet>),
    }]),
    { anahtar: 'cevap', baslik: 'Cevap', kirilmaz: true, kartta: true, csv: (s) => `${String(s.cevaplayan)}/${String(s.sorulan)} firma`, hucre: (s) => `${String(s.cevaplayan)}/${String(s.sorulan)} firma` },
    {
      anahtar: 'son', baslik: 'Son gün', sirala: true, kirilmaz: true, kartta: true, csv: (s) => s.sonGun ?? '',
      hucre: (s) => (s.sonGun === null ? '–' : <span className="sa-ekran-govde"><span>{fmtDate(s.sonGun)}</span>{s.gecenGun !== null && <Rozet ton="uyari">{`${String(s.gecenGun)} gün geçti`}</Rozet>}</span>),
    },
    {
      anahtar: 'secilen', baslik: 'Seçilen / siparişte', kirilmaz: true, csv: (s) => `seçilen ${oran(s.secilen, s.kalem) || '–'}, siparişte ${oran(s.sipariste, s.kalem) || '–'}`,
      hucre: (s) => <span className="sa-ekran-govde"><span>{s.secilen ? oran(s.secilen, s.kalem) : '–'}</span><small>{`siparişte ${s.sipariste ? oran(s.sipariste, s.kalem) : '–'}`}</small></span>,
    },    // 4547: satırın sıradaki işi son sütunda, geniş ekranda sağda yapışık (Talepler gibi); satıra basmak da aynı adımı açar.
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
  const pdfAc = S.istekFormu ? (talepId: string, firmaId: string) => { belgeYaz({ talepId, firmaId }); } : null;
  const firmaHucresi: Record<string, (f: FirmaSatiri, s: TeklifSatiri) => ReactNode> = {
    rfq: (f, s) => {
      const r = S.requests[s.talepId];
      const formlu = pdfAc && r && formFirmalari(r).includes(f.firmaId);
      return (
        <span className="sa-tl-firma">
          <b className="sa-tl-firma-ad" title={f.ad}>{f.ad}</b>
          {formlu && <Dugme simge="file" aria-label={`${f.ad} teklif talep formu PDF`} title="Teklif talep formu (PDF)" onClick={(e) => { e.stopPropagation(); pdfAc(s.talepId, f.firmaId); }} />}
        </span>
      );
    },
    durum: (f) => <Rozet ton={CEVAP[f.cevap][1]}>{CEVAP[f.cevap][0]}</Rozet>,
    talep: (f) => <small className="sa-tl-soluk">{f.soruldu ? `soruldu ${fmtDate(f.soruldu)}` : f.cevap === 'sorulmadi' ? 'sorulmadı' : 'elle girildi'}</small>,
    fiyat: (f, s) => (f.fiyatKalem === null ? null : `${oran(f.fiyatKalem, s.kalem)} kalem`),
    cevap: (f) => (f.teklifTarihi ? <small className="sa-tl-soluk">{`teklif ${fmtDate(f.teklifTarihi)}`}</small> : null),
    son: (f) => (f.sonGun ? fmtDate(f.sonGun) : null),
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
          arama: { deger: ara, degistir: araYaz, etiket: 'Tekliflerde ara', yerTutucu: 'RFQ no, talep, kalem ya da tedarikçi' },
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
