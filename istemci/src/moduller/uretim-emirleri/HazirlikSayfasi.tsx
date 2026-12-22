import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type { AdimMatrisiCevabi } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import { Dugme, DurumKutusu, Kart, Secim } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { EmreOzelSablon } from './EmreOzelSablon.tsx';
import { HazirlikSablonu } from './HazirlikSablonu.tsx';
import { IsHazirligi } from './IsHazirligi.tsx';
import './hazirlik-sayfasi.css';

// 4627, 4711: Hazırlık listesi (sıradaki işler) ve hazırlık şablonu tek sayfada (Üretim Emirleri › Hazırlık listesi). Liste açılır; şablon
// düğmeyle gelir ve adreste durur (`?sekme=sablon`) ki bağlantı aynı görünümü açsın.
export function HazirlikSayfasi() {
  const [adres, adresYaz] = useSearchParams();
  const sablonMu = adres.get('sekme') === 'sablon';
  const ara = adres.get('tur') ?? '';
  const gec = (sablon: boolean) => {
    adresYaz((a) => { const y = new URLSearchParams(a); y.delete('tur'); if (sablon) y.set('sekme', 'sablon'); else y.delete('sekme'); return y; });
  };
  if (!sablonMu) return <IsHazirligi sablonAc={() => { gec(true); }} />;
  return (
    <div className="tc-hz-kok">
      <Dugme simge="back" className="tc-hz-don" onClick={() => { gec(false); }}>Listeye dön</Dugme>
      <HazirlikSablonu key={ara} ilkArama={ara} />
      <OzelFarklar />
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
