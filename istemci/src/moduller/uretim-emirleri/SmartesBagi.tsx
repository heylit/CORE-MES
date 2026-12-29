import { useRef, useState } from 'react';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  SmartesAdayi, SmartesAdaylariCevabi, SmartesBagCevabi, SmartesBagKoparCevabi, SmartesBagKoparGovdesi, SmartesEsleCevabi, SmartesEsleGovdesi,
} from '#paylasilan/sozlesme/smartes-elle-esleme.ts';
import { AramaKutusu, Bant, CokSatir, Dugme, DurumKutusu, IsaretKutusu, Pencere, Secim, Tablo, useBildirim, type Sutun } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { useKorumaliKomut, useTekGonderim } from '../../ortak/veri/korumali-komut.ts';
import { tarihSaatMetni } from '../../ortak/veri/zaman-metni.ts';
import { anahtarlar } from './anahtarlar.ts';

// 5099: adımı SmartES'te var olan iş emrine eşleme ve bağı koparma. İkisi de SmartES'e bir şey yazmaz.
export interface BagAdimi { isEmriId: number; opNo: number; ad: string }
interface PencereGirdisi { adimlar: readonly BagAdimi[]; kapat: () => void }
const YOK = '—';
const GEREKCE_ASGARI = 3;
const GEREKCE_AZAMI = 500;
const adimAdi = (a: BagAdimi): string => `OP ${String(a.opNo)} ${a.ad}`;
const sayi = (n: number | null): string => (n === null ? YOK : n.toLocaleString('tr-TR'));

function AdimSecimi({ adimlar, secili, sec, kilitli }: { adimlar: readonly BagAdimi[]; secili: number; sec: (isEmriId: number) => void; kilitli: boolean }) {
  if (adimlar.length < 2) return null;
  return (
    <Secim etiket="CORE adımı" value={String(secili)} disabled={kilitli} onChange={(o) => { sec(Number(o.target.value)); }}
      secenekler={adimlar.map((a) => ({ deger: String(a.isEmriId), baslik: adimAdi(a) }))} />
  );
}

const operasyonYeri = (a: SmartesAdayi): string => [a.operasyon, a.istasyon].filter((x) => x !== null && x !== '').join(', ') || YOK;
const adaySutunlari = (secili: number | null, sec: (id: number) => void): readonly Sutun<SmartesAdayi>[] => [
  { anahtar: 'no', baslik: 'SmartES işi', sabit: 'sol', kirilmaz: true, mono: true, hucre: (a) => (
    <label className="tc-isaret">
      <input type="radio" name="smartes-adayi" checked={a.smartesId === secili} disabled={a.engel !== null} onChange={() => { sec(a.smartesId); }} />
      <span>{a.no}</span>
    </label>
  ) },
  { anahtar: 'stok', baslik: 'Stok', hucre: (a) => a.stok ?? YOK },
  { anahtar: 'operasyon', baslik: 'Operasyon, istasyon', hucre: operasyonYeri },
  { anahtar: 'adet', baslik: 'Üretilen / adet', hizala: 'sag', mono: true, kirilmaz: true, hucre: (a) => `${sayi(a.uretilen)} / ${sayi(a.adet)}` },
  { anahtar: 'tarih', baslik: 'Tarih', kirilmaz: true, hucre: (a) => tarihSaatMetni(a.tarih) },
  { anahtar: 'not', baslik: 'Fark', kartTamSatir: true, hucre: (a) => (a.engel !== null ? `Eşlenemez: ${a.engel}` : a.uyarilar.join('. ') || 'Uyuyor') },
];

function useBagDegisti(): () => void {
  const istemci = useQueryClient();
  return () => {
    void istemci.invalidateQueries({ queryKey: ['smartes'] });
    void istemci.invalidateQueries({ queryKey: anahtarlar.hepsi });
  };
}

export function EslePenceresi({ adimlar, kapat }: PencereGirdisi) {
  const { bildir } = useBildirim();
  const degisti = useBagDegisti();
  const [isEmriId, isEmriIdYaz] = useState(adimlar[0]!.isEmriId);
  // Boş arama adımın SmartES stok koduyla başlar; SmartES yalnız kişi "Ara" deyince okunur.
  const [yazilan, yazilanYaz] = useState<string | null>(null);
  const [ara, araYaz] = useState('');
  const [secili, seciliYaz] = useState<number | null>(null);
  const sorgu = useQuery({
    queryKey: ['smartes-adaylari', isEmriId, ara], staleTime: 0, gcTime: 0, refetchOnWindowFocus: false, retry: false,
    queryFn: () => api.get<SmartesAdaylariCevabi>(`/smartes/esleme-adaylari/${String(isEmriId)}?ara=${encodeURIComponent(ara)}`),
  });
  const c = sorgu.data;
  const aday = c?.adaylar.find((a) => a.smartesId === secili && a.engel === null);
  const komut = useKorumaliKomut<SmartesEsleGovdesi, SmartesEsleCevabi>({
    gonder: (g, d) => api.post<SmartesEsleCevabi>('/smartes/esle', g, d),
    onSuccess: (r) => {
      bildir('tamam', `OP ${String(r.opNo)} SmartES'teki ${r.smartesNo} kaydına eşlendi.${r.bekleyen === 0 ? '' : ` Önceden üretilmiş ${sayi(r.bekleyen)} adet bekliyor: Üretim sayılarını göster'den alın.`}`);
      kapat();
    },
    onError: (h) => { bildir('hata', hataIletisi(h, 'Eşlenemedi.')); void sorgu.refetch(); },
    onSettled: degisti,
  });
  const adimSec = (id: number) => { isEmriIdYaz(id); araYaz(''); yazilanYaz(null); seciliYaz(null); };
  const metin = yazilan ?? c?.ara ?? '';
  return (
    <Pencere acik tur="yan" kapat={kapat} baslik={`${c?.emirNo ?? 'Emir'}: SmartES'teki işle eşle`} alt={(
      <>
        <Dugme onClick={kapat} disabled={komut.isPending} data-ilk-odak>Vazgeç</Dugme>
        <Dugme tur="birincil" simge="check" yukleniyor={komut.isPending} disabled={aday === undefined || sorgu.isFetching}
          onClick={() => { if (aday !== undefined) komut.mutate({ isEmriId, smartesId: aday.smartesId, no: aday.no }); }}>
          {aday === undefined ? 'İş seçin' : `${aday.no} ile eşle`}
        </Dugme>
      </>
    )}>
      <div className="tc-smartes-ic">
        <AdimSecimi adimlar={adimlar} secili={isEmriId} sec={adimSec} kilitli={komut.isPending} />
        {c !== undefined && <p className="tc-smartes-not">OP {c.opNo} {c.ad}: stok {c.stokNo}, {sayi(c.adet)} adet. SmartES'e bir şey yazılmaz.</p>}
        <form className="tc-smartes-ara" onSubmit={(o) => { o.preventDefault(); o.stopPropagation(); seciliYaz(null); if (metin.trim() === ara) void sorgu.refetch(); else araYaz(metin.trim()); }}>
          <AramaKutusu etiket="SmartES stok kodu ya da iş emri no" deger={metin} degistir={yazilanYaz} />
          <Dugme type="submit" simge="search" yukleniyor={sorgu.isFetching}>Ara</Dugme>
        </form>
        {sorgu.isPending ? <DurumKutusu durum="yukleniyor" />
          : sorgu.isError ? <DurumKutusu durum="hata" mesaj={hataIletisi(sorgu.error, 'SmartES kayıtları okunamadı.')} yenile={() => { void sorgu.refetch(); }} />
            : (
              <>
                {sorgu.data.fazlasiVar && <Bant ton="bilgi" rol="note">Çok kayıt var, ilk {sayi(sorgu.data.adaylar.length)} kayıt listelendi. İş emri numarasıyla arayın.</Bant>}
                <Tablo etiket="SmartES iş emirleri" sutunlar={adaySutunlari(secili, seciliYaz)} satirlar={sorgu.data.adaylar} satirAnahtari={(a) => a.smartesId} bosMesaj={`"${sorgu.data.ara}" için SmartES'te iş emri bulunamadı.`} />
                {aday !== undefined && aday.uyarilar.length > 0 && <Bant ton="uyari" rol="status">{aday.uyarilar.join('. ')}. Doğru kayıt olduğundan emin olun.</Bant>}
                {aday !== undefined && (aday.uretilen ?? 0) > 0 && <Bant ton="bilgi" rol="status">SmartES'te önceden üretilmiş {sayi(aday.uretilen)} adet var. Kendiliğinden yazılmaz; eşledikten sonra Üretim sayılarını göster'den alınır.</Bant>}
              </>
            )}
      </div>
    </Pencere>
  );
}

type BagSatiri = BagAdimi & { bag: SmartesBagCevabi | null; neden: string | null };
const koparSutunlari = (secilen: ReadonlySet<number>, cevir: (isEmriId: number) => void): readonly Sutun<BagSatiri>[] => [
  { anahtar: 'adim', baslik: 'Adım', sabit: 'sol', hucre: (a) => <IsaretKutusu etiket={adimAdi(a)} checked={secilen.has(a.isEmriId)} disabled={a.bag === null} onChange={() => { cevir(a.isEmriId); }} /> },
  { anahtar: 'no', baslik: 'SmartES no', mono: true, kirilmaz: true, hucre: (a) => a.bag?.smartesNo ?? YOK },
  { anahtar: 'bekleyen', baslik: 'CORE\'a yazılmamış', kartTamSatir: true, hucre: (a) => (a.bag === null ? a.neden ?? 'Okunuyor' : a.bag.hareket === 0 ? 'Yok' : `${sayi(a.bag.hareket)} kayıt, ${sayi(a.bag.bekleyen)} adet`) },
];

interface KoparSonucu { kopan: SmartesBagKoparCevabi[]; hata: string | null }
// Her adımın bağı ayrı işlemdir: biri reddedilirse öncekiler koparılmış kalır, kişi hangisinde durduğunu görür.
async function baglariKopar(baglar: readonly SmartesBagCevabi[], gerekce: string): Promise<KoparSonucu> {
  const kopan: SmartesBagKoparCevabi[] = [];
  for (const b of baglar) {
    try {
      kopan.push(await api.post<SmartesBagKoparCevabi>('/smartes/bag-kopar', { isEmriId: b.isEmriId, no: b.smartesNo, gerekce } satisfies SmartesBagKoparGovdesi, { istekKimligi: yeniIstekKimligi() }));
    } catch (h) {
      return { kopan, hata: `OP ${String(b.opNo)}: ${hataIletisi(h, 'Bağ koparılamadı.')}` };
    }
  }
  return { kopan, hata: null };
}

export function BagKoparPenceresi({ adimlar, kapat }: PencereGirdisi) {
  const { bildir } = useBildirim();
  const degisti = useBagDegisti();
  const [secilen, secilenYaz] = useState<ReadonlySet<number>>(() => new Set(adimlar.length === 1 ? [adimlar[0]!.isEmriId] : []));
  const [gerekce, gerekceYaz] = useState('');
  const [gerekceHatasi, gerekceHatasiYaz] = useState<string | undefined>(undefined);
  const sorgular = useQueries({
    queries: adimlar.map((a) => ({ queryKey: ['smartes-bagi', a.isEmriId], queryFn: () => api.get<SmartesBagCevabi>(`/smartes/bag/${String(a.isEmriId)}`), staleTime: 0, gcTime: 0, retry: false })),
  });
  const satirlar = adimlar.map((a, i): BagSatiri => {
    const s = sorgular[i]!;
    return { ...a, bag: s.isError ? null : s.data ?? null, neden: s.isError ? hataIletisi(s.error, 'Bağ okunamadı.') : null };
  });
  const baglar = satirlar.flatMap((a) => (a.bag !== null && secilen.has(a.isEmriId) ? [a.bag] : []));
  const komut = useTekGonderim<string, KoparSonucu>({
    mutationFn: (g) => baglariKopar(baglar, g),
    onSuccess: ({ kopan, hata }) => {
      if (hata === null) { bildir('tamam', `${String(kopan.length)} adımın SmartES bağı koparıldı.`); kapat(); return; }
      bildir('hata', `${kopan.length === 0 ? '' : `${String(kopan.length)} adımın bağı koparıldı. `}${hata}`);
      for (const s of sorgular) void s.refetch();
    },
    onSettled: degisti,
  });
  const cevir = (id: number) => { secilenYaz((s) => { const y = new Set(s); if (!y.delete(id)) y.add(id); return y; }); };
  const kopar = () => {
    if (gerekce.trim().length < GEREKCE_ASGARI) { gerekceHatasiYaz('Gerekçe yazın.'); govde.current?.querySelector('textarea')?.focus(); return; }
    komut.mutate(gerekce.trim());
  };
  const govde = useRef<HTMLDivElement>(null);
  const emirNo = satirlar.find((a) => a.bag !== null)?.bag?.emirNo;
  return (
    <Pencere acik tur="yan" kapat={kapat} baslik={`${emirNo ?? 'Emir'}: SmartES bağını kopar`} alt={(
      <>
        <Dugme onClick={kapat} disabled={komut.isPending} data-ilk-odak>Vazgeç</Dugme>
        <Dugme tur="tehlike" simge="x" yukleniyor={komut.isPending} disabled={baglar.length === 0} onClick={kopar}>{baglar.length === 0 ? 'Adım seçin' : `Bağı kopar (${String(baglar.length)} adım)`}</Dugme>
      </>
    )}>
      <div className="tc-smartes-ic" ref={govde}>
        <Bant ton="uyari" rol="note">Yalnız CORE'daki bağ kalkar; CORE'a yazılmış adetler kalır. O işin sonraki sayımları bu emre yazılmaz, bekleyen yazılmamış adetler de yazılmaz. İş yeniden eşlenirse bu adetler "Üretim sayılarını göster" penceresinden alınır.</Bant>
        <Tablo etiket="Bağlı adımlar" sutunlar={koparSutunlari(secilen, cevir)} satirlar={satirlar} satirAnahtari={(a) => a.isEmriId} />
        <CokSatir etiket="Gerekçe" required maxLength={GEREKCE_AZAMI} value={gerekce} hata={gerekceHatasi} ipucu="SmartES'teki iş açık kalır."
          onChange={(o) => { gerekceYaz(o.target.value); gerekceHatasiYaz(undefined); }} />
      </div>
    </Pencere>
  );
}
