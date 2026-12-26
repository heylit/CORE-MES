import { Kart, Tablo, useBildirim, type Sutun } from '../../../../ortak/arayuz/index.ts';
import type { PlanlamaEkranOzellikleri } from '../gorunumler.ts';
import type { CalismaKomutu } from '../kayit.ts';
import { gercekFasoncular } from '../kaynak-kodu.tsx';
import type { Fasoncu, PlanVerisi } from '../tipler.ts';
import { SayiGirdisi } from './SayiGirdisi.tsx';
import { AYAR_SINIRI, KAT_SINIRI, sayi, sinirliSayi, terminAyari, type FasonTerminAyari } from './kurallar.ts';

// Fasondan geliş günü girilmemişse planın kaç gün saydığı: genel ayar ve fasoncunun kendi katsayısı.
export function FasonSuresi(o: PlanlamaEkranOzellikleri) {
  const { bildir } = useBildirim(); const D = o.calisma?.D; const uyar = (ileti: string): void => { bildir('hata', ileti); };
  if (D === undefined) return <p className="tc-yp-soluk">Planlama çalışması açılınca fason süreleri burada görünür.</p>;
  return <><AyarKarti D={D} komut={o.komut} uyar={uyar} /><KatsayiKarti D={D} komut={o.komut} uyar={uyar} /></>;
}

export function AyarKarti({ D, komut, uyar }: { D: PlanVerisi; komut: CalismaKomutu | null; uyar: (ileti: string) => void }) {
  const A = terminAyari(D);
  const yaz = (k: keyof FasonTerminAyari, metin: string) => {
    const s = AYAR_SINIRI[k]; const x = sinirliSayi(metin, s.min, s.max);
    if (x === null) { uyar('Geçerli bir sayı girin.'); return; }
    if (x === A[k] || !komut) return;
    komut.degistir('Varsayılan termin ayarı', (t) => {
      (t.D as Record<string, unknown>).terminAyar = { ...(typeof t.D.terminAyar === 'object' && t.D.terminAyar ? t.D.terminAyar : {}), [k]: x };
    }, { ayrinti: `${k}: ${A[k]} → ${x}` });
  };
  return (
    <Kart baslik="Bütün fasoncular" simge="gear">
      <div className="tc-pys-alanlar">
        {(Object.keys(AYAR_SINIRI) as (keyof FasonTerminAyari)[]).map((k) => (
          <label key={k} className="tc-pys-alan">
            <span>{AYAR_SINIRI[k].ad}</span>
            {komut
              ? <SayiGirdisi deger={A[k]} etiket={AYAR_SINIRI[k].ad} min={AYAR_SINIRI[k].min} max={AYAR_SINIRI[k].max} adim={AYAR_SINIRI[k].adim} yaz={(m) => { yaz(k, m); }} />
              : <b className="mono">{sayi(A[k], 2)}</b>}
          </label>
        ))}
      </div>
      <p className="tc-pys-kucuk">
        Fasondan geliş günü girilmemişse plan süreyi fasoncunun süresi × katsayı + adetle orantılı ek gün sayar; girilen gün bunun yerine geçer.
        Plana girmesine {sayi(A.esik, 0)} gün kalmış ve geliş günü girilmemiş fason için uyarı çıkar.
      </p>
    </Kart>
  );
}

type KatSatiri = { tur: 'fas'; x: Fasoncu };

export function KatsayiKarti({ D, komut, uyar }: { D: PlanVerisi; komut: CalismaKomutu | null; uyar: (ileti: string) => void }) {
  const A = terminAyari(D);
  const yaz = (r: KatSatiri, k: 'terminKat' | 'terminEk', metin: string) => {
    const s = KAT_SINIRI[k]; const x = metin.trim() === '' ? null : sinirliSayi(metin, s.min, s.max);
    if (metin.trim() !== '' && x === null) { uyar('Geçerli bir sayı girin.'); return; }
    if (!komut) return;
    const kimlik = r.x.id; const once = r.x[k];
    komut.degistir('Fasoncu termin katsayısı', (t) => {
      const o = (t.D.fasoncular ?? []).find((y) => y.id === kimlik) as Record<string, unknown> | undefined;
      if (!o) return false;
      if (x == null) delete o[k]; else o[k] = x;
      return true;
    }, { ayrinti: `${kimlik} ${k === 'terminKat' ? 'katsayı' : 'ek gün'}: ${once == null ? 'genel' : String(once as number)} → ${x ?? 'genel'}` });
  };
  const gir = (r: KatSatiri, k: 'terminKat' | 'terminEk', genel: number, ad: string) => {
    const v = r.x[k] == null ? null : Number(r.x[k]);
    return komut
      ? <SayiGirdisi deger={v} etiket={ad} min={KAT_SINIRI[k].min} max={KAT_SINIRI[k].max} adim={0.1} yer={sayi(genel, 2)} yaz={(m) => { yaz(r, k, m); }} />
      : <span className="mono">{v == null ? '—' : sayi(v, 2)}</span>;
  };
  const fas: KatSatiri[] = gercekFasoncular(D.fasoncular).map((x) => ({ tur: 'fas', x }));
  const fasSut: Sutun<KatSatiri>[] = [
    { anahtar: 'fasoncu', baslik: 'Fasoncu', hucre: (r) => <><b>{r.x.ad ?? r.x.id}</b><small className="tc-pys-not mono">{r.x.id}</small></> },
    { anahtar: 'kat', baslik: 'Katsayı ×', hizala: 'sag', hucre: (r) => gir(r, 'terminKat', A.katFas, `${r.x.ad ?? r.x.id} katsayı`) },
    { anahtar: 'ek', baslik: 'Ek gün / 100 adet', hizala: 'sag', hucre: (r) => gir(r, 'terminEk', A.ekFas, `${r.x.ad ?? r.x.id} ek gün`) },
  ];
  return (
    <Kart baslik="Fasoncu başına katsayı" simge="list">
      <p className="tc-pys-kucuk">Süre adımın kendi günüdür, yoksa ayardaki fason günü; firmanın katsayısı onu çarpar. Boş bırakılan alan genel katsayıyı kullanır (gri yazılan değer).</p>
      <Tablo etiket="Fasoncu katsayıları" sutunlar={fasSut} satirlar={fas} satirAnahtari={(r) => r.x.id} bosMesaj="Fasoncu yok." />
    </Kart>
  );
}
