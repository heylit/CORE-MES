import { useEffect, useState } from 'react';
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

const CEVAP: Record<FirmaSatiri['cevap'], [string, 'tamam' | 'bilgi' | 'uyari']> = { fiyat: ['Teklif verdi', 'tamam'], bekleniyor: ['Bekleniyor', 'bilgi'], gecti: ['Süresi geçti', 'uyari'], sorulmadi: ['Sorulmadı', 'uyari'] };
// 4451 (kullanıcı 13.12 madde 8): Teklif Talep Formu (PDF) talep satırında değil, firmanın satırında; form o firmayla açılır.
function FirmaCevaplari({ s, kilit, pdfAc }: { s: TeklifSatiri; kilit: boolean; pdfAc: ((firmaId: string) => void) | null }) {
  const r = S.requests[s.talepId];
  const formlu = new Set(r && pdfAc ? formFirmalari(r) : []);
  const sutunlar: Sutun<FirmaSatiri>[] = [
    { anahtar: 'firma', baslik: 'Firma', kes: true, hucre: (f) => <b>{f.ad}</b> },
    { anahtar: 'soruldu', baslik: 'Soruldu', hucre: (f) => (f.soruldu ? fmtDate(f.soruldu) : f.cevap === 'sorulmadi' ? '–' : 'Elle girildi') },
    { anahtar: 'son', baslik: 'Son gün', hucre: (f) => (f.sonGun ? fmtDate(f.sonGun) : '–') },
    { anahtar: 'cevap', baslik: 'Cevap', kartRozet: true, hucre: (f) => <span className="sa-ekran-govde"><Rozet ton={CEVAP[f.cevap][1]}>{CEVAP[f.cevap][0]}</Rozet>{f.teklifTarihi && <small>{fmtDate(f.teklifTarihi)}</small>}</span> },
    ...(kilit ? [] : [{ anahtar: 'kalem', baslik: 'Fiyat verdiği kalem', hizala: 'sag' as const, hucre: (f: FirmaSatiri) => oran(f.fiyatKalem, s.kalem) || '–' }]),
    ...(pdfAc && formlu.size ? [{
      anahtar: 'pdf', baslik: 'PDF', kirilmaz: true, kartta: true,
      hucre: (f: FirmaSatiri) => (formlu.has(f.firmaId) ? (
        <Dugme simge="file" aria-label={`${f.ad} teklif talep formu PDF`} title="Teklif talep formu (PDF)" onClick={(e) => { e.stopPropagation(); pdfAc(f.firmaId); }} />
      ) : ''),
    }] : []),
  ];
  return <Tablo kip="kayit" etiket={`${s.talepNo} firma cevapları`} sutunlar={sutunlar} satirlar={s.firmalar} satirAnahtari={(f) => f.firmaId} bosMesaj="Firma yok." />;
}

export function Teklifler() {
  const [durum, durumYaz] = useState<Durum>(DURUMLAR.some(([k]) => k === tekliflerSecimi.durum) ? tekliflerSecimi.durum as Durum : 'acik');
  const [ara, araYaz] = useState(tekliflerSecimi.ara);
  useEffect(() => { tekliflerSecimi.durum = durum; tekliflerSecimi.ara = ara; }, [durum, ara]);
  const [siralama, siralamaYaz] = useState<Siralama | null>(null);
  const [belge, belgeYaz] = useState<{ talepId: string; firmaId: string } | null>(null);
  const logo = useKurumLogosu(belge !== null);
  const yazar = useYetki().var('satin-alma.yaz');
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
    // 1280 ilk ekranda Durum, kalem, fiyat, cevap ve Son gün görünür; Seçilen, Siparişte ve tedarikçiler sonda (kayarak).
    {
      anahtar: 'rfq', baslik: 'RFQ no', mono: true, sirala: true, sabit: 'sol', csv: (s) => s.rfqNo ?? '',
      hucre: (s) => <span className="sa-ekran-govde sa-sp-kod"><span>{s.rfqNo ?? '–'}</span>{s.tarih && <small>{fmtDate(s.tarih)}</small>}</span>,
    },
    { anahtar: 'durum', baslik: 'Durum', kirilmaz: true, kartRozet: true, csv: (s) => s.durumAdi, hucre: (s) => <Rozet ton={DURUM_TONU[s.durum] ?? 'bilgi'}>{s.durumAdi}</Rozet> },
    {
      anahtar: 'talep', baslik: 'Talep', sirala: true, kartta: true, csv: (s) => `${s.talepNo} ${s.talepAdi}`,
      hucre: (s) => <span className="sa-ekran-govde"><span className="sa-sp-nowrap">{s.talepNo}</span><small>{s.talepAdi}</small></span>,
    },
    // 4451 madde 8: kalem sayısı, fiyat alınan (fiyat girilen) kalem, seçilen, siparişte olan ve tedarikçi adları ayrı sütunlar.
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
    { anahtar: 'secilen', baslik: 'Seçilen', kirilmaz: true, csv: (s) => oran(s.secilen, s.kalem), hucre: (s) => (s.secilen === null ? '' : s.secilen ? oran(s.secilen, s.kalem) : '–') },
    { anahtar: 'sipariste', baslik: 'Siparişte', kirilmaz: true, csv: (s) => oran(s.sipariste, s.kalem), hucre: (s) => (s.sipariste ? oran(s.sipariste, s.kalem) : '–') },
    { anahtar: 'tedarikciler', baslik: 'Tedarikçiler', kes: true, csv: (s) => s.firmalar.map((f) => f.ad).join(', '), hucre: (s) => s.firmalar.map((f) => f.ad).join(', ') || '–' },
  ];
  const sutunlar = tumSutunlar;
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
      <Tablo kip="kayit" serit={(s) => DURUM_TONU[s.durum] ?? 'bilgi'} izgara={izgara.izgara} etiket="Teklifler" sutunlar={sutunlar} satirlar={gorunen} satirAnahtari={(s) => s.talepId}
        satirSec={(s) => { go('request', s.talepId, s.durum === 'eval' || s.durum === 'approval' ? 'compare' : 'quotes'); }}
        ayrinti={(s) => <FirmaCevaplari s={s} kilit={kilit} pdfAc={S.istekFormu ? (firmaId) => { belgeYaz({ talepId: s.talepId, firmaId }); } : null} />}
        siralama={siralama} siralamaDegistir={siralamaYaz}
        bosMesaj={hepsi.length === 0 ? 'Henüz teklif istenmiş talep yok.' : 'Bu süzgece uyan talep yok.'}
        arac={{
          arama: { deger: ara, degistir: araYaz, etiket: 'Tekliflerde ara', yerTutucu: 'RFQ no, talep, kalem ya da tedarikçi' },
          csv: { ad: 'teklifler', satirlar: gorunen },
          gorunum: { anahtar: 'satin-alma-teklifler', gruplar: GRUPLAR, varsayilanGrup: 'yok' },
          sag: (
            <>
              <Secim etiket="Durum" value={durum} onChange={(e) => { durumYaz(e.target.value as Durum); }}
                secenekler={DURUMLAR.map(([k, l, f]) => ({ deger: k, baslik: `${l} (${String(hepsi.filter(f).length)})` }))} />
              {izgara.araclar}
            </>
          ),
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
