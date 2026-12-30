import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { KapasiteUrunu, UrunKapasitesiCevabi } from '#paylasilan/sozlesme/urun-kapasitesi.ts';
import { AZAMI_PLAN_ADEDI, agirliklaDagit, type UrunSonucu } from '#paylasilan/urun-kapasitesi.ts';
import { Dugme } from '../../../../ortak/arayuz/index.ts';
import { tarihSaatMetni } from '../../../../ortak/veri/zaman-metni.ts';
import { adetOku, ayiYaz, ayUzun, dagitimIstasyonu, gelenler, sayi, talebi, topla, type GosterilenAy } from './kurallar.ts';
import type { PlanYazma } from './plan-yazma.ts';

const YOK = '—';
const ayni = (a: number, b: number): boolean => Math.round(a) === Math.round(b);

// Uzun adet kutuda kesilmesin: "1.200" ve "12.500" geniş, daha uzunu en geniş kutudadır.
const genislik = (metin: string): string | undefined => (metin.length <= 3 ? undefined : metin.length <= 6 ? 'genis' : 'en-genis');

// Kutudan çıkınca ya da Enter'la kaydolur; Escape eski değere döner; boş kutu siparişten gelendir. Kayıt sürerken de yazılır. Reddedilen yazı
// kutuda kalır ve kutudan çıkınca kendiliğinden yeniden gönderilmez: başkasının yazdığı, okunmadan ezilmesin.
function AdetKutusu({ ay, adet, gelen, yaz }: { ay: string; adet: number; gelen: number; yaz: PlanYazma }) {
  const [taslak, taslakYaz] = useState<string | null>(null);
  const [odakta, odaktaYaz] = useState(false);
  const [gonderilen, gonderilenYaz] = useState<string | null>(null);
  const [bozuk, bozukYaz] = useState<string | null>(null);
  const kutu = useRef<HTMLInputElement>(null), yeniGirildi = useRef(false);
  // Girilen kutunun yazısı seçilir: ilk tuştan önce, yoksa tuş eskinin yanına yazılır. Fare bırakılınca seçim kalkar, ilk tıkta yeniden seçilir.
  useLayoutEffect(() => { if (odakta) kutu.current?.select(); }, [odakta]);
  const id = useId(), hataId = `${id}h`, elleId = `${id}e`;
  const birak = (): void => { taslakYaz(null); gonderilenYaz(null); bozukYaz(null); };
  const kaydet = (yeniden: boolean): void => {
    if (taslak === null || (!yeniden && taslak === gonderilen)) return;
    const bos = taslak.trim() === '', n = bos ? gelen : adetOku(taslak), bekler = yaz.bekler(ay);
    if (n === null || n > AZAMI_PLAN_ADEDI) { bozukYaz(n === null ? 'Tam sayı yazın' : `En çok ${sayi(AZAMI_PLAN_ADEDI)}`); return; }
    if (bekler === n) return;
    if (bekler === null && (bos ? n === adet : ayni(n, adet))) { birak(); yaz.hataSil(ay); return; }
    bozukYaz(null);
    gonderilenYaz(taslak);
    yaz.hataSil(ay);
    // Kayıt sürerken kutuya yeni bir şey yazıldıysa o durur.
    const kaydoldu = (t: string | null): boolean => t === taslak || (t !== null && adetOku(t) === n);
    yaz.ayYaz(ay, n, () => { taslakYaz((t) => (kaydoldu(t) ? null : t)); gonderilenYaz((t) => (kaydoldu(t) ? null : t)); });
  };
  const vazgec = (): void => {
    const bekler = yaz.bekler(ay);
    birak();
    yaz.hataSil(ay);
    if (bekler !== null) { const m = String(Math.round(bekler)); taslakYaz(m); gonderilenYaz(m); }
  };
  const hata = bozuk ?? (taslak !== null ? yaz.hata(ay) : null);
  const elle = !ayni(adet, gelen), ipucu = `Siparişten gelen ${sayi(gelen)}`;
  const gorunen = taslak ?? (odakta ? String(Math.round(adet)) : sayi(adet));
  const aciklama = [hata === null ? null : hataId, elle ? elleId : null].filter((x) => x !== null).join(' ');
  return (
    <>
      <input ref={kutu} className="tc-ykp-kutu" inputMode="numeric" autoComplete="off" aria-label={`${ayUzun(ay)} plan adedi`} aria-invalid={hata !== null || undefined} aria-describedby={aciklama === '' ? undefined : aciklama}
        title={elle ? ipucu : undefined} data-elle={elle ? '' : undefined} data-en={genislik(gorunen)} value={gorunen}
        onFocus={() => { odaktaYaz(true); yeniGirildi.current = true; }} onMouseUp={(e) => { if (yeniGirildi.current && taslak === null) e.currentTarget.select(); yeniGirildi.current = false; }}
        onChange={(e) => { taslakYaz(e.target.value); gonderilenYaz(null); bozukYaz(null); }}
        onBlur={() => { odaktaYaz(false); kaydet(false); }}
        onKeyDown={(e) => { if (e.key === 'Enter') kaydet(true); else if (e.key === 'Escape') vazgec(); }} />
      {elle && <span id={elleId} hidden>{ipucu}</span>}
      {hata !== null && <span id={hataId} role="alert" className="tc-ykp-hata">{hata}</span>}
    </>
  );
}

export function PlanSatirlari({ u, aylar, hesapAylari, yaz }: { u: KapasiteUrunu; aylar: readonly GosterilenAy[]; hesapAylari: readonly string[]; yaz: PlanYazma | null }) {
  const talep = talebi(u, hesapAylari), gelen = gelenler(u, hesapAylari), gec = u.plan?.gec ?? [];
  const gorunen = aylar.flatMap((a) => (a.sira === null ? [] : [a.sira]));
  const toplam = (l: readonly number[]): string => sayi(topla(gorunen.map((t) => l[t] ?? 0)));
  const elle = u.plan !== null && u.plan.aylar.length > 0;
  const satir = (ad: string, alt: string, l: readonly number[], ton?: 'uyari'): ReactNode => (
    <tr className="tc-ykp-alt">
      <th scope="row"><b>{ad}</b><small>{alt}</small></th>
      {aylar.map((a) => { const n = a.sira === null ? null : l[a.sira] ?? 0; return <td key={a.ay} data-ton={ton !== undefined && n !== null && Math.round(n) > 0 ? ton : undefined}>{n === null ? YOK : <b>{sayi(n)}</b>}</td>; })}
      <td><b>{toplam(l)}</b></td>
    </tr>
  );
  return (
    <>
      <tr className="tc-ykp-plan">
        <th scope="row"><b>Plan adedi</b><small>{elle ? `Elle yazıldı: ${u.plan!.yazan === null ? '' : `${u.plan!.yazan}, `}${tarihSaatMetni(u.plan!.yazildi)}` : 'Sipariş ve üretim emirlerinden'}</small></th>
        {aylar.map((a) => <td key={a.ay}>{a.sira === null ? YOK : yaz === null ? <b>{sayi(talep[a.sira]!)}</b> : <AdetKutusu key={a.ay} ay={a.ay} adet={talep[a.sira]!} gelen={gelen[a.sira]!} yaz={yaz} />}</td>)}
        <td><b>{toplam(talep)}</b></td>
      </tr>
      {gorunen.some((t) => !ayni(talep[t]!, gelen[t]!)) && satir('Siparişten gelen', 'Teslim ayına göre açık sipariş ve emir', gelen)}
      {gorunen.some((t) => Math.round(gec[t] ?? 0) > 0) && satir('Teslimden geç planlanan', 'Siparişinin tesliminden sonraki aya yazılan', gec, 'uyari')}
    </>
  );
}

export function PlanDugmeleri({ u, r, c, aylar, yaz }: { u: KapasiteUrunu; r: UrunSonucu; c: UrunKapasitesiCevabi; aylar: readonly GosterilenAy[]; yaz: PlanYazma }) {
  const talep = talebi(u, c.aylar), siralar = aylar.flatMap((a) => (a.sira === null ? [] : [{ ay: a.ay, t: a.sira }]));
  const i = dagitimIstasyonu(u, r, c), toplam = topla(siralar.map(({ t }) => talep[t]));
  const gunler = siralar.map(({ t }) => i?.gun[t] ?? 0);
  const engel = toplam <= 0 ? 'Görünen aylarda dağıtılacak adet yok.' : topla(gunler) <= 0 ? 'Çalışma günü bilinen istasyon yok.' : null;
  const elle = u.plan !== null && u.plan.aylar.length > 0;
  const dagit = (): void => {
    const pay = agirliklaDagit(toplam, gunler);
    yaz.gonder(ayiYaz(u.aylik, new Map(siralar.map(({ ay }, x) => [ay, pay[x]!]))), 'Dağıtıldı');
  };
  return (
    <div className="tc-ykp-ust">
      <Dugme simge="calendar" disabled={engel !== null || yaz.suruyor} title={engel ?? `${i!.ad} çalışma günlerine göre, görünen aylara bölünür.`} onClick={dagit}>Kalanı güne göre dağıt</Dugme>
      {elle && <Dugme disabled={yaz.suruyor} onClick={() => { yaz.gonder([], 'Siparişten gelene dönüldü'); }}>Siparişten gelene dön</Dugme>}
      {yaz.geri !== null && <span className="tc-ykp-geri" role="status">{yaz.geri.metin}, <button type="button" className="tc-ykp-bag" disabled={yaz.suruyor} onClick={yaz.geriAl}>geri al</button></span>}
      {yaz.suruyor && <span className="tc-yp-soluk" role="status">Kaydediliyor</span>}
      {engel !== null && <span className="tc-yp-soluk">{engel}</span>}
      {engel === null && <span className="tc-yp-soluk">Plan adedi kutularına yazın; boş bırakılan ay siparişten gelene döner.</span>}
    </div>
  );
}
