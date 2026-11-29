import type { ReactNode } from 'react';
import { yuzdeMetni } from '../../../../../../arkon/web/src/data/yuzde.ts';
import { durusNedeni } from '../cekirdek/ayarlar.ts';
import { dakika, saat } from '../cekirdek/bicim.ts';
import { CAGRI_EKIPLERI } from '../cekirdek/sabitler.ts';
import { useArkon } from '../veri/baglam.ts';
import { enDusukOee, kapsamKisa, karoSinifi, type PanoOzeti } from './kurallar.ts';
import { KisaSatir } from './Halka.tsx';

// 3885 B: panonun sağ sütunu. Bakılması gereken her şey tek yerde, bölüm başına kısa liste: plansız duruş, açık çağrı,
// açık arıza, önümüzdeki 8 saatin planlı duruşu, en düşük OEE. Boş bölüm "yok" yazar; bölüm gizlenmez ki yeri değişmesin.
const ekipAdi = (k: string): string => CAGRI_EKIPLERI.find((x) => x.k === k)?.l ?? k;

function Bolum({ baslik, sayi, children }: { baslik: string; sayi: number; children: ReactNode }) {
  return (
    <section className="tc-ay3-dikkat-bolum" aria-label={baslik}>
      <h4>{baslik}<span>{sayi}</span></h4>
      <div className="tc-ay3-kliste">{children}</div>
    </section>
  );
}

export function DikkatPaneli({ o, simdi }: { o: PanoOzeti; simdi: number }) {
  const { ayarlar } = useArkon();
  const plansizlar = o.karolar.filter((k) => karoSinifi(k) === 'plansiz');
  const dusuk = enDusukOee(o.karolar);
  const arizalar = o.arizalar.filter((m) => m.type === 'ariza');
  const yok = (metin: string) => <small className="tc-ay3-not">{metin}</small>;
  return (
    <aside className="tc-ay3-dikkat" aria-label="Dikkat isteyenler">
      <h3>Dikkat isteyenler</h3>
      <Bolum baslik="Plansız duruş" sayi={plansizlar.length}>
        {plansizlar.length ? plansizlar.map((k) => (
          <KisaSatir key={k.s.id} sol={k.s.wcName} kod={k.s.id}
            ad={k.last?.reason ? durusNedeni(ayarlar, k.last.reason)?.l ?? k.last.reason : 'Neden girilmedi'}
            deger={k.since ? `${String(dakika(simdi - k.since))} dk` : '—'} alt={k.s.name} renk="stop" />
        )) : yok('Plansız duruş yok')}
      </Bolum>
      <Bolum baslik="Açık çağrı" sayi={o.acikCagrilar.length}>
        {o.acikCagrilar.length ? o.acikCagrilar.map((c) => (
          <KisaSatir key={c.id} sol={ekipAdi(c.team)} kod={c.machine} ad={c.esc ? 'YÜKSELTİLDİ' : c.ack ? `Üstlendi: ${c.ackBy || ''}` : 'Bekliyor'}
            deger={`${String(dakika(simdi - (c.open ?? simdi)))} dk`} alt={c.note || '—'} renk={c.esc ? 'stop' : c.ack ? 'done' : 'hazard'} />
        )) : yok('Açık çağrı yok')}
      </Bolum>
      <Bolum baslik="Açık arıza" sayi={arizalar.length}>
        {arizalar.length ? arizalar.map((m) => (
          <KisaSatir key={m.id} sol={m.mc || ''} kod={m.st} ad={m.title} deger={`${String(dakika(simdi - m.openedAt))} dk`}
            alt={m.ackBy ? `üstlenen: ${m.ackBy}` : 'üstlenen yok'} renk="stop" />
        )) : yok('Açık arıza yok')}
      </Bolum>
      <Bolum baslik="Planlı duruş · 8 saat" sayi={o.yaklasanDuruslar.length}>
        {o.yaklasanDuruslar.length ? o.yaklasanDuruslar.map((w) => (
          <KisaSatir key={w.d.id + String(w.s)} sol={`${saat(w.s)}–${saat(w.e)}`} kod={kapsamKisa(w.d, ayarlar)}
            ad={w.d.title || durusNedeni(ayarlar, w.d.reason)?.l || ''} deger={w.s <= simdi ? 'sürüyor' : `${String(dakika(w.s - simdi))} dk`}
            alt={durusNedeni(ayarlar, w.d.reason)?.l ?? ''} renk="done" />
        )) : yok('Planlı duruş yok')}
      </Bolum>
      <Bolum baslik="En düşük OEE" sayi={dusuk.length}>
        {dusuk.length ? dusuk.map((k) => (
          <KisaSatir key={k.s.id} sol={k.s.wcName} kod={k.s.id} ad={k.s.name} deger={yuzdeMetni(k.c.oee)} alt={k.look.etiket}
            renk={(k.c.oee ?? 1) < 0.6 ? 'stop' : undefined} />
        )) : yok('OEE verisi yok')}
      </Bolum>
    </aside>
  );
}
