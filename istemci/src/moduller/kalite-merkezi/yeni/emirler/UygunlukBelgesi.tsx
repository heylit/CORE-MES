import { useState } from 'react';
import { sevkAdedi, uygunlukBeyani } from '#paylasilan/uygunluk-belgesi.ts';
import type { KmUygunlukCevabi, KmUygunlukIcerigi } from '#paylasilan/sozlesme/kalite-merkezi-belge-kaydi.ts';
import { IsaretKutusu, Rozet, Secim } from '../../../../ortak/arayuz/index.ts';
import { trd } from '../bicim.ts';
import { BelgePenceresi, EksikBandi } from './BelgePenceresi.tsx';

const secili = (f: KmUygunlukIcerigi, kalemId: number | null) => f.sevkler.find((s) => s.kalemId === kalemId) ?? (f.sevkler.length === 1 ? f.sevkler[0] : undefined);

// 4877 D4a: belge emrin bir sevkine çıkar; adet, irsaliye ve müşteri sevkin kaydındandır. Kişi sevki seçer ve beyanı onaylar.
export function UygunlukBelgesiPenceresi({ uretimEmriId, emirNo, cikarabilir, kapat }: { uretimEmriId: number; emirNo: string; cikarabilir: boolean; kapat: () => void }) {
  const [kalemId, kalemIdYaz] = useState<number | null>(null);
  const [beyan, beyanYaz] = useState(false);
  return (
    <BelgePenceresi<KmUygunlukCevabi>
      tur="uygunluk" ad="Belge" uretimEmriId={uretimEmriId} baslik={`Uygunluk belgesi · ${emirNo}`} cikarabilir={cikarabilir} kapat={kapat}
      hazir={({ icerik: f }) => ({ bos: null, engel: f.sevkler.length === 0 ? 'Bu emrin sevk kaydı yok; belge sevkiyat işi açılınca çıkar.' : null })}
      alanEngeli={({ icerik: f }) => (secili(f, kalemId) === undefined ? 'Belgenin çıkacağı sevki seçin.' : beyan ? null : 'Beyanı okuyup onaylayın.')}
      alanlarKirli={beyan || kalemId !== null} ekGovde={({ icerik: f }) => ({ kalemId: secili(f, kalemId)?.kalemId, beyan })} cikinca={() => { beyanYaz(false); kalemIdYaz(null); }}
      uyari={({ icerik: f }) => {
        const s = secili(f, kalemId);
        const eksikler = [...f.eksikler, ...(s === undefined ? [] : [s.irsaliyeNo === null ? 'Sevkin irsaliye numarası yok' : '', s.siparisNo === null ? 'Müşteri siparişi bağlı değil' : ''])].filter(Boolean);
        return eksikler.length > 0 && <EksikBandi baslik={`Belgede ${String(eksikler.length)} eksik var`} eksikler={eksikler} />;
      }}
      alanlar={({ icerik: f }) => (
        <>
          <Secim
            etiket="Sevk" required value={String(secili(f, kalemId)?.kalemId ?? '')} onChange={(o) => { kalemIdYaz(o.target.value === '' ? null : Number(o.target.value)); }}
            secenekler={[...(f.sevkler.length === 1 ? [] : [{ deger: '', baslik: 'Seçin' }]), ...f.sevkler.map((s) => ({ deger: String(s.kalemId), baslik: [trd(s.tarih), `${sevkAdedi(s)} adet`, s.irsaliyeNo].filter(Boolean).join(', ') }))]}
          />
          <section className="tc-km2-rapor-beyan">
            <h3 className="tc-km2-bolum">Beyan</h3>
            <ol>{uygunlukBeyani(f.sapmalar).map((b) => <li key={b}>{b}</li>)}</ol>
            <IsaretKutusu etiket="Beyanı okudum, onaylıyorum" checked={beyan} onChange={(o) => { beyanYaz(o.target.checked); }} />
          </section>
        </>
      )}
      ozet={({ icerik: f }) => {
        const s = secili(f, kalemId);
        return [
          ['Parça', `${f.parcaNo} ${f.parcaAd}`.trim()],
          ['Revizyon', f.revizyon ?? 'Yok'],
          ...(s === undefined ? [] : [['Müşteri', s.musteri ?? 'Yok'], ['Sipariş no', s.siparisNo ?? 'Yok'], ['İrsaliye no', s.irsaliyeNo ?? 'Yok'], ['Miktar', `${sevkAdedi(s)} adet`]] as const),
          ['Seri ya da lot no', f.lotlar.join(', ') || 'Yok'],
          ['Dayanak raporlar', f.raporlar.join(', ') || 'Yok'],
          ['Onaylı sapma', f.sapmalar.length === 0 ? 'Yok' : <Rozet key="s" ton="uyari">{f.sapmalar.length}</Rozet>],
        ];
      }}
      icerik={() => null}
    />
  );
}
