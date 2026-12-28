import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { HareketCevabi, RafaYerlestirCevabi, RafaYerlestirGovdesi } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, DurumKutusu, Girdi, Pencere, Rozet } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { miktarGirdisi, miktarMetni } from './gorunum.ts';
import { KonumSecici, RAFA_DISI_KONUMLAR, type KonumSecimi } from './KonumSecici.tsx';
import { hataMetni, korumaliPost, useStokKomutu } from './ortak.tsx';

// Pencere engelli satırı da açar (karar bekleyen, red): rozet her kalite durumunu kendi adıyla yazar, metinle çelişmez.
const KALITE: Record<RafaYerlestirCevabi['kaliteDurumu'], { etiket: string; ton: 'tamam' | 'uyari' | 'hata' }> = {
  serbest: { etiket: 'Serbest', ton: 'tamam' }, sartli: { etiket: 'Şartlı; rafta da şartlı kalır', ton: 'uyari' },
  karar_bekliyor: { etiket: 'Karar bekliyor', ton: 'uyari' }, red: { etiket: 'Red', ton: 'hata' },
};

// 4682 b: hedef raf depocuyu bağlamaz; rafın durumu değiştiyse ya da belirsizse nedeni yazar.
function HedefNotu({ hedef }: { hedef: NonNullable<RafaYerlestirCevabi['hedef']> }) {
  const kod = <strong className="tc-stok-mono">{hedef.kod}</strong>;
  if (!hedef.uygun) return <p className="tc-stok-bilgi tc-stok-bilgi-uyari"><span>Mal kabulde seçilen {kod} artık kullanılamıyor.</span></p>;
  return (
    <>
      <p className="tc-stok-bilgi"><span>Mal kabulde seçilen hedef raf: {kod}. Başka göz de seçebilirsiniz.</span></p>
      {hedef.baskaMalzemeVar && <p className="tc-stok-bilgi tc-stok-bilgi-uyari"><span>{kod} gözünde başka malzeme var.</span></p>}
      {hedef.farkliHedefVar && <p className="tc-stok-bilgi tc-stok-bilgi-uyari">Bu lot iki mal kabulde farklı hedefle geldi; en son seçilen gösteriliyor.</p>}
    </>
  );
}

// 4592 (kart a, madde 5): kabul alanındaki lotun bakiye satırı rafa taşınır. Mal kabulde seçilen hedef raf (4682 b), yoksa göz önerisi (DEP-34) seçili gelir; kalite durumu
// korunur (şartlı lot rafta da şartlı), miktar kabul alanındakini aşamaz. Depo işleri satırı ve konum ayrıntısı aynı pencereyi açar.
// uretimeVer verilirse (4682) serbest lotta rafa koymadan üretime verme yolu da durur.
export function RafaYerlestirPenceresi({ bakiyeId, kapat, uretimeVer }: { bakiyeId: number; kapat: () => void; uretimeVer?: (() => void) | undefined }) {
  const b = useQuery({ queryKey: anahtarlar.ayrinti('rafa-yerlestir', bakiyeId), queryFn: () => api.get<RafaYerlestirCevabi>(`/stok/rafa-yerlestir/${bakiyeId}`) });
  // undefined: depocu alana dokunmadı, öneri geçerli; null: öneriyi sildi ve henüz seçmedi.
  const [secilen, setSecilen] = useState<KonumSecimi | null | undefined>(undefined);
  const [miktar, setMiktar] = useState<string | null>(null);
  const { komut, onayPenceresi } = useStokKomutu((g: RafaYerlestirGovdesi) => korumaliPost<HareketCevabi>('/stok/rafa-yerlestir', g), 'Rafa yerleştirildi.', kapat);
  const d = b.data;
  const hazir = d?.hedef?.uygun === true ? d.hedef : d?.oneri ?? null;
  const hedef = secilen !== undefined ? secilen : hazir ? { id: hazir.konumId, etiket: hazir.kod } : null;
  const girilen = miktar ?? (d ? miktarMetni(d.miktar).replace(/\./g, '') : '');
  const baslik = d ? `Rafa yerleştir: ${d.malzemeAd ?? `Kart ${d.malzemeId}`}` : 'Rafa yerleştir';
  return (
    <Pencere acik kapat={kapat} baslik={baslik} tur="yan"
      alt={<>{d?.uretimeVerilir === true && uretimeVer && <Dugme simge="box" onClick={uretimeVer}>Üretime ver</Dugme>}
        <Dugme tur="birincil" simge="pallet" disabled={!d || d.engel !== null || !hedef} yukleniyor={komut.isPending}
        onClick={() => { if (hedef) komut.mutate({ bakiyeId, hedefKonumId: hedef.id, miktar: miktarGirdisi(girilen) }); }}>Yerleştir</Dugme></>}>
      {b.isError ? <DurumKutusu durum="hata" mesaj={hataMetni(b.error)} yenile={() => void b.refetch()} />
        : !d ? <DurumKutusu durum="yukleniyor" />
        : (
          <div className="tc-stok-form">
            <dl className="tc-stok-okunan-liste">
              <div><dt>Lot</dt><dd className="tc-stok-mono">{d.lotNo ?? '—'}</dd></div>
              <div><dt>Nereden</dt><dd className={d.birakanIstasyon === undefined ? 'tc-stok-mono' : undefined}>{d.birakanIstasyon ?? d.konumKod}</dd></div>
              <div><dt>{d.birakanIstasyon === undefined ? 'Kabulde' : 'Miktar'}</dt><dd>{miktarMetni(d.miktar)}{d.birim ? ` ${d.birim}` : ''}</dd></div>
              <div><dt>Kalite</dt><dd><Rozet ton={KALITE[d.kaliteDurumu].ton}>{KALITE[d.kaliteDurumu].etiket}</Rozet></dd></div>
            </dl>
            {d.engel !== null ? <p className="tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">{d.engel}</p> : <>
              {d.hedef && <HedefNotu hedef={d.hedef} />}
              {d.hedef?.uygun !== true && <p className="tc-stok-bilgi">{d.oneri ? <>Önerilen göz: <strong className="tc-stok-mono">{d.oneri.kod}</strong> (malzemenin bulunduğu göz, yoksa kolay kattaki boş göz)</> : 'Göz önerisi için veri yetersiz; gözü elle seç.'}</p>}
              <div className="tc-stok-pencere-secici"><KonumSecici etiket="Hedef göz" deger={hedef} degistir={setSecilen} zorunlu disarida={RAFA_DISI_KONUMLAR} /></div>
              <Girdi etiket="Miktar" inputMode="decimal" value={girilen} onChange={(e) => setMiktar(e.target.value)} />
            </>}
          </div>
        )}
      {onayPenceresi}
    </Pencere>
  );
}
