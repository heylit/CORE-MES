import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { AdimMatrisiCevabi, HazirlikSablonuCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { DurumKutusu, FiltreCipleri, Kart, Secim, Sekmeler, type FiltreCipi, type Sekme } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { EmreOzelSablon } from './EmreOzelSablon.tsx';
import { HazirlikListesi } from './HazirlikListesi.tsx';
import { HazirlikSablonu } from './HazirlikSablonu.tsx';
import { gorunumOku, type ListeGorunumu } from './hazirlik-listesi.ts';
import './hazirlik-listesi.css';

// 4627: Hazırlık listesi ve hazırlık şablonu tek sayfada (Üretim Emirleri › Hazırlık listesi). Liste: açık adımların maddeleri, emre ya da
// operasyon türüne göre gruplu. Şablon: tür başına gerekli maddeler (3688) ve şablondan ayrılan emirler. Sekme ve görünüm adreste durur
// (`?sekme=sablon`, `?gore=operasyon`) ki bağlantı aynı görünümü açsın. Yeni uç ve yetki yoktur; okuma ve yazma bugünkü uçlarladır.
type SayfaSekmesi = 'liste' | 'sablon';
const SEKMELER: readonly Sekme<SayfaSekmesi>[] = [
  { anahtar: 'liste', baslik: 'Liste', simge: 'check' },
  { anahtar: 'sablon', baslik: 'Şablon', simge: 'gear' },
];
const GORE: readonly FiltreCipi<ListeGorunumu>[] = [
  { deger: 'emir', baslik: 'Emre göre', simge: 'list' },
  { deger: 'operasyon', baslik: 'Operasyona göre', simge: 'grid' },
];
const sablonAnahtari = ['uretim-emirleri', 'hazirlik-sablonu'] as const;

export function HazirlikSayfasi() {
  const [adres, adresYaz] = useSearchParams();
  const sekme: SayfaSekmesi = adres.get('sekme') === 'sablon' ? 'sablon' : 'liste';
  const gore = gorunumOku(adres.get('gore'));
  const ara = adres.get('tur') ?? '';
  const degistir = (yap: (y: URLSearchParams) => void) => { adresYaz((a) => { const y = new URLSearchParams(a); yap(y); return y; }, { replace: true }); };
  const sablon = useQuery({ queryKey: sablonAnahtari, queryFn: () => api.get<HazirlikSablonuCevabi>('/hazirlik-sablonu') });
  const turler = useMemo(() => (sablon.data?.turler ?? []).map((t) => ({ operasyonTipiId: t.operasyonTipiId, ad: t.ad })), [sablon.data]);
  const sablonAc = (tipId: number | null) => {
    const ad = turler.find((t) => t.operasyonTipiId === tipId)?.ad ?? '';
    degistir((y) => { y.set('sekme', 'sablon'); if (tipId === null) y.delete('tur'); else y.set('tur', ad); });
  };
  return (
    <div className="tc-hz-kok">
      <Sekmeler etiket="Hazırlık" sekmeler={SEKMELER} secili={sekme}
        sec={(s) => { degistir((y) => { y.delete('tur'); if (s === 'liste') y.delete('sekme'); else y.set('sekme', s); }); }} />
      {sekme === 'liste'
        ? (
          <HazirlikListesi gore={gore} turler={turler} sablonAc={sablonAc}
            arac={<FiltreCipleri etiket="Gruplama" secenekler={GORE} secili={gore} sec={(g) => { degistir((y) => { if (g === 'emir') y.delete('gore'); else y.set('gore', g); }); }} />} />
        )
        : (
          <>
            <HazirlikSablonu key={ara} ilkArama={ara} />
            <OzelFarklar />
          </>
        )}
    </div>
  );
}

// Şablondan ayrılan açık emirler: OP'ye özel farkı ya da elle eklenen maddesi olan adımlar (matristeki "şablondan N fark" ile aynı sayı).
// Emre özel fark seçilen emirde açılıp yazılır (bugünkü uç ve yetki); OP'ye özel fark adımın hücresindedir, satırdaki emir bağlantısıyla gidilir.
function OzelFarklar() {
  const veri = useQuery({ queryKey: anahtarlar.adimMatrisi(false), queryFn: () => api.get<AdimMatrisiCevabi>('/adimli-emirler/adim-matrisi') });
  const [secili, seciliYaz] = useState<number | null>(null);
  const baslik = "Emre ve OP'ye özel farklar";
  if (veri.isPending) return <Kart baslik={baslik} simge="list"><DurumKutusu durum="yukleniyor" /></Kart>;
  if (veri.isError) return <Kart baslik={baslik} simge="list"><DurumKutusu durum="hata" mesaj={hataIletisi(veri.error, 'Emirler alınamadı.')} yenile={() => { void veri.refetch(); }} /></Kart>;
  const emirler = veri.data.emirler.map((e) => ({ e, oplar: e.adimlar.filter((a) => a.sablondanFark > 0) }));
  const farkli = emirler.filter((x) => x.oplar.length > 0);
  const emir = secili ?? farkli[0]?.e.emirId ?? null;
  return (
    <Kart baslik={baslik} simge="list">
      <p className="tc-hs-not">Şablon operasyon türünün varsayılanıdır; tek emirde ya da tek OP'de ayrılabilir. Ayrılan OP'ler aşağıda; emre özel farkı emri seçip yazın.</p>
      {farkli.length === 0 ? <p className="tc-hs-not">Bütün açık OP'ler şablonu aynen izliyor.</p> : (
        <ul className="tc-hz-farklar" aria-label="Şablondan ayrılan OP'ler">
          {farkli.map(({ e, oplar }) => (
            <li key={e.emirId} className="tc-hz-fark-bas">
              <Link to={`/uretim-emirleri/${String(e.emirId)}`}>{e.emirNo}</Link>
              <span>{e.urun.ad}</span>
              <span className="tc-hz-fark-op">{oplar.map((a) => `OP ${String(a.opNo)} ${a.ad}: ${String(a.sablondanFark)} fark`).join(' · ')}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="tc-hz-emir-sec">
        <Secim etiket="Emir" value={emir === null ? '' : String(emir)} bosSecenek="Emir seçin" onChange={(o) => { seciliYaz(Number(o.target.value) || null); }}
          secenekler={veri.data.emirler.map((e) => ({ deger: String(e.emirId), baslik: `${e.emirNo} · ${e.urun.kod}` }))} />
      </div>
      {emir !== null && <EmreOzelSablon key={emir} emirId={emir} />}
    </Kart>
  );
}
