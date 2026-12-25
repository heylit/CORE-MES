import { useRef, useState, type ReactNode } from 'react';
import { Dugme, Pencere, Rozet, Simge } from '../../../../ortak/arayuz/index.ts';
import { DosyaReddi, dosyaIndir, dosyaOku, sablonYaz } from '../../../../ortak/excel/kitap.ts';
import type { RrDurumu } from '../veri.ts';
import { AdimOzetSatiri, KATALOGDAN_YOK, type KatalogAlanlari } from './AdimOzeti.tsx';
import type { Adim } from './kurallar.ts';
import { dolusuIner, dosyadaOlmayanlar, rotaDosyasiniCoz, rotaDosyasiTanimi, type RotaDosyasiSonucu } from './rotaDosyasi.ts';
import '../../../../ortak/excel/excel.css';

const EN_COK_HATA = 50;

function DosyaAdimlari({ durum, sonuc }: { durum: RrDurumu; sonuc: RotaDosyasiSonucu }) {
  return (
    <ol className="tc-rr1-sb-adimlar" aria-label="Dosyadaki adımlar">
      {sonuc.adimlar.map((a) => <AdimOzetSatiri key={a.id} durum={durum} a={a} katalogdan={sonuc.katalogdan.get(a.id) ?? KATALOGDAN_YOK} />)}
    </ol>
  );
}

// Rota dosyası penceresi (5089): indir, yükle, önizle. Dosya sunucuya gitmez; hatalı dosyada hiçbir şey aktarılmaz.
export function RotaDosyasiPenceresi({ durum, urunId, dolu, ad, kimlik, kapat, eylemAdi, uygula, children }: {
  durum: RrDurumu;
  // null: şablon; giren malzemeler alınmaz.
  urunId: string | null;
  // Dolu indirilecek rota; boşsa yalnız boş dosya iner.
  dolu: readonly Adim[];
  ad: string;
  kimlik: () => string;
  kapat: () => void;
  eylemAdi: (adet: number) => string;
  uygula: (adimlar: Adim[], katalogdan: ReadonlyMap<string, KatalogAlanlari>) => boolean;
  children?: ReactNode;
}) {
  const dosya = useRef<HTMLInputElement>(null);
  const [okunan, setOkunan] = useState<{ ad: string; sonuc: RotaDosyasiSonucu; malzemeAlinmadi: boolean } | null>(null);
  const [ileti, setIleti] = useState<string | null>(null);
  const [mesgul, setMesgul] = useState(false);
  const calis = async (is: () => Promise<void>, hata: string) => {
    setMesgul(true); setIleti(null);
    try { await is(); } catch (e) { setIleti(e instanceof DosyaReddi ? e.message : hata); } finally { setMesgul(false); }
  };
  const indir = (adimlar: readonly Adim[]) => calis(async () => {
    dosyaIndir(adimlar.length > 0 ? `rota-${ad}.xlsx` : 'rota-bos.xlsx', await sablonYaz(rotaDosyasiTanimi(durum, adimlar, urunId), { dolu: adimlar.length > 0 }));
  }, 'Excel dosyası oluşturulamadı.');
  const oku = (f: File) => calis(async () => {
    const sayfalar = await dosyaOku(rotaDosyasiTanimi(durum, [], urunId), f);
    setOkunan({ ad: f.name, sonuc: rotaDosyasiniCoz(durum, sayfalar, { urunId, malzeme: urunId !== null }, kimlik), malzemeAlinmadi: urunId === null && (sayfalar['Giren malzemeler']?.length ?? 0) > 1 });
  }, 'Dosya okunamadı. Buradan indirilen dosyayla doldurulmuş bir .xlsx olmalı.');
  const eksik = dosyadaOlmayanlar(dolu, durum);
  const s = okunan?.sonuc ?? null;
  const hazir = s !== null && s.hatalar.length === 0;
  const sec = () => { dosya.current?.click(); };
  return (
    <Pencere acik genis kapat={kapat} baslik={urunId === null ? "Excel ile şablon" : "Excel ile rota"} alt={(
      <>
        <Dugme tur="ikincil" onClick={kapat}>Vazgeç</Dugme>
        {okunan && <Dugme tur="ikincil" simge="upload" yukleniyor={mesgul} onClick={sec}>Başka dosya</Dugme>}
        {hazir && <Dugme tur="birincil" simge="check" onClick={() => { if (uygula(s.adimlar, s.katalogdan)) kapat(); }}>{eylemAdi(s.adimlar.length)}</Dugme>}
      </>
    )}>
      <input ref={dosya} type="file" hidden aria-label="Excel dosyası" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        onChange={(o) => { const f = o.target.files?.[0]; o.target.value = ''; if (f) void oku(f); }} />
      {ileti !== null && <p className="tc-xl-uyari" role="alert"><Simge ad="alert" /> {ileti}</p>}
      {s === null && (
        <div className="tc-xl-secenekler">
          {urunId !== null && durum.malzemeKesildi && <p className="tc-xl-ipucu">Malzeme listesi eksik: kart sayısı sınırı aştı. Listede olmayan malzeme dosyada reddedilir; yükledikten sonra ekrandan eklenir.</p>}
          <button type="button" className="tc-xl-secenek" disabled={mesgul} onClick={() => { void indir([]); }}>
            <b><Simge ad="download" /> Boş dosya indir</b>
            <span>{urunId === null ? 'Operasyon, istasyon, makine, firma ve bağımlılık hücrede listeden seçilir.' : 'Operasyon, istasyon, makine, firma, bağımlılık ve malzeme hücrede listeden seçilir.'}</span>
          </button>
          {dolu.length > 0 && !dolusuIner(dolu) && <p className="tc-xl-ipucu">Dallı rota dolu indirilmez; dallar dosyada taşınmaz.</p>}
          {dolusuIner(dolu) && (
            <button type="button" className="tc-xl-secenek" disabled={mesgul} onClick={() => { void indir(dolu); }}>
              <b><Simge ad="file" /> {`${urunId === null ? 'Bu şablonla' : 'Bu rotayla'} dolu indir (${String(dolu.length)} adım)`}</b>
              <span>Düzeltip geri yükleyebilir ya da başka ürüne ve şablona yükleyebilirsiniz.</span>
              {eksik.length > 0 && <span>{`Dosyada gelmez: ${eksik.join(', ')}.`}</span>}
            </button>
          )}
          <button type="button" className="tc-xl-secenek" disabled={mesgul} onClick={sec}>
            <b><Simge ad="upload" /> Doldurulmuş dosyayı yükle</b>
            <span>{`Önce adımlar görünür; onaylamadan ${urunId === null ? 'şablon' : 'rota'} değişmez.`}</span>
          </button>
        </div>
      )}
      {s !== null && s.hatalar.length > 0 && (
        <>
          <p className="tc-xl-uyari" role="alert"><Simge ad="alert" /> {`${okunan?.ad ?? ''}: ${String(s.hatalar.length)} hata var, hiçbir adım alınmadı. Dosyada düzeltip yeniden yükleyin.`}</p>
          <ul className="tc-rr1-xl-hatalar" aria-label="Dosyadaki hatalar">
            {s.hatalar.slice(0, EN_COK_HATA).map((x, i) => <li key={i}><b>{x.yer}</b> {x.metin}</li>)}
          </ul>
          {s.hatalar.length > EN_COK_HATA && <p className="tc-xl-ipucu">{`İlk ${String(EN_COK_HATA)} hata gösteriliyor.`}</p>}
        </>
      )}
      {hazir && (
        <div className="tc-rr1-xl-onizleme">
          <p className="tc-xl-ipucu">{okunan?.ad} <Rozet ton="tamam">{`${String(s.adimlar.length)} adım${s.malzemeSayisi > 0 ? `, ${String(s.malzemeSayisi)} malzeme` : ''}`}</Rozet></p>
          {okunan?.malzemeAlinmadi === true && <p className="tc-xl-ipucu" role="status">Giren malzemeler alınmadı; şablon malzeme taşımaz.</p>}
          {children}
          <DosyaAdimlari durum={durum} sonuc={s} />
        </div>
      )}
    </Pencere>
  );
}
