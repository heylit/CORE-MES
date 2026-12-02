import { useEffect, useRef, useState, type PointerEvent as TepkiIsaretcisi } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ToplantiCizimi, ToplantiIsaretiKaydi, ToplantiIsaretleriCevabi, ToplantiRaptiye3B } from '#paylasilan/sozlesme/toplantilar.ts';
import { CokSatir, Dugme, Girdi, OnayPenceresi, Pencere, Simge, Tablo, type Sutun } from '../../ortak/arayuz/index.ts';
import type { SimgeAdi } from '../../ortak/tasarim/simgeler.ts';
import {
  ISARET_RENKLERI, ISARET_RENK_ADI, ISARET_TURU_ADI, ISARET_YAZI_EN_UZUN, cizgiyeEkle, isaretBul, isaretReddi, type Isaret, type IsaretRengi,
} from '../../ortak/cizim/isaret/isaret.ts';
import { isaretleriCiz } from '../../ortak/cizim/isaret/katman.ts';
import { kutuNormalle } from '../../ortak/cizim/isaret/sayfa.ts';
import { api, hataIletisi } from '../../ortak/veri/api.ts';
import { tekrarKorumaliGonder, yeniIstekKimligi } from '../../ortak/veri/istek-kimligi.ts';
import { anahtarlar } from './anahtarlar.ts';

// 4129-3: toplantıda teknik resim üzerine işaret ve not. İşaret sayfanın 1 ölçekli görünüm noktasında tutulur; ekranda PDF'in
// çizildiği ölçekle çarpılır (ortak/cizim/isaret). Kurallar ekranda isaretReddi ile, sunucuda sözleşme şemasıyla aynıdır.

export type Arac = 'sec' | Isaret['tur'];
const ARAC_SIMGESI: Readonly<Record<Arac, SimgeAdi>> = { sec: 'target', raptiye: 'pin', ok: 'ok', daire: 'daire', cizgi: 'serbest-cizgi', yazi: 'yazi' };
const ARACLAR: readonly Arac[] = ['sec', 'raptiye', 'ok', 'daire', 'cizgi', 'yazi'];
const aracAdi = (a: Arac): string => (a === 'sec' ? 'Seç' : ISARET_TURU_ADI[a]);

const yol = (toplantiId: number, cizimId: number): string => `/toplantilar/${String(toplantiId)}/cizimler/${String(cizimId)}/isaretler`;

export function useCizimIsaretleri(toplantiId: number, cizimId: number | null) {
  return useQuery({
    queryKey: anahtarlar.isaretler(toplantiId, cizimId ?? 0),
    queryFn: () => api.get<ToplantiIsaretleriCevabi>(yol(toplantiId, cizimId ?? 0)),
    enabled: cizimId !== null,
  });
}

export function useIsaretKomutu(toplantiId: number, cizimId: number) {
  const istemci = useQueryClient();
  return useMutation({
    mutationFn: ({ ek, govde, kimlik }: { ek: string; govde: unknown; kimlik?: string }) => (kimlik === undefined
      ? api.post<ToplantiIsaretleriCevabi>(`${yol(toplantiId, cizimId)}${ek}`, govde)
      : tekrarKorumaliGonder((d) => api.post<ToplantiIsaretleriCevabi>(`${yol(toplantiId, cizimId)}${ek}`, govde, d), { istekKimligi: kimlik })),
    onSuccess: (c) => { istemci.setQueryData(anahtarlar.isaretler(toplantiId, cizimId), c); },
  });
}

// Raptiye numarası sayfadaki sırasıdır (katman.ts aynı sırayla numaralar); not listesi aynı numarayı gösterir.
export function raptiyeNumaralari(liste: readonly ToplantiIsaretiKaydi[]): Map<number, number> {
  const no = new Map<number, number>(), sayac = new Map<number, number>();
  for (const i of liste) {
    if (i.isaret.tur !== 'raptiye') continue;
    const n = (sayac.get(i.sayfa) ?? 0) + 1;
    sayac.set(i.sayfa, n); no.set(i.id, n);
  }
  return no;
}

export function IsaretAraclari({ arac, aracYaz, renk, renkYaz }: { arac: Arac; aracYaz: (a: Arac) => void; renk: IsaretRengi; renkYaz: (r: IsaretRengi) => void }) {
  return (
    <div className="tc-top-isaret-araclar" role="toolbar" aria-label="İşaret araçları">
      <span className="tc-top-isaret-grup">
        {ARACLAR.map((a) => (
          <button key={a} type="button" className="tc-top-isaret-arac" aria-pressed={arac === a} aria-label={aracAdi(a)} title={aracAdi(a)} onClick={() => aracYaz(a)}>
            <Simge ad={ARAC_SIMGESI[a]} boyut="k" />
          </button>
        ))}
      </span>
      <span className="tc-top-isaret-grup" role="radiogroup" aria-label="Renk">
        {ISARET_RENKLERI.map((r) => (
          <button
            key={r} type="button" role="radio" aria-checked={renk === r} aria-label={ISARET_RENK_ADI[r]} title={ISARET_RENK_ADI[r]}
            className="tc-top-isaret-renk" data-renk={r} onClick={() => renkYaz(r)}
          />
        ))}
      </span>
    </div>
  );
}

type Taslak = Isaret | null;

// PDF tuvalinin üstündeki işaret katmanı. Tuvalle aynı piksel ölçüsündedir; `olcek` tuval pikselinin sayfa noktasına oranıdır.
export function IsaretKatmani({
  en, boy, olcek, liste, arac, renk, secili, sec, koy,
}: {
  en: number; boy: number; olcek: number; liste: readonly ToplantiIsaretiKaydi[]; arac: Arac; renk: IsaretRengi;
  secili: number | null; sec: (id: number | null) => void; koy: (i: Isaret) => void;
}) {
  const tuval = useRef<HTMLCanvasElement>(null);
  const [taslak, taslakYaz] = useState<Taslak>(null);
  const basla = useRef<{ x: number; y: number } | null>(null);
  const isaretler = liste.map((i) => i.isaret as Isaret);
  const seciliSira = secili === null ? null : liste.findIndex((i) => i.id === secili);
  useEffect(() => {
    const c = tuval.current?.getContext('2d');
    if (!c) return;
    isaretleriCiz(c, olcek, taslak === null ? isaretler : [...isaretler, taslak], seciliSira === -1 ? null : seciliSira);
  });
  const nokta = (e: TepkiIsaretcisi<HTMLCanvasElement>): [number, number] => {
    const r = e.currentTarget.getBoundingClientRect();
    return [((e.clientX - r.left) * (en / r.width)) / olcek, ((e.clientY - r.top) * (boy / r.height)) / olcek];
  };
  const bitir = (i: Isaret | null) => {
    basla.current = null; taslakYaz(null);
    if (i !== null && isaretReddi(i) === null) koy(i);
  };
  const asagi = (e: TepkiIsaretcisi<HTMLCanvasElement>) => {
    const [x, y] = nokta(e);
    if (arac === 'sec') {
      const k = isaretBul(isaretler, x, y, 6 / olcek * 2);
      sec(k === null ? null : liste[k]!.id);
      return;
    }
    if (arac === 'raptiye' || arac === 'yazi') { koy(arac === 'raptiye' ? { tur: 'raptiye', x, y, renk } : { tur: 'yazi', x, y, metin: '', renk }); return; }
    e.currentTarget.setPointerCapture?.(e.pointerId);
    basla.current = { x, y };
    taslakYaz(arac === 'cizgi' ? { tur: 'cizgi', noktalar: [[x, y]], renk } : arac === 'ok' ? { tur: 'ok', x0: x, y0: y, x1: x, y1: y, renk } : { tur: 'daire', x, y, g: 0, y2: 0, renk });
  };
  const hareket = (e: TepkiIsaretcisi<HTMLCanvasElement>) => {
    const b = basla.current;
    if (b === null || taslak === null) return;
    const [x, y] = nokta(e);
    if (taslak.tur === 'cizgi') taslakYaz({ ...taslak, noktalar: cizgiyeEkle(taslak.noktalar, x, y) });
    else if (taslak.tur === 'ok') taslakYaz({ ...taslak, x1: x, y1: y });
    else if (taslak.tur === 'daire') taslakYaz({ tur: 'daire', renk: taslak.renk, ...kutuNormalle(b.x, b.y, x, y) });
  };
  return (
    <canvas
      ref={tuval} width={en} height={boy} className="tc-top-isaret-katman" data-arac={arac}
      role="img" aria-label={`İşaretler: ${String(liste.length)}`}
      onPointerDown={asagi} onPointerMove={hareket} onPointerUp={() => bitir(taslak)} onPointerCancel={() => bitir(null)}
    />
  );
}

// Raptiye notu ve yazı metni koyarken sorulur; ok, daire ve çizgi notsuz konur (not sonra tablodan yazılır).
export function IsaretNotuPenceresi({
  isaret, notMetni, baslik, yukleniyor, hata, kaydet, kapat,
}: {
  isaret: Isaret; notMetni: string | null; baslik: string; yukleniyor: boolean; hata: string | null;
  kaydet: (i: Isaret, not: string | null) => void; kapat: () => void;
}) {
  const [metin, metinYaz] = useState(isaret.tur === 'yazi' ? isaret.metin : '');
  const [not, notYaz] = useState(notMetni ?? '');
  const sonuc: Isaret = isaret.tur === 'yazi' ? { ...isaret, metin } : isaret;
  const red = isaretReddi(sonuc);
  return (
    <Pencere
      acik kapat={kapat} baslik={baslik}
      alt={(
        <>
          <Dugme onClick={kapat} disabled={yukleniyor}>Vazgeç</Dugme>
          <Dugme tur="birincil" yukleniyor={yukleniyor} disabled={red !== null} onClick={() => kaydet(sonuc, not.trim() === '' ? null : not.trim())}>Kaydet</Dugme>
        </>
      )}
    >
      {isaret.tur === 'yazi' && <Girdi etiket="Yazı" required maxLength={ISARET_YAZI_EN_UZUN} value={metin} onChange={(e) => metinYaz(e.target.value)} />}
      <CokSatir etiket="Not" maxLength={1000} value={not} onChange={(e) => notYaz(e.target.value)} />
      <p className="tc-top-ipucu">Not, tutanağın çizim notlarında görünür; karar ya da aksiyona çevrilebilir.</p>
      {hata !== null && <p className="tc-top-hata" role="alert">{hata}</p>}
    </Pencere>
  );
}

// Çizimin işaret notları: tutanakta konuşulanın listesi. Satır seçilince işaret sayfasıyla birlikte seçilir.
export function IsaretNotlari({
  c, liste, secili, sec, tutanakYaz, kararYap, aksiyonYap, degistir, sil,
}: {
  c: ToplantiCizimi; liste: readonly ToplantiIsaretiKaydi[]; secili: number | null; sec: (i: ToplantiIsaretiKaydi) => void; tutanakYaz: boolean;
  kararYap: (metin: string) => void; aksiyonYap: (metin: string) => void; degistir: (i: ToplantiIsaretiKaydi) => void; sil: (i: ToplantiIsaretiKaydi) => void;
}) {
  const no = raptiyeNumaralari(liste);
  const ad = (i: ToplantiIsaretiKaydi): string => (no.has(i.id) ? `${String(no.get(i.id))}` : ISARET_TURU_ADI[i.isaret.tur]);
  const etiket = (i: ToplantiIsaretiKaydi): string => (no.has(i.id) ? `${ISARET_TURU_ADI.raptiye} ${String(no.get(i.id))}` : ISARET_TURU_ADI[i.isaret.tur]);
  const ozet = (i: ToplantiIsaretiKaydi): string => `${c.ad}${c.revKodu === null ? '' : ` Rev ${c.revKodu}`}, s.${String(i.sayfa)} ${etiket(i)}: ${i.not ?? ''}`;
  const sutunlar: Sutun<ToplantiIsaretiKaydi>[] = [
    { anahtar: 'no', baslik: 'İşaret', kirilmaz: true, hucre: (i) => <span className="tc-top-isaret-ad"><span className="tc-top-isaret-nokta" data-renk={i.isaret.renk} aria-hidden="true" />{ad(i)}</span> },
    { anahtar: 'sayfa', baslik: 'Sayfa', kirilmaz: true, hizala: 'sag', hucre: (i) => i.sayfa },
    { anahtar: 'not', baslik: 'Not', kartta: true, hucre: (i) => i.not ?? <span className="tc-top-soluk">Not yok</span> },
    { anahtar: 'yazan', baslik: 'Yazan', kartta: true, kirilmaz: true, hucre: (i) => i.yazan.ad },
    {
      anahtar: 'eylem', baslik: '', sabit: 'sag', csv: false, kartTamSatir: true,
      hucre: (i) => (
        <span className="tc-top-isaret-eylem">
          {tutanakYaz && i.not !== null && <Dugme simge="check" aria-label={`${etiket(i)} notundan karar`} title="Karar yaz" onClick={() => kararYap(ozet(i))} />}
          {tutanakYaz && i.not !== null && <Dugme simge="flag" aria-label={`${etiket(i)} notundan aksiyon`} title="Aksiyon yaz" onClick={() => aksiyonYap(ozet(i))} />}
          {i.degistirebilir && <Dugme simge="edit" aria-label={`${etiket(i)} notunu değiştir`} title="Notu değiştir" onClick={() => degistir(i)} />}
          {i.degistirebilir && <Dugme simge="trash" aria-label={`${etiket(i)} işaretini sil`} title="İşareti sil" onClick={() => sil(i)} />}
        </span>
      ),
    },
  ];
  if (liste.length === 0) return <p className="tc-top-ipucu">Bu çizimde işaret yok.</p>;
  return (
    <div className="tc-top-isaret-notlari" data-secili={secili ?? undefined}>
      <Tablo etiket={`${c.ad} işaret notları`} sutunlar={sutunlar} satirlar={liste} satirAnahtari={(i) => i.id} satirSec={sec} />
    </div>
  );
}

export function IsaretSilPenceresi({ ad, yukleniyor, sil, kapat }: { ad: string; yukleniyor: boolean; sil: () => void; kapat: () => void }) {
  return (
    <OnayPenceresi acik baslik="İşareti sil" tehlikeli onayMetni="Sil" yukleniyor={yukleniyor} vazgec={kapat} onayla={sil}>
      <p className="tc-top-ipucu">{`${ad} ve notu silinir.`}</p>
    </OnayPenceresi>
  );
}

// 4129-4: 3B modelin raptiye notları. Numara konma sırasıdır (modeldeki düğmeyle aynı); satır seçilince model raptiyenin
// konduğu açıya döner.
export const raptiye3BAdi = (no: number): string => `3B raptiye ${String(no)}`;

export function Raptiye3BNotlari({
  c, liste, sec, tutanakYaz, kararYap, aksiyonYap, degistir, sil,
}: {
  c: ToplantiCizimi; liste: readonly ToplantiRaptiye3B[]; sec: (r: ToplantiRaptiye3B) => void; tutanakYaz: boolean;
  kararYap: (metin: string) => void; aksiyonYap: (metin: string) => void; degistir: (r: ToplantiRaptiye3B) => void; sil: (r: ToplantiRaptiye3B) => void;
}) {
  const no = new Map(liste.map((r, k) => [r.id, k + 1]));
  const etiket = (r: ToplantiRaptiye3B): string => raptiye3BAdi(no.get(r.id) ?? 0);
  const ozet = (r: ToplantiRaptiye3B): string => `${c.ad}${c.revKodu === null ? '' : ` Rev ${c.revKodu}`}, ${etiket(r)}: ${r.not ?? ''}`;
  const sutunlar: Sutun<ToplantiRaptiye3B>[] = [
    { anahtar: 'no', baslik: 'İşaret', kirilmaz: true, hucre: (r) => <span className="tc-top-isaret-ad"><Simge ad="pin" boyut="k" />{no.get(r.id)}</span> },
    { anahtar: 'sayfa', baslik: 'Yer', kirilmaz: true, hucre: () => '3B' },
    { anahtar: 'not', baslik: 'Not', kartta: true, hucre: (r) => r.not ?? <span className="tc-top-soluk">Not yok</span> },
    { anahtar: 'yazan', baslik: 'Yazan', kartta: true, kirilmaz: true, hucre: (r) => r.yazan.ad },
    {
      anahtar: 'eylem', baslik: '', sabit: 'sag', csv: false, kartTamSatir: true,
      hucre: (r) => (
        <span className="tc-top-isaret-eylem">
          {tutanakYaz && r.not !== null && <Dugme simge="check" aria-label={`${etiket(r)} notundan karar`} title="Karar yaz" onClick={() => kararYap(ozet(r))} />}
          {tutanakYaz && r.not !== null && <Dugme simge="flag" aria-label={`${etiket(r)} notundan aksiyon`} title="Aksiyon yaz" onClick={() => aksiyonYap(ozet(r))} />}
          {r.degistirebilir && <Dugme simge="edit" aria-label={`${etiket(r)} notunu değiştir`} title="Notu değiştir" onClick={() => degistir(r)} />}
          {r.degistirebilir && <Dugme simge="trash" aria-label={`${etiket(r)} işaretini sil`} title="İşareti sil" onClick={() => sil(r)} />}
        </span>
      ),
    },
  ];
  if (liste.length === 0) return <p className="tc-top-ipucu">Bu modelde raptiye yok.</p>;
  return (
    <div className="tc-top-isaret-notlari">
      <Tablo etiket={`${c.ad} 3B notları`} sutunlar={sutunlar} satirlar={liste} satirAnahtari={(r) => r.id} satirSec={sec} />
    </div>
  );
}

// 3B raptiye notu: yalnız not sorulur (yer modelde seçilmiştir).
export function Raptiye3BNotuPenceresi({ baslik, notMetni, yukleniyor, hata, kaydet, kapat }: {
  baslik: string; notMetni: string | null; yukleniyor: boolean; hata: string | null; kaydet: (not: string | null) => void; kapat: () => void;
}) {
  const [not, notYaz] = useState(notMetni ?? '');
  return (
    <Pencere
      acik kapat={kapat} baslik={baslik}
      alt={(
        <>
          <Dugme onClick={kapat} disabled={yukleniyor}>Vazgeç</Dugme>
          <Dugme tur="birincil" yukleniyor={yukleniyor} onClick={() => kaydet(not.trim() === '' ? null : not.trim())}>Kaydet</Dugme>
        </>
      )}
    >
      <CokSatir etiket="Not" maxLength={1000} value={not} onChange={(e) => notYaz(e.target.value)} />
      <p className="tc-top-ipucu">Not, tutanağın çizim notlarında görünür; karar ya da aksiyona çevrilebilir. Notu seçince model bu açıya döner.</p>
      {hata !== null && <p className="tc-top-hata" role="alert">{hata}</p>}
    </Pencere>
  );
}

export const yeniKimlik = yeniIstekKimligi;
export const isaretHatasi = (e: unknown): string => hataIletisi(e, 'İşaret kaydedilemedi');
