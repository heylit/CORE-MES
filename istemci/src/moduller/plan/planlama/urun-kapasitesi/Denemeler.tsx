import { useMemo } from 'react';
import type { KapasiteIstasyonu, KapasiteUrunu, UrunKapasitesiCevabi } from '#paylasilan/sozlesme/urun-kapasitesi.ts';
import { denemeEngeli, yetenSureOrani, type Deneme, type DenemeEngeli, type HesapAyari, type UrunSonucu } from '#paylasilan/urun-kapasitesi.ts';
import { Simge } from '../../../../ortak/arayuz/index.ts';
import { Hal } from '../ortak/sayfa/Sayfa.tsx';
import { DENEME_TURLERI, denemeDegistir, denenmisSonuclar, gerideMi, gerilikBasliktaMi, hesapIstasyonlari, hesapUrunleri, kesirli, opAdi, ozet, topla, type Denemeler as Liste } from './kurallar.ts';

interface Ortak { denemeler: Liste; dene: (l: Liste) => void }
const turAdi = (tur: keyof Deneme, i: KapasiteIstasyonu): string => ({
  vardiya: 'Günde 1 vardiya daha', cumartesi: 'Boş Cumartesiler çalışılsın', tezgah: i.kaynak === 'insan' ? '1 kişi daha' : '1 tezgâh daha', fason: '%25’i fasona',
}[tur]);
const ENGEL: Record<DenemeEngeli, string> = {
  'uc-vardiya': 'Bir vardiya daha sığmıyor; gün zaten dolu', 'bos-cumartesi-yok': 'Boş Cumartesi yok', 'kaynak-yok': 'Bağlı kaynağı yok', 'is-yok': 'Ürünün burada işi yok', bilinmiyor: 'Kapasitesi bilinmiyor',
};

// Deneme kapasiteyi çözer, geç yazılan adedi çözmez: ikisi ayrı söylenir.
const denemeSonucu = (r: UrunSonucu, u: KapasiteUrunu): ReturnType<typeof ozet> & { ek: string | null } => {
  const o = ozet(r, u);
  return gerideMi(u) && gerilikBasliktaMi(r) ? { ton: o.ton, metin: r.fasonVar ? 'Fason hariç kapasite yeter' : 'Kapasite yeter', ek: o.metin } : { ...o, ek: null };
};

// Denenenler, sonucun hemen altında: ekrandaki sayıların gerçek plan olmadığı gözden kaçmasın.
export function Denenenler({ c, denemeler, dene }: Ortak & { c: UrunKapasitesiCevabi }) {
  if (denemeler.size === 0) return null;
  return (
    <section className="tc-ykp-denenen" aria-label="Denenen">
      <b>Denenen:</b>
      {[...denemeler].flatMap(([id, d]) => { const i = c.istasyonlar.find((x) => x.id === id); return i === undefined ? [] : DENEME_TURLERI.filter((t) => d[t] === true).map((t) => (
        <button key={`${String(id)}|${t}`} type="button" aria-label={`${i.ad}, ${turAdi(t, i)}: kaldır`} onClick={() => { dene(denemeDegistir(denemeler, id, t, false)); }}>{i.ad}: {turAdi(t, i)} <Simge ad="x" boyut="k" /></button>
      )); })}
      <button type="button" className="tc-ykp-bag" onClick={() => { dene(new Map()); }}>Hepsini kaldır</button>
      <span className="tc-yp-soluk">Ekrandaki sonuçlar denemeye göredir; plana ve vardiyalara dokunmaz.</span>
    </section>
  );
}

// "Ne yaparsam yetişir?": açık veren istasyonlarda dört deneme; sonucu basmadan yazar.
export function Denemeler({ ham, c, r, ayar, denemeler, dene }: Ortak & {
  ham: { u: KapasiteUrunu; c: UrunKapasitesiCevabi; r: UrunSonucu }; c: UrunKapasitesiCevabi; r: UrunSonucu; ayar: HesapAyari;
}) {
  const { u } = ham;
  const idler = useMemo(() => [...new Set([...denemeler.keys(), ...(ham.r.enAcik > 0 ? ham.r.darbogazlar : []), ...(r.enAcik > 0 ? r.darbogazlar : [])])], [denemeler, ham.r, r]);
  const { paylas, oneUret } = ayar;
  const secenekler = useMemo(() => {
    const hesap = new Map(hesapIstasyonlari(ham.c).map((i) => [i.id, i]));
    return new Map(idler.map((id) => {
      const h = hesap.get(id)!, isVar = u.oplar.some((o) => o.istasyonId === id && !o.fason && topla(o.adet) > 0);
      return [id, DENEME_TURLERI.map((tur) => {
        const engel = denemeEngeli(h, tur, isVar);
        return { tur, engel, sonuc: engel === null ? denemeSonucu(denenmisSonuclar(ham.c, { paylas, oneUret }, u.id, denemeDegistir(denemeler, id, tur, true)).get(u.id)!, u) : null };
      })] as const;
    }));
  }, [ham.c, u, denemeler, paylas, oneUret, idler]);
  const tek = r.enAcik > 0 && r.darbogazlar.length === 1 ? r.darbogazlar[0]! : null;
  const sureler = useMemo(() => {
    if (tek === null) return [];
    const urunler = hesapUrunleri(c), istasyon = hesapIstasyonlari(c).find((i) => i.id === tek)!;
    return u.oplar.flatMap((o, x) => (o.istasyonId !== tek || o.fason || o.dkAdet === null || topla(o.adet) <= 0 ? [] : [{ o, oran: yetenSureOrani(urunler, istasyon, c.aylar.length, { paylas, oneUret }, u.id, x) }]));
  }, [c, u, tek, paylas, oneUret]);
  if (idler.length === 0) return null;
  return (
    <section className="tc-ykp-bolum" aria-label="Ne yaparsam yetişir?">
      <div className="tc-ykp-ust"><h2>Ne yaparsam yetişir?</h2><span className="tc-yp-soluk">Basınca yalnız bu ekranda denenir; her düğme sonucunu yazar.</span></div>
      {idler.map((id) => { const i = ham.c.istasyonlar.find((x) => x.id === id)!; return (
        <div key={id} className="tc-ykp-dene" role="group" aria-label={i.ad}>
          <h3>{i.ad}</h3>
          <div className="tc-ykp-secenekler">
            {secenekler.get(id)!.map(({ tur, engel, sonuc }) => { const acik = denemeler.get(id)?.[tur] === true; return (
              <button key={tur} type="button" aria-pressed={acik} disabled={engel !== null && !acik} onClick={() => { dene(denemeDegistir(denemeler, id, tur, !acik)); }}>
                <b>{turAdi(tur, i)}</b>{sonuc === null ? <small>{ENGEL[engel!]}</small> : <Hal ton={sonuc.ton}>{sonuc.metin}</Hal>}{sonuc?.ek != null && <small>{sonuc.ek}</small>}
              </button>
            ); })}
          </div>
          {id === tek && sureler.map(({ o, oran }) => (
            <p key={o.anahtar}>{oran === null
              ? `${opAdi(o)}: parça süresi ne kadar kısalsa da burada yetişmez; hazırlık ve öteki işler istasyonu dolduruyor.`
              : `Başka bir şey eklemeden burada yetişmesi için ${opAdi(o)} süresi en çok ${kesirli(Math.floor(o.dkAdet! * oran * 10) / 10)} dk olmalı (bugün ${kesirli(o.dkAdet!)} dk).`}</p>
          ))}
        </div>
      ); })}
    </section>
  );
}
