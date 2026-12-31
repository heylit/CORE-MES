import { useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Teslim, TeslimKutusuCevabi } from '#paylasilan/sozlesme/stok.ts';
import type { MalzemeTakibiCevabi } from '#paylasilan/sozlesme/stok-malzeme-takibi.ts';
import { AramaKutusu, Dugme, DurumKutusu, Simge } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';
import { miktarMetni } from './gorunum.ts';
import { TESLIM_KUTUSU } from './is-malzeme-durumu.ts';
import { useKontrol } from './kontrol.tsx';
import { acikMi, bolunduMu, isMetniTam, miktarli, type Sizde, type Takip, type TakipParcasi } from './malzeme-takibi.ts';
import { hataMetni, korumaliPost, useStokKomutu } from './ortak.tsx';
import { teslimAlIsi } from './sepet-satirlari.tsx';
import { birakmaGeriAlinir } from './son-adim-yeri.ts';
import { SikSatir } from './SikSatir.tsx';
import { banaCikan } from './teslim-yeri.ts';

const TAKIP = [...TESLIM_KUTUSU, 'takip'] as const;
type TakipSatiri = MalzemeTakibiCevabi['satirlar'][number];
export const useTakip = (acik = true) => useQuery({ queryKey: TAKIP, queryFn: () => api.get<MalzemeTakibiCevabi>('/stok/teslim-kutusu/takip'), refetchInterval: 60_000, enabled: acik });
// Yalnız numarasını bilen listelerde isteğin yolu. Kişinin takibinde olmayan (kapsam dışı ya da eski) istekte null; liste kendi yazısını gösterir.
export function useIstekYolu(acik: boolean): (no: string | null | undefined) => Takip | null {
  const l = useTakip(acik);
  return (no) => (no == null ? null : l.data?.satirlar.find((t) => t.no === no) ?? null);
}
type Suzgec = 'hepsi' | 'istedim' | 'istasyon' | 'gonderdim' | 'aldim';
const SUZGEC: Record<Suzgec, { ad: string; uyar: (t: TakipSatiri) => boolean }> = {
  hepsi: { ad: 'Hepsi', uyar: () => true },
  istedim: { ad: 'İstediklerim', uyar: (t) => t.isteyen?.ben === true },
  istasyon: { ad: 'İstasyonuma', uyar: (t) => t.istasyonuma },
  gonderdim: { ad: 'Götürdüklerim', uyar: (t) => t.parcalar.some((p) => p.goturen?.ben === true) },
  aldim: { ad: 'Aldıklarım', uyar: (t) => t.parcalar.some((p) => p.alan?.ben === true && p.hal === 'alindi') },
};
const ILK = 20;
// Reddedilen gönderim gönderenin işi bitmeden "Biten"e düşmez: malzeme onun sepetine dönmüştür.
const geriDondu = (kutu: TeslimKutusuCevabi, t: TakipSatiri): boolean => !acikMi(t) && kutu.gonderdiklerim.some((g) => g.durum === 'red' && t.parcalar.at(-1)?.id === g.id);
export const takipteAcik = (kutu: TeslimKutusuCevabi) => (t: TakipSatiri): boolean => acikMi(t) || geriDondu(kutu, t);
interface TakipGecisi { sepet: () => void; gonder: () => void; gotur: () => void }
interface Bolum { anahtar: string; baslik: string; simge: SimgeAdi; siz: boolean; l: TakipSatiri[] }

export function TakipGorunumu({ kutu, depoda, istasyonId, gec }: { kutu: TeslimKutusuCevabi; depoda: boolean; istasyonId: number | null; gec: TakipGecisi }) {
  const l = useTakip();
  const [sekme, setSekme] = useState<'acik' | 'biten'>('acik');
  const [suz, setSuz] = useState<Suzgec>('hepsi');
  const [ara, setAra] = useState('');
  const [aramada, setAramada] = useState(false);
  const [kac, setKac] = useState(ILK);
  const hepsi = l.data?.satirlar ?? [], acikta = takipteAcik(kutu);
  const sekmede = hepsi.filter((t) => acikta(t) === (sekme === 'acik'));
  const duz = (m: string) => m.toLocaleLowerCase('tr');
  const uyar = (t: Takip) => duz([t.malzemeAd, t.no, isMetniTam(t), t.nereden, t.nereye, t.isteyen?.ad, ...t.parcalar.flatMap((p) => [p.lot, p.goturen?.ad, p.alan?.ad])].filter(Boolean).join(' ')).includes(duz(ara.trim()));
  const liste = sekmede.filter((t) => SUZGEC[suz].uyar(t) && uyar(t));

  const benden = new Set((kutu.bendenIstenenler ?? []).map((i) => i.no));
  // Sıradaki adım bakan kişideyse onun işi; değilse kart yalnız bilgidir.
  const neYap = (t: TakipSatiri): { is: NonNullable<Sizde>; gelen: Teslim[] } | null => {
    if (!acikMi(t)) return null;
    const gelen = kutu.gelenler.filter((g) => banaCikan(g, istasyonId) && t.parcalar.some((p) => p.id === g.id && p.hal === 'yolda'));
    if (gelen.length > 0) return { is: 'al', gelen };
    if (t.parcalar.some((p) => p.hal === 'sepette' && p.goturen?.ben === true)) return { is: 'gotur', gelen };
    return Number(t.bekleyen) > 0 && !t.stokYok && t.no !== null && (benden.has(t.no) || (depoda && t.depodan)) ? { is: 'hazirla', gelen } : null;
  };
  const eylemi = (t: TakipSatiri): ReactNode => {
    const n = neYap(t);
    if (n === null) {
      const birakilan = kutu.gonderdiklerim.find((g) => birakmaGeriAlinir(g, Date.now()) && t.parcalar.some((p) => p.id === g.id && p.hal === 'alindi'));
      return birakilan ? <GeriAl key={birakilan.id} t={birakilan} /> : null;
    }
    if (n.is === 'al') return <Al gelenler={n.gelen} t={t} />;
    if (n.is === 'gotur') return <Dugme tur="birincil" aria-label={`Götür: ${t.malzemeAd}`} onClick={depoda ? gec.gotur : gec.sepet}>Götür</Dugme>;
    const ad = depoda ? 'Sepete al' : 'Gönder';
    return <Dugme tur="birincil" aria-label={`${ad}: ${t.malzemeAd}`} onClick={depoda ? gec.gotur : gec.gonder}>{bolunduMu(t) ? `${miktarli(t, t.bekleyen)} ${depoda ? 'sepete al' : 'gönder'}` : ad}</Dugme>;
  };
  // Sınır yalnız bilgi olan bölümedir: bakanı bekleyen iş ne kadar eski olursa olsun ilk açılışta görünür.
  const acik = sekme === 'acik', sirada = acik ? liste.filter((t) => neYap(t) !== null) : [], donen = acik ? liste.filter((t) => geriDondu(kutu, t)) : [];
  const bilgi = liste.filter((t) => !sirada.includes(t) && !donen.includes(t));
  const bolumler: Bolum[] = sekme === 'biten' ? [{ anahtar: 'biten', baslik: '', simge: 'check', siz: false, l: bilgi }] : [
    { anahtar: 'donen', baslik: 'Size geri döndü', simge: 'back' as const, siz: true, l: donen },
    { anahtar: 'siz', baslik: 'Sıra sizde', simge: 'user' as const, siz: true, l: sirada },
    { anahtar: 'baska', baslik: 'Başkası bekleniyor', simge: 'clock' as const, siz: false, l: bilgi },
  ].filter((b) => b.l.length > 0);
  const sekmeDugmesi = (s: 'acik' | 'biten', ad: string) => <button type="button" role="tab" aria-selected={sekme === s} onClick={() => { setSekme(s); setKac(ILK); }}>{ad}</button>;
  const araDugmesi = <Dugme simge="search" aria-label="Aramayı aç" aria-expanded={aramada} onClick={() => { setAramada((a) => !a); setAra(''); }} />;
  const araKutusu = <AramaKutusu className="tc-mi-ara" etiket="Takipte ara" yerTutucu="Malzeme, iş, kişi ya da lot" deger={ara} degistir={setAra} />;
  const kimin = (
    <select aria-label="Kimin" value={suz} onChange={(o) => { setSuz(o.target.value as Suzgec); setKac(ILK); }}>
      {(Object.keys(SUZGEC) as Suzgec[]).map((s) => <option key={s} value={s}>{SUZGEC[s].ad}</option>)}
    </select>
  );
  const durum = l.isPending ? <DurumKutusu durum="yukleniyor" /> : l.isError ? <DurumKutusu durum="hata" mesaj={hataMetni(l.error)} yenile={() => { void l.refetch(); }} /> : null;
  return (
    <div className="tc-mty-takip" role="region" aria-label="Takip">
      <div className="tc-mty-arac" data-ara={aramada || ara !== '' ? '' : undefined}>
        <div className="tc-mty-sekmeler" role="tablist" aria-label="Takip">{sekmeDugmesi('acik', `Açık ${String(hepsi.filter(acikta).length)}`)}{sekmeDugmesi('biten', 'Biten')}</div>
        {kimin}{araDugmesi}{araKutusu}
      </div>
      {durum ?? (liste.length === 0 ? <DurumKutusu durum="bos" mesaj={ara !== '' ? `"${ara.trim()}" bulunamadı` : sekme === 'acik' ? 'Açık istek ya da yolda malzeme yok' : 'Biten kayıt yok'} />
        : bolumler.map((b) => (
          <section key={b.anahtar} aria-label={b.baslik || 'Biten'}>
            {b.baslik !== '' && <h3 className="tc-mty-bolum" data-siz={b.siz ? '' : undefined}><Simge ad={b.simge} boyut="k" />{b.baslik}<b>{b.l.length}</b></h3>}
            <ul className="tc-mty-liste">{(b.siz ? b.l : b.l.slice(0, kac)).map((t) => <SikSatir key={t.anahtar} t={t} sizde={neYap(t)?.is ?? null} eylem={eylemi(t)} icerik={geriCekler(t.parcalar)} />)}</ul>
          </section>
        )))}
      {bilgi.length > kac && <Dugme tur="ikincil" simge="down" onClick={() => setKac((n) => n + ILK)}>{bilgi.length - kac} tane daha</Dugme>}
      {l.data?.sinirda && <p className="tc-stok-not">En yeni 200 kayıt gösteriliyor.</p>}
      {sekme === 'biten' && <p className="tc-stok-not">İstekler son 30 gün, teslimler son 7 gün.</p>}
    </div>
  );
}
const geriCekler = (l: readonly TakipParcasi[]): ReactNode => { const c = l.filter((p) => p.hal === 'yolda' && p.goturen?.ben === true); return c.length === 0 ? null : c.map((p) => <GeriCek key={p.id} p={p} tek={c.length === 1} />); };

// Gelen, istenenden azsa kaçının alınacağı düğmede yazar.
function Al({ gelenler, t }: { gelenler: Teslim[]; t: Takip }) {
  const gelen = String(Math.round(gelenler.reduce((n, g) => n + Number(g.miktar), 0) * 1000) / 1000);
  const kontrol = useKontrol({ baslik: 'Teslim alıyor musunuz?', dugme: 'Teslim al', isler: gelenler.map((g) => teslimAlIsi(g, g.miktar)) });
  return <><Dugme tur="birincil" aria-label={`Teslim al: ${t.malzemeAd}, ${miktarli(t, gelen)}`} onClick={() => kontrol.sor()}>{t.istenen !== null && Number(gelen) < Number(t.istenen) ? `${miktarli(t, gelen)} al` : 'Teslim al'}</Dugme>{kontrol.pencere}</>;
}
// Yanlış yere bırakan, süre içinde kendi bıraktığını geri alır.
function GeriAl({ t }: { t: Teslim }) {
  const geriAl = useStokKomutu((g: { surum: number }) => korumaliPost(`/stok/teslimler/${String(t.id)}/geri-al`, g), `${t.no} geri alındı.`);
  return <Dugme tur="ikincil" simge="back" aria-label={`Geri al: ${t.malzemeAd ?? t.no}`} yukleniyor={geriAl.komut.isPending} onClick={() => geriAl.komut.mutate({ surum: t.surum })}>Geri al</Dugme>;
}
function GeriCek({ p, tek }: { p: TakipParcasi; tek: boolean }) {
  const istemci = useQueryClient();
  const iptal = useStokKomutu((g: { surum: number }) => api.post(`/stok/teslimler/${String(p.id)}/iptal-et`, g), 'Geri çekildi.', () => { void istemci.invalidateQueries({ queryKey: TESLIM_KUTUSU }); });
  return <div><Dugme tur="ikincil" simge="back" yukleniyor={iptal.komut.isPending} onClick={() => { if (p.surum !== null) iptal.komut.mutate({ surum: p.surum }); }}>{tek ? 'Geri çek' : `${miktarMetni(p.miktar)} geri çek`}</Dugme></div>;
}
