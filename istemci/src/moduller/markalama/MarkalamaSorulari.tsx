import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { HurdaNedenleriCevabi } from '#paylasilan/sozlesme/durus-nedenleri.ts';
import type { MarkalaCevabi, MarkalaGovdesi, MarkalamaBirimi, SeriSiniri, YenidenYazildiGovdesi } from '#paylasilan/sozlesme/markalama.ts';
import { CokSatir, Dugme, Pencere } from '../../ortak/arayuz/index.ts';
import { ApiHatasi, api, hataIletisi } from '../../ortak/veri/api.ts';
import { useKorumaliKomut } from '../../ortak/veri/korumali-komut.ts';
import { anahtarlar } from './anahtarlar.ts';
import './markalama.css';

export type MarkalamaIstegi = Pick<MarkalaGovdesi, 'sonuc' | 'hurdaNedeniId' | 'asimGerekcesi' | 'yenidenYazim'>;
const BOS_ISTEK: MarkalamaIstegi = { sonuc: 'iyi', hurdaNedeniId: null, asimGerekcesi: null, yenidenYazim: null };

// Emrin adedi ya da gelen parça aşıldığında sunucunun sorusu; başka ret değildir.
const asimSorusu = (h: unknown): string | null =>
  h instanceof ApiHatasi && h.durum === 409 && (h.govde.ayrinti as { seriAsimi?: unknown } | null | undefined)?.seriAsimi !== undefined ? h.govde.mesaj : null;

const HAZIR_GEREKCELER = ['Önceki adımın sayımı geç', 'Fazla üretildi', 'Hatalının yerine'] as const;
const GEREKCE_EN_COK = 150;
const YAZIM_NEDENLERI = ['Silik', 'Kayık', 'Eksik'] as const;
const YAZIM_NEDENI_EN_COK = 100;

// Hatalı yazılan parçanın sonu: şimdi markalanan yeniden yazıldı ya da hurda; ya da numarası verilmiş önceki parça yeniden yazıldı.
type Yol = 'yeniden' | 'onceki' | 'hurda';

function NedenSecimi({ baslik, baska, hazirlar, enCok, deger, yaz }: {
  baslik: string; baska: string; hazirlar: readonly string[]; enCok: number; deger: string; yaz: (deger: string) => void;
}) {
  return (
    <>
      <h3 className="tc-mrk-alt-baslik">{baslik}</h3>
      <Secenekler etiket={baslik} secenekler={hazirlar.map((g) => ({ anahtar: g, ad: g }))} secili={deger} sec={yaz} />
      <CokSatir etiket={baska} maxLength={enCok} value={hazirlar.includes(deger) ? '' : deger} onChange={(o) => yaz(o.target.value)} />
    </>
  );
}

function Secenekler({ etiket, secenekler, secili, sec }: {
  etiket: string; secenekler: readonly { anahtar: string; ad: string }[]; secili: string | null; sec: (anahtar: string) => void;
}) {
  return (
    <div className="tc-mrk-secenekler" role="group" aria-label={etiket}>
      {secenekler.map((s) => (
        <button key={s.anahtar} type="button" className="tc-mrk-secenek" aria-pressed={s.anahtar === secili} onClick={() => sec(s.anahtar)}>{s.ad}</button>
      ))}
    </div>
  );
}

// Liste yeniden eskiyedir.
export const sonSaglam = (birimler: readonly MarkalamaBirimi[] | undefined): MarkalamaBirimi | null => birimler?.find((b) => b.durum === 'saglam') ?? null;

// Art arda markalamada tek bildirim yenilenir; kaç numara verildiği orada okunur.
export const sonNumaraIletisi = (b: MarkalaCevabi): string => [
  b.durum === 'hurda' ? `Son: ${b.seriNo} hatalı, emrin hurdasına yazıldı` : `Son: ${b.seriNo}`, b.uyari, `bu emirde ${String(b.verilen)}`,
].filter((x) => x !== null).join(' · ');

// Markalama sayfası ile terminal panelinin ortak soruları: hatalıda parçanın sonu, adet aşımında gerekçe. Hurda numarayı geri dönüşsüz yakar, bu yüzden
// neden seçmek yetmez, ayrıca onaylanır. gonder null dönerse (süren gönderim) hiçbir şey olmaz.
export function useMarkalamaSorulari({ gonder, siradaki, basarili, hata, acilirken, onceki, yenidenYazildi }: {
  gonder: (istek: MarkalamaIstegi) => Promise<MarkalaCevabi | null>; siradaki: string | null;
  basarili: (b: MarkalaCevabi) => void; hata: (h: unknown) => void;
  // Soru penceresi açılıyor: önceki numaranın bildirimi pencerenin başlığını örtmesin.
  acilirken: () => void;
  // Numarası verilmiş son sağlam parça; yeniden yazılırsa sayım değişmez, basarili çağrılmaz.
  onceki: MarkalamaBirimi | null; yenidenYazildi: (b: MarkalamaBirimi) => void;
}): { markala: (sonuc: MarkalaGovdesi['sonuc']) => void; pencere: ReactNode } {
  const [acik, acikYaz] = useState<'hatali' | 'asim' | null>(null);
  const [istek, istekYaz] = useState<MarkalamaIstegi>(BOS_ISTEK);
  const [yol, yolYaz] = useState<Yol | null>(null);
  const [yazimNedeni, yazimNedeniYaz] = useState('');
  // Pencere açılırken görülen numaralar: parçaya bunlar yazılmıştır, arkadaki liste yenilense de değişmez.
  const [gorulen, gorulenYaz] = useState<{ siradaki: string | null; onceki: MarkalamaBirimi | null }>({ siradaki: null, onceki: null });
  const istemci = useQueryClient();
  const oncekiKomutu = useKorumaliKomut<{ id: number; govde: YenidenYazildiGovdesi }, MarkalamaBirimi>({
    gonder: (i, deneme) => api.post<MarkalamaBirimi>(`/markalama/birimler/${String(i.id)}/yeniden-yazildi`, i.govde, deneme),
    onSettled: () => { void istemci.invalidateQueries({ queryKey: anahtarlar.kok }); },
  });
  const [soru, soruYaz] = useState('');
  const [ret, retYaz] = useState<unknown>(null);
  const [gidiyor, gidiyorYaz] = useState(false);
  const nedenler = useQuery({
    queryKey: anahtarlar.hurdaNedenleri,
    queryFn: () => api.get<HurdaNedenleriCevabi>('/hurda-nedenleri?yalnizAktif=true'),
    enabled: acik === 'hatali' && yol === 'hurda',
  });
  const kapat = () => { acikYaz(null); retYaz(null); };
  const yolla = (i: MarkalamaIstegi, pencerede: boolean) => {
    gidiyorYaz(true);
    retYaz(null);
    gonder(i).then((b) => {
      if (b === null) return;
      acikYaz(null);
      basarili(b);
    }, (h: unknown) => {
      const asim = asimSorusu(h);
      if (asim !== null) { soruYaz(asim); istekYaz(i); acilirken(); acikYaz('asim'); } else if (pencerede) retYaz(h); else hata(h);
    }).finally(() => gidiyorYaz(false));
  };
  const markala = (sonuc: MarkalaGovdesi['sonuc']) => {
    const yeni: MarkalamaIstegi = { ...BOS_ISTEK, sonuc };
    istekYaz(yeni);
    if (sonuc === 'iyi') { yolla(yeni, false); return; }
    retYaz(null);
    yolYaz(null);
    yazimNedeniYaz('');
    gorulenYaz({ siradaki, onceki });
    acilirken();
    acikYaz('hatali');
  };
  const yolSec = (k: Yol) => { yolYaz(k); yazimNedeniYaz(''); retYaz(null); istekYaz({ ...BOS_ISTEK, sonuc: k === 'hurda' ? 'hatali' : 'iyi' }); };
  const neden = yazimNedeni.trim();
  const yenidenKaydet = () => {
    if (yol === 'yeniden' && gorulen.siradaki !== null) { yolla({ ...istek, yenidenYazim: { neden, seriNo: gorulen.siradaki } }, true); return; }
    if (gorulen.onceki === null) return;
    gidiyorYaz(true);
    retYaz(null);
    oncekiKomutu.mutateAsync({ id: gorulen.onceki.id, govde: { neden, surum: gorulen.onceki.surum } })
      .then((b) => { acikYaz(null); yenidenYazildi(b); }, retYaz).finally(() => gidiyorYaz(false));
  };
  // Düğme altta sabit, ret formun sonundadır: kısa ekranda kadraj dışında kalmasın.
  const retRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (ret !== null) retRef.current?.scrollIntoView?.({ block: 'nearest' }); }, [ret]);
  const retSatiri = ret === null ? null : <p ref={retRef} className="tc-mrk-hata" role="alert">{hataIletisi(ret, 'Seri verilemedi')}</p>;
  const buParca = gorulen.siradaki ?? 'Sıradaki numara';
  const yollar: { yol: Yol; ad: string; alt: string }[] = [
    ...(gorulen.siradaki === null ? [] : [{ yol: 'yeniden' as const, ad: 'Yeniden yazıldı', alt: `Şimdi markalanan: ${gorulen.siradaki}` }]),
    { yol: 'hurda', ad: 'Hurda', alt: `Şimdi markalanan: ${buParca}` },
    ...(gorulen.onceki === null ? [] : [{ yol: 'onceki' as const, ad: 'Önceki parça yeniden yazıldı', alt: `Numarası verilmiş: ${gorulen.onceki.seriNo}` }]),
  ];
  const gerekce = istek.asimGerekcesi ?? '';
  const pencere = acik === 'hatali' ? (
    <Pencere
      acik kapat={kapat} baslik="Hatalı markalama"
      alt={<>
        <Dugme onClick={kapat} disabled={gidiyor}>Vazgeç</Dugme>
        {yol === 'hurda' && <Dugme tur="tehlike" simge="trash" yukleniyor={gidiyor} disabled={gidiyor || istek.hurdaNedeniId === null} onClick={() => yolla(istek, true)}>Numarayı yak</Dugme>}
        {(yol === 'yeniden' || yol === 'onceki') && <Dugme tur="birincil" simge="check" yukleniyor={gidiyor} disabled={gidiyor || neden === ''} onClick={yenidenKaydet}>Yeniden yazıldı, kaydet</Dugme>}
      </>}
    >
      <div className="tc-mrk-form">
        <h3 className="tc-mrk-alt-baslik">Parça ne oldu?</h3>
        <div className="tc-mrk-secenekler" role="group" aria-label="Parça ne oldu?">
          {yollar.map((y) => (
            <button key={y.yol} type="button" className="tc-mrk-secenek" aria-pressed={y.yol === yol} disabled={gidiyor} onClick={() => yolSec(y.yol)}><span>{y.ad}</span><small>{y.alt}</small></button>
          ))}
        </div>
        {(yol === 'yeniden' || yol === 'onceki') && <>
          <p>Parçayı aynı numarayla yeniden yazın: <b className="mono">{yol === 'yeniden' ? gorulen.siradaki : gorulen.onceki?.seriNo}</b>. Yazım düzgünse kaydedin.</p>
          <NedenSecimi baslik="Neden yeniden yazıldı?" baska="Başka neden" hazirlar={YAZIM_NEDENLERI} enCok={YAZIM_NEDENI_EN_COK} deger={yazimNedeni} yaz={yazimNedeniYaz} />
        </>}
        {yol === 'hurda' && <>
        <p>{gorulen.siradaki === null ? 'Sıradaki numara' : <b className="mono">{gorulen.siradaki}</b>} yanar, parça emrin hurdasına yazılır. Bu numara yeniden verilmez.</p>
        <h3 className="tc-mrk-alt-baslik">Hurda nedeni</h3>
        {nedenler.isPending && <p className="tc-mrk-ipucu">Nedenler okunuyor…</p>}
        {nedenler.isError && <p className="tc-mrk-hata" role="alert">{hataIletisi(nedenler.error, 'Hurda nedenleri okunamadı')}</p>}
        {nedenler.data?.nedenler.length === 0 && <p className="tc-mrk-uyari" role="alert">Tanımlı hurda nedeni yok; hatalı markalama yazılamaz.</p>}
        <Secenekler
          etiket="Hurda nedeni" secenekler={(nedenler.data?.nedenler ?? []).map((n) => ({ anahtar: String(n.id), ad: n.ad }))}
          secili={istek.hurdaNedeniId === null ? null : String(istek.hurdaNedeniId)} sec={(k) => istekYaz((i) => ({ ...i, hurdaNedeniId: Number(k) }))}
        />
        </>}
        {retSatiri}
      </div>
    </Pencere>
  ) : acik === 'asim' ? (
    <Pencere
      acik kapat={kapat} baslik="Fazla numara verilsin mi?"
      alt={<>
        <Dugme tur="birincil" onClick={kapat} disabled={gidiyor}>Vazgeç</Dugme>
        <Dugme simge="alert" yukleniyor={gidiyor} disabled={gidiyor || gerekce.trim() === ''} onClick={() => yolla({ ...istek, asimGerekcesi: gerekce.trim() }, true)}>Yine de ver</Dugme>
      </>}
    >
      <div className="tc-mrk-form">
        <p className="tc-mrk-uyari" role="alert">{soru}</p>
        <NedenSecimi baslik="Gerekçe" baska="Başka gerekçe" hazirlar={HAZIR_GEREKCELER} enCok={GEREKCE_EN_COK} deger={gerekce} yaz={(g) => istekYaz((i) => ({ ...i, asimGerekcesi: g }))} />
        {retSatiri}
      </div>
    </Pencere>
  ) : null;
  return { markala, pencere };
}

// Emrin bu operasyondaki seri durumu; bilinmeyen gelen sıfır yazılmaz.
export function SeriSiniriSeridi({ sinir }: { sinir: SeriSiniri }) {
  const ogeler: [string, ReactNode][] = [['Emir adedi', sinir.emirAdedi], ['Gelen', sinir.giren ?? '—'], ['Verilen', sinir.verilen]];
  return (
    <dl className="tc-mrk-sinir" aria-label="Seri durumu">
      {ogeler.map(([ad, deger]) => <div key={ad}><dt>{ad}</dt><dd className="mono">{deger}</dd></div>)}
      <div data-durum={sinir.kalan < 0 ? 'fazla' : undefined}><dt>{sinir.kalan < 0 ? 'Fazla verildi' : 'Kalan'}</dt><dd className="mono">{Math.abs(sinir.kalan)}</dd></div>
    </dl>
  );
}
