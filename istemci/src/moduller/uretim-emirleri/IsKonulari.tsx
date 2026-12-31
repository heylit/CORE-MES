import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { IsEmri } from '#paylasilan/sozlesme/uretim-emirleri.ts';
import type { UretimAkisiSatiri } from '#paylasilan/sozlesme/uretim-akisi.ts';
import { Dugme, DurumKutusu, Rozet, Simge, type RozetTonu } from '../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';
import { zamanMetni } from '../../ortak/veri/zaman-metni.ts';
import { Bilgi, Bolum } from './IsBolumleri.tsx';
import { birimYaz, duruslar, duruyorMu, isAnlari, kayitCokMu, okunamadi, planFarki, sayi, sureYaz, yuzdeFarki, type Fark, type IsGirdisi, type IsVerisi } from './is-verisi.ts';
import { COK_BUYUK, Hareket, gunu } from './KayitRefakati.tsx';

// 5767: iş emri penceresinin adetleri, süreleri, sayımları, duruşları, ölçümleri ve hareketleri.
const YOK = '—';
const kayitlarYolu = (emirId: number): string => `/uretim-emirleri/${String(emirId)}?sekme=kayitlar`;

interface Pay { ad: string; deger: number; ton: string; metin: string }
// Bütünün payları tek çubukta; değerler yanında yazar, renk tek başına anlam taşımaz.
function PayCubugu({ paylar, etiket }: { paylar: readonly Pay[]; etiket: string }) {
  const toplam = paylar.reduce((t, p) => t + p.deger, 0);
  if (toplam === 0) return null;
  let x = 0;
  return (
    <div className="tc-ip-pay">
      <svg className="tc-ip-cubuk" role="img" aria-label={`${etiket}: ${paylar.map((p) => `${p.ad} ${p.metin}`).join(', ')}`} preserveAspectRatio="none" viewBox="0 0 100 1">
        {paylar.filter((p) => p.deger > 0).map((p) => { const w = (p.deger / toplam) * 100; const y = x; x += w; return <rect key={p.ad} data-ton={p.ton} x={y} width={Math.max(0.3, w - 0.3)} y="0" height="1" />; })}
      </svg>
      <ul>{paylar.map((p) => <li key={p.ad} data-ton={p.ton}><i aria-hidden="true" />{p.ad} <b>{p.metin}</b></li>)}</ul>
    </div>
  );
}

interface Kutu { ad: string; deger: ReactNode; alt: string | null; uyari: boolean }
const plandan = (f: Fark | null): string | null => (f === null ? null : f.metin === 'plana uygun' ? f.metin : `plandan ${f.metin}`);
const saatKutusu = (ad: string, metin: string | null, fark: Fark | null): Kutu | null => (metin === null ? null : { ad, deger: metin, alt: plandan(fark), uyari: fark?.ton === 'uyari' });
function planKutusu(ad: string, plan: string | null | undefined, gecince = true): Kutu | null {
  if (plan == null) return null;
  const gecti = gecince && Date.parse(plan) < Date.now();
  return { ad, deger: zamanMetni(plan), alt: gecti ? 'geçti' : null, uyari: gecti };
}
export function Adetler({ g, v }: { g: IsGirdisi; v: IsVerisi }) {
  const { is, a } = g;
  const n = is === null ? null : isAnlari(is);
  const islenmeyen = v.hedef - v.saglam - v.bekleyen - v.hurda;
  const planSuresi = is === null ? 0 : Number(is.ayarSuresiDk ?? 0) + Number(is.birimSureDk ?? 0) * v.hedef;
  const hizFarki = is === null || v.birimDk === null ? null : yuzdeFarki(v.birimDk, is.birimSureDk);
  const kutular: (Kutu | null)[] = is === null || n === null ? [] : a.durum !== 'bekliyor' && !a.fason ? [
    v.birimDk === null ? null : { ad: 'Adet başı süre', deger: birimYaz(v.birimDk), alt: is.birimSureDk === null ? null : `plan ${sayi(is.birimSureDk)} dk${hizFarki === null ? '' : `, ${hizFarki.metin}`}`, uyari: hizFarki?.ton === 'uyari' },
    saatKutusu('Başladı', n.baslamaMetni, planFarki(n.baslama, is.planBaslangic)),
    a.durum === 'calisiyor' ? planKutusu('Planlanan bitiş', is.planBitis) : saatKutusu('Bitti', n.bitisMetni, planFarki(n.bitis, is.planBitis)),
    is.gecmisGiris == null ? null : { ad: 'Kayıt', deger: 'Geçmiş giriş', alt: null, uyari: false },
  ] : a.durum === 'tamam' ? [saatKutusu('Bitti', n.bitisMetni, null)] : [
    planKutusu(a.fason ? 'Planlanan gidiş' : 'Planlanan başlangıç', is.planBaslangic, a.durum === 'bekliyor'), planKutusu(a.fason ? 'Planlanan dönüş' : 'Planlanan bitiş', is.planBitis, a.fason && a.durum === 'calisiyor'),
    a.fason || planSuresi === 0 ? null : { ad: 'Planlanan süre', deger: sureYaz(planSuresi), alt: `${sayi(is.ayarSuresiDk ?? 0)} dk ayar, adet başı ${sayi(is.birimSureDk ?? 0)} dk`, uyari: false },
  ];
  return (
    <div className="tc-ip-ozet">
      <div className="tc-ip-adet">
        <p><b>{sayi(v.saglam)}</b> <span>/ {sayi(v.hedef)} adet</span>{v.fazla !== null && v.fazla > 0 && <> <Rozet ton="uyari">{`Gelenden ${sayi(v.fazla)} fazla sayıldı`}</Rozet></>}</p>
        <PayCubugu etiket="Adetler" paylar={[
          { ad: 'Sağlam', deger: v.saglam, ton: 'saglam', metin: sayi(v.saglam) }, ...(v.bekleyen > 0 ? [{ ad: 'Karar bekleyen', deger: v.bekleyen, ton: 'bekleyen', metin: sayi(v.bekleyen) }] : []),
          ...(v.hurda > 0 ? [{ ad: 'Hurda', deger: v.hurda, ton: 'hurda', metin: sayi(v.hurda) }] : []), ...(v.kalan !== null && v.kalan > 0 ? [{ ad: 'Kalan', deger: v.kalan, ton: 'kalan', metin: sayi(v.kalan) }] : []),
          // Kalanı okunamayan işin çubuğu dolmuş görünmesin.
          ...(v.kalan === null && islenmeyen > 0 ? [{ ad: a.durum === 'iptal' ? 'Yapılmayan' : 'Kalan', deger: islenmeyen, ton: 'kalan', metin: a.durum === 'iptal' ? sayi(islenmeyen) : '—' }] : []),
        ]} />
      </div>
      <dl className="tc-ip-kutular">{kutular.map((k) => k !== null && <div key={k.ad} data-ton={k.uyari ? 'uyari' : undefined}><dt>{k.ad}</dt><dd>{k.deger}</dd>{k.alt !== null && <dd className="tc-ip-alt">{k.alt}</dd>}</div>)}</dl>
    </div>
  );
}

// Kayıt tek seferde okunamayacak kadar çoksa Kayıtlar'a gidilir; öteki hatada yalnız bu bölüm hata yazar.
export function HareketListesi({ g, v, ilk, hepsi, uyar = () => true, bos = 'Bu işin henüz hareketi yok.' }: {
  g: IsGirdisi; v: IsVerisi; ilk?: number; hepsi?: () => void; uyar?: (s: UretimAkisiSatiri) => boolean; bos?: string;
}) {
  if (v.kayitBekliyor) return <DurumKutusu durum="yukleniyor" />;
  if (kayitCokMu(v.kayit.error)) return <p className="tc-ip-bos">{COK_BUYUK} <Link to={kayitlarYolu(g.emirId)}>Kayıtlar’da aç</Link></p>;
  if (okunamadi(v.kayit)) return <DurumKutusu durum="hata" mesaj="Hareketler alınamadı." yenile={() => { void v.kayit.refetch(); }} />;
  // Aradaki süre zaman sırasındaki bir önceki hareketten yazılır; ekranda en yeni üsttedir.
  const l = v.satirlar.map((s, i) => ({ s, onceki: v.satirlar[i - 1] ?? null })).filter((x) => uyar(x.s)).reverse();
  if (l.length === 0) return <p className="tc-ip-bos">{bos}</p>;
  const gorunen = ilk === undefined ? l : l.slice(0, ilk);
  return (
    <>
      <ol className="tc-kr-anlar">{gorunen.map((x, i) => <Hareket key={x.s.id} {...x} satirinMakinesi={g.is?.kaynak?.ad ?? null} gunYaz={i === 0 || gunu(gorunen[i - 1]!.s) !== gunu(x.s)} />)}</ol>
      {gorunen.length < l.length && hepsi !== undefined && <Dugme onClick={hepsi}>{l.length} hareketin hepsi</Dugme>}
    </>
  );
}
const HAREKET_TURLERI: readonly { ad: string; uyar: (s: UretimAkisiSatiri) => boolean }[] = [
  { ad: 'Hepsi', uyar: () => true }, { ad: 'Üretim', uyar: (s) => s.asama === 'uretim' }, { ad: 'Malzeme ve taşıma', uyar: (s) => s.asama === 'malzeme' || s.asama === 'stok' || s.asama === 'fason' }, { ad: 'Kalite', uyar: (s) => s.asama === 'kalite' },
];
export function HareketKonusu({ g, v }: { g: IsGirdisi; v: IsVerisi }) {
  const [tur, turYaz] = useState(0);
  const turler = HAREKET_TURLERI.map((t, i) => ({ ...t, i, sayi: v.satirlar.filter(t.uyar).length })).filter((t) => t.i === 0 || t.sayi > 0);
  return (
    <Bolum ad="Hareketler" sinif="tc-ip-hareketler" sag={kayitCokMu(v.kayit.error) ? null : <Link to={kayitlarYolu(g.emirId)}>Kayıtlar’da aç</Link>}>
      {turler.length > 2 && <ul className="tc-ip-cipler" aria-label="Hareket türü">{turler.map((t) => <li key={t.ad}><button type="button" aria-pressed={tur === t.i} onClick={() => { turYaz(t.i); }}>{t.ad} <b>{t.sayi}</b></button></li>)}</ul>}
      <HareketListesi g={g} v={v} uyar={HAREKET_TURLERI[tur]!.uyar} />
    </Bolum>
  );
}

const planSaati = (p: string | null | undefined): string => (p === undefined ? 'okunamadı' : p === null ? 'planda yok' : zamanMetni(p) ?? YOK);
export function PlanGercek({ is, v }: { is: IsEmri; v: IsVerisi }) {
  const n = isAnlari(is);
  const ayar = is.gecmisGiris == null ? v.sure?.hazirlikDk ?? null : null;
  const paylar = is.planPaylari;
  // Bölünmüş işte makine payların hiçbirinde yoksa başkadır.
  const baskaMakine = is.kaynak !== null && (paylar !== undefined ? !paylar.some((p) => p.kaynak.id === is.kaynak?.id && p.kaynak.tur === is.kaynak.tur) : is.planlanan != null && (is.planlanan.id !== is.kaynak.id || is.planlanan.tur !== is.kaynak.tur));
  const l: { ad: string; plan: string | null; gercek: string | null; fark: Fark | null }[] = [
    { ad: 'Başlangıç', plan: planSaati(is.planBaslangic), gercek: n.baslamaMetni, fark: planFarki(n.baslama, is.planBaslangic) },
    { ad: 'Bitiş', plan: planSaati(is.planBitis), gercek: n.bitisMetni, fark: planFarki(n.bitis, is.planBitis) },
    { ad: 'Makine', plan: paylar !== undefined ? `${String(paylar.length)} pay` : is.planlanan?.ad ?? null, gercek: is.kaynak?.ad ?? null, fark: baskaMakine ? { metin: 'başka makine', ton: 'uyari' } : null },
    { ad: 'Ayar', plan: is.ayarSuresiDk === null ? null : `${sayi(is.ayarSuresiDk)} dk`, gercek: ayar === null ? null : `${sayi(Math.round(ayar))} dk`, fark: ayar === null ? null : yuzdeFarki(ayar, is.ayarSuresiDk) },
    { ad: 'Adet başı', plan: is.birimSureDk === null ? null : `${sayi(is.birimSureDk)} dk`, gercek: v.birimDk === null ? null : birimYaz(v.birimDk), fark: v.birimDk === null ? null : yuzdeFarki(v.birimDk, is.birimSureDk) },
  ];
  return (
    <>
      <Bolum ad="Plan ve gerçekleşen" sag={<span className="tc-ip-soluk">güncel plana göre</span>}>
        <table className="tc-ip-tablo tc-ip-karsilastir"><thead><tr><th scope="col"><span className="tc-gizli-etiket">Konu</span></th><th scope="col">Plan</th><th scope="col">Gerçekleşen</th><th scope="col">Fark</th></tr></thead>
          <tbody>{l.filter((x) => x.plan !== null || x.gercek !== null).map((x) => <tr key={x.ad}><th scope="row">{x.ad}</th><td>{x.plan ?? YOK}</td><td>{x.gercek ?? YOK}</td><td data-ton={x.fark?.ton}>{x.fark?.metin ?? ''}</td></tr>)}</tbody></table>
      </Bolum>
      {paylar !== undefined && (
        <Bolum ad="Plandaki paylar">
          <table className="tc-ip-tablo tc-ip-kayit"><thead><tr><th scope="col">Makine</th><th scope="col" className="tc-ip-sayi">Adet</th><th scope="col">Başlangıç</th><th scope="col">Bitiş</th></tr></thead>
            <tbody>{paylar.map((p, i) => <tr key={`${String(p.kaynak.id)}-${String(i)}`}><td>{p.kaynak.ad}</td><td className="tc-ip-sayi" data-ad="Adet">{sayi(p.adet)}</td><td>{p.baslangic === undefined ? YOK : zamanMetni(p.baslangic)}</td><td>{p.bitis === undefined ? YOK : zamanMetni(p.bitis)}</td></tr>)}</tbody></table>
        </Bolum>
      )}
    </>
  );
}
// Akış Süresi'nin bu operasyon satırıyla aynı değerler; ölçülmemiş ve sıfır olan pay yazılmaz.
export function SureDagilimi({ g, v }: { g: IsGirdisi; v: IsVerisi }) {
  if (okunamadi(v.akis)) return <Bolum ad="Süre nereye gitti"><DurumKutusu durum="hata" mesaj="Süreler alınamadı." yenile={() => { void v.akis.refetch(); }} /></Bolum>;
  const o = v.olcu;
  if (o === undefined) return null;
  const durus = o.duraklamaDk === null && o.durusDk === null ? null : (o.duraklamaDk ?? 0) + (o.durusDk ?? 0);
  const hepsi = g.a.fason ? [['Sırada bekledi', o.beklemeDk, 'bekledi'], ['Firmada', o.fasonDk, 'firmada']] as const
    : [['Sırada bekledi', o.beklemeDk, 'bekledi'], ['Ayar', o.hazirlikDk, 'ayar'], ['Üretim', o.islemeDk, 'uretim'], ['Duruş', durus, 'durus']] as const;
  const paylar = hepsi.flatMap(([ad, dk, ton]) => (dk === null || dk <= 0 ? [] : [{ ad, deger: dk, ton, metin: Math.round(dk) === 0 ? '1 dk’dan az' : sureYaz(dk) }]));
  return paylar.length === 0 ? null : <Bolum ad="Süre nereye gitti" sag={<span className="tc-ip-soluk">{g.a.durum === 'calisiyor' ? 'şimdiye kadar, çalışma saatiyle' : 'çalışma saatiyle'}</span>}><PayCubugu etiket="Süre dağılımı" paylar={paylar} /></Bolum>;
}

const an = (s: UretimAkisiSatiri): string | null => (s.saatsiz === true ? new Date(s.zaman).toLocaleDateString('tr-TR', { dateStyle: 'medium' }) : zamanMetni(s.zaman));
// Bitirme satırı işin toplamını taşır (bitis dolu), reddedilen satır yazılmamış adettir; ikisi de sayım değildir.
const sayimMi = (s: UretimAkisiSatiri): boolean => s.asama === 'uretim' && s.bitis === null && s.sonuc !== 'reddedildi' && (s.saglam !== null || s.hurda !== null);
const KISISIZ = 'Kişi yazılmamış';
export function UretimKayitlari({ is, v }: { is: IsEmri; v: IsVerisi }) {
  const l = v.satirlar.filter(sayimMi).reverse();
  if (l.length === 0) return null;
  // Geri alınan sayım çizili durur, kişi toplamına girmez.
  const toplam = new Map<string, number>();
  for (const s of l) if (s.sonuc !== 'geri_alindi') toplam.set(s.ureten?.ad ?? KISISIZ, (toplam.get(s.ureten?.ad ?? KISISIZ) ?? 0) + (s.saglam ?? 0));
  const yeri = (s: UretimAkisiSatiri) => s.makine?.ad ?? s.istasyon?.ad ?? null;
  const baskaYer = l.some((s) => yeri(s) !== null && yeri(s) !== is.kaynak?.ad);
  return (
    <Bolum ad="Üretim kayıtları" sag={<span className="tc-ip-soluk">{[...toplam].map(([ad, n]) => `${ad} ${sayi(n)}`).join(' · ')}</span>}>
      <table className="tc-ip-tablo tc-ip-kayit"><thead><tr><th scope="col">Ne zaman</th><th scope="col">Kişi</th>{baskaYer && <th scope="col">Makine</th>}<th scope="col" className="tc-ip-sayi">Sağlam</th><th scope="col" className="tc-ip-sayi">Hurda</th><th scope="col">Açıklama</th></tr></thead>
        <tbody>{l.map((s) => (
          <tr key={s.id} data-geri={s.sonuc === 'geri_alindi' ? '' : undefined}><td className="tc-ip-an">{an(s)}</td><td>{s.ureten?.ad ?? YOK}</td>{baskaYer && <td>{yeri(s) ?? YOK}</td>}<td className="tc-ip-sayi" data-ad={s.saglam === null ? undefined : 'Sağlam'}>{s.saglam === null ? '' : sayi(s.saglam)}</td>
            <td className="tc-ip-sayi" data-ad={s.hurda === null ? undefined : 'Hurda'}>{s.hurda === null ? '' : sayi(s.hurda)}</td><td className="tc-ip-aciklama">{s.sonuc === 'geri_alindi' ? ['Geri alındı', s.neden].filter((x) => x !== null).join(' · ') : s.neden}</td></tr>
        ))}</tbody></table>
    </Bolum>
  );
}
export function Duruslar({ g, v }: { g: IsGirdisi; v: IsVerisi }) {
  const l = duruslar(v.satirlar, duruyorMu(g.a)).reverse();
  if (l.length === 0) return null;
  return (
    <Bolum ad="Duruşlar">
      <table className="tc-ip-tablo tc-ip-kayit"><thead><tr><th scope="col">Ne zaman</th><th scope="col">Neden</th><th scope="col">Kişi</th><th scope="col" className="tc-ip-sayi">Süre</th></tr></thead>
        <tbody>{l.map((d) => <tr key={d.s.id}><td className="tc-ip-an">{an(d.s)}</td><td>{d.neden ?? d.s.islem}</td><td>{d.s.ureten?.ad ?? YOK}</td><td className="tc-ip-sayi" data-ad="Süre">{d.sure ?? (d.suruyor ? 'sürüyor' : YOK)}</td></tr>)}</tbody></table>
    </Bolum>
  );
}

const NUMUNE: Readonly<Record<string, { ad: string; simge: SimgeAdi | null }>> = { tamam: { ad: 'uygun', simge: 'check' }, bozuk: { ad: 'sınır dışı', simge: 'x' }, eksik: { ad: 'eksik ölçü var', simge: 'clock' }, bos: { ad: 'ölçülmedi', simge: null } };
export function Olcum({ v }: { v: IsVerisi }) {
  if (okunamadi(v.kaliteSorgusu)) return <Bolum ad="Ölçüm"><DurumKutusu durum="hata" mesaj="Ölçümler alınamadı." yenile={() => { void v.kaliteSorgusu.refetch(); }} /></Bolum>;
  const k = v.kalite;
  if (k === undefined || k.balonlar.length === 0) return null;
  const numuneler = k.partiler.flatMap((p) => p.numuneler);
  const n = (h: string) => numuneler.filter((x) => x.hal === h).length;
  const rozet: { ton: RozetTonu; metin: string } | null = numuneler.length === 0 ? { ton: 'uyari', metin: 'Numune planı yok' } : n('bozuk') > 0 ? { ton: 'hata', metin: `${sayi(n('bozuk'))} parça sınır dışı` } : n('tamam') === numuneler.length ? { ton: 'tamam', metin: 'Ölçüldü' } : null;
  return (
    <Bolum ad="Ölçüm" rozet={rozet}>
      <Bilgi satirlar={[['Ölçülecek', `${sayi(k.balonlar.length)} ölçü${k.kritik > 0 ? `, ${sayi(k.kritik)} kritik` : ''}`], numuneler.length === 0 ? null : ['Ölçülen parça', `${sayi(n('tamam') + n('bozuk'))} / ${sayi(numuneler.length)}`]]} />
      {numuneler.length > 0 && (
        <ol className="tc-ip-numune" aria-label="Ölçülecek parçalar">{numuneler.map((x) => {
          const h = NUMUNE[x.hal];
          return <li key={x.sira} data-hal={x.hal} title={`${String(x.sira)}. parça: ${h?.ad ?? x.hal}`}><span>{x.sira}</span>{h?.simge != null && <Simge ad={h.simge} boyut="k" />}<span className="tc-gizli-etiket">{h?.ad ?? x.hal}</span></li>;
        })}</ol>
      )}
    </Bolum>
  );
}
export function KaliteKayitlari({ v }: { v: IsVerisi }) {
  const l = v.satirlar.filter((s) => s.asama === 'kalite' || ((s.hurda ?? 0) > 0 && sayimMi(s))).reverse();
  if (l.length === 0) return null;
  const sonuc = (s: UretimAkisiSatiri): ReactNode => (s.sonuc === 'geri_alindi' ? 'Geri alındı' : s.sonuc === 'bekliyor' ? <Link to="/kalite-merkezi/hatali-parcalar">Karar ver</Link> : s.asama === 'kalite' ? s.islem : 'Hurda');
  const adet = (s: UretimAkisiSatiri): number | null => s.hurda ?? s.bekleyenAdet ?? s.cikan ?? (s.saglam === null ? null : Math.abs(s.saglam));
  return (
    <Bolum ad="Hatalı ve hurda parçalar">
      <table className="tc-ip-tablo tc-ip-kayit"><thead><tr><th scope="col">Ne zaman</th><th scope="col">Neden</th><th scope="col">Kişi</th><th scope="col" className="tc-ip-sayi">Adet</th><th scope="col">Sonuç</th></tr></thead>
        <tbody>{l.map((s) => <tr key={s.id} data-geri={s.sonuc === 'geri_alindi' ? '' : undefined}><td className="tc-ip-an">{an(s)}</td><td>{s.neden ?? s.islem}</td><td>{s.ureten?.ad ?? YOK}</td><td className="tc-ip-sayi" data-ad="Adet">{adet(s) === null ? YOK : sayi(adet(s)!)}</td><td className="tc-ip-aciklama">{sonuc(s)}</td></tr>)}</tbody></table>
    </Bolum>
  );
}
