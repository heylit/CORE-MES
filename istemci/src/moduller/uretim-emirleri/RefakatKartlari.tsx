import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import type { KartKonumuTuru, KartOzetleriCevabi } from '#paylasilan/sozlesme/akis.ts';
import type { RefakatPartileriCevabi, RefakatPartisi } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, DurumKutusu, Rozet, Tablo, type RozetTonu, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { ondalik } from '../../ortak/veri/csv.ts';
import { useOturum } from '../../ortak/veri/oturum.ts';
import { anahtarlar } from './anahtarlar.ts';
import { zamanMetni } from './gorunum.ts';
import { stokOkur } from './refakat.ts';
import './uretim-emirleri.css';

// Refakat kartı stokundur (Soru 120 b, 122 a): depo lotu emre ayırınca doğar. Emir yalnız kartlarını gösterir ve basar (Soru 586);
// kart burada açılmaz. Liste stok okumasıdır; stok okuması olmayan bölümü görmez, sunucu da sorulmaz. Kart belgesi tek yerdedir:
// basım Etiket Merkezi'nin refakat şablonuyla, kartın kendi kaydından yapılır.
// Satır kartın ne taşıdığını ve nerede olduğunu tek bakışta söyler: malzeme, lot kimliği, verilen, yer ve rotadaki ilerleme. Kartın yeri Akış Süresi okumasıdır (sayfa.akis ya da akis.kart-oku);
// o yetki yoksa durum görünür. Stok sayfası olana satır kartı Stok › Refakat kartları'nda seçili açar.
export function RefakatKartlari({ emirId }: { emirId: number }) {
  if (!stokOkur(useOturum().data?.islemler ?? [])) return null;
  return <Liste emirId={emirId} />;
}

const basilir = (r: RefakatPartisi): boolean => r.durum === 'acik' && r.birlestigi === null && r.partiId !== null;

// Emrin kendi sayfasında emir no yinelenmez; kartın tam adı ipucunda ve CSV'dedir.
const kisaEtiket = (r: RefakatPartisi, etiket = r.etiket): string => (r.emirNo !== null && etiket.startsWith(`${r.emirNo}-`) ? etiket.slice(r.emirNo.length + 1) : etiket);

// `verilen` emre o mal kabul lotundan verilenin toplamıdır, kartın kendi payı değil: bölünen üretim lotunun her kartında aynı toplam
// yinelenir, kol kartında malzeme üst emre verildiğinden 0 kalır. Bu iki kartın miktarı yazılmaz, yalnız adedi. Üretim lotunun adı lot
// numarasıdır, öteki kartınki emir ve sıra (stok/kurallar/refakat.ts refakatEtiketi).
const miktariKendisinin = (r: RefakatPartisi): boolean =>
  r.partiId !== null && r.ust === null && r.etiket === `${r.emirNo ?? `Emir #${String(r.uretimEmriId)}`}-P${String(r.sira)}`;

function durumu(r: RefakatPartisi): { etiket: string; ton: RozetTonu } {
  if (r.durum === 'iptal') return { etiket: 'İptal', ton: 'pasif' };
  if (r.birlestigi !== null) return { etiket: `${kisaEtiket(r, r.birlestigi.etiket)} kartına birleşti`, ton: 'pasif' };
  if (r.partiId === null) return { etiket: 'Lot bekliyor', ton: 'uyari' };
  return { etiket: 'Açık', ton: 'tamam' };
}

// Stok › Refakat kartları'ndaki yer adlarıyla aynı (stok/refakat-akisi.ts KONUM); stok istemcisi bu modülü ithal ettiği için
// oradan alınamaz (modül döngüsü).
const YER: Record<KartKonumuTuru, { metin: string; ton: RozetTonu }> = {
  depoda: { metin: 'Stokta · depo', ton: 'bilgi' },
  yolda: { metin: 'Stokta · yolda', ton: 'bilgi' },
  bekliyor: { metin: 'Stokta · bekliyor', ton: 'uyari' },
  ayarda: { metin: 'Operasyonda · ayar', ton: 'tamam' },
  uretimde: { metin: 'Operasyonda', ton: 'tamam' },
  duraklatildi: { metin: 'Operasyonda · duraklatıldı', ton: 'uyari' },
  durdu: { metin: 'Operasyonda · durdu', ton: 'hata' },
  fasonda: { metin: 'Fasonda', ton: 'bilgi' },
  sevke_hazir: { metin: 'Sevke hazır', ton: 'bilgi' },
  sevk_edildi: { metin: 'Sevk edildi', ton: 'pasif' },
  kapandi: { metin: 'Kapandı', ton: 'pasif' },
};
type Ozet = KartOzetleriCevabi['kartlar'][number];
const OZET_SINIRI = 50;
// Lotun izlenebilirlik kimliği: yalnız kayıtlı olanlar yazılır.
const lotKimligi = (r: RefakatPartisi): string[] => [
  r.dokumNo === null ? null : `Döküm ${r.dokumNo}`, r.sertifikaNo === null ? null : `Sertifika ${r.sertifikaNo}`,
  r.tedarikciPartiNo === null ? null : `Tedarikçi partisi ${r.tedarikciPartiNo}`,
].filter((x) => x !== null);
const rotaMetni = (o: Ozet | undefined): { adim: string; sirada: string | null } | null => {
  if (o === undefined || o.rota.length === 0) return null;
  const sirada = o.rota.find((x) => x.durum === 'sirada');
  return { adim: `${String(o.rota.filter((x) => x.durum === 'gecti').length)} / ${String(o.rota.length)} adım`, sirada: sirada === undefined ? null : `Sırada OP${String(sirada.opNo)}` };
};
const yerMetni = (o: Ozet): string => (o.konum.opNo === null ? YER[o.konum.durum].metin : `OP${String(o.konum.opNo)} · ${YER[o.konum.durum].metin}`);

function Liste({ emirId }: { emirId: number }) {
  const yonlendir = useNavigate();
  const islemler = useOturum().data?.islemler ?? [];
  const etiketMerkezi = islemler.includes('sayfa.etiket-merkezi');
  const stokSayfasi = islemler.includes('sayfa.stok');
  const akisOkur = islemler.includes('sayfa.akis') || islemler.includes('akis.kart-oku');
  const l = useQuery({
    queryKey: anahtarlar.refakatKartlari(emirId),
    queryFn: () => api.get<RefakatPartileriCevabi>(`/stok/uretim-emirleri/${emirId}/refakat-partileri`),
  });
  // Akış özeti bir istekte en çok OZET_SINIRI kart alır (sunucuda KART_OZETI_SINIRI); aşan kartlar durumla görünür.
  const idler = (l.data?.partiler ?? []).filter((r) => r.durum === 'acik' && r.birlestigi === null && r.partiId !== null).map((r) => r.id).slice(0, OZET_SINIRI);
  const o = useQuery({
    queryKey: [...anahtarlar.refakatKartlari(emirId), 'yer', idler],
    enabled: akisOkur && idler.length > 0,
    queryFn: () => api.get<KartOzetleriCevabi>(`/akis/refakat-kartlari?idler=${idler.join(',')}`),
  });
  const yerler = new Map((o.data?.kartlar ?? []).map((k) => [k.id, k]));
  const sutunlar: Sutun<RefakatPartisi>[] = [
    {
      anahtar: 'kart', baslik: 'Kart', kirilmaz: true, sabit: 'sol', kartta: true, csv: (r) => r.etiket,
      hucre: (r) => (
        <span className="tc-emir-yigin">
          <b className="tc-emir-kod tc-emir-fis-kod" title={r.etiket}>{kisaEtiket(r)}</b>
          <span className="tc-emir-alt-satir">{r.ust === null ? `Açılış ${zamanMetni(r.kayitZamani) ?? ''}` : 'Kol kartı, üstü'}</span>
          {r.ust !== null && <span className="tc-emir-alt-satir">{kisaEtiket(r, r.ust.etiket)}</span>}
        </span>
      ),
    },
    {
      anahtar: 'simdi', kartta: true, baslik: 'Şimdi', kartTamSatir: true, csv: (r) => { const y = yerler.get(r.id); return y ? yerMetni(y) : durumu(r).etiket; },
      hucre: (r) => {
        const y = yerler.get(r.id);
        if (y) {
          return (
            <span className="tc-emir-yigin">
              <Rozet ton={YER[y.konum.durum].ton}>{yerMetni(y)}</Rozet>
              <span className="tc-emir-alt-satir">{[y.konum.yer, zamanMetni(y.konum.beri)].filter((x) => x != null).join(' · ')}</span>
              {y.sonAn?.kim != null && <span className="tc-emir-alt-satir">{y.sonAn.kim}</span>}
            </span>
          );
        }
        const d = durumu(r);
        return <Rozet ton={d.ton}>{d.etiket}</Rozet>;
      },
    },
    {
      anahtar: 'malzeme', kartta: true, baslik: 'Malzeme', kartTamSatir: true, csv: (r) => `${r.malzemeKod ?? ''} ${r.malzemeAd ?? ''}`.trim(),
      hucre: (r) => <span className="tc-emir-yigin"><span className="tc-emir-kod tc-emir-fis-kod">{r.malzemeKod ?? '—'}</span><span className="tc-emir-alt-satir">{r.malzemeAd ?? ''}</span></span>,
    },
    {
      anahtar: 'lot', kartta: true, baslik: 'Lot', kartTamSatir: true, csv: (r) => [r.lotNo, ...lotKimligi(r)].filter((x) => x !== null).join(' · '),
      hucre: (r) => (
        <span className="tc-emir-yigin">
          <span className="tc-emir-kod tc-emir-fis-kod">{r.lotNo ?? '—'}</span>
          {lotKimligi(r).map((x) => <span key={x} className="tc-emir-alt-satir">{x}</span>)}
        </span>
      ),
    },
    {
      // Lotu bağlanmamış karta malzeme verilmemiştir; sunucunun 0'ı ölçü gibi yazılmaz.
      anahtar: 'verilen', kartta: true, baslik: 'Verilen', hizala: 'sag', kirilmaz: true, csv: (r) => (miktariKendisinin(r) ? ondalik(r.verilen) : null),
      hucre: (r) => {
        const kendisinin = miktariKendisinin(r);
        const adet = r.adet === null ? '—' : `${String(r.adet)} parça`;
        return (
          <span className="tc-emir-yigin tc-refakat-verilen" data-gecti={r.birlestigi === null ? undefined : ''}>
            <span>{kendisinin ? `${Number(r.verilen).toLocaleString('tr-TR', { maximumFractionDigits: 3 })} ${r.birim ?? ''}` : adet}</span>
            {kendisinin && r.adet !== null && <span className="tc-emir-alt-satir">{adet}</span>}
          </span>
        );
      },
    },
    {
      anahtar: 'rota', kartta: true, baslik: 'Rota', kirilmaz: true, bossaGizle: true, csv: (r) => rotaMetni(yerler.get(r.id))?.adim ?? null,
      hucre: (r) => { const m = rotaMetni(yerler.get(r.id)); return m && <span className="tc-emir-yigin"><span>{m.adim}</span>{m.sirada !== null && <span className="tc-emir-alt-satir">{m.sirada}</span>}</span>; },
    },
    ...(etiketMerkezi ? [{
      anahtar: 'eylem', baslik: '', eylem: true, sabit: 'sag' as const, csv: false as const, hucre: (r: RefakatPartisi) => basilir(r) && (
        <Dugme simge="printer" aria-label={`${r.etiket}: Etiket Merkezi'nde bas`} title="Etiket Merkezi'nde bas"
          onClick={(e) => { e.stopPropagation(); void yonlendir(`/etiket-merkezi?tur=refakat-partisi&id=${String(r.id)}`); }} />
      ),
    }] : []),
  ];
  // Kartı olmayan emirde bölüm tek satırdır: başlamamış emirde boş tablo alttaki bölümleri aşağı itmesin.
  if (l.isSuccess && l.data.partiler.length === 0) {
    return (
      <section className="tc-emir-bolum-adim" aria-label="Malzeme refakat kartları">
        <p className="tc-emir-not">Malzeme refakat kartı yok · lot emre ayrılınca depoda açılır.</p>
      </section>
    );
  }
  return (
    <section className="tc-emir-bolum-adim" aria-label="Malzeme refakat kartları">
      <h3 className="tc-emir-bolum">Malzeme refakat kartları</h3>
      {l.isPending && <DurumKutusu durum="yukleniyor" />}
      {l.isError && <p className="tc-emir-not">{hataIletisi(l.error, 'Malzeme refakat kartları okunamadı.')}</p>}
      {l.isSuccess && (
        <Tablo etiket="Malzeme refakat kartları" kip="kayit" sikisik sutunlar={sutunlar} satirlar={l.data.partiler} satirAnahtari={(r) => r.id}
          satirSec={stokSayfasi ? (r) => { void yonlendir(`/stok/refakat-kartlari?kart=${String(r.id)}`); } : undefined} />
      )}
    </section>
  );
}
