import { useMemo, useState, type ReactNode } from 'react';
import { Dugme, Girdi, IsaretKutusu, Rozet, Simge } from '../../../../ortak/arayuz/index.ts';
import { sayi } from '../bicim.ts';
import { disKontrolAdi, disKontrolMu, fasonMu, kucuk, sirali, type Adim } from './kurallar.ts';
import { AdimOzetSatiri } from './AdimOzeti.tsx';
import { OpCipi, OpSeridi, sablonSeridi, type SeritOgesi } from './OpSeridi.tsx';
import { fasonAdi, renkSinifi, type RotaEkrani } from './ortak.tsx';
import {
  kapaliyiCikar, kaynaklariKur, kaynaklariSuz, katalogSuresi, KAYNAK_TURU_ADI, sablonAdimindan, sablonDegeri, type KaynakTuru, type RotaKaynagi, type RotaSablonu,
} from './sablonSecimi.ts';
import { useRotaSablonlari } from './sablonVerisi.ts';

const EN_COK_SATIR = 40;
const EN_COK_CIP = 10;
const SUZGECLER: readonly (readonly [KaynakTuru | 'hepsi', string])[] = [['hepsi', 'Hepsi'], ['sablon', KAYNAK_TURU_ADI.sablon], ['urun', KAYNAK_TURU_ADI.urun]];

export const kullanimMetni = (s: RotaSablonu): string => (s.kullanim.revizyon > 0 ? `${String(s.kullanim.revizyon)} kez kullanıldı` : 'henüz kullanılmadı');

// 5088: rotaya nereden başlanacağı tek seçimdir. Şablonlar ve rotası olan ürünler aynı listede aranır; boş rota ekranı ve dolu taslağa
// ekleme penceresi aynı seçimi kullanır. Arama ve süzgeç değişince eşleşen ilk satır seçilidir, ana düğme hep ekranda görünen seçimi uygular.
export function useKaynakSecimi(r: RotaEkrani, urunId: string, malzemeVarsayilan: boolean) {
  const { duzen } = r;
  const { h } = duzen;
  const sorgu = useRotaSablonlari();
  const [ara, setAra] = useState('');
  const [suzgec, setSuzgec] = useState<KaynakTuru | 'hepsi'>('hepsi');
  const [anahtar, setAnahtar] = useState<string | null>(null);
  // İşaret kaldırılanlar tutulur: kaynak değişince bütün adımlar yeniden işaretli gelir.
  const [cikan, setCikan] = useState<ReadonlySet<string>>(new Set());
  const [malzeme, setMalzeme] = useState(malzemeVarsayilan);
  const hedef = h.malzeme.get(urunId);
  // Liste kayıtlı durumdan kurulur ve yalnız o değişince yenilenir: her tuşta bütün ürünlerin adımlarını okumak yavaştır.
  const kaynaklar = useMemo(
    () => (hedef ? kaynaklariKur(hedef, sorgu.data ?? [], [...h.malzeme.values()], duzen.kaynakAdimlari, (id) => h.op.get(id)) : []),
    [hedef, sorgu.data, h],
  );
  const uyan = useMemo(() => kaynaklariSuz(kaynaklar, ara, 'hepsi'), [kaynaklar, ara]);
  const suzulen = suzgec === 'hepsi' ? uyan : uyan.filter((x) => x.tur === suzgec);
  const secili = suzulen.find((x) => x.anahtar === anahtar) ?? suzulen[0] ?? null;
  const adimlar = secili?.tur === 'urun' ? sirali(duzen.kaynakAdimlari(secili.urun.id)) : [];
  const alinan = adimlar.filter((a) => h.op.get(a.opId)?.aktif === true && !cikan.has(a.id));
  const sec = (k: string) => { setAnahtar(k); setCikan(new Set()); };
  const sifirla = () => { setAnahtar(null); setCikan(new Set()); };
  return {
    r, sorgu, kaynaklar, uyan, suzulen, secili, sec, adimlar, alinan, cikan, setCikan, malzeme, setMalzeme, ara, suzgec,
    araYaz: (m: string) => { setAra(m); sifirla(); },
    suzgecYaz: (t: KaynakTuru | 'hepsi') => { setSuzgec(t); sifirla(); },
    // Uygulanabilir seçim yoksa ana düğme kapalıdır. Şablonlar okununca kendiliğinden gelen seçim değişebilir: o ana kadar yalnız
    // kullanıcının dokunduğu kaynak uygulanır.
    uygun: secili !== null && (!sorgu.isPending || anahtar !== null) && (secili.tur === 'sablon' || alinan.length > 0),
  };
}
export type KaynakSecimi = ReturnType<typeof useKaynakSecimi>;

function KaynakSatiri({ k, s }: { k: KaynakSecimi; s: RotaKaynagi }) {
  const { duzen } = k.r;
  const serit: SeritOgesi[] = s.tur === 'sablon' ? sablonSeridi(s.sablon, (id) => duzen.h.op.get(id)) : sirali(duzen.kaynakAdimlari(s.urun.id)).map((a) => {
    const op = duzen.h.op.get(a.opId);
    return { anahtar: a.id, kod: op?.abbr ?? op?.code ?? '?', renk: renkSinifi(a.stationId) };
  });
  const rev = s.tur === 'urun' ? duzen.kaynakRev(s.urun.id) : null;
  const ad = s.tur === 'sablon' ? s.sablon.ad : s.urun.code;
  return (
    <button type="button" role="radio" aria-checked={k.secili?.anahtar === s.anahtar} className="tc-rr1-sb-satir" onClick={() => { k.sec(s.anahtar); }}>
      <span className="tc-rr1-sb-ad">
        <Simge ad={s.tur === 'sablon' ? 'route' : 'box'} boyut="k" /><b>{ad}</b>{s.tur === 'urun' && <span>{s.urun.name}</span>}
        {s.oneri !== null && <span title={s.oneri}><Rozet ton="tamam">{s.tur === 'sablon' ? 'önerilen' : 'benzer ürün'}</Rozet></span>}
        {s.tur === 'sablon' && s.sablon.varsayilan && <Rozet ton="pasif" gorunum="cizgi">varsayılan</Rozet>}
        {s.tur === 'urun' && rev === null && <Rozet ton="uyari" gorunum="cizgi">yalnız taslak</Rozet>}
      </span>
      <OpSeridi ogeler={serit.slice(0, EN_COK_CIP)} etiket={`${ad} operasyonları`} />
      <small className="tc-rr1-ipucu">{`${s.tur === 'sablon' ? 'Şablon' : 'Ürün rotası'} · ${String(serit.length)} adım${s.tur === 'sablon' ? ` · ${kullanimMetni(s.sablon)}` : rev ? ` · Rev ${rev.no}` : ''}`}</small>
    </button>
  );
}

export function KaynakListesi({ k }: { k: KaynakSecimi }) {
  const liste = k.suzulen.slice(0, EN_COK_SATIR);
  const oneriler = k.ara.trim() === '' ? liste.filter((x) => x.oneri !== null) : [];
  const kalan = liste.filter((x) => !oneriler.includes(x));
  return (
    <section className="tc-rr1-ua-urunler" aria-label="Kaynak rota">
      <Girdi etiket="Şablon ya da ürün ara" type="search" value={k.ara} onChange={(e) => { k.araYaz(e.target.value); }} placeholder="ad, kod ya da operasyon" />
      <span className="tc-rr1-seg" role="group" aria-label="Kaynak türü">
        {SUZGECLER.map(([t, ad]) => (
          <button key={t} type="button" aria-pressed={k.suzgec === t} onClick={() => { k.suzgecYaz(t); }}>
            {`${ad} (${String(t === 'hepsi' ? k.uyan.length : k.uyan.filter((x) => x.tur === t).length)})`}
          </button>
        ))}
      </span>
      {k.sorgu.isPending && <span className="tc-rr1-ipucu">Şablonlar okunuyor…</span>}
      {k.sorgu.isError && (
        <span className="tc-rr1-ipucu" role="status">
          <Simge ad="alert" boyut="k" /> Şablonlar okunamadı. Ürün rotaları yine seçilebilir.{' '}
          <Dugme tur="ikincil" simge="rotate" onClick={() => { void k.sorgu.refetch(); }}>Yeniden dene</Dugme>
        </span>
      )}
      {liste.length === 0 && !k.sorgu.isPending && (
        <p className="tc-rr1-ipucu">{k.ara.trim() !== '' ? 'Aramaya uyan yok.' : k.suzgec === 'sablon' ? 'Kullanımda rota şablonu yok.' : k.suzgec === 'urun' ? 'Rotası olan başka ürün yok.' : 'Şablon ya da rotası olan başka ürün yok.'}</p>
      )}
      <div className="tc-rr1-sb-liste" role="radiogroup" aria-label="Şablonlar ve ürün rotaları">
        {oneriler.length > 0 && <small className="tc-rr1-ipucu">Ürün adına ve kullanıma göre önerilen</small>}
        {oneriler.map((s) => <KaynakSatiri key={s.anahtar} k={k} s={s} />)}
        {oneriler.length > 0 && kalan.length > 0 && <small className="tc-rr1-ipucu">Ötekiler</small>}
        {kalan.map((s) => <KaynakSatiri key={s.anahtar} k={k} s={s} />)}
      </div>
      {k.suzulen.length > liste.length && <p className="tc-rr1-ipucu">{`${String(k.suzulen.length)} rotadan ilk ${String(EN_COK_SATIR)}; aramayı daralt.`}</p>}
    </section>
  );
}

// Şablonun OP numarası sırasından (10, 20, ...) tahminidir; şablonda yazılı olmayan istasyon ve süre katalogdandır.
function SablonAdimlari({ r, s, baslangic }: { r: RotaEkrani; s: RotaSablonu; baslangic: boolean }) {
  const degerli = s.adimlar.some((x) => sablonDegeri(x) !== null);
  return (
    <>
      {s.aciklama && <p>{s.aciklama}</p>}
      <ol className="tc-rr1-sb-adimlar" aria-label={`${s.ad} adımları`}>
        {[...s.adimlar].sort((a, b) => a.sira - b.sira).map((x, i) => {
          const op = r.duzen.h.op.get(String(x.operasyonTipi.id));
          if (op && sablonDegeri(x) !== null) {
            const { adim, katalogdan, notlar } = sablonAdimindan(x, op, String(x.sira), r.duzen.h);
            return <AdimOzetSatiri key={x.sira} durum={r.duzen.durum} a={{ ...adim, seq: (i + 1) * 10 }} katalogdan={katalogdan}
              ek={notlar.map((n) => <small key={n} className="tc-rr1-ua-uyari">{n}</small>)} />;
          }
          const ist = op?.stationId ? r.duzen.h.istasyon.get(op.stationId) ?? null : null;
          return (
            <li key={x.sira} className="tc-rr1-ua-adim">
              <span className="tc-rr1-sb-opno">{`OP ${String((i + 1) * 10)}`}</span>
              <OpCipi kod={op?.abbr ?? x.operasyonTipi.kod} renk={renkSinifi(op?.stationId ?? null)} />
              <span className="tc-rr1-sb-adimad">
                {x.ad}
                <small>{!op ? 'katalogda yok, eklenmez' : ist ? <>{`${ist.code} ${ist.name}`} <i>katalogdan, tahmini</i></> : 'katalogda istasyon yok'}</small>
              </span>
              <span className="tc-rr1-sb-sure">{op ? katalogSuresi(op) : ''}</span>
            </li>
          );
        })}
      </ol>
      <p className="tc-rr1-ipucu">{`${degerli ? 'Şablonda yazılı olmayan istasyon ve süreler' : 'İstasyon ve süreler'} operasyon kataloğundan gelir; ${baslangic ? 'başladıktan' : 'ekledikten'} sonra değiştirirsin.`}</p>
    </>
  );
}

function UrunAdimlari({ k, kod }: { k: KaynakSecimi; kod: string }) {
  const { duzen } = k.r;
  const { h } = duzen;
  const isaretle = (a: Adim, ac: boolean) => { const y = new Set(k.cikan); if (ac) y.delete(a.id); else y.add(a.id); k.setCikan(y); };
  const yer = (a: Adim): string => {
    if (disKontrolMu(a)) return kucuk(disKontrolAdi(a));
    if (fasonMu(a)) return `dış üretim: ${fasonAdi(duzen.durum.fasonFirms, a.fasonId)}`;
    const ist = a.stationId === null ? null : h.istasyon.get(a.stationId);
    return ist ? `${ist.code} ${ist.name}` : 'istasyon yok';
  };
  // Gelmeyecek olan, almadan önce adımın altında yazar; malzemenin adı bilinmez (kapalı kart listede yoktur), sayısı yazar.
  const notlari = (a: Adim): string[] => {
    const { adim, notlar } = kapaliyiCikar(a, h.acik);
    const kart = a.ins.length + a.outs.length - adim.ins.length - adim.outs.length;
    return k.malzeme && kart > 0 ? [...notlar, `${String(kart)} kapalı malzeme kartı gelmez`] : notlar;
  };
  const sure = (a: Adim): string => (fasonMu(a) || disKontrolMu(a)
    ? (a.terminGun === null ? 'termin yok' : `${sayi(a.terminGun)} gün`)
    : `hazırlık ${a.setup === null ? '–' : sayi(a.setup)} · işlem ${a.proc === null ? '–' : sayi(a.proc)} dk`);
  const hicbiri = k.alinan.length === 0;
  return (
    <>
      <span className="tc-rr1-sb-dugmeler">
        <IsaretKutusu etiket="Malzemeleri de al" checked={k.malzeme} onChange={(e) => { k.setMalzeme(e.target.checked); }} />
        <Dugme tur="ikincil" onClick={() => { k.setCikan(hicbiri ? new Set() : new Set(k.adimlar.map((a) => a.id))); }}>{hicbiri ? 'Hepsini işaretle' : 'İşaretleri kaldır'}</Dugme>
      </span>
      <ol className="tc-rr1-sb-adimlar" aria-label={`${kod} adımları`}>
        {k.adimlar.map((a) => {
          const op = h.op.get(a.opId);
          const kapali = op?.aktif !== true;
          return (
            <li key={a.id}>
              <label className="tc-rr1-ua-adim">
                <input type="checkbox" checked={!kapali && !k.cikan.has(a.id)} disabled={kapali} onChange={(e) => { isaretle(a, e.target.checked); }} />
                <OpCipi kod={op?.abbr ?? op?.code ?? '?'} renk={renkSinifi(a.stationId)} />
                <span className="tc-rr1-sb-adimad">{`OP ${String(a.seq)} ${duzen.opAdi(a.opId) ?? a.name}`}<small>{kapali ? 'operasyon kullanıma kapalı, alınmaz' : yer(a)}</small>
                  {!kapali && notlari(a).map((n) => <small key={n} className="tc-rr1-ua-uyari">{n}</small>)}</span>
                <span className="tc-rr1-sb-sure">{sure(a)}</span>
              </label>
            </li>
          );
        })}
      </ol>
      <p className="tc-rr1-ipucu">İstasyon ve süreler bu üründen gelir. Talimat, şartname ve ekipman gelmez. Birden çok rotası olan üründe Standart rota kullanılır.</p>
    </>
  );
}

// Seçilen kaynağın adımları; `eylem` boş rota ekranında "Başla", pencerede eklenecek yerdir.
export function KaynakAyrintisi({ k, eylem, children }: { k: KaynakSecimi; eylem?: ReactNode; children?: ReactNode }) {
  const s = k.secili;
  if (s === null) return null;
  const ad = s.tur === 'sablon' ? s.sablon.ad : s.urun.code;
  return (
    <section className="tc-rr1-ua-adimlar" aria-label={`Seçilen: ${ad}`}>
      <header className="tc-rr1-sb-baslik">
        <h4>{ad}{s.tur === 'urun' && <small>{` ${s.urun.name}`}</small>}</h4>
        {eylem}
      </header>
      {children}
      {s.tur === 'sablon' ? <SablonAdimlari r={k.r} s={s.sablon} baslangic={eylem !== undefined} /> : <UrunAdimlari k={k} kod={s.urun.code} />}
    </section>
  );
}
