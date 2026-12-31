import { useState } from 'react';
import { fmt } from '../../bicim.ts';
import * as K from '../../kurallar/index.ts';
import * as S from '../../sabitler/index.ts';
import { useSihirbaz } from '../baglam.ts';
import type { Taslak } from '../durum.ts';
import { girdiler } from '../turler.ts';
import type { Alan, Kategori } from '../../kurallar/index.ts';
import { KatalogSimgesi } from '../../ortak/KatalogSimgesi.tsx';
import { ResimAlani } from '../../ortak/ResimAlani.tsx';
import { Alanlar, Cip, CipGrubu, CokSatirAlani, MetinAlani, SecenekGrubu, Yardim } from '../parcalar.tsx';
import { Belgeler, TedarikciAlani } from './TicariAdimi.tsx';
import { TurKartlari } from './Baslangic.tsx';
import { AnalizAgirligi } from './AnalizAgirligi.tsx';
import { useOlcuAletleri } from '../../veri.ts';
import type { OlcuAleti } from '../../veri.ts';
import { standartAdlari, standartEtiketi, standartTercihi } from '../../standart-adlari.ts';
import type { KuralBaglami } from '../../kurallar/index.ts';

// 2117: hizmette ısıl işlem ve yüzey seçimleri (ör. hedef temper) hammaddedeki durumla aynı ASTM / EN adlarıyla görünür.
function hizmetEtiketi(d: Taslak, b: KuralBaglami): (x: string) => string {
  if (d.tur !== 'hizmet') return (x) => x;
  const adlar = standartAdlari(b.ortam.malzemeAyari, d.grade, d.cls);
  const standart = standartTercihi(d);
  return (x) => standartEtiketi(x, adlar, standart);
}

// Öteki türlerin ilk adımı (prototipte `gStep0`): tür ve kategori.
export function GenelBaslangic() {
  const { taslak: d, b, kurVeGit } = useSihirbaz();
  const katSec = (k: string) => {
    const y: Taslak = { ...d, g: { ...d.g } };
    if (d.g.kat !== k) {
      // Hizmetin adı ve yönü gruptan bağımsızdır; önden dolu gelen ya da yazılmış değer grup seçilince silinmez.
      const { ad, yon } = d.g;
      y.g = { kat: k, ...(d.g.tedarik ? { tedarik: d.g.tedarik } : {}), ...(d.g.sahipId ? { sahipId: d.g.sahipId } : {}), ...(d.tur === 'hizmet' ? { ...(ad ? { ad } : {}), ...(yon ? { yon } : {}) } : {}) };
      const c = S.DB_KAT[k];
      if (d.tur === 'demirbas' && c) {
        Object.assign(y.g, {
          durum: 'Kullanımda', omur: c.omur, yontem: 'Normal (doğrusal)', bakimAy: c.bakim || '',
          kalibrasyon: c.kal ? 'Gerekli' : 'Gerekli değil',
        });
      }
    }
    kurVeGit(y, 1);
  };
  const kat = d.tur === 'sarf' ? { baslik: 'Sarf kategorisi', l: S.SARF_KAT }
    : d.tur === 'demirbas' ? { baslik: 'Demirbaş kategorisi', l: S.DB_KAT }
      : d.tur === 'hizmet' ? { baslik: 'Hizmet grubu', l: S.HZ_KAT } : null;
  return (
    <>
      <h4 className="tc-my-bas">Ne oluşturuyorsun?</h4>
      <TurKartlari />
      {kat ? (
        <>
          <h4 className="tc-my-bas">{kat.baslik}</h4>
          {d.tur === 'hizmet' && !d.g.kat && Boolean(d.g.ad) && <Yardim>"{String(d.g.ad)}" kartı için hizmet grubunu seçin; adı ve yönü sonraki adımda dolu gelir.</Yardim>}
          <div className="tc-my-kartlar">
            {girdiler<Kategori>(kat.l).filter(([k, c]) => !c.gizli || k === d.g.kat).map(([k, c]) => (
              <button key={k} type="button" className="tc-my-kart tc-my-kart-kat" data-tur={d.tur} aria-pressed={d.g.kat === k} onClick={() => { katSec(k); }}>
                <span className="tc-my-kart-ikon"><KatalogSimgesi yol={K.katIkon(d.tur, k, b) ?? S.OPT_ICON[c.ikon ?? 'box'] ?? S.OPT_ICON.box} /></span>
                <span className="tc-my-kart-ad">{c.ad}</span>
              </button>
            ))}
          </div>
        </>
      ) : (
        <Yardim>
          {d.tur === 'ticari_mal'
            ? 'Ticari mal kartı tanım ve ticari bilgilerden (tedarikçi, depo yeri, barkod, GTİP) oluşur; operasyon ve reçete yoktur.'
            : d.tur === 'yarimamul'
              ? 'Yarı mamul kartı tanım, operasyon rotası (no + operasyon kodu), ölçü-kalite ve ticari bilgilerden oluşur.'
              : 'Mamul kartı tanım, operasyonlar, ambalaj ve uygunluk ile ticari bilgilerden (barkod, GTİP) oluşur.'}
        </Yardim>
      )}
    </>
  );
}

// Seçimli alan (prototipte `gAlanHTML` sec/coklu kolu).
export function GenelSecim({ a, yazilacak }: { a: Alan; yazilacak?: (secim: string[]) => unknown }) {
  const { taslak: d, b, degistir } = useSihirbaz();
  const [grup, setGrup] = useState<string | null>(null);
  const gosterim = hizmetEtiketi(d, b);
  const v = d.g[a.k];
  // Çokluya çevrilmiş alanda eski kartın tek metni bir seçimdir.
  const secilenler = (x: unknown): string[] => (Array.isArray(x) ? x.map(String) : x ? [String(x)] : []);
  const cur = secilenler(v);
  const etiket = a.ad + (K.alanZorunlu(d, a, b) ? ' *' : '');
  const sec = (x: string) => {
    if (a.tip === 'sec') {
      // Hizmette çeşit zorunlu: seçili çeşide yeniden basmak seçimi kaldırmaz (kaldırıp aynısını seçmek isterleri silerdi).
      if (d.tur === 'hizmet' && a.k === 'cesit') {
        if (d.g.cesit === x) return;
        degistir((t) => { (S.HZ_CESIT_ANAHTARLARI as string[]).forEach((k) => { delete t.g[k]; }); t.g.cesit = x; });
        return;
      }
      degistir((t) => { t.g[a.k] = t.g[a.k] === x ? '' : x; });
      return;
    }
    degistir((t) => {
      const s = new Set(secilenler(t.g[a.k]));
      if (s.has(x)) s.delete(x); else s.add(x);
      const y = yazilacak ? yazilacak([...s]) : [...s];
      if (y === undefined) delete t.g[a.k]; else t.g[a.k] = y;
    });
  };
  const cip = (x: string) => (
    <Cip key={x} radyo={a.tip === 'sec'} basili={cur.includes(x)} ipucu={!!S.INFO[x]} baslik={S.INFO[x]?.split('||')[0]} tikla={() => { sec(x); }}>{gosterim(x)}</Cip>
  );
  const opts = a.opts ?? [];
  // Uzun liste grup grup açılır: basılan grup, yoksa seçili değerinki, o da yoksa öne çıkan grup.
  const tanimli = a.gruplar ?? [];
  const gruplar = tanimli.length === 0 ? [] : [
    ...tanimli.map((g) => ({ ad: g.ad, one: g.one === true, l: g.opts.filter((x) => opts.includes(x)) })),
    { ad: 'Eklenen', one: false, l: opts.filter((x) => !tanimli.some((g) => g.opts.includes(x))) },
  ].filter((g) => g.l.length > 0);
  const gorunen = gruplar.find((g) => g.ad === grup) ?? gruplar.find((g) => g.l.some((x) => cur.includes(x))) ?? gruplar.find((g) => g.one) ?? gruplar[0];
  // Seçili değer başka gruptayken de görünsün diye başlıkta yazar.
  const baslik = gorunen && a.tip === 'sec' && cur[0] ? `${a.ad}: ${gosterim(cur[0])}` : etiket;
  return (
    <SecenekGrubu baslik={baslik} ikon={K.gAlanIkon(a, d, b)} ikonAcik={cur.length > 0} sayac={a.tip === 'coklu' ? cur.length : undefined}>
      {gorunen && (
        <div className="tc-my-cipsekmeleri" role="group" aria-label={`${a.ad} grupları`}>
          {gruplar.map((g) => (
            <button key={g.ad} type="button" aria-pressed={g === gorunen} onClick={() => { setGrup(g.ad); }}>{g.ad}</button>
          ))}
        </div>
      )}
      <CipGrubu etiket={a.ad} radyo={a.tip === 'sec'}>{(gorunen?.l ?? opts).map(cip)}</CipGrubu>
    </SecenekGrubu>
  );
}

// Metin, sayı ve tarih alanı; öneri çipleri varsa altında (prototipte `gAlanHTML` öteki kolu).
function GenelAlan({ a }: { a: Alan }) {
  const { taslak: d, b, degistir } = useSihirbaz();
  const gosterim = hizmetEtiketi(d, b);
  const v = d.g[a.k];
  const salt = ESKI_KALIBRASYON.has(a.k);
  const etiket = salt ? <>{a.ad} <small>— eski kayıt, Kalibrasyon'dan okunur</small></> : a.ad + (K.alanZorunlu(d, a, b) ? ' *' : '');
  const yaz = (x: string | number) => { degistir((t) => { t.g[a.k] = x; }); };
  return (
    <MetinAlani
      etiket={etiket} deger={v} sayi={a.tip === 'num'} tip={a.tip === 'tarih' ? 'date' : 'text'} birim={a.u} ipucu={a.ph} genis={!!a.genis} yaz={yaz} saltOkunur={salt}
      alt={a.oneri && !salt ? (
        <CipGrubu etiket={`${a.ad} önerileri`}>
          {a.oneri.map((o) => (
            <Cip
              key={String(o)} basili={String(v) === String(o)}
              tikla={() => {
                const n = typeof o === 'string' && /^-?\d+(\.\d+)?$/.test(o) ? Number(o) : o;
                degistir((t) => { t.g[a.k] = String(t.g[a.k]) === String(n) ? '' : n; });
              }}
            >{typeof o === 'number' ? fmt(o) : gosterim(o)}
            </Cip>
          ))}
        </CipGrubu>
      ) : undefined}
    />
  );
}

// Prototipte `gAlanlarHTML`: seçimli alanlar kendi satırında, ötekiler alan ızgarasında, sıra korunur.
export function GenelAlanlar({ alanlar }: { alanlar: readonly Alan[] }) {
  const { taslak: d, b } = useSihirbaz();
  // 885 a: eski kalibrasyon alanları yalnız değeri olan kartta, salt okunur görünür.
  const gorunen = alanlar.filter((a) => K.gAlanGorunur(d, a, b) && (!ESKI_KALIBRASYON.has(a.k) || (d.g[a.k] ?? '') !== ''));
  const parcalar: (Alan | Alan[])[] = [];
  gorunen.forEach((a) => {
    if (a.tip === 'sec' || a.tip === 'coklu') parcalar.push(a);
    else {
      const son = parcalar[parcalar.length - 1];
      if (Array.isArray(son)) son.push(a); else parcalar.push([a]);
    }
  });
  return (
    <>
      {parcalar.map((p) => (Array.isArray(p)
        ? <Alanlar key={p.map((a) => a.k).join('|')}>{p.map((a) => <GenelAlan key={a.k} a={a} />)}</Alanlar>
        : <GenelSecim key={p.k} a={p} />))}
    </>
  );
}

// 885 a: kalibrasyon ayı, son kalibrasyon ve kuruluşu Kalibrasyon modülünündür; kart aleti numarasıyla anar, sunucu eski değeri korur.
const ESKI_KALIBRASYON = new Set(['kalAy', 'sonKal', 'kalKurulus']);
const ALET_DURUMU: Record<OlcuAleti['durum'], string> = {
  gecerli: 'Geçerli', yaklasan: 'Vadesi yaklaşıyor', gecmis: 'Kalibrasyonu geçmiş', 'kullanim-disi': 'Kullanım dışı', 'kayit-yok': 'Kalibrasyon kaydı yok',
};

export function OlcuAletiAlani() {
  const { taslak: d, degistir } = useSihirbaz();
  const aletler = useOlcuAletleri();
  const no = String(d.g.aletNo ?? '').trim().toUpperCase();
  const liste = aletler.data ?? [];
  const bagli = no === '' ? null : liste.find((a) => a.no === no) ?? null;
  const oneriler = no === '' ? [] : liste.filter((a) => a.no !== no && a.no.includes(no)).slice(0, 8);
  const alt = aletler.isError ? <p className="tc-my-kucuk">Ölçü aletleri okunamadı; numara kayıtta denetlenir.</p>
    : bagli ? <p className="tc-my-kucuk">{bagli.tur} · {ALET_DURUMU[bagli.durum]}{bagli.vade ? ` · vade ${bagli.vade.split('-').reverse().join('.')}` : ''}</p>
      : no !== '' && aletler.isSuccess ? <p className="tc-my-kucuk">Bu numarada ölçü aleti yok; alet önce Kalibrasyon'da açılır.</p>
        : undefined;
  return (
    <MetinAlani
      etiket={<>Alet no <small>— Kalibrasyon'daki ölçü aleti</small></>} deger={d.g.aletNo ?? ''} ipucu="ör. KMP-01"
      yaz={(v) => { degistir((t) => { t.g.aletNo = String(v); }); }}
      alt={<>{alt}{oneriler.length > 0 && (
        <CipGrubu etiket="Bulunan aletler">
          {oneriler.map((a) => <Cip key={a.no} basili={false} tikla={() => { degistir((t) => { t.g.aletNo = a.no; }); }}>{a.no}</Cip>)}
        </CipGrubu>
      )}</>}
    />
  );
}

// Demirbaş "Bakım ve kalibrasyon": sonraki tarihler.
export function BakimTarihleri() {
  const { taslak: d, b } = useSihirbaz();
  const l = K.gTarihler(d, b);
  if (!l.length) return <div className="tc-my-canli"><div className="tc-my-canli-not">Son bakım veya kalibrasyon tarihini girince sonraki tarih hesaplanır.</div></div>;
  return (
    <div className="tc-my-canli">
      {l.map((x) => (
        <div key={x.ad} className={x.kalanGun < 0 ? 'tc-my-gecti' : x.kalanGun <= 30 ? 'tc-my-yakin' : undefined}>
          <small>{x.ad}{x.bitis ? ' bitiş' : ' (sonraki)'}</small>
          <b>{K.tStr(x.sonraki, b)}</b>
          <small>{x.kalanGun < 0 ? `${String(-x.kalanGun)} gün geçti` : `${String(x.kalanGun)} gün kaldı`}</small>
        </div>
      ))}
    </div>
  );
}

// Adım tanımına göre öteki türlerin alan adımları (prototipte `gRender`'ın alan, alis, bakim ve belge kolları).
export function GenelAdim({ adim }: { adim: { ozel?: string; alanlar?: readonly Alan[] } }) {
  const { taslak: d, degistir, kartlar } = useSihirbaz();
  if (adim.ozel === 'belge') {
    return (
      <>
        <Belgeler />
        <CokSatirAlani etiket="Notlar" deger={d.com.not} ipucu="Kullanım talimatı, özel uyarılar" yaz={(v) => { degistir((t) => { t.com.not = v; }); }} />
      </>
    );
  }
  return (
    <>
      {adim.ozel === 'alis' && <Alanlar><TedarikciAlani /></Alanlar>}
      <GenelAlanlar alanlar={adim.alanlar ?? []} />
      {adim.alanlar?.some((a) => a.k === 'net') && <AnalizAgirligi />}
      {adim.alanlar?.some((a) => a.k === 'resim') && <ResimAlani tur={d.tur} no={kartlar.find((k) => k.kimlik === d.id)?.no} />}
      {adim.ozel === 'bakim' && d.tur === 'demirbas' && d.g.kalibrasyon === 'Gerekli' && <Alanlar><OlcuAletiAlani /></Alanlar>}
      {adim.ozel === 'bakim' && <BakimTarihleri />}
    </>
  );
}
