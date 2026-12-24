import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { HurdaNedenleriCevabi } from '#paylasilan/sozlesme/durus-nedenleri.ts';
import type { MarkalaCevabi, MarkalaGovdesi, SeriSiniri } from '#paylasilan/sozlesme/markalama.ts';
import { CokSatir, Dugme, Pencere } from '../../ortak/arayuz/index.ts';
import { ApiHatasi, api, hataIletisi } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import './markalama.css';

export type MarkalamaIstegi = Pick<MarkalaGovdesi, 'sonuc' | 'hurdaNedeniId' | 'asimGerekcesi'>;

// Emrin adedi ya da gelen parça aşıldığında sunucunun sorusu; başka ret değildir.
const asimSorusu = (h: unknown): string | null =>
  h instanceof ApiHatasi && h.durum === 409 && (h.govde.ayrinti as { seriAsimi?: unknown } | null | undefined)?.seriAsimi !== undefined ? h.govde.mesaj : null;

const HAZIR_GEREKCELER = ['Önceki adımın sayımı geç', 'Fazla üretildi', 'Hatalının yerine'] as const;
const GEREKCE_EN_COK = 150;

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

// Art arda markalamada tek bildirim yenilenir; kaç numara verildiği orada okunur.
export const sonNumaraIletisi = (b: MarkalaCevabi): string => [
  b.durum === 'hurda' ? `Son: ${b.seriNo} hatalı, emrin hurdasına yazıldı` : `Son: ${b.seriNo}`, b.uyari, `bu emirde ${String(b.verilen)}`,
].filter((x) => x !== null).join(' · ');

// Markalama sayfası ile terminal panelinin ortak soruları: hatalıda hurda nedeni, adet aşımında gerekçe. Hatalı markalama numarayı geri
// dönüşsüz yakar, bu yüzden neden seçmek yetmez, ayrıca onaylanır. gonder null dönerse (süren gönderim) hiçbir şey olmaz.
export function useMarkalamaSorulari({ gonder, siradaki, basarili, hata, acilirken }: {
  gonder: (istek: MarkalamaIstegi) => Promise<MarkalaCevabi | null>; siradaki: string | null;
  basarili: (b: MarkalaCevabi) => void; hata: (h: unknown) => void;
  // Soru penceresi açılıyor: önceki numaranın bildirimi pencerenin başlığını örtmesin.
  acilirken: () => void;
}): { markala: (sonuc: MarkalaGovdesi['sonuc']) => void; pencere: ReactNode } {
  const [acik, acikYaz] = useState<'hatali' | 'asim' | null>(null);
  const [istek, istekYaz] = useState<MarkalamaIstegi>({ sonuc: 'iyi', hurdaNedeniId: null, asimGerekcesi: null });
  const [soru, soruYaz] = useState('');
  const [ret, retYaz] = useState<unknown>(null);
  const [gidiyor, gidiyorYaz] = useState(false);
  const nedenler = useQuery({
    queryKey: anahtarlar.hurdaNedenleri,
    queryFn: () => api.get<HurdaNedenleriCevabi>('/hurda-nedenleri?yalnizAktif=true'),
    enabled: acik === 'hatali',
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
    const yeni: MarkalamaIstegi = { sonuc, hurdaNedeniId: null, asimGerekcesi: null };
    istekYaz(yeni);
    if (sonuc === 'hatali') { retYaz(null); acilirken(); acikYaz('hatali'); } else yolla(yeni, false);
  };
  const retSatiri = ret === null ? null : <p className="tc-mrk-hata" role="alert">{hataIletisi(ret, 'Seri verilemedi')}</p>;
  const gerekce = istek.asimGerekcesi ?? '';
  const pencere = acik === 'hatali' ? (
    <Pencere
      acik kapat={kapat} baslik="Hatalı markalama"
      alt={<>
        <Dugme onClick={kapat} disabled={gidiyor}>Vazgeç</Dugme>
        <Dugme tur="tehlike" simge="trash" yukleniyor={gidiyor} disabled={gidiyor || istek.hurdaNedeniId === null} onClick={() => yolla(istek, true)}>Numarayı yak</Dugme>
      </>}
    >
      <div className="tc-mrk-form">
        <p>{siradaki === null ? 'Sıradaki numara' : <b className="mono">{siradaki}</b>} yanar, parça emrin hurdasına yazılır. Bu numara yeniden verilmez.</p>
        <h3 className="tc-mrk-alt-baslik">Hurda nedeni</h3>
        {nedenler.isPending && <p className="tc-mrk-ipucu">Nedenler okunuyor…</p>}
        {nedenler.isError && <p className="tc-mrk-hata" role="alert">{hataIletisi(nedenler.error, 'Hurda nedenleri okunamadı')}</p>}
        {nedenler.data?.nedenler.length === 0 && <p className="tc-mrk-uyari" role="alert">Tanımlı hurda nedeni yok; hatalı markalama yazılamaz.</p>}
        <Secenekler
          etiket="Hurda nedeni" secenekler={(nedenler.data?.nedenler ?? []).map((n) => ({ anahtar: String(n.id), ad: n.ad }))}
          secili={istek.hurdaNedeniId === null ? null : String(istek.hurdaNedeniId)} sec={(k) => istekYaz((i) => ({ ...i, hurdaNedeniId: Number(k) }))}
        />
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
        <h3 className="tc-mrk-alt-baslik">Gerekçe</h3>
        <Secenekler etiket="Hazır gerekçeler" secenekler={HAZIR_GEREKCELER.map((g) => ({ anahtar: g, ad: g }))} secili={gerekce} sec={(g) => istekYaz((i) => ({ ...i, asimGerekcesi: g }))} />
        <CokSatir etiket="Başka gerekçe" maxLength={GEREKCE_EN_COK} value={(HAZIR_GEREKCELER as readonly string[]).includes(gerekce) ? '' : gerekce} onChange={(o) => { const v = o.target.value; istekYaz((i) => ({ ...i, asimGerekcesi: v })); }} />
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
