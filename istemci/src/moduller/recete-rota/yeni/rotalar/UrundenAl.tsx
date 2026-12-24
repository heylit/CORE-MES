import { useState } from 'react';
import { Dugme, Girdi, IsaretKutusu, Pencere, Rozet } from '../../../../ortak/arayuz/index.ts';
import { sayi } from '../bicim.ts';
import { disKontrolMu, fasonMu, sirali, urunAra, type Adim, type Malzeme } from './kurallar.ts';
import { OpCipi, OpSeridi } from './OpSeridi.tsx';
import { fasonAdi, renkSinifi, type RotaEkrani } from './ortak.tsx';
import { kapaliyiCikar, KONUM_ADI, urunleriSirala, type EklemeKonumu } from './sablonSecimi.ts';

const EN_COK_SATIR = 40;
const EN_COK_CIP = 10;

// Başka ürünün rotasından adım alma: ürün aranır, istenen adımlar işaretlenir; istasyon ve süreler o üründen gelir. Boş rotada konum
// sorulmaz. Talimat, şartname ve ekipman gelmez: onlar kaynak ürünün adımına bağlıdır.
export function UrundenAlPenceresi({ r, urunId, kapat, seciliId = null }: { r: RotaEkrani; urunId: string; kapat: () => void; seciliId?: string | null }) {
  const { duzen } = r;
  const { h } = duzen;
  const varOlan = duzen.adimlar(urunId).length;
  const bos = varOlan === 0;
  const [ara, setAra] = useState('');
  const [kaynak, setKaynak] = useState<string | null>(null);
  // İşaret kaldırılanlar tutulur: ürün değişince bütün adımlar yeniden işaretli gelir.
  const [cikan, setCikan] = useState<ReadonlySet<string>>(new Set());
  const [malzeme, setMalzeme] = useState(bos);
  const [konum, setKonum] = useState<EklemeKonumu>(seciliId === null ? 'sona' : 'sonra');
  const hedef = h.malzeme.get(urunId);
  const rotalilar = hedef ? urunleriSirala(hedef, [...h.malzeme.values()].filter((m) => m.id !== urunId && duzen.kaynakAdimlari(m.id).length > 0)) : [];
  const uyan = rotalilar.filter((x) => urunAra(x.urun, ara));
  const liste = uyan.slice(0, EN_COK_SATIR);
  const s: Malzeme | null = (liste.find((x) => x.urun.id === kaynak) ?? liste[0])?.urun ?? null;
  const adimlar = s ? sirali(duzen.kaynakAdimlari(s.id)) : [];
  const kapaliMi = (a: Adim): boolean => h.op.get(a.opId)?.aktif !== true;
  const alinan = adimlar.filter((a) => !kapaliMi(a) && !cikan.has(a.id));
  const urunSec = (id: string) => { setKaynak(id); setCikan(new Set()); };
  const isaretle = (a: Adim, ac: boolean) => { const y = new Set(cikan); if (ac) y.delete(a.id); else y.add(a.id); setCikan(y); };
  const serit = (m: Malzeme) => sirali(duzen.kaynakAdimlari(m.id)).map((a) => {
    const op = h.op.get(a.opId);
    return { anahtar: a.id, kod: op?.abbr ?? op?.code ?? '?', renk: renkSinifi(a.stationId) };
  });
  const yer = (a: Adim): string => {
    if (disKontrolMu(a)) return 'dış kontrol';
    if (fasonMu(a)) return `dış üretim: ${fasonAdi(duzen.durum.fasonFirms, a.fasonId)}`;
    const ist = a.stationId === null ? null : h.istasyon.get(a.stationId);
    return ist ? `${ist.code} ${ist.name}` : 'istasyon yok';
  };
  // Gelmeyecek olan, almadan önce adımın altında yazar; malzemenin adı bilinmez (kapalı kart listede yoktur), sayısı yazar.
  const notlari = (a: Adim): string[] => {
    const { adim, notlar } = kapaliyiCikar(a, h.acik);
    const kart = a.ins.length + a.outs.length - adim.ins.length - adim.outs.length;
    return malzeme && kart > 0 ? [...notlar, `${String(kart)} kapalı malzeme kartı gelmez`] : notlar;
  };
  const sure = (a: Adim): string => (fasonMu(a) || disKontrolMu(a)
    ? (a.terminGun === null ? 'termin yok' : `${sayi(a.terminGun)} gün`)
    : `hazırlık ${a.setup === null ? '–' : sayi(a.setup)} · işlem ${a.proc === null ? '–' : sayi(a.proc)} dk`);
  const uygula = () => {
    if (s && duzen.urundenAl(urunId, s.id, new Set(alinan.map((a) => a.id)), { malzeme, konum: bos ? 'yerine' : konum, seciliId })) kapat();
  };
  return (
    <Pencere acik genis kapat={kapat} baslik="Başka üründen adım al" alt={(
      <>
        <Dugme tur="ikincil" onClick={kapat}>Vazgeç</Dugme>
        <Dugme tur="birincil" simge="layers" disabled={alinan.length === 0} onClick={uygula}>{`${String(alinan.length)} adımı al`}</Dugme>
      </>
    )}>
      <div className="tc-rr1-ua">
        <section className="tc-rr1-ua-urunler" aria-label="Kaynak ürün">
          <Girdi etiket="Ürün ara" type="search" value={ara} onChange={(e) => { setAra(e.target.value); setKaynak(null); setCikan(new Set()); }} placeholder="kod ya da ad" />
          {liste.length === 0 && <p className="tc-rr1-ipucu">{rotalilar.length === 0 ? 'Rotası olan başka ürün yok.' : 'Aramaya uyan ürün yok.'}</p>}
          <div className="tc-rr1-sb-liste" role="radiogroup" aria-label="Rotası olan ürünler">
            {liste.map(({ urun: m, ortak }) => {
              const rev = duzen.kaynakRev(m.id);
              return (
                <button key={m.id} type="button" role="radio" aria-checked={m.id === s?.id} className="tc-rr1-sb-satir" onClick={() => { urunSec(m.id); }}>
                  <span className="tc-rr1-sb-ad"><b>{m.code}</b> {m.name}
                    <Rozet ton={rev ? 'tamam' : 'uyari'} gorunum="cizgi">{rev ? `Rev ${rev.no}` : 'yalnız taslak'}</Rozet>
                    {ortak > 0 && ortak === rotalilar[0]?.ortak && <Rozet ton="pasif" gorunum="cizgi">adı benziyor</Rozet>}</span>
                  <span className="tc-rr1-sb-ad"><OpSeridi ogeler={serit(m).slice(0, EN_COK_CIP)} etiket={`${m.code} operasyonları`} />
                    <small className="tc-rr1-ipucu">{`${String(serit(m).length)} adım`}</small></span>
                </button>
              );
            })}
          </div>
          {uyan.length > liste.length && <p className="tc-rr1-ipucu">{`${String(uyan.length)} üründen ilk ${String(EN_COK_SATIR)}; aramayı daralt.`}</p>}
        </section>
        {s && (
          <section className="tc-rr1-ua-adimlar" aria-label="Alınacak adımlar">
            <header className="tc-rr1-sb-baslik">
              <h4>{s.code}</h4>
              <Dugme tur="ikincil" onClick={() => { setCikan(alinan.length === 0 ? new Set() : new Set(adimlar.map((a) => a.id))); }}>{alinan.length === 0 ? 'Hepsini işaretle' : 'İşaretleri kaldır'}</Dugme>
            </header>
            <ol className="tc-rr1-sb-adimlar">
              {adimlar.map((a) => {
                const op = h.op.get(a.opId);
                const kapali = kapaliMi(a);
                return (
                  <li key={a.id}>
                    <label className="tc-rr1-ua-adim">
                      <input type="checkbox" checked={!kapali && !cikan.has(a.id)} disabled={kapali} onChange={(e) => { isaretle(a, e.target.checked); }} />
                      <OpCipi kod={op?.abbr ?? op?.code ?? '?'} renk={renkSinifi(a.stationId)} />
                      <span className="tc-rr1-sb-adimad">{`OP ${String(a.seq)} ${duzen.opAdi(a.opId) ?? a.name}`}<small>{kapali ? 'operasyon kullanıma kapalı, alınmaz' : yer(a)}</small>
                        {!kapali && notlari(a).map((n) => <small key={n} className="tc-rr1-ua-uyari">{n}</small>)}</span>
                      <span className="tc-rr1-sb-sure">{sure(a)}</span>
                    </label>
                  </li>
                );
              })}
            </ol>
            <IsaretKutusu etiket="Malzemeleri de al" checked={malzeme} onChange={(e) => { setMalzeme(e.target.checked); }} />
            {!bos && (
              <fieldset className="tc-rr1-sb-konum">
                <legend>Nereye eklensin?</legend>
                {(Object.keys(KONUM_ADI) as EklemeKonumu[]).map((k) => (
                  <label key={k}>
                    <input type="radio" name="urunden-konumu" value={k} checked={konum === k} disabled={k === 'sonra' && seciliId === null} onChange={() => { setKonum(k); }} /> {KONUM_ADI[k]}
                  </label>
                ))}
                {seciliId === null && <p className="tc-rr1-ipucu">Seçili adımdan sonraya eklemek için önce tabloda adımın adına dokunup panelini açın.</p>}
                {konum === 'yerine' && <p className="tc-rr1-ua-uyari" role="status">{`Var olan ${String(varOlan)} adım silinir; Geri al ile döner.`}</p>}
              </fieldset>
            )}
            <p className="tc-rr1-ipucu">İstasyon ve süreler bu üründen gelir. Talimat, şartname ve ekipman gelmez. Birden çok rotası olan üründe Standart rota kullanılır.</p>
          </section>
        )}
      </div>
    </Pencere>
  );
}
