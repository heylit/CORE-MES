import { useMemo, useState, type FormEvent } from 'react';
import { Dugme, Girdi, Pencere, Secim } from '../../../../ortak/arayuz/index.ts';
import type { PlanlamaEkranOzellikleri, PlanlamaGorunumu } from '../gorunumler.ts';
import { MesaiSayfasi } from '../maliyet/asil/MesaiSayfasi.tsx';
import { ekMesaiFormu } from '../maliyet/formlar.ts';
import { ekMesaiTezgahiMi } from '../maliyet/kurallar.ts';
import { yazici } from '../maliyet/ortak.tsx';
import { Ufuk } from '../ufuk/Ufuk.tsx';
import type { KapasiteVerisi } from './kanca.ts';
import '../maliyet/maliyet.css';

// Üç nokta menüsünün pencereleri; yalnız açılınca yüklenir. Hesapları ve kayıtları bugünkü ekranlarındır.
export type Arac = 'mesailer' | 'kurallar' | 'yuk' | 'malzeme';
const ARAC_ADI: Readonly<Record<Arac, string>> = { mesailer: 'Ek mesailer', kurallar: 'Mesai kuralları ve kişi sayacı', yuk: 'Uzun dönem yük', malzeme: 'Uzun dönem malzeme ihtiyacı' };

function EkMesaiEkle({ v, o }: { v: KapasiteVerisi; o: PlanlamaEkranOzellikleri }) {
  const { c, simdi, adlar } = v; const F = useMemo(() => ekMesaiFormu(c, yazici(o.komut), Math.floor(simdi / 24)), [c, o.komut, simdi]);
  const [d, dYaz] = useState<Record<string, string>>(() => ({ m: '', ...F.ilk?.() })); const [ileti, iletiYaz] = useState<{ ton: 'hata' | 'tamam'; metin: string } | null>(null);
  const alan = (k: string) => (x: { target: { value: string } }): void => { dYaz({ ...d, [k]: x.target.value }); iletiYaz(null); };
  const secenek = (k: string) => (F.alanlar(d).find((a) => a.k === k)?.secenek ?? []).map((x) => ({ deger: x.deger, baslik: x.baslik }));
  const kaydet = (e: FormEvent): void => {
    e.preventDefault();
    const eksik = !d['m'] ? 'Tezgâh seçin.' : !d['gun'] ? 'Gün girin.' : !d['vardiya'] ? 'Vardiya seçin.' : F.kontrol?.(d, 1) ?? null;
    if (eksik !== null) { iletiYaz({ ton: 'hata', metin: eksik }); return; }
    if (F.kaydet(d)) iletiYaz({ ton: 'tamam', metin: 'Ek mesai eklendi. Plan güncellenince kullanılır.' });
  };
  return (
    <form className="tc-ypk-ekle" noValidate onSubmit={kaydet}>
      <Secim etiket="Tezgâh" value={d['m'] ?? ''} onChange={alan('m')} secenekler={[{ deger: '', baslik: 'Seçin' }, ...c.D.tezgahlar.filter((t) => ekMesaiTezgahiMi(t.id)).map((t) => ({ deger: t.id, baslik: adlar.kaynak(t.id) }))]} />
      <Girdi etiket="Gün" type="date" value={d['gun'] ?? ''} onChange={alan('gun')} />
      <Secim etiket="Vardiya" value={d['vardiya'] ?? ''} onChange={alan('vardiya')} secenekler={[{ deger: '', baslik: 'Seçin' }, ...secenek('vardiya')]} />
      <Dugme type="submit" tur="birincil" simge="plus">Ek mesai ekle</Dugme>
      {ileti !== null && <p role={ileti.ton === 'hata' ? 'alert' : 'status'} data-ton={ileti.ton}>{ileti.metin}</p>}
    </form>
  );
}

export default function AracPenceresi({ arac, v, o, kapat }: { arac: Arac; v: KapasiteVerisi; o: PlanlamaEkranOzellikleri; kapat: () => void }) {
  const git = (g: PlanlamaGorunumu): void => { kapat(); o.git(g); };
  return (
    <Pencere acik kapat={kapat} baslik={ARAC_ADI[arac]} tur="yan">
      {arac === 'yuk' || arac === 'malzeme' ? <Ufuk {...o} git={git} acilis={arac === 'yuk' ? 'yuk' : 'malzeme'} /> : (
        <div className="tc-ypk-pencere">
          {arac === 'mesailer' && o.komut !== null && <EkMesaiEkle v={v} o={o} />}
          <MesaiSayfasi c={v.c} T={v.T} para={o.yetki.maliyetOku} yaz={o.komut === null ? null : yazici(o.komut)} yalniz={arac} />
        </div>
      )}
    </Pencere>
  );
}
