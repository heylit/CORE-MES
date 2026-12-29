import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { Dugme, Simge } from '../../../../ortak/arayuz/index.ts';
import type { KapasiteIstasyonu, KapasiteOperasyonu, KapasiteUrunu, UrunKapasitesiCevabi } from '#paylasilan/sozlesme/urun-kapasitesi.ts';
import { vardiyaAdedi, type OperasyonSonucu, type UrunSonucu } from '#paylasilan/urun-kapasitesi.ts';
import { OLCUM_ADI, ayKisa, ayUzun, etkinlikOrani, farkYaz, kesirli, opAdi, sayi, talebi, topla, type GosterilenAy } from './kurallar.ts';

const YOK = '—';
// Fark planın yüzde 10'undan azsa pay dardır.
const DAR_PAY = 0.1;
type Hucre = (t: number) => ReactNode;
type Ton = (t: number) => string | undefined;
const saat = (dk: number): string => sayi(dk / 60);

function IcSatir({ ad, aylar, hucre, toplam = null, ton }: { ad: string; aylar: readonly GosterilenAy[]; hucre: Hucre; toplam?: ReactNode; ton?: Ton }) {
  return (
    <tr className="tc-ykp-ic">
      <th scope="row">{ad}</th>
      {aylar.map((a) => <td key={a.ay} data-ton={a.sira === null ? undefined : ton?.(a.sira)}>{a.sira === null ? YOK : hucre(a.sira)}</td>)}
      <td>{toplam}</td>
    </tr>
  );
}

function Ayrinti({ o, r, i, c, aylar, talep, paylas }: { o: KapasiteOperasyonu; r: OperasyonSonucu; i: KapasiteIstasyonu; c: UrunKapasitesiCevabi; aylar: readonly GosterilenAy[]; talep: readonly number[]; paylas: boolean }) {
  const siralar = aylar.flatMap((a) => (a.sira === null ? [] : [a.sira]));
  const toplam = (f: (t: number) => number | null): string => { const l = siralar.map(f); return l.every((x) => x === null) ? YOK : sayi(topla(l)); };
  const yaz = (f: (t: number) => number | null): Hucre => (t) => { const x = f(t); return x === null ? YOK : sayi(x); };
  const kapasite = (t: number): number | null => { const k = i.kapasiteDk[t]; return k == null ? null : k / 60; };
  const vardiyali = (v: number) => (t: number): number | null => {
    const g = i.gun[t];
    return g == null || i.kaynakSayisi === null || o.birimDk === null ? null : vardiyaAdedi(v, g, i.kaynakSayisi, c.kullanilabilirlik, o.birimDk);
  };
  const gunluk = (t: number): number | null => { const g = i.gun[t], y = r.yapilabilir[t]; return g == null || g === 0 || y == null ? null : y / g; };
  const paylasilan = siralar.some((t) => r.paylasildi[t]);
  return (
    <>
      <IcSatir ad="Çalışma günü" aylar={aylar} hucre={(t) => i.gun[t] ?? YOK} toplam={toplam((t) => i.gun[t] ?? null)} />
      <IcSatir ad={`Etkinlik${i.olcum === null ? '' : ` (${OLCUM_ADI[i.olcum]})`}`} aylar={aylar} hucre={() => `%${sayi(etkinlikOrani(i, c) * 100)}`} />
      <IcSatir ad={i.kaynak === 'insan' ? 'Kişilerin toplam saati' : 'Tezgâhın toplam saati'} aylar={aylar} hucre={yaz(kapasite)} toplam={toplam(kapasite)} />
      <IcSatir ad="Öteki ürünlere giden saat" aylar={aylar} hucre={(t) => (paylas ? saat(r.oteki[t]!) : YOK)} toplam={paylas ? toplam((t) => r.oteki[t]! / 60) : YOK} />
      <IcSatir ad="Bu ürünün istediği saat" aylar={aylar} hucre={(t) => saat(o.yukDk[t]!)} toplam={toplam((t) => o.yukDk[t]! / 60)} />
      <IcSatir ad="Bu ürüne düşen saat" aylar={aylar} hucre={(t) => <>{saat(r.dusenDk[t]!)}{r.paylasildi[t] && <small>bölündü</small>}</>} toplam={toplam((t) => r.dusenDk[t]! / 60)} />
      {paylasilan && <tr className="tc-ykp-ic tc-ykp-not"><td colSpan={aylar.length + 2}><span>“Bölündü” yazan ayda istasyon bütün ürünlere yetmiyor; saat, ürünlerin istediği saatle orantılı paylaştırıldı.</span></td></tr>}
      {siralar.some((t) => Math.round(r.onceden[t]!) > 0) && <IcSatir ad="Önceki boş aylarda yapılan adet" aylar={aylar} hucre={(t) => sayi(r.onceden[t]!)} toplam={toplam((t) => r.onceden[t]!)} />}
      <IcSatir ad="Günde yapılabilecek adet" aylar={aylar} hucre={yaz(gunluk)} />
      {[1, 2, 3].map((v) => (
        <IcSatir key={v} ad={`Ayda, günde ${String(v)} vardiyayla (${String(v * 8)} saat)`} aylar={aylar} hucre={yaz(vardiyali(v))} toplam={toplam(vardiyali(v))}
          ton={(t) => { const x = vardiyali(v)(t); return x !== null && Math.round(x) < Math.round(talep[t]!) ? 'hata' : undefined; }} />
      ))}
    </>
  );
}

function OpSatiri({ o, r, i, c, aylar, talep, dar, paylas, es, acik, ac }: {
  o: KapasiteOperasyonu; r: OperasyonSonucu; i: KapasiteIstasyonu | undefined; c: UrunKapasitesiCevabi; aylar: readonly GosterilenAy[]; talep: readonly number[]; dar: boolean; paylas: boolean;
  es: readonly KapasiteOperasyonu[]; acik: boolean; ac: () => void;
}) {
  const birim = i?.kaynak === 'insan' ? 'kişi' : 'tezgâh';
  const yer = o.fason ? 'Fason' : i === undefined ? 'İstasyonu yok' : `${i.ad}${i.kaynakSayisi === null ? '' : `, ${String(i.kaynakSayisi)} ${birim}`}`;
  const sure = o.fason ? '' : o.dkAdet === null ? ', süresi yok' : `, ${kesirli(o.dkAdet)} dk${o.ayarDk !== null && o.ayarDk > 0 ? `, hazırlık ${kesirli(o.ayarDk)} dk` : ''}`;
  const ad = <span><b>{opAdi(o)}</b>{dar && <em>En dar</em>}<small>{yer}{sure}</small>{es.length > 0 && <small>OP {es.map((x) => x.opNo).join(', ')} ile aynı istasyonda</small>}</span>;
  if (o.fason || i === undefined) {
    return (
      <tr className="tc-ykp-op">
        <th scope="row"><span className="tc-ykp-duz">{ad}</span></th>
        <td colSpan={aylar.length + 1} className="tc-ykp-bilinmez"><span>{o.fason ? `${o.terminGun === null ? 'Dönüş günü girilmemiş' : `Dönüş ${String(o.terminGun)} gün`}; firmanın adet sınırı bilinmiyor` : 'İstasyonu olmadığı için hesaplanamadı'}</span></td>
      </tr>
    );
  }
  const adetler = aylar.flatMap((a) => (a.sira === null ? [] : [r.yapilabilir[a.sira] ?? null]));
  return (
    <Fragment>
      <tr className="tc-ykp-op" data-dar={dar ? '' : undefined}>
        <th scope="row"><button type="button" aria-expanded={acik} onClick={ac}><Simge ad={acik ? 'chev-down' : 'chev-right'} boyut="k" />{ad}</button></th>
        {aylar.map(({ ay, sira: t }) => {
          const x = t === null ? null : r.yapilabilir[t] ?? null;
          if (t === null || x === null) return <td key={ay}>{YOK}</td>;
          const plan = talep[t]!, fark = x + r.onceden[t]! - plan;
          return <td key={ay} data-ton={Math.round(fark) < 0 ? 'hata' : plan > 0 && fark < plan * DAR_PAY ? 'uyari' : undefined}><b>{sayi(x)}</b><small>{farkYaz(fark)}</small></td>;
        })}
        <td><b>{adetler.every((x) => x === null) ? YOK : sayi(topla(adetler))}</b></td>
      </tr>
      {acik && <Ayrinti o={o} r={r} i={i} c={c} aylar={aylar} talep={talep} paylas={paylas} />}
    </Fragment>
  );
}

// Excel'deki tablo: satırlar rotanın operasyonları, sütunlar aylar. Operasyon açılınca adedin nereden çıktığı satır satır görünür.
export function RotaTablosu({ u, r, c, aylar, paylas, eksik }: { u: KapasiteUrunu; r: UrunSonucu; c: UrunKapasitesiCevabi; aylar: readonly GosterilenAy[]; paylas: boolean; eksik: boolean }) {
  const [acik, acikYaz] = useState<ReadonlySet<string>>(new Set());
  const kap = useRef<HTMLDivElement>(null);
  const talep = talebi(u);
  const acilir = u.oplar.filter((o) => !o.fason && o.istasyonId !== null);
  const hepsi = acilir.length > 0 && acik.size === acilir.length;
  const ilk = r.ilkAcik === null ? -1 : aylar.findIndex((a) => a.sira === r.ilkAcik);
  // Dar ekranda ilk açık ay kaydırmadan görünsün; ilk sütun yapışkandır, onun genişliği kadar geride durur.
  useEffect(() => {
    const k = kap.current, h = k?.querySelectorAll<HTMLElement>('thead th');
    if (k == null || h === undefined || ilk < 0 || k.scrollWidth <= k.clientWidth) return;
    k.scrollLeft = h[ilk + 1]!.offsetLeft - h[0]!.offsetWidth;
  }, [u.id, ilk]);
  const ac = (a: string): void => { acikYaz((s) => { const y = new Set(s); if (!y.delete(a)) y.add(a); return y; }); };
  const gorunen = (l: readonly number[]): number => topla(aylar.map((a) => (a.sira === null ? 0 : l[a.sira] ?? 0)));
  const onceden = aylar.some((a) => a.sira !== null && Math.round(r.onceden[a.sira]!) > 0);
  const gunler = new Map(c.istasyonlar.map((i) => [i.id, i]));
  const satirlar = u.oplar.map((o, x) => ({ o, r: r.oplar[x]! }));
  const satir = ({ o, r: s }: (typeof satirlar)[number]): ReactNode => (
    <OpSatiri key={o.anahtar} o={o} r={s} i={o.istasyonId === null ? undefined : gunler.get(o.istasyonId)} c={c} aylar={aylar} talep={talep} paylas={paylas}
      dar={o.istasyonId !== null && r.darbogazlar.includes(o.istasyonId) && r.enAcik > 0} es={o.istasyonId === null ? [] : u.oplar.filter((x) => x !== o && x.istasyonId === o.istasyonId)}
      acik={acik.has(o.anahtar)} ac={() => { ac(o.anahtar); }} />
  );
  const rotada = satirlar.filter((x) => x.o.tur === 'rota'), disinda = satirlar.filter((x) => x.o.tur !== 'rota');
  return (
    <section className="tc-ykp-bolum" aria-label="Rota ve aylar">
      <div className="tc-ykp-ust">
        <h2>Rota ve aylar</h2>
        <span className="tc-yp-soluk">Büyük sayı o ay yapılabilecek adet, altındaki plana göre fark (önceden yapılan sayılır). Kırmızı yetmez, sarıda pay yüzde 10’dan az.</span>
        {acilir.length > 0 && <div className="tc-ykp-sag"><Dugme simge="list" onClick={() => { acikYaz(hepsi ? new Set() : new Set(acilir.map((o) => o.anahtar))); }}>{hepsi ? 'Ayrıntıyı kapat' : 'Bütün ayrıntıyı aç'}</Dugme></div>}
      </div>
      <div className="tc-ykp-kap" ref={kap} tabIndex={0} role="group" aria-label="Rota ve aylar tablosu">
        <table className="tc-ykp-tablo">
          <thead><tr><th scope="col">Operasyon</th>{aylar.map((a) => <th key={a.ay} scope="col" title={ayUzun(a.ay)}>{ayKisa(a.ay)}{(a.ay.endsWith('-01') || a === aylar[0]) && <small>{a.ay.slice(0, 4)}</small>}{a.sira === null && <small>geçti</small>}</th>)}<th scope="col">Toplam</th></tr></thead>
          <tbody>
            <tr className="tc-ykp-plan">
              <th scope="row"><b>Plan adedi</b><small>Sipariş ve üretim emirlerinden</small></th>
              {aylar.map((a) => <td key={a.ay}>{a.sira === null ? YOK : <b>{sayi(talep[a.sira]!)}</b>}</td>)}
              <td><b>{sayi(gorunen(talep))}</b></td>
            </tr>
            {rotada.map(satir)}
            {disinda.length > 0 && <tr className="tc-ykp-ara"><th scope="rowgroup" colSpan={aylar.length + 2}><span>Bugünkü rotada olmayan işler</span></th></tr>}
            {disinda.map(satir)}
            {onceden && (
              <tr className="tc-ykp-alt">
                <th scope="row"><b>Önceden yapılan</b><small>Bu ayın işinden, önceki boş aylarda</small></th>
                {aylar.map((a) => <td key={a.ay}>{a.sira === null ? YOK : sayi(r.onceden[a.sira]!)}</td>)}
                <td><b>{sayi(gorunen(r.onceden))}</b></td>
              </tr>
            )}
            <tr className="tc-ykp-alt">
              <th scope="row"><b>Çıkabilecek adet</b><small>{eksik ? 'En çok bu kadar; sonuç eksik' : onceden ? 'En dar yer kadar, önceden yapılan dahil' : 'Rotanın en dar yeri kadar'}</small></th>
              {aylar.map((a) => <td key={a.ay}>{a.sira === null ? YOK : sayi(r.karsilanan[a.sira]!)}</td>)}
              <td><b>{sayi(gorunen(r.karsilanan))}</b></td>
            </tr>
            <tr className="tc-ykp-alt">
              <th scope="row"><b>Birikmiş açık</b><small>Önceki aylardan devreder</small></th>
              {aylar.map((a) => { const x = a.sira === null ? null : r.acik[a.sira]!; return <td key={a.ay} data-ton={x !== null && x > 0 ? 'hata' : undefined}>{x === null ? YOK : x > 0 ? <b>{farkYaz(-x)}</b> : '0'}</td>; })}
              <td />
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}
