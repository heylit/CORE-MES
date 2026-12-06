import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { KmResim } from '#paylasilan/sozlesme/kalite-merkezi-studyo.ts';
import { degisenHucreler, Dugme, Rozet, Tablo, useBildirim, useHucreDuzeni, type DuzenSutunu, type Sutun } from '../../../ortak/arayuz/index.ts';
import { IsCercevesi } from './IsCercevesi.tsx';
import { hataIletisi } from '../../../ortak/veri/api.ts';
import { operasyonMetni, type RotaOperasyonu } from './gruplar.ts';
import {
  karakteristikGovdesi, karakteristikHatalari, matrisKur, SINIF_BASLIKLARI, SINIF_LISTESI, matrisSuz, sorunlu, taslakDegisti, taslakKur, type KarakteristikTaslagi, type MatrisHucresi, type MatrisSatiri, type MatrisSuzgeci,
} from './matris.ts';
import { SiddetUyarisi, SinifRozeti } from './SinifRozeti.tsx';
import { balonSiddetleri, siddetUyarisi } from './kontrol-plani.ts';
import { useKarakteristikleriYaz, useParcaPfmeasi } from './veri.ts';

// Karakteristik matrisi (3848-1, APQP alt aracı): hangi operasyon hangi ölçüyü oluşturur, hangisi kontrol eder. Kontrol eden operasyon
// grup atamasından okunur (grup panelinde değişir); sınıf (CC/SC) ve oluşturan operasyon burada, kalite onayı olan yazar. Geniş ekranda
// kayan tablo (karakteristik sütunu sabit), telefonda kart (Kontrol yok başlığın yanında). Yazdırılır.
const HUCRE: Record<Exclude<MatrisHucresi, null>, { metin: string; ton: 'bilgi' | 'tamam' | 'pasif' }> = {
  olusturur: { metin: 'Oluşturur', ton: 'pasif' },
  kontrol: { metin: 'Kontrol', ton: 'bilgi' },
  ikisi: { metin: 'Oluşturur + kontrol', ton: 'tamam' },
};
const SINIF_SECENEKLERI = SINIF_LISTESI.map((x) => ({ deger: x, baslik: `${x} · ${SINIF_BASLIKLARI[x]}` }));

const BASKI_SINIFI = 'km-st-matris-baskida';

function durumRozetleri(s: MatrisSatiri): ReactNode {
  if (!sorunlu(s)) return null;
  return <>{s.kontrolsuz ? <Rozet ton="hata">Kontrol yok</Rozet> : null}{s.olusturanRotadaYok ? <Rozet ton="uyari">Rotada yok</Rozet> : null}</>;
}
const durumMetni = (s: MatrisSatiri): string => [s.kontrolsuz ? 'Kontrol yok' : null, s.olusturanRotadaYok ? 'Oluşturan op rotada yok' : null].filter(Boolean).join(', ');

function sinifRozeti(s: MatrisSatiri) {
  if (s.sinif !== null) return <SinifRozeti sinif={s.sinif} />;
  return s.kritik ? <Rozet ton="hata">Kritik</Rozet> : '—';
}
// 4207-7c: sınıf PFMEA şiddetiyle uyuşmazsa uyarı (kaydı durdurmaz); düzenlemede şiddet sütunu taslaktaki sınıfla anında değişir.
const siddetRozeti = (siddet: number | undefined, uyari: string | null) => (uyari === null || siddet === undefined ? null : <SiddetUyarisi siddet={siddet} uyari={uyari} />);

export function KarakteristikMatrisi({ acik, kapat, gomulu = false, resim, rota, duzenler }: {
  acik: boolean; kapat: () => void; gomulu?: boolean; resim: KmResim; rota: readonly RotaOperasyonu[]; duzenler: boolean;
}) {
  const { bildir } = useBildirim();
  const yaz = useKarakteristikleriYaz();
  const matris = useMemo(() => matrisKur(resim, rota), [resim, rota]);
  const pfmea = useParcaPfmeasi(resim.malzemeNo).data?.pfmea ?? null;
  const siddetler = useMemo(() => balonSiddetleri(pfmea), [pfmea]);
  const [suzgec, suzgecYaz] = useState<MatrisSuzgeci>(() => (matris.eksikSayisi > 0 ? 'eksik' : matris.ozelSayisi > 0 ? 'ozel' : 'hepsi'));
  // Yazdır yalnız matrisi basar: gövdeye açık zeminli düz tablo konur, öteki her şey baskıda gizlenir.
  useEffect(() => {
    const bitti = () => { document.body.classList.remove(BASKI_SINIFI); };
    window.addEventListener('afterprint', bitti);
    return () => { window.removeEventListener('afterprint', bitti); bitti(); };
  }, []);
  const yazdir = () => { document.body.classList.add(BASKI_SINIFI); window.print(); };
  const [taslak, taslakYaz] = useState<KarakteristikTaslagi[] | null>(null);
  const duzenlenebilir = duzenler && resim.eski !== true;
  const ozelSinif = matris.satirlar.filter((s) => s.sinif !== null);

  const kaydet = () => {
    if (taslak === null) return;
    yaz.mutate({ resim, govde: karakteristikGovdesi(resim.karakteristikSurum ?? 1, resim.surum, taslak) }, {
      onSuccess: () => { taslakYaz(null); bildir('tamam', 'Karakteristik matrisi kaydedildi.'); },
      onError: (h) => { bildir('hata', hataIletisi(h, 'Karakteristik matrisi kaydedilemedi.')); },
    });
  };
  const degistir = (no: number, f: (t: KarakteristikTaslagi) => KarakteristikTaslagi) => {
    taslakYaz((t) => (t ?? taslakKur(resim)).map((x) => (x.no === no ? f(x) : x)));
  };

  const opSutunlari: Sutun<MatrisSatiri>[] = rota.map((o) => ({
    anahtar: `op-${String(o.operasyonId)}`, baslik: operasyonMetni(o), kirilmaz: true, kartta: true,
    hucre: (s) => { const h = s.hucreler.get(o.operasyonId) ?? null; return h === null ? null : <Rozet ton={HUCRE[h].ton}>{HUCRE[h].metin}</Rozet>; },
    csv: (s) => { const h = s.hucreler.get(o.operasyonId) ?? null; return h === null ? '' : HUCRE[h].metin; },
  }));
  const sutunlar: Sutun<MatrisSatiri>[] = [
    { anahtar: 'no', baslik: 'Karakteristik', sabit: 'sol', hucre: (s) => `${String(s.no)} · ${s.nominal}${s.tolerans ? ` ${s.tolerans}` : ''}`, kartTamSatir: true },
    { anahtar: 'durum', baslik: 'Durum', hucre: durumRozetleri, csv: durumMetni },
    {
      anahtar: 'sinif', baslik: 'Sınıf', kartta: true, csv: (s) => s.sinif ?? (s.kritik ? 'Kritik' : ''),
      hucre: (s) => { const n = siddetler.get(s.no); const u = siddetUyarisi(s.sinif, n); return <>{sinifRozeti(s)}{u === null ? null : <> {siddetRozeti(n, u)}</>}</>; },
    },
    ...opSutunlari,
  ];
  // 4207 dilim 6a: sınıf ve oluşturan op hücre içinde yazılır (ortak hücre düzeni; Enter, Tab, Esc dilim 4 ile aynı).
  const duzenSutunlari: readonly DuzenSutunu[] = [
    { anahtar: 'no', baslik: 'Balon', kilitli: true },
    { anahtar: 'sinif', baslik: 'Sınıf', tur: 'secim', secenekler: SINIF_SECENEKLERI },
    { anahtar: 'olusturan', baslik: 'Oluşturan operasyon', tur: 'secim', secenekler: rota.map((o) => ({ deger: String(o.operasyonId), baslik: operasyonMetni(o) })) },
  ];
  // Listeden seçilen değer operasyon kimliğidir; elle "Op 20" ya da "20" yazılırsa rotadaki OP numarasıyla bulunur. Bulunamazsa NaN (hücre hatası).
  const opCoz = (v: string): number => {
    if (/^\d+$/.test(v) && rota.some((o) => o.operasyonId === Number(v))) return Number(v);
    const no = /^(?:op\s*)?(\d+)$/i.exec(v)?.[1];
    return rota.find((o) => no !== undefined && o.opNo === Number(no))?.operasyonId ?? Number.NaN;
  };
  const opYaz = ({ olusturanYazi: _eski, ...x }: KarakteristikTaslagi, v: string): KarakteristikTaslagi => {
    const id = v === '' ? null : opCoz(v);
    return id !== null && Number.isNaN(id) ? { ...x, olusturanOperasyonId: id, olusturanYazi: v } : { ...x, olusturanOperasyonId: id };
  };
  const balonAdi = (no: number) => `${String(no)} · ${resim.balonlar.find((x) => x.no === no)?.nominal ?? ''}`;
  const taslakOku = (t: KarakteristikTaslagi, sutun: string): string => {
    if (sutun === 'no') return balonAdi(t.no);
    if (sutun === 'sinif') return t.sinif ?? '';
    return t.olusturanOperasyonId === null ? '' : Number.isNaN(t.olusturanOperasyonId) ? (t.olusturanYazi ?? '') : String(t.olusturanOperasyonId);
  };
  const kayitli = useMemo(() => taslakKur(resim), [resim]);
  const rotaIdleri = useMemo(() => new Set(rota.map((o) => o.operasyonId)), [rota]);
  const kayitliOp = new Map(kayitli.map((k) => [k.no, k.olusturanOperasyonId]));
  const hatalar = new Map((taslak ?? []).map((t) => [t.no, karakteristikHatalari(t, rotaIdleri, kayitliOp.get(t.no) ?? null)]));
  const hataliHucre = [...hatalar].flatMap(([no, h]) => [...(h.sinif ? [`Balon ${String(no)} Sınıf`] : []), ...(h.olusturan ? [`Balon ${String(no)} Oluşturan operasyon`] : [])]);
  const degisenler = degisenHucreler(taslak ?? [], kayitli, (t) => String(t.no), ['sinif', 'olusturan'], taslakOku);
  const duzen = useHucreDuzeni<KarakteristikTaslagi>({
    satirlar: taslak ?? [], sutunlar: duzenSutunlari, satirAnahtari: (t) => String(t.no), oku: taslakOku, yazabilir: !yaz.isPending,
    etiket: (t) => `Balon ${String(t.no)}`,
    yaz: (anahtar, sutun, deger) => {
      const v = deger.trim();
      degistir(Number(anahtar), (x) => (sutun === 'sinif' ? { ...x, sinif: v === '' ? null : v }
        : opYaz(x, v)));
    },
  });
  const taslakSutunlari: Sutun<KarakteristikTaslagi>[] = duzenSutunlari.map((x): Sutun<KarakteristikTaslagi> => ({
    anahtar: x.anahtar, baslik: x.baslik, csv: false, sabit: x.anahtar === 'no' ? 'sol' : undefined, kirilmaz: x.anahtar === 'no' ? true : undefined,
    kartta: x.anahtar === 'no' ? undefined : true, kartTamSatir: x.anahtar === 'no' ? undefined : true,
    hucre: (t) => duzen.hucre(t, x, { hata: x.anahtar === 'no' ? undefined : hatalar.get(t.no)?.[x.anahtar as 'sinif' | 'olusturan'], degisti: degisenler.get(String(t.no))?.has(x.anahtar) ?? false }),
  }));
  if (siddetler.size > 0) {
    taslakSutunlari.splice(2, 0, {
      anahtar: 'siddet', baslik: 'PFMEA şiddeti', csv: false, kartta: true, kartTamSatir: true,
      hucre: (t) => { const s = siddetler.get(t.no); const u = siddetUyarisi(t.sinif, s); return s === undefined ? '—' : u === null ? String(s) : <>{String(s)} <Rozet ton="uyari">{u}</Rozet></>; },
    });
  }

  const degisen = taslak !== null && taslakDegisti(resim, taslak);
  const alt = taslak !== null
    ? <><p className="km-st-matris-hata" role="status">{hataliHucre.length ? `${String(hataliHucre.length)} hücre hatalı: ${hataliHucre.slice(0, 4).join(', ')}${hataliHucre.length > 4 ? ` ve ${String(hataliHucre.length - 4)} hücre daha` : ''}. Düzeltince Kaydet açılır.` : null}</p>
      <Dugme tur="ikincil" simge="x" disabled={yaz.isPending} onClick={() => { taslakYaz(null); }}>Vazgeç</Dugme>
      <Dugme simge="check" disabled={!degisen || hataliHucre.length > 0 || yaz.isPending} onClick={kaydet}>Kaydet</Dugme></>
    : <><Dugme tur="ikincil" simge="printer" onClick={yazdir}>Yazdır</Dugme>
      {duzenlenebilir ? <Dugme simge="edit" disabled={resim.balonlar.length === 0} onClick={() => { taslakYaz(taslakKur(resim)); }}>Sınıf ve oluşturanı düzenle</Dugme> : null}</>;

  return (
    <IsCercevesi gomulu={gomulu} acik={acik} kapat={kapat} baslik="Karakteristik matrisi" alt={alt} yapiskan={taslak !== null}>
      <div className="km-st-cmm">
        <p className="km-st-soluk">
          {resim.ad}{resim.revizyon ? ` · Rev ${resim.revizyon}` : ''} · {String(matris.satirlar.length)} karakteristik · {String(matris.ozelSayisi)} özel
          {ozelSinif.length ? ` (${SINIF_LISTESI.flatMap((k) => { const n = ozelSinif.filter((s) => s.sinif === k).length; return n ? [`${k} ${String(n)}`] : []; }).join(', ')})` : ''} · {String(rota.length)} op.
          {' '}Kontrol, balon grubunun operasyon atamasıdır (Gruplar panelinde değişir).
        </p>
        {!matris.atamaVar && matris.satirlar.length > 0 ? (
          <p className="km-st-soluk">Bu resimde operasyonlara grup bağlanmamış: kontrol sütunları boş, "kontrol yok" uyarısı verilmez.</p>
        ) : null}
        {resim.eski ? <p className="km-st-soluk">Eski revizyon salt okunur; güncel revizyonda düzenlenir.</p> : null}
        {taslak !== null ? (
          <Tablo etiket="Karakteristik sınıfı ve oluşturan operasyon" kip="kayit" sutunlar={taslakSutunlari} satirlar={taslak} satirAnahtari={(t) => t.no} bosMesaj="Resimde balon yok." />
        ) : (
          <Tablo etiket="Karakteristik matrisi" kip="kayit" sutunlar={sutunlar} satirlar={matrisSuz(matris, suzgec)} satirAnahtari={(s) => s.no}
            bosMesaj={matris.satirlar.length === 0 ? 'Resimde balon yok.' : suzgec === 'eksik' ? 'Eksik yok: özel karakteristiklerin hepsi kontrol ediliyor.' : 'Özel karakteristik yok.'}
            arac={{
              suzgec: {
                etiket: 'Göster', secili: suzgec, sec: (d) => { suzgecYaz(d as MatrisSuzgeci); },
                secenekler: [
                  { deger: 'eksik', baslik: `Yalnız eksikler (${String(matris.eksikSayisi)})` },
                  { deger: 'ozel', baslik: `Özel (${String(matris.ozelSayisi)})` },
                  { deger: 'hepsi', baslik: `Hepsi (${String(matris.satirlar.length)})` },
                ],
              },
              csv: { ad: `karakteristik-matrisi-${String(resim.id)}`, satirlar: matris.satirlar },
            }} />
        )}
      </div>
      {createPortal(
        <div className="km-st-matris-baski" aria-hidden="true">
          <h1>Karakteristik matrisi · {resim.ad}{resim.revizyon ? ` · Rev ${resim.revizyon}` : ''}</h1>
          <table>
            <thead><tr><th>Karakteristik</th><th>Durum</th><th>Sınıf</th>{rota.map((o) => <th key={o.operasyonId}>{operasyonMetni(o)}</th>)}</tr></thead>
            <tbody>{matrisSuz(matris, suzgec).map((s) => (
              <tr key={s.no}>
                <td>{`${String(s.no)} · ${s.nominal}${s.tolerans ? ` ${s.tolerans}` : ''}`}</td><td>{durumMetni(s)}</td><td>{s.sinif ?? (s.kritik ? 'Kritik' : '')}</td>
                {rota.map((o) => { const h = s.hucreler.get(o.operasyonId) ?? null; return <td key={o.operasyonId}>{h === null ? '' : HUCRE[h].metin}</td>; })}
              </tr>
            ))}</tbody>
          </table>
        </div>, document.body,
      )}
    </IsCercevesi>
  );
}
