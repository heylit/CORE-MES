import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { EmirAraCevabi, EmirSecimi, MarkalamaOperasyonSecimi, OperasyonlarCevabi } from '#paylasilan/sozlesme/markalama.ts';
import type { MalzemeAraCevabi } from '#paylasilan/sozlesme/rota.ts';
import { Dugme, Girdi, Rozet } from '../../ortak/arayuz/index.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';

interface Sonuc { anahtar: string; tur: string; kod: string; ad: string; not: string | null; sec: () => void }

// 3914: sonuçlar arama kutusunun altında düğme olarak dizilir; boş açılır liste ve "önce arayın" yoktur. İki harften azken hiçbir şey çizilmez.
function Sonuclar({ aranan, bekliyor, hata, sonuclar }: { aranan: string; bekliyor: boolean; hata: unknown; sonuclar: readonly Sonuc[] }) {
  if (aranan.length < 2) return null;
  if (hata) return <p className="tc-mrk-hata" role="alert">{hataIletisi(hata, 'Arama yapılamadı')}</p>;
  if (bekliyor) return <p className="tc-mrk-ipucu" role="status">Aranıyor…</p>;
  if (sonuclar.length === 0) return <p className="tc-mrk-ipucu" role="status">Eşleşen kayıt yok.</p>;
  return (
    <div className="tc-mrk-sonuclar" aria-label="Arama sonuçları">
      {sonuclar.map((s) => (
        <button key={s.anahtar} type="button" className="tc-mrk-sonuc" onClick={s.sec}>
          <Rozet ton="pasif">{s.tur}</Rozet>
          <span className="mono tc-mrk-sonuc-kod">{s.kod}</span>
          <span className="tc-mrk-sonuc-ad">{s.ad}</span>
          {s.not !== null && <small className="tc-mrk-ipucu">{s.not}</small>}
        </button>
      ))}
    </div>
  );
}

// 3788: Tanımlar ve markalama terminali emirden başlar. Emir okutulur ya da emir no / parça no parçasıyla aranır; yalnız açık ve
// malzeme kartı olan emirler gelir. Malzeme ve teknik resim revizyonu emirden okunur. `malzemeSec` verilirse (tanımlar) aynı kutu
// malzemeyi de arar: tanım emirsiz, malzemeden de başlayabilir.
export function EmirArama({ sec, malzemeSec, etiket = 'Üretim emri ara' }: {
  sec: (e: EmirSecimi) => void; malzemeSec?: (id: number, kod: string, ad: string) => void; etiket?: string;
}) {
  const [metin, metinYaz] = useState('');
  const aranan = metin.trim();
  const sonuc = useQuery({
    queryKey: anahtarlar.emirAra(aranan),
    queryFn: () => api.get<EmirAraCevabi>(`/markalama/emir-ara?metin=${encodeURIComponent(aranan)}`),
    enabled: aranan.length >= 2,
  });
  const malzemeler = useQuery({
    queryKey: anahtarlar.malzemeAra(aranan),
    queryFn: () => api.get<MalzemeAraCevabi>(`/rota/malzeme-ara?metin=${encodeURIComponent(aranan)}`),
    enabled: malzemeSec !== undefined && aranan.length >= 2,
  });
  const emirler = sonuc.data?.emirler ?? [];
  // El okuyucu yazıp hemen Enter'a basar; arama o anda dönmemiş olabilir. Enter beklenir, cevap gelince seçilir: emir no tam
  // eşleşen ya da okutulan kodun çözüldüğü tek emir.
  const [enter, enterYaz] = useState<string | null>(null);
  useEffect(() => {
    if (enter === null || enter !== aranan || sonuc.data === undefined) return;
    enterYaz(null);
    const tam = emirler.find((e) => e.emirNo.toLocaleUpperCase('tr') === aranan.toLocaleUpperCase('tr')) ?? (emirler.length === 1 ? emirler[0] : undefined);
    if (tam) sec(tam);
  }, [enter, aranan, sonuc.data, emirler, sec]);
  const sonuclar: Sonuc[] = [
    ...emirler.map((e) => ({
      anahtar: `e${e.id}`, tur: 'Emir', kod: e.emirNo, ad: `${e.malzemeKodu ?? `#${e.malzemeId}`} · ${e.adet} adet`,
      not: e.cizimRevizyonKodu === null ? null : `Rev ${e.cizimRevizyonKodu}`, sec: () => sec(e),
    })),
    ...(malzemeSec === undefined ? [] : (malzemeler.data?.satirlar ?? []).map((m) => ({
      anahtar: `m${m.id}`, tur: 'Malzeme', kod: m.stokKodu ?? '—', ad: m.ad, not: 'emirsiz', sec: () => malzemeSec(m.id, m.stokKodu ?? m.ad, m.ad),
    }))),
  ];
  return (
    <div className="tc-mrk-arama">
      <Girdi
        etiket={etiket}
        ipucu={malzemeSec ? 'Emir no, stok kodu ya da refakat kartının karekodu; en az iki harf' : 'Emir no, parça kodu ya da refakat kartının karekodu'}
        placeholder={malzemeSec ? 'ör. emir no ya da stok kodu' : 'ör. emir no'}
        value={metin}
        onChange={(o) => { metinYaz(o.target.value); enterYaz(null); }}
        onKeyDown={(o) => { if (o.key === 'Enter' && aranan.length >= 2) enterYaz(aranan); }}
      />
      <Sonuclar
        aranan={aranan}
        bekliyor={sonuc.isPending || (malzemeSec !== undefined && malzemeler.isPending)}
        hata={sonuc.error ?? malzemeler.error}
        sonuclar={sonuclar}
      />
    </div>
  );
}

export type OperasyonKaynagi = { emirId: number } | { malzemeId: number };

// Varsayılan olarak yalnız markalama istasyonundaki adımlar görünür; istasyonu bilinmeyen (malzemeden okunan) listede hepsi görünür.
// Tanım rozeti yalnız tanımlı adımlar bilindiğinde basılır (terminalde tanımı sunucu seçer; adım başına bilinmez).
// Adımsızlık uyarısını kendisi yazan ekran (terminal) liste notunu kapatır: aynı anlam iki kez yazılmasın.
export function OperasyonListesi({ kaynak, secili, sec, tanimli, adimsizNotu = true }: {
  kaynak: OperasyonKaynagi; secili: number | null; sec: (op: MarkalamaOperasyonSecimi) => void; tanimli?: ReadonlySet<number>; adimsizNotu?: boolean;
}) {
  const [hepsi, hepsiYaz] = useState(false);
  const emirden = 'emirId' in kaynak;
  const q = useQuery({
    queryKey: emirden ? anahtarlar.emirOperasyonlari(kaynak.emirId) : anahtarlar.malzemeOperasyonlari(kaynak.malzemeId),
    queryFn: () => api.get<OperasyonlarCevabi>(
      emirden ? `/markalama/emirler/${kaynak.emirId}/operasyonlar` : `/markalama/malzemeler/${kaynak.malzemeId}/operasyonlar`,
    ),
  });
  if (q.isPending) return <p className="tc-mrk-ipucu">Operasyonlar okunuyor…</p>;
  if (q.isError) return <p className="tc-mrk-hata" role="alert">{hataIletisi(q.error, 'Operasyonlar okunamadı')}</p>;
  const tum = q.data.operasyonlar;
  const markalamadakiler = tum.filter((o) => o.markalama === true);
  const suzulu = !hepsi && markalamadakiler.length > 0;
  const gorunen = suzulu ? markalamadakiler.concat(tum.filter((o) => o.opNo === secili && o.markalama !== true)) : tum;
  if (tum.length === 0) return <p className="tc-mrk-ipucu">Bu {emirden ? 'emrin' : 'malzemenin'} rotasında operasyon yok.</p>;
  return (
    <div className="tc-mrk-ops">
      <div className="tc-mrk-ops-liste" role="listbox" aria-label="Operasyonlar">
        {gorunen.map((o) => (
          <button
            key={o.opNo}
            type="button"
            role="option"
            aria-selected={o.opNo === secili}
            className={`tc-mrk-op${o.opNo === secili ? ' tc-mrk-op-secili' : ''}`}
            onClick={() => sec(o)}
          >
            <span className="mono tc-mrk-op-no">OP{o.opNo}</span>
            <span className="tc-mrk-op-ad">{o.ad}{o.istasyonKodu !== null && <small className="tc-mrk-ipucu"> · {o.istasyonKodu}</small>}</span>
            {tanimli !== undefined && (tanimli.has(o.opNo) ? <Rozet ton="tamam">Tanımlı</Rozet> : <Rozet ton="pasif">Tanım yok</Rozet>)}
          </button>
        ))}
      </div>
      {markalamadakiler.length > 0 && markalamadakiler.length < tum.length && (
        <Dugme simge={hepsi ? 'up' : 'down'} onClick={() => hepsiYaz(!hepsi)}>
          {hepsi ? 'Yalnız markalama istasyonundakiler' : `Tümünü göster (${tum.length})`}
        </Dugme>
      )}
      {emirden && adimsizNotu && markalamadakiler.length === 0 && <p className="tc-mrk-ipucu">Bu emrin rotasında markalama istasyonuna giden adım yok; bütün adımlar listede.</p>}
    </div>
  );
}
