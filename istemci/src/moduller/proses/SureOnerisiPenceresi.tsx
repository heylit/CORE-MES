import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { SureDegeri, SureOnerileriCevabi, SureOnerisiSatiri } from '#paylasilan/sozlesme/proses-sure-onerisi.ts';
import { DurumKutusu, Dugme, IsaretKutusu, Pencere, Rozet, Tablo, type Sutun } from '../../ortak/arayuz/index.ts';
import { api } from '../../ortak/veri/api.ts';
import { anahtarlar } from './anahtarlar.ts';
import { sayiYaz, type OpSatiri, type SureUygulamasi } from './on-rota-taslak.ts';
import { talasliMi, type TipOzeti } from './on-rota.ts';

const dk = (x: number): string => x.toLocaleString('tr-TR', { maximumFractionDigits: 2 });
const yuzde = (x: number): string => `%${String(Math.round(x * 100))}`;

const BENZER_YOK: Record<Exclude<SureOnerileriCevabi['benzer'], 'tamam'>, string> = {
  'model-yok': 'Kartta 3B model yok',
  'analiz-bekliyor': 'Model henüz incelenmedi',
  'analiz-hatali': 'Model okunamadı',
  'imza-bekliyor': 'Şekil imzası henüz hesaplanmadı',
};
const NEDEN: Record<NonNullable<SureOnerisiSatiri['neden']>, string> = {
  'operasyon-yok': 'Benzer parçalarda bu operasyon yok',
  'olcum-yok': 'Ölçüm yok',
  'yetki-yok': 'Rota görme yetkiniz yok',
};

type Alan = SureUygulamasi['alan'];
type Tip = TipOzeti & { id: number; ad: string };
interface Satir { o: OpSatiri; tip: Tip | undefined; dis: boolean; oneri: SureOnerisiSatiri | null }

const mevcut = (o: OpSatiri, a: Alan): string => (a === 'ayar' ? o.ayarDk : o.birimDk).trim();

// PRS-K3-4: kontrol satırı yalnız talaşlı operasyonların birim toplamıdır (uygulanacak seçimle); bir talaşlı birim boşsa toplam eksiktir
// (null), karşılaştırılmaz. Dış operasyon toplama girmez.
export function talasliBirimToplami(
  operasyonlar: readonly OpSatiri[], tipler: readonly Tip[], secilen: readonly SureUygulamasi[],
): number | null {
  const talasli = operasyonlar.filter((o) => o.sinif !== 'dis' && talasliMi(tipler.find((t) => String(t.id) === o.operasyonTipiId), o.sinif));
  const birimler = talasli.map((o) => secilen.find((u) => u.k === o.k && u.alan === 'birim')?.dk ?? sayiYaz(o.birimDk));
  if (birimler.length === 0 || birimler.some((x) => x === null || Number.isNaN(x))) return null;
  return Math.round(birimler.reduce<number>((t, x) => t + (x ?? 0), 0) * 100) / 100;
}

const kaynakOzeti = (d: SureDegeri): string => {
  const b = d.kaynaklar.map((x) => x.benzerlik);
  const parca = new Set(d.kaynaklar.map((x) => x.malzeme.id)).size;
  return `${String(parca)} benzer parça · benzerlik ${yuzde(Math.max(...b))}${b.length > 1 ? `-${yuzde(Math.min(...b))}` : ''} · ${String(d.olcumAdedi)} ölçüm`;
};

// Süre önerisi (4407, CAPP K3): iç operasyonlara benzer parçaların ölçülmüş ayar ve birim süresi. Seçilenler formdaki alanlara yazılır ve
// önerilen değer satırda saklanır; kaydetmeden hiçbir şey yazılmaz. Talaştan tahmin yalnız parça toplamının kontrolüdür (1195 c).
// Aktarılmış ön rotada pencere yalnız gösterir (salt).
export function SureOnerisiPenceresi({ baslik, malzemeNo, operasyonlar, tipler, salt, uygula, kapat }: {
  baslik: string; malzemeNo: number; operasyonlar: readonly OpSatiri[]; tipler: readonly Tip[]; salt: boolean;
  uygula: (u: SureUygulamasi[]) => void; kapat: () => void;
}) {
  const icler = operasyonlar.filter((o) => o.sinif !== 'dis' && o.operasyonTipiId !== '');
  const metin = new URLSearchParams([['malzemeNo', String(malzemeNo)], ...icler.map((o): [string, string] => ['tip', o.operasyonTipiId])]).toString();
  const sorgu = useQuery({
    queryKey: anahtarlar.sureOnerileri(metin),
    queryFn: () => api.get<SureOnerileriCevabi>(`/proses/sure-onerileri?${metin}`),
  });
  const [secim, secimYaz] = useState<ReadonlyMap<string, boolean>>(new Map());
  const d = sorgu.data;
  const satirlar: Satir[] = operasyonlar.filter((o) => o.operasyonTipiId !== '' || o.sinif === 'dis').map((o) => {
    const sira = icler.indexOf(o);
    return { o, tip: tipler.find((x) => String(x.id) === o.operasyonTipiId), dis: o.sinif === 'dis', oneri: sira < 0 ? null : d?.satirlar[sira] ?? null };
  });
  const anahtar = (s: Satir, a: Alan) => `${s.o.k}:${a}`;
  const deger = (s: Satir, a: Alan) => (a === 'ayar' ? s.oneri?.ayar : s.oneri?.birim) ?? null;
  // Ön seçim: boş alan seçili, elle girilmiş alan seçili değil (üzerine yazılmaz; kullanıcı işaretlerse yazılır).
  const secili = (s: Satir, a: Alan) => !salt && deger(s, a) !== null && (secim.get(anahtar(s, a)) ?? mevcut(s.o, a) === '');
  const secilen = satirlar.flatMap((s) => (['ayar', 'birim'] as const).flatMap((a): SureUygulamasi[] => {
    const v = deger(s, a);
    return v !== null && secili(s, a) ? [{ k: s.o.k, alan: a, dk: v.dk }] : [];
  }));
  const toplam = talasliBirimToplami(operasyonlar, tipler, secilen);
  const hucre = (s: Satir, a: Alan) => {
    if (s.dis) return null;
    const v = deger(s, a);
    const m = mevcut(s.o, a);
    return (
      <span className="tc-proses-sure-hucre">
        <span className="tc-proses-sure-simdi">{m === '' ? 'boş' : `${m} dk`}</span>
        {v === null ? <small>—</small> : (
          <>
            <IsaretKutusu etiket={`${dk(v.dk)} dk`} aria-label={`OP ${s.o.opNo} ${a === 'ayar' ? 'ayar' : 'birim'} ${dk(v.dk)} dk uygula`}
              checked={secili(s, a)} disabled={salt} onChange={(e) => { secimYaz((x) => new Map(x).set(anahtar(s, a), e.target.checked)); }} />
            {v.azOlcum && <Rozet ton="uyari" gorunum="cizgi">Az ölçüm</Rozet>}
            {m !== '' && !secili(s, a) && !salt && <small>elle girilmiş, korunur</small>}
          </>
        )}
      </span>
    );
  };
  const sutunlar: Sutun<Satir>[] = [
    {
      anahtar: 'op', baslik: 'Operasyon', kartTamSatir: true, hucre: (s) => (
        <span className="tc-proses-benzer-parca">
          <b>OP {s.o.opNo} · {s.tip === undefined ? (s.o.tanim || 'Operasyon') : `${s.tip.kod} · ${s.tip.ad}`}</b>
          {s.o.tanim !== '' && s.tip !== undefined && <small>{s.o.tanim}</small>}
        </span>
      ),
    },
    { anahtar: 'ayar', baslik: 'Ayar (dk)', kartTamSatir: true, hucre: (s) => hucre(s, 'ayar') },
    { anahtar: 'birim', baslik: 'Birim (dk/adet)', kartTamSatir: true, hucre: (s) => hucre(s, 'birim') },
    {
      anahtar: 'kaynak', baslik: 'Kaynak', kartTamSatir: true, hucre: (s) => {
        if (s.dis) return <small className="tc-proses-oneri-neden">Dış operasyon: süre önerilmez</small>;
        const v = s.oneri?.birim ?? s.oneri?.ayar ?? null;
        const n = s.oneri?.neden ?? null;
        if (v === null) return <small className="tc-proses-oneri-neden">{n === null ? '' : NEDEN[n]}</small>;
        return <span className="tc-proses-oneri-neden">{kaynakOzeti(v)}</span>;
      },
    },
  ];
  const ayrinti = (s: Satir) => {
    const v = s.oneri?.birim ?? s.oneri?.ayar ?? null;
    if (v === null || v.kaynaklar.length === 0) return null;
    return (
      <ul className="tc-proses-sure-kaynaklar">
        {v.kaynaklar.map((x) => (
          <li key={`${String(x.malzeme.id)}-${String(x.opNo)}`}>
            <b>{x.malzeme.kod}</b> OP {x.opNo} · benzerlik {yuzde(x.benzerlik)} · ölçülen {dk(x.olcumDk)} dk ({x.olcumAdedi} ölçüm)
          </li>
        ))}
      </ul>
    );
  };
  const t = d?.tahmin ?? null;
  const disinda = t !== null && toplam !== null && (toplam < t.altDk || toplam > t.ustDk);
  return (
    <Pencere acik kapat={kapat} baslik={`Süre önerisi · ${baslik}`} tur="yan" genis
      alt={(
        <>
          <Dugme onClick={kapat}>Kapat</Dugme>
          {!salt && (
            <Dugme tur="birincil" simge="check" disabled={secilen.length === 0} onClick={() => { uygula(secilen); kapat(); }}>
              {secilen.length === 0 ? 'Seçilenleri uygula' : `${String(secilen.length)} süreyi uygula`}
            </Dugme>
          )}
        </>
      )}>
      <div className="tc-proses-benzer">
        <p className="tc-proses-not">
          Şekli en çok benzeyen parçaların tezgâhta ölçülmüş süreleri (son 5 ölçümün ortancası). Boş alanlar seçili gelir; uygulanan süre kaydedince ön rotaya, aktarımla rota taslağına gider.
        </p>
        {salt && <p className="tc-proses-uyari" data-ton="bilgi" role="status">Ön rota rotaya aktarıldı; süreler yalnız görüntülenir.</p>}
        {d !== undefined && d.benzer !== 'tamam' && (
          <p className="tc-proses-uyari" data-ton="uyari" role="status">{`Benzer parça bulunamadı: ${BENZER_YOK[d.benzer]}.`}</p>
        )}
        {sorgu.isPending ? <DurumKutusu durum="yukleniyor" />
          : sorgu.isError ? <DurumKutusu durum="hata" hata={sorgu.error} yenile={() => { void sorgu.refetch(); }} />
          : <Tablo etiket="Süre önerisi" sutunlar={sutunlar} satirlar={satirlar} satirAnahtari={(s) => s.o.k} ayrinti={ayrinti} bosMesaj="Ön rotada operasyon yok." />}
        {d !== undefined && (
          <div className="tc-proses-sure-kontrol" role="status" aria-label="Parça toplamı">
            <b>Parça toplamı</b>
            <span>Talaşlı birim toplamı (uygulandıktan sonra): {toplam === null ? 'eksik, bir talaşlı operasyonun birim süresi boş' : `${dk(toplam)} dk`}</span>
            <span>
              {t === null ? 'Talaştan süre tahmini yok.'
                : `Talaştan tahmin ${dk(t.altDk)}-${dk(t.ustDk)} dk · ${t.kalibre ? `kalibre, ${String(t.n)} ölçülmüş parça${t.hataYuzde === null ? '' : `, hata %${String(Math.round(t.hataYuzde))}`}` : 'kalibresiz, geniş aralık'}`}
            </span>
            {disinda && <span className="tc-proses-uyari" data-ton="uyari">Toplam tahmin aralığının dışında; benzer parça daha büyük ya da küçük olabilir. Tahmin operasyona yazılmaz.</span>}
          </div>
        )}
      </div>
    </Pencere>
  );
}
