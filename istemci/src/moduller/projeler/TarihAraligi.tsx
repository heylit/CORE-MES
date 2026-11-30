import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Dugme } from '../../ortak/arayuz/index.ts';
import { bugun, tarihMetni } from './gosterim.ts';
import {
  AY_ADLARI, GUN_KISA, aralikGunu, ayBasi, ayBasligi, ayEkle, ayIzgarasi, gecerliTarih, gunDurumu, gunSec, type Aralik,
} from './tarih-araligi.ts';

const OK_ADIMI: Readonly<Record<string, number>> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
const gunEtiketi = (t: string): string => `${String(Number(t.slice(8, 10)))} ${AY_ADLARI[Number(t.slice(5, 7)) - 1] ?? ''} ${t.slice(0, 4)}`;
const DURUM_ETIKETI = { baslangic: ', başlangıç', bitis: ', bitiş', tek: ', başlangıç ve bitiş', arada: ', aralıkta' } as const;

function ozetMetni(a: Aralik): string {
  const gun = aralikGunu(a);
  if (gun !== null) return `${tarihMetni(a.baslangic)} – ${tarihMetni(a.bitis)} · ${String(gun)} gün`;
  if (gecerliTarih(a.baslangic) && gecerliTarih(a.bitis)) return 'Bitiş başlangıçtan önce.';
  if (gecerliTarih(a.baslangic)) return `Başlangıç ${tarihMetni(a.baslangic)} · şimdi bitiş gününü seçin.`;
  return 'Başlangıç gününü seçin.';
}

// 4022: plan tarihleri takvimde aralık olarak seçilir ve görünür; tarih kutuları elle yazım ve klavye için yerinde kalır.
export function TarihAraligi({ etiket, aralik, degistir }: { etiket: string; aralik: Aralik; degistir: (a: Aralik) => void }) {
  const bugunTarihi = bugun();
  const [ay, ayYaz] = useState(() => ayBasi(gecerliTarih(aralik.baslangic) ? aralik.baslangic : bugunTarihi));
  const [odak, odakYaz] = useState<string | null>(null);
  const [onizleme, onizlemeYaz] = useState<string | null>(null);
  const kap = useRef<HTMLDivElement>(null);
  const gunler = ayIzgarasi(ay);
  const sekmeGunu = odak !== null && gunler.includes(odak) ? odak
    : [aralik.baslangic, bugunTarihi].find((t) => gunler.includes(t) && t.startsWith(ay.slice(0, 7))) ?? ay;

  // Kutudan yazılan başlangıç başka aydaysa takvim o aya geçer.
  useEffect(() => {
    if (gecerliTarih(aralik.baslangic)) ayYaz((onceki) => (aralik.baslangic.startsWith(onceki.slice(0, 7)) ? onceki : ayBasi(aralik.baslangic)));
  }, [aralik.baslangic]);

  useEffect(() => {
    if (odak === null) return;
    kap.current?.querySelector<HTMLButtonElement>(`[data-gun="${odak}"]`)?.focus();
  }, [odak, ay]);

  const tus = (e: KeyboardEvent<HTMLButtonElement>, gun: string) => {
    const adim = OK_ADIMI[e.key];
    if (adim === undefined) return;
    e.preventDefault();
    const yeni = new Date(Date.parse(`${gun}T00:00:00Z`) + adim * 86_400_000).toISOString().slice(0, 10);
    if (!yeni.startsWith(ay.slice(0, 7))) ayYaz(ayBasi(yeni));
    odakYaz(yeni);
  };

  return (
    <div className="tc-prj-aralik" ref={kap}>
      <div className="tc-prj-aralik-ust">
        <Dugme simge="chev-left" aria-label="Önceki ay" onClick={() => { ayYaz(ayEkle(ay, -1)); }} />
        <b aria-live="polite">{ayBasligi(ay)}</b>
        <Dugme simge="chev-right" aria-label="Sonraki ay" onClick={() => { ayYaz(ayEkle(ay, 1)); }} />
      </div>
      <div className="tc-prj-aralik-izgara" role="group" aria-label={`${etiket}: ${ayBasligi(ay)}`} onMouseLeave={() => { onizlemeYaz(null); }}>
        {GUN_KISA.map((g) => <span key={g} className="tc-prj-aralik-gunadi" aria-hidden="true">{g}</span>)}
        {gunler.map((g) => {
          const durum = gunDurumu(aralik, g, onizleme);
          return (
            <button
              key={g} type="button" data-gun={g} className="tc-prj-aralik-gun"
              data-durum={durum ?? undefined}
              data-disarida={g.startsWith(ay.slice(0, 7)) ? undefined : ''}
              aria-current={g === bugunTarihi ? 'date' : undefined}
              aria-pressed={durum === 'baslangic' || durum === 'bitis' || durum === 'tek'}
              aria-label={`${gunEtiketi(g)}${durum === null ? '' : DURUM_ETIKETI[durum]}`}
              tabIndex={g === sekmeGunu ? 0 : -1}
              onClick={() => { degistir(gunSec(aralik, g)); onizlemeYaz(null); odakYaz(g); }}
              onMouseEnter={() => { onizlemeYaz(g); }}
              onKeyDown={(e) => { tus(e, g); }}
            >
              {Number(g.slice(8, 10))}
            </button>
          );
        })}
      </div>
      <p className="tc-prj-aralik-ozet" aria-live="polite">{ozetMetni(aralik)}</p>
    </div>
  );
}
