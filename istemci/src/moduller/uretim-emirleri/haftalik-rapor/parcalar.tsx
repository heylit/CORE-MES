import { useState } from 'react';
import { Link } from 'react-router-dom';
import { planBitisiNedeni } from '../../../ortak/veri/plan-bitisi.ts';
import type { HaftalikHedef, HaftalikRaporCevabi } from '#paylasilan/sozlesme/uretim-emirleri-haftalik.ts';
import { FiltreCipleri, Kart, OzetSeridi, Rozet, SayiKarti, Simge } from '../../../ortak/arayuz/index.ts';
import { tarihMetni } from '../../../ortak/veri/zaman-metni.ts';

// 4712: haftalık raporun infografik parçaları. Hedefi olmayan yer taralı çizilir ve nedeni yazar; sıfır ya da yüzde uydurulmaz.
// Renk tek başına anlam taşımaz: her çubuğun yanında sayı, eksikte ok işareti vardır (siyah beyaz baskıda da okunur).
const adet = (n: number): string => n.toLocaleString('tr-TR');
const yuzde = (n: number): string => `%${String(Math.round(n * 100))}`;
const arti = (n: number): number => Math.max(0, n);
const oran = (h: { hedef: number | null; yapilan: number }): number | null => (h.hedef === null || h.hedef === 0 ? null : h.yapilan / h.hedef);
const GUN = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'] as const;
const gunNo = (t: string): string => String(Number(t.slice(8, 10)));
const HAL: Readonly<Record<HaftalikHedef['gunler'][number]['hal'], string>> = { kayit: 'Hedef yok', 'kayit-yok': 'Kayıt yok', plansiz: 'Planda iş yok', gelecek: 'Henüz gelmedi' };
type Hucre = HaftalikHedef['kaynaklar'][number]['gunler'][number];

const fark = (simdi: number, once: number, bicim: (n: number) => string): string => (simdi === once ? 'aynı' : `${simdi > once ? '+' : '−\u2060'}${bicim(Math.abs(simdi - once))}`);

// Dolan çubuk: çerçeve hedef, dolgu yapılan. Hedefi aşan kısım çerçeveyi doldurur, sayı söyler.
function Dolum({ h, yon }: { h: { hedef: number | null; yapilan: number }; yon: 'dikey' | 'yatay' }) {
  const o = oran(h);
  const dolu = Math.min(100, arti(o ?? 0) * 100);
  const d = `${String(dolu)}%`;
  const bos = `${String(100 - dolu)}%`;
  return (
    <svg className="tc-hr-dolum" data-yon={yon} data-yok={o === null || undefined} data-eksik={(o !== null && o < 1) || undefined} aria-hidden="true" focusable="false">
      <rect className="tc-hr-iz" width="100%" height="100%" />
      {o === null ? null : yon === 'dikey' ? <rect className="tc-hr-dolgu" y={bos} width="100%" height={d} /> : <rect className="tc-hr-dolgu" width={d} height="100%" />}
    </svg>
  );
}

export function HedefOzeti({ h, onceki }: { h: HaftalikHedef; onceki: HaftalikRaporCevabi['oncekiOzet'] }) {
  const o = oran(h);
  const kayitsiz = h.gunler.filter((g) => g.hal === 'kayit-yok').length;
  const once = onceki === null || onceki.hedef === null || onceki.yapilan === null || onceki.hedef === 0 ? null : onceki.yapilan / onceki.hedef;
  if (o === null || h.hedef === null) {
    return (
      <div className="tc-hr-ozet">
        <p className="tc-hr-ozet-ad">Haftanın üretim hedefi</p>
        <p className="tc-hr-ozet-bos">Bu haftanın hedefi yok</p>
        <p className="tc-hr-ozet-not">{kayitsiz === 0 ? 'Gün başı planlarında iş yoktu.' : h.ilkKayit === null ? 'Günlük hedef henüz kaydedilmedi.' : `Günlük hedef ${tarihMetni(h.ilkKayit)} gününden beri kaydediliyor; kaydı olmayan gün sonradan hesaplanmaz.`}</p>
        {h.hedefsiz > 0 ? <p className="tc-hr-ozet-cumle"><b>{adet(h.hedefsiz)}</b> operasyon adedi yapıldı</p> : null}
      </div>
    );
  }
  const eksik = h.hedef - h.yapilan;
  return (
    <div className="tc-hr-ozet">
      <p className="tc-hr-ozet-ad">Haftanın üretim hedefi</p>
      <p className="tc-hr-ozet-sayi">{yuzde(o)}</p>
      <Dolum h={h} yon="yatay" />
      <p className="tc-hr-ozet-cumle"><b>{adet(h.yapilan)}</b> yapıldı, hedef <b>{adet(h.hedef)}</b>{eksik > 0 ? `; ${adet(eksik)} eksik` : ''}</p>
      <ul className="tc-hr-ozet-not">
        {once === null ? null : <li>Geçen hafta {yuzde(once)}</li>}
        {kayitsiz > 0 ? <li>{String(kayitsiz)} günün hedef kaydı yok, orana girmez</li> : null}
        {h.hedefsiz > 0 ? <li>Hedefi olmayan işlerde {adet(h.hedefsiz)} adet, orana girmez</li> : null}
        {h.devreden > 0 ? <li>Ertesi güne kalan {adet(h.devreden)} adet bir kez sayıldı</li> : null}
        <li>Operasyon adedi: parça her operasyonda ayrı sayılır</li>
      </ul>
    </div>
  );
}

export function GunGrafigi({ h }: { h: HaftalikHedef }) {
  const tavan = Math.max(1, ...h.gunler.map((g) => Math.max(g.hedef ?? 0, g.yapilan + g.hedefsiz)));
  const y = (n: number): string => `${String((arti(n) / tavan) * 100)}%`;
  const ust = (n: number): string => `${String(100 - (arti(n) / tavan) * 100)}%`;
  return (
    <figure className="tc-hr-gunler">
      <figcaption className="tc-hr-lejant">
        <span><i className="tc-hr-anahtar" data-tur="hedef" />Hedef</span><span><i className="tc-hr-anahtar" data-tur="yapilan" />Yapılan</span>
        <span><i className="tc-hr-anahtar" data-tur="hedefsiz" />Hedefi olmayan iş</span>
      </figcaption>
      <ol>
        {h.gunler.map((g, i) => {
          const o = oran(g);
          return (
            <li key={g.tarih} data-yok={g.hedef === null || undefined}>
              <span className="tc-hr-gun-oran">{o === null ? '—' : yuzde(o)}</span>
              <svg className="tc-hr-gun-cizim" aria-hidden="true" focusable="false">
                {g.hedef === null ? <rect className="tc-hr-yok" width="100%" height="100%" /> : <rect className="tc-hr-hedef" x="4%" width="92%" y={ust(g.hedef)} height={y(g.hedef)} />}
                <rect className="tc-hr-dolgu" x="20%" width="60%" y={ust(g.yapilan)} height={y(g.yapilan)} />
                {g.hedefsiz > 0 ? <rect className="tc-hr-hedefsiz" x="20%" width="60%" y={ust(g.yapilan + g.hedefsiz)} height={y(g.hedefsiz)} /> : null}
              </svg>
              <span className="tc-hr-gun-ad">{GUN[i]} <b>{gunNo(g.tarih)}</b></span>
              <span className="tc-hr-gun-sayi">{g.hedef === null ? <span className="tc-hr-gun-hal">{HAL[g.hal]}</span> : <><span className="tc-hr-gun-yapilan">{adet(g.yapilan)}</span><span className="tc-hr-gun-hedef"> / {adet(g.hedef)}</span></>}</span>
              {g.hedefsiz > 0 ? <span className="tc-hr-gun-sayi">{g.hedef === null ? adet(g.hedefsiz) : `+${adet(g.hedefsiz)}`}<span className="tc-hr-gun-hal">{g.hedef === null ? ' adet' : ' hedefsiz'}</span></span> : null}
            </li>
          );
        })}
      </ol>
    </figure>
  );
}

export function SayiSeridi({ r }: { r: HaftalikRaporCevabi }) {
  const { ozet: o, oncekiOzet: e } = r;
  const ondalik = (n: number): string => n.toLocaleString('tr-TR', { maximumFractionDigits: 1 });
  const gecen = (simdi: number | null, once: number | null | undefined, bicim: (n: number) => string, farkBicim = bicim): string | undefined =>
    (simdi === null || once === null || once === undefined ? undefined : `geçen hafta ${bicim(once)} (${fark(simdi, once, farkBicim)})`);
  const puan = (n: number): string => `%${String(Math.round(n))}`;
  const yuzdeOran = (x: { oran: number | null }): number | null => (x.oran === null ? null : 100 * x.oran);
  const h = yuzdeOran(o.hurda);
  // Sayım var, oran yok: geçmiş haftanın düzeltmesi adedi eksiye düşürdü.
  const duzeltme = h === null && (o.hurda.hurda !== 0 || o.hurda.sayilan !== 0);
  const hurdaFarki = gecen(h, e === null ? null : yuzdeOran(e.hurda), (n) => `%${ondalik(n)}`, (n) => `${ondalik(n)}\u00a0puan`);
  return (
    <OzetSeridi etiket="Haftanın özeti">
      <SayiKarti baslik="Biten emir" simge="check" sayi={o.tamamlanan} altMetin={gecen(o.tamamlanan, e?.tamamlanan, adet) ?? `${adet(o.bitenAdim)} adım bitti`} />
      <SayiKarti baslik="Termininde biten" simge="clock" sayi={o.zamaninda === null ? null : undefined} metin={o.zamaninda === null ? undefined : yuzde(o.zamaninda)}
        altMetin={gecen(o.zamaninda === null ? null : o.zamaninda * 100, e?.zamaninda === null || e === null ? null : e.zamaninda * 100, puan, (n) => `${String(Math.round(n))}\u00a0puan`)} />
      <SayiKarti baslik="Biten emirlerde sağlam" simge="box" sayi={o.saglam} altMetin={gecen(o.saglam, e?.saglam, adet)} />
      <SayiKarti baslik="Hurda oranı" simge="alert" sayi={h === null ? null : undefined} metin={h === null ? undefined : `%${ondalik(h)}`}
        altMetin={duzeltme ? 'Düzeltme nedeniyle hesaplanamadı' : h === null ? undefined : [`${adet(o.hurda.hurda)} hurda / ${adet(o.hurda.sayilan)} sayılan`, 'fason dahil', hurdaFarki].filter((x) => x !== undefined).join(', ')} />
      <SayiKarti baslik="Gecikmedeki iş" simge="alert" ton="hata" sayi={o.geciken} yol="/bildirim-merkezi/acik-takipler" altMetin={gecen(o.geciken, e?.geciken, adet)} />
    </OzetSeridi>
  );
}

function HucreIcerigi({ c, gun }: { c: Hucre; gun: string }) {
  const o = oran(c);
  if (o === null) {
    const neden = c.neden ?? (c.hedef === 0 ? 'Hedef 0' : 'Henüz gelmedi');
    const yapilan = c.yapilan + c.hedefsiz;
    return (
      <span className="tc-hr-hucre" data-yok title={`${gun}: ${neden}${yapilan > 0 ? `, ${adet(yapilan)} adet yapıldı` : ''}`}>
        <Dolum h={c} yon="dikey" /><span className="tc-hr-hucre-yazi"><b>—</b><small>{yapilan > 0 ? `${adet(yapilan)} ad.` : ''}</small></span><span className="tc-hr-okunan">{neden}</span>
      </span>
    );
  }
  return (
    <span className="tc-hr-hucre" data-eksik={o < 1 || undefined} title={`${gun}: ${adet(c.yapilan)} yapıldı, hedef ${adet(c.hedef ?? 0)}`}>
      <Dolum h={c} yon="dikey" />
      <span className="tc-hr-hucre-yazi"><b>{yuzde(o)}</b><small>{adet(c.yapilan)}/{adet(c.hedef ?? 0)}</small></span>
    </span>
  );
}

// Taralı hücrenin kaynağa özgü nedeni tabloda yazar (baskıda ipucu yoktur); günün kendisinden gelen iki neden gün satırında zaten vardır.
const GUN_NEDENLERI: readonly string[] = ['Kayıt yok', 'Planda iş yok'];
function nedenler(l: readonly HaftalikHedef['kaynaklar'][number][]): string[] {
  const m = new Map<string, Set<string>>();
  for (const k of l) for (const c of k.gunler) if (c.neden !== null && !GUN_NEDENLERI.includes(c.neden)) m.set(c.neden, (m.get(c.neden) ?? new Set()).add(k.tur === 'kisi' ? k.ad : k.kod));
  return [...m].map(([neden, adlar]) => `${neden}: ${[...adlar].join(', ')}`);
}

export function KaynakTablosu({ h }: { h: HaftalikHedef }) {
  const [tur, turYaz] = useState<'makine' | 'kisi'>('makine');
  const l = h.kaynaklar.filter((k) => k.tur === tur);
  const n = nedenler(l);
  return (
    <Kart baslik="Hedef ve yapılan, gün gün" sag={<FiltreCipleri etiket="Kaynak" secili={tur} sec={turYaz} secenekler={[{ deger: 'makine', baslik: 'Makineler', simge: 'cube' }, { deger: 'kisi', baslik: 'Kişiler', simge: 'user' }]} />}>
      {l.length === 0 ? <p className="tc-hr-bos">Bu haftada {tur === 'makine' ? 'makinede yapılan' : 'kişiye bağlı'} iş yok.</p> : (
        <table className="tc-hr-tablo">
          <thead><tr><th scope="col">{tur === 'makine' ? 'Makine' : 'Kişi'}</th>{h.gunler.map((g, i) => <th key={g.tarih} scope="col">{GUN[i]}</th>)}<th scope="col">Hafta</th></tr></thead>
          <tbody>
            {l.map((k) => {
              const o = oran(k);
              return (
                <tr key={`${k.tur}-${String(k.id)}`}>
                  <th scope="row"><b>{k.tur === 'kisi' ? k.ad : k.kod}</b><small>{k.tur === 'kisi' ? k.makineler.join(', ') : k.istasyon}</small></th>
                  {k.gunler.map((c, i) => <td key={h.gunler[i]?.tarih ?? i} data-gun={GUN[i]}><HucreIcerigi c={c} gun={GUN[i] ?? ''} /></td>)}
                  <td className="tc-hr-toplam"><b>{o === null ? '—' : yuzde(o)}</b><small>{k.hedef === null ? 'Hedef yok' : `${adet(k.yapilan)} / ${adet(k.hedef)}`}</small></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <p className="tc-hr-not"><i className="tc-hr-anahtar" data-tur="yok" /><span>Hafta hedefi ertesi güne kalan parçayı bir kez sayar, günlerin toplamından küçük olabilir. Taralı gün: hedef yok, orana girmez.{n.length > 0 ? ` ${n.join('; ')}.` : ''}{tur === 'kisi' ? ' Kişi satırına atandığı makinelerin işleri de girer.' : ''}</span></p>
    </Kart>
  );
}

export function Eksikler({ h }: { h: HaftalikHedef }) {
  return (
    <Kart baslik="Hedefin en çok altında kalan işler">
      {h.eksikler.length === 0 ? <p className="tc-hr-bos">{h.hedef === null ? 'Bu haftada hedef kaydı yok.' : 'Hedefinin altında kalan iş yok.'}</p> : (
        <ol className="tc-hr-eksikler">
          {h.eksikler.map((x) => (
            <li key={x.isEmriId}>
              <span className="tc-hr-eksik-ad"><Link to={`/uretim-emirleri/${String(x.emirId)}`}>{x.emirNo}</Link> OP {String(x.opNo)} {x.opAd}<small>{[x.parca, x.kaynak].filter(Boolean).join(' · ')}</small></span>
              <span className="tc-hr-eksik-sayi"><b>{adet(x.hedef - x.yapilan)} eksik</b><small>{adet(x.yapilan)} / {adet(x.hedef)}</small></span>
              <Dolum h={x} yon="yatay" />
            </li>
          ))}
        </ol>
      )}
    </Kart>
  );
}

// Her kare bir emirdir; kare emrin sayfasına gider.
export function TermineGore({ r }: { r: HaftalikRaporCevabi }) {
  const l = r.tamamlananlar;
  const gruplar = [
    { ad: 'Erken', ton: 'iyi', l: l.filter((e) => e.sapma !== null && e.sapma < 0) }, { ad: 'Gününde', ton: 'iyi', l: l.filter((e) => e.sapma === 0) },
    { ad: 'Geç', ton: 'gec', l: l.filter((e) => e.sapma !== null && e.sapma > 0) }, { ad: 'Termini yok', ton: 'yok', l: l.filter((e) => e.sapma === null) },
  ];
  return (
    <Kart baslik="Biten emirler termine göre">
      {l.length === 0 ? <p className="tc-hr-bos">Bu hafta tamamlanan emir yok.</p> : (
        <dl className="tc-hr-termin">
          {gruplar.map((g) => (
            <div key={g.ad} data-ton={g.ton}><dt>{g.ad}</dt><dd><b>{g.l.length}</b><span className="tc-hr-kareler">{g.l.map((e) => (
              <Link key={e.emirId} to={`/uretim-emirleri/${String(e.emirId)}`} aria-label={`${e.emirNo}${e.sapma === null ? '' : e.sapma > 0 ? `, ${String(e.sapma)} gün geç` : ''}`} title={`${e.emirNo} · ${e.parca ?? ''}`}>{e.sapma !== null && e.sapma > 0 ? `+${String(e.sapma)}` : ''}</Link>
            ))}</span></dd></div>
          ))}
        </dl>
      )}
      <p className="tc-hr-not">Her kare bir emir; geç karesindeki sayı gün.</p>
    </Kart>
  );
}

type GelecekEmir = HaftalikRaporCevabi['gelecek'][number];
// Uyarı emrin kendi bitişinden değilse (bitişi bilinmiyor ya da partisi geç) tarihin yanında yalan söylemesin.
const kendisiGec = (e: GelecekEmir): boolean => e.planBitis !== null && e.planBitis > e.termin;

// Bitişi bilinmeyen emirde neden yazar; planda yeri olan adımları termini geçiyorsa uyarı yine görünür.
export function PlanBitisiHucresi({ s }: { s: GelecekEmir }) {
  const metin = s.planBitis === null ? planBitisiNedeni(s) : tarihMetni(s.planBitis);
  if (!s.risk) return metin;
  const uyari = s.planBitis === null || kendisiGec(s) ? 'termin sonrası' : 'partisi termin sonrası';
  return <Rozet ton="uyari">{metin === null ? 'Termin sonrası' : `${metin} · ${uyari}`}</Rozet>;
}

export function GelecekHafta({ r }: { r: HaftalikRaporCevabi }) {
  const gunler = [...new Set(r.gelecek.map((e) => e.termin))];
  const riskli = r.gelecek.filter((e) => e.risk).length;
  return (
    <Kart baslik="Gelecek hafta termini olanlar" baslikEki={<span className="tc-hr-ek">{`${String(r.gelecek.length)} emir${riskli > 0 ? ` · ${String(riskli)} emrin planı termin sonrası` : ''}`}</span>}>
      {gunler.length === 0 ? <p className="tc-hr-bos">Gelecek hafta termini olan açık emir yok.</p> : (
        <ul className="tc-hr-gelecek">
          {gunler.map((t) => <li key={t}><span className="tc-hr-gelecek-gun">{GUN[(new Date(`${t}T00:00:00Z`).getUTCDay() + 6) % 7]} <b>{gunNo(t)}</b></span>
            <span>{r.gelecek.filter((e) => e.termin === t).map((e) => <Link key={e.emirId} to={`/uretim-emirleri/${String(e.emirId)}`} title={e.parca ?? ''}><b>{e.emirNo}</b><small>{`${String(e.kalanAdim)} adım kaldı`}</small>{e.risk && <Rozet ton="uyari">{kendisiGec(e) ? `Plan ${tarihMetni(e.planBitis!)}` : 'Planı termin sonrası'}</Rozet>}</Link>)}</span></li>)}
        </ul>
      )}
    </Kart>
  );
}

export function Gecikenler({ r }: { r: HaftalikRaporCevabi }) {
  return (
    <Kart baslik="Gecikmedeki işler" baslikEki={<span className="tc-hr-ek">{r.gecikenGruplari.map((g) => `${g.ad} ${String(g.sayi)}`).join(' · ')}</span>}>
      {r.gecikenler.length === 0 ? <p className="tc-hr-bos">{r.ozet.geciken === null ? 'Gecikme verisi yok.' : 'Gecikmede iş yok.'}</p> : (
        <ul className="tc-hr-gecikenler">
          {r.gecikenler.slice(0, 5).map((g) => <li key={`${g.yol}:${g.no}`}><span><Link to={g.yol}>{g.no}</Link><small>{g.baslik}</small></span><span className="tc-hr-gecikme"><b>{g.gecikmeGun === null ? '' : `${String(g.gecikmeGun)} iş günü`}</b><small>{g.neden ?? 'Neden girilmedi'}</small></span></li>)}
        </ul>
      )}
      {r.ozet.nedensiz === null || r.ozet.nedensiz === 0 ? null : <p className="tc-hr-not">{`${String(r.ozet.nedensiz)} işin nedeni girilmedi`}</p>}
      <p className="tc-hr-not"><Link to="/bildirim-merkezi/acik-takipler">Gecikme tablosunun tamamı</Link><Simge ad="chev-right" boyut="k" /></p>
    </Kart>
  );
}
