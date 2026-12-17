import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { HareketCevabi, RafaYerlestirCevabi, RafaYerlestirGovdesi } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, DurumKutusu, Girdi, Pencere, Rozet, Secim } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { miktarGirdisi, miktarMetni } from './gorunum.ts';
import { useKonumSecenekleri } from './MalKabul.tsx';
import { hataMetni, korumaliPost, useStokKomutu } from './ortak.tsx';

// Sunucunun rafa yerleştirmede reddettiği hedef türleri (stok kurallar.ts RAFA_HEDEF_TURLERI dışı): kalıcı depo yeri olmayanlar.
const RAFA_DISI_KONUMLAR = ['kabul', 'uretim_cikisi', 'fason', 'istasyon', 'ara_alan', 'hurda', 'yolda', 'karantina', 'sevkiyat', 'kisi'];

// Pencere engelli satırı da açar (karar bekleyen, red): rozet her kalite durumunu kendi adıyla yazar, metinle çelişmez.
const KALITE: Record<RafaYerlestirCevabi['kaliteDurumu'], { etiket: string; ton: 'tamam' | 'uyari' | 'hata' }> = {
  serbest: { etiket: 'Serbest', ton: 'tamam' }, sartli: { etiket: 'Şartlı; rafta da şartlı kalır', ton: 'uyari' },
  karar_bekliyor: { etiket: 'Karar bekliyor', ton: 'uyari' }, red: { etiket: 'Red', ton: 'hata' },
};

// 4592 (kart a, madde 5): kabul alanındaki lotun bakiye satırı rafa taşınır. Göz önerisi (DEP-34) seçili gelir; kalite durumu
// korunur (şartlı lot rafta da şartlı), miktar kabul alanındakini aşamaz. Depo işleri satırı ve konum ayrıntısı aynı pencereyi açar.
export function RafaYerlestirPenceresi({ bakiyeId, kapat }: { bakiyeId: number; kapat: () => void }) {
  const konumlar = useKonumSecenekleri(RAFA_DISI_KONUMLAR);
  const b = useQuery({ queryKey: anahtarlar.ayrinti('rafa-yerlestir', bakiyeId), queryFn: () => api.get<RafaYerlestirCevabi>(`/stok/rafa-yerlestir/${bakiyeId}`) });
  const [hedef, setHedef] = useState('');
  const [miktar, setMiktar] = useState<string | null>(null);
  useEffect(() => { if (b.data?.oneri && !hedef) setHedef(String(b.data.oneri.konumId)); }, [b.data, hedef]);
  const { komut, onayPenceresi } = useStokKomutu((g: RafaYerlestirGovdesi) => korumaliPost<HareketCevabi>('/stok/rafa-yerlestir', g), 'Rafa yerleştirildi.', kapat);
  const d = b.data;
  const girilen = miktar ?? (d ? miktarMetni(d.miktar).replace(/\./g, '') : '');
  const baslik = d ? `Rafa yerleştir: ${d.malzemeAd ?? `Kart ${d.malzemeId}`}` : 'Rafa yerleştir';
  return (
    <Pencere acik kapat={kapat} baslik={baslik} tur="yan"
      alt={<Dugme tur="birincil" simge="pallet" disabled={!d || d.engel !== null || !hedef} yukleniyor={komut.isPending}
        onClick={() => komut.mutate({ bakiyeId, hedefKonumId: Number(hedef), miktar: miktarGirdisi(girilen) })}>Yerleştir</Dugme>}>
      {b.isError ? <DurumKutusu durum="hata" mesaj={hataMetni(b.error)} yenile={() => void b.refetch()} />
        : !d ? <DurumKutusu durum="yukleniyor" />
        : (
          <div className="tc-stok-form">
            <dl className="tc-stok-okunan-liste">
              <div><dt>Lot</dt><dd className="tc-stok-mono">{d.lotNo ?? '—'}</dd></div>
              <div><dt>Nereden</dt><dd className="tc-stok-mono">{d.konumKod}</dd></div>
              <div><dt>Kabulde</dt><dd>{miktarMetni(d.miktar)}{d.birim ? ` ${d.birim}` : ''}</dd></div>
              <div><dt>Kalite</dt><dd><Rozet ton={KALITE[d.kaliteDurumu].ton}>{KALITE[d.kaliteDurumu].etiket}</Rozet></dd></div>
            </dl>
            {d.engel !== null ? <p className="tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">{d.engel}</p> : <>
              <p className="tc-stok-bilgi">{d.oneri ? <>Önerilen göz: <strong className="tc-stok-mono">{d.oneri.kod}</strong> (malzemenin bulunduğu göz, yoksa kolay kattaki boş göz)</> : 'Göz önerisi için veri yetersiz; gözü elle seç.'}</p>
              <Secim etiket="Hedef göz" value={hedef} onChange={(e) => setHedef(e.target.value)} secenekler={konumlar} bosSecenek="Seçin" />
              <Girdi etiket="Miktar" inputMode="decimal" value={girilen} onChange={(e) => setMiktar(e.target.value)} />
            </>}
          </div>
        )}
      {onayPenceresi}
    </Pencere>
  );
}
