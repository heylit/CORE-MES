import { Suspense, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AsimOnayi, GozOnerisiCevabi, KodCozCevabi, MalKabulCevabi, MalzemeOzetiCevabi, MiktarOnayi } from '#paylasilan/sozlesme/stok.ts';
import { Dugme, DurumKutusu, KodOkuyucu, Pencere, useOkutmaGecmisi } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { MalzemeKesiti } from '../malzemeler/disari.ts';
import { anahtarlar } from './anahtarlar.ts';
import { BelirsizMiktarHatasi, belirsizMiktarVar } from './gorunum.ts';
import { HizliMalKabul, kabulGovdesi, kopyaSayisi, type BekleyenGiris } from './HizliMalKabul.tsx';
import { EtiketMerkeziDugmesi } from './Etiketler.tsx';
import { KabulAsimiPenceresi, kabulAsimiBilgisi } from '../../ortak/arayuz/KabulAsimi.tsx';
import { OlagandisiMiktarPenceresi, olagandisiMiktarBilgisi } from './OlagandisiMiktar.tsx';
import { useStokKodCoz } from './OkutmaSonucu.tsx';
import { hataMetni, KabulUyarilari, korumaliPost } from './ortak.tsx';

// Teslim al altındaki Mal kabul (soru 89, stok.giris): okutulan malzeme eski Okut sayfasındaki hızlı kabulle alınır. Raf okutulmazsa
// mal kabul alanına girer; "Rafı okut" girişi bekletir, okutulan ya da önerilen göze yazar. 3584 a: terminal kabulü `kabulEdildi` ile
// alır ve lot etiketini kendi yuvasından basar; o zaman panel kendi "Etiket bas"ını göstermez.
export interface YazilanKabul { belgeId: number; belgeNo: string; uyarilar: readonly string[] }
// 3584: kod yerine malzemeId verilirse (terminalde seçili sipariş satırı) okutma gerekmez; kart özeti kimlikle okunur, satır seçili gelir.
export function PanelMalKabul({ kod, kabulEdildi, satir }: { kod: string; kabulEdildi?: (k: YazilanKabul) => void; satir?: { malzemeId: number; siparisSatirId: number } }) {
  const stok = useKabulMalzemesi(kod, satir?.malzemeId ?? null);
  const [bekleyen, setBekleyen] = useState<BekleyenGiris | null>(null);
  const [son, sonYaz] = useState<{ belgeId: number; kopya: number; metin: string; uyarilar: readonly string[] } | null>(null);
  const setSon = (k: YazilanKabul & { kopya: number; metin: string }) => {
    if (kabulEdildi) { kabulEdildi({ belgeId: k.belgeId, belgeNo: k.belgeNo, uyarilar: k.uyarilar }); return; }
    sonYaz(k);
  };
  return (
    <>
      <h3 className="tc-stok-teslim-baslik">Mal kabul</h3>
      {son && (
        <p className="tc-stok-bilgi" role="status"><span>{son.metin}</span>
          <EtiketMerkeziDugmesi tur="mal-kabul" idler={[son.belgeId]}>Etiket bas</EtiketMerkeziDugmesi>
        </p>
      )}
      {son && <KabulUyarilari uyarilar={son.uyarilar} />}
      {stok.isPending ? <DurumKutusu durum="yukleniyor" />
        : stok.isError ? <DurumKutusu durum="hata" mesaj={hataMetni(stok.error)} yenile={() => { void stok.refetch(); }} />
        : stok.data?.tur !== 'malzeme' ? <p className="tc-stok-not">Mal kabul için malzemenin kodunu okutun; lot etiketi stoktaki partiyi gösterir.</p>
        : (
          <>
            {/* Kabul eden gelen malı kartın ölçüsüyle karşılaştırır; kesit yalnız hammaddede ve ölçü tamken gelir. */}
            {stok.data.kesit && <Suspense fallback={null}><MalzemeKesiti form={stok.data.kesit.form} olcu={stok.data.kesit.olcu} kod={stok.data.ozet.kod} /></Suspense>}
            <Kabul ozet={stok.data.ozet} {...(satir ? { siparisSatirId: satir.siparisSatirId } : {})} bekleyenAc={setBekleyen} bitti={(belgeId, kopya, metin, belgeNo, uyarilar) => setSon({ belgeId, belgeNo, kopya, metin, uyarilar })} />
          </>
        )}
      {bekleyen && <RafOkut b={bekleyen} kapat={() => setBekleyen(null)} bitti={(belgeId, belgeNo, metin, uyarilar) => { setBekleyen(null); setSon({ belgeId, belgeNo, kopya: kopyaSayisi(bekleyen.ambalajSayisi), metin, uyarilar }); }} />}
    </>
  );
}

function Kabul({ ozet, siparisSatirId, bekleyenAc, bitti }: { ozet: Extract<KodCozCevabi, { tur: 'malzeme' }>['ozet']; siparisSatirId?: number; bekleyenAc: (b: BekleyenGiris) => void; bitti: (belgeId: number, kopya: number, metin: string, belgeNo: string, uyarilar: readonly string[]) => void }) {
  return <HizliMalKabul key={ozet.id} malzeme={ozet} konumId={null} {...(siparisSatirId === undefined ? {} : { siparisSatirId })} bekleyenAc={bekleyenAc} bitti={(belgeId, kopya, belgeNo, uyarilar) => bitti(belgeId, kopya, `${ozet.ad ?? ozet.kod} teslim alındı.`, belgeNo, uyarilar)} />;
}

// Okutulan kodun çözümü ya da (malzemeId verildiyse) kart özeti; ikisi de panelin okuduğu biçimdedir (tur, ozet, kesit).
type KabulMalzemesi = { tur: 'malzeme'; ozet: Extract<KodCozCevabi, { tur: 'malzeme' }>['ozet']; kesit: Extract<KodCozCevabi, { tur: 'malzeme' }>['kesit'] } | { tur: 'baska' };
function useKabulMalzemesi(kod: string, malzemeId: number | null): { isPending: boolean; isError: boolean; error: unknown; refetch: () => unknown; data: KabulMalzemesi | undefined } {
  const okut = useStokKodCoz(malzemeId === null ? kod : null);
  const ozet = useQuery({
    queryKey: anahtarlar.malzemeOzeti(malzemeId ?? 0),
    queryFn: () => api.get<MalzemeOzetiCevabi>(`/stok/malzemeler/${String(malzemeId)}/ozet`),
    enabled: malzemeId !== null, retry: false,
  });
  if (malzemeId !== null) return { isPending: ozet.isPending, isError: ozet.isError, error: ozet.error, refetch: ozet.refetch, data: ozet.data ? { tur: 'malzeme', ozet: ozet.data.ozet, kesit: null } : undefined };
  const d = okut.data;
  return { isPending: okut.isPending, isError: okut.isError, error: okut.error, refetch: okut.refetch, data: d === undefined ? undefined : d.tur === 'malzeme' ? { tur: 'malzeme', ozet: d.ozet, kesit: d.kesit } : { tur: 'baska' } };
}

function RafOkut({ b, kapat, bitti }: { b: BekleyenGiris; kapat: () => void; bitti: (belgeId: number, belgeNo: string, metin: string, uyarilar: readonly string[]) => void }) {
  const istemci = useQueryClient();
  const [ileti, setIleti] = useState<string | null>(null);
  const oneri = useQuery({ queryKey: [...anahtarlar.hepsi, 'goz-onerisi', b.malzemeId], queryFn: () => api.get<GozOnerisiCevabi>(`/stok/malzemeler/${b.malzemeId}/goz-onerisi`) });
  const yaz = useMutation({
    mutationFn: ({ konumId, ...onaylar }: { konumId: number; asimOnayi?: AsimOnayi[]; miktarOnayi?: MiktarOnayi[] }) => {
      const govde = { ...kabulGovdesi(b, konumId), ...onaylar };
      return belirsizMiktarVar(govde) ? Promise.reject(new BelirsizMiktarHatasi()) : korumaliPost<MalKabulCevabi>('/stok/mal-kabul', govde);
    },
    onSuccess: (c) => { void istemci.invalidateQueries({ queryKey: anahtarlar.hepsi }); bitti(c.belge.id, c.belge.no, `${b.ad} × ${b.miktar} ${c.uyarilar?.length ? 'teslim alındı' : 'rafa girdi'} (${c.belge.no}).`, c.uyarilar ?? []); },
  });
  const gecmis = useOkutmaGecmisi();
  const coz = useMutation({
    mutationFn: (kod: string) => api.get<KodCozCevabi>(`/stok/kod-coz?kod=${encodeURIComponent(kod)}`),
    onError: (e, kod) => gecmis.bildir(kod, 'hata', hataMetni(e)),
    onSuccess: (c, kod) => {
      if (c.tur === 'konum') { gecmis.bildir(kod, 'tamam', c.konum.kod); yaz.mutate({ konumId: c.konum.id }); return; }
      const ileti = 'Rafın ya da gözün etiketini okutun.';
      gecmis.bildir(kod, 'hata', ileti);
      setIleti(ileti);
    },
  });
  const asimlar = kabulAsimiBilgisi(yaz.error);
  const buyuk = olagandisiMiktarBilgisi(yaz.error);
  const hata = coz.error ?? (asimlar || buyuk ? null : yaz.error);
  return (
    <Pencere acik kapat={kapat} baslik="Rafı okut">
      <div className="tc-stok-form">
        <p className="tc-stok-not"><strong>{b.ad}</strong> × {b.miktar} için rafı okut.</p>
        <KodOkuyucu okundu={(kod) => { setIleti(null); coz.mutate(kod.trim()); }} bekliyor={coz.isPending || yaz.isPending} ipucu="Rafın ya da gözün etiketi." geribildirim={gecmis} />
        {oneri.data?.oneri && <Dugme tur="ikincil" yukleniyor={yaz.isPending} onClick={() => yaz.mutate({ konumId: oneri.data.oneri!.konumId })}>Önerilen: {oneri.data.oneri.kod}</Dugme>}
        {ileti && <p className="tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">{ileti}</p>}
        {hata && <p className="tc-stok-bilgi tc-stok-bilgi-uyari" role="alert">{hataMetni(hata)}</p>}
      </div>
      {/* Miktar bu pencerede değil arkadaki kabul formundadır: Düzelt oraya döner. */}
      <KabulAsimiPenceresi asimlar={asimlar} yukleniyor={yaz.isPending} vazgec={kapat}
        onayla={(asimOnayi) => { if (yaz.variables) yaz.mutate({ ...yaz.variables, asimOnayi }); }} />
      <OlagandisiMiktarPenceresi satirlar={buyuk} yukleniyor={yaz.isPending} vazgec={kapat}
        onayla={(miktarOnayi) => { if (yaz.variables) yaz.mutate({ ...yaz.variables, miktarOnayi }); }} />
    </Pencere>
  );
}
