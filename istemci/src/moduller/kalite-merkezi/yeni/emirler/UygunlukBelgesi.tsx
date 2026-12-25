import { useState } from 'react';
import { sevkAdedi, uygunlukBeyani } from '#paylasilan/uygunluk-belgesi.ts';
import type { KmUygunlukCevabi, KmUygunlukIcerigi, KmUygunlukSevki } from '#paylasilan/sozlesme/kalite-merkezi-belge-kaydi.ts';
import { IsaretKutusu, Rozet, Secim, type Sutun } from '../../../../ortak/arayuz/index.ts';
import { trd } from '../bicim.ts';
import { BelgePenceresi, EksikBandi } from './BelgePenceresi.tsx';

const secili = (f: KmUygunlukIcerigi, kalemId: number | null) => f.sevkler.find((s) => s.kalemId === kalemId) ?? (f.sevkler.length === 1 ? f.sevkler[0] : undefined);

const sevkAdi = (s: KmUygunlukSevki): string => [trd(s.tarih), `${sevkAdedi(s)} adet`, s.irsaliyeNo].filter(Boolean).join(', ');
// Belge çıktığı andaki sevki basar; sevk sonra değiştiyse eldeki belge yanlıştır.
function sevkHucresi(basilan: KmUygunlukSevki | null, sevkler: readonly KmUygunlukSevki[]) {
  if (basilan === null) return '—';
  const simdi = sevkler.find((s) => s.kalemId === basilan.kalemId);
  const uyari = simdi === undefined ? 'Sevk iptal edildi' : sevkAdi(simdi) === sevkAdi(basilan) ? null : 'Sevk değişti, yeniden çıkarın';
  return <span>{sevkAdi(basilan)}{uyari !== null && <> <Rozet ton="uyari">{uyari}</Rozet></>}</span>;
}
const sevkSutunu = ({ icerik: f }: KmUygunlukCevabi): Sutun<KmUygunlukCevabi['belgeler'][number]>[] => [{ anahtar: 'sevk', baslik: 'Sevk', hucre: (b) => sevkHucresi(b.sevk, f.sevkler) }];
// Onay görülen sevke ve metne verilir; ikisinden biri değişince geçmez, kutu boşalır.
const beyanMetni = (f: KmUygunlukIcerigi, kalemId: number | null): string => JSON.stringify([secili(f, kalemId) ?? null, uygunlukBeyani(f.sapmalar)]);

// 4877 D4a: belge emrin bir sevkine çıkar; adet, irsaliye ve müşteri sevkin kaydındandır. Kişi sevki seçer ve beyanı onaylar.
export function UygunlukBelgesiPenceresi({ uretimEmriId, emirNo, cikarabilir, kapat }: { uretimEmriId: number; emirNo: string; cikarabilir: boolean; kapat: () => void }) {
  const [kalemId, kalemIdYaz] = useState<number | null>(null);
  const [onaylanan, onaylananYaz] = useState<string | null>(null);
  const beyanVar = (f: KmUygunlukIcerigi) => onaylanan === beyanMetni(f, kalemId);
  return (
    <BelgePenceresi<KmUygunlukCevabi>
      tur="uygunluk" ad="Belge" uretimEmriId={uretimEmriId} baslik={`Uygunluk belgesi · ${emirNo}`} cikarabilir={cikarabilir} kapat={kapat}
      hazir={({ icerik: f }) => ({ bos: null, engel: f.sevkler.length === 0 ? 'Bu emrin sevk kaydı yok; belge sevkiyat işi açılınca çıkar.' : null })}
      alanEngeli={({ icerik: f }) => (secili(f, kalemId) === undefined ? 'Belgenin çıkacağı sevki seçin.' : beyanVar(f) ? null : 'Beyanı okuyup onaylayın.')}
      alanlarKirli={onaylanan !== null || kalemId !== null} ekGovde={({ icerik: f }) => ({ kalemId: secili(f, kalemId)?.kalemId, beyan: beyanVar(f) })} belgeSutunlari={sevkSutunu}
      uyari={({ icerik: f }) => {
        const s = secili(f, kalemId);
        const eksikler = [...f.eksikler, ...(s === undefined ? [] : [s.irsaliyeNo === null ? 'Sevkin irsaliye numarası yok' : '', s.siparisNo === null ? 'Müşteri siparişi bağlı değil' : ''])].filter(Boolean);
        return eksikler.length > 0 && <EksikBandi baslik={`Belgede ${String(eksikler.length)} eksik var`} eksikler={eksikler} />;
      }}
      alanlar={({ icerik: f, belgeler }) => {
        const oncekiler = belgeler.filter((b) => b.sevk !== null && b.sevk.kalemId === secili(f, kalemId)?.kalemId).map((b) => b.no);
        return (
          <Secim
            etiket="Sevk" required ipucu={oncekiler.length === 0 ? undefined : `Bu sevkin belgesi çıkmış: ${oncekiler.join(', ')}. Yenisi ayrı numara alır.`} value={String(secili(f, kalemId)?.kalemId ?? '')} onChange={(o) => { kalemIdYaz(o.target.value === '' ? null : Number(o.target.value)); }}
            secenekler={[...(f.sevkler.length === 1 ? [] : [{ deger: '', baslik: 'Seçin' }]), ...f.sevkler.map((s) => ({ deger: String(s.kalemId), baslik: sevkAdi(s) }))]}
          />
        );
      }}
      onay={({ icerik: f }) => (
        <section className="tc-km2-rapor-beyan">
          <h3 className="tc-km2-bolum">Beyan</h3>
          <ol>{uygunlukBeyani(f.sapmalar).map((b) => <li key={b}>{b}</li>)}</ol>
          <IsaretKutusu etiket="Beyanı okudum, onaylıyorum" checked={beyanVar(f)} onChange={(o) => { onaylananYaz(o.target.checked ? beyanMetni(f, kalemId) : null); }} />
        </section>
      )}
      ozet={({ icerik: f }) => {
        const s = secili(f, kalemId);
        return [
          ['Parça', `${f.parcaNo} ${f.parcaAd}`.trim()],
          ['Revizyon', f.revizyon ?? 'Yok'],
          ...(s === undefined ? [] : [['Müşteri', s.musteri ?? 'Yok'], ['Sipariş no', s.siparisNo ?? 'Yok'], ['İrsaliye no', s.irsaliyeNo ?? 'Yok'], ['Miktar', `${sevkAdedi(s)} adet`]] as const),
          ['Emrin lotları', f.lotlar.join(', ') || 'Yok'],
          ['Dayanak raporlar', f.raporlar.join(', ') || 'Yok'],
          ['Onaylı sapma', f.sapmalar.length === 0 ? 'Yok' : <Rozet key="s" ton="uyari">{f.sapmalar.length}</Rozet>],
        ];
      }}
      icerik={() => null}
    />
  );
}
