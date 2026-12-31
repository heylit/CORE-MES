import { Link } from 'react-router-dom';
import { Dugme, GitBaglantisi, Kart } from '../../../../ortak/arayuz/index.ts';
import { sayi } from './sayilar.ts';
import type { DurumSutunu, KartDurumu, SutunTuru } from './kart-durumu.tsx';
import type { FiyatSayisi } from './Kunye.tsx';

// sayi: üstteki sayının adı; soru: listenin başlığı, sayıyı yinelemez, açar.
const AD: Readonly<Record<SutunTuru, { sayi: string; soru: string }>> = {
  stok: { sayi: 'Stokta serbest', soru: 'Nerede duruyor' }, ayrilan: { sayi: 'İşlere ayrılan', soru: 'Hangi işe ayrıldı' },
  gelecek: { sayi: 'Gelecek', soru: 'Ne zaman geliyor' }, uretim: { sayi: 'Üretimde', soru: 'Hangi iş emrinde' },
  siparis: { sayi: 'Satış siparişi', soru: 'Kime söz verildi' }, hareket: { sayi: '', soru: 'Son hareketler' },
};

function Sayi({ s }: { s: DurumSutunu }) {
  const ad = AD[s.tur].sayi;
  const deger = s.hal === 'hata' ? 'Okunamadı' : s.deger ?? '—';
  const birim = s.hal === 'hazir' && s.deger !== null ? s.birim : '';
  return (
    <div data-tur={s.tur}>
      <dt><Link className="tc-ms-sayi-git" to={s.git} {...(s.hal === 'yukleniyor' ? {} : { 'aria-label': [ad, deger, birim].filter(Boolean).join(' ') })}>{ad}</Link></dt>
      <dd>{s.hal === 'yukleniyor' ? <><b aria-hidden="true">…</b><span className="tc-gizli-etiket">Yükleniyor</span></> : <><b data-hata={s.hal === 'hata' ? '' : undefined}>{deger}</b> {birim}</>}</dd>
      <dd className="tc-ms-sayi-not">{s.notlar.filter(Boolean).map((n, i) => <span key={i}>{n}</span>)}</dd>
    </div>
  );
}

// Malzemenin durumu bir bakışta: en çok dört sayı, altında aynı renklerle eldekinin ayrılanı, ayrılmamışı ve yoldaki.
export function DurumSayilari({ d, sonAlis, birim }: { d: KartDurumu; sonAlis: FiyatSayisi | null; birim: string }) {
  if (d.hal === 'gizli') return null;
  if (d.hal === 'bos') {
    return (
      <div className="tc-ms-durum-bos" role="group" aria-label="Kısa durum">
        <b>{d.bosBaslik}</b>{d.bosMetin && <span>{d.bosMetin}</span>}
        {d.bosNotlar.filter(Boolean).map((n, i) => <span key={i}>{n}</span>)}
        {sonAlis && <span>{`Son alış ${sonAlis.deger} ${sonAlis.birim}, ${sonAlis.not}`}</span>}
        {d.yerTanimla}
      </div>
    );
  }
  const c = d.cubuk;
  // Okunamayan ya da toplanamayan gelecek çubukta yoktur, sıfır diye de söylenmez.
  const gelecek = c?.gelecek ?? 0;
  const toplam = c ? c.ayrilan + c.ayrilmamis + gelecek : 0;
  const oran = (n: number) => `${String((n / toplam) * 100)}%`;
  const m = (n: number) => `${sayi(n)}${birim ? ` ${birim}` : ''}`;
  return (
    <div className="tc-ms-durum" role="group" aria-label="Kısa durum">
      <dl>
        {d.sutunlar.filter((s) => s.sayida).map((s) => <Sayi key={s.tur} s={s} />)}
        {sonAlis && <div data-tur="fiyat"><dt>Son alış</dt><dd><b>{sonAlis.deger}</b> {sonAlis.birim}</dd><dd className="tc-ms-sayi-not"><span>{sonAlis.not}</span></dd></div>}
      </dl>
      {c && toplam > 0 && (
        <svg className="tc-ms-cubuk" role="img" aria-label={`Eldekinin ${m(c.ayrilan)} kadarı ayrılmış, ${m(c.ayrilmamis)} kadarı ayrılmamış${c.gelecek === null ? '' : `; ${m(c.gelecek)} gelecek`}`}>
          {([['ayrilan', 0, c.ayrilan], ['ayrilmamis', c.ayrilan, c.ayrilmamis], ['gelecek', c.ayrilan + c.ayrilmamis, gelecek]] as const).filter(([, , n]) => n > 0)
            .map(([ne, bas, n]) => <line key={ne} data-ne={ne} x1={oran(bas)} x2={oran(bas + n)} y1="50%" y2="50%" />)}
        </svg>
      )}
    </div>
  );
}

function Liste({ s }: { s: DurumSutunu }) {
  const ad = AD[s.tur].soru;
  return (
    <section className="tc-ms-liste-bolum" data-tur={s.tur} aria-label={ad}>
      <h3>{ad}</h3>
      {s.hal === 'yukleniyor' ? <p className="tc-ms-not" role="status">Yükleniyor</p>
        : s.hal === 'hata' ? <p className="tc-ms-not" role="status">Okunamadı <Dugme simge="rotate" onClick={s.yenile}>Yenile</Dugme></p>
        : s.satirlar.length === 0 ? s.bosMetin && <p className="tc-ms-not">{s.bosMetin}</p> : (
          <ul className="tc-ms-liste">
            {s.satirlar.map((r) => (
              <li key={r.anahtar}>
                <span><b>{r.sol}</b>{r.alt ? <small>{r.alt}</small> : null}</span>
                <span className="tc-ms-liste-sag"><b>{r.sag}</b>{r.sagAlt ? <small>{r.sagAlt}</small> : null}</span>
              </li>
            ))}
          </ul>
        )}
      {s.dip && <div className="tc-ms-not">{s.dip}</div>}
      {s.daha && <GitBaglantisi to={s.daha.yol}>{s.daha.metin}</GitBaglantisi>}
    </section>
  );
}

export function DurumListeleri({ d }: { d: KartDurumu }) {
  if (d.hal !== 'dolu') return null;
  return (
    <Kart>
      <div className="tc-ms-listeler">{d.sutunlar.map((s) => <Liste key={s.tur} s={s} />)}</div>
      {d.yerTanimla && <p className="tc-ms-not">Depo yeri tanımlı değil. {d.yerTanimla}</p>}
    </Kart>
  );
}
